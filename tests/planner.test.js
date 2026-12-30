'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const B = require('../src/live-builder.js');
const N = require('../src/live-notebook.js');
const P = require('../src/live-planner.js');
const S = require('../src/live-search.js');
const I = require('../src/live-intent.js');
const { call } = require('../design/interfaces.cjs');
const query = (i) => P.examples[i][1];
function plan(text, source) {
  const o = P.plan(typeof text === 'number' ? query(text) : text, source);
  assert.ok(!o.review && o.plan, o.notes?.join(' '));
  return o.plan;
}
const variables = (p) => p.research.variables.map((v) => v.key);
const objectives = (p) => p.research.goals.map((g) => [g.key, g.op, g.value]);
const search = (p) => B.complete(S.optimize(p));
const best = (o) => o.rows[o.winner - 1];
const close = (x, y, tol = 1e-5) =>
  assert.ok(Number.isFinite(x) && Math.abs(x - y) < tol, x + ' ~ ' + y);
function observe(p) {
  const t = new N.Tape(B.build(p));
  assert.equal(B.observation(t), null);
  for (let i = 0; i < p.values.steps; i++) t.advance();
  return { t, r: B.observation(t) };
}
test('本地分类器能从标注上下文检索新句，缺少语义证据不自动选择', () => {
  const model = I.train({ x: ['白色积木拼接', '拼好积木'], y: ['颜色分类', '绿色彩球分类'] });
  assert.equal(model.rank('白色积木怎么拼')[0].key, 'x');
  assert.deepEqual(model.rank('123.2'), []);
  const route = P.intent('让石头尽量飞远');
  assert.equal(route.key, 'launch');
  assert.equal(route.source, '本地近邻分类');
  assert.equal(P.plan('什么都不要做不要创建实验').plan, null);
  assert.equal(P.plan('今晚吃什么').review, true);
  assert.equal(P.plan('磁场中抛出小球，落点5米').review, true);
  assert.equal(P.plan('初始高度20英尺，发射速度10m/s，落点7米，飞行时间1秒').review, true);
  assert.ok(P.command('落点在6米处，飞行时间1.25秒'));
  assert.throws(() => P.plan(' '.repeat(4)));
  assert.throws(() => P.plan('小球'.repeat(601)));
});
test('分离投球器材、固定初态和四项要求，量纲一致且不用目标覆盖初始值', () => {
  const p = plan(0);
  assert.equal(p.kit, 'hurdle');
  assert.deepEqual(variables(p), ['speed', 'pitch']);
  assert.deepEqual(p.research.variables, [
    { key: 'speed', min: 5, max: 12 },
    { key: 'pitch', min: 15, max: 70 },
  ]);
  assert.deepEqual(objectives(p), [
    ['range', 'target', 6],
    ['landing', 'target', 1.1],
    ['clearance', 'atLeast', 0.1],
    ['height', 'atMost', 2.8],
  ]);
  const w = B.build(p).edits[0].state;
  assert.deepEqual(
    w.bodies.map((b) => b.k),
    ['ball', 'plane', 'meter', 'board', 'timer'],
  );
  const [b, , meter, board, gate] = w.bodies;
  assert.equal(w.macro.windX, -2);
  assert.equal(w.macro.air, 1.225);
  assert.equal(b.massKg, 0.5);
  assert.equal(b.radius, 0.05);
  assert.equal(b.z, 1.25);
  assert.equal(board.length, 1.6);
  assert.equal(board.z, 0.8);
  assert.equal(board.x, 3);
  assert.equal(gate.x, board.x);
  assert.equal(meter.subject, b.id);
  assert.ok(Math.abs(Math.hypot(b.vx, b.vz) - 6) < 1e-8);
});
test('优化全程调用场景积分，过门后撞板不能记为成功，原始条件不变', () => {
  const p = plan(0),
    snapshot = structuredClone(p);
  const frames = [];
  const o = B.complete(S.optimize(p, (t) => frames.push(t.now.frame)));
  assert.deepEqual(p, snapshot);
  assert.equal(frames.filter((n) => n === 1).length, o.rows.length + 1);
  assert.equal(o.base.readings.clearance.value, null);
  assert.match(o.rows[0].reason, /撞到障碍/);
  assert.ok(o.base.events.some((e) => e.text.includes('过门')));
  assert.ok(o.verified && o.feasible && o.next);
  assert.ok(
    o.rows.some(
      (t) =>
        t.forecast &&
        t.forecast.range !== t.measured.range &&
        t.training >= 3 &&
        t.training < t.index,
    ),
  );
  assert.ok(o.rows.some((t) => t.phase === 'learn'));
  assert.ok(
    o.effects.every(
      (e) =>
        e.probes &&
        e.impacts.every(
          (x) => o.rows[x.step - 1].params.filter((v, i) => v !== o.rows[0].params[i]).length === 1,
        ),
    ),
  );
  const y = best(o).measured;
  for (const record of o.rows) {
    const restored = S.materialize(p, record.params);
    const r = B.complete(B.trial(restored));
    for (const [key, value] of Object.entries(record.measured))
      assert.equal(r.readings[key].value, value);
  }
  assert.throws(() => S.materialize(p, [100, 90]));
  assert.throws(() => S.materialize(p, [7]));
  close(y.range, 6, 0.05);
  close(y.landing, 1.1, 0.02);
  assert.ok(y.clearance >= 0.1 && y.height <= 2.8);
  for (const v of p.research.variables) assert.notEqual(S.value(p, v.key), S.value(o.next, v.key));
  for (const row of o.rows)
    row.params.forEach((x, i) =>
      assert.ok(x >= p.research.variables[i].min && x <= p.research.variables[i].max),
    );
  for (const k of Object.keys(p.values))
    if (!variables(p).includes(k)) assert.equal(o.next.values[k], p.values[k]);
  const { t, r } = observe(o.next);
  assert.deepEqual(Object.fromEntries(Object.entries(r.readings).map(([k, v]) => [k, v.value])), y);
  assert.match(B.describe(t), /越障净空.*符合/);
  t.seek(2);
  t.change('修改风速', (w) => (w.macro.windX = 0));
  while (t.page.frame < p.values.steps) t.advance();
  assert.match(B.observation(t).reason, /手动/);
});
test('对照同一问题的重复运行数据，修改目标后重新规划，旧任务可取消', () => {
  const p = plan(0),
    q = structuredClone(p);
  const partial = S.optimize(p);
  for (let i = 0; i < 20; i++) assert.equal(partial.next().done, false);
  partial.return();
  assert.deepEqual(p, q);
  const a = search(p);
  assert.deepEqual(search(q).rows, a.rows);
  const r = plan('保持其他要求，把落点改为6.5米，再把逆风改为3m/s，最多24组', a.next);
  assert.equal(r.values.windX, -3);
  assert.equal(r.research.goals.find((g) => g.key === 'range').value, 6.5);
  assert.equal(r.research.budget, 24);
  assert.equal(r.values.speed, a.next.values.speed);
  assert.deepEqual(r.research.variables, p.research.variables);
  assert.equal(a.next.values.windX, -2);
  assert.throws(() => plan('随便改一改', p), /修改项/);
  const b = plan('只调仰角，固定发射速度，射程改成5.5米', p);
  assert.deepEqual(b.research.variables, [p.research.variables[1]]);
  const c = plan('关闭逆风，再增加一个光电门，位于2.1米处', p);
  assert.equal(c.values.windX, 0);
  assert.equal(c.parts[0].values.x, 2.1);
});
test('从空白清单解析三维器材、仪表、器材级变量与过门目标', () => {
  const p = plan(6),
    o = search(p);
  assert.deepEqual(
    p.parts.map((v) => v.kind),
    ['ball', 'plane', 'timer', 'meter'],
  );
  assert.equal(p.parts[1].values.rest, 0.74);
  assert.equal(p.parts[1].values.mu, 0.12);
  assert.deepEqual(variables(p), ['part.0.vx', 'part.0.vz']);
  assert.ok(o.feasible && o.verified);
  const { r, t } = observe(o.next);
  close(r.readings.gateTime.value, 0.8, 0.02);
  close(r.readings.position.value, 2.2, 0.03);
  close(t.now.bodies[0].vx, 2.5, 0.01);
  close(t.now.bodies[0].vz, 0.6, 0.01);
  assert.equal(t.now.bodies[2].hits, 1);
  assert.equal(t.now.bodies[3].samples, p.values.steps);
  const q = plan(
    '自由搭建；小球坐标(0,0,120)cm，初速度(1,0,0)m/s，半径5cm；绝对平面位置(0,0,0)m，旋转(0,11,0)度，吸附，光滑；观察10步。',
  );
  assert.equal(q.parts[0].values.z, 1.2);
  assert.equal(q.parts[0].values.radius, 0.05);
  assert.equal(q.parts[1].values.ry, 11);
  assert.equal(q.parts[1].values.mu, 0);
  assert.equal(q.parts[1].values.solid, 'stick');
  assert.throws(() => P.plan('自由搭建；小球位置(0,0,1)m和光电门；观察20步。'), /分号/);
});
test('真实倾斜绝对平面进入碰撞计算，控制初速度的两个分量', () => {
  const p = plan(
    '地球表面倾斜绝对平面11°，高度0.64米，摩擦系数0.12，恢复系数0.74，让1kg小球从2米高处抛出，调整初速度X和Z，使水平位移达到4米。',
  );
  assert.equal(p.kit, 'ramp');
  assert.deepEqual(variables(p), ['vx', 'vz']);
  const t = B.build(p).edits[0].state.bodies;
  assert.equal(t[1].z, 0.64);
  assert.equal(t[1].ry, 11);
  assert.equal(t[1].mu, 0.12);
  assert.equal(t[0].z, 2);
  const o = search(p);
  assert.ok(o.verified && o.feasible);
  close(best(o).measured.dx, 4, 0.05);
});
test('A、B 主语跨句继承，固定 B 球，速度单位和对撞方向独立处理', () => {
  const p = plan(
    '真空，两个物体正面碰撞，A球质量为500g，初速度3m/s，B球质量1kg，初速度-1m/s。只调整A球初速和恢复系数，要求撞后B球速度达到1.5m/s且碰撞用时小于1秒',
  );
  assert.deepEqual([p.values.mass, p.values.massB, p.values.vx, p.values.vxB], [0.5, 1, 3, -1]);
  assert.deepEqual(variables(p), ['vx', 'rest']);
  assert.deepEqual(objectives(p), [
    ['transfer', 'target', 1.5],
    ['hitTime', 'atMost', 1],
  ]);
  const q = plan(
    '碰撞实验，A球1kg，B球2kg，A球以3m/s向右运动，B球静止。改变 A 球速度和弹性系数，使 B 球在碰撞后速度为1.2米每秒。',
  );
  assert.equal(q.values.vxB, 0);
  const r = plan('两颗氢原子相距4Å，速度分别是0.05Å/fs和-0.1Å/fs，调节两个初速，使末帧核间距0.8Å');
  assert.deepEqual(variables(r), ['vx', 'vxB']);
  assert.equal(r.values.vxB, -0.1);
});
test('否定比较词、区间、容差和无量纲数不被误分配', () => {
  const p = plan(
    '从 1.2m 处抛球，越过3米外高1.6米的挡板，净空不小于10厘米，落点 6米±5厘米，飞行时间在1至1.5秒之间，优化速度和仰角。',
  );
  assert.deepEqual(objectives(p), [
    ['range', 'target', 6],
    ['landing', 'atLeast', 1],
    ['landing', 'atMost', 1.5],
    ['clearance', 'atLeast', 0.1],
  ]);
  assert.equal(p.research.goals[0].tolerance, 0.05);
  assert.equal(plan(1).research.goals[1].tolerance, 0.01);
  assert.equal(
    plan('释放小球，目标落地时间5秒、反弹高度1米，调整重力和恢复系数').values.steps,
    222,
  );
  assert.equal(
    plan('释放小球，观察20步，目标落地时间5秒、反弹高度1米，调整重力和恢复系数').values.steps,
    20,
  );
  assert.throws(() => P.plan('抛球，仰角3到40kg，落点5米。'), /单位/);
  assert.throws(() => P.plan('抛球，速度12到5 m/s，落点5米。'), /颠倒/);
});
test('两个微观目标共用同一实时电子响应轨迹，电场和几何都会改变', () => {
  const p = plan(3),
    o = search(p);
  assert.equal(p.values.steps, 45);
  assert.equal(p.values.ex, 0);
  assert.equal(p.values.ey, 0);
  assert.deepEqual(variables(p), ['bohr', 'ez']);
  assert.ok(o.verified && o.feasible);
  assert.notEqual(p.values.ez, o.next.values.ez);
  const { r, t } = observe(o.next);
  close(r.readings.transverse.value, 1.51, 0.002);
  close(r.readings.induced.value, 0.006, 0.0002);
  assert.notEqual(t.states[0].bodies[0].x, t.now.bodies[0].x);
  assert.equal(o.alternative.readings.induced.samples.length, 46);
  assert.equal(t.states[0].chem.drive.field[2], o.next.values.ez);
});
test('两变量水分子目标未达时如实返回，追加第三个自由度后重新估计', () => {
  const p = plan(5),
    a = search(p);
  assert.equal(a.verified, true);
  assert.equal(a.feasible, false);
  assert.equal(a.checks.find((v) => v.key === 'bond').pass, false);
  const q = plan('再放开势阱深度 0.2 到 1.8 倍，最多 48 组。', a.next);
  assert.deepEqual(variables(q), ['approach', 'drag', 'depth']);
  const b = search(q);
  assert.ok(b.verified && b.feasible);
  assert.notEqual(b.next.values.depth, 1);
  assert.equal(a.next.values.depth, 1);
  assert.equal(b.next.values.steps, 150);
});
test('缺失观测不当成 0，不输出无法复算的优胜者', () => {
  const p = plan(2);
  p.values.steps = 1;
  p.research.budget = 10;
  const r = search(p);
  assert.ok(r.rows.every((t) => !t.feasible && t.loss === null && t.reason));
  assert.equal(r.verified, false);
  assert.equal(r.next, null);
  assert.equal(r.winner, null);
  const bound = plan(
    '在地球上用最小的初速度越过3米外高1.6米的墙，净空至少0.1米。落在6米处，仰角15至70度',
  );
  const o = search(bound);
  assert.equal(o.feasible, true);
  const min = Math.min(...o.rows.filter((r) => r.feasible).map((r) => r.measured.launchSpeed));
  assert.equal(best(o).measured.launchSpeed, min);
});
test('只用符合约束的候选做极值选择，容差对上限不提供豁免', () => {
  const goals = [
    { op: 'atMost', key: 'x', value: 2, tolerance: 1, weight: 1 },
    { op: 'max', key: 'y', value: 0, tolerance: 1, weight: 1 },
  ];
  const r = (x, y) => S.assess(goals, { x: { value: x }, y: { value: y } });
  assert.ok(S.compare(r(1, 2), r(2.001, 100)) < 0);
  assert.ok(S.compare(r(2, 3), r(2, 2)) < 0);
  assert.equal(r(2, null).feasible, false);
});
test('复制当前页初态后可按对象编号优化，不写原有场景或修改受保护字段', () => {
  const start = B.initial('blank');
  start.parts.push(
    B.part(start, 'ball', { vx: 1, z: 1 }),
    B.part(start, 'timer', { x: 1.5, z: 1, rad: 3 }),
  );
  start.values.gravity = 0;
  start.values.steps = 40;
  const page = B.build(start),
    copy = JSON.stringify(page),
    p = B.capture(page);
  const auto = S.attach(p);
  assert.deepEqual(variables(auto), ['body.1.vx', 'body.1.vz']);
  const setup = plan(
    '物体1速度X 0.1 到 5 m/s，物体1速度Z 0到1 m/s，过门时间0.6秒，目标最终高度2米。',
    p,
  );
  assert.deepEqual(variables(setup), ['body.1.vx', 'body.1.vz']);
  const r = search(setup);
  assert.equal(r.feasible, true);
  const { t } = observe(r.next);
  close(t.now.bodies[0].vx, 2.5, 0.02);
  close(t.now.bodies[0].vz, 0.5, 0.02);
  assert.equal(JSON.stringify(page), copy);
  assert.throws(() =>
    S.attach(p, { ...auto.research, variables: [{ key: 'body.1.pin', min: 0, max: 1 }] }),
  );
});
test('验证变量、预算、初值区间、目标冲突、持久化协议和字段白名单', () => {
  const base = plan(0);
  for (const fn of [
    (s) => (s.variables.length = 0),
    (s) => (s.goals.length = 0),
    (s) => s.variables.push(s.variables[0]),
    (s) => (s.variables[0].key = '__proto__'),
    (s) => (s.variables[0].key = 'part.0.constructor'),
    (s) => (s.variables[0].key = 'steps'),
    (s) => (s.variables[0].min = 8),
    (s) => (s.variables[1].max = 365),
    (s) => (s.variables[1].max = NaN),
    (s) => (s.budget = 1),
    (s) => (s.budget = 25.5),
    (s) => (s.budget = 97),
    (s) => (s.goals[1].op = 'script'),
    (s) => (s.goals[1].weight = -1),
    (s) => (s.goals[1].tolerance = 0),
    (s) => (s.goals[1].value = Infinity),
    (s) => (s.goals[0].key = '__proto__'),
    (s) => (s.eval = '1'),
    (s) => s.goals.push({ ...s.goals[1], op: 'atMost', value: 0.001 }),
    (s) => (s.goals[0].arbitrary = 'input'),
  ]) {
    const p = structuredClone(base);
    fn(p.research);
    assert.throws(() => B.validate(p));
  }
  const p = plan(0),
    b = B.build(p);
  const file = JSON.parse(JSON.stringify({ version: N.version, page: b }));
  assert.deepEqual(N.restore(file).setup, p);
});
test('独立接口可以先审阅条件，再导入确认过的预设执行多变量试算', () => {
  const draft = call('world_optimize', { question: query(0) });
  assert.equal(draft.review, false);
  assert.equal(draft.trials.length, 0);
  const r = call('world_optimize', { presetJson: draft.presetJson, action: 'optimize' });
  assert.ok(r.feasible && r.verified && r.alternativeJson);
  assert.equal(JSON.parse(r.alternativeJson).values.speed, r.trials[r.winner - 1].params[0]);
  assert.equal(r.checks[0].value, r.trials[r.winner - 1].measured[0]);
  const manual = call('world_optimize', {
    kit: 'drop',
    variables: [
      { key: 'height', min: 0.5, max: 4 },
      { key: 'rest', min: 0.3, max: 1 },
    ],
    goals: [
      { key: 'landing', op: 'target', value: 0.7 },
      { key: 'bounce', op: 'atLeast', value: 0.4 },
    ],
    budget: 16,
    action: 'optimize',
  });
  assert.equal(manual.verified, true);
  for (const args of [
    {},
    { kit: 'drop', question: '小球' },
    { question: '火星上释放小球，反弹高度2米', action: 'optimize' },
    { presetJson: '[]' },
    { kit: 'drop', goals: [{ key: 'bounce', op: 'target' }] },
    { kit: 'launch', variables: [{ key: 'pitch', min: 20, max: 60 }], action: 'optimize' },
    { kit: 'launch', budget: 600 },
    { kit: 'launch', changes: [{ key: '__proto__', value: 5 }] },
    { kit: 'drop', modelUrl: 'https://example.com' },
  ])
    assert.throws(() => call('world_optimize', args));
});
