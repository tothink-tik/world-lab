'use strict';
// Rebuild the notebook, both branches, and the HTTP / MCP handler from inputs only.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const N = require('../src/live-notebook.js');
const T = require('../src/live-impact.js');
const { call } = require('../design/interfaces.cjs');
const request = require('../examples/World-Lab-v0.18-request.json');
const root = path.resolve(__dirname, '..');
const write = process.argv.includes('--write');
const prefix = 'examples/World-Lab-v0.18-';
const near = (a, b, tol = 1e-10) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < tol, a + ' vs ' + b);
function check(file, content) {
  const filename = path.join(root, file);
  if (write) fs.writeFileSync(filename, content);
  else
    assert.equal(
      fs.readFileSync(filename, 'utf8').replace(/\r\n/g, '\n'),
      content,
      file + ' 与复算结果不同',
    );
}
function advance(tape, to) {
  while (tape.now.frame < to) tape.advance();
  assert.equal(tape.now.frame, to);
}
function starter() {
  const p = N.page('斜面碰撞与 AI 辨识 · 第 5 步', T.scene());
  Object.assign(p, { macroStarter: 'incline', running: false, rate: 0.25 });
  const tape = new N.Tape(p);
  advance(tape, 5);
  const json = JSON.stringify({ version: N.version, page: p }, null, 2) + '\n';
  check(prefix + 'incline.json', json);
  const replay = new N.Tape(N.restore(JSON.parse(json)));
  assert.equal(replay.page.impact, undefined);
  assert.deepEqual(replay.now, tape.now);
  return replay;
}
// Browser exports keep full precision. Round only the portable text fixtures
// to avoid treating last-bit differences in trigonometric functions as data.
function portable(tape) {
  return (
    T.csv(tape)
      .split('\n')
      .map((line, index) =>
        !index
          ? line
          : line
              .split(',')
              .map((s, i) => {
                if (!i || !s) return s;
                const x = Number(s);
                assert.ok(Number.isFinite(x));
                return Math.abs(x) < 1e-10 ? '0' : String(+x.toPrecision(9));
              })
              .join(','),
      )
      .join('\n') + '\n'
  );
}
function run(tape, mode) {
  const r = tape.page.impact;
  assert.equal(r.run.first, 5);
  assert.equal(r.run.last, 22);
  const frozen = structuredClone(r);
  advance(tape, r.run.last);
  const m = T.measure(tape);
  assert.equal(m.complete, true);
  assert.equal(m.edited, false);
  assert.equal(m.missed, 0);
  assert.equal(m.rows.length, 17);
  const contact = tape.states[13].bodies[0].stepReading.ledger.peers;
  const sample = m.rows.find((row) => row.frame === 13);
  const review = T.interpret(r, m);
  near(sample.expected, 3.655334617674);
  if (mode === 'bounce') {
    const { norm } = require('../src/physics.js');
    assert.equal(contact.length, 1);
    assert.equal(contact[0].impacts, 1);
    near(norm(contact[0].normal), 9.617582226304);
    near(norm(contact[0].tangent), 0.948567460421);
    near(sample.incoming, 3.668934002437);
    assert.equal(review.first, null);
  } else {
    assert.equal(contact.length, 0);
    near(sample.incoming, -5.948648223867);
    assert.equal(review.first, 13);
  }
  assert.deepEqual(r, frozen);
  const payload = mode === 'pass' ? { ...request, condition: mode } : request;
  const result = call('world_contact', payload);
  for (const k of ['run', 'training', 'fit', 'tests']) assert.deepEqual(result[k], r[k]);
  assert.deepEqual(result.measured, m);
  const replay = new N.Tape(N.restore(JSON.parse(JSON.stringify(N.packet(tape, T.trajectory(r))))));
  assert.deepEqual(T.measure(replay), m);
  check(prefix + mode + '.csv', portable(tape));
  console.log(
    mode +
      ' · ' +
      m.rows.length +
      ' 步 · 速度平均误差 ' +
      m.mean.toFixed(6) +
      ' m/s · 无接触基线 ' +
      m.free.toFixed(6) +
      ' m/s · 终点位置误差 ' +
      m.rows.at(-1).position.toFixed(6) +
      ' m',
  );
  return m;
}
function chart(control, branch, time) {
  const a = control.rows,
    b = branch.rows;
  const w = 844,
    h = 160;
  const x = (t) => +(64 + (w * t) / 0.85).toFixed(2),
    y = (v) => +(102 + (h * (5 - v)) / 17).toFixed(2);
  const color = { ref: '#c9acff', live: '#62e7c1', pass: '#ffbf67' };
  const line = (x, y, end, bottom, dash = 'none') =>
    '<path d="M' +
    x +
    ' ' +
    y +
    ' L' +
    end +
    ' ' +
    bottom +
    '" fill="none" stroke="#365162" stroke-dasharray="' +
    dash +
    '"/>';
  const label = (x, y, s, c = '#bad1d9', size = 14, anchor = 'start') =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" fill="' +
    c +
    '" font-size="' +
    size +
    '" text-anchor="' +
    anchor +
    '">' +
    s +
    '</text>';
  const trace = (data, key, c, dash = 'none', width = 3) =>
    '<polyline points="' +
    data.map((r) => x(r.seconds) + ',' + y(r[key])).join(' ') +
    '" stroke="' +
    c +
    '" stroke-width="' +
    width +
    '" stroke-dasharray="' +
    dash +
    '" fill="none" stroke-linejoin="round"/>';
  const main = (x, v) => label(x, 338, v, '#e8f4fc', 16);
  return (
    [
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 968 364" font-family="system-ui,sans-serif" role="img" aria-labelledby="title desc">',
      '<title id="title">同一条冻结预测，反弹和放行两种结果</title>',
      '<desc id="desc">横轴为第 5 步之后经过的时间，纵轴为沿斜面法线的速度。反弹后速度转正，改为放行后速度继续下降。每条线来自 17 次逐步计算。</desc>',
      '<rect width="968" height="364" rx="16" fill="#11222e"/>',
      label(32, 41, '只改变平面作用，原来的预测还准吗？', '#edfbff', 22),
      label(32, 77, '法向速度 (m/s)'),
      label(535, 77, '● 反弹实算', color.live),
      label(658, 77, '┄ 冻结预测', color.ref),
      label(806, 77, '● 放行实算', color.pass),
      ...[5, 0, -5, -10].flatMap((v) => [
        line(x(0), y(v), x(0.85), y(v), v === 0 ? 'none' : '4 6'),
        label(50, y(v) + 5, String(v), '#a7c1d4', 13, 'end'),
      ]),
      line(x(0), 102, x(0), 262),
      line(x(0), 262, x(0.85), 262),
      ...[0.05, 0.25, 0.45, 0.65, 0.85].map((t) =>
        label(x(t), 284, t.toFixed(2), '#bad1d9', 13, 'middle'),
      ),
      label(490, 306, '距冻结时刻 (s)', '#bad1d9', 13, 'middle'),
      line(x(time), 102, x(time), 262, '4 3'),
      label(x(time) - 8, 122, '预计接触', '#c0d9ef', 13, 'end'),
      trace(b, 'incoming', color.pass),
      trace(a, 'incoming', color.live, 'none', 5),
      trace(a, 'expected', color.ref, '7 6', 2.5),
      main(32, '终点位置偏差'),
      label(194, 338, '反弹  ' + (1000 * a.at(-1).position).toFixed(2) + ' mm', color.live, 17),
      label(423, 338, '放行  ' + b.at(-1).position.toFixed(3) + ' m', color.pass, 17),
      label(930, 338, '仿真对照  ·  17 步', '#a4bac9', 14, 'end'),
      '</svg>',
    ].join('\n') + '\n'
  );
}
const t = starter(),
  w = t.now,
  [ball, plane] = w.bodies;
const before = structuredClone(w);
const learned = T.explore(w, ball, plane);
assert.deepEqual(w, before);
assert.equal(learned.training.length, 3);
assert.equal(learned.tests.length, 4);
near(learned.fit.e, 0.74);
near(learned.fit.mu, Math.sqrt(0.11 * 0.18));
t.page.impact = T.freeze(w, ball, plane, learned);
const control = run(t, 'bounce');
const original = structuredClone(t.page);
const fork = new N.Tape(N.contactFork(t, '同初态放行', 'pass'));
assert.deepEqual(t.page, original);
assert.deepEqual(T.trajectory(fork.page.impact), T.trajectory(t.page.impact));
assert.deepEqual(fork.now.bodies[0], before.bodies[0]);
assert.deepEqual(fork.now.bodies[1], { ...before.bodies[1], solid: 'pass' });
const branch = run(fork, 'pass');
near(control.mean, 0.008003711896);
near(branch.mean, 5.67686573522);
near(control.rows.at(-1).position, 0.00676008156);
near(branch.rows.at(-1).position, 4.77285188516);
assert.ok(control.mean < control.free / 100 && branch.free < 1e-9);
check('docs/contact-0.18.svg', chart(control, branch, t.page.impact.run.time));
console.log('v0.18 · 初态、3 次探测、4 次留出、两条完整轨迹、导入导出、API / MCP 与图表一致。');
