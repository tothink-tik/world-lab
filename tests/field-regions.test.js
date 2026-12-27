'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics');
const E = require('../src/live-electronic');
const I = require('../src/live-isotope');
const N = require('../src/live-notebook');
const L = require('../src/live-chemistry-lab');
const { verify } = require('../scripts/check-field.cjs');
const Q = D.chemistry,
  M = Q.Motion;
const field = [0.015, 0.019, 0.012];
let model;
function setup() {
  if (model) return model;
  const w = L.scene('water');
  for (let i = 0; i < 150; i++) D.step(w);
  const sample = L.specimen(w, 1);
  model = I.prepare(
    sample,
    { mode: 0, stop: 300, target: sample.atoms.map((a) => (a.k === 'h' ? 2 : 16)) },
    { source: 'transfer', kind: 'fundamental', pool: 'extended', spin: 0 },
  );
  I.setProbe(model, { ...model.study.probe, field });
  return model;
}
function run(target, f = field, steps = 45) {
  const s = setup(),
    p = N.page('H₂O 与 D₂O', s.w);
  p.isotopeStudy = structuredClone(s.study);
  p.structureTab = 'isotope';
  const t = new N.Tape(p);
  t.advance();
  if (target) t.change('施力', (w) => E.drive(w, s, I.probe(s, { field: f }), null, target));
  for (let i = 0; i < steps; i++) t.advance();
  return t;
}
function coords(t, arm) {
  return setup().arms[arm].model.ids.map((id) => {
    const a = D.byId(t.now, id);
    return [a.x, a.y, a.z, a.vx, a.vy, a.vz];
  });
}
const near = (x, y, eps = 1e-10) => assert.ok(Math.abs(x - y) < eps, x + ' vs ' + y);
test('新页三轴场从原始初态积分，保留旧页，独立停在第 651 步且可存取', () => {
  const s = setup(),
    src = N.page('原始页', s.w);
  I.bindPage(src, s);
  const t = new N.Tape(src);
  t.advance();
  t.change('旧页的自定义干预', (w) => E.drive(w, s, I.probe(s), null, 'B'));
  for (let i = 0; i < 25; i++) t.advance();
  const before = structuredClone(src);
  const p = I.fieldTrial(src, 'opposed');
  const model = I.readPage(p);
  assert.notEqual(model.study, s.study);
  assert.notEqual(model.study.probe, s.study.probe);
  assert.equal(p.frame, 1);
  assert.equal(p.end, 1);
  assert.equal(p.edits[0].state.triggers[0].at, 300);
  const trial = new N.Tape(p);
  assert.deepEqual(trial.now.chem.drive.field, I.trialField);
  for (let i = 1; i < 651; i++) {
    assert.ok(!trial.now.stop);
    trial.advance();
  }
  assert.ok(trial.now.stop);
  assert.equal(verify(E.motionCSV(trial)).count, 651);
  const twin = run('opposed', field, 650);
  assert.deepEqual(coords(trial, 0), coords(twin, 0));
  assert.deepEqual(coords(trial, 1), coords(twin, 1));
  const doc = N.packet(trial);
  const restored = new N.Tape(N.restore(JSON.parse(JSON.stringify(doc))));
  assert.equal(E.motionCSV(restored) === E.motionCSV(trial), true);
  I.setProbe(model, { ...model.study.probe, field: [0, 0, 0] });
  assert.deepEqual(src, before);
  assert.throws(() => I.fieldTrial(src, 'C'));
  assert.throws(() => I.bindPage(src, { ...s }));
});
test('A、B、同向和反向的每一条轨迹均与对应单独施力或无场结果相等', () => {
  const free = run(null),
    a = run('A'),
    b = run('B'),
    both = run('both'),
    opposite = run('opposed');
  assert.deepEqual(coords(a, 1), coords(free, 1));
  assert.deepEqual(coords(b, 0), coords(free, 0));
  assert.notDeepEqual(coords(a, 0), coords(free, 0));
  assert.notDeepEqual(coords(b, 1), coords(free, 1));
  assert.deepEqual(coords(both, 0), coords(a, 0));
  assert.deepEqual(coords(both, 1), coords(b, 1));
  assert.deepEqual(
    coords(opposite, 0),
    coords(
      run(
        'A',
        field.map((x) => -x),
      ),
      0,
    ),
  );
  assert.deepEqual(coords(opposite, 1), coords(b, 1));
  for (const t of [a, b, both, opposite]) {
    assert.ok(Q.valid(t.now));
    const r = E.driveTrace(t).last;
    assert.ok(r.rms > 0);
    const ids = [...r.members, ...(r.partner?.members ?? [])].map((m) => m.id);
    assert.equal(ids.length, r.partner ? 6 : 3);
    for (const s of r.partner ? [r, r.partner] : [r])
      for (const m of s.members) {
        const x = D.byId(free.now, m.id);
        assert.deepEqual(m.free, [x.x, x.y, x.z]);
      }
    const report = D.inspectChem(t.now);
    near(report.drive.energy, r.energy + (r.partner?.energy ?? 0));
    near(report.drive.power, r.power + (r.partner?.power ?? 0));
  }
});
test('场景文字报告按实际施力对象标注，两组分别报告并以当前段复算差值峰值', () => {
  for (const key of ['A', 'B', 'opposed', 'both']) {
    const t = run(key);
    I.bindPage(t.page, setup());
    const lines = I.describe(t).join('\n');
    assert.equal(lines.includes('A 组外场'), key !== 'B');
    assert.equal(lines.includes('B 组外场'), key !== 'A');
    assert.equal(lines.includes('总外场势能'), ['opposed', 'both'].includes(key));
    if (!['opposed', 'both'].includes(key)) continue;
    const check = () => {
      const { rows, last, first } = E.driveTrace(t);
      const text = I.describe(t).join('\n');
      const maximum = Math.max(...rows.map((r) => Math.abs(r.partner.rms - r.rms)));
      assert.ok(text.includes((last.energy + last.partner.energy).toExponential(4) + ' eV'));
      assert.ok(text.includes('第 ' + first + ' 至 ' + last.frame + ' 步'));
      assert.ok(text.includes(maximum.toExponential(4) + ' Å'));
      assert.ok(text.includes(last.rms.toExponential(4) + ' Å'));
      assert.ok(text.includes(last.partner.rms.toExponential(4) + ' Å'));
    };
    check();
    t.seek(12);
    check();
    t.change('零场', (w) => M.retune(w, [0, 0, 0]));
    t.advance();
    const zero = I.describe(t).join('\n');
    assert.ok(zero.includes('双组零场') && zero.includes('位移重合'));
    assert.ok(!zero.includes('差值绝对值峰值'));
  }
});
test('反向场能量梯度分原子成立，重新调场和归零同时更新两臂', () => {
  const t = run('opposed'),
    w = t.now,
    d = w.chem.drive;
  const energy = () => D.inspectChem(w).drive.energy;
  for (const arm of ['A', 'B']) {
    const part = M.forArm(d, arm),
      r = M.evaluate(w, part);
    for (const [i, a] of r.atoms.entries())
      for (const [j, k] of ['x', 'y', 'z'].entries()) {
        const x = a[k],
          h = 1e-6;
        a[k] = x + h;
        const hi = energy();
        a[k] = x - h;
        const lo = energy();
        a[k] = x;
        near(r.forces[i][j], (lo - hi) / (2 * h), 1e-8);
      }
  }
  t.change('反向', (p) => M.retune(p, [0.01, 0.005, -0.014]));
  const next = t.now.chem.drive;
  assert.deepEqual(next.partner.field, [-0.01, -0.005, 0.014]);
  assert.equal(E.driveTrace(t).last.partner.rms, 0);
  t.change('撤场', (p) => M.retune(p, [0, 0, 0]));
  for (let i = 0; i < 12; i++) t.advance();
  const r = E.driveTrace(t).last;
  assert.equal(r.partner.rms + r.rms + r.partner.peak + r.peak, 0);
  assert.equal(verify(E.motionCSV(t)).count, 13);
});
test('双组逐原子表和历史可往返，拒绝漏组、同原子重复、伪造方向或第二张量', () => {
  for (const key of ['both', 'opposed', 'A']) {
    const t = run(key),
      out = E.motionCSV(t);
    assert.equal(verify(out).count, 46);
    assert.equal(verify(out).target, key);
    t.seek(8);
    assert.equal(verify(E.motionCSV(t)).count, 8);
    t.seek(46);
    assert.equal(E.motionCSV(t), out);
    const copy = new N.Tape(N.restore(JSON.parse(JSON.stringify(N.packet(t)))));
    assert.equal(E.motionCSV(copy), out);
    if (key === 'A') continue;
    const lines = out.trim().split('\n');
    assert.throws(() => verify(lines.filter((s) => !s.includes(',B,')).join('\n')));
    assert.throws(() =>
      verify(out.replaceAll(',' + key + '\n', key === 'both' ? ',opposed\n' : ',both\n')),
    );
    for (const edit of [
      (d) => (d.partner.field[1] *= -1),
      (d) => (d.partner.tensor[0][0] += 1),
      (d) => (d.partner.ids = d.ids.slice()),
      (d) => (d.partner.spin = 3),
      (d) => d.partner.start++,
      (d) => (d.partner.partner = {}),
      (d) => (d.target = 'A'),
    ]) {
      const w = structuredClone(t.now);
      edit(w.chem.drive);
      assert.equal(Q.valid(w), false);
    }
    const w = structuredClone(t.now);
    w.chem.edges = w.chem.edges.filter((e) => !w.chem.drive.partner.ids.includes(e.a));
    D.reconcileChem(w);
    assert.ok(!w.chem.drive);
  }
});
test('不可用的作用对象不会覆盖原先的外场', () => {
  const t = run('B'),
    s = setup(),
    d = structuredClone(t.now.chem.drive);
  assert.throws(() => E.drive(t.now, s, I.probe(s), null, 'bad'));
  assert.deepEqual(t.now.chem.drive, d);
});
