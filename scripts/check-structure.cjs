'use strict';
// Inputs are the two published requests and editable particle initial conditions.
// Re-run each solver. Saved tables are compared only after calculations finish.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const D = require('../src/live-dynamics.js'),
  L = require('../src/live-chemistry-lab.js'),
  N = require('../src/live-notebook.js');
const M = require('../src/live-modes.js'),
  T = require('../src/live-transfer.js'),
  G = require('../src/live-thermal-bridge.js');
const Q = D.chemistry,
  F = Q.Fiber;
const { call } = require('../design/interfaces.cjs');
const req = require('../examples/World-Lab-v0.22-request.json'),
  collision = require('../examples/World-Lab-v0.22-exchange-request.json');
const write = process.argv.includes('--write');
const root = path.join(__dirname, '..');
const round = (v, d = 8) => (typeof v === 'number' ? Number(v.toFixed(d)) : (v ?? ''));
function equal(x, y, key = '') {
  if (x === y) return;
  if (typeof x === 'number' && typeof y === 'number') {
    assert.ok(Math.abs(x - y) < 3e-6 * Math.max(1, Math.abs(x)), key + ' ' + x + ' / ' + y);
    return;
  }
  if (x && y && typeof x === 'object' && typeof y === 'object') {
    assert.deepEqual(Object.keys(y), Object.keys(x), key);
    for (const k of Object.keys(x)) equal(x[k], y[k], key + '/' + k);
    return;
  }
  assert.equal(y, x, key);
}
function verify(name, value) {
  const fig = name.endsWith('.svg'),
    csv = name.endsWith('.csv');
  const file = path.join(root, fig ? 'docs/' + name : 'examples/World-Lab-v0.22-' + name);
  const raw = fig
    ? value
    : csv
      ? value.map((row) => row.map((v) => round(v)).join(',')).join('\n') + '\n'
      : JSON.stringify(value, null, 2) + '\n';
  if (write) fs.writeFileSync(file, raw, 'utf8');
  const disk = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  if (raw === disk) return;
  if (fig) throw Error('图表数据发生变化，需复核 ' + name);
  const parse = csv
    ? (txt) =>
        txt
          .trim()
          .split('\n')
          .map((row) => row.split(',').map((v) => (v !== '' && Number.isFinite(+v) ? +v : v)))
    : JSON.parse;
  equal(parse(raw), parse(disk), name);
}
function make(name, opts = {}) {
  const p = N.page('实验复查 · ' + L.starts[name], L.scene(name, 0, opts));
  Object.assign(p, {
    level: 'atom',
    macroStarter: name,
    rate: 1,
    running: false,
    selected: name === 'exchange' ? 2 : p.selected,
  });
  return new N.Tape(p);
}
function advance(t, n) {
  while (t.page.frame < n) t.advance();
  return t;
}
function save(name, t) {
  const bundle = JSON.parse(JSON.stringify({ version: N.version, page: t.page }));
  const copy = new N.Tape(N.restore(bundle));
  equal(JSON.parse(JSON.stringify(t.now)), JSON.parse(JSON.stringify(copy.now)), name);
  verify(name + '.json', bundle);
}
const real = call('world_structure', req);
const fixture = real.fiber;
const gas = real.thermal;
const exchange = call('world_structure', collision);
const speeds = [collision.speed, 0.065];
const pathRows = [
  [
    'speed_A_fs',
    'step',
    'time_fs',
    'OH_A',
    'HN_A',
    'OH_order',
    'HN_order',
    'OH_link',
    'HN_link',
    'competing',
    'two_eV',
    'three_eV',
    'potential_eV',
    'kinetic_eV',
    'Fx_H_eV_A',
    'Fy_H_eV_A',
    'Fz_H_eV_A',
    'events',
  ],
];
const runs = speeds.map((speed) => {
  const t = make('exchange', { ...collision, speed }),
    points = [],
    events = [];
  for (let i = 0; i <= collision.steps; i++) {
    if (i) t.advance();
    const w = t.now,
      f = Q.reactionPoint(w, D.inspectChem(w)),
      [o, h, n] = w.bodies;
    const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    const oh = f.pairs.find((p) => p.id === '1/2'),
      hn = f.pairs.find((p) => p.id === '2/3');
    const types = f.events.map((e) => e.type);
    const force = f.atoms[1].force;
    pathRows.push([
      speed,
      i,
      i * D.DT,
      distance(o, h),
      distance(h, n),
      oh?.effective || 0,
      hn?.effective || 0,
      +!!oh?.linked,
      +!!hn?.linked,
      f.competitions.length,
      f.correction.pair,
      f.correction.three,
      f.energy.total,
      f.energy.kinetic,
      force.x,
      force.y,
      force.z,
      types.join('+'),
    ]);
    points.push([distance(o, h), distance(h, n)]);
    events.push(...types.map((type) => ({ type, frame: i })));
    if (speed === collision.speed && i % collision.every === 0) {
      const x = exchange.frames[i / collision.every];
      equal(x.energy.total, f.energy.total);
      equal(x.correction.three, f.correction.three);
    }
  }
  save(speed === collision.speed ? 'exchange' : 'control', t);
  return { points, events };
});
assert.deepEqual(
  runs[0].events.map((e) => e.type),
  ['bond', 'cleave', 'bond', 'swap'],
);
assert.deepEqual(
  runs[1].events.map((e) => e.type),
  ['bond'],
);
verify('exchange.csv', pathRows);
const constants = (state) => {
  const data = Q.reactionPoint(state, D.inspectChem(state));
  return [data.energy.combined, data.momentum];
};
const w = L.scene('exchange');
Q.configure(w, { drag: 0 });
const [e0, p0] = constants(w);
let drift = 0,
  dp = 0;
for (let i = 0; i < 420; i++) {
  D.step(w);
  const [e, p] = constants(w);
  drift = Math.max(drift, Math.abs(e - e0));
  dp = Math.max(dp, ...['x', 'y', 'z'].map((k) => Math.abs(p[k] - p0[k])));
}
assert.ok(drift < 6e-5 && dp < 1e-8);
const valence = [
  [
    'sample',
    'step',
    'formula',
    'ids',
    'orbitals',
    'electrons',
    'partial_occupancy',
    'gap_eV',
    'charge_e',
    'dipole_eA',
    'modes',
    'nu_cm-1',
  ],
];
const fiber = [
  [
    'sample',
    'step',
    'formula',
    'a',
    'b',
    'molecule_N_m',
    'connector_N_m',
    'compliance_GPa_modulus',
    'two_sided_GPa_modulus',
    'difference_pct',
    'relaxed_MPa',
    'linear_MPa',
    'density_kg_m3',
    'wave_m_s',
  ],
];
const sample = (preset, stop, id) => {
  const tape = advance(make(preset), stop),
    w = tape.now;
  id ??= w.bodies[0].id;
  const q = Q.valence(w, D.inspectChem(w), id),
    m = M.calculate(w, id);
  const r = M.testFiber(w, m);
  assert.ok(Math.abs(r.errorPct) < 0.002);
  valence.push([
    preset,
    stop,
    m.formula,
    q.ids.join('/'),
    q.dimension,
    q.electrons,
    +q.open,
    q.gap,
    q.net,
    q.dipoleEA,
    m.spectrum.length,
    m.spectrum.map((x) => round(x, 4)).join('|'),
  ]);
  fiber.push([
    preset,
    stop,
    m.formula,
    r.gauge.a,
    r.gauge.b,
    r.gauge.spring,
    r.gauge.joint,
    r.inferred.modulus,
    r.measured,
    r.errorPct,
    r.actual.stress,
    r.inferred.stress,
    r.inferred.density,
    r.inferred.sound,
  ]);
  return m;
};
const base = Object.values(T.standards).map((p) => sample(p, 180));
const outside = [
  sample('formaldehyde', 150),
  sample('exchange', 20, 2),
  sample('exchange', 280, 2),
  sample('dihydrogen', 150, 5),
];
verify('spectrum.csv', valence);
verify('elastic.csv', fiber);
const cpRows = [
  [
    'cohort',
    'target',
    'train_only',
    'T_K',
    'field_J_molK',
    'learned_J_molK',
    'NIST_J_molK',
    'field_error',
    'learned_error',
    'improved',
    'extra_holdout_min',
    'extra_holdout_max',
    'source',
  ],
];
const vibrationRows = [
  [
    'cohort',
    'target',
    'rank',
    'field_cm-1',
    'learned_cm-1',
    'fundamental_cm-1',
    'harmonic_cm-1',
    'source',
  ],
];
function folds(group, models) {
  const study = T.evaluate(models);
  for (const [i, r] of study.folds.entries()) {
    assert.ok(!r.trainedOn.includes(r.formula));
    const m = models[i],
      fit = T.fit(m);
    const spectral = T.spectralCheck(m, fit);
    assert.equal(spectral.rows.length, m.modes.length);
    for (const x of spectral.rows)
      vibrationRows.push([
        group,
        r.formula,
        x.rank,
        x.field,
        x.learned,
        x.fundamental,
        x.harmonic,
        spectral.source,
      ]);
    for (const row of r.rows) {
      const v = T.predict(m, fit, row.T).variation.map((o) => o.cp);
      cpRows.push([
        group,
        r.formula,
        r.trainedOn.join('|'),
        row.T,
        row.field,
        row.learned,
        row.actual,
        row.fieldError,
        row.learnedError,
        +(Math.abs(row.learnedError) < Math.abs(row.fieldError)),
        Math.min(...v),
        Math.max(...v),
        row.source,
      ]);
    }
  }
  return study;
}
const core = folds('leave-one-out', base),
  challenge = folds('additional', outside);
verify('cp.csv', cpRows);
assert.equal(vibrationRows.length, 34);
verify('vibrations.csv', vibrationRows);
const scene = advance(make('water'), 150);
const m = M.calculate(scene.now, 1),
  fit = T.fit(m);
scene.page.materialStudy = G.record(L.specimen(scene.now, 1), m, fit, true, 700, 101.325);
const cup = [
  [
    'step',
    'elapsed_s',
    'source',
    'T_K',
    'volume_L',
    'pressure_kPa',
    'cp_J_molK',
    'gamma',
    'density_kg_m3',
    'sound_m_s',
    'bulk_kPa',
    'stroke_m',
    'speed_m_s',
    'gas_J',
    'net_J',
  ],
];
const { T: temp, amount, volume, outside: external, mass } = req.thermal;
scene.change('频谱 → 双缸', (w) =>
  G.install(w, m, { T: temp, amount, volume, outside: external, mass }, fit),
);
const temperatures = [];
for (const pair of gas.cells) {
  const rows = G.readings(scene.now);
  equal(rows, pair);
  temperatures.push(rows.map((r) => r.T));
  for (const r of rows) {
    const g = D.byId(scene.now, r.cell).spectralGas;
    const deltaU = amount * 0.001 * (M.Law.state(g, temp).internal - M.Law.state(g, r.T).internal);
    equal(r.work, deltaU);
    cup.push([
      r.at,
      r.seconds,
      r.source,
      r.T,
      r.volume,
      r.pressure,
      r.cp,
      r.gamma,
      r.density,
      r.sound,
      r.bulk,
      r.x,
      r.v,
      r.work,
      r.net,
    ]);
  }
  if (pair !== gas.cells.at(-1)) scene.advance();
}
save('pistons', scene);
verify('pistons.csv', cup);
const bar = advance(make('water'), 150);
const values = M.calculate(bar.now, 1);
bar.change('平衡态装夹', (w) =>
  M.mount(w, values, req.fiber.pair, { joint: req.fiber.joint, strain: req.fiber.strain }),
);
const force = [
  [
    'step',
    'elapsed_fs',
    'strain_pct',
    'span_A',
    'stress_MPa',
    'linear_MPa',
    'force_N',
    'connector_eV',
  ],
];
const stresses = [];
for (let i = 0; i <= 360; i++) {
  if (i) bar.advance();
  if (i === 180) bar.change('压缩至 −0.25%', (w) => M.adjust(w, { strain: -0.25 }));
  const g = bar.now.chem.gauge,
    r = F.read(bar.now),
    theory = F.predict(g);
  if (i < fixture.trace.length) equal(r, fixture.trace[i]);
  force.push([r.frame, i * D.DT, g.strain, r.span, r.stress, theory.stress, r.force, r.energy]);
  stresses.push([r.stress, theory.stress]);
}
save('fiber', bar);
verify('stress.csv', force);
const final = gas.cells.at(-1);
console.log('Exchange and control', JSON.stringify(runs.map((o) => o.events)));
console.log('420 undamped steps, maximum |dE|', drift, 'eV, maximum |dp|', dp);
console.table(
  [...core.folds, ...challenge.folds].map((f) => ({
    formula: f.formula,
    field: round(f.summary.field, 5),
    learned: round(f.summary.learned, 5),
    wins: f.summary.wins,
  })),
);
console.log('Core', JSON.stringify(core.summary), 'Additional', JSON.stringify(challenge.summary));
console.log(
  'Pistons at 1 s',
  final.map((f) => [f.T, f.work]),
  'Tensile modulus (GPa)',
  fixture.inferred.modulus,
  fixture.measured,
);

// This report graph is rendered directly from the same traces checked above.
// The live laboratory uses Canvas and the integrator, never this file.
function diagram() {
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1100 742" role="img" aria-label="世界实验室实算复验。三体换键、跨物质误差、气缸温差和试样应力。"><rect width="1100" height="742" rx="20" fill="#0e1925"/><g font-family="'Microsoft YaHei','Noto Sans CJK SC',sans-serif">`,
  ];
  const light = '#ecf4f8',
    dim = '#a1bbcc',
    green = '#6ce2c2',
    orange = '#ffb97c',
    purple = '#bfabff';
  function label(x, y, s, size = 15, color = light, weight = 400, anchor = 'start') {
    out.push(
      `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}" text-anchor="${anchor}">${s}</text>`,
    );
  }
  function line(x, y, u, v, color = '#304654', dash = '') {
    out.push(
      `<path d="M${x} ${y}L${u} ${v}" stroke="${color}" stroke-width="1.25" stroke-dasharray="${dash || 'none'}"/>`,
    );
  }
  function panel(x, y, w, h, title, note) {
    out.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" stroke="#2b4354" fill="#142535"/>`,
    );
    label(x + 22, y + 35, title, 21, light, 650);
    label(x + 22, y + 63, note, 15, dim);
  }
  function plot(x, y, w, h, rows, from, to, ticks, colors) {
    const Y = (v) => y + h - ((v - from) * h) / (to - from);
    for (const v of ticks) {
      const py = round(Y(v), 1);
      line(x, py, x + w, py, '#36505e', v === 0 ? '' : '4 4');
      label(x - 10, py + 5, v, 13, dim, 400, 'end');
    }
    colors.forEach((color, k) => {
      const points = rows
        .map((r, i) => [round(x + (i * w) / (rows.length - 1), 1), round(Y(r[k]), 1)].join(','))
        .join(' ');
      out.push(
        `<polyline points="${points}" stroke="${color}" fill="none" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
      );
    });
  }
  label(30, 49, 'World Lab', 29, green, 700);
  label(216, 49, '一个微观状态，可以推出哪些可测的量？', 23, light, 600);
  label(1064, 49, 'v0.22    /    实算复查', 16, dim, 500, 'end');
  panel(
    28,
    80,
    550,
    291,
    '01    氢原子更换成键伙伴',
    '氮入射 0.090 Å/fs    ·    第 199 步断键，第 206 步成键',
  );
  plot(91, 165, 457, 130, runs[0].points, 0, 3.25, [0, 1, 2, 3], [green, orange]);
  line(round(91 + (457 * 206) / 280, 1), 165, round(91 + (457 * 206) / 280, 1), 295, purple, '3 4');
  label(91, 316, '0 fs', 13, dim);
  label(548, 316, '28 fs', 13, dim, 500, 'end');
  label(52, 348, 'O–H 距离 / Å', 14, green, 600);
  label(191, 348, 'H–N 距离 / Å', 14, orange, 600);
  label(550, 348, '0.065 对照仍为 O–H', 14, dim, 400, 'end');
  panel(
    598,
    80,
    474,
    291,
    '02    跨物质预测的得失',
    '定压摩尔热容的平均绝对误差    ·    J/(mol·K)',
  );
  label(622, 183, '原始力场', 14, orange, 600);
  label(772, 183, '学习校正', 14, green, 600);
  for (const [i, a] of [core, challenge].entries()) {
    const y = 215 + i * 70;
    label(622, y, i ? '额外 4 种' : '逐种留出', 16, light, 600);
    label(622, y + 22, a.summary.wins + ' / ' + a.summary.points + ' 点改善', 13, dim);
    for (const [j, k] of ['field', 'learned'].entries()) {
      const val = a.summary[k],
        w = round(val * 119, 1),
        t = y + j * 21;
      out.push(
        `<rect x="749" y="${t - 12}" width="${w}" height="13" rx="3" fill="${j ? green : orange}"/>`,
      );
      label(round(758 + w, 1), t, val.toFixed(4), 14, light);
    }
  }
  label(622, 347, '额外样本中，平均误差上升。', 15, orange, 500);
  panel(28, 389, 510, 289, '03    双缸温差', '同一水分子取样    ·    两缸均从 700 K 启动');
  const diff = temperatures.map(([a, b]) => [b - a]);
  plot(90, 478, 416, 122, diff, 0, 5, [0, 2, 4], [purple]);
  label(90, 623, '0 s', 13, dim);
  label(506, 623, '1 s', 13, dim, 400, 'end');
  label(52, 653, '学习缸减原始缸 / K', 15, purple, 600);
  label(508, 653, '终点 +' + diff.at(-1)[0].toFixed(3) + ' K', 16, light, 600, 'end');
  panel(
    558,
    389,
    514,
    289,
    '04    轴向加载与卸载',
    '理想定向分子链    ·    第 18 fs 从 +1% 切换为 −0.25%',
  );
  plot(630, 475, 411, 125, stresses, -1080, 1510, [-1000, 0, 1000], [green, orange]);
  label(630, 623, '0 fs', 13, dim);
  label(1041, 623, '36 fs', 13, dim, 400, 'end');
  label(585, 653, '实时应力 / MPa', 15, green, 600);
  label(769, 653, '线性估计 / MPa', 15, orange, 600);
  label(
    30,
    718,
    '模型内部复算    ·    热容参考采用 NIST 气相数据    ·    气缸和试样均为理想化结构，未做实物测量',
    15,
    dim,
  );
  out.push('</g></svg>');
  return out.join('\n') + '\n';
}
verify('structure-0.22.svg', diagram());
