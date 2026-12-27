'use strict';
// Standalone read-back of the field and trajectory exports. Import the simulator only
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
  if ('active_moment_S2' in r) {
    if (r.dipole_method === 'cluster') same(r.active_moment_S2, 0, '限制性参考自旋', 1e-9);
    if (r.dipole_method === 'pair') {
      same(r.active_moment_S2, r.pair_S2, '电子对自旋');
      same(r.active_moment_S2, 0, '单重态自旋', 1e-9);
    }
    if (r.dipole_method === 'mixed' || r.dipole_method === 'dual')
      same(r.active_moment_S2, r.broken_S2, '低自旋对照');
    if (r.alpha_A3 !== '') assert.ok(num(r.tensor_mean_A3, '张量均值') > 0);
  }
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
  if (s.field.method === 'cluster') {
    const a = s.dipole.weak.expanded,
      b = s.dipole.refined.half;
    same(s.dipole.refined.referenceS2, 0, '限制性参考自旋', 1e-9);
    same(s.field.momentS2, 0, '当前参考自旋', 1e-9);
    same(b.step, a.step / 2, '半步长', 1e-12);
    same(s.dipole.refined.delta, hypot(...a.vector.map((x, i) => x - b.vector[i])), '步长差');
    for (const j of [0, 1, 2])
      same(permanent[j], (4 * b.vector[j] - a.vector[j]) / 3, '永久偶极外推');
  }
  if ('momentS2' in s.field && s.field.method === 'pair') {
    same(s.field.momentS2, 0, '单重态自旋', 1e-9);
    same(s.dipole.pair.s2, s.field.momentS2, '当前电子对');
    same(s.dipole.pair.maxS2, 0, '正负场自旋', 1e-9);
    same(
      s.field.momentAtoms.reduce((total, a) => total + num(a.charge, '原子电荷'), 0),
      0,
      '电子对电荷守恒',
      1e-8,
    );
  }
  same(magnitude, hypot(...xyz(permanent, '永久偶极')), '永久偶极模');
  if (!tensor) {
    assert.ok(induced === null && total === null && s.alpha.predicted === null, '张量缺失');
    return;
  }
  checkResponse(s.probe.field, permanent, induced, total, tensor);
  same(s.field.tensorMean ?? s.alpha.predicted, traceMean(tensor), '平均极化率');
}
function prepared(rows) {
  const values = new Map(rows.map((r) => [r.property, r.predicted]));
  // Optional in legacy exports, mandatory as a complete group when present.
  const requireGroup = (keys, name) => {
    if (!keys.some((k) => values.has(k))) return;
    for (const k of keys)
      assert.equal(rows.filter((r) => r.property === k).length, 1, name + ' 缺失或重复 ' + k);
  };
  requireGroup(
    ['cluster_richardson', 'cluster_half', 'cluster_full', 'cluster_reference_S2'],
    '双步长',
  );
  requireGroup(['dual_curvature', 'dual_tensor'], '双基组');
  requireGroup(['dual_transverse', 'dual_parallel'], '方向分量');
  if (values.has('dual_parallel')) assert.ok(values.has('dual_tensor'), '方向分量缺少张量');
  if (rows.some((r) => r.property === 'active_moment' && r.source === 'cluster'))
    assert.ok(values.has('cluster_richardson'), '所选偶极缺少双步长记录');
  const read = (name) => {
    const v = dim.map((c) => num(values.get(name + '_' + c), name + '_' + c));
    same(values.get(name + '_norm'), hypot(...v), name + ' 模');
    return v;
  };
  const f = read('field'),
    p = read('mu_permanent');
  if (values.has('cluster_richardson')) {
    const row = rows.find((r) => r.property === 'cluster_richardson');
    const full = num(values.get('cluster_full'), '全步长');
    const half = num(values.get('cluster_half'), '半步长');
    const delta = num(row.other_donors_only, '步长差');
    assert.ok(delta >= 0 && delta < 0.005, '扩展耦合簇步长未收敛');
    // The norm of (4 b - a)/3 can be checked without component rounding.
    same(
      row.predicted,
      Math.sqrt((12 * half ** 2 - 3 * full ** 2 + 4 * delta ** 2) / 9),
      '双步长外推',
    );
    same(values.get('cluster_reference_S2'), 0, '限制性自旋', 1e-9);
    if (rows.some((r) => r.property === 'active_moment' && r.source === 'cluster')) {
      same(hypot(...p), +row.predicted, '已选的耦合簇偶极');
      same(values.get('active_moment'), +row.predicted, '耦合簇读数');
      same(
        values.get('active_moment_S2'),
        +values.get('cluster_reference_S2'),
        '受限参考自旋',
        1e-9,
      );
    }
  }
  const tensor = rows.filter((r) => r.property.startsWith('tensor_'));
  if (!tensor.length) {
    assert.ok(
      !values.has('mu_induced_norm') && !values.has('mu_total_norm') && !values.has('dual_tensor'),
      '缺失张量',
    );
    return;
  }
  assert.equal(tensor.length, 9, '张量分量不全');
  const T = dim.map((i) => dim.map((j) => num(values.get('tensor_' + i + j), 'tensor_' + i + j)));
  checkResponse(f, p, read('mu_induced'), read('mu_total'), T);
  if (values.has('field_tensor_mean'))
    same(values.get('field_tensor_mean'), traceMean(T), '电子态张量均值');
  if (values.has('dual_tensor')) {
    const row = rows.find((r) => r.property === 'dual_tensor');
    const curv = rows.find((r) => r.property === 'dual_curvature');
    const weight = num(row.other_donors_only, '张量权重');
    assert.ok(weight >= 0 && weight <= 1);
    const prior = num(row.raw, '原张量均值');
    const target = (prior + num(curv.raw, '第一曲率') + num(curv.predicted, '第二曲率')) / 3;
    same(row.predicted, prior + weight * (target - prior), '双基组均值');
    same(traceMean(T), +row.predicted, '双基组张量');
    if (values.has('dual_parallel')) {
      const a = num(values.get('dual_parallel'), '沿轴分量');
      const b = num(values.get('dual_transverse'), '横向分量');
      same(traceMean(T), (a + 2 * b) / 3, '沿轴与横向分量');
      same(
        T.flat().reduce((s, x) => s + x * x, 0),
        a * a + 2 * b * b,
        '张量二次不变量',
      );
    }
  }
  if (
    values.has('active_moment_S2') &&
    values.has('pair_S2') &&
    rows.some((r) => r.property === 'active_moment' && Object.values(r).includes('pair'))
  ) {
    same(values.get('active_moment_S2'), values.get('pair_S2'), '单重态有效自旋');
    same(values.get('active_moment_S2'), 0, '单重态自旋', 1e-9);
    for (const k of ['pair_max_S2', 'pair_augDZ_max_S2'])
      if (values.has(k)) same(values.get(k), 0, '正负场自旋', 1e-9);
  }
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
// This reader deliberately does not import the motion model. Independently
// cross-check the per-atom rows against the laboratory energy and torque.
function checkMotion(rows) {
  const first = rows[0],
    N = num(first.atom_count, '原子数'),
    start = num(first.control_start, '起点'),
    end = num(first.control_end, '终点');
  assert.ok(Number.isSafeInteger(N) && N >= 2 && N <= 10, '原子数无效');
  assert.ok(
    Number.isSafeInteger(start) &&
      Number.isSafeInteger(end) &&
      start >= 0 &&
      end >= start &&
      end - start <= 2400,
    '对照起止点无效',
  );
  assert.equal(rows.length, N * (end - start + 1), '轨迹行数不符');
  const x = first.tensor_source;
  assert.ok(
    x === 'equilibrium' || (Number.isSafeInteger(num(x, '来源')) && +x >= 0 && +x <= start),
    '张量来源无效',
  );
  assert.ok(
    ['pair', 'compact', 'diffuse', 'mixed', 'dual', 'cluster'].includes(first.dipole_method),
    '偶极算法无效',
  );
  const add = (a, b) => a.map((v, j) => v + b[j]),
    sub = (a, b) => a.map((v, j) => v - b[j]),
    scale = (a, c) => a.map((v) => v * c);
  const nrm = (a) => hypot(...a),
    zero = [0, 0, 0];
  const keys = [
    'tensor_source',
    'dipole_method',
    'control_start',
    'control_end',
    'atom_count',
    'atom_id',
    'element',
    'effective_charge_e',
  ];
  const shared = [
    'field_energy_eV',
    'permanent_energy_eV',
    'induced_energy_eV',
    'power_eV_fs',
    'net_force_eV_A',
    'torque_residual_eV',
    'rms_A',
  ];
  const field = vector(first, 'field', '_V_A');
  assert.ok(
    field.every((v) => Math.abs(v) <= 0.02),
    '电场越界',
  );
  const ids = new Set();
  for (const row of rows.slice(0, N)) {
    const id = num(row.atom_id, '原子编号');
    assert.ok(
      Number.isSafeInteger(id) &&
        id > 0 &&
        !ids.has(id) &&
        ['c', 'h', 'o', 'n'].includes(row.element),
      '无效原子',
    );
    ids.add(id);
  }
  same(
    rows.slice(0, N).reduce((s, a) => s + num(a.effective_charge_e, '有效电荷'), 0),
    0,
    '中性',
    1e-9,
  );
  for (let i = 0; i < rows.length; i += N) {
    const r = rows[i],
      m = vector(r, 'permanent'),
      p = vector(r, 'induced');
    const torque = vector(r, 'torque', '_eV');
    const target = cross(scale(add(m, p), 1 / 4.803204713), field);
    const U = -dot(m, field) / 4.803204713,
      V = -dot(p, field) / (2 * 4.803204713);
    same(r.permanent_energy_eV, U, '永久偶极势能', 1e-11);
    same(r.induced_energy_eV, V, '诱导势能', 1e-11);
    assert.ok(V < 1e-12, '诱导能符号有误');
    same(r.field_energy_eV, U + V, '外场能', 1e-11);
    same(nrm(sub(target, torque)), 0, '偶极转矩', 1e-10);
    let rms = 0,
      net = zero,
      tau = zero,
      power = 0;
    for (let j = 0; j < N; j++) {
      const a = rows[i + j];
      for (const k of keys) assert.equal(a[k], rows[j][k], k);
      assert.ok(['0', '1'].includes(a.pinned), '固定状态无效');
      same(a.frame, start + i / N, '帧号', 0);
      same(a.time_fs, (i / N) * 0.1, '时间', 1e-12);
      for (const k of shared) assert.equal(a[k], r[k], k);
      for (const [key, suffix, ref] of [
        ['permanent', '_D', m],
        ['induced', '_D', p],
        ['field', '_V_A', field],
        ['torque', '_eV', torque],
      ])
        same(nrm(sub(vector(a, key, suffix), ref)), 0, key, 1e-12);
      const pos = vector(a, 'position', '_A'),
        control = vector(a, 'control', '_A'),
        force = vector(a, 'force', '_eV_A');
      const vel = vector(a, 'velocity', '_A_fs'),
        base = vector(a, 'control_velocity', '_A_fs');
      const distance = nrm(sub(pos, control));
      if (!i) {
        same(distance, 0, '初始坐标', 1e-12);
        same(nrm(sub(vel, base)), 0, '初速度', 1e-12);
      }
      if (!nrm(field)) {
        same(nrm(force), 0, '零场力', 1e-12);
        same(distance, 0, '零场对照', 1e-12);
      }
      same(a.distance_A, distance, '逐原子位移', 1e-11);
      rms += distance ** 2;
      net = add(net, force);
      tau = add(tau, cross(pos, force));
      power += dot(vel, force);
    }
    same(r.rms_A, Math.sqrt(rms / N), '均方根位移', 1e-11);
    same(r.power_eV_fs, power, '外场功率', 1e-10);
    same(r.net_force_eV_A, nrm(net), '合力', 1e-9);
    same(nrm(net), 0, '中性合力', 1e-9);
    same(r.torque_residual_eV, nrm(sub(tau, torque)), '转矩差', 1e-9);
    same(nrm(sub(tau, torque)), 0, '逐原子转矩', 1e-8);
  }
  return { kind: '受力轨迹', count: end - start + 1 };
}
function checkRegions(rows) {
  const target = rows[0].drive_target;
  assert.ok(['A', 'both', 'opposed'].includes(target), '作用对象无效');
  const A = [],
    B = [];
  for (const row of rows) {
    assert.equal(row.drive_target, target, '同段内不能切换作用对象');
    assert.ok(row.specimen === 'A' || row.specimen === 'B', '未标明组别');
    (row.specimen === 'A' ? A : B).push(row);
  }
  assert.ok(A.length && (target === 'A' ? !B.length : B.length === A.length), '轨迹缺组');
  const result = checkMotion(A);
  if (!B.length) return { ...result, target };
  assert.equal(checkMotion(B).count, result.count, '两组帧数不同');
  const ids = new Set(A.map((row) => +row.atom_id));
  for (const [i, b] of B.entries()) {
    const a = A[i];
    assert.ok(!ids.has(+b.atom_id), '两组原子不能重叠');
    for (const key of ['frame', 'tensor_source', 'dipole_method', 'element', 'effective_charge_e'])
      assert.equal(a[key], b[key], '两组参数或帧号不一致');
    for (const k of ['field_x_V_A', 'field_y_V_A', 'field_z_V_A'])
      same(a[k], (target === 'opposed' ? -1 : 1) * +b[k], '两组场方向不匹配', 1e-14);
  }
  return { kind: '双组受力轨迹', count: result.count, target };
}
function verify(text) {
  text = text.replace(/^\uFEFF/, '');
  if (text.trimStart().startsWith('{')) {
    snapshot(JSON.parse(text));
    return { kind: '电子态帧', count: 1 };
  }
  const rows = parseCSV(text);
  const first = rows[0];
  if ('control_start' in first)
    return 'drive_target' in first || 'specimen' in first ? checkRegions(rows) : checkMotion(rows);
  if ('property' in first) {
    prepared(rows);
    return { kind: '平衡构型', count: 1 };
  }
  const field = 'tensor_source' in first;
  assert.ok(field || 'dipole_method' in first, '请使用 World Lab 的调场、受力、电子态或采样导出');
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
    const file = path.join(__dirname, '../examples/World-Lab-v0.28-field.csv');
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
