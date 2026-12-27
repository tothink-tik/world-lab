'use strict';
// Standalone read-back of the four v0.27 exports. Import the simulator only
// when building a regression experiment, never to check a supplied file.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { hypot, atan2, PI, abs } = Math;
const F = 4.803204713 / (27.211386245981 * 0.529177210544); // Å³·V/Å -> D
const dim = ['x', 'y', 'z'];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
function num(v, name) {
  assert.ok(
    (typeof v === 'string' ? v.trim().length > 0 : typeof v === 'number') && Number.isFinite(+v),
    '缺少有效数值 ' + name,
  );
  return Number(v);
}
function same(a, b, name, tol = 1e-8) {
  assert.ok(
    abs(num(a, name) - b) <= tol * Math.max(1, abs(b)),
    name + ' 不一致 (' + a + ' / ' + b + ')',
  );
}
function xyz(v, name) {
  assert.ok(Array.isArray(v) && v.length === 3, name + ' 应有三个分量');
  return [0, 1, 2].map((i) => num(v[i], name));
}
const vector = (r, p, s = '_D') => dim.map((c) => num(r[p + '_' + c + s], p + '_' + c + s));
const theta = (a, b) => (atan2(hypot(...cross(a, b)), abs(dot(a, b))) * 180) / PI;
function checkTensor(T) {
  assert.ok(Array.isArray(T) && T.length === 3, '需要 3×3 张量');
  for (let i = 0; i < 3; i++) {
    xyz(T[i], '极化张量');
    for (let j = 0; j < i; j++) same(T[i][j], T[j][i], '张量对称性');
  }
  const [a, b, c] = T;
  assert.ok(a[0] > 0 && a[0] * b[1] > a[1] * b[0] && dot(cross(a, b), c) > 0, '极化张量非正定');
}
function checkResponse(f, mu, d, total, T = null) {
  f = xyz(f, '外场');
  mu = xyz(mu, '永久偶极');
  d = xyz(d, '诱导偶极');
  total = xyz(total, '总偶极');
  assert.ok(
    f.every((x) => abs(x) <= 0.02 + 1e-12),
    '有电场分量越界',
  );
  if (T) checkTensor(T);
  for (let i = 0; i < 3; i++) {
    same(total[i], mu[i] + d[i], '总偶极 ' + dim[i], 1e-9);
    if (T) same(d[i], F * dot(T[i], f), '诱导偶极 ' + dim[i], 1e-10);
  }
}
function fieldRow(r) {
  const n = vector(r, 'axis', ''),
    f = vector(r, 'field', '_V_A'),
    d = vector(r, 'induced');
  const T = dim.map((i) => dim.map((j) => num(r['alpha_' + i + j + '_A3'], 'alpha_' + i + j)));
  checkResponse(f, vector(r, 'permanent'), d, vector(r, 'total'), T);
  const m = hypot(...f),
    l = hypot(...d);
  same(hypot(...n), 1, '轴向归一');
  same(r.field_V_A, m, '场强', 1e-11);
  same(r.induced_D, l, '诱导偶极模', 1e-10);
  const frame = num(r.frame, '帧号');
  assert.ok(Number.isInteger(frame) && frame >= 0, '帧号无效');
  if (r.tensor_source !== 'equilibrium') {
    const source = num(r.tensor_source, '张量来源');
    assert.ok(Number.isInteger(source) && source >= 0 && source <= frame, '张量帧号无效');
  }
  assert.ok(num(r.rmsd_A, 'RMSD') >= 0, '位置偏差不能为负数');
  if (r.axis_type === 'linear') {
    const p = num(r.alpha_parallel_A3, '轴向分量'),
      q = num(r.alpha_transverse_A3, '横向分量');
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++)
        same(T[i][j], (i === j ? q : 0) + (p - q) * n[i] * n[j], '轴对称张量');
  } else {
    assert.ok(
      r.axis_type === 'atom_pair' && r.atom_from && r.atom_to && r.atom_from !== r.atom_to,
      '缺少调场端点',
    );
    assert.ok(
      r.alpha_parallel_A3 === '' && r.alpha_transverse_A3 === '',
      '非线性构型不应填对称轴分量',
    );
  }
  const k = ['X', 'Y', 'Z'].indexOf(r.azimuth_zero);
  assert.ok(k >= 0 && abs(n[k]) <= Math.min(...n.map(abs)) + 1e-10, '方位基准错误');
  const z = dot(n, f);
  same(r.axis_sign, abs(z) > 1e-10 * m ? Math.sign(z) : 0, '轴向符号');
  if (m === 0) {
    assert.ok(
      ['angle_deg', 'projection_D', 'deflection_deg', 'alpha_along_field_A3', 'azimuth_deg'].every(
        (key) => r[key] === '',
      ),
      '零场方向或投影应为空',
    );
    return;
  }
  const angle = theta(n, f);
  same(r.angle_deg, angle, '电场与轴夹角');
  same(r.deflection_deg, theta(d, f), '偏转角');
  same(r.projection_D, dot(d, f) / m, '沿场投影', 1e-10);
  same(r.alpha_along_field_A3, dot(d, f) / (F * m * m), '沿场极化率');
  if (hypot(...cross(n, f)) > 1e-10 * m) {
    const e = n.map((x, i) => Number(i === k) - n[k] * x);
    const phi = (atan2(dot(cross(n, e), f), dot(e, f)) * 180) / PI;
    const diff = abs(num(r.azimuth_deg, '方位角') - phi);
    assert.ok(Math.min(diff, abs(360 - diff)) < 1e-5, '方位角不一致');
  } else assert.equal(r.azimuth_deg, '', '轴向场的方位角应为空');
}

function sampleRow(r) {
  const mu = vector(r, 'mu'),
    f = vector(r, 'field', '_V_A');
  same(r.mu_D, hypot(...mu), '永久偶极模');
  if (r.alpha_A3 === '') {
    assert.ok(
      dim.every((i) => r['induced_' + i + '_D'] === '' && r['total_' + i + '_D'] === ''),
      '缺少稳定张量时应留空',
    );
    return;
  }
  checkResponse(f, mu, vector(r, 'induced'), vector(r, 'total'));
}
function traceMean(T) {
  return (T[0][0] + T[1][1] + T[2][2]) / 3;
}
function snapshot(s) {
  assert.equal(s.version, 'world-lab/electronic-frame-1', '不是电子态帧 JSON');
  assert.equal(s.units.electricField, 'V/angstrom');
  assert.equal(s.units.polarizability, 'angstrom^3');
  assert.equal(s.units.dipole, 'D');
  const { tensor, induced, permanent, total, magnitude } = s.field;
  same(magnitude, hypot(...xyz(permanent, '永久偶极')), '永久偶极模');
  if (!tensor) {
    assert.ok(induced === null && total === null && s.alpha.predicted === null, '张量缺失');
    return;
  }
  checkResponse(s.probe.field, permanent, induced, total, tensor);
  same(s.alpha.predicted, traceMean(tensor), '平均极化率');
}
function prepared(rows) {
  const values = new Map(rows.map((r) => [r.property, r.predicted]));
  const read = (name) => {
    const v = dim.map((c) => num(values.get(name + '_' + c), name + '_' + c));
    same(values.get(name + '_norm'), hypot(...v), name + ' 模');
    return v;
  };
  const f = read('field'),
    p = read('mu_permanent');
  const tensor = rows.filter((r) => r.property.startsWith('tensor_'));
  if (!tensor.length) {
    assert.ok(!values.has('mu_induced_norm') && !values.has('mu_total_norm'), '缺失张量');
    return;
  }
  assert.equal(tensor.length, 9, '张量分量不全');
  const T = dim.map((i) => dim.map((j) => num(values.get('tensor_' + i + j), 'tensor_' + i + j)));
  checkResponse(f, p, read('mu_induced'), read('mu_total'), T);
}
// Only the native exports are accepted. These column sets contain no
// comma-bearing text or user-editable strings.
function parseCSV(text) {
  const [top, ...lines] = text
    .replace(/^\uFEFF/, '')
    .trimEnd()
    .split(/\r?\n/);
  const keys = top.split(',');
  assert.equal(new Set(keys).size, keys.length, 'CSV 表头重复');
  assert.ok(lines.length, 'CSV 没有记录');
  return lines.map((line, i) => {
    const values = line.split(',');
    assert.equal(values.length, keys.length, 'CSV 第 ' + (i + 2) + ' 行列数不符');
    return Object.fromEntries(keys.map((key, j) => [key, values[j]]));
  });
}
function verify(text) {
  text = text.replace(/^\uFEFF/, '');
  if (text.trimStart().startsWith('{')) {
    snapshot(JSON.parse(text));
    return { kind: '电子态帧', count: 1 };
  }
  const rows = parseCSV(text);
  const first = rows[0];
  if ('property' in first) {
    prepared(rows);
    return { kind: '平衡构型', count: 1 };
  }
  const field = 'tensor_source' in first;
  assert.ok(field || 'dipole_method' in first, '请使用 v0.27 的调场、电子态或采样导出');
  for (const [i, r] of rows.entries()) {
    try {
      (field ? fieldRow : sampleRow)(r);
    } catch (e) {
      throw new Error('第 ' + (i + 2) + ' 行 ' + e.message);
    }
  }
  return { kind: field ? '调场记录' : '取样记录', count: rows.length };
}
module.exports = { verify };

function experiment() {
  const X = require('../src/live-electronic.js');
  const D = require('../src/live-dynamics.js');
  const L = require('../src/live-chemistry-lab.js');
  const I = require('../src/live-isotope.js');
  function advance(w, n) {
    for (let k = 0; k < n; k++) D.step(w);
    return w;
  }
  const all = [];
  for (const [scene, frame] of [
    ['nitrogen', 2100],
    ['carbon', 506],
  ]) {
    const sample = L.specimen(advance(L.scene(scene), 150), 1);
    const config = {
      source: 'transfer',
      kind: 'fundamental',
      spin: 0,
      pool: 'extended',
      vary: 'joint',
    };
    const setup = I.prepare(
      sample,
      { target: sample.atoms.map((a) => D.chemistry.Nu.light(a.k)), mode: 0, stop: 2100 },
      config,
    );
    const w = advance(structuredClone(setup.w), frame);
    const task = I.snapshotTask(w, setup);
    let step;
    do step = task.next();
    while (!step.done);
    const shot = step.value;
    verify(JSON.stringify(shot));
    verify(X.traceCSV(X.appendReading([], shot)));
    verify(X.csv(I.summarize(setup, { rows: [], edited: null }, false)));
    const rows = [];
    for (const snapshot of [null, shot]) {
      const pose = X.oriented(w, setup, I.probe(setup), snapshot);
      const record = (field) =>
        assert.ok(X.recordField(rows, w, setup, I.setProbe(setup, { field }), snapshot));
      for (let t = 0; t <= 90; t += 15) record(X.angleProbe(pose.axis, [0, 0, 0], t, 0, 0.005));
      record(X.angleProbe(pose.axis, [0, 0, 0], 90, 90, 0.005));
      const oblique = X.angleProbe(pose.axis, [0, 0, 0], 34.5, 125.4, 0.006);
      record(oblique);
      record(oblique.map((x) => -x));
      record([0, 0, 0]);
    }
    assert.equal(rows.length, 22);
    assert.ok(rows.slice(11).every((r) => r.source === frame));
    assert.equal(!!rows.at(-1).line, scene === 'carbon');
    const report = verify(X.fieldCSV(rows));
    console.log(
      shot.formula,
      '第',
      frame,
      '步',
      report.count,
      '个场设置，已核对平衡构型、现场取样与三维响应',
    );
    all.push(...rows);
  }
  return X.fieldCSV(all);
}
function main(args) {
  if (!args.length || (args.length === 1 && args[0] === '--write')) {
    const file = path.join(__dirname, '../examples/World-Lab-v0.27-field.csv');
    const text = experiment();
    verify(text);
    if (args[0] === '--write') fs.writeFileSync(file, text);
    const stored = fs.readFileSync(file, 'utf8');
    const report = verify(stored);
    const old = parseCSV(stored),
      now = parseCSV(text);
    assert.equal(old.length, now.length);
    old.forEach((row, i) => {
      assert.deepEqual(Object.keys(row), Object.keys(now[i]));
      for (const [key, v] of Object.entries(row)) {
        const r = now[i][key];
        if (v === r) continue;
        if (v !== '' && r !== '' && Number.isFinite(+r) && Number.isFinite(+v))
          same(r, +v, key, 1e-7);
        else assert.equal(v, r, key + ' 第 ' + (i + 2) + ' 行发生变化');
      }
    });
    console.log('调场导出复验通过，共', report.count, '条。');
    return;
  }
  for (const file of args) {
    const info = verify(fs.readFileSync(file, 'utf8'));
    console.log(path.basename(file), info.kind, info.count, '通过');
  }
}
if (require.main === module) main(process.argv.slice(2));
