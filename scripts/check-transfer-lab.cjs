'use strict';
// Re-run all preregistered conditions. Only the input questions are read
// before integration. Historical reference values are compared afterwards.
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');
const A = require('../src/live-protocol'),
  B = require('../src/live-builder'),
  IO = require('../src/live-protocol-io');
const E = A.experience,
  N = require('../src/live-notebook'),
  P = require('../src/live-protocol-plan');
const dir = path.join(__dirname, '..', 'examples'),
  version = 'World-Lab-v0.38-';
const file = (name) => path.join(dir, version + name + '.json');
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
function save(name, x) {
  const a = JSON.stringify(x, null, 2) + '\n';
  if (process.argv.includes('--write')) fs.writeFileSync(file(name), a);
  else assert.deepEqual(read(file(name)), JSON.parse(a), name);
}
const round = (x) => (Number.isFinite(x) ? +x.toPrecision(9) : null);
const abs = Math.abs;
function replay(r) {
  assert.ok(r.verified && r.checks.every((c) => c.passed), r.question);
  const t = new N.Tape(N.restore(JSON.parse(JSON.stringify(IO.scene(r)))));
  for (const s of r.stages) {
    while (t.now.frame < s.terminal.frame) t.advance();
    assert.deepEqual(P.snapshot(t.now), s.terminal);
  }
  const checks = IO.physicalChecks(r);
  assert.ok(checks.length >= 6 && checks.every((x) => x.passed && x.relative <= x.tolerance));
  return Math.max(...checks.map((x) => x.relative));
}
function forward(question, frozen) {
  const book = E.read(frozen),
    it = A.run(question, { repair: false, backtrack: false }, null, book);
  let result,
    forecast,
    finishedBaseline = false,
    live = false;
  for (;;) {
    const { done, value: e } = it.next();
    if (done) {
      result = e;
      break;
    }
    if (e.kind === 'probe' && e.label === '定载') finishedBaseline = true;
    if (e.kind === 'transfer' && e.event === 'forecast') {
      assert.ok(finishedBaseline && !live && !forecast);
      assert.equal(E.encode(book), frozen);
      forecast = structuredClone(e.insight);
      assert.ok(forecast.fixed && forecast.target === null && forecast.law.order === 4);
      assert.equal(forecast.observed, undefined);
      assert.equal(forecast.reference?.error, undefined);
    }
    if (finishedBaseline && e.kind === 'integrate') {
      assert.ok(forecast);
      live = true;
    }
  }
  const residual = replay(result);
  const v = result.learning.transfers[0];
  assert.ok(live && v && v.verified);
  assert.equal(v.input, result.probe.input);
  assert.equal(v.forecast, forecast.forecast);
  assert.deepEqual(v.trace, forecast.trace);
  assert.deepEqual(v.reference?.trace, forecast.reference?.trace);
  assert.deepEqual(v.actual, result.stages.at(-1).selected.readings.distance.samples);
  assert.ok(v.sources.every((s) => E.read(frozen).groups.some((g) => g.id === s.id)));
  assert.equal(result.backtracks.length, 0);
  const previous = v.reference;
  if (previous) assert.equal(previous.input, v.input);
  const first = (trace) => v.actual.findIndex((a, i) => abs(a - trace[i]) > v.tolerance);
  assert.equal(first(v.trace), v.first?.step ?? -1);
  if (previous) assert.equal(first(previous.trace), previous.first?.step ?? -1);
  return {
    question,
    material: result.design.conditions[0],
    load: v.input,
    unit: v.axisUnit,
    predicted: v.forecast,
    observed: v.observed,
    absolute: round(abs(v.observed - v.forecast)),
    threeTerm: previous?.forecast ?? null,
    threeTermAbsolute: round(abs(v.observed - previous?.forecast)),
    tolerance: v.tolerance,
    baselineUpdate: !!v.law.baselineFit,
    maximumTraceError: round(abs(v.worst.delta)),
    firstStep: v.first?.step ?? null,
    priorFirstStep: previous?.first?.step ?? null,
    maxBalance: residual,
    frames: result.frames,
  };
}
const source = A.pairs[0][1],
  book = E.empty();
const training = B.complete(A.run(source, {}, null, book));
assert.ok(training.verified);
const frozen = E.encode(book);
const grid = read(file('grid'));
const archived = read(path.join(dir, 'World-Lab-v0.37-evaluation.json')).forward;
assert.equal(archived.length, 27);
assert.equal(grid.conditions.length, 54);
assert.ok(grid.source === 'CO' && grid.tolerance === 0.01);
const questions = archived
  .map((x) => x.question)
  .concat(
    grid.conditions.map(
      (c) =>
        '自主制备 ' +
        c.material +
        '，使用' +
        (c.rig === 'spring'
          ? '弹性拉伸器，静长' +
            c.length +
            ' Å，基线刚度' +
            c.origin +
            ' eV/Å²，固定刚度' +
            c.value +
            ' eV/Å²'
          : '恒力夹具，基线拉力' + c.origin + ' eV/Å，固定拉力' + c.value + ' eV/Å') +
        '，成键后第' +
        c.time +
        ' fs 预测核间距。',
    ),
  );
assert.equal(new Set(questions).size, 81);
const direct = questions.map((q) => forward(q, frozen));
for (const [i, a] of archived.entries()) {
  const b = direct[i];
  assert.equal(a.measured, b.observed);
  assert.ok(
    Number.isFinite(b.threeTerm) && Math.abs(b.threeTerm - a.prediction) < 1e-7,
    a.question,
  );
}
assert.equal(E.encode(book), frozen);
function metrics(cases) {
  const n = cases.length,
    old = cases.filter((c) => c.threeTerm !== null);
  const mae = (arr, f) =>
    arr.length ? round(arr.reduce((s, x) => s + f(x), 0) / arr.length) : null;
  return {
    n,
    within: cases.filter((c) => c.absolute <= c.tolerance).length,
    mae: mae(cases, (c) => c.absolute),
    max: Math.max(...cases.map((c) => c.absolute)),
    traceMax: Math.max(...cases.map((c) => c.maximumTraceError)),
    updates: cases.filter((c) => c.baselineUpdate).length,
    olderAvailable: old.length,
    olderWithin: old.filter((c) => c.threeTermAbsolute <= c.tolerance).length,
    olderMAE: mae(old, (c) => c.threeTermAbsolute),
    balanceMax: Math.max(...cases.map((c) => c.maxBalance)),
  };
}
const key = direct.slice(0, 27).filter((x) => x.threeTermAbsolute > x.tolerance);
assert.equal(key.length, 4);
assert.ok(key.every((x) => x.absolute < 0.00001));
const summary = {
  original: metrics(direct.slice(0, 27)),
  additional: metrics(direct.slice(27)),
  total: metrics(direct),
  byMaterial: {},
};
for (const k of new Set(direct.map((x) => x.material)))
  summary.byMaterial[k] = metrics(direct.filter((x) => x.material === k));
assert.equal(summary.total.within, 81);
console.log('fixed', summary.total);
const primary = A.pairs[12][2],
  matrix = { materials: ['NH', 'CH', 'H2'], loads: [4, 5, 7, 8] };
const pick = A.suggest(primary, {}, matrix);
const sweep = B.complete(A.paired(pick.question, primary, {}, null, E.empty(), matrix));
assert.equal(sweep.sweep.total, 12);
assert.equal(sweep.sweep.within, 12);
assert.deepEqual(IO.read(JSON.stringify(IO.packet(sweep))).grid, matrix);
const batch = {
  source: pick,
  why: IO.sweepLine(sweep.sweep),
  frames: sweep.sweep.frames,
  mainMaxBalance: replay(sweep),
  data: IO.sweepRows(sweep),
};
save('matrix', IO.packet(sweep).input);
// The automatic source is selected afresh for each target. Cross the
// apparatus in both directions at the same time and actuator bounds.
const automatic = [];
for (const material of ['H2', 'OH', 'NH', 'CH', 'C2', 'CN', 'CO', 'O2', 'N2', 'NO']) {
  for (const spring of [false, true]) {
    const q =
      '自主制备 ' +
      material +
      '，使用' +
      (spring
        ? '弹性拉伸器，静长3.1 Å，基线刚度11 eV/Å²，固定刚度3.5 eV/Å²'
        : '恒力夹具，基线拉力28 eV/Å，固定拉力7.5 eV/Å') +
      '，成键后第10.3 fs 预测核间距。';
    const src = A.suggest(q),
      local = E.empty(),
      s = B.complete(A.run(src.question, {}, null, local));
    const trial = forward(q, E.encode(local));
    assert.ok(s.verified && trial.absolute <= trial.tolerance);
    assert.notEqual(s.design.tool, A.plan(q).design.tool);
    assert.notEqual(s.design.conditions[0], material);
    automatic.push({ ...trial, calibration: src.question, trainingFrames: s.frames });
  }
}
summary.automatic = metrics(automatic);
for (const [i, id] of ['nh', 'ch', 'h2-7', 'h2-8', 'magnetic', 'lunar', 'widen'].entries()) {
  const [, x, q] = A.pairs[i + 10];
  save(id, IO.input(q, {}, x));
}
const other = [
  '请设计三维实验，一个电子初速度(0.01,0,0) Å/fs，磁场(32000,-52000,81000) T，13.3 fs后到达(-0.43,0.24,1.06) Å，最后5 fs关断电场。允许安装三角电偏转器，场强上限0.5 V/Å。',
  '请设计三维实验，一个质子初速度(0.01,0,0) Å/fs，磁场(6000,-3000,60000) T，19 fs后到达(0.24,-0.05,1.3) Å，最后9 fs关断电场。允许安装三角电偏转器，场强上限0.5 V/Å。',
  '请设计三维实验，重力 2.45 m/s²下质量2 kg的小球，初速度(0.2,0,2) m/s，4.2秒后到达(4,-2,0.8) m，最后1秒滑行。允许安装三角推力器，推力上限18 N，先按XYZ顺序，允许调整驱动顺序。',
  '自主设计实验，质量1400 g的小球在零重力中，初速度(0,0,0) m/s，4秒后到达(3,-3.1,1.45) m，最后1秒滑行，允许安装矩形推力器，推力上限3 N，脉冲时长0.35秒，允许延长脉冲。',
  '自主制备 NH，使用恒力夹具，基线拉力30 eV/Å，固定拉力4 eV/Å，预加载4 fs后卸载，成键后第11 fs 预测核间距。',
  '自主制备 CH，使用弹性拉伸器，静长2.91 Å，基线刚度10 eV/Å²，固定刚度4 eV/Å²，预加载4.6 fs后卸载，成键后第10.2 fs 预测核间距。',
  '自主制备 H2，使用弹性拉伸器，静长3.01 Å，基线刚度12 eV/Å²，固定刚度3 eV/Å²，成键后第10.9 fs 预测核间距。',
];
const experiments = [];
for (const q of [A.pairs[14][2], A.pairs[15][2], A.pairs[16][2], ...other]) {
  const design = A.suggest(q),
    b = E.empty();
  const r = B.complete(A.paired(design.question, q, {}, null, b));
  const maxBalance = replay(r);
  assert.ok(r.comparison.assisted && r.training.source.verified);
  const v = IO.transfers(r);
  assert.ok(v.length && v.every((a) => a.trace?.length && a.actual?.length === a.trace.length));
  if (r.design.flight) {
    assert.ok(v.length % 3 === 0 && v.slice(-3).every((a) => a.verified));
    assert.ok(r.comparison.warm.trials < r.comparison.cold.trials);
    assert.ok(
      v.flatMap((a) => a.controls).every((c) => abs(c.input) <= r.design.flight.limit + 1e-8),
    );
  } else assert.ok(v[0].fixed && !v[0].mismatch);
  const trials = r.comparison;
  experiments.push({
    question: q,
    source: design.question,
    samples: r.training.samples,
    independent: trials.cold,
    assisted: trials.warm,
    redesign: IO.redesign(r),
    schedules: IO.schedules(r),
    maxBalance,
    predictions: v.map((x) => ({
      key: x.key,
      unit: x.unit,
      estimated: x.forecast,
      measured: x.observed,
      error: x.error,
      goal: x.target,
      step: x.first?.step ?? null,
      worst: x.worst?.delta ?? null,
      passed: x.verified,
    })),
  });
}
const flight = experiments.filter((a) => a.predictions.length > 1);
const count = (rows, k) => rows.reduce((s, x) => s + x[k].trials, 0);
summary.navigation = {
  cases: flight.length,
  replanned: flight.filter((x) => x.schedules.length).length,
  independent: count(flight, 'independent'),
  assisted: count(flight, 'assisted'),
};
save('verification', {
  format: 'world-lab/force-verification-1',
  source,
  intervals: book.groups.find((g) => g.law)?.law?.surface?.points,
  summary,
  key,
  measurements: direct,
  batch,
  automatic,
  experiments,
});
console.log(
  JSON.stringify({
    original: summary.original,
    additional: summary.additional,
    auto: batch.why,
    navigation: summary.navigation,
  }),
);
