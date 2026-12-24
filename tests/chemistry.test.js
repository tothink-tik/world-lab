'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js'),
  N = require('../src/live-notebook.js'),
  P = require('../src/physics.js'),
  L = require('../src/live-chemistry-lab.js'),
  C = require('../src/live-controls.js'),
  E = require('../src/live-scene-edit.js'),
  S = require('../src/live-chemistry-study.js'),
  Q = D.chemistry;
const { call, tools } = require('../design/interfaces.cjs');
const { check } = require('../design/domain.js');
const { V, norm, offset, diff, cross, inner } = P;
const rise = (w, n) => {
  for (let i = 0; i < n; i++) D.step(w);
  return w;
};
const advance = (t, n) => {
  for (let i = 0; i < n; i++) t.advance();
  return t;
};
const water = (steps = 150) => rise(L.scene('water'), steps);
const fresh = () => advance(new N.Tape(N.page('water', L.scene('water'))), 150);
const plain = (x) => JSON.parse(JSON.stringify(x));
const close = (a, b, e = 1e-8) => assert.ok(Math.abs(a - b) < e, a + ' ≠ ' + b + ' ± ' + e);
const zero = () => V(0, 0, 0);
const momentum = (w) => w.bodies.reduce((v, o) => offset(v, D.vel(o), D.mass(o)), zero());
const angular = (w) => w.bodies.reduce((v, o) => offset(v, cross(o, D.vel(o)), D.mass(o)), zero());
const kinetic = (w) =>
  w.bodies.reduce((k, o) => k + 0.5 * D.mass(o) * inner(D.vel(o), D.vel(o)), 0);
function train(seed, id, work, control = 2, windowFs = 8) {
  const iter = S.train(seed, id, work, control, windowFs);
  let result = iter.next();
  while (!result.done) result = iter.next();
  return result.value;
}
function bondedPair(k = 'o', other = 'h') {
  const w = D.blank();
  D.add(w, k, { x: -0.45 });
  D.add(w, other, { x: 0.51 });
  Q.configure(w, { drag: 0 });
  return rise(w, 9);
}
function variants(w, id = '1/6') {
  return [2, 9].map((v) => {
    const q = N.snapshot(w);
    L.pulse(q, id, v);
    return rise(q, 80);
  });
}
test('distributed JSON files round-trip through the scene and specimen entry points', () => {
  const source = require('../examples/World-Lab-v0.21-water.json');
  const finished = require('../examples/World-Lab-v0.21-stretch.json');
  const sp = require('../examples/World-Lab-v0.21-specimen.json');
  const lab = new N.Tape(N.restore(source));
  assert.equal(lab.page.frame, 0);
  advance(lab, 150);
  assert.deepEqual(plain(L.specimen(lab.now, 1)), sp);
  const saved = L.read(sp);
  const blank = D.blank();
  const freshId = L.place(blank, saved.sample);
  assert.equal(L.focus(L.analyze(blank), freshId).formula, 'H2O');
  const measured = new N.Tape(N.restore(finished));
  assert.equal(S.report(measured).actual.brokenAt, 25);
  assert.equal(S.report(measured).control.brokenAt, null);
  const retry = new N.Tape(N.validate(plain(S.fork(measured, '起点', true))));
  assert.equal(retry.now.frame, 150);
  assert.deepEqual(plain(retry.now.bodies), plain(lab.now.bodies));
  assert.throws(() => N.restore(sp));
  assert.throws(() => L.read(finished));
});
test('a timed link integrates every step, pauses just once and uses the ordinary editable trigger', () => {
  const t = new N.Tape(N.page('可重算', L.scene('water', 150)));
  assert.equal(L.timedPause(t.now), 150);
  advance(t, 149);
  assert.equal(t.now.stop, false);
  t.advance();
  assert.equal(t.now.stop, true);
  assert.deepEqual(t.now.bodies, water().bodies);
  assert.equal(t.now.triggers[0].runs, 1);
  const copy = new N.Tape(N.validate(plain(t.page)));
  copy.advance();
  assert.equal(copy.now.stop, false);
  assert.equal(copy.now.triggers[0].runs, 1);
  for (const bad of [-5, 1.2, 10001, NaN, '150']) assert.throws(() => L.scene('water', bad));
});
test('initial water holds five moving bodies and no products, captured charge identities persist through bonding', () => {
  const w = L.scene();
  assert.deepEqual(
    w.bodies.map((o) => o.k),
    ['o', 'p', 'e', 'p', 'e'],
  );
  assert.deepEqual(w.chem.edges, []);
  const ids = D.scale
    .list(w)
    .map((p) => p.uid)
    .sort();
  rise(w, 4);
  assert.equal(w.bodies.length, 5);
  D.step(w);
  assert.deepEqual(
    w.bodies.map((o) => o.k),
    ['o', 'h', 'h'],
  );
  const original = w.bodies.slice();
  const r = D.scale.sites(w.bodies[1])[0].r;
  rise(w, 41);
  assert.equal(w.chem.edges.length, 0);
  D.step(w);
  assert.equal(w.chem.edges.length, 2);
  assert.deepEqual(
    D.scale
      .list(w)
      .map((p) => p.uid)
      .sort(),
    ids,
  );
  assert.notDeepEqual(D.scale.sites(w.bodies[1])[0].r, r);
  assert.ok(w.bodies.every((o, i) => o === original[i]));
  assert.equal(L.analyze(w)[0].formula, 'H2O');
});
for (const [preset, formula, order, edges, grams] of [
  ['water', 'H2O', 1, 2, 18.015],
  ['carbon', 'CO2', 2, 2, 44.009],
  ['methane', 'CH4', 1, 4, 16.043],
  ['ammonia', 'NH3', 1, 3, 17.031],
  ['oxygen', 'O2', 2, 1, 31.998],
  ['nitrogen', 'N2', 3, 1, 28.014],
])
  test(
    preset + ' forms from coordinates, respects valence and exports raw reference residuals',
    () => {
      const w = L.scene(preset);
      assert.equal(w.chem.edges.length, 0);
      rise(w, 200);
      const groups = L.analyze(w);
      assert.equal(groups.length, 1);
      const g = groups[0];
      assert.equal(g.formula, formula);
      assert.equal(g.bonds.length, edges);
      assert.ok(g.bonds.every((b) => b.order === order && b.r < b.cutoff));
      close(g.molar, grams);
      assert.ok(g.valence.every((o) => o.total === o.used));
      assert.ok(g.reference.calibrated);
      close(g.reference.lengthError[0], g.bonds[0].r - g.reference.r);
      assert.ok(g.rotor.axes[1].reference > 0 && Number.isFinite(g.rotor.axes[1].errorPct));
      assert.equal(g.angles.length, (edges * (edges - 1)) / 2);
      assert.ok(Q.valid(w));
    },
  );
test('no attraction without an enabled channel, oxygen capture can be isolated or delayed', () => {
  const w = L.scene();
  Q.configure(w, { depth: 0 });
  rise(w, 110);
  assert.equal(w.chem.edges.length, 0);
  assert.ok(!w.events.some((e) => e.type === 'bond'));
  const v = D.blank();
  D.add(v, 'o', { x: -0.48 });
  D.add(v, 'h', { x: 0.48 });
  const p = D.add(v, 'plane', { solid: 'pass', separate: 'block', x: 0, ry: 90 });
  rise(v, 10);
  assert.equal(D.inspectChem(v).links.length, 0);
  Q.configure(v, { dwell: 1.2 });
  p.separate = 'allow';
  rise(v, 11);
  assert.equal(v.chem.pending.length, 1);
  p.separate = 'block';
  D.step(v);
  assert.equal(v.chem.pending.length, 0);
  p.separate = 'allow';
  rise(v, 12);
  assert.equal(v.chem.edges.length, 1);
  p.separate = 'block';
  D.reconcileChem(v);
  assert.equal(v.chem.edges.length, 0);
  assert.equal(v.events.at(-1).reason, '隔离平面阻断');
});
test('competing sites respect occupied valence and can exchange after intervention', () => {
  const w = D.blank();
  D.add(w, 'o');
  for (const [x, y] of [
    [1, 0],
    [0, 1],
    [-1.1, 0],
  ])
    D.add(w, 'h', { x, y });
  rise(w, 10);
  assert.equal(w.chem.edges.length, 2);
  assert.deepEqual(w.chem.edges.map((e) => e.b).sort(), [2, 3]);
  D.remove(w, 3);
  assert.equal(w.chem.edges.length, 1);
  rise(w, 12);
  assert.deepEqual(w.chem.edges.map((e) => e.b).sort(), [2, 4]);
  assert.equal(D.gauge(w, 4).b.id, 1);
  assert.equal(D.gauge(w, 4).linked, true);
  assert.equal(C.measure(w, 'o:1', 'bondCount'), 2);
  assert.ok(Number.isFinite(C.measure(w, 'o:1', 'bondLength')));
});
test('competing valences use stable IDs, even after a scene-list reorder', () => {
  const w = D.blank();
  D.add(w, 'h');
  D.add(w, 'o', { x: 1 });
  D.add(w, 'o', { x: -1 });
  const q = N.snapshot(w);
  q.bodies.reverse();
  rise(w, 15);
  rise(q, 15);
  assert.deepEqual(q.chem, w.chem);
  assert.equal(q.chem.edges[0].b, 2);
  for (const o of q.bodies) assert.deepEqual(o, D.byId(w, o.id));
});
test('radial, switched and angular potentials have the same finite-difference gradient as solver forces', () => {
  const w = water();
  Q.configure(w, { drag: 0 });
  const x = D.byId(w, 6);
  x.y += 0.19;
  const energy = () => {
    const out = D.inspectChem(w);
    return out.links.concat(out.angles).reduce((n, p) => n + p.V, out.repulsion);
  };
  for (const o of w.bodies)
    for (const k of ['x', 'y', 'z']) {
      const at = o[k],
        eps = 1e-6;
      o[k] = at + eps;
      const plus = energy();
      o[k] = at - eps;
      const minus = energy();
      o[k] = at;
      close(-(plus - minus) / (2 * eps), D.inspectChem(w).forces.get(o)[k], 1e-6);
    }
  for (const r of [0.33, 0.88, 1.75, 2.1]) {
    const U = (x) => Q.well(Q.channels.ho, x, Q.defaults);
    close(U(r).gradient, (U(r + 1e-6).V - U(r - 1e-6).V) / 2e-6, 1e-6);
  }
});
test('centre-of-mass momentum and torque balance with stretch, bending and damping', () => {
  const w = water();
  const before = momentum(w),
    a = angular(w),
    K = kinetic(w);
  L.pulse(w, '1/6', 2);
  close(kinetic(w) - K, 2);
  close(norm(diff(momentum(w), before)), 0);
  rise(w, 50);
  close(norm(diff(momentum(w), before)), 0, 1e-9);
  close(norm(diff(angular(w), a)), 0, 1e-8);
});
test('undamped neutral pair keeps bounded energy drift and can re-form after a manual separation', () => {
  const w = bondedPair();
  w.bodies[1].vx = 0.02;
  const total = () => kinetic(w) + D.inspectChem(w).links[0].V;
  const base = total();
  let max = 0;
  for (let i = 0; i < 400; i++) {
    D.step(w);
    max = Math.max(max, Math.abs(total() - base));
  }
  assert.ok(max < 2e-5, 'max drift ' + max);
  const h = w.bodies[1],
    start = { ...h };
  D.take(w, h.id);
  D.move(w, h.id, V(3, 0, 1.25));
  assert.equal(w.chem.edges.length, 0);
  D.move(w, h.id, P.xyz(start));
  D.drop(w, h.id, start);
  rise(w, 10);
  assert.equal(w.chem.edges.length, 1);
});
test('same initial state, two energies: one bond stays, the other breaks without deleting atoms', () => {
  const w = water();
  const [low, high] = variants(w);
  assert.equal(low.chem.edges.length, 2);
  assert.equal(high.chem.edges.length, 1);
  assert.equal(high.events.find((e) => e.type === 'cleave').frame, 175);
  assert.deepEqual(
    L.analyze(high).map((g) => g.formula),
    ['HO', 'H'],
  );
  assert.equal(high.bodies.length, w.bodies.length);
  assert.equal(L.analyze(high)[0].reference, null);
  assert.equal(w.chem.edges.length, 2);
  assert.ok(!w.events.some((e) => e.type === 'stretch'));
});
test('training branches leave live history alone; player energy never appears in train or holdout', () => {
  const t = fresh(),
    before = structuredClone(t.now);
  const r = train(t.now, '1/6', 6.24);
  assert.deepEqual(t.now, before);
  assert.equal(r.train.length, 11);
  assert.equal(r.check.length, 5);
  assert.equal(r.probes.length, 4);
  assert.equal(
    new Set(
      r.train
        .concat(r.check, r.probes)
        .map((o) => o.work)
        .concat([r.work, r.control]),
    ).size,
    22,
  );
  const score = S.score(r);
  assert.ok(Number.isFinite(score.mae));
  assert.ok(score.correct >= 0 && score.correct <= 5);
  const independent = structuredClone(r);
  for (const o of independent.check) {
    o.peak += 10;
    o.brokenAt = o.brokenAt == null ? 5 : null;
  }
  assert.deepEqual(S.score(independent).prediction, score.prediction);
  assert.equal(S.predict(r.train, 49).outside, true);
});
test('predictions are frozen before live validation; extra edits stop scoring, export and history restore work', () => {
  const t = fresh(),
    r = train(t.now, '1/6', 9);
  t.change('pulse', (w) => L.pulse(w, r.id, r.work));
  t.page.bondStudy = r;
  advance(t, 5);
  assert.equal(S.report(t).actual.done, false);
  advance(t, 75);
  const data = plain(N.packet(t));
  assert.equal(data.bondStudy.actual.brokenAt, 25);
  assert.ok(data.bondStudy.actual.correct);
  assert.ok(data.bondStudy.actual.error < 0.01);
  assert.ok(data.frames[150].chemistry.groups[0].bonds.length === 2);
  assert.equal(data.frames[175].chemistry.groups.length, 2);
  const copy = new N.Tape(N.restore(data));
  assert.deepEqual(S.report(copy), S.report(t));
  copy.seek(149);
  assert.equal(S.report(copy), null);
  copy.change('before', () => {});
  assert.ok(!copy.page.bondStudy);
  t.seek(160);
  t.change('extra', (w) => Q.configure(w, { drag: 0.2 }));
  advance(t, 70);
  const v = S.report(t).actual;
  assert.equal(v.editedAt, 10);
  assert.equal(v.correct, null);
  const injected = plain(data);
  injected.page.bondStudy.probes[1].work = injected.page.bondStudy.check[0].work;
  assert.throws(() => N.restore(injected));
  const removed = plain(data);
  removed.page.bondStudy.probes.pop();
  assert.throws(() => N.restore(removed));
  data.page.bondStudy.train[3].work = 9;
  assert.throws(() => N.restore(data));
});
test('the report reuses completed rows, limits both traces on rewind and stops at an edit', () => {
  const t = fresh(),
    r = train(t.now, '1/6', 9);
  t.change('pulse', (w) => L.pulse(w, r.id, r.work));
  t.page.bondStudy = r;
  advance(t, 80);
  const original = S.report(t);
  assert.equal(original.trace.length, 81);
  const replay = t.replayFrame.bind(t);
  let replays = 0;
  t.replayFrame = (...args) => {
    replays++;
    return replay(...args);
  };
  original.trace[20].main = 123;
  const again = S.report(t);
  assert.notEqual(again.trace[20].main, 123);
  assert.equal(replays, 0);
  t.seek(169);
  assert.deepEqual(S.report(t).trace, again.trace.slice(0, 20));
  t.change('new initial velocity', (w) => D.putV(D.byId(w, 6), V(0, 1, 0)));
  advance(t, 65);
  const stopped = S.report(t);
  assert.equal(stopped.actual.editedAt, 19);
  assert.equal(stopped.actual.correct, null);
  assert.equal(stopped.control.editedAt, 19);
  assert.deepEqual(stopped.trace, again.trace.slice(0, 19));
});
test('restored snapshots own their bonds, candidates and settings; legacy pages remain chemistry-free', () => {
  const t = fresh();
  const p = t.seek(43);
  assert.ok(p.chem.pending.length);
  const clone = N.snapshot(p);
  clone.chem.pending[0].since = 0;
  clone.chem.settings.depth = 2;
  assert.notEqual(p.chem.pending[0].since, 0);
  assert.equal(p.chem.settings.depth, 1);
  const before = t.seek(60);
  const snap = N.snapshot(before);
  snap.chem.edges[0].since = 59;
  assert.notEqual(snap.chem.edges[0].since, before.chem.edges[0].since);
  const legacy = rise(D.seed(), 100);
  assert.ok(!Object.hasOwn(legacy, 'chem'));
  const page = N.page('old', D.blank());
  N.validate(page);
});
test('editing standalone coordinates or extracting an electron cuts only the associated link and leaves stable IDs', () => {
  const w = water(),
    before = plain(w);
  const next = C.prepare(w, { 'o:6': { x: '-8' } }).w;
  assert.equal(next.chem.edges.length, 1);
  assert.deepEqual(plain(w), before);
  const e = D.scale.sites(D.byId(w, 6))[0].e;
  D.take(w, 6, { k: 'e', index: 0 });
  assert.equal(w.chem.edges.length, 1);
  assert.equal(w.chem.edges[0].b, 7);
  assert.ok(D.scale.find(w, e).index === -1);
  assert.ok(Q.valid(w) && D.validParticles(w));
});
test('arbitrary initial conditions from pasted rows also produce structures without a preset key', () => {
  const { w } = C.prepare(D.blank(), {}, 'O 0 0 0\nH 1.23 0 0.91\n氢原子 -1.23 0 0.91');
  rise(w, 100);
  assert.equal(L.analyze(w)[0].formula, 'H2O');
  const unknown = C.prepare(D.blank(), {}, 'C 0 0 0\nC 1.7 0 0').w;
  rise(unknown, 120);
  const [group] = L.analyze(unknown);
  assert.equal(group.formula, 'C2');
  assert.equal(group.reference, null);
  assert.equal(group.bonds[0].order, 1);
  assert.ok(group.valence.every((o) => o.used === 1));
});
test('rotor conversion for a linear molecule, rigid transforms and geometric scaling', () => {
  const atoms = [
    { k: 'o', ...V(-0.604, 0, 0) },
    { k: 'o', ...V(0.604, 0, 0) },
  ];
  const { axes } = L.rotor(atoms, 'O2');
  assert.equal(axes[0].value, null);
  close(axes[1].value, 16.857629168 / (2 * L.isotope.o * 0.604 ** 2));
  close(axes[1].value, axes[2].value);
  const w = water();
  const [g] = L.analyze(w);
  E.transform(w, g.ids, { rotate: V(28, -142, 44), translate: V(12, -5, 98), rotateMotion: true });
  const [h] = L.analyze(w);
  for (let i = 0; i < 3; i++) close(g.rotor.axes[i].value, h.rotor.axes[i].value);
  close(g.meanAngle, h.meanAngle);
  close(g.meanLength, h.meanLength);
  const enlarged = w.bodies.map((a) => ({ ...a, ...P.times(a, 2) }));
  close(L.rotor(enlarged).axes[1].value * 4, h.rotor.axes[1].value);
  assert.equal(w.chem.edges.length, 2);
});
test('portable specimens reconstruct independent centres, internal charge phase, velocity, and connectivity', () => {
  const w = water(),
    s = plain(L.specimen(w, 1)),
    g = L.read(s).group;
  assert.ok(g.formula === 'H2O');
  const id = L.place(w, s, V(6, 0, 1.6));
  assert.equal(id, 8);
  assert.equal(w.bodies.length, 6);
  assert.equal(w.chem.edges.length, 4);
  const [a, b] = L.analyze(w);
  close(a.meanLength, b.meanLength);
  close(a.meanAngle, b.meanAngle);
  assert.ok(norm(diff(a.velocity, b.velocity)) < 1e-12);
  assert.deepEqual(D.byId(w, 9).sites[0].v, D.byId(w, 6).sites[0].v);
  assert.notEqual(D.byId(w, 9).sites[0].p, D.byId(w, 6).sites[0].p);
  assert.equal(new Set(D.scale.list(w).map((p) => p.uid)).size, 8);
  D.remove(w, 9);
  assert.equal(L.analyze(w)[0].bonds.length, 2);
  const map = E.duplicate(w, [7, 1, 6], V(0, 6, 0));
  const copy = L.analyze(w).find((g) => g.ids.includes(map.get(7)));
  assert.equal(copy.bonds.length, 2);
  assert.equal(copy.formula, 'H2O');
  assert.ok(Q.valid(w));
});
test('malformed, over-valent, disconnected and blocked specimens are rejected without partial changes', () => {
  const w = water(),
    s = L.specimen(w, 1);
  for (const mutate of [
    (x) => (x.atoms[0].k = ['o']),
    (x) => x.edges.push(x.edges[0]),
    (x) => (x.edges[0].a = 0),
    (x) => (x.settings.depth = 5),
    (x) => (x.atoms[0].vx = Infinity),
    (x) => (x.atoms[1].sites[0].e = x.atoms[2].sites[0].e),
    (x) => (x.atoms[1].x = 8),
    (x) => x.edges.pop(),
    (x) => (x.atoms[2].id = x.atoms[0].id),
    (x) => (x.edges[1].since = x.frame + 2),
  ]) {
    const bad = structuredClone(s);
    mutate(bad);
    assert.throws(() => L.read(bad));
  }
  const v = D.blank();
  Q.configure(v, { depth: 0 });
  const before = structuredClone(v);
  assert.throws(() => L.place(v, s));
  assert.deepEqual(v, before);
  const odd = N.page('malformed atom', L.scene());
  odd.edits[0].state.bodies[0].k = ['o'];
  assert.throws(() => N.validate(odd));
  const pg = N.page('tampered', L.scene());
  pg.edits[0].state.chem.edges = [{ a: 1, b: 2, since: 0 }];
  assert.throws(() => N.validate(pg));
});
test('a 10 mol sample supplies the exact SI payload mass, and future edits preserve its origin', () => {
  const t = fresh();
  let id;
  t.change('dose', (w) => {
    id = L.load(w, 1, 10, 1).id;
  });
  const o = D.byId(t.now, id);
  close(o.massKg, 0.18015);
  assert.equal(t.now.macro.gravity, 0);
  assert.equal(o.batch.sourceFrame, 150);
  advance(t, 10);
  const now = D.byId(t.now, id);
  close(now.vx, 0.5 / o.massKg);
  t.change('override', (w) => {
    D.byId(w, id).massKg = 2;
    D.remove(w, 6);
  });
  assert.ok(L.summary(t.now).some((s) => s.includes('已改动')));
  const data = plain(N.packet(t));
  const copy = new N.Tape(N.restore(data));
  assert.equal(D.byId(copy.now, id).batch.kg, o.massKg);
  data.page.edits.at(-1).state.bodies.find((a) => a.id === id).batch.kg = 9;
  assert.throws(() => N.restore(data));
});
test('a same-force mass pair starts clear, measures velocity changes and distinguishes other forces', () => {
  const w = water();
  const [a, b] = L.loads(w, 1, 10, 1, true);
  assert.equal(D.eventTime(w, 'h', 5), '0.5 fs');
  assert.equal(D.eventTime(w, 'bond', 47), '4.7 fs');
  assert.equal(D.eventTime(w, 'dose', 150), '7.50 s');
  assert.ok(norm(diff(a, b)) > a.radius + b.radius);
  assert.equal(a.x, b.x);
  assert.equal(a.z, b.z);
  assert.equal(L.loadReading(w, a).actualAx, null);
  const c = L.load(w, 1, 20, 1);
  for (const other of [a, b]) assert.ok(norm(diff(other, c)) > other.radius + c.radius);
  rise(w, 10);
  const samples = L.frame(w).loads;
  close(samples[1].actualAx, 1 / 0.3603);
  close(samples[0].actualAx / samples[1].actualAx, 2);
  close(samples[0].vx, 0.5 / 0.18015);
  w.macro.gx = 1.5;
  rise(w, 1);
  close(L.loadReading(w, a).actualAx - L.loadReading(w, a).forceOnlyAx, 1.5);
  const seed = structuredClone(w);
  assert.throws(() => L.loads(w, 1, 6000, 1, true));
  assert.deepEqual(seed, w);
});
test('placement respects existing objects and a blocking plane, with no partial write at capacity', () => {
  const t = fresh();
  t.change('wall', (w) => {
    D.add(w, 'plane', { x: -1.8, y: -0.4, z: 0.56, solid: 'bounce' });
    L.load(w, 1, 1);
  });
  const b = t.now.bodies.at(-1);
  assert.ok(norm(diff(b, V(-1.8, -0.4, 0.56))) > 0.25);
  const filled = water();
  while (filled.bodies.length < 47) D.add(filled, 'h', { x: filled.bodies.length });
  const before = structuredClone(filled);
  assert.throws(() => L.loads(filled, 1, 10, 1, true));
  assert.deepEqual(filled, before);
});
test('optional SI trace in the shared interface is a real continuation and leaves the molecular endpoint intact', () => {
  const req = {
    preset: 'water',
    steps: 150,
    dose: { id: 1, moles: 10, force: 1, pair: true, observeSteps: 10 },
  };
  const api = call('world_chemistry', req);
  assert.equal(check(tools.find((t) => t.name === 'world_chemistry').outputSchema, plain(api)), '');
  assert.equal(api.dose.trace.length, 11);
  assert.equal(api.frames.at(-1).frame, 150);
  const t = fresh();
  t.change('pair', (w) => L.loads(w, 1, 10, 1, true));
  for (const [i, step] of api.dose.trace.entries()) {
    if (i) t.advance();
    close(step.elapsedS, i * D.macro.dt);
    assert.deepEqual(L.frame(t.now).loads, step.loads);
  }
  const back = new N.Tape(N.restore(plain(N.packet(t))));
  assert.deepEqual(L.frame(back.now).loads, api.dose.trace.at(-1).loads);
  assert.throws(() =>
    call('world_chemistry', { ...req, dose: { ...req.dose, observeSteps: 121 } }),
  );
});
test('native conditions can pause on either endpoint of a neutral bond', () => {
  const w = L.scene();
  w.triggers.push({
    when: 'bond',
    source: 6,
    action: 'pause',
    target: 1,
    at: 0,
    value: 0,
    repeat: false,
    done: false,
  });
  rise(w, 47);
  assert.equal(w.stop, true);
  assert.equal(w.triggers[0].runs, 1);
  assert.ok(D.frameEvents(w).some((e) => e.type === 'trigger'));
});
test('API supports custom inputs, checked outputs and rejects ambiguous experiments', () => {
  const cfg = {
    steps: 100,
    atoms: [
      { k: 'n', x: -0.77, y: 0, z: 1 },
      { k: 'n', x: 0.77, y: 0, z: 1 },
    ],
    dose: { id: 1, moles: 1, force: 2 },
  };
  const r = call('world_chemistry', cfg);
  assert.equal(r.groups[0].formula, 'N2');
  assert.equal(r.groups[0].bonds[0].order, 3);
  assert.equal(check(tools.find((t) => t.name === 'world_chemistry').outputSchema, plain(r)), '');
  close(r.dose.ax, 2 / 0.028014);
  for (const patch of [
    { preset: 'water' },
    { settings: { depth: 9 } },
    { settings: { run: true } },
    { stretch: { at: 78, id: '1/2', work: 2, learn: true } },
    { every: 0 },
    { steps: 1000, every: 1 },
    { steps: 999999 },
    { atoms: [] },
  ]) {
    assert.throws(() => call('world_chemistry', { ...cfg, ...patch }));
  }
});
test('same-frame control only advances with observations; forking reverses the two energies without changing the original', () => {
  const t = fresh(),
    prior = structuredClone(t.now),
    s = train(t.now, '1/6', 9);
  t.change('pulse', (w) => L.pulse(w, s.id, s.work));
  t.page.bondStudy = s;
  advance(t, 80);
  const report = S.report(t);
  assert.equal(report.actual.brokenAt, 25);
  assert.equal(report.control.work, 2);
  assert.equal(report.trace.length, 81);
  assert.equal(report.control.brokenAt, null);
  const baseline = N.snapshot(prior);
  L.pulse(baseline, s.id, s.control);
  for (const row of report.trace) {
    if (row.step) D.step(baseline);
    close(row.control, norm(diff(D.byId(baseline, 1), D.byId(baseline, 6))));
  }
  t.seek(160);
  const early = S.report(t);
  assert.equal(early.trace.length, 11);
  assert.equal(early.actual.brokenAt, null);
  t.seek(230);
  const before = structuredClone(t.page);
  const alt = new N.Tape(N.validate(plain(S.fork(t, 'control'))));
  advance(alt, 80);
  const other = S.report(alt);
  assert.equal(other.actual.brokenAt, null);
  assert.equal(other.control.brokenAt, 25);
  assert.equal(L.analyze(alt.now)[0].formula, 'H2O');
  assert.deepEqual(t.page, before);
  for (const [i, z] of report.trace.entries()) {
    close(z.main, other.trace[i].control);
    close(z.control, other.trace[i].main);
  }
  t.page.bondStudy.before[0].x += 0.1;
  assert.throws(() => N.validate(plain(t.page)));
});
test('short and long observation windows share the same oxygen trajectory and can restart before the pulse', () => {
  const t = advance(new N.Tape(N.page('氧气', L.scene('oxygen'))), 180);
  const seed = structuredClone(t.now),
    short = train(t.now, '1/2', 18);
  assert.ok(short.probes.length > 0);
  assert.ok(S.score(short).trainingBreaks > 0);
  assert.equal(S.score(short).prediction.broken, false);
  t.change('pulse', (w) => L.pulse(w, short.id, short.work));
  t.page.bondStudy = short;
  advance(t, 160);
  const first = S.report(t);
  assert.equal(first.actual.brokenAt, null);
  assert.equal(first.actual.steps, 80);
  const copy = new N.Tape(N.validate(plain(S.fork(t, 'restart', true))));
  assert.equal(copy.page.frame, 180);
  assert.equal(copy.page.end, 180);
  assert.equal(copy.page.running, false);
  assert.equal(copy.page.bondStudy, undefined);
  assert.deepEqual(plain(copy.now.bodies), plain(seed.bodies));
  assert.deepEqual(plain(copy.now.events), plain(seed.events));
  const later = train(copy.now, '1/2', 18, 2, 16);
  copy.change('pulse', (w) => L.pulse(w, later.id, later.work));
  copy.page.bondStudy = later;
  advance(copy, 110);
  assert.equal(S.report(copy).actual.done, false);
  advance(copy, 50);
  const second = S.report(copy);
  assert.equal(second.horizonFs, 16);
  assert.deepEqual(second.trace.slice(0, 81), first.trace);
  assert.equal(second.actual.brokenAt, 117);
  assert.equal(second.control.brokenAt, null);
  assert.equal(second.control.steps, 160);
  assert.equal(second.actual.correct, true);
  assert.deepEqual(S.report(new N.Tape(N.validate(plain(copy.page)))), second);
  const bad = plain(copy.page);
  bad.bondStudy.windowFs = 2000;
  assert.throws(() => N.validate(bad));
});
test('one-sided trials are flagged, and the extra probe also skips a user intervention at the upper bound', () => {
  const r = train(rise(L.scene('carbon'), 180), '1/2', 50, 49.9);
  const out = S.score(r);
  assert.equal(r.probes.length, 1);
  assert.ok(!S.ordered(r).some((o) => o.work === 50 || o.work === 49.9));
  assert.equal(out.trainingBreaks, 0);
  assert.equal(out.trainingCount, 12);
});
test('longer windows are bounded and validated throughout the public interface', () => {
  const input = {
    preset: 'oxygen',
    steps: 420,
    stretch: { at: 180, id: '1/2', learn: true, work: 18, windowFs: 24 },
  };
  const response = call('world_chemistry', input);
  assert.equal(
    check(tools.find((t) => t.name === 'world_chemistry').outputSchema, plain(response)),
    '',
  );
  assert.equal(response.study.horizonFs, 24);
  assert.equal(response.study.trace.length, 241);
  assert.equal(response.study.actual.brokenAt, 117);
  for (const cfg of [
    { ...input, steps: 419 },
    { ...input, stretch: { ...input.stretch, windowFs: 25 } },
    { ...input, stretch: { ...input.stretch, learn: false } },
  ])
    assert.throws(() => call('world_chemistry', cfg));
});
test('two identical treatment energies return a null effect, and holdouts exclude both inputs', () => {
  const t = fresh(),
    gen = S.train(t.now, '1/6', 5.46, 5.46);
  let next = gen.next();
  while (!next.done) next = gen.next();
  const run = next.value;
  assert.ok(run.train.concat(run.check).every((o) => o.work !== 5.46));
  t.change('pulse', (w) => L.pulse(w, run.id, run.work));
  t.page.bondStudy = run;
  advance(t, 80);
  for (const row of S.report(t).trace) close(row.main, row.control);
});
test('API returns a real intervention trace, frozen training rows and a same-state independent check', () => {
  const r = call('world_chemistry', {
    steps: 230,
    stretch: { at: 150, id: '1/6', work: 9, learn: true },
  });
  assert.equal(r.study.actual.brokenAt, 25);
  assert.equal(r.study.train.length, 11);
  assert.equal(r.study.check.length, 5);
  assert.equal(r.truncated, false);
  assert.equal(r.events.find((e) => e.type === 'cleave').frame, 175);
  assert.equal(r.groups.length, 2);
});
