'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/particles.js');
const W = require('../src/physics.js');
const H = require('../src/hydrogen.js');
const S = require('../design/domain.js');
const L = require('../src/study.js');
const { call } = require('../design/interfaces.cjs');
const pair = () => [W.model('p', 0, 0, 1), W.model('e', 1, 0, 1)];
const near = (a, b, rel = 1e-9) => assert.ok(Math.abs(a - b) <= Math.abs(b) * rel, `${a} vs ${b}`);
test('电子和质子数据的来源、单位、实验界限与数值保持一致', () => {
  for (const kind of ['e', 'p']) {
    const record = P.catalog(kind);
    assert.deepEqual(call('world_particle', { kind }), record);
    assert.equal(new Set(record.properties.map((r) => r.code)).size, record.properties.length);
    const sources = new Set(record.sources.map((r) => r.id));
    for (const r of record.properties) {
      assert.ok(sources.has(r.source));
      if (r.relation !== '=') assert.equal(r.uncertainty, null);
      assert.ok(!r.confidence || r.relation !== '=');
      assert.ok(Object.isFrozen(r));
    }
    const get = (k) => P.value(kind, k);
    assert.equal(get('spin'), 0.5);
    near(get('massKg') * 299792458 ** 2, get('restJ'));
    near(get('chargeMass') * get('massKg'), get('chargeC'));
    near(get('compton') / (2 * Math.PI), get('reducedCompton'));
  }
  assert.equal(P.value('p', 'chargeC'), -P.value('e', 'chargeC'));
  assert.equal(P.value('e', 'massKg'), 9.1093837139e-31);
  assert.equal(P.value('p', 'massKg'), 1.67262192595e-27);
  assert.equal(P.value('p', 'chargeRadius'), 8.4075e-16);
  assert.equal(P.value('p', 'magneticRadius'), 0.851);
  assert.throws(() => P.value('e', 'chargeRadius'));
  assert.match(P.catalog('e').properties.find((r) => r.code === 'classicalRadius').note, /几何/);
  assert.equal(P.catalog('e').properties.find((r) => r.code === 'edm').relation, '<');
  assert.equal(P.catalog('p').properties.find((r) => r.code === 'lifeElectronPion').relation, '>');
  assert.throws(() => call('world_particle', { kind: '__proto__' }), RangeError);
});
test('1 Å 异号电荷吸引，同号相斥，受力反向，距离加倍后受力减为四分之一', () => {
  const a = pair();
  const probe = () => P.observe(a, 1);
  near(probe().potentialEv, -14.39964547);
  near(probe().electricForceN.x, -2.30707755e-8);
  assert.equal(probe().electricForceN.x, -P.observe(a, 0).electricForceN.x);
  const original = probe();
  a[0].k = 'e';
  a[1].x = 2;
  near(probe().electricForceN.x, -original.electricForceN.x / 4);
  near(probe().potentialEv, -original.potentialEv / 2);
  assert.equal(probe().wavelengthM, null);
  assert.equal(probe().zeemanEv, null);
  a.push(W.model('p', 4, 0, 1));
  assert.equal(probe().coupled, 2);
  near(probe().electricForceN.x, -original.electricForceN.x / 2);
});
test('绝对平面在隔离模式切断相互作用，重合时不输出虚假的有限力', () => {
  const a = pair(),
    wall = W.newPlane(0.5, 0, 1, 0, 90);
  a.push(wall);
  const probe = () => P.observe(a, 1);
  assert.equal(probe().isolated, 1);
  assert.equal(probe().forceNormN, 0);
  wall.ry = 0;
  assert.equal(probe().coupled, 1);
  wall.ry = 90;
  wall.separate = 'allow';
  assert.ok(probe().forceNormN > 0);
  a[1].x = 0;
  assert.equal(probe().overlap, true);
  assert.equal(probe().potentialEv, null);
  assert.equal(probe().totalForceN, null);
});
test('动量、动能、德布罗意波长和磁响应使用同一质量、电荷和磁矩', () => {
  const e = { k: 'e', x: 1, y: 0, z: 1, vx: 1, ms: 0.5 };
  const observe = () => call('world_observe', { objects: [e], index: 0, bzTesla: 1 });
  const d = observe();
  near(d.speedMps, 1e5);
  near(d.momentumNorm * d.wavelengthM, 6.62607015e-34);
  near(d.kineticEv, 0.02842815, 2e-6);
  near(d.magneticForceN.y, 1.602176634e-14);
  assert.ok(d.zeemanEv > 0);
  assert.equal(d.larmorMHz, 28024.9513861);
  e.ms = -0.5;
  near(d.zeemanEv - observe().zeemanEv, d.splittingEv);
  e.k = 'p';
  e.ms = 0.5;
  assert.ok(observe().zeemanEv < 0);
  assert.ok(observe().magneticForceN.y < 0);
  assert.equal(observe().larmorMHz, 42.577478461);
  e.ms = 0;
  assert.throws(observe, RangeError);
  e.ms = null;
  e.vx = 10;
  assert.throws(observe, RangeError);
  assert.throws(() => P.observe([{ ...e, vx: 3000 }], 0), RangeError);
  assert.throws(() => call('world_observe', { objects: [], index: 0, bzTesla: 0 }), RangeError);
});
test('氢原子约化质量估计保留与独立参考值的偏差', () => {
  const r = P.hydrogen();
  assert.ok(r.reducedKg < P.value('e', 'massKg'));
  near(r.bohrAngstrom, 0.52946540946);
  near(r.ionizationEv, 13.5982872643);
  near(r.deltaEv, -0.00014733541924);
});
test('制备磁场、速度、自旋随自制 H 进入工作流和学习记录，兼容旧版子结构', () => {
  const scene = H.preset('B');
  scene.a[0].parts = pair();
  Object.assign(scene.a[0].parts[1], { vx: 1.231, ms: -0.5, preparedBz: 2 });
  const data = S.capture(scene),
    r = call('world_run', { workflow: { ...S.presets[0], scene: data } });
  const episode = L.episode(r);
  assert.equal(episode.particleReference, P.version);
  assert.deepEqual(episode.runs[0].initial.atoms[0].parts, data.atoms[0].parts);
  const e = data.atoms[0].parts[1];
  e.ms = 0;
  assert.throws(() => S.snapshot(data));
  e.ms = null;
  e.preparedBz = 111;
  assert.throws(() => S.snapshot(data));
  data.atoms[0].parts = pair();
  assert.equal(S.capture(S.snapshot(data)).atoms[0].parts[0].ms, null);
});
