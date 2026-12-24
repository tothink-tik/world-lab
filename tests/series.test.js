'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const A = require('../src/live-discovery'),
  N = require('../src/live-notebook'),
  D = require('../src/live-dynamics'),
  C = require('../src/live-controls'),
  { call } = require('../design/interfaces.cjs');
const near = (a, b, t = 1e-9) => assert.ok(Math.abs(a - b) < t, a + ' != ' + b);
function advance(t, n) {
  for (let i = 0; i < n; i++) t.advance();
  return t.now;
}
const make = (w = C.forecastScene()) => new N.Tape(N.validate(N.page('落体', w)));
test('仅改变平面作用时前十帧完全相同，模型无法预知地面，撞击后观测与冻结曲线分开', () => {
  const w = C.forecastScene(),
    other = C.variation('forecast', w).w;
  const clone = structuredClone(w);
  clone.bodies[1].solid = 'pass';
  assert.deepEqual(clone, other);
  const paired = [w, other].map((initial) => {
    const t = make(initial);
    advance(t, 10);
    assert.ok(t.now.stop);
    const before = structuredClone(t.now),
      r = A.meterStudy(t, 3);
    assert.deepEqual(t.now, before);
    assert.equal(t.page.end, 10);
    assert.equal(r.series.future.length, 12);
    assert.equal(r.series.checked.length, 0);
    assert.deepEqual(r.hold, [0.45, 0.5]);
    assert.ok(r.training.every((p) => p.x < r.hold[0]));
    assert.equal(A.meterCheck(t, r).checked.length, 0);
    const snapshot = structuredClone(r.series.future);
    advance(t, 1);
    assert.equal(A.meterCheck(t, r).checked.length, 1);
    advance(t, 11);
    assert.ok(t.now.stop);
    const values = A.meterCheck(t, r);
    assert.equal(values.intervened, false);
    assert.equal(values.checked.length, 12);
    assert.deepEqual(values.future, snapshot);
    Object.assign(r.series, values);
    assert.match(A.report(r), /后续读数核对/);
    assert.equal(A.csv(r).split('future,').length, 13);
    const dirty = structuredClone(r);
    dirty.series.future[0].predicted = 999;
    dirty.series.metrics.mae = 999;
    const fresh = A.restore(dirty);
    assert.deepEqual(fresh.series.future, snapshot);
    near(fresh.series.metrics.mae, values.metrics.mae);
    t.seek(10);
    const repeated = A.meterStudy(t, 3);
    assert.deepEqual(repeated.training, r.training);
    assert.deepEqual(repeated.series.future, snapshot);
    assert.equal(A.meterCheck(t, r).checked.length, 0);
    return r;
  });
  const [hit, free] = paired;
  assert.deepEqual(hit.training, free.training);
  assert.deepEqual(hit.series.future, free.series.future);
  near(hit.series.hit.seconds, Math.sqrt((2 * 1.75) / 9.81), 0.0001);
  near(hit.series.checked[1].residual, -10.5580125);
  near(hit.series.metrics.mae, 9.678178125);
  near(free.series.metrics.mae, 0);
  assert.match(A.seriesNote(hit.series, hit.def.unitY), /0.6 s/);
  assert.ok(!free.series.hit);
});
test('手动改变重力计入后续干预，冻结后不回灌预测曲线', () => {
  const t = make();
  advance(t, 10);
  const r = A.meterStudy(t, 3, { ahead: 4 });
  const frozen = structuredClone(r.series.future);
  t.change('编辑重力', (w) => (w.macro.gravity = 0));
  advance(t, 4);
  const check = A.meterCheck(t, r);
  assert.ok(check.intervened);
  assert.equal(check.checked.length, 4);
  assert.ok(check.metrics.mae > 0.2);
  assert.deepEqual(r.series.future, frozen);
  assert.deepEqual(r.series.checked, []);
  assert.throws(() => A.meterStudy(t, 3), /至少 6 次/);
  advance(t, 2);
  const next = A.meterStudy(t, 3);
  assert.equal(next.data.length, 6);
});
test('稀疏传感器只采集提交帧，不重复末次读数；断开后明确中断', () => {
  const w = C.forecastScene();
  w.bodies[2].every = 4;
  w.bodies[1].solid = 'pass';
  w.triggers = [];
  const t = make(w);
  advance(t, 18);
  assert.throws(() => A.meterStudy(t, 3), /至少 6 次/);
  advance(t, 10);
  const r = A.meterStudy(t, 3, { ahead: 3 });
  assert.equal(r.data.length, 7);
  assert.deepEqual(
    r.series.future.map((p) => p.frame),
    [29, 33, 37],
  );
  advance(t, 1);
  near(A.meterCheck(t, r).metrics.mae, 0);
  t.change('拆除仪表', (s) => D.remove(s, 3));
  advance(t, 8);
  const interrupted = A.meterCheck(t, r);
  assert.equal(interrupted.checked.length, 0);
  assert.match(interrupted.interrupted, /读数缺失/);
});
test('时间窗口和采样上限限制在已发生帧内，不能把另一页面的读数拼入', () => {
  const w = C.forecastScene();
  w.bodies[1].solid = 'pass';
  const t = make(w);
  advance(t, 140);
  const a = A.meterStudy(t, 3, { workflow: A.templates.refine }),
    b = A.meterStudy(t, 3, { window: 32 });
  assert.equal(a.data.length, 64);
  assert.equal(a.series.observed, 140);
  assert.equal(a.hold.length, 12);
  near(a.data[0].x, 0.05);
  near(a.data.at(-1).x, 7);
  assert.equal(b.data.length, 32);
  near(b.data[0].x, 5.45);
  const other = make();
  advance(other, 144);
  assert.throws(() => A.meterCheck(other, b), /历史读数/);
  const invalid = structuredClone(b);
  invalid.series.checked = [{ x: 0.1, y: 3 }];
  assert.throws(() => A.restore(invalid), /冻结时刻/);
  assert.throws(() => A.meterStudy(t, 3, { ahead: 25 }));
});
test('API 使用相同的仪表和冻结逻辑，拒绝总预算外请求以及混入外部表格', () => {
  const scene = {
    balls: [{ x: 0, y: 0, z: 2, massKg: 1 }],
    planes: [{ z: 0, ry: 0 }],
    meters: [{ subject: 1, channel: 'vz' }],
  };
  const base = { kind: 'table', scene, meterSeries: { id: 3, steps: 10 } };
  const response = call('world_discover', base);
  near(response.series.metrics.mae, 9.678178125);
  near(response.metrics.mae, 0);
  assert.equal(response.series.future.length, 12);
  const t = make();
  advance(t, 10);
  const r = A.meterStudy(t, 3);
  assert.deepEqual(response.series.future, r.series.future);
  for (const patch of [
    { meterSeries: { id: 1, steps: 10 } },
    { meterSeries: { id: 3, steps: 397, ahead: 6 } },
    { kind: 'thermal' },
    { data: r.data },
    { holdout: [0.05] },
  ])
    assert.throws(() => call('world_discover', { ...base, ...patch }));
});
