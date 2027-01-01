'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/live-protocol');
const B = require('../src/live-builder');
const D = require('../src/live-dynamics');
const N = require('../src/live-notebook');
const R = require('../src/live-repair');
const IO = require('../src/live-protocol-io');

const q = (i) => A.examples[i][1],
  run = (text, policy) => B.complete(A.run(text, policy));
const cache = new Map();
function example(i) {
  if (!cache.has(i)) cache.set(i, run(q(i)));
  return cache.get(i);
}
const value = (stage, key) => stage.selected.readings[key].value;
const approx = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, a + ' vs ' + b);
const control = (s, k) => s.controls.find((c) => c.key === k);
const logs = (s) => s.rounds.map((v) => v.status);
function verified(r) {
  assert.equal(r.status, 'passed', r.stages.map((s) => s.reason).join(' / '));
  assert.ok(r.complete && r.verified && r.resolved === r.stages.length);
  assert.deepEqual(
    r.checks.map((c) => c.frame),
    r.stages.map((s) => s.terminal.frame),
  );
  assert.ok(
    r.stages.every(
      (s) => s.verified && s.selected.audit.runtime === 'checked' && s.checks.every((g) => g.pass),
    ),
  );
  assert.equal(r.page.edits.length, 1);
  assert.equal(r.page.frame, 0);
  assert.equal(r.page.edits[0].state.program.end, r.checks.at(-1).frame);
}
test('没有匹配示例时从空场反推捕获、投料和测量，组合原子从零条键开始', () => {
  const old = B.initial,
    called = [];
  B.initial = (k, ...args) => {
    called.push(k);
    assert.equal(k, 'micro');
    return old(k, ...args);
  };
  try {
    const r = run('用一个碳正离子、一个电子，再加两个氧原子制备CO2，要求诱导偶极0.011 e·Å');
    verified(r);
    const [a, b, c] = r.stages;
    assert.ok(called.length > 2);
    assert.equal(a.start.counts.freeElectrons, 1);
    assert.equal(a.terminal.counts.freeElectrons, 0);
    assert.deepEqual(b.start.objects[0], a.terminal.objects[0]);
    assert.equal(b.start.objects.length, 3);
    assert.deepEqual(b.start.bonds, []);
    assert.deepEqual(b.terminal.products, [{ formula: 'CO2', ids: [1, 3, 4] }]);
    assert.deepEqual(c.start.objects, b.terminal.objects);
    approx(value(c, 'induced'), 0.011);
    assert.equal(value(c, 'products'), 1);
  } finally {
    B.initial = old;
  }
});
test('前提不足时不丢弃冲突物料，不自动更改作用定律或限额', () => {
  assert.throws(() => A.plan('只用一个氧正离子、一个电子制备 H2O，诱导偶极0.01 e·Å'), /禁止补料/);
  assert.throws(
    () => A.plan('用一个氧正离子、一个电子和三个氢原子制备 H2O，诱导偶极0.01 e·Å'),
    /物料/,
  );
  assert.throws(() => A.plan('从电子开始，再研究核反应'), /求解器/);
  assert.throws(() => A.plan(q(2), { repairLimit: 900 }), /设置/);
  assert.throws(() => A.plan(q(1).replace('2500W', '3000kW')), /功率上限/);
  assert.throws(() => A.plan(Array(7).fill('观察1fs').join('然后')), /6 个阶段/);
  assert.throws(() => A.plan(q(0), { scene: true }), /设置/);
});
test('第一阶段耗散为零确实失败，许可后恢复；用单一变量撤回验证影响', () => {
  const r = example(0);
  verified(r);
  const [a, b, c] = r.stages;
  assert.deepEqual(logs(a), ['cooling', 'accepted']);
  assert.deepEqual(a.rounds[0].measured, { bound: 7, electrons: 1 });
  assert.deepEqual(control(a, 'cooling').values, a.rounds[0].measured);
  assert.equal(a.start.counts.charge, a.terminal.counts.charge);
  assert.deepEqual(
    r.checks.map((x) => x.frame),
    [5, 33, 73],
  );
  assert.equal(value(b, 'productAge'), 2);
  assert.equal(value(c, 'induced'), 0.009);
  assert.equal(control(c, 'field').values.induced, 0);
  for (const text of ['锁定俘获耗散', '不允许恢复耗散']) {
    const failed = run(q(0).replace('允许恢复耗散', text));
    assert.equal(failed.status, 'blocked');
    assert.equal(failed.resolved, 0);
    assert.deepEqual(
      failed.stages.map((s) => s.status),
      ['blocked', 'skipped', 'skipped'],
    );
    assert.throws(() => IO.scene(failed), /全部阶段/);
  }
});
test('试算和全程复算逐步触发渲染。只保留初态及干预，后来改变速度会改变结局', () => {
  const frames = [],
    events = [];
  const iterator = A.run(q(6), {}, (v) => frames.push([v.now.frame, v.now.bodies[0].x]));
  let r;
  for (;;) {
    const it = iterator.next();
    if (it.done) {
      r = it.value;
      break;
    }
    events.push(it.value.kind);
  }
  verified(r);
  assert.ok(events.includes('row') && events.includes('withdraw') && events.includes('replay'));
  assert.ok(frames.length >= r.frames && new Set(frames.map((x) => x[1])).size > 100);
  const scene = JSON.parse(JSON.stringify(IO.scene(r))),
    w = scene.page.edits[0].state;
  assert.ok(!('setup' in scene.page));
  assert.deepEqual(
    w.program.commands.map((cmd) => cmd.at),
    [20, 60],
  );
  for (const cmd of w.program.commands) {
    assert.deepEqual(Object.keys(cmd).sort(), [
      'at',
      'edit',
      'env',
      'links',
      'next',
      'parts',
      'pull',
      'require',
      'tune',
    ]);
    assert.deepEqual(cmd.edit, []);
    assert.deepEqual(Object.keys(cmd.env), ['field']);
  }
  const play = (scene) => {
    const tape = new N.Tape(N.restore(scene));
    while (!tape.now.stop && tape.now.frame < 125) tape.advance();
    assert.equal(tape.now.frame, 100);
    assert.equal(tape.now.events.filter((e) => e.type === 'stage').length, 2);
    return tape.now.bodies[0].vx;
  };
  approx(play(structuredClone(scene)), 0.5);
  w.bodies[0].vx = 0.4;
  approx(play(scene), 0.4);
});
test('探针错位从实际最近点修正，跨段使用独立的时钟与电场解', () => {
  const r = example(5);
  verified(r);
  const [a, b] = r.stages;
  assert.equal(a.original.readings.probeTime.value, null);
  assert.equal(value(a, 'probeTime'), 3);
  assert.ok(a.rounds[0].diagnostics.closest.gap > 0.8);
  assert.deepEqual(logs(a), ['alignProbe', 'accepted']);
  assert.equal(control(a, 'alignProbe').values.probeTime, null);
  assert.equal(b.from, 40);
  assert.equal(b.action.tune.magZ, 45000);
  assert.equal(value(b, 'posy'), 1);
  assert.ok(b.selected.audit.analytic[0].error < 1e-5);
  const locked = run(q(5), { align: false });
  assert.ok(!locked.verified);
  assert.match(locked.stages[0].reason, /锁定/);
});
test('电磁条件范围不可擅改。可延长时，多次拟合共享预算，保持期允许关闭电场', () => {
  const r = example(8);
  verified(r);
  const [a, b] = r.stages,
    search = IO.searches(a);
  assert.deepEqual(
    search.map((s) => s.steps),
    [10, 20, 40],
  );
  assert.deepEqual(
    search.map((s) => s.feasible),
    [false, false, true],
  );
  assert.ok(IO.trials(a) <= 32);
  for (const batch of search)
    for (const row of batch.rows) assert.ok(Math.abs(row.params[0]) <= 0.05);
  approx(value(a, 'velx'), 0.535);
  approx(control(a, 'extend').values.velx, 0.50875);
  assert.equal(a.terminal.frame, b.start.frame);
  assert.deepEqual(logs(b), ['electricOff', 'accepted']);
  assert.equal(b.original.stability.channels[0].first.index, 2);
  assert.equal(b.selected.stability.samples, 11);
  assert.ok(b.selected.stability.pass);
  assert.ok(!control(b, 'electricOff').passed);
  assert.match(IO.report(r), /11 \/ 11/);
  const csv = IO.csv(r);
  for (const n of [10, 20, 40]) assert.ok(csv.includes('steps=' + n + ' '));
  const short = run(q(8).replace('至4fs', '至2fs'));
  assert.ok(!short.verified && short.stages[1].status === 'skipped');
  assert.ok(IO.searches(short.stages[0]).every((b) => b.steps <= 20));
  const forbidden = run(q(8).replace('允许延长观察至4fs', '禁止延长观察'));
  assert.equal(IO.searches(forbidden.stages[0]).length, 1);
  assert.equal(forbidden.status, 'blocked');
});
test('保持目标逐步核对，端点恰好回到目标时也不能掩盖中间的偏离和缺测', () => {
  const goals = [{ key: 'velx', op: 'target', value: 1, tolerance: 0.01, weight: 1 }];
  const readings = { velx: { value: 1, samples: [1, 1.04, null, 0.9, 1] } };
  const stability = R.stability(goals, readings, 4, 0.1);
  assert.equal(stability.pass, false);
  assert.equal(stability.channels[0].first.index, 1);
  assert.equal(stability.channels[0].failed, 3);
  assert.equal(stability.channels[0].missing, 1);
  assert.ok(!R.assess({ goals, hold: true }, { readings, stability }).feasible);
  const failed = run(q(8).replace('，允许关闭电场', ''));
  assert.equal(failed.resolved, 1);
  assert.ok(!failed.verified && !failed.stages[1].last.stability.pass);
  assert.throws(() => IO.scene(failed));
});
test('保持期间观察到余热漂移才加隔热层，关闭装置权限时拦截', () => {
  const r = example(9);
  verified(r);
  const [a, b] = r.stages;
  assert.deepEqual(a.goals, b.goals);
  assert.deepEqual(a.terminal.thermal, b.start.thermal);
  assert.deepEqual(logs(b), ['isolate', 'accepted']);
  assert.deepEqual(b.action.tune, { film: 0 });
  assert.ok(control(b, 'isolate').values.sphereK > 311);
  assert.equal(b.selected.stability.samples, 41);
  const locked = run(q(9), { hardware: false });
  assert.match(locked.stages[1].reason, /禁止/);
  assert.ok(!locked.verified);
});
test('有限热浴的封闭平衡上限触发安装热源，原状态和权限在各轮保持', () => {
  const r = example(1);
  verified(r);
  const [a, b] = r.stages;
  assert.equal(a.original.audit.initialCounts.charge, 0);
  assert.ok(a.original.readings.sphereK.value < 300);
  assert.deepEqual(logs(a), ['heater', 'adjust', 'optimized']);
  assert.match(a.rounds[0].evidence.join(' '), /300 K/);
  assert.ok(control(a, 'bench.bathPower').values.sphereK < 300);
  approx(value(a, 'sphereK'), 305);
  approx(value(a, 'reservoirK'), 309);
  approx(r.page.edits[0].state.macro.bathPower, 1400, 0.01);
  assert.ok(a.selected.audit.peakHeatError < 1e-7);
  assert.equal(b.action.tune.bathPower, 0);
  assert.deepEqual(b.start.thermal, a.terminal.thermal);
  assert.ok(value(b, 'sphereK') > 306);
  for (const text of ['禁止加装加热器', '不允许加装加热器']) {
    const locked = run(q(1).replace('允许加装加热器', text));
    assert.equal(locked.resolved, 0);
    assert.match(locked.stages[0].reason, /未允许/);
  }
});
test('错误接线拦截、修复和光电门面内对准各自可证伪。停用或限次禁止继续改动', () => {
  const r = example(2);
  verified(r);
  const [a, b] = r.stages;
  assert.deepEqual(logs(a), ['wire', 'alignGate', 'adjust', 'optimized']);
  assert.equal(control(a, 'wire').valid, false);
  assert.equal(control(a, 'alignGate').values.gateTime, null);
  approx(value(a, 'gateTime'), 0.75);
  approx(value(a, 'posz'), 2);
  assert.equal(r.page.edits[0].state.bodies.find((x) => x.k === 'timer').x, 2.4);
  approx(b.action.env.gravity, 2.6);
  assert.deepEqual(b.start.objects, a.terminal.objects);
  for (const policy of [{ align: false }, { repair: false }, { repairLimit: 0 }]) {
    const stopped = run(q(2), policy);
    assert.equal(stopped.resolved, 0);
    assert.equal(stopped.frames, 0);
    assert.equal(stopped.stages[0].rounds[0].edits.length, 0);
  }
});
test('同一对核从成键持续到拉伸断裂，修改上段的连接或元素会阻止后续施力', () => {
  const r = example(3);
  verified(r);
  const [a, b] = r.stages;
  assert.equal(value(a, 'products'), 1);
  assert.deepEqual(b.action.links, [[1, 2, 2]]);
  assert.equal(value(b, 'cleaveTime'), 12);
  assert.equal(b.selected.events.find((e) => e.text.includes('断键')).frame, 190);
  const scene = IO.scene(r),
    t = new N.Tape(N.restore(scene));
  while (t.now.frame < 70) t.advance();
  assert.ok(!t.now.pull && t.now.chem.edges.length === 1);
  for (const mutate of [
    (w) => {
      w.chem.edges.length = 0;
    },
    (w) => {
      w.chem.edges[0].order = 1;
    },
    (w) => {
      w.bodies.pop();
    },
  ]) {
    const w = structuredClone(t.now);
    mutate(w);
    D.step(w);
    assert.ok(w.stop && !w.pull && !w.program);
    assert.equal(w.events.at(-1).ok, false);
  }
  t.advance();
  assert.equal(t.now.pull.a, 1);
});
test('成键失败后只改新投料的发射点，力场决定产物，再用同一对原子推演断键', () => {
  const r = example(10);
  verified(r);
  const [a, b, c] = r.stages;
  assert.deepEqual(logs(b), ['feed', 'accepted']);
  assert.ok(b.rounds[0].diagnostics.minDistance > b.rounds[0].diagnostics.cutoff);
  assert.equal(b.original.readings.products.value, 0);
  assert.equal(control(b, 'feed').values.products, 0);
  assert.equal(b.selected.readings.products.value, 1);
  assert.equal(b.action.parts[0].values.vx, -0.02);
  assert.deepEqual(b.start.objects[0], a.terminal.objects[0]);
  assert.equal(b.start.bonds.length, 0);
  assert.deepEqual(c.start.objects, b.terminal.objects);
  assert.equal(value(c, 'cleaveTime'), 12);
  for (const denied of [
    run(q(10), { align: false }),
    run(q(10).replace('允许调整', '不允许调整')),
  ]) {
    assert.equal(denied.resolved, 1);
    assert.equal(denied.stages[2].status, 'skipped');
    assert.match(denied.stages[1].reason, /许可/);
  }
});
