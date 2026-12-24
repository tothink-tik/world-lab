'use strict';
// Freeze first, integrate a separate tape, re-import the saved state and
// compare both code paths. Fixtures are for auditing only, never UI input.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const N = require('../src/live-notebook.js');
const K = require('../src/live-chain.js');
const E = require('../src/live-chain-evidence.js');
const C = require('../src/live-controls.js');
const { call } = require('../design/interfaces.cjs');
const write = process.argv.includes('--write');
const prefix = path.join(__dirname, '../examples/World-Lab-v0.19-');
const json = (x) => JSON.stringify(x, null, 2) + '\n';
const normalize = (s) => s.replace(/\r\n/g, '\n');
function check(suffix, text) {
  const file = suffix.endsWith('.svg') ? path.join(__dirname, '../docs', suffix) : prefix + suffix;
  if (write) fs.writeFileSync(file, normalize(text));
  const saved = normalize(fs.readFileSync(file, 'utf8'));
  const expected = normalize(text);
  if (!suffix.endsWith('.csv')) assert.equal(saved, expected, suffix + ' 场景初态有变化');
  else {
    const a = saved.trim().split('\n'),
      b = expected.trim().split('\n');
    assert.equal(a.length, b.length, suffix);
    for (const [i, row] of a.entries()) {
      const left = row.split(','),
        right = b[i].split(',');
      assert.equal(left.length, right.length, suffix);
      for (const [j, x] of left.entries()) {
        const y = right[j];
        if (x === y) continue;
        const label = suffix + ' 第 ' + (i + 1) + ' 行，第 ' + (j + 1) + ' 列';
        assert.ok(
          x !== '' &&
            y !== '' &&
            Math.abs(Number(x) - Number(y)) <= 1e-8 * Math.max(1, Math.abs(Number(y))),
          label + ' ' + x + ' != ' + y,
        );
      }
    }
  }
  return saved;
}
function starter(name, scene, w, target, rate) {
  const p = Object.assign(N.page(name, w), {
    macroStarter: scene,
    selected: target,
    rate,
    running: false,
  });
  const file = check(scene + '.json', json({ version: N.version, page: p }));
  const tape = new N.Tape(N.restore(JSON.parse(file)));
  assert.equal(tape.now.frame, 0);
  assert.equal(tape.page.chain, undefined);
  return tape;
}
function run(tape, steps, reference) {
  const p = tape.page;
  if (!p.chain)
    p.chain = K.make(K.freeze(tape.now, { span: steps, target: p.selected, range: true }));
  const a = K.project(K.current(p.chain));
  assert.equal(p.frame, a.first);
  assert.equal(a.last, steps);
  while (p.frame < steps) tape.advance();
  const result = E.measure(tape, a, reference);
  assert.equal(result.complete, true);
  const exportData = N.packet(tape, { ...a, prior: reference });
  const copy = new N.Tape(N.restore(JSON.parse(JSON.stringify(exportData))));
  const b = K.project(K.current(copy.page.chain));
  const reloaded = E.measure(copy, b, reference);
  assert.deepEqual(reloaded.rows, result.rows);
  assert.deepEqual(reloaded.links, exportData.chainCheck.links);
  assert.deepEqual(reloaded.overlap, result.overlap);
  assert.deepEqual(reloaded.contrast, result.contrast);
  return { a, result };
}
const cascade = starter('斜坡与连锁装置', 'cascade', K.scene(), 5, 0.5);
const base = run(cascade, 70);
assert.equal(base.result.objects.length, 7);
assert.equal(base.result.links.matched, 17);
assert.equal(base.result.links.extra, 1);
assert.ok(base.result.average < 0.002 && base.result.linear > 1);
assert.equal(base.result.observed.find((e) => e.kind === 'compress').frame, 28);
assert.equal(base.result.observed.find((e) => e.action === 'motor').frame, 38);
const change = { kind: 'move', id: 10, value: 1.2 };
const branch = new N.Tape(K.fork(cascade, change, '仅移动光电门'));
branch.page.chain = K.rebase(branch.page.chain, branch.now);
const variant = run(branch, 70, base.a);
const { overlap, contrast } = variant.result;
assert.equal(overlap.count, 490);
assert.ok(overlap.old > 0.11 && overlap.updated < 0.001);
assert.equal(contrast.skipped.find((e) => e.action === 'open').frame, 38);
assert.equal(contrast.added.filter((e) => e.peer === 11 && e.frame === 55).length, 2);
check('motion.csv', E.csv(variant.result));
check('events.csv', E.csv(variant.result, true));
const request = JSON.parse(
  check('request.json', json({ preset: 'cascade', steps: 70, target: 5, change })),
);
const remote = call('world_chain', request);
assert.deepEqual(remote.overlap, overlap);
assert.equal(remote.contrast.distance, contrast.position);
const gas = starter('从成键到活塞', 'transducer', C.pistonScene(), 6, 2);
const g = run(gas, 300),
  h = g.result.gas[0];
assert.equal(h.predictedFill, 260);
assert.equal(h.fill, 259);
assert.ok(h.peakStroke > 0.088 && h.peakStroke < 0.089);
check('gas.csv', E.gasCSV(g.result));
const small = call('world_chain', {
  preset: 'transducer',
  steps: 300,
  change: { kind: 'amount', id: 5, value: 19.8 },
});
assert.ok(small.position === 0 && small.chambers[0].pressureMAE > 0);
console.log('七体连锁 · ' + E.outline(base.result));
console.log('单变量 · ' + E.signals(variant.result).join(' '));
console.log(
  '跨尺度 · 取样 ' +
    h.predictedFill +
    ' → ' +
    h.fill +
    ' 步，行程峰值差 ' +
    E.distance(h.peakStroke),
);

// Only documentation uses the following graphic. All points are reconstructed
// above from exported notebook inputs. No trajectory is bundled in the UI.
function diagram() {
  const teal = '#66e1c5',
    amber = '#ffbf78',
    fog = '#b0c6d9',
    white = '#f1f8fe',
    grid = '#304457';
  const text = (x, y, s, size = 16, color = fog, weight = 400, anchor = 'start') =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" fill="' +
    color +
    '" font-size="' +
    size +
    '" font-weight="' +
    weight +
    '" text-anchor="' +
    anchor +
    '">' +
    s +
    '</text>';
  const line = (x, y, u, v, stroke = grid, dash = '', width = 1) =>
    '<path d="M' +
    x +
    ' ' +
    y +
    ' L' +
    u +
    ' ' +
    v +
    '" stroke="' +
    stroke +
    '" stroke-width="' +
    width +
    '" stroke-dasharray="' +
    (dash || 'none') +
    '"/>';
  const panel = (left, title, subtitle, axis, xs, ys, a, b, labels, mark) => {
    const x = (n) => +(left + 65 + (408 * (n - xs[0])) / (xs.at(-1) - xs[0])).toFixed(2);
    const y = (n) => +(361 - (178 * (n - ys[0])) / (ys.at(-1) - ys[0])).toFixed(2);
    const curve = (series, ink, dashed) =>
      '<polyline points="' +
      series
        .filter((o) => o[0] >= xs[0] && o[0] <= xs.at(-1))
        .map(([n, v]) => x(n) + ',' + y(v))
        .join(' ') +
      '" fill="none" stroke="' +
      ink +
      '" stroke-linecap="round" stroke-linejoin="round" stroke-width="3.5" stroke-dasharray="' +
      (dashed ? '6 6' : 'none') +
      '"/>';
    return [
      '<rect x="' +
        left +
        '" y="84" width="504" height="357" rx="16" fill="#132331" stroke="#273d50"/>',
      text(left + 24, 121, title, 21, white, 600),
      text(left + 24, 150, subtitle, 15),
      text(left + 472, 172, axis, 13, fog, 400, 'end'),
      ...ys.flatMap((v) => [
        line(x(xs[0]), y(v), x(xs.at(-1)), y(v)),
        text(left + 49, y(v) + 5, v, 14, fog, 400, 'end'),
      ]),
      ...xs.map((v) => text(x(v), 384, v, 14, fog, 400, 'middle')),
      ...mark.flatMap(([n, label]) => [
        line(x(n), 183, x(n), 361, '#7794a8', '3 5'),
        text(x(n) + 5, 206, label, 13, white),
      ]),
      curve(a, teal, false),
      curve(b, amber, true),
      line(left + 25, 413, left + 56, 413, teal, '', 3),
      text(left + 64, 418, labels[0], 15),
      line(left + 188, 413, left + 219, 413, amber, '6 4', 3),
      text(left + 227, 418, labels[1], 15),
      text(left + 473, 418, '步号 →', 14, fog, 400, 'end'),
    ].join('\n');
  };
  const gate = base.result.observed.find((o) => o.action === 'open').frame;
  const wall = contrast.added.find((o) => o.peer === 11).frame;
  const chamber = g.result.rows.map((r) => ({ i: r.frame, ...r.cells[0] }));
  const peak = chamber.find((r) => r.strokeError === h.peakStroke).i;
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 506" role="img" aria-labelledby="title desc" font-family="system-ui, Microsoft YaHei, sans-serif">',
    '<title id="title">车架位置与活塞行程的两种对照</title>',
    '<desc id="desc">左图是移动光电门前后车架的模拟位置，右图是预测与模拟的活塞行程。两图横轴均为步号。</desc>',
    '<rect width="1080" height="506" rx="18" fill="#0c1924"/>',
    text(27, 51, 'World Lab     /     连续推演与干预对照', 26, white, 650),
    text(1050, 50, 'v0.19    ·    逐步复算', 17, teal, 550, 'end'),
    panel(
      24,
      '移开光电门，车还会继续前进吗？',
      '第 70 步，车架位置相差 ' + E.distance(contrast.position),
      '车架 X 坐标  /  m',
      [10, 20, 30, 40, 50, 60, 70],
      [1, 2, 3, 4, 5],
      base.result.rows.map((r) => [r.frame, r.actual.x]),
      variant.result.rows.map((r) => [r.frame, r.actual.x]),
      ['原装置模拟', '移门后模拟'],
      [
        [gate, '原页放行'],
        [wall, '新页撞板'],
      ],
    ),
    panel(
      552,
      '取样晚一步，行程差多少？',
      '第 ' + peak + ' 步，行程偏差达到 ' + E.distance(h.peakStroke),
      '活塞行程  /  cm',
      [255, 260, 265, 270, 275, 280, 285],
      [0, 25, 50, 75, 100],
      chamber.map((r) => [r.i, r.actual.stroke * 100]),
      chamber.map((r) => [r.i, r.predicted.stroke * 100]),
      ['独立模拟', '冻结预测'],
      [[h.fill, '模拟取样']],
    ),
    text(
      28,
      480,
      '左图比较两个实验条件。右图比较同一条件的两种计算结果。每个宏观步长为 0.05 s。',
      16,
      fog,
    ),
    '</svg>',
    '',
  ].join('\n');
}
check('chain-0.19.svg', diagram());
console.log('v0.19 · 两个初态、两次干预、逐步 CSV、事件 CSV、气室 CSV、读档重算及模型接口一致');
