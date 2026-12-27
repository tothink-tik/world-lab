'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../src/live-gaussian.js');
const Pair = require('../src/live-pair.js');
const Cluster = require('../src/live-cluster.js');
const S = require('../src/live-scf.js');
const J = require('../src/live-quantum.js');
const X = require('../src/live-electronic.js');
const D = require('../src/live-dynamics.js');
const L = require('../src/live-chemistry-lab.js');
const N = require('../src/live-notebook.js');
const I = require('../src/live-isotope.js');
const E = require('../src/live-electric.js');
const A = require('../design/interfaces.cjs');
const request = require('../examples/World-Lab-v0.26-request.json');
const Q = D.chemistry;
const near = (x, y, eps = 1e-6) =>
  assert.ok(Number.isFinite(x) && Math.abs(x - y) < eps, x + ' ≠ ' + y);
const advance = (w, n) => {
  for (let i = 0; i < n; i++) D.step(w);
  return w;
};
function setup(scene = 'methylene', spin = 0, config = {}, options = {}) {
  const w = advance(L.scene(scene), 150);
  const sample = L.specimen(w, 1);
  return I.prepare(
    sample,
    { target: sample.atoms.map((a) => Q.Nu.light(a.k)), mode: 0, ...options },
    { source: 'transfer', kind: 'fundamental', spin, ...config },
  );
}
const drain = (job) => {
  let s;
  do {
    s = job.next();
  } while (!s.done);
  return s.value;
};
const blind = (s) => I.summarize(s, { rows: [], edited: null }, false);
const reveal = (s) => I.summarize(s, { rows: [], edited: null }, true);
const massCenter = (w) =>
  ['x', 'y', 'z'].map(
    (k) =>
      w.bodies.reduce((s, a) => s + a[k] * D.mass(a), 0) /
      w.bodies.reduce((s, a) => s + D.mass(a), 0),
  );

test('H₂ · 1.4 bohr 的单电子积分、双电子积分与基态能量', () => {
  const g = S.setup(['h', 'h'], [0, 0, 0, G.bohr * 1.4, 0, 0], 'small');
  near(g.h[0], -1.120409);
  near(g.h[1], -0.95838);
  near(g.eri[0], 0.774606);
  near(g.eri[2], 0.569676);
  near(g.eri[4], 0.297029);
  const r = S.solveState(g, 1);
  near(r.energy, -1.11671433);
  near(r.dipole, 0);
  near(r.s2, 0);
  near(S.correlation(g, r).same, 0);
  const c = Cluster.solve(g, r);
  near(c.triples, 0, 1e-12);
  near(c.energy, -1.13727594, 2e-7);
  const pair = Pair.solve(g, r);
  near(pair.energy, c.energy, 2e-9);
  near(pair.s2, 0, 1e-12);
  assert.equal(pair.configurations, 3);
  assert.throws(() => Pair.solve(g, S.solveState(g, 3)), /闭壳层/);
  assert.throws(() => Cluster.solve(g, r, 1), /闭壳层/);
  assert.throws(() => S.solveState(g, 2), /多重度/);
  assert.throws(() => S.solveState(g, 1, { field: [0, NaN, 0] }), /电场/);
});

test('H₂O · 与 Crawford / PySCF 公布的 STO-3G 结果独立核对', () => {
  // https://pycrawfordprogproj.readthedocs.io/en/latest/Project_04/Project_04.html
  const xyz = [
    0, -0.143225816552, 0, 1.638036840407, 1.136548822547, 0, -1.638036840407, 1.136548822547, 0,
  ];
  const g = S.setup(
    ['o', 'h', 'h'],
    xyz.map((x) => x * G.bohr),
    'small',
  );
  const r = S.solveState(g, 1),
    mp = S.correlation(g, r);
  near(g.nuclear, 8.0023670618, 1e-9);
  near(r.energy, -74.942079928, 1e-7);
  near(mp.correction, -0.04914964, 1e-7);
  near(mp.energy, -74.99122956, 1e-7);
  // Crawford Programming Project 05, CCSD total correlation, all electrons.
  const c = Cluster.solve(g, r);
  near(c.correction, -0.070680088328, 1e-8);
  near(c.triples, -0.00009987727, 1e-8);
  assert.ok(c.error < 5e-10);
  near(r.orbitals[0][4], -0.3875867);
  near(r.orbitals[0][5], 0.4776187);
  near(
    r.atoms.reduce((n, a) => n + a.charge, 0),
    0,
    1e-7,
  );
});

test('全电子积分 · 拒绝过高开销、非法原子、漏坐标与重合核', () => {
  assert.throws(() => J.spins(['n', 'n', 'o', 'o']), /60/);
  assert.throws(() => J.spins(['o', 'e']), /中性/);
  assert.throws(() => G.integrals(['c', 'h'], [0, 0, 0]), /坐标/);
  assert.throws(() => G.integrals(['c', 'h'], [0, 0, 0, 1, 0, Infinity]), /坐标/);
  assert.throws(() => G.integrals(['c', 'h'], [0, 0, 0, 0, 0, 0]), /过近/);
  assert.throws(
    () => J.execute({ job: 'rank', kinds: ['h', 'o'], points: [0, 0, 0, 1, 0, 0], spin: 1 }),
    /多重度/,
  );
  assert.throws(() => setup('amino', 3), /多重度/);
  assert.throws(() => setup('methylene', 1.5), /自旋/);
  assert.throws(() => setup('methylene', 1, { source: 'light' }), /未知/);
});

test('CH 基态排序随电子相关改变，不能用查表冒充自旋求解', () => {
  const rank = J.execute({
    job: 'rank',
    kinds: ['c', 'h'],
    points: [0, 0, 0, 1.09, 0, 0],
    spin: 0,
  });
  assert.equal(rank.electrons, 7);
  assert.equal(rank.hfWinner, 4);
  assert.deepEqual(
    rank.candidates.map((d) => d.symmetry.label),
    ['Π', 'Σ⁻'],
  );
  const pi = rank.candidates[0].symmetry;
  near(pi.probes.find((p) => p.operation === 'R90').overlap, 0, 0.002);
  assert.equal(rank.winner, 2);
  near(rank.gap, 0.205, 0.006);
  for (const c of rank.candidates) {
    assert.ok(c.correlation < 0);
    near(c.energy + c.correlation, c.total);
    near(c.alpha - c.beta, c.multiplicity - 1);
  }
  const rigid = J.execute({
    job: 'rank',
    kinds: ['h', 'c'],
    points: [7, 3.09, -8, 7, 2, -8],
    spin: 0,
  });
  near(rigid.gap, rank.gap);
  assert.deepEqual(
    rigid.candidates.map((d) => d.symmetry.label),
    rank.candidates.map((d) => d.symmetry.label),
  );
  const other = J.execute({
    job: 'rank',
    kinds: ['c', 'h'],
    points: [0, 0, 0, 1.25, 0, 0],
    spin: 0,
  });
  assert.ok(Math.abs(other.gap - rank.gap) > 0.1);
});

test('弥散基与 6-31G(d,p) · 刚体平移旋转下标量守恒、矢量和张量协变', () => {
  const points = [0, 0, 0, 1, 0, 0, -0.3, 0.93, 0],
    kinds = ['n', 'h', 'h'];
  const rotate = ([x, y, z]) => [z, x, y];
  const pairs = [0, 1, 2].map((i) => rotate(points.slice(i * 3, 3 * i + 3)).map((x) => x + 17));
  const solve = (xyz) => J.execute({ job: 'properties', kinds, points: xyz, multiplicity: 2 });
  const a = solve(points),
    b = solve(pairs.flat());
  assert.ok(a.polar.stable && b.polar.stable);
  // Unequal N–H lengths lower C2v to Cs. B1 is odd in the molecular
  // mirror (yz), so its subgroup representation is A double prime.
  assert.equal(a.state.symmetry.group, 'Cs');
  assert.equal(a.state.symmetry.label, 'A″');
  near(a.state.symmetry.probes[0].overlap, -1);
  assert.equal(a.state.symmetry.label, b.state.symmetry.label);
  assert.ok(a.polar.curvature.stable);
  near(a.polar.curvature.mean, b.polar.curvature.mean, 1e-5);
  assert.ok(a.polar.fieldError < 0.001);
  near(a.state.total, b.state.total);
  near(a.polar.mean, b.polar.mean);
  for (const [i, j] of [2, 0, 1].entries()) {
    near(a.dipole.diffuse[j], b.dipole.diffuse[i], 1e-5);
    for (const [k, l] of [2, 0, 1].entries())
      near(a.polar.matrix[j][l], b.polar.matrix[i][k], 2e-5);
  }
  const fit = X.rotate(
    [
      [0, 0, 0],
      [1, 0, 0],
      [-0.3, 0.93, 0],
    ],
    pairs,
  );
  near(fit.rmsd, 0);
  const old = [1, -1, 2];
  fit.apply(old).forEach((v, i) => near(v, rotate(old)[i]));
});

test('CH₂ · 同一初态的两种自旋改变角势，揭示不改变模型，单重态隔离基态标签', () => {
  const triplet = setup(),
    singlet = setup('methylene', 1);
  assert.deepEqual(triplet.study.sample, singlet.study.sample);
  const a = blind(triplet),
    b = reveal(triplet),
    s = reveal(singlet);
  const q = b.electric.electronic,
    p = s.electric.electronic;
  assert.equal(a.electric.electronic.reference, null);
  assert.equal(a.electric.reference, null);
  for (const key of ['rank', 'alpha', 'mu', 'polar', 'dipole', 'scan', 'field'])
    assert.deepEqual(a.electric.electronic[key], q[key]);
  assert.equal(q.rank.selected, 3);
  assert.equal(q.state.symmetry.label, 'B₁');
  assert.equal(q.reference.agreement, true);
  assert.equal(q.reference.symmetry, 'B₁');
  assert.equal(p.state.symmetry.label, 'A₁');
  assert.equal(p.reference.agreement, false);
  assert.equal(q.reference.ground, 3);
  assert.equal(p.rank.selected, 1);
  assert.equal(p.reference.matched, false);
  assert.equal(q.reference.theory.dipole, 0.5862);
  assert.equal(p.reference.theory.dipole, 1.4942);
  assert.equal(p.reference.theory.alpha, null);
  assert.ok(!X.csv(a).includes('CCSD_T'));
  assert.ok(X.csv(s).includes('dipole_CCSD_T'));
  near(p.reference.aux[0].value, 102.4);
  assert.equal(s.B.reference, null);
  assert.equal(s.heating.end.reference, null);
  assert.equal(s.electric.reference, null);
  assert.equal(s.calibration.cp.reference, null);
  assert.equal(I.learn(singlet, null, true).B.current.actual, null);
  near(q.scan.optimum, 130.78, 0.03);
  near(p.scan.optimum, 101.94, 0.03);
  near(q.scan.stiffness, 4.834, 0.05);
  near(q.field.magnitude, 0.59, 0.001);
  assert.ok(p.field.magnitude - q.field.magnitude > 0.8);
  assert.equal(q.dipole.weak, null);
  assert.equal(p.dipole.weakIssue, null);
  assert.equal(p.mu.rows.length, 0);
  const w = p.dipole.weak;
  assert.equal(p.field.method, 'pair');
  near(p.field.momentS2, 0, 1e-10);
  assert.ok(p.dipole.pair.expanded.maxS2 < 1e-10);
  assert.ok(p.dipole.pair.maxS2 < 1e-10);
  assert.equal(p.dipole.pair.expanded.configurations, 820);
  near(p.dipole.pair.expanded.magnitude, 1.74942, 0.0001);
  near(
    p.field.momentAtoms.reduce((n, a) => n + a.charge, 0),
    0,
    1e-8,
  );
  assert.ok(p.field.momentAtoms.every((a) => a.alpha === a.beta));
  assert.notDeepEqual(p.field.momentAtoms, p.state.atoms);
  near(w.bases[0].magnitude, 1.42096, 0.001);
  near(w.bases[1].magnitude, 1.56166, 0.001);
  assert.deepEqual(
    w.bases.map((r) => r.basis),
    ['response', 'plus'],
  );
  near(w.spread, 0.1407, 0.001);
  w.vector.forEach((t, i) => near(t, (w.bases[0].vector[i] + w.bases[1].vector[i]) / 2, 1e-10));
  near(w.magnitude, 1.49131, 0.001);
  near(p.field.magnitude, 1.74191, 0.0001);
  near(I.probe(singlet, { singlet: 'mixed' }).electronic.field.magnitude, w.magnitude);
  near(w.expanded.magnitude, 1.69644, 0.001);
  near(w.expanded.magnitude, p.reference.aux.at(-1).value, 0.008);
  assert.ok(w.expanded.residual < 5e-10);
  assert.ok(w.bases.every((x) => x.s2 > 0.6 && x.s2 < 0.8 && x.drift < 0.05 && x.delta < 0.005));
  assert.ok(Math.abs(w.magnitude - p.reference.theory.dipole) < 0.005);
  near(Math.hypot(...p.field.permanent), p.dipole.pair.magnitude);
  near(w.s2, 0.71327, 0.002);
  near(w.cluster.magnitude, 1.72838, 0.001);
  assert.ok(w.lowering > 0 && w.delta < 0.005 && w.drift < 0.05 && w.cluster.residual < 5e-10);
  assert.ok(p.notes.some((x) => x.includes('自旋成分')));
  assert.ok(Math.abs(w.magnitude - p.reference.theory.dipole) < 0.08);
  assert.ok(Math.abs(p.dipole.diffuseMagnitude - p.reference.theory.dipole) > 0.45);
  near(w.cluster.magnitude, p.reference.aux.at(-1).value, 0.04);
  assert.deepEqual(p.dipole, blind(singlet).electric.electronic.dipole);
  const [A, B] = triplet.arms.map((a) => a.model);
  assert.equal(A.settings.site, undefined);
  assert.equal(B.settings.site, 'chh');
  near(X.liveAngle(triplet.w, A, q.scan), 109.47, 0.001);
  near(X.liveAngle(triplet.w, B, q.scan), q.scan.optimum, 0.001);
  assert.ok(Math.abs(triplet.arms[1].model.modes[0].nu - singlet.arms[1].model.modes[0].nu) > 10);
  assert.match(X.csv(a), /MP2_relative/);
  assert.ok(!X.csv(a).includes('135.5'));
  assert.ok(X.csv(b).includes('135.5'));
});

test('电子态角势的解析受力等于总势能的负梯度，关闭氮氧通道不影响其他键', () => {
  for (const [scene, theta] of [
    ['methyl', 112],
    ['methylene', 118],
    ['formyl', 113],
  ]) {
    const s = setup(scene),
      arm = s.arms[1].model;
    const w = advance(structuredClone(s.w), 1);
    X.perturb(w, arm, s.electronic.scan, theta);
    const potential = () => {
      const r = D.inspectChem(w);
      return r.repulsion + r.improper + [...r.links, ...r.angles].reduce((t, q) => t + q.V, 0);
    };
    const h = 1e-5,
      forces = D.inspectChem(w).forces;
    for (const atom of w.bodies.filter((a) => arm.ids.includes(a.id)))
      for (const k of ['x', 'y', 'z']) {
        const value = atom[k];
        atom[k] = value + h;
        const hi = potential();
        atom[k] = value - h;
        const lo = potential();
        atom[k] = value;
        near(forces.get(atom)[k], (lo - hi) / (2 * h), 1e-5);
      }
    const saved = L.specimen(w, arm.ids[0]);
    const next = I.prepare(
      saved,
      { mode: 0, target: saved.atoms.map((a) => Q.Nu.light(a.k)) },
      { source: 'transfer' },
    );
    for (const a of next.arms) near(a.model.settings.stateAngle, s.electronic.scan.optimum);
    if (scene === 'formyl') {
      const { joint, arms, lengths } = s.electronic.scan;
      assert.doesNotMatch(X.csv(blind(s)), /Hirota|124\.43,|jp103789x/);
      assert.match(X.csv(reveal(s)), /CH_equilibrium/);
      assert.match(X.csv(reveal(s)), /CO_equilibrium/);
      assert.ok(joint.trace.at(-1).residual < 0.005);
      near(joint.fixedSCS, 125.106, 0.008);
      assert.ok(joint.fixedSCS > joint.fixed && joint.fixed > s.electronic.scan.optimum);
      assert.ok(joint.trace.every((r, i, rows) => i === 0 || r.drop > rows[i - 1].drop));
      assert.equal(s.arms[0].model.settings.armA, undefined);
      const cfg = arm.settings;
      const left = arm.kinds[arms[0]] === 'h' ? 0 : 1;
      const ref = reveal(s).electric.electronic.reference.equilibrium;
      assert.equal(s.study.radialModel, 'bondOrder');
      assert.equal(joint.prior, 'multiple');
      assert.equal(joint.orders[left], 1);
      assert.equal(joint.orders[1 - left], 2);
      near(joint.springs[left], 0);
      near(joint.springs[1 - left], (joint.local[1 - left] + joint.radial[1 - left]) / 2);
      near(s.electronic.scan.optimum, ref.angle, 0.05);
      near(joint.lengths[left], ref.CH, ref.CHUncertainty);
      near(joint.lengths[1 - left], ref.CO, ref.COUncertainty);
      assert.deepEqual(
        joint.surfaces.map((x) => x.basis),
        ['p631', 'plus'],
      );
      const [coarse, diffuse] = joint.surfaces;
      for (let i = 0; i < 3; i++) {
        near((coarse.gradient[i] + diffuse.gradient[i]) / 2, 0, i === 2 ? 1e-6 : 1e-4);
        assert.ok(Math.abs(coarse.gradient[i]) > 1e-5);
      }
      const low = s.electronic.scan.points.find((p) => p.angle === s.electronic.scan.optimum);
      near(low.energy, (coarse.energy + diffuse.energy) / 2, 1e-10);
      assert.match(X.csv(blind(s)), /derivative_plus_angle/);
      near(cfg.armA, joint.lengths[left] / lengths[left]);
      near(cfg.armB, joint.lengths[1 - left] / lengths[1 - left]);
      near(cfg.mixA, joint.coupling[left]);
      for (const key of ['armA', 'armB', 'mixA', 'mixB', 'mixAB']) {
        near(saved.settings[key], cfg[key]);
        for (const a of next.arms) near(a.model.settings[key], cfg[key]);
      }
      const fresh = N.page('键级模型', s.w);
      fresh.isotopeStudy = structuredClone(s.study);
      fresh.structureTab = 'isotope';
      const recovered = I.recoverPage(fresh);
      near(recovered.electronic.scan.optimum, s.electronic.scan.optimum);
      // Browser exports differ slightly in finite-difference curvature.
      const moved = structuredClone(fresh);
      const initial = moved.edits[0].state;
      initial.chem.settings.stateK -= 3.6e-7;
      initial.chem.settings.stateAngle += 1.8e-8;
      initial.chem.settings.mixA += 1.3e-8;
      const startCopy = structuredClone(initial);
      assert.doesNotThrow(() => I.recoverPage(moved));
      assert.deepEqual(initial, startCopy);
      for (const change of [
        (w) => (w.chem.settings.stateK += 0.0001),
        (w) => (w.chem.settings.stateK = String(w.chem.settings.stateK)),
        (w) => (w.chem.settings.mixB += 1e-6),
        (w) => (w.chem.settings.depth += 2e-8),
        (w) => (w.rules.gravity += 2e-8),
        (w) => (w.bodies[0].z += 2e-8),
        (w) => (w.bodies[1].vx += 2e-8),
        (w) => w.chem.edges.pop(),
      ]) {
        const copy = structuredClone(moved);
        change(copy.edits[0].state);
        assert.throws(() => I.recoverPage(copy), /初态/);
      }
      const oldStudy = structuredClone(s.study);
      delete oldStudy.radialModel;
      const original = I.recover(oldStudy);
      assert.equal(original.study.radialModel, 'both');
      assert.deepEqual(
        original.electronic.scan.joint.springs,
        original.electronic.scan.joint.radial,
      );
      near(original.electronic.scan.optimum, 124.420114, 1e-5);
      const prev = N.page('历史双约束', original.w);
      prev.isotopeStudy = oldStudy;
      prev.structureTab = 'isotope';
      near(I.recoverPage(prev).electronic.scan.optimum, 124.420114, 1e-5);
      prev.isotopeStudy.radialModel = 'bondOrder';
      assert.throws(() => I.recoverPage(prev), /初态/);
      assert.throws(() => I.recover({ ...s.study, radialModel: 'fromFile' }), /约束模型/);
      const copy = D.blank();
      L.place(copy, JSON.parse(JSON.stringify(saved)));
      near(Q.params(copy).mixAB, cfg.mixAB);
      assert.throws(() => Q.configure(copy, { mixB: 1 }), /成键参数/);
      Q.configure(copy, { site: null });
      assert.equal(Q.params(copy).armA, undefined);
      // Exercise the smooth cutoff and avoid relying on either order of the edge array.
      const center = w.bodies.find((a) => a.id === arm.ids[s.electronic.scan.center]);
      const end = w.bodies.find((a) => a.id === arm.ids[arms[0]]);
      for (const k of ['x', 'y', 'z']) end[k] = center[k] + (end[k] - center[k]) * 1.18;
      const stretched = D.inspectChem(w).forces;
      for (const atom of w.bodies.filter((a) => arm.ids.includes(a.id))) {
        for (const k of ['x', 'y', 'z']) {
          const value = atom[k];
          atom[k] = value + h;
          const hi = potential();
          atom[k] = value - h;
          const lo = potential();
          atom[k] = value;
          near(stretched.get(atom)[k], (lo - hi) / (2 * h), 1e-5);
        }
      }
      const V = potential();
      w.chem.edges.reverse();
      near(potential(), V);
      w.chem.edges.reverse();
    }
    const previous = w.chem.edges;
    Q.configure(w, { nitrogenOxygen: true });
    Q.configure(w, { nitrogenOxygen: false });
    assert.deepEqual(w.chem.edges, previous);
    assert.ok(Q.valid(w));
  }
});
test('CH₃ · 面外位移有回复力，释放后维持质心和总动量', () => {
  const s = setup('methyl'),
    q = s.electronic,
    model = s.arms[1].model;
  assert.equal(q.scan.optimum, 120);
  assert.equal(q.state.symmetry.group, 'D₃h');
  assert.equal(q.state.symmetry.label, 'A₂″');
  assert.equal(reveal(s).electric.electronic.reference.conflict, true);
  assert.ok(q.scan.umbrella > 0);
  near(q.dipole.diffuseMagnitude, 0, 0.0001);
  const w = advance(structuredClone(s.w), 1);
  const before = massCenter(w),
    v0 = w.bodies.map((a) => [a.vx, a.vy, a.vz]);
  X.perturb(w, model, q.scan, 112);
  near(X.liveAngle(w, model, q.scan), 112, 0.0001);
  assert.deepEqual(
    w.bodies.map((a) => [a.vx, a.vy, a.vz]),
    v0,
  );
  massCenter(w).forEach((x, i) => near(x, before[i], 1e-9));
  const a = D.inspectChem(w);
  assert.ok(a.improper > 0);
  assert.ok(Math.abs(X.liveAngle(advance(w, 45), model, q.scan) - 112) > 0.05);
  massCenter(w).forEach((x, i) => near(x, before[i], 1e-6));
  assert.throws(() => X.perturb(w, model, q.scan, 130), /扫描区间/);
  w.chem.edges = w.chem.edges.filter((e) => !model.ids.includes(e.b));
  assert.equal(X.liveAngle(w, model, q.scan), null);
  assert.equal(X.oriented(w, s, I.probe(s)), null);
});

test('电场反向与异轴输入 · 张量、取向及气体路径一致，静场探针不推核', () => {
  const s = setup(),
    w = structuredClone(s.w),
    e = I.probe(s);
  const opposite = I.probe(s, { field: [-0.005, 0, 0] }),
    field = e.electronic.field;
  assert.deepEqual(opposite.electronic.field.permanent, field.permanent);
  field.induced.forEach((v, j) => near(v, -opposite.electronic.field.induced[j], 1e-10));
  const zero = I.probe(s, { field: [0, 0, 0] });
  near(Math.hypot(...zero.electronic.field.induced), 0);
  assert.equal(e.gas.source, 'electronic');
  near(e.gas.alpha, e.electronic.alpha.predicted);
  near(e.gas.initial, E.dielectric(e.gas.pressure, e.gas.start, e.gas.alpha), 1e-12);
  near(field.tensor.reduce((m, a, i) => m + a[i], 0) / 3, e.gas.alpha, 1e-9);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < i; j++) near(field.tensor[i][j], field.tensor[j][i], 1e-8);
  const v = X.oriented(w, s, e);
  near(v.rmsd, 0, 0.00001);
  for (const id of s.arms[1].model.ids) {
    const a = D.byId(w, id),
      { x, y, z } = a;
    Object.assign(a, { x: z, y: x, z: y });
  }
  const r = X.oriented(w, s, e);
  near(r.permanent[0], v.permanent[2]);
  near(r.permanent[1], v.permanent[0]);
  near(r.permanent[2], v.permanent[1]);
  assert.ok(Math.abs(r.induced[0] - v.induced[0]) > 1e-5);
  assert.deepEqual(s.w, setup().w);
});

test('整种留出 · 替换训练值和删去供体只重训相应模型，不写入原始电子态', () => {
  const s = setup('water'),
    r = I.probe(s, undefined, true);
  assert.ok(r.electronic.alpha.use);
  const e = r.electronic;
  for (const d of [e.alpha, e.mu]) assert.ok(d.rows.every((x) => x.formula !== 'H2O'));
  assert.throws(() => I.setProbe(s, { data: [{ formula: 'H2O', alpha: 1.5 }] }), /目标/);
  const changed = I.setProbe(s, { data: [{ formula: 'NH3', alpha: 2.5 }] });
  assert.notEqual(changed.gas.alpha, r.gas.alpha);
  assert.ok(changed.electronic.alpha.rows.find((r) => r.formula === 'NH3').custom);
  assert.deepEqual(changed.electronic.polar, e.polar);
  assert.deepEqual(changed.electronic.dipole, e.dipole);
  assert.deepEqual(changed.electronic.mu, e.mu);
  const dropped = I.probe(setup('water', 0, { omit: ['CH4'] }));
  near(
    dropped.electronic.alpha.predicted,
    e.alpha.rows.find((x) => x.formula === 'CH4').without,
    0.00002,
  );
  const sparse = I.probe(setup('water', 0, { pool: 'core', omit: ['O2', 'CO2', 'N2'] }));
  assert.equal(sparse.electronic.alpha.use, false);
  near(sparse.gas.alpha, sparse.electronic.polar.mean);
  assert.equal(sparse.electronic.mu.use, false);
});

test('自填偶极 · 留出数据决定是否校正，保存恢复不影响极化率和力场', () => {
  const s = setup('water'),
    base = I.probe(s).electronic;
  const fit = (moments) => I.setProbe(s, { moments }).electronic;
  assert.equal(base.mu.use, false);
  const moments = base.mu.rows.map((d) => ({ formula: d.formula, dipole: d.raw * 1.1 }));
  assert.ok(moments.length >= 3);
  const input = E.parse(moments.map((d) => d.formula + '，' + d.dipole).join('\n'), true);
  const corrected = fit(input);
  assert.ok(corrected.mu.use);
  const exclude = corrected.mu.rows.find((r) => r.formula === 'NH3');
  const reduced = I.probe(setup('water', 0, { omit: ['NH3'] }), {
    moments: input.filter((r) => r.formula !== 'NH3'),
  });
  near(reduced.electronic.field.magnitude, exclude.without);
  assert.equal(reduced.electronic.mu.use, exclude.usedWithout);
  assert.ok(corrected.mu.rows.every((d) => d.custom));
  assert.ok(corrected.field.magnitude > base.field.magnitude);
  near(corrected.field.magnitude, corrected.mu.predicted);
  assert.deepEqual(corrected.alpha, base.alpha);
  assert.deepEqual(corrected.scan, base.scan);
  assert.deepEqual(corrected.dipole, base.dipole);
  const page = N.page('自填偶极', s.w);
  page.isotopeStudy = s.study;
  page.structureTab = 'isotope';
  const reload = I.readPage(page);
  assert.deepEqual(I.probe(reload).electronic.mu, corrected.mu);
  for (const row of [
    { formula: 'H2O', dipole: 2 },
    { formula: 'S', dipole: 1.8 },
    { formula: 'HO', dipole: NaN },
    { formula: 'HO', dipole: null },
    { formula: 'CH4', dipole: 1 },
    { formula: 'HO', dipole: -2 },
    { formula: 'HO', dipole: 101 },
    { formula: 'HO', dipole: '1.2' },
    { formula: 'HO', alpha: 1.5 },
  ]) {
    assert.throws(() => fit([row]));
  }
  assert.throws(() => fit([moments[0], moments[0]]), /重复/);
  assert.throws(() =>
    E.controls(
      { moments },
      moments.map((d) => d.formula),
    ),
  );
  assert.throws(
    () =>
      I.setProbe(setup('water', 0, { omit: ['NH3'] }), {
        moments: [{ formula: 'NH3', dipole: 2 }],
      }),
    /目标/,
  );
  assert.deepEqual(I.probe(s).electronic.mu, corrected.mu);
  assert.deepEqual(fit([]).mu, base.mu);
});
test('快照取自干预后的核坐标，改变键角不回填实验记录', () => {
  const s = setup(),
    q = s.electronic;
  const page = N.page('闭环', s.w);
  page.isotopeStudy = s.study;
  page.structureTab = 'isotope';
  const tape = new N.Tape(page);
  for (let i = 0; i < 30; i++) tape.advance();
  const setup2 = I.readPage(page);
  const equilibrium = I.probe(setup2);
  const arm = setup2.arms[1].model;
  tape.change('释放 B', (w) => X.perturb(w, arm, q.scan, 105));
  near(X.liveAngle(tape.now, arm, q.scan), 105, 1e-7);
  const observed = drain(I.snapshotTask(tape.now, setup2));
  assert.equal(observed.frame, 30);
  assert.equal(observed.spin, 3);
  near(observed.angle, 105);
  const arrow = X.oriented(tape.now, setup2, equilibrium, observed);
  assert.equal(arrow.frame, observed.frame);
  near(arrow.rmsd, 0);
  near(Math.hypot(...arrow.permanent), observed.field.magnitude);
  observed.field.induced.forEach((x, i) => near(arrow.induced[i], x));
  const reversed = I.probe(setup2, { field: [-0.005, 0, 0] });
  const inverted = X.oriented(tape.now, setup2, reversed, observed);
  observed.field.induced.forEach((x, i) => near(inverted.induced[i], -x));
  assert.equal(X.oriented({ ...tape.now, frame: 29 }, setup2, equilibrium, observed).frame, null);
  const changed = I.probe(setup2, { data: [{ formula: 'NH3', alpha: 2.5 }] });
  assert.equal(X.oriented(tape.now, setup2, changed, observed).frame, null);
  const rows = Array.from({ length: 75 }, (_, i) => ({ ...observed, frame: i })).reduce(
    X.appendReading,
    [],
  );
  assert.equal(rows.length, 64);
  const rewound = X.appendReading(rows, observed);
  assert.equal(rewound.at(-1).frame, 30);
  assert.equal(new Set(rewound.map((r) => r.frame)).size, rewound.length);
  assert.ok(rewound.every((r) => r.frame <= 30));
  const csv = X.traceCSV(rewound).trim().split('\n');
  assert.match(csv[0], /dipole_method,pair_mu_D,pair_S2,basis_spread_D,induced_x_D/);
  assert.match(csv[0], /specimen_frame,active_moment_S2,tensor_mean_A3$/);
  assert.ok(csv.every((line) => line.split(',').length === 33));
  const last = csv.at(-1).split(',').map(Number);
  for (let j = 0; j < 3; j++) {
    near(last[24 + j], observed.field.induced[j], 1e-10);
    near(last[27 + j], observed.field.total[j], 1e-10);
  }
  assert.equal(last[31], +observed.field.momentS2.toPrecision(12));
  const meanAlpha = observed.field.tensor.reduce((sum, row, i) => sum + row[i], 0) / 3;
  assert.equal(last[32], +meanAlpha.toPrecision(12));
  assert.equal(csv.length, rewound.length + 1);
  assert.ok(Math.abs(observed.field.magnitude - equilibrium.electronic.field.magnitude) > 0.04);
  for (let i = 0; i < 20; i++) tape.advance();
  assert.ok(Math.abs(X.liveAngle(tape.now, arm, q.scan) - 105) > 0.5);
  const packet = JSON.parse(JSON.stringify(N.packet(tape)));
  const copy = new N.Tape(N.restore(packet));
  const report = I.report(copy);
  assert.equal(report.edited, 30);
  assert.equal(report.until, 29);
  assert.deepEqual(report.electric, equilibrium);
  assert.equal(copy.page.isotopeStudy.calibration.spin, 0);
  const altered = structuredClone(page);
  altered.edits[0].state.chem.settings.stateAngle += 1;
  assert.throws(() => I.recoverPage(altered), /初态/);
  const extracted = L.specimen(tape.now, arm.ids[0]);
  assert.equal(extracted.settings.site, 'chh');
  const fresh = D.blank();
  L.place(fresh, extracted);
  near(Q.params(fresh).stateAngle, q.scan.optimum, 1e-6);
});

test('NO 与 NO₂ 走独立 N–O 通道且永不进入默认训练库', () => {
  const Xfer = require('../src/live-field-transfer.js');
  for (const scene of ['nitric', 'nitro']) {
    const w = advance(L.scene(scene), 150);
    const raw = L.specimen(w, 1),
      f = scene === 'nitro' ? 'NO2' : 'NO';
    const group = L.read(raw).group;
    assert.equal(group.formula, f);
    assert.ok(L.parentGasMatch(group));
    assert.ok(!Xfer.library.includes(f));
    const detached = D.blank();
    L.place(detached, raw);
    assert.ok(Q.valid(detached));
    assert.equal(Q.params(detached).nitrogenOxygen, true);
    const before = structuredClone(detached.bodies);
    Q.configure(detached, { nitrogenOxygen: false });
    assert.deepEqual(detached.bodies, before);
    assert.equal(detached.chem.edges.length, 0);
    assert.ok(Q.valid(detached));
    Q.configure(detached, { nitrogenOxygen: true });
    advance(detached, 100);
    assert.equal(L.read(L.specimen(detached, 1)).group.formula, f);
    const fake = structuredClone(raw);
    delete fake.settings.nitrogenOxygen;
    assert.throws(() => L.read(fake), /样本/);
  }
  assert.equal(Q.params(L.scene('exchange')).nitrogenOxygen, undefined);
  const s = setup('nitric'),
    r = I.probe(s, undefined, true);
  assert.equal(r.electronic.rank.winner, 2);
  near(r.reference.dipole, 0.159);
  near(r.electronic.field.magnitude, 0.155, 0.003);
  assert.ok(r.electronic.polar.linear);
  assert.equal(r.electronic.state.symmetry.label, 'Π');
  assert.ok(r.electronic.polar.curvature.stable);
  assert.ok(r.electronic.notes.some((x) => x.includes('方法敏感')));
  near(r.electronic.polar.matrix[1][1], r.electronic.polar.matrix[2][2]);
  near(r.reference.alpha, 1.698);
  assert.ok(Math.abs(r.gas.alpha - 1.698) < 0.05);
  assert.throws(() => I.setProbe(s, { data: [{ formula: 'NO', alpha: 1.698 }] }), /目标/);
});

test('同位素 · 改用氘不挪用原分子的电子态与光谱表值', () => {
  const light = setup(),
    heavy = setup('methylene', 0, {}, { target: [12, 2, 2] });
  const a = reveal(light),
    b = reveal(heavy);
  assert.equal(b.electric.electronic.reference, null);
  assert.equal(b.electric.reference, null);
  assert.equal(b.B.reference, null);
  assert.equal(b.calibration.transfer.liveControl, false);
  assert.equal(heavy.arms[0].model.settings.site, 'chh');
  near(a.electric.electronic.field.magnitude, b.electric.electronic.field.magnitude, 2e-5);
  assert.ok(Math.abs(b.B.nu - a.B.nu) > 100);
  assert.deepEqual(a.electric.electronic.alpha.rows, b.electric.electronic.alpha.rows);
});

test('接口 · 同一套输入给 HTTP 和 MCP 的契约，揭示和导出保留态信息', () => {
  const n2 = A.call('world_isotope', {
    ...request,
    preset: 'nitrogen',
    target: [14, 14],
    reveal: false,
  });
  const report = n2.electric.electronic.alpha.response;
  assert.equal(n2.electric.reference, null);
  assert.equal(report.selected, 'consensus');
  near(n2.electric.electronic.alpha.predicted, report.beforeGuard + report.guard.adjustment);
  const out = A.call('world_isotope', request);
  assert.equal(out.electric.electronic.rank.winner, 3);
  assert.equal(out.calibration.request.spin, 0);
  assert.ok(out.B.measurement.cycles >= 2);
  near(out.B.measurement.nu, out.B.nu, 8);
  assert.ok(out.devices.length);
  const run = (spin) =>
    A.call('world_isotope', { ...request, calibration: { ...request.calibration, spin } });
  for (const x of [null, {}, false, -1, 1.1, 2, 5, '0']) assert.throws(() => run(x));
  const hco = A.call('world_isotope', { ...request, preset: 'formyl', target: [12, 16, 1] });
  const h = hco.electric.electronic;
  near(h.reference.equilibrium.angle, 124.43);
  assert.ok(h.scan.joint.evaluations > 0);
  near(h.scan.joint.fixedSCS, 125.106, 0.002);
  assert.ok(!X.csv(hco).includes('undefined'));
  const forced = run(1);
  near(forced.electric.electronic.dipole.weak.cluster.magnitude, 1.72838, 0.001);
  assert.match(X.csv(forced), /dipole_spin_mixed/);
  assert.match(X.csv(forced), /restricted_triples/);
  const drivenInput = require('../examples/World-Lab-v0.28-request.json');
  const active = A.call('world_isotope', drivenInput);
  const { driveStart, ...freeInput } = drivenInput;
  const free = A.call('world_isotope', freeInput);
  assert.equal(free.motion, undefined);
  assert.deepEqual(active.rows, free.rows);
  assert.equal(active.motion.start, 20);
  assert.equal(active.motion.rows.length, 14);
  assert.equal(active.motion.rows[0].rms, 0);
  assert.equal(active.motion.rows.at(-1).frame, 150);
  near(active.motion.rows.at(-1).rms, 0.00381990558, 2e-8);
  assert.equal(active.electric.electronic.field.method, 'pair');
  near(active.electric.electronic.field.momentS2, 0, 1e-12);
  const zero = A.call('world_isotope', {
    ...drivenInput,
    driveStart: 0,
    every: 13,
    probe: { field: [0, 0, 0] },
  });
  assert.equal(zero.motion.rows.at(-1).frame, 150);
  assert.ok(zero.motion.rows.every((r) => r.rms === 0 && r.peak === 0));
  for (const start of [-1, 150, 151, null, 2.5, '4'])
    assert.throws(() => A.call('world_isotope', { ...drivenInput, driveStart: start }));
  const pairInput = require('../examples/World-Lab-v0.27-request.json');
  const checked = A.call('world_isotope', pairInput);
  assert.equal(checked.electric.electronic.field.method, 'pair');
  near(checked.electric.electronic.field.magnitude, 1.74191, 0.001);
  assert.deepEqual(checked.electric.gas, forced.electric.gas);
  near(checked.B.nu, forced.B.nu, 1e-10);
  assert.throws(() => A.call('world_isotope', { ...request, probe: { singlet: 'pair' } }));
  assert.throws(() => A.call('world_isotope', { ...pairInput, probe: { singlet: 'raw' } }));
  const custom = A.call('world_isotope', {
    ...request,
    probe: { ...request.probe, moments: [{ formula: 'NH', dipole: 1.8 }] },
  });
  assert.ok(custom.electric.electronic.mu.rows.find((x) => x.formula === 'NH').custom);
  near(custom.electric.electronic.alpha.predicted, out.electric.electronic.alpha.predicted);
  const old = A.call('world_isotope', require('../examples/World-Lab-v0.25-request.json'));
  assert.ok(!Object.hasOwn(old.electric, 'electronic'));
  assert.ok(!Object.hasOwn(old.calibration.request, 'spin'));
});

const Audit = require('../src/live-electronic-audit.js');
test('多物质复验 · 重新生成初态，角度和自旋在揭示之前不读取评分值', () => {
  const current = setup();
  const profile = Audit.settings(current.study);
  const fold = drain(Audit.trial('angle', 'CH2', profile));
  const prediction = Audit.score(fold);
  assert.equal(prediction.reference, null);
  assert.equal(prediction.source, null);
  assert.equal(prediction.error, null);
  assert.equal(Audit.compare([prediction]).count, 0);
  assert.doesNotMatch(Audit.csv([prediction]), /135\.5|cccbdb/);
  const score = Audit.score(fold, true);
  near(score.estimate, 130.78372, 0.001);
  near(score.baseline, 109.47, 0.001);
  near(score.reference, 135.5);
  assert.match(Audit.csv([score]), /cccbdb/);
  assert.deepEqual(Audit.score(fold), prediction);
  assert.equal(fold.setup.study.revealed, false);
  const ch = Audit.score(drain(Audit.trial('spin', 'CH', profile)), true);
  assert.equal(ch.baseline, 4);
  assert.equal(ch.estimate, 2);
  assert.equal(ch.reference, 2);
  assert.equal(Audit.compare([ch]).hits, 1);
  assert.throws(() => drain(Audit.trial('toString', 'CH', profile)));
  assert.throws(() => drain(Audit.trial('angle', 'CH', profile)));
});
test('多物质复验 · 逐种排除自填目标，保留其他训练值，比较采用相同的有值子集', () => {
  const s = setup();
  I.setProbe(s, {
    data: [
      { formula: 'H2O', alpha: 3.14 },
      { formula: 'NH3', alpha: 2.1 },
    ],
    moments: [
      { formula: 'H2O', dipole: 2.77 },
      { formula: 'HO', dipole: 1.7 },
    ],
  });
  const profile = Audit.settings(s.study);
  const f = drain(Audit.trial('alpha', 'H2O', profile)),
    q = I.probe(f.setup).electronic;
  for (const c of [q.mu, q.alpha]) assert.ok(c.rows.every((x) => x.formula !== 'H2O'));
  assert.deepEqual(
    q.mu.rows.filter((x) => x.custom).map((x) => x.formula),
    ['HO'],
  );
  assert.deepEqual(
    q.alpha.rows.filter((x) => x.custom).map((x) => x.formula),
    ['NH3'],
  );
  const a = Audit.score(f, true);
  near(a.reference, 1.501);
  near(a.raw, q.polar.mean);
  assert.ok(a.donors.includes('NH3'));
  assert.ok(!a.donors.includes('H2O'));
  const total = Audit.compare([a, Audit.score(f)]);
  assert.equal(total.count, 1);
  near(total.raw, Math.abs(a.raw - 1.501));
  near(total.current, Math.abs(a.estimate - 1.501));
  assert.equal(total.better + total.worse, 1);
  assert.deepEqual(Audit.settings(s.study), profile);
  assert.ok(!I.probe(s).electronic.reference);
  const g = Audit.score(drain(Audit.trial('openMu', 'CH2', profile)), true);
  assert.equal(g.referenceType, 'CCSD(T)');
  near(g.reference, 0.5862);
  assert.match(g.source, /arxiv/);
});

test('本轮四项 · 使用实际复验路径，揭示前隔离真值，改善项按各自单位计数', () => {
  const profile = Audit.settings(setup().study);
  const rows = [];
  const expected = {
    CH2: ['dipole', 'D', 1, 1.74191, 1.4942],
    CHO: ['angle', '°', 2, 124.46542, 119.5],
    CO2: ['alpha', 'Å³', 1, 2.50705, 2.507],
    N2: ['alpha', 'Å³', 1, 1.70913, 1.71],
  };
  assert.deepEqual(Audit.groups.focus.items.slice().sort(), Object.keys(expected).sort());
  for (const formula of Audit.groups.focus.items) {
    const fold = drain(Audit.trial('focus', formula, profile));
    const prediction = Audit.score(fold);
    assert.equal(prediction.reference, null);
    assert.equal(prediction.source, null);
    assert.equal(prediction.error, null);
    const first = Audit.csv([prediction]);
    assert.doesNotMatch(first, /119\.5,|1\.4942,|cccbdb|arxiv/);
    const r = Audit.score(fold, true);
    assert.deepEqual(prediction, Audit.score(fold));
    const [property, unit, spin, pred, ref] = expected[formula];
    if (formula === 'CHO') {
      assert.equal(prediction.equilibriumAngle, null);
      assert.equal(prediction.equilibriumSource, null);
      near(r.equilibriumError, 0.03542, 0.0003);
      near(r.error, 4.96542, 0.001);
    }
    assert.equal(r.spin, spin);
    assert.equal(r.unit, unit);
    assert.equal(r.property, property);
    near(r.estimate, pred, 0.001);
    near(r.reference, ref);
    assert.ok(!r.donors.includes(formula));
    if (formula === 'CH2') {
      assert.equal(r.referenceType, 'CCSD(T)');
      near(r.momentS2, 0, 1e-10);
      assert.equal(r.methodAfter, 'pair_CI');
      assert.doesNotMatch(first, /spin_mixed/);
      near(r.clusterD, 1.72838, 0.001);
      near(r.error, 0.24771, 0.001);
      assert.equal(r.donors.length, 0);
    }
    if (property === 'alpha') {
      const q = I.probe(fold.setup).electronic;
      assert.equal(r.methodAfter, formula === 'N2' ? 'consensus' : 'combined');
      const v = q.alpha.response;
      assert.equal(v.baseMethod, 'combined');
      const guard = v.guard;
      assert.ok(guard.folds > 0);
      assert.ok(guard.mae <= q.alpha.trainedError + 1e-12);
      assert.ok(guard.low < q.polar.mean && guard.high > q.polar.mean);
      assert.equal(guard.weight, 1);
      near(r.beforeGuard, v.combined);
      near(v.beforeGuard + guard.adjustment, r.estimate);
      if (formula === 'N2') {
        near(r.beforeGuard, 1.72767, 0.00002);
        near(guard.edge, q.polar.curvature.mean);
        near(v.previous, (guard.edge + guard.center) / 2);
        near(v.previous, 1.71492, 0.00002);
        assert.ok(guard.retain > 0 && guard.retain < 0.5);
        near(r.estimate, guard.edge + (guard.center - guard.edge) * guard.retain);
        assert.ok(Math.abs(r.error) < Math.abs(r.previousError));
      } else {
        assert.equal(guard.reason, 'unchanged');
        near(r.estimate, v.beforeGuard);
      }
      near(r.baseline, q.alpha.response.prior);
      near(q.alpha.response.offset, (q.polar.curvature.mean - q.polar.mean) / 2);
      assert.ok(q.alpha.response.combinedError < q.alpha.response.priorError);
      const changed = I.probe(fold.setup, { field: [0, 0, -0.007] });
      assert.deepEqual(changed.electronic.alpha, q.alpha);
      near(changed.gas.alpha, r.estimate);
      near(q.field.tensor.reduce((s, row, i) => s + row[i], 0) / 3, q.field.tensorMean);
      if (formula === 'CO2') near(q.field.tensorMean, 2.55715, 0.0001);
      else near(q.field.tensorMean, r.estimate);
      near(Math.hypot(...q.field.permanent), 0);
      for (const d of q.alpha.rows) {
        const without = I.probe(
          setup(formula === 'CO2' ? 'carbon' : 'nitrogen', 0, { omit: [d.formula] }),
        );
        near(d.without, without.gas.alpha, 2e-5);
      }
    }
    rows.push(r);
  }
  const stats = Audit.compare(rows);
  assert.equal(stats.count, 4);
  assert.equal(stats.better, 4);
  assert.equal(stats.current, null);
  assert.equal(stats.baseline, null);
  assert.equal(stats.raw, null);
  assert.equal(Audit.csv(rows).trim().split('\n').length, 5);
});
test('低自旋偶极 · 自动采样保留分支、自旋和三维方向，单帧不重复求耦合簇', () => {
  const s = setup('methylene', 1);
  const frame = drain(I.snapshotTask(s.w, s));
  const p = frame.dipole.weak;
  assert.ok(p);
  assert.equal(p.cluster, null);
  near(frame.field.magnitude, frame.dipole.pair.magnitude);
  near(frame.field.momentS2, 0, 1e-10);
  const row = X.appendReading([], frame)[0];
  near(row.rawMu, frame.dipole.pair.magnitude);
  near(row.momentS2, 0, 1e-10);
  near(row.brokenS2, p.s2);
  assert.match(X.traceCSV([row]), /broken_S2,alpha_method/);
  near(Math.hypot(...X.oriented(s.w, s, I.probe(s), frame).permanent), frame.dipole.pair.magnitude);
  assert.equal(frame.mu.rows.length, 0);
  assert.match(X.csv(reveal(s)), /alpha_inner_MAE/);
  assert.equal(X.csv(blind(s)).includes('1.4942,'), false);
});

test('成组留出 · N₂ 和 CO₂ 的参考、自填数据及训练描述符均移除，供体不够时回退', () => {
  const s = setup(),
    cfg = Audit.settings(s.study);
  cfg.data = [
    { formula: 'N2', nu: 500 },
    { formula: 'CO2', nu: 500 },
  ];
  cfg.alpha = [
    { formula: 'N2', alpha: 18 },
    { formula: 'CO2', alpha: 20 },
  ];
  cfg.moments = [{ formula: 'CO2', dipole: 5 }];
  const results = ['double', 'sparse'].map((key) => {
    const sample = drain(Audit.trial(key, 'N2', cfg)),
      q = I.probe(sample.setup).electronic;
    const r = Audit.score(sample, true);
    const forbidden = new Set(Audit.groups[key].exclude);
    assert.ok(
      [q.mu.rows, q.alpha.rows, sample.setup.calibration.fit.transfer.donors].every((arr) =>
        arr.every((d) => !forbidden.has(d.formula)),
      ),
    );
    assert.equal(Audit.score(sample).source, null);
    assert.equal(r.excluded.length, forbidden.size);
    assert.deepEqual(sample.setup.study.probe.data, []);
    return r;
  });
  const [double, sparse] = results;
  assert.equal(double.donors.length, 6);
  assert.equal(sparse.donors.length, 3);
  assert.equal(sparse.methodAfter, 'raw');
  near(sparse.estimate, sparse.raw);
  assert.equal(double.methodAfter, 'consensus');
  near(double.beforeGuard, 1.729, 0.001);
  near(double.previous, 1.71558, 0.00002);
  near(double.estimate, 1.709325, 0.00002);
  assert.ok(Math.abs(double.error) < Math.abs(double.priorError));
  assert.match(Audit.csv([double]), /N2 CO2/);
  const core = drain(Audit.trial('sparse', 'N2', { ...cfg, pool: 'core', omit: ['CH4'] }));
  assert.equal(Audit.score(core).donors.length, 2);
});

test('逐种和成对移除 · 同一批训练物质配对，去除无谱线或手动排除项，支持新增自填值', () => {
  const all = Audit.plan('sweep', { pool: 'extended' });
  assert.equal(all.length, 44);
  const cases = new Set();
  for (let i = 0; i < all.length; i += 2) {
    const [a, b] = all.slice(i, i + 2);
    assert.equal(a.formula, 'N2');
    assert.equal(b.formula, 'CO2');
    assert.equal(a.caseId, 1 + i / 2);
    assert.equal(a.caseId, b.caseId);
    assert.deepEqual(a.extra, b.extra);
    assert.ok(a.extra.length <= 2 && a.extra.every((f) => !['CO2', 'N2', 'NH', 'HO'].includes(f)));
    cases.add(a.extra.slice().sort().join('/'));
  }
  assert.equal(cases.size, 22);
  const custom = Audit.plan('sweep', {
    omit: ['CH4'],
    alpha: [
      { formula: 'NH', alpha: 1.2 },
      { formula: 'N2', alpha: 20 },
    ],
  });
  assert.equal(custom.length, 44);
  assert.ok(custom.some((r) => r.extra.includes('NH')));
  assert.ok(custom.every((r) => !r.extra.some((f) => ['CH4', 'N2', 'CO2'].includes(f))));
  assert.equal(Audit.plan('sweep', { pool: 'core' }).length, 22);
  assert.equal(Audit.plan('sweep', { pool: 'core', omit: ['CH4', 'H2O', 'NH3', 'O2'] }).length, 0);
  assert.throws(() => Audit.plan('constructor', {}));
});
test('去掉 CH₄ 后复算 N₂ · 谱线、偶极和极化率都不得泄漏，缺少可比折只减弱区间外预测', () => {
  const restricted = ['CH4', 'N2', 'CO2'];
  const profile = {
    alpha: restricted.map((formula) => ({ formula, alpha: 14 })),
    moments: restricted.map((formula) => ({ formula, dipole: 8 })),
    data: restricted.map((formula) => ({ formula, bands: [400] })),
  };
  const job = Audit.plan('sweep', profile).find(
    (x) => x.formula === 'N2' && x.extra.length === 1 && x.extra[0] === 'CH4',
  );
  const task = drain(Audit.trial('sweep', 'N2', profile, job));
  const hidden = Audit.score(task);
  const g = I.probe(task.setup).electronic;
  assert.equal(hidden.guardMode, 'limited');
  assert.equal(hidden.guardMAE, null);
  assert.equal(hidden.guardFolds, 0);
  assert.equal(hidden.guardWeight, 1);
  assert.equal(hidden.methodAfter, 'limited');
  assert.deepEqual(hidden.removed, ['CH4']);
  assert.deepEqual(hidden.excluded, ['N2', 'CO2', 'CH4']);
  assert.equal(hidden.donors.length, 5);
  assert.ok(
    [g.mu.rows, g.alpha.rows, task.setup.calibration.fit.transfer.donors].every((d) =>
      d.every((x) => !restricted.includes(x.formula)),
    ),
  );
  for (const k of ['reference', 'source', 'error', 'priorError', 'beforeGuardError', 'ridgeError'])
    assert.equal(hidden[k], null);
  near(hidden.beforeGuard, 1.73477, 0.00002);
  near(hidden.previous, (hidden.beforeGuard + g.polar.curvature.mean) / 2);
  const guard = g.alpha.response.guard;
  near(hidden.estimate, guard.edge + (guard.center - guard.edge) * guard.retain);
  near(hidden.estimate, 1.70912, 0.00002);
  const shown = Audit.score(task, true);
  assert.equal(shown.estimate, hidden.estimate);
  assert.ok(Math.abs(shown.error) < Math.abs(shown.priorError));
  const small = Audit.score(drain(Audit.trial('methaneOut', 'N2', profile)), true);
  near(small.estimate, shown.estimate);
  const csv = Audit.csv([hidden]);
  assert.match(csv, /guardMode/);
  assert.doesNotMatch(csv, /cccbdb/);
  const other = drain(Audit.trial('alpha', 'H2', {}));
  const vol = I.probe(other.setup).electronic.alpha;
  assert.equal(vol.response.guard.mode, 'compact');
  near(vol.response.previous, vol.response.beforeGuard);
  near(vol.predicted, vol.response.prior);
  near(vol.predicted, 0.77912, 0.00002);
});
test('恢复大量场景 · 未打开的电子态延迟求解，取消保留，篡改拒绝，普通恢复仍严格', () => {
  const setupA = setup('methylene', 1);
  const p = N.page('低自旋电子态', setupA.w);
  p.isotopeStudy = setupA.study;
  p.structureTab = 'isotope';
  const tampered = structuredClone(p);
  tampered.edits[0].state.chem.settings.stateAngle += 1;
  const doc = { pages: [p, N.page('正常场景'), tampered], index: 1, serial: 4 };
  const original = JSON.stringify(doc);
  const saved = new Map([['study', original]]);
  const storage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };
  const workspace = N.loadWorkspace(storage, 'study', { deferElectronic: true });
  const [waiting, ordinary, bad] = workspace.pages;
  assert.equal(workspace.index, 1);
  assert.equal(workspace.skipped, 0);
  assert.ok(!N.pending(ordinary) && N.pending(waiting) && N.pending(bad));
  assert.doesNotThrow(() => new N.Tape(ordinary));
  assert.throws(() => new N.Tape(waiting), /复算/);
  const task = N.resumeTask(waiting);
  assert.equal(task.next().done, false);
  task.return();
  assert.equal(N.pending(waiting), true);
  assert.equal(JSON.stringify(waiting), JSON.stringify(p));
  assert.equal(saved.get('study'), original);
  drain(N.resumeTask(waiting));
  assert.ok(!N.pending(waiting));
  assert.doesNotThrow(() => new N.Tape(waiting));
  near(I.probe(I.readPage(waiting)).electronic.dipole.weak.magnitude, 1.49131, 0.001);
  assert.throws(() => drain(N.resumeTask(bad)), /初态/);
  assert.ok(N.pending(bad));
  assert.throws(() => new N.Tape(bad), /复算/);
  const strict = N.loadWorkspace(storage, 'study');
  assert.equal(strict.skipped, 1);
  assert.equal(saved.get(strict.backup), original);
  assert.ok(!N.pending(strict.pages[0]));
  const packet = { version: N.version, page: tampered };
  assert.throws(() => N.restore(packet), /初态/);
  const imported = N.restore(packet, { deferElectronic: true });
  assert.throws(() => drain(N.resumeTask(imported)), /初态/);
  assert.throws(() => new N.Tape(imported), /复算/);
  assert.equal(JSON.stringify(tampered), JSON.stringify(doc.pages[2]));
});

test('电子对 · 两电子极限与有限场闭壳层能量复核', () => {
  // Full two-electron CI and CCSD must agree for both compressed and
  // stretched H₂. The second case has sizable double occupation transfer.
  for (const R of [0.62, 2]) {
    const g = S.setup(['h', 'h'], [0, 0, 0, 0, 0, R], 'p631');
    const r = S.solveState(g, 1),
      v = Pair.solve(g, r);
    assert.equal(v.frozen, 0);
    assert.ok(v.residual < 1e-10 && v.correction < 0);
    near(v.energy, Cluster.solve(g, r).energy, 3e-8);
    near(
      v.occupations.reduce((a, b) => a + b, 0),
      2,
      1e-10,
    );
    if (R > 1) assert.ok(v.occupations[1] > 0.3);
  }
  // Golden numbers from the slower unblocked v0.26.1 implementation.
  // These are implementation regressions, not experimental data.
  for (const [k, a, b, theta, Eref, Tref] of [
    ['o', 0.96, 0.98, 104.5, -76.22903004157601, -0.002838648298140181],
    ['c', 1.09, 1.073, 109, -39.01161793996789, -0.0029512685054769966],
  ]) {
    const rad = (theta * Math.PI) / 180;
    const g = S.setup(
      [k, 'h', 'h'],
      [0, 0, 0, a, 0, 0, b * Math.cos(rad), b * Math.sin(rad), 0],
      'p631',
    );
    const ref = S.solveState(g, 1, { field: [0.0002, 0.0008, 0.0001] });
    const c = Cluster.solve(g, ref, 1);
    near(c.energy, Eref, 2e-9);
    near(c.triples, Tref, 2e-10);
  }
});

test('CH₂ 单重态 · 切换电子对解后重算当前帧，存档与导出保留算法，旧采样不能覆盖新箭头', () => {
  const s = setup('methylene', 1);
  const before = I.setProbe(s, { ...s.study.probe, singlet: 'mixed' });
  const sample = drain(I.snapshotTask(s.w, s));
  assert.equal(sample.field.method, 'dual');
  const now = I.setProbe(s, { ...before.request, singlet: 'pair' });
  const q = now.electronic;
  assert.equal(q.field.method, 'pair');
  const p = q.dipole.pair;
  assert.equal(p.active, 22);
  assert.equal(p.configurations, 253);
  assert.ok(p.residual < 1e-10 && p.s2 < 1e-9 && p.drift < 0.05 && p.delta < 0.005);
  near(p.occupations[0], 1.90198, 0.001);
  near(p.occupations[1], 0.08114, 0.001);
  near(
    p.occupations.reduce((a, b) => a + b, 0),
    2,
    1e-10,
  );
  near(q.field.magnitude, p.magnitude);
  assert.deepEqual(q.alpha, before.electronic.alpha);
  assert.deepEqual(q.field.induced, before.electronic.field.induced);
  assert.equal(X.oriented(s.w, s, now, sample).frame, null);
  const shot = drain(I.snapshotTask(s.w, s));
  assert.equal(shot.field.method, 'pair');
  near(shot.field.magnitude, shot.dipole.pair.magnitude);
  const pose = X.oriented(s.w, s, now, shot);
  assert.equal(pose.frame, shot.frame);
  near(Math.hypot(...pose.permanent), shot.field.magnitude);
  const rows = X.appendReading([], shot);
  assert.equal(rows[0].method, 'pair');
  near(rows[0].pairS2, 0);
  near(rows[0].pairMu, rows[0].rawMu);
  assert.match(X.traceCSV(rows), /,pair,/);
  assert.equal(shot.dipole.weak.expanded, null);
  assert.ok(!X.csv(blind(s)).includes('TZ2P_FCI'));
  const csv = X.csv(reveal(s));
  assert.match(csv, /pair_occupation_22/);
  assert.match(csv, /restricted_augmented/);
  const page = N.page('自旋纯电子对', s.w);
  page.isotopeStudy = s.study;
  page.structureTab = 'isotope';
  const restored = I.readPage(N.restore(JSON.parse(JSON.stringify(N.packet(new N.Tape(page))))));
  assert.deepEqual(I.probe(restored), now);
  assert.throws(() => I.setProbe(restored, { singlet: 'unknown' }));
  assert.equal(I.probe(restored).electronic.field.method, 'pair');
  const back = I.setProbe(restored, { ...restored.study.probe, singlet: 'mixed' });
  assert.deepEqual(back.electronic.field, before.electronic.field);
  assert.equal(X.oriented(s.w, s, back, shot).frame, null);
  const triplet = setup('methylene', 3);
  assert.throws(() => I.setProbe(triplet, { singlet: 'pair' }), /电子对/);
  assert.throws(() => I.setProbe(triplet, { singlet: 'mixed' }), /低自旋/);
});

test('N₂ 与 CO₂ · 静场按当前轴投影，旋转协变、反向、各向异性与均值守恒', () => {
  const dot = (u, v) => u.reduce((s, x, i) => s + x * v[i], 0);
  for (const scene of ['nitrogen', 'carbon']) {
    const s = setup(scene);
    const read = I.probe(s);
    const q = read.electronic;
    assert.equal(q.reference, null);
    const b = I.probe(s, undefined, true).electronic;
    assert.deepEqual(q.field, b.field);
    assert.deepEqual(q.alpha, b.alpha);
    const { previous, predicted, weight } = q.field.axial;
    assert.ok(weight > 0.99);
    near((predicted[0] + 2 * predicted[1]) / 3, q.field.tensorMean, 1e-10);
    if (scene === 'carbon') {
      near(predicted[1], 1.88363, 0.00005);
      near(q.field.axial.v027[1], 1.83353, 0.00005);
      for (const [i, v] of b.reference.axial.components.entries()) {
        assert.ok(Math.abs(predicted[i] - v) < Math.abs(q.field.axial.v027[i] - v));
      }
      assert.ok(Math.abs(q.alpha.predicted - 2.507) < 0.001);
    }
    assert.ok(predicted[0] > predicted[1] && predicted[1] > 0);
    const delta = (r) => r[0] - r[1];
    const target = delta(b.reference.axial.components);
    assert.ok(Math.abs(delta(predicted) - target) < Math.abs(delta(previous) - target));
    const w = structuredClone(s.w);
    // A general rotation prevents accidental alignment with a global axis.
    for (const id of s.arms[1].model.ids) {
      const a = D.byId(w, id),
        { x, y, z } = a;
      Object.assign(a, {
        x: (2 * x - 2 * y + z) / 3 + 5,
        y: (x + 2 * y + 2 * z) / 3 - 2,
        z: (-2 * x - y + 2 * z) / 3 + 1,
      });
    }
    const frozen = structuredClone(w);
    const axis = X.oriented(w, s, read).axis;
    near(Math.hypot(...axis), 1);
    for (const i of [0, 1]) {
      const field = X.alignProbe(axis, [0.003, -0.004, 0], Boolean(i));
      const length = Math.hypot(...field);
      near(length, 0.005);
      near(dot(field, axis), i === 0 ? length : 0);
      const pose = X.oriented(w, s, I.setProbe(s, { field }));
      const reverse = X.oriented(w, s, I.setProbe(s, { field: field.map((n) => -n) }));
      pose.induced.forEach((x, j) => {
        near(x, (field[j] * predicted[i] * S.debye) / (G.hartree * G.bohr ** 2), 1e-9);
        near(x, -reverse.induced[j], 1e-12);
      });
      assert.deepEqual(w, frozen);
      near(I.probe(s).gas.alpha, q.alpha.predicted);
    }
    assert.doesNotMatch(X.csv(blind(s)), /research-repository/);
    assert.match(X.csv(reveal(s)), /alpha_anisotropy/);
    assert.match(X.csv(reveal(s)), /alpha_isotropic/);
  }
  assert.throws(() => X.alignProbe([0, 0, 0], [1, 0, 0]));
  near(Math.hypot(...X.alignProbe([0, 1, 0], [0, 0, 0])), 0.005);
  near(X.alignProbe([1, 0, 0], [0.02, 0.02, 0.02])[0], 0.02);
});

test('固定构型删样 · 移除的玩家训练值与目标物都不能影响相应折', () => {
  const config = { pool: 'extended', kind: 'fundamental', vary: 'joint' };
  const base = drain(Audit.trial('stability', 'N2', config));
  const hidden = Audit.stability(base);
  const visible = Audit.stability(base, true);
  assert.equal(hidden.length, 64);
  assert.equal(new Set(hidden.map((r) => r.removed.join(' '))).size, 64);
  assert.doesNotMatch(Audit.csv(hidden), /cccbdb|arxiv|research-repository/);
  const changed = drain(
    Audit.trial('stability', 'N2', {
      ...config,
      alpha: [
        { formula: 'N2', alpha: 18 },
        { formula: 'CH4', alpha: 4.56 },
      ],
    }),
  );
  const again = Audit.stability(changed);
  assert.ok(!changed.setup.study.probe.data.some((d) => d.formula === 'N2'));
  assert.ok(again.some((r, i) => Math.abs(r.estimate - hidden[i].estimate) > 1e-4));
  for (const [i, row] of hidden.entries()) {
    assert.ok(
      row.error === null &&
        row.reference === null &&
        row.source === null &&
        row.priorError === null,
    );
    assert.ok(row.donors.length >= 4 && !row.donors.includes('N2'));
    near(row.estimate, visible[i].estimate, 1e-12);
    assert.equal(row.previous, row.baseline);
    assert.equal(row.previousError, null);
    assert.equal(row.ridgeError, null);
    assert.equal(visible[i].previousError, visible[i].priorError);
    assert.equal(row.guardMode, visible[i].guardMode);
    assert.ok(Number.isInteger(row.guardFolds));
    if (row.removed.includes('CH4')) {
      assert.deepEqual(row.donors, again[i].donors);
      near(row.estimate, again[i].estimate, 1e-12);
      near(row.baseline, again[i].baseline, 1e-12);
    }
  }
  const q = I.probe(base.setup).electronic;
  const s = q.alpha.response.sensitivity;
  const subset = hidden.filter((r) => r.removed.length <= 2);
  assert.equal(s.runs, 28);
  near(Math.min(...subset.map((r) => r.estimate)), s.low, 1e-12);
  near(Math.max(...subset.map((r) => r.estimate)), s.high, 1e-12);
  near(
    subset.find((r) => r.removed.join(' ') == s.worst.omit.join(' ')).estimate,
    s.worst.predicted,
  );
});

test('三维箭头 · 使用已求出的矢量，零场隐藏，放大与截短不改变数值', () => {
  const a = { permanent: [0.3, -0.4, 0], induced: [0, 0, -0.003] };
  const p = X.arrow(a, 'permanent');
  near(p.length, 0.5);
  near(p.unit[0], 0.6);
  near(p.unit[1], -0.8);
  assert.match(p.label, /0\.5000 D/);
  const e = X.arrow(a, 'induced');
  near(e.length, 1.2);
  near(e.magnitude, 0.003);
  near(e.unit[2], -1);
  near(X.arrow({ induced: [0, 0, 0.006] }, 'induced').length, 2 * e.length);
  assert.equal(X.arrow(a, 'off'), null);
  assert.equal(X.arrow({ induced: [0, 0, 0] }, 'induced'), null);
  assert.equal(X.arrow(null, 'induced'), null);
  const far = X.arrow({ permanent: [0, 3, 4] }, 'permanent');
  assert.ok(far.capped);
  near(far.length, 2.7);
  near(far.magnitude, 5);
  assert.match(far.label, /↑/);
  assert.deepEqual(a, { permanent: [0.3, -0.4, 0], induced: [0, 0, -0.003] });
});

test('斜向调场 · 沿场投影、偶极模和偏转角分别满足张量关系，保留实验室坐标', () => {
  const s = setup('nitrogen');
  const w = structuredClone(s.w);
  for (const id of s.arms[1].model.ids) {
    const a = D.byId(w, id),
      { x, y, z } = a;
    Object.assign(a, {
      x: (2 * x - 2 * y + z) / 3 + 1,
      y: (x + 2 * y + 2 * z) / 3 - 1,
      z: (-2 * x - y + 2 * z) / 3,
    });
  }
  const before = structuredClone(w);
  const axis = X.oriented(w, s, I.probe(s)).axis;
  const [a, b] = I.probe(s).electronic.field.axial.predicted;
  const rows = [];
  const strength = 0.005,
    factor = S.debye / (G.hartree * G.bohr ** 2);
  for (const t of [0, 0.1, 9, 15, 20, 30, 45, 59.9, 60, 86, 89.9, 90]) {
    const field = X.angleProbe(axis, [0, strength, 0], t);
    const next = I.setProbe(s, { field });
    assert.ok(X.recordField(rows, w, s, next, null));
    const r = rows.at(-1),
      rad = (t * Math.PI) / 180;
    const c = Math.cos(rad),
      d = Math.sin(rad);
    near(r.strength, strength, 1e-12);
    near(r.angle, t, 1e-9);
    near(r.projection, strength * factor * (a * c * c + b * d * d), 1e-11);
    near(r.alpha, a * c * c + b * d * d, 1e-9);
    near(r.magnitude, strength * factor * Math.hypot(a * c, b * d), 1e-11);
    near(r.deflection, (180 / Math.PI) * Math.abs(rad - Math.atan2(b * d, a * c)), 1e-7);
    if (t === 45) {
      assert.ok(r.magnitude > r.projection);
      near(r.alpha, (a + b) * 0.5, 1e-9);
      const opposite = field.map((x) => -x);
      const pose = X.oriented(w, s, I.setProbe(s, { field: opposite }));
      const v = X.fieldReading(pose, opposite);
      near(v.alpha, r.alpha, 1e-12);
      near(v.angle, 45, 1e-9);
      near(v.deflection, r.deflection, 1e-9);
    }
    assert.equal(r.source, null);
    assert.equal(r.frame, w.frame);
    assert.deepEqual(w, before);
  }
  assert.equal(rows.length, 12);
  const saved = X.fieldCSV(rows).trim().split('\n');
  assert.equal(saved.length, 13);
  for (const r of saved) assert.equal(r.split(',').length, 45);
  assert.match(saved[0], /projection_D,deflection_deg,alpha_along_field_A3/);
  assert.match(saved[1], /equilibrium/);
  assert.doesNotMatch(saved.join(''), /null|undefined|NaN|cccbdb|research-repository/);
  assert.match(X.csv(blind(s)), /mu_induced_norm,N2,D,/);
  const zero = I.setProbe(s, { field: [0, 0, 0] });
  assert.ok(X.recordField(rows, w, s, zero));
  const z = rows.at(-1);
  near(z.magnitude, 0);
  assert.deepEqual([z.angle, z.deflection, z.alpha, z.projection], [null, null, null, null]);
  assert.equal(X.fieldCSV(rows).trim().split('\n').at(-1).split(',')[20], '');
  const snap = drain(I.snapshotTask(w, s));
  const other = I.setProbe(s, { field: X.angleProbe(axis, [0, 0, 0], 22) });
  for (let i = 0; i < 70; i++)
    assert.ok(X.recordField(rows, { ...w, frame: w.frame + i }, s, other, snap));
  assert.equal(rows.length, 64);
  assert.equal(rows[0].frame, w.frame + 6);
  assert.equal(rows.at(-1).source, w.frame);
  assert.ok(X.recordField(rows, w, s, other, snap));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source, w.frame);
  near(rows[0].angle, 22, 1e-6);
  assert.equal(X.recordField(rows, { ...w, chem: null }, s, other, snap), false);
  assert.equal(rows.length, 1);
});

test('CO₂ 第 506 步弯曲构型 · 保留实验室张量，用固定端点连线调节方位与反向', () => {
  const s = setup('carbon');
  const w = advance(structuredClone(s.w), 506);
  const rest = I.probe(s);
  const shot = drain(I.snapshotTask(w, s));
  assert.equal(shot.frame, 506);
  assert.ok(rest.electronic.field.axial);
  assert.ok(shot.field.tensor);
  assert.equal(shot.field.axial, null);
  const original = structuredClone(shot);
  const pose = X.oriented(w, s, rest, shot);
  assert.equal(pose.frame, 506);
  assert.match(pose.line.from, /^O/);
  assert.match(pose.line.to, /^O/);
  const dot = (u, v) => u.reduce((q, x, i) => q + x * v[i], 0);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) near(pose.tensor[i][j], shot.field.tensor[i][j], 1e-9);
  const testRows = [];
  const add = (field) => {
    const next = I.setProbe(s, { field });
    assert.ok(X.recordField(testRows, w, s, next, shot));
    const r = testRows.at(-1);
    assert.equal(r.source, 506);
    assert.deepEqual(r.axial, [null, null]);
    for (let i = 0; i < 3; i++) {
      near(
        r.induced[i],
        (dot(shot.field.tensor[i], field) * S.debye) / (G.hartree * G.bohr ** 2),
        1e-11,
      );
      near(r.total[i], r.permanent[i] + r.induced[i], 1e-13);
    }
    return r;
  };
  const adjust = (t, phi) => add(X.angleProbe(pose.axis, [0, 0, 0], t, phi, 0.006));
  const lat = adjust(90, 0),
    normal = adjust(90, 90);
  // Independently project the unrotated snapshot. A near-linear bend can
  // have a tiny, resolved transverse splitting even below 1e-6 Å³.
  const projection = ({ field }) =>
    dot(
      field,
      shot.field.tensor.map((r) => dot(r, field)),
    ) / dot(field, field);
  for (const row of [lat, normal]) near(row.alpha, projection(row), 1e-10);
  near(lat.alpha - normal.alpha, projection(lat) - projection(normal), 1e-10);
  assert.ok(Math.abs(projection(lat) - projection(normal)) > 1e-8);
  near(lat.alpha, 1.88194535664, 2e-8);
  for (const phi of [0, 45, 90, 125.4, 205, 359, 360]) {
    const result = adjust(34.5, phi),
      reverse = add(result.field.map((x) => -x));
    near(result.angle, 34.5, 1e-8);
    near(result.azimuth, phi % 360, 1e-7);
    near(result.strength, 0.006, 1e-12);
    near(reverse.alpha, result.alpha, 1e-11);
    assert.equal(result.direction, 1);
    assert.equal(reverse.direction, -1);
    for (let j = 0; j < 3; j++) near(result.induced[j], -reverse.induced[j]);
  }
  const zero = add([0, 0, 0]);
  assert.equal(zero.alpha, null);
  assert.equal(zero.azimuth, null);
  assert.deepEqual(shot, original);
  const table = X.fieldCSV(testRows).trim().split('\n');
  assert.match(table[1], /,,+atom_pair,O\d+,O\d+,/);
  assert.equal(table.length, testRows.length + 1);
  for (const row of table) assert.equal(row.split(',').length, 45);
  assert.doesNotMatch(table.join(''), /NaN|undefined|null/);
  const t = structuredClone(w);
  for (const id of s.arms[1].model.ids) {
    const a = D.byId(t, id);
    [a.x, a.y, a.z] = [a.z + 1, a.x - 3, a.y + 2];
  }
  const rotated = X.oriented(t, s, I.setProbe(s, { field: [0.003, 0.004, 0.001] }), shot);
  assert.equal(rotated.frame, 506);
  assert.equal(rotated.line.from, pose.line.from);
  for (let i = 0; i < 3; i++) {
    near(rotated.axis[(i + 1) % 3], pose.axis[i], 1e-6);
    for (let j = 0; j < 3; j++)
      near(rotated.tensor[(i + 1) % 3][(j + 1) % 3], pose.tensor[i][j], 1e-6);
  }
});
test('精确调场 · 零场不自动替换，拒绝越界角度、强度和非数值', () => {
  const seed = [0, 0, 0],
    axis = [2, -1, 1];
  near(Math.hypot(...X.angleProbe(axis, seed, 0, 0, 0)), 0);
  near(Math.hypot(...X.angleProbe(axis, seed, 90, 0)), 0.005);
  for (const phi of [Infinity, null, '25', -1, 360.1, NaN])
    assert.throws(() => X.angleProbe(axis, seed, 25, phi), /方位/);
  for (const force of [Infinity, null, '0.01', -1, 0.035, NaN])
    assert.throws(() => X.angleProbe(axis, seed, 25, 0, force), /场强/);
});

test('调场输入 · 端点、强度上限与退化数据', () => {
  const axis = [1, 2, -3],
    seed = [0.02, -0.02, 0.02];
  for (const a of [0, 1, 10, 50, 89, 90]) {
    const field = X.angleProbe(axis, seed, a);
    assert.ok(field.every((x) => Math.abs(x) <= 0.02));
    near(Math.max(...field.map(Math.abs)), 0.02);
    near(X.fieldReading({ axis, induced: field }, field).angle, a);
  }
  for (const a of [null, NaN, Infinity, 90.1, -1, '20'])
    assert.throws(() => X.angleProbe(axis, seed, a));
  for (const bad of [null, [0, 1], Array(3), [0, NaN, 0], [0, Infinity, 0]]) {
    assert.throws(() => X.angleProbe(bad, seed, 1));
    assert.throws(() => X.angleProbe(axis, bad, 1));
  }
  assert.equal(X.fieldReading(null, seed), null);
  assert.equal(X.fieldReading({ axis, induced: null }, seed), null);
  assert.equal(X.fieldReading({ axis: null, induced: seed }, seed), null);
  assert.deepEqual(X.angleProbe(axis, seed, 0), X.alignProbe(axis, seed));
  assert.deepEqual(X.angleProbe(axis, seed, 90), X.alignProbe(axis, seed, true));
});
