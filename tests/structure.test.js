'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js');
const P = require('../src/physics.js');
const N = require('../src/live-notebook.js');
const C = require('../src/live-controls.js');
const R = require('../src/live-measure.js');
const { call } = require('../design/interfaces.cjs');
const S = D.macro.structure;
const near = (a, b, eps = 1e-8) => assert.ok(Math.abs(a - b) < eps, a + ' ≠ ' + b);
const run = (w, n) => {
  for (let i = 0; i < n; i++) D.step(w);
  return w;
};
const counts = (w) => S.surfaces(w).map((p) => p.touching.length);
const copy = (t) => new N.Tape(N.restore(JSON.parse(JSON.stringify(N.packet(t)))));
const make = (ball = {}, board = {}) => {
  const w = D.blank();
  const surface = D.add(w, 'board', {
    x: 0,
    y: 0,
    z: 0,
    ry: 0,
    length: 2,
    width: 2,
    thickness: 0.02,
    mu: 0,
    rest: 1,
    ...board,
  });
  w.macro.gravity = 0;
  const body = D.add(w, 'ball', { radius: 0.1, mu: 0, rest: 1, z: 1, vz: -500, ...ball });
  D.step(w);
  return { w, body, surface };
};

test('500 m/s 穿越薄板，正反面连续检测，板外两侧与允许穿过的板无冲量', () => {
  const { w, body, surface } = make();
  near(w.events[0].seconds, (1 - 0.11) / 500);
  near(body.z, 24.22);
  near(body.vz, 500);
  assert.equal(surface.impacts, 1);
  near(make({ z: -1, vz: 500 }).body.z, -24.22);
  for (const result of [make({ x: 1.11 }), make({ y: -1.11 }), make({}, { solid: 'pass' })]) {
    near(result.body.z, -24);
    assert.equal(result.w.events.length, 0);
  }
  const stuck = make({}, { solid: 'stick' }).body;
  assert.equal(stuck.pin, true);
  near(stuck.z, 0.11);
  near(stuck.vz, 0);
});

test('板棱与角按最近点处理，角外接近时不碰不存在的方形包围面', () => {
  const edge = make({ x: 1.06 });
  near(edge.w.events[0].seconds, 0.91 / 500);
  near(edge.body.vx, 480);
  near(edge.body.vz, 140);
  near(P.norm(D.vel(edge.body)), 500);
  const corner = make({ x: 1.06, y: 1.06 });
  near(corner.w.events[0].seconds, (0.99 - Math.sqrt(0.01 - 2 * 0.06 ** 2)) / 500);
  near(corner.body.vx, corner.body.vy);
  assert.ok(corner.body.vx > 300);
  assert.equal(make({ x: 1.08, y: 1.08 }).w.events.length, 0);
});

test('任意旋转下法向一致，侧面受力由板厚决定，内部球沿最近面推出', () => {
  const angles = { rx: 32, ry: -18, a: 123 };
  const { n, i } = P.basis(angles);
  const v = P.times(n, -500);
  const { body } = make({ ...n, vx: v.x, vy: v.y, vz: v.z }, angles);
  near(P.inner(D.vel(body), n), 500);
  near(P.inner(D.vel(body), i), 0);
  near(make({ x: 2, z: 0, vx: -500, vz: 0 }).body.vx, 500);
  near(make({ x: 0, z: -0.005, vz: 0 }).body.z, -0.11);
});

test('两球定长杆传力，质心遵从 F = ma，内冲量等大反向', () => {
  const w = D.blank();
  D.macro.enable(w);
  w.macro.gravity = 0;
  const a = D.add(w, 'ball', { x: 0, massKg: 1, fx: 8 });
  const b = D.add(w, 'ball', { x: 1, massKg: 3 });
  S.connect(w, a.id, b.id);
  run(w, 20);
  near(a.x, 1);
  near(b.x, 2);
  near(a.vx, 2);
  near(b.vx, 2);
  near(a.stepReading.meanRod.x, -6);
  near(b.stepReading.meanRod.x, 6);
  near(C.measure(w, C.keyOf(a), 'meanRod'), 6);
  S.connect(w, 1, 2, false);
  D.step(w);
  near(a.vx, 2.4);
  near(b.vx, 2);
  assert.equal(b.stepReading.meanRod, undefined);
});

test('斜坡四点支撑、部分悬空、腾空、落地依次由接触几何产生，推力干预可改变落地时刻', () => {
  const base = C.cartScene();
  const variant = C.variation('cart', base).w;
  const expected = structuredClone(base);
  expected.bodies[0].fx = 3;
  assert.deepEqual(variant, expected);
  const landing = [];
  for (const w of [base, variant]) {
    const stages = new Set();
    const load = w.bodies[0];
    const e0 = D.macro.coupling.totals(w).energy;
    for (let t = 0; t <= 46; t++) {
      if (t) D.step(w);
      stages.add(counts(w).join('/'));
      assert.ok(S.inspect(w).error < 0.00001);
      assert.ok(!w.solverLimited);
      if (t === 20) {
        const check = S.rolling(w);
        const angle = (18 * Math.PI) / 180;
        near(check.expected, (2.6 * 9.81 * Math.sin(angle) + load.fx * Math.cos(angle)) / 3.16);
        near(check.actual, check.expected, 0.00001);
        const force = P.offset(D.macro.read(w.macro, load, w).force, load.stepReading.meanRod);
        near(P.norm(P.diff(force, P.times(load.stepReading.actualAcceleration, load.massKg))), 0);
        near(load.vx, w === base ? 2.37216 : 3.23087, 0.0001);
        assert.ok(Math.abs(w.bodies[1].wy) > 5);
        if (w === base) near(D.macro.coupling.totals(w).energy, e0, 0.005);
      }
    }
    assert.deepEqual([...stages], ['4/0', '2/0', '0/0', '0/2', '0/4']);
    assert.equal(S.rolling(w), null);
    const first = w.events.find((e) => e.type === 'hit');
    assert.equal(first.target, 7);
    landing.push(first.seconds);
  }
  near(landing[0], 1.86, 0.002);
  near(landing[1], 1.615, 0.002);
  assert.ok(landing[0] - landing[1] > 0.2);
});

test('初态调角保持贴面，运行中改角不传送球，重载持续接触不产生重复撞击', () => {
  const w = C.cartScene();
  C.tuneCart(w, 1, 6, { ry: '24', fx: '2.5', massKg: '1.8' });
  assert.deepEqual(counts(w), [4, 0]);
  near(S.inspect(w).error, 0);
  run(w, 4);
  const old = w.bodies.slice(0, 5).map(P.xyz);
  C.tuneCart(w, 1, 6, { ry: '5', fx: '0', massKg: '1.5' });
  assert.deepEqual(w.bodies.slice(0, 5).map(P.xyz), old);
  assert.equal(w.bodies[0].massKg, 1.5);
  assert.equal(w.bodies[0].fx, 0);
  const heavy = C.cartScene();
  heavy.bodies[0].massKg = 100;
  run(heavy, 8);
  assert.equal(heavy.events.length, 0);
  assert.deepEqual(counts(heavy), [4, 0]);
  assert.ok(!heavy.solverLimited);
});

test('从空白页手动搭建，拖拽整体、移除端点、存档恢复和早期帧复算保持一致', () => {
  const w = D.blank();
  const board = D.add(w, 'board', { z: 2.2, ry: 20, a: 45, rx: 5 });
  const load = C.addCart(w, board);
  assert.deepEqual(counts(w), [4]);
  const t = new N.Tape(N.page('自制', w));
  const drag = t.beginDrag(load.id);
  t.drag(load.id, P.offset(load, P.V(0, 0, 1)));
  for (const b of w.bodies.filter(D.macro.isBall)) near(D.byId(t.now, b.id).z, b.z + 1);
  t.advance();
  t.drag(load.id, P.offset(load, P.V(0.5, 0, 1)));
  t.advance();
  t.endDrag(drag);
  t.advance();
  const restored = copy(t);
  assert.deepEqual(restored.now, t.now);
  assert.deepEqual(restored.seek(1), t.states[1]);
  const csv = R.csv(t).trim().split('\r\n');
  assert.ok(csv[0].includes('mean_rod_z_N'));
  assert.ok(csv.every((line) => line.split(',').length === csv[0].split(',').length));
  assert.match(N.summarize(t).rows.join(' '), /10 根定长杆/);
  t.change('移除载荷', (s) => D.remove(s, load.id));
  assert.equal(t.now.rods.length, 6);
  assert.equal(t.states[0].rods.length, 10);
  assert.deepEqual(copy(t).now, t.now);
});

test('拒绝冲突、重复与悬空连接，超出误差会标记到读数和导出文件', () => {
  const w = C.cartScene();
  const plan = C.prepare(w, { 'o:6': { length: '5', width: '2.2', thickness: '0.04' } });
  near(plan.w.bodies[5].length, 5);
  assert.throws(() => C.prepare(w, { 'o:6': { width: 0 } }));
  assert.throws(() => C.prepare(w, { 'o:2': { radius: 0.55 } }));
  assert.throws(() => S.connect(w, 1, 99));
  assert.throws(() => D.macro.coupling.connect(w, 1, 2, { length: 1, stiffness: 1, damping: 0 }));
  const t = new N.Tape(N.page('杆', w));
  const bad = N.packet(t);
  bad.page.edits[0].state.rods.push({ a: 2, b: 1, length: 1 });
  assert.throws(() => N.restore(bad));
  w.bodies[0].pin = w.bodies[1].pin = true;
  w.bodies[0].x += 0.5;
  const conflict = new N.Tape(N.page('冲突', w));
  conflict.advance();
  assert.equal(conflict.now.solverLimited, true);
  assert.equal(N.packet(conflict).frames[1].incomplete, true);
});

test('结构样本保留质量和尺寸，清除旧运动记录，换页对齐另一块板并重编端点', () => {
  const w = run(C.cartScene(), 4);
  const sample = JSON.parse(JSON.stringify(C.collectStructure(w, 1, '小车甲')));
  assert.equal(sample.balls.length, 5);
  assert.equal(sample.rods.length, 10);
  assert.equal(sample.name, '小车甲');
  const next = D.blank();
  const ramp = D.add(next, 'board', { z: 4, ry: 13, a: 25 });
  const a = C.placeStructure(next, sample, ramp);
  assert.equal(a.id, 2);
  assert.equal(a.massKg, 1.2);
  assert.equal(a.stepReading, undefined);
  assert.equal(a.vx, 0);
  assert.equal(a.wx, 0);
  assert.deepEqual(counts(next), [4]);
  const b = C.placeStructure(next, sample, null, P.V(3, 0, 6));
  assert.equal(b.id, 7);
  assert.equal(S.component(next, b.id).length, 5);
  assert.ok(S.component(next, b.id).every((o) => o.id >= 7));
  b.massKg = 3;
  assert.equal(a.massKg, 1.2);
  assert.equal(sample.balls[0].massKg, 1.2);
  assert.ok(S.inspect(next).error < 1e-5);
  assert.deepEqual(copy(new N.Tape(N.page('复用', next))).now, next);
});

test('样本跨越弹簧和定长杆，只保留连通的球，错误样本不在新页留下半成品', () => {
  const w = C.interactionScene('spring');
  const linked = D.add(w, 'ball', { x: 3, z: 1.3 });
  D.add(w, 'ball', { x: 7, z: 1.3 });
  S.connect(w, 2, linked.id);
  const sample = C.collectStructure(w, 1, '');
  assert.equal(sample.balls.length, 3);
  assert.equal(sample.springs.length, 1);
  assert.equal(sample.rods.length, 1);
  const target = D.blank();
  C.placeStructure(target, sample);
  assert.deepEqual(
    S.component(target, 1, true).map((o) => o.id),
    [1, 2, 3],
  );
  const before = structuredClone(target);
  sample.rods[0].a = 999;
  assert.throws(() => C.placeStructure(target, sample));
  assert.deepEqual(target, before);
});

test('API 与 MCP 沿用场景求解器，导入推荐初态及分段预演不会改变实际实验', () => {
  const t = new N.Tape(N.restore(require('../examples/World-Lab-v0.14-cart.json')));
  const w = t.now;
  assert.deepEqual(w, C.cartScene());
  const input = {
    steps: 5,
    balls: w.bodies
      .filter(D.macro.isBall)
      .map(({ x, y, z, radius, massKg, fx, mu, rest }) => ({
        x,
        y,
        z,
        radius,
        massKg,
        fx,
        mu,
        rest,
      })),
    rods: w.rods.map(({ a, b }) => ({ a, b })),
    boards: [{ x: -0.8, y: 0, z: 1.35, ry: 18, length: 4.4, width: 1.8, thickness: 0.14 }],
    planes: [{ z: 0, ry: 0, rest: 0.1, mu: 0.6 }],
  };
  const f = call('world_macro', input).frames.at(-1);
  const p = N.predict(w, 0);
  for (let i = 0; i < 5; i++) N.extendPrediction(p);
  assert.deepEqual(p, N.predict(w, 5));
  assert.equal(w.frame, 0);
  for (let i = 0; i < 5; i++) t.advance();
  assert.deepEqual(f.balls[0].stepReading.meanRod, t.now.bodies[0].stepReading.meanRod);
  assert.deepEqual(f.rods, S.inspect(t.now).rows);
  assert.deepEqual(p.states.at(-1).bodies, t.now.bodies);
  assert.throws(() =>
    call('world_macro', {
      ...input,
      rods: [
        { a: 1, b: 2 },
        { a: 2, b: 1 },
      ],
    }),
  );
  assert.throws(() => call('world_macro', { ...input, boards: [{ thickness: -1 }] }));
});
