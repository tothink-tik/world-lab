'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const B = require('../src/live-builder.js'),
  Q = require('../src/live-questions.js');
const D = require('../src/live-dynamics.js'),
  N = require('../src/live-notebook.js');
const { call } = require('../design/interfaces.cjs');
const run = (p) => B.complete(B.trial(p));
const scan = (p) => B.complete(B.explore(p));
const ask = (q) => Q.parse(q).plan;
const roundtrip = (p) => JSON.parse(JSON.stringify(p));
test('每个内置装置从可编辑的初态启动，预设和页面在 JSON 往返后互相独立', () => {
  const entries = Object.keys(B.kinds);
  assert.ok(entries.length >= 34);
  for (const key of entries) {
    const p = B.initial(key),
      snapshot = roundtrip(p),
      built = B.build(p);
    assert.deepEqual(built.setup, snapshot);
    assert.equal(built.frame, 0);
    assert.equal(built.running, false);
    const w = built.edits[0].state;
    assert.equal(!!w.macro, B.kinds[key].macro, key);
    if (!['blank', 'micro'].includes(key)) assert.ok(w.bodies.length, key);
    const restored = N.restore(roundtrip({ version: N.version, page: built }));
    const t = new N.Tape(restored);
    t.advance();
    assert.deepEqual(p, snapshot);
    assert.deepEqual(t.page.setup, p);
    assert.equal(t.now.frame, 1, key);
    assert.ok(
      t.now.bodies.every((o) => Number.isFinite(o.z)),
      key,
    );
    assert.deepEqual(roundtrip(B.build(roundtrip(p))), roundtrip(built));
  }
});
test('五个自然语言入口均能生成方案，保留原句中明确的量、方向与单位', () => {
  const [moon, duel, water, nitrogen, earth] = Q.examples.map(([, q]) => {
    const result = Q.parse(q);
    assert.equal(result.review, false);
    B.build(result.plan);
    return result.plan;
  });
  assert.equal(moon.mode, 'target');
  assert.equal(moon.values.mass, 0.5);
  assert.equal(moon.values.height, 2);
  assert.equal(moon.goal, 0.8);
  assert.equal(moon.values.gravity, 1.62);
  assert.equal(moon.values.air, 0);
  assert.deepEqual(
    [duel.values.mass, duel.values.massB, duel.values.vx, duel.values.vxB, duel.values.rest],
    [1, 2, 3, -1, 0.8],
  );
  assert.equal(water.kit, 'water');
  assert.equal(water.values.steps, 150);
  assert.equal(water.metric, 'angle');
  assert.equal(nitrogen.values.bohr, 2.1);
  assert.deepEqual([nitrogen.values.ex, nitrogen.values.ey, nitrogen.values.ez], [0, 0, 0.01]);
  assert.equal(nitrogen.metric, 'transverse');
  assert.equal(earth.axis, 'gravity');
  assert.equal(earth.values.gravity, 9.81);
  assert.equal(earth.other, 1.62);
  assert.equal(earth.metric, 'landing');
});
test('中文数字、成对数量、质量和方向换算，拒绝未识别的条件', () => {
  const p = ask('质量 250 克的小球从两米高处静止释放，重力 9.8 m/s²，观察 1.5 秒');
  assert.deepEqual(
    [p.values.mass, p.values.height, p.values.gravity, p.values.steps],
    [0.25, 2, 9.8, 30],
  );
  const both = ask('比较从 50 和 150 厘米高度放下小球的反弹高度');
  assert.deepEqual([both.axis, both.values.height, both.other], ['height', 0.5, 1.5]);
  assert.equal(ask('水平抛出球，速度为 36 km/h，离地 80 厘米，比较落点').values.speed, 10);
  assert.equal(ask('恢复系数 70% 的两个球相向碰撞').values.rest, 0.7);
  assert.equal(ask('用两个氢原子以 0.085 Å/fs 的速度相向运动').values.vxB, -0.085);
  assert.equal(ask('质子和电子如何组成氢原子？').kit, 'atom');
  assert.equal(ask('两个质子和两个电子形成氢分子').kit, 'dihydrogen');
  assert.equal(ask('在 X 方向给 CH₂ 加 0.012 V/Å 的电场').values.ex, 0.012);
  assert.ok(Math.abs(ask('N₂ 的核间距为 1.0976 Å').values.bohr * B.bohr - 1.0976) < 1e-7);
  assert.equal(ask('斜面 18 度，摩擦系数 0.4，小球下落').values.angle, 18);
  assert.equal(ask('清明节放几天假？'), null);
  assert.equal(Q.parse('从 2000 m 让小球落下').review, true);
  assert.equal(Q.parse('测量 N₂ 在 0.2 V/Å 的电场下的极化率').review, true);
  assert.equal(Q.parse('在火星上让球下落').review, true);
  assert.equal(Q.parse('500 kg 的氢原子').review, true);
  assert.throws(() => ask('  '));
  assert.throws(() => ask('球'.repeat(401)));
});
test('试算对照只改变指定参数，实际页面逐步重放与两次试算相同', () => {
  const p = ask(Q.examples[4][1]),
    s = scan(p);
  assert.ok(s.base.value < s.alternative.value);
  const changed = Object.keys(p.values).filter((k) => p.values[k] !== s.next.values[k]);
  assert.deepEqual(changed, ['gravity']);
  for (const [plan, r] of [
    [p, s.base],
    [s.next, s.alternative],
  ]) {
    assert.ok(Math.abs(r.value - Math.sqrt(4 / plan.values.gravity)) < 0.005);
    const t = new N.Tape(B.build(plan));
    assert.equal(B.observation(t), null);
    for (let i = 0; i < plan.values.steps; i++) t.advance();
    assert.equal(t.now.stop, true);
    assert.equal(B.observation(t).value, r.value);
    assert.equal(B.observation(t).step, 80);
    assert.ok(B.describe(t).includes('触地时间'));
    t.seek(79);
    assert.equal(B.observation(t), null);
    t.seek(80);
    assert.equal(B.observation(t).value, r.value);
    const again = new N.Tape(N.restore(roundtrip(N.packet(t))));
    assert.equal(B.observation(again).value, r.value);
    again.seek(30);
    again.change('改变重力', (w) => (w.macro.gravity = 4));
    while (again.page.frame < 80) again.advance();
    assert.match(B.describe(again), /手动改过/);
  }
});
test('优化候选全部由积分器实测，原参数未被改写，反弹高度取球底而非球心', () => {
  const plan = ask(Q.examples[0][1]),
    copy = roundtrip(plan);
  const r = scan(plan);
  assert.ok(r.rows.length >= 9 && r.rows.length <= 19);
  assert.deepEqual(plan, copy);
  assert.ok(r.next);
  assert.ok(Math.abs(r.alternative.value - 0.8) < 0.001);
  assert.notEqual(plan.values.rest, r.next.values.rest);
  assert.deepEqual(run(r.next), r.alternative);
  for (const row of r.rows)
    assert.equal(
      run({ ...plan, values: { ...plan.values, rest: row.parameter } }).value,
      row.value,
    );
  assert.ok(Math.abs(r.base.value - 2 * Math.pow(0.65, 2)) < 0.02);
  assert.ok(r.base.samples[0] === 2);
  assert.ok(r.base.events.some((e) => e.text.includes('接触')));
});
test('没有发生事件和目标不可达时不伪造读数或宣称命中', () => {
  const p = B.initial('drop');
  p.mode = 'target';
  p.values.gravity = 0;
  const s = scan(p);
  assert.equal(s.next, null);
  assert.equal(s.base.value, null);
  assert.ok(s.rows.every((r) => r.value === null && r.reason.includes('没触地')));
  p.values.steps = 13;
  p.values.gravity = 9.81;
  assert.match(run(p).reason, /仍在上升/);
  p.values.steps = 80;
  p.goal = 12;
  const high = scan(p);
  assert.ok(high.alternative.value < 2.1);
  assert.notEqual(high.alternative.value, 12);
  const duel = B.initial('duel');
  duel.values.offset = 1;
  duel.values.steps = 24;
  assert.equal(run(duel).value, null);
  const spring = B.initial('spring');
  spring.values.length = 3;
  assert.equal(run(spring).value, null);
});
test('真实积分的碰撞冲量、弹簧周期、抛射落点和真空对照', () => {
  const collision = run(B.initial('duel'));
  assert.ok(Math.abs(collision.value - 1) < 1e-7);
  assert.ok(Math.abs(run(B.initial('spring')).value - (2 * Math.PI) / 3) < 0.004);
  const p = B.initial('launch');
  p.values.pitch = 0;
  p.values.speed = 3;
  assert.ok(Math.abs(run(p).value - 3 * Math.sqrt((2 * p.values.height) / 9.81)) < 0.02);
  p.values.air = 1.225;
  const a = run(p);
  p.values.windX = -15;
  assert.ok(run(p).value < a.value);
  p.values.air = 0;
  const b = run(p);
  p.values.windX = 20;
  assert.deepEqual(run(p).samples, b.samples);
});
test('原子、分子、键角、动态外场分别触发真实组分和测量', () => {
  const h = run(B.initial('atom'));
  assert.ok(h.events.some((e) => e.text.includes('→ H')));
  assert.ok(h.value > 0 && h.value < 1);
  const h2 = run(B.initial('dihydrogen'));
  assert.ok(h2.events.some((e) => e.text.includes('成键')));
  const water = run(B.initial('water'));
  assert.equal(water.samples[0], null);
  assert.ok(Math.abs(water.value - 101.337846) < 0.0001);
  const plan = ask(Q.examples[3][1]);
  plan.values.steps = 4;
  const a = run(plan);
  const b = run(B.choice(plan, 'parallel'));
  assert.ok(b.value > a.value);
  const c = B.initial('methylene');
  c.values.steps = 4;
  const on = run(B.choice(c, 'induced'));
  c.values.ex = c.values.ey = c.values.ez = 0;
  assert.ok(on.value > 0);
  assert.equal(run(B.choice(c, 'induced')).value, 0);
  const pair = B.initial('pair'),
    r = scan(pair);
  assert.ok(r.base.value < 2 && r.alternative.value > 3);
});
test('空白页和手写装置可追加边界、实体和仪表，仪表必须有可用的前置对象', () => {
  const p = ask('自定义搭建：2 个小球、一个绝对平面、一个仪表');
  assert.equal(p.kit, 'blank');
  assert.deepEqual(
    p.parts.map((o) => o.kind),
    ['ball', 'ball', 'plane', 'meter'],
  );
  p.parts[0].values.vx = 0.9;
  p.parts[2].values.mu = 0.15;
  const t = new N.Tape(B.build(p));
  for (let i = 0; i < 10; i++) t.advance();
  assert.equal(t.now.bodies[3].samples, 10);
  assert.equal(t.now.bodies[2].mu, 0.15);
  assert.ok(t.now.bodies[0].x > t.states[0].bodies[0].x);
  const q = B.initial('blank');
  q.parts.push(B.part(q, 'meter'));
  assert.throws(() => B.build(q), /仪表/);
  assert.throws(() => B.part(B.initial('micro'), 'ball'));
});
test('预设读取有封闭的字段、有限值、单位范围和数量上限', () => {
  const invalid = [
    (p) => (p.values.mass = NaN),
    (p) => (p.values.steps = 1.25),
    (p) => (p.values.rate = '128'),
    (p) => (p.parts = [{ kind: 'plane', values: {} }]),
    (p) => (p.axis = '__proto__'),
    (p) => (p.goal = Infinity),
    (p) => (p.values.gravity = '1'),
    (p) => (p.values.extra = 42),
    (p) => (p.values.rest = 1.2),
    (p) => (p.name = ''),
    (p) => (p.parts = Array.from({ length: 25 }, () => B.part(p, 'plane'))),
    (p) => (p.format = 'other'),
  ];
  for (const f of invalid) {
    const p = B.initial();
    f(p);
    assert.throws(() => B.build(p));
  }
  assert.throws(() => B.initial('constructor'));
  const page = B.build(B.initial());
  page.setup.kit = 'nope';
  assert.throws(() => N.validate(page));
  const example = B.initial();
  example.other = example.values.rest;
  assert.throws(() => scan(example), /条件相同/);
});
test('取本页初态保留手工装置和连接，不带入历史或覆盖原页', () => {
  const p = B.build(B.initial('drive'));
  const t = new N.Tape(p);
  t.change('调整车架质量', (w) => (w.bodies[0].massKg = 5));
  for (let i = 0; i < 22; i++) t.advance();
  const start = structuredClone(p);
  const plan = B.capture(p);
  assert.equal(plan.kit, 'blank');
  assert.equal(plan.source.world.frame, 0);
  assert.equal(plan.source.world.bodies[0].massKg, 5);
  assert.deepEqual(plan.source.world.hinges, start.edits[0].state.hinges);
  assert.equal(plan.source.world.events.length, 0);
  plan.values.gravity = 1.62;
  const copy = B.build(roundtrip(plan));
  assert.equal(copy.edits[0].state.macro.gravity, 1.62);
  assert.deepEqual(p, start);
  assert.equal(copy.frame, 0);
  assert.equal(copy.end, 0);
  assert.equal(copy.edits.length, 1);
  assert.equal(run(plan).steps, plan.values.steps);
  const modified = roundtrip(plan);
  modified.source.world.bodies[0].massKg = -2;
  assert.throws(() => B.build(modified));
  assert.throws(() => B.capture(N.page('空白页')));
  const micro = B.capture(B.build(B.initial('nitrogen')));
  assert.deepEqual(B.build(micro).edits[0].state.chem.drive.field, [0, 0, 0.02]);
});
test('目标参数无法作用于读数时，仍保留 A 组并拒绝虚构改善', () => {
  const plan = B.initial('drop');
  plan.axis = 'mass';
  plan.other = 2;
  plan.mode = 'target';
  const result = scan(plan);
  assert.equal(result.next, null);
  assert.equal(result.alternative, null);
  assert.ok(result.rows.every((e) => Math.abs(e.value - result.base.value) < 1e-8));
});
test('固定速度寻找更远的抛射角度，极值与目标值三类搜索都能独立复现', () => {
  const p = ask('以 5 m/s 初速度抛出一个小球，怎样改变仰角让射程最远？');
  assert.equal(p.kit, 'launch');
  assert.equal(p.mode, 'max');
  assert.equal(p.axis, 'pitch');
  const a = scan(p);
  assert.ok(a.next && a.next.values.speed === 5);
  assert.equal(run(a.next).value, Math.max(...a.rows.map((o) => o.value).filter(Number.isFinite)));
  assert.ok(a.next.values.pitch > 30 && a.next.values.pitch < 40);
  const b = call('world_setup', { kit: 'drop', action: 'minimize' });
  assert.equal(b.measurements[1].value, Math.min(...b.trials.map((x) => x.value)));
  assert.throws(() => call('world_setup', { kit: 'drop', action: 'maximize', goal: 4 }));
  assert.equal(ask('真空下质量分别是1千克与2千克的小球用相同的力推').kit, 'mass');
});
test('HTTP 和 MCP 共用的搭建接口可回填预设，严格拒绝未确认问题和无效覆盖', () => {
  const r = call('world_setup', { question: Q.examples[0][1], action: 'optimize' });
  const alt = JSON.parse(r.alternativeJson);
  assert.equal(run(alt).value, r.measurements[1].value);
  const s = call('world_setup', {
    presetJson: r.presetJson,
    action: 'trial',
    changes: [{ key: 'mass', value: 3 }],
  });
  assert.equal(JSON.parse(s.presetJson).values.mass, 3);
  assert.ok(s.inventory.some((t) => t.title === '绝对平面'));
  for (const args of [
    {},
    { kit: 'drop', question: '下落' },
    { question: '未知科学名词' },
    { kit: 'duel', changes: [{ key: 'mass', value: -1 }] },
    { kit: 'duel', changes: [{ key: '__proto__', value: 1 }] },
    { kit: 'drop', action: 'run' },
    { question: '火星小球下落', action: 'trial' },
    { presetJson: '{' },
  ])
    assert.throws(() => call('world_setup', args));
});
