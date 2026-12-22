'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js'),
  N = require('../src/live-notebook.js'),
  P = require('../src/physics.js');
const C = require('../src/live-controls.js'),
  R = require('../src/live-audit.js'),
  M = require('../src/live-models.js');
const B = require('../src/casebook.js'),
  K = require('../src/mechanics.js'),
  A = D.scale;
const { call } = require('../design/interfaces.cjs');
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);
function tick(w, count = 1) {
  for (let j = 0; j < count; j++) D.step(w);
  return w;
}
test('CODATA values remain separate from the scaled live masses and coupling', () => {
  near(K.reference.ratio, 1836.1526734, 1e-6);
  near(K.reference.coupling, 14.39964547, 1e-7);
  near(K.constants.mass.p + K.constants.mass.e, D.mass({ k: 'h' }));
  const r = 0.6,
    eps = 1e-6;
  const slope = (K.potential(r + eps, 1) - K.potential(r - eps, 1)) / (2 * eps);
  near(slope, K.chargeFactor(1, r * r) * r, 1e-8);
});
test('Rodrigues preserves length, orientation, right-handedness and inclination', () => {
  for (const a of [0, 28, 67, 90, 180]) {
    const { axis, normal, tangent } = K.orientation(a, -47, 113);
    near(P.inner(axis, tangent), 0);
    near(P.norm(normal), 1);
    near(P.norm(P.diff(P.cross(axis, tangent), normal)), 0);
    near(K.rotation(axis, tangent).inclination, a);
    const v = P.V(1, -3, 0.5);
    near(P.norm(P.diff(v, K.rotate(K.rotate(v, normal, 0.83), normal, -0.83))), 0);
  }
  assert.equal(K.rotation(P.V(1, 0, 0), P.V(-1, 0, 0)).axis, null);
});
test('a tilted orbit spans XYZ but stays in a single plane without torque', () => {
  const w = D.blank();
  D.add(w, 'h');
  const draft = { ...C.orbitDraft(w, 'o:1'), inclination: 46, node: 37, phase: 27 };
  const start = C.prepare(w, {}, '', draft).w,
    axis = R.pairState(start, 'o:1').axis;
  const max = [0, 0, 0];
  for (let i = 0; i < 120; i++) {
    const a = R.pairState(tick(start), 'o:1');
    near(P.inner(a.r, axis), 0);
    near(a.inclination, 46, 1e-8);
    ['x', 'y', 'z'].forEach((k, i) => (max[i] = Math.max(max[i], Math.abs(a.r[k]))));
  }
  assert.ok(max.every((v) => v > 0.3));
  const field = C.prepare(start, { world: { fieldY: 0.24, fieldZ: -0.11 } }).w;
  tick(field, 11);
  assert.ok(Math.abs(P.inner(R.pairState(field, 'o:1').r, axis)) > 0.001);
});
test('three-axis acceleration is qE/m for an isolated free particle', () => {
  for (const kind of ['p', 'e']) {
    const w = D.blank(),
      o = D.add(w, kind);
    Object.assign(w.rules, { field: 0.8, fieldY: -0.3, fieldZ: 0.5 });
    D.step(w);
    near(
      P.norm(P.diff(D.vel(o), P.times(P.V(0.8, -0.3, 0.5), (D.charge(o) * D.DT) / D.mass(o)))),
      0,
    );
  }
});
test('pre-0.11 scenes still ignore external fields for internal motion', () => {
  const w = D.blank();
  D.add(w, 'h');
  for (const k of ['fieldY', 'fieldZ', 'exchange']) delete w.rules[k];
  w.rules.field = 0.4;
  const a = new N.Tape(N.validate(N.page('旧版', w))),
    b = N.snapshot(w);
  b.rules.field = 0;
  a.advance();
  tick(b);
  assert.deepEqual(a.now.bodies, b.bodies);
});
test('new initial conditions have distinct planes, retain IDs across H2 and respond to other sites', () => {
  const w = C.defaultScene(),
    a = R.pairState(w, 'p:2'),
    b = R.pairState(w, 'p:4');
  near(a.inclination, 58);
  near(b.inclination, 114);
  assert.ok(Math.abs(P.inner(a.axis, b.axis)) < 0.9);
  tick(w, 259);
  assert.deepEqual(
    w.events.map((e) => [e.frame, e.type]),
    [
      [5, 'h'],
      [5, 'h'],
      [259, 'm'],
    ],
  );
  const clone = N.snapshot(w);
  clone.rules.cross = 0;
  tick(clone, 100);
  tick(w, 100);
  near(P.norm(P.diff(A.find(clone, '2').state, A.find(w, '2').state)), 0.01908082, 0.000001);
});
test('live audit observes five actual substeps, does not perturb the world and distinguishes edits', () => {
  const tape = new N.Tape(N.page('审计', C.defaultScene())),
    plain = structuredClone(tape.now);
  for (let i = 0; i < 35; i++) {
    const log = R.before(tape.now, 'p:2');
    tape.advance(null, log.trace);
    D.step(plain);
    const done = R.after(log, tape.now);
    assert.equal(done.trace.steps.length, 5);
    near(done.error, 0);
    for (const s of done.trace.steps) {
      near(s.positionResidual, 0);
      if (i >= 5) near(s.velocityResidual, 0);
    }
    assert.deepEqual(tape.now, plain);
  }
  const log = R.before(tape.now, 'p:2');
  tape.advance(null, log.trace);
  tape.now.bodies[0].z += 0.5;
  near(R.after(log, tape.now).error, 0.5);
});
test('field, cross-site and same-sign terms have correct sign and isolation suppresses them', () => {
  const w = D.blank();
  D.add(w, 'p', { x: -0.6 });
  D.add(w, 'p', { x: 0.6 });
  const a = R.charges(w, '1')[0],
    b = R.charges(w, '2')[0];
  assert.ok(a.same && a.force.x < 0 && b.force.x > 0);
  near(P.norm(P.offset(a.force, b.force)), 0);
  D.add(w, 'plane', { x: 0, separate: 'block' });
  assert.equal(R.charges(w, '1')[0].magnitude, 0);
  tick(w, 10);
  assert.equal(w.bodies[0].x, -0.6);
});
const transfer = C.exchangeScene;
test('an incoming free proton competes for a bound electron continuously without teleporting it', () => {
  const a = transfer(),
    b = transfer();
  b.rules.exchange = false;
  tick(a, 4);
  assert.equal(A.find(a, 'H1.1e').partner, 'H1.1p');
  assert.equal(D.exchangeOptions(a)[0].time, 0.4);
  tick(a);
  tick(b, 5);
  assert.equal(A.find(a, 'H1.1e').partner, '2');
  assert.equal(A.find(b, 'H1.1e').partner, 'H1.1p');
  assert.ok(a.events.some((e) => e.type === 'exchange' && e.time === 0.5 && e.gain > 0));
  for (const id of ['H1.1e', 'H1.1p', '2']) {
    const x = A.find(a, id).state,
      y = A.find(b, id).state;
    near(P.norm(P.diff(x, y)), 0);
    near(P.norm(P.diff(D.vel(x), D.vel(y))), 0);
  }
  const tape = new N.Tape(N.page('交换', transfer()));
  for (let i = 0; i < 6; i++) tape.advance();
  assert.deepEqual(
    new N.Tape(N.restore(JSON.parse(JSON.stringify(N.packet(tape))))).now.bodies,
    tape.now.bodies,
  );
});
test('explicit partners, free-only mode, disabled coupling and fixed particles block exchange', () => {
  for (const change of [
    (w) => D.assign(w, 'H1.1e', 'H1.1p'),
    (w) => D.assign(w, '2', 'free'),
    (w) => (w.rules.cross = 0),
    (w) => (w.bodies[1].pin = true),
  ]) {
    const w = transfer();
    change(w);
    assert.equal(D.exchangeOptions(w).length, 0);
    tick(w, 6);
    assert.ok(!w.events.some((e) => e.type === 'exchange'));
  }
});
test('22 independent models reproduce the existing cases locally and via the API', () => {
  assert.equal(B.list.length, 22);
  for (const c of B.list) {
    const id = c.id,
      x = c.control.initial,
      r = M.manual(id, x);
    near(r.value, B.solve(id, x).value);
    assert.equal(call('world_model', { id, x }).value, r.value);
    assert.ok(r.formula && r.why, id);
  }
  near(M.manual('C07', 10, { initial: 16, rate: 0.15 }).value, 16 * Math.exp(-1.5));
  assert.throws(() => M.manual('C08a', 0.8, { copper: 0.6 }));
  near(M.manual('C08b', 0).value, 7);
  near(M.manual('C09', 0.8, { calcium: 0.3 }).value, 0.3);
  assert.throws(() => call('world_model', { id: 'C07', x: 5, params: { kw: 1e-14 } }));
});
test('16 scene computations follow the selected object through capture, bond and sampling', () => {
  const w = C.defaultScene(),
    cases = new Set();
  function inspect(key) {
    for (const id of M.eligible(w, key)) {
      const r = M.scene(w, key, id);
      cases.add(id);
      assert.ok(Number.isFinite(r.value) && r.formula && r.frame === w.frame, id);
    }
  }
  inspect('p:1');
  inspect('p:2');
  assert.equal(M.scene(w, 'p:1', 'P03').value, 0);
  assert.throws(() => M.scene(w, 'p:2', 'C07'));
  tick(w, 5);
  inspect(C.keyOf(w.bodies[0]));
  tick(w, 254);
  const k = C.keyOf(w.bodies[0]);
  inspect(k);
  near(M.scene(w, k, 'P05').value, B.solve('P05', B.choice('P05').control.initial).value, 1e-5);
  assert.equal(M.scene(w, k, 'C01').value, 4);
  const o = D.add(w, 'cell', { volume: 1.7, amount: 20, water: 0.5 }),
    cell = C.keyOf(o);
  assert.throws(() => M.scene(w, cell, 'P07'));
  o.feed = 1;
  inspect(cell);
  near(M.scene(w, cell, 'C03').value, D.gas(o).liquid);
  near(M.scene(w, cell, 'P07').value, D.gas(o).pressure);
  near(M.scene(w, cell, 'X01').value, 0);
  o.water = 0;
  assert.throws(() => M.scene(w, cell, 'C05'));
  assert.equal(cases.size, 16);
});
test('probe entry updates model input, handles bounds and replays from JSON', () => {
  const w = D.blank(),
    o = D.add(w, 'probe'),
    k = C.keyOf(o);
  o.meter = M.binding(o, 'C07', 10, {}, 2);
  D.add(w, 'ball', { x: 0.2, z: 1.25 });
  const t = new N.Tape(N.page('探针', w));
  t.advance();
  t.advance();
  const replay = new N.Tape(N.restore(JSON.parse(JSON.stringify(N.packet(t)))));
  for (const v of [t.now, replay.now]) {
    const r = M.probe(v, k);
    assert.equal(r.input, 12);
    near(r.value, 10 * Math.exp(-1.2));
  }
  const v = structuredClone(replay.now);
  v.bodies[0].hits += 1000;
  assert.throws(() => M.probe(v, k));
  o.meter.gain = 0;
  assert.throws(() => N.validate(N.page('坏关联', w)));
  const bad = D.blank();
  bad.pairs['1/2'] = 'a';
  assert.throws(() => N.validate(N.page('坏时间', bad)));
});
test('integration API checks inputs and returns a continuous ID through composition', () => {
  const input = { rows: 'p,0,0,1.25\ne,.529,0,1.25', steps: 10, follow: '2' };
  const r = call('world_integrate', input);
  assert.equal(r.frames.length, 11);
  assert.equal(r.frames[10].partner, '1');
  const j = call('world_integrate', {
    ...input,
    rows: 'h,0,0,1.25',
    follow: 'H1.1e',
    orbit: {
      radius: 0.529,
      factor: 1,
      inclination: 60,
      node: 11,
      phase: 17,
      radial: 0,
      reverse: false,
    },
  });
  assert.notEqual(j.frames[10].position.z, j.frames[0].position.z);
  for (const patch of [
    { steps: 201 },
    { follow: '17' },
    { rules: { fieldY: Infinity } },
    { other: 1 },
  ])
    assert.throws(() => call('world_integrate', { ...input, ...patch }));
});
test('two-centre H2+ force equals negative energy gradient and antibonding density has a node', () => {
  for (const r of [0.12, 0.6, 1, 1.48, 2.4, 4, 6]) {
    const dr = 1e-5,
      s = K.twoCentre(r),
      lo = K.twoCentre(r - dr),
      hi = K.twoCentre(r + dr);
    assert.ok(s.overlap > 0 && s.overlap < 1 && s.plus.energy < s.minus.energy);
    for (const state of ['plus', 'minus']) {
      const grad = (lo[state].energy - hi[state].energy) / (2 * dr);
      near(s[state].force, grad, 1e-7 * Math.max(1, Math.abs(grad)));
      near(K.density(s, 0.33)[state], K.density(s, -0.33)[state]);
    }
    assert.ok(K.density(s, 0).plus > 0);
    near(K.density(s, 0).minus, 0);
  }
  assert.throws(() => K.twoCentre(0.01));
  near(K.twoCentre(40).plus.energy, 0);
  assert.ok(K.twoCentre(0.5).plus.force > 0 && K.twoCentre(1.48).plus.force < 0);
  const r = 1.058354421088,
    s = K.twoCentre(r);
  near(s.overlap, (Math.exp(-2) * 13) / 3);
  near(s.plus.energy, -1.463196928, 1e-7);
});
test('two-centre comparison uses actual proton separation, checks isolation and does not drive the rollout', () => {
  const w = C.exchangeScene(),
    original = structuredClone(w);
  const s = R.read(w, 'p:H1.1e').ion;
  near(s.r, 1.48);
  assert.equal(s.electron, 'H1.1e');
  assert.deepEqual(w, original);
  w.bodies[1].x += 0.3;
  near(D.ion(w).r, 1.78);
  const plane = D.add(w, 'plane', { x: 0.7, separate: 'block' });
  assert.equal(D.ion(w), null);
  // The electron and the incoming proton are both to the right of x = .7.
  assert.equal(D.exchangeOptions(w).length, 1);
  plane.x = 1.3;
  assert.equal(D.exchangeOptions(w).length, 0);
  plane.separate = 'allow';
  D.add(w, 'e');
  assert.equal(D.ion(w), null);
  const api = call('world_integrate', { rows: 'p,1.2,0,1.25\nh,0,0,1.25', follow: '1', steps: 3 });
  assert.equal(api.frames[0].ion.electron, 'H2.1e');
  assert.notEqual(api.frames[0].ion.r, api.frames[3].ion.r);
});
test('all 11 object kinds return quantitative formulas and optics use the traced targets', () => {
  for (const k of Object.keys(D.labels)) {
    const w = D.blank(),
      o = D.add(w, k),
      key = C.keyOf(o),
      r = R.read(w, key);
    assert.ok(r.instrument.formula && r.instrument.rows.length, k);
    for (const [, value] of r.instrument.rows)
      if (typeof value !== 'string')
        assert.ok(
          typeof value === 'number'
            ? Number.isFinite(value)
            : Object.values(value).every(Number.isFinite),
          k,
        );
  }
  const w = D.blank(),
    beam = D.add(w, 'beam'),
    gate = D.add(w, 'gate'),
    screen = D.add(w, 'screen');
  const values = (o) => Object.fromEntries(R.read(w, C.keyOf(o)).instrument.rows);
  assert.equal(values(gate)['光路判定'], '穿孔');
  assert.equal(values(screen)['光路判定'], '命中');
  gate.y = 0.51;
  assert.equal(values(gate)['光路判定'], '被挡');
  assert.equal(values(beam)['末端物体'], '小孔板 2');
});
test('matched references and actual force terms never cross an isolating plane', () => {
  const w = D.blank(),
    h = D.add(w, 'h', { x: -0.5 }),
    key = C.keyOf(h);
  D.add(w, 'h', { x: 0.5 });
  const plane = D.add(w, 'plane', { x: 0, separate: 'block' });
  for (const id of ['P05', 'C02', 'C06']) assert.throws(() => M.scene(w, key, id), /隔离/);
  plane.separate = 'allow';
  near(M.scene(w, key, 'P05').ref, 4401.21);
  w.rules.strength = 0.5;
  assert.equal(M.scene(w, key, 'P05').ref, undefined);
  h.custom = true;
  assert.throws(() => M.scene(w, key, 'P04'));
});
test('published examples contain initial conditions only and reach their outcomes by integration', () => {
  for (const [name, n, type] of [
    ['exchange', 5, 'exchange'],
    ['spatial', 259, 'm'],
  ]) {
    const page = N.restore(
      structuredClone(require('../examples/World-Lab-v0.11-' + name + '.json')),
    );
    assert.equal(page.frame, 0);
    assert.equal(page.end, 0);
    const tape = new N.Tape(page);
    assert.equal(tape.now.events.length, 0);
    for (let i = 0; i < n; i++) tape.advance();
    assert.ok(tape.now.events.some((e) => e.type === type && e.frame === n));
  }
});
test('automatic exchange appears in the summary without being counted as a manual edit', () => {
  const t = new N.Tape(N.page('重配', C.exchangeScene()));
  for (let j = 0; j < 5; j++) t.advance();
  const r = N.summarize(t).rows.join('\n');
  assert.match(r, /自动配对发生在 0.5 fs/);
  assert.match(r, /H₂⁺ 固定核对照/);
  assert.doesNotMatch(r, /最近干预/);
});
