'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics');
const L = require('../src/live-chemistry-lab');
const E = require('../src/live-electronic');
const N = require('../src/live-notebook');
const { verify } = require('../scripts/check-field.cjs');
const fs = require('node:fs'),
  path = require('node:path');
const Q = D.chemistry,
  M = Q.Motion;
const axes = ['x', 'y', 'z'],
  field = [0.012, -0.017, 0.011];
const coord = (a) => axes.map((k) => a[k]);
const near = (x, y, tol = 1e-10) => assert.ok(Math.abs(x - y) < tol, x + ' vs ' + y);
const rms = (rows) => Math.hypot(...rows.flat());
function prepare(linear = false) {
  const t = new N.Tape(N.page('电场', L.scene(linear ? 'carbon' : 'water')));
  for (let i = 0; i < 150; i++) t.advance();
  t.change('受力', (w) => {
    const ref = w.bodies.map(coord);
    if (linear) {
      ref[0] = [0, 0.0008, 0];
      ref[1] = [-1.16, 0, 0];
      ref[2] = [1.16, 0, 0];
      for (const [i, a] of w.bodies.entries()) [a.x, a.y, a.z] = ref[i];
    }
    M.configure(w, {
      ids: w.bodies.map((a) => a.id),
      kinds: w.bodies.map((a) => a.k),
      ref,
      source: w.frame,
      q: linear ? [0.9, -0.45, -0.45] : [-0.4, 0.2, 0.2],
      permanent: linear ? [0, 0.00165, 0] : [0, 0, 1.6],
      tensor: linear
        ? [
            [4, 0.0003, 0],
            [0.0003, 1.89, 0],
            [0, 0, 1.889999],
          ]
        : [
            [1.4, 0.1, 0],
            [0.1, 1.5, 0.08],
            [0, 0.08, 1.6],
          ],
      field,
      spin: 1,
      method: 'diffuse',
    });
  });
  return t;
}

test('分量级受力进入积分器，关闭或设为零场恢复原计算，反向保留诱导项', () => {
  const t = prepare(),
    w = t.now,
    off = structuredClone(w),
    zero = structuredClone(w),
    rev = structuredClone(w);
  M.configure(off, null);
  M.retune(zero, [0, 0, 0]);
  M.retune(
    rev,
    field.map((v) => -v),
  );
  const r = M.evaluate(w),
    back = M.evaluate(rev);
  const on = D.inspectChem(w),
    free = D.inspectChem(off);
  near(back.inducedEnergy, r.inducedEnergy);
  near(back.permanentEnergy, -r.permanentEnergy);
  assert.ok(rms(r.forces) > 1e-3);
  assert.ok(rms(r.forces.map((v, i) => v.map((x, j) => x + back.forces[i][j]))) > 1e-8);
  for (const [i, a] of w.bodies.entries())
    for (const [j, k] of axes.entries()) {
      near(on.forces.get(a)[k] - free.forces.get(off.bodies[i])[k], r.forces[i][j]);
    }
  for (let i = 0; i < 15; i++) {
    t.advance();
    D.step(off);
    D.step(zero);
  }
  assert.deepEqual(zero.bodies, off.bodies);
  assert.ok(E.driveTrace(t).last.rms > 1e-7);
  assert.notDeepEqual(t.now.bodies, off.bodies);
});
test('极小弯曲穿过直线时势能光滑，力、转矩和实验室坐标变换相容', () => {
  const w = prepare(true).now,
    d = w.chem.drive,
    a = w.bodies[0];
  const start = M.evaluate(w);
  for (const i of [0, 1, 2]) near(start.permanent[i], d.permanent[i]);
  const lin = [];
  for (const bend of [-0.001, -1e-9, 0, 1e-9, 0.0008, 0.001]) {
    a.y = bend;
    const r = M.evaluate(w);
    near(r.torqueGap, 0, 1e-12);
    assert.ok(r.peak < 0.03);
    if (Math.abs(bend) < 1e-8) lin.push(r.forces.flat());
    for (const [i, atom] of r.atoms.entries())
      for (const [j, k] of axes.entries()) {
        const x = atom[k],
          h = 1e-7;
        atom[k] = x + h;
        const high = M.evaluate(w).energy;
        atom[k] = x - h;
        const low = M.evaluate(w).energy;
        atom[k] = x;
        near(r.forces[i][j], (low - high) / (2 * h), 1e-9);
      }
  }
  for (const v of lin) v.forEach((x, i) => near(x, lin[1][i], 1e-8));
  const r = M.evaluate(w);
  for (const b of w.bodies) [b.x, b.y, b.z] = [3 + b.z, b.x - 7, b.y + 5];
  M.retune(w, [field[2], field[0], field[1]]);
  const rot = M.evaluate(w);
  near(r.energy, rot.energy);
  for (const [i, v] of r.forces.entries()) v.forEach((x, j) => near(x, rot.forces[i][(j + 1) % 3]));
});

test('调场分段、时间回溯及停止施力共享同一个可复算的世界', () => {
  const t = prepare();
  for (let i = 0; i < 55; i++) t.advance();
  const original = E.motionCSV(t);
  t.change('反向', (w) =>
    M.retune(
      w,
      field.map((x) => -x),
    ),
  );
  assert.equal(E.driveTrace(t).last.rms, 0);
  for (let i = 0; i < 30; i++) t.advance();
  const csv = E.motionCSV(t);
  assert.equal(verify(csv).count, 31);
  t.seek(204);
  assert.equal(E.driveTrace(t).first, 150);
  assert.equal(
    E.motionCSV(t),
    original
      .trim()
      .split('\n')
      .slice(0, -3)
      .map((l, i) => (i ? l.replace(/^150,205,/, '150,204,') : l))
      .join('\n') + '\n',
  );
  t.seek(235);
  assert.equal(E.motionCSV(t) === csv, true);
  t.change('零场', (w) => M.retune(w, [0, 0, 0]));
  for (let i = 0; i < 2403; i++) t.advance();
  const { first, rows } = E.driveTrace(t);
  assert.equal(first, 2635);
  assert.equal(rows.length, 4);
  assert.equal(rows[3].rms, 0);
  t.change('关闭', (w) => M.configure(w, null));
  assert.equal(E.driveTrace(t), null);
  assert.throws(() => E.motionCSV(t));
});
test('断键、越界场与伪造的张量或原子集合不能残留施力', () => {
  const t = prepare();
  const w = t.now;
  assert.ok(Q.valid(w));
  for (const edit of [
    (d) => (d.ids[0] = d.ids[1]),
    (d) => (d.kinds[0] = 'h'),
    (d) => (d.q[0] += 1),
    (d) => (d.tensor[1][2] = 45),
    (d) => (d.tensor[2][2] = -1),
    (d) => (d.field[0] = 0.021),
    (d) => (d.start = w.frame + 1),
    (d) => (d.source = w.frame + 1),
    (d) => d.links.pop(),
    (d) => (d.method = 'bogus'),
  ]) {
    const fake = structuredClone(w);
    edit(fake.chem.drive);
    assert.equal(Q.valid(fake), false);
  }
  for (const f of [[0.021, 0, 0], [NaN, 0, 0], null, [1], ['0', 0, 0]])
    assert.throws(() => M.retune(w, f));
  w.chem.edges.pop();
  D.reconcileChem(w);
  assert.equal(w.chem.drive, undefined);
});
test('独立复验受力 CSV 拒绝缺行、混场、篡改力、坐标、能量和功率', () => {
  const csv = fs.readFileSync(
    path.resolve(__dirname, '../examples/World-Lab-v0.28-motion-trace.csv'),
    'utf8',
  );
  const rows = csv.trim().split(/\r?\n/);
  assert.deepEqual(verify(csv), { kind: '受力轨迹', count: 11 });
  assert.throws(() => verify(rows.slice(0, -1).join('\n')));
  const { compareTrace } = require('../scripts/check-motion.cjs');
  assert.equal(compareTrace(csv, csv).rows, 33);
  const wrong = rows.slice();
  const altered = wrong[5].split(',');
  // A later control velocity cannot be checked by instantaneous moment
  // identities alone. An independent integration must catch a changed value.
  altered[rows[0].split(',').indexOf('control_velocity_x_A_fs')] = 0.1;
  wrong[5] = altered.join(',');
  assert.throws(() => compareTrace(wrong.join('\n'), csv), /control_velocity_x_A_fs/);
  for (const col of [
    'frame',
    'atom_id',
    'position_x_A',
    'force_z_eV_A',
    'control_x_A',
    'velocity_z_A_fs',
    'field_y_V_A',
    'permanent_energy_eV',
    'induced_energy_eV',
    'power_eV_fs',
    'torque_y_eV',
    'rms_A',
    'effective_charge_e',
  ]) {
    const at = rows[0].split(',').indexOf(col);
    assert.ok(at >= 0, col);
    const bad = rows.slice(),
      cells = bad[6].split(',');
    cells[at] = +cells[at] + 0.1;
    bad[6] = cells.join(',');
    assert.throws(() => verify(bad.join('\n')), col);
  }
});
