'use strict';
// The native browser model predicts before evaluation data are opened.
// Run --full to recompute the v0.29 molecular baseline and exercise the
// numerical worker, adaptive dual-region drive, snapshots and API path.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const L = require('../src/live-response-lab'),
  N = require('../src/live-notebook');
const M = require('../src/live-field-motion'),
  E = require('../src/live-electronic');
const D = require('../src/live-dynamics');
const { verify } = require('./check-field.cjs');
const bohr = 0.529177210544,
  auD = 2.541746473,
  triple = [1.75, 2.07, 2.6];
const here = path.resolve(__dirname, '../examples');
const flags = process.argv.slice(2);
const full = flags.includes('--full'),
  write = flags.includes('--write');
const store = (name, value) => {
  if (write)
    fs.writeFileSync(
      path.join(here, 'World-Lab-v0.30-' + name),
      typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n',
    );
};
function csv(rows) {
  const keys = Object.keys(rows[0]);
  return (
    [
      keys.join(','),
      ...rows.map((r) =>
        keys.map((k) => (typeof r[k] === 'number' ? +r[k].toPrecision(12) : r[k])).join(','),
      ),
    ].join('\n') + '\n'
  );
}
const near = (x, y, tol, label) =>
  assert.ok(Number.isFinite(x) && Math.abs(x - y) <= tol, label + ': ' + x + ' vs ' + y);
const norm = (p) => Math.hypot(...p);
const state = (k) => L.page(k).edits[0].state;
function nitrogen() {
  const w = state('nitrogen');
  const blind = triple.map((r) => {
    L.setGeometry(w, { bohr: r });
    const v = M.evaluate(w),
      s = v.electronic.surface;
    near(v.electronic.tensorMean, s.mean, 1e-11, 'N2 trace');
    near(norm(v.permanent), 0, 1e-14, 'zero dipole');
    const sample = M.Response.nitrogen(r * bohr);
    return {
      R_bohr: r,
      R_A: r * bohr,
      alpha_A3: s.mean,
      parallel_A3: s.parallel,
      perpendicular_A3: s.transverse,
      derivative_A2: sample.derivative,
      radial_force_eV_A: s.radial,
    };
  });
  const raw = fs
    .readFileSync(path.join(__dirname, 'response/lang-static.csv'), 'utf8')
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(',').map(Number));
  const baseline = fs
    .readFileSync(path.join(here, 'World-Lab-v0.29-distance.csv'), 'utf8')
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(','));
  const rows = blind.map((r) => {
    const [x, y, u] = raw.find(([x]) => x === r.R_bohr);
    const old = +baseline.find((row) => +row[6] === x)[8],
      ref = y * bohr ** 3,
      unc = u * bohr ** 3;
    const diff = r.alpha_A3 - ref;
    near(diff, 0, unc, 'fixed-nuclei k=2');
    assert.ok(Math.abs(diff) < Math.abs(old - ref), 'distance calibration regressed');
    // A second comparison holds out the directional finite-field energies
    // at exactly the same three R. No uncertainty is borrowed from Lang
    // for a component or for the anisotropy.
    const { points, step } = require('./response/energies.json');
    const q = points['n' + Math.round(1000 * x)];
    near(q.geometry, x, 1e-12, 'directional holdout geometry');
    const curvature = (axis, basis = 'Tfcc', method = 'ccsdt') =>
      (2 * (q[basis]['00'][method] - q[basis]['+' + axis][method]) * bohr ** 3) / (step * step);
    const composite = (axis) =>
      curvature(axis, 'Tfmp2', 'mp2') + curvature(axis, 'Dcc') - curvature(axis, 'Dcc', 'mp2');
    const parallel = curvature('z'),
      transverse = curvature('x');
    const split = parallel - transverse,
      error = r.parallel_A3 - r.perpendicular_A3 - split;
    const oldSplit = composite('z') - composite('x');
    near(error, 0, 0.002, 'held directional difference vs CCSD(T)/TZ');
    near((r.parallel_A3 + 2 * r.perpendicular_A3) / 3, r.alpha_A3, 1e-12, 'tensor mean');
    return {
      ...r,
      reference_A3: ref,
      k2_A3: unc,
      error_A3: diff,
      within_k2: true,
      v029_composite_A3: old,
      v029_error_A3: old - ref,
      training_distances: 24,
      direction_training_distances: 8,
      CCSD_T_TZ_parallel_A3: parallel,
      CCSD_T_TZ_perpendicular_A3: transverse,
      error_vs_TZ_parallel_A3: r.parallel_A3 - parallel,
      error_vs_TZ_perpendicular_A3: r.perpendicular_A3 - transverse,
      split_error_vs_TZ_A3: error,
      composite_split_minus_TZ_A3: oldSplit - split,
    };
  });
  for (let j = 0; j <= 850; j++) {
    const R = (1.75 + j / 1000) * bohr;
    const p = M.Response.nitrogen(R),
      h = 1e-7;
    const plus = M.Response.nitrogen(R + h),
      minus = M.Response.nitrogen(R - h);
    for (const [derivative, property] of [
      ['derivative', 'mean'],
      ['dParallel', 'parallel'],
      ['dTransverse', 'transverse'],
    ]) {
      near(
        p[derivative],
        (plus[property] - minus[property]) / (2 * h),
        1e-7,
        'dAlpha/dR ' + property,
      );
    }
    assert.ok(p.derivative > 0 && p.parallel > p.transverse && p.transverse > 0);
  }
  store('nitrogen.csv', csv(rows));
  const blocks = fs
    .readFileSync(path.join(here, 'World-Lab-v0.30-nitrogen-blocks.csv'), 'utf8')
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split(','));
  assert.equal(blocks.length, 24);
  const rest = raw.filter((row) => !triple.includes(row[0]));
  for (const [i, [block, degree, distance, span, infer, truth, error, unc]] of blocks.entries()) {
    const [x, y, u] = rest[i];
    assert.equal(+distance, x);
    assert.equal(+block, Math.floor(i / 3) + 1);
    assert.equal(span, i < 3 || i >= 21 ? 'extrapolate' : 'interpolate');
    assert.ok([2, 3, 4, 5].includes(+degree));
    near(+truth, y * bohr ** 3, 1e-9, 'blocked reference');
    near(+unc, u * bohr ** 3, 1e-10, 'blocked uncertainty');
    near(+error, +infer - +truth, 1e-9, 'blocked error');
    near(+error, 0, +unc, 'blocked mean outside uncertainty');
  }
  console.log(
    'N2 adjacent triples held out:',
    blocks.length,
    'maximum',
    Math.max(...blocks.map((row) => Math.abs(+row[6]))),
  );
  return rows;
}
function carbon() {
  const w = state('methylene');
  const specs = {
    scene: [1.09, 101.9444881395, 0],
    paper: [L.paper.r1, L.paper.angle, 0],
    tz2p: [1.1089, 101.89, 0],
    g14: [1.105 - 0.55 * 0.045, 102 + 0.28 * 6, 0.45 * 0.035],
    g15: [1.105 + 0.34 * 0.045, 102 - 0.66 * 6, 0],
    g16: [1.105 + 0.11 * 0.045, 102 + 0.63 * 6, 0.65 * 0.035],
  };
  const predictions = Object.entries(specs).map(([name, [r, angle, offset]]) => {
    const r1 = r + offset,
      r2 = r - offset;
    L.setGeometry(w, { r1, r2, angle });
    const s = M.evaluate(w),
      v = s.electronic;
    near(
      norm(s.permanent),
      Math.hypot(v.surface.bisector, v.surface.lateral),
      1e-10,
      'dipole projection',
    );
    return {
      name,
      r1_A: r1,
      r2_A: r2,
      angle_deg: angle,
      permanent_D: norm(s.permanent),
      bisector_D: v.surface.bisector,
      lateral_D: v.surface.lateral,
      alpha_A3: v.tensorMean,
    };
  });
  const { points, step } = require('./response/energies.json');
  const shift = require('../src/live-response-data.js').ch2.basisShift;
  const mu = (row, key = 'ccsdt', axis = 'z') =>
    ((row['-' + axis][key] - row['+' + axis][key]) / (2 * step)) * auD;
  const rows = predictions.map((r) => {
    const p = points[r.name];
    near(p.geometry[0], (r.r1_A + r.r2_A) / 2, 1e-12, 'held geometry');
    near(p.geometry[1], r.angle_deg, 1e-9, 'held angle');
    near(p.geometry[2], (r.r1_A - r.r2_A) / 2, 1e-12, 'held asymmetry');
    const u = p.Ducc ?? null;
    const ref = r.name === 'paper' ? 0.6651 * auD : r.name === 'tz2p' ? 0.673 * auD : null;
    const tz = p.Tfcc;
    assert.ok(tz, 'TZ holdout missing at ' + r.name);
    const tzError = Math.hypot(
      r.bisector_D - shift - mu(tz),
      r.lateral_D - (tz['-x'] ? mu(tz, 'ccsdt', 'x') : 0),
    );
    near(tzError, 0, 0.003, 'held TZ derivative');
    let tq = null;
    if (r.name === 'paper') {
      // The training surface uses a correction at g00 only. Build the
      // same basis sequence again at the excluded literature geometry.
      const corr = (b) => mu(b) - mu(b, 'hf');
      tq = mu(p['5fmp2'], 'hf') + corr(p.Qfcc) + (27 / 37) * (corr(p.Qfcc) - corr(tz));
      near(r.bisector_D, tq, 0.0002, 'independent TQ derivative');
      near(mu(p.Dcc, 'hf') / auD, 0.74877, 0.000005, 'supplement RHF check');
    }
    const mp = p.Tfmp2T;
    const alpha = ['x', 'y', 'z'].map(
      (j) =>
        ((2 * mp['00'].mp2 - mp['+' + j].mp2 - (mp['-' + j] ?? mp['+' + j]).mp2) * bohr ** 3) /
        step ** 2,
    );
    const mp2Mean = alpha.reduce((s, v) => s + v / 3, 0);
    near(r.alpha_A3, mp2Mean, 0.00025, 'held MP2 tensor trace');
    return {
      ...r,
      comparison:
        r.name === 'paper' ? 'Traore_CCSD(T)_CBS' : r.name === 'tz2p' ? 'Sherrill_FCI_TZ2P' : '',
      theory_D: ref,
      error_D: ref == null ? null : r.permanent_D - ref,
      CCSD_T_DZ_axis_D: mu(p.Dcc),
      UCCSD_T_DZ_axis_D: u ? mu(u) : null,
      reference_UHF_S2: u ? (u['+z'].referenceS2 + u['-z'].referenceS2) * 0.5 : null,
      CCSD_T_TZ_axis_D: mu(tz),
      TZ_vector_gap_D: tzError,
      CCSD_T_QZ_axis_D: p.Qfcc ? mu(p.Qfcc) : null,
      TQ_5Z_estimate_D: tq,
      TQ_5Z_error_D: tq === null ? null : r.bisector_D - tq,
      MP2_TZ_mean_A3: mp2Mean,
    };
  });
  near(rows[1].error_D, 0, 0.005, 'paper geometry CBS comparison');
  assert.ok(rows[0].permanent_D > rows[1].permanent_D + 0.02);
  store('methylene.csv', csv(rows));
  return rows;
}
function runTrajectory(key) {
  const page = L.page(key);
  store((key === 'nitrogen' ? 'N2' : 'CH2') + '.scene.json', { version: N.version, page });
  const t = new N.Tape(page);
  const fixed = structuredClone(t.now);
  L.profile(fixed, false);
  let maxNet = 0,
    maxTorque = 0,
    maxGradient = 0,
    maxField = 0,
    count = 0,
    inside = 0;
  const peaks = {};
  for (let j = 0; j <= 650; j++) {
    const w = t.now,
      d = w.chem.drive;
    const r = M.evaluate(w),
      e = r.electronic;
    assert.ok(e && e.model === 'adiabatic-1');
    inside += Number(e.surface.within);
    for (const [k, v] of Object.entries({
      dipole_D: norm(r.permanent),
      induced_D: norm(r.induced),
      alpha_A3: e.tensorMean,
      gap_eV: e.gap,
      first_charge_e: e.charges[0],
      first_bond: e.bonds[0].index,
    })) {
      assert.ok(Number.isFinite(v));
      const a = peaks[k] ?? [v, v];
      peaks[k] = [Math.min(a[0], v), Math.max(a[1], v)];
    }
    maxNet = Math.max(maxNet, norm(r.net));
    maxTorque = Math.max(maxTorque, r.torqueGap);
    if (j % 25 === 0) {
      const diff = (item, k, h) => {
        const v = item[k];
        item[k] = v + h;
        const plus = M.evaluate(w).energy;
        item[k] = v - h;
        const minus = M.evaluate(w).energy;
        item[k] = v;
        return (minus - plus) / (2 * h);
      };
      for (const [i, a] of r.atoms.entries()) {
        for (const [k, axis] of ['x', 'y', 'z'].entries()) {
          maxGradient = Math.max(maxGradient, Math.abs(r.forces[i][k] - diff(a, axis, 1e-6)));
          count++;
        }
      }
      for (let k = 0; k < 3; k++)
        maxField = Math.max(
          maxField,
          Math.abs(r.permanent[k] + r.induced[k] - M.debye * diff(d.field, k, 2e-6)),
        );
    }
    if (j < 650) {
      t.advance();
      D.step(fixed);
    }
  }
  const trace = E.driveTrace(t);
  const csv = E.motionCSV(t),
    frame = trace.last;
  assert.equal(verify(csv).count, 651);
  assert.ok(frame.rms > 0);
  const separation = Math.sqrt(
    frame.members.reduce((s, a) => {
      const b = D.byId(fixed, a.id);
      return s + ['x', 'y', 'z'].reduce((s, k, i) => s + (a.position[i] - b[k]) ** 2, 0);
    }, 0) / frame.members.length,
  );
  assert.ok(separation > 1e-10);
  near(maxGradient, 0, 3e-8, 'atomic force');
  near(maxField, 0, 1e-9, 'energy derivative');
  near(maxNet, 0, 1e-10, 'neutral force');
  near(maxTorque, 0, 1e-9, 'torque');
  assert.ok(peaks.alpha_A3[1] - peaks.alpha_A3[0] > 1e-4);
  assert.ok(peaks.gap_eV[1] - peaks.gap_eV[0] > 1e-4);
  const midpoint = trace.rows[325];
  t.seek(325);
  assert.deepEqual(E.driveTrace(t).last, midpoint);
  t.seek(650);
  assert.equal(E.motionCSV(t), csv);
  return {
    steps: 650,
    withinDomainFrames: inside,
    trajectoriesChecked: 651,
    gradients: count,
    maxForceGap_eV_A: maxGradient,
    maxDipoleGap_D: maxField,
    maxNet_eV_A: maxNet,
    maxTorqueGap_eV: maxTorque,
    endFreeRMS_A: frame.rms,
    endFixedRMS_A: separation,
    peaks,
  };
}
// Work balance for explicitly time-dependent fields. With moving nuclei
// dU/dt = partial U/partial t - sum(F_i.v_i). This is a signed work test,
// independent of the force/energy checks at fixed coordinates.
function timeExperiment(key, kind) {
  const page = L.page(key);
  const duration = 12;
  M.program(page.edits[0].state, kind, duration);
  const t = new N.Tape(page);
  const n = Math.round(duration / D.DT);
  const end = n + 40;
  const samples = [];
  for (let i = 0; i <= end; i++) {
    const r = M.evaluate(t.now);
    if (i % 10 === 0)
      samples.push({
        frame: i,
        field_V_A: r.wave.field,
        permanent_D: norm(r.permanent),
        induced_D: norm(r.induced),
        alpha_A3: r.electronic.tensorMean,
        peak_force_eV_A: r.peak,
      });
    if (i < end) t.advance();
  }
  const trace = E.driveTrace(t);
  const raw = E.motionCSV(t);
  assert.equal(verify(raw).count, end + 1);
  const after = new N.Tape(N.restore(JSON.parse(JSON.stringify(N.packet(t)))));
  assert.equal(E.motionCSV(after), raw);
  const integral = (fn) =>
    trace.rows.reduce((sum, r, i) => sum + fn(r) * D.DT * (i === 0 || i === end ? 0.5 : 1), 0);
  const source = integral((r) => r.wave.power),
    nuclear = integral((r) => r.power);
  const deltaU = trace.last.energy - trace.rows[0].energy;
  const residual = deltaU - source + nuclear;
  const totalVariation = integral((r) => Math.abs(r.wave.power) + Math.abs(r.power));
  assert.ok(totalVariation > 0);
  near(residual / totalVariation, 0, 0.002, 'temporal work balance');
  if (kind === 'pulse') {
    assert.equal(trace.last.peak, 0);
    assert.equal(norm(trace.last.induced), 0);
    assert.ok(trace.last.rms > 1e-11, 'post-pulse deflection');
  }
  return {
    kind,
    duration_fs: duration,
    frames: end + 1,
    source_eV: source,
    nuclear_eV: nuclear,
    change_eV: deltaU,
    balance_error_eV: residual,
    relative_to_absolute_work: Math.abs(residual) / totalVariation,
    endRMS_A: trace.last.rms,
    samples,
  };
}
function complete(ch2) {
  const api = require('../design/interfaces.cjs');
  const request = require('../examples/World-Lab-v0.30-request.json');
  const raw = require('../src/live-quantum').execute({
    job: 'properties',
    kinds: ['c', 'h', 'h'],
    points: [0, 0, 0, 0.8623, 0, 0.6936, -0.8623, 0, 0.6936],
    multiplicity: 1,
    refine: true,
    compare: true,
    monitor: true,
  });
  const old = raw.dipole.refined.magnitude;
  const target = ch2.find((v) => v.name === 'paper');
  assert.ok(
    Math.abs(old - target.theory_D) > Math.abs(target.error_D),
    'matched-geometry improvement',
  );
  console.log(
    'Matched RCCSD(T) control',
    old,
    'new',
    target.permanent_D,
    'reference',
    target.theory_D,
  );
  const inputs = [
    request,
    {
      ...request,
      preset: 'nitrogen',
      target: [14, 14],
      probe: { ...request.probe, singlet: undefined },
    },
  ];
  for (const spec of inputs) {
    const clean = JSON.parse(JSON.stringify(spec));
    const result = api.call('world_isotope', clean);
    assert.equal(result.motion.rows.length, 14);
    for (const row of result.motion.rows) {
      const factor = Math.cos(
        (2 * Math.PI * (row.frame - request.driveStart) * D.DT) / request.driveWave.durationFs,
      );
      for (const [i, x] of request.probe.field.entries()) {
        near(row.field[i], factor * x, 1e-13, 'programmed field');
        near(row.partner.field[i], -factor * x, 1e-13, 'opposing field');
      }
      near(row.wave.factor, factor, 1e-12, 'field phase');
      near(row.wave.factor, row.partner.wave.factor, 1e-12, 'region clocks');
    }
    const f = result.electric.electronic.field;
    const first = result.motion.rows[0],
      last = result.motion.rows.at(-1);
    near(f.tensorMean, f.live.tensorMean, 1e-9, 'API alpha');
    assert.equal(f.live.surface.type, spec.preset === 'methylene' ? 'ch2' : 'n2');
    assert.equal(result.electric.electronic.reference, null);
    assert.ok(last.rms > 0 && last.partner.rms > 0);
    assert.notDeepEqual(first.electronic.charges, last.electronic.charges);
    console.log('API both arms', spec.preset, 'OK');
  }
}
const ch2 = carbon(),
  n2 = nitrogen();
const compact = { ch2: runTrajectory('methylene'), n2: runTrajectory('nitrogen') };
console.log(
  'CH2 (D) reference geometry',
  ch2[1].permanent_D,
  'difference',
  ch2[1].error_D,
  'scene',
  ch2[0].permanent_D,
);
console.log(
  'N2 held-out errors (A^3)',
  n2.map((v) => v.error_A3),
);
console.log('65 fs actual / frozen / free', JSON.stringify(compact));
store('dynamics.json', compact);
const waves = Object.fromEntries(
  ['methylene', 'nitrogen'].map((k) => [
    k,
    ['pulse', 'cosine'].map((kind) => timeExperiment(k, kind)),
  ]),
);
store('waveforms.json', waves);
console.log(
  'Four programmed fields:',
  Object.values(waves)
    .flat()
    .map((r) => [r.kind, r.frames, r.relative_to_absolute_work, r.endRMS_A]),
);
if (full) complete(ch2);
