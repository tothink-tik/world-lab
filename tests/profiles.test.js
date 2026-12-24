'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const D = require('../src/live-dynamics'),
  C = require('../src/live-controls'),
  N = require('../src/live-notebook');
const A = require('../src/live-discovery'),
  R = require('../src/live-profiles'),
  E = require('../src/live-scene-edit');
const Machines = require('../src/live-machines');
const B = D.macro.body;
const near = (a, b, tol = 1e-8) => assert.ok(Math.abs(a - b) < tol, a + ' ≠ ' + b);
function fitted() {
  const w = C.forecastScene();
  const r = A.run(w, {
    kind: 'table',
    unitY: 'g/cm³',
    unitX: '°C',
    x: '温度',
    y: '密度',
    source: '自定义假设',
    data: Array.from({ length: 11 }, (_, x) => ({ x: 10 * x, y: 1 - 0.003 * x })),
    reference: [
      { x: 25, y: 0.99 },
      { x: 45, y: 0.985 },
    ],
  });
  const q = R.learn(r, 'rho', 25);
  return { w, r, q, p: R.restore({ ...R.extract(w.bodies[0]), rho: q.value, learn: q.evidence }) };
}
test('原始样本进材料，预测值按单位换算，留出和外部对照分开', () => {
  const { q, p } = fitted();
  near(q.value, 992.5);
  near(q.hold.mae, 0);
  near(q.reference.mae, 2);
  near(q.reference.atQuery.error, 2.5);
  const change = R.review({ ...p.learn, at: 50 });
  near(change.value, 985);
  const shifted = structuredClone(p.learn);
  shifted.reference[0][1] = 0.1;
  near(R.review(shifted).value, q.value);
  assert.equal(R.multiplier('mu', '%'), 0.01);
  assert.equal(R.multiplier('rho', 'kg/m^3'), 1);
  assert.throws(() => R.multiplier('mu', 'Pa'));
  assert.throws(() => R.multiplier('rho', '1'));
  assert.throws(() => R.review({ ...p.learn, at: 101 }), /训练范围/);
});
test('材料实际改变质量、外力响应和转动惯量，缩放按体积更新', () => {
  const { w, p } = fitted();
  const [o] = w.bodies;
  w.macro.gravity = 0;
  o.fx = 4;
  R.apply(w, [o.id], p);
  near(o.massKg, B.volume(o) * 992.5);
  const old = o.massKg,
    I = B.moments(o);
  const next = D.step(N.snapshot(w));
  near(next.bodies[0].vx, (4 * D.macro.dt) / old);
  E.transform(w, [o.id], { scale: 1.5 });
  const ball = w.bodies[0];
  near(ball.massKg, old * 1.5 ** 3);
  near(B.moments(ball).x, I.x * 1.5 ** 5);
  assert.deepEqual(R.override(ball), []);
  B.apply(ball, { massKg: 3, mu: 0.1 });
  assert.deepEqual(R.override(ball), ['rho', 'mu']);
  B.apply(ball, { material: 'foam' });
  assert.equal(ball.profile, undefined);
});
test('同一初态换表面，碰撞后速度改变，材料的空气阻力实际参与演算', () => {
  const w = C.forecastScene(),
    slow = N.snapshot(w);
  w.triggers = [];
  slow.triggers = [];
  const p = { ...R.extract(w.bodies[1]), rest: 0.23 };
  R.apply(slow, [2], p);
  const a = w.bodies[0],
    b = slow.bodies[0];
  for (let j = 0; j < 12; j++) {
    D.step(w);
    D.step(slow);
  }
  assert.ok(a.vz > b.vz && b.vz > 0);
  const f = C.forecastScene();
  f.macro.air = 1.1;
  f.bodies[0].vx = 6;
  const g = structuredClone(f);
  R.apply(g, [1], { ...R.extract(f.bodies[0]), cd: 1.6 });
  D.step(g);
  D.step(f);
  assert.ok(g.bodies[0].vx < f.bodies[0].vx);
});
test('同一材料批量应用失败时不留下部分改动，静态表面只接收有用的数值', () => {
  const { w, p } = fitted(),
    before = structuredClone(w);
  assert.throws(() => R.apply(w, [1, 2], p), /运动体/);
  assert.throws(() => R.apply(w, [1, 3], p), /仪表/);
  assert.throws(() => R.apply(w, [1, 2], { ...p, learn: undefined, mu: 1.4 }), /绝对平面/);
  assert.deepEqual(w, before);
  R.apply(w, [1, 2], { ...p, learn: undefined, rest: 0.4 });
  assert.equal(w.bodies[1].rho, undefined);
  assert.equal(w.bodies[1].rest, 0.4);
});
test('跨页装置、复制与场景 JSON 保留证据，导入时重算和拒绝篡改', () => {
  const { w, p } = fitted();
  R.apply(w, [1], p);
  const sample = Machines.collectStructure(w, 1, '自制物');
  const blank = D.blank(),
    o = Machines.placeStructure(blank, sample);
  assert.deepEqual(o.profile, p);
  assert.notEqual(o.profile, p);
  const ids = E.duplicate(blank, [o.id]);
  assert.notEqual(ids.get(o.id), o.id);
  const other = D.byId(blank, ids.get(o.id));
  assert.deepEqual(other.profile, p);
  const raw = { version: N.version, page: N.page('验证', blank) };
  const page = N.restore(JSON.parse(JSON.stringify(raw)));
  const tape = new N.Tape(page);
  assert.match(R.describe(tape.now.bodies[0]), /推测/);
  const mat = raw.page.edits[0].state.bodies[0].profile;
  mat.rho *= 2;
  assert.throws(() => N.restore(raw), /不符/);
  mat.rho = p.rho;
  mat.learn.hold = [mat.learn.training[0]];
  assert.throws(() => N.restore(raw), /留出/);
});
test('本机材料库不静默覆盖，损坏或满载时仍可在当前会话导出', () => {
  const { p } = fitted();
  let local = null;
  const storage = {
    getItem: () => local,
    setItem: (_, v) => {
      local = v;
    },
  };
  const first = R.library(storage);
  assert.ok(first.save(p));
  assert.throws(() => first.save({ ...p, rest: 0.5 }), /同名/);
  const second = R.library(storage);
  assert.deepEqual(second.all(), [p]);
  assert.ok(second.remove(p.name));
  assert.equal(R.library(storage).all().length, 0);
  local = 'broken';
  const memory = R.library(storage);
  assert.equal(memory.save(p), false);
  assert.equal(local, 'broken');
  assert.deepEqual(memory.all(), [p]);
});
