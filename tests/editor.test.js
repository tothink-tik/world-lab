'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js'),
  N = require('../src/live-notebook.js'),
  P = require('../src/physics.js');
const C = require('../src/live-controls.js'),
  E = require('../src/live-scene-edit.js'),
  F = require('../src/live-balance.js');
const B = D.macro.body;
const { V, norm, diff } = P;
const near = (x, y, tol = 1e-9) => assert.ok(Math.abs(x - y) <= tol, x + ' vs ' + y);
const checkWorld = (w) => N.validate(N.page('测试', w));
const all = (w) => w.bodies.map((o) => o.id);
const advance = (t, n) => {
  while (n-- > 0) t.advance();
  return t;
};

test('一个坏页不抹去其余分页与选中项，备份失败时禁止覆盖旧存档', () => {
  const a = N.page('甲'),
    b = N.page('乙');
  b.camera = { yaw: 1, pitch: 2, zoom: 0, center: V(1, 2, 3) };
  const raw = JSON.stringify({ pages: [a, null, b], index: 2, serial: 8 });
  const db = new Map([['test', raw]]);
  const store = { getItem: (k) => db.get(k) ?? null, setItem: (k, v) => db.set(k, v) };
  const s = N.loadWorkspace(store, 'test');
  assert.deepEqual(
    s.pages.map((p) => p.name),
    ['甲', '乙'],
  );
  assert.equal(s.index, 1);
  assert.equal(s.serial, 8);
  assert.equal(s.pages[1].camera, undefined);
  assert.equal(db.get(s.backup), raw);
  assert.equal(s.protected, false);
  store.setItem = () => {
    throw Error('quota');
  };
  assert.equal(N.loadWorkspace(store, 'test').protected, true);
  db.set('test', 'bad json');
  assert.equal(N.loadWorkspace(store, 'test').protected, true);
  assert.equal(db.get('test'), 'bad json');
  assert.equal(
    N.loadWorkspace(
      {
        getItem() {
          throw Error('disabled');
        },
      },
      'test',
    ).protected,
    true,
  );
  const good = { yaw: 0.1, pitch: 0.4, zoom: 0.2, center: V(1, 0, -4) };
  db.set('ok', JSON.stringify({ pages: [{ ...a, camera: good }], index: 50 }));
  const x = N.loadWorkspace(store, 'ok');
  assert.equal(x.index, 0);
  assert.equal(x.serial, 1);
  assert.deepEqual(x.pages[0].camera, good);
  assert.equal(x.protected, false);
  assert.equal(x.skipped, 0);
});

test('选区、独显和隐藏不改变任何物理状态，组名与编号校验可阻止坏布局', () => {
  const w = C.forecastScene(),
    p = N.page('落体', w),
    other = N.page('对照', w);
  E.choose(p, [1, 2], 1);
  E.addGroup(p, '球与面', [1, 2]);
  assert.throws(() => E.addGroup(p, '球与面', [2]));
  E.toggle(p, 'solo', [2]);
  assert.deepEqual([...E.visibility(w, p)], [1, 3]);
  E.toggle(p, 'show', []);
  E.toggle(p, 'hidden', [2]);
  assert.deepEqual([...E.visibility(w, p)], [2]);
  E.toggle(p, 'locked', [1]);
  assert.throws(() => E.editable(p, [1]));
  const left = advance(new N.Tape(p), 25),
    right = advance(new N.Tape(other), 25);
  assert.deepEqual(left.now, right.now);
  const bundle = N.packet(left);
  assert.deepEqual(N.restore(bundle).layout, p.layout);
  for (const v of [
    { snap: NaN },
    { groups: [{ name: '', ids: [1] }] },
    { hidden: [1, 1] },
    { locked: [-2] },
    { selection: ['1'] },
  ]) {
    const bad = structuredClone(bundle);
    Object.assign(bad.page.layout, v);
    assert.throws(() => N.restore(bad));
  }
});
test('四轮车从单个车轮选装置，绕三轴旋转并缩放后各局部连接点仍然重合', () => {
  const w = C.driveScene(),
    wheel = w.bodies.find((b) => b.k === 'wheel');
  const connected = E.closure(w, [wheel.id]);
  const body = w.bodies.find((o) => o.k === 'box');
  assert.equal(connected.length, 5);
  assert.ok(E.closure(w, [wheel.id], { meters: true }).length > 5);
  const length = body.length;
  E.transform(w, [wheel.id], {
    pivot: 'center',
    translate: V(2, -3, 1),
    rotate: V(25, 44, -70),
    scale: 1.25,
  });
  near(D.byId(w, body.id).length, length * 1.25);
  for (const p of B.hinges(w)) {
    near(B.jointRead(p).error, 0);
    near(B.jointRead(p).misalignment, 0);
  }
  const xyz = structuredClone(w);
  assert.throws(() => E.transform(w, [wheel.id], { scale: 100, translate: V(1e11, 0, 3) }));
  assert.deepEqual(w, xyz);
  checkWorld(w);
});
test('装置复制重定向仪表、转轴与气缸。删除原件后副本仍能独立运行', () => {
  for (const make of [C.driveScene, C.pistonScene, C.forecastScene, C.cartScene]) {
    const w = make(),
      origin = all(w);
    const map = E.duplicate(w, origin, V(3, 4, 0));
    for (const s of w.hinges || []) assert.equal(origin.includes(s.a), origin.includes(s.b));
    for (const id of origin) {
      const a = D.byId(w, id),
        b = D.byId(w, map.get(id));
      if (a.k === 'meter') {
        assert.equal(b.subject, map.get(a.subject) || 0);
        assert.equal(b.samples, 0);
      }
      if (D.scale.composite(a)) assert.notEqual(D.scale.sites(a)[0].p, D.scale.sites(b)[0].p);
    }
    for (const id of origin) D.remove(w, id);
    checkWorld(w);
    for (const h of B.hinges(w)) near(B.jointRead(h).error, 0);
    for (const pair of D.pneumatics.pairs(w)) near(D.pneumatics.read(pair).alignment, 0);
    const t = advance(new N.Tape(N.page('副本', w)), 6);
    assert.deepEqual(new N.Tape(N.restore(N.packet(t))).now, t.now);
  }
});
test('包含仪表的车组可整体缩放，重复复制时默认偏移避开现有车体', () => {
  const w = C.driveScene(),
    ids = E.closure(w, [1], { meters: true });
  assert.equal(ids.length, 6);
  E.transform(w, ids, { active: 1, scale: 2 });
  const stride = E.spacing(w, ids);
  assert.ok(stride.y > 1);
  const first = E.duplicate(w, ids);
  const second = E.duplicate(w, ids);
  const p = [1, first.get(1), second.get(1)].map((id) => D.byId(w, id).y);
  assert.equal(new Set(p).size, 3);
  assert.ok(Math.abs(p[1] - p[2]) >= stride.y);
  checkWorld(w);
});
test('缩放密度物体改变质量，手动质量保持不变，超限时整批回滚', () => {
  const w = C.forecastScene(),
    a = w.bodies[0],
    b = D.add(w, 'box', { massKg: 1 });
  B.apply(a, { rho: 790 });
  const m = a.massKg;
  E.transform(w, [a.id, b.id], { scale: 2 });
  near(D.byId(w, a.id).massKg, m * 8);
  near(D.byId(w, b.id).massKg, 1);
  const saved = structuredClone(w);
  assert.throws(() => E.transform(w, [a.id, b.id], { scale: 100 }));
  assert.deepEqual(w, saved);
  assert.deepEqual(E.snap(V(0.151, -0.376, 2.037), 0.1), V(0.2, -0.4, 2));
});
test('多选操作的撤销与重做保留时间轴，追加编辑会使旧的重做失效', () => {
  let t = advance(new N.Tape(N.page('车', C.driveScene())), 12);
  const h = new E.History();
  h.accept(structuredClone(t.page));
  t.seek(4);
  t.change('移动', (w) => E.transform(w, all(w), { translate: V(2, 0, 1) }));
  const copy = structuredClone(t.now);
  t = new N.Tape(h.go(t.page));
  assert.equal(t.now.frame, 12);
  t = new N.Tape(h.go(t.page, true));
  assert.deepEqual(t.now, copy);
  assert.equal(t.page.end, 4);
  t = new N.Tape(h.go(t.page));
  h.accept(structuredClone(t.page));
  assert.equal(h.go(t.page, true), null);
});
test('逐步独立核对 mΔv/Δt，包含弹簧、空气、液体浮力、四轮转轴、气缸和球面冲量', () => {
  const air = C.forecastScene();
  Object.assign(air.macro, { air: 1.4, windY: 4 });
  air.bodies[0].fx = 2;
  const bath = D.blank();
  D.macro.enable(bath);
  Object.assign(bath.macro, { fluid: 1000, surface: 1 });
  D.add(bath, 'ball', { massKg: 3, radius: 0.1, z: 0.45 });
  const kinds = new Set();
  for (const w of [
    C.driveScene(),
    C.spinScene(),
    C.cartScene(),
    C.interactionScene('spring'),
    air,
    bath,
    C.pistonScene(),
  ]) {
    for (let i = 0; i < (w.pistons ? 312 : 60); i++) {
      const before = new Map(w.bodies.filter(B.body).map((o) => [o.id, D.vel(o)]));
      D.step(w);
      for (const o of w.bodies.filter(B.body)) {
        const r = F.forces(w, o);
        if (!o.stepReading) {
          assert.ok(!r.measured);
          continue;
        }
        assert.ok(r.complete);
        const expected = P.times(diff(D.vel(o), before.get(o.id)), o.massKg / D.macro.dt);
        near(norm(diff(expected, r.sum)), 0, 1e-7);
        r.rows.forEach((row) => {
          if (row.value > 1e-9) kinds.add(row.key);
        });
      }
    }
  }
  for (const key of F.data.map((a) => a[0])) assert.ok(kinds.has(key), key);
});
test('恢复系数受较小值限制，摩擦取双方几何平均，持续接触、放行和吸附分别说明', () => {
  const w = C.forecastScene(),
    [ball, floor] = w.bodies;
  Object.assign(ball, { rest: 0.5, mu: 0.36 });
  Object.assign(floor, { rest: 0.74, mu: 0.25 });
  const original = F.pair(w, ball, floor);
  near(original.law.mu, 0.3);
  near(original.law.rest, 0.5);
  assert.equal(original.limiting, ball.id);
  floor.rest = 0.95;
  assert.deepEqual(F.pair(w, ball, floor).law, original.law);
  floor.solid = 'pass';
  assert.equal(F.pair(w, ball, floor).mode, 'pass');
  floor.solid = 'stick';
  assert.equal(F.pair(w, ball, floor).mode, 'stick');
  floor.solid = 'bounce';
  ball.z = ball.radius;
  for (let i = 0; i < 3; i++) D.step(w);
  const on = F.pair(w, ball, floor),
    under = F.pair(w, floor, ball);
  near(on.pulse.normal.z, 9.81 * 0.05);
  near(under.pulse.normal.z, -on.pulse.normal.z);
  assert.equal(on.pulse.impacts, 0);
  assert.equal(F.pair(w, ball, floor, true).pulse, null);
  assert.equal(F.forces(w, ball, true).measured, false);
});
test('受力分账不篡改求解结果，拒收重复接触对象、非有限分力、不可信状态', () => {
  const t = advance(new N.Tape(N.page('反弹', C.forecastScene())), 12);
  const [b, p] = t.now.bodies,
    src = structuredClone(t.now);
  const mark = F.markdown(t, b, p);
  assert.match(mark, /mΔv/);
  assert.match(mark, /法向冲量/);
  assert.deepEqual(t.now, src);
  assert.equal(F.forces({ ...src, solverLimited: true }, b).complete, false);
  for (const bad of [
    (l) => (l.mass = NaN),
    (l) => (l.weight.z = null),
    (l) => l.peers.push(l.peers[0]),
    (l) => (l.peers[0].normal.z = 'x'),
  ]) {
    const o = structuredClone(b);
    bad(o.stepReading.ledger);
    assert.equal(D.macro.validReading(o, t.now.frame), false);
  }
});
