'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js');
const N = require('../src/live-notebook.js');
const A = D.scale;
const axes = ['x', 'y', 'z', 'vx', 'vy', 'vz'];
function run(w, n) {
  for (let i = 0; i < n; i++) D.step(w);
  return w;
}
function pair() {
  const w = D.blank();
  D.add(w, 'p');
  D.add(w, 'e', { x: 0.45 });
  return w;
}
const molecular = () => run(D.seed(0.02), 280);
function states(w) {
  return Object.fromEntries(
    A.list(w).map((p) => [p.uid, Object.fromEntries(axes.map((key) => [key, p.state[key]]))]),
  );
}
function compare(w, expected) {
  assert.equal(A.list(w).length, Object.keys(expected).length);
  for (const [uid, coords] of Object.entries(expected)) {
    const p = A.find(w, uid);
    for (const key of axes) assert.ok(Math.abs(coords[key] - p.state[key]) < 1e-9, uid + ' ' + key);
  }
}
test('custom groups survive capture and molecular assembly without changing the dynamics', () => {
  const w = D.seed(0.02);
  for (const uid of ['1', '2', '3', '4']) D.editParticle(w, uid, { owner: '  组' + uid + '  ' });
  run(w, 280);
  assert.equal(w.bodies[0].k, 'm');
  compare(w, states(molecular()));
  for (const p of A.list(w)) assert.equal(p.state.owner, '组' + p.uid);
  const old = N.snapshot(w);
  D.editParticle(w, '2', { owner: '' });
  assert.equal(A.find(old, '2').state.owner, '组2');
  assert.ok(!A.find(w, '2').state.owner);
  assert.equal(A.find(w, '2').partner, '1');
  assert.equal(A.find(w, '1').state.owner, '组1');
});
test('changing a constituent reconstructs the parent while preserving every other coordinate', () => {
  const w = molecular();
  for (const uid of ['4', '1', '2', '3']) {
    const expected = states(w),
      s = expected[uid];
    for (const [i, key] of axes.entries()) s[key] += (i + 1) * 0.0002;
    D.editParticle(w, uid, s);
    assert.equal(w.bodies[0].k, 'm');
    compare(w, expected);
  }
  const h = run(pair(), 5),
    expected = states(h);
  expected['1'].x += 0.028;
  D.editParticle(h, '1', { x: expected['1'].x });
  assert.equal(h.bodies[0].k, 'h');
  compare(h, expected);
});
test('an out-of-bounds binding state causes a manual release of only the affected pair', () => {
  const w = molecular(),
    expected = states(w);
  expected['2'].z = 10;
  D.editParticle(w, '2', { z: 10, owner: '独立' });
  compare(w, expected);
  assert.equal(A.find(w, '2').partner, null);
  assert.equal(A.find(w, '2').state.owner, '独立');
  assert.equal(A.find(w, '4').partner, '3');
  assert.equal(w.events.filter((e) => e.reason === 'particle').length, 2);
  assert.ok(D.validParticles(w));
});
test('retargeting an electron from its original proton is reciprocal and does not teleport either one', () => {
  const w = molecular(),
    expected = states(w);
  D.editParticle(w, '2', { owner: '蓝组' });
  D.assign(w, '1', '2');
  D.assign(w, '4', '3');
  assert.equal(w.bodies.length, 1);
  const old = N.snapshot(w);
  D.assign(w, '2', '3');
  assert.deepEqual(w.targets, { 2: '3', 3: '2' });
  assert.equal(old.targets['1'], '2');
  assert.equal(old.bodies.length, 1);
  compare(w, expected);
  assert.ok(A.list(w).every((p) => p.partner === null));
  assert.ok(!D.permitted(w, A.find(w, '1').host, A.find(w, '2').host));
  run(w, 24);
  assert.equal(A.find(w, '3').partner, '2');
  assert.equal(A.find(w, '2').state.owner, '蓝组');
  assert.ok(D.validParticles(w));
  D.assign(w, '3', 'free');
  assert.equal(A.find(w, '2').partner, null);
  assert.equal(D.targetOf(w, '2'), 'auto');
  D.assign(w, '3', 'auto');
  assert.deepEqual(w.targets, {});
});
test('designated partners still require continuous capture, energy dissipation and proximity', () => {
  const w = pair();
  D.assign(w, '2', '1');
  run(w, 4);
  assert.equal(A.find(w, '2').partner, null);
  assert.equal(w.pairs['1/2'], 0.4);
  D.step(w);
  assert.equal(A.find(w, '2').partner, '1');
  D.assign(w, '1', 'auto');
  assert.equal(A.find(w, '2').partner, '1');
  assert.deepEqual(w.targets, {});
  for (const configure of [
    (v) => {
      v.rules.cooling = 0;
    },
    (v) => {
      v.bodies[1].x = 8;
    },
    (v) => {
      D.add(v, 'plane', { x: 0.2, separate: 'block' });
    },
  ]) {
    const v = pair();
    configure(v);
    D.assign(v, '1', '2');
    run(v, 8);
    assert.equal(A.find(v, '1').partner, null);
  }
});
test('distance readings follow the permitted target even if another proton is closer', () => {
  const w = pair();
  const p = D.add(w, 'p', { x: 1.6 });
  assert.equal(D.gauge(w, 2).b.id, 1);
  D.assign(w, '2', '3');
  assert.equal(D.gauge(w, 2).b.id, p.id);
  assert.equal(D.gauge(w, 2).r, 1.6 - 0.45);
  D.assign(w, '3', 'auto');
  assert.equal(D.gauge(w, 2).b.id, 1);
});
test('template members can be edited and paired with a copy without reusing IDs', () => {
  const w = D.blank();
  const first = D.add(w, 'h');
  D.editParticle(w, 'H1.1p', { owner: 'A' });
  D.add(w, 'h', { ...first, x: 3 });
  assert.equal(A.find(w, 'H2.1p').state.owner, 'A');
  D.editParticle(w, 'H2.1p', { owner: 'B' });
  D.assign(w, 'H2.1p', 'H1.1e');
  assert.equal(A.find(w, 'H1.1p').state.owner, 'A');
  assert.equal(A.find(w, 'H2.1p').state.owner, 'B');
  assert.ok(D.validParticles(w));
  assert.equal(D.targetOf(w, 'H1.1e'), 'H2.1p');
});
test('free excludes capture but leaves forces in effect and resets partial capture', () => {
  const w = run(pair(), 3),
    v = structuredClone(w);
  D.assign(w, '1', 'free');
  assert.deepEqual(w.pairs, {});
  D.step(w);
  D.step(v);
  compare(w, states(v));
  assert.notEqual(w.bodies[1].vx, 0);
  run(w, 20);
  assert.equal(w.bodies.length, 2);
  D.assign(w, '1', 'auto');
  assert.ok(D.permitted(w, ...w.bodies));
});
test('photoionization, extraction and removal preserve or clear the appropriate IDs and rules', () => {
  const w = pair();
  D.editParticle(w, '2', { owner: '蓝' });
  D.editParticle(w, '1', { owner: '红' });
  D.assign(w, '2', '1');
  run(w, 5);
  D.add(w, 'beam');
  D.step(w);
  assert.equal(A.find(w, '2').partner, null);
  assert.equal(A.find(w, '2').state.owner, '蓝');
  assert.equal(A.find(w, '1').state.owner, '红');
  assert.equal(D.targetOf(w, '2'), '1');
  D.remove(w, A.find(w, '1').host.id);
  assert.equal(D.targetOf(w, '2'), 'auto');
  const m = molecular();
  D.assign(m, '2', '1');
  D.editParticle(m, '2', { owner: '原始组' });
  const detached = D.take(m, m.bodies[0].id, { index: 0, k: 'e' });
  assert.equal(detached.owner, '原始组');
  assert.equal(D.targetOf(m, A.identity(detached)), '1');
  assert.ok(D.validParticles(m));
});
test('history, fork and JSON export restore selected particle, ownership and bidirectional pairing', () => {
  const t = new N.Tape(N.page('测试', D.seed(0.02)));
  for (let i = 0; i < 280; i++) t.advance();
  t.page.particle = '2';
  const before = t.fork('初始');
  t.change('分组', (w) => D.editParticle(w, '2', { owner: '蓝组' }));
  t.change('配对', (w) => D.assign(w, '2', '3'));
  for (let i = 0; i < 24; i++) t.advance();
  const data = JSON.parse(JSON.stringify(N.packet(t)));
  const restored = new N.Tape(N.restore(data));
  assert.equal(restored.page.particle, '2');
  assert.equal(A.find(restored.now, '2').partner, '3');
  assert.equal(A.find(restored.now, '2').state.owner, '蓝组');
  assert.equal(data.frames.at(-1).targets['3'], '2');
  assert.match(JSON.stringify(data.summary), /蓝组/);
  compare(restored.now, states(t.now));
  restored.seek(279);
  assert.equal(A.find(restored.now, '2').partner, '1');
  assert.equal(D.targetOf(restored.now, '2'), 'auto');
  assert.equal(A.find(new N.Tape(before).now, '2').state.owner, undefined);
});
test('invalid assignments, invalid edits and partial capacity failures leave the original world intact', () => {
  const w = molecular();
  for (let i = 0; i < 46; i++) D.add(w, 'ball');
  const old = structuredClone(w);
  for (const action of [
    () => D.assign(w, '1', '3'),
    () => D.assign(w, '1', '99'),
    () => D.assign(w, '2', '3'),
    () => D.editParticle(w, '1', { owner: 'x'.repeat(25) }),
    () => D.editParticle(w, '1', { x: NaN }),
    () => D.editParticle(w, '3', { vx: 9 }),
  ]) {
    assert.throws(action);
    assert.deepEqual(w, old);
  }
});
test('import rejects duplicate IDs, incompatible rules, dangling references and invalid owner data', () => {
  const page = N.page('测试', D.seed(0.02));
  for (const change of [
    (w) => {
      w.targets = { 1: '2' };
    },
    (w) => {
      w.targets = { 1: '3', 3: '1' };
    },
    (w) => {
      w.targets = { 5: 'free' };
    },
    (w) => {
      w.bodies[1].uid = '1';
    },
    (w) => {
      w.bodies[0].owner = 42;
    },
    (w) => {
      w.bodies[0].owner = 'x\ny';
    },
  ]) {
    const p = structuredClone(page);
    change(p.edits[0].state);
    assert.throws(() => N.validate(p));
  }
  const atom = N.page('绑定', D.blank());
  D.add(atom.edits[0].state, 'h');
  atom.edits[0].state.targets = { 'H1.1p': 'free' };
  assert.throws(() => N.validate(atom));
});
