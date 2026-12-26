'use strict';
// Rebuild the evidence from editable initial states. Stored measurements never
// participate in training, mode selection, integration or the apparatus.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const D = require('../src/live-dynamics.js'),
  L = require('../src/live-chemistry-lab.js');
const I = require('../src/live-isotope.js'),
  Heat = require('../src/live-calorimetry.js');
const G = require('../src/live-thermal-bridge.js'),
  T = require('../src/live-transfer.js'),
  N = require('../src/live-notebook.js');
const { call } = require('../design/interfaces.cjs');
const E = require('../src/live-electric.js');
const prospective = require('./forecast-transfer.cjs');
const frozenFile = require('../examples/World-Lab-v0.25-forecast.json');
// --write never replaces the prospective predictions.
assert.deepEqual(prospective.forecast(), frozenFile);
const request = require('../examples/World-Lab-v0.25-request.json');
const root = path.resolve(__dirname, '..');
const write = process.argv.includes('--write');
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + ' != ' + b);
const round = (v, places = 7) => (typeof v === 'number' ? Number(v.toFixed(places)) : v);
const save = (name, s) => {
  const file = path.join(root, 'examples', 'World-Lab-v0.25-' + name);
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
I.setHeating(setup, request.heating);
I.setProbe(setup, request.probe);
const p = N.page('跨物质推演复验', setup.w);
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
assert.equal(blind.heating.end.reference, null);
assert.equal(blind.heating.summary, null);
assert.ok(blind.heating.rows.every((r) => !r.reference));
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
assert.deepEqual(page.heating, external.heating);
assert.deepEqual(page.electric, external.electric);
assert.equal(blind.electric.reference, null);
assert.deepEqual(blind.electric.learning, page.electric.learning);
assert.ok(page.calibration.transfer.liveControl);
assert.ok(page.rows.every((r) => r.A === r.B0));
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
near(c.measurement.nu, page.A.measurement.nu);
near(page.A.measurement.nu, page.A.nu, 4);
near(page.B.measurement.nu, page.B.nu, 4);
near(d.peaks.deltaMm.seconds, 2.35);
near(d.peaks.deltaMm.value, 10.52825, 0.0001);
near(end.deltaMm, 6.97649, 0.0001);
near(page.heating.end.field.endT, 889.54129, 0.0001);
near(page.heating.end.reference.endT, 889.23325, 0.0001);
save('electric-training.csv', E.csv(page.electric));
save('properties.csv', Heat.csv(page.heating, 7));
save('isobaric.csv', Heat.processCSV(page.heating, 7));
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

const challenge = ['amino', 'formyl', 'monoxide', 'methylidyne'].map((x) => [x, 150, 1]);
const keys = ['raw', 'field', 'learned', 'recommended'];
const scores = {},
  folds = [],
  electricRows = [],
  bands = [],
  ledger = [],
  endpoints = [],
  interpolation = [];
const mean = (rows, f) => (rows.length ? rows.reduce((s, x) => s + f(x), 0) / rows.length : null);
const obj = (ks, fn) => Object.fromEntries(ks.map((k) => [k, fn(k)]));
function metric(rows, read = (x, k) => x[k], sources = keys) {
  return {
    count: rows.length,
    ...obj(sources, (k) => mean(rows, (x) => Math.abs(read(x, k) - read(x, 'reference')))),
  };
}
function record(group, [scene, n, id, nuclides]) {
  const raw = L.specimen(state(scene, n), id);
  const target = nuclides || raw.atoms.map((o) => D.chemistry.Nu.light(o.k));
  const formula = L.read(raw).group.formula;
  const kind = formula === 'H2' && nuclides ? 'harmonic' : 'fundamental';
  const pool = group === 'core' ? 'core' : 'extended';
  const cfg = { source: 'transfer', pool, kind };
  const opt = { mode: 0, target };
  const s = I.prepare(raw, opt, cfg);
  const noTrack = { rows: [], edited: null };
  const frozen = I.summarize(s, noTrack, false);
  const legacy = I.prepare(raw, opt, { source: 'others', kind });
  const global = I.summarize(legacy, noTrack, false);
  const baseline = I.learn(s, null, false);
  const subgrid = Heat.prepare(s);
  const lane = (k) => (k === 'recommended' ? frozen.heating.meta.recommended : k);
  const steps = [575, 675, 775, 875, 975];
  const cpOffGrid = steps.map((T) => ({
    T,
    ...obj(keys, (k) => subgrid.paths[lane(k)](500, T).cp),
  }));
  assert.equal(frozen.B.reference, null);
  assert.equal(frozen.heating.end.reference, null);
  assert.equal(frozen.calibration.maeAfter, null);
  assert.equal(global.B.reference, null);
  assert.equal(baseline.B.current.actual, null);
  const { calibration: c, B: b, heating: h } = I.summarize(s, noTrack, true);
  const g = I.learn(s, null, true);
  assert.deepEqual(g.B.selection, baseline.B.selection);
  assert.deepEqual(frozen.calibration.params, c.params);
  near(c.cp.residual, 0, 1e-9);
  assert.deepEqual(frozen.heating.meta, h.meta);
  assert.ok(
    frozen.calibration.geometry.rows.every((x) => x.reference === null && x.delta === null),
  );
  assert.ok(c.geometry.rows.every((x) => Number.isFinite(x.value)));
  for (const k of keys) assert.deepEqual(frozen.heating.end[lane(k)], h.end[lane(k)]);
  const spectralSources = c.training.map((t) => t.formula);
  const thermalSources = h.meta.thermalSources;
  for (const a of [
    spectralSources,
    thermalSources,
    h.meta.inner,
    h.meta.correction.sources.map((x) => x.formula),
    global.calibration.training.map((x) => x.formula),
  ])
    assert.ok(!a.includes(formula));
  assert.ok(b.reference);
  const tag = { group, formula, label: b.label };
  const e = I.probe(s, undefined, true);
  assert.equal(frozen.electric.reference, null);
  assert.deepEqual(e.learning, frozen.electric.learning);
  assert.ok(e.learning.rows.every((x) => x.formula !== formula));
  assert.ok(e.measurement.stable);
  assert.ok(Math.abs(e.field.net) < 1e-8);
  const electric = {
    ...tag,
    raw: e.measurement.alpha,
    perAtom: e.learning.trained?.perAtom ?? null,
    learned: e.learning.trained?.predicted ?? null,
    reference: e.reference?.alpha ?? null,
    dipole: e.field.dipole,
    dipoleReference: e.reference?.dipole ?? null,
    source: e.learning.rows.map((x) => x.formula).join('+'),
    matrixStep: e.measurement.step,
    stepChange: e.measurement.diff,
    asymmetry: e.measurement.skew,
  };
  electricRows.push(electric);
  const spectra = b.spectrum.map((v, i) => ({
    ...tag,
    kind,
    rank: i + 1,
    raw: c.before[i],
    global6: global.B.spectrum[i],
    field: v,
    reference: b.reference.bands[i],
  }));
  bands.push(...spectra);
  const rows = h.rows
    .filter((x) => x.reference != null)
    .map((x, i) => {
      near(x.raw.cp, g.B.rows[i].field, 1e-9);
      near(x.reference.cp, g.B.rows[i].actual, 1e-9);
      near(x.field.cp, c.cp.series[i].after, 1e-9);
      return {
        ...tag,
        T: x.T,
        ...obj(keys, (k) => x[lane(k)].cp),
        guarded: g.B.rows[i].guarded,
        reference: x.reference.cp,
        ...obj(
          ['h', 's'].flatMap((u) => [...keys, 'reference'].map((k) => u + '_' + k)),
          (name) => {
            const [u, k] = name.split('_');
            return x[lane(k)][u];
          },
        ),
      };
    });
  ledger.push(...rows);
  const off = rows.length
    ? cpOffGrid.map((o) => ({
        ...tag,
        ...o,
        reference: Heat.reference(s.arms[1].model, o.T).value,
      }))
    : [];
  interpolation.push(...off);
  const equilibrium = h.end.reference
    ? [{ ...tag, ...obj([...keys, 'reference'], (k) => h.end[lane(k)].endT) }]
    : [];
  endpoints.push(...equilibrium);
  for (const v of Object.values(h.end)) if (v) near(v.closure, 0, 1e-8);
  const spec = metric(spectra, undefined, ['raw', 'global6', 'field']);
  near(spec.field, c.maeAfter);
  const cp = metric(rows, undefined, [...keys, 'guarded']);
  if (rows.length) near(cp.learned, h.summary.cp.learned);
  folds.push({
    ...tag,
    scene,
    n,
    id,
    target,
    kind,
    pool,
    spectralSources,
    thermalSources,
    inner: h.meta.inner,
    thermalWeight: h.meta.thermalWeight,
    recommended: h.meta.recommended,
    coverage: h.meta.support,
    field: c.params,
    electric,
    geometry: c.geometry,
    spectrum: spec,
    cp,
    cpOffGrid: metric(off),
    endT: metric(equilibrium),
    naturalProxy: h.naturalProxy,
    source: b.reference.source,
    thermalSource: h.url,
  });
}
function data(name, rows) {
  const labels = Object.keys(rows[0]);
  csv(name, [labels, ...rows.map((r) => labels.map((k) => r[k]))]);
}
function change(rows, read, before, after) {
  const cmp = rows
    .map((r) => read(r))
    .filter((r) => r.count > 0)
    .map((r) => r[before] - r[after]);
  const better = cmp.filter((x) => x > 1e-7).length;
  const worse = cmp.filter((x) => x < -1e-7).length;
  return { better, tie: cmp.length - better - worse, worse };
}
for (const [group, input] of Object.entries({
  core: cross,
  extended: cross,
  challenge,
  isotope: varying,
  prospective: prospective.presets.map((k) => [k, 150, 1]),
})) {
  for (const row of input) record(group, row);
  const pick = (a) => a.filter((x) => x.group === group);
  const species = pick(folds),
    thermal = pick(ledger);
  const differences = thermal.filter((x) => x.T > 500);
  const scoresFor = metric(pick(bands), undefined, ['raw', 'global6', 'field']);
  const pol = pick(electricRows).filter((x) => x.reference != null && x.learned != null);
  const dipoles = pick(electricRows).filter((x) => x.dipoleReference != null);
  scores[group] = {
    polarizability: {
      ...metric(pol, undefined, ['raw', 'perAtom', 'learned']),
      improved: pol.filter((x) => Math.abs(x.raw - x.reference) > Math.abs(x.learned - x.reference))
        .length,
    },
    dipole: {
      count: dipoles.length,
      mae: mean(dipoles, (x) => Math.abs(x.dipole - x.dipoleReference)),
    },
    cases: species.length,
    spectrum: { ...scoresFor, byMaterial: change(species, (x) => x.spectrum, 'raw', 'field') },
    cp: {
      ...metric(thermal, undefined, [...keys, 'guarded']),
      byMaterial: change(species, (x) => x.cp, 'raw', 'recommended'),
      vsField: change(species, (x) => x.cp, 'field', 'recommended'),
    },
    cpOffGrid: metric(pick(interpolation)),
    deltaH: metric(differences, (x, k) => x['h_' + k]),
    deltaS: metric(differences, (x, k) => x['s_' + k]),
    endT: metric(pick(endpoints)),
  };
}
assert.equal(folds.length, 32);
assert.equal(scores.prospective.spectrum.count, 9);
assert.equal(scores.prospective.cp.count, 12);
for (const f of frozenFile.outputs) {
  const r = folds.find((q) => q.group === 'prospective' && q.formula === f.formula);
  assert.equal(r.recommended, f.route);
  near(r.electric.learned, f.alpha, 0.00001);
  const spectrum = bands.filter((q) => q.group === 'prospective' && q.formula === f.formula);
  spectrum.forEach((d, i) => near(d.field, f.predictedSpectrum[i], 0.00001));
  const results = ledger.filter((q) => q.group === 'prospective' && q.formula === f.formula);
  const final = endpoints.find((q) => q.group === 'prospective' && q.formula === f.formula);
  for (const k of ['raw', 'field', 'learned']) {
    results.forEach((d, i) => near(d[k], f.cp[i][k], 0.00001));
    near(final[k], f.endT[k], 0.00001);
  }
}
assert.equal(scores.extended.spectrum.count, 33);
assert.equal(scores.extended.cp.count, 60);
assert.equal(scores.extended.cpOffGrid.count, 50);
assert.equal(scores.extended.endT.count, 10);
assert.equal(scores.challenge.spectrum.count, 8);
assert.equal(scores.challenge.cp.count, 24);
assert.equal(scores.isotope.spectrum.count, 23);
assert.equal(scores.isotope.cp.count, 24);
assert.equal(scores.isotope.endT.count, 4);
assert.ok(folds.some((x) => x.cp.count && x.cp.learned > x.cp.field));
assert.ok(folds.some((x) => x.cp.count && x.cp.learned > x.cp.raw));
assert.equal(scores.extended.polarizability.count, 8);
assert.equal(scores.challenge.polarizability.count, 1);
assert.equal(scores.isotope.polarizability.count, 0);
assert.ok(scores.extended.polarizability.learned < scores.extended.polarizability.perAtom);
assert.ok(
  electricRows.some(
    (x) => x.reference != null && Math.abs(x.learned - x.reference) > Math.abs(x.raw - x.reference),
  ),
);
data('electric', electricRows);
data('holdout-bands', bands);
data('holdout-properties', ledger);
data('off-grid', interpolation);
data('endpoints', endpoints);
json('holdout', { conditions: request.heating, scores, folds });
console.log(
  'v0.25 · 复算',
  page.rows.length,
  '个振动轨迹点，',
  d.rows.length,
  '个双缸读数，',
  folds.length,
  '组对照，',
  bands.length,
  '条谱线，',
  ledger.length,
  '个网格热容和',
  interpolation.length,
  '个插值温度。',
);
const alpha = scores.extended.polarizability;
console.log(
  '极化率体积，原模型 / 每原子均值 / 跨物质回归',
  round(alpha.raw, 4),
  round(alpha.perAtom, 4),
  round(alpha.learned, 4),
  'Å³，改善',
  alpha.improved,
  '/',
  alpha.count,
);
for (const [k, { spectrum: a, cp: b, endT: c }] of Object.entries(scores))
  console.log(
    k,
    '谱线',
    round(a.raw, 3),
    '→',
    round(a.field, 3),
    'cm⁻¹ · Cp 原始 / 结构 / 联合 / 推荐',
    round(b.raw, 4),
    '→',
    round(b.field, 4),
    '→',
    round(b.learned, 4),
    '→',
    round(b.recommended, 4),
    'J/(mol·K) · 终温',
    round(c.raw, 3),
    '→',
    round(c.recommended, 3),
    'K',
  );
