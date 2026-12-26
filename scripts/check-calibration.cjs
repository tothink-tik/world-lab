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
const request = require('../examples/World-Lab-v0.24-request.json');
const root = path.resolve(__dirname, '..');
const write = process.argv.includes('--write');
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + ' != ' + b);
const round = (v, places = 7) => (typeof v === 'number' ? Number(v.toFixed(places)) : v);
const save = (name, s) => {
  const file = path.join(root, 'examples', 'World-Lab-v0.24-' + name);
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

// Run the API and a genuine page separately. Sources and parameter requests,
// not already optimized figures, pass through notebook save and restore.
const {
  steps,
  preset,
  atom,
  target,
  stop,
  mode,
  T: temp,
  pressure,
  work,
  device,
  calibration,
} = request;
const raw = L.specimen(state(preset, steps), atom);
const options = { mode, stop, work, T: temp, pressure, target };
const external = call('world_isotope', request);
const setup = I.prepare(raw, options, calibration);
const p = N.page('光谱校准复验', setup.w);
p.isotopeStudy = setup.study;
p.structureTab = 'isotope';
const tape = new N.Tape(p);
for (let i = 0; i < stop; i++) tape.advance();
p.isotopeStudy.trained = true;
const blind = I.report(tape);
assert.equal(blind.B.reference, null);
assert.equal(blind.calibration.maeBefore, null);
assert.equal(blind.calibration.cp.reference, null);
assert.equal(blind.learning.B.current.actual, null);
assert.equal(blind.followup, null);
p.isotopeStudy.revealed = true;
const { source, observeSteps, ...args } = device;
tape.change('同种气体双缸', (w) =>
  G.installTwins(w, I.readPage(p), { T: temp, outside: pressure, ...args }, source),
);
for (let i = 0; i < observeSteps; i++) tape.advance();
const copy = new N.Tape(N.restore(JSON.parse(JSON.stringify(N.packet(tape)))));
const page = I.report(copy);
assert.deepEqual(page.rows, blind.rows);
assert.deepEqual(page.devices, external.devices);
assert.deepEqual(page.calibration, external.calibration);
assert.deepEqual(page.calibration.params, blind.calibration.params);
assert.deepEqual(
  page.rows.filter((x, i) => i % request.every === 0 || i === stop),
  external.rows,
);
assert.deepEqual(page.learning.B.selection, blind.learning.B.selection);
assert.equal(page.rows.length, 721);
const c = page.calibration,
  d = page.devices[0],
  end = d.rows.at(-1);
assert.equal(d.method, 'calibration');
assert.equal(d.rows.length, 61);
near(c.measurement.nu, 1369.815865, 0.00001);
near(page.B.measurement.nu, 1161.80204, 0.00001);
near(c.maeBefore, 149.720975);
near(c.maeAfter, 25.242035);
near(d.peaks.deltaMm.seconds, 2.4);
near(d.peaks.deltaMm.value, 6.404465, 0.00001);
near(end.deltaMm, 4.466045);
near(end.deltaJ, 0.452791);
save('motion.csv', I.csv(page, false, 7));
save('cylinders.csv', I.csv(d, true, 7));
save('spectrum.csv', I.calibrationCSV(page, 7));
save('heat.csv', I.heatCSV(page, 7));
const { rows: motion, devices, learning, sample, ...head } = page;
const { A, B } = head;
const compact = (arm) => ({
  label: arm.label,
  mode: arm.mode,
  spectrum: arm.spectrum,
  measurement: arm.measurement,
  reference: arm.reference,
});
const json = (name, obj) =>
  save(name + '.json', JSON.stringify(obj, (k, v) => round(v, 7), 2) + '\n');
json('result', {
  ...head,
  A: compact(A),
  B: compact(B),
  request,
  devices: devices.map(({ rows, ...x }) => ({ ...x, start: rows[0], end: rows.at(-1) })),
  heatLearning: {
    trainedOn: learning.trainedOn,
    beta: learning.beta,
    A: learning.A.summary,
    B: learning.B.summary,
  },
});
const cross = [
  ...Object.values(T.standards).map((preset) => [preset, 150, 1]),
  ['formaldehyde', 150, 1],
  ['exchange', 20, 2],
  ['exchange', 280, 2],
  ['dihydrogen', 150, 5],
];
const varying = [
  ['water', 150, 1, [16, 2, 2]],
  ['water', 150, 1, [16, 1, 2]],
  ['ammonia', 150, 1, [14, 2, 2, 2]],
  ['methane', 150, 1, [12, 2, 2, 2, 2]],
  ['dihydrogen', 150, 5, [1, 2]],
  ['dihydrogen', 150, 5, [2, 2]],
];
const ledger = [],
  bands = [],
  folds = [];
const mean = (rows, f) => (rows.length ? rows.reduce((s, x) => s + f(x), 0) / rows.length : null);
function record(group, [scene, n, id, masses]) {
  const specimen = L.specimen(state(scene, n), id);
  const target = masses || specimen.atoms.map((o) => D.chemistry.Nu.light(o.k));
  const formula = L.read(specimen).group.formula;
  const cfg = {
    source: group === 'isotope' ? 'light' : 'others',
    kind: formula === 'H2' && masses ? 'harmonic' : 'fundamental',
  };
  const s = I.prepare(specimen, { mode: 0, target }, cfg);
  const unscored = I.summarize(s, { rows: [], edited: null }, false);
  assert.equal(unscored.B.reference, null);
  assert.equal(unscored.calibration.maeAfter, null);
  const beforeLearn = I.learn(s, null, false);
  assert.equal(beforeLearn.B.current.actual, null);
  assert.deepEqual(beforeLearn.B.rows, []);
  const { calibration: c, B: b } = I.summarize(s, { rows: [], edited: null }, true);
  const learned = I.learn(s, null, true);
  near(c.cp.residual, 0, 1e-9);
  const training = c.training.map((t) => t.formula);
  assert.deepEqual(learned.B.selection, beforeLearn.B.selection);
  assert.deepEqual(unscored.calibration.params, c.params);
  assert.ok(!learned.trainedOn.includes(formula));
  if (cfg.source === 'others') assert.ok(!training.includes(formula));
  else assert.deepEqual(training, [formula]);
  assert.ok(b.reference);
  const label = b.label;
  for (const [i, v] of b.spectrum.entries()) {
    const ref = b.reference.bands[i];
    bands.push({
      group,
      formula,
      label,
      kind: cfg.kind,
      rank: i + 1,
      before: c.before[i],
      after: v,
      reference: ref,
      beforeError: c.before[i] - ref,
      afterError: v - ref,
    });
  }
  const heat = learned.B.rows.map((row) => {
    const before = M.Law.state(s.calibration.base.arms[1].model, row.T).cp;
    const after = M.Law.state(s.arms[1].model, row.T).cp;
    near(before, row.field, 1e-9);
    near(after, c.cp.series.find((x) => x.T === row.T).after, 1e-9);
    // Counterexample only. This intentionally stacks a correction trained on
    // default fields onto the fitted potential. It is not a device option.
    const m = s.arms[1].model;
    const stacked = M.Law.state({ ...m, spectrum: T.correct(m, learned.beta) }, row.T).cp;
    return {
      group,
      formula,
      label,
      T: row.T,
      before,
      after,
      learned: row.learned,
      guarded: row.guarded,
      stacked,
      actual: row.actual,
    };
  });
  ledger.push(...heat);
  const heatScore = Object.fromEntries(
    ['before', 'after', 'learned', 'guarded', 'stacked'].map((k) => [
      k,
      mean(heat, (r) => Math.abs(r[k] - r.actual)),
    ]),
  );
  folds.push({
    group,
    scene,
    n,
    id,
    target,
    formula,
    label,
    kind: cfg.kind,
    role: c.role,
    training,
    trainedForCp: learned.trainedOn,
    params: c.params,
    reference: b.reference.source,
    spectrum: { count: b.spectrum.length, before: c.maeBefore, after: c.maeAfter },
    cp: {
      count: heat.length,
      url: learned.B.source,
      naturalProxy: learned.B.naturalProxy,
      ...heatScore,
    },
  });
}
for (const row of cross) record('family', row);
for (const row of varying) {
  record('isotope', row);
  record('unseen-family-isotope', row);
}
function data(name, rows) {
  const keys = Object.keys(rows[0]);
  csv(name, [keys, ...rows.map((r) => keys.map((k) => r[k]))]);
}
data('holdout-bands', bands);
data('holdout-heat', ledger);
const scores = {};
for (const group of ['family', 'isotope', 'unseen-family-isotope']) {
  const items = folds.filter((x) => x.group === group);
  const spectral = bands.filter((x) => x.group === group),
    heat = ledger.filter((x) => x.group === group);
  const spectrum = {
    count: spectral.length,
    maeBefore: mean(spectral, (r) => Math.abs(r.beforeError)),
    maeAfter: mean(spectral, (r) => Math.abs(r.afterError)),
    improved: spectral.filter((r) => Math.abs(r.afterError) < Math.abs(r.beforeError)).length,
    substances: items.length,
    improvedSubstances: items.filter((x) => x.spectrum.after < x.spectrum.before).length,
  };
  const cp = {
    count: heat.length,
    ...Object.fromEntries(
      ['before', 'after', 'learned', 'guarded', 'stacked'].map((k) => [
        k,
        mean(heat, (r) => Math.abs(r[k] - r.actual)),
      ]),
    ),
    improved: heat.filter((x) => Math.abs(x.after - x.actual) < Math.abs(x.before - x.actual))
      .length,
  };
  scores[group] = { spectrum, cp };
}
assert.equal(scores.family.cp.count, 60);
assert.equal(scores.isotope.cp.count, 24);
assert.equal(scores.isotope.spectrum.count, 23);
assert.equal(scores['unseen-family-isotope'].spectrum.count, 23);
assert.equal(scores.family.spectrum.substances, 10);
assert.equal(folds.length, 22);
assert.ok(folds.some((x) => x.spectrum.after > x.spectrum.before));
assert.ok(folds.some((x) => x.cp.after > x.cp.before));
json('holdout', { scores, folds });
console.log(
  'v0.24 · 复算',
  page.rows.length,
  '个三路轨迹点，',
  d.rows.length,
  '个双缸读数，',
  folds.length,
  '组光谱复验，',
  bands.length,
  '条谱线，',
  ledger.length,
  '个热容对照。',
);
console.log(
  'D₂O 全谱平均绝对误差',
  round(c.maeBefore, 4),
  '→',
  round(c.maeAfter, 4),
  'cm⁻¹ · 双缸峰值',
  round(d.peaks.deltaMm.value, 5),
  'mm',
);
