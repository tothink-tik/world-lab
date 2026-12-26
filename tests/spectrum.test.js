'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js'),
  Q = D.chemistry,
  L = require('../src/live-chemistry-lab.js'),
  N = require('../src/live-notebook.js'),
  TB = Q.TB,
  F = Q.Fiber;
const M = require('../src/live-modes.js'),
  { Law } = M,
  T = require('../src/live-transfer.js'),
  G = require('../src/live-thermal-bridge.js'),
  S = require('../src/live-orbital-surface.js');
const { call, tools } = require('../design/interfaces.cjs');
const { check } = require('../design/domain.js');
const req = require('../examples/World-Lab-v0.22-request.json');
const impact = require('../examples/World-Lab-v0.22-exchange-request.json');
const run = (w, n) => {
  for (let i = 0; i < n; i++) D.step(w);
  return w;
};
const near = (a, b, tol = 1e-8) =>
  assert.ok(
    Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= tol,
    a + ' ≠ ' + b + ' ± ' + tol,
  );
const plain = (x) => JSON.parse(JSON.stringify(x));
const cached = new Map();
const state = (k = 'water', n = 150) => {
  if (!cached.has(k + n)) cached.set(k + n, run(L.scene(k), n));
  return structuredClone(cached.get(k + n));
};
const inspect = (w, id = w.bodies[0].id) => Q.valence(w, D.inspectChem(w), id);
const checkField = (w) => Q.reactionPoint(w, D.inspectChem(w));
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const axes = ['x', 'y', 'z'];
function invariant(w) {
  let momentum = [0, 0, 0],
    rotation = [0, 0, 0],
    kinetic = 0;
  for (const o of w.bodies.filter(Q.isAtom)) {
    const mass = D.mass(o);
    for (let i = 0; i < 3; i++) {
      const u = axes[i],
        v = axes[(i + 1) % 3],
        z = axes[(i + 2) % 3];
      const speed = o['v' + u];
      momentum[i] += mass * speed;
      kinetic += 0.5 * mass * speed * speed;
      rotation[i] += mass * (o[v] * o['v' + z] - o[z] * o['v' + v]);
    }
  }
  return { momentum, rotation, kinetic };
}
function symmetry(w) {
  const f = D.inspectChem(w);
  const net = [0, 0, 0],
    torque = [0, 0, 0];
  for (const a of f.atoms)
    for (const [j, k] of axes.entries()) {
      const x = a[k],
        eps = 1e-6;
      a[k] = x + eps;
      const plus = D.inspectChem(w).energy.total;
      a[k] = x - eps;
      const minus = D.inspectChem(w).energy.total;
      a[k] = x;
      const actual = f.forces.get(a)[k];
      near(actual, (minus - plus) / (2 * eps), 1.6e-6);
      net[j] += actual;
      torque[(j + 1) % 3] += a[axes[(j + 2) % 3]] * actual;
      torque[(j + 2) % 3] -= a[axes[(j + 1) % 3]] * actual;
    }
  near(Math.hypot(...net), 0, 1e-8);
  near(Math.hypot(...torque), 0, 1e-7);
}
test('Jacobi 求解同时满足特征方程和正交性，拒绝非法矩阵', () => {
  const h = [
    [3, 1, 0.8],
    [1, 5, -0.4],
    [0.8, -0.4, 2],
  ];
  const eig = TB.diagonalize(h);
  eig.forEach(({ energy, coeff }, i) => {
    h.forEach((r, j) => near(dot(r, coeff), energy * coeff[j], 1e-10));
    eig.forEach((o, j) => near(dot(o.coeff, coeff), i === j ? 1 : 0, 1e-10));
  });
  near(
    eig.reduce((s, o) => s + o.energy, 0),
    10,
  );
  for (const bad of [[], [[1, 2]], [[NaN]]]) assert.throws(() => TB.diagonalize(bad));
});
test('独立原子保持电中性与简并轨道等占据', () => {
  const w = D.blank();
  for (const [i, k] of ['h', 'c', 'n', 'o'].entries()) D.add(w, k, { x: i * 4, y: 0, z: 1 });
  for (const o of w.bodies) {
    const q = inspect(w, o.id);
    assert.deepEqual(q.ids, [o.id]);
    near(q.net, 0);
    const expected = TB.sites[o.k].n;
    assert.equal(q.electrons, expected);
    if (o.k !== 'h') for (const l of q.levels.slice(1)) near(l.occupation, (expected - 2) / 3);
  }
});
test('H₂O 的价电子数、密度矩阵、轨道数和净电荷相符', () => {
  const w = state(),
    q = inspect(w);
  assert.deepEqual(q.ids, [1, 6, 7]);
  assert.equal(q.electrons, 8);
  assert.equal(q.dimension, 6);
  assert.equal(q.homo, 3);
  assert.equal(q.lumo, 4);
  near(q.net, 0);
  near(
    q.levels.reduce((s, a) => s + a.occupation, 0),
    8,
  );
  near(
    q.populations.reduce((s, a) => s + a.population, 0),
    8,
  );
  assert.ok(q.populations[0].charge < 0);
  assert.ok(q.dipoleEA > 0);
  assert.ok(q.interactions.every((b) => b.index > 0));
});
test('刚体转动和平移保持能谱、偶极矩大小和热力学估计，改变键长则有响应', () => {
  const w = state(),
    q = inspect(w),
    m = M.calculate(w, 1);
  for (const a of w.bodies) {
    const { x, y, z } = a;
    a.x = 0.6 * x - 0.8 * y + 3;
    a.y = 0.8 * x + 0.6 * y - 4;
    a.z = z + 0.7;
  }
  const q2 = inspect(w),
    m2 = M.calculate(w, 1);
  near(q2.dipoleEA, q.dipoleEA, 2e-8);
  q.levels.forEach((l, i) => near(q2.levels[i].energy, l.energy));
  near(Law.read(m, 700).cp, Law.read(m2, 700).cp, 2e-6);
  w.bodies[1].x += 0.19;
  assert.ok(Math.abs(q.energy - inspect(w).energy) > 0.001);
});
test('三维标量场随轨道和等值改变，表面有正负相与非零厚度', () => {
  const w = state(),
    q = inspect(w);
  const shapes = [
    S.build(q, w.bodies, q.homo, 0.21),
    S.build(q, w.bodies, q.lumo, 0.21),
    S.build(q, w.bodies, q.homo, 0.39),
  ];
  for (const a of shapes) {
    assert.ok(a.length > 40);
    assert.deepEqual(new Set(a.map((o) => o.sign)), new Set([1, -1]));
    const points = a.flatMap((o) => o.vertices);
    for (const k of axes) {
      const values = points.map((p) => p[k]);
      assert.ok(Math.max(...values) - Math.min(...values) > 0.1);
    }
  }
  assert.notDeepEqual(
    shapes.map((x) => x.length),
    Array(3).fill(shapes[0].length),
  );
});
test('隔离会切开电子团簇，关闭跃迁后局域力修正为零', () => {
  const w = state(),
    f = Q.evaluate(w, (a, b) => a.id === 6 || b.id === 6);
  assert.deepEqual(Q.valence(w, f, 6).ids, [6]);
  Q.react(w, { hopping: 0 });
  const out = D.inspectChem(w);
  near(out.correction.total, 0);
  for (const e of Q.valence(w, out, 1).interactions) near(e.index, 0);
});
test('高密度场景对展示与电子力分别给出明确的数量边界', () => {
  const w = D.blank();
  for (let i = 0; i < 13; i++) D.add(w, 'n', { x: i * 1.2, y: 0, z: 1 });
  Q.react(w);
  const q = inspect(w);
  assert.equal(q.skipped, true);
  assert.equal(q.dimension, 52);
  assert.equal(D.inspectChem(w).correction.limited, true);
  assert.ok(D.inspectChem(w).energy.pairs !== 0);
});
test('两对带电粒子经动力学先形成两个 H，再确认 H–H 并保留四个身份', () => {
  const start = state('dihydrogen', 0),
    w = state('dihydrogen');
  assert.equal(start.bodies.length, 4);
  assert.equal(start.chem.edges.length, 0);
  assert.deepEqual(
    w.events.map((e) => [e.type, e.frame]),
    [
      ['h', 5],
      ['h', 5],
      ['bond', 121],
    ],
  );
  assert.deepEqual(
    w.bodies.flatMap((o) => D.scale.members(o).map((p) => p.uid)),
    ['1', '2', '3', '4'],
  );
  assert.deepEqual(
    w.bodies.map((o) => o.k),
    ['h', 'h'],
  );
  assert.equal(inspect(w).electrons, 2);
  const m = M.calculate(w, 5);
  assert.equal(m.formula, 'H2');
  assert.equal(m.modes.length, 1);
  assert.ok(T.reference('H2', 700) > 29);
  const next = D.blank();
  const id = L.place(next, L.specimen(w, 5));
  assert.equal(inspect(next, id).electrons, 2);
  assert.equal(Q.valid(next), true);
});
test('旧 H₂ 显式展开，保留质子与电子编号、位形和速度，未激活时保持旧表示', () => {
  const w = D.blank(),
    a = D.add(w, 'm', { x: 1, y: 2, z: 1, vx: 0.005, bond: 0.75, rv: 0.03 });
  const before = D.scale.members(a),
    old = structuredClone(w);
  const id = L.unfold(w, a.id);
  assert.equal(id, 2);
  assert.equal(w.bodies.length, 2);
  const after = w.bodies.flatMap((x) => D.scale.members(x));
  for (const x of before) {
    const y = after.find((v) => v.uid === x.uid);
    assert.ok(y);
    for (const k of axes) near(y.state[k], x.state[k], 1e-8);
  }
  run(w, 20);
  assert.equal(w.chem.edges.length, 1);
  run(old, 20);
  assert.equal(old.bodies[0].k, 'm');
});
test('三体换键只改入射速度即可翻转连接，不写死产物', () => {
  const a = L.scene('exchange'),
    b = L.scene('exchange', 0, { speed: 0.065 });
  const c = structuredClone(a);
  c.bodies[2].vx = -0.065;
  assert.deepEqual(c, b);
  run(a, 280);
  run(b, 280);
  assert.deepEqual(
    a.events.map((e) => [e.frame, e.type]),
    [
      [8, 'bond'],
      [199, 'cleave'],
      [206, 'bond'],
      [206, 'swap'],
    ],
  );
  assert.equal(a.events.at(-1).old, 1);
  assert.equal(a.events.at(-1).partner, 3);
  assert.deepEqual(
    L.analyze(a).map((g) => g.formula),
    ['O', 'NH'],
  );
  assert.equal(b.chem.edges[0].a, 1);
  assert.equal(b.events.filter((e) => e.type === 'swap').length, 0);
  const legacy = L.scene('exchange');
  Q.react(legacy, null);
  run(legacy, 280);
  assert.equal(
    legacy.events.some((e) => e.type === 'swap'),
    false,
  );
});
test('竞争双方都有力，三体能不等于两对势能的求和，电子权重会改变轨迹', () => {
  const w = state('exchange', 127),
    f = D.inspectChem(w);
  assert.ok(f.competitions.some((c) => c.id === 2));
  assert.ok(Math.abs(f.correction.three) > 1e-6);
  const off = structuredClone(w);
  Q.react(off, { coupling: 0 });
  const reduced = D.inspectChem(off);
  near(f.energy.total - reduced.energy.total, f.correction.total);
  run(w, 20);
  run(off, 20);
  assert.ok(Math.abs(w.bodies[1].x - off.bodies[1].x) > 1e-6);
});
test('力与势能负梯度一致，平动和转动力平衡，包含三中心与平面约束', () => {
  const states = [
    state('exchange', 137),
    state('ammonia'),
    state('water'),
    state('carbon'),
    state('formaldehyde'),
  ];
  states.at(-1).bodies[0].z += 0.08;
  for (const w of states) {
    Q.configure(w, { drag: 0 });
    Q.react(w);
    symmetry(w);
  }
});
test('同电子基组扣除旁观原子，截止时没有三体能量台阶', () => {
  const w = L.scene('exchange');
  Q.configure(w, { drag: 0 });
  const n = w.bodies[2];
  n.y = 0;
  n.z = 1.5;
  const E = (x) => {
    n.x = -0.6 + 2.12 * Q.channels.hn.r0 + x;
    return D.inspectChem(w);
  };
  const left = E(-1e-6),
    right = E(1e-6);
  near(left.energy.total, right.energy.total, 1e-8);
  near(left.correction.three, 0, 1e-8);
  near(left.forces.get(n).x, 0, 5e-5);
});
test('关耗散后 420 步监测能量与三轴动量，换连接不会重写力学状态', () => {
  const w = L.scene('exchange');
  Q.configure(w, { drag: 0 });
  const first = checkField(w);
  let max = 0;
  for (let i = 0; i < 420; i++) {
    D.step(w);
    const next = checkField(w);
    max = Math.max(max, Math.abs(first.energy.combined - next.energy.combined));
    for (const k of axes) near(first.momentum[k], next.momentum[k], 1e-8);
  }
  assert.ok(max < 6e-5, 'drift=' + max);
});
test('反应参数受约束，重排容器中对象不改变三体结局', () => {
  const a = L.scene('exchange'),
    b = structuredClone(a);
  b.bodies.reverse();
  run(a, 280);
  run(b, 280);
  assert.deepEqual(a.chem.edges, b.chem.edges);
  for (const o of b.bodies) for (const k of axes) near(o[k], D.byId(a, o.id)[k]);
  for (const patch of [
    { competition: -0.1 },
    { coupling: 0.9 },
    { hopping: Infinity },
    { unknown: 9 },
  ])
    assert.throws(() => Q.react(a, patch));
  assert.throws(() => L.scene('exchange', 0, { offset: 3.01 }));
});

test('线性分子扣除五个刚体自由度，非线性扣除六个，松弛不改变现场', () => {
  for (const [k, n, linear] of [
    ['water', 3, false],
    ['methane', 9, false],
    ['carbon', 4, true],
    ['nitrogen', 1, true],
    ['oxygen', 1, true],
    ['ammonia', 6, false],
    ['formaldehyde', 6, false],
    ['dihydrogen', 1, true],
  ]) {
    const w = state(k),
      copy = structuredClone(w),
      m = M.calculate(w, w.bodies[0].id);
    assert.equal(m.modes.length, n, k);
    assert.equal(m.linear, linear, k);
    assert.ok(m.asymmetry < 1e-5);
    assert.ok(m.minimum.residual < 2e-7);
    assert.ok(m.modes.every((o) => o.nu > 0));
    assert.deepEqual(w, copy);
    const space = M.rigid(
      w.bodies.map((o, i) => ({
        ...o,
        ...Object.fromEntries(axes.map((a, j) => [a, m.minimum.x[i * 3 + j]])),
      })),
    );
    for (const mode of m.modes) {
      near(dot(mode.vector, mode.vector), 1);
      for (const row of space.rigid) near(dot(mode.vector, row), 0);
    }
  }
});
test('二原子解析振动与有限差分相符，改变井深会改变波数与热容', () => {
  const w = state('nitrogen'),
    c = Q.channels.nn;
  const model = M.calculate(w, 1),
    m2 = M.calculate(w, 1, 5e-5);
  const analytic =
    (Math.sqrt((4 * c.depth * c.alpha ** 2) / Q.mass.n) * 1e15) / (2 * Math.PI * 29979245800);
  near(model.spectrum[0], analytic, 0.002);
  near(m2.spectrum[0], model.spectrum[0], 0.002);
  Q.configure(w, { depth: 0.49 });
  const m3 = M.calculate(w, 1);
  near(m3.spectrum[0], analytic * 0.7, 0.002);
  assert.ok(Law.read(m3, 650).cp > Law.read(model, 650).cp);
});
test('无连接、内部零模、过大扰动和无效注能均停止并说明原因', () => {
  const w = state();
  Q.configure(w, { bend: 0 });
  assert.throws(() => M.calculate(w, 1), /未约束|虚频|收敛/);
  assert.throws(() => M.calculate(state('water', 0), 1), /成键/);
  const z = state();
  assert.throws(() => M.calculate(z, 1, 0.1));
  const m = M.calculate(z, 1);
  assert.throws(() => M.excite(z, m, 20, 0.1));
  assert.throws(() => M.excite(z, m, 0, 13));
  D.step(z);
  assert.throws(() => M.excite(z, m, 1, 0.3));
});
test('对当前几何投影后只注入指定能量，保持线动量与角动量', () => {
  const w = state(),
    m = M.calculate(w, 1);
  for (const [i, q] of [
    [0, 0.17],
    [1, 0.002],
    [2, 0.34],
  ]) {
    const a = invariant(w);
    M.excite(w, m, i, q);
    const b = invariant(w);
    near(b.kinetic - a.kinetic, q);
    for (let j = 0; j < 3; j++) {
      near(b.momentum[j], a.momentum[j]);
      near(b.rotation[j], a.rotation[j]);
    }
  }
  w.bodies[0].x += 0.01;
  assert.throws(() => M.excite(w, m, 0, 0.1), /改变|分析/);
  assert.throws(() => G.install(w, m), /改变/);
});
test('气相热容由内能温度导数复算，密度、声速和模量单位一致', () => {
  for (const k of ['nitrogen', 'ammonia', 'water', 'methane']) {
    const m = M.calculate(state(k), 1);
    for (const temp of [225, 500, 700, 1000, 1300]) {
      const a = Law.read(m, temp, 98);
      near(a.cp - a.cv, Law.R);
      near(a.gamma, a.cp / a.cv);
      const cv =
        (Law.state(m, temp + 0.001).internal - Law.state(m, temp - 0.001).internal) / 0.002;
      near(a.cv, cv, 2e-6);
      near(a.sound ** 2, (a.bulk * 1000) / a.density, 0.0001);
      near(a.cpMass, a.cp / (m.molar * 0.001));
    }
  }
  assert.throws(() => Law.state({}, -1));
});
test('绝热膨胀与逆压缩恢复温度与功，变热容解不会套用固定 γ', () => {
  const m = M.calculate(state('methane'), 1);
  for (const ratio of [0.25, 0.85, 1, 1.02, 2, 7]) {
    const a = Law.adiabatic(m, 800, ratio),
      b = Law.adiabatic(m, a.T, 1 / ratio);
    near(b.T, 800, 1e-7);
    near(a.work + b.work, 0, 1e-6);
    near(a.residual, 0);
    near(a.work, Law.state(m, 800).internal - Law.state(m, a.T).internal);
    assert.equal(Math.sign(a.work), Math.sign(ratio - 1));
  }
  assert.ok(Math.abs(Law.adiabatic(m, 800, 2).T - 800 * 2 ** (1 - Law.state(m, 800).gamma)) > 1);
  assert.throws(() => Law.adiabatic(m, 800, 0));
});
test('训练只读取另外五种物质的标签，目标物质的六个温度全部留出', () => {
  const target = 'H2O',
    log = [];
  const model = T.standard(target);
  const inputs = Object.keys(T.standards)
    .filter((f) => f !== target)
    .map(T.standard);
  const fit = T.train(inputs, target, (f, t) => {
    assert.notEqual(f, target);
    log.push([f, t]);
    return T.reference(f, t);
  });
  assert.equal(log.length, 30);
  assert.equal(new Set(log.map((x) => x[0])).size, 5);
  assert.ok(fit.loss < fit.initialLoss);
  assert.throws(() => T.train([...inputs, model], target));
  assert.throws(() => T.train([...inputs, inputs[0]], target));
  const r = G.report(state(), 1, 700, 101.325, true, false);
  assert.equal(r.evaluation.length, 0);
  assert.equal(r.reference, null);
  assert.equal(r.source, null);
  assert.equal(r.summary.points, 0);
  assert.equal(r.prediction.variation.length, 5);
  for (const s of r.fit.holdbacks) assert.ok(r.fit.trainedOn.includes(s.omit));
  near(r.prediction.learned.cp, 37.80273, 0.0001);
});
test('自填测量只替换指定训练点，重复、越界和目标注入会被拒绝', () => {
  const model = T.standard('H2O');
  const data = T.parseCSV('formula,T_K,cp_J_molK\r\nCH4,700,64.1\nN2，800，34.25', 'H2O');
  const a = T.fit(model, data),
    b = T.fit(model);
  assert.notDeepEqual(a.beta, b.beta);
  assert.equal(a.measured.length, 2);
  const points = a.training.flatMap((o) => o.observations).filter((o) => o.custom);
  assert.equal(points.length, 2);
  assert.deepEqual(T.parseCSV(T.toCSV(data), 'H2O'), data);
  for (const v of [
    'H2O,600,36',
    'CH4,525,33',
    'CH4,600,-2',
    'CH4,600,NaN',
    'CH4,500,10\nCH4,500,15',
    '<b>,300,34',
    'N2,600,',
  ])
    assert.throws(() => T.parseCSV(v, 'H2O'));
  assert.throws(() => T.fit(model, [{ formula: 'H2O', T: 700, cp: 40 }]));
});
test('气相参考按温度分段，未知物、训练范围外及未揭晓结果不计入参考指标', () => {
  near(T.reference('H2O', 700), 37.5018469222449);
  near(
    T.reference('O2', 700),
    30.03235 + 8.772972 * 0.7 - 3.988133 * 0.49 + 0.788313 * 0.343 - 0.741599 / 0.49,
  );
  near(
    T.reference('NH', 800),
    28.0592 + 5.10084 * 0.8 - 0.767827 * 0.64 + 0.056843 * 0.512 - 1.05472 / 0.64,
  );
  for (const f of ['H2O', 'NH', 'CH2O', 'H2', 'O2', 'HO']) assert.equal(T.reference(f, 499), null);
  assert.equal(T.reference('XYZ', 600), null);
  const out = G.report(state(), 1, 300, 101.325, true, true);
  assert.equal(out.reference, null);
  assert.ok(out.prediction.outside);
  const m = T.standard('CH4');
  m.confirmed = false;
  const fit = T.fit(m);
  assert.equal(T.compare(m, fit, 750).actual, null);
});
test('逐物质留一与额外四个结构都报告增益和退步', () => {
  const a = T.evaluate();
  assert.equal(a.summary.points, 36);
  assert.equal(a.summary.wins, 29);
  assert.ok(a.summary.learned < a.summary.field);
  assert.equal(a.folds.find((f) => f.formula === 'N2').summary.wins, 0);
  for (const f of a.folds) {
    assert.equal(f.rows.length, 6);
    assert.ok(!f.trainedOn.includes(f.formula));
  }
  const b = T.evaluate([
    M.calculate(state('formaldehyde'), 1),
    M.calculate(state('exchange', 20), 2),
    M.calculate(state('exchange', 280), 2),
    M.calculate(state('dihydrogen'), 5),
  ]);
  assert.equal(b.summary.points, 24);
  assert.equal(b.summary.wins, 8);
  assert.ok(b.summary.learned > b.summary.field);
  assert.ok(b.folds.every((f) => f.trainingRows === 36 && f.rows.every((o) => o.outside)));
});
test('双缸同初态后产生不同温度、行程、功，独立按内能差核算做功', () => {
  const w = state(),
    m = M.calculate(w, 1),
    fit = T.fit(m);
  const sets = G.install(w, m, {}, fit);
  assert.equal(sets.length, 2);
  const [a, b] = G.readings(w);
  near(a.pressure, b.pressure);
  near(a.volume, b.volume);
  near(a.T, b.T);
  near(a.x, b.x);
  run(w, 20);
  const [u, v] = G.readings(w);
  near(u.seconds, 1);
  near(u.T, 576.436841, 0.00001);
  near(v.T, 580.945822, 0.00001);
  assert.ok(u.x < v.x && u.work < v.work);
  for (const o of [u, v]) {
    const gas = D.byId(w, o.cell).spectralGas;
    near(o.work, 0.02 * (Law.state(gas, 700).internal - Law.state(gas, o.T).internal), 1e-7);
    near(o.pressure, (0.02 * Law.R * o.T) / o.volume);
  }
});
test('频谱气样独立封存，清空后恢复普通气室，损坏物种、假标签和进水均拒绝', () => {
  const w = state(),
    model = M.calculate(w, 1),
    fit = T.fit(model);
  const [{ cell }, two] = G.install(w, model, {}, fit);
  const o = D.byId(w, cell),
    q = D.byId(w, two.cell);
  assert.ok(Law.valid(o, w.frame) && D.macro.valid(w));
  model.spectrum[0] = 0;
  assert.ok(o.spectralGas.spectrum[0] > 0);
  for (const patch of [
    { ids: [1, 1, 6] },
    { frame: w.frame + 1 },
    { formula: 'H2' },
    { trainedOn: ['H2O'] },
    { molar: 0 },
    { spectrum: [0, 1, 2] },
  ]) {
    assert.equal(Law.valid({ ...q, spectralGas: { ...q.spectralGas, ...patch } }, w.frame), false);
  }
  assert.equal(Law.valid({ ...q, water: 1 }, w.frame), false);
  D.emptyCell(w, o);
  assert.equal(o.spectralGas, undefined);
});
test('装缸失败不写半套器材，不能用含目标的模型填入', () => {
  const w = state(),
    m = M.calculate(w, 1),
    orig = structuredClone(w),
    fit = T.fit(m);
  for (const opt of [{ mass: 0 }, { amount: 0 }, { volume: 0.2 }, { T: 0 }, { outside: -1 }])
    assert.throws(() => G.install(w, m, opt));
  assert.throws(() => G.install(w, m, {}, { ...fit, trainedOn: ['H2O'] }));
  assert.deepEqual(w, orig);
});

test('二原子柔度等于 Morse 势解析曲率的倒数，连接与分子按串联传力', () => {
  const m = M.calculate(state('oxygen'), 1),
    g = F.make(m);
  const c = Q.channels.oo;
  near(g.spring, 2 * c.depth * c.alpha ** 2 * 16.02176634, 0.001);
  const p = F.predict(g);
  near(1 / p.unit, 1 / g.spring + 1 / g.joint);
  near(p.stiffness * p.elongation, p.force);
  near((p.modulus * 1e9) / p.density, p.sound ** 2, 1e-6);
  near(F.axial(m).shares[0], 1);
});
test('改变端点、排布比例和截面时，分子刚度与整体拉力按各自尺度变化', () => {
  const m = M.calculate(state(), 1);
  const a = F.make(m, '6/7'),
    b = F.make(m, '1/6');
  assert.ok(Math.abs(a.spring - b.spring) > 100);
  const x = F.predict(a),
    y = F.predict({ ...a, fill: a.fill / 2 }),
    z = F.predict({ ...a, section: a.section * 3 });
  near(x.density / 2, y.density);
  near(y.modulus, x.modulus / 2);
  near(x.sound, y.sound);
  near(x.modulus, z.modulus);
  near(x.stress, z.stress);
  near(x.force * 3, z.force);
  assert.ok(F.predict({ ...a, joint: 1 }).modulus < x.modulus);
  assert.throws(() => F.make(m, '77/4'));
  for (const bad of [{ strain: 2.1 }, { fill: 0 }, { gap: 0 }, { joint: -1 }, { bad: 1 }])
    assert.throws(() => F.make(m, null, bad));
});
test('全部预设分子用独立两端微扰和弛豫复算轴向模量，保留实时场景原样', () => {
  for (const k of Object.keys(L.starts)) {
    const w = state(k, k === 'exchange' ? 280 : 150),
      before = structuredClone(w);
    const m = M.calculate(w, k === 'exchange' ? 2 : w.bodies[0].id);
    const r = M.testFiber(w, m);
    assert.ok(Math.abs(r.errorPct) < 0.002, k + ' ' + r.errorPct);
    assert.ok(r.minus.stress < 0 && r.plus.stress > 0);
    near(
      r.contributions.reduce((s, x) => s + x, 0),
      1,
    );
    assert.deepEqual(w, before);
  }
});
test('夹具力来自外加势，夹持时可切换拉伸与压缩，结构断裂时卸载', () => {
  const w = state('nitrogen');
  Q.react(w);
  Q.configure(w, { drag: 0 });
  const g = M.mount(w, M.calculate(w, 1));
  symmetry(w);
  const first = F.read(w);
  assert.ok(first.stress > 0);
  run(w, 10);
  assert.notEqual(F.read(w).span, first.span);
  M.adjust(w, { strain: -1 });
  assert.ok(F.read(w).force < 0);
  assert.equal(w.events.at(-1).frame, w.frame);
  assert.equal(w.chem.gauge.frame, g.frame);
  w.bodies[1].x += 4;
  D.reconcileChem(w);
  assert.equal(w.chem.gauge, undefined);
  assert.ok(w.events.some((e) => e.type === 'fixture' && e.text.includes('解除')));
  assert.equal(Q.valid(w), true);
  assert.throws(() => M.adjust(w, { strain: 1 }));
});
test('删除夹持端、改力场或开关多体规则后不留下无效夹具', () => {
  for (const action of [
    (w) => D.remove(w, 6),
    (w) => Q.configure(w, { bend: 0.5 }),
    (w) => Q.react(w),
  ]) {
    const w = state();
    M.mount(w, M.calculate(w, 1));
    action(w);
    assert.equal(w.chem.gauge, undefined);
    assert.equal(Q.valid(w), true);
  }
  const locked = state(),
    m = M.calculate(locked, 1);
  locked.bodies[0].pin = true;
  assert.throws(() => M.mount(locked, m));
});
const advance = (t, n) => {
  for (let i = 0; i < n; i++) t.advance();
  return t;
};
test('时间轴保留装夹前后状态，修改第二次加载不污染前序试样', () => {
  const t = advance(new N.Tape(N.page('分子试样', L.scene())), 150);
  const m = M.calculate(t.now, 1);
  t.change('装夹', (w) => M.mount(w, m));
  advance(t, 20);
  t.change('压缩', (w) => M.adjust(w, { strain: -0.25 }));
  advance(t, 15);
  const packet = plain(N.packet(t)),
    r = new N.Tape(N.restore(packet));
  assert.equal(packet.frames[149].chemistry.fixture, undefined);
  assert.ok(packet.frames[150].chemistry.fixture.stress > 0);
  assert.equal(r.now.chem.gauge.strain, -0.25);
  assert.deepEqual(plain(r.now), plain(t.now));
  r.seek(162);
  assert.equal(r.now.chem.gauge.strain, 1);
  r.seek(149);
  assert.equal(r.now.chem.gauge, undefined);
  const damaged = structuredClone(packet);
  damaged.page.edits.at(-1).state.chem.gauge.span = 0;
  assert.throws(() => N.restore(damaged));
});
test('保存带自定义训练点的研究后，复原会重算预测与做功，防止目标泄漏', () => {
  const t = advance(new N.Tape(N.page('水的学习', L.scene())), 150);
  const sample = L.specimen(t.now, 1),
    model = M.calculate(t.now, 1),
    fit = T.fit(model, [{ formula: 'CH4', T: 700, cp: 63.1 }]);
  t.page.materialStudy = G.record(sample, model, fit, true, 700, 101.325);
  t.change('装缸', (w) => G.install(w, model, {}, fit));
  advance(t, 20);
  const bundle = plain(N.packet(t));
  const expected = bundle.materialStudy.prediction.learned.cp;
  bundle.materialStudy.prediction.learned.cp = 999;
  const tape = new N.Tape(N.restore(bundle));
  const r = G.results(tape.now, tape.page.materialStudy);
  near(r.prediction.learned.cp, expected);
  assert.equal(r.fit.measured.length, 1);
  assert.equal(r.cells.length, 2);
  assert.equal(r.source, T.url('H2O'));
  near(r.cells[1].T, G.readings(t.now)[1].T);
  tape.seek(149);
  tape.change('前序改动', () => {});
  assert.equal(tape.page.materialStudy, undefined);
  bundle.page.materialStudy.measured[0].formula = 'H2O';
  assert.throws(() => N.restore(bundle));
});
test('换键后另存 NH 保留多体参数与原子身份，载入空白页仍能推演热容', () => {
  const w = state('exchange', 280);
  const sample = L.specimen(w, 2);
  assert.deepEqual(sample.reaction, w.chem.reaction);
  const next = D.blank(),
    id = L.place(next, sample);
  assert.deepEqual(next.chem.reaction, w.chem.reaction);
  assert.equal(Q.valid(next), true);
  assert.equal(M.calculate(next, id).formula, 'NH');
  assert.throws(() => L.read({ ...sample, reaction: { ...sample.reaction, hopping: 4 } }));
});
test('world_structure 对照接口返回完整的电子、热容、双缸与试样数据', () => {
  const cfg = structuredClone(req),
    a = call('world_structure', cfg);
  assert.deepEqual(cfg, req);
  assert.equal(a.electrons.electrons, 8);
  assert.equal(a.thermal.fit.rows, 30);
  assert.equal(a.thermal.evaluation.length, 6);
  assert.equal(a.thermal.cells.length, 21);
  near(a.thermal.cells.at(-1)[1].T, 580.945822, 0.00001);
  assert.ok(Math.abs(a.fiber.errorPct) < 0.001);
  assert.equal(a.fiber.trace.length, 61);
  assert.equal(check(tools.find((t) => t.name === 'world_structure').outputSchema, plain(a)), '');
  const b = call('world_structure', impact);
  assert.equal(b.events.at(-1).frame, 206);
  assert.ok(b.frames.some((f) => f.competitions.length > 0));
  assert.equal(b.thermal, null);
  const changed = call('world_structure', {
    ...req,
    fiber: { observeSteps: 1 },
    thermal: { learn: true, measured: [{ formula: 'O2', T: 600, cp: 32 }] },
  });
  assert.equal(changed.thermal.evaluation.length, 0);
  assert.equal(changed.thermal.fit.measured.length, 1);
});
test('自设初态可用于纯电子快照，无中性原子时清楚返回空值', () => {
  const atom = { k: 'o', x: 0, y: 0, z: 1 };
  const a = call('world_structure', { atoms: [atom], steps: 0 });
  assert.equal(a.electrons.electrons, 6);
  const b = call('world_structure', { atoms: [{ ...atom, k: 'p' }], steps: 0 });
  assert.equal(b.electrons, null);
  const d = call('world_structure', {
    atoms: [atom, { ...atom, k: 'h', x: 0.95 }],
    reaction: {},
    steps: 22,
    thermal: {},
  });
  assert.equal(d.thermal.formula, 'HO');
  assert.equal(d.thermal.learned, null);
  assert.equal(d.thermal.reference, null);
});
test('结构接口拒绝非法初态、无效参数、标签污染及装置模式混用', () => {
  for (const patch of [
    { steps: -1 },
    { unknown: 1 },
    { steps: 600, every: 1 },
    { steps: 610 },
    { reaction: { hopping: -1 } },
    { offset: 4 },
    { atom: 9 },
    { atoms: [{ k: 'o', x: 0, y: 1, z: 3 }], preset: 'water' },
    { preset: 'water', speed: 0.3 },
    { preset: 'water', offset: 0.2 },
    { reaction: { alien: 2 } },
    { fiber: { pair: '1/1' } },
    { fiber: { fill: 0 } },
    { thermal: { learn: false, reveal: true } },
    { thermal: { install: 'pair' } },
    { thermal: { observeSteps: 2 } },
    { thermal: { learn: true, measured: [{ formula: 'H2O', T: 700, cp: 35 }] }, preset: 'water' },
    { thermal: { learn: true, measured: [{ formula: 'CH4', T: 750, cp: 33 }] } },
    { thermal: { mass: -2 } },
    { thermal: { measured: [{ formula: 'N2', T: 700, cp: 30 }] } },
    { thermal: { T: 0 } },
  ]) {
    assert.throws(() => call('world_structure', { steps: 150, ...patch }), JSON.stringify(patch));
  }
});

test('独立光谱只随揭示动作提供，热容训练数据和预测保持一致', () => {
  const w = state();
  const m = M.calculate(w, 1);
  const fit = T.fit(m);
  const saved = G.record(L.specimen(w, 1), m, fit, false, 700, 101.325);
  const before = G.results(w, saved);
  assert.equal(before.spectralCheck, null);
  assert.equal(before.reference, null);
  assert.equal(before.evaluation.length, 0);
  const shown = G.record(saved.sample, before.modes, before.fit, true, saved.T, saved.pressure);
  const after = G.results(w, shown);
  const restored = G.results(w, G.restore(plain(shown), w.frame));
  assert.deepEqual(restored.fit.beta, before.fit.beta);
  near(restored.prediction.learned.cp, before.prediction.learned.cp, 1e-9);
  near(restored.spectralCheck.harmonic.learned, after.spectralCheck.harmonic.learned, 1e-7);
  assert.deepEqual(after.fit, before.fit);
  assert.deepEqual(after.prediction, before.prediction);
  const check = after.spectralCheck;
  assert.deepEqual(
    check.rows.map((r) => r.fundamental),
    [1595, 3657, 3756],
  );
  assert.deepEqual(
    check.rows.map((r) => r.harmonic),
    [1649, 3832, 3943],
  );
  assert.ok(check.source.includes('7732185'));
  const v = check.rows.reduce((s, r) => s + Math.abs(r.harmonic - r.learned), 0) / 3;
  near(v, check.harmonic.learned);
  check.rows[0].harmonic = 0;
  assert.equal(T.spectralCheck(m, fit).rows[0].harmonic, 1649);
  assert.equal(T.spectralCheck({ ...m, confirmed: false }, fit), null);
  assert.equal(T.spectralCheck({ ...m, modes: m.modes.slice(1) }, fit), null);
  assert.throws(() => T.spectralCheck(m, { ...fit, heldOut: 'O2' }));
});
test('简并按振动自由度展开，缺失的谐振列保留空值，热容和光谱可以得出相反结果', () => {
  const methane = T.standard('CH4');
  const v = T.spectralCheck(methane, T.fit(methane));
  assert.deepEqual(
    v.rows.map((r) => r.fundamental),
    [1306, 1306, 1306, 1534, 1534, 2917, 3019, 3019, 3019],
  );
  assert.equal(v.harmonic, null);
  assert.ok(v.rows.every((r) => r.harmonic === null));
  const h2 = G.report(state('dihydrogen'), 5);
  assert.equal(h2.summary.wins, 6);
  assert.ok(h2.spectralCheck.harmonic.learned > h2.spectralCheck.harmonic.field);
  assert.equal(h2.spectralCheck.rows[0].harmonic, 4401);
});
test('接口保留揭示开关和光谱数据边界', () => {
  const a = call('world_structure', { preset: 'water', steps: 150, thermal: { learn: true } });
  assert.equal(a.thermal.spectralCheck, null);
  assert.equal(a.thermal.reference, null);
  const b = call('world_structure', {
    preset: 'water',
    steps: 150,
    thermal: { learn: true, reveal: true },
  });
  assert.deepEqual(a.thermal.learned, b.thermal.learned);
  assert.equal(b.thermal.spectralCheck.rows.length, 3);
  assert.ok(b.thermal.spectralCheck.harmonic.learned < b.thermal.spectralCheck.harmonic.field);
  const c = call('world_structure', {
    preset: 'methane',
    steps: 180,
    thermal: { learn: true, reveal: true },
  });
  assert.equal(c.thermal.spectralCheck.harmonic, null);
});

test('同页的分子曲线保留飞秒，气室、活塞负载和关联仪表从各自装缸时刻计时', () => {
  const w = state();
  const m = M.calculate(w, 1);
  const [p] = G.install(w, m);
  run(w, 20);
  const two = D.observationClock(w, D.byId(w, 1));
  assert.equal(two.label(w.frame), '17.0 fs');
  assert.equal(two.origin, 0);
  for (const target of [D.byId(w, p.cell), D.byId(w, p.load), { k: 'meter', subject: p.cell }]) {
    const clock = D.observationClock(w, target);
    assert.equal(clock.origin, 150);
    assert.equal(clock.label(150), '0.00 s');
    assert.equal(clock.label(170), '1.00 s');
    assert.equal(clock.relative, true);
  }
  assert.equal(D.eventTime(w, 'spectrum', 150), '7.50 s');
  assert.equal(D.eventTime(w, 'bond', 150), '15.0 fs');
});
test('导出选中原子的电子快照和文字结论，读档重新计算，不采信导出的数值', () => {
  const p = N.page('氢的换伴', L.scene('exchange'));
  p.selected = 2;
  const t = new N.Tape(p);
  advance(t, 280);
  const data = plain(N.packet(t));
  assert.equal(data.electrons.frame, 280);
  assert.equal(data.electrons.selected, 2);
  near(data.electrons.system.net, 0);
  assert.ok(data.summary.rows.some((s) => s.includes('价轨道')));
  const gap = data.electrons.system.gap;
  data.electrons.system.gap = 1e6;
  const copy = new N.Tape(N.restore(data));
  near(N.packet(copy).electrons.system.gap, gap);
});

test('双缸差值以学习组减原始组，装入单缸、重排和选择对象后保持对应', () => {
  const w = state(),
    m = M.calculate(w, 1),
    fit = T.fit(m);
  const before = structuredClone(w);
  const [left, right] = G.install(w, m, {}, fit);
  const compare = G.comparisonPair(w, left.cell);
  assert.equal(compare.field, left.cell);
  assert.equal(compare.learned, right.cell);
  assert.equal(G.difference(before, compare), null);
  for (const k of ['seconds', 'deltaK', 'deltaMm', 'deltaJ', 'deltaKPa'])
    near(G.difference(w, compare)[k], 0);
  run(w, 20);
  const a = G.difference(w, compare);
  near(a.deltaMm, 3.9034, 0.001);
  near(a.deltaK, 4.509, 0.0001);
  near(a.deltaJ, 0.542412, 1e-6);
  near(a.deltaKPa, 0.426159, 1e-6);
  near(a.seconds, 1);
  const cur = M.calculate(w, 1);
  G.install(w, cur);
  w.pistons.reverse();
  assert.equal(G.comparisonPair(w).field, left.cell);
  assert.deepEqual(G.difference(w, G.comparisonPair(w)), a);
  const [other] = G.install(w, cur, { mass: 50 }, T.fit(cur));
  assert.equal(G.comparisonPair(w).field, other.cell);
  assert.equal(G.comparisonPair(w, right.load).field, left.cell);
  assert.equal(G.comparisonPair(w, other.load).field, other.cell);
  D.emptyCell(w, D.byId(w, left.cell));
  assert.equal(G.difference(w, compare), null);
  assert.equal(G.comparisonPair(w, right.load).field, other.cell);
});

test('双缸反序复制保留相互引用，复制单缸不会冒认原实验，旧存档仍可配对', () => {
  const E = require('../src/live-scene-edit.js');
  const w = state();
  const m = M.calculate(w, 1);
  const [a, b] = G.install(w, m, {}, T.fit(m));
  const original = G.comparisonPair(w);
  const old = structuredClone(w);
  for (const cell of [a.cell, b.cell]) delete D.byId(old, cell).spectralGas.peer;
  assert.deepEqual(G.comparisonPair(old), original);
  run(w, 20);
  const table = E.duplicate(w, [b.cell, a.cell, a.load, b.load], { x: 0, y: 12, z: 0 });
  const copy = G.comparisonPair(w, table.get(b.load));
  assert.equal(copy.learned, table.get(b.cell));
  assert.equal(copy.field, table.get(a.cell));
  assert.equal(copy.from, 170);
  assert.equal(D.byId(w, copy.learned).spectralGas.frame, 150);
  assert.equal(G.difference(w, copy).seconds, 0);
  assert.equal(G.difference(w, original).seconds, 1);
  assert.equal(G.readings(w).find((r) => r.cell === copy.learned).seconds, 0);
  assert.equal(D.observationClock(w, D.byId(w, table.get(a.load))).label(w.frame), '0.00 s');
  run(w, 1);
  near(G.difference(w, copy).seconds, 0.05);
  const single = E.duplicate(w, [b.cell, b.load], { x: 0, y: 18, z: 0 });
  assert.equal(D.byId(w, single.get(b.cell)).spectralGas.peer, 0);
  assert.equal(G.comparisonPair(w, single.get(b.load)).targeted, false);
  const cell = D.byId(w, copy.field);
  for (const peer of [cell.id, -3, 1.5, '10']) {
    assert.equal(
      Law.valid({ ...cell, spectralGas: { ...cell.spectralGas, peer } }, w.frame),
      false,
    );
  }
  cell.spectralGas.peer = b.cell;
  assert.equal(G.difference(w, copy), null);
  assert.equal(G.comparisonPair(w).field, a.cell);
});

test('导出双缸曲线只读取装缸到当前游标的历史，读档、回退和改动互相隔离', () => {
  const t = advance(new N.Tape(N.page('双缸', L.scene('water'))), 150);
  const m = M.calculate(t.now, 1),
    fit = T.fit(m);
  t.change('同帧装缸', (w) => G.install(w, m, {}, fit));
  advance(t, 20);
  const snapshot = G.pairedTrace(t, 1);
  assert.equal(snapshot.rows.length, 21);
  assert.equal(snapshot.rows[0].frame, 150);
  assert.equal(snapshot.rows.at(-1).frame, 170);
  near(snapshot.rows.at(-1).deltaK, 4.509, 0.0001);
  const r = new N.Tape(N.restore(plain(N.packet(t))));
  assert.deepEqual(G.pairedTrace(r, 1), snapshot);
  r.seek(155);
  assert.deepEqual(G.pairedTrace(r, 1).rows, snapshot.rows.slice(0, 6));
  r.seek(149);
  assert.equal(G.pairedTrace(r, 1), null);
  assert.equal(snapshot.rows.length, 21);
});
