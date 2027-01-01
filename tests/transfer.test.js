'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/live-protocol');
const E = A.experience;
const P = require('../src/live-protocol-plan');
const IO = require('../src/live-protocol-io');
const B = require('../src/live-builder');
const N = require('../src/live-notebook');
const { call } = require('../design/interfaces.cjs');
const run = (q, b = E.empty(), opt = {}) => B.complete(A.run(q, opt, null, b));
const near = (x, y, tol = 1e-7) =>
  assert.ok(Number.isFinite(x) && Math.abs(x - y) < tol, x + ' vs ' + y);
const [, source, target] = A.pairs[0];
const cached = new Map();
function pair(i) {
  if (!cached.has(i)) {
    const [, x, y] = A.pairs[i];
    const book = E.empty();
    const events = [],
      it = A.paired(x, y, {}, null, book);
    let r;
    for (;;) {
      const { value: e, done } = it.next();
      if (done) {
        r = e;
        break;
      }
      if (
        e.kind === 'transfer' ||
        e.kind === 'arm' ||
        e.kind === 'redesign' ||
        e.event === 'result'
      )
        events.push(structuredClone(e));
    }
    cached.set(i, { r, events, book });
  }
  return cached.get(i);
}
function replay(r) {
  const t = new N.Tape(N.restore(JSON.parse(JSON.stringify(IO.scene(r)))));
  for (const s of r.stages) {
    assert.equal(t.now.frame, s.from);
    while (t.now.frame < s.terminal.frame) t.advance();
    assert.deepEqual(P.snapshot(t.now), s.terminal);
  }
  assert.equal(t.now.frame, r.checks.at(-1).frame);
  assert.ok(r.checks.every((c) => c.passed));
}
for (const [i, [name]] of A.pairs.entries())
  test('隔离来源、无历史对照、迁移实算和独立重建 · ' + name, () => {
    const { r, events, book } = pair(i);
    assert.ok(
      r.training.isolated && r.training.source.verified && r.training.cold.verified && r.verified,
    );
    assert.ok(r.comparison.comparable && r.comparison.assisted);
    assert.equal(r.learning.before, r.training.samples);
    assert.ok(r.training.samples >= 3 && E.count(book) >= r.training.samples);
    assert.deepEqual(
      events.filter((e) => e.kind === 'arm').map((e) => e.name),
      ['source', 'cold', 'warm'],
    );
    const forecast = events.findIndex((e) => e.event === 'forecast');
    const compare = events.findIndex((e) => e.event === 'compare');
    assert.ok(forecast > events.findIndex((e) => e.name === 'warm') && compare > forecast);
    assert.equal(events[forecast].insight.observed, undefined);
    const results = IO.transfers(r);
    assert.ok(results.length > 0);
    const v = r.learning.transfers.at(-1);
    assert.deepEqual(events.filter((e) => e.event === 'forecast').at(-1).insight.trace, v.trace);
    assert.ok(v.verified || v.correction?.accepted);
    assert.ok(v.sources.every((s) => r.training.groups.some((g) => g.id === s.id)));
    assert.equal(r.learning.proposals.length, 0);
    if (!v.fixed) assert.ok(Math.abs(v.final - v.target) <= v.tolerance);
    else assert.ok(v.target === null && Math.abs(v.error) <= v.tolerance);
    assert.ok(v.sources.every((s) => s.rows >= 3));
    assert.equal(r.stages[v.stage - 1].selected.readings[v.key].value, v.final);
    replay(r);
  });
test('仅有端点的 CO 历史迁移到 N₂ 时，先冻结，再逐步核对和回到第二阶段调节夹具', () => {
  const b = E.empty();
  run(source, b);
  for (const g of b.groups) delete g.law;
  const r = run(target, b),
    v = r.learning.transfers[0];
  assert.equal(v.family, 'length');
  assert.match(v.destination, /N₂.*恒力夹具/);
  assert.match(v.sources[0].source, /CO.*弹性拉伸器/);
  assert.ok(v.sources[0].materialChanged && v.sources[0].deviceChanged && v.mismatch);
  assert.equal(v.stage, 3);
  assert.equal(v.scope, 'rollback');
  assert.equal(v.first.step, 16);
  assert.equal(r.backtracks[0].axes[0].stage, 1);
  const err = v.actual.map((y, j) => y - v.trace[j]);
  assert.equal(
    err.findIndex((e) => Math.abs(e) > v.tolerance),
    v.first.step,
  );
  near(Math.max(...err.map(Math.abs)), Math.abs(v.worst.delta));
  near(err.reduce((n, e) => n + Math.abs(e), 0) / err.length, v.mean);
  near(v.response.ratio, (v.observed - v.origin) / (v.forecast - v.origin));
  near(v.forecast, 2.1);
  near(v.observed, 1.81574273, 1e-6);
  assert.ok(v.correction.params[0] > v.input);
  assert.match(v.reason, /上调/);
  assert.deepEqual(v.finalTrace, r.stages[2].selected.readings.distance.samples);
  assert.notDeepEqual(v.finalTrace, v.actual);
  assert.ok(r.backtracks[0].rows.filter((x) => x.phase === 'calibrate').length >= 1);
});
for (const i of [6, 7]) {
  test('位置和速度均须逐步核对，不合并两个不同量纲的残差 · ' + A.pairs[i][0], () => {
    const { r, events } = pair(i),
      both = IO.transfers(r);
    assert.equal(both.length, 2);
    const frozen = events.find((e) => e.event === 'forecast').insight;
    assert.deepEqual(frozen.other.trace, both[1].trace);
    assert.ok(both[0].key.startsWith('pos') && both[1].key.startsWith('vel'));
    assert.notEqual(both[0].unit, both[1].unit);
    for (const v of both) {
      assert.equal(v.controls.length, 2);
      assert.ok(v.controls[0].stage < v.controls[1].stage);
      assert.equal(v.trace.length, v.actual.length);
      assert.equal(v.trace.length, v.key.endsWith('y') ? 121 : 41);
      near(v.final, v.target, v.tolerance);
      assert.deepEqual(v.actual, r.stages[v.stage - 1].selected.readings[v.key].samples);
    }
    assert.ok(r.comparison.cold.trials > r.comparison.warm.trials);
    assert.equal((IO.csv(r).match(/迁移逐步对照/g) || []).length, both[0].trace.length * 2);
  });
  test('来源读数偏大 25% 时，位置与速度的联合校正只使用新装置实测 · ' + A.pairs[i][0], () => {
    const [, x, y] = A.pairs[i],
      b = E.empty();
    run(x, b);
    for (const g of b.groups) for (const row of g.data) row[g.n] *= 1.25;
    const corrected = run(y, E.read(E.encode(b))),
      both = IO.transfers(corrected);
    assert.ok(corrected.verified && both.length === 2 && both.some((t) => t.mismatch));
    assert.deepEqual(
      corrected.backtracks[0].rows.map((t) => t.phase),
      ['base', 'transfer', 'calibrate'],
    );
    for (const v of both) {
      assert.ok(v.correction.accepted && v.finalTrace);
      near(v.final, v.target, 1e-6);
      assert.ok(
        v.correction.params.every(
          (x, i) =>
            x >= corrected.backtracks[0].axes[i].min && x <= corrected.backtracks[0].axes[i].max,
        ),
      );
      assert.ok(Math.abs(v.final - v.target) < Math.abs(v.observed - v.target));
    }
    replay(corrected);
  });
  test('从联合飞行历史分解出单脉冲规律，换新对象实算，样本不重复计数 · ' + A.pairs[i][0], () => {
    const [, x, y] = A.pairs[i],
      b = E.empty();
    const from = run(y, b);
    assert.ok(from.verified && b.groups[0].basis);
    const r = run(x, E.read(E.encode(b))),
      v = r.learning.transfers[0];
    assert.ok(r.verified && v.sources.length);
    assert.ok(v.sources.every((s) => s.source.includes('双脉冲分解')));
    assert.equal(IO.sourceCount(v), b.groups[0].data.length);
    const bad = structuredClone(b);
    bad.groups[0].basis.parts.reverse();
    bad.groups[0].basis.parts[1] = bad.groups[0].basis.parts[0];
    assert.throws(() => E.read(JSON.stringify(bad)));
  });
}
test('故意在来源、对照、预测和实算后取消，持久学习库均不发生变化', () => {
  const b = E.empty();
  run(A.pairs[2][1], b);
  const before = E.encode(b);
  for (const phase of ['source', 'cold', 'forecast', 'compare']) {
    const it = A.paired(source, target, {}, null, b);
    let hit = false;
    for (const e of it)
      if ((e.kind === 'arm' && e.name === phase) || (e.kind === 'transfer' && e.event === phase)) {
        hit = true;
        break;
      }
    assert.ok(hit);
    assert.equal(E.encode(b), before);
  }
});
test('断键事件不插造连续轨迹，不以未测到的断键时刻作数值 0', () => {
  const { r } = pair(4),
    v = r.learning.transfers[0];
  assert.equal(v.family, 'rupture');
  assert.equal(v.trace, null);
  assert.equal(v.mean, null);
  assert.equal(v.finalTrace, null);
  assert.ok(v.observed > 0 && v.mismatch && v.correction.accepted);
  assert.match(v.reason, /断键比预估/);
});
test('刚度上限不足时保留原装置证据，在预算范围内换装复核，不改成键初态或目标', () => {
  const { r, events } = pair(5);
  const swap = r.replan;
  assert.ok(swap.verified && events.some((e) => e.kind === 'redesign'));
  assert.ok(swap.prior.rows.every((p) => p.params[0] <= 2));
  assert.ok(r.backtracks[0].rows.every((p) => p.params[0] <= 60));
  assert.equal(swap.spent + swap.remaining, r.policy.branchBudget);
  assert.ok(swap.spent + r.backtracks[0].rows.length <= r.policy.branchBudget);
  assert.deepEqual(r.stages[0].terminal, pair(0).r.stages[0].terminal);
  assert.deepEqual(r.stages[2].goals, pair(0).r.stages[2].goals);
  assert.match(IO.redesign(r), /恒力夹具/);
  assert.match(IO.report(r), /弹性拉伸器/);
});
test('跨量纲或只有两组样本时独立求解。关闭迁移不影响历史学习', () => {
  const b = E.empty();
  run(source, b);
  const other = run(A.pairs[1][2], structuredClone(b));
  assert.ok(other.verified && !other.learning.transfers.length);
  const off = run(target, structuredClone(b), { transfer: false });
  assert.ok(
    off.verified &&
      off.learning.enabled &&
      !off.learning.transferEnabled &&
      !off.learning.transfers.length,
  );
  const tiny = structuredClone(b);
  for (const g of tiny.groups) g.data = g.data.slice(0, 2);
  assert.equal(run(target, tiny).learning.transfers.length, 0);
  assert.throws(() => B.complete(A.paired(source, target, { learn: false })), /启用/);
  assert.throws(() => B.complete(A.paired(target, target)), /不同条件/);
});
test('高偏差提议、预算用尽时不将预测写入实验页，也不会把失败标作成功', () => {
  const b = E.empty();
  run(source, b);
  const r = run(A.pairs[8][2], b, { branchBudget: 2, forceLearning: false });
  assert.ok(!r.verified && r.resolved === 2);
  assert.deepEqual(
    r.checks.map((c) => c.frame),
    r.stages.slice(0, 2).map((s) => s.terminal.frame),
  );
  assert.equal(r.backtracks[0].rows.length, 2);
  const v = r.learning.transfers[0];
  assert.ok(v.mismatch && !v.verified && !v.correction.accepted && !v.correction.retried);
  assert.throws(() => IO.scene(r));
});
test('外推到零会卸载时，CH 使用正载荷保护观测通道，保留首轮错误数据', () => {
  const b = E.empty();
  run(source, b);
  for (const g of b.groups) delete g.law;
  const r = run(target.replace('N2', 'CH').replace('13', '11').replace('2.1', '2.35'), b);
  const v = r.learning.transfers[0];
  assert.ok(r.verified && v.guarded && v.input > 0 && Number.isFinite(v.observed));
  assert.ok(v.mismatch && v.correction.accepted);
  assert.ok(r.backtracks[0].rows.every((t) => t.params[0] > 0));
  near(v.final, 2.35, 0.01);
});
test('学习文件对元数据、单位类型和形状严格校验。v1 继续支持原有同装置学习', () => {
  const b = E.empty();
  run(source, b);
  const raw = E.encode(b);
  assert.ok(!raw.includes('自主') && !raw.includes('问题') && !raw.includes('steps'));
  for (const patch of [
    { mass: -1 },
    { period: 0 },
    { span: 0 },
    { kind: '<svg>' },
    { rig: 'heat' },
    { metric: 'sphereK' },
    { curve: [1] },
    { curve: Array(9).fill(2) },
    { secret: 1 },
  ]) {
    const a = E.read(raw);
    Object.assign(a.groups.find((g) => g.scale).scale, patch);
    assert.throws(() => E.read(JSON.stringify(a)));
  }
  const old = JSON.parse(raw);
  old.format = 'world-lab/experience-1';
  assert.throws(() => E.read(JSON.stringify(old)));
  old.groups.forEach((g) => {
    delete g.scale;
    delete g.law;
  });
  const converted = E.read(JSON.stringify(old));
  assert.equal(E.count(converted), E.count(b));
  assert.equal(run(target, structuredClone(converted)).learning.transfers.length, 0);
  assert.ok(run(source, converted).learning.matched > 0);
});
test('导入只读两道题的约束，CSV 内原始、预测与校正曲线逐帧可核对', () => {
  const r = B.complete(A.paired(source, A.pairs[8][2], { forceLearning: false })),
    v = r.learning.transfers[0];
  const packet = structuredClone(IO.packet(r));
  const spec = IO.input(A.pairs[8][2], { forceLearning: false }, source);
  packet.result.stages[2].selected.value = 999;
  packet.result.training.source.question = '冒充来源题';
  assert.deepEqual(IO.read(JSON.stringify(packet)), spec);
  assert.equal(spec.format, 'world-lab/transfer-input-1');
  assert.throws(() => IO.read(JSON.stringify({ ...spec, solution: 1 })));
  const rows = IO.csv(r).split(/\r?\n/);
  assert.equal(rows.filter((x) => x.includes('迁移逐步对照')).length, v.trace.length);
  assert.equal(rows.filter((x) => x.includes('校正后逐步复算')).length, v.finalTrace.length);
  assert.match(IO.report(r), /首次超出/);
});
test('同一物质和载荷下同时保留端点模型、受力估计和真实测量。拟合没有目标候选的读数', () => {
  const R = require('../src/live-radial-response');
  const n = pair(0),
    f = pair(9),
    v = n.r.learning.transfers[0],
    fixed = f.r.learning.transfers[0];
  assert.ok(v.law.points > 100 && v.law.drives >= 3);
  assert.equal(v.law.drives, n.r.training.source.attempts);
  assert.equal(v.law.order, 4);
  // The short N2 baseline does not warrant four more degrees of freedom.
  // The biased-source case separately requires and verifies a refit.
  assert.equal(v.law.baselineFit, undefined);
  assert.ok(v.law.adjustment < 1e-5 && v.reference.trace.length === v.trace.length);
  assert.ok(v.law.coefficients.every((x) => x > 0));
  assert.ok(Math.abs(v.error) < Math.abs(v.law.linear - v.observed));
  assert.deepEqual(v.law.coefficients, fixed.law.coefficients);
  assert.equal(fixed.target, null);
  assert.ok(fixed.fixed && fixed.verified && f.r.probe.input === 24);
  near(R.fixed(v.law, 24), fixed.forecast);
  assert.equal(f.r.probe.baseline.value, v.origin);
  assert.equal(f.r.probe.checks.length, 3);
  assert.ok(!f.r.backtracks.length && f.r.comparison.cold.trials === 2);
  assert.match(IO.csv(f.r), /基线逐步读数/);
  assert.match(IO.report(f.r), /不设置期望间距/);
  const observed = f.r.stages[2].selected.readings.distance.samples;
  assert.deepEqual(fixed.actual, observed);
});
test('保留三项模型回归 · H₂ 在高敏感区回溯，首次预测、重估和最终实测不可混写', () => {
  const r = B.complete(A.paired(source, A.pairs[8][2], { forceLearning: false }));
  const v = r.learning.transfers[0],
    track = r.backtracks[0];
  assert.ok(v.mismatch && v.refit && v.refit.drives === 2 && v.correction.accepted);
  assert.ok(v.law.slope > 1);
  assert.equal(v.observed, track.rows[1].measured.distance);
  assert.equal(v.refit.observed, track.rows[2].measured.distance);
  assert.ok(v.refit.input !== v.input);
  assert.equal(v.finalTrace.at(-1), v.final);
  assert.ok(Math.abs(v.final - v.target) < Math.abs(v.observed - v.target));
  assert.ok(Math.abs(v.final - v.target) <= v.tolerance);
  assert.match(IO.csv(r), /目标轨迹重拟合/);
});
test('固定载荷预测超差仍能如实导出同一装置。没有目标就不能自行更改力', () => {
  const b = E.empty();
  run(source, b);
  const q = A.pairs[9][2].replace('N2', 'H2').replace('24 eV', '7 eV').replace('13 fs', '9.5 fs');
  const r = run(q, b, { forceLearning: false });
  const v = r.learning.transfers[0];
  assert.ok(r.verified && v.mismatch && !v.verified);
  assert.equal(v.input, 7);
  assert.equal(v.target, null);
  assert.equal(v.margin, null);
  assert.equal(v.correction, null);
  assert.equal(r.backtracks.length, 0);
  assert.equal(v.final, r.stages.at(-1).selected.readings.distance.value);
  assert.match(v.reason, /固定拉力未调整/);
  replay(r);
  const cold = run(q);
  assert.ok(cold.verified && !cold.learning.transfers.length);
  assert.deepEqual(cold.checks, r.checks);
  assert.deepEqual(
    cold.stages.map((s) => s.terminal),
    r.stages.map((s) => s.terminal),
  );
});
test('不同定载实验只积累独立实测值，不能从两点外推。第三个独立载荷后允许跨装置', () => {
  const b = E.empty();
  const q = A.pairs[9][2];
  run(q, b);
  assert.equal(E.count(b), 2);
  assert.equal(run(source, structuredClone(b)).learning.transfers.length, 0);
  run(q.replace('24 eV', '21 eV'), b);
  assert.equal(E.count(b), 3);
  const reverse = run(source, E.read(E.encode(b)));
  assert.ok(reverse.verified && reverse.learning.transfers[0].law);
  assert.match(reverse.learning.transfers[0].destination, /弹性拉伸器/);
  const group = b.groups[0];
  for (const law of [
    { coefficients: [1, 0, 3] },
    { points: Infinity },
    { error: -0.1 },
    { drives: 1 },
    { prompt: 'extra' },
  ]) {
    const bad = structuredClone(b);
    bad.groups[0].law = { ...group.law, ...law };
    assert.throws(() => E.read(JSON.stringify(bad)));
  }
});
test('间距目标和固定拉力探测不能混用，定载问题不能默默改变上限', () => {
  const q = A.pairs[9][2];
  for (const wrong of [
    q.replace('24 eV', '30 eV'),
    q.replace('24 eV', '-3 eV'),
    q + '最大拉力10 eV/Å',
    q.replace('预测核间距', '要求核间距1.5 Å'),
    q.replace('24 eV/Å', '24 N'),
    q + '卸载。',
  ])
    assert.throws(() => A.plan(wrong));
});
test('末间距和是否连续成键独立判定。不可兼得时停止搜索，不归档为成功', () => {
  const same = pair(8).r;
  assert.equal(same.stages.at(-1).terminal.bonds.length, 0);
  assert.match(IO.connectivity(same), /断键.*H \+ H/);
  const b = E.empty();
  run(source, b);
  const locked = run(A.pairs[8][2] + '全程不得断键。', structuredClone(b));
  assert.ok(!locked.verified && !locked.complete);
  const conflict = locked.backtracks.at(-1).conflict;
  assert.ok(conflict.kind === 'bond' && conflict.minimum > conflict.cutoff);
  assert.equal(locked.backtracks.at(-1).rows.length, 0);
  assert.throws(() => IO.scene(locked));
  const kept = run(target + '全程不得断键。', b);
  assert.ok(kept.verified && kept.learning.transfers.length === 1);
  assert.match(IO.connectivity(kept), /全程不断键/);
  for (const s of kept.stages.slice(1)) {
    assert.equal(s.selected.readings.cleaves.value, 0);
    assert.equal(s.terminal.bonds.length, 1);
  }
  replay(kept);
});
test('三组历史同时预测另一种分子，权重归一化。独立对照不混入旧库', () => {
  let b = E.empty();
  for (const kind of ['CO', 'N2', 'O2']) {
    const one = E.empty();
    assert.ok(run(source.replace('CO', kind), one).verified);
    b = E.merge(b, one);
  }
  const old = E.read(E.encode(b));
  old.groups.forEach((g) => delete g.law);
  assert.ok(E.merge(b, old).groups.every((g) => g.law));
  const q = target.replace('N2', 'NO');
  const r = run(q, structuredClone(b));
  const v = r.learning.transfers[0];
  assert.ok(r.verified && v.sources.length === 3);
  near(
    v.sources.reduce((a, s) => a + s.weight, 0),
    1,
  );
  assert.ok(v.sources.every((s) => s.materialChanged && s.deviceChanged));
  assert.ok(v.law.sourceIds.length === 3);
  const single = B.complete(A.paired(source, q, {}, null, b));
  assert.equal(single.learning.transfers[0].sources.length, 1);
  assert.equal(single.training.samples, 5);
  assert.ok(b.groups.length === 4);
});
test('世界实验 API 能以来源问题或数值库学习，拒绝混入其他历史的对照', () => {
  const invoke = (q) => call('world_protocol', { action: 'run', question: target, ...q });
  const direct = invoke({ sourceQuestion: source });
  assert.ok(direct.verified && direct.comparison && direct.transferTrials.length);
  const past = call('world_protocol', { action: 'run', question: source });
  const warm = invoke({ historyJson: past.historyJson });
  assert.ok(warm.verified && warm.transferTrials.length);
  assert.throws(() => invoke({ sourceQuestion: source, historyJson: past.historyJson }));
  assert.equal(invoke({ historyJson: past.historyJson, transfer: false }).transferTrials.length, 0);
});
