'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics');
const P = require('../src/physics');
const C = require('../src/live-controls');
const N = require('../src/live-notebook');
const R = require('../src/live-measure');
const { body: B, structure: S } = D.macro;
const near = (n, t, eps = 1e-7) =>
  assert.ok(Number.isFinite(n) && Math.abs(n - t) <= eps, n + ' vs ' + t);
function run(w, n) {
  for (let i = 0; i < n; i++) D.step(w);
  return w;
}
function free() {
  const w = D.blank();
  D.macro.enable(w);
  w.macro.gravity = 0;
  return w;
}
test('预设材质改变密度、恢复和摩擦，尺寸与手填质量有确定优先级', () => {
  const w = free(),
    o = D.add(w, 'box', { length: 0.5, width: 0.3, height: 0.2 });
  const edit = (source, patch) => C.prepare(source, { 'o:1': patch }).w;
  const a = edit(w, { material: 'wood' }),
    b = edit(a, { width: 0.4 });
  near(a.bodies[0].massKg, 18);
  near(b.bodies[0].massKg, 24);
  assert.equal(a.bodies[0].mu, B.materials.wood.mu);
  const c = edit(b, { massKg: 1.5 }),
    d = edit(c, { width: 0.2 });
  near(d.bodies[0].massKg, 1.5);
  near(D.macro.read(d.macro, d.bodies[0]).density, 75);
  assert.equal(o.massKg, 2);
  assert.throws(() => edit(w, { length: 100, width: 100, height: 100, material: 'steel' }));
  assert.throws(() => edit(w, { material: '__proto__' }));
  assert.equal(B.valid({ ...o, massMode: 'density', rho: 1 }), false);
  const q = D.add(w, 'wheel', { radius: 0.23, width: 0.12, material: 'rubber' });
  near(q.massKg, Math.PI * 0.23 ** 2 * 0.12 * 1100);
  const m = D.add(w, 'plane');
  B.apply(m, { material: 'ice' });
  near(m.mu, 0.045);
});
for (const k of ['box', 'wheel']) {
  test(k + ' 对称接触维持支撑，没有逐帧增加的偏航', () => {
    const w = free();
    w.macro.gravity = 9.81;
    const o = D.add(w, k, { massKg: 1.3, z: 1.1, rest: 0.1 });
    D.add(w, 'plane', { ry: 0, z: 0, rest: 0.1, mu: 0.4 });
    run(w, 45);
    near(o.z, k === 'box' ? o.height / 2 : o.radius, 2e-5);
    near(o.vz, 0, 1e-6);
    near(o.stepReading.meanNormal.z, 1.3 * 9.81, 1e-5);
    near(P.norm(B.spin(o)), 0, 1e-5);
    assert.equal(Boolean(w.solverLimited), false);
  });
  test(k + ' 迎面弹性碰撞交换速度、守恒动量且只记一次撞击', () => {
    const w = free(),
      add = (s) => D.add(w, k, { x: -s * 0.86, vx: s * 1.8, rest: 1, mu: 0, massKg: 2 });
    const a = add(1),
      b = add(-1);
    run(w, 15);
    near(a.vx, -1.8);
    near(b.vx, 1.8);
    near(P.norm(D.macro.coupling.totals(w).momentum), 0);
    const hits = w.events.filter((e) => e.type === 'hit');
    assert.equal(hits.length, 1);
    near(hits[0].seconds, (0.86 - B.dimensions(a)[0]) / 1.8, 1e-5);
  });
  test(k + ' 外力矩产生可独立计算的角速度和转动动能', () => {
    const w = free(),
      o = D.add(w, k, { ty: 0.4, massKg: 1.3 });
    const I =
      k === 'box'
        ? (o.massKg * (o.length ** 2 + o.height ** 2)) / 12
        : (o.massKg * o.radius ** 2) / 2;
    run(w, 10);
    near(o.wy, (0.4 * 0.5) / I);
    near(B.rotational(o), 0.5 * I * o.wy ** 2);
    near(o.stepReading.angularAcceleration.y, 0.4 / I);
    near(P.basis(o).i.z, -Math.sin((0.4 * 0.5 ** 2) / (2 * I)), 2e-6);
  });
}
test('四轮驱动靠接地摩擦起步，零摩擦时轮缘运动、车架静止', () => {
  const w = C.driveScene(),
    v = C.variation('drive', w);
  const copy = N.snapshot(w);
  copy.bodies.find((o) => o.k === 'plane').mu = 0;
  assert.deepEqual(v.w, copy);
  const sum = (z) => z.bodies.filter(B.body).reduce((n, o) => n + o.massKg * o.x, 0);
  const x0 = sum(v.w);
  run(w, 60);
  run(v.w, 60);
  near(sum(v.w), x0, 1e-10);
  near(D.macro.coupling.totals(v.w).momentum.x, 0, 1e-10);
  near(w.bodies[0].vx, 0.22 * 9, 0.0003);
  near(w.bodies[0].vy, 0, 0.0003);
  near(v.w.bodies[0].vx, 0, 1e-5);
  near(v.w.bodies[0].x, -2.35, 1e-6);
  near(B.jointRead(B.hinges(v.w)[0]).rate, 9, 0.001);
  for (const h of B.hinges(w)) near(B.jointRead(h).error, 0, 2e-5);
  const [a, b] = w.bodies.filter((o) => o.k === 'timer');
  near(b.latest.interval, 1.9 / 1.98, 1e-4);
  assert.equal(a.hits, 1);
  assert.equal(b.hits, 1);
  assert.equal(b.latest.id, w.bodies[0].id);
  assert.equal(v.w.bodies.find((b) => b.k === 'timer').hits, 0);
  const settings = w.hinges.map((s) => s.speed);
  assert.throws(() => C.tuneMotor(w, 1, { speed: 1200 }));
  assert.deepEqual(
    w.hinges.map((s) => s.speed),
    settings,
  );
  assert.equal(C.tuneMotor(w, 2, { limit: 0 }), 1);
  assert.equal(C.tuneMotor(w, 1, { limit: 0 }), 4);
});
test('车轮下坡加速度包含四个均匀圆柱的转动惯量', () => {
  const w = D.blank(),
    angle = Math.PI / 15;
  C.addVehicle(w, null, undefined, { speed: 0, limit: 0 });
  const sub = C.collectStructure(w, 1, '车');
  const z = D.blank(),
    r = D.add(z, 'board', { ry: 12, a: 0, rx: 0, z: 1, mu: 0.9, length: 6, width: 2.5 });
  const base = C.placeStructure(z, sub, r);
  assert.equal(z.hinges.length, 4);
  assert.deepEqual(S.surfaces(z)[0].touching, [3, 4, 5, 6]);
  const m = 3.2 + 4 * 0.42,
    a = (m * 9.81 * Math.sin(angle)) / (m + (4 * 0.42) / 2);
  run(z, 20);
  near(base.vx, a * Math.cos(angle), 0.004);
  near(base.vz, -a * Math.sin(angle), 0.004);
});
test('旋转平移整个车架后重编锚点，去掉一个轮子同时拆轴', () => {
  const w = C.driveScene(),
    t = C.prepare(w, { 'o:1': { x: 1, y: 2, z: 3, ry: 28, a: 42, rx: 75 } }).w;
  for (const h of B.hinges(t)) {
    const r = B.jointRead(h);
    near(r.error, 0);
    near(r.misalignment, 0);
  }
  const sample = C.collectStructure(t, 2, '车架');
  const v = D.blank();
  D.add(v, 'p');
  const wheel = C.placeStructure(v, sample, null, P.V(0, 0, 2));
  assert.equal(wheel.k, 'wheel');
  assert.equal(wheel.id, 3);
  for (const h of B.hinges(v)) near(B.jointRead(h).error, 0);
  assert.throws(() => S.connect(v, 2, 3));
  assert.throws(() => D.macro.coupling.connect(v, 2, 3, { length: 0.3, stiffness: 1, damping: 0 }));
  D.remove(v, wheel.id);
  assert.equal(v.hinges.length, 3);
  assert.ok(D.macro.valid(v));
});
test('速度仪表越阈只触发一次制动，历史页、采样时刻和重新计算一致', () => {
  const w = C.driveScene(),
    m = w.bodies.at(-1);
  w.triggers.push({
    when: 'meter',
    source: m.id,
    action: 'motor',
    target: 1,
    at: 0,
    value: 0,
    repeat: true,
  });
  const t = new N.Tape(N.page('制动', w));
  for (let i = 0; i < 60; i++) t.advance();
  assert.equal(t.now.triggers[0].runs, 1);
  near(t.now.bodies[0].vx, 0, 0.002);
  assert.equal(t.states[20].hinges[0].speed, 9);
  assert.equal(t.states[40].hinges[0].speed, 0);
  const packet = N.packet(t),
    csv = R.deviceCsv(t);
  assert.match(csv, /,meter,9,1,speed,/);
  assert.match(csv, /,axis,1,2,rate,/);
  const copy = new N.Tape(N.restore(JSON.parse(JSON.stringify(packet))));
  assert.deepEqual(N.packet(copy).frames, packet.frames);
  t.seek(20);
  t.change('移除联动', (z) => (z.triggers = []));
  for (let i = 0; i < 40; i++) t.advance();
  near(t.now.bodies[0].vx, 1.98, 0.001);
  near(copy.now.bodies[0].vx, 0, 0.002);
});
test('仪表有明确的采样间隔、参考物体和失效状态', () => {
  const w = free(),
    a = D.add(w, 'ball', { x: 0, vx: 1 }),
    b = D.add(w, 'ball', { x: 5 });
  const m = D.add(w, 'meter', {
    subject: a.id,
    reference: b.id,
    every: 3,
    channel: 'distance',
    edge: 'falling',
    threshold: 4.8,
  });
  run(w, 10);
  assert.equal(m.samples, 4);
  near(m.high, 4.95);
  near(m.low, 4.5);
  assert.equal(m.crossings, 1);
  const q = C.prepare(w, { 'o:3': { channel: 'speed', every: 2 } }).w;
  assert.equal(q.bodies[2].samples, 0);
  assert.equal(q.bodies[2].reading, undefined);
  assert.throws(() => C.prepare(w, { 'o:3': { channel: 'pressure' } }));
  D.remove(w, 1);
  assert.equal(m.subject, 0);
  assert.equal(m.samples, 0);
  assert.equal(D.meter.read(w, m), null);
});
