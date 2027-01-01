'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const D = require('../src/live-dynamics'),
  N = require('../src/live-notebook'),
  B = require('../src/live-builder'),
  S = require('../src/live-search'),
  L = require('../src/live-chemistry-lab');
const I = require('../src/live-inventor'),
  P = require('../src/live-planner'),
  provider = require('../src/live-plan-provider'),
  api = require('../design/interfaces.cjs');
const near = (x, y, eps = 1e-7) =>
  assert.ok(Number.isFinite(x) && Math.abs(x - y) < eps, x + ' vs ' + y);
const plain = (s) => JSON.parse(JSON.stringify(s));
const run = (p) => B.complete(B.trial(p));
const plan = (raw) => I.plan(raw).plan;
const fresh = (k) => plan(I.examples[k][1]);
const finish = (p) => {
  const t = new N.Tape(B.build(p));
  for (let i = 0; i < p.values.steps; i++) t.advance();
  return t;
};
test('空白组装只调用两种空白构造器，从条件推导不同规模的清单，不导入初态和键', () => {
  const calls = [],
    original = B.initial;
  B.initial = (k) => {
    calls.push(k);
    assert.ok(['blank', 'micro'].includes(k));
    return original(k);
  };
  try {
    for (const [, s] of I.examples) {
      const parsed = I.plan(s);
      assert.equal(parsed.review, false);
      const p = parsed.plan,
        world = B.build(p).edits[0].state;
      assert.ok(!p.source && p.bench);
      assert.equal(world.bodies.length, p.parts.length);
      assert.equal(world.frame, 0);
      assert.equal(world.chem?.edges.length || 0, 0);
    }
    const p = plan('从空白开始，研究C2H6，观察6飞秒，记录成键数');
    assert.deepEqual(
      p.parts.map((x) => x.kind),
      [...'cchhhhhh'],
    );
    assert.equal(run(p).value, 7);
    assert.ok(calls.length >= 8);
  } finally {
    B.initial = original;
  }
});
test('逐粒子三维清单，捕获后仍追踪物理成员，零作用力对照', () => {
  const p = plan(
    '空白微观环境；质子位置(0,0,0) Å；电子位置(0.5,0,0) Å，速度(0,0.65,0) Å/fs；观察3 fs，测量末间距',
  );
  const t = finish(p),
    w = t.now;
  assert.equal(w.bodies[0].k, 'h');
  assert.equal(w.events.find((e) => e.type === 'h').frame, 5);
  near(B.observation(t).value, Math.hypot(...Object.values(w.bodies[0].sites[0].r)));
  assert.ok(B.describe(t).includes('末间距'));
  const counter = plain(p);
  counter.values.electric = 0;
  assert.deepEqual(
    finish(counter).now.bodies.map((o) => o.k),
    ['p', 'e'],
  );
  assert.equal(t.now.bodies.length, 1);
});
test('配位变化和平均键长来自积分，O₂、CO₂、H₂O₂ 可存档后再次放置', () => {
  for (const [name, orders] of [
    ['O2', [2]],
    ['CO2', [2, 2]],
    ['H2O2', [1, 1, 1]],
  ]) {
    const t = finish(plan('从空白开始，研究' + name + '，观察6 fs，记录成键数')),
      w = t.now;
    const links = D.inspectChem(w).links.filter((p) => p.edge);
    assert.deepEqual(
      links.map((p) => p.order),
      orders,
    );
    assert.ok(D.chemistry.valid(w));
    const s = L.specimen(w, 1),
      u = D.blank();
    L.place(u, plain(s));
    assert.equal(u.chem.edges.length, orders.length);
    assert.equal(u.bodies.length, w.bodies.length);
    const copy = new N.Tape(N.validate(N.page(name, u)));
    for (let i = 0; i < 4; i++) copy.advance();
    assert.deepEqual(new N.Tape(N.validate(plain(copy.page))).now, copy.now);
  }
});
test('同一对原子的持续成键、时间窗均值及波动，缺测保留为空', () => {
  const p = plan('从空白开始，研究O2，观察6fs，记录指定键长');
  const q = S.attach(p, {
    variables: [{ key: 'bench.inward', min: 0, max: 0.08 }],
    goals: ['pairBond', 'bondAge', 'bondMean', 'bondSwing'].map((k) => S.goal(p, k)),
    budget: 8,
  });
  const r = run(q),
    v = r.readings,
    last = v.pairBond.samples.slice(-21);
  near(v.bondMean.value, last.reduce((s, y) => s + y) / 21);
  near(v.bondSwing.value, Math.max(...last) - Math.min(...last));
  near(v.bondAge.value, (r.steps - r.events.find((e) => e.text.includes('成键')).frame) * 0.1);
  q.values.steps = 2;
  const short = run(q);
  assert.equal(short.readings.bondMean.value, null);
  assert.match(short.readings.bondMean.reason, /连续成键/);
});
test('球冠浮力、相反加速度、受力账与集中热容解析解', () => {
  const w = D.blank();
  D.macro.enable(w);
  Object.assign(w.macro, { surface: 1, fluid: 1000, bathK: 350, film: 260 });
  const m = (4 * Math.PI) / 3,
    b = D.add(w, 'ball', { z: 1, radius: 0.1, massKg: m, tempK: 300, heatCapacity: 900 });
  near(D.macro.immersion(w.macro, b), 0.5);
  b.z = 0.2;
  near(D.macro.buoyancy(w.macro, b).z, 9.81 * m);
  const r = D.macro.read(w.macro, b);
  near(r.acceleration.z, 0);
  b.massKg = m / 2;
  assert.ok(D.macro.read(w.macro, b).acceleration.z > 0);
  b.massKg = 2 * m;
  assert.ok(D.macro.read(w.macro, b).acceleration.z < 0);
  b.massKg = m;
  for (let i = 0; i < 60; i++) D.step(w);
  near(b.z, 0.2);
  near(b.tempK, 350 - 50 * Math.exp((-260 * 4 * Math.PI * 0.1 ** 2 * 3) / (m * 900)));
  near(b.bathHeat, (b.tempK - 300) * m * 900);
  const plan = fresh(2),
    t = finish(plan);
  assert.equal(D.byId(t.now, plan.bench.meter).channel, 'sphereK');
  near(D.byId(t.now, plan.bench.meter).reading, D.byId(t.now, plan.bench.a).tempK);
  assert.ok(B.observation(t).audit.peakForceError < 1e-8);
});
test('对照核对门与表都绑定第二颗球，优化不可移动传感器', () => {
  const p = fresh(3),
    start = B.build(p).edits[0].state;
  assert.equal(p.bench.a, 2);
  assert.equal(start.bodies[3].subject, 2);
  assert.equal(S.controls(p)['part.2.x'], undefined);
  const original = plain(p);
  const result = B.complete(S.optimize(p));
  assert.ok(result.feasible && result.verified && result.next);
  assert.ok(result.rows.some((row) => row.training > 0 && row.forecast));
  near(result.next.parts[1].values.vx, 2.5);
  near(result.next.parts[1].values.vz, 0.6);
  assert.deepEqual(p, original);
  const wrong = plain(p);
  wrong.parts[3].values.subject = 1;
  assert.throws(() => B.build(wrong), /仪表测量对象/);
  const missing = plain(p);
  missing.parts[2].values.z = 20;
  const failed = B.complete(S.optimize(missing));
  assert.ok(!failed.feasible && !failed.verified);
  assert.ok(failed.rows.every((r) => r.measured.gateTime === null && r.reason));
});
test('错误器材、物体重叠和阻隔平面不会生成合格候选', () => {
  const p = fresh(3);
  p.bench.gate = 1;
  assert.throws(() => B.build(p), /光电门/);
  p.bench.gate = 3;
  p.parts[0].values.x = 0;
  assert.throws(() => B.build(p), /重叠/);
  p.parts[0].values.x = -2;
  p.parts.push(B.part(p, 'plane', { z: 1 }));
  assert.throws(() => B.build(p), /穿透/);
  const q = plan('从空白开始，测量O2的指定键长，加入隔离平面');
  assert.throws(() => B.build(q), /隔离平面/);
  const r = fresh(0);
  r.bench.c = 2;
  assert.throws(() => B.build(r), /三个不同/);
});
test('同初态复算、装置校验与可达性分开报告', () => {
  const p = fresh(6),
    out = B.complete(S.optimize(p));
  assert.ok(out.verified && !out.feasible);
  assert.match(out.base.audit.warnings.join(''), /1\.54589/);
  assert.equal(out.base.audit.analytic.length, 2);
  assert.ok(out.rows.every((row) => row.audit.analytic.every((r) => r.pass)));
  const q = I.plan('把碰后 B 球速度改为 1.3 m/s', p).plan;
  assert.equal(q.parts[0].values.massKg, 0.5);
  assert.ok(B.complete(S.optimize(q)).feasible);
  const different = I.plan(
    '换成一个电子在磁场 Z 1000 到 80000 T 中偏转，观察 4 fs，末位置 Y 0.4 Å',
    q,
  ).plan;
  assert.equal(different.kit, 'micro');
  assert.deepEqual(
    different.parts.map((o) => o.kind),
    ['e'],
  );
});
test('通用键场能、偶极与力的中心差分，转向和撤场后轨迹改变', () => {
  const w = D.blank(),
    a = D.add(w, 'c'),
    b = D.add(w, 'o', { x: 1.92, y: 0.2 });
  D.chemistry.configure(w, { domains: true });
  D.chemistry.react(w);
  Object.assign(w.rules, { polarize: 1, field: 0.16, fieldY: -0.08 });
  const read = () => D.inspectChem(w),
    r = read(),
    e = 1e-6;
  const gradient = (obj, key) => {
    const y = obj[key];
    obj[key] = y - e;
    const lo = read().energy.total;
    obj[key] = y + e;
    const hi = read().energy.total;
    obj[key] = y;
    return (lo - hi) / (2 * e);
  };
  near(gradient(b, 'x'), r.forces.get(b).x);
  near(gradient(b, 'y'), r.forces.get(b).y);
  near(gradient(w.rules, 'field'), r.polarization.moment.x);
  near(gradient(w.rules, 'fieldY'), r.polarization.moment.y);
  near(r.polarization.charge.get(a.id) + r.polarization.charge.get(b.id), 0);
  const zero = plain(w);
  zero.rules.field = zero.rules.fieldY = 0;
  w.rules.field *= -1;
  w.rules.fieldY *= -1;
  const reverse = read();
  near(reverse.polarization.induced.x, -r.polarization.induced.x);
  for (let i = 0; i < 15; i++) {
    D.step(w);
    D.step(zero);
  }
  assert.ok(Math.abs(w.bodies[0].x - zero.bodies[0].x) > 1e-6);
});
test('空白模型接口只接受装置与变量，拒绝预置、结果注入及非法索引', () => {
  const raw = {
    kit: 'micro',
    settings: { steps: 30 },
    parts: [{ kind: 'e', values: { vx: 0.45 } }],
    bench: { a: 1, values: { magZ: 34000 } },
    variables: [{ key: 'bench.magZ', min: 0, max: 100000 }],
    goals: [{ key: 'posy', op: 'target', value: 0.25 }],
    budget: 16,
  };
  const m = provider.messages('验证偏转', true);
  assert.ok(!m[0].content.includes('hurdle'));
  const p = provider.proposal(raw, '', true).plan;
  const r = B.complete(S.optimize(p));
  assert.ok(r.verified && r.feasible);
  for (const change of [
    { kit: 'hurdle' },
    { bench: { a: 33 } },
    { trajectory: [0, 1] },
    { bench: { a: 1, script: 'x' } },
    { variables: [{ key: 'part.0.constructor', min: 0, max: 4 }] },
  ])
    assert.throws(() => provider.proposal({ ...raw, ...change }, '', true));
});
test('AI / MCP 复用空白装置检查，浏览器条件、样本和存档可复算', () => {
  const p = fresh(1);
  const out = api.call('world_optimize', { question: I.examples[1][1], action: 'optimize' });
  assert.ok(out.feasible && out.verified && out.notes.some((x) => x.includes('解析值')));
  const setup = JSON.parse(out.alternativeJson);
  const once = api.call('world_setup', { presetJson: out.alternativeJson, action: 'trial' });
  near(once.measurements[0].value, 2.5);
  const t = finish(setup),
    original = B.observation(t),
    next = new N.Tape(N.validate(plain(t.page)));
  assert.deepEqual(B.observation(next), original);
  assert.equal(original.audit.runtime, 'checked');
  assert.ok(original.audit.analytic[0].pass);
  assert.notEqual(S.value(setup, 'bench.magZ'), S.value(p, 'bench.magZ'));
  assert.throws(() =>
    api.call('world_optimize', {
      question: '从空白开始，用电子和质子测试盐酸的pH值',
      action: 'optimize',
    }),
  );
  assert.equal(P.plan('磁场中抛出小球，落点5米').review, true);
});
test('自由语句与非示例观测，单球固定端和缺失条件可解释', () => {
  const fall = plan('一个小球从1.25米高处自由落下，多久能落地');
  assert.equal(fall.metric, 'landing');
  near(run(fall).value, Math.sqrt((2 * 1.05) / 9.81), 2e-5);
  const spring = plan(
    '在空白环境里搭一个小球被弹簧牵引的实验，调节劲度系数1到60N/m，目标振动周期1秒，观察4秒',
  );
  assert.ok(spring.bench.anchor);
  assert.ok(B.complete(S.optimize(spring)).feasible);
  const stable = plan('在空白中放入两个质子和两个电子，怎样保持稳定');
  assert.deepEqual(
    stable.research.goals.map((g) => g.key),
    ['bondAge', 'bondSwing'],
  );
  const field = plan('让电子在磁场中偏转达到2埃');
  assert.equal(field.research.variables[0].key, 'bench.magZ');
  assert.ok(B.complete(S.optimize(field)).feasible);
  const atom = plan('从空白研究一对电子和质子，初始间距0.53Å，怎样保持稳定');
  assert.equal(run(atom).value, 1);
  assert.equal(P.plan('从空白研究水分子反应，观察5秒').review, true);
});
test('干预变量只作用到第零步。观察目标没有被当成力场输入', () => {
  const p = fresh(0),
    q = plain(p);
  q.research.goals[1].value = 78;
  q.research.goals[2].value = 1.52;
  const initial = B.build(p).edits[0].state;
  assert.deepEqual(B.build(q).edits[0].state, initial);
  assert.deepEqual(run(p).readings, run(q).readings);
  const blocked = plain(p);
  blocked.values.electric = 0;
  assert.equal(run(blocked).value, 0);
  const high = plain(p);
  high.bench.values.inward = 0.45;
  delete high.research;
  assert.notDeepEqual(B.build(high).edits[0].state.bodies, initial.bodies);
});
test('离子投料与电子占据目标独立，俘获要经过自由电子消失和新的壳层事件', () => {
  const normal = fresh(4),
    initial = B.build(normal).edits[0].state;
  assert.equal(initial.bodies[0].electrons, 1);
  assert.equal(D.charge(initial.bodies[0]), 1);
  for (const condition of [
    '束缚电子数1',
    '束缚电子数2',
    '核外电子数2',
    '自由电子数0',
    '自由电子数1',
  ]) {
    const p = plan(
      '从空白放一个氦离子和一个电子，观察5fs，调节电子速度Y 0.2到2.2 Å/fs，要求' + condition,
    );
    assert.deepEqual(B.build(p).edits[0].state, initial);
  }
  const r = run(normal);
  assert.deepEqual(r.readings.bound.samples.slice(0, 6), [1, 1, 1, 1, 1, 2]);
  assert.deepEqual(r.readings.electrons.samples.slice(0, 6), [1, 1, 1, 1, 1, 0]);
  assert.equal(r.readings.capture.value, 0.5);
  assert.deepEqual(r.audit.changes, [
    { frame: 5, center: 1, electron: 2, before: 1, after: 2, orbitals: '1s2', charge: 0 },
  ]);
  assert.equal(r.audit.finalCounts.charge, 0);
  const off = plain(normal);
  off.values.cooling = 0;
  const noCapture = run(off);
  assert.equal(noCapture.readings.bound.value, 1);
  assert.equal(noCapture.readings.capture.value, null);
  assert.deepEqual(noCapture.audit.changes, []);
  assert.ok(!B.complete(S.optimize(off)).feasible);
  const labelled = plan(
    '空白场景，氦离子和一个电子，电子初速度(0,0.32,0) Å/fs，中子数1，初始电子数1，观察5fs，要求核外电子数2',
  );
  assert.equal(labelled.parts.length, 2);
  assert.equal(labelled.parts[1].values.vy, 0.32);
  assert.equal(labelled.parts[0].values.vy, 0);
  assert.equal(labelled.parts[0].values.neutrons, 1);
  assert.throws(() => plan('从空白研究氦正离子与电子，初始电子数2，记录自由电子数'), /不一致/);
});
test('输入的生成物没有被当作投料，化学式支持多个组分和计量数', () => {
  const inputs = (q) => plan('从空白开始，' + q + '，观察6fs，记录成键数').parts.map((q) => q.kind);
  assert.deepEqual(inputs('两个质子和两个电子组成两个氢原子'), ['p', 'e', 'p', 'e']);
  assert.deepEqual(
    plan('从空白用一对质子和电子搭建氢原子，观察6fs，测量氢原子数').parts.map((o) => o.kind),
    ['p', 'e'],
  );
  for (const q of ['2H2+O2', '2H2+O2→2H2O', '2份氢气与1份氧气']) {
    const p = inputs(q);
    assert.deepEqual(p, ['o', 'o', 'h', 'h', 'h', 'h']);
  }
  assert.throws(() => inputs('13H2'), /24/);
  assert.throws(() => inputs('氦离子；电子位置(0.53,0,0) Å'), /未指定位置/);
});
test('氧离子俘获与同中心成键的延迟由事件绑定，并可根据实际模拟反馈优化', () => {
  const p = fresh(7),
    t = finish(p),
    base = run(p);
  assert.deepEqual(
    t.states[0].bodies.map((o) => o.k),
    ['ion', 'e', 'h'],
  );
  assert.equal(t.states[4].bodies[0].electrons, 7);
  assert.equal(t.states[5].bodies[0].k, 'o');
  assert.deepEqual(base.audit.link, {
    center: 1,
    partner: 3,
    captureFrame: 5,
    bondFrame: 12,
    delay: 0.7,
  });
  const r = B.complete(S.optimize(p));
  assert.ok(r.verified && r.feasible && r.rows.some((x) => x.training && x.forecast));
  assert.equal(r.alternative.audit.link.delay, 3.2);
  assert.equal(r.alternative.audit.link.bondFrame, 37);
  assert.ok(B.bench.eventNotes(r.alternative.audit).some((s) => s.includes('3.2 fs')));
  assert.deepEqual(run(r.next).readings, r.alternative.readings);
  const replay = B.observation(finish(r.next));
  assert.deepEqual(replay.audit.link, r.alternative.audit.link);
  for (const [k, reading] of Object.entries(r.alternative.readings))
    assert.equal(replay.readings[k].value, reading.value);
  const off = plain(p);
  off.values.cooling = 0;
  assert.equal(run(off).readings.linkDelay.value, null);
  const separate = plan(
    '从空白开始；氦离子位置(0,0,0) Å；电子位置(0.4,0,0) Å；氧原子位置(6,0,0) Å；氢原子位置(6,1.05,0) Å；观察4fs，记录俘获后成键延迟',
  );
  const other = run(separate);
  assert.ok(other.events.some((e) => e.text.includes('俘获')));
  assert.ok(other.events.some((e) => e.text.includes('成键')));
  assert.equal(other.audit.link, null);
  assert.equal(other.value, null);
});
test('零重力下三轴速度由三个独立终点反求，测量目标没有参与初值积分', () => {
  const p = plan(
    '从空白开始，零重力；小球位置(0,0,0) m，质量0.4kg，速度X 0到4m/s，速度Y 0到2m/s，速度Z 0到1m/s；观察2秒，末位置X 4.8m，末位置Y 1.7m，最终高度1.25m。',
  );
  assert.equal(p.research.variables.length, 3);
  const r = B.complete(S.optimize(p));
  assert.ok(r.verified && r.feasible);
  for (const [i, x] of [2.4, 0.85, 0.625].entries()) near(r.rows[r.winner - 1].params[i], x, 0.001);
  assert.equal(B.build(r.next).edits[0].state.frame, 0);
});
test('多体混合势的邻居梯度与 C–N 通道，按已接受连接显示键级', () => {
  const w = D.blank();
  D.chemistry.configure(w, { domains: true });
  D.chemistry.react(w, { coupling: 0, competition: 0 });
  D.add(w, 'o');
  D.add(w, 'o', { x: 1.32 });
  const h = D.add(w, 'h', { y: 1.27 });
  const q = D.inspectChem(w),
    e = 1e-6;
  h.y -= e;
  const lo = D.inspectChem(w).energy.total;
  h.y += 2 * e;
  const hi = D.inspectChem(w).energy.total;
  near(q.forces.get(h).y, (lo - hi) / (2 * e), 1e-6);
  const p = plan('从空白研究CN，初始间距1.45Å，观察8fs，成键数至少1');
  assert.equal(run(p).value, 1);
  const t = finish(plan('从空白研究H2O2，观察6fs，记录成键数'));
  assert.ok(
    L.analyze(t.now)
      .flatMap((s) => s.bonds)
      .find((l) => l.type === 'oo')
      .label.includes('–'),
  );
});
