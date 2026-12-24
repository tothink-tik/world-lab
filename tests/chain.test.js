'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('../src/live-chain.js');
const E = require('../src/live-chain-evidence.js');
const L = require('../src/live-chain-model.js');
const N = require('../src/live-notebook.js');
const D = require('../src/live-dynamics.js');
const P = require('../src/physics.js');
const C = require('../src/live-controls.js');
const { call } = require('../design/interfaces.cjs');
const near = (x, y, e = 1e-8) =>
  assert.ok(Number.isFinite(x) && Math.abs(x - y) < e, x + ' vs ' + y);
const page = (w = K.scene()) => N.validate(N.page('测试', w));
const until = (t, n) => {
  while (t.now.frame < n) t.advance();
};
const clone = (x) => JSON.parse(JSON.stringify(x));
const forecast = (t, span = 70, target = 5, range = false) => {
  const r = K.freeze(t.now, { span, target, range });
  t.page.chain = K.make(r);
  return K.project(r);
};
const simple = () => {
  const s = D.blank();
  D.macro.enable(s);
  D.add(s, 'ball', { x: 0, y: 0, z: 0.5, vz: -3, massKg: 2, radius: 0.25, rest: 0.7, mu: 0.28 });
  D.add(s, 'plane', { x: 0, y: 0, z: 0, ry: 0, rest: 0.9, mu: 0.4 });
  return s;
};
test('连锁初态可以从编辑器重建，预测不触碰场景、读数或主时间轴', () => {
  const w = K.scene(),
    copy = structuredClone(w);
  const r = K.freeze(w, { span: 8, target: 5 }),
    a = K.project(r);
  assert.deepEqual(w, copy);
  assert.equal(a.states[0].bodies.length, 7);
  assert.equal(a.envelope.length, 9);
  assert.equal(a.envelope[0], 0);
  assert.ok(a.envelope.some((x) => x > 0));
  assert.ok(a.states.at(-1).bodies[0].x > w.bodies[0].x);
  assert.ok(a.states.every((s) => s.bodies.some((b) => b.id === 5)));
  assert.ok(!w.triggers.some((x) => x.done));
  assert.equal(r.raw.surfaces.length, 10);
  assert.ok(r.seed.bodies.filter((o) => o.k !== 'timer').every((o) => o.rest === 0 && o.mu === 0));
  assert.equal(r.seed.springs[0].stiffness, 1);
  assert.equal(r.seed.springs[0].damping, 0);
  assert.ok(a.check.speedMAE < 0.012 && a.check.forceMAE < 0.01);
  near(a.parameters.springs[0].k.value, 58, 0.025);
  near(a.parameters.springs[0].d.value, 2.5, 0.01);
});
test('模型只看标定组，篡改留出组不会改善或改变预测；重新标定会改变预测', () => {
  const w = simple(),
    r = K.freeze(w, { target: 1, span: 7, range: false }),
    a = K.project(r);
  const f = clone(r);
  f.raw.surfaces[0].check.n = 23;
  f.seed.bodies[0].rest = 0.99;
  f.seed.bodies[0].mu = 0.1;
  f.seed.bodies[1].stepReading = { bogus: 1 };
  f.model = { value: 500 };
  f.states = [{ frame: 44 }];
  const g = K.project(f);
  assert.deepEqual(g.states, a.states);
  assert.ok(g.check.speedMAE > a.check.speedMAE);
  f.raw.surfaces[0].normal = [0, 0, 0];
  assert.notDeepEqual(K.project(f).states.at(-1), a.states.at(-1));
  assert.deepEqual(K.restoreRun(f).seed.events, []);
});
test('材料和弹簧边界不产生非法读数，量化扰动有序', () => {
  const w = K.scene();
  Object.assign(w.bodies[0], { mu: 2, rest: 1 });
  Object.assign(w.springs[0], { stiffness: 0.01, damping: 50 });
  const r = K.freeze(w, { span: 3 });
  const a = L.fit(r.raw);
  for (const p of [...a.surfaces.flatMap((x) => [x.mu, x.e]), a.springs[0].k, a.springs[0].d])
    assert.ok(p.low <= p.value && p.value <= p.high);
  near(a.surfaces[0].mu.value, 2, 0.01);
  near(a.springs[0].k.value, 0.01);
  near(a.springs[0].d.value, 50, 0.01);
});
test('预测窗口分段推进与一次求值等价，中途放弃没有副作用', () => {
  const r = K.freeze(simple(), { span: 6 }),
    before = clone(r),
    it = K.integrate(r),
    ticks = [];
  let p;
  while (!(p = it.next()).done) ticks.push(p.value);
  assert.equal(ticks.length, 18);
  assert.deepEqual([...new Set(ticks.map((x) => x.band))], ['value', 'low', 'high']);
  assert.deepEqual(p.value, K.project(r));
  const stop = K.integrate(r);
  stop.next();
  stop.return();
  assert.deepEqual(clone(r), before);
});
test('短窗口、界面回看、层叠碰撞与缺失时刻只按已经实际发生的证据计分', () => {
  const t = new N.Tape(page()),
    a = forecast(t);
  let m = E.measure(t, a);
  assert.equal(m.average, null);
  assert.equal(m.links.pending, a.events.length);
  assert.equal(m.links.f1, null);
  assert.equal(m.complete, false);
  until(t, 70);
  m = E.measure(t, a);
  assert.equal(m.rows.length, 70);
  assert.ok(m.complete && m.objects.every((o) => o.count === 70));
  assert.equal(m.objects.length, 7);
  assert.equal(m.links.matched, 17);
  assert.equal(m.links.extra, 1);
  assert.equal(m.observed.filter((e) => e.kind === 'hit' && e.frame === 33).length, 3);
  assert.equal(m.observed.find((e) => e.action === 'motor').frame, 38);
  assert.equal(m.observed.find((e) => e.kind === 'compress').frame, 28);
  assert.ok(m.average < 0.002 && m.linear > 1);
  assert.ok(t.now.triggers.every((e) => e.done));
  t.seek(20);
  m = E.measure(t, a);
  assert.equal(m.rows.length, 20);
  assert.equal(m.links.extra, 0);
  assert.ok(!m.observed.some((o) => o.frame > 20));
  delete t.states[15];
  m = E.measure(t, a);
  assert.deepEqual(m.unavailable, [15]);
  assert.equal(m.complete, false);
  t.seek(70);
  assert.ok(E.measure(t, a).complete);
});
test('时间匹配不会复用实测事件，先最大化匹配数再最小化时差', () => {
  const e = (frame, key = 'a', seconds = frame * 0.05) => ({ frame, key, seconds });
  const x = E.align([e(6), e(7), e(9)], [e(7), e(9), e(9, 'b')], 12, 12);
  assert.equal(x.matched, 2);
  assert.equal(x.extra, 1);
  assert.equal(x.missed, 1);
  assert.equal(x.links.find((x) => x.state === 'miss').predicted.frame, 6);
  const y = E.align([e(6), e(8)], [e(4), e(6)], 8, 8);
  assert.equal(y.matched, 2);
  assert.ok(y.links.every((x) => x.delta < 0));
  const z = E.align([e(6)], [], 7, 15);
  assert.equal(z.pending, 1);
  assert.equal(z.missed, 0);
  assert.equal(E.align([e(6)], [], 8, 15).missed, 1);
});
test('孤立球撞墙的冲量、动量变化和旋转动能可独立复核', () => {
  for (const solid of ['bounce', 'stick', 'pass']) {
    const w = simple();
    w.bodies[0].vx = 1;
    w.bodies[1].solid = solid;
    const t = new N.Tape(page(w)),
      a = forecast(t, 4, 1);
    until(t, 4);
    const e = E.measure(t, a).observed.find((e) => e.kind === 'hit');
    if (solid === 'pass') {
      assert.equal(e, undefined);
      continue;
    }
    assert.ok(e.before > 0 && e.deltaK < 0);
    near(P.norm(e.deltaP), Math.hypot(e.normal, e.tangent));
    near(e.after - e.before, e.deltaK);
    near(e.p1.x - e.p0.x, e.deltaP.x);
    if (solid === 'stick') near(e.after, 0);
  }
});
test('基线、干预预测和未改动模拟相互独立，保存后重建对照；原页没有改动', () => {
  const t = new N.Tape(page()),
    a = forecast(t);
  until(t, 70);
  const before = structuredClone(t.page);
  const branch = K.fork(t, { kind: 'move', id: 10, value: 1.2 }, '移开门');
  assert.deepEqual(t.page, before);
  assert.equal(branch.frame, 0);
  assert.equal(branch.end, 0);
  const v = new N.Tape(branch);
  assert.equal(D.byId(v.now, 10).y, 1.2);
  assert.ok(!v.now.triggers.some((x) => x.done));
  branch.chain = K.rebase(branch.chain, v.now);
  const b = K.project(branch.chain.recent);
  until(v, 70);
  const m = E.measure(v, b, a);
  assert.equal(m.overlap.count, 490);
  near(m.overlap.old, 0.11348, 0.0002);
  near(m.overlap.updated, 0.000542, 0.00005);
  assert.ok(m.contrast.skipped.some((e) => e.action === 'motor' && e.frame === 38));
  assert.ok(m.contrast.added.some((e) => e.peer === 11 && e.frame === 55));
  assert.ok(!m.contrast.added.some((e) => e.frame === 33));
  near(m.contrast.position, 0.96353, 0.001);
  const snap = N.packet(v, { ...b, prior: a });
  assert.deepEqual(snap.chainCheck.overlap, m.overlap);
  assert.ok(snap.summary.rows.some((s) => s.includes('原预测')));
  const fake = clone(snap);
  fake.chainCheck.overlap.old = 77;
  fake.page.chain.recent.fakeResult = 500;
  const saved = N.restore(fake);
  assert.equal(saved.chain.recent.fakeResult, undefined);
  const replay = new N.Tape(saved);
  const fresh = E.measure(replay, K.project(saved.chain.recent), K.project(saved.chain.root));
  assert.deepEqual(fresh.overlap, m.overlap);
  assert.deepEqual(fresh.contrast, m.contrast);
  replay.seek(55);
  assert.equal(E.measure(replay, b, a).overlap.count, 385);
  replay.seek(30);
  const early = E.measure(replay, b, a);
  assert.equal(early.contrast.added.length, 0);
  assert.equal(early.contrast.skipped.length, 0);
  assert.ok(E.signals(early).every((s) => !s.includes('55 步')));
  assert.throws(() => K.fork(v, { kind: 'detach', id: 0 }, '重叠干预'));
});
test('中途移动光电门后只核对共同窗口，回到更早一步编辑自动剔除失效历史', () => {
  const t = new N.Tape(page()),
    a = forecast(t, 45);
  until(t, 20);
  t.change('移门', (w) => K.intervene(w, { kind: 'move', id: 10, value: 1.3 }));
  t.page.chain = K.rebase(t.page.chain, t.now);
  const b = K.project(t.page.chain.recent);
  assert.equal(b.first, 20);
  assert.equal(b.last, 45);
  until(t, 45);
  let m = E.measure(t, b, a);
  assert.equal(m.overlap.count, 175);
  assert.ok(m.previous.missed >= 3);
  assert.equal(m.contrast.first, 20);
  t.seek(10);
  t.change('改质量', (w) => K.intervene(w, { kind: 'mass', id: 1, value: 3 }));
  assert.equal(t.page.chain.recent, undefined);
  assert.equal(t.page.chain.control.frame, 10);
  assert.equal(t.page.chain.changes.length, 1);
  N.validate(t.page);
  const n = new N.Tape(page(simple()));
  until(n, 3);
  forecast(n, 6, 1);
  n.seek(2);
  n.change('改写源头', (w) => (w.macro.gravity = 1));
  assert.equal(n.page.chain, undefined);
});
test('通用变体作用于初态本身，并明确拒绝无效编号、相同参数及越界条件', () => {
  const t = new N.Tape(page());
  forecast(t, 2);
  for (const item of K.variations(t.now)) {
    const c = { ...item };
    if (c.kind === 'vx') c.value = 0.127;
    const y = K.fork(t, c, '单一条件');
    assert.ok(y.chain.changes.length === 1);
    if (c.kind === 'detach') assert.equal(y.edits[0].state.springs.length, 0);
    if (c.kind === 'spring') near(y.edits[0].state.springs[0].stiffness, 29);
  }
  assert.throws(() => K.intervene(t.now, { kind: 'vx', id: 100, value: 1 }));
  assert.throws(() => K.intervene(t.now, { kind: 'mu', id: 1, value: -1 }));
  assert.throws(() => K.intervene(t.now, { kind: 'mass', id: 1, value: 2.8 }));
});
test('训练样本、逐步 CSV、事件 CSV 和报告分开，不把后续帧放进输入', () => {
  const t = new N.Tape(page(simple())),
    a = forecast(t, 12, 1);
  until(t, 12);
  t.seek(6);
  const m = E.measure(t, a),
    d = K.dataset(t, a, m);
  assert.equal(d.observations.length, 6);
  assert.ok(d.observations.every((r) => r.frame <= 6));
  assert.equal(d.prediction.states.length, 13);
  assert.equal(d.input.seed.events.length, 0);
  assert.equal(d.input.raw.surfaces[0].check, undefined);
  assert.ok(d.calibrationHoldout.surfaces[0].check);
  for (const [events, n] of [
    [false, m.rows.length],
    [true, m.links.links.length],
  ]) {
    const rows = E.csv(m, events).trim().split('\r\n');
    assert.equal(rows.length, n + 1);
    assert.ok(rows.every((r) => r.split(',').length === rows[0].split(',').length));
  }
  assert.match(E.markdown(m, a), /事件核对/);
  assert.match(E.markdown(m, a), /观测截至第 6 步/);
});
test('页面含有氢原子、分子和气缸时，模型与主积分各自计算样本形成时间及行程', () => {
  const v = new N.Tape(page(C.pistonScene())),
    a = forecast(v, 300, 6);
  until(v, 300);
  const m = E.measure(v, a);
  const h = m.links.links.filter((e) => e.observed?.kind === 'h');
  assert.equal(h.length, 2);
  assert.equal(h[0].observed.fs, 0.5);
  const m2 = m.links.links.find((e) => e.observed?.kind === 'm');
  assert.equal(m2.predicted.frame, 260);
  assert.equal(m2.observed.frame, 259);
  const g = m.gas[0];
  assert.equal(g.fill, 259);
  assert.equal(g.predictedFill, 260);
  near(g.peakStroke, 0.08848, 0.0001);
  near(g.strokeMAE, 0.004092, 0.0001);
  assert.equal(m.rows[258].cells[0].predicted.pressure, 0);
  assert.ok(m.rows[258].cells[0].actual.pressure > 160);
  const rows = E.gasCSV(m).trim().split('\r\n');
  assert.equal(rows.length, 301);
  assert.ok(rows.every((r) => r.split(',').length === rows[0].split(',').length));
  assert.match(E.markdown(m, a), /氢|气室/);
});
test('零位移也能有真实的压强差和时刻误差，接口不得把它改写为零', () => {
  const r = call('world_chain', {
    preset: 'transducer',
    steps: 300,
    change: { kind: 'amount', id: 5, value: 19.8 },
  });
  assert.equal(r.position, 0);
  assert.ok(r.chambers[0].pressureMAE > 0);
  const e = r.events.find((x) => x.kind === 'fill');
  near(e.delta, -0.05);
  assert.ok(r.overlap.old > 0.08 && r.overlap.updated === 0);
  assert.ok(r.chambers[0].series.at(-1).actualKPa < 101.325);
});
test('单页移除目标或产生求解上限时不隐瞒无法配对的帧', () => {
  const t = new N.Tape(page(simple())),
    a = forecast(t, 7, 1);
  until(t, 3);
  t.states[2].solverLimited = true;
  t.change('删除', (w) => (w.bodies = w.bodies.filter((o) => o.id !== 1)));
  until(t, 7);
  const m = E.measure(t, a);
  assert.equal(m.complete, false);
  assert.ok(m.missing >= 4 && m.changed >= 4);
  assert.ok(m.limits.includes(2));
  assert.equal(m.objects[0].count, 2);
});
test('异常导入不能使用伪造拟合结果、错误结构、非法探测组或倒置的时间窗口', () => {
  const t = new N.Tape(page(simple()));
  forecast(t, 6, 1);
  until(t, 2);
  t.change('修改', (w) => (w.macro.gravity = 4));
  t.page.chain = K.rebase(t.page.chain, t.now);
  for (const f of [
    (c) => (c.root.span = 361),
    (c) => (c.root.span = -1),
    (c) => (c.root.target = 2),
    (c) => (c.recent.seed.frame = 99),
    (c) => (c.control.frame = -1),
    (c) => (c.changes[0].frame = 3),
    (c) => (c.root.raw.surfaces[0].normal = [1, 2]),
    (c) => (c.root.raw.surfaces[0].loss = [500, 500, 500]),
    (c) => (c.root.raw.surfaces[1].check.n = -0.001),
    (c) => (c.root.seed.bodies[0].massKg = -1),
    (c) => c.root.seed.bodies.push({ ...c.root.seed.bodies[0] }),
    (c) => c.root.raw.surfaces.pop(),
    (c) => c.root.raw.surfaces.reverse(),
    (c) => c.changes.push({ frame: 2, action: 'x'.repeat(141) }),
  ]) {
    const p = clone(t.page);
    f(p.chain);
    assert.throws(() => N.validate(p), String(f));
  }
  assert.throws(() => K.freeze(C.defaultScene()));
  assert.throws(() => K.freeze(t.now, { span: 0 }));
});
test('在历史点另开一页重新标定，只改变一个条件，保留旧页后续记录', () => {
  const t = new N.Tape(page(simple()));
  forecast(t, 14, 1);
  until(t, 14);
  const old = structuredClone(t.now);
  t.seek(4);
  const b = K.forkHere(t, { kind: 'gravity', id: 0, value: 4.5 }, '保留');
  assert.equal(t.page.end, 14);
  assert.equal(t.page.frame, 4);
  const copy = new N.Tape(b);
  assert.equal(b.frame, 4);
  assert.equal(b.end, 4);
  assert.equal(b.chain.root.span, 10);
  assert.equal(copy.now.macro.gravity, 4.5);
  assert.equal(b.chain.control.macro.gravity, t.now.macro.gravity);
  b.chain = K.rebase(b.chain, copy.now);
  until(copy, 14);
  const m = E.measure(copy, K.project(b.chain.recent), K.project(b.chain.root));
  assert.equal(m.overlap.count, 10);
  assert.ok(m.overlap.old > m.overlap.updated);
  t.seek(14);
  assert.deepEqual(t.now, old);
});
test('固定旧标定在材料变化后不给预测泄漏新系数，重新探测可独立纠偏', () => {
  const t = new N.Tape(page(simple()));
  const orig = forecast(t, 16, 1);
  t.change('换表面', (w) => (w.bodies[1].rest = 0.05));
  const lock = K.rebase(t.page.chain, t.now, { reuse: true }),
    free = K.rebase(t.page.chain, t.now);
  const x = K.project(lock.recent),
    y = K.project(free.recent);
  assert.deepEqual(lock.recent.raw, lock.root.raw);
  assert.deepEqual(x.states, orig.states);
  assert.notDeepEqual(y.states, x.states);
  t.page.chain = lock;
  assert.ok(N.validate(clone(t.page)));
  const wrong = clone(t.page);
  wrong.chain.recent.raw.surfaces[0].check.n += 1;
  assert.throws(() => N.validate(wrong), /标定/);
  until(t, 16);
  assert.ok(E.measure(t, x).average > E.measure(t, y).average);
  t.change('添加球', (w) => D.add(w, 'ball', { z: 4 }));
  assert.throws(() => K.rebase(lock, t.now, { reuse: true }), /标定/);
  assert.equal(K.rebase(lock, t.now).recent.raw.surfaces.length, 3);
});
test('两物体间碰撞与地面碰撞分开核算，删除初始弹簧不能抹掉直接冲击', () => {
  const t = new N.Tape(page());
  const a = forecast(t, 47);
  const b = K.fork(t, { kind: 'detach', id: 0 }, '断开弹簧');
  const v = new N.Tape(b);
  b.chain = K.rebase(b.chain, v.now, { reuse: true });
  assert.deepEqual(b.chain.recent.raw.springs, []);
  until(v, 47);
  const m = E.measure(v, K.project(b.chain.recent), a);
  const hits = m.observed.filter((e) => e.kind === 'hit' && e.frame === 33 && e.peer === 4);
  assert.deepEqual(hits.map((e) => e.id).sort(), [6, 7]);
  assert.ok(hits.every((e) => Number.isFinite(e.deltaK) && e.deltaK < 0 && P.norm(e.deltaP) > 0));
  assert.ok(!m.observed.some((e) => e.kind === 'compress'));
  assert.equal(m.observed.find((e) => e.action === 'open').frame, 44);
});
test('仅含表面、无对象或传入不支持的条件时接口拒绝推演', () => {
  assert.throws(() => call('world_chain', { steps: 10, scene: { planes: [{}] } }));
  assert.throws(() => call('world_chain', { steps: 5, reuse: true }));
  const change = { kind: 'mu', id: 1, value: 0 };
  const r = call('world_chain', { steps: 2, change, reuse: true });
  assert.equal(r.method, 'reuse');
  near(r.surfaces[0].mu, 0.44, 0.01);
  const q = call('world_chain', { steps: 2, change, reuse: false });
  near(q.surfaces[0].mu, 0);
});
test('HTTP 和 MCP 的自建设备入口可用，调用方不可越界或请求不明确的实验', () => {
  const scene = { balls: [{ x: 0, y: 0, z: 2, massKg: 1, vx: 1 }], planes: [{ z: 0 }] };
  const r = call('world_chain', { scene, steps: 13, range: true, target: 1 });
  assert.ok(r.complete && r.rows.length === 13 && r.bodyCount === 1);
  assert.ok(r.events.some((e) => e.kind === 'hit'));
  assert.ok(r.rows.some((x) => x.range > 0));
  for (const patch of [
    { scene, target: 2 },
    { scene, preset: 'cascade' },
    { scene, steps: 101 },
    { steps: 361 },
    { steps: 0 },
    { range: 0 },
    { change: { kind: 'mass', id: 1 } },
    { change: { kind: 'detach', id: 0, value: 1 } },
    { change: { kind: 'move', id: 10, value: 1.2, at: 2 } },
    { change: { kind: 'mass', id: 1, value: -2 } },
    { change: { kind: 'vx', id: 99, value: 2 } },
    { scene: { bogus: {} } },
  ])
    assert.throws(() => call('world_chain', { steps: 2, ...patch }));
});
