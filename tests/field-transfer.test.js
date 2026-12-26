'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js'),
  Q = D.chemistry;
const L = require('../src/live-chemistry-lab.js');
const N = require('../src/live-notebook.js');
const M = require('../src/live-modes.js');
const T = require('../src/live-transfer.js');
const I = require('../src/live-isotope.js');
const C = require('../src/live-calibration.js');
const X = require('../src/live-field-transfer.js');
const Heat = require('../src/live-calorimetry.js');
const request = require('../examples/World-Lab-v0.25-request.json');
const clone = (v) => JSON.parse(JSON.stringify(v));
const near = (a, b, tol = 1e-8) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < tol, a + ' != ' + b);
function specimen(name, n = 150, id = 1) {
  const w = L.scene(name);
  for (let i = 0; i < n; i++) D.step(w);
  return L.specimen(w, id);
}
const amino = specimen('amino'),
  water = specimen('water'),
  defaults = request.calibration;
function field(raw = amino, config = {}, options = {}) {
  return I.prepare(
    raw,
    { mode: 0, target: raw.atoms.map((a) => Q.Nu.light(a.k)), ...options },
    { ...defaults, ...config },
  );
}
function tape(s, n = 0) {
  const p = N.page('两种受力', s.w);
  p.isotopeStudy = s.study;
  p.structureTab = 'isotope';
  const t = new N.Tape(p);
  I.readPage(t.page);
  for (let i = 0; i < n; i++) t.advance();
  return t;
}
const report = (s, show = false) => I.summarize(s, { rows: [], edited: null }, show);
const paths = ['raw', 'field', 'learned'];

test('目标与移除的物质在训练、预测和隐藏报告中均不可读', () => {
  const originals = {},
    touched = new Set();
  let s, before;
  try {
    for (const key of ['bands', 'reference', 'url', 'shomate']) {
      const original = (originals[key] = T[key]);
      T[key] = (f, ...rest) => {
        assert.ok(!['H2O', 'CH4'].includes(f), key + ' 被提前读取 ' + f);
        touched.add(f);
        return original(f, ...rest);
      };
    }
    s = field(water, { omit: ['CH4'] });
    before = clone(report(s));
    const predicted = I.learn(s, null, false);
    assert.equal(predicted.B.current.actual, null);
    assert.deepEqual(predicted.B.rows, []);
  } finally {
    Object.assign(T, originals);
  }
  assert.ok(touched.has('NH3'));
  const { calibration: c, heating: h } = before;
  assert.equal(c.training.length, 8);
  for (const formulas of [
    c.training.map((d) => d.formula),
    c.transfer.donors.map((d) => d.formula),
    h.meta.thermalSources,
    h.meta.inner,
    h.meta.correction.sources.map((d) => d.formula),
  ]) {
    for (const f of ['H2O', 'CH4']) assert.ok(!formulas.includes(f));
  }
  assert.equal(before.B.reference, null);
  assert.equal(c.maeAfter, null);
  assert.equal(h.end.reference, null);
  assert.equal(h.summary, null);
  assert.equal(h.url, null);
  assert.ok(h.rows.every((r) => r.reference === null));
  assert.ok(
    Heat.csv(h)
      .trim()
      .split('\n')
      .slice(1)
      .every((x) => x.endsWith(',,,')),
  );
  assert.ok(!Heat.processCSV(h).includes('reference'));
  const after = clone(report(s, true));
  assert.equal(after.B.reference.bands[0], 1595);
  assert.equal(after.heating.summary.cp.count, 6);
  assert.equal(after.heating.summary.h.count, 5);
  assert.equal(after.heating.summary.s.count, 5);
  for (const k of paths) assert.deepEqual(after.heating.end[k], h.end[k]);
  assert.deepEqual(after.calibration.params, c.params);
  assert.deepEqual(clone(report(s)), before);
});

test('整种物质连同重核变体一起留出，换温度、激发和质量后训练结果不变', () => {
  const light = field(water),
    d2o = field(water, {}, { target: [16, 2, 2], T: 830, stop: 60, work: 0.001 });
  const a = light.calibration.fit,
    b = d2o.calibration.fit;
  assert.equal(a.transfer.liveControl, true);
  assert.equal(b.transfer.liveControl, false);
  assert.deepEqual(a.params, b.params);
  assert.deepEqual(
    a.transfer.donors.map((d) => d.fit),
    b.transfer.donors.map((d) => d.fit),
  );
  assert.equal(light.fit.heldOut, 'H2O');
  assert.ok(!light.fit.trainedOn.includes('H2O'));
  assert.equal(d2o.w.chem.control, undefined);
  assert.deepEqual(d2o.fit.beta, light.fit.beta);
  assert.deepEqual(report(d2o, true).B.reference.bands, [1178, 2671, 2788]);
  assert.equal(I.heating(d2o, undefined, true).naturalProxy, false);
});
test('四个库外场景各自成键并推演，训练库中没有新目标', () => {
  for (const [name, expected, bands] of [
    ['amino', 'NH2', 3],
    ['formyl', 'CHO', 3],
    ['monoxide', 'CO', 1],
    ['methylidyne', 'CH', 1],
  ]) {
    const raw = specimen(name),
      before = clone(raw);
    assert.equal(L.read(raw).group.formula, expected);
    const s = field(raw),
      r = report(s, true);
    assert.deepEqual(clone(raw), before);
    assert.equal(r.B.formula, expected);
    assert.equal(r.B.spectrum.length, bands);
    assert.equal(r.B.reference.bands.length, bands);
    assert.equal(r.heating.meta.outside, true);
    assert.equal(r.calibration.transfer.donors.length, 10);
    assert.ok(!X.library.includes(expected));
    assert.ok(!s.fit.trainedOn.includes(expected));
    assert.ok(Number.isFinite(r.calibration.maeAfter));
    assert.ok(r.heating.end.reference);
  }
});
test('缺少兼容受力样本时保留原参数，缺少第二种热容训练物时停用热修正', () => {
  for (const name of ['formaldehyde', 'nitrogen']) {
    const s = field(specimen(name));
    const f = s.calibration.fit;
    assert.deepEqual(f.params, f.original);
    assert.ok(f.transfer.donors.every((d) => d.stretchWeight === 0 && d.angleWeight === 0));
  }
  const s = field(amino, { omit: X.library.filter((f) => f !== 'H2O') });
  assert.equal(s.fit, undefined);
  const h = I.heating(s);
  assert.deepEqual(h.meta.thermalSources, []);
  assert.deepEqual(h.meta.correction.sources, []);
  assert.deepEqual(h.end.field, h.end.learned);
  assert.throws(() => field(amino, { omit: X.library.slice() }), /没有可用/);
});
test('材料行严格拒绝目标、重复、错误长度、未知来源和被剔除的数据', () => {
  const row = { formula: 'H2O', bands: [1500, 3640, 3670] };
  for (const bad of [
    { data: [row] },
    { omit: ['H2O'] },
    { data: [{ ...row, formula: 'D2O' }] },
    { data: [{ formula: 'NH3', bands: [1000] }] },
    { data: [{ formula: 'O2', bands: [1532], cp: 20 }] },
    { pool: 'core', omit: ['CH2O'] },
    { pool: 'all' },
    { omit: ['O2', 'O2'] },
    { data: [{ formula: 'O2', bands: [1556] }], omit: ['O2'] },
    {
      data: [
        { formula: 'O2', bands: [1556] },
        { formula: 'O2', bands: [1550] },
      ],
    },
    { data: [{ formula: 'O2', bands: [NaN] }] },
    { bands: [1200] },
  ])
    assert.throws(() => field(water, bad));
  assert.throws(() => X.parse('O2=1000', C.parse));
  assert.throws(() => field(amino, { data: X.parse('H2O,1500,1000,1000', C.parse) }));
  assert.throws(() => field(specimen('oxygen'), { vary: 'bend' }), /双原子/);
});
test('自填训练光谱只影响本次拟合，改动报告不能污染后续缓存', () => {
  const data = X.parse('H2O,1500,3640,3670\r\nNH3,910,1500,1500,3100,3200,3200', C.parse);
  const x = field(),
    pristine = clone(x.calibration.fit),
    modified = field(amino, { data });
  const f = modified.calibration.fit;
  assert.notDeepEqual(f.params, x.calibration.fit.params);
  assert.deepEqual(f.training.find((d) => d.formula === 'NH3').bands, data[1].bands);
  assert.deepEqual(
    f.transfer.donors.filter((d) => d.custom).map((d) => d.formula),
    ['H2O', 'NH3'],
  );
  assert.ok(
    I.heating(modified).meta.correction.sources.every((d) => !['NH3', 'H2O'].includes(d.formula)),
  );
  data[0].bands[0] = 1;
  assert.equal(f.request.data[0].bands[0], 1500);
  x.calibration.fit.training[0].bands[0] = 1;
  x.calibration.fit.transfer.donors[0].shape.chargeH = 100;
  assert.deepEqual(clone(field().calibration.fit), pristine);
});
test('只改一个方向时另一个方向权重为零，玩家原来的强度按比例保留', () => {
  const raw = clone(amino);
  raw.settings.depth = 1.25;
  raw.settings.bend = 0.9;
  const s = field(raw),
    f = s.calibration.fit,
    original = field().calibration.fit;
  near(f.params.depth, 1.25 * original.params.depth);
  near(f.params.bend, 0.9 * original.params.bend);
  const d = field(raw, { vary: 'depth' }).calibration.fit;
  near(d.params.bend, 0.9);
  assert.ok(d.transfer.donors.every((x) => !x.angleWeight));
  const a = field(raw, { vary: 'bend' }).calibration.fit;
  near(a.params.depth, 1.25);
  assert.ok(a.transfer.donors.every((x) => !x.stretchWeight));
});
test('逐个删样本重新求振型和热容，贡献与独立训练一致', () => {
  const r = report(field());
  const fit = r.calibration;
  for (const row of fit.transfer.donors) {
    const fresh = field(amino, { omit: [row.formula] });
    assert.deepEqual(fresh.calibration.fit.params, row.omitted);
    near(report(fresh).B.gas.cp, row.cpWithout, 1e-6);
    near(row.cpWithout - fit.cp.after, row.deltaCp, 1e-7);
  }
  for (const k of ['stretchWeight', 'angleWeight']) {
    const total = fit.transfer.donors.reduce((a, d) => a + d[k], 0);
    assert.ok(total > 0 && total < 1);
  }
});
test('隐藏目标的额外观测不会回灌到学习器，未知同位素不套用常规参考', () => {
  const s = field(water, {}, { target: [18, 1, 1] });
  const r = clone(report(s, true));
  assert.equal(r.B.reference, null);
  assert.equal(r.heating.summary, null);
  assert.equal(r.heating.end.reference, null);
  I.setObservation(s, [500, 1700, 1900]);
  assert.ok(!Object.hasOwn(report(s).calibration, 'external'));
  const view = clone(report(s, true));
  assert.deepEqual(r.heating, view.heating);
  assert.deepEqual(r.calibration.params, view.calibration.params);
  assert.deepEqual(view.calibration.external.bands, [500, 1700, 1900]);
});

test('同一世界两组分子独立受力，测得的不同周期来自真实时间步', () => {
  const s = field(),
    f = s.calibration.fit,
    w = s.w;
  assert.ok(Q.valid(w));
  assert.deepEqual(w.chem.control.ids, s.arms[0].model.ids);
  for (const k of ['depth', 'bend']) {
    near(L.specimen(w, 1).settings[k], f.original[k]);
    near(L.specimen(w, 4).settings[k], f.params[k]);
  }
  const t = tape(s, 720),
    r = I.report(t, false);
  assert.deepEqual(r.A.nuclides, r.B.nuclides);
  assert.ok(r.rows.every((q) => q.A === q.B0));
  assert.ok(r.rows.some((q) => Math.abs(q.A - q.B) > 1e-4));
  assert.ok(r.A.measurement.nu > 1700 && r.B.measurement.nu < 1500);
  near(r.A.measurement.nu, r.A.nu, 4);
  near(r.B.measurement.nu, r.B.nu, 4);
  assert.deepEqual(r.calibration.measurement, r.A.measurement);
  assert.ok(t.now.chem.control);
});
test('对照限定原子集合，跨组分子需先统一，删除原子和手调势能都能退出对照', () => {
  const { w } = field();
  assert.equal(Q.settingsFor(w, [1, 4]).depth, Q.params(w).depth);
  assert.throws(() => Q.settingsFor(w, [1, 4], true), /统一/);
  for (const ids of [[1, 1, 3], [1, 2, 999], null]) {
    const bad = structuredClone(w);
    bad.chem.control.ids = ids;
    assert.equal(Q.valid(bad), false);
  }
  const snapshot = N.snapshot(w);
  snapshot.chem.control.ids[0] = 6;
  assert.equal(w.chem.control.ids[0], 1);
  const changed = structuredClone(w);
  Q.configure(changed, { drag: 0.03 });
  assert.ok(changed.chem.control);
  Q.configure(changed, { depth: 1.13 });
  assert.equal(changed.chem.control, undefined);
  D.remove(w, 1);
  assert.equal(w.chem.control, undefined);
});
test('回溯重演保留分组与玩家热量，只相信输入，拒绝伪造起始受力', () => {
  const s = field();
  I.setHeating(s, { ...request.heating, heat: -55 });
  const t = tape(s, 240);
  t.page.isotopeStudy.revealed = true;
  const before = clone(I.report(t));
  const packet = clone(N.packet(t));
  packet.isotopeStudy.heating.end.learned.endT = 1;
  packet.isotopeStudy.calibration.transfer.donors[0].cpWithout = 200;
  packet.isotopeStudy.rows[30].A = 999;
  const fresh = new N.Tape(N.restore(packet));
  const restored = clone(I.report(fresh));
  assert.deepEqual(restored.heating, before.heating);
  assert.equal(restored.heating.request.heat, -55);
  assert.deepEqual(restored.rows, before.rows);
  assert.deepEqual(restored.calibration.transfer, before.calibration.transfer);
  const bad = clone(packet);
  bad.page.edits[0].state.chem.control.depth = 1.21;
  assert.throws(() => N.restore(bad));
  fresh.seek(70);
  const short = I.report(fresh);
  assert.deepEqual(clone(short.rows), before.rows.slice(0, 71));
  fresh.change('改变受力', (w) => Q.clearControl(w));
  fresh.advance();
  const edited = I.report(fresh);
  assert.equal(edited.edited, 70);
  assert.equal(edited.rows.length, 70);
});
test('温度分段解析积分与独立数值积分吻合，跨越氧和 NH 的分支仍可逆', () => {
  for (const f of ['O2', 'NH', 'H2O']) {
    const tab = { coefficients: (t) => T.shomate(f, t) };
    const ab = Heat.referencePath(tab, 550, 950),
      ba = Heat.referencePath(tab, 950, 550);
    let h = 0,
      s = 0;
    for (let i = 0; i < 4000; i++) {
      const t = 550 + (i + 0.5) * 0.1,
        cp = T.reference(f, t);
      h += cp * 0.1;
      s += (cp * 0.1) / t;
    }
    near(ab.h, h, 1e-5);
    near(ab.s, s, 1e-6);
    near(ab.h, -ba.h);
    near(ab.s, -ba.s);
    near(ab.cp, T.reference(f, 950));
    assert.equal(Heat.referencePath(tab, 450, 650), null);
  }
});
test('热容残差连续过渡，积分导数在温区交界等于本地 Cp 和 Cp/T', () => {
  const corrections = [-0.7, 1, -2, 3.5, 1.75, -1.9];
  const path = (a, b) => Heat.residualPath(corrections, a, b);
  for (const t of [300, 400, 460, 500, 600, 810, 925, 1000, 1075, 1100, 1400]) {
    const d = 1e-3,
      cp = path(310, t).cp,
      a = path(310, t - d),
      b = path(310, t + d);
    near((b.h - a.h) / (2 * d), cp, 3e-5);
    near((b.s - a.s) / (2 * d), cp / t, 1e-7);
    if (t <= 400 || t >= 1100) near(cp, 0);
  }
});
test('校正后的 ΔH 与 ΔS 由同一 Cp 曲线积分，路径可分段相加', () => {
  for (const name of ['amino', 'formyl', 'monoxide', 'oxygen', 'water']) {
    const x = Heat.prepare(field(specimen(name)));
    for (const f of Object.values(x.paths)) {
      for (const temp of [375, 580, 725, 990, 1160]) {
        const d = 0.001,
          p = f(380, temp),
          lo = f(380, temp - d),
          hi = f(380, temp + d);
        near((hi.h - lo.h) / (2 * d), p.cp, 2e-6);
        near((hi.s - lo.s) / (2 * d), p.cp / temp, 1e-8);
      }
      for (const k of ['h', 's']) near(f(350, 1190)[k], f(350, 727)[k] + f(727, 1190)[k], 1e-7);
    }
  }
});
test('三条预测与参考的吸热、放热、零干预均满足能量方程和双向求解', () => {
  const model = Heat.prepare(field());
  const args = { initial: 700, pressure: 100, mmol: 20 };
  for (const heat of [-100, 0, 150]) {
    const first = Heat.predict(model, { ...args, heat }, true);
    for (const [k, x] of Object.entries(first.end)) {
      assert.ok(x);
      near(x.heat, heat);
      near(x.heat, x.work + x.deltaU);
      near(x.work, args.pressure * x.deltaL);
      near(x.heat, (args.mmol * x.deltaH) / 1000);
      near(x.cp - x.cv, M.Law.R);
      near(x.gamma, x.cp / x.cv);
      near(x.closure, 0);
      assert.equal(Math.sign(x.endT - args.initial), Math.sign(heat));
      const back = Heat.predict(model, { ...args, endT: x.endT }, true).end[k];
      near(back.heat, heat);
      const rev = Heat.predict(model, { ...args, initial: x.endT, heat: -heat }, true).end[k];
      near(rev.endT, args.initial);
      near(rev.deltaS, -x.deltaS);
    }
  }
});
test('同量理想气体压强加倍体积减半，同时加倍气量和热量则温度不变', () => {
  const x = field();
  const exec = (opts) => I.heating(x, { ...request.heating, ...opts }, true).end;
  const a = exec({}),
    b = exec({ pressure: 202.65 }),
    c = exec({ mmol: 40, heat: 300 });
  for (const k of Object.keys(a)) {
    near(a[k].endT, b[k].endT);
    near(a[k].finalL, 2 * b[k].finalL);
    near(a[k].work, b[k].work);
    near(a[k].endT, c[k].endT);
    near(2 * a[k].work, c[k].work);
    near(2 * a[k].deltaU, c[k].deltaU);
  }
});
test('超出参考区间保留计算、明确缺测，过大热量拒绝且不改前一输入', () => {
  const s = field(),
    current = clone(s.study.heating);
  const out = I.heating(s, { ...current, initial: 1100 }, true);
  assert.ok(out.outside);
  assert.equal(out.end.reference, null);
  assert.ok(out.summary.cp.count === 6);
  assert.ok(out.end.field.endT > 1100);
  for (const bad of [
    null,
    {},
    { endT: 700 },
    { heat: 0, endT: 500 },
    { heat: 1, ambient: 500 },
    { heat: NaN },
    { mmol: 0 },
    { pressure: Infinity },
    { initial: 40 },
    { mmol: 1, heat: 5000 },
    { mmol: 1, heat: -2000 },
  ]) {
    assert.throws(() =>
      I.setHeating(s, bad && Object.keys(bad).length ? { ...current, ...bad } : bad),
    );
    assert.deepEqual(clone(s.study.heating), current);
  }
});
test('导出同一过程的三条预测、逐温点和揭示后的参考曲线，未填输入留空', () => {
  const s = field();
  const q = { mmol: 12, pressure: 120, initial: 550, endT: 885 };
  const result = I.setHeating(s, q);
  assert.equal(result.end.reference, null);
  const r = I.heating(s, undefined, true);
  for (const [csv, n] of [
    [Heat.processCSV(result), 4],
    [Heat.processCSV(r), 5],
    [Heat.csv(r), 7],
  ]) {
    const rows = csv
      .trim()
      .split('\n')
      .map((x) => x.split(','));
    assert.equal(rows.length, n);
    assert.ok(rows.every((x) => x.length === rows[0].length));
    assert.ok(!/NaN|undefined|null|Infinity/.test(csv));
  }
  assert.ok(Heat.processCSV(r).includes('learned,550,120,12,,885,885,'));
});

test('推荐依据只来自训练覆盖，揭示后继续保留两个结果', () => {
  const s = field(),
    a = I.heating(s),
    b = I.heating(s, undefined, true);
  assert.equal(a.meta.recommended, 'field');
  assert.equal(a.meta.support.modes, 3);
  assert.equal(a.meta.support.coverage.filter((q) => q.modes === 3).length, 1);
  assert.deepEqual(a.meta, b.meta);
  assert.notEqual(a.end.learned.endT, a.end.field.endT);
  assert.equal(I.heating(field(specimen('methane'))).meta.recommended, 'learned');
});
test('定压终温和逆求热量随逐项删样本复算，当前输入改变后不使用预制敏感度', () => {
  const s = field();
  for (const cmd of [{ heat: 125 }, { endT: 523 }]) {
    const q = { initial: 670, mmol: 17, pressure: 150, ...cmd };
    const h = I.heating(s, q);
    assert.equal(h.sensitivity.length, 10);
    const base = h.sensitivity.find((x) => x.formula === 'NH3');
    const retry = I.heating(field(amino, { omit: ['NH3'] }), q);
    for (const key of ['endT', 'heat', 'cp']) near(base[key], retry.end.field[key], 1e-5);
  }
});

test('新碳氢样本只在揭示后读取不同的平衡角，同时保留初始预测', () => {
  const before = require('../examples/World-Lab-v0.25-forecast.json');
  for (const [i, [name, theta, count]] of [
    ['methylene', 135.5, 1],
    ['methyl', 120, 3],
  ].entries()) {
    const s = field(specimen(name)),
      held = report(s),
      score = report(s, true),
      f = before.outputs[i];
    assert.equal(held.calibration.geometry.url, null);
    assert.equal(held.calibration.geometry.note, null);
    assert.ok(held.calibration.geometry.rows.every((x) => x.reference == null && x.delta == null));
    const r = score.calibration.geometry.rows.find((x) => x.key === 'HCH');
    assert.equal(r.reference, theta);
    assert.equal(r.count, count);
    near(r.value, 109.47, 0.001);
    near(r.delta, r.value - theta, 1e-8);
    assert.ok(score.calibration.geometry.note.includes('H–C–H'));
    assert.ok(!score.calibration.training.some((x) => x.formula === f.formula));
    assert.equal(held.heating.meta.recommended, f.route);
    near(held.heating.end[f.route].endT, f.endT[f.route], 1e-5);
    assert.deepEqual(score.B.spectrum, held.B.spectrum);
    assert.deepEqual(score.heating.end[f.route], held.heating.end[f.route]);
  }
});
test('混合键和同位素分别匹配连接关系，不跨物质套用角度和键长', () => {
  const r = report(field(specimen('formyl')), true).calibration.geometry.rows;
  assert.deepEqual(r.map((x) => x.key).sort(), ['CH', 'CO', 'HCO']);
  near(r.find((x) => x.key === 'HCO').reference, 119.5);
  const d = report(field(water, {}, { target: [16, 2, 2] }), true);
  assert.equal(d.calibration.geometry.url, null);
  assert.ok(d.calibration.geometry.rows.every((x) => x.reference === null));
  assert.ok(d.B.reference);
});
