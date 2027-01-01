'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/live-protocol');
const E = A.experience;
const B = require('../src/live-builder');
const IO = require('../src/live-protocol-io');
const { call } = require('../design/interfaces.cjs');
const q = (i) => A.recovery[i][1];
const run = (question, book, options = {}) => B.complete(A.run(question, options, null, book));
const proposed = (r) => r.learning.proposals[0];
const near = (a, b, eps = 1e-5) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < eps, a + ' vs ' + b);
const selected = q(0).replace('4.2 Å', '5.25 Å');
test('历史响应迁移到新目标，冷启动和参考历史各自都从零步复验', () => {
  for (const [i, from, to, key, y] of [
    [0, '4.2 Å', '5.25 Å', 'posx', 5.25],
    [1, '0.25 Å', '0.32 Å', 'posy', 0.32],
    [2, '5.75米', '4.1米', 'posx', 4.1],
    [4, '306 K', '304 K', 'sphereK', 304],
  ]) {
    const library = E.empty(),
      first = run(q(i), library),
      question = q(i).replace(from, to);
    assert.equal(first.learning.before, 0);
    assert.equal(first.learning.proposals.length, 0);
    assert.ok(first.learning.added > 1);
    const frozen = E.encode(library);
    const cold = run(question, library, { learn: false });
    assert.equal(E.encode(library), frozen);
    const warm = run(question, E.read(frozen)),
      c = IO.comparison(cold, warm);
    assert.ok(c.comparable && c.assisted);
    assert.ok(c.warm.frames < c.cold.frames && c.warm.trials < c.cold.trials);
    const b = warm.backtracks[0];
    assert.equal(b.rows[0].phase, 'base');
    assert.equal(b.rows[1].phase, 'memory');
    assert.equal(b.rows[1].trail.length, b.failed - b.from + 1);
    assert.ok(proposed(warm).verified && proposed(warm).samples >= 1);
    near(b.after[key], y);
    near(proposed(warm).forecast[key], y);
    near(proposed(warm).measured[key], y);
    assert.equal(warm.checks.length, warm.stages.length);
    assert.equal(warm.learning.before, first.learning.after);
  }
});
test('单阶段优化也能用旧测量，学习不要求发生回溯', () => {
  const q1 =
    '先放一个电子，初速度(0.5,0.08,0) Å/fs，观察2fs，记录末速度Y。然后观察4fs，要求末速度Y比上一阶段提高25%。';
  const q2 = q1.replace('25%', '33%'),
    book = E.empty();
  run(q1, book);
  const cold = run(q2),
    warm = run(q2, book);
  assert.equal(proposed(warm).scope, 'local');
  assert.ok(warm.verified && warm.frames < cold.frames);
  near(warm.stages[1].selected.readings.vely.value, 0.1064);
});
test('非线性断键首轮迁移预测 7 fs，实算 7.1 fs 后按新读数修正', () => {
  const book = E.empty();
  run(q(5), book);
  const question = q(5).replace('6fs。', '7fs。');
  const cold = run(question),
    warm = run(question, book),
    p = proposed(warm);
  assert.ok(warm.verified);
  assert.equal(p.verified, false);
  assert.deepEqual([p.forecast.cleaveTime, p.measured.cleaveTime], [7, 7.1]);
  assert.equal(warm.backtracks[0].rows[2].phase, 'correct');
  assert.equal(warm.backtracks[0].after.cleaveTime, 7);
  warm.comparison = IO.comparison(cold, warm);
  const csv = IO.csv(warm),
    md = IO.report(warm);
  assert.match(csv, /回溯实算/);
  assert.match(csv, /历史响应提议/);
  assert.match(csv, /跨段撤回/);
  assert.match(md, /同题对照/);
  assert.match(md, /预估 7，实算 7.1/);
  assert.match(md, /交接核间距/);
  assert.equal(IO.packet(warm).result.comparison.warm.trials, 3);
});
test('失败中的完整实测可以改进下一题，缺测、删掉的条件和中间预测都不入库', () => {
  const book = E.empty();
  const miss = run(q(16).replace('1.2,0,1.25', '1.2,0,0'), book, { branchBudget: 5 });
  assert.ok(!miss.verified);
  assert.equal(E.count(book), 0);
  const fail = run(q(2).replace('5.75米', '12米'), book, { branchBudget: 7 });
  assert.equal(fail.verified, false);
  assert.equal(E.count(book), 7);
  assert.ok(book.groups[0].data.every((row) => row[1] < 12));
  const r = run(q(2), book);
  assert.ok(r.verified && proposed(r).verified);
  assert.equal(r.backtracks[0].winner, 2);
  assert.equal(r.learning.matched, 7);
});
test('控制边界、时钟、质量、物种或观测量改变时隔离旧组，重复试算不重复统计', () => {
  const book = E.empty();
  run(q(0), book);
  const saved = E.encode(book);
  for (const question of [
    q(0).replace('0.9 Å/fs', '0.8 Å/fs'),
    q(0).replace('观察3 fs', '观察4 fs'),
    q(0).replace('电子', '质子'),
    q(0).replace('4.2 Å', '4.2 Å，要求末速度 X 0.6 Å/fs'),
  ]) {
    const other = run(question, E.read(saved));
    assert.equal(other.learning.proposals.length, 0);
    assert.equal(other.learning.matched, 0);
  }
  const control = E.empty();
  run(q(2), control);
  const other = run(q(2).replace('2kg', '3kg'), control);
  assert.equal(other.learning.matched, 0);
  run(selected, book);
  const n = E.count(book);
  const repeat = run(selected, book);
  assert.ok(repeat.verified);
  assert.equal(E.count(book), n);
  assert.equal(repeat.learning.added, 0);
});
test('停止试算、进入复验后中断、关闭学习均不能污染原库', () => {
  const book = E.empty();
  run(q(1), book);
  const raw = E.encode(book);
  for (const kind of ['result', 'adopt', 'replay']) {
    const it = A.run(q(0), {}, null, book);
    for (;;) {
      const v = it.next();
      assert.ok(!v.done);
      if (v.value.event === kind || v.value.kind === kind) break;
    }
    it.return();
    assert.equal(E.encode(book), raw);
  }
  const r = run(q(0) + '关闭学习', book);
  assert.equal(r.learning.enabled, false);
  assert.equal(E.encode(book), raw);
});
test('学习库只含有界数值响应。异常数据不能夹带问题、射程、轨迹或脚本', () => {
  const book = E.empty();
  run(q(0), book);
  const raw = E.encode(book);
  assert.equal(raw.includes('电子'), false);
  assert.equal(raw.includes('stage'), false);
  assert.equal(raw.includes('trajectory'), false);
  assert.deepEqual(E.read(raw), book);
  for (const edit of [
    (b) => (b.script = ''),
    (b) => b.groups.push(b.groups[0]),
    (b) => (b.groups[0].id = 'question'),
    (b) => (b.groups[0].data[0][0] = 1.2),
    (b) => (b.groups[0].data[0][1] = null),
    (b) => (b.groups[0].data[0][1] = 1e14),
    (b) => b.groups[0].data[0].push(3),
    (b) => (b.groups[0].data = Array(73).fill([0, 1])),
  ]) {
    const x = structuredClone(book);
    edit(x);
    assert.throws(() => E.read(JSON.stringify(x)));
  }
  assert.throws(() => E.read(' '.repeat(E.maxBytes + 1)));
});
test('伪造的历史拟合即使给出理想预估，也必须接受真实积分检验', () => {
  const book = E.empty();
  run(q(0), book);
  const b = book.groups[0];
  for (const row of b.data) row[1] = 2.8 + 2 * (0.7 + 5.6 * row[0] - 2.8);
  const r = run(selected, book, { branchBudget: 2 });
  const p = proposed(r);
  assert.equal(r.verified, false);
  assert.ok(!p.verified);
  near(p.forecast.posx, 5.25);
  near(p.measured.posx, 4.025);
  assert.equal(r.resolved, 2);
  assert.throws(() => IO.scene(r));
});
test('历史样本能跨 MCP 与 HTTP 的同一契约传回，服务端不记忆其他请求', () => {
  const invoke = (args) => call('world_protocol', args);
  const a = invoke({ action: 'run', question: q(0) });
  const b = invoke({ action: 'run', question: selected, historyJson: a.historyJson });
  const independent = invoke({ action: 'run', question: selected });
  assert.ok(a.verified && b.verified && independent.verified);
  assert.equal(E.count(E.read(a.historyJson)), a.learning.returned);
  assert.match(b.learning.proposals[0], /历史响应/);
  assert.equal(b.backtracks[0].winner, 2);
  assert.equal(independent.learning.before, 0);
  assert.equal(independent.backtracks[0].attempts, 5);
  const draft = invoke({ question: selected, historyJson: b.historyJson });
  assert.equal(draft.historyJson, b.historyJson);
  assert.equal(draft.frames, 0);
  const no = invoke({ question: selected, action: 'run', backtrack: false, learn: false });
  assert.equal(no.verified, false);
  assert.equal(no.sceneJson, '');
  assert.equal(no.backtracks.length, 0);
  assert.throws(() => invoke({ question: selected, historyJson: '{}' }));
  assert.throws(() => invoke({ question: selected, historyJson: 'x'.repeat(40001) }));
});
test('条件文件只携带问题与权限，重导入结果时不采信任何候选和样本', () => {
  const policy = { backtrack: false, branchBudget: 3, learn: false };
  const input = IO.input(q(0), policy);
  const result = IO.packet(run(q(0), E.empty(), policy));
  result.result.verified = true;
  result.result.backtracks = [{ verified: true }];
  result.result.learning.added = 99999;
  const again = IO.read(JSON.stringify(result));
  assert.deepEqual(again, input);
  const r = run(again.question, E.empty(), again.policy);
  assert.equal(r.verified, false);
  assert.equal(r.backtracks.length, 0);
  assert.equal(r.learning.added, 0);
});
