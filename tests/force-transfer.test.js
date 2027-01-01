'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const A = require('../src/live-protocol'),
  B = require('../src/live-builder'),
  IO = require('../src/live-protocol-io');
const R = require('../src/live-radial-response'),
  Balance = require('../src/live-physics-audit'),
  D = require('../src/live-dynamics');
const api = require('../design/interfaces.cjs');
const E = A.experience,
  run = (q, b = E.empty(), policy = {}) => B.complete(A.run(q, policy, null, b));
const src = A.pairs[0][1],
  q = A.pairs[12][2];
const grid = { materials: ['NH', 'CH', 'H₂'], loads: [4, 5, 7] };
let frozen;
function library() {
  if (!frozen) {
    const b = E.empty();
    assert.ok(run(src, b).verified);
    frozen = E.encode(b);
  }
  return E.read(frozen);
}
for (const i of [10, 11, 12, 13])
  test('同一 CO 历史、同一拉力和读数，比较两套事先登记的预测 · ' + A.pairs[i][0], () => {
    const b = library(),
      it = A.run(A.pairs[i][2], {}, null, b);
    let stage,
      forecast,
      started = false,
      result;
    for (;;) {
      const { value: e, done } = it.next();
      if (done) {
        result = e;
        break;
      }
      if (e.kind === 'probe') stage = e.label;
      if (e.event === 'forecast') {
        assert.equal(stage, '定载');
        assert.ok(!started && !forecast);
        forecast = structuredClone(e.insight);
        assert.equal(forecast.reference.error, undefined);
        assert.equal(forecast.actual, undefined);
        assert.equal(forecast.input, forecast.reference.input);
        assert.equal(forecast.target, null);
        assert.equal(E.encode(b), frozen);
      }
      if (stage === '定载' && e.kind === 'integrate') {
        assert.ok(forecast);
        started = true;
      }
    }
    const [t] = IO.transfers(result);
    assert.ok(started && t.verified && t.fixed && result.verified && t.law.order === 4);
    assert.deepEqual(t.trace, forecast.trace);
    assert.deepEqual(t.reference.trace, forecast.reference.trace);
    assert.equal(t.observed, result.stages.at(-1).selected.readings.distance.value);
    assert.ok(Math.abs(t.error) < 1e-6 && Math.abs(t.reference.error) > 0.01);
    assert.equal(
      t.reference.first.step,
      t.actual.findIndex((y, j) => Math.abs(y - t.reference.trace[j]) > t.tolerance),
    );
    assert.ok(IO.physicalChecks(result).every((v) => v.passed && v.relative <= 1e-7));
    assert.equal(result.backtracks.length, 0);
    assert.equal(t.law.coefficients.length, 4);
    assert.equal(R.fixed(t.law, t.input), t.forecast);
    assert.match(IO.report(result), /两条预测在实算前冻结/);
    assert.match(IO.csv(result), /三项逐步对照/);
    assert.equal(
      t.reference.forecast,
      IO.transfers(run(A.pairs[i][2], library(), { forceLearning: false }))[0].forecast,
    );
  });
test('面对系统性偏差，用本机基线修正受力系数，不查看测试载荷的读数', () => {
  const b = library();
  b.groups[0].law.surface.coefficients[0] *= 1.03;
  const y = [q, A.pairs[13][2]].map((s) => IO.transfers(run(s, structuredClone(b)))[0]);
  const fit = y[0].law.baselineFit;
  assert.ok(fit.points >= 8 && fit.after < 0.01 * fit.before && y[0].verified);
  assert.deepEqual(y[0].law.coefficients, y[1].law.coefficients);
  assert.deepEqual(fit, y[1].law.baselineFit);
  assert.notEqual(y[0].law.coefficients[0], b.groups[0].law.surface.coefficients[0]);
  assert.notEqual(y[0].forecast, y[1].forecast);
});
test('缩紧预测容差仅改变判分，保留首次超差、末态与装置', () => {
  const problem = q
    .replace('7 eV', '7.15 eV')
    .replace('30 eV', '26 eV')
    .replace('9.5 fs', '13.1 fs');
  const wide = run(problem, library()),
    narrow = run(problem + '预测容差 0.0000001 Å。', library());
  const a = IO.transfers(wide)[0],
    b = IO.transfers(narrow)[0];
  assert.ok(wide.verified && narrow.verified && a.verified && b.mismatch && !b.verified);
  assert.ok(b.first.step > 0 && b.actual.length === b.trace.length);
  assert.deepEqual(wide.page, narrow.page);
  assert.deepEqual(a.trace, b.trace);
  assert.equal(narrow.probe.input, 7.15);
  assert.equal(narrow.backtracks.length, 0);
  assert.ok(IO.scene(narrow));
});
test('卸载后切断作用，不能把弹簧刚度直接当作恒力', () => {
  const p =
    '自主制备 CH，使用弹性拉伸器，静长2.91 Å，基线刚度10 eV/Å²，固定刚度4 eV/Å²，预加载4.6 fs后卸载，成键后第10.2 fs 预测核间距。';
  const a = run(p, library()),
    c = run(p.replace('后卸载', ''), library());
  const t = IO.transfers(a)[0];
  assert.equal(a.probe.unit, 'eV/Å²');
  assert.equal(t.law.condition.active, 46);
  assert.equal(t.law.condition.total, 102);
  assert.equal(a.stages.at(-1).action.pull, false);
  assert.ok(t.verified && a.verified && c.verified);
  assert.ok(Math.abs(t.observed - IO.transfers(c)[0].observed) > 0.1);
  assert.throws(() => A.plan(p.replace('刚度4 eV/Å²', '刚度4 eV/Å')));
  assert.throws(() => A.plan(p.replace('预加载4.6 fs', '')));
  assert.throws(() => A.plan(p + '刚度上限9 eV/Å²。'));
});
test('保存与读取旧版历史，用老模型运行；禁止夹带不存在的第四项、非法维数和越界参数', () => {
  const b = library(),
    v2 = { ...structuredClone(b), format: 'world-lab/experience-2' };
  assert.throws(() => E.read(JSON.stringify(v2)));
  delete v2.groups[0].law.surface;
  const prior = E.read(JSON.stringify(v2));
  assert.equal(prior.format, E.format);
  const v = IO.transfers(run(q, prior))[0];
  assert.ok(v.mismatch && !v.reference && v.law.coefficients.length === 3);
  for (const edit of [
    (x) => x.coefficients.push(0),
    (x) => (x.coefficients[0] = -1),
    (x) => x.span.reverse(),
    (x) => (x.points = 2),
    (x) => (x.secret = 'not allowed'),
    (x) => (x.error = 1),
  ]) {
    const bad = library();
    edit(bad.groups[0].law.surface);
    assert.throws(() => E.read(JSON.stringify(bad)));
  }
});
test('仅从问题生成一个不同物质与装置的标定，盲测结果与行顺序、旧库无关', () => {
  const proposal = A.suggest(q, {}, grid),
    b = library();
  const first = B.complete(A.paired(proposal.question, q, {}, null, b, grid));
  const second = B.complete(
    A.paired(proposal.question, q, {}, null, E.empty(), {
      loads: [7, 5, 4],
      materials: ['CH', 'NH', 'H2'],
    }),
  );
  assert.equal(first.training.samples, 2);
  assert.ok(!first.training.source.question.includes('恒力'));
  assert.equal(first.sweep.total, 9);
  assert.equal(first.sweep.within, 9);
  const byName = (r) =>
    IO.sweepRows(r).sort((a, b) => a.material.localeCompare(b.material) || a.load - b.load);
  assert.deepEqual(byName(first), byName(second));
  assert.equal(first.sweep.rows.at(-1).question, q);
  for (const r of first.sweep.rows) {
    assert.ok(
      r.signal.sources.every(
        (s) => s.id === first.training.groups[0].id && s.deviceChanged && s.materialChanged,
      ),
    );
  }
  assert.ok(E.count(b) > first.training.samples + first.learning.added);
  assert.match(IO.csv(first), /矩阵逐步对照/);
  assert.match(IO.report(first), /跨物质定载盲测/);
  const input = IO.packet(first);
  input.result.sweep.rows[0].signal.forecast = 999;
  const clean = IO.read(JSON.stringify(input));
  assert.equal(clean.grid.materials[2], 'H2');
  assert.equal(clean.source, proposal.question);
  assert.equal(clean.result, undefined);
});
test('批量测量中断不写历史，检查来源重叠、超限与缺失主实验', () => {
  const b = library(),
    src = A.suggest(q, {}, grid).question;
  const it = A.paired(src, q, {}, null, b, grid);
  let event = false;
  for (const e of it)
    if (e.kind === 'score') {
      event = true;
      break;
    }
  assert.ok(event);
  assert.equal(E.encode(b), frozen);
  for (const change of [
    { materials: ['NH', 'HN', 'H2'] },
    { materials: ['OH', 'H2'] },
    { loads: [7, 30] },
    { loads: [7, 161] },
    { loads: [7, 7] },
    { loads: [4] },
    { loads: [1, 2, 3, 4, 5, 6, 7] },
    { loads: [7, NaN] },
    { bad: true },
  ]) {
    assert.throws(() => IO.input(q, {}, src, { ...grid, ...change }));
  }
  assert.throws(() => A.suggest(A.pairs[4][2]), /断键/);
  assert.throws(() => IO.input(q, {}, undefined, grid));
  assert.throws(() => IO.input(A.pairs[0][2], {}, src, grid));
});
test('协议接口返回实测前双预测、可重跑的条件及独立物理收支', () => {
  const x = api.call('world_protocol', {
    question: q,
    autoSource: true,
    grid: { materials: ['NH', 'H2'], loads: [7] },
    action: 'run',
  });
  assert.equal(x.gridTrials.length, 2);
  assert.ok(x.gridTrials.every((y) => y.verified && y.matched));
  const [t] = x.transferTrials;
  assert.ok(t.coefficients.length === 4 && t.referenceTrace.length === t.predictedTrace.length);
  assert.ok(x.physicalChecks.length >= 6 && x.gridSummary && x.sourceDesign);
  assert.equal(IO.read(x.inputJson).grid.loads[0], 7);
  assert.throws(() =>
    api.call('world_protocol', { question: q, autoSource: true, sourceQuestion: src }),
  );
});
test('独立物理核对能识别外加伪动量和质心跳变', () => {
  const w = D.blank();
  D.add(w, 'n', { x: 0 });
  D.add(w, 'h', { x: 1 });
  const v = Balance.observer({ probe: {} }, w, 1);
  const altered = structuredClone(w);
  altered.bodies[1].vx = 0.1;
  altered.bodies[1].x += 0.5;
  v.step(altered);
  const report = v.finish();
  assert.ok(!report.passed && report.checks.every((c) => c.relative > 1e-7));
});
