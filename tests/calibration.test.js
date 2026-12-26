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
const C = require('../src/live-calibration.js');
const { call } = require('../design/interfaces.cjs');
const request = require('../examples/World-Lab-v0.24-request.json');
const clone = (v) => JSON.parse(JSON.stringify(v));
const near = (a, b, tol = 1e-8) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < tol, a + ' != ' + b);
const step = (w, n) => {
  for (let i = 0; i < n; i++) D.step(w);
  return w;
};
function specimen(name = 'water', n = 150) {
  const w = step(L.scene(name), n);
  return L.specimen(w, w.bodies[0].id);
}
const water = specimen();
const light = [16, 1, 1],
  mixed = [16, 1, 2],
  heavy = [16, 2, 2];
const opts = { stop: 720, target: heavy, mode: 0 };
function paired(options = opts, cfg = {}) {
  const setup = I.prepare(water, options, cfg);
  const p = N.page('校准复验', setup.w);
  p.isotopeStudy = setup.study;
  p.structureTab = 'isotope';
  return new N.Tape(p);
}
function advance(tape, n) {
  for (let i = 0; i < n; i++) tape.advance();
  return tape;
}
test('只用 H₂O 拟合势能，改变实际受力后独立测得 B 的周期', () => {
  const original = clone(water);
  const s = I.prepare(water, opts, {});
  assert.deepEqual(clone(water), original);
  const { fit, base } = s.calibration;
  assert.deepEqual(
    fit.training.map((x) => x.formula),
    ['H2O'],
  );
  assert.deepEqual(fit.training[0].bands, [1595, 3657, 3756]);
  assert.ok(fit.history.length >= 2 && fit.history.length <= 9);
  assert.ok(fit.history.slice(1).every((row, i) => row.loss < fit.history[i].loss));
  near(fit.params.depth, 1.078141, 2e-6);
  near(fit.params.bend, 0.666462, 2e-6);
  for (const k of ['depth', 'bend']) {
    near(D.chemistry.params(s.w)[k], fit.params[k]);
    near(D.chemistry.params(base.w)[k], original.settings[k]);
  }
  for (const k of ['scale', 'waterAngle', 'dwell'])
    near(D.chemistry.params(s.w)[k], original.settings[k]);
  assert.equal(D.chemistry.params(s.w).drag, 0);
  const trial = structuredClone(s.w),
    control = structuredClone(s.w);
  D.chemistry.configure(control, fit.original);
  for (const world of [trial, control]) {
    for (const o of world.bodies) o.vx = o.vy = o.vz = 0;
    D.byId(world, 5).x += 0.012;
    D.step(world);
  }
  assert.ok(Math.abs(D.byId(trial, 5).vx - D.byId(control, 5).vx) > 1e-7);
  const r = I.run(water, opts, true, false, null, {});
  const c = r.calibration;
  assert.equal(c.role, 'isotope');
  assert.equal(c.measurement.cycles, 2);
  near(c.measurement.nu, 1369.8159, 0.001);
  near(r.B.measurement.nu, 1161.802, 0.001);
  near(c.maeBefore, 149.721, 0.001);
  near(c.maeAfter, 25.242, 0.001);
  assert.ok(r.rows.some((x) => Math.abs(x.B - x.B0) > 0.005));
  const other = I.run(water, opts, true);
  for (let i = 0; i <= opts.stop; i++) near(r.rows[i].B0, other.rows[i].B, 1e-12);
  assert.ok(!Object.hasOwn(other.rows[0], 'B0'));
});
test('同一输入换 B、温度、激发和采样窗口不改变校准，B 标签与评分在揭示前为空', () => {
  const a = I.run(water, { ...opts, stop: 32 }, false, false, null, {});
  const b = I.run(
    water,
    { target: mixed, mode: 2, T: 843, work: 0.004, stop: 40 },
    true,
    false,
    null,
    {},
  );
  assert.deepEqual(a.calibration.params, b.calibration.params);
  assert.deepEqual(a.calibration.training, b.calibration.training);
  assert.equal(a.calibration.cp.reference, null);
  assert.equal(a.calibration.cp.url, null);
  assert.equal(a.calibration.maeBefore, null);
  assert.equal(a.calibration.maeAfter, null);
  assert.equal(a.B.reference, null);
  assert.equal(a.A.reference, null);
  assert.equal(a.followup, null);
  assert.ok(
    I.calibrationCSV(a)
      .trim()
      .split('\n')
      .slice(1)
      .every((l) => l.endsWith(',,,')),
  );
  assert.ok(!I.calibrationCSV(a).includes('1178,'));
  assert.deepEqual(b.B.reference.bands, [1402, 2727, 3707]);
  assert.equal(b.B.reference.cp298, null);
  assert.match(b.calibration.cp.url, /14940637/);
  const hdo = I.prepare(water, { target: mixed }, {}).arms[1].model;
  for (const [i, y] of [36.05, 37.47, 38.93, 40.41, 41.86, 43.27].entries())
    near(I.cpReference(hdo, 500 + 100 * i).value, y, 0.0051);
  const repeat = I.run(water, { target: light, stop: 21 }, true, false, null, {});
  assert.equal(repeat.calibration.role, 'repeat');
  assert.deepEqual(repeat.A.reference.bands, repeat.B.reference.bands);
});
test('训练集整组排除水，氢和氧的不同重核都不能改变训练集与参数', () => {
  const a = I.prepare(water, opts, { source: 'others' });
  const b = I.prepare(water, { target: [18, 1, 2] }, { source: 'others' });
  assert.deepEqual(a.calibration.fit, b.calibration.fit);
  const f = a.calibration.fit;
  assert.equal(f.training.length, 5);
  assert.ok(!f.training.some((t) => t.formula === 'H2O'));
  for (const [i, name] of ['CH4', 'NH3', 'CO2', 'O2', 'N2'].entries())
    assert.equal(f.training[i].formula, name);
  const errors = f.training.map(
    (t) => t.after.reduce((s, v, i) => s + Math.log(v / t.bands[i]) ** 2, 0) / t.after.length,
  );
  near(f.history.at(-1).loss, Math.sqrt(errors.reduce((s, v) => s + v, 0) / errors.length), 1e-11);
  const r = I.summarize(b, { rows: [], edited: null }, true);
  assert.equal(r.calibration.role, 'family');
  assert.equal(r.B.reference, null);
  assert.equal(r.calibration.cp.reference, null);
  assert.equal(r.calibration.maeAfter, null);
  const held = I.learn(a, null, true);
  assert.ok(!held.trainedOn.includes('H2O'));
  assert.equal(held.B.summary.points, 6);
  const simple = I.run(water, { mode: 0, stop: 26 }, true, false, null, {});
  assert.notEqual(r.calibration.params.depth, simple.calibration.params.depth);
});
test('谐振常数和基频分开，缺少重核谐振常数时不替用实测基频，热容可独立比较', () => {
  const r = I.run(water, { ...opts, stop: 21 }, true, false, null, { kind: 'harmonic' });
  assert.deepEqual(r.calibration.training[0].bands, [1649, 3832, 3943]);
  assert.equal(r.A.reference.kind, 'harmonic');
  assert.equal(r.B.reference, null);
  assert.equal(r.calibration.maeAfter, null);
  near(r.calibration.cp.reference, 40.566410384);
  assert.throws(() => C.fit(specimen('ammonia'), { kind: 'harmonic' }), /口径/);
  const h = C.fit(water, { source: 'others', kind: 'harmonic' });
  assert.deepEqual(
    h.training.map((t) => t.formula),
    ['CO2', 'O2', 'N2'],
  );
});
test('双原子无独立弯曲拟合，HD、D₂ 采用各自的谐振常数', () => {
  const s = specimen('dihydrogen');
  const a = I.run(s, { target: [1, 2], stop: 200 }, true, false, null, {});
  const b = I.run(s, { target: [2, 2], stop: 200 }, true, false, null, {});
  assert.deepEqual(a.calibration.keys, ['depth']);
  assert.deepEqual(a.calibration.params, b.calibration.params);
  assert.equal(a.calibration.params.bend, 1);
  assert.equal(a.A.reference.bands[0], 4401.213);
  assert.equal(a.B.reference.bands[0], 3813.15);
  assert.equal(b.B.reference.bands[0], 3115.5);
  assert.ok(a.calibration.maeAfter < a.calibration.maeBefore);
  assert.throws(() => C.fit(s, { vary: 'bend' }), /弯曲自由度/);
  assert.equal(
    I.run(s, { stop: 20 }, true, false, null, { kind: 'fundamental' }).B.reference,
    null,
  );
});
test('部分替换不套用全氘光谱，保留简并模式的重数和不确定性', () => {
  for (const [name, ref] of [
    ['ammonia', [748, 1191, 1191, 2420, 2564, 2564]],
    ['methane', [996, 996, 996, 1092, 1092, 2109, 2259, 2259, 2259]],
  ]) {
    const raw = specimen(name);
    const r = I.run(raw, { stop: 20 }, true, false, null, {});
    assert.deepEqual(r.B.reference.bands, ref);
    assert.equal(r.calibration.cp.reference, null);
    assert.equal(r.calibration.ambiguous, true);
    const target = r.B.nuclides.slice();
    target[1] = 1;
    const q = I.run(raw, { stop: 20, target }, true, false, null, {});
    assert.equal(q.B.reference, null);
    assert.equal(q.calibration.maeAfter, null);
  }
});
test('自填光谱按明确口径与完整模式数校准，禁止空项、混合字段和非数值，不能冒充盲测', () => {
  const b = C.parse('1595， 3657  3.756e3');
  const f = I.run(water, { stop: 20 }, true, false, null, { source: 'custom', bands: b });
  assert.equal(f.calibration.role, 'unverified');
  assert.equal(f.calibration.training[0].url, null);
  near(f.calibration.params.bend, 0.666462, 2e-6);
  for (const s of ['', 'a,1', '1,,2', '-44', 'Infinity', '1,<svg>', '1,2,'])
    assert.throws(() => C.parse(s));
  for (const p of [
    { bands: b },
    { source: 'others', bands: b },
    { source: 'custom' },
    { vary: 'both' },
    { kind: 'not-a-band' },
    { source: 'custom', bands: [1595, 3657] },
    { source: 'custom', bands: [2, 1, 0] },
    { source: 'custom', bands: [1, NaN, 3] },
    { source: 'custom', bands: [12, 12, 20001] },
    { source: 'custom', bands: [1, , ,] },
    { source: 'D2O' },
    { params: { depth: 2 } },
    [],
  ])
    assert.throws(() => C.fit(water, p));
  const d = I.prepare(water, opts, { vary: 'depth' });
  const a = I.prepare(water, opts, { vary: 'bend' });
  near(d.calibration.fit.params.bend, 1);
  near(a.calibration.fit.params.depth, 1);
  assert.notEqual(d.calibration.fit.params.depth, a.calibration.fit.params.depth);
});
test('时间轴保存校准输入，重开重算原参数轨迹，不信任报告中的读数', () => {
  const t = advance(paired(), 720);
  t.page.isotopeStudy.revealed = true;
  const before = I.report(t);
  const packet = clone(N.packet(t));
  assert.ok(!Object.hasOwn(packet.page.isotopeStudy, 'params'));
  packet.isotopeStudy.rows[5].B0 = 66;
  packet.isotopeStudy.calibration.params.depth = 2.8;
  packet.page.isotopeStudy.params = { depth: 2.8 };
  const restored = new N.Tape(N.restore(packet));
  assert.deepEqual(clone(I.report(restored).calibration), clone(before.calibration));
  const short = (n) => {
    restored.seek(n);
    const r = I.report(restored);
    assert.deepEqual(clone(r.rows), clone(before.rows.slice(0, n + 1)));
    assert.equal(r.calibration.measurement.nu, null);
  };
  short(40);
  short(320);
  restored.seek(720);
  near(I.report(restored).calibration.measurement.nu, before.calibration.measurement.nu);
  restored.seek(160);
  restored.change('手动移动', (w) => (D.byId(w, 4).x += 0.02));
  advance(restored, 30);
  const r = I.report(restored);
  assert.equal(r.edited, 160);
  assert.equal(r.rows.length, 160);
  assert.equal(r.calibration.measurement.nu, null);
  assert.deepEqual(clone(r.rows), clone(before.rows.slice(0, 160)));
  for (const edit of [
    (cfg) => (cfg.vary = 'depth'),
    (cfg) => (cfg.kind = 'harmonic'),
    (cfg) => (cfg.params = { depth: 3 }),
  ]) {
    const bad = clone(packet);
    edit(bad.page.isotopeStudy.calibration);
    assert.throws(() => N.restore(bad));
  }
});
test('校准双缸取同一 B 的两套势能，不受参考揭示和热容学习影响，峰值来自逐步记录', () => {
  const tape = advance(paired({ ...opts, stop: 30 }), 30);
  const setup = I.readPage(tape.page);
  tape.change('对照', (w) => G.installTwins(w, setup, {}, 'calibration'));
  const pair = G.twins(tape.now)[0];
  const [a, b] = [pair.A, pair.B].map((id) => D.byId(tape.now, id).spectralGas);
  assert.equal(pair.method, 'calibration');
  assert.deepEqual(a.ids, b.ids);
  assert.deepEqual(a.nuclides, b.nuclides);
  assert.deepEqual(a.spectrum, setup.calibration.base.arms[1].model.spectrum);
  assert.deepEqual(b.spectrum, setup.arms[1].model.spectrum);
  assert.notDeepEqual(a.spectrum, b.spectrum);
  assert.equal(G.sourceName(a), '校准前');
  assert.equal(G.sourceName(b), '校准后');
  advance(tape, 60);
  const r = I.report(tape);
  const device = r.devices[0],
    end = device.rows.at(-1);
  assert.equal(device.rows[0].deltaKPa, 0);
  near(device.rows[0].deltaMm, 0);
  near(end.deltaMm, 4.46604, 1e-5);
  near(end.deltaJ, 0.45279, 1e-5);
  near(device.peaks.deltaMm.value, 6.40446547, 1e-6);
  near(device.peaks.deltaMm.seconds, 2.4);
  for (const key of ['deltaMm', 'deltaJ', 'deltaK', 'deltaKPa']) {
    const p = device.peaks[key];
    near(Math.abs(p.value), Math.max(...device.rows.map((x) => Math.abs(x[key]))));
    near(p.value, device.rows.find((x) => x.frame === p.frame)[key]);
  }
  assert.ok(device.peaks.deltaKPa.value < 0);
  tape.page.isotopeStudy.trained = tape.page.isotopeStudy.revealed = true;
  const saved = new N.Tape(N.restore(clone(N.packet(tape))));
  assert.deepEqual(clone(I.report(saved).devices[0]), clone(device));
  saved.seek(39);
  const brief = I.report(saved).devices[0];
  assert.equal(brief.peaks.end, 39);
  assert.ok(brief.peaks.deltaMm.value < device.peaks.deltaMm.value);
  saved.seek(29);
  assert.deepEqual(I.report(saved).devices, []);
  assert.throws(() => I.run(water, { stop: 20 }, false, false, { source: 'calibration' }), /校准/);
  const old = I.prepare(water, { stop: 30 });
  const snapshot = clone(old.w);
  assert.throws(() => G.installTwins(old.w, old, {}, 'calibration'), /校准/);
  assert.deepEqual(clone(old.w), snapshot);
});
test('原参数光谱自校准时，零干预的位移、行程和做功差为零', () => {
  const bands = I.prepare(water, opts).arms[0].model.spectrum;
  const r = I.run(
    water,
    { ...opts, stop: 32 },
    true,
    false,
    { source: 'calibration' },
    { source: 'custom', bands },
  );
  near(r.calibration.params.depth, 1);
  near(r.calibration.params.bend, 1);
  for (const x of r.rows) near(x.B0, x.B, 1e-9);
  for (const x of r.devices[0].rows) {
    near(x.deltaJ, 0);
    near(x.deltaMm, 0, 1e-7);
  }
});
test('不同质量的负载、多个校准双缸和干预在报告中分别保留', () => {
  const t = advance(paired({ ...opts, stop: 20 }), 20);
  const setup = I.readPage(t.page);
  t.change('一', (w) => G.installTwins(w, setup, { mass: 22 }, 'calibration'));
  advance(t, 10);
  t.change('二', (w) => G.installTwins(w, setup, { mass: 50 }, 'calibration'));
  advance(t, 10);
  const r = I.report(t);
  assert.equal(r.devices.length, 2);
  const [fresh, old] = r.devices;
  assert.equal(fresh.rows.length, 11);
  assert.equal(old.rows.length, 21);
  assert.deepEqual(old.edits, [30]);
  assert.deepEqual(fresh.edits, []);
  assert.ok(fresh.rows[1].A.x < old.rows[1].A.x);
  const csv = I.csv(r).trim().split('\n');
  assert.equal(csv[0], 'step,fs,q_A_Angstrom,q_B_Angstrom,q_B_original_Angstrom');
  near(+csv[9].split(',')[4], r.rows[8].B0);
  assert.ok(I.describe(t).join(' ').includes('校准'));
  const broken = structuredClone(t.now);
  const cell = D.byId(broken, fresh.A);
  cell.spectralGas.fittedField = true;
  assert.equal(M.Law.valid(cell, broken.frame), false);
  assert.equal(G.twins(broken).length, 1);
});
test('自定义输入不会覆盖分子，工作流对格式、来源和参数的校验与界面一致', () => {
  const args = {
    ...request,
    stop: 30,
    learn: false,
    device: { source: 'calibration', observeSteps: 3 },
  };
  const blind = call('world_isotope', { ...args, reveal: false });
  const full = call('world_isotope', args);
  assert.deepEqual(blind.calibration.params, full.calibration.params);
  assert.deepEqual(blind.devices, full.devices);
  assert.deepEqual(blind.rows, full.rows);
  assert.equal(blind.calibration.maeAfter, null);
  assert.ok(full.calibration.maeAfter > 0);
  assert.equal(full.rows.length, 6);
  assert.equal(full.devices[0].rows.length, 4);
  assert.equal(full.devices[0].peaks.deltaKPa.frame <= 33, true);
  const original = call('world_isotope', { steps: 150, stop: 30 });
  assert.ok(!Object.hasOwn(original, 'calibration') && !Object.hasOwn(original.rows[0], 'B0'));
  const custom = call('world_isotope', {
    ...args,
    calibration: { source: 'custom', bands: [1600, 3657, 3756] },
  });
  assert.equal(custom.calibration.role, 'unverified');
  assert.notEqual(custom.calibration.params.bend, full.calibration.params.bend);
  for (const calibration of [
    { source: 'unknown' },
    { source: 'custom' },
    { source: 'custom', bands: [2, 1, 3] },
    { params: { depth: 3 } },
    { bands: [100] },
  ])
    assert.throws(() => call('world_isotope', { ...args, calibration }));
  assert.throws(() => call('world_isotope', { steps: 150, device: args.device }));
  assert.throws(() => call('world_isotope', { ...args, device: { source: 'guarded' } }), /learn/);
});
test('跨物质学习在原始势能上独立预测，不把相同的频率修正叠加到拟合场', () => {
  const fit = I.prepare(water, opts, {});
  const control = I.prepare(water, opts);
  const original = I.learn(control, null, true);
  const parallel = I.learn(fit, null, true);
  assert.deepEqual(parallel, original);
  const data = I.summarize(fit, { rows: [], edited: null }, true);
  near(data.calibration.cp.before, parallel.B.current.field);
  assert.ok(data.calibration.cp.series.length === 6);
  assert.ok(data.calibration.cp.maeAfter < data.calibration.cp.maeBefore);
  assert.notEqual(data.calibration.cp.after, parallel.B.current.field);
  const hidden = I.summarize(fit, { rows: [], edited: null }, false);
  assert.deepEqual(hidden.calibration.cp.series, []);
  assert.equal(hidden.calibration.cp.maeAfter, null);
  fit.study.trained = true;
  for (const method of ['field', 'guarded', 'learned']) {
    const w = structuredClone(fit.w);
    const cells = G.installTwins(w, fit, {}, method);
    const gas = D.byId(w, cells[1].cell).spectralGas;
    assert.equal(!!gas.fittedField, method === 'field');
    const expected = method === 'field' ? data.calibration.cp.after : parallel.B.current[method];
    near(M.Law.state(gas, 700).cp, expected, 1e-9);
  }
});
test('自填 B 的验证独立于训练、原生参考、双缸与热容学习，隐藏和导出都遵守揭示状态', () => {
  const arg = {
    steps: 150,
    mode: 0,
    stop: 42,
    learn: true,
    reveal: true,
    calibration: {},
    device: { source: 'calibration', observeSteps: 5 },
  };
  const observedB = [1200, 2620, 2900];
  const a = call('world_isotope', arg);
  const b = call('world_isotope', { ...arg, observedB });
  const hidden = call('world_isotope', { ...arg, observedB, reveal: false });
  const { external, ...rest } = b.calibration;
  assert.equal(external.source, 'player');
  assert.deepEqual(external.bands, observedB);
  assert.deepEqual(rest, a.calibration);
  assert.deepEqual(b.B, a.B);
  assert.deepEqual(b.devices, a.devices);
  assert.deepEqual(b.rows, a.rows);
  assert.deepEqual(b.learning, a.learning);
  assert.deepEqual(b.followup, a.followup);
  assert.equal(hidden.calibration.external, undefined);
  assert.deepEqual(hidden.rows, a.rows);
  near(external.maeAfter, b.B.spectrum.reduce((s, x, i) => s + Math.abs(x - observedB[i]), 0) / 3);
  assert.equal(I.calibrationCSV(b).trim().split('\n')[1].split(',')[6], '1200');
  assert.ok(!I.calibrationCSV(hidden).includes('player'));
  assert.throws(() => call('world_isotope', { steps: 150, observedB }));
  for (const item of [[2333], [1, 4, 2], ['500', 2000, 3000], [1, 2, 0], [1, 2, 3, 4], null])
    assert.throws(() => call('world_isotope', { ...arg, observedB: item }));
});
test('未知同位素也能输入测量对照，改动或清除对照只改变评估，不影响原始样本', () => {
  const tape = advance(paired({ target: [18, 1, 2], stop: 50 }), 50);
  const original = I.readPage(tape.page);
  const list = [1290, 2620, 3600];
  const before = I.report(tape, true);
  I.setObservation(original, list);
  list[0] = 55;
  const r = I.report(tape, true);
  assert.equal(r.calibration.maeAfter, null);
  assert.equal(r.B.reference, null);
  assert.equal(r.calibration.external.bands[0], 1290);
  assert.equal(r.calibration.cp.reference, null);
  assert.deepEqual(before.rows, r.rows);
  assert.deepEqual(before.calibration.params, r.calibration.params);
  assert.throws(() => I.setObservation(original, [123]));
  assert.equal(original.study.observedB[0], 1290);
  const raw = clone(N.packet(tape));
  const restored = new N.Tape(N.restore(raw));
  const hidden = I.report(restored);
  assert.equal(hidden.calibration.external, undefined);
  const revealed = I.report(restored, true);
  assert.deepEqual(revealed.calibration.external, r.calibration.external);
  const corrupted = clone(raw);
  corrupted.page.isotopeStudy.observedB = [10, 3];
  assert.throws(() => N.restore(corrupted));
  I.setObservation(I.readPage(restored.page), null);
  const cleared = I.report(restored, true);
  assert.equal(cleared.calibration.external, undefined);
  assert.deepEqual(clone(cleared.rows), clone(before.rows));
});
test('逐振型热容归因可相加，六温点热容导出在揭示前不会暴露参考', () => {
  const s = I.prepare(water, { ...opts, T: 700 }, {});
  const blind = I.summarize(s, { rows: [], edited: null }, false);
  const r = I.summarize(s, { rows: [], edited: null }, true);
  const cp = r.calibration.cp;
  near(cp.residual, 0, 1e-10);
  assert.deepEqual(cp.contributions, blind.calibration.cp.contributions);
  near(
    cp.contributions.reduce((sum, x) => sum + x.delta, 0),
    cp.after - cp.before,
    1e-10,
  );
  near(cp.contributions[0].delta, 0.811199, 0.000001);
  near(cp.contributions[1].delta, -0.140873, 0.000001);
  near(cp.contributions[2].delta, -0.137306, 0.000001);
  assert.equal(I.heatCSV(blind).trim().split('\n').length, 2);
  assert.ok(I.heatCSV(blind).trim().endsWith(',,,'));
  const grid = I.heatCSV({ ...r, learning: I.learn(s, null, true) })
    .trim()
    .split('\n');
  assert.equal(grid.length, 7);
  assert.equal(grid[3].split(',').length, 6);
  near(+grid[3].split(',')[3], cp.reference);
  const ch = I.run(specimen('methane'), { stop: 10, T: 1400 }, true, false, null, {});
  assert.equal(ch.calibration.cp.reference, null);
  assert.ok(ch.calibration.cp.contributions.some((x) => x.ambiguous));
  near(ch.calibration.cp.residual, 0, 1e-10);
});
