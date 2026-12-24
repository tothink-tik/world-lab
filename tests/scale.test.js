'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js');
const P = require('../src/physics.js');
const N = require('../src/live-notebook.js');
const A = D.scale;
const make = () => new N.Tape(N.page('场景', D.seed(0.02)));
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} != ${b}`);
function run(t, n, fn) {
  for (let i = 0; i < n; i++) t.advance(fn);
  return t.now;
}
const copy = (t) => new N.Tape(N.restore(JSON.parse(JSON.stringify(N.packet(t, null)))));
function identities(w) {
  return w.bodies
    .flatMap((o) =>
      A.composite(o) ? A.sites(o).flatMap((s) => [s.p, s.e]) : D.charge(o) ? [A.identity(o)] : [],
    )
    .sort();
}
test('俘获这一帧的两颗粒子保留各自位置、速度和身份，后续内部运动不改写过去', () => {
  const t = make(),
    w = run(t, 36),
    before = structuredClone(w);
  assert.equal(w.bodies.length, 2);
  for (const o of w.bodies) {
    const [pair] = A.components(o);
    for (const input of w.events.find((e) => e.id === o.id).inputs) {
      const part = pair[input.k];
      assert.equal(part.uid, String(input.id));
      for (const key of ['x', 'y', 'z', 'vx', 'vy', 'vz']) near(part[key], input[key]);
    }
  }
  run(t, 6);
  assert.deepEqual(w, before);
  assert.notEqual(A.components(t.now.bodies[0])[0].distance, A.components(w.bodies[0])[0].distance);
});
test('微观、原子共享一次推演和同一份存档，重放与改视图不生成额外样本', () => {
  const t = make(),
    u = make(),
    records = [];
  const record = (e, prev) => records.push(N.product(prev, e.id));
  const prediction = N.predict(t.now);
  run(t, 50, record);
  t.page.level = 'atom';
  run(t, 212, record);
  t.page.level = 'micro';
  assert.deepEqual(t.now, run(u, 262));
  assert.equal(records.length, 3);
  const o = t.now.bodies[0];
  assert.equal(o.k, 'm');
  assert.deepEqual(identities(t.now), ['1', '2', '3', '4']);
  assert.equal(A.components(o).length, 2);
  const packet = N.packet(t, prediction);
  assert.equal(packet.frames.at(-1).bodies[0].components.length, 2);
  assert.equal(packet.prediction.frames.length, 401);
  const restore = copy(t);
  restore.seek(0);
  run(restore, 262, record);
  assert.deepEqual(restore.now, t.now);
  assert.equal(records.length, 3);
  const sample = N.sampleState(records[2]);
  const duplicate = D.add(t.now, 'm', sample);
  assert.deepEqual(duplicate.sites[0].r, o.sites[0].r);
  assert.equal(new Set(identities(t.now)).size, 8);
});
test('H₂ 的转动来自入射速度。两端初始位置与速度连续，正碰且无外力矩时不产生转动', () => {
  const t = make(),
    w = run(t, 262),
    o = w.bodies[0];
  const parts = A.components(o),
    inputs = w.events.at(-1).inputs;
  for (let i = 0; i < 2; i++) {
    near(P.norm(P.diff(parts[i].center, inputs[i])), 0);
    const v = P.offset(D.vel(o), A.relativeVelocity(o), i - 0.5);
    near(P.norm(P.diff(v, D.vel(inputs[i]))), 0);
  }
  const next = run(t, 42).bodies[0];
  assert.ok(D.molecule(o).omega > 0);
  assert.ok(Math.abs(o.ry - next.ry) > 5);
  near(P.norm(o.angular), P.norm(next.angular));
  assert.notEqual(o.bond, next.bond);
  const s = D.blank(),
    m = D.add(s, 'm');
  for (let i = 0; i < 100; i++) D.step(s);
  assert.equal(m.a, 0);
  assert.equal(D.molecule(m).omega, 0);
});
test('切向和径向推动可改变真实求解结果，动量守恒，解离后组分延续', () => {
  const w = D.blank(),
    o = D.add(w, 'm', { vx: 0.014 }),
    ids = identities(w);
  D.impulse(w, o.id, 'tangent', 0.04);
  assert.ok(D.molecule(o).omega > 0);
  D.step(w);
  D.impulse(w, o.id, 'radial', 0.65);
  assert.ok(D.molecule(o).energy > 0);
  D.step(w);
  assert.equal(w.bodies.filter((o) => o.k === 'h').length, 2);
  assert.deepEqual(identities(w), ids);
  near((w.bodies[0].vx + w.bodies[1].vx) / 2, 0.014);
  assert.throws(() => D.impulse(w, 99, 'radial', 0.05));
});
test('光致拆分后自由电子、质子的编号与原来一致', () => {
  const t = make(),
    w = run(t, 43);
  const atom = w.bodies[0];
  D.add(w, 'beam', { z: atom.z, energy: 18 });
  D.step(w);
  assert.ok(w.events.some((e) => e.type === 'break'));
  assert.deepEqual(identities(w), ['1', '2', '3', '4']);
});
test('每种场景对象都可拖动。抓取期间世界照常推演，未抓取的球继续移动', () => {
  for (const k of Object.keys(D.labels)) {
    const w = D.blank(),
      item = D.add(w, k, { on: false }),
      ball = D.add(w, 'ball', { x: 2, z: 2, vx: 0.052 });
    const t = new N.Tape(N.page(k, w)),
      start = t.beginDrag(item.id);
    t.drag(start.id, { x: -2, y: -1, z: 1 });
    run(t, 5);
    near(D.byId(t.now, item.id).x, -2);
    assert.ok(D.byId(t.now, ball.id).x > 2, k);
    t.drag(item.id, { x: -2.5, y: 0, z: 1.3 });
    run(t, 5);
    t.endDrag(start);
    assert.ok(!D.byId(t.now, item.id).held);
    assert.match(N.summarize(t).rows.join(' '), /移动/);
    const restored = copy(t);
    assert.deepEqual(restored.now, t.now);
    assert.deepEqual(restored.seek(5), t.states[5]);
  }
});
test('运行时移动 H₂ 中一个 H 或一颗电子，保留全部粒子且可复算鼠标干预', () => {
  for (const [k, count] of [
    ['h', 2],
    ['p', 3],
    ['e', 3],
  ]) {
    const t = make(),
      o = run(t, 312).bodies[0];
    const p = t.beginDrag(o.id, { k, index: 1 });
    assert.equal(t.now.bodies.length, count);
    assert.equal(p.k, k);
    if (k !== 'h') assert.equal(p.uid, o.sites[1][k]);
    const remaining = t.now.bodies.find((a) => a.id !== p.id);
    for (let i = 0; i < 8; i++) {
      t.drag(p.id, { x: 3 + i * 0.01, y: 0, z: 1 });
      t.advance();
    }
    assert.notEqual(D.byId(t.now, remaining.id).x, remaining.x);
    t.endDrag(p);
    assert.deepEqual(identities(t.now), ['1', '2', '3', '4']);
    assert.match(N.summarize(t).rows.join(' '), /手动取出/);
    const restored = copy(t);
    assert.deepEqual(restored.seek(315), t.states[315]);
    assert.deepEqual(restored.seek(320), t.now);
  }
});
test('持续推演越过 240 fs 后可重算历史，继续实验舍弃旧未来，导出不丢帧', () => {
  const t = make();
  run(t, 360);
  const early = structuredClone(t.now);
  t.change('修改相互作用', (w) => (w.rules.strength = 0));
  run(t, 2900);
  assert.equal(t.now.frame, 3260);
  assert.ok(t.recent.size <= D.historySize);
  assert.ok(!t.states[360]);
  const packet = N.packet(t, null);
  assert.equal(packet.frames.length, 3261);
  assert.equal(packet.frames[360].frame, 360);
  t.seek(359);
  t.advance();
  assert.equal(t.now.rules.strength, 0);
  t.seek(359);
  t.branch();
  assert.equal(t.page.end, 359);
  t.advance();
  assert.deepEqual(t.now, early);
  assert.equal(N.predict(t.now).states.length, 401);
});
test('旧场景可导入，错误的粒子向量和拖动路径均在导入时拒绝', () => {
  const p = N.page('验证');
  const h = D.add(p.edits[0].state, 'h');
  const original = structuredClone(p);
  h.sites[0].r.x = null;
  assert.throws(() => N.validate(p));
  const old = structuredClone(original);
  delete old.level;
  delete old.edits[0].state.bodies[0].sites;
  assert.ok(A.components(new N.Tape(N.validate(old)).now.bodies[0])[0].distance > 0);
  original.moves = { 1: { id: 1, values: { x: 1, y: 1, z: 0 } } };
  assert.throws(() => N.validate(original));
});
