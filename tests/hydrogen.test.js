'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const H = require('../src/hydrogen.js');
const W = require('../src/weights.js');
const { evaluate } = require('../scripts/evaluate.js');
const { train } = require('../scripts/train.js');

test('A, B and C differ by only the intended input and produce reproducible outcomes', () => {
  const a = H.preset('A'),
    b = H.preset('B'),
    c = H.preset('C');
  assert.deepEqual({ ...a.a[2], separate: 'allow' }, b.a[2]);
  assert.deepEqual(a.a.slice(0, 2), b.a.slice(0, 2));
  assert.deepEqual({ ...c.a[0], vx: b.a[0].vx }, b.a[0]);
  assert.deepEqual(c.a.slice(1), b.a.slice(1));
  for (const [scene, result] of [
    [a, 'barrier'],
    [b, 'bound'],
    [c, 'scattered'],
  ]) {
    const frozen = structuredClone(scene);
    const predicted = H.predict(scene, W);
    const actual = H.simulate(scene);
    assert.deepEqual(frozen, scene);
    assert.equal(actual.result, result);
    assert.equal(predicted.result, result);
    assert.equal(actual.points.length, 401);
    assert.ok(H.compare(predicted, actual).mae < 0.02);
  }
});
test('both nuclei reflect and remain on their own side of the barrier', () => {
  const s = H.preset('A'),
    r = H.simulate(s),
    x = s.a[2].x;
  assert.equal(r.points.at(-1).hits, 2);
  assert.ok(r.points.every((f) => f.p.x <= x + 1e-8 && f.q.x >= x - 1e-8));
  s.a[2].x = 3;
  assert.equal(H.simulate(s).isolated, false);
});
test('turning off the bath prevents capture and limits energy drift', () => {
  const s = H.preset();
  s.rules.damping = 0;
  const run = H.simulate(s);
  assert.equal(run.result, 'scattered');
  assert.ok(
    run.points.every((f) => f.heat === 0 && Math.abs(f.energy - run.points[0].energy) < 0.001),
  );
});
test('binding requires sustained separation and energy conditions', () => {
  const run = H.simulate(H.preset());
  assert.ok(run.points.at(-1).heat > 0);
  assert.ok(run.points.slice(-81).every((f) => f.r < 1.9 && f.energy < -0.01));
});
test('invalid starting positions are rejected without NaNs', () => {
  const s = H.preset();
  s.a[0].x = s.a[1].x;
  assert.throws(() => H.predict(s, W), RangeError);
  s.a[1].y = NaN;
  assert.throws(() => H.simulate(s), RangeError);
});
test('fitted predictions use the supplied coefficients independently of the simulator', () => {
  const s = H.preset();
  const withoutForce = { ...W, coefficients: W.coefficients.map(() => 0) };
  assert.notEqual(H.predict(s, withoutForce).points.at(-1).r, H.predict(s, W).points.at(-1).r);
  assert.equal(H.simulate(s).result, 'bound');
});
test('training reproduces bundled coefficients to numerical precision', () => {
  const fresh = train();
  assert.equal(fresh.examples, W.examples);
  assert.ok(fresh.coefficients.every((v, i) => Math.abs(v - W.coefficients[i]) < 1e-6));
});
test('held-out moving pairs beat uniform velocity extrapolation', () => {
  const r = evaluate();
  assert.equal(r.count, 48);
  assert.ok(r.positionMAE < 0.02 && r.positionMAE < r.linearMAE);
  assert.ok(r.correct >= 44);
});
