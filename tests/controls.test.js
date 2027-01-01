'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js'),
  N = require('../src/live-notebook.js'),
  P = require('../src/physics.js');
const C = require('../src/live-controls.js'),
  A = D.scale;
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);
const result = (iter) => {
  let step;
  do {
    step = iter.next();
  } while (!step.done);
  return step.value;
};
test('all 21 types support numeric position input, particles keep their own stable keys', () => {
  const w = D.blank(),
    updates = {};
  D.macro.enable(w);
  for (const [i, k] of Object.keys(D.labels).entries()) {
    const o = D.add(w, k),
      key = C.keyOf(o);
    assert.deepEqual(Object.keys(C.resolve(w, key).schema).slice(0, 3), ['x', 'y', 'z']);
    updates[key] = { x: String(i + 0.5), y: '-1.5', z: '2.5e-1' };
  }
  assert.equal(Object.keys(updates).length, 21);
  for (const k of ['c', 'n', 'o', 'neutron', 'ion']) assert.ok(w.bodies.some((o) => o.k === k));
  const before = structuredClone(w);
  const plan = C.prepare(w, updates);
  plan.w.bodies.forEach((o, i) => assert.deepEqual(P.xyz(o), P.V(i + 0.5, -1.5, 0.25)));
  assert.deepEqual(w, before);
});
test('batch import rejects malformed rows and invalid values without partial edits', () => {
  const w = D.seed(),
    before = structuredClone(w);
  const data = '类型\tX\tY\tZ\r\n质子\t-1\t0\t0\r\ne,1,0,0,-9,0,0';
  assert.throws(() => C.prepare(w, { world: { electric: 0 } }, data), /第 3 行/);
  assert.equal(C.prepare(w, {}, data.replace('-9', '-2')).added.length, 2);
  assert.throws(() => C.prepare(w, { 'p:1': { x: 1 }, 'p:2': { vx: '' } }), /速度/);
  assert.throws(() => C.prepare(w, { 'p:1': { partner: '2' }, 'p:3': { partner: '2' } }), /配对/);
  assert.throws(() => C.prepare(w, { 'p:404': { z: 1 } }), /目标/);
  assert.throws(() => C.prepare(w, {}, 'e,0,0,0\n'.repeat(46)), /48/);
  assert.deepEqual(w, before);
});
test('preview and actual integration share the solver and keep particle tracks through capture', () => {
  const w = D.blank();
  const plan = C.prepare(w, {}, 'p,0,0,1.25\ne,0.6,0,1.25');
  const before = structuredClone(plan.w),
    trial = result(C.preview(plan, 'p:2', 'gap', 20));
  assert.deepEqual(plan.w, before);
  assert.equal(w.bodies.length, 0);
  assert.equal(trial.paths.length, 2);
  const direct = N.snapshot(plan.w);
  for (const v of trial.samples) {
    near(v, C.measure(direct, 'p:2', 'gap', '1'));
    D.step(direct);
  }
  assert.equal(direct.bodies.length, 1);
  assert.equal(direct.bodies[0].k, 'h');
  assert.equal(trial.paths[0].points.length, 21);
});
test('plane, source, gas, and world settings apply in one edit', () => {
  const w = D.blank();
  for (const k of ['plane', 'beam', 'cell', 'm']) D.add(w, k);
  const plan = C.prepare(w, {
    'o:1': { solid: 'pass', light: 'absorb', separate: 'allow', rest: '.25' },
    'o:2': { energy: '12.3', on: false },
    'o:3': { volume: 2, amount: 12, target: 0.75, water: 1, feed: '4' },
    world: { gravity: 0.023, cross: 0.08 },
  });
  const [wall, beam, cell] = plan.w.bodies;
  assert.equal(wall.light, 'absorb');
  assert.equal(wall.rest, 0.25);
  assert.equal(beam.on, false);
  assert.equal(cell.feed, 4);
  assert.equal(cell.volume, 2);
  assert.equal(plan.w.rules.gravity, 0.023);
  near(C.measure(plan.w, 'o:3', 'pressure'), D.gas(cell).pressure);
  near(D.gas(cell).gas + D.gas(cell).liquid, 12);
  assert.equal(w.bodies[2].feed, null);
});
test('changing mate and ownership on a molecule is atomic and persists across export', () => {
  const w = C.defaultScene(false);
  for (let i = 0; i < 259; i++) D.step(w);
  assert.equal(w.bodies[0].k, 'm');
  assert.equal(A.find(w, '2').partner, '1');
  const plan = C.prepare(w, { 'p:2': { owner: '蓝组', partner: '3', y: 0.2 } });
  assert.equal(plan.split, true);
  assert.equal(D.targetOf(plan.w, '3'), '2');
  assert.equal(A.find(plan.w, '2').state.owner, '蓝组');
  assert.equal(A.find(w, '2').partner, '1');
  const tape = new N.Tape(N.page('A', C.defaultScene(false)));
  for (let i = 0; i < 259; i++) tape.advance();
  tape.change('测试写入', (state) => Object.assign(state, plan.w));
  tape.advance();
  const packet = N.packet(tape);
  const restored = new N.Tape(N.restore(JSON.parse(JSON.stringify(packet))));
  assert.deepEqual(restored.now.bodies, tape.now.bodies);
  assert.equal(D.targetOf(restored.now, '2'), '3');
  assert.equal(restored.now.events.find((e) => e.type === 'controls').changes.length, 3);
});
test('isolated pair orbits for over 24 cycles with bounded radius error, no precomputed path', () => {
  const w = D.blank(),
    key = C.keyOf(D.add(w, 'h'));
  const orbit = { ...C.orbitDraft(w, key), plane: 'XZ' };
  const run = C.prepare(w, {}, '', orbit).w;
  let angle = 0,
    prev = A.sites(run.bodies[0])[0].r;
  for (let i = 0; i < 1000; i++) {
    D.step(run);
    const r = A.sites(run.bodies[0])[0].r;
    near(P.norm(r), 0.529, 0.00013);
    near(r.y, 0);
    angle += Math.atan2(prev.x * r.z - prev.z * r.x, P.inner(prev, r));
    prev = r;
  }
  assert.ok(angle > 48 * Math.PI && angle < 50 * Math.PI);
  const radial = C.prepare(w, {}, '', { ...orbit, factor: 0 });
  const distances = result(C.preview(radial, 'p:H1.1e', 'gap', 50)).samples;
  assert.ok(Math.min(...distances) < 0.1);
});
test('free pair plane, relative speed and direction respect strength, mass centre and momentum', () => {
  const w = D.blank();
  D.add(w, 'p', { vx: 0.25, z: 0.5 });
  D.add(w, 'e', { x: 0.3, vy: 0.12 });
  const mean = (w, k) => w.bodies.reduce((s, o) => s + o[k] * D.mass(o), 0);
  const draft = C.orbitDraft(w, 'p:2');
  for (const [plane, k] of [
    ['XZ', 'y'],
    ['XY', 'z'],
    ['YZ', 'x'],
  ]) {
    const run = (reverse) =>
      C.prepare(w, { world: { electric: 0.6 } }, '', { ...draft, radius: 1.2, plane, reverse });
    const a = run(false),
      b = run(true);
    const [p, e] = a.w.bodies;
    const trial = result(C.preview(a, 'p:1', 'relx', 5));
    near(trial.samples[0], e.x - p.x);
    near(C.measure(a.w, 'p:2', 'relx'), e.x - p.x);
    for (const name of [...C.axes, ...C.speeds]) near(mean(a.w, name), mean(w, name));
    near(e[k], p[k]);
    near(e['v' + k], p['v' + k]);
    const delta = P.diff(e, p),
      dv = P.diff(D.vel(e), D.vel(p));
    near(P.norm(delta), 1.2);
    near(P.inner(delta, dv), 0);
    near(P.norm(dv), A.circularSpeed(1.2, 0.6));
    near(P.norm(P.offset(dv, P.diff(D.vel(b.w.bodies[1]), D.vel(b.w.bodies[0])))), 0);
  }
  assert.throws(() => C.prepare(w, { 'p:1': { vx: 1 } }, '', draft), /分两次/);
  assert.throws(() => C.prepare(w, { 'p:1': { pin: true } }, '', draft), /固定/);
  assert.throws(() => C.prepare(w, { world: { electric: 0 } }, '', draft), /电荷作用/);
  assert.throws(() => C.prepare(w, {}, '', { ...draft, radius: '' }), /半径/);
});
test('one H2 constituent can receive a new orbit while the other keeps its own state', () => {
  const w = D.blank(),
    m = D.add(w, 'm');
  const before = structuredClone(w);
  const single = { ...C.orbitDraft(w, 'p:H1.1e'), plane: 'XZ' };
  const plan = C.prepare(w, {}, '', { ...single, radius: 0.8 });
  assert.equal(plan.orbits.length, 1);
  near(C.measure(plan.w, 'o:1', 'relz'), 0.8);
  assert.throws(() => C.prepare(w, {}, '', { ...single, radius: 3 }), /上限/);
  near(A.components(plan.w.bodies[0])[0].distance, 0.8);
  assert.deepEqual(plan.w.bodies[0].sites[1], m.sites[1]);
  assert.deepEqual(w, before);
  assert.equal(C.orbitDraft(w, C.keyOf(m)).pairs.length, 2);
});
test('v0.10 planar scene forms H and H2 with continuing perturbations from the other proton', () => {
  const w = C.defaultScene(false);
  for (let i = 0; i < 259; i++) D.step(w);
  assert.deepEqual(
    w.events.map((e) => [e.frame, e.type]),
    [
      [5, 'h'],
      [5, 'h'],
      [259, 'm'],
    ],
  );
  const other = N.snapshot(w);
  other.rules.cross = 0;
  for (let i = 0; i < 100; i++) {
    D.step(w);
    D.step(other);
  }
  near(P.norm(P.diff(A.find(w, '2').state, A.find(other, '2').state)), 0.13054, 0.00001);
  near(P.norm(P.diff(w.bodies[0], other.bodies[0])), 0);
});
