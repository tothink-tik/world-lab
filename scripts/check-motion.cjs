'use strict';
// Recompute electronic structure and integrate the original live scene.
// The read-back module separately verifies exported arithmetic without D.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const I = require('../src/live-isotope');
const E = require('../src/live-electronic');
const L = require('../src/live-chemistry-lab');
const D = require('../src/live-dynamics');
const N = require('../src/live-notebook');
const { verify } = require('./check-field.cjs');
const Q = D.chemistry,
  M = Q.Motion;
const field = [0.015, 0.019, 0.012];
const axes = ['x', 'y', 'z'];
const norm = (v) => Math.hypot(...v);
const near = (x, y, tol, name) =>
  assert.ok(Number.isFinite(x) && Math.abs(x - y) <= tol, name + ' ' + x + ' vs ' + y);

function setup(name, spin) {
  const w = L.scene(name);
  for (let n = 0; n < 150; n++) D.step(w);
  const a = L.specimen(w, 1);
  return I.prepare(
    a,
    { mode: 0, stop: 2100, target: a.atoms.map((o) => Q.Nu.light(o.k)) },
    { source: 'transfer', kind: 'fundamental', pool: 'extended', spin },
  );
}
function energy(w) {
  const out = D.inspectChem(w);
  const U =
    out.energy?.total ??
    out.links
      .concat(out.angles)
      .reduce(
        (s, t) => s + t.V,
        out.repulsion + out.improper + (out.gauge?.energy || 0) + (out.drive?.energy || 0),
      );
  return w.bodies.reduce((s, a) => s + 0.5 * D.mass(a) * (a.vx ** 2 + a.vy ** 2 + a.vz ** 2), U);
}
function gradient(w, h) {
  const r = M.evaluate(w);
  let max = 0;
  for (const [i, a] of r.atoms.entries()) {
    for (const [j, key] of axes.entries()) {
      const q = a[key];
      const diff = (step) => {
        a[key] = q + step;
        const p = M.evaluate(w).energy;
        a[key] = q - step;
        const n = M.evaluate(w).energy;
        a[key] = q;
        return (p - n) / (2 * step);
      };
      // Richardson extrapolation is useful at a nearly collinear snapshot.
      max = Math.max(max, Math.abs(r.forces[i][j] + (4 * diff(h / 2) - diff(h)) / 3));
    }
  }
  return max;
}
function drain(g) {
  let a;
  do a = g.next();
  while (!a.done);
  return a.value;
}
function run(name, spin, frame, steps) {
  const s = setup(name, spin),
    e = I.setProbe(s, { ...s.study.probe, field });
  const p = N.page(name, s.w);
  p.isotopeStudy = s.study;
  p.structureTab = 'isotope';
  const t = new N.Tape(p);
  for (let i = 0; i < frame; i++) t.advance();
  const snap = frame === 506 ? drain(I.snapshotTask(t.now, s)) : null;
  const baseline = structuredClone(t.now);
  t.change('加场', (w) => E.drive(w, s, e, snap));
  assert.equal(t.now.chem.drive.source, snap?.frame ?? null);
  assert.ok(Q.valid(t.now));
  const off = structuredClone(t.now);
  M.retune(off, [0, 0, 0]);
  const E0 = energy(t.now),
    free0 = energy(baseline);
  let error = 0,
    drift = 0,
    freeDrift = 0,
    net = 0,
    gap = 0,
    peak = 0,
    count = 0;
  let short;
  for (let i = 0; i <= steps; i++) {
    const w = t.now,
      r = M.evaluate(w);
    assert.ok(r, name + ' 第 ' + i + ' 步脱离外场');
    net = Math.max(net, norm(r.net));
    gap = Math.max(gap, r.torqueGap);
    peak = Math.max(peak, r.peak);
    drift = Math.max(drift, Math.abs(energy(w) - E0));
    freeDrift = Math.max(freeDrift, Math.abs(energy(baseline) - free0));
    if (!(i % 50) || i === 10) {
      error = Math.max(error, gradient(w, snap ? 1e-6 : 1e-5));
      count += r.atoms.length * 3;
      const row = E.driveTrace(t).last;
      for (const member of row.members) {
        const b = D.byId(baseline, member.id);
        assert.deepEqual(
          member.free,
          axes.map((k) => b[k]),
        );
        assert.deepEqual(
          member.freeVelocity,
          axes.map((k) => b['v' + k]),
        );
      }
      assert.deepEqual(off.bodies, baseline.bodies, '零场对照');
      if (!i) assert.equal(row.rms, 0);
    }
    if (i === 10 && name === 'methylene') short = E.motionCSV(t);
    if (i < steps) {
      t.advance();
      D.step(baseline);
      D.step(off);
    }
  }
  const { last } = E.driveTrace(t),
    csv = E.motionCSV(t);
  assert.deepEqual(verify(csv), { kind: '受力轨迹', count: steps + 1 });
  t.seek(frame + 10);
  assert.equal(E.driveTrace(t).rows.length, 11);
  t.seek(frame + steps);
  assert.equal(E.motionCSV(t) === csv, true, '回溯重算');
  const copy = new N.Tape(N.restore(JSON.parse(JSON.stringify(N.packet(t)))));
  assert.equal(E.motionCSV(copy) === csv, true, '存档重算');
  const row = [
    s.arms[1].model.formula,
    last.method,
    frame,
    frame + steps,
    last.source ?? 'equilibrium',
    ...field,
    last.rms,
    peak,
    net,
    gap,
    count,
    error,
    drift,
    freeDrift,
  ];
  console.log(row.join(','));
  assert.ok(peak > 1e-7 && last.rms > 1e-7, name + ' 对照轨迹没有分开');
  near(net, 0, 1e-10, '中性合力');
  near(gap, 0, 1e-9, '转矩');
  near(error, 0, 1e-9, '外场势能负梯度');
  near(drift, 0, 5e-7, '含场总能漂移');
  near(freeDrift, 0, 5e-7, '无场总能漂移');
  return { row, short, csv };
}
// Match a native export to one of the documented experiments before
// comparing every atom, component and time step. Numeric precision may
// differ between the browser and Node; labels and row order may not.
function readTrace(text) {
  const [header, ...rows] = text
    .replace(/^\uFEFF/, '')
    .trim()
    .split(/\r?\n/)
    .map((l) => l.split(','));
  const get = (k) => rows[0][header.indexOf(k)];
  const id = [
    get('control_start'),
    get('tensor_source'),
    get('dipole_method'),
    ...rows.slice(0, +get('atom_count')).map((r) => r[header.indexOf('element')]),
  ].join('/');
  return { header, rows, id };
}
function compareTrace(observed, expected) {
  const a = readTrace(observed),
    b = readTrace(expected);
  assert.equal(a.id, b.id, '试样、初始帧、张量来源或偶极算法不同');
  assert.deepEqual(a.header, b.header);
  assert.equal(a.rows.length, b.rows.length, '请从同一帧开始积分 650 步');
  const maximum = {};
  for (const [i, row] of a.rows.entries()) {
    assert.equal(row.length, b.rows[i].length);
    for (const [j, x] of row.entries()) {
      const y = b.rows[i][j],
        key = a.header[j];
      if (j < 10 || !Number.isFinite(+y) || !y) {
        assert.equal(x, y, key);
        continue;
      }
      assert.ok(x.trim() && Number.isFinite(+x), key);
      maximum[key] = Math.max(maximum[key] ?? 0, Math.abs(+x - +y));
      near(
        +x,
        +y,
        key.startsWith('field_') && key.endsWith('_V_A') ? 1e-12 : 1e-8,
        '第 ' + (i + 2) + ' 行 ' + key,
      );
    }
  }
  const worst = (prefix) =>
    Math.max(
      ...Object.entries(maximum)
        .filter(([k]) => k.startsWith(prefix))
        .map(([, v]) => v),
    );
  return {
    rows: a.rows.length,
    position_A: worst('position_'),
    force_eV_A: worst('force_'),
    rms_A: maximum.rms_A,
    charge_e: maximum.effective_charge_e,
  };
}
function main(args) {
  const write = args.includes('--write');
  assert.ok(!write || args.length === 1, '--write 不能与复验文件同时使用');
  const checks = write
    ? []
    : args.map((file) => {
        const text = fs.readFileSync(file, 'utf8');
        assert.deepEqual(
          verify(text),
          { kind: '受力轨迹', count: 651 },
          '请提供场力示例的完整 651 帧 CSV',
        );
        return { name: path.basename(file), text, id: readTrace(text).id };
      });
  const rows = [
    'formula,dipole_method,start,end,tensor_source,field_x_V_A,field_y_V_A,field_z_V_A,final_rms_A,max_atom_force_eV_A,max_net_eV_A,max_torque_gap_eV,gradient_count,max_gradient_gap_eV_A,max_energy_drift_eV,max_free_drift_eV',
  ];
  let fixture;
  for (const [name, spin, frame] of [
    ['methylene', 1, 1],
    ['nitrogen', 0, 1],
    ['water', 0, 1],
    ['carbon', 0, 1],
    ['carbon', 0, 506],
  ]) {
    const { row, short, csv } = run(name, spin, frame, 650);
    if (checks.length) {
      const id = readTrace(csv).id;
      for (const file of checks)
        if (id === file.id) {
          console.log(file.name, '与独立复算的最大差', compareTrace(file.text, csv));
          file.done = true;
        }
    }
    rows.push(row.join(','));
    if (short) fixture = short;
  }
  for (const c of checks)
    assert.ok(c.done, '未匹配场力示例 ' + c.name + '，其他条件请使用 check:field');
  const dir = path.join(__dirname, '..', 'examples');
  for (const [key, content] of [
    ['motion', rows.join('\n') + '\n'],
    ['motion-trace', fixture],
  ]) {
    const file = path.join(dir, 'World-Lab-v0.28-' + key + '.csv');
    if (write) fs.writeFileSync(file, content);
    else {
      const ref = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
      if (key === 'motion-trace') assert.equal(verify(ref.join('\n')).count, 11);
      const rows = content.trim().split('\n');
      assert.equal(rows.length, ref.length);
      for (const [i, line] of rows.entries()) {
        const old = ref[i].split(','),
          current = line.split(',');
        assert.equal(current.length, old.length);
        for (const [j, v] of current.entries()) {
          if (!i || !v || !Number.isFinite(+v)) assert.equal(v, old[j]);
          else near(+v, +old[j], 1e-8, '样本 ' + i + ' 列 ' + j);
        }
      }
    }
  }
  console.log('5 组 × 651 帧的场力、无场对照、回溯、存档与逐原子 CSV 复验通过。');
}
module.exports = { compareTrace };
if (require.main === module) main(process.argv.slice(2));
