'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics');
const P = require('../src/physics');
const C = require('../src/live-controls');
const N = require('../src/live-notebook');
const R = require('../src/live-measure');
const A = D.pneumatics;
const near = (n, t, eps = 1e-7) =>
  assert.ok(Number.isFinite(n) && Math.abs(n - t) <= eps, n + ' vs ' + t);
const run = (w, n) => {
  for (let i = 0; i < n; i++) D.step(w);
  return w;
};
function device(kind = 'box', options = {}, initial = {}) {
  const w = D.blank();
  D.macro.enable(w);
  const m = D.add(w, 'm', { pin: true });
  const c = D.add(w, 'cell', { amount: 33, x: 0, y: 0, ...initial }),
    b = D.add(w, kind, { massKg: 2.4 });
  D.fill(w, c, m);
  A.connect(w, c.id, b.id, options);
  const read = () => A.read(A.pairs(w)[0]);
  return { w, m, c, b, read };
}
for (const kind of ['box', 'ball'])
  for (const mode of ['isothermal', 'adiabatic']) {
    test(kind + ' 气缸 ' + mode + ' 的功、状态量和导轨支撑通过独立公式核对', () => {
      const { w, c, b, read } = device(kind, { mode, damping: 0, stroke: 2 });
      const { R, T } = D.gasConstants,
        first = read();
      near(first.pressure, (0.033 * R * T) / 0.5);
      near(first.force, (first.pressure - 101.325) * 0.5);
      run(w, 22);
      const r = read();
      assert.ok(r.x > 0.2);
      assert.equal(r.atStop, '');
      near(c.volume, 0.5 + 0.5 * r.x);
      near(r.pressure * r.volume, 0.033 * R * r.temperature);
      near(b.vz, 0);
      near(b.stepReading.meanGuide.z, 2.4 * 9.81);
      near(r.work, 0.5 * 2.4 * r.speed ** 2, 0.0003);
      if (mode === 'adiabatic') {
        near(r.temperature * r.volume ** 0.4, T * 0.5 ** 0.4);
        near(r.gasWork, (0.033 * R * (T - r.temperature)) / 0.4);
        assert.ok(r.temperature < T);
      } else {
        near(r.temperature, T);
        near(r.gasWork, 0.033 * R * T * Math.log(c.volume / 0.5));
      }
      assert.ok(D.macro.valid(w));
    });
  }
test('含水气室保持总量，温度和模式越界时拒绝并保留原来状态', () => {
  const { w, c, b, read } = device('wheel', {}, { water: 1 });
  const copy = N.snapshot(w);
  assert.throws(() => A.connect(w, c.id, b.id, { mode: 'adiabatic' }));
  assert.throws(() => C.prepare(w, { 'o:2': { temperature: 321 } }));
  assert.throws(() => C.prepare(w, { 'o:2': { volume: 1 } }));
  assert.deepEqual(w, copy);
  run(w, 8);
  const r = read();
  near(r.liquid + r.gas, 33);
  near((r.gas / 1000) * D.gasConstants.R * 298.15, r.pressure * r.volume);
  assert.ok(r.liquid > 0);
});
test('气室的转向与移动改变导轨方向，手压活塞改变温度并留下功的符号', () => {
  const { w } = device('ball', { mode: 'adiabatic', x: 0.8 });
  const moved = C.prepare(w, { 'o:2': { x: 0, y: 0, z: 0, ry: -90 } }).w;
  const { b, c, s } = A.pairs(moved)[0];
  near(b.x, 0);
  near(b.y, 0);
  near(b.z, 1.68);
  D.take(moved, b.id);
  D.move(moved, b.id, { x: 2, y: 1, z: 1.08 });
  near(b.x, 0);
  near(b.y, 0);
  near(s.x, 0.2);
  near(c.volume, 0.6);
  near(c.temperature, 298.15 * (0.9 / 0.6) ** 0.4);
  assert.ok(s.gasWork < 0);
  D.move(moved, b.id, { x: 0, y: 0, z: 50 });
  near(s.x, s.stroke);
});
test('移除原料保留取样来源，拆除负载后气室仍可独立调容积', () => {
  const { w, m, b, c } = device();
  const sample = structuredClone(c.sample);
  assert.equal(sample.components.length, 4);
  D.remove(w, m.id);
  run(w, 5);
  assert.deepEqual(c.sample, sample);
  assert.ok(c.volume > 0.5);
  D.remove(w, b.id);
  assert.equal(w.pistons.length, 0);
  const q = C.prepare(w, { 'o:2': { target: 2 } }).w;
  run(q, 100);
  near(q.bodies[0].volume, 2);
});
test('止点不会穿过，损耗与离散做功单独记录', () => {
  const { w, b, read } = device('box', { stroke: 0.21, area: 6, damping: 0.2 });
  run(w, 40);
  const r = read();
  near(r.x, 0.21);
  near(b.vx, 0);
  assert.ok(r.stopLoss > 0);
  assert.ok(r.heatLoss > 0);
  assert.ok(w.events.some((e) => e.type === 'stop'));
  assert.equal(w.events.filter((e) => e.type === 'stop').length, 1);
});
test('从四粒子构型开始形成 H₂、取样、驱动、测量，按更少气量复验', () => {
  const w = C.pistonScene(),
    variant = C.variation('piston', w).w;
  assert.equal(w.bodies.filter(D.charge).length, 4);
  const t = new N.Tape(N.page('氢气', w));
  for (let i = 0; i < 340; i++) t.advance();
  const p = A.pairs(t.now)[0],
    s = A.read(p),
    f = p.c.sample.frame;
  assert.ok(f > 0 && f < 320);
  assert.equal(p.c.sample.components.length, 4);
  assert.equal(t.states[f - 1].pistons[0].x, 0);
  assert.ok(t.states[f + 1].pistons[0].x > 0);
  assert.equal(t.states[f].bodies.filter((o) => o.k === 'm').length, 1);
  near(s.pressure, 101.325, 0.5);
  assert.ok(s.work > 7);
  const meter = t.now.bodies.find((o) => o.k === 'meter' && o.channel === 'stroke');
  assert.ok(meter.crossings >= 1);
  const v = A.read(A.pairs(run(variant, 340))[0]);
  assert.ok(v.x < s.x * 0.6);
  const data = N.packet(t),
    copy = new N.Tape(N.restore(JSON.parse(JSON.stringify(data))));
  near(A.read(A.pairs(copy.now)[0]).work, s.work);
  assert.equal(data.frames[340].pistons[0].x, s.x);
  assert.match(data.summary.rows.join(' '), /结构来自 H₂/);
  const csv = R.deviceCsv(t);
  assert.match(csv, /,cell,5,6,gasWork,/);
  assert.match(csv, /,meter,8,5,stroke,/);
  near(R.series(t, p.c.id, 'pressure', 339, 340).at(-1), s.pressure);
  near(R.series(t, p.c.id, 'stroke', 339, 340).at(-1), s.x);
});
test('气室与负载一一绑定，非法连接和重复端点无法导入', () => {
  const { w, c, b } = device();
  const other = D.add(w, 'cell');
  assert.throws(() => A.connect(w, other.id, b.id));
  assert.throws(() => A.connect(w, c.id, b.id, { area: 0 }));
  const page = N.page('装置', w);
  page.edits[0].state.pistons[0].area = -2;
  assert.throws(() => N.validate(page));
  A.connect(w, c.id, null);
  assert.equal(w.pistons.length, 0);
  assert.ok(D.macro.valid(w));
});
