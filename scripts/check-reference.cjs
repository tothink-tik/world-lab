'use strict';
// Reconstruct the validation targets from energies with no call to the
// Python fitter. Test the very same model used by the notebook.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const N = require('../src/live-notebook');
const L = require('../src/live-response-lab');
const E = require('../src/live-electronic');
const S = require('../src/live-reference-study');
const D = require('../src/live-dynamics');
const M = D.chemistry.Motion;
const R = M.Response;
const law = R.law;
const view = require('../src/live-reference-checks');
const { verify } = require('./check-field.cjs');
const { call } = require('../design/interfaces.cjs');
const old = require('./response/energies.json');
const rows = require('./response/reference-fields.json');
const controls = require('./response/core-fields.json');
const out = path.join(__dirname, '../examples');
const norm = (v) => Math.hypot(...v);
const minus = (a, b) => a.map((v, j) => v - b[j]);
const err = (a, b) => norm(minus(a, b));
const max = (a) => Math.max(...a.map(Math.abs));
const mean = (a) => a.reduce((s, x) => s + Math.abs(x), 0) / a.length;
const stats = (a) => ({ n: a.length, mae: mean(a), maxAbs: max(a) });
const almost = (a, b, tol = 2e-10) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < tol, a + ' vs ' + b);
const holdC = [
  'paper',
  'scene',
  'tz2p',
  'g14',
  'g15',
  'g16',
  'v00',
  'v01',
  'v02',
  'v03',
  'v04',
  'v05',
];
const holdN = [1750, 2070, 2600];
const extraN = [1810, 1920, 2040, 2160, 2290, 2410, 2550];
const fitN = [1725, 1850, 1975, 2100, 2225, 2350, 2475, 2625];
const bohr = 0.529177210544;
const debye = 2.541746473;
const h = rows.step;

function encode(records) {
  const keys = Object.keys(records[0]);
  const data = records.map((r) => {
    assert.deepEqual(Object.keys(r), keys);
    return keys
      .map((k) => {
        const v = r[k];
        if (typeof v === 'number') {
          assert.ok(Number.isFinite(v));
          return String(+v.toPrecision(13));
        }
        assert.ok(!/[,\r\n]/.test(String(v)));
        return v ?? '';
      })
      .join(',');
  });
  return [keys.join(','), ...data, ''].join('\n');
}
function vector(pair, method = 'ccsdt', seed = null) {
  const energy = (d) => (seed ? pair[d][seed] : pair[d])[method];
  return ['z', 'x'].map((c) =>
    '+' + c in pair ? ((energy('-' + c) - energy('+' + c)) * debye) / (2 * h) : 0,
  );
}
function tensor(fields, method = 'ccsdt') {
  return ['+z', '+x'].map(
    (d) => (2 * (fields['00'][method] - fields[d][method]) * bohr ** 3) / (h * h),
  );
}
function extrapolatedCore(key) {
  const samples = key === 'g00' ? rows.center : (rows.shape[key] ?? controls[key]);
  if (!samples) return null;
  const analytic = !['paper', 'g15', 'g00'].includes(key);
  assert.equal(samples.length, analytic ? 10 : 12);
  const values = {};
  for (const branch of ['r', 'u']) {
    const derivative = (basis, method) => {
      if (analytic && basis === '5') {
        const val = samples.find((v) => v.basis === basis && v.spin === branch && v.field === 0);
        assert.equal(val.key, key);
        assert.equal(method, 'hf');
        assert.deepEqual(val.geometry, rows.spin[key].geometry);
        assert.ok(Math.hypot(...val.dipoleAU.slice(0, 2)) < 1e-6);
        assert.ok(branch === 'r' ? Math.abs(val.referenceS2) < 1e-7 : val.referenceS2 > 0.1);
        return val.dipoleAU[2] * debye;
      }
      const energy = (sign) => {
        const p = samples.find(
          (v) => v.spin === branch && v.basis === basis && v.field === sign * 0.0001,
        );
        assert.equal(p.key ?? 'paper', key);
        if (p.key) assert.deepEqual(p.geometry, rows.spin[key].geometry);
        assert.ok(branch === 'r' ? Math.abs(p.referenceS2) < 1e-7 : p.referenceS2 > 0.1);
        assert.ok(Number.isFinite(p[method]));
        return p[method];
      };
      return ((energy(-1) - energy(1)) * debye) / 0.0002;
    };
    const corr = (b) => derivative(b, 'ccsdt') - derivative(b, 'hf');
    values[branch] = derivative('5', 'hf') + (27 * corr('t') - 8 * corr('d')) / 19;
  }
  return values;
}
function independentSpin() {
  const checks = [],
    s2 = [],
    energies = [],
    diff = [],
    nev = [];
  assert.equal(h, 0.001);
  assert.equal(old.step, h);
  assert.equal(Object.keys(rows.spin).length, 51);
  assert.deepEqual(Object.keys(controls).sort(), ['g15', 'paper', 'v03', 'v04']);
  const repeats = controls.v04.filter((p) => p.spin === 'u' && p.basis !== '5');
  assert.equal(repeats.length, 4);
  for (const p of repeats) {
    assert.deepEqual(
      p.repeats.map((a) => a.start),
      ['mp2', 'zero'],
    );
    for (const run of p.repeats) {
      assert.ok(run.residual >= 0 && run.residual < 5e-9);
      for (const k of ['ccsd', 'ccsdt']) almost(run[k], p[k], 2e-11);
    }
  }
  const axes = ['g01', 'g02', 'g03', 'g04'];
  assert.deepEqual(Object.keys(rows.shape).sort(), axes);
  const coreCenter = extrapolatedCore('g00');
  const offset = require('../src/live-reference-data.js').ch2.offset;
  almost(offset.r, coreCenter.r - vector(old.points.g00.Dcc)[0]);
  almost(offset.u, coreCenter.u - vector(rows.spin.g00.broken)[0]);
  const corrections = axes.map((key) => {
    const aim = extrapolatedCore(key);
    return {
      r: aim.r - vector(old.points[key].Dcc)[0],
      u: aim.u - vector(rows.spin[key].broken)[0],
    };
  });
  function interpolate(side, r, angle) {
    const [xm, xp, ym, yp] = corrections.map((c) => c[side]);
    // Lagrange basis instead of reusing the production coefficients.
    const c = offset[side];
    const shift = (t, a, b) => (a * t * (t - 1)) / 2 - c * t * t + (b * t * (t + 1)) / 2;
    return c + shift((r - 1.105) / 0.045, xm, xp) + shift((angle - 102) / 6, ym, yp);
  }
  assert.deepEqual(view.ch2.map((x) => x.key).sort(), holdC.slice().sort());
  for (const [key, g] of Object.entries(rows.spin)) {
    const a = g.pure;
    for (const p of Object.values(a)) {
      assert.ok(p.startGap > 0.01 && p.uno.initialS2 > 0.1 && p.rhf.initialS2 === 0, key);
      s2.push(p.rhf.finalS2, p.uno.finalS2);
      energies.push(p.rhf.casscf - p.uno.casscf);
      for (const state of [p.rhf, p.uno]) {
        assert.ok(state.nevpt2 < state.casscf);
        assert.ok(state.frontier[0] > 1 && state.frontier[1] < 1);
      }
    }
    const sr = vector(a, 'casscf', 'rhf'),
      su = vector(a, 'casscf', 'uno');
    const nr = vector(a, 'nevpt2', 'rhf'),
      nu = vector(a, 'nevpt2', 'uno');
    diff.push(err(sr, su));
    nev.push(err(nr, nu));
    if (!holdC.includes(key)) continue;
    const p = old.points[key];
    const [r, angle, z] = g.geometry;
    const geo = { type: 'ch2', r1: r + z, r2: r - z, angle };
    const v = L.comparison(geo);
    assert.equal(v.reference.key, key);
    const ucc = g.broken ?? p.Ducc;
    const rawR = vector(g.restricted ?? p.Dcc),
      rawU = vector(ucc),
      tz = vector(g.tz ?? p.Tfcc);
    for (const [name, values] of Object.entries({ r: rawR, u: rawU, sr, su, tz }))
      almost(err(v.reference[name], values), 0);
    const basisShift = require('../src/live-reference-data.js').ch2.shift;
    const transfer = [tz[0] + basisShift, tz[1]];
    // One external high-order target is available at precisely this
    // geometry. Other rows only check transfer to the finite TZ basis.
    const benchmark = key === 'paper' ? 0.6651 * debye : null;
    const control = extrapolatedCore(key);
    if (control) {
      almost(v.reference.core[0], control.r);
      almost(v.reference.core[1], control.u);
    } else assert.equal(v.reference.core, undefined);
    almost(v.cr[0] - v.r[0], interpolate('r', r, angle));
    almost(v.cu[0] - v.u[0], interpolate('u', r, angle));
    almost(v.cr[1], v.r[1]);
    almost(v.cu[1], v.u[1]);
    const oldProfile = R.methylene(geo.r1, geo.r2, angle);
    checks.push({
      key,
      partition: key.startsWith('v') ? 'new' : 'previous',
      r1_A: geo.r1,
      r2_A: geo.r2,
      angle_deg: angle,
      raw_r_D: norm(rawR),
      raw_u_D: norm(rawU),
      raw_vector_gap_D: err(rawR, rawU),
      core_r_fit_D: norm(v.cr),
      core_u_fit_D: norm(v.cu),
      core_vector_gap_D: err(v.cr, v.cu),
      core_r_control_D: control?.r ?? null,
      core_u_control_D: control?.u ?? null,
      core_r_control_diff_D: control ? norm(v.cr) - control.r : null,
      core_u_control_diff_D: control ? norm(v.cu) - control.u : null,
      center_only_r_diff_D: control ? v.r[0] + offset.r - control.r : null,
      center_only_u_diff_D: control ? v.u[0] + offset.u - control.u : null,
      core_r_literature_diff_D: benchmark === null ? null : norm(v.cr) - benchmark,
      core_u_literature_diff_D: benchmark === null ? null : norm(v.cu) - 1.4942,
      core_r_direct_minus_source_D: benchmark === null ? null : control.r - benchmark,
      core_u_direct_minus_source_D: benchmark === null ? null : control.u - 1.4942,
      UHF_seed_S2: (ucc['+z'].referenceS2 + ucc['-z'].referenceS2) / 2,
      raw_r_fit_error_D: err(v.r, rawR),
      raw_u_fit_error_D: err(v.u, rawU),
      CASSCF_r_D: norm(sr),
      CASSCF_u_D: norm(su),
      CASSCF_vector_gap_D: err(sr, su),
      CASSCF_r_fit_error_D: err(v.sr, sr),
      CASSCF_u_fit_error_D: err(v.su, su),
      NEVPT2_r_D: norm(nr),
      NEVPT2_u_D: norm(nu),
      NEVPT2_vector_gap_D: err(nr, nu),
      calibrated_r_D: norm(v.mr),
      calibrated_u_D: norm(v.mu),
      calibrated_vector_gap_D: err(v.mr, v.mu),
      calibrated_r_z_D: v.mr[0],
      calibrated_r_x_D: v.mr[1],
      calibrated_u_z_D: v.mu[0],
      calibrated_u_x_D: v.mu[1],
      restricted_TZ_D: norm(tz),
      common_shift_D: basisShift,
      r_error_before_shift_D: err(v.mr, transfer),
      u_error_before_shift_D: err(v.mu, transfer),
      v030_D: Math.hypot(oldProfile.axial[0], oldProfile.lateral[0]),
      restricted_paper_D: benchmark,
      diff_vs_paper_D: benchmark === null ? null : norm(v.mu) - benchmark,
      unrestricted_paper_D: benchmark === null ? null : 1.4942,
      cross_method_diff_D: benchmark === null ? null : norm(v.mu) - 1.4942,
    });
  }
  checks.sort((a, b) => holdC.indexOf(a.key) - holdC.indexOf(b.key));
  const summary = {
    training: 39,
    heldOut: checks.length,
    independentStarts: s2.length,
    maximumFinalAbsS2: max(s2),
    unrestrictedRepeat: {
      key: 'v04',
      pairedFieldSamples: repeats.length,
      maxResidual: max(repeats.flatMap((p) => p.repeats.map((r) => r.residual))),
      maxEnergyGap_Ha: max(repeats.map((p) => p.repeats[1].ccsdt - p.repeats[0].ccsdt)),
    },
    maxSingletRootEnergyGap_Ha: max(energies),
    allSingletGap_D: stats(diff),
    allNevptGap_D: stats(nev),
    paper: checks[0],
    center: { ...coreCenter, offset },
    corrections,
    extrapolationChecks: checks
      .filter((r) => r.core_u_control_D != null)
      .map((r) => ({
        key: r.key,
        center_r_D: r.center_only_r_diff_D,
        center_u_D: r.center_only_u_diff_D,
        diff_r_D: r.core_r_control_diff_D,
        diff_u_D: r.core_u_control_diff_D,
      })),
    residuals: Object.fromEntries(
      Object.keys(checks[0])
        .filter((k) => /gap_D|error.*_D/.test(k))
        .map((k) => [k, stats(checks.map((r) => r[k]))]),
    ),
  };
  assert.equal(checks.length, 12);
  assert.ok(max(s2) < 1e-8 && max(energies) < 1e-8 && max(diff) < 1e-7);
  assert.ok(summary.residuals.calibrated_vector_gap_D.maxAbs < 1e-7);
  assert.ok(summary.residuals.CASSCF_u_fit_error_D.maxAbs < 0.0003);
  assert.ok(summary.residuals.u_error_before_shift_D.maxAbs < 0.001);
  assert.ok(Math.abs(checks[0].diff_vs_paper_D) < 0.0017);
  assert.equal(summary.extrapolationChecks.length, 4);
  const group = summary.extrapolationChecks;
  assert.ok(
    mean(group.map((t) => t.diff_u_D)) < mean(group.map((t) => t.center_u_D)),
    '几何修正未改善独立构型的非受限参考',
  );
  assert.ok(Math.abs(checks[0].core_r_literature_diff_D) < 0.01);
  assert.ok(Math.abs(checks[0].core_u_literature_diff_D) < 0.01);
  for (const side of ['r', 'u']) {
    const field = 'core_' + side + '_';
    almost(
      checks[0][field + 'control_diff_D'] + checks[0][field + 'direct_minus_source_D'],
      checks[0][field + 'literature_diff_D'],
    );
  }
  return { checks, summary };
}
// Recompute each energy contribution before forming a tensor. The
// separate MP2 core increment uses +/- fields with a common RHF density.
function coreReference(name) {
  const q = rows.direction[name] ?? rows.sources[name].fields;
  const hf = tensor(q['5mp2'], 'hf');
  const mp5 = tensor(q['5mp2'], 'mp2');
  const hfQ = tensor(q.qmp2, 'hf');
  const mpQ = tensor(q.qmp2, 'mp2');
  const ccQ = tensor(q.qcc);
  const mpT = tensor(old.points[name]?.Tfmp2 ?? q.tmp2, 'mp2');
  const ccT = tensor(old.points[name]?.Tfcc ?? q.tcc);
  const cv = q.cv;
  return ['z', 'x'].map((axis, i) => {
    const mp = mp5[i] - hf[i],
      post = ccQ[i] - mpQ[i];
    const valence =
      hf[i] + mp + (64 / 61) * (mp - mpQ[i] + hfQ[i]) + post + (27 / 37) * (post - ccT[i] + mpT[i]);
    const scale = bohr ** 3 / h ** 2;
    const change = (tag, term) => (cv['00'][term] - cv[tag + axis][term]) * scale;
    const contribution = (tag) => change(tag, 'ae') - change(tag, 'fc');
    for (const method of ['hf', 'ae', 'fc'])
      almost(cv['+' + axis][method], cv['-' + axis][method], 1e-9);
    const correction = contribution('+') + contribution('-');
    const sensitivity = contribution('2') / 2 - correction;
    assert.ok(Math.abs(sensitivity) < 1e-4, '芯层场强敏感性 ' + name);
    return { valence, correction, sensitivity, total: valence + correction };
  });
}
function independentNitrogen() {
  assert.deepEqual(
    view.n2.map((r) => Math.round(r.r * 1000)),
    [...holdN, ...extraN].sort((a, b) => a - b),
  );
  assert.ok([...holdN, ...extraN].every((k) => !fitN.includes(k)));
  const checks = [];
  for (const n of [...holdN, ...extraN]) {
    const name = 'n' + n,
      r = n / 1000;
    const pair = L.comparison({ bohr: r, type: 'n2' });
    const t = tensor(old.points[name]?.Tfcc ?? rows.direction[name].tcc);
    const axes = ['parallel', 'transverse'];
    const line = { R_bohr: r, R_A: r * bohr, partition: holdN.includes(n) ? 'previous' : 'new' };
    const actual = tensor(rows.direction[name].qcc);
    const core = coreReference(name);
    for (const [i, axis] of axes.entries()) {
      almost(pair.reference.increment[i], core[i].correction);
      line['fc_extrapolated_' + axis + '_A3'] = core[i].valence;
      line['cv_increment_' + axis + '_A3'] = core[i].correction;
      line['cv_2f_minus_f_' + axis + '_A3'] = core[i].sensitivity;
    }
    for (const [basis, trueValues] of [
      ['tz', t],
      ['qz', actual],
      ['core', core.map((point) => point.total)],
    ]) {
      assert.equal(!!trueValues, !!pair.reference[basis]);
      if (trueValues) almost(err(pair.reference[basis], trueValues), 0);
      for (const [i, axis] of axes.entries()) {
        const k = basis + '_' + axis;
        line[k + '_A3'] = pair[basis][i];
        line[k + '_check_A3'] = trueValues?.[i] ?? null;
        line[k + '_error_A3'] = trueValues ? pair[basis][i] - trueValues[i] : null;
        line[k + '_v030_error_A3'] = trueValues ? pair.legacy[i] - trueValues[i] : null;
      }
    }
    const meanOf = (v) => (v[0] + 2 * v[1]) / 3,
      split = (v) => v[0] - v[1];
    const q = rows.direction[name];
    const mp2q = q.qmp2 ? tensor(q.qmp2, 'mp2') : null;
    const mp25 = q['5mp2'] ? tensor(q['5mp2'], 'mp2') : null;
    // Do not use fitted values to construct a validation target.
    const low = old.points[name]?.Tfmp2 ?? q.tmp2;
    const corr = (fields) => split(tensor(fields, 'mp2')) - split(tensor(fields, 'hf'));
    const target =
      split(tensor(q['5mp2'], 'hf')) +
      (125 * corr(q['5mp2']) - 64 * corr(q.qmp2)) / 61 +
      (64 * (split(actual) - split(mp2q)) - 27 * (split(t) - split(tensor(low, 'mp2')))) / 37;
    almost(target, pair.reference.split);
    const both = pair.mean
      ? [pair.mean.mean + (2 * target) / 3, pair.mean.mean - target / 3]
      : null;
    if (both) almost(err(pair.reference.limit, both), 0);
    else assert.equal(pair.reference.limit, undefined);
    for (const [i, axis] of axes.entries()) {
      line['limit_' + axis + '_check_A3'] = both?.[i] ?? null;
      line['limit_' + axis + '_error_A3'] = both ? pair.limit[i] - both[i] : null;
      line['limit_' + axis + '_v030_error_A3'] = both ? pair.legacy[i] - both[i] : null;
    }
    Object.assign(line, {
      v030_parallel_A3: pair.legacy[0],
      v030_transverse_A3: pair.legacy[1],
      limit_parallel_A3: pair.limit[0],
      limit_transverse_A3: pair.limit[1],
      limit_check_split_A3: target,
      limit_split_error_A3: target == null ? null : split(pair.limit) - target,
      lang_mode_parallel_A3: pair.lang[0],
      lang_mode_transverse_A3: pair.lang[1],
      lang_mode_mean_A3: meanOf(pair.lang),
      lang_mean_A3: pair.mean?.mean ?? null,
      lang_mode_error_A3: pair.mean ? meanOf(pair.lang) - pair.mean.mean : null,
      qz_minus_tz_parallel_A3: actual ? actual[0] - t[0] : null,
      qz_minus_tz_transverse_A3: actual ? actual[1] - t[1] : null,
      mp2_5z_minus_qz_parallel_A3: mp25 ? mp25[0] - mp2q[0] : null,
      mp2_5z_minus_qz_transverse_A3: mp25 ? mp25[1] - mp2q[1] : null,
    });
    almost(split(pair.lang), split(pair.qz));
    almost(meanOf(pair.lang), meanOf(pair.legacy));
    almost(meanOf(pair.limit), meanOf(pair.legacy));
    almost(pair.meanGap, meanOf(pair.core) - meanOf(pair.limit));
    if (pair.mean) almost(pair.coreMeanError, meanOf(pair.core) - pair.mean.mean);
    else assert.equal(pair.coreMeanError, null);
    line.core_minus_lang_fit_A3 = pair.meanGap;
    line.core_minus_lang_check_A3 = pair.coreMeanError;
    checks.push(line);
  }
  const score = (list, level, component) => {
    const x = level + '_' + component;
    const after = list.map((r) => r[x + '_error_A3']);
    const before = list.map((r) => r[x + '_v030_error_A3']);
    const improved = after.filter((e, j) => Math.abs(e) < Math.abs(before[j])).length;
    return { before: stats(before), after: stats(after), improved };
  };
  const summary = {};
  for (const [key, level, list] of [
    ['TZ', 'tz', checks],
    ['TZ_new', 'tz', checks.slice(3)],
    ['TZ_previous', 'tz', checks.slice(0, 3)],
    ['QZ', 'qz', checks],
    ['QZ_new', 'qz', checks.slice(3)],
    ['QZ_previous', 'qz', checks.slice(0, 3)],
  ]) {
    summary[key] = {};
    for (const component of ['parallel', 'transverse']) {
      const v = score(list, level, component);
      assert.equal(v.improved, v.after.n);
      assert.ok(v.after.maxAbs < (level === 'tz' ? 0.0003 : 0.0015));
      summary[key][component] = v;
    }
  }
  summary.Lang_mean = stats(checks.slice(0, 3).map((x) => x.lang_mode_error_A3));
  summary.core = Object.fromEntries(
    ['parallel', 'transverse'].map((axis) => [axis, score(checks, 'core', axis)]),
  );
  summary.core_field_sensitivity = stats(
    [...fitN, ...holdN, ...extraN].flatMap((n) => coreReference('n' + n).map((s) => s.sensitivity)),
  );
  summary.core_mean_check = stats(
    checks.filter((r) => r.core_minus_lang_check_A3 != null).map((r) => r.core_minus_lang_check_A3),
  );
  assert.equal(summary.core_mean_check.n, 3);
  for (const axis of Object.values(summary.core)) {
    assert.equal(axis.after.n, 10);
    assert.ok(axis.after.maxAbs < 0.002);
    assert.ok(axis.after.mae < axis.before.mae);
  }
  summary.compositeSplit = stats(checks.map((x) => x.limit_split_error_A3));
  summary.composite = Object.fromEntries(
    ['parallel', 'transverse'].map((axis) => [
      axis,
      score(
        checks.filter((s) => s.limit_parallel_check_A3 != null),
        'limit',
        axis,
      ),
    ]),
  );
  assert.equal(summary.composite.parallel.after.n, 3);
  assert.equal(summary.compositeSplit.n, 10);
  assert.ok(summary.compositeSplit.maxAbs < 0.002);
  assert.ok(summary.Lang_mean.maxAbs < 0.000013);
  checks.sort((a, b) => a.R_bohr - b.R_bohr);
  return { checks, summary };
}

function external() {
  // Source precision matters: these are 3 and 4 decimal benchmarks.
  // Round only for presentation. Neither reference trains any coefficient.
  const records = [];
  for (const [id, d, parallel, transverse] of [
    ['hh', 2 * 0.5488, 2.184, 1.506],
    ['hr46', 2.23661922 - 1.12684078, 1.7513 + (2 * 0.7012) / 3, 1.7513 - 0.7012 / 3],
  ]) {
    const m = L.comparison({ type: 'n2', bohr: d / bohr });
    assert.equal(m.reference, null);
    assert.equal(m.external.id, id);
    almost(m.direct.bohr, d / bohr);
    almost(rows.sources[id].bohr, d / bohr);
    const independent = {
      core: coreReference(id).map((t) => t.total),
      tz: tensor(rows.sources[id].fields.tcc),
      qz: tensor(rows.sources[id].fields.qcc),
    };
    almost(m.external.parallel, parallel);
    almost(m.external.transverse, transverse);
    for (const k of ['legacy', 'tz', 'qz', 'lang', 'limit', 'core']) {
      const curve = k === 'legacy' ? k : 'n2-' + k;
      const w = L.page('nitrogen', undefined, curve).edits[0].state;
      L.setGeometry(w, { bohr: d / bohr });
      const result = M.evaluate(w).electronic.surface;
      const [a, b] = m[k];
      almost(result.parallel, a);
      almost(result.transverse, b);
      const basis = id === 'hr46' ? m.external[k] : null;
      const direct = independent[k];
      if (direct) {
        almost(err(direct, m.direct[k]), 0);
        for (const [i, target] of [parallel, transverse].entries()) {
          const delta = m[k][i] - direct[i];
          almost(delta + direct[i] - target, m[k][i] - target);
          assert.ok(Math.abs(delta) < 0.002, '文献位置的拟合与独立复算不一致');
        }
      }
      records.push({
        id,
        source: m.external.url,
        R_A: d,
        R_bohr: d / bohr,
        curve,
        parallel_A3: a,
        transverse_A3: b,
        target_parallel_A3: parallel,
        target_transverse_A3: transverse,
        diff_parallel_A3: a - parallel,
        diff_transverse_A3: b - transverse,
        split_error_A3: a - b - (parallel - transverse),
        mean_error_A3: (a - parallel + 2 * (b - transverse)) / 3,
        direct_parallel_A3: direct?.[0] ?? null,
        direct_transverse_A3: direct?.[1] ?? null,
        fit_minus_direct_parallel_A3: direct ? a - direct[0] : null,
        fit_minus_direct_transverse_A3: direct ? b - direct[1] : null,
        direct_minus_source_parallel_A3: direct ? direct[0] - parallel : null,
        direct_minus_source_transverse_A3: direct ? direct[1] - transverse : null,
        finite_same_basis_parallel_A3: basis ? basis[0] : null,
        finite_same_basis_transverse_A3: basis ? basis[1] : null,
        diff_same_basis_parallel_A3: basis ? a - basis[0] : null,
        diff_same_basis_transverse_A3: basis ? b - basis[1] : null,
      });
    }
  }
  return records;
}

function compareExternal(records) {
  const metrics = {};
  for (const curve of ['legacy', ...law.options.n2]) {
    const examples = records.filter((r) => r.curve === curve);
    assert.equal(examples.length, 2);
    const parallel = examples.map((r) => r.diff_parallel_A3);
    const transverse = examples.map((r) => r.diff_transverse_A3);
    metrics[curve] = {
      parallel: stats(parallel),
      transverse: stats(transverse),
      components: stats([...parallel, ...transverse]),
      anisotropy: stats(examples.map((r) => r.split_error_A3)),
    };
  }
  const chosen = law.options.n2[0],
    previous = metrics.legacy;
  assert.equal(chosen, 'n2-core');
  for (const axis of ['parallel', 'transverse', 'anisotropy']) {
    assert.ok(metrics[chosen][axis].mae < previous[axis].mae, axis + ' external MAE');
  }
  assert.ok(metrics[chosen].components.maxAbs < previous.components.maxAbs);
  // Preserve every regression. An aggregate improvement does not mean
  // that every component at each geometry has improved.
  const worse = [];
  for (const old of records.filter((r) => r.curve === 'legacy')) {
    const current = records.find((r) => r.curve === chosen && r.id === old.id);
    for (const axis of ['parallel', 'transverse']) {
      const k = 'diff_' + axis + '_A3';
      if (Math.abs(current[k]) > Math.abs(old[k]))
        worse.push({ id: old.id, distance_A: old.R_A, axis, old_A3: old[k], new_A3: current[k] });
    }
  }
  assert.equal(worse.length, 0, '以下方向对照出现退步 ' + JSON.stringify(worse));
  return { chosen, metrics, worse };
}

function forces() {
  const result = [];
  for (const k of [...law.options.ch2, ...law.options.n2]) {
    const isN = k.startsWith('n2');
    const p = L.page(isN ? 'nitrogen' : 'methylene', undefined, k);
    const w = p.edits[0].state;
    const grid = L.sweep(w);
    const checked = verify(L.sweepCSV(grid));
    assert.equal(checked.count, grid.length);
    const dirs = ['x', 'y', 'z'];
    const angles = grid.map((row) => (isN ? { bohr: row.R_bohr } : { angle: row.angle_deg }));
    const points = [],
      torques = [],
      nets = [],
      dipoles = [];
    for (const point of angles) {
      L.setGeometry(w, point);
      const current = M.evaluate(w);
      nets.push(norm(current.net));
      torques.push(current.torqueGap);
      const h = 2e-6;
      for (const [i, a] of current.atoms.entries()) {
        for (const [j, axis] of dirs.entries()) {
          const x = a[axis];
          a[axis] = x + h;
          const plus = M.evaluate(w).energy;
          a[axis] = x - h;
          const minus = M.evaluate(w).energy;
          a[axis] = x;
          points.push((minus - plus) / (2 * h) - current.forces[i][j]);
        }
      }
      for (let i = 0; i < 3; i++) {
        const f = w.chem.drive.field;
        const x = f[i];
        f[i] = x + h;
        const plus = M.evaluate(w).energy;
        f[i] = x - h;
        const minus = M.evaluate(w).energy;
        f[i] = x;
        dipoles.push(
          (4.803204713 * (minus - plus)) / (2 * h) - current.permanent[i] - current.induced[i],
        );
      }
    }
    const item = {
      curve: k,
      points: grid.length,
      forceCoordinates: points.length,
      dipoleComponents: dipoles.length,
      maxForceGap_eV_A: max(points),
      maxDipoleGap_D: max(dipoles),
      maxNet_eV_A: max(nets),
      maxTorqueGap_eV: max(torques),
    };
    assert.ok(
      max(points) < 1e-8 && max(dipoles) < 1e-8 && max(nets) < 1e-10 && max(torques) < 1e-10,
    );
    result.push(item);
  }
  return result;
}

// Two different questions. Does the force integrate to the energy
// change in the implementation? Does it also predict the difference
// between electronic calculations excluded from the fit?
function fieldWork(n2) {
  const data = [];
  function add(molecule, curve, axis, from, to, work, drop, target, simpson = null) {
    assert.ok([work, drop, target].every(Number.isFinite));
    data.push({
      molecule,
      curve,
      axis,
      from,
      to,
      field_work_eV: work,
      model_energy_drop_eV: drop,
      quadrature_residual_eV: work - drop,
      simpson_8_residual_eV: simpson===null?null:simpson-drop,
      held_out_work_eV: target,
      difference_from_holdout_eV: work - target,
    });
  }
  for (const k of ['core', 'tz', 'qz']) {
    const curve = 'n2-' + k;
    for (const axis of ['parallel', 'transverse']) {
      const w = L.page('nitrogen', undefined, curve).edits[0].state;
      M.retune(w, axis === 'parallel' ? [0.02, 0, 0] : [0, 0, 0.02]);
      const scan = L.sweep(w);
      const at = (r) => scan.find((t) => t.R_bohr === r.R_bohr);
      const check = k + '_' + axis + '_check_A3';
      const scale = (0.5 * 0.02 ** 2) / (27.211386245981 * bohr);
      for (let i = 1; i < n2.length; i++) {
        const a = n2[i - 1],
          b = n2[i],
          l = at(a),
          r = at(b);
        add(
          'N2',
          curve,
          axis,
          a.R_bohr,
          b.R_bohr,
          r.field_work_eV - l.field_work_eV,
          l.energy_eV - r.energy_eV,
          scale * (b[check] - a[check]),
        );
      }
    }
  }
  // Fix the bisector and molecular plane. Reverse the field to cancel
  // the even, induced term. Work is invariant to centre-of-mass shifts
  // because the external force sums to zero for the neutral molecule.
  for (const curve of law.options.ch2) {
    const w = L.page('methylene', undefined, curve).edits[0].state;
    const k = law.key[curve];
    const targets = holdC
      .map((id) => view.ch2.find((p) => p.key === id))
      .filter((t) => !k.startsWith('c') || t.core);
    function projection(t) {
      const mu = k.startsWith('c')
        ? [t.core[k === 'cr' ? 0 : 1], 0]
        : k.startsWith('m')
          ? t.tz
          : t[k];
      // The constant common TZ shift drops out on a fixed body axis.
      return (0.016 * mu[0] + 0.012 * mu[1]) / 4.803204713;
    }
    for (let j = 1; j < targets.length; j++) {
      const a = targets[j - 1],
        b = targets[j];
      const dr = [b.r1 - a.r1, b.r2 - a.r2],
        da = b.angle - a.angle;
      const dh = (da * Math.PI) / 360;
      let work = 0,
        simpson=0,
        drop = 0;
      // Changing stretch and bend together gives mixed terms through
      // degree five. Along this straight path in internal coordinates
      // the odd field force can therefore be quartic. The two Boole
      // panels integrate it exactly. Retain Simpson as a diagnostic.
      const weights=[7,32,12,32,14,32,12,32,7];
      const count = weights.length-1;
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const r1 = a.r1 + t * dr[0],
          r2 = a.r2 + t * dr[1],
          angle = a.angle + t * da;
        const h = (angle * Math.PI) / 360,
          s = Math.sin(h),
          c = Math.cos(h);
        L.setGeometry(w, { r1, r2, angle });
        for (const sign of [1, -1]) {
          M.retune(w, [sign * 0.012, 0, sign * 0.016]);
          const result = M.evaluate(w);
          if (i === 0) drop += (sign * result.energy) / 2;
          if (i === count) drop -= (sign * result.energy) / 2;
          const weight = weights[i]/180;
          const lowerOrder = (i === 0 || i === count ? 1 : i % 2 ? 4 : 2) / (3 * count);
          for (const [id, len] of [r1, r2].entries()) {
            const dx = (id === 0 ? 1 : -1) * (dr[id] * s + len * c * dh);
            const dz = dr[id] * c - len * s * dh;
            const f = result.forces[1 + id];
            const component=sign * (dx * f[0] + dz * f[2]) / 2;
            work += weight*component;
            simpson += lowerOrder*component;
          }
        }
      }
      add('CH2', curve, 'odd_xz', a.key, b.key, work, drop, projection(b) - projection(a),simpson);
    }
  }
  const summary = [...new Set(data.map((t) => t.curve))].map((curve) => {
    const records = data.filter((t) => t.curve === curve);
    const residual = stats(records.map((t) => t.quadrature_residual_eV));
    const prediction = stats(records.map((t) => t.difference_from_holdout_eV));
    assert.ok(residual.maxAbs < 1e-9, curve + ' 场力做功与能量变化不一致');
    return { curve, residual_eV: residual, prediction_eV: prediction };
  });
  assert.equal(data.length, 126);
  return { data, summary };
}

function dynamics() {
  const experiments = [
    { molecule: 'ch2', a: 'ch2-raw-r', b: 'ch2-raw-u' },
    { molecule: 'ch2', a: 'ch2-cas-r', b: 'ch2-cas-u' },
    { molecule: 'ch2', a: 'ch2-pure-r', b: 'ch2-pure-u' },
    { molecule: 'ch2', a: 'ch2-raw-u', b: 'ch2-pure-u' },
    { molecule: 'n2', a: 'legacy', b: 'n2-tz' },
    { molecule: 'n2', a: 'n2-tz', b: 'n2-qz' },
    { molecule: 'n2', a: 'legacy', b: 'n2-lang' },
    { molecule: 'n2', a: 'n2-lang', b: 'n2-limit' },
    { molecule: 'n2', a: 'legacy', b: 'n2-limit' },
    { molecule: 'ch2', a: 'ch2-core-r', b: 'ch2-core-u' },
    { molecule: 'n2', a: 'n2-limit', b: 'n2-core' },
    { molecule: 'n2', a: 'legacy', b: 'n2-core' },
  ];
  const summary = [];
  for (const options of experiments) {
    const input = {
      ...options,
      steps: 240,
      field: [0.012, -0.004, 0.016],
      wave: { kind: 'cosine', durationFs: 12 },
    };
    const result = call('world_reference', input);
    assert.equal(verify(JSON.stringify(result)).count, input.steps + 1);
    const { rows } = result;
    const item = {
      input,
      frames: rows.length,
      inside: rows.filter((s) => s.a.within && s.b.within).length,
      peakPositionRms_A: max(rows.map((s) => s.positionRms)),
      endPositionRms_A: rows.at(-1).positionRms,
      peakForceRms_eV_A: max(rows.map((s) => s.forceRms)),
      peakPermanentGap_D: max(rows.map((s) => s.permanentGap)),
      peakInducedGap_D: max(rows.map((s) => s.inducedGap)),
    };
    assert.equal(item.inside, rows.length);
    summary.push(item);
  }
  assert.ok(summary[2].peakPositionRms_A < summary[0].peakPositionRms_A * 0.001);
  return summary;
}
function verifyReplay(text) {
  const input = JSON.parse(text.replace(/^\uFEFF/, ''));
  const point = input?.format === 'world-lab/reference-point-1';
  assert.ok(point || input?.format === 'world-lab/reference-1', '请提供本帧对照或双轨迹 JSON');
  assert.ok(input.page && input.version, '需要浏览器导出文件，纯接口响应请使用 check:field');
  const count = point ? 1 : verify(text).count;
  const tape = new N.Tape(N.restore(input));
  if (!point) assert.equal(tape.page.referenceCurve, input.b, '对照模型与存档不符');
  const actual = point ? S.exportPoint(tape) : S.exportTrack(tape, tape.page.referenceCurve);
  // Different JS engines can disagree in the last bits of trig functions.
  // Compare every numeric observation with a tight absolute tolerance.
  let maxGap = 0,
    measures = 0;
  function compare(x, y, label) {
    if (typeof x === 'number') {
      assert.ok(Number.isFinite(y), label);
      const gap = Math.abs(x - y);
      assert.ok(gap <= 1e-8, label + ' 与逐帧复算不符，差 ' + gap);
      maxGap = Math.max(maxGap, gap);
      measures++;
    } else if (x && typeof x === 'object') {
      assert.ok(y && typeof y === 'object' && Array.isArray(x) === Array.isArray(y), label);
      assert.deepEqual(Object.keys(x).sort(), Object.keys(y).sort(), label);
      for (const key of Object.keys(x)) compare(x[key], y[key], label + '.' + key);
    } else assert.equal(x, y, label);
  }
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(input).sort());
  for (const key of Object.keys(actual)) {
    if (key !== 'page') compare(actual[key], input[key], key);
  }
  if (point) return { frames: 1, frame: actual.frame, model: actual.curve, measures, maxGap };
  return {
    frames: count,
    first: actual.start,
    last: actual.end,
    a: actual.a,
    b: actual.b,
    measures,
    maxGap,
  };
}

function run() {
  if (process.argv[2] === '--file') {
    assert.ok(process.argv.length > 3, '请在 --file 后提供本帧对照或双轨迹 JSON 的路径');
    for (const file of process.argv.slice(3)) {
      if (fs.statSync(file).size > 48000000) throw Error('场景文件超过 48 MB');
      console.log(path.basename(file), verifyReplay(fs.readFileSync(file, 'utf8')));
    }
    return;
  }
  assert.ok(
    process.argv.slice(2).every((a) => a === '--write'),
    '未知参数',
  );
  const spin = independentSpin(),
    n2 = independentNitrogen();
  console.log(
    'CH2',
    spin.summary.heldOut,
    'held out, max discrepancy between singlet starts (D)',
    spin.summary.allSingletGap_D.maxAbs,
  );
  console.log(
    'CH2 paper at matched geometry',
    spin.summary.paper.calibrated_u_D,
    'D, signed error',
    spin.summary.paper.diff_vs_paper_D,
  );
  console.log(
    'CH2 distinct reference errors (D)',
    spin.summary.paper.core_r_literature_diff_D,
    spin.summary.paper.core_u_literature_diff_D,
    spin.summary.extrapolationChecks,
  );
  for (const k of ['TZ', 'TZ_previous', 'TZ_new', 'QZ', 'QZ_previous', 'QZ_new']) {
    console.log(k, ...['parallel', 'transverse'].map((m) => n2.summary[k][m].after.maxAbs));
  }
  const gradient = forces(),
    traces = dynamics();
  console.log(
    'Nuclear coordinate derivatives',
    gradient.reduce((a, b) => a + b.forceCoordinates, 0),
    'Max residual eV/A',
    max(gradient.map((x) => x.maxForceGap_eV_A)),
  );
  const literature = external();
  const paths = fieldWork(n2.checks);
  const summary = {
    spin: spin.summary,
    nitrogen: n2.summary,
    external: literature,
    externalReview: compareExternal(literature),
    fieldWork: paths.summary,
    gradient,
    traces,
  };
  const payload = {
    'CH2-reference.csv': encode(spin.checks),
    'N2-tensor.csv': encode(n2.checks),
    'N2-external.csv': encode(literature),
    'field-work.csv': encode(paths.data),
    'reference.json': JSON.stringify(summary, null, 2) + '\n',
  };
  for (const [label, scenario, method, alternative] of [
    ['CH2', 'methylene', 'ch2-pure-u', 'ch2-raw-u'],
    ['N2', 'nitrogen', 'n2-core', 'n2-limit'],
  ]) {
    const page = L.page(scenario, undefined, method);
    page.referenceCurve = alternative;
    const w = page.edits[0].state;
    M.program(w, 'cosine', 12);
    L.sweep(w);
    const t = new N.Tape(page);
    for (let j = 0; j < 120; j++) t.advance();
    const compare = S.exportTrack(t, alternative);
    const packet = JSON.stringify(compare);
    assert.equal(verifyReplay(packet).frames, 121);
    const again = new N.Tape(N.restore(JSON.parse(packet)));
    assert.deepEqual(S.exportTrack(again, alternative).rows, compare.rows);
    assert.equal(verify(E.motionCSV(again)).count, 121);
    // Publish only the small, portable replay inputs. Browser exports
    // also include all per-frame measurements and can be much larger.
    payload[label + '.scene.json'] =
      JSON.stringify({ version: N.version, page: compare.page }, null, 2) + '\n';
  }
  payload['request.json'] = JSON.stringify({ ...traces[3].input, every: 10 }, null, 2) + '\n';
  if (process.argv.includes('--write')) {
    for (const [name, value] of Object.entries(payload))
      fs.writeFileSync(path.join(out, 'World-Lab-v0.31-' + name), value);
  } else {
    for (const [name, data] of Object.entries(payload)) {
      const file = path.join(out, 'World-Lab-v0.31-' + name);
      const published = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
      if (name.endsWith('csv')) assert.equal(published, data, name);
      else if (!name.endsWith('.scene.json'))
        assert.deepEqual(JSON.parse(published), JSON.parse(data), name);
      else {
        const t = new N.Tape(N.restore(JSON.parse(published)));
        const fresh = new N.Tape(N.restore(JSON.parse(data)));
        assert.equal(t.now.frame, fresh.now.frame);
        assert.equal(t.page.referenceCurve, fresh.page.referenceCurve);
        assert.deepEqual(t.now.bodies, fresh.now.bodies);
      }
    }
  }
  console.log(
    'Two replay files, ' +
      traces.length +
      ' matched trajectories and ' +
      gradient.length +
      ' field curves verified',
  );
}
if (require.main === module) run();
module.exports = { independentSpin, independentNitrogen, dynamics, forces, external, verifyReplay };
