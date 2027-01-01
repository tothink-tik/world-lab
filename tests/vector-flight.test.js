'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const D = require('../src/live-dynamics'),
  V = require('../src/live-vector-flight'),
  Audit = require('../src/live-physics-audit');
const A = require('../src/live-protocol'),
  B = require('../src/live-builder'),
  IO = require('../src/live-protocol-io'),
  P = require('../src/live-protocol-plan');
const E = A.experience,
  charge = A.pairs[14][2],
  moon = A.pairs[15][2],
  extend = A.pairs[16][2];
const run = (q, b, policy = {}) => B.complete(A.run(q, policy, null, b));
function train(i) {
  const b = E.empty();
  assert.ok(run(A.pairs[i][1], b).verified);
  return b;
}
const near = (a, b, tol = 1e-8) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < tol, a + ' vs ' + b);
for (const kind of ['e', 'p'])
  test('孤立匀强磁场解析漂移，反向旋转和长时相位 · ' + kind, () => {
    const w = D.blank(),
      o = D.add(w, kind, { vx: 0.32, vy: 0, vz: 0.023 });
    w.rules.magZ = -96000;
    const omega = (D.charge(o) * w.rules.magZ * 1e-5) / D.mass(o),
      t = 1200 * D.DT,
      x = o.x,
      y = o.y,
      z = o.z;
    for (let j = 0; j < 1200; j++) D.step(w);
    near(o.x, x + (0.32 * Math.sin(omega * t)) / omega, 1e-10);
    near(o.y, y + (0.32 * (Math.cos(omega * t) - 1)) / omega, 1e-10);
    near(o.z, z + 0.023 * t, 1e-10);
    near(o.vx, 0.32 * Math.cos(omega * t), 2e-12);
    near(o.vy, -0.32 * Math.sin(omega * t), 2e-12);
    near(o.vz, 0.023, 1e-13);
  });
test('极弱磁场连续趋于匀加速，存在边界时仍由碰撞求解器接管', () => {
  const w = D.blank(),
    a = D.add(w, 'p', { vx: 0.13, vy: 0.07, vz: -0.02 });
  w.rules.field = 0.3;
  const copy = structuredClone(w);
  w.rules.magX = 1e-10;
  for (let j = 0; j < 80; j++) {
    D.step(w);
    D.step(copy);
  }
  for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz']) near(a[k], copy.bodies[0][k], 1e-10);
  const z = D.blank(),
    o = D.add(z, 'p', { z: 0.035, vz: -0.9 });
  D.add(z, 'plane', { z: 0, ry: 0, solid: 'bounce', rest: 1 });
  z.rules.magZ = 42000;
  D.step(z);
  assert.ok(o.vz > 0);
});
test('倾斜场、重力与电场的冲量和能量由逐步实算核对，故意改动速度可检出', () => {
  const w = D.blank(),
    o = D.add(w, 'e', { vx: 0.13, vy: -0.31, vz: 0.26 });
  Object.assign(w.rules, {
    field: 0.04,
    fieldZ: -0.013,
    magX: 30000,
    magY: -18000,
    magZ: 87500,
    gravity: 0.002,
  });
  const audit = Audit.observer({ flight: {} }, w, 1);
  for (let i = 0; i < 250; i++) {
    D.step(w);
    audit.step(w);
  }
  const r = audit.finish();
  assert.ok(r.passed && r.checks.every((c) => c.absolute < 1e-10));
  D.step(w);
  o.vy += 0.02;
  audit.step(w);
  assert.equal(audit.finish().passed, false);
});
test('对三维场和坐标分量应用相同旋转，旋转矩阵不改变速度模或平行分量', () => {
  const o = [0.28, -0.15, 0.35],
    h = 0.02,
    v = [0.14, 0.43, -0.21];
  const r = V.rotation(o, h)(v),
    dot = (x) => x.reduce((t, f, i) => t + f * o[i], 0);
  near(Math.hypot(...r), Math.hypot(...v), 1e-14);
  near(dot(r), dot(v), 1e-14);
  const restore = V.rotation(o, -h)(r);
  restore.forEach((x, i) => near(x, v[i], 1e-14));
  assert.equal(
    V.solve(
      [
        [1, 2],
        [2, 4],
      ],
      [2, 3],
    ),
    null,
  );
  assert.equal(
    V.solve(
      [
        [0, 1],
        [0, 2],
      ],
      [1, 4],
    ),
    null,
  );
});
test('用户自定斜场、脉冲和时刻，重质子标定到电子，能反向迁移回单轴', () => {
  const problem =
    '请设计三维实验，一个电子初速度(0.01,0,0) Å/fs，磁场(32000,-52000,81000) T，13.3 fs后到达(-0.43,0.24,1.06) Å，最后5 fs关断电场。允许安装三角电偏转器，场强上限0.5 V/Å。' +
    '位置容差0.00001 Å。';
  const source = A.suggest(problem);
  assert.match(source.question, /质子/);
  const book = E.empty(),
    r = B.complete(A.paired(source.question, problem, {}, null, book));
  assert.ok(r.verified && r.training.source.verified && r.comparison.assisted);
  assert.ok(r.comparison.warm.trials < r.comparison.cold.trials);
  const signals = IO.transfers(r);
  assert.equal(signals.length, 3);
  assert.deepEqual(
    signals.map((v) => v.key),
    ['posx', 'posy', 'posz'],
  );
  assert.ok(
    signals.every(
      (v) =>
        v.tolerance === 0.00001 && v.verified && v.trace.length === 51 && Math.abs(v.error) < 1e-6,
    ),
  );
  assert.deepEqual(r.design.flight.slots, [28, 28, 27]);
  assert.ok(IO.physicalChecks(r).every((v) => v.passed));
  const learn = { format: E.format, groups: book.groups.filter((g) => g.flight) };
  const copied = E.read(E.encode(learn));
  assert.ok(copied.groups[0].flight.omega.every((x) => x !== 0));
  const next = run(A.pairs[1][2], copied);
  assert.ok(
    next.verified &&
      next.learning.transfers[0].sources.some((s) => s.source.includes('多轴响应分解')),
  );
  assert.ok(IO.sourceCount(next.learning.transfers[0]) <= E.count(learn));
});
test('月球重力下到达三维终点，授权后才尝试六种排列，不变更质量、时间和上限', () => {
  const problem = moon + '终点容差0.1 mm。';
  const b = train(2),
    r = run(problem, structuredClone(b));
  assert.ok(r.verified && r.replan.verified);
  const a = r.replan,
    s = IO.schedules(r),
    f = r.design.flight;
  assert.equal(a.from, 1);
  assert.equal(a.failed, 4);
  assert.equal(a.spent, 2);
  assert.equal(a.remaining, 18);
  assert.equal(s.length, 6);
  assert.equal(s.filter((x) => x.label === '复算通过').length, 1);
  assert.equal(a.schedule.current.order, 'XYZ');
  assert.equal(a.schedule.best.order, 'ZXY');
  assert.ok(a.schedule.current.peak > 1 && a.schedule.best.peak < 1);
  assert.equal(f.limit, 12);
  assert.equal(f.order, 'ZXY');
  const c = IO.transfers(r);
  assert.equal(c.length, 6);
  assert.ok(c.slice(0, 3).some((v) => v.margin !== 0 && v.constrained));
  assert.ok(c.slice(-3).every((v) => v.verified && v.tolerance === 0.0001));
  const controls = c.at(-1).controls;
  assert.deepEqual(
    controls.map((a) => a.axis),
    ['z', 'x', 'y'],
  );
  [5.44, 5.12, -16 / 3].forEach((x, i) => near(controls[i].input, x, 1e-6));
  assert.equal(r.stages.at(-1).terminal.frame, 80);
  assert.match(IO.csv(r), /候选时序估计/);
  assert.match(IO.report(r), /驱动时序比较/);
  const limited = run(moon, structuredClone(b), { branchBudget: 2 });
  assert.ok(!limited.verified && !limited.replan && IO.attempts(limited) <= 2);
  const denied = run(moon.replace('允许调整', '不允许调整'), b, { branchBudget: 6 });
  assert.ok(!denied.verified && !denied.replan);
  assert.equal(denied.design.flight.order, 'XYZ');
  assert.throws(() => IO.scene(denied));
});
test('历史响应整体偏大仍可从测量分解驱动、回到第一段校正并保留原始预测', () => {
  const b = train(2);
  for (const g of b.groups) for (const row of g.data) row[g.n] *= 1.25;
  const r = run(moon, b),
    v = r.learning.transfers[0];
  assert.ok(r.verified && r.replan.verified && v.mismatch && v.first && v.correction.accepted);
  assert.equal(v.correction.phase, 'calibrate');
  assert.equal(v.correction.retried, 1);
  assert.ok(Math.abs(v.error) > 0.5);
  near(v.final, 4);
  assert.equal(v.actual.at(-1), v.observed);
  assert.equal(v.trace.at(-1), v.forecast);
  assert.equal(v.finalTrace.at(-1), v.final);
  assert.notDeepEqual(v.actual, v.finalTrace);
  assert.ok(IO.attempts(r) <= 20 && IO.physicalChecks(r).length === 8);
});
test('只允许脉冲展宽时，不能改变驱动顺序，复算后保留三段原始时隙', () => {
  const r = run(extend, train(2)),
    d = A.plan(extend),
    s = r.replan.schedule;
  assert.ok(r.verified);
  assert.equal(s.variants.length, 2);
  assert.equal(s.current.width, 6);
  assert.equal(s.best.width, 20);
  assert.equal(s.current.order, s.best.order);
  assert.deepEqual(d.design.flight.slots, r.design.flight.slots);
  assert.throws(() => P.reorder(d, { order: 'YZX', width: 20 }));
  assert.throws(() => P.reorder(d, { order: 'XYZ', width: 21 }));
  assert.throws(() => P.reorder(d, { order: 'XYZ', width: 5 }));
});
test('拒绝不明确或矛盾的限制、错量纲、修改权限和混合多物体装置', () => {
  for (const invalid of [
    moon.replace('XYZ', 'XXX'),
    moon.replace('12 N', '12 V/Å'),
    moon.replace('2 kg', '2 s'),
    moon.replace('允许安装', '禁止安装'),
    moon + '另加地面碰撞。',
    moon + '位置容差 3 kg。',
    charge.replace('45000', '150000'),
    charge + '末速率2 Å/fs。',
    charge.replace('初速度(0.01,0,0)', '初速度0.01'),
    extend.replace('0.3秒', '2秒'),
  ]) {
    assert.throws(() => A.plan(invalid), invalid);
  }
  assert.throws(() => A.plan(charge, { hardware: false }));
});
test('斜场交叉响应在限幅后由其他轴补偿，优于各自截断', () => {
  const m = [
    [1, 1, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const box = [
    [-1, 1],
    [-1, 1],
    [-1, 1],
  ];
  const r = V.bounded(m, [2, 0, 0.4], box, [1, 1, 1]);
  assert.deepEqual(r.ideal, [2, 0, 0.4]);
  assert.ok(r.cost < r.clipped);
  near(r.effect[0], 1);
  near(r.effect[1], 0.5);
  near(r.effect[2], 0.4);
  const tighter = V.bounded(m, [2, 0, 0.4], box, [0.5, 1, 1]);
  near(tighter.effect[1], 0.8);
});
test('历史中非法磁场、重复观测轴、伪造描述或跨单位驱动均被拒绝', () => {
  const b = E.empty();
  run(charge, b);
  const id = b.groups.findIndex((g) => g.flight);
  assert.ok(id >= 0);
  for (const bad of [
    (p) => (p.omega[1] = 1e9),
    (p) => (p.keys[1] = p.keys[2]),
    (p) => (p.extra = true),
    (p) => (p.parts[0].tick = 0.05),
    (p) => (p.parts[0].mass = 0),
  ]) {
    const copy = structuredClone(b);
    bad(copy.groups[id].flight);
    assert.throws(() => E.read(JSON.stringify(copy)));
  }
});
