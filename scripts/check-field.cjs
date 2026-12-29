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
    const live = s.field.live?.surface;
    if (['ch2-raw-u', 'ch2-core-u'].includes(live?.curve) && live.within) {
      assert.ok(live.seedS2 > 0 && live.seedS2 < 2);
      same(s.field.momentS2, live.seedS2, 'UHF 起始参考自旋', 1e-9);
    } else same(s.field.momentS2, 0, '当前参考自旋', 1e-9);
    same(b.step, a.step / 2, '半步长', 1e-12);
    same(s.dipole.refined.delta, hypot(...a.vector.map((x, i) => x - b.vector[i])), '步长差');
    for (const j of [0, 1, 2])
      same(
        (s.field.fixed?.permanent ?? permanent)[j],
        (4 * b.vector[j] - a.vector[j]) / 3,
        '永久偶极外推',
      );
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
  if (s.probe.adaptive) {
    const e = s.field.live;
    assert.equal(e.model, 'adiabatic-1');
    same(e.tensorMean, traceMean(tensor), '瞬时平均极化率');
    assert.deepEqual(e.tensor, tensor);
    const list = e.charges;
    same(
      list.reduce((a, b) => a + b, 0),
      0,
      '瞬时净电荷',
      1e-10,
    );
    for (const j of [0, 1, 2])
      same(
        total[j],
        list.reduce((v, q, i) => v + q * s.positions[i][j] * 4.803204713, e.local[j]),
        '布居与局域偶极',
        1e-8,
      );
  }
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
  const live = values.has('instant_trace');
  if (live) {
    same(values.get('instant_trace'), traceMean(T), '瞬时迹');
    same(values.get('instant_dipole'), hypot(...p), '瞬时永久偶极');
    same(values.get('active_moment'), hypot(...p), '实时响应选定偶极');
    if (
      values.has('cluster_richardson') &&
      rows.some((r) => r.property === 'active_moment_S2' && r.source === 'cluster')
    )
      same(
        rows.find((a) => a.property === 'instant_dipole').raw,
        +values.get('cluster_richardson'),
        '原固定参考偶极',
      );
  }
  if (values.has('dual_tensor')) {
    const row = rows.find((r) => r.property === 'dual_tensor');
    const curv = rows.find((r) => r.property === 'dual_curvature');
    const weight = num(row.other_donors_only, '张量权重');
    assert.ok(weight >= 0 && weight <= 1);
    const prior = num(row.raw, '原张量均值');
    const target = (prior + num(curv.raw, '第一曲率') + num(curv.predicted, '第二曲率')) / 3;
    same(row.predicted, prior + weight * (target - prior), '双基组均值');
    const frozen = live
      ? num(rows.find((a) => a.property === 'instant_trace').raw, '原始迹')
      : traceMean(T);
    same(frozen, +row.predicted, '双基组张量');
    if (values.has('dual_parallel')) {
      const a = num(values.get('dual_parallel'), '沿轴分量');
      const b = num(values.get('dual_transverse'), '横向分量');
      same(frozen, (a + 2 * b) / 3, '沿轴与横向分量');
      if (!live)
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
// Reconstruct the field response and electronic invariants using only the
// supplied CSV. No simulator, training data or trajectory is needed.
function verifyLive(group, field, mu, induced) {
  const r = group[0];
  assert.equal(r.response_model, 'adiabatic-1', '实时响应版本');
  if (Object.hasOwn(r, 'response_curve'))
    assert.ok(curves[r.surface]?.includes(r.response_curve), '轨迹响应与分子不匹配');
  assert.ok(['ch2', 'n2', 'local'].includes(r.surface), '响应面');
  assert.ok(['0', '1'].includes(r.in_domain ?? r.in_fit_box), '适用域标志');
  const n = group.reduce((s, a) => s + { h: 1, c: 4, n: 5, o: 6 }[a.element], 0);
  const size = group.reduce((s, a) => s + (a.element === 'h' ? 1 : 4), 0);
  same(r.valence_e, n, '价电子总数', 0);
  const spin = num(r.multiplicity, '多重度');
  assert.ok([1, 2, 3, 4].includes(spin), '多重度');
  assert.ok(num(r.hopping, '跃迁倍率') >= 0 && +r.hopping <= 2, '跃迁倍率');
  const scale = num(r.bond_scale ?? '1', '平衡键长倍率');
  assert.ok(scale >= 0.75 && scale <= 1.35, '平衡键长倍率');
  const numberList = (k) => {
    const v = r[k].split('|').map((s) => num(s, k));
    assert.equal(v.length, size, '轨道数');
    return v;
  };
  const orbital = numberList('orbital_eV'),
    alpha = numberList('alpha_occupation'),
    beta = numberList('beta_occupation');
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  const occ = alpha.map((a, i) => a + beta[i]);
  same(sum(occ), n, '自旋占据总数', 1e-10);
  same(sum(alpha) - sum(beta), spin - 1, '自旋占据差', 1e-10);
  same(r.band_energy_eV, sum(orbital.map((v, i) => v * occ[i])), '单电子能之和', 1e-10);
  let hi = -1,
    lo = -1;
  for (let i = 0; i < size; i++) {
    assert.ok(alpha[i] >= beta[i] && beta[i] >= 0 && alpha[i] <= 1, '轨道部分占据');
    if (i) assert.ok(orbital[i] >= orbital[i - 1], '轨道能序');
    if (occ[i] > 1e-9) hi = i;
    if (lo < 0 && occ[i] < 2 - 1e-9) lo = i;
  }
  if (lo < 0 || hi < 0) assert.equal(r.gap_eV, '');
  else same(r.gap_eV, Math.max(0, orbital[lo] - orbital[hi]), '前沿能隙', 1e-10);
  const ids = new Set(group.map((a) => a.atom_id)),
    links = new Set();
  for (const item of r.bond_indices.split('|')) {
    const [pair, v, ...extra] = item.split('='),
      [a, b, ...rest] = pair.split('/');
    assert.ok(
      !extra.length &&
        !rest.length &&
        ids.has(a) &&
        ids.has(b) &&
        a !== b &&
        !links.has(pair) &&
        num(v, '键指标') >= 0,
      '键指标项',
    );
    links.add(pair);
  }
  assert.ok(links.size >= group.length - 1, '键指标数量');
  const T = dim.map((i) => dim.map((j) => num(r['alpha_' + i + j + '_A3'], '极化率')));
  const total = mu.map((v, i) => v + induced[i]);
  checkResponse(field, mu, induced, total, T);
  same(r.alpha_mean_A3, traceMean(T), '瞬时平均极化率', 1e-10);
  const local = vector(r, 'local');
  for (const a of group) {
    for (const k of Object.keys(r).slice(Object.keys(r).indexOf('response_model')))
      if (!['population_e', 'valence_charge_e'].includes(k))
        assert.equal(a[k], r[k], k + ' 跨原子不一致');
    same(
      num(a.population_e, '原子布居') + num(a.valence_charge_e, '价轨道电荷'),
      { h: 1, c: 4, n: 5, o: 6 }[a.element],
      '布居恒等式',
      1e-10,
    );
    const pos = vector(a, 'position', '_A');
    for (const j of [0, 1, 2])
      local[j] += 4.803204713 * pos[j] * num(a.effective_charge_e, '实时有效电荷');
  }
  same(sum(group.map((a) => +a.effective_charge_e)), 0, '实时中性', 1e-9);
  same(sum(group.map((a) => +a.population_e)), n, '总布居', 1e-9);
  for (const j of [0, 1, 2]) same(local[j], total[j], '布居与局域偶极', 1e-8);
  if (r.surface === 'n2') {
    assert.ok(group.length === 2 && group.every((a) => a.element === 'n') && spin === 1, 'N₂ 组成');
    same(hypot(...mu), 0, 'N₂ 无永久偶极', 1e-10);
    const delta = dim.map((k) => group[1]['position_' + k + '_A'] - r['position_' + k + '_A']);
    const R = hypot(...delta) / 0.529177210544;
    assert.equal(
      +(r.in_domain ?? r.in_fit_box),
      +(R >= 1.75 - 1e-10 && R <= 2.6 + 1e-10),
      '核间距范围',
    );
    const axis = delta.map((v) => v / hypot(...delta)),
      axial = dot(
        axis,
        T.map((row) => dot(row, axis)),
      ),
      ortho = (3 * traceMean(T) - axial) / 2;
    for (const j of [0, 1, 2])
      for (const k of [0, 1, 2])
        same(T[j][k], Number(j === k) * ortho + (axial - ortho) * axis[j] * axis[k], '分子轴响应');
  } else if (r.surface === 'ch2') {
    assert.ok(
      group
        .map((a) => a.element)
        .sort()
        .join('') === 'chh' && spin === 1,
      'CH₂ 组成',
    );
  }
}
// Reconstruct the applied time profile without the simulator, using only
// the experiment clock and declared peak. For a pulse, both value and
// derivative are zero at and after the end of the interval.
function checkWave(first, start) {
  const cols = Object.keys(first).filter((k) =>
    /^(wave|peak_[xyz]_V_A|field_rate_|duration_fs)/.test(k),
  );
  if (!cols.length) {
    const fixed = vector(first, 'field', '_V_A');
    assert.ok(
      fixed.every((v) => Math.abs(v) <= 0.02),
      '电场越界',
    );
    return { keys: [], alwaysOff: !fixed.some(Boolean), sample: () => fixed };
  }
  const kind = first.waveform;
  assert.ok(cols.length === 10 && ['cosine', 'pulse'].includes(kind), '调场数据无效');
  const origin = num(first.wave_origin, '调场起点');
  const fs = num(first.duration_fs, '周期或脉宽');
  const ticks = Math.round(10 * fs);
  assert.ok(Number.isSafeInteger(origin) && origin >= 0 && origin <= start, '调场起点无效');
  assert.ok(ticks >= 20 && ticks <= 2000 && abs(fs * 10 - ticks) < 1e-8, '调场时长无效');
  const peak = vector(first, 'peak', '_V_A');
  assert.ok(
    peak.every((v) => abs(v) <= 0.02),
    '峰值越界',
  );
  return {
    alwaysOff: !peak.some(Boolean) || (kind === 'pulse' && start >= origin + ticks),
    keys: ['waveform', 'wave_origin', 'duration_fs', ...dim.map((k) => 'peak_' + k + '_V_A')],
    shared: [...dim.map((k) => 'field_rate_' + k + '_V_A_fs'), 'wave_power_eV_fs'],
    sample(row, total) {
      const t = num(row.frame, '帧号') - origin;
      const pulse = kind === 'pulse';
      const phase = (PI * (t % ticks)) / ticks;
      const amplitude = pulse ? (t < ticks ? Math.sin(phase) ** 2 : 0) : Math.cos(2 * phase);
      const derivative =
        pulse && t >= ticks ? 0 : ((pulse ? 1 : -2) * PI * Math.sin(2 * phase)) / fs;
      const rate = vector(row, 'field_rate', '_V_A_fs');
      rate.forEach((v, i) => same(v, peak[i] * derivative, '电场时间导数', 1e-12));
      same(row.wave_power_eV_fs, -dot(total, rate) / 4.803204713, '显式调场功率', 1e-11);
      return peak.map((v) => (Math.abs(amplitude) < 1e-14 ? 0 : v * amplitude));
    },
  };
}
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
    x === 'instantaneous' ||
      x === 'equilibrium' ||
      (Number.isSafeInteger(num(x, '来源')) && +x >= 0 && +x <= start),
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
    ...(x === 'instantaneous'
      ? [
          'response_model',
          'response_curve',
          'surface',
          'multiplicity',
          'hopping',
          'bond_scale',
          'valence_e',
        ]
      : ['effective_charge_e']),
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
  const wave = checkWave(first, start);
  keys.push(...wave.keys);
  shared.push(...(wave.shared ?? []));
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
    const field = wave.sample(r, add(m, p));
    if (x === 'instantaneous') verifyLive(rows.slice(i, i + N), field, m, p);
    else assert.ok(!('response_model' in r), '固定参数轨迹混入实时列');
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
        // A pulse can leave both a displacement and a velocity offset.
        // Only an unforced control interval must coincide throughout.
        if (wave.alwaysOff) {
          same(distance, 0, '零场对照', 1e-12);
          same(nrm(sub(vel, base)), 0, '零场速度', 1e-12);
        }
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
    for (const key of [
      'frame',
      'tensor_source',
      'dipole_method',
      'element',
      'waveform',
      'wave_origin',
      'duration_fs',
      ...(b.tensor_source === 'instantaneous'
        ? [
            'response_model',
            'response_curve',
            'surface',
            'multiplicity',
            'hopping',
            'bond_scale',
            'valence_e',
          ]
        : ['effective_charge_e']),
    ])
      assert.equal(a[key], b[key], '两组参数或帧号不一致');
    for (const k of [
      'field_x_V_A',
      'field_y_V_A',
      'field_z_V_A',
      ...(b.waveform
        ? dim.flatMap((axis) => ['peak_' + axis + '_V_A', 'field_rate_' + axis + '_V_A_fs'])
        : []),
    ])
      same(a[k], (target === 'opposed' ? -1 : 1) * +b[k], '两组场方向不匹配', 1e-14);
  }
  return { kind: '双组受力轨迹', count: result.count, target };
}
const curves = {
  n2: ['n2-tz', 'n2-qz', 'n2-lang', 'n2-limit', 'n2-core'],
  ch2: [
    'ch2-raw-r',
    'ch2-raw-u',
    'ch2-cas-r',
    'ch2-cas-u',
    'ch2-pure-r',
    'ch2-pure-u',
    'ch2-core-r',
    'ch2-core-u',
  ],
};
function checkReferenceRow(r, first) {
  assert.equal(r.response_curve, first.response_curve, '扫描中途更换响应模型');
  if (!Object.hasOwn(r, 'response_curve')) {
    assert.ok(!('raw_gap_D' in r || 'tz_parallel_A3' in r), '缺少参考模型名');
    return;
  }
  assert.ok(curves[r.model]?.includes(r.response_curve), '模型和分子不匹配');
  if (r.model === 'n2') {
    const selected = r.response_curve.slice(3);
    const haveSplit = [1.75, 1.81, 1.92, 2.04, 2.07, 2.16, 2.29, 2.41, 2.55, 2.6].includes(
      +r.R_bohr,
    );
    const haveMean = [1.75, 2.07, 2.6].includes(+r.R_bohr);
    const trace = (k) => (+r[k + '_parallel_A3'] + 2 * r[k + '_transverse_A3']) / 3;
    same(r.core_minus_lang_fit_A3, trace('core') - trace('limit'), '芯层和文献曲线均值差', 1e-10);
    if (haveMean)
      same(r.core_minus_lang_check_A3, trace('core') - r.reference_A3, '芯层与留出均值差', 1e-10);
    else assert.equal(r.core_minus_lang_check_A3, '', '无参考处不可计算留出误差');
    if (haveSplit) {
      assert.ok(num(r.limit_split_check_A3, '留出方向差') > 0);
      same(
        r.limit_split_error_A3,
        r.limit_parallel_A3 - r.limit_transverse_A3 - r.limit_split_check_A3,
        '外推方向差误差',
        1e-10,
      );
    } else {
      assert.equal(r.limit_split_check_A3, '', '非留出点出现方向差参考');
      assert.equal(r.limit_split_error_A3, '', '非留出点出现方向差误差');
    }
    for (const prefix of ['parallel', 'transverse']) {
      for (const k of ['tz', 'qz', 'lang', 'limit', 'core', 'legacy']) {
        const v = num(r[k + '_' + prefix + '_A3'], '方向分量');
        assert.ok(v > 0, '非正极化率');
        if (k === selected) same(r[prefix + '_A3'], v, '当前参考张量', 1e-9);
        if (k === 'tz' || k === 'qz' || k === 'limit' || k === 'core') {
          const have = k === 'limit' ? haveSplit && haveMean : haveSplit;
          const ref = r[k + '_check_' + prefix + '_A3'],
            delta = r[k + '_error_' + prefix + '_A3'];
          if (have) {
            assert.ok(num(ref, '同级留出分量') > 0);
            same(delta, v - ref, '同级分量偏差', 1e-10);
            if (k === 'limit') {
              const factor = prefix === 'parallel' ? 2 : -1;
              same(
                ref,
                +r.reference_A3 + (factor * r.limit_split_check_A3) / 3,
                '组合留出参考',
                1e-10,
              );
            }
          } else {
            assert.equal(ref, '', '非留出点出现方向参考');
            assert.equal(delta, '', '非留出点出现方向误差');
          }
        }
      }
    }
    same(
      r.lang_parallel_A3 - r.lang_transverse_A3,
      r.qz_parallel_A3 - r.qz_transverse_A3,
      '均值替换不能改变方向差',
      1e-9,
    );
    same(
      +r.lang_parallel_A3 + 2 * r.lang_transverse_A3,
      +r.legacy_parallel_A3 + 2 * r.legacy_transverse_A3,
      '两组文献均值',
      1e-9,
    );
    same(
      +r.limit_parallel_A3 + 2 * r.limit_transverse_A3,
      +r.legacy_parallel_A3 + 2 * r.legacy_transverse_A3,
      '外推方向差不改变文献均值',
      1e-9,
    );
    return;
  }
  const moment = {};
  for (const key of ['r', 'u', 'sr', 'su', 'mr', 'mu', 'cr', 'cu']) {
    const values = ['bisector', 'lateral'].map((k) => r[key + '_' + k + '_D']);
    if (+r.in_domain === 0) {
      assert.ok(
        values.every((v) => v === ''),
        '超出几何范围必须隐藏参考值',
      );
      continue;
    }
    moment[key] = values.map((v) => num(v, '逐态偶极'));
    if (abs(r.r1_A - r.r2_A) < 1e-12) same(moment[key][1], 0, '等长双键的横向偶极', 1e-10);
  }
  const gaps = {
    raw_gap_D: ['r', 'u'],
    core_gap_D: ['cr', 'cu'],
    singlet_gap_D: ['sr', 'su'],
    transfer_gap_D: ['mr', 'mu'],
  };
  if (+r.in_domain === 0) {
    for (const key of ['uhf_seed_s2', ...Object.keys(gaps)]) assert.equal(r[key], '');
    return;
  }
  for (const [k, [a, b]] of Object.entries(gaps))
    same(r[k], hypot(...moment[a].map((v, i) => v - moment[b][i])), '参考矢量差', 1e-10);
  const s2 = num(r.uhf_seed_s2, '非受限参考自旋');
  assert.ok(s2 > 0 && s2 < 2, '无效起始自旋');
  const [, layer, arm] = r.response_curve.split('-');
  same(
    r.permanent_D,
    hypot(...moment[{ raw: '', cas: 's', pure: 'm', core: 'c' }[layer] + arm]),
    '当前自旋模型',
    1e-9,
  );
  for (const side of ['r', 'u']) {
    same(moment['c' + side][1], moment[side][1], '全电子修正仅影响平分线方向', 1e-10);
  }
  for (const j of [0, 1])
    same(moment.mr[j] - moment.sr[j], moment.mu[j] - moment.su[j], '共同校准项', 1e-10);
}
function checkSweep(rows) {
  const first = rows[0];
  const n = first.model === 'n2';
  assert.ok(n || first.model === 'ch2', '未知扫描模型');
  assert.equal(rows.length, n ? 86 : 61, '扫描点数');
  if (!n && first.response_curve && +first.in_domain === 1) {
    for (const s of ['r', 'u']) {
      const correction = rows.map((t) => +t['c' + s + '_bisector_D'] - t[s + '_bisector_D']);
      // Equally spaced angular scan. The third difference of the two
      // independently fitted quadratic corrections must vanish.
      for (let i = 3; i < correction.length; i++) {
        same(
          correction[i] - 3 * correction[i - 1] + 3 * correction[i - 2] - correction[i - 3],
          0,
          '全电子键角修正',
          1e-9,
        );
      }
    }
  }
  const field = vector(first, 'field', '_V_A');
  const refs = [
    [1.75, 9.82554, 0.00796],
    [2.07, 11.6419, 0.0117],
    [2.6, 14.8561, 0.04],
  ];
  // Five-point differences allow a quartic angular response. One-sided
  // stencils include the endpoints without asking the model for samples.
  const slope5 = (i, k, h) => {
    const start = Math.max(0, Math.min(rows.length - 5, i - 2)),
      j = i - start;
    const coefficients = [
      [-25, 48, -36, 16, -3],
      [-3, -10, 18, -6, 1],
      [1, -8, 0, 8, -1],
    ];
    const weights = coefficients[Math.min(j, 4 - j)];
    return (
      (weights.reduce(
        (s, v, p) => s + v * (+rows[start + (j <= 2 ? p : 4 - p)][k] - rows[i][k]),
        0,
      ) *
        (j <= 2 ? 1 : -1)) /
      (12 * h)
    );
  };
  const radialSlope = (i, k) => slope5(i, k, 0.01 * 0.529177210544);
  const load = rows.map((t) => +(n ? t.radial_force_eV_A : t.bend_torque_eV_rad));
  const dq = n ? 0.00529177210544 : Math.PI / 900;
  // Verify the quadrature by independent one-interval differences.
  // Odd endpoints use the preceding quadratic except on the first interval.
  let integrated = 0;
  for (const [i, r] of rows.entries()) {
    assert.equal(r.model, first.model);
    checkReferenceRow(r, first);
    if (first.response_curve) {
      if (i === 1) integrated = ((5 * load[0] + 8 * load[1] - load[2]) * dq) / 12;
      else if (i === 2) integrated += ((5 * load[2] + 8 * load[1] - load[0]) * dq) / 12;
      else if (i % 2) integrated += ((5 * load[i] + 8 * load[i - 1] - load[i - 2]) * dq) / 12;
      else if (i)
        integrated += ((4 * load[i] + 11 * load[i - 1] - 4 * load[i - 2] + load[i - 3]) * dq) / 12;
      same(r.field_work_eV, integrated, '外场力积分', 1e-12);
      same(r.field_energy_drop_eV, first.energy_eV - r.energy_eV, '外场势能下降', 1e-12);
      same(
        r.field_work_residual_eV,
        r.field_work_eV - r.field_energy_drop_eV,
        '外场力积分残差',
        1e-12,
      );
    }
    same(r.frame, +first.frame, '扫描源帧', 0);
    same(r.step, i, '扫描序号', 0);
    const mu = vector(r, 'permanent'),
      d = vector(r, 'induced');
    const tensor = dim.map((a) => dim.map((b) => num(r['alpha_' + a + b + '_A3'], '张量')));
    vector(r, 'field', '_V_A').forEach((v, j) => same(v, field[j], '固定场', 0));
    checkResponse(
      field,
      mu,
      d,
      mu.map((v, j) => v + d[j]),
      tensor,
    );
    same(r.permanent_D, hypot(...mu), '永久偶极模');
    same(r.induced_D, hypot(...d), '诱导偶极模');
    same(r.energy_eV, -(dot(mu, field) + 0.5 * dot(d, field)) / 4.803204713, '外场能', 1e-11);
    same(r.alpha_A3, traceMean(tensor), '平均极化率', 1e-10);
    assert.ok(num(r.peak_force_eV_A, '场力') >= 0 && num(r.gap_eV, '能隙') >= 0);
    if (n) {
      same(r.R_bohr, (175 + i) / 100, '核间距', 1e-10);
      same(r.R_A, 0.529177210544 * r.R_bohr, '核间距单位', 1e-10);
      same(r.permanent_D, 0, '同核双原子永久偶极');
      same(
        r.alpha_A3,
        (num(r.parallel_A3, '沿轴') + 2 * num(r.transverse_A3, '横向')) / 3,
        '迹均值',
      );
      const slope = num(r.derivative_A2, '极化率导数');
      const radial = num(r.radial_force_eV_A, '沿键投影');
      assert.equal(r.in_domain, '1', 'N₂ 范围');
      if ('d_parallel_A2' in r || 'reference_A3' in r) {
        same(
          r.in_training_range,
          +(
            ['n2-qz', 'n2-tz', 'n2-core'].includes(r.response_curve) ||
            (+r.R_bohr >= 1.8 && +r.R_bohr <= 2.55)
          ),
          '训练区间',
          0,
        );
        const ref = refs.find(([x]) => x === +r.R_bohr);
        if (ref) {
          same(r.reference_A3, ref[1] * 0.529177210544 ** 3, '留出文献均值', 1e-11);
          same(r.k2_A3, ref[2] * 0.529177210544 ** 3, '扩展不确定度', 1e-11);
          same(r.error_A3, r.alpha_A3 - r.reference_A3, '留出差值', 1e-11);
        } else
          for (const k of ['reference_A3', 'k2_A3', 'error_A3'])
            assert.equal(r[k], '', '非留出点不得冒充对照');
        const da = num(r.d_parallel_A2, '沿轴导数'),
          db = num(r.d_transverse_A2, '横向导数');
        same((da + 2 * db) / 3, slope, '均值导数', 1e-9);
        {
          same(da, radialSlope(i, 'parallel_A3'), '沿轴差分', 0.00018);
          same(db, radialSlope(i, 'transverse_A3'), '横向差分', 0.00018);
        }
      }
      {
        same(slope, radialSlope(i, 'alpha_A3'), '核间距导数', 0.0001);
        same(radial, -radialSlope(i, 'energy_eV'), '径向力', 1e-8);
      }
    } else {
      same(r.angle_deg, 96 + i / 5, '键角');
      same(r.r1_A, +first.r1_A, '第一键长', 1e-10);
      same(r.r2_A, +first.r2_A, '第二键长', 1e-10);
      const inside =
        abs((+r.r1_A + +r.r2_A) * 0.5 - 1.105) <= 0.045 + 4.5e-12 &&
        abs(r.r1_A - r.r2_A) <= 0.07 + 7e-12;
      same(r.in_domain, +inside, 'CH₂ 键长范围', 0);
      if ('bend_torque_eV_rad' in r) {
        const bend = num(r.bend_torque_eV_rad, '开角力矩');
        same(bend, -slope5(i, 'energy_eV', (0.2 * PI) / 180), '角向能量导数', 1e-7);
      }
    }
  }
  return { kind: n ? 'N₂ 核间距扫描' : 'CH₂ 键角扫描', count: rows.length };
}
// Cross-check a reference trajectory without importing the dynamics
// engine. An optional scene bundled with the readings is not trusted.
function checkPair(data) {
  const { molecule, rows, start, end, every, wave } = data;
  assert.ok(['ch2', 'n2'].includes(molecule), '双轨迹分子');
  const N = molecule === 'n2' ? 2 : 3;
  const names = ['legacy', ...curves[molecule]];
  assert.ok(names.includes(data.a) && names.includes(data.b), '双轨迹模型');
  assert.ok(Array.isArray(rows) && rows.length > 0 && rows.length <= 601, '双轨迹帧数');
  assert.ok(
    Number.isSafeInteger(start) &&
      Number.isSafeInteger(end) &&
      start >= 0 &&
      end >= start &&
      end - start <= 600,
  );
  assert.ok(Number.isSafeInteger(every) && every >= 1 && every <= 600);
  assert.equal(rows.length, 1 + Math.ceil((end - start) / every), '双轨迹采样密度');
  same(data.dtFs, 0.1, '时间步', 0);
  assert.deepEqual(data.units, {
    field: 'V/angstrom',
    position: 'angstrom',
    velocity: 'angstrom/fs',
    force: 'eV/angstrom',
    energy: 'eV',
    dipole: 'D',
    alpha: 'angstrom^3',
    angle: 'deg',
  });
  assert.ok(
    data.ids.length === N &&
      new Set(data.ids).size === N &&
      data.ids.every((v) => Number.isSafeInteger(v) && v > 0),
  );
  assert.equal([...data.elements].sort().join(''), N === 2 ? 'nn' : 'chh');
  assert.equal(data.elements.length, N);
  const peak = xyz(data.peak, '峰值');
  assert.ok(peak.every((x) => abs(x) <= 0.02));
  if (wave)
    assert.ok(
      ['pulse', 'cosine'].includes(wave.kind) &&
        Number.isSafeInteger(wave.origin) &&
        wave.origin <= start &&
        wave.origin >= 0 &&
        Number.isSafeInteger(wave.ticks) &&
        wave.ticks >= 20 &&
        wave.ticks <= 2000,
      '双轨迹波形',
    );
  const diff = (a, b) => a.map((x, i) => x - b[i]);
  const sum = (a, b) => a.map((x, i) => x + b[i]);
  const rms = (a, b) => Math.sqrt(a.reduce((s, v, i) => s + hypot(...diff(v, b[i])) ** 2, 0) / N);
  for (const [i, p] of rows.entries()) {
    assert.equal(p.frame, Math.min(start + i * every, end), '双轨迹帧号');
    const phase = wave ? (p.frame - wave.origin) / wave.ticks : 0;
    const gain =
      wave?.kind === 'pulse'
        ? phase >= 1
          ? 0
          : Math.sin(PI * phase) ** 2
        : Math.cos(2 * PI * phase);
    xyz(p.field, '瞬时场').forEach((v, j) => same(v, peak[j] * gain, '双轨迹场强', 1e-12));
    for (const arm of [p.a, p.b]) {
      for (const k of ['position', 'velocity', 'forces']) {
        assert.equal(arm[k].length, N, k + ' 原子数');
        for (const a of arm[k]) xyz(a, k);
      }
      assert.equal(typeof arm.within, 'boolean');
      if ('seedS2' in arm) {
        assert.ok(
          N === 3 && arm.within && Number.isFinite(arm.seedS2) && arm.seedS2 > 0 && arm.seedS2 < 2,
          '起始 UHF 自旋只在 CH₂ 几何标定区内报告',
        );
      }
      const total = sum(arm.permanent, arm.induced);
      checkResponse(p.field, arm.permanent, arm.induced, total, arm.tensor);
      same(
        arm.energy,
        -(dot(arm.permanent, p.field) + 0.5 * dot(arm.induced, p.field)) / 4.803204713,
        '双轨迹场能',
        1e-11,
      );
      const net = arm.forces.reduce(sum, [0, 0, 0]);
      same(hypot(...net), 0, '双轨迹合力', 1e-9);
      const torque = arm.position.map((x, k) => cross(x, arm.forces[k])).reduce(sum, [0, 0, 0]);
      const analytic = cross(total, p.field).map((n) => n / 4.803204713);
      same(hypot(...diff(torque, analytic)), 0, '双轨迹转矩', 1e-8);
      if (N === 2) {
        const vec = diff(arm.position[0], arm.position[1]),
          r = hypot(...vec),
          n = vec.map((v) => v / r);
        same(arm.bohr, r / 0.529177210544, '双轨迹间距');
        same(hypot(...arm.permanent), 0, '零永久偶极', 1e-10);
        const a = num(arm.parallel, '轴向'),
          b = num(arm.transverse, '横向');
        for (let u = 0; u < 3; u++)
          for (let v = 0; v < 3; v++)
            same(
              arm.tensor[u][v],
              b * Number(u === v) + (a - b) * n[u] * n[v],
              '双轨迹方向与实验室张量',
            );
        assert.equal(arm.within, arm.bohr >= 1.75 - 1e-10 && arm.bohr <= 2.6 + 1e-10);
      } else if (arm.within || 'r1' in arm) {
        const c = data.elements.indexOf('c');
        const [u, v] = arm.position.filter((_, j) => j !== c).map((x) => diff(x, arm.position[c]));
        same(arm.r1, hypot(...u), '双轨迹 r1');
        same(arm.r2, hypot(...v), '双轨迹 r2');
        same(arm.angle, (atan2(hypot(...cross(u, v)), dot(u, v)) * 180) / PI, '双轨迹键角');
      }
    }
    if (i === 0 || data.a === data.b) {
      same(rms(p.a.position, p.b.position), 0, '同初态坐标', 1e-11);
      same(rms(p.a.velocity, p.b.velocity), 0, '同初态速度', 1e-11);
    }
    same(p.positionRms, rms(p.a.position, p.b.position), '位移差', 1e-11);
    same(p.forceRms, rms(p.a.forces, p.b.forces), '场力差', 1e-11);
    same(p.permanentGap, hypot(...diff(p.a.permanent, p.b.permanent)), '永久偶极差', 1e-11);
    same(p.inducedGap, hypot(...diff(p.a.induced, p.b.induced)), '诱导偶极差', 1e-11);
    same(p.energyChange, p.b.energy - p.a.energy, '两组场能差', 1e-11);
  }
  return { kind: '同初态参考对照', count: rows.length };
}
function verify(text) {
  text = text.replace(/^\uFEFF/, '');
  if (text.trimStart().startsWith('{')) {
    const data = JSON.parse(text);
    if (data.format === 'world-lab/reference-1') return checkPair(data);
    snapshot(data);
    return { kind: '电子态帧', count: 1 };
  }
  const rows = parseCSV(text);
  const first = rows[0];
  if ('step' in first && 'in_domain' in first && 'model' in first) return checkSweep(rows);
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
