'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const D = require('../src/live-dynamics.js');
const N = require('../src/live-notebook.js');
const M = require('../src/materials.js');
const P = require('../src/physics.js');
function evolve(w, n = 400) {
  for (let i = 0; i < n; i++) {
    D.step(w);
    if (w.stop) break;
  }
  return w;
}
const close = (x, y, eps = 1e-8) => assert.ok(Math.abs(x - y) < eps, `${x} ≠ ${y}`);
const count = (w, k) => w.bodies.filter((o) => o.k === k).length;
const ledger = (w) =>
  w.bodies.reduce(
    (t, o) => {
      t.q += D.charge(o);
      t.p += { p: 1, h: 1, m: 2 }[o.k] || 0;
      t.e += { e: 1, h: 1, m: 2 }[o.k] || 0;
      return t;
    },
    { q: 0, e: 0, p: 0 },
  );
const on = (w, when, action, target = 0, at = 0, value = 0) =>
  w.triggers.push({ when, action, target, at, value, done: false, source: 0 });
test('空场不会自动添加成品，手动放入两种自由粒子后按采样条件生成 H', () => {
  const w = evolve(D.blank(), 100);
  assert.deepEqual(w.bodies, []);
  D.add(w, 'e', { x: 1.23 });
  D.add(w, 'p', { x: -1.23 });
  const initial = ledger(w);
  evolve(w, 200);
  assert.equal(count(w, 'h'), 1);
  assert.equal(w.events[0].time, 0.5);
  assert.ok(w.events[0].energy < -0.4);
  assert.deepEqual(ledger(w), initial);
});
test('同页自由电荷先形成两个 H，随后按双氢势推演出 H₂，保存父对象与绑定时长', () => {
  const w = D.seed(),
    initial = ledger(w);
  evolve(w, 90);
  assert.equal(count(w, 'h'), 2);
  assert.equal(count(w, 'm'), 0);
  evolve(w, 230);
  assert.equal(count(w, 'm'), 1);
  assert.deepEqual(
    w.events.map((e) => e.type),
    ['h', 'h', 'm'],
  );
  assert.deepEqual(
    w.events[2].parents,
    w.events.slice(0, 2).map((e) => e.id),
  );
  assert.equal(w.events[2].time, 8);
  assert.deepEqual(ledger(w), initial);
  const bond = w.bodies[0].bond;
  evolve(w, 13);
  assert.notEqual(w.bodies[0].bond, bond);
  w.rules.strength = 0;
  D.step(w);
  assert.equal(count(w, 'h'), 2);
  assert.deepEqual(ledger(w), initial);
});
test('关闭俘获、关掉双氢耗散或改变单个入射速度都会改变生成结果', () => {
  const cold = D.seed();
  cold.rules.cooling = 0;
  assert.equal(count(evolve(cold), 'h'), 0);
  const dry = D.seed();
  dry.rules.damping = 0;
  assert.equal(count(evolve(dry), 'h'), 2);
  const fast = D.seed();
  fast.bodies[0].vx = 0.3;
  assert.equal(count(evolve(fast), 'm'), 0);
});
test('几何全程参与求解，隔离面反弹、定时放行与激光反射共用一个对象', () => {
  const w = D.seed(),
    o = D.add(w, 'plane'),
    laser = D.add(w, 'beam', { on: false });
  const other = structuredClone(w);
  evolve(w);
  assert.equal(count(w, 'h'), 2);
  assert.equal(w.events.filter((e) => e.type === 'hit').length, 2);
  laser.on = true;
  assert.equal(D.ray(w, laser)[0].target.k, 'h');
  laser.z = 3;
  assert.equal(D.ray(w, laser)[1].dir.x, -1);
  on(other, 'clock', 'open', o.id, 100);
  evolve(other);
  assert.equal(count(other, 'm'), 1);
  assert.equal(D.byId(other, o.id).light, 'transmit');
  assert.equal(other.events.find((e) => e.type === 'trigger').frame, 100);
});
test('光源、光屏和反应能在同一个世界触发后续操作，阈值以下不会拆分', () => {
  const w = D.blank();
  const m = D.add(w, 'm'),
    s = D.add(w, 'beam', { energy: 2 }),
    t = D.add(w, 'screen');
  const before = ledger(w);
  D.step(w);
  assert.equal(count(w, 'm'), 1);
  s.energy = 8;
  evolve(w, 30);
  assert.equal(count(w, 'h'), 2);
  assert.equal(w.events.at(-1).type, 'break');
  assert.deepEqual(ledger(w), before);
  s.z = t.z = 3;
  on(w, 'light', 'off', s.id);
  evolve(w, 90);
  assert.equal(t.hits, 1);
  assert.equal(s.on, false);
});
test('触发器监听推演出来的产物，无产物时不会按固定时刻执行', () => {
  for (const block of [false, true]) {
    const w = D.seed(),
      s = D.add(w, 'beam', { on: false });
    if (block) D.add(w, 'plane');
    on(w, 'm', 'on', s.id);
    on(w, 'break', 'pause');
    const before = ledger(w);
    evolve(w);
    assert.equal(w.stop, !block);
    assert.deepEqual(ledger(w), before);
    if (!block) assert.equal(w.frame, w.events.find((e) => e.type === 'm').frame + 1);
  }
});
test('移动碰撞球能向同场物体传递动量，绝对平面可吸附', () => {
  const w = D.blank(),
    a = D.add(w, 'ball', { x: -1, z: 1.25, vx: 0.15, vz: 0 }),
    b = D.add(w, 'p', { x: 0 });
  const initial = a.vx * D.mass(a);
  evolve(w, 75);
  assert.ok(b.vx > 0.1);
  close(a.vx * D.mass(a) + b.vx * D.mass(b), initial);
  D.add(w, 'plane', { x: 1.8, solid: 'stick' });
  evolve(w, 120);
  assert.ok(b.pin);
  assert.equal(b.vx, 0);
});
test('先按空间位置取样，再推动活塞和改变气液平衡，压强与原宏观模块一致', () => {
  const w = D.seed(),
    o = D.add(w, 'cell', { x: 0, y: 0, water: 0.5 });
  on(w, 'fill', 'volume', o.id, 0, 1.7);
  evolve(w, 60);
  assert.equal(D.gas(o).pressure, 0);
  evolve(w, 204);
  assert.ok(o.volume > 1.36 && o.volume < 1.7);
  const mid = D.gas(o).pressure;
  evolve(w, 40);
  const g = D.gas(o);
  assert.ok(g.pressure < mid);
  close(g.gas + g.liquid, 20);
  const ref = require('../src/casebook.js').experiment().solution;
  close(g.liquid, ref.state.n * 1000);
  close(g.pressure, ref.metrics[3].value);
});

test('复用研究记录，生成前一帧可复核，非生成帧被拒绝', () => {
  const tape = new N.Tape(N.page('实验', D.seed())),
    rows = [];
  for (let i = 0; i < 300; i++)
    tape.advance((event, before) => rows.push(N.product(before, event.id)));
  assert.deepEqual(
    rows.map((r) => r.kind),
    ['atom', 'atom', 'molecule'],
  );
  const record = rows[2];
  assert.ok(record.comparison.calculated > 4200);
  assert.equal(M.transform(record, 'gas', 20).state.n, 0.02);
  assert.throws(() => N.product(tape.now, record.live.id));
});
test('提前记录模型预测，不改动初态。RBF 双氢轨迹与参考有可测的位置差', () => {
  const w = D.seed(),
    original = structuredClone(w);
  const pred = N.predict(w);
  assert.deepEqual(w, original);
  let max = 0;
  for (let i = 0; i < 400; i++) {
    D.step(w);
    max = Math.max(max, N.compare(w, pred).mae || 0);
  }
  assert.ok(max > 0.00001 && max < 0.1);
  D.add(w, 'ball');
  assert.ok(N.compare(w, pred).diverged);
});
test('时间轴复制、回溯和改写只影响当前分支。档案可重新推演', () => {
  const first = new N.Tape(N.page('A', D.seed()));
  for (let n = 0; n < 400; n++) first.advance();
  const fork = new N.Tape(first.fork('B'));
  fork.seek(64);
  fork.change('放入隔板', (w) => D.add(w, 'plane'));
  assert.equal(fork.page.end, 64);
  for (let n = 64; n < 400; n++) fork.advance();
  assert.equal(count(fork.now, 'h'), 2);
  assert.equal(count(first.now, 'm'), 1);
  const file = JSON.parse(JSON.stringify(N.packet(fork, null)));
  const copy = new N.Tape(N.restore(file));
  assert.deepEqual(copy.now, fork.now);
  file.page.edits[0].state.bodies[0].z = null;
  assert.throws(() => N.restore(file));
});
test('录屏可编辑初态没有预放产物。修改开门条件可阻止分子形成', () => {
  const input = require('../examples/World-Lab-v0.6-scene.json');
  function run(page) {
    const tape = new N.Tape(page);
    do {
      tape.advance();
    } while (!tape.now.stop && tape.now.frame < 500);
    return tape.now;
  }
  const p = N.restore(input);
  assert.equal(count(p.edits[0].state, 'h'), 0);
  const a = run(structuredClone(p));
  assert.equal(a.frame, 430);
  assert.deepEqual(
    a.events.filter((e) => e.product).map((e) => [e.type, e.frame]),
    [
      ['h', 37],
      ['h', 37],
      ['m', 258],
      ['h', 391],
    ],
  );
  assert.equal(a.events.find((e) => e.type === 'break').frame, 321);
  p.edits[0].state.triggers = p.edits[0].state.triggers.filter((t) => t.action !== 'open');
  const b = run(p);
  assert.equal(
    b.events.some((e) => e.type === 'm'),
    false,
  );
});
test('探针的空间读数打开光源，小孔位置决定能否照到光屏', () => {
  const w = D.blank(),
    probe = D.add(w, 'probe', { rad: 0.5 });
  const beam = D.add(w, 'beam', { on: false, z: 2.5, period: 0.5 });
  const gate = D.add(w, 'gate', { z: 2.5 }),
    screen = D.add(w, 'screen', { z: 2.5 });
  D.add(w, 'ball', { x: -1, z: 1.25, vx: 0.1, vz: 0 });
  on(w, 'sense', 'on', beam.id);
  evolve(w, 40);
  assert.equal(probe.hits, 0);
  assert.equal(beam.on, false);
  evolve(w, 30);
  assert.equal(probe.hits, 1);
  assert.equal(beam.on, true);
  assert.ok(screen.hits > 0);
  close(probe.lastSpeed, 0.1);
  gate.z += 0.52;
  const before = screen.hits;
  evolve(w, 25);
  assert.equal(screen.hits, before);
  assert.equal(w.events.at(-1).type, 'blocked');
});
