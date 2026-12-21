'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { FPS, model, newBall, newPlane, signed, simulate, traceRay } = require('../src/physics.js');

const slope = () => newPlane(0, 0, 0.64, 0, 11);
const wall = () => newPlane(1.8, 0, 1.55, 0, 90);

test('the startup experiment is repeatable and does not mutate the scene', () => {
  const ball = Object.freeze(newBall());
  const plane = Object.freeze(slope());
  const first = simulate(ball, [plane]);
  assert.equal(first.points.length, 3 * FPS + 1);
  assert.equal(first.contacts.length, 4);
  assert.ok(Math.abs(first.contacts[0].t / FPS - 0.655) <= 1 / FPS);
  assert.deepEqual(simulate(ball, [plane]), first);
  for (const { p } of first.points) {
    assert.ok(signed(plane, p) >= ball.radius - 1e-8);
  }
});

test('a second plane changes the trajectory only when active', () => {
  const ball = newBall(),
    ramp = slope(),
    side = wall();
  const base = simulate(ball, [ramp]);
  const two = simulate(ball, [ramp, side]);
  assert.equal(two.contacts.length, 5);
  assert.ok(two.contacts.some((hit) => hit.o === side));
  assert.deepEqual(simulate(ball, [ramp, { ...side, solid: 'pass' }]), base);
});

test('a sticky plane stops motion at exactly one radius from the wall', () => {
  const ball = newBall(),
    side = { ...wall(), solid: 'stick' };
  const run = simulate(ball, [slope(), side]);
  const last = run.points.at(-1);
  assert.equal(run.stuck, true);
  assert.equal(last.num, 3);
  assert.deepEqual(last.v, { x: 0, y: 0, z: 0 });
  assert.ok(Math.abs(last.p.x - (side.x - ball.radius)) < 1e-9);
});

test('moving the anchor along an infinite plane cannot change the path', () => {
  const ball = newBall();
  const run = simulate(ball, [newPlane(0, 0, 0)]);
  assert.ok(run.contacts.length > 0);
  assert.deepEqual(simulate(ball, [newPlane(500, 200, 0)]).points, run.points);
});

test('a plane reacts on its underside and flags an overlapping starting position', () => {
  const plane = newPlane(0, 0, 1);
  const b = { ...newBall(0, 0, 0), vx: 0, vz: 5 };
  const run = simulate(b, [plane]);
  assert.ok(run.contacts.length > 0);
  assert.ok(run.points.every((f) => f.p.z <= plane.z - b.radius + 1e-8));
  const conflict = simulate(newBall(0, 0, 1.1), [plane]);
  assert.equal(conflict.inside, plane);
  assert.equal(conflict.points.length, 1);
});

test('tangential friction and normal restitution have independent controls', () => {
  const b = newBall();
  const floor = newPlane(0, 0, 0);
  function afterImpact(rest, mu) {
    const t = simulate(b, [{ ...floor, rest, mu }]);
    return t.points[t.contacts[0].t].v;
  }
  const free = afterImpact(1, 0),
    rough = afterImpact(1, 1),
    soft = afterImpact(0, 0);
  assert.equal(free.x, b.vx);
  assert.ok(rough.x < free.x);
  assert.equal(rough.z, free.z);
  assert.ok(soft.z < free.z);
});

test('light may reflect, transmit to the screen, or end at the absorber', () => {
  const source = model('light', -3.3, 0);
  const screen = model('screen', 3.25, 0);
  const plane = wall();
  const mirror = traceRay(source, [plane, screen]);
  assert.equal(mirror.refl, 1);
  assert.equal(mirror.segments.length, 2);
  assert.ok(mirror.segments[1].end.x < plane.x);
  assert.equal(traceRay(source, [{ ...plane, light: 'transmit' }, screen]).hit, screen);
  const absorber = { ...plane, light: 'absorb' };
  assert.equal(traceRay(source, [absorber, screen]).hit, absorber);
});

test('the aperture only passes an aligned beam', () => {
  const src = model('light', -3.3, 0),
    gate = model('gate', 0, 0),
    end = model('screen', 3.25, 0);
  assert.equal(traceRay(src, [gate, end]).hit, end);
  gate.z += 0.6;
  assert.equal(traceRay(src, [gate, end]).hit, gate);
});
