'use strict';
// Recalculate every measurement from editable initial objects. Reference numbers
// are read only by the diagnostics, never to label intervention outcomes.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const N = require('../src/live-notebook.js'),
  D = require('../src/live-dynamics.js'),
  L = require('../src/live-chemistry-lab.js'),
  S = require('../src/live-chemistry-study.js'),
  { call } = require('../design/interfaces.cjs');
const write = process.argv.includes('--write');
const round = (x, n = 7) => (Number.isFinite(x) ? +x.toFixed(n) : '');
const text = (obj) => JSON.stringify(obj, null, 2) + '\n';
const csv = (rows) => rows.map((row) => row.join(',')).join('\n') + '\n';
function verify(name, contents) {
  const file = path.join(
    __dirname,
    '..',
    name.endsWith('.svg') ? 'docs/' + name : 'examples/World-Lab-v0.21-' + name,
  );
  if (write) fs.writeFileSync(file, contents);
  const disk = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  if (contents === disk) return;
  // Allow last-bit differences in trigonometric functions on other platforms.
  if (name.endsWith('.svg')) throw Error('曲线或标注发生变化，请复核 ' + name);
  const compare = (x, y) => {
    if (x === y) return;
    if (typeof x === 'number' && typeof y === 'number') {
      assert.ok(Math.abs(x - y) < 2e-7 * Math.max(1, Math.abs(x)), name + ' 数值 ' + x + ' / ' + y);
      return;
    }
    if (x && y && typeof x === 'object' && typeof y === 'object') {
      assert.deepEqual(Object.keys(x), Object.keys(y), name);
      for (const k of Object.keys(x)) compare(x[k], y[k]);
      return;
    }
    assert.equal(x, y, name);
  };
  const parse = name.endsWith('.json')
    ? JSON.parse
    : (t) =>
        t
          .trim()
          .split('\n')
          .map((line) => line.split(',').map((v) => (v !== '' && Number.isFinite(+v) ? +v : v)));
  compare(parse(contents), parse(disk));
}
function make(name) {
  const p = N.page('多元素实验 · ' + L.labels[name], L.scene(name));
  Object.assign(p, { level: 'atom', rate: 1, running: false, macroStarter: name });
  return new N.Tape(p);
}
function at(tape, frame) {
  while (tape.page.frame < frame) tape.advance();
  return tape;
}
function bundle(t) {
  return { version: N.version, page: t.page };
}
const origin = make('water');
verify('water.json', text(bundle(origin)));
const conditions = {
  preset: 'water',
  steps: 230,
  every: 5,
  stretch: { at: 150, id: '1/6', work: 9, control: 2, learn: true },
};
verify('request.json', text(conditions));
const frames = [70, 150, 223, 300, 620, 1100];
const summary = [
  [
    'seed_frame',
    'start_r_A',
    'radial_speed_A_fs',
    'work_eV',
    'control_eV',
    'baseline_correct',
    'probe_count',
    'holdout_correct',
    'holdout_size',
    'holdout_peak_mae_A',
    'forecast_break',
    'actual_break_steps',
    'peak_error_A',
    'control_break_steps',
    'control_peak_A',
  ],
];
const predictions = [
  [
    'seed_frame',
    'split',
    'work_eV',
    'broken_step',
    'peak_A',
    'predicted_break',
    'predicted_peak_A',
    'error_A',
  ],
];
let hits = 0,
  fixed = 0,
  shown,
  weak;
for (const frame of frames) {
  at(origin, frame);
  const p = origin.fork('水 · ' + frame + ' 步同帧对照');
  const t = new N.Tape(p),
    bond = L.analyze(t.now)[0].bonds[0];
  assert.equal(bond.id, conditions.stretch.id);
  const { work, control } = conditions.stretch;
  const generator = S.train(t.now, bond.id, work, control);
  let result = generator.next();
  while (!result.done) result = generator.next();
  const run = result.value;
  if (frame === 150) {
    const specimen = L.specimen(t.now, 1);
    assert.equal(L.read(specimen).group.formula, 'H2O');
    verify('specimen.json', text(specimen));
    const v = N.snapshot(t.now),
      o = L.load(v, 1, 10);
    for (let i = 0; i < 10; i++) D.step(v);
    assert.ok(Math.abs(o.vx - 0.5 / 0.18015) < 1e-10);
  }
  t.change('拉伸 ' + bond.id + ' · ' + work + ' eV', (w) => L.pulse(w, bond.id, work));
  p.bondStudy = run;
  at(t, frame + S.horizon);
  const rep = S.report(t),
    { actual: a, control: b, prediction: h } = rep;
  assert.ok(a.done && b.done);
  assert.equal(
    new Set([...run.train, ...run.check, ...run.probes].map((t) => t.work).concat(work, control))
      .size,
    18 + run.probes.length,
  );
  for (const part of ['train', 'probes', 'check']) {
    for (const x of part === 'check' ? rep.check : run[part])
      predictions.push([
        frame,
        part,
        x.work,
        x.brokenAt ?? '',
        round(x.peak),
        x.prediction ? Number(x.prediction.broken) : '',
        round(x.prediction?.peak),
        round(x.error),
      ]);
  }
  summary.push([
    frame,
    round(bond.r),
    round(bond.dr),
    work,
    control,
    rep.baselineCorrect,
    run.probes.length,
    rep.correct,
    rep.check.length,
    round(rep.mae),
    +h.broken,
    a.brokenAt ?? '',
    round(a.error),
    b.brokenAt ?? '',
    round(b.peak),
  ]);
  fixed += rep.baselineCorrect;
  hits += rep.correct;
  if (frame === 150) {
    shown = rep;
    assert.equal(a.brokenAt, 25);
    assert.equal(b.brokenAt, null);
    const external = call('world_chemistry', conditions);
    assert.deepEqual(rep.trace, external.study.trace);
    assert.deepEqual(S.report(new N.Tape(N.restore(JSON.parse(text(bundle(t)))))), rep);
    verify('stretch.json', text(bundle(t)));
    const cols = [
      ['step', 'elapsed_fs', 'work_r_A', 'control_r_A', 'work_linked', 'control_linked'],
    ];
    for (const r of rep.trace)
      cols.push([
        r.step,
        r.step / 10,
        round(r.main),
        round(r.control),
        +r.mainLinked,
        +r.controlLinked,
      ]);
    verify('stretch.csv', csv(cols));
    const alt = new N.Tape(N.validate(S.fork(t, '独立复验')));
    at(alt, 230);
    assert.equal(L.analyze(alt.now)[0].formula, 'H2O');
    assert.deepEqual(
      S.report(alt).trace.map((x) => x.main),
      rep.trace.map((x) => x.control),
    );
  }
  if (!weak || rep.correct < weak.correct) weak = rep;
}
verify('holdout.csv', csv(summary));
verify('training.csv', csv(predictions));
const geometry = [
  [
    'preset',
    'formula',
    'first_all_bonds_fs',
    'molar_g_mol',
    'sample_fs',
    'mean_length_A',
    'target_A',
    'ref_A',
    'mean_angle_deg',
    'ref_deg',
    'rotor_B_cm_1',
    'ref_B_cm_1',
    'B_error_pct',
  ],
];
const spectra = [
  ['preset', 'formula', 'time_fs', 'axis', 'I_u_A2', 'rotor_cm_1', 'ref_cm_1', 'error_pct'],
];
for (const name of Object.keys(L.labels)) {
  const t = at(make(name), 1500);
  const [g, ...remaining] = L.analyze(t.now);
  assert.ok(g.reference && !remaining.length && g.bonds.every((b) => b.since > 0));
  const b = g.rotor.axes[1];
  geometry.push([
    name,
    g.formula,
    Math.max(...g.bonds.map((v) => v.since)) / 10,
    g.molar,
    150,
    round(g.meanLength),
    g.bonds[0].r0,
    g.reference.r,
    round(g.meanAngle),
    g.reference.theta ?? '',
    round(b.value),
    b.reference,
    round(b.errorPct),
  ]);
  for (const ax of g.rotor.axes)
    if (ax.reference != null)
      spectra.push([
        name,
        g.formula,
        150,
        ax.axis,
        round(ax.moment),
        round(ax.value),
        ax.reference,
        round(ax.errorPct),
      ]);
}
verify('geometry.csv', csv(geometry));
verify('spectra.csv', csv(spectra));
// A second cohort samples new energies and six distinct 18 fs geometries.
const testFractions = [0.12, 0.215, 0.28, 0.37, 0.455, 0.68, 0.91];
const validation = [
  [
    'preset',
    'frame',
    'bond',
    'work_eV',
    'observed_break',
    'observed_peak_A',
    'baseline_break',
    'adaptive_break',
    'baseline_correct',
    'adaptive_correct',
    'baseline_err_A',
    'adaptive_err_A',
    'probe_count',
  ],
];
let baseRight = 0,
  activeRight = 0,
  peak0 = 0,
  peak1 = 0;
for (const name of Object.keys(L.labels)) {
  const w = at(make(name), 180).now;
  const bond = L.analyze(w)[0].bonds[0];
  const fit = S.train(w, bond.id, 9, 2);
  let it = fit.next();
  while (!it.done) it = fit.next();
  const run = it.value,
    series = S.ordered(run);
  for (const fraction of testFractions) {
    const work = round(fraction * run.train.at(-1).work);
    assert.ok(series.concat(run.check).every((o) => Math.abs(o.work - work) > 1e-6));
    const base = S.predict(run.train, work),
      active = S.predict(series, work);
    const trial = S.trial(w, bond.id, work);
    let out = trial.next();
    while (!out.done) out = trial.next();
    const actual = out.value,
      broken = actual.brokenAt != null;
    const a = +(base.broken === broken),
      b = +(active.broken === broken);
    const ea = Math.abs(base.peak - actual.peak),
      eb = Math.abs(active.peak - actual.peak);
    baseRight += a;
    activeRight += b;
    peak0 += ea;
    peak1 += eb;
    validation.push([
      name,
      180,
      bond.id,
      work,
      +broken,
      round(actual.peak),
      +base.broken,
      +active.broken,
      a,
      b,
      round(ea),
      round(eb),
      run.probes.length,
    ]);
  }
}
verify('validation.csv', csv(validation));
const total = validation.length - 1;
console.log(
  'Additional ' +
    total +
    ' trials: ' +
    baseRight +
    ' → ' +
    activeRight +
    ' labels; peak MAE ' +
    round(peak0 / total) +
    ' → ' +
    round(peak1 / total) +
    ' Å.',
);
// Freeze the pulse before changing the observational question. An 8 fs
// observation is an exact prefix of both longer calculations, not a new run
// with retuned initial velocities.
const comparison = [
  [
    'preset',
    'start_frame',
    'bond',
    'work_eV',
    'control_eV',
    'window_fs',
    'predicted_break',
    'observed_break',
    'break_at_fs',
    'control_break_at_fs',
    'training_breaks',
    'training_count',
    'peak_abs_err_A',
  ],
];
for (const [preset, work] of [
  ['oxygen', 18],
  ['carbon', 18],
  ['nitrogen', 18],
]) {
  let prior;
  for (const windowFs of S.windows) {
    const req = {
      preset,
      steps: 180 + S.stepsFor(windowFs),
      stretch: { at: 180, id: '1/2', work, control: 2, windowFs, learn: true },
    };
    const rep = call('world_chemistry', req).study;
    if (prior) assert.deepEqual(rep.trace.slice(0, prior.length), prior);
    prior = rep.trace;
    assert.ok(rep.actual.done && rep.control.done);
    if (preset === 'oxygen') {
      assert.equal(rep.actual.brokenAt, windowFs === 8 ? null : 117);
      if (windowFs === 16) verify('oxygen-request.json', text(req));
    }
    comparison.push([
      preset,
      180,
      rep.id,
      work,
      2,
      windowFs,
      +rep.prediction.broken,
      +(rep.actual.brokenAt != null),
      rep.actual.brokenAt == null ? '' : round(rep.actual.brokenAt * D.DT),
      rep.control.brokenAt == null ? '' : round(rep.control.brokenAt * D.DT),
      rep.trainingBreaks,
      rep.trainingCount,
      round(rep.actual.error),
    ]);
  }
}
verify('windows.csv', csv(comparison));
console.log(
  'Compared 8, 16 and 24 fs from the same origin across 3 presets. O2 rupture at +11.7 fs.',
);
const loadRequest = {
  preset: 'water',
  steps: 150,
  dose: { id: 1, moles: 10, force: 1, pair: true, observeSteps: 10 },
};
verify('loads-request.json', text(loadRequest));
const motion = call('world_chemistry', loadRequest).dose.trace;
const loadRows = [
  [
    'elapsed_s',
    'id',
    'moles',
    'mass_kg',
    'x_m',
    'vx_m_s',
    'fx_N',
    'force_only_ax_m_s2',
    'measured_ax_m_s2',
  ],
];
for (const { elapsedS, loads } of motion)
  for (const b of loads) {
    if (elapsedS > 0) assert.ok(Math.abs(b.forceOnlyAx - b.actualAx) < 1e-10);
    loadRows.push([
      round(elapsedS),
      b.id,
      b.moles,
      b.kg,
      round(b.x),
      round(b.vx),
      b.fx,
      round(b.forceOnlyAx),
      round(b.actualAx),
    ]);
  }
verify('loads.csv', csv(loadRows));
function diagram(r) {
  const C = {
    muted: '#a9bfce',
    fg: '#edf8ff',
    trial: '#75ebce',
    control: '#ffbd7c',
    grid: '#2f4657',
  };
  const label = (x, y, s, n = 15, c = C.muted, weight = 400, align = 'start') =>
    `<text x="${x}" y="${y}" font-size="${n}" font-weight="${weight}" fill="${c}" text-anchor="${align}">${s}</text>`;
  const line = (x, y, X, Y, stroke = C.grid, dash = '') =>
    `<path d="M${x} ${y} L${X} ${Y}" stroke="${stroke}" fill="none" stroke-dasharray="${dash || 'none'}"/>`;
  const X = (i) => round(92 + 6.5 * i, 2),
    Y = (v) => round(349 - (v - 0.6) * 130, 2);
  const items = [
    '<svg viewBox="0 0 990 455" width="990" height="455" xmlns="http://www.w3.org/2000/svg" role="img" aria-labelledby="title desc">',
    '<title id="title">水的 O–H 键，同帧拉伸对照</title>',
    '<desc id="desc">按实算逐步轨迹绘图。两次计算从同一位置和速度开始，仅改变拉伸脉冲能量。断键后停止绘制该条曲线。</desc>',
    '<rect width="990" height="455" rx="16" fill="#101b26"/>',
    '<g font-family="Segoe UI, Microsoft YaHei, PingFang SC, sans-serif">',
    label(
      33,
      39,
      'WORLD LAB    /    0.21                                     ' +
        r.first +
        ' STEPS   +   ' +
        S.horizon +
        ' STEPS',
      14,
      C.trial,
      600,
    ),
    label(33, 83, '同一条 O–H 键，改变拉伸能量会怎样？', 28, C.fg, 650),
    label(
      34,
      115,
      '从 ' + r.first / 10 + ' fs 的同一构型开始计算。各曲线止于首次断开或观察窗结束。',
      16,
    ),
    line(655, 139, 655, 380),
    label(34, 146, 'Å', 15, C.muted),
  ];
  for (const v of [0.6, 1, 1.4, 1.8, 2.2]) {
    items.push(
      line(92, Y(v), 612, Y(v)),
      label(75, Y(v) + 5, v.toFixed(1), 14, C.muted, 400, 'end'),
    );
  }
  for (const i of [0, 20, 40, 60, 80]) {
    items.push(
      line(X(i), Y(0.6), X(i), Y(2.2)),
      label(X(i), 376, i / 10 + ' fs', 14, C.muted, 400, 'middle'),
    );
  }
  for (const [key, stats, color] of [
    ['control', r.control, C.control],
    ['main', r.actual, C.trial],
  ]) {
    const pts = r.trace.slice(0, stats.steps + 1).map((t) => [X(t.step), Y(t[key])]);
    const [x, y] = pts.at(-1);
    items.push(
      `<polyline points="${pts.map((p) => p.join(',')).join(' ')}" fill="none" stroke="${color}" stroke-width="3.2" stroke-linejoin="round"/><circle cx="${x}" cy="${y}" r="5.5" fill="${color}"/>`,
    );
  }
  items.push(
    label(687, 161, r.prediction.work + ' eV   ·   实算', 16, C.trial, 600),
    label(687, 200, '+' + r.actual.brokenAt / 10 + ' fs 断开', 26, C.fg, 600),
    label(687, 237, r.control.work + ' eV   ·   对照', 16, C.control, 600),
    label(
      687,
      273,
      r.control.brokenAt
        ? '+' + r.control.brokenAt / 10 + ' fs 断开'
        : r.horizonFs + ' fs 内保持连接',
      23,
      C.fg,
      600,
    ),
    line(686, 294, 950, 294),
    label(
      687,
      324,
      '水 · 判对  ' + fixed + ' → ' + hits + ' / ' + frames.length * 5,
      18,
      C.fg,
      600,
    ),
    label(687, 354, frames.length + ' 个时刻，各留出 5 次模拟', 15, C.muted),
    line(33, 395, 957, 395),
    label(
      33,
      429,
      '中性原子有效势模型    ·    时间为干预后的间隔    ·    断开条件属于模型设定，未测量真实水的解离能',
      15,
      C.muted,
    ),
    '</g></svg>',
  );
  return items.join('\n') + '\n';
}
verify('chemistry-0.21.svg', diagram(shown));
console.log(
  'Six neutral structures with spectral comparisons at 150 fs; verified ' +
    fixed +
    ' → ' +
    hits +
    '/30 held-out labels. Lowest: ' +
    weak.correct +
    '/5.',
);
console.log(
  'Water at step 150: ' +
    shown.actual.brokenAt +
    ' steps to rupture; peak error ' +
    round(shown.actual.error) +
    ' Å. Control stayed linked for 80 steps. Scene, specimen, HTTP/MCP operation, CSV and chart agree.',
);
