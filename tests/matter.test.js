'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const D = require('../src/live-dynamics'),
  N = require('../src/live-notebook'),
  C = require('../src/live-controls'),
  M = D.matter;
const near = (x, y, eps = 1e-10) => assert.ok(Math.abs(x - y) < eps, x + ' ≠ ' + y);
function evolve(w, n) {
  for (let i = 0; i < n; i++) D.step(w);
  return w;
}
function total(w) {
  const v = [0, 0, 0, 0];
  for (const b of w.bodies) {
    if (!D.mobile(b)) continue;
    for (const [i, k] of ['vx', 'vy', 'vz'].entries()) {
      v[i] += D.mass(b) * b[k];
      v[3] += (D.mass(b) * b[k] ** 2) / 2;
    }
  }
  return v;
}
test('三维磁场的回旋方向、频率、平行速度与无功性质', () => {
  for (const k of ['e', 'p', 'neutron', 'ion']) {
    const w = D.blank();
    w.rules.magZ = 45000;
    const b = D.add(w, k, { vx: 0.65, vz: 0.02 }),
      t = 100 * D.DT,
      theta = (D.charge(b) * 0.45 * t) / D.mass(b);
    evolve(w, 100);
    near(b.vx, 0.65 * Math.cos(theta), 2e-7);
    near(b.vy, -0.65 * Math.sin(theta), 2e-7);
    near(b.vz, 0.02);
    near(Math.hypot(b.vx, b.vy), 0.65);
    w.rules.magX = 23000;
    w.rules.magY = -87500;
    const dot = () => w.rules.magX * b.vx + w.rules.magY * b.vy + w.rules.magZ * b.vz,
      s = dot();
    evolve(w, 120);
    near(dot(), s, 1e-8);
  }
});
test('中子与质子散射守恒，隔离平面可切断作用', () => {
  for (const blocked of [false, true]) {
    const w = D.blank();
    D.add(w, 'neutron', { x: -0.45, vx: 0.3 });
    D.add(w, 'p', { x: 0.45, vx: -0.3 });
    if (blocked) D.add(w, 'plane', { x: 0, ry: 90, solid: 'pass', separate: 'block' });
    const before = total(w);
    evolve(w, 12);
    assert.equal(
      w.events.some((e) => e.type === 'scatter'),
      !blocked,
    );
    total(w).forEach((v, i) => near(v, before[i]));
  }
});
test('He+ 俘获更新占据、净电荷、轨迹与惯性质量，重放可复算', () => {
  const w = D.blank();
  const a = D.add(w, 'ion');
  D.add(w, 'e', { x: 0.4, vy: 0.25 });
  const before = total(w),
    counts = M.ledger(w),
    sum = w.bodies.reduce((s, b) => s + D.mass(b), 0);
  const tape = new N.Tape(N.validate(N.page('He+', w)));
  for (let i = 0; i < 12; i++) tape.advance();
  const o = tape.now.bodies[0];
  assert.equal(o.id, a.id);
  assert.equal(D.charge(o), 0);
  near(D.mass(o), sum);
  assert.equal(tape.now.events[0].shells.orbitals, '1s2');
  for (const key of ['electrons', 'protons', 'neutrons', 'charge'])
    assert.equal(M.ledger(tape.now)[key], counts[key]);
  total(tape.now)
    .slice(0, 3)
    .forEach((v, i) => near(v, before[i]));
  assert.equal(tape.states[3].bodies[0].electrons, 1);
  assert.deepEqual(new N.Tape(N.validate(JSON.parse(JSON.stringify(tape.page)))).now, tape.now);
});
test('氧离子中和后按同位素原子参与化学；保持自由的电子不被俘获', () => {
  for (const free of [true, false]) {
    const w = D.blank();
    D.add(w, 'ion', { protons: 8, neutrons: 8, electrons: 7 });
    D.add(w, 'e', { x: 0.4, vy: 0.25 });
    if (free) D.assign(w, '2', 'free');
    evolve(w, 10);
    assert.equal(w.bodies[0].k, free ? 'ion' : 'o');
    if (!free) {
      assert.equal(w.bodies[0].nuclide, 16);
      D.add(w, 'h', { x: 1.1 });
      evolve(w, 30);
      assert.ok(w.chem.edges.length);
    }
  }
});
test('非法粒子组成与非有限场值不能进入存档', () => {
  const w = D.blank();
  D.add(w, 'ion');
  assert.throws(() => C.prepare(w, { 'o:1': { electrons: 5 } }));
  assert.throws(() => D.add(w, 'ion', { neutrons: 1.5 }));
  w.rules.magY = Infinity;
  assert.throws(() => N.validate(N.page('bad', w)));
});
test('电子域方向由配位与键级推导；模型不读水分子目标角', () => {
  const b = (k, x, y) => ({ k, x, y, z: 0, vx: 0, vy: 0, vz: 0 }),
    a = b('h', 1, 0),
    o = b('o', 0, 0),
    c = b('c', 0, 0),
    h = b('h', 0, 1);
  const law = { ...D.chemistry.defaults, domains: true, waterAngle: 55 };
  near(D.chemistry.angle(a, o, h, law).target, (Math.acos(-1 / 3) * 180) / Math.PI);
  assert.equal(D.chemistry.angle(b('o', 1, 0), c, b('o', -1, 0), law).target, 180);
});
