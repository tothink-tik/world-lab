'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js');
const L = require('../src/live-chemistry-lab.js');
const N = require('../src/live-notebook.js');
const M = require('../src/live-modes.js');
const T = require('../src/live-transfer.js');
const G = require('../src/live-thermal-bridge.js');
const I = require('../src/live-isotope.js');
const Audit = require('../src/live-audit.js');
const Samples = require('../src/live-samples.js');
const PP = require('../src/particles.js');
const { call } = require('../design/interfaces.cjs');
const request = require('../examples/World-Lab-v0.23-request.json');
const Q = D.chemistry,
  Nu = Q.Nu;
const near = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, a + ' != ' + b + ' ± ' + tol);
const packet = (v) => JSON.parse(JSON.stringify(v));
function step(w, n) {
  for (let i = 0; i < n; i++) D.step(w);
  return w;
}
function advance(tape, n) {
  for (let i = 0; i < n; i++) tape.advance();
  return tape;
}
const water = step(L.scene('water'), 150);
const target = [16, 2, 2];
const specimen = L.specimen(water, 1);
const hydrogen = L.specimen(step(L.scene('dihydrogen'), 150), 5);
function paired(opts = {}) {
  const setup = I.prepare(specimen, opts),
    p = N.page('两组分子', setup.w);
  p.structureTab = 'isotope';
  p.isotopeStudy = setup.study;
  return new N.Tape(p);
}
test('九种稳定同位素都有明确的质量与元素对应，未标记仍按旧平均质量', () => {
  assert.equal(Object.values(Nu.table).flatMap((r) => Object.keys(r)).length, 9);
  for (const k of Object.keys(Nu.table)) {
    near(D.mass({ k }), Q.mass[k]);
    for (const nuclide of Nu.choices(k)) {
      const a = { k, nuclide };
      near(D.mass(a), Q.atomMass(a));
      near(D.mass(a) / D.mass({ k: 'h' }), Nu.weight(a) / 1.008);
      assert.ok(Nu.valid(a));
    }
  }
  for (const o of [
    { k: 'o', nuclide: 2 },
    { k: 'e', nuclide: 1 },
    { k: 'c', nuclide: '13' },
    { k: 'h', nuclide: 3 },
    { k: 'o', nuclide: 0 },
    { k: 'p', nuclide: null },
  ])
    assert.throws(() => D.add(D.blank(), o.k, o));
  assert.equal(
    Nu.label([
      { k: 'h', nuclide: 2 },
      { k: 'o', nuclide: 17 },
      { k: 'h', nuclide: 1 },
    ]),
    'HD¹⁷O',
  );
  assert.equal(L.analyze(water)[0].molar, 18.015);
});
test('核质量参与俘获、分量拖出和粒子样本复用，电荷与惯性质量保持', () => {
  const w = D.blank();
  const p = D.add(w, 'p', { nuclide: 2 });
  const e = D.add(w, 'e', { x: 0.5, vy: D.scale.circularSpeed(0.5) });
  const beforeMass = D.mass(p) + D.mass(e);
  const proton = Samples.particle(w, D.scale.identity(p));
  assert.equal(proton.state.massKg, 3.3435837768e-27);
  assert.equal(proton.comparison.reference, null);
  assert.equal(Samples.placement(proton).props.nuclide, 2);
  const source = step(w, 4);
  const made = N.product(source, 3);
  assert.equal(made.state.nuclide, 2);
  assert.equal(made.metrics.find((r) => r.label === '静止质量').value, made.state.massKg);
  assert.equal(
    made.metrics.find((r) => r.label === '基态电离能').value,
    PP.hydrogen(2).ionizationEv,
  );
  assert.ok(PP.hydrogen(2).ionizationEv > PP.hydrogen().ionizationEv);
  assert.equal(Samples.placement(made).props.nuclide, 2);
  D.step(w);
  const atom = w.bodies[0];
  near(D.mass(atom), beforeMass);
  assert.equal(atom.nuclide, 2);
  const pair = D.scale.components(atom)[0];
  for (const axis of ['x', 'y', 'z'])
    near((D.mass(pair.p) * pair.p[axis] + D.mass(pair.e) * pair.e[axis]) / beforeMass, atom[axis]);
  const child = D.take(w, atom.id, { k: 'e', index: 0 });
  assert.equal(child.nuclide, undefined);
  assert.equal(w.bodies.find((o) => o.k === 'p').nuclide, 2);
  near(
    w.bodies.reduce((s, a) => s + D.mass(a), 0),
    beforeMass,
  );
  assert.equal(
    w.bodies.reduce((s, a) => s + D.charge(a), 0),
    0,
  );
});
test('氘核组成的束缚对逐子步复算采用修正后的约化质量', () => {
  const w = D.blank();
  const a = D.add(w, 'h', { nuclide: 2 });
  w.rules.fieldY = 0.12;
  const before = Audit.before(w, 'p:' + a.sites[0].e);
  D.step(w, false, before.trace);
  const result = Audit.after(before, w);
  assert.equal(result.trace.steps.length, 5);
  for (const item of result.trace.steps) {
    near(item.positionResidual, 0, 1e-13);
    near(item.velocityResidual, 0, 1e-13);
  }
});
test('原子替换保留坐标和速度，失效的振动样本无法复用，恢复平均质量不留下标签', () => {
  const w = structuredClone(water);
  const m = M.calculate(w, 1);
  const snapshot = packet(w);
  assert.throws(() => I.substitute(w, m.ids, [16, 2, 18]));
  assert.deepEqual(packet(w), snapshot);
  assert.throws(() => I.substitute(w, [1, 1], [16, 16]));
  I.substitute(w, m.ids, target);
  assert.equal(L.analyze(w)[0].label, 'D₂O');
  assert.equal(M.sameSample(w, m), false);
  assert.throws(() => M.excite(w, m, 1, 0.1));
  assert.equal(T.spectralCheck(M.calculate(w, 1), null), null);
  for (const [i, a] of w.bodies.entries())
    for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz']) assert.equal(a[k], snapshot.bodies[i][k]);
  I.substitute(w, m.ids, [0, 0, 0]);
  assert.equal(L.analyze(w)[0].nuclides, undefined);
  assert.equal(M.sameSample(w, m), true);
});
test('样本跨页放入保留同位素、转子惯量与电子数，普通水参考不会套给重水', () => {
  const w = structuredClone(water);
  const base = L.analyze(w)[0],
    charge = Q.valence(w, D.inspectChem(w), 1);
  I.substitute(w, base.ids, target);
  const sample = L.specimen(w, 1),
    other = D.blank();
  D.add(other, 'c', { x: 24 });
  const first = L.place(other, packet(sample), { x: 0, y: 0, z: 1.25 });
  const group = L.analyze(other).find((g) => g.ids.includes(first));
  assert.deepEqual(group.nuclides, target);
  near(group.molar, 20.023118);
  assert.equal(group.reference, null);
  assert.ok(!L.gasMatch(group));
  assert.ok(group.rotor.axes.every((r) => r.reference === null));
  assert.ok(group.rotor.axes[0].moment > base.rotor.axes[0].moment);
  assert.equal(Q.valence(other, D.inspectChem(other), first).electrons, charge.electrons);
  const broken = packet(sample);
  broken.atoms[0].nuclide = 2;
  assert.throws(() => L.read(broken));
});
test('同一平衡构型、相同能量，振动从坐标过零实测，单周期不足时不报波数', () => {
  const s = I.prepare(specimen, { target });
  const [a, b] = L.analyze(s.w);
  near(a.internal, s.study.options.work);
  near(b.internal, s.study.options.work);
  near(a.meanLength, b.meanLength, 1e-12);
  near(a.meanAngle, b.meanAngle, 1e-9);
  near(s.arms[0].model.gap, s.arms[1].model.gap, 1e-9);
  const w = structuredClone(s.w);
  const short = I.run(specimen, { stop: 25 });
  assert.equal(short.A.measurement.nu, null);
  assert.equal(short.B.measurement.nu, null);
  assert.equal(short.shift.measuredPct, null);
  assert.equal(short.A.reference, null);
  step(w, 40);
  assert.ok(Math.abs(I.point(w, s.arms[0])) > 0.0001);
  assert.notEqual(I.point(w, s.arms[0]), I.point(w, s.arms[1]));
  const raw = Array.from({ length: 300 }, (_, i) => ({
    fs: i * 0.1,
    A: Math.sin((i * Math.PI) / 40),
  }));
  near(I.measure(raw, 'A').periodFs, 8);
});
test('双组均用轻核时得到零差，水换重水后两种独立途径对频移给出一致方向', () => {
  const nullTest = I.run(specimen, { target: [16, 1, 1], stop: 360 });
  near(nullTest.shift.nuPct, 0, 1e-6);
  near(nullTest.shift.measuredPct, 0, 1e-7);
  for (const r of nullTest.rows) near(r.A, r.B, 1e-9);
  const data = I.run(specimen, {}, true);
  assert.equal(data.B.label, 'D₂O');
  assert.equal(data.B.reference.kind, 'fundamental');
  assert.deepEqual(data.B.reference.bands, [1178, 2671, 2788]);
  assert.equal(data.A.measurement.cycles, 7);
  assert.equal(data.B.measurement.cycles, 5);
  near(data.shift.measuredPct, data.shift.nuPct, 0.005);
  assert.ok(data.shift.measuredPct < -25 && data.shift.measuredPct > -28);
  near(data.shift.modulusPct, 0, 1e-6);
  near(data.B.solid.sound / data.A.solid.sound, Math.sqrt(data.A.molar / data.B.molar), 1e-7);
  near(data.B.gas.density / data.A.gas.density, data.B.molar / data.A.molar);
  assert.ok(data.shift.cp > 0 && data.shift.soundPct < 0);
});
test('HD 与 D₂ 的同一势阱频率按约化质量平方根缩放，光谱按谐振口径对照', () => {
  for (const [target, band] of [
    [[1, 2], 3813.15],
    [[2, 2], 3115.5],
  ]) {
    const { A, B, shift } = I.run(hydrogen, { target, stop: 380 }, true);
    const h = Nu.table.h[1],
      d = Nu.table.h[2];
    const expected = Math.sqrt(h / 2 / (target[0] === 1 ? (h * d) / (h + d) : d / 2));
    near(B.nu / A.nu, expected, 1e-7);
    near(shift.nuPct, shift.measuredPct, 0.01);
    assert.equal(B.reference.kind, 'harmonic');
    assert.deepEqual(B.reference.bands, [band]);
    assert.equal(B.reference.cp298, null);
  }
});
test('替换碳、氮、氧独立生效，不将普通光谱错配给重核', () => {
  for (const [k, testProduct] of [
    ['carbon', '¹³CO₂'],
    ['nitrogen', '¹⁵N₂'],
    ['oxygen', '¹⁸O₂'],
  ]) {
    const w = step(L.scene(k), 160);
    const r = I.run(L.specimen(w, 1), { stop: 340 }, true);
    assert.equal(r.B.label, testProduct);
    assert.ok(r.shift.massPct > 0 && r.shift.nuPct < 0);
    assert.equal(r.B.reference, null);
    assert.ok(r.A.spectrum.every(Number.isFinite));
  }
});
test('交换模态次序、反转本征向量符号及简并提示不依赖排序下标', () => {
  const A = [
    { nu: 100, vector: [1, 0] },
    { nu: 200, vector: [0, 1] },
  ];
  const B = [
    { nu: 70, vector: [0, 1] },
    { nu: 80, vector: [-1, 0] },
  ];
  const m = I.match(A, B);
  assert.deepEqual(
    m.map((v) => v.j),
    [1, 0],
  );
  assert.equal(m[0].sign, -1);
  assert.ok(!m[0].ambiguous);
  B[0].nu = 80;
  assert.ok(I.match(A, B).every((x) => x.ambiguous));
  const angle = Math.PI / 4;
  B[0] = { nu: 70, vector: [Math.cos(angle), Math.sin(angle)] };
  B[1] = { nu: 90, vector: [Math.cos(angle), -Math.sin(angle)] };
  assert.ok(I.match(A, B).every((x) => x.ambiguous));
});
test('保存读档从初态重新积分，不接收伪造读数，时间回退不读取未来', () => {
  const tape = advance(paired({ stop: 420 }), 420);
  tape.page.isotopeStudy.revealed = true;
  tape.page.isotopeStudy.trained = true;
  const pack = packet(N.packet(tape));
  const last = pack.isotopeStudy.B.measurement.nu;
  pack.isotopeStudy.B.measurement.nu = 3;
  pack.isotopeStudy.rows[12].A = 999;
  pack.page.isotopeStudy.rows = [{ A: 999 }];
  const copy = new N.Tape(N.restore(pack));
  assert.equal(copy.page.isotopeStudy.rows, undefined);
  near(I.report(copy).B.measurement.nu, last, 1e-8);
  copy.seek(45);
  const short = I.report(copy);
  assert.equal(short.rows.length, 46);
  assert.equal(short.A.measurement.nu, null);
  copy.seek(230);
  copy.change('调整位置', (w) => (D.byId(w, 4).x += 0.2));
  advance(copy, 50);
  assert.equal(I.report(copy).edited, 230);
  assert.equal(I.report(copy).rows.length, 230);
  copy.seek(0);
  copy.change('改变初态', (w) => (D.byId(w, 1).y += 0.25));
  assert.equal(copy.page.isotopeStudy, undefined);
  const tampered = packet(pack);
  tampered.page.isotopeStudy.options.target = [16, 1, 2];
  assert.throws(() => N.restore(tampered));
});
test('标记样本跨气缸、载荷和夹具使用同一摩尔质量，伪造标记不通过存档校验', () => {
  const t = advance(new N.Tape(N.page('取样', L.scene('water'))), 150);
  t.change('替换为重水', (w) => I.substitute(w, [1, 6, 7], target));
  const m = M.calculate(t.now, 1);
  const fit = T.fit(m);
  assert.ok(fit.extrapolation);
  let gasId, ballId;
  t.change('气缸', (w) => {
    gasId = G.install(w, m, {}, fit, true)[1].cell;
  });
  t.change('载荷', (w) => {
    ballId = L.load(w, 1, 10).id;
  });
  const gas = D.byId(t.now, gasId);
  const ball = D.byId(t.now, ballId);
  assert.deepEqual(gas.spectralGas.nuclides, target);
  assert.equal(gas.spectralGas.molar, m.molar);
  assert.deepEqual(gas.spectralGas.spectrum, T.guard(m, fit).spectrum);
  assert.equal(ball.batch.molar, m.molar);
  near(ball.massKg, m.molar / 100);
  assert.equal(M.Law.valid(gas, t.now.frame), true);
  assert.ok(L.validBatch(ball, t.now.frame));
  const bad = packet(gas);
  bad.spectralGas.nuclides = [16, 1, 2];
  assert.equal(M.Law.valid(bad, t.now.frame), false);
  const fake = packet(ball);
  fake.batch.nuclides = [16, 1, 2];
  assert.equal(L.validBatch(fake, t.now.frame), false);
  advance(t, 20);
  const backup = packet(N.packet(t));
  const x = new N.Tape(N.restore(backup));
  assert.deepEqual(packet(G.readings(x.now)), packet(G.readings(t.now)));
  const gauge = structuredClone(water);
  I.substitute(gauge, [1, 6, 7], target);
  M.mount(gauge, M.calculate(gauge, 1), null, {});
  assert.ok(Q.valid(gauge));
  I.substitute(gauge, [6], [1]);
  assert.equal(gauge.chem.gauge, undefined);
});
test('内层留出仅使用外层训练集，未揭示时没有任何目标热容、光谱或误差', () => {
  const setup = I.prepare(specimen);
  const blind = I.learn(setup);
  assert.equal(blind.heldOut, 'H2O');
  assert.ok(!blind.trainedOn.includes('H2O'));
  for (const arm of [blind.A, blind.B]) {
    assert.ok(arm.selection.donors.every((k) => blind.trainedOn.includes(k)));
    assert.equal(arm.source, null);
    assert.equal(arm.current.actual, null);
    assert.equal(arm.summary.guarded, null);
    assert.deepEqual(arm.rows, []);
  }
  const truth = I.learn(setup, null, true);
  assert.deepEqual(blind.beta, truth.beta);
  assert.deepEqual(blind.B.selection, truth.B.selection);
  assert.equal(blind.B.current.guarded, truth.B.current.guarded);
  near(truth.B.current.actual, 40.56641038394, 1e-9);
  assert.equal(truth.B.summary.points, 6);
  assert.equal(truth.B.naturalProxy, false);
  assert.ok(truth.A.naturalProxy);
  assert.throws(() => T.fit(setup.arms[1].model, [{ formula: 'H2O', T: 700, cp: 50 }]));
  const other = I.prepare(specimen, { target: [18, 1, 2] });
  const unknown = I.learn(other, null, true);
  assert.equal(unknown.B.current.actual, null);
  assert.equal(unknown.B.source, null);
  assert.equal(unknown.B.summary.points, 0);
});
test('训练集不覆盖混合键时限制修正，保留原模型，只有一个同类供体时退回原始解', () => {
  const m = M.calculate(step(L.scene('formaldehyde'), 150), 1);
  const f = T.fit(m);
  const before = packet(f);
  const result = T.review(m, f, 700, 101.325, true);
  assert.equal(result.selection.families, 2);
  assert.equal(result.selection.coverage, 0.5);
  assert.ok(result.summary.guarded < result.summary.field);
  assert.deepEqual(before, packet(f));
  const nitrogen = T.standard('N2');
  const hold = T.guard(nitrogen, T.fit(nitrogen));
  assert.equal(hold.weight, 0);
  assert.deepEqual(hold.spectrum, nitrogen.spectrum);
  assert.throws(() => T.guard(m, T.fit(nitrogen)));
});
test('传入相同样本时接口与场景同值，稀疏输出不改过零结果，盲算无参考', () => {
  const args = { ...request, stop: 300 };
  const external = call('world_isotope', args);
  const tape = advance(paired({ stop: 300 }), 300);
  const snapshot = I.report(tape, true);
  assert.deepEqual(
    external.rows,
    snapshot.rows.filter((r) => r.frame % args.every === 0),
  );
  near(external.B.measurement.nu, snapshot.B.measurement.nu);
  assert.deepEqual(external.B.reference, snapshot.B.reference);
  const hidden = call('world_isotope', { ...args, reveal: false, every: 11 });
  assert.equal(hidden.B.reference, null);
  assert.equal(hidden.learning.B.current.actual, null);
  assert.equal(hidden.learning.B.current.guarded, external.learning.B.current.guarded);
  assert.equal(hidden.rows.at(-1).frame, 300);
  assert.equal(hidden.B.measurement.nu, external.B.measurement.nu);
  const review = call('world_structure', {
    steps: 150,
    preset: 'formaldehyde',
    thermal: {
      validation: true,
      learn: true,
      reveal: true,
      install: 'guarded',
      observeSteps: 5,
    },
  });
  assert.equal(review.thermal.validation.selection.coverage, 0.5);
  assert.equal(review.thermal.cells.length, 6);
  assert.equal(review.thermal.cells[0][1].cp, review.thermal.validation.prediction.cp);
});
test('拒绝无效初态、过量输出和错误的质量表与模式', () => {
  for (const change of [
    { target: [16, 3, 2] },
    { target: [16, 1] },
    { atom: 3 },
    { steps: 1 },
    { mode: 3 },
    { target: ['16', 2, 2] },
    { pressure: 0 },
    { work: 0 },
    { work: 0.1 },
    { stop: 2700 },
    { stop: 700, every: 1 },
    { learn: 'true' },
    { speed: 0.1 },
    { preset: 'unknown' },
    { trace: [] },
    { T: 0 },
  ])
    assert.throws(() => call('world_isotope', { ...request, ...change }));
  assert.throws(() =>
    call('world_structure', { preset: 'water', steps: 150, thermal: { install: 'guarded' } }),
  );
});
test('双样本原始频谱同条件驱动两缸，装缸不截断微观终点，重开后仍可算 B 减 A', () => {
  const tape = advance(paired({ stop: 310 }), 310);
  const setup = I.readPage(tape.page);
  const before = I.report(tape);
  const ids = G.installTwins(structuredClone(tape.now), setup);
  assert.equal(ids.length, 2);
  tape.change('同位素取样', (w) => G.installTwins(w, setup));
  assert.equal(G.comparisonPair(tape.now), null);
  assert.equal(G.twins(tape.now).length, 1);
  advance(tape, 60);
  const r = I.report(tape);
  assert.deepEqual(r.rows, before.rows);
  assert.equal(r.edited, null);
  assert.equal(r.devices.length, 1);
  const q = r.devices[0];
  assert.equal(q.rows.length, 61);
  assert.equal(q.method, 'field');
  const initial = q.rows[0];
  near(initial.deltaK, 0);
  near(initial.deltaKPa, 0);
  near(initial.deltaMm, 0);
  const last = q.rows.at(-1);
  near(last.seconds, 3);
  near(last.deltaMm, 22.497898, 0.00001);
  near(last.deltaJ, 2.347425, 0.00001);
  const restore = new N.Tape(N.restore(packet(N.packet(tape))));
  assert.deepEqual(packet(I.report(restore).devices), packet(r.devices));
  restore.seek(320);
  assert.equal(I.report(restore).devices[0].rows.length, 11);
  restore.seek(280);
  assert.equal(I.report(restore).devices.length, 0);
});
test('相同同位素和相同频谱时两气缸零差，切换验证加权不能套用普通物质标签', () => {
  const data = I.run(specimen, { target: [16, 1, 1], stop: 50 }, false, false, {
    observeSteps: 40,
  });
  assert.ok(
    data.devices[0].rows.every((r) => Math.abs(r.deltaK) < 1e-7 && Math.abs(r.deltaMm) < 1e-7),
  );
  const setup = I.prepare(specimen);
  const w = structuredClone(setup.w);
  assert.throws(() => G.installTwins(w, setup, {}, 'guarded'));
  assert.deepEqual(w, setup.w);
  setup.study.trained = true;
  const devices = G.installTwins(w, setup, {}, 'guarded');
  const gases = devices.map((x) => D.byId(w, x.cell).spectralGas);
  assert.deepEqual(
    gases.map((g) => g.nuclides),
    [[16, 1, 1], target],
  );
  assert.ok(gases.every((g) => !g.trainedOn.includes('H2O') && g.guardWeight > 0));
  assert.equal(G.twins(w)[0].method, 'guarded');
  assert.equal(G.comparisonPair(w), null);
  gases[0].peer = 0;
  assert.equal(G.twins(w).length, 0);
});
test('双缸装置参数与宏观观察窗口由接口控制，曲线确实响应初始负载', () => {
  const req = { ...request, stop: 30, device: { source: 'learned', observeSteps: 8, mass: 22 } };
  const a = call('world_isotope', req),
    b = call('world_isotope', { ...req, device: { ...req.device, mass: 44 } });
  assert.deepEqual(a.rows, b.rows);
  assert.equal(a.devices[0].rows.length, 9);
  assert.ok(a.devices[0].rows[1].A.x > b.devices[0].rows[1].A.x);
  assert.throws(() => call('world_isotope', { ...req, learn: false }));
  assert.throws(() => call('world_isotope', { ...req, device: { source: 'invalid' } }));
});

test('装缸时钟从零起算，成键、激发与先前暂停始终沿用飞秒', () => {
  const t = advance(paired({ stop: 200 }), 200);
  const setup = I.readPage(t.page);
  const before = D.eventClock(t.page, t.now);
  assert.equal(before.stamp('trigger', 200), '20.0 fs');
  t.change('本页装双缸', (w) => G.installTwins(w, setup));
  advance(t, 60);
  const clock = D.eventClock(t.page, t.now);
  assert.equal(clock.origin, 200);
  assert.equal(clock.stamp('trigger', 200), '20.0 fs');
  assert.equal(clock.stamp('spectrum', 200), '0.00 s');
  assert.equal(clock.stamp('trigger', 260), '3.00 s');
  assert.equal(clock.stamp('hit', 260, 12.98886), '2.98886 s');
  assert.equal(clock.stamp('isotope', 232), '23.2 fs');
  assert.equal(clock.stamp('bond', 260), '26.0 fs');
  t.seek(83);
  assert.equal(D.eventClock(t.page, t.now).origin, null);
  const ordinary = D.eventClock({}, { macro: {} });
  assert.equal(ordinary.stamp('hit', 1, 0.0123457), '0.01235 s');
  assert.equal(ordinary.stamp('trigger', 260), '13.00 s');
});
test('稀疏时间轴重算装缸前末帧，长时窗口不重复积分，回退改动后重新截断', () => {
  const t = advance(paired({ stop: 280 }), 280);
  const setup = I.readPage(t.page);
  const initial = I.trace(t);
  t.change('双缸', (w) => G.installTwins(w, setup));
  advance(t, 90);
  for (let i = 1; i < 279 + 1; i++) delete t.states[i];
  const recovered = I.trace(t);
  assert.equal(recovered.edited, null);
  assert.deepEqual(recovered.rows, initial.rows);
  advance(t, 1);
  assert.equal(I.trace(t), recovered);
  assert.throws(() => {
    recovered.rows[15].A = 79;
  });
  t.seek(231);
  assert.equal(I.trace(t).rows.length, 232);
  t.change('调整坐标', (w) => (w.bodies[0].x += 0.02));
  advance(t, 55);
  assert.equal(I.trace(t).edited, 231);
  assert.equal(I.trace(t).rows.length, 231);
});

test('CSV 导出逐步投影和每对气缸自己的 B − A 序列，不混用采样间隔', () => {
  const t = advance(paired({ stop: 50 }), 50);
  const setup = I.readPage(t.page);
  t.change('取样一', (w) => G.installTwins(w, setup));
  advance(t, 10);
  t.change('取样二', (w) => G.installTwins(w, setup, { mass: 30 }));
  advance(t, 17);
  const r = I.report(t);
  const motion = I.csv(r).trim().split('\n');
  assert.equal(motion.length, 52);
  assert.equal(motion[1], '0,0,0,0');
  near(+motion[51].split(',')[2], r.rows.at(-1).A);
  assert.equal(r.devices.length, 2);
  for (const [i, d] of r.devices.entries()) {
    const rows = I.csv(d, true).trim().split('\n');
    assert.equal(rows.length, i ? 29 : 19);
    const line = rows.at(-1).split(',').map(Number);
    assert.equal(line.length, 14);
    assert.equal(line[0], 77);
    assert.equal(line[1], i ? 1.35 : 0.85);
    near(line[10], line[3] - line[2]);
    near(line[11], line[5] - line[4]);
    near(line[12], 1000 * (line[7] - line[6]), 2e-9);
    near(line[13], line[9] - line[8]);
  }
});

test('再次选取已标记的全轻核样本时保持该样本，默认建议只用于未标记结构', () => {
  const light = [16, 1, 1];
  assert.deepEqual(I.suggest(specimen.atoms), target);
  const w = I.prepare(specimen, { target: light }).w;
  const b = L.specimen(w, 4);
  assert.match(L.summary(w).join(' '), /母体连接匹配/);
  assert.doesNotMatch(L.summary(w).join(' '), /未收录的结构/);
  assert.deepEqual(I.suggest(b.atoms), light);
  assert.deepEqual(I.prepare(b).study.options.target, light);
});
test('仅在结构确认且全部为轻核时才采用普通气体的热容近似，重核和异构连接不借用', () => {
  for (const preset of ['carbon', 'formaldehyde', 'ammonia', 'methane', 'oxygen', 'nitrogen']) {
    const w = step(L.scene(preset), 150);
    const { arms } = I.prepare(L.specimen(w, 1));
    const [a, b] = arms.map((o) => o.model);
    assert.ok(a.parentGas);
    assert.equal(a.confirmed, false);
    const cp = I.cpReference(a, 700);
    near(cp.value, T.reference(a.formula, 700));
    assert.equal(cp.naturalProxy, true);
    assert.equal(I.cpReference(b, 700), null);
    assert.equal(I.cpReference({ ...a, parentGas: false }, 700), null);
  }
  assert.equal(
    L.parentGasMatch({ formula: 'CH2O', bonds: [{ type: 'ch' }, { type: 'ho' }, { type: 'co' }] }),
    false,
  );
});

test('手工设置氘核三维环绕轨迹时使用该核约化质量，半径在 900 步内保持稳定', () => {
  const C = require('../src/live-controls.js');
  const K = require('../src/mechanics.js');
  const tangent = [];
  for (const n of [1, 2]) {
    const w = D.blank(),
      key = C.keyOf(D.add(w, 'h', { nuclide: n }));
    const orbit = { ...C.orbitDraft(w, key), plane: '3D', inclination: 49, node: 37, phase: 11 };
    const z = C.prepare(w, {}, '', orbit).w;
    const pair = Audit.pairState(z, key);
    const r = orbit.radius;
    const inv = 1 / (D.mass(z.bodies[0]) - K.constants.mass.e) + 1 / K.constants.mass.e;
    const speed =
      r * Math.sqrt((K.constants.coupling * inv) / (r * r + K.constants.softening ** 2) ** 1.5);
    near(pair.tangential, speed);
    near(pair.radial, 0);
    near(pair.inclination, 49);
    tangent.push(speed);
    for (let j = 0; j < 900; j++) {
      D.step(z);
      const pos = D.scale.sites(z.bodies[0])[0].r;
      near(Math.hypot(pos.x, pos.y, pos.z), r, 0.00013);
    }
  }
  assert.ok(tangent[1] < tangent[0]);
  near(K.reference.deuteronRatio, PP.deuteron.massKg / PP.value('e', 'massKg'));
});

test('仅揭示后建议单变量复验，在新初态激发偏差最大的模式并检验振幅影响', () => {
  const init = { preset: 'water', steps: 150, stop: 720, mode: 2, work: 0.003 };
  const hidden = call('world_isotope', init);
  assert.equal(hidden.followup, null);
  const a = call('world_isotope', { ...init, reveal: true });
  assert.deepEqual(a.rows, hidden.rows);
  assert.equal(a.followup.field, 'mode');
  assert.equal(a.followup.value, 0);
  assert.equal(a.followup.index, 0);
  near(a.followup.errorPct, 16.3073168, 1e-6);
  const b = call('world_isotope', { ...init, [a.followup.field]: a.followup.value, reveal: true });
  assert.equal(b.followup.field, 'work');
  near(b.followup.value, 0.00075);
  const c = call('world_isotope', { ...init, mode: 0, [b.followup.field]: b.followup.value });
  assert.equal(c.followup, null);
  assert.deepEqual(c.B.spectrum, b.B.spectrum);
  assert.ok(Math.abs(c.B.errorPct) < Math.abs(b.B.errorPct));
  near(c.B.measurement.nu, 1370.03, 0.002);
  assert.equal(I.run(specimen, { target: [16, 1, 2], stop: 60 }, true).followup, null);
  const short = I.run(specimen, { mode: 0, stop: 20 }, true);
  assert.equal(short.followup.field, 'stop');
  assert.ok(short.followup.value > 400);
  assert.equal(
    I.followup(
      b.B,
      b.matched.map((x) => ({ ...x, ambiguous: true })),
      b.options,
    ).field,
    null,
  );
});
