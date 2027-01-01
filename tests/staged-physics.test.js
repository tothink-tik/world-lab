'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics');
const M = D.macro,
  H = D.matter;
const B = require('../src/live-builder');
const I = require('../src/live-inventor');
const P = require('../src/physics');
const near = (x, y, tol = 1e-9) => assert.ok(Math.abs(x - y) < tol, x + ' vs ' + y);

function bath(config = {}) {
  const w = D.blank();
  M.enable(w);
  Object.assign(
    w.macro,
    M.bath,
    { gravity: 0, film: 1500, bathCapacity: 817, bathK: 352, bathPower: 243 },
    config,
  );
  return w;
}
function ball(w, config = {}) {
  return D.add(w, 'ball', { radius: 0.14, massKg: 1.7, tempK: 275, heatCapacity: 495, ...config });
}
test('有限热浴与持续供热和双热容独立解析解一致，累计能量随功率变化', () => {
  const w = bath(),
    a = ball(w),
    r = w.macro;
  const { bathK: t0, bathCapacity: C, bathPower: power } = r,
    cs = a.massKg * a.heatCapacity;
  const a0 = a.tempK,
    start = M.heatInventory(w),
    rate = r.film * 4 * Math.PI * a.radius ** 2 * (1 / cs + 1 / C);
  for (let i = 1; i <= 360; i++) {
    D.step(w);
    const t = i * M.dt;
    const avg = (start + power * t) / (C + cs),
      diff = (a0 - t0 + power / C / rate) * Math.exp(-rate * t) - power / C / rate;
    near(a.tempK, avg + (C / (C + cs)) * diff);
    near(r.bathK, avg - (cs / (C + cs)) * diff);
    near(M.heatInventory(w), start + t * power, 1e-7);
    near(a.bathHeat, cs * (a.tempK - a0), 1e-7);
  }
});
test('多球共享同一热浴，改变数组顺序不改变物理状态', () => {
  const a = bath();
  ball(a, { x: 1 });
  ball(a, { x: -1, massKg: 0.4, tempK: 390 });
  ball(a, { tempK: 245, radius: 0.075 });
  const b = structuredClone(a);
  b.bodies.reverse();
  const start = M.heatInventory(a);
  for (let i = 0; i < 200; i++) {
    M.exchangeHeat(a);
    M.exchangeHeat(b);
  }
  near(M.heatInventory(a), start + 200 * M.dt * a.macro.bathPower, 1e-7);
  near(a.macro.bathK, b.macro.bathK);
  for (const o of a.bodies) near(o.tempK, D.byId(b, o.id).tempK);
  assert.ok(a.bodies[0].bathHeat > 0 && a.bodies[1].bathHeat < 0);
});
test('关换热时功率只加到热浴。超温整步拒绝供能并暂停，未悄悄裁剪热量', () => {
  const w = bath({ film: 0 }),
    a = ball(w);
  D.step(w);
  near(a.tempK, 275);
  near(w.macro.bathK, 352 + (M.dt * 243) / 817);
  const hot = bath({ bathCapacity: 0.1, bathK: 4999, bathPower: 1e6 });
  ball(hot, { tempK: 4990 });
  const before = M.heatInventory(hot);
  D.step(hot);
  assert.ok(hot.stop && hot.solverLimited);
  assert.equal(hot.macro.bathPower, 0);
  near(M.heatInventory(hot), before, 1e-7);
  assert.match(hot.events.at(-1).text, /5000 K/);
  assert.ok(hot.macro.bathK <= 4999 && hot.bodies[0].tempK > 4990);
});
test('旧恒温边界保留，浸没比例与功率单位独立验证', () => {
  const w = bath({ fluid: 900, film: 320, bathPower: 0, bathCapacity: 0 }),
    a = ball(w, { z: 0 });
  for (let i = 0; i < 60; i++) M.exchangeHeat(w);
  near(w.macro.bathK, 352);
  assert.equal(M.heatInventory(w), null);
  near(
    a.tempK,
    352 +
      (275 - 352) *
        Math.exp((-320 * 2 * Math.PI * a.radius ** 2 * 60 * M.dt) / (a.massKg * a.heatCapacity)),
  );
  assert.equal(I.convert(1.25, 'kW', 'W'), 1250);
  assert.throws(() => I.convert(3, 'W', 'K'), /单位/);
});
test('移动粒子在单步内完全穿过小探针仍给出首次入球时刻，不重复计数', () => {
  const w = D.blank();
  const electron = D.add(w, 'e', { vx: 4.8 }),
    probe = D.add(w, 'probe', { swept: true, x: 0.215, rad: 0.01 });
  D.step(w);
  const e = w.events.find((x) => x.type === 'sense');
  near(e.fs, 0.205 / 4.8, 1e-12);
  near(e.x, 0.205);
  assert.deepEqual([e.id, e.target, e.speed], [electron.id, probe.id, 4.8]);
  assert.deepEqual(probe.inside, []);
  assert.ok(electron.x > probe.x + probe.rad);
  D.step(w);
  assert.equal(probe.hits, 1);
  electron.vx = -4.8;
  D.step(w);
  D.step(w);
  assert.equal(probe.hits, 2);
  assert.ok(w.events.at(-1).fs > 0.3);
});
test('探针三维弦交点取入点，起点已在内部和轨迹未相交均不触发', () => {
  const o = { ...P.V(0, 0, 0), rad: 1 },
    v = P.V;
  const a = v(-2, 0.6, 0.6),
    b = v(2, 0.6, 0.6);
  near(H.probeEntry(a, b, o), (2 - Math.sqrt(0.28)) / 4);
  assert.equal(H.probeEntry(v(0, 0, 0), b, o), null);
  assert.equal(H.probeEntry(v(-2, 1.01, 0), v(2, 1.01, 0), o), null);
  assert.equal(H.probeEntry(a, a, o), null);
});
test('三轴匀强磁场改变方向、保留粒子速率，电磁场叠加接受独立解析核对', () => {
  const w = D.blank();
  const e = D.add(w, 'e', { vx: 0.46, vy: -0.17, vz: 0.22 });
  Object.assign(w.rules, { magX: 22000, magY: 30000, magZ: -15000 });
  const speed = Math.hypot(e.vx, e.vy, e.vz);
  for (let i = 0; i < 600; i++) D.step(w);
  near(Math.hypot(e.vx, e.vy, e.vz), speed, 1e-10);
  assert.ok(Math.abs(e.vy + 0.17) > 0.01);
  const p = I.plan(
    '电子初速度(0.5,0.08,0) Å/fs，磁场Z 42000T，电场Y -0.02 V/Å，观察5fs，记录末位置Y',
  ).plan;
  const trial = B.complete(B.trial(p));
  assert.ok(trial.audit.analytic.some((x) => x.method.includes('匀强电磁场') && x.error < 1e-5));
});
test('外部拉伸器的力等于势能负梯度，独立施力保持两端总动量', () => {
  const w = D.blank();
  const a = D.add(w, 'c', { x: 0, y: 0, z: 1 }),
    b = D.add(w, 'o', { x: 1.56, y: 0.18, z: 0.93 });
  D.chemistry.configure(w, { domains: true });
  w.pull = { a: 1, b: 2, k: 12, length: 3.6 };
  const load = H.pull(w);
  assert.ok(H.validPull(w.pull) && load.tension < 0);
  assert.ok(!H.validPull({ ...w.pull, b: 1 }) && !H.validPull({ ...w.pull, k: Infinity }));
  for (const axis of 'xyz') {
    const orig = a[axis],
      dx = 1e-6;
    a[axis] = orig + dx;
    const hi = H.pull(w).energy;
    a[axis] = orig - dx;
    const lo = H.pull(w).energy;
    a[axis] = orig;
    near(load.force[axis], -(hi - lo) / (2 * dx), 1e-7);
  }
  const control = structuredClone(w);
  delete control.pull;
  D.step(w);
  D.step(control);
  assert.ok(a.vx < control.bodies[0].vx && b.vx > control.bodies[1].vx);
  for (const v of ['vx', 'vy', 'vz']) near(D.mass(a) * a[v] + D.mass(b) * b[v], 0, 1e-9);
  w.bodies.pop();
  assert.equal(H.pull(w), null);
});
test('化学产物以真实连通分量和成员身份确定，同样的键数能对应不同产物', () => {
  const w = D.blank();
  for (const k of ['o', 'h', 'h', 'o']) D.add(w, k);
  w.chem = {
    edges: [
      { a: 1, b: 2 },
      { a: 3, b: 4 },
    ],
  };
  assert.deepEqual(H.compounds(w), [
    { formula: 'OH', ids: [1, 2] },
    { formula: 'OH', ids: [3, 4] },
  ]);
  w.chem.edges[1] = { a: 1, b: 3 };
  assert.deepEqual(H.compounds(w), [
    { formula: 'H2O', ids: [1, 2, 3] },
    { formula: 'O', ids: [4] },
  ]);
  assert.equal(H.composition({ n: 1, h: 3 }), 'NH3');
});
