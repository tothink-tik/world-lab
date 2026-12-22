'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js');
const N = require('../src/live-notebook.js');
const P = require('../src/physics.js');
const A = D.scale;
const run = (w, n) => {
  for (let i = 0; i < n; i++) D.step(w);
  return w;
};
const state = (w, uid) => A.find(w, uid).state;
const row = (w, uid, other) => D.connections(w, uid).find((r) => r.peer.uid === other);
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} versus ${b}`);
const momentum = (w) =>
  A.list(w).reduce((total, p) => P.offset(total, D.vel(p.state), D.mass(p.state)), P.V(0, 0, 0));
test('a free electron responds to both protons even when assigned to only one', () => {
  const w = D.blank();
  D.add(w, 'p', { x: -1, pin: true });
  D.add(w, 'e');
  D.add(w, 'p', { x: 1, pin: true });
  D.assign(w, '2', '1');
  const right = row(w, '2', '3');
  assert.ok(!right.bond && !right.designated && right.force > 0);
  near(right.force, row(w, '2', '1').force);
  near(right.force, row(w, '3', '2').force);
  const v = structuredClone(w);
  D.remove(v, 3);
  run(w, 6);
  run(v, 6);
  near(state(w, '2').vx, 0);
  assert.ok(state(v, '2').vx < 0);
  run(w, 194);
  near(state(w, '2').x, 0);
  near(state(w, '2').vx, 0);
});
test('the second proton of H2 changes the electron path with no duplicate force on the molecular centre', () => {
  const w = run(D.seed(0.02), 262),
    control = structuredClone(w);
  const a = row(w, '2', '1'),
    b = row(w, '2', '3');
  assert.ok(a.bond && !b.bond && b.cross);
  assert.ok(b.force > 0);
  near(b.force, (2.8 * w.rules.cross * b.r) / Math.pow(b.r * b.r + 0.38 * 0.38, 1.5));
  control.rules.cross = 0;
  near(row(control, '2', '3').force, 0);
  near(row(control, '2', '1').force, a.force);
  run(w, 100);
  run(control, 100);
  assert.ok(P.norm(P.diff(state(w, '2'), state(control, '2'))) > 0.1);
  assert.equal(A.find(w, '2').partner, '1');
  near(P.norm(P.diff(w.bodies[0], control.bodies[0])), 0);
  near(w.bodies[0].bond, control.bodies[0].bond);
});
test('an external free proton exchanges momentum with an atom and a molecule', () => {
  for (const kind of ['h', 'm']) {
    const w = D.blank();
    D.add(w, kind, { vx: 0.01, vy: -0.03 });
    D.add(w, 'p', { x: 1.05, y: 0.45, z: 1.55 });
    const before = momentum(w);
    const control = structuredClone(w);
    control.rules.cross = 0;
    const uid = 'H1.1e';
    assert.ok(row(w, uid, '2').force > 0);
    run(w, 5);
    run(control, 5);
    assert.ok(P.norm(P.diff(state(w, uid), state(control, uid))) > 1e-6);
    assert.ok(P.norm(D.vel(state(w, '2'))) > 1e-6);
    near(P.norm(P.diff(momentum(w), before)), 0);
  }
});
test('the isolation plane stops the cross term in both the solver and inspector', () => {
  const w = D.blank();
  D.add(w, 'h', { x: -1 });
  D.add(w, 'p', { x: 1 });
  D.add(w, 'plane', { x: 0, ry: 90, separate: 'block', solid: 'pass' });
  const control = structuredClone(w);
  control.rules.cross = 0;
  const r = row(w, 'H1.1e', '2');
  assert.equal(r.force, 0);
  assert.ok(r.blocked);
  run(w, 3);
  run(control, 3);
  near(P.norm(P.diff(state(w, 'H1.1e'), state(control, 'H1.1e'))), 0);
  near(P.norm(D.vel(state(w, '2'))), 0);
  w.bodies[2].separate = 'allow';
  D.step(w);
  assert.ok(row(w, 'H1.1e', '2').force > 0);
  assert.ok(P.norm(D.vel(state(w, '2'))) > 0);
});
test('release outside the internal cutoff preserves all four identities and permits a new partner', () => {
  const w = D.seed(0.02);
  D.editParticle(w, '2', { owner: '甲' });
  w.rules.cross = 1;
  let escaped = false;
  for (let i = 0; i < 400; i++) {
    D.step(w);
    if (w.events.some((e) => e.reason === 'escape' && e.frame === w.frame)) {
      escaped = true;
      assert.equal(w.events.at(-1).type, 'break');
      break;
    }
  }
  assert.ok(escaped);
  assert.equal(A.find(w, '2').partner, null);
  assert.equal(state(w, '2').owner, '甲');
  assert.deepEqual(
    A.list(w)
      .map((p) => p.uid)
      .sort(),
    ['1', '2', '3', '4'],
  );
  assert.ok(D.validParticles(w));
});
test('a stable particle can be retargeted after cross forces act and the exported experiment replays', () => {
  const tape = new N.Tape(N.page('跨组', D.seed(0.02)));
  tape.page.particle = '2';
  for (let i = 0; i < 605; i++) tape.advance();
  const original = structuredClone(tape.now);
  assert.equal(A.find(tape.now, '2').partner, '1');
  tape.change('切换目标', (w) => D.assign(w, '2', '3'));
  assert.equal(A.find(tape.now, '2').partner, null);
  assert.equal(A.find(original, '2').partner, '1');
  for (let i = 0; i < 5; i++) tape.advance();
  assert.equal(A.find(tape.now, '2').partner, '3');
  const packet = JSON.parse(JSON.stringify(N.packet(tape)));
  assert.equal(packet.frames.at(-1).cross, tape.now.rules.cross);
  const copy = new N.Tape(N.restore(packet));
  assert.equal(A.find(copy.now, '2').partner, '3');
  near(P.norm(P.diff(state(tape.now, '2'), state(copy.now, '2'))), 0);
  assert.match(N.summarize(tape).rows.join(''), /吸引项/);
});
test('legacy scenes replay their original uncoupled states and invalid scales are rejected', () => {
  const page = N.page('旧场景', D.seed(0.02));
  delete page.edits[0].state.rules.cross;
  const loaded = N.restore({ version: N.version, page });
  assert.equal(loaded.edits[0].state.rules.cross, undefined);
  const past = run(loaded.edits[0].state, 262);
  assert.equal(row(past, '2', '3').force, 0);
  for (const bad of [1.2, -0.2, '0.1', NaN]) {
    const invalid = structuredClone(loaded);
    invalid.edits[0].state.rules.cross = bad;
    assert.throws(() => N.validate(invalid));
  }
});
