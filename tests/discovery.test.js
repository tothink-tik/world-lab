'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const D = require('../src/live-dynamics'),
  C = require('../src/live-controls'),
  N = require('../src/live-notebook');
const A = require('../src/live-discovery'),
  L = require('../src/learning');
const near = (a, b, t = 1e-9) => assert.ok(Math.abs(a - b) < t, a + ' ≠ ' + b);
const copy = (value) => JSON.parse(JSON.stringify(value));
function sample() {
  const w = D.blank();
  D.macro.enable(w);
  Object.assign(w.macro, { gravity: 8.12, gx: 0.72, gy: -1.2 });
  D.add(w, 'ball', { massKg: 4.3, rest: 0.67, fx: 1, fz: 4 });
  D.add(w, 'plane', { z: 0, ry: 0, rest: 0.53 });
  const c = D.add(w, 'cell', { amount: 33.45, water: 1.52 });
  D.fill(w, c, D.add(w, 'm'));
  return w;
}
test('现场性质检查跟随气室温度，清空后不保留分子来源', () => {
  const w = sample(),
    c = w.bodies[2],
    M = require('../src/live-models');
  c.temperature = 410;
  c.water = 0;
  c.volume = 3.6;
  c.target = 5.7;
  near(M.scene(w, 'o:3', 'P07').value, D.gas(c).pressure);
  near(
    M.scene(w, 'o:3', 'P08').value,
    (c.amount * 0.001 * D.gasConstants.R * c.temperature) / c.target,
  );
  assert.match(M.scene(w, 'o:3', 'P07').why, /410 K/);
  assert.throws(() => M.scene(w, 'o:3', 'C04'), /298.15/);
  D.emptyCell(w, c);
  assert.equal(c.origin, null);
  assert.equal(c.sample, undefined);
  assert.equal(D.gas(c).total, 0);
});
function trial(w, kind, x) {
  const r = A.run(w, { kind }),
    { z, probe } = A.createProbe(w, r, x ?? r.hold[0]);
  const page = N.page('仪表判定', z);
  page.probe = probe;
  page.edits[0].action = '冻结预测';
  return new N.Tape(N.validate(page));
}
test('质量、三轴重力由隔离施力试验恢复，未知测量不修改原来场景', () => {
  const w = sample(),
    before = structuredClone(w);
  const r = A.run(w, { kind: 'flight', range: [-9.8, 13.17], holdout: [-7, 0, 2], query: 5 });
  assert.deepEqual(w, before);
  assert.equal(r.fit.kind, 'linear');
  assert.ok(r.training.every((p) => !r.hold.includes(p.x)));
  for (const [k, v] of Object.entries({ massKg: 4.3, gx: 0.72, gy: -1.2, gravity: 8.12 }))
    near(r.parameters[k], v);
  near(r.query.predicted, -8.12 + 5 / 4.3);
  assert.ok(!r.query.outside && A.query(r, 16).outside);
  near(r.metrics.mae, 0);
  assert.deepEqual(
    r.trace.map((p) => p.step),
    ['plan', 'sample', 'fit', 'freeze', 'test', 'report'],
  );
  assert.deepEqual(
    r.trace[3].predictions,
    r.validation.map(({ x, predicted }) => ({ x, predicted })),
  );
  assert.match(A.report(r), /现实精度待独立实测/);
});
test('正碰反推两接触面的组合恢复系数，弹簧静态拉力可反推刚度和原长', () => {
  const w = sample();
  const a = A.run(w, { kind: 'impact' });
  near(a.parameters.restitution, 0.53);
  w.bodies[0].rest = 0.26;
  const b = A.run(w, { kind: 'impact' });
  near(b.parameters.restitution, 0.26);
  const s = C.interactionScene('spring');
  D.macro.coupling.connect(s, 1, 2, { length: 1.84, stiffness: 64.3, damping: 2 });
  const r = A.run(s, { kind: 'spring' });
  near(r.parameters.stiffness, 64.3);
  near(r.parameters.length, 1.84);
  assert.deepEqual(Object.keys(r.parameters), ['stiffness', 'length']);
  near(A.query(r, 1.42).predicted, (1.42 - 1.84) * 64.3);
});
test('气体两轮主动选点保留非整数体积与溶解修正，检验点和原世界相互隔离', () => {
  const w = sample(),
    c = w.bodies[2],
    a = A.run(w, { kind: 'gas', workflow: A.templates.refine });
  assert.equal(a.training.length, 14);
  assert.ok(new Set(a.training.map((p) => p.x)).size === 14);
  assert.ok(a.training.some((p) => p.spread != null));
  near(a.parameters.amount, c.amount);
  near(a.parameters.equivalentVolume, (c.water * D.gasConstants.R * 298.15 * 0.00078) / 100);
  assert.equal(a.fit.kind, 'reciprocal');
  near(a.metrics.mae, 0);
  c.water = 0;
  c.temperature = 365.4;
  const b = A.run(w, { kind: 'gas', range: [0.6, 12.385] });
  near(b.parameters.amount, c.amount);
  assert.throws(() => A.run(w, { kind: 'gas', previous: a }), /温度或水量/);
  D.emptyCell(w, c);
  assert.ok(!c.sample && !c.feed);
  assert.throws(() => A.run(w, { kind: 'gas' }), /取样/);
});
test('改变留出答案及独立对照值不会影响选点、模型或冻结预测', () => {
  const w = D.blank(),
    data = Array.from({ length: 16 }, (_, x) => ({ x, y: 2 * x * x + 1 }));
  const config = {
    kind: 'table',
    title: '试样热响应',
    unitY: 'Q',
    data,
    holdout: [5, 11],
    query: 3.7,
  };
  const a = A.run(w, { ...config, reference: [{ x: 3.7, y: 28.38 }], referenceSource: '独立观测' });
  data[5].y += 778;
  data[11].y -= 42;
  const b = A.run(w, { ...config, reference: '3.7，-800' });
  assert.deepEqual(a.training, b.training);
  assert.deepEqual(a.fit, b.fit);
  assert.deepEqual(a.query, b.query);
  assert.deepEqual(
    a.trace.find((s) => s.step === 'freeze'),
    b.trace.find((s) => s.step === 'freeze'),
  );
  near(a.metrics.mae, 0);
  near(b.metrics.mae, 410);
  near(a.referenceMetrics.mae, 0);
  near(b.referenceMetrics.mae, 828.38);
  assert.ok(A.report(a).includes('独立观测'));
  assert.equal(A.restore(copy(a)).referenceMetrics.n, 1);
  assert.match(A.csv(a), /reference,3.7,/);
});
test('NIST-JANAF H-050 的三组未见温度可独立复算，追加采样降低该组误差', () => {
  const w = D.blank(),
    a = A.run(w, { kind: 'thermal' });
  const b = A.run(w, { kind: 'thermal', workflow: A.templates.refine });
  assert.deepEqual(a.hold, [450, 800, 1300]);
  assert.equal(b.training.length, 14);
  near(a.metrics.mae, 0.21655916559);
  near(b.metrics.mae, 0.01633333333);
  assert.ok(b.metrics.mae < a.metrics.mae);
  const fake = copy(b);
  fake.data[0].y = 1234;
  assert.deepEqual(A.restore(fake).data, b.data);
  assert.throws(() => A.createProbe(w, a, 450));
});
test('历史训练可继续采样，每轮都剔除新留出点，不带入上一轮的核对结果', () => {
  const w = sample(),
    a = A.run(w, { kind: 'flight' }),
    holdout = [a.training[2].x];
  const b = A.run(w, { kind: 'flight', previous: a, holdout, n: 4 });
  assert.equal(b.reused, 6);
  assert.equal(b.training.length, 10);
  assert.ok(!b.training.some((p) => p.x === holdout[0]));
  assert.deepEqual(
    b.training.slice(0, 6).map((p) => p.x),
    a.training.filter((p) => !holdout.includes(p.x)).map((p) => p.x),
  );
  near(A.restore(copy(b)).parameters.massKg, 4.3);
  assert.throws(() => A.run(w, { kind: 'impact', previous: b }), /历史/);
});
test('工作流允许只规划、分批训练、独立检验和空白编辑，拒绝越序或检验后泄漏', () => {
  const w = sample(),
    run = (workflow) => A.run(w, { kind: 'flight', workflow });
  assert.throws(() => run([]), /工作流为空/);
  for (const flow of [
    ['sample'],
    ['plan', 'test'],
    ['plan', 'fit'],
    [...A.templates.standard, 'fit'],
    ['plan', 'sample', 'fit', 'test', 'sample'],
    ['plan', 'sample', 'fit', 'test', 'fit'],
    ['plan', 'sample', 'fit', 'sample', 'test'],
    ['plan', 'plan'],
    ['plan', '__proto__'],
  ])
    assert.throws(() => run(flow));
  const partial = run(['plan', 'sample', 'fit', 'sample']);
  assert.ok(!partial.fit && partial.training.length === 14);
  assert.equal(A.restore(copy(partial)).fit, undefined);
  for (const flow of [
    ['plan'],
    ['plan', 'report'],
    ['plan', 'sample'],
    ['plan', 'sample', 'fit'],
    A.templates.refine,
  ]) {
    const r = run(flow);
    const restored = A.restore(copy(r));
    assert.deepEqual(restored.workflow, flow);
    assert.deepEqual(restored.trace, r.trace);
    assert.deepEqual(restored.notes, r.notes);
  }
});
test('冻结后改重力会留下 6.61 m/s² 的偏差，报告、CSV 和学习存档可复验', () => {
  const w = sample(),
    r = A.run(w, { kind: 'flight', query: 1.5 });
  w.macro.gravity = 1.51;
  r.recheck = A.recheck(w, r);
  near(r.recheck.metrics.mae, 6.61);
  assert.match(A.report(r), /冻结模型复验/);
  assert.equal(A.csv(r).split('recheck,').length, 4);
  const dirty = copy(r);
  dirty.recheck.metrics.mae = 0;
  dirty.recheck.validation[0].predicted = 99;
  dirty.fit.model.a = -99;
  dirty.parameters.gravity = 200;
  dirty.query.predicted = 90;
  dirty.trace[3].predictions = [];
  dirty.notes = ['假报告'];
  const clean = A.restore(dirty);
  near(clean.parameters.gravity, 8.12);
  near(clean.query.predicted, r.query.predicted);
  near(clean.recheck.metrics.mae, 6.61);
  near(clean.recheck.validation[0].predicted, r.recheck.validation[0].predicted);
  assert.deepEqual(clean.trace, r.trace);
  assert.ok(!clean.notes.includes('假报告'));
});
test('拒绝混入留出输入、缺少观测、量纲字段异常和伪造工作流', () => {
  const good = A.run(sample(), { kind: 'flight', reference: '1, 0' });
  for (const corrupt of [
    (p) => (p.training[0].x = p.hold[0]),
    (p) => (p.training[0].ax = null),
    (p) => p.validation.pop(),
    (p) => (p.validation[0].y = NaN),
    (p) => (p.reference[0].x = null),
    (p) => (p.def.range = [-1, -2]),
    (p) => (p.workflow = ['plan', 'test']),
    (p) => (p.frame = -1),
    (p) => (p.mode = 'bad'),
    (p) => (p.hold[0] = p.hold[1]),
  ]) {
    const r = copy(good);
    corrupt(r);
    assert.throws(() => A.restore(r));
  }
  assert.throws(() => A.readTable('x,y\n2,4'));
  assert.throws(() => A.readTable('1 3\n1 4'));
  assert.throws(() => A.run(sample(), { kind: 'flight', holdout: [2, 2] }));
  assert.throws(() => A.run(sample(), { kind: 'table', data: '0 0\n1 2\n2 4' }));
  assert.throws(() =>
    L.train([
      { x: 1, y: 3 },
      { x: 2, y: 4 },
    ]),
  );
});
test('学习得到的自由轨迹逐时核对实际位置，接触会产生可见偏差', () => {
  const w = sample(),
    r = A.run(w, { kind: 'flight' }),
    trajectory = A.trajectory(w, 1, r, 26);
  assert.equal(trajectory.states.length, 27);
  for (let i = 0; i < 5; i++) D.step(w);
  near(N.compare(w, trajectory).mae, 0);
  for (let i = 5; i < 26; i++) D.step(w);
  assert.ok(N.compare(w, trajectory).mae > 1);
  D.step(w);
  assert.equal(N.compare(w, trajectory), null);
  assert.throws(() => A.trajectory(w, 1, r, 401));
  assert.throws(() => A.trajectory(w, 2, r));
});
for (const kind of ['flight', 'impact', 'gas', 'spring'])
  test('可见验算试样 ' + kind + ' 的答案只能在仪表到时后出现，回溯和 JSON 重开会复算', () => {
    const t = trial(kind === 'spring' ? C.interactionScene(kind) : sample(), kind);
    const { readAt } = A.protocols[kind];
    assert.equal(t.now.frame, 0);
    assert.equal(t.now.bodies.at(-1).samples, 0);
    for (let i = 0; i < readAt; i++) {
      assert.equal(N.verification(t).status, 'pending');
      t.advance();
    }
    const checked = N.verification(t);
    assert.equal(checked.status, 'measured');
    assert.equal(checked.edited, false);
    near(checked.residual, 0, 2e-8);
    assert.match(N.summarize(t).rows.join(' '), /预测减去仪表/);
    const packet = copy(N.packet(t));
    packet.verification.actual = 123456;
    const reopened = new N.Tape(N.restore(packet));
    near(N.verification(reopened).actual, checked.actual);
    t.seek(0);
    assert.equal(N.verification(t).status, 'pending');
  });
test('试样上主动干预会改变误差且明确标注，拆除传感器不会伪造零误差', () => {
  const t = trial(sample(), 'flight', 0);
  t.change('改重力', (w) => (w.macro.gravity = 4.12));
  for (let i = 0; i < 4; i++) t.advance();
  assert.ok(N.verification(t).edited);
  near(N.verification(t).residual, -4);
  const other = trial(sample(), 'gas', 1.1);
  other.change('拆表', (w) => D.remove(w, other.page.probe.meter));
  other.advance();
  const v = N.verification(other);
  assert.equal(v.status, 'missing');
  assert.equal(v.actual, undefined);
});
