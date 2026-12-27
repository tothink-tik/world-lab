'use strict';
// Rebuild both the original regression and the refined one. Reveal numerical
// references only after the predictions have been recorded.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const A = require('../src/live-electronic-audit');
const I = require('../src/live-isotope');
const D = require('../src/live-dynamics');
const L = require('../src/live-chemistry-lab');
const E = require('../src/live-electronic');
const N = require('../src/live-notebook');
const API = require('../design/interfaces.cjs');
const { verify } = require('./check-field.cjs');
const { compareTrace } = require('./check-motion.cjs');
const opts = process.argv.slice(2);
const write = opts.includes('--write');
const base = path.resolve(__dirname, '../examples');
const file = (key) => path.join(base, 'World-Lab-v0.29-' + key);
const external = (key) => {
  const arg = opts.find((x) => x.startsWith(key + '='));
  return arg ? fs.readFileSync(arg.slice(key.length + 1), 'utf8') : null;
};
const drain = (g) => {
  let t;
  do t = g.next();
  while (!t.done);
  return t.value;
};
const field = [0.015, 0.019, 0.012];
const near = (x, y, t = 1e-8) =>
  assert.ok(Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) <= t, x + ' vs ' + y);
const profile = { pool: 'extended', kind: 'fundamental', vary: 'joint', refine: true };
function compareTable(reference, text, name) {
  const split = (s) =>
    s
      .replace(/^\uFEFF/, '')
      .trimEnd()
      .split(/\r?\n/)
      .map((row) => row.split(','));
  const a = split(reference),
    b = split(text);
  assert.equal(a.length, b.length, name);
  assert.deepEqual(a[0], b[0]);
  let maximum = 0;
  for (let i = 1; i < a.length; i++) {
    const row = a[i],
      obs = b[i];
    assert.equal(row.length, obs.length, name);
    for (let j = 0; j < row.length; j++)
      if (row[j] !== obs[j]) {
        let x = row[j],
          y = obs[j];
        if (j === 0 && /^angle_\d/.test(x) && /^angle_\d/.test(y)) {
          x = x.slice(6);
          y = y.slice(6);
        }
        const why = name + ' 第 ' + (i + 1) + ' 行 ' + a[0][j] + ' ' + x + ' vs ' + y;
        // Energy curvature and its derived guard weight are sensitive to
        // roundoff across JS engines. Never relax labels or input fields.
        const field = ['field_x', 'field_y', 'field_z'].includes(row[0]);
        const allowed = field ? 1e-12 : row[0] === 'alpha_guard_center' && j === 6 ? 2e-6 : 1e-6;
        assert.ok(
          x.trim() &&
            y.trim() &&
            Number.isFinite(+x) &&
            Number.isFinite(+y) &&
            Math.abs(x - y) <= allowed,
          why,
        );
        maximum = Math.max(maximum, Math.abs(x - y));
      }
  }
  return { rows: a.length - 1, maximum };
}
function save(name, text) {
  if (write) fs.writeFileSync(file(name), text);
  compareTable(fs.readFileSync(file(name), 'utf8'), text, name);
  const key = name.replace(/\.csv$/, '');
  const upload = external(key);
  if (upload !== null) console.log(key, 'browser', compareTable(text, upload, name));
}
function stress(key) {
  const rows = [];
  let variation = [];
  for (const item of A.plan(key, profile)) {
    const fold = drain(A.trial(key, item.formula, profile, item));
    const measure = (show) =>
      key === 'stability' ? A.stability(fold, show) : [A.score(fold, show)];
    const blind = measure(false);
    assert.ok(blind.every((r) => r.reference == null && r.error == null && r.v028Error == null));
    const revealed = measure(true);
    assert.deepEqual(
      blind.map((r) => r.estimate),
      revealed.map((r) => r.estimate),
    );
    assert.ok(
      revealed.every((r) =>
        r.donors.every((k) => !r.excluded.includes(k) && !r.removed.includes(k)),
      ),
    );
    rows.push(...revealed);
    if (key === 'stability') {
      const probe = I.probe(fold.setup);
      // Held-out stress: alter one available donor at a time, in both
      // directions. These are synthetic perturbations, not new observations.
      for (const { formula, target } of probe.electronic.alpha.rows)
        for (const scale of [0.99, 1.01]) {
          const mod = I.probe(
            fold.setup,
            { refine: true, data: [{ formula, alpha: target * scale }] },
            false,
          );
          const test = E.subsets(mod.electronic).filter((x) => x.donors.includes(formula));
          for (const x of test) {
            const ref = revealed[0].reference;
            variation.push({
              formula: item.formula,
              donor: formula,
              scale,
              reference: ref,
              error: x.predicted - ref,
              v028Error: x.v028 - ref,
              soft: x.guard.mode === 'soft',
            });
          }
        }
    }
  }
  const fixed = key === 'stability';
  assert.equal(rows.length, fixed ? 512 : 44);
  const old = fs
    .readFileSync(
      path.join(base, 'World-Lab-v0.28-' + (fixed ? 'stability' : 'sensitivity') + '.csv'),
      'utf8',
    )
    .trim()
    .split(/\r?\n/);
  const names = old.shift().split(',');
  assert.equal(old.length, rows.length);
  const map = new Map(
    old.map((line) => {
      const vals = line.split(',');
      const get = (k) => vals[names.indexOf(k)];
      return [[get('formula'), get('removed'), get('donors')].join('|'), +get('estimate')];
    }),
  );
  for (const r of rows) {
    const k = [r.formula, r.removed.join(' '), r.donors.join(' ')].join('|');
    near(r.v028, map.get(k), 1e-6);
    map.delete(k);
    if (r.guardMode === 'soft') assert.ok(!r.capped && r.logSlope > 0);
  }
  assert.equal(map.size, 0);
  const compare = (g) => A.compare(g, 'v028Error', 1e-8);
  const n = rows.filter((x) => x.formula === 'N2');
  const score = compare(n);
  assert.ok(score.current < score.baseline && score.worse === 0);
  assert.ok(compare(rows).current <= compare(rows).baseline);
  const count = (g, fn) => new Set(g.map((r) => fn(r).toFixed(8))).size;
  console.log(
    key,
    'N2 MAE',
    score.baseline,
    '→',
    score.current,
    'distinct',
    count(n, (r) => r.v028),
    '→',
    count(n, (r) => r.estimate),
  );
  console.log(key, 'all', JSON.stringify(compare(rows)));
  save(key + '.csv', A.csv(rows));
  const limits = A.resolution(rows);
  assert.equal(limits.length, 5);
  near(limits[1].current, score.current);
  assert.ok(limits[0].worse > 0, '核对末位敏感性');
  save(
    key + '-labels.csv',
    [
      'context,target_A3,n,v028_MAE_A3,current_MAE_A3,improved,worse',
      ...limits.map((v) => Object.values(v).join(',')),
    ].join('\n') + '\n',
  );
  if (fixed) {
    const lines = [
      'formula,modified_donor,scale,n,baseline_MAE,current_MAE,improved,same,worse,logarithmic',
    ];
    const groups = new Map();
    for (const r of variation) {
      const k = [r.formula, r.donor, r.scale].join(',');
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    for (const [k, g] of groups) {
      const s = compare(g);
      lines.push(
        [
          k,
          g.length,
          s.baseline,
          s.current,
          s.better,
          s.count - s.better - s.worse,
          s.worse,
          g.filter((r) => r.soft).length,
        ].join(','),
      );
    }
    console.log('donor stress', JSON.stringify(compare(variation)));
    save('donor-stress.csv', lines.join('\n') + '\n');
  }
}
function distance() {
  const rows = [];
  for (const item of A.plan('distance', profile)) {
    const fold = drain(A.trial('distance', item.formula, profile, item));
    const blind = A.score(fold, false);
    assert.ok(
      ['reference', 'uncertainty', 'error', 'within', 'source'].every((k) => blind[k] === null),
    );
    const shown = A.score(fold, true);
    near(shown.distance, item.bohr * 0.529177210544, 1e-12);
    assert.equal(shown.estimate, blind.estimate);
    assert.ok(shown.donors.length >= 4 && !shown.donors.includes('N2'));
    const tensor = fold.sample.field.tensor;
    near(tensor.reduce((s, r, i) => s + r[i], 0) / 3, shown.direct);
    near((shown.parallel + 2 * shown.transverse) / 3, shown.estimate);
    near(shown.estimate, shown.secondMP2 + (shown.deltaParallel + 2 * shown.deltaTransverse) / 3);
    for (const k of ['Parallel', 'Transverse'])
      near(shown['delta' + k], (4 * shown['half' + k] - shown['full' + k]) / 3);
    assert.ok(shown.residual < 5e-10 && shown.difference < 0.005);
    assert.ok(
      shown.uncertainty > 0 && Math.abs(shown.estimate - shown.reference - shown.error) < 1e-12,
    );
    console.log(
      'N2 R',
      shown.bohr,
      'trace / 3',
      shown.estimate,
      'reference',
      shown.reference,
      'delta',
      shown.error,
    );
    rows.push(shown);
  }
  assert.equal(rows.length, 3);
  assert.ok(rows[0].estimate < rows[1].estimate && rows[1].estimate < rows[2].estimate);
  save('distance.csv', A.csv(rows));
}
function single(scene, spin) {
  const w = L.scene(scene);
  for (let i = 0; i < 150; i++) D.step(w);
  const sample = L.specimen(w, 1);
  const s = I.prepare(
    sample,
    { mode: 0, stop: 2100, target: sample.atoms.map((x) => D.chemistry.Nu.light(x.k)) },
    { source: 'transfer', kind: 'fundamental', pool: 'extended', spin },
    true,
  );
  const compact = I.setProbe(s, { refine: true, field });
  const report = I.summarize(s, { rows: [], edited: null }, true);
  const q = report.electric.electronic;
  assert.equal(compact.electronic.reference, null);
  assert.deepEqual(compact.electronic.field, q.field);
  const csv = E.csv(report);
  const blind = E.csv(I.summarize(s, { rows: [], edited: null }, false));
  assert.equal(verify(csv).count, 1);
  const standard = I.probe(s, { refine: false, field }).electronic;
  const brief = {
    formula: report.B.formula,
    method: q.field.method,
    plainMu: standard.field.magnitude,
    mu: q.field.magnitude,
    alpha: q.alpha.predicted,
    trace: q.field.tensorMean,
  };
  near(q.alpha.predicted, standard.alpha.predicted);
  if (scene === 'methylene') {
    const refined = q.dipole.refined;
    const weak = q.dipole.weak;
    assert.equal(q.field.method, 'cluster');
    assert.equal(standard.field.method, 'pair');
    assert.ok(refined.referenceS2 < 1e-9 && refined.delta < 0.005);
    for (const j of [0, 1, 2])
      near(q.field.permanent[j], (4 * refined.half.vector[j] - weak.expanded.vector[j]) / 3);
    for (const method of ['mixed', 'pair', 'cluster']) {
      const reading = I.probe(s, { refine: true, field, singlet: method });
      const state = structuredClone(s.w);
      E.drive(state, s, reading, null, 'both');
      const measured = D.chemistry.Motion.evaluate(state);
      assert.ok(measured.peak > 0);
      near(verify(E.csv({ ...report, electric: reading })).count, 1);
      near(
        reading.electronic.field.magnitude,
        (method === 'cluster' ? refined : method === 'mixed' ? weak : q.dipole.pair).magnitude,
      );
    }
    Object.assign(brief, {
      stepDelta: refined.delta,
      referenceS2: refined.referenceS2,
      basisDelta: refined.basisDifference,
      lowSpinUHF: weak.s2,
    });
    for (const r of q.reference.aux.filter((x) => x.property === 'mu')) {
      assert.ok(Math.abs(brief.mu - r.value) < Math.abs(brief.plainMu - r.value));
    }
  } else {
    const second = q.polar.second;
    const p = q.field.axial.predicted;
    const old = standard.field.axial.predicted;
    assert.ok(second?.stable && second.curvature.stable && q.field.trial);
    const t = q.field.trial;
    assert.deepEqual(t.previousAxes, old);
    const ref = q.reference.axial.components;
    const gap = (v) => v[0] - v[1];
    const concat = (a) => a.concat(gap(a));
    near((p[0] + 2 * p[1]) / 3, q.field.tensorMean);
    if (scene === 'carbon') {
      assert.ok(t.weight > 0.99);
      for (let i = 0; i < 3; i++)
        assert.ok(
          Math.abs(concat(p)[i] - concat(ref)[i]) < Math.abs(concat(old)[i] - concat(ref)[i]),
        );
    } else {
      assert.equal(t.weight, 0);
      assert.deepEqual(old, p);
    }
    Object.assign(brief, {
      dualWeight: t.weight,
      old: concat(old),
      axes: concat(p),
      w4: concat(ref),
    });
  }
  const params = I.setProbe(s, compact.request);
  const page = N.page('场力复验', s.w);
  page.isotopeStudy = s.study;
  page.structureTab = 'isotope';
  const tape = new N.Tape(page);
  tape.advance();
  const target = scene === 'methylene' ? 'opposed' : 'both';
  tape.change(target, (world) => E.drive(world, s, params, null, target));
  const sim = E.driveTrace(tape).last;
  assert.equal(sim.rms + sim.partner.rms, 0);
  const baseline = structuredClone(tape.now);
  D.chemistry.Motion.configure(baseline, null);
  let maxNet = 0,
    maxTorque = 0,
    maxGrad = 0;
  const check = (world) => {
    const M = D.chemistry.Motion;
    const parts = ['A', 'B'].map((a) => M.forArm(world.chem.drive, a));
    const total = () => parts.reduce((u, d) => u + M.evaluate(world, d).energy, 0);
    for (const d of parts) {
      const r = M.evaluate(world, d);
      maxNet = Math.max(maxNet, Math.hypot(...r.net));
      maxTorque = Math.max(maxTorque, r.torqueGap);
      for (const [i, a] of r.atoms.entries())
        for (const [j, k] of ['x', 'y', 'z'].entries()) {
          const old = a[k],
            h = 1e-6;
          a[k] = old + h;
          const hi = total();
          a[k] = old - h;
          const lo = total();
          a[k] = old;
          maxGrad = Math.max(maxGrad, Math.abs(r.forces[i][j] + (hi - lo) / (2 * h)));
        }
    }
  };
  for (let i = 0; i <= 650; i++) {
    if (i % 50 === 0) check(tape.now);
    if (i % 10 === 0) {
      const row = E.driveTrace(tape).last;
      for (const group of [row, row.partner])
        for (const member of group.members) {
          const a = D.byId(baseline, member.id);
          assert.deepEqual(member.free, [a.x, a.y, a.z]);
        }
    }
    if (i < 650) {
      tape.advance();
      D.step(baseline);
    }
  }
  const data = E.motionCSV(tape);
  const end = E.driveTrace(tape).last;
  assert.equal(verify(data).count, 651);
  assert.ok(end.partner.rms > 1e-7 && end.rms > 1e-7);
  near(maxGrad, 0, 1e-8);
  near(maxNet, 0, 1e-10);
  near(maxTorque, 0, 1e-9);
  const replay = new N.Tape(N.restore(JSON.parse(JSON.stringify(N.packet(tape)))));
  assert.equal(E.motionCSV(replay) === data, true);
  tape.seek(11);
  const sampleRows = E.motionCSV(tape);
  tape.seek(151);
  assert.equal(E.driveTrace(tape).rows.length, 151);
  tape.seek(651);
  assert.equal(E.motionCSV(tape) === data, true);
  Object.assign(brief, {
    target,
    rmsA: end.partner.rms,
    rmsB: end.rms,
    maxGrad,
    maxNet,
    maxTorque,
  });
  console.log('sample', JSON.stringify(brief));
  return { data, csv, blind, brief, sampleRows };
}
function experiments() {
  const results = [];
  for (const [name, spin] of [
    ['methylene', 1],
    ['carbon', 0],
    ['nitrogen', 0],
  ]) {
    const r = single(name, spin);
    results.push(r.brief);
    if (write) {
      fs.writeFileSync(file(name + '-electronic.csv'), r.csv);
      fs.writeFileSync(file(name + '-start.csv'), r.sampleRows);
    }
    const reference = fs.readFileSync(file(name + '-electronic.csv'), 'utf8');
    assert.equal(verify(reference).count, 1);
    compareTable(reference, r.csv, name);
    const electronic = external(name + '-electronic');
    if (electronic !== null) {
      assert.equal(verify(electronic).count, 1);
      const visible = electronic
        .split(/\r?\n/)
        .some((line) => line.startsWith('spatial,') && line.split(',')[5]);
      console.log(
        name,
        'electronic',
        visible ? 'revealed' : 'blind',
        compareTable(visible ? r.csv : r.blind, electronic, name),
      );
    }
    const short = fs.readFileSync(file(name + '-start.csv'), 'utf8');
    assert.equal(verify(short).count, 11);
    const inline = r.sampleRows;
    compareTrace(short, inline);
    const browser = external(name);
    if (browser !== null) {
      assert.equal(verify(browser).count, 651);
      console.log(name, 'browser', compareTrace(browser, r.data));
    }
  }
  if (write) fs.writeFileSync(file('results.json'), JSON.stringify(results, null, 2) + '\n');
  const saved = JSON.parse(fs.readFileSync(file('results.json'), 'utf8'));
  assert.equal(saved.length, results.length);
  function check(a, b) {
    if (typeof a === 'number') near(a, b, 1e-6);
    else if (Array.isArray(a)) {
      assert.equal(a.length, b.length);
      a.forEach((x, i) => check(x, b[i]));
    } else assert.equal(a, b);
  }
  for (const [i, expected] of saved.entries())
    for (const [k, v] of Object.entries(results[i])) check(v, expected[k]);
  const req = JSON.parse(fs.readFileSync(file('request.json'), 'utf8'));
  const response = API.call('world_isotope', req);
  assert.equal(response.electric.electronic.field.method, 'cluster');
  assert.equal(response.electric.electronic.reference, null);
  assert.equal(response.motion.rows.length, 14);
  assert.ok(
    response.motion.rows.every((r) => r.target === 'opposed' && r.partner.frame === r.frame),
  );
  for (const row of response.motion.rows)
    row.field.forEach((x, j) => near(row.partner.field[j], -x));
  console.log('world_isotope', response.motion.rows.length, 'rows');
}
module.exports = { compareTable };
if (require.main === module) {
  const samples = ['methylene', 'carbon', 'nitrogen'];
  const sections = {
    motion: [...samples, ...samples.map((s) => s + '-electronic')],
    stress: ['stability', 'sweep', 'donor-stress', 'stability-labels', 'sweep-labels'],
    distance: ['distance'],
  };
  const files = Object.values(sections).flat();
  const flags = ['--motion-only', '--stress-only', '--distance-only', '--write'];
  const keys = new Set();
  for (const arg of opts) {
    const k = arg.split('=')[0];
    assert.ok(
      flags.includes(arg) || (files.includes(k) && arg.length > k.length + 1),
      '未知参数 ' + arg,
    );
    assert.ok(!keys.has(k), '参数重复 ' + k);
    keys.add(k);
  }
  const picks = Object.keys(sections).filter((s) => keys.has('--' + s + '-only'));
  assert.ok(picks.length <= 1, '只能选择一类复验');
  const enabled = (key) => !picks.length || picks.includes(key);
  for (const key of files)
    if (keys.has(key)) {
      assert.ok(!write, '导入文件时不能覆盖基准');
      assert.ok(!picks.length || sections[picks[0]].includes(key), '未启用相应的复验 ' + key);
    }
  if (enabled('motion')) experiments();
  if (enabled('distance')) distance();
  if (enabled('stress')) for (const key of ['stability', 'sweep']) stress(key);
}
