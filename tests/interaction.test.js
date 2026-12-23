'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js');
const N = require('../src/live-notebook.js');
const C = require('../src/live-controls.js');
const P = require('../src/physics.js');
const R = require('../src/live-measure.js');
const { call } = require('../design/interfaces.cjs');
const K = D.macro.coupling;
const close = (x, y, tol = 1e-9) => assert.ok(Math.abs(x - y) < tol, `${x} ≠ ${y}`);
const experiment = (kind) => new N.Tape(N.page(kind, C.interactionScene(kind)));
function run(tape, n) {
  for (let i = 0; i < n; i++) tape.advance();
  return tape.now;
}

test('迎面对撞按解析解交换冲量。手动移开一球后不再出现碰撞', () => {
  const t = experiment('duel');
  const w = run(t, 20);
  const c = K.impact(w.events[0]);
  close(c.seconds, (3.28 - 0.64) / 3);
  close(c.impulse, 4);
  close(c.rows[0].after.x, -2);
  close(c.rows[1].after.x, 1);
  close(c.drift, 0);
  close(c.beforeK, 3);
  close(c.afterK, 3);
  close(w.events[0].point.x, 0);
  assert.match(N.summarize(t).rows.join(' '), /4 N·s/);
  t.seek(0);
  t.change('错开两球', (s) => { s.bodies[1].y = 1; });
  const miss = run(t, 20);
  assert.equal(miss.events.length, 0);
  close(miss.bodies[0].vx, 2);
  close(miss.bodies[1].vx, -1);
});
test('在实际初态副本只偏移 Y，产生由几何决定的横向速度，保留原实验', () => {
  const t = experiment('duel');
  const initial = t.now;
  const variant = C.variation('duel', initial).w;
  assert.deepEqual(variant, C.interactionScene('glance'));
  const w = run(new N.Tape(N.page('复验', variant)), 20);
  const c = K.impact(w.events[0]);
  const dy = 0.4 / 0.64, dx = Math.sqrt(1 - dy*dy);
  close(c.seconds, (3.28 - 0.64 * dx) / 3);
  close(c.rows[0].after.y, -4 * dy * dx);
  close(c.rows[1].after.y, 2 * dy * dx);
  close(c.drift, 0);
  close(c.afterK, c.beforeK);
  close(initial.bodies[1].y, 0);
  assert.equal(t.now.frame, 0);
  const alt = C.variation('glance', variant).w;
  for (let i = 0; i < 20; i++) D.step(alt);
  const loss = K.impact(alt.events[0]);
  assert.ok(loss.afterK < loss.beforeK);
  assert.match(K.explain(loss), /下降/);
});
test('连续传撞依次把速度传到第 4 球，同时验证事件 CSV 的碰前和碰后记录', () => {
  const t = experiment('chain');
  const w = run(t, 20);
  assert.deepEqual(w.events.map((e) => K.impact(e).rows.map((p) => p.id)), [[1,2],[2,3],[3,4]]);
  for (const b of w.bodies.filter(D.macro.isBall)) close(b.vx, b.id === 4 ? 2.25 : 0);
  assert.match(N.summarize(t).rows.join(' '), /球 1 ↔ 2.*球 2 ↔ 3.*球 3 ↔ 4/);
  const lines = R.csv(t, true).trim().split('\r\n');
  const fields = lines[0].split(','), row = lines[3].split(',');
  assert.equal(lines.length, 4);
  close(+row[fields.indexOf('ball_after_x_m_s')], 2.25);
  close(+row[fields.indexOf('target_before_x_m_s')], 2.25);
  const variant = C.variation('chain', C.interactionScene('chain')).w;
  close(variant.bodies[1].massKg, 2);
});
test('无阻尼弹簧的伸长量接近解析解，能量与总动量在容差内', () => {
  const w = C.interactionScene('spring');
  const [a, b] = w.bodies;
  w.springs[0].damping = 0;
  const omega = Math.sqrt(6 * (1/a.massKg + 1/b.massKg));
  close(D.macro.read(w.macro, a, w).acceleration.x, 4.8);
  close(D.macro.read(w.macro, b, w).acceleration.x, -2.4);
  for (let i = 1; i <= 200; i++) {
    D.step(w);
    const sys = K.totals(w);
    close(K.read(K.pairs(w)[0]).extension, 0.8 * Math.cos(omega * i * D.macro.dt), 0.0002);
    close(P.norm(sys.momentum), 0);
    close(sys.energy, 1.92, 0.0001);
  }
  assert.equal(w.events.length, 0);
});
test('阻尼减小振幅，拖动或固定一端后另一端受力，删除端点自动拆除连接', () => {
  const t = experiment('spring');
  const damped = C.variation('spring', t.now).w;
  const t2 = new N.Tape(N.page('阻尼', damped));
  assert.ok(K.totals(run(t2, 40)).energy < K.totals(run(t, 40)).energy * 0.1);
  close(t.states[0].springs[0].damping, 0.08);
  t.seek(0);
  const drag = t.beginDrag(1);
  t.drag(1, {x: -2, y: 0.5, z: 1.8});
  const w = run(t, 1);
  close(w.bodies[0].x, -2);
  assert.ok(w.bodies[1].vy > 0 && w.bodies[1].vz > 0);
  t.endDrag(drag);
  const f = N.packet(t);
  assert.deepEqual(N.packet(new N.Tape(N.restore(JSON.parse(JSON.stringify(f))))).frames, f.frames);
  t.change('移除球 2', (s) => D.remove(s, 2));
  assert.deepEqual(t.now.springs, []);
  assert.equal(t.states[0].springs.length, 1);
});
test('多弹簧校验、刚性参数下的自适应子步及拆除', () => {
  const w = C.interactionScene('spring');
  D.add(w,'ball',{ x: 4.5, z: 1.3 });
  K.connect(w, 1, 2, { length: 2.5, stiffness: 200, damping: 0 });
  K.connect(w, 2, 3, { length: 2.5, stiffness: 200, damping: 0 });
  assert.equal(w.springs.length, 2);
  w.bodies[1].massKg = 0.001;
  D.step(w);
  assert.ok(w.solverSteps > D.macro.substeps);
  close(K.totals(w).momentum.x, 0);
  for (const change of [{a: 2},{b:9},{stiffness: -1},{length:0},{damping:NaN}]) {
    const broken = N.snapshot(w);
    Object.assign(broken.springs[0], change);
    assert.equal(D.macro.valid(broken), false);
  }
  K.connect(w, 3, 2, null);
  assert.equal(w.springs.length, 1);
  assert.throws(() => K.connect(w, 1, 1, w.springs[0]));
});
test('API 与 MCP 的两球碰撞和弹簧系统可独立复算', () => {
  const input = (kind) => {
    const w = C.interactionScene(kind);
    return {
      steps: 20,
      balls: w.bodies.filter(D.macro.isBall).map(({x,y,z,vx,massKg,radius,mu,rest}) =>
        ({ x, y, z, vx, massKg, radius, mu, rest })),
      environment: w.macro, springs: w.springs || [],
    };
  };
  const r = call('world_macro', input('duel'));
  close(K.impact(r.frames[18].events[0]).seconds, 0.88);
  const springs = input('spring');
  const s = call('world_macro', springs);
  close(s.frames[0].balls[0].spring.x, 4.8);
  close(s.frames[20].system.energy, K.totals(run(experiment('spring'),20)).energy);
  assert.throws(() => call('world_macro', {...springs, springs: springs.springs.concat(springs.springs)}));
});
test('六个推荐初态可导入，另页复验只改变一个物理量，原页不受影响', () => {
  for (const key of ['duel', 'glance', 'chain', 'spring', 'timing', 'mass']) {
    const sample = require('../examples/World-Lab-v0.13-' + key + '.json');
    const scene = key === 'mass' ? C.massScene() : key === 'timing' ? C.timingScene() : C.interactionScene(key);
    const t = new N.Tape(N.restore(sample));
    assert.equal(t.page.macroStarter, key);
    assert.equal(t.page.frame, 0);
    assert.equal(t.page.end, 0);
    assert.deepEqual(t.now, JSON.parse(JSON.stringify(scene)));
    const old = structuredClone(t.now);
    const changed = C.variation(key, t.now).w;
    const diff = (a,b) => a && typeof a === 'object'
      ? Object.keys(a).reduce((n,k) => n + diff(a[k], b[k]), 0) : +(a !== b);
    assert.equal(diff(old, changed), 1, key);
    assert.deepEqual(old, t.now);
    const other = new N.Tape(N.page('复验', changed));
    const end = run(t, 40);
    const retest = run(other, 40);
    assert.notDeepEqual(end.bodies, retest.bodies);
    if (key === 'timing') {
      close(end.events.find((e) => e.interval).interval, 2 / 3);
      close(retest.events.find((e) => e.interval).interval, 4 / 3);
      assert.equal(end.bodies[2].latest.direction, 'negative');
      assert.equal(end.bodies[2].latest.interval, undefined);
    }
  }
});
