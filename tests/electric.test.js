'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js'),
  L = require('../src/live-chemistry-lab.js');
const I = require('../src/live-isotope.js'),
  E = require('../src/live-electric.js');
const N = require('../src/live-notebook.js');
const { call } = require('../design/interfaces.cjs');
const request = require('../examples/World-Lab-v0.25-request.json');
const near = (x, y, tol = 1e-7) =>
  assert.ok(Number.isFinite(x) && Math.abs(x - y) < tol, x + ' != ' + y);
const clone = (x) => JSON.parse(JSON.stringify(x));
function study(name = 'amino', config = {}, options = {}) {
  const w = L.scene(name);
  for (let i = 0; i < 150; i++) D.step(w);
  const raw = L.specimen(w, 1);
  return I.prepare(
    raw,
    { target: raw.atoms.map((a) => D.chemistry.Nu.light(a.k)), mode: 0, ...options },
    { ...request.calibration, ...config },
  );
}
test('弱场三轴响应满足平移不变、旋转协变和电中性', () => {
  const s = study('water'),
    m = s.arms[1].model;
  const p = E.geometry(m);
  const turn = ([x, y, z]) => [z, x, y];
  const points = m.ids.flatMap((_, i) =>
    turn(m.minimum.x.slice(i * 3, i * 3 + 3)).map((x, j) => x + [1, 2, -3][j]),
  );
  const q = E.geometry(m, points);
  const a = E.measure(p),
    b = E.measure(q);
  assert.ok(a.stable && b.stable);
  near(a.alpha, b.alpha);
  near(
    a.alpha,
    a.tensor.reduce((s, r, i) => s + r[i] / 3, 0),
  );
  const field = [0.003, -0.001, 0.002];
  const x = E.response(p, field),
    y = E.response(q, turn(field));
  near(x.net, 0, 1e-9);
  near(y.net, 0, 1e-9);
  near(
    x.charges.reduce((v, d) => v + d.delta, 0),
    0,
    1e-9,
  );
  for (let i = 0; i < 3; i++) {
    near(turn(x.permanent)[i], y.permanent[i]);
    near(turn(x.induced)[i], y.induced[i]);
    for (let j = 0; j < 3; j++) {
      near(a.tensor[i][j], a.tensor[j][i]);
      near(a.tensor[i][j], b.tensor[(i + 1) % 3][(j + 1) % 3], 2e-6);
    }
  }
});
test('两个场强的中心差分相符，弱场减半与撤场、反向是重新计算', () => {
  const s = study('nitrogen'),
    m = s.arms[1].model;
  const p = E.geometry(m);
  const zero = E.response(p, [0, 0, 0]),
    plus = E.response(p, [0.002, 0, 0]),
    minus = E.response(p, [-0.002, 0, 0]);
  near(zero.dipole, 0);
  near(zero.magnitude, 0);
  const half = E.response(p, [0.001, 0, 0]);
  near(half.induced[0] * 2, plus.induced[0], 1e-7);
  near(plus.induced[0], -minus.induced[0], 1e-7);
  assert.ok(plus.induced[0] > 0);
  const r = E.measure(p);
  assert.ok(r.diff < 1e-5 && r.skew < 1e-6);
  assert.ok(r.tensor.every((row, i) => row[i] >= 0));
  assert.throws(() => E.response(p, [2, 0, 0]));
});
test('不稳定或无轨道响应不冒充有效极化率', () => {
  const x = E.measure({ evaluate: ([a]) => ({ dipole: [Math.sign(a), 0, 0] }) });
  assert.equal(x.stable, false);
  assert.equal(x.alpha, null);
  const m = study('amino').arms[1].model;
  assert.equal(
    E.geometry({ ...m, reaction: { ...D.chemistry.reactiveDefaults, hopping: 0 } }),
    null,
  );
  assert.equal(E.measure(null), null);
  assert.equal(E.response(null, [0, 0, 0]), null);
});
test('读当前帧重新计算电荷，不改变振动轨迹，拆开 B 组后停止读数', () => {
  const setup = study(),
    w = setup.w,
    copy = structuredClone(w);
  const m = setup.arms[1].model;
  const ab = E.live(w, m, [0.005, 0, 0]);
  for (let i = 0; i < 35; i++) {
    E.live(w, m, [i % 2 ? 0.01 : -0.01, 0, 0]);
    D.step(w);
    D.step(copy);
  }
  const next = E.live(w, m, [0.005, 0, 0]);
  assert.ok(Math.abs(ab.dipole - next.dipole) > 1e-7);
  assert.deepEqual(w, copy);
  D.remove(w, m.ids[0]);
  assert.equal(E.live(w, m, [0.005, 0, 0]), null);
});
test('整种留出也适用于极化率，盲测和揭示后的模型完全一致', () => {
  for (const name of ['water', 'methane', 'nitrogen', 'monoxide']) {
    const s = study(name),
      a = clone(I.probe(s)),
      b = clone(I.probe(s, undefined, true));
    assert.equal(a.reference, null);
    assert.ok(b.reference && b.reference.alpha > 0);
    assert.deepEqual(a.learning, b.learning);
    assert.deepEqual(a.gas, b.gas);
    assert.ok(a.learning.rows.every((x) => x.formula !== a.learning.target.formula));
    assert.ok(a.learning.trained.beta.every((v) => v >= 0));
    assert.ok(a.learning.trained.beta[4] <= 1);
    assert.equal(a.learning.rows.length, name === 'monoxide' ? 8 : 7);
    const row = b.learning.rows[0],
      retry = I.probe(study(name, { omit: [row.formula] }));
    near(row.without, retry.learning.trained.predicted, 1e-6);
  }
});
test('气相轻核参考不替代同位素或未知自由基的测量值', () => {
  const d = study('water', {}, { target: [16, 2, 2] }),
    h = study('water');
  const a = I.probe(d, undefined, true),
    b = I.probe(h, undefined, true);
  assert.ok(a.learning.rows.every((x) => x.formula !== 'H2O'));
  assert.equal(a.reference, null);
  assert.equal(b.reference.dipole, 1.857);
  near(a.measurement.alpha, b.measurement.alpha, 1e-6);
  assert.equal(I.probe(study(), undefined, true).reference, null);
  assert.equal(I.probe(study('formyl'), undefined, true).reference, null);
});
test('学习需要至少三种训练物及查询中的所有元素，不能学习时保留原结果', () => {
  const s = study('monoxide', { omit: ['CH4', 'CH2O', 'CO2'] });
  const e = I.probe(s);
  assert.ok(e.learning.rows.length >= 3);
  assert.equal(e.learning.trained, null);
  assert.equal(e.gas.source, 'raw');
  assert.equal(e.gas.alpha, e.measurement.alpha);
  assert.equal(E.fit(e.learning.rows.slice(0, 2), e.learning.target), null);
  assert.throws(() =>
    E.fit([...e.learning.rows, { ...e.learning.target, alpha: 2 }], e.learning.target),
  );
});
test('自填极化率接入内层复验，禁用目标、重复、缺失值、非数字和删除项', () => {
  const s = study('water', { omit: ['N2'] });
  const before = clone(I.probe(s));
  const data = E.parse('NH3,2.42\nHO，1.4');
  const after = I.setProbe(s, { field: [0, 0.01, 0], data });
  assert.notEqual(after.learning.trained.predicted, before.learning.trained.predicted);
  assert.equal(after.learning.rows.filter((x) => x.custom).length, 2);
  assert.equal(after.learning.rows.find((x) => x.formula === 'NH3').alpha, 2.42);
  assert.equal(E.csv(after).trim().split('\n').length, after.learning.rows.length + 1);
  assert.deepEqual(clone(I.probe(study('water', { omit: ['N2'] }))), before);
  const valid = clone(s.study.probe);
  for (const bad of [
    { data: [{ formula: 'H2O', alpha: 0.8 }] },
    { data: [{ formula: 'N2', alpha: 1 }] },
    { data: [...data, ...data] },
    { data: [{ formula: 'CH4', alpha: 1, reference: true }] },
    { data: [{ formula: 'NH3', alpha: Infinity }] },
    { data: [{ formula: 'CH4', alpha: -1 }] },
    { field: [0, 0] },
    { field: [0.03, 0, 0] },
    { field: [0, NaN, 0] },
    { target: 'x' },
    null,
  ]) {
    assert.throws(() => I.setProbe(s, bad));
    assert.deepEqual(s.study.probe, valid);
  }
  assert.throws(() => E.parse('NH3,1.3,1.5'));
});
test('理想稀薄极限与温压缩放，按定压推荐路径取数，探针不改变热量', () => {
  const s = study();
  const first = I.probe(s),
    start = I.heating(s);
  const field = I.setProbe(s, { field: [-0.02, 0.012, 0.01] });
  assert.deepEqual(first.gas, field.gas);
  assert.deepEqual(I.heating(s), start);
  I.setHeating(s, { ...request.heating, heat: -100 });
  const last = I.probe(s);
  assert.ok(last.gas.final > last.gas.initial && last.gas.initial > 1);
  near(last.gas.end, I.heating(s).end[last.gas.route].endT);
  const x = E.dielectric(80, 500, 1.5),
    y = E.dielectric(160, 1000, 1.5);
  near(x, y, 1e-12);
  near(E.dielectric(0, 500, 1.5), 1, 1e-12);
  assert.equal(E.dielectric(1e12, 500, 1.5), null);
  assert.equal(E.dielectric(100, 500, null), null);
});
test('电学探针随笔记保存，导入只重放输入，伪造训练或测量无效', () => {
  const s = study();
  const p = N.page('电响应', s.w);
  p.isotopeStudy = s.study;
  p.structureTab = 'isotope';
  const t = new N.Tape(p);
  const fresh = I.readPage(t.page);
  I.setProbe(fresh, { field: [0.01, 0, -0.001], data: [{ formula: 'H2O', alpha: 1.65 }] });
  t.advance();
  const expected = clone(I.report(t)).electric;
  const packet = clone(N.packet(t));
  packet.isotopeStudy.electric.field.dipole = 500;
  packet.isotopeStudy.electric.learning.trained.predicted = -5;
  const restored = new N.Tape(N.restore(packet));
  assert.deepEqual(clone(I.report(restored)).electric, expected);
  packet.page.isotopeStudy.probe.field[0] = 999;
  assert.throws(() => N.restore(packet));
});
test('机器接口正确隐藏、接受自填电学参数并拒绝水的目标标签', () => {
  const cfg = {
    ...request,
    stop: 24,
    learn: false,
    reveal: false,
    probe: { field: [0.01, 0.01, 0], data: [{ formula: 'CH4', alpha: 2.7 }] },
  };
  delete cfg.device;
  const r = call('world_isotope', cfg);
  assert.equal(r.electric.reference, null);
  assert.deepEqual(r.electric.request, cfg.probe);
  assert.equal(r.electric.learning.rows.find((d) => d.formula === 'CH4').alpha, 2.7);
  assert.throws(() => call('world_isotope', { ...cfg, calibration: { source: 'others' } }));
  assert.throws(() => call('world_isotope', { ...cfg, probe: { field: [0.05, 0, 0] } }));
  assert.throws(() =>
    call('world_isotope', {
      ...cfg,
      preset: 'water',
      target: [16, 1, 1],
      probe: { data: [{ formula: 'H2O', alpha: 1.5 }] },
    }),
  );
});
