'use strict';
// Rebuild the evidence from editable initial states. Stored measurements never
// participate in training, mode selection, integration or the apparatus.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const D = require('../src/live-dynamics.js'),
  L = require('../src/live-chemistry-lab.js');
const I = require('../src/live-isotope.js'),
  M = require('../src/live-modes.js');
const G = require('../src/live-thermal-bridge.js'),
  T = require('../src/live-transfer.js'),
  N = require('../src/live-notebook.js');
const { call } = require('../design/interfaces.cjs');
const request = require('../examples/World-Lab-v0.23-request.json');
const root = path.resolve(__dirname, '..');
const write = process.argv.includes('--write');
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + ' != ' + b);
const round = (v, places = 7) => (typeof v === 'number' ? Number(v.toFixed(places)) : v);
const save = (name, s) => {
  const file = path.join(root, 'examples', 'World-Lab-v0.23-' + name);
  if (write) fs.writeFileSync(file, s, 'utf8');
  const existing = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  if (existing !== s) {
    const expected = existing.split('\n'),
      lines = s.split('\n');
    let i = 0;
    while (i < lines.length && lines[i] === expected[i]) i++;
    throw Error(
      name + ' 第 ' + (i + 1) + ' 行不同，复核后再生成。现值 ' + (lines[i] || '').slice(0, 150),
    );
  }
};
const csv = (name, rows) =>
  save(name + '.csv', rows.map((r) => r.map((v) => round(v) ?? '').join(',')).join('\n') + '\n');
function state(name, steps = 150) {
  const w = L.scene(name);
  for (let i = 0; i < steps; i++) D.step(w);
  return w;
}
const external = call('world_isotope', request);
const { steps, stop, mode, atom, preset, target, T: gasT, work, pressure, device } = request;
const seed = state(preset, steps);
const setup = I.prepare(L.specimen(seed, atom), { target, stop, mode, T: gasT, pressure, work });
const p = N.page('同位素与双缸', setup.w);
p.structureTab = 'isotope';
p.isotopeStudy = setup.study;
const tape = new N.Tape(p);
for (let i = 0; i < stop; i++) tape.advance();
p.isotopeStudy.trained = true;
const blind = I.report(tape);
assert.equal(blind.learning.B.current.actual, null);
p.isotopeStudy.revealed = true;
const { source, observeSteps, ...args } = device;
tape.change('同位素取样', (w) =>
  G.installTwins(w, I.readPage(p), { ...args, T: gasT, outside: pressure }, source),
);
for (let i = 0; i < observeSteps; i++) tape.advance();
const restored = new N.Tape(N.restore(JSON.parse(JSON.stringify(N.packet(tape)))));
const r = I.report(restored);
assert.deepEqual(
  r.rows.filter((v, i) => i % external.every === 0 || i === stop),
  external.rows,
);
assert.deepEqual(r.devices, external.devices);
assert.deepEqual(r.B.measurement, external.B.measurement);
assert.deepEqual(r.learning.B.selection, blind.learning.B.selection);
near(r.shift.nuPct, r.shift.measuredPct, 0.005);
near(r.shift.modulusPct, 0, 1e-5);
assert.equal(r.rows.length, 721);
assert.equal(r.devices[0].rows.length, 61);
const end = r.devices[0].rows.at(-1);
near(end.deltaMm, 22.497898, 0.0001);
assert.equal(r.B.reference.kind, 'fundamental');
save('isotope-trace.csv', I.csv(r, false, 7));
save('isotope-pistons.csv', I.csv(r.devices[0], true, 7));
const named = [
  ['formaldehyde', 150, 1],
  ['exchange', 20, 2],
  ['exchange', 280, 2],
  ['dihydrogen', 150, 5],
];
const ledger = [],
  summaries = [];
function record(group, formula, trainedOn, arm) {
  const s = arm.selection;
  const metrics = T.guardScore(arm.rows);
  summaries.push({
    group,
    formula,
    training: trainedOn,
    inner: s.donors,
    innerWeight: s.innerWeight,
    coverage: s.coverage,
    weight: s.weight,
    summary: metrics,
  });
  ledger.push(
    ...arm.rows.map((o) => ({
      ...o,
      group,
      formula,
      weight: s.weight,
      exclusions: trainedOn.join('+'),
    })),
  );
}
for (const model of [
  ...Object.keys(T.standards).map(T.standard),
  ...named.map(([name, n, id]) => M.calculate(state(name, n), id)),
]) {
  const fit = T.fit(model);
  assert.ok(!fit.trainedOn.includes(model.formula));
  const before = T.review(model, fit, 700, 101.325, false);
  const result = T.review(model, fit, 700, 101.325, true);
  assert.deepEqual(before.selection, result.selection);
  assert.equal(before.rows.length, 0);
  record(
    Object.hasOwn(T.standards, model.formula) ? 'standard' : 'extra',
    model.formula,
    fit.trainedOn,
    result,
  );
}
const hydrogen = L.specimen(state('dihydrogen'), 5);
const isotopes = [
  r,
  ...[
    [1, 2],
    [2, 2],
  ].map((target) => I.run(hydrogen, { target, stop }, true, true)),
];
const independent = [
  [37.19, 40.57, 45.4],
  [29.28, 29.6, 30.71],
  [29.36, 30.01, 31.64],
];
const frequencies = [
  [
    'isotopologue',
    'mode_A',
    'mode_B',
    'overlap2',
    'ambiguous',
    'nu_A_cm-1',
    'nu_B_cm-1',
    'shift_pct',
    'nu_B_trace_cm-1',
    'comparison',
    'nu_B_reference_cm-1',
    'deviation_pct',
  ],
];
for (const [i, report] of isotopes.entries()) {
  const { B, learning, matched } = report;
  const expected = independent[i];
  assert.ok(!learning.trainedOn.includes(B.formula));
  // SI database table rounded independently of the coefficients, low branch
  // at 1000 K for HD and D2. These values only check transcription.
  [0, 2, 5].forEach((j, k) => near(learning.B.rows[j].actual, expected[k], 0.0051));
  record('isotope', B.label, learning.trainedOn, learning.B);
  for (const m of matched)
    frequencies.push([
      B.label,
      m.i,
      m.j,
      m.overlap,
      m.ambiguous,
      m.light,
      m.heavy,
      m.shiftPct,
      m.j === B.mode ? B.measurement.nu : null,
      B.reference.kind,
      B.reference.bands[m.j],
      B.reference.errorPct[m.j],
    ]);
}
csv('bands', frequencies);
csv('validation', [
  [
    'group',
    'formula',
    'T_K',
    'training_set',
    'weight',
    'field',
    'learned',
    'guarded',
    'reference',
    'field_error',
    'learned_error',
    'guarded_error',
  ],
  ...ledger.map((o) => [
    o.group,
    o.formula,
    o.T,
    o.exclusions,
    o.weight,
    o.field,
    o.learned,
    o.guarded,
    o.actual,
    o.fieldError,
    o.learnedError,
    o.guardedError,
  ]),
]);
const scores = {};
for (const group of ['standard', 'extra', 'prior', 'isotope']) {
  const rows = ledger.filter((o) =>
    group === 'prior' ? o.group !== 'isotope' : o.group === group,
  );
  scores[group] = T.guardScore(rows);
}
assert.equal(scores.prior.points, 60);
assert.equal(scores.isotope.points, 18);
near(scores.prior.guarded, 0.289409);
assert.ok(scores.isotope.guarded > scores.isotope.learned);
assert.equal(blind.followup, null);
assert.deepEqual(r.followup, external.followup);
const repeats = [];
const retest = { preset, steps, atom, target, stop, mode, work, T: gasT, pressure, reveal: true };
let hint = r.followup;
for (const field of ['mode', 'work']) {
  assert.equal(hint.field, field);
  retest[field] = hint.value;
  const observation = call('world_isotope', retest);
  const b = observation.B;
  repeats.push({
    field,
    value: hint.value,
    Bmode: b.mode,
    nu: b.nu,
    trace: b.measurement.nu,
    cycles: b.measurement.cycles,
    traceVsModelPct: b.errorPct,
    reference: b.reference.bands[b.mode],
  });
  hint = observation.followup;
}
assert.ok(Math.abs(repeats[1].traceVsModelPct) < Math.abs(repeats[0].traceVsModelPct));
const evidence = {
  version: r.version,
  request,
  selected: r.selected,
  shift: r.shift,
  followup: r.followup,
  repeats,
  gasAt3s: end,
  A: r.A.measurement,
  B: r.B.measurement,
  units: 'cm^-1, fs, J/(mol K), m, J, kPa',
  scores,
  summaries,
};
save('audit.json', JSON.stringify(evidence, (_, v) => round(v), 2) + '\n');
console.table(
  Object.entries(scores).map(([group, x]) => ({
    group,
    points: x.points,
    field: round(x.field),
    learned: round(x.learned),
    guarded: round(x.guarded),
    wins: x.winsOverLearned,
    ties: x.tiesWithLearned,
    losses: x.points - x.winsOverLearned - x.tiesWithLearned,
  })),
);
console.log(
  'v0.23 · 核对',
  r.rows.length,
  '个投影点、',
  r.devices[0].rows.length,
  '个气缸时刻、',
  ledger.length,
  '个热容点、',
  frequencies.length - 1,
  '个光谱频率，时间轴、存档与接口一致。',
);
