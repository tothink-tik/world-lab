'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js'),
  M = D.macro,
  C = require('../src/live-controls.js'),
  N = require('../src/live-notebook.js'),
  Audit = require('../src/live-audit.js'),
  { call } = require('../design/interfaces.cjs');
const close = (x, y, e = 1e-8) => assert.ok(Math.abs(x - y) < e, `${x} should equal ${y}`);
const create = (r = {}, balls = [{}]) => {
  const w = D.blank();
  M.enable(w);
  Object.assign(w.macro, r);
  for (const b of balls) D.add(w, 'ball', b);
  return w;
};
function advance(w, n = 20) {
  for (let i = 0; i < n; i++) D.step(w);
  return w.bodies[0];
}
test('SI gravity does not depend on mass, applied force does, both act in 3D', () => {
  const v = C.prepare(
    D.blank(),
    { macro: { gravity: '9.81', gx: 2 } },
    'ball,-2,0,10,0,0,0,1\n碰撞球,2,0,10,0,0,0,2',
  ).w;
  const w = C.prepare(v, { 'o:1': { fy: 4 }, 'o:2': { fy: 4 } }).w;
  advance(w);
  for (const o of w.bodies) {
    close(o.z, 5.095);
    close(o.vz, -9.81);
    close(o.vx, 2);
    close(o.vy, 4 / o.massKg);
    close(o.y, 2 / o.massKg);
    close(M.read(w.macro, o).weight.z, -9.81 * o.massKg);
  }
  assert.equal(v.bodies[0].fy, 0);
});
test('high and negative positions, upward gravity and arbitrary velocity survive export', () => {
  const w = C.prepare(
    D.blank(),
    { macro: { gravity: -5 } },
    'ball,-3000,1000,1200,10,-2,30,4\np,0,0,-888',
  ).w;
  const t = new N.Tape(N.page('远处', w));
  for (let i = 0; i < 20; i++) t.advance();
  const dump = N.packet(t);
  close(dump.frames[20].seconds, 1);
  close(dump.frames[20].bodies[0].z, 1232.5);
  close(dump.frames[20].bodies[1].z, -888);
  assert.equal(dump.frames[20].bodies[0].units, 'SI');
  const restored = new N.Tape(N.restore(JSON.parse(JSON.stringify(dump))));
  close(restored.now.bodies[0].vz, 35);
  assert.equal(restored.now.bodies[0].massKg, 4);
  assert.match(dump.summary.rows.join(' '), /机械能/);
});
test('projection, a single real tick and the audit agree in m/s²', () => {
  const w = C.macroScene(),
    plan = C.prepare(w, { macro: { gravity: 4 }, 'o:1': { massKg: 2, fx: 6, vx: 0, vz: 0 } });
  const it = C.preview(plan, 'o:1', 'z', 10);
  let result;
  do {
    result = it.next();
  } while (!result.done);
  close(result.value.samples[10], 1);
  assert.equal(w.macro.gravity, 9.81);
  assert.equal(w.bodies[0].fx, 0);
  const log = Audit.before(plan.w, 'o:1');
  D.step(plan.w);
  const a = Audit.after(log, plan.w);
  close(a.delta.x, 3);
  close(a.delta.z, -4);
  close(a.error, 0);
  close(C.measure(plan.w, 'o:1', 'kinetic'), 0.0625);
  assert.equal(C.metrics(C.resolve(plan.w, 'o:1')).z[1], 'm');
});
test('mass weighted elastic collision detects pass-through between samples', () => {
  const w = create({ gravity: 0 }, [
    { x: -1, vx: 800, radius: 0.02, rest: 1 },
    { x: 0, massKg: 3, radius: 0.02, rest: 1 },
  ]);
  advance(w, 1);
  const [a, b] = w.bodies;
  close(a.vx, -400);
  close(b.vx, 400);
  close(a.vx + 3 * b.vx, 800);
  close(M.read(w.macro, a).energy + M.read(w.macro, b).energy, 320000);
  assert.equal(w.events.filter((e) => e.type === 'hit').length, 1);
});
test('inclined plane, pass-through, absorption, and a fixed body use distinct constraints', () => {
  for (const solid of ['pass', 'stick', 'bounce']) {
    const w = create({ gravity: 0 }, [{ x: 0, z: 1, vz: -40, mu: 0, rest: 1 }]);
    D.add(w, 'plane', { z: 0, ry: 45, rest: 1, solid });
    const o = advance(w, 1);
    if (solid === 'pass') close(o.z, -1);
    if (solid === 'stick') {
      assert.equal(o.pin, true);
      close(o.vz, 0);
    }
    if (solid === 'bounce') {
      close(o.vz, 0);
      close(o.vx, 40);
    }
  }
  const w = create({ gravity: 0 }, [
    { x: -1, vx: 100, rest: 0.7 },
    { x: 1, pin: true, rest: 1 },
  ]);
  const a = advance(w, 1);
  close(a.vx, -70);
  close(w.bodies[1].x, 1);
});
test('a sphere settles, rolls without slip and converts translational energy to spin', () => {
  const w = create({}, [{ z: 1, vx: 2, rest: 0 }]);
  D.add(w, 'plane', { ry: 0, z: 0, mu: 0.8 });
  const o = advance(w, 100);
  close(o.vz, 0);
  close(o.z, o.radius);
  close(o.vx, o.wy * o.radius);
  close(o.vx, 10 / 7);
  assert.ok(M.read(w.macro, o).rotational > 0);
  assert.equal(w.events.length, 1);
  close(Math.hypot(o.mx, o.my, o.mz), 1);
});
test('quadratic drag is relative to wind and gives the exact 1D decay for zero gravity', () => {
  const w = create({ gravity: 0, air: 1.225, windX: 4 }, [{ vx: 14, massKg: 2 }]);
  const o = advance(w);
  const k = (0.5 * 1.225 * o.cd * Math.PI * o.radius ** 2) / o.massKg;
  close(o.vx, 4 + 10 / (1 + 10 * k));
  const b = advance(create({ gravity: 0, air: 1.225, windY: -2 }));
  assert.ok(b.vy < 0 && b.vy > -2);
});
test('rotational kinetic energy and spin marker use the angular velocity of a solid sphere', () => {
  const w = create({ gravity: 0 }, [{ massKg: 2, radius: 0.5, wy: Math.PI / 2 }]);
  const o = advance(w);
  close(o.mx, 1);
  close(o.mz, 0);
  close(M.inertia(o), 0.2);
  close(M.read(w.macro, o).energy, 0.025 * Math.PI ** 2);
});
test('editing a fork at the first appearance of a late ball preserves the source history', () => {
  const t = new N.Tape(N.page('start', create({ gravity: 0 })));
  for (let i = 0; i < 5; i++) t.advance();
  t.change('add', (w) => D.add(w, 'ball', { x: 3, vx: 1 }));
  t.page.selected = 2;
  for (let i = 0; i < 20; i++) t.advance();
  const p = N.initialPage(t, 'copy');
  N.validate(p);
  assert.equal(p.frame, 5);
  assert.equal(p.end, 5);
  assert.equal(p.running, false);
  const alt = new N.Tape(p);
  alt.change('change initial', (w) => Object.assign(w, C.prepare(w, { 'o:2': { vx: 2 } }).w));
  for (let i = 0; i < 20; i++) alt.advance();
  close(alt.now.bodies[1].x, 5);
  close(t.now.bodies[1].x, 4);
  assert.equal(t.page.end, 25);
});
test('malformed mass, fields and invalid snapshots are rejected without mutating the original', () => {
  const w = create(),
    orig = structuredClone(w);
  for (const patch of [
    { massKg: 0 },
    { massKg: 'NaN' },
    { massKg: -1 },
    { radius: 0 },
    { rest: 1.1 },
    { pin: true, vx: 2 },
    { mu: -1 },
    { wx: Infinity },
  ]) {
    assert.throws(() => C.prepare(w, { 'o:1': patch }));
  }
  assert.throws(() => C.prepare(w, { macro: { air: -1 } }));
  assert.deepEqual(w, orig);
  for (const tweak of [
    (v) => (v.macro.air = NaN),
    (v) => (v.bodies[0].massKg = 0),
    (v) => delete v.macro,
    (v) => (v.bodies[0].mx = 3),
  ]) {
    const v = N.snapshot(w);
    tweak(v);
    assert.throws(() => N.validate(N.page('invalid', v)));
  }
});
test('legacy collision balls keep the original scaled mass, time and gravity', () => {
  const w = D.blank();
  w.rules.gravity = 0.02;
  const o = D.add(w, 'ball', { z: 1, vz: 0.1 });
  const t = new N.Tape(N.page('legacy', w));
  for (let i = 0; i < 50; i++) t.advance();
  close(t.now.bodies[0].z, 1.25);
  assert.equal(D.mass(o), 240);
  assert.equal(M.enable(w), false);
  assert.ok(!N.restore(N.packet(t)).edits[0].state.macro);
});
test('one scene keeps SI impulses separate from atomic velocities and error units', () => {
  const w = create({ gravity: 0 }, [{ z: 0, x: -0.5, vx: 1 }]);
  D.add(w, 'p', { x: 0, z: 0 });
  const forecast = N.predict(w, 20);
  advance(w);
  close(w.bodies[1].vx, 0);
  close(w.bodies[0].x, 0.5);
  w.bodies[0].y = 1;
  w.bodies[1].y = 2;
  const cmp = N.compare(w, forecast);
  close(cmp.mae, 1);
  close(cmp.microMae, 2);
});
test('local API and MCP use the same SI solver and typed inputs', () => {
  const input = {
    steps: 20,
    balls: [{ x: 0, y: 0, z: 10, fx: 4, massKg: 2 }],
    environment: { gravity: 9.81 },
    planes: [{ z: 0, ry: 0 }],
  };
  const r = call('world_macro', input);
  assert.equal(r.frames.length, 21);
  close(r.dt, 0.05);
  const last = r.frames.at(-1);
  close(last.seconds, 1);
  close(last.balls[0].position.x, 1);
  close(last.balls[0].position.z, 5.095);
  assert.throws(() => call('world_macro', { ...input, environment: { air: -1 } }));
  assert.throws(() => call('world_macro', { ...input, balls: [{ x: 0, y: 0, z: 1, massKg: 0 }] }));
});
test('a horizontal force does not cancel vertical rebound and contact time is sub-frame', () => {
  const w = create({ gravity: 0 }, [{ z: 0.266, vz: -1, fx: 500, mu: 0, rest: 1 }]);
  D.add(w, 'plane', { ry: 0, z: 0, rest: 1 });
  const t = new N.Tape(N.page('bounce', w));
  t.advance();
  close(t.now.bodies[0].vz, 1);
  close(t.now.events[0].seconds, 0.016);
  assert.match(N.summarize(t).rows.join(' '), /最近接触发生在 0.016 s/);
});
test('legacy scaled mass is editable without reinterpreting it as SI', () => {
  const w = D.blank();
  D.add(w, 'ball');
  const key = 'o:1';
  assert.equal(C.resolve(w, key).data.massScale, 240);
  const plan = C.prepare(w, { [key]: { massScale: 10 } });
  assert.equal(D.mass(plan.w.bodies[0]), 10);
  assert.equal(D.mass(w.bodies[0]), 240);
  assert.equal(plan.w.macro, undefined);
  assert.throws(() => C.prepare(w, { [key]: { massScale: -4 } }));
  N.validate(N.page('copy', plan.w));
});
test('gravity controls accept zero and a reversed field, fixed bodies stay in place', () => {
  const w = create({ gravity: 0 }, [{ pin: true, z: 100, fx: 10 }, { z: 1 }]);
  advance(w);
  close(w.bodies[0].z, 100);
  close(w.bodies[0].x, 0);
  close(w.bodies[1].z, 1);
  const changed = C.prepare(w, { macro: { gravity: -4 } }).w;
  advance(changed);
  close(changed.bodies[1].z, 3);
  close(changed.bodies[0].z, 100);
});
test('published starting files agree with both editable scene builders and the two balls land together', () => {
  for (const [id, make] of [
    ['mass', C.massScene],
    ['throw', C.macroScene],
  ]) {
    const fixture = require('../examples/World-Lab-v0.12-' + id + '.json');
    const start = N.restore(fixture).edits[0].state;
    assert.deepEqual(start, make());
    if (id === 'mass') {
      const [a, b] = start.bodies;
      advance(start, 10);
      close(a.z, 0.57375);
      close(b.z, a.z);
      close(a.vx, 2);
      close(b.vx, 1);
      advance(start, 2);
      const hits = start.events.filter((e) => e.type === 'hit');
      assert.equal(hits.length, 2);
      close(hits[0].seconds, hits[1].seconds);
      close(hits[0].seconds, Math.sqrt((2 * (1.8 - 0.25)) / 9.81), 1e-5);
    }
  }
});
