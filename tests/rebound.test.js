'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const N = require('../src/live-notebook.js');
const C = require('../src/live-controls.js');
const D = require('../src/live-dynamics.js');
const A = require('../src/live-discovery.js');
const R = require('../src/live-rebound.js');
const { call } = require('../design/interfaces.cjs');
function setup(change = () => {}) {
  const w = C.forecastScene();
  change(w);
  const tape = new N.Tape(N.validate(N.page('落体', w)));
  for (let i = 0; i < 10; i++) tape.advance();
  const model = A.meterStudy(tape, 3);
  const finish = () => {
    for (let i = 0; i < 12; i++) tape.advance();
    Object.assign(model.series, A.meterCheck(tape, model));
  };
  return { tape, model, finish };
}
function start(z = 3, change) {
  const { tape, model, finish } = setup(change);
  finish();
  const { record, w } = R.trial(tape, model, z);
  const p = N.page('换高度复验', w);
  p.rebound = record;
  p.edits[0].action = '冻结两种预测';
  return new N.Tape(N.validate(p));
}
function complete(t) {
  while (t.now.frame < t.page.rebound.last) t.advance();
  return R.measure(t);
}
const near = (a, b, eps = 1e-8) => assert.ok(Math.abs(a - b) <= eps, a + ' vs ' + b);

test('反弹回归只用间隙和读数，能从合成轨迹反推出任意恒加速度、初速度及恢复率', () => {
  for (const [g, e, v0] of [
    [10, 0.5, 1.3],
    [6.3, 0.65, 0],
    [14, 0.9, -0.8],
  ]) {
    const t = 1.2,
      gap = (g * t * t) / 2 - v0 * t;
    const observe = (x) => ({ x, y: v0 - g * x + (x > t ? (1 + e) * (g * t - v0) : 0) });
    const p = R.fit({
      gap,
      training: [0.1, 0.2, 0.3, 0.4, 0.5].map(observe),
      later: [0.95, 1.25, 1.35, 1.45].map(observe),
    });
    near(p.g, g);
    near(p.v0, v0);
    near(p.e, e);
    near(p.time, t);
    assert.equal(p.count, 3);
  }
});
test('预测在第零帧冻结，逐条速度核对保持独立，未修改原实验与第一轮模型', () => {
  const { tape, model, finish } = setup();
  assert.throws(() => R.trial(tape, model, 3), /完成整段/);
  finish();
  const before = structuredClone({ model, state: tape.now });
  const { record, w } = R.trial(tape, model, 3);
  assert.equal(w.frame, 0);
  assert.equal(w.bodies[0].z, 3);
  assert.equal(w.bodies[2].samples, 0);
  assert.equal(w.events.length, 0);
  const p = N.page('复验', w);
  p.rebound = record;
  p.edits[0].action = '冻结两种预测';
  const t = new N.Tape(N.validate(p)),
    f = R.trajectory(record),
    copy = structuredClone(f);
  assert.equal(R.measure(t).rows.length, 0);
  assert.equal(R.measure(t).revised, null);
  t.advance();
  assert.equal(R.measure(t).rows.length, 1);
  const result = complete(t);
  assert.ok(t.now.stop && result.complete && !result.edited);
  near(result.baseline, 5.81095, 0.00001);
  near(result.revised, 0.0125209, 1e-6);
  assert.deepEqual(f, copy);
  assert.deepEqual(before, { model, state: tape.now });
  assert.equal(R.csv(result).trim().split('\r\n').length, 26);
  assert.ok(N.compare(t.now, f).mae < 0.02);
});
test('独立复验使用同一模型预测多个高度，也可从不同材料和重力下重新学习', () => {
  for (const z of [1.12, 1.4, 2.4, 4, 6.6]) {
    const t = start(z),
      q = complete(t);
    assert.ok(q.complete && q.revised < q.baseline / 60);
    near(t.page.rebound.parameters.e, 0.8, 0.004);
  }
  const t = start(3.35, (w) => {
    w.macro.gravity = 7;
    w.bodies[0].rest = 0.55;
  });
  const q = complete(t);
  near(t.page.rebound.parameters.g, 7);
  near(t.page.rebound.parameters.e, 0.55, 0.005);
  assert.ok(q.revised < q.baseline / 60);
});
test('实测与预测不同步时保留差异，复验中间干预、缺测和回溯可追踪', () => {
  const t = start();
  t.advance();
  t.change('关掉平面', (w) => {
    w.bodies[1].solid = 'pass';
  });
  const result = complete(t);
  near(result.baseline, 0);
  assert.ok(result.revised > 4 && result.edited);
  t.seek(5);
  assert.equal(R.measure(t).rows.length, 5);
  t.change('解除仪表', (w) => D.meter.detach(w, 1));
  const limited = complete(t);
  assert.ok(!limited.complete && limited.missed > 0);
});
test('完整场景从原始记录重建，不信任随附的外推或拟合参数', () => {
  const t = start(),
    q = complete(t),
    packet = N.packet(t, R.trajectory(t.page.rebound));
  assert.deepEqual(packet.reboundCheck, q);
  const copy = JSON.parse(JSON.stringify(packet));
  copy.page.rebound.parameters.e = 0;
  copy.reboundCheck.revised = 99;
  copy.page.rebound.last = 900000000;
  const restored = new N.Tape(N.restore(copy));
  assert.deepEqual(R.measure(restored), q);
  assert.equal(restored.page.rebound.last, 25);
  copy.page.rebound.training = [];
  assert.throws(() => N.restore(copy));
});
test('禁止沿用原高度、错误观测、接触前取数、放行面及混杂试验', () => {
  const { tape, model, finish } = setup();
  finish();
  for (const height of [2, 0.1, NaN, Infinity, 90000])
    assert.throws(() => R.trial(tape, model, height));
  tape.states[0].bodies[1].solid = 'pass';
  assert.throws(() => R.trial(tape, model, 3), /反弹面/);
  tape.states[0].bodies[1].solid = 'bounce';
  tape.states[1].bodies[2].reading += 1;
  assert.throws(() => R.trial(tape, model, 3), /不符/);
  assert.throws(
    () =>
      R.fit({
        gap: 2,
        training: [1, 2, 3, 4].map((x) => ({ x, y: -x * 9.8 })),
        later: [
          { x: 5, y: 1 },
          { x: 6, y: -1 },
        ],
      }),
    /已经发生/,
  );
});
test('HTTP 与 MCP 共享换高度复验，受同一预算和输入约束', () => {
  const args = {
    kind: 'table',
    scene: {
      balls: [{ x: 0, y: 0, z: 2, massKg: 1 }],
      planes: [{ z: 0, ry: 0 }],
      meters: [{ subject: 1, channel: 'vz' }],
    },
    meterSeries: { id: 3, steps: 10, reboundZ: 3 },
  };
  const result = call('world_discover', args);
  const t = start(),
    q = complete(t);
  assert.deepEqual(q.rows, result.rebound.rows);
  near(result.rebound.revised, q.revised);
  near(result.rebound.acceleration, 9.81);
  assert.match(result.report, /换高度复验/);
  for (const reboundZ of [2, 0, 9999])
    assert.throws(() =>
      call('world_discover', { ...args, meterSeries: { ...args.meterSeries, reboundZ } }),
    );
});
