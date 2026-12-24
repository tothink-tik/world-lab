'use strict';
// Rebuild the published evidence from editable initial conditions. No fitted
// target, reference trajectory or cached forecast is read from an example.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const N = require('../src/live-notebook.js');
const K = require('../src/live-chain.js');
const C = require('../src/live-controls.js');
const F = require('../src/live-free-fall.js');
const E = require('../src/live-chain-evidence.js');
const R = require('../src/live-resolution.js');
const O = require('../src/live-observations.js');
const { holdout } = require('./evaluate-refined.cjs');
const { call } = require('../design/interfaces.cjs');
const write = process.argv.includes('--write');
const prefix = 'World-Lab-v0.20-';
const json = (x) => JSON.stringify(x, null, 2) + '\n';
const round = (x) => +x.toPrecision(7);
function verify(key, contents) {
  const file = path.resolve(
    __dirname,
    '..',
    key.endsWith('.svg') ? 'docs/' + key : 'examples/' + prefix + key,
  );
  if (write) fs.writeFileSync(file, contents);
  const saved = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  if (saved === contents) return;
  if (key.endsWith('.csv')) {
    const rows = saved.trimEnd().split('\n'),
      fresh = contents.trimEnd().split('\n');
    assert.equal(rows.length, fresh.length, key);
    rows.forEach((line, i) => {
      const a = line.split(','),
        b = fresh[i].split(',');
      assert.equal(a.length, b.length, key);
      a.forEach((x, j) => {
        const y = b[j];
        if (x === y) return;
        assert.ok(
          x &&
            y &&
            Number.isFinite(+x) &&
            Number.isFinite(+y) &&
            Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(y)),
          key + ' 行 ' + (i + 1) + ' 列 ' + (j + 1),
        );
      });
    });
    return;
  }
  throw Error(key + ' 记录与重新计算的结果不同。');
}
function run(w, span, target, resolution = 0.0001) {
  const t = new N.Tape(N.validate(N.page('复验', w)));
  t.page.chain = K.make(
    K.freeze(t.now, { span, target, range: false, profile: 'audit', resolution }),
  );
  const a = K.project(t.page.chain.root);
  while (t.now.frame < span) t.advance();
  const m = E.measure(t, a);
  assert.ok(m.complete);
  return { t, a, m, d: m.diagnostics };
}
const initial = Object.assign(N.page('钢球落体与外部测量', F.scene()), {
  macroStarter: 'fall',
  selected: 1,
  rate: 0.25,
  running: false,
});
const pack = json({ version: N.version, page: initial });
verify('fall.json', pack);
const page = N.restore(JSON.parse(pack));
assert.equal(page.frame, 0);
assert.equal(page.chain, undefined);
const f = run(new N.Tape(page).now, 12, 1);
const fall = [];
for (const target of [1, 2]) {
  const ref = F.record(target);
  const m = O.compare(ref, f.t, f.a);
  const c = m.channels[0],
    g = m.gravity;
  verify('steel-' + target + '.csv', ref.csv + '\n');
  verify('measured-' + target + '.csv', O.csv(m));
  const request = { preset: 'fall', target, steps: 12, profile: 'audit', resolution: 0.0001 };
  if (target === 1) verify('request.json', json(request));
  const fresh = call('world_chain', request);
  assert.deepEqual(fresh.external, m);
  assert.equal(g.train, 5);
  assert.equal(g.test, 5);
  assert.equal(c.used, 10);
  assert.equal(g.testMAE < g.baseMAE, target === 1);
  fall.push(m);
}
const a = run(K.scene(), 70, 5),
  b = run(K.scene(), 70, 5, 0.01);
const z = a.d.bursts.find((x) => x.frame === 33 && x.pair === '1/4');
assert.deepEqual(
  R.columns.map((k) => z.times[k].length),
  [2, 3, 4, 3],
);
assert.equal(a.d.metrics.primary.sameFrame, 18);
assert.equal(b.d.metrics.fast.matched, 17);
assert.ok(b.d.metrics.primary.position > b.d.metrics.fast.position);
assert.ok(a.d.metrics.primary.position < 0.00002);
verify('resolution.csv', R.csv(a.d));
const contactRows = [
  'resolution,method,position_mae_m,matched,actual_count,same_frame,false_positive,false_negative,mean_abs_dt_s',
];
for (const { d } of [b, a])
  for (const [key, x] of Object.entries(d.metrics))
    contactRows.push(
      [
        d.resolution,
        key,
        x.position,
        x.matched,
        x.observed,
        x.sameFrame,
        x.missed,
        x.extra,
        x.secondsMAE,
      ].join(','),
    );
verify('contacts.csv', contactRows.join('\n') + '\n');
const gas = run(C.pistonScene(), 300, 6);
const e = gas.d.first;
assert.equal(e.frame, 180);
assert.equal(gas.d.terminal.fast, 260);
assert.equal(gas.d.terminal.primary, 259);
assert.equal(gas.d.terminal.actual, 259);
verify('binding.csv', R.csv(gas.d, true));
verify('piston.csv', R.csv(gas.d));
const h = holdout();
assert.equal(h.count, 90);
assert.ok(h.refined.mean < h.fast.mean / 100 && h.refined.correct === 90);
const csv = [
  'distance_A,speed_A_fs,impact_A,strength,damping,reference,rbf40,rbf72,rbf40_mean_A,rbf72_mean_A,rbf40_peak_A,rbf72_peak_A',
];
for (const r of h.results)
  csv.push(
    [
      r.distance,
      r.speed,
      r.impact,
      r.strength,
      r.damping,
      r.truth,
      r.fast.result,
      r.refined.result,
      r.fast.position,
      r.refined.position,
      r.fast.peak,
      r.refined.peak,
    ].join(','),
  );
verify('holdout.csv', csv.join('\n') + '\n');

// Plot the computed numbers. The chart is optional documentation, not an input.
function diagram() {
  const green = '#61e1c6',
    gold = '#ffbf74',
    blue = '#a9bcff',
    ink = '#edf5ff',
    mute = '#a4b9cd';
  const text = (x, y, s, size = 17, color = ink, weight = 400, anchor = 'start') =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" font-size="' +
    size +
    '" font-weight="' +
    weight +
    '" fill="' +
    color +
    '" text-anchor="' +
    anchor +
    '">' +
    s +
    '</text>';
  const line = (x, y, x2, y2, color = '#304b62') =>
    '<line x1="' + x + '" y1="' + y + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + color + '"/>';
  const box = (x, y, w, h, fill = '#142637', r = 14) =>
    '<rect x="' +
    x +
    '" y="' +
    y +
    '" width="' +
    w +
    '" height="' +
    h +
    '" rx="' +
    r +
    '" fill="' +
    fill +
    '"/>';
  const dot = (x, y, color) => '<circle cx="' + x + '" cy="' + y + '" r="5" fill="' + color + '"/>';
  const s = [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 610" role="img" aria-labelledby="title desc">',
    '<title id="title">World Lab · 三个可复算实验</title>',
    '<desc id="desc">钢球重力估计在两组留出数据上表现相反。连续碰撞对积分步长敏感。氢分子取样时机取决于能量与连续计时。</desc>',
    '<g font-family="Segoe UI,Microsoft YaHei,Noto Sans CJK SC,sans-serif">',
    box(0, 0, 1000, 610, '#0c1824', 18),
    text(30, 43, 'World Lab    /    观测、拟合与复核', 26, ink, 650),
    text(964, 40, 'v0.20     ·     数值复验', 16, green, 550, 'end'),
    box(22, 65, 956, 240),
    text(44, 99, '01    仅用前五个高度估计重力', 21, ink, 600),
    text(44, 127, '后五点高度平均绝对差，单位 mm。条越短，偏差越小。', 16, mute),
    text(710, 100, '■  原重力', 16, blue),
    text(828, 100, '■  估计重力', 16, green),
  ];
  for (const [i, m] of fall.entries()) {
    const g = m.gravity,
      y = 148 + 63 * i;
    s.push(text(44, y + 25, '钢球 ' + (i + 1), 18, ink, 600));
    for (const [j, v] of [g.baseMAE, g.testMAE].entries()) {
      const w = +(v * 196000).toFixed(2),
        c = j ? green : blue;
      s.push(
        box(128, y + 22 * j, w, 13, c, 4),
        text(138 + w, y + 12 + 22 * j, (v * 1000).toFixed(3), 15, c, 550),
      );
    }
    s.push(text(733, y + 23, '估计 g = ' + g.estimated.toFixed(4) + ' m/s²', 16, mute));
  }
  s.push(
    text(
      44,
      287,
      'ČVUT 教学样例    /    标尺分度 1 cm，计时分度 1 ms。两组独立释放，未用后五点调参。',
      15,
      mute,
    ),
  );
  s.push(
    box(22, 321, 468, 245),
    box(507, 321, 471, 245),
    text(44, 355, '02    第 33 步的球与方块', 20, ink, 600),
    text(530, 355, '03    第 180 步的双氢能量', 20, ink, 600),
    text(44, 383, '按接触时刻分别计数，单位 ms', 15, mute),
    text(530, 383, '相对能量低于 −0.01 eV 才可能计时', 15, mute),
  );
  const paths = ['fast', 'primary', 'half', 'actual'];
  for (const [i, key] of paths.entries()) {
    const y = 411 + i * 30,
      c = [gold, green, blue, ink][i];
    s.push(
      text(44, y + 5, R.names[key], 15, c),
      line(135, y, 426, y),
      text(458, y + 5, z.times[key].length, 16, c),
    );
    for (const event of z.times[key])
      s.push(dot(+(135 + (291 * (event.seconds - 1.6)) / 0.05).toFixed(2), y, c));
  }
  for (const [i, x] of [1600, 1625, 1650].entries())
    s.push(text(135 + i * 145.5, 538, x, 14, mute, 400, 'middle'));
  for (const [i, key] of ['fast', 'primary', 'actual'].entries()) {
    const y = 417 + i * 35,
      c = [gold, green, ink][i];
    s.push(
      text(530, y, R.names[key], 16, c),
      text(636, y, e[key].energy.toFixed(6) + ' eV', 16, c),
      text(807, y, '累计 ' + e[key].time.toFixed(1) + ' fs', 16, c),
    );
  }
  s.push(
    text(
      530,
      537,
      '取样步号   ' +
        ['fast', 'primary', 'actual']
          .map((k) => R.names[k] + ' ' + gas.d.terminal[k])
          .join('  /  '),
      15,
      green,
    ),
    text(29, 592, '下方两图与独立推进的主模拟对照。积分误差和真实仪器误差分开统计。', 15, mute),
    '</g></svg>',
  );
  return s.join('\n') + '\n';
}
verify('precision-0.20.svg', diagram());
console.log('H–H', h.count, 'pairs', round(h.fast.mean), '→', round(h.refined.mean), 'Å');
console.log(
  'Verified two 10-point gravity holdouts, 70-step contact sensitivity, 300-step H₂ binding, CSV, archive and chart.',
);
