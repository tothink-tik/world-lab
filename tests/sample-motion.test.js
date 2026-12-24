'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const D = require('../src/live-dynamics'),
  C = require('../src/live-controls'),
  N = require('../src/live-notebook');
const S = require('../src/live-samples'),
  R = require('../src/live-measure'),
  verify = require('../scripts/verify-research.cjs');
const E = require('../design/engine.js'),
  PP = require('../src/particles'),
  weights = require('../src/weights');
const near = (a, b, t = 1e-9) => assert.ok(Math.abs(a - b) < t, a + ' != ' + b);
function shelf() {
  const records = new Map(),
    get = (id) => records.get(id);
  function save(x, parents = []) {
    const id = 'test-' + (records.size + 1),
      r = { ...x, id, parents, links: [] };
    records.set(id, r);
    return r;
  }
  function packet() {
    return JSON.parse(
      JSON.stringify({
        format: 'world-lab/research-1',
        engine: E.engine,
        catalogs: ['p', 'e'].map(PP.catalog),
        trajectoryModel: weights,
        records: [...records.values()],
      }),
    );
  }
  function saveGas(c, s) {
    const batch = S.gasRecords(c, s, get);
    let id = batch.parent;
    for (const item of batch.entries) id = save(item, id ? [id] : []).id;
    return get(id);
  }
  function place(w, r) {
    const { k, props } = S.placement(r, get),
      o = D.add(w, k, props);
    S.attach(w, o);
    return o;
  }
  return { records, get, save, saveGas, packet, place };
}
test('单粒子归档保留瞬时速度、分组及原始坐标，分子内部取样不会拆散原样', () => {
  const { save, place, packet } = shelf(),
    w = D.blank(),
    m = D.add(w, 'm', { x: 211, y: -3, z: -101 });
  const uid = D.scale.members(m)[1].uid;
  D.editParticle(w, uid, { owner: '束缚态 A' });
  const before = structuredClone(w);
  const r = save(S.particle(w, uid));
  assert.equal(r.kind, 'e');
  assert.equal(r.preparation.sourceKind, 'm');
  assert.equal(r.preparation.owner, '束缚态 A');
  assert.deepEqual(w, before);
  near(r.preparation.position.x, D.scale.find(w, uid).state.x);
  const other = place(w, r);
  assert.equal(other.owner, '束缚态 A');
  assert.notEqual(D.scale.identity(other), uid);
  near(other.vx, D.scale.find(w, uid).state.vx);
  assert.deepEqual(verify(packet()), { e: 1 });
  assert.throws(() => S.particle(w, 'absent'));
});
test('H₂ 真实合成档案可追溯到两对自由粒子，重用两次之后 ID 仍唯一', () => {
  const { save, place, get, saveGas, packet } = shelf();
  const p = N.page('采样', C.pistonScene()),
    t = new N.Tape(p),
    ids = new Map();
  for (let i = 0; i < 270; i++)
    t.advance((e, before) => {
      const refs = e.inputs.map((o) =>
        e.type === 'h' ? save(S.particle(before, D.scale.identity(o))).id : ids.get(o.id),
      );
      assert.ok(refs.every(Boolean));
      ids.set(e.id, save(N.product(before, e.id), refs).id);
    });
  const c = D.byId(t.now, 5),
    m = get(ids.get(c.feed));
  assert.equal(m.kind, 'molecule');
  const row = saveGas(c, m),
    w = D.blank();
  const a = place(w, row),
    b = place(w, row);
  assert.notEqual(a.id, b.id);
  assert.notEqual(a.feed, b.feed);
  near(D.gas(a).pressure, D.gas(c).pressure);
  a.volume = 2;
  near(b.volume, c.volume);
  const mol1 = place(w, m),
    mol2 = place(w, m);
  assert.ok(![a.feed, b.feed].includes(mol1.id));
  assert.notDeepEqual(
    D.scale.members(mol1).map((p) => p.uid),
    D.scale.members(mol2).map((p) => p.uid),
  );
  N.validate(N.page('放入', w));
  assert.deepEqual(verify(packet()), { p: 2, e: 2, atom: 2, molecule: 1, gas: 1, cell: 1 });
});
test('声明气样和气液档案可跨页复用，引用同批气样不会伪造分子合成', () => {
  const { get, place, packet, saveGas } = shelf();
  const w = D.blank(),
    c = D.add(w, 'cell', { amount: 34.523, volume: 9.6723, water: 1.8 });
  D.fill(w, c, D.add(w, 'm'));
  const sol = saveGas(c);
  const gas = get(get(sol.parents[0]).parents[0]);
  assert.equal(gas.declared, 'H2');
  assert.deepEqual(gas.parents, []);
  assert.match(gas.method, /没有可复核/);
  const next = D.blank(),
    a = place(next, sol);
  near(a.water, c.water);
  near(a.volume, c.volume);
  near(a.amount, c.amount);
  near(D.gas(a).liquid, D.gas(c).liquid);
  D.macro.enable(next);
  assert.ok(D.isSI(next, a));
  const repeated = saveGas(a, sol);
  assert.equal(get(repeated.parents[0]).parents[0], gas.id);
  assert.deepEqual(verify(packet()), { gas: 1, cell: 2, solution: 2 });
  D.emptyCell(next, a);
  assert.equal(a.recipe, undefined);
  assert.throws(() => saveGas(a, sol));
  assert.throws(() => S.placement(sol, () => null));
});
test('非室温的气室可按研究包复算，篡改温度会被检出', () => {
  const { packet, saveGas, place } = shelf();
  const w = D.blank(),
    c = D.add(w, 'cell', { amount: 40, volume: 60, temperature: 472.1 });
  D.fill(w, c, D.add(w, 'm'));
  const r = saveGas(c),
    next = place(D.blank(), r);
  near(next.temperature, 472.1);
  near(D.gas(next).pressure, D.gas(c).pressure);
  assert.deepEqual(verify(packet()), { gas: 1, cell: 1 });
  const dirty = packet();
  dirty.records.at(-1).state.temperature = 400;
  assert.throws(() => verify(dirty));
});
test('方块偏心撞击的角动量、冲量、自转能与单接触解析式一致，正中复验只改变 Y', () => {
  const scene = C.spinScene(),
    variant = C.variation('spin', scene).w;
  const copy = structuredClone(scene);
  copy.bodies[1].y = 0;
  assert.deepEqual(copy, variant);
  for (const w of [scene, variant]) {
    const t = new N.Tape(N.page('偏心撞击', w));
    for (let i = 0; i < 60; i++) t.advance();
    const balance = N.balance(t);
    near(balance.deltaE, 0);
    near(balance.deltaL, 0);
    near(balance.deltaP, 0);
    const e = t.now.events.find((v) => v.type === 'hit'),
      r = D.macro.coupling.impact(e);
    const offset = w.bodies[1].y,
      I = (2 * (0.6 ** 2 + 0.6 ** 2)) / 12;
    const J = 4 / (1 + 1 / 2 + offset ** 2 / I),
      spin = (J * offset) / I;
    near(r.impulse, J);
    near(r.seconds, 1.55);
    near(r.afterR, (I * spin ** 2) / 2);
    near(r.beforeK, r.afterK + r.afterR);
    near(e.point.y, offset);
    near(balance.after.angular.z, (offset * 4) / 3);
    near(r.rows[0].omegaAfter.z, spin);
    near(t.now.bodies[2].reading, spin);
    assert.equal(r.coupled, false);
    const csv = R.csv(t, true)
      .trim()
      .split('\r\n')
      .map((s) => s.split(','));
    for (const row of csv.slice(1)) assert.equal(row.length, csv[0].length);
    near(+csv[1][csv[0].indexOf('rotation_after_J')], r.afterR);
    assert.match(R.deviceCsv(t), /angular_z/);
    assert.match(N.summarize(t).rows.join(' '), /绕质心/);
    t.change('改变速度', (z) => (z.bodies[0].vx = 2));
    t.advance();
    assert.equal(N.balance(t).from, 60);
  }
});
test('三轴自由转动守恒角动量并保持有限精度，整体平移不影响绕质心角动量', () => {
  const w = D.blank();
  D.macro.enable(w);
  w.macro.gravity = 0;
  const b = D.add(w, 'box', {
    x: 2,
    y: 0,
    z: 5,
    wx: 2.7,
    wy: -3.1,
    wz: 1.8,
    rx: 7,
    ry: 42,
    a: 15,
    vx: 0.4,
  });
  const t = new N.Tape(N.page('自由转动', w));
  for (let i = 0; i < 120; i++) t.advance();
  const r = N.balance(t);
  near(r.deltaL, 0, 1e-10);
  near(r.deltaP, 0, 1e-12);
  near(r.deltaE, 0, 1e-4);
  const total = D.macro.coupling.totals(w);
  b.x += 1e6;
  b.z -= 2e5;
  assert.deepEqual(total.angular, D.macro.coupling.totals(w).angular);
});
