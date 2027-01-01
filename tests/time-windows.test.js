'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../src/live-builder');
const A = require('../src/live-protocol');
const IO = require('../src/live-protocol-io');
const N = require('../src/live-notebook');
const D = require('../src/live-dynamics');
const q = (i) => A.recovery[i][1];
test('被动热浴同时满足调温与保持的系数区间互斥。隔热后不套用原冲突判定', () => {
  const { question } = require('../examples/World-Lab-v0.35-drift.json');
  const cooling = question
    .replace('球温290', '球温350')
    .replace('热浴温度350', '热浴温度290')
    .replace('末温度310', '末温度330');
  for (const text of [question, cooling]) {
    const r = run(text),
      b = r.backtracks[0];
    assert.equal(r.verified, false);
    assert.equal(b.conflict.kind, 'film');
    assert.equal(b.rows.length, 0);
    const h = (t) => -Math.log((320 - t) / 30) / (4 * Math.PI * 0.1 ** 2 * 3 * (1 / 500 + 1 / 500));
    near(b.conflict.allowed[0], h(309.9));
    near(b.conflict.required[1], (h(310.1) * 3) / 5);
    assert.ok(b.conflict.allowed[0] > b.conflict.required[1]);
  }
  const changed = run(question.replace('2秒。', '2秒，允许自动隔热。'));
  assert.ok(changed.verified);
  assert.equal(changed.backtracks.length, 0);
});
const run = (i, opts) => B.complete(A.run(typeof i === 'number' ? q(i) : i, opts));
const near = (x, y, eps = 1e-5) =>
  assert.ok(Number.isFinite(x) && Math.abs(x - y) < eps, x + ' vs ' + y);
test('仅给定加载、卸载、观测时序时，自动规划从成键到断键，末段确实无拉伸器', () => {
  const r = run(22),
    [a, b, c] = r.stages;
  assert.equal(r.strategy, '由装置时序拆分');
  assert.ok(r.verified);
  assert.equal(a.selected.readings.products.value, 1);
  assert.equal(b.start.bonds.length, 1);
  assert.equal(c.start.bonds.length, 1);
  assert.equal(c.action.pull, false);
  assert.equal(c.terminal.bonds.length, 0);
  assert.equal(c.selected.readings.cleaveTime.value, 3);
  assert.equal(c.selected.audit.load, undefined);
  const t = new N.Tape(N.restore(JSON.parse(JSON.stringify(IO.scene(r)))));
  let peak = 0;
  for (let tick = 1; tick <= c.terminal.frame; tick++) {
    t.advance();
    if (tick <= b.from || tick > c.from) assert.ok(!t.now.pull);
    if (tick > b.from && tick <= c.from) {
      assert.ok(t.now.pull);
      const load = D.matter.pull(t.now);
      peak = Math.max(peak, Math.abs(load.tension));
      near(
        b.selected.readings.pullWork.samples[tick - b.from] + load.energy,
        b.selected.audit.load.release +
          0.5 * b.action.pull.k * (b.selected.readings.distance.value - b.action.pull.length) ** 2,
      );
    }
  }
  const load = b.selected.audit.load;
  assert.ok(load.peak >= peak);
  assert.ok(load.maxError < 1e-10);
  assert.equal(b.selected.readings.pullWork.samples[0], 0);
  near(load.work, b.selected.readings.pullWork.value);
  near(load.peak, b.selected.readings.pullPeak.value);
  assert.match(IO.report(r), /装置势能下降/);
  const back = r.backtracks[0];
  assert.equal(back.baseline.cleaveTime, null);
  assert.equal(back.controls[0].values.cleaveTime, null);
  assert.equal(back.from, 2);
  assert.equal(back.failed, 3);
});
test('固定装载前观察时间也支持卸载。作用于原子的功与实际采样的储能逐时刻抵消', () => {
  const r = run(
    '先从空白搭建 CO，观察7 fs，要求成键数至少1。然后安装拉伸器，拉伸器静长3.6 Å，调节拉伸器刚度3到24 eV/Å²，观察6fs，记录末间距、拉伸器做功、峰值拉力、拉伸势能、相对机械能。最后拆下拉伸器，只观察12fs，要求首次断键时刻 3 fs。',
  );
  const s = r.stages[1].selected;
  const a = s.readings.pullWork.samples,
    b = s.readings.pullEnergy.samples;
  assert.equal(a.length, 61);
  for (const [i, y] of a.entries()) near(y + b[i], b[0]);
  near(s.audit.load.work, 27.5538857);
  assert.equal(r.stages[2].selected.readings.cleaveTime.value, 3);
  assert.equal(r.stages[2].action.pull, false);
});
test('关机后滑行问题按描述的质量和时长解算，时长和目标改变会重新计算推力', () => {
  for (const [mass, off, goal] of [
    [3, 2.5, 5.6],
    [2.1, 2, 4.8],
    [1.5, 1.5, 5.1],
  ]) {
    const text = q(20)
      .replace('3kg', mass + 'kg')
      .replace('2.5秒', off + '秒')
      .replace('5.6米', goal + '米');
    const r = run(text);
    assert.equal(r.strategy, '由装置时序拆分');
    assert.ok(r.verified);
    const [a, b] = r.stages;
    const t = 1.5 + off;
    near(r.backtracks[0].applied[0], (mass * (goal - 0.8 * t)) / (0.4 * (t - 0.2)));
    near(b.selected.readings.posx.value, goal);
    assert.equal(a.terminal.frame, 30);
    assert.equal(b.terminal.frame, t * 20);
    assert.ok(!b.action.pulse);
    assert.equal(run(text, { hardware: false }).verified, false);
  }
});
test('断电后漂移问题保留关断时的粒子速度，新目标反转偏转场', () => {
  const plus = run(21),
    minus = run(q(21).replace('0.25 Å', '-0.25 Å'));
  assert.ok(plus.verified && minus.verified);
  const a = plus.backtracks[0],
    b = minus.backtracks[0];
  near(a.applied[0], -0.2);
  near(b.applied[0], 0.2);
  near(a.after.posy, 0.25);
  near(b.after.posy, -0.25);
  near(a.boundary.velocity[1], -b.boundary.velocity[1]);
  assert.equal(plus.stages[1].terminal.frame, 60);
  assert.equal(plus.stages[1].start.objects[0][6], plus.stages[0].terminal.objects[0][6]);
});
test('不能突破推力上限。未达到目标时报告采样的实际区间', () => {
  const r = run(q(20).replace('6N', '1N'), { branchBudget: 6 });
  assert.equal(r.verified, false);
  const b = r.backtracks[0];
  assert.ok(b.rows.every((row) => Math.abs(row.params[0]) <= 1));
  assert.match(b.reason, /回溯预算/);
  assert.match(b.evidence.join(' '), /本轮测得/);
  assert.equal(b.conflict, undefined);
});
