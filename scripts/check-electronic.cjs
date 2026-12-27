'use strict';
// End-to-end held-out comparisons. Validate the frozen prediction BEFORE
// accessing any reference for the query. This is a retrospective regression
// set, not a prospective prediction challenge.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const D = require('../src/live-dynamics.js');
const L = require('../src/live-chemistry-lab.js');
const I = require('../src/live-isotope.js');
const E = require('../src/live-electronic.js');
const Audit = require('../src/live-electronic-audit.js');
const Q = D.chemistry;
const X = require('../src/live-field-transfer.js');
const legacy = require('../examples/World-Lab-v0.25-holdout.json');
const root = path.resolve(__dirname, '../examples');
const write = process.argv.includes('--write');
const old = fs
  .readFileSync(path.join(root, 'World-Lab-v0.25-forecast.json'), 'utf8')
  .replace(/\r\n/g, '\n');
assert.equal(
  createHash('sha256').update(old).digest('hex'),
  '48ca3a20eea2e1aca4fc7dd92d69a68b70740e1ad7385d02092628333914b18b',
);
const round = (v, p = 5) => (typeof v === 'number' ? Number(v.toFixed(p)) : v);
const near = (x, y, t = 2e-5) =>
  assert.ok(Number.isFinite(x) && Math.abs(x - y) < t, x + ' vs ' + y);
function save(file, data) {
  const target = path.join(root, 'World-Lab-v0.28-' + file);
  if (write) fs.writeFileSync(target, data, 'utf8');
  const existing = fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n');
  if (existing !== data) {
    const x = existing.split('\n'),
      y = data.split('\n');
    const i = y.findIndex((line, j) => line !== x[j]);
    throw Error(file + ' 第 ' + (i + 1) + ' 行不同，请先核实差异。' + String(y[i]).slice(0, 140));
  }
}
const cases = [
  ['water', 150, 1],
  ['methane', 150, 1],
  ['ammonia', 150, 1],
  ['carbon', 150, 1],
  ['oxygen', 150, 1],
  ['nitrogen', 150, 1],
  ['formaldehyde', 150, 1],
  ['exchange', 20, 2],
  ['exchange', 280, 2],
  ['dihydrogen', 150, 5],
  ['amino', 150, 1],
  ['formyl', 150, 1],
  ['monoxide', 150, 1],
  ['methylidyne', 150, 1],
  ['methylene', 150, 1],
  ['methyl', 150, 1],
  ['nitric', 150, 1],
  ['nitro', 150, 1],
  ['methylene', 150, 1, 1],
];
const profile = { source: 'transfer', kind: 'fundamental', pool: 'extended' };
const motions = [],
  angular = [],
  all = [],
  secondary = [];
function run(scene, steps, id, spin = 0) {
  const w = L.scene(scene);
  for (let i = 0; i < steps; i++) D.step(w);
  const sample = L.specimen(w, id);
  const formula = L.read(sample).group.formula;
  const opt = { mode: 0, stop: 2100, target: sample.atoms.map((a) => Q.Nu.light(a.k)) };
  const setup = I.prepare(sample, opt, { ...profile, spin });
  const provisional = I.summarize(setup, { rows: [], edited: null }, false);
  const f = provisional.electric.electronic;
  assert.equal(provisional.B.reference, null);
  assert.equal(provisional.electric.reference, null);
  assert.equal(provisional.heating.end.reference, null);
  assert.equal(f.reference, null);
  assert.ok(f.polar?.stable, formula + ' 三轴响应未收敛');
  assert.ok(f.dipole.diffuse, formula + ' 电子场计算不全');
  if (f.dipole.weak) {
    assert.equal(f.mu.rows.length, 0);
    assert.equal(f.mu.use, false);
    assert.ok(f.dipole.weak.cluster);
    assert.ok(f.dipole.weak.expanded && f.dipole.pair);
    assert.ok(f.dipole.weak.bases.length === 2 && f.dipole.weak.spread > 0);
    assert.ok(f.dipole.pair.s2 < 1e-9 && f.dipole.pair.residual < 1e-10);
    assert.equal(f.reference, null);
    assert.equal(f.dipole.weakIssue, null);
    near(f.field.magnitude, f.dipole.pair.magnitude);
    assert.equal(f.field.method, 'pair');
    assert.ok(f.field.momentS2 < 1e-9 && f.dipole.pair.expanded?.maxS2 < 1e-9);
  }
  for (const rows of [
    f.alpha.rows,
    provisional.calibration.transfer.donors,
    ...(f.dipole.weak ? [] : [f.mu.rows]),
  ]) {
    assert.ok(
      rows.length > 0 && rows.every((d) => d.formula !== formula && X.library.includes(d.formula)),
    );
  }
  const { atoms, alpha, beta, multiplicity } = f.state;
  near(
    atoms.reduce((s, a) => s + a.spin, 0),
    alpha - beta,
    1e-6,
  );
  near(
    atoms.reduce((s, a) => s + a.charge, 0),
    0,
    1e-6,
  );
  assert.equal(alpha - beta + 1, multiplicity);
  assert.equal(alpha + beta, f.rank.electrons);
  assert.ok(Q.valid(setup.w));
  const before = I.prepare(sample, opt, profile);
  const base = I.probe(before, undefined, false);
  const observe = structuredClone(setup.w);
  const rows = [I.samplePoint(observe, setup.arms)];
  for (let i = 0; i < setup.study.options.stop; i++) {
    D.step(observe);
    rows.push(I.samplePoint(observe, setup.arms));
    if (i % 90 === 89) assert.ok(Q.valid(observe));
    if (f.scan && i % 10 === 9) {
      const [a, b] = setup.arms.map((arm) => E.liveAngle(observe, arm.model, f.scan));
      assert.ok(Number.isFinite(a) && Number.isFinite(b));
      motions.push([formula, multiplicity, observe.frame, a, b]);
    }
  }
  for (const row of rows) row.B0 = row.A;
  const result = I.summarize(setup, { rows, edited: null }, true);
  assert.ok(result.B.measurement.cycles > 0, formula + ' 轨迹不足一个周期');
  const e = result.electric.electronic,
    ref = e.reference;
  assert.ok(ref && e.rank.winner, formula + ' 无有效自旋排名');
  assert.ok(e.polar.curvature?.stable, formula + ' 独立能量曲率未收敛');
  assert.ok(e.state.symmetry?.label, formula + ' 未判定轨道对称性');
  for (const k of ['field', 'alpha', 'mu', 'scan', 'state', 'rank', 'dipole', 'polar'])
    assert.deepEqual(e[k], f[k]);
  const previous = legacy.folds.find(
    (q) => q.formula === formula && ['extended', 'challenge', 'prospective'].includes(q.group),
  );
  if (previous && spin === 0) {
    near(base.field.dipole, previous.electric.dipole);
    near(base.learning.trained.predicted, previous.electric.learned);
  }
  const geom = result.calibration.geometry.rows.find((x) => x.unit === '°');
  let angle = null;
  if (e.scan) {
    assert.ok(e.scan.optimum);
    near(geom.value, e.scan.optimum, 0.0001);
    for (const p of e.scan.points)
      angular.push([
        formula,
        multiplicity,
        p.angle,
        p.above,
        p.energy,
        p.s2,
        e.scan.joint ? 'SCS-MP2' : 'MP2',
      ]);
    angle = {
      initial: e.scan.initial,
      calculated: geom.value,
      reference: geom.reference,
      error: geom.reference == null ? null : geom.value - geom.reference,
      stiffness: e.scan.stiffness,
      umbrella: e.scan.umbrella,
      scanPoints: e.scan.points.length,
      lengths: e.scan.lengths,
      armKeys: e.scan.arms.map((i) =>
        [e.state.atoms[i].k, e.state.atoms[e.scan.center].k].sort().join('').toUpperCase(),
      ),
      joint: e.scan.joint ?? null,
      fallback: e.scan.fallback ?? null,
    };
  }
  if (spin) {
    assert.equal(ref.matched, false);
    assert.equal(result.electric.reference, null);
    assert.equal(result.calibration.cp.reference, null);
    assert.equal(result.heating.end.reference, null);
    assert.equal(result.B.reference, null);
    assert.equal(geom.reference, null);
  }
  const role = spin
    ? 'alternate'
    : X.library.includes(formula)
      ? 'leave-one-out'
      : previous
        ? 'outside'
        : 'nitrogen-oxide';
  const label = result.electric.reference;
  const measure = (raw, estimate, reference, old, fit) => ({
    previous: previous && !spin ? old : null,
    raw,
    estimate,
    reference: reference ?? null,
    error: reference == null ? null : estimate - reference,
    corrected: fit.use,
    donors: fit.rows.map((d) => d.formula),
    innerRaw: fit.rawError,
    innerFit: fit.trainedError,
  });
  const summary = {
    formula,
    scene,
    steps,
    id,
    role,
    spin,
    stop: opt.stop,
    electrons: e.rank.electrons,
    hf: e.rank.hfWinner,
    mp2: e.rank.winner,
    chosen: multiplicity,
    ground: ref.ground,
    splitEV: e.rank.gap,
    population: [alpha, beta],
    s2: e.state.s2,
    spinExcess: e.state.s2 - e.state.ideal,
    angle,
    mu: measure(
      e.dipole.diffuseMagnitude,
      e.field.magnitude,
      label?.dipole,
      base.field.dipole,
      e.mu,
    ),
    muSecondBasis: e.dipole.magnitude,
    singlet: e.dipole.weak,
    pair: e.dipole.pair,
    axial: e.field.axial,
    axialRef: ref.axial,
    directional: e.polar.axial,
    singletIssue: e.dipole.weakIssue,
    response: e.alpha.response,
    theory: ref.theory,
    equilibrium: ref.equilibrium,
    geometry: ref.equilibrium ? result.calibration.geometry.rows : null,
    alpha: measure(
      e.polar.mean,
      e.alpha.predicted,
      label?.alpha,
      base.learning.trained?.predicted,
      e.alpha,
    ),
    spatial: {
      ...e.state.symmetry,
      reference: ref.symmetry,
      agreement: ref.agreement,
      conflict: ref.conflict,
      url: ref.symmetryUrl,
    },
    alphaMP2: e.polar.curvature.mean,
    curvatureStepChange: e.polar.curvature.convergence,
    responseStepChange: e.polar.convergence,
    dipoleStepChange: e.polar.fieldError,
    bandMAE: result.calibration.maeAfter,
    nu: result.B.nu,
    trajectory: result.B.measurement.nu,
    cycles: result.B.measurement.cycles,
    url: ref.url,
    aux: ref.aux,
  };
  // Theoretical data are reported separately and never used for the
  // experimental scores above or for selecting a particular response.
  if (ref.theory.dipole !== null || ref.theory.alpha !== null)
    secondary.push({ ...summary, theory: ref.theory });
  all.push(summary);
  console.log(
    formula,
    'M',
    multiplicity,
    'angle',
    round(angle?.calculated, 2) ?? '-',
    'mu',
    round(summary.mu.estimate),
    'alpha',
    round(summary.alpha.estimate),
    'cycles',
    summary.cycles,
  );
}
for (const args of cases) run(...args);
// Internal limit test. Keep the potential fixed, reduce the imparted work
// and measure the period in the real trajectory. This is not a comparison
// to the experimental fundamental and never rescales the angular force.
function smallMotion() {
  const w = L.scene('methyl');
  for (let n = 0; n < 150; n++) D.step(w);
  const sample = L.specimen(w, 1);
  const observed = all.find((x) => x.scene === 'methyl');
  const trials = [0.003, 0.001, 0.0003, 0.0001, 0.00001].map((work) => {
    const opt = { mode: 0, target: sample.atoms.map((a) => Q.Nu.light(a.k)), work, stop: 2100 };
    const { B } = I.run(sample, opt, false, false, null, { ...profile, spin: 0 });
    near(B.nu, observed.nu);
    assert.ok(B.measurement.cycles > 0);
    const trajectory = B.measurement.nu;
    return {
      workEV: work,
      harmonic: B.nu,
      trajectory,
      cycles: B.measurement.cycles,
      deviationPercent: 100 * (trajectory / B.nu - 1),
    };
  });
  near(trials[0].trajectory, observed.trajectory);
  assert.ok(Math.abs(trials.at(-1).deviationPercent) < 0.1);
  assert.ok(
    trials
      .slice(1)
      .every((r, i) => Math.abs(r.deviationPercent) < Math.abs(trials[i].deviationPercent)),
  );
  return { formula: 'CH3', mode: 0, stop: 2100, trials };
}
const primary = all.filter((x) => x.role !== 'alternate');
const info = (rows, read, old) => {
  const mae = (f) => rows.reduce((s, x) => s + Math.abs(f(x) - read(x)), 0) / rows.length;
  const err = (x) => x.estimate,
    hasBaseline = rows.every((x) => old(x) != null);
  return {
    count: rows.length,
    previous: hasBaseline ? mae(old) : null,
    raw: rows.every((x) => x.raw != null) ? mae((x) => x.raw) : null,
    current: mae(err),
    better: hasBaseline
      ? rows.filter((x) => Math.abs(x.estimate - read(x)) < Math.abs(old(x) - read(x))).length
      : null,
  };
};
const stats = (rows, key, filter = () => true) =>
  info(
    rows
      .filter(filter)
      .map((x) => x[key])
      .filter((x) => x?.reference != null),
    (x) => x.reference,
    (x) => x.previous,
  );
const angles = primary
  .filter((r) => r.angle?.reference != null && r.role !== 'nitrogen-oxide')
  .map((r) => r.angle);
const summary = {
  symmetry: {
    count: primary.filter((q) => !q.spatial.conflict).length,
    matching: primary.filter((q) => !q.spatial.conflict && q.spatial.agreement).length,
    disputed: primary.filter((q) => q.spatial.conflict).map((q) => q.formula),
  },
  ranked: primary.length,
  recognized: primary.filter((x) => x.mp2 === x.ground).length,
  hfRecognized: primary.filter((x) => x.hf === x.ground).length,
  angleDeg: info(
    angles.map((x) => ({ ...x, estimate: x.calculated })),
    (x) => x.reference,
    (x) => x.initial,
  ),
  muNonzeroD: stats(primary, 'mu', (x) => x.role !== 'nitrogen-oxide' && x.mu.reference > 0),
  muAllD: stats(primary, 'mu', (x) => x.role !== 'nitrogen-oxide'),
  alphaAgainstRidgeA3: info(
    primary
      .filter((x) => x.role === 'leave-one-out' && x.alpha.reference != null)
      .map((x) => ({ ...x.alpha, base: x.response.baseline })),
    (x) => x.reference,
    (x) => x.base,
  ),
  alphaCoreA3: stats(primary, 'alpha', (x) => x.role === 'leave-one-out'),
  alphaAllA3: stats(primary, 'alpha', (x) => x.role !== 'nitrogen-oxide'),
  noxMuD: stats(primary, 'mu', (x) => x.role === 'nitrogen-oxide'),
  noxAlphaA3: stats(primary, 'alpha', (x) => x.role === 'nitrogen-oxide'),
};
assert.equal(primary.length, 18);
assert.equal(summary.recognized, 18);
assert.equal(summary.symmetry.count, 17);
assert.equal(summary.symmetry.matching, 17);
assert.equal(summary.alphaCoreA3.count, 8);
for (const m of [summary.angleDeg, summary.muNonzeroD, summary.alphaCoreA3])
  assert.ok(m.current < m.previous);
const csv = (header, values) =>
  [header, ...values.map((row) => row.map((x) => round(x, 5) ?? '').join(','))].join('\n') + '\n';
const record = {
  description:
    'Retrospective whole-formula holdouts. Nitrogen oxides are extra evaluation cases, never donors. Secondary catalog and theoretical values are excluded from MAE. No target-dependent model selection.',
  units: { angle: 'deg', mu: 'D', alpha: 'angstrom^3', trajectory: 'cm^-1', splitEV: 'eV' },
  reference: {
    mu: 'https://cccbdb.nist.gov/diplistx.asp',
    alpha: 'https://cccbdb.nist.gov/pollistx.asp',
  },
  summary,
  amplitude: smallMotion(),
  examples: all,
};
const json = (data) =>
  JSON.stringify(
    data,
    (_, v) => {
      if (typeof v === 'number') assert.ok(Number.isFinite(v));
      return round(v, 5);
    },
    2,
  ) + '\n';
// Keep unlike units and unlike sources separate, even for the same molecule.
const hco = primary.find((r) => r.formula === 'CHO');
const ch2 = all.find((r) => r.role === 'alternate');
const alternateAngle = hco.aux.find((a) => a.property === 'angle');
const spectral = hco.equilibrium;
const alternateMu = ch2.aux.find((a) => a.property === 'mu' && a.label.includes('CBS'));
const fciMu = ch2.aux.find((a) => a.property === 'mu' && a.label.includes('TZ2P'));
const focus = [];
function add(sample, what, unit, from, to, before, after, ref, source, url, limit) {
  const d0 = before - ref,
    d1 = after - ref;
  assert.ok([before, after, ref].every(Number.isFinite));
  assert.ok(
    Math.abs(d1) < Math.abs(d0) && Math.abs(d1) < limit,
    sample.formula + ' ' + what + ' ' + source,
  );
  focus.push([
    sample.formula,
    sample.chosen,
    what,
    unit,
    from,
    to,
    before,
    after,
    ref,
    d0,
    d1,
    Math.abs(d0) - Math.abs(d1),
    source,
    url,
  ]);
}
add(
  hco,
  'angle',
  'deg',
  'fixed_MP2',
  'dual_joint_SCS_MP2',
  hco.angle.joint.fixed,
  hco.angle.calculated,
  hco.angle.reference,
  'NIST',
  hco.url,
  5,
);
add(
  ch2,
  'mu',
  'D',
  'RMP2',
  'dual_UMP2',
  ch2.mu.raw,
  ch2.singlet.magnitude,
  ch2.theory.dipole,
  'Hait_CCSD(T)',
  ch2.theory.dipoleUrl,
  0.01,
);
for (const f of ['CO2', 'N2']) {
  const sample = primary.find((r) => r.formula === f);
  add(
    sample,
    'alpha',
    'A^3',
    'HF_ridge',
    sample.response.selected,
    sample.response.baseline,
    sample.alpha.estimate,
    sample.alpha.reference,
    'NIST',
    record.reference.alpha,
    0.01,
  );
}
add(
  hco,
  'angle',
  'deg',
  'fixed_MP2',
  'dual_joint_SCS_MP2',
  hco.angle.joint.fixed,
  hco.angle.calculated,
  alternateAngle.value,
  'CCSD(T)',
  alternateAngle.url,
  0.2,
);
add(
  ch2,
  'mu',
  'D',
  'RCCSD(T)_6-31Gdp',
  'RCCSD(T)_aug-cc-pVDZ_6d',
  ch2.singlet.cluster.magnitude,
  ch2.singlet.expanded.magnitude,
  alternateMu.value,
  'Traore_CCSD(T)',
  alternateMu.url,
  0.01,
);
add(
  ch2,
  'mu',
  'D',
  'RMP2',
  'pair_CI',
  ch2.mu.raw,
  ch2.pair.magnitude,
  fciMu.value,
  'TZ2P_FCI',
  fciMu.url,
  0.05,
);
// Independent spectroscopic fit, with a different structure definition.
add(
  hco,
  'angle',
  'deg',
  'fixed_MP2',
  'dual_joint_SCS_MP2',
  hco.angle.joint.fixed,
  hco.angle.calculated,
  spectral.angle,
  'Hirota_re',
  spectral.url,
  0.05,
);
for (const key of ['CH', 'CO']) {
  const old = hco.angle.lengths[hco.angle.armKeys.indexOf(key)];
  const calc = hco.geometry.find((r) => r.key === key).value;
  near(hco.angle.joint.lengths[hco.angle.armKeys.indexOf(key)], calc);
  add(
    hco,
    key,
    'angstrom',
    'fixed_MP2',
    'dual_joint_SCS_MP2',
    old,
    calc,
    spectral[key],
    'Hirota_re',
    spectral.url,
    spectral[key + 'Uncertainty'],
  );
}
// Report the angle trade-off instead of silently replacing the historical
// benchmark with the equilibrium value. The acceptance gate is simultaneous.
// Keep the two literature references side by side even if the
// spin-adapted state has a larger error against one of them.
near(ch2.mu.estimate, ch2.pair.magnitude);
assert.ok(Math.abs(ch2.mu.estimate - fciMu.value) < 0.05 && ch2.pair.maxS2 < 1e-9);
for (const [name, d] of [
  ['Hait_CCSD(T)', ch2.theory.dipole],
  ['TZ2P_FCI', fciMu.value],
]) {
  const old = ch2.singlet.magnitude,
    now = ch2.mu.estimate;
  focus.push([
    'CH2',
    1,
    'mu',
    'D',
    'dual_UMP2',
    'pair_CI',
    old,
    now,
    d,
    old - d,
    now - d,
    Math.abs(old - d) - Math.abs(now - d),
    name,
    name === 'TZ2P_FCI' ? fciMu.url : ch2.theory.dipoleUrl,
  ]);
}
const release26 = require('../examples/World-Lab-v0.26-validation.json');
const priorHCO = release26.examples.find((r) => r.formula === 'CHO');
const readGeometry = (r, key) =>
  key === 'angle' ? r.angle.calculated : r.geometry.find((x) => x.key === key).value;
const comparison = ['angle', 'CH', 'CO'].map((key) => {
  const old = readGeometry(priorHCO, key),
    current = readGeometry(hco, key);
  const ref = spectral[key],
    uncertainty = spectral[key + 'Uncertainty'];
  return { key, old, current, ref, uncertainty, oldError: old - ref, error: current - ref };
});
assert.ok(Math.abs(comparison[0].oldError) < 0.05);
assert.deepEqual(
  hco.angle.joint.surfaces.map((x) => x.basis),
  ['p631', 'plus'],
);
assert.equal(hco.angle.joint.prior, 'multiple');
for (const j of [0, 1, 2]) {
  const grads = hco.angle.joint.surfaces.map((t) => t.gradient[j]);
  assert.ok(Math.abs((grads[0] + grads[1]) / 2) < (j === 2 ? 1e-6 : 1e-4));
}
assert.ok(Math.abs(priorHCO.angle.calculated - alternateAngle.value) < 0.2);
assert.ok(comparison.every((r) => Math.abs(r.error) < r.uncertainty));
assert.ok(comparison.slice(1).every((r) => Math.abs(r.error) < Math.abs(r.oldError)));
record.formyl = comparison;
const axes = [];
for (const r of primary.filter((t) => t.axialRef)) {
  assert.ok(r.axial && r.directional);
  const diff = ([a, b]) => a - b;
  for (const [i, part] of ['parallel', 'transverse', 'anisotropy'].entries()) {
    const read = (a) => (i === 2 ? diff(a) : a[i]);
    const before = read(r.axial.previous),
      v027 = read(r.axial.v027),
      after = read(r.axial.predicted),
      ref = read(r.axialRef.components);
    if (i === 2 && ['N2', 'CO2'].includes(r.formula))
      assert.ok(Math.abs(after - ref) < Math.abs(before - ref));
    if (r.formula === 'CO2' && i < 2) assert.ok(Math.abs(after - ref) < Math.abs(v027 - ref));
    if (r.formula === 'CO2' && i === 1) assert.ok(Math.abs(after - ref) < 0.01);
    axes.push([
      r.formula,
      part,
      read(r.directional.hf),
      read(r.directional.mp2),
      before,
      after,
      ref,
      before - ref,
      after - ref,
      r.axialRef.url,
      v027,
      v027 - ref,
    ]);
  }
}
assert.equal(axes.length, 9);
save(
  'axes.csv',
  csv(
    'formula,component,HF_A3,MP2_A3,v0261_A3,estimate_A3,W4_A3,old_minus_W4,estimate_minus_W4,source,v027_A3,v027_minus_W4',
    axes,
  ),
);
assert.ok(summary.alphaAgainstRidgeA3.current < summary.alphaAgainstRidgeA3.previous);
const n2 = primary.find((row) => row.formula === 'N2');
assert.equal(n2.response.selected, 'consensus');
assert.ok(n2.response.guard.folds > 0 && n2.response.guard.mae <= n2.alpha.innerFit + 1e-12);
assert.ok(Math.abs(n2.alpha.error) < Math.abs(n2.response.beforeGuard - n2.alpha.reference));
save(
  'focus.csv',
  csv(
    'formula,multiplicity,property,unit,before_model,after_model,before,after,ref,prior_error,error,improvement,reference_type,url',
    focus,
  ),
);
// Rebuild all linked fits with the same excluded formulas. A second experiment
// removes every nonpolar label to make insufficient evidence visible.
function blocked(key) {
  const group = Audit.groups[key];
  return group.items.map((formula) => {
    const gen = Audit.trial(key, formula, {
      ...profile,
      omit: [],
      data: [],
      moments: [],
      alpha: [],
    });
    let step;
    do {
      step = gen.next();
    } while (!step.done);
    const row = Audit.score(step.value, true);
    assert.equal(Audit.score(step.value).reference, null);
    assert.ok(row.donors.every((f) => !group.exclude.includes(f)));
    assert.ok(
      step.value.setup.calibration.fit.transfer.donors.every(
        (d) => !group.exclude.includes(d.formula),
      ),
    );
    return row;
  });
}
const dual = blocked('double'),
  sparse = blocked('sparse');
record.blocked = { double: Audit.compare(dual), sparse: Audit.compare(sparse) };
assert.equal(record.blocked.double.count, 2);
assert.equal(record.blocked.double.better, 2);
assert.ok(dual.every((x) => x.donors.length === 6));
assert.ok(sparse.every((x) => x.donors.length === 3 && x.methodAfter === 'raw'));
save(
  'withheld.csv',
  Audit.csv(
    [...dual, ...sparse].map((r) =>
      Object.fromEntries(Object.entries(r).map(([k, v]) => [k, round(v, 6)])),
    ),
  ),
);
save('validation.json', json(record));
save(
  'validation.csv',
  csv(
    'formula,role,spin_hf,spin_mp2,chosen,ground,S2,angle_before_deg,angle_deg,angle_ref_deg,mu_before_D,mu_D,mu_ref_D,alpha_before_A3,alpha_HF_A3,alpha_A3,alpha_ref_A3,nu_cm-1,trajectory_cm-1,cycles,source,group,spatial,spatial_ref,conflicting_sources,spatial_source,alpha_MP2_check_A3,alpha_half_step_A3,dipole_half_step_D',
    all.map((r) => [
      r.formula,
      r.role,
      r.hf,
      r.mp2,
      r.chosen,
      r.ground,
      r.s2,
      r.angle?.initial,
      r.angle?.calculated,
      r.angle?.reference,
      r.mu.previous,
      r.mu.estimate,
      r.mu.reference,
      r.alpha.previous,
      r.alpha.raw,
      r.alpha.estimate,
      r.alpha.reference,
      r.nu,
      r.trajectory,
      r.cycles,
      r.url,
      r.spatial.group,
      r.spatial.label,
      r.spatial.reference,
      r.spatial.conflict,
      r.spatial.url,
      r.alphaMP2,
      r.curvatureStepChange,
      r.dipoleStepChange,
    ]),
  ),
);
save(
  'scan.csv',
  csv('formula,multiplicity,angle_deg,relative_eV,energy_hartree,S2,method', angular),
);
save('angles.csv', csv('formula,multiplicity,step,angle_A_deg,angle_B_deg', motions));
const rows = secondary.flatMap((r) =>
  ['mu', 'alpha'].flatMap((key) => {
    const name = key === 'mu' ? 'dipole' : 'alpha',
      theory = r.theory[name];
    if (theory == null) return [];
    return [
      {
        formula: r.formula,
        spin: r.chosen,
        role: r.role,
        key,
        unit: key === 'mu' ? 'D' : 'A^3',
        previous: r[key].previous,
        raw: r[key].raw,
        estimate: r[key].estimate,
        reference: theory,
        error: r[key].estimate - theory,
        source: r.theory[name + 'Url'],
      },
    ];
  }),
);
const compare = (key) => {
  const subset = rows.filter((x) => x.key === key && x.role !== 'alternate');
  const score = (list) =>
    info(
      list,
      (x) => x.reference,
      (x) => x.previous,
    );
  return { paired: score(subset.filter((x) => x.previous != null)), current: score(subset) };
};
const secondaryScores = { mu: compare('mu'), alpha: compare('alpha') };
assert.equal(secondaryScores.mu.paired.count, 6);
assert.equal(secondaryScores.alpha.paired.count, 7);
assert.equal(rows.length, 17);
save(
  'open-shell.csv',
  csv(
    'formula,multiplicity,role,property,unit,previous,raw,estimate,theory_CCSD_T,estimate_minus_theory,source',
    rows.map((x) => Object.values(x)),
  ),
);
console.log(json({ experimental: summary, theory: secondaryScores }));
