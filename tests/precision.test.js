'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('../src/live-chain.js'),
  E = require('../src/live-chain-evidence.js'),
  R = require('../src/live-resolution.js'),
  L = require('../src/live-chain-model.js'),
  O = require('../src/live-observations.js'),
  N = require('../src/live-notebook.js'),
  C = require('../src/live-controls.js'),
  D = require('../src/live-dynamics.js'),
  F = require('../src/live-free-fall.js'),
  H = require('../src/hydrogen.js'),
  W = require('../src/hydrogen-refined.js'),
  legacy = require('../src/weights.js');
const { call } = require('../design/interfaces.cjs');
const near = (x, y, e = 1e-9) =>
  assert.ok(Number.isFinite(x) && Math.abs(x - y) < e, x + ' vs ' + y);
const advance = (t, n) => {
  while (t.now.frame < n) t.advance();
};
const options = { profile: 'audit', resolution: 0.0001, range: false };
function experiment(w = F.scene(), span = 12, target = 1, settings = {}) {
  const t = new N.Tape(N.validate(N.page('复查', w)));
  const r = K.freeze(t.now, { span, target, ...options, ...settings });
  t.page.chain = K.make(r);
  return { t, r, a: K.project(r) };
}
const copy = (x) => JSON.parse(JSON.stringify(x));
test('从原 48 条轨迹重训精细力模型，检查训练域外的力是否稳定', () => {
  const next = require('../scripts/train-refined.cjs').refined();
  assert.equal(next.trajectories, legacy.trajectories);
  assert.equal(next.examples, legacy.examples);
  assert.deepEqual(next.range, legacy.range);
  assert.equal(next.coefficients.length, 72);
  next.coefficients.forEach((x, i) => near(x, W.coefficients[i], 1e-5));
  const f = H.boundedFit(W);
  assert.ok(f(0.001) < 0 && f(0.001) < f(0.1));
  assert.ok(f(7) > 0 && f(7) < f(6.5) && f(32) < 1e-13);
  for (const r of W.range) near(f(r - 1e-9), f(r + 1e-9), 1e-6);
});
test('90 组留出双氢使用一致的三维方向和积分精度，不用分类正确率代替位置误差', () => {
  const h = require('../scripts/evaluate-refined.cjs').holdout();
  assert.equal(h.count, 90);
  assert.ok(h.outcomes.bound > 0 && h.outcomes.scattered > 0 && h.outcomes.pending > 0);
  assert.equal(h.refined.correct, 90);
  assert.ok(h.refined.mean < 1e-5 && h.refined.mean < h.fast.mean / 100);
  assert.ok(h.refined.peak < 0.001);
});
test('三条轨迹从相同标定出发，开关扰动包络不改变中央值，积分进度覆盖每个子实验', () => {
  const { r, a } = experiment();
  const b = K.project({ ...r, profile: 'fast' }),
    c = K.project({ ...r, profile: 'refined' });
  assert.deepEqual(a.states, c.states);
  assert.deepEqual(a.events, c.events);
  assert.deepEqual(a.alternatives.fast.events, b.events);
  for (const [i, s] of a.alternatives.fast.states.entries()) {
    const { diagnostics, ...rest } = s;
    assert.deepEqual(rest, b.states[i]);
  }
  const wide = { ...r, range: true },
    ticks = [...K.integrate(wide)];
  assert.equal(ticks.length, r.span * 5);
  assert.deepEqual(
    [...new Set(ticks.map((x) => x.band))],
    ['value', 'low', 'high', 'fast', 'half'],
  );
  assert.ok(ticks.every((x) => x.bands === 5));
  const qa = K.project(wide);
  assert.deepEqual(qa.states, a.states);
  assert.deepEqual(qa.alternatives, a.alternatives);
  assert.ok(qa.envelope.some((x) => x > 0));
});
test('旧记录保持旧精度。非法求解器、读数精度和沿用标定时的偷换全部被拒绝', () => {
  const { t, r } = experiment();
  const v19 = K.freeze(F.scene(), { span: 3, range: false });
  assert.ok(!('profile' in v19) && !('resolution' in v19.raw));
  assert.equal(L.resolution(v19.raw), 0.01);
  assert.deepEqual(K.project(v19).states, K.project({ ...v19, profile: 'fast' }).states);
  for (const x of [null, 'future', {}, 5]) assert.throws(() => K.restoreRun({ ...r, profile: x }));
  for (const x of [null, 0.005, '0.01', 0, -0.01, Infinity])
    assert.throws(() => K.restoreRun({ ...r, raw: { ...r.raw, resolution: x } }));
  assert.throws(() => K.rebase(t.page.chain, t.now, { reuse: true, resolution: 0.01 }));
  const next = K.rebase(t.page.chain, t.now, { reuse: true });
  assert.deepEqual(next.recent.raw, r.raw);
  assert.equal(next.recent.profile, 'audit');
  assert.deepEqual(K.restore(next), next);
});
test('单独修改留出读数只能改变核对指标，无法改变任一路径', () => {
  const { r, a } = experiment();
  const f = structuredClone(r);
  f.raw.surfaces[0].check.n += 1;
  const b = K.project(f);
  assert.notDeepEqual(a.check, b.check);
  assert.deepEqual(a.states, b.states);
  assert.deepEqual(a.events, b.events);
  assert.deepEqual(a.alternatives, b.alternatives);
});
test('七体场景逐次记录 1/4 接触，反弹门槛随细分变化，匹配与多报分别计数', () => {
  const { t, a } = experiment(K.scene(), 70, 5);
  advance(t, 70);
  const m = E.measure(t, a),
    d = m.diagnostics;
  assert.ok(m.complete);
  const z = d.bursts.find((x) => x.frame === 33 && x.pair === '1/4');
  assert.deepEqual(
    R.columns.map((k) => z.times[k].length),
    [2, 3, 4, 3],
  );
  assert.ok(z.times.actual[1].seconds > z.times.actual[0].seconds);
  assert.ok(z.times.primary.every((v) => v.closing > 0 && v.normal > 0));
  const row = d.series.find((x) => x.frame === 33);
  assert.deepEqual(
    R.columns.map((k) => row.steps[k]),
    [16, 20, 40, 20],
  );
  near(row.threshold.primary, (4.5 * 9.81 * 0.05) / 20);
  near(row.threshold.fast, row.threshold.primary * 1.25);
  near(row.threshold.half, row.threshold.primary * 0.5);
  assert.equal(d.metrics.primary.matched, 18);
  assert.equal(d.metrics.fast.extra, 1);
  assert.equal(d.metrics.half.missed, 2);
  assert.ok(m.average < 0.00002);
  assert.match(E.markdown(m, a), /步长与成键核对/);
  assert.equal(R.csv(d).trim().split('\n').length, 71);
  const p = K.dataset(t, a, m);
  assert.deepEqual(p.prediction.alternatives, a.alternatives);
  assert.equal(p.input.raw.surfaces[0].check, undefined);
  assert.deepEqual(p.diagnostics, d);
});
test('氢原子能量跨阈值时刻和完整 8 fs 计时可复现，历史游标不会看到未来观测', () => {
  const { t, a } = experiment(C.pistonScene(), 300, 6);
  advance(t, 300);
  const m = E.measure(t, a),
    d = m.diagnostics;
  assert.equal(d.first.frame, 180);
  assert.equal(d.first.key, '9/10');
  assert.ok(d.first.fast.energy > D.binding.energy);
  assert.ok(d.first.primary.energy < D.binding.energy);
  near(d.first.actual.time, D.DT);
  assert.deepEqual(d.terminal, { primary: 259, fast: 260, half: 259, actual: 259 });
  const terminal = d.bonds.find((x) => x.frame === 259);
  near(terminal.actual.time, D.binding.duration);
  assert.ok(terminal.actual.bond && !terminal.fast.bond);
  assert.equal(d.metrics.primary.sameFrame, 8);
  assert.equal(d.metrics.fast.sameFrame, 2);
  assert.ok(d.metrics.fast.pressureMAE > 0.5 && d.metrics.fast.strokeMAE > 0.004);
  near(d.metrics.primary.pressureMAE, 0);
  assert.match(R.csv(d, true), /180,9,10,/);
  t.seek(179);
  const earlier = E.measure(t, a).diagnostics;
  assert.equal(earlier.first, null);
  assert.ok(earlier.bonds.every((x) => x.frame <= 179));
  assert.ok(Object.values(earlier.terminal).every((x) => x === null));
  t.seek(259);
  const through = E.measure(t, a).diagnostics;
  assert.equal(through.terminal.fast, null);
  assert.equal(through.terminal.primary, 259);
  t.seek(300);
  assert.deepEqual(E.measure(t, a).diagnostics, d);
});
test('被绝对平面隔开的氢不建立计时，超出训练范围会标记', () => {
  const w = F.scene();
  const a = D.add(w, 'h', { x: -4, y: 0, z: 1 }),
    b = D.add(w, 'h', { x: 4, y: 0, z: 1 });
  assert.equal(R.sample(w, 'refined').outside, 1);
  const wall = D.add(w, 'plane', { x: 0, y: 0, z: 0, ry: 90, separate: 'block' });
  assert.equal(D.blocked(w, a, b), true);
  assert.equal(R.sample(w, 'refined').count, 0);
  wall.separate = 'allow';
  for (let i = 0; i < 4; i++) D.add(w, 'h', { x: i + 0.1, y: 0, z: 1 });
  const s = R.sample(w, 'refined');
  assert.equal(s.count, 15);
  assert.equal(s.pairs.length, 8);
});
test('外部读数逐列按时间与物体编号核对，不接受公式、重复列和模糊单位', () => {
  const example = O.parse('\uFEFFt_s,z_m,x_m\r\n0,1.2,3e-1\r\n0.15,1,-2');
  assert.deepEqual(example.rows[1], { frame: 3, seconds: 0.15, values: [1, -2] });
  for (const s of [
    'height,ms\n1,2',
    'frame,position\n1,2',
    'frame,z_m,z_m\n1,2,2',
    'frame,x_m\n2.1,3',
    'frame,x_m\n0,2\n0,2',
    't_s,z_m\n0.2,1\n0.1,2',
    'frame,x_m\n3,',
    'frame,x_m\n0,=1+1',
    't_s,x_m\n0,Infinity',
    'frame,x_m\n0,0xf',
    'frame,pressure_kPa\n1,-1',
    't_s,x_m\n-1,0',
    'a'.repeat(65537),
    'frame,x_m\n' + Array.from({ length: 721 }, (_, i) => i + ',1').join('\n'),
  ])
    assert.throws(() => O.parse(s));
  const raw = F.record(1);
  for (const patch of [
    { kind: 'other' },
    { source: '  ' },
    { source: 'AA\nBB' },
    { target: 3 },
    { fitGravity: 2 },
    { interpolation: 'cubic' },
    { csv: 'frame,x_m\n1,2' },
  ])
    assert.throws(() => O.bind({ ...raw, ...patch }, F.scene()));
});
test('已知解析解的自由落体对比逐点核对 Hermite 插值、线性差异与原始数据', () => {
  const { t, a } = experiment();
  advance(t, 12);
  for (const id of [1, 2]) {
    const r = F.record(id),
      p = O.compare(r, t, a),
      c = p.channels[0],
      q = O.compare({ ...r, interpolation: 'linear' }, t, a);
    assert.equal(c.used, 10);
    assert.equal(c.skipped, 0);
    near(c.predicted.mae, id === 1 ? 0.0016814885 : 0.0015753065);
    near(p.gravity.estimated, id === 1 ? 9.84160788949332 : 9.86004108146551);
    assert.equal(p.gravity.testMAE < p.gravity.baseMAE, id === 1);
    assert.equal(q.gravity.estimated, p.gravity.estimated);
    assert.notEqual(q.channels[0].simulated.mae, c.simulated.mae);
    for (const s of c.samples) {
      const expected = 1.2 - (9.81 * s.seconds ** 2) / 2;
      near(s.simulated, expected);
      near(s.predicted, expected);
    }
  }
});
test('后半段读数不会参与重力估计，外部对照和拟合都不会回填预测', () => {
  const { t, r, a } = experiment();
  advance(t, 12);
  const ref = F.record(1),
    copyView = structuredClone(t.now);
  const partial = ref.csv
    .split('\n')
    .map((s, i) => (i <= 5 ? s : s.split(',')[0] + ',456'))
    .join('\n');
  const good = O.compare(ref, t, a),
    bad = O.compare({ ...ref, csv: partial }, t, a);
  assert.equal(good.gravity.estimated, bad.gravity.estimated);
  assert.ok(bad.gravity.testMAE > 450);
  t.page.chain.external = { ...ref, csv: partial };
  const m = E.measure(t, a),
    data = K.dataset(t, a, m);
  assert.deepEqual(data.externalHoldout, bad);
  assert.ok(!data.input.external);
  assert.deepEqual(t.now, copyView);
  assert.deepEqual(a, K.project(r));
  assert.equal(t.now.macro.gravity, 9.81);
  t.seek(4);
  const partialRead = E.measure(t, a).external;
  assert.ok(partialRead.channels[0].pending);
  assert.ok(partialRead.gravity.reason);
  assert.equal(partialRead.gravity.estimated, undefined);
  assert.ok(
    partialRead.channels[0].samples
      .filter((s) => s.frame > 4)
      .every((s) => s.simulated === null && s.predicted === null),
  );
});
test('严格跳过跨接触、跨手动修改、超时和达到上限的插值，单独记录原因', () => {
  const { t, a } = experiment();
  advance(t, 12);
  const check = (csv) => O.compare({ ...F.record(1), fitGravity: false, csv }, t, a).channels[0];
  const c = check('t_s,z_m\n0,1.2\n.475,.11\n.60,.2\n1,0');
  assert.deepEqual(
    c.samples.map((x) => x.status),
    ['ok', 'impact', 'ok', 'later'],
  );
  assert.equal(c.used, 2);
  t.seek(6);
  t.change('重力改变', (w) => (w.macro.gravity = 8));
  advance(t, 12);
  assert.equal(check('t_s,z_m\n.28,.8').samples[0].status, 'edit');
  assert.match(O.compare(F.record(1), t, a).gravity.reason, /修改/);
  const f = K.project(K.freeze(t.now, { span: 3, range: false, target: 1 }));
  assert.equal(O.compare(F.record(1), t, f).channels[0].skipped, 10);
  const w = t.states[1];
  w.solverLimited = true;
  assert.equal(check('frame,z_m\n1,2').samples[0].status, 'limit');
});
test('气室取样点不能混合已充气与未充气的压强，空值不填零', () => {
  const { t, a } = experiment(C.pistonScene(), 263, 6, { profile: 'refined' });
  advance(t, 263);
  const src = {
    source: '示例',
    kind: 'reference',
    cell: 5,
    csv: 't_s,pressure_kPa,stroke_m\n12.925,0,0\n12.95,163,0\n13,161,.015',
  };
  const input = O.bind(src, t.states[0]);
  const m = O.compare(input, t, a);
  assert.deepEqual(
    m.channels[0].samples.map((x) => x.status),
    ['jump', 'ok', 'ok'],
  );
  assert.equal(m.channels[1].used, 3);
  assert.equal(m.channels[0].samples[0].predicted, null);
  assert.match(O.csv(m), /jump/);
  assert.throws(() => O.bind({ ...src, cell: 6 }, t.states[0]));
});
test('场景恢复从原始表格重算，忽略伪造的成绩，非法数据在导入时拒绝', () => {
  const { t, a } = experiment();
  advance(t, 12);
  t.page.chain.external = F.record(2);
  const packet = copy(N.packet(t, a));
  packet.chainCheck.external.channels[0].simulated.mae = 999;
  packet.chainCheck.diagnostics.metrics.fast.matched = 300;
  packet.page.chain.external.gravity = { estimated: 1 };
  const p = N.restore(packet),
    v = new N.Tape(p),
    m = E.measure(v, K.project(p.chain.root));
  assert.equal(m.diagnostics.metrics.fast.matched, 2);
  assert.notEqual(m.external.gravity.estimated, 1);
  near(m.external.channels[0].simulated.mae, 0.0015753065);
  assert.match(E.markdown(m, a), /外部测量对照/);
  const damaged = copy(packet);
  damaged.page.chain.external.csv = 't_s,z_m\n2,NaN';
  assert.throws(() => N.restore(damaged));
});
test('新观测与三路核对接口返回同一量纲，默认接口保持兼容', () => {
  const x = call('world_chain', { preset: 'fall', ...options, steps: 12, target: 2 });
  assert.equal(x.external.target, 2);
  assert.equal(x.diagnostics.metrics.length, 3);
  assert.ok(x.external.gravity.testMAE > x.external.gravity.baseMAE);
  const simple = call('world_chain', { steps: 2 });
  assert.ok(!('diagnostics' in simple) && !('external' in simple));
  for (const patch of [
    { profile: 'manual' },
    { resolution: 0.03 },
    { target: 4 },
    { external: { ...F.record(1), source: '' } },
    { external: { ...F.record(1), target: 46 } },
    { external: { ...F.record(1), csv: 't_s,pressure\n0,4' } },
  ])
    assert.throws(() => call('world_chain', { preset: 'fall', steps: 3, ...patch }));
});
