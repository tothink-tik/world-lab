'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const N = require('../src/live-notebook');
const D = require('../src/live-dynamics');
const Q = D.chemistry,
  M = Q.Motion,
  R = M.Response;
const E = require('../src/live-electronic');
const L = require('../src/live-response-lab');
const { verify } = require('../scripts/check-field.cjs');
const axes = ['x', 'y', 'z'];
const xyz = (a) => axes.map((k) => a[k]);
const norm = (a) => Math.hypot(...a);
const near = (a, b, tol = 2e-9) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < tol, a + ' vs ' + b);
const equal = (a, b, tol) => a.forEach((v, i) => near(v, b[i], tol));
const frame = (name) => L.page(name).edits[0].state;
const initial = ['methylene', 'nitrogen'];
const rot = ([x, y, z]) => [
  (x + 2 * y + 2 * z) / 3,
  (2 * x + y - 2 * z) / 3,
  (-2 * x + 2 * y - z) / 3,
];
function rotate(w) {
  M.retune(w, rot(w.chem.drive.field));
  for (const a of w.bodies) {
    const r = rot(xyz(a));
    axes.forEach((k, i) => (a[k] = r[i] + [3, 1, -1][i]));
  }
}
function gradient(w) {
  const d = w.chem.drive,
    s = M.evaluate(w);
  const check = (t, k, h) => {
    const a = t[k];
    t[k] = a + h;
    const pos = M.evaluate(w).energy;
    t[k] = a - h;
    const neg = M.evaluate(w).energy;
    t[k] = a;
    return (neg - pos) / (2 * h);
  };
  for (const [i, a] of s.atoms.entries())
    for (const [j, k] of axes.entries()) near(s.forces[i][j], check(a, k, 5e-7), 2e-8);
  axes.forEach((_, j) =>
    near(s.permanent[j] + s.induced[j], M.debye * check(d.field, j, 2e-6), 1e-9),
  );
  near(norm(s.net), 0, 1e-10);
  near(s.torqueGap, 0, 1e-10);
  near(
    s.electronic.tensorMean,
    s.electronic.tensor.reduce((a, row, i) => a + row[i] / 3, 0),
    1e-12,
  );
}
for (const key of initial) {
  test(key + ' · 位置和电场导数、转矩及三维协变', () => {
    const w = frame(key);
    M.retune(w, [0.009, 0.007, 0.011]);
    const a = M.evaluate(w);
    gradient(w);
    rotate(w);
    gradient(w);
    const b = M.evaluate(w);
    near(a.energy, b.energy);
    equal(rot(a.permanent), b.permanent);
    equal(rot(a.induced), b.induced);
    equal(a.electronic.charges, b.electronic.charges);
    near(a.electronic.bandEnergy, b.electronic.bandEnergy);
    a.forces.forEach((f, i) => equal(rot(f), b.forces[i]));
    for (const params of key === 'nitrogen'
      ? [{ bohr: 1.69 }, { bohr: 1.75 }, { bohr: 2.07 }, { bohr: 2.6 }, { bohr: 2.65 }]
      : [
          { r1: 1.09, r2: 1.06, angle: 100 },
          { r1: 1.155, r2: 1.123, angle: 110 },
          { r1: 1.08, r2: 1.17, angle: 102 },
          { r1: 1.14, r2: 1.16, angle: 108 },
          { r1: 1.185, r2: 1.02, angle: 98 },
        ]) {
      L.setGeometry(w, params);
      gradient(w);
    }
  });
  test(key + ' · 改场重解价轨道和布居，零场轨迹严格复原', () => {
    const w = frame(key),
      d = w.chem.drive;
    const q = Q.valence(w, D.inspectChem(w), d.ids[0]);
    const a = M.evaluate(w),
      e = a.electronic,
      element = (sum) => sum.reduce((v, b) => v + b, 0);
    const init = structuredClone(w.bodies);
    M.retune(
      w,
      d.field.map((x) => -x),
    );
    const b = M.evaluate(w);
    assert.deepEqual(w.bodies, init);
    equal(a.permanent, b.permanent);
    equal(
      a.induced.map((x) => -x),
      b.induced,
    );
    near(element(e.populations.map((a) => a.population)), e.electrons);
    near(element(e.charges), 0);
    near(element(e.levels.map((v) => v.alpha - v.beta)), 0);
    assert.notDeepEqual(e.populations, b.electronic.populations);
    assert.notDeepEqual(e.charges, b.electronic.charges);
    equal(
      q.populations.map((a) => a.population),
      e.populations.map((a) => a.population),
    );
    assert.notDeepEqual(
      q.levels.map((l) => l.coeff),
      Q.valence(w, D.inspectChem(w), d.ids[0]).levels.map((l) => l.coeff),
    );
    M.retune(w, [0, 0, 0]);
    const free = structuredClone(w);
    M.configure(free, null);
    const zero = M.evaluate(w);
    near(zero.energy, 0);
    near(zero.peak, 0);
    near(norm(zero.induced), 0);
    for (let i = 0; i < 32; i++) {
      D.step(w);
      D.step(free);
    }
    assert.deepEqual(w.bodies, free.bodies);
    assert.notDeepEqual(zero.electronic.levels, M.evaluate(w).electronic.levels);
    assert.notDeepEqual(zero.electronic.bonds, M.evaluate(w).electronic.bonds);
  });
  test(key + ' · 电场力进入积分，切换固定响应后有可测的运动差距', () => {
    const fresh = frame(key),
      fixed = structuredClone(fresh),
      free = structuredClone(fresh);
    L.profile(fixed, false);
    M.configure(free, null);
    assert.equal(M.valid(fixed, fixed.chem.drive), true);
    assert.deepEqual(M.evaluate(fixed).electronic, undefined);
    assert.deepEqual(fixed.bodies, fresh.bodies);
    const r = M.evaluate(fresh);
    const base = D.inspectChem(free),
      out = D.inspectChem(fresh);
    for (const [i, a] of fresh.bodies.entries()) {
      const f = out.forces.get(a),
        z = base.forces.get(free.bodies[i]);
      equal(
        axes.map((k) => f[k] - z[k]),
        r.forces[i],
        1e-10,
      );
    }
    for (let i = 0; i < 50; i++) {
      D.step(fresh);
      D.step(fixed);
      D.step(free);
    }
    const shift = (w) =>
      Math.max(...w.bodies.map((a, i) => norm(xyz(a).map((x, j) => x - xyz(fresh.bodies[i])[j]))));
    assert.ok(shift(fixed) > 1e-10 && shift(free) > 1e-10);
    L.profile(fixed, true);
    assert.ok(M.evaluate(fixed).electronic);
  });
  test(key + ' · 回溯、导入及真实帧 CSV 不读取未来结果', () => {
    const t = new N.Tape(L.page(key));
    for (let i = 0; i < 42; i++) t.advance();
    const packet = N.packet(t);
    assert.equal(packet.electronicResponse.frame, 42);
    assert.ok(JSON.stringify(packet.summary).includes('平均极化率'));
    const text = E.motionCSV(t);
    assert.equal(verify(text).count, 43);
    packet.electronicResponse.tensorMean = -999;
    const back = new N.Tape(N.restore(JSON.parse(JSON.stringify(packet))));
    assert.equal(E.motionCSV(back), text);
    back.seek(16);
    assert.equal(E.driveTrace(back).rows.length, 17);
    back.change('调场', (w) => M.retune(w, [0.003, 0.012, -0.01]));
    for (let i = 0; i < 7; i++) back.advance();
    assert.equal(verify(E.motionCSV(back)).count, 8);
    assert.equal(E.driveTrace(back).first, 16);
    for (const key of [
      'effective_charge_e',
      'alpha_mean_A3',
      'population_e',
      'alpha_xx_A3',
      'multiplicity',
      'gap_eV',
      'band_energy_eV',
      'bond_scale',
      'local_y_D',
      'response_model',
    ]) {
      const lines = text.trim().split('\n'),
        j = lines[0].split(',').indexOf(key),
        fields = lines[6].split(',');
      assert.ok(j >= 0, key);
      fields[j] = '123.4';
      lines[6] = fields.join(',');
      assert.throws(() => verify(lines.join('\n')), key);
    }
  });
}
for (const key of initial) {
  test(key + ' · 交变场按模拟时刻驱动布居、偶极和场力，重载后相位不变', () => {
    const t = new N.Tape(L.page(key));
    for (let i = 0; i < 3; i++) t.advance();
    t.change('开启交变场', (w) => M.program(w, 'cosine', 4));
    const seed = structuredClone(t.now),
      d = seed.chem.drive;
    const a = M.evaluate(seed),
      b = M.evaluate(seed, d, 23);
    assert.equal(a.wave.factor, 1);
    assert.equal(b.wave.factor, -1);
    equal(a.permanent, b.permanent);
    equal(
      a.induced,
      b.induced.map((x) => -x),
    );
    assert.notDeepEqual(a.electronic.populations, b.electronic.populations);
    if (key === 'nitrogen') equal(a.forces[0], b.forces[0]);
    else assert.ok(norm(a.forces[0].map((v, i) => v - b.forces[0][i])) > 1e-4);
    for (let i = 0; i <= 44; i++) {
      const r = M.evaluate(t.now),
        s = t.now.frame;
      const f = Math.cos(((s - 3) * Math.PI) / 20);
      near(r.wave.factor, f);
      const visual = Q.valence(t.now, D.inspectChem(t.now), d.ids[0]);
      equal(
        visual.field,
        d.field.map((x) => x * f),
      );
      near(r.electronic.bandEnergy, visual.energy);
      if (i === 10 || i === 30) {
        near(r.peak, 0, 1e-14);
        near(norm(r.induced), 0, 1e-14);
        near(visual.densityChange.norm, 0, 1e-14);
      }
      const h = 1e-4;
      const energy = (q) => M.evaluate(t.now, t.now.chem.drive, q).energy;
      // Switching on at the peak is a discrete edit. At the origin
      // compare the right derivative within the new experiment.
      const change =
        i === 0
          ? -3 * energy(s) + 4 * energy(s + h) - energy(s + 2 * h)
          : energy(s + h) - energy(s - h);
      near(r.wave.power, change / (2 * h * D.DT), 3e-10);
      if (i < 44) t.advance();
    }
    const sample = N.packet(t);
    const trace = E.motionCSV(t);
    assert.equal(verify(trace).count, 45);
    assert.equal(sample.electronicResponse.wave.kind, 'cosine');
    equal(sample.electronicResponse.field, M.evaluate(t.now).wave.field);
    const back = new N.Tape(N.restore(JSON.parse(JSON.stringify(sample))));
    assert.equal(E.motionCSV(back), trace);
    back.seek(13);
    near(M.evaluate(back.now).wave.factor, 0);
    assert.equal(verify(L.sweepCSV(L.sweep(back.now))).count, key === 'nitrogen' ? 86 : 61);
    back.change('反向', (w) =>
      M.retune(
        w,
        d.field.map((x) => -x),
      ),
    );
    assert.equal(back.now.chem.drive.wave.origin, 3);
    for (let i = 0; i < 10; i++) back.advance();
    equal(M.evaluate(back.now).wave.field, d.field);
    assert.equal(verify(E.motionCSV(back)).count, 11);
    for (const k of [
      'waveform',
      'wave_origin',
      'duration_fs',
      'peak_x_V_A',
      'field_rate_z_V_A_fs',
      'wave_power_eV_fs',
    ]) {
      const lines = trace.trim().split('\n'),
        j = lines[0].split(',').indexOf(k);
      assert.ok(j >= 0, k);
      const fields = lines[4].split(',');
      fields[j] = '-0.012345678';
      lines[4] = fields.join(',');
      assert.throws(() => verify(lines.join('\n')), k);
    }
  });
  test(key + ' · 脉冲在原子积分子步施力，退场后留下运动差异', () => {
    const t = new N.Tape(L.page(key));
    t.change('脉冲', (w) => M.program(w, 'pulse', 4));
    const d = t.now.chem.drive;
    const snapshot = structuredClone(t.now);
    const unforced = structuredClone(t.now);
    M.configure(unforced, null);
    const sampleTimes = [];
    const original = Q.kick;
    Q.kick = (...args) => {
      sampleTimes.push(args.at(-1));
      return original(...args);
    };
    try {
      t.advance();
    } finally {
      Q.kick = original;
    }
    assert.ok(sampleTimes.length >= 4);
    const sub = sampleTimes.length / 2;
    for (let i = 0; i < sub; i++) {
      near(sampleTimes[2 * i], i / sub);
      near(sampleTimes[2 * i + 1], (i + 1) / sub);
    }
    D.step(unforced);
    assert.ok(t.now.bodies.some((a, i) => a.vx !== unforced.bodies[i].vx));
    near(M.evaluate(snapshot).peak, 0);
    equal(M.signal(d, 20).field, d.field);
    for (let i = 1; i < 60; i++) {
      t.advance();
      D.step(unforced);
      const a = M.evaluate(t.now);
      if (t.now.frame >= 40) {
        near(a.peak, 0, 1e-15);
        near(a.wave.power, 0, 1e-15);
        near(a.wave.factor, 0, 1e-15);
      }
    }
    assert.ok(E.driveTrace(t).last.rms > 1e-10);
    assert.equal(verify(E.motionCSV(t)).count, 61);
    t.change('固定响应', (w) => L.profile(w, false));
    t.change('再次触发', (w) => M.program(w, 'pulse', 2));
    for (let i = 0; i < 10; i++) t.advance();
    assert.equal(verify(E.motionCSV(t)).count, 11);
    equal(M.evaluate(t.now).wave.field, d.field);
    M.program(t.now, 'constant');
    assert.ok(!Object.hasOwn(t.now.chem.drive, 'wave'));
    assert.equal(M.evaluate(t.now).wave, undefined);
  });
}
test('拒绝越界、时长不可复现或包含外来字段的外场计划', () => {
  const w = frame('methylene');
  const save = structuredClone(w.chem.drive);
  for (const n of [Infinity, 0, 1.9, 201, 2.01, '4', NaN])
    assert.throws(() => M.program(w, 'pulse', n));
  assert.throws(() => M.program(w, 'invalid', 2));
  assert.deepEqual(w.chem.drive, save);
  M.program(w, 'cosine', 2.1);
  const d = w.chem.drive;
  assert.equal(M.valid(w, d), true);
  for (const wave of [
    null,
    {},
    { ...d.wave, origin: 1 },
    { ...d.wave, ticks: 4.5 },
    { ...d.wave, trajectory: [] },
    { ...d.wave, kind: 'unknown' },
  ]) {
    assert.equal(M.valid(w, { ...d, wave }), false);
  }
});
test('N₂ · 只有核间距变化也会产生相反的轴向极化力', () => {
  const w = frame('nitrogen');
  const rows = [];
  for (const bohr of [1.75, 1.802, 1.954, 2.07, 2.31, 2.6]) {
    L.setGeometry(w, { bohr });
    M.retune(w, [0, 0.019, 0]);
    const s = M.evaluate(w),
      k = s.electronic.surface;
    near(k.bohr, bohr);
    near(norm(s.permanent), 0);
    near(s.forces[1][0], 0.5 * M.volume * 0.019 ** 2 * k.dTransverse, 1e-12);
    assert.ok(s.forces[1][0] > 0);
    near(s.electronic.tensorMean, k.mean);
    near(k.mean, (k.parallel + 2 * k.transverse) / 3);
    rows.push(k.mean);
    M.retune(w, [0.019, 0, 0]);
    const q = M.evaluate(w);
    near(q.forces[1][0], 0.5 * M.volume * 0.019 ** 2 * k.dParallel, 1e-12);
    assert.ok(q.forces[1][0] > s.forces[1][0]);
    near(q.electronic.tensorMean, s.electronic.tensorMean);
  }
  assert.ok(rows.every((v, i) => i === 0 || v > rows[i - 1]));
  for (const [r, ref, u] of [
    [1.75, 9.82554, 0.00796],
    [2.07, 11.6419, 0.0117],
    [2.6, 14.8561, 0.04],
  ]) {
    const k = R.nitrogen(r * 0.529177210544);
    near(k.mean / 0.529177210544 ** 3, ref, u);
    assert.ok(Math.abs(k.mean / 0.529177210544 ** 3 - ref) > 1e-10);
  }
});
test('256 种受场构型的坐标导数与刚体变换，包括校准区内、边缘和区外', () => {
  let seed = 750398;
  const uniform = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (const key of initial) {
    const seedState = frame(key);
    let inside = 0;
    for (let i = 0; i < 128; i++) {
      const w = structuredClone(seedState);
      const mean = 1.055 + uniform() * 0.1;
      const delta = (uniform() - 0.5) * 0.108;
      const ch2 =
        i % 2
          ? { r1: mean + delta, r2: mean - delta, angle: 92 + 20 * uniform() }
          : {
              r1: 1.065 + uniform() * 0.075,
              r2: 1.065 + uniform() * 0.075,
              angle: 96 + 12 * uniform(),
            };
      L.setGeometry(w, key === 'methylene' ? ch2 : { bohr: 1.705 + uniform() * 0.936 });
      M.retune(
        w,
        axes.map(() => (uniform() - 0.5) * 0.022),
      );
      const a = M.evaluate(w);
      inside += Number(a.electronic.surface.within);
      gradient(w);
      rotate(w);
      const b = M.evaluate(w);
      near(a.energy, b.energy);
      equal(rot(a.permanent), b.permanent);
      near(a.electronic.bandEnergy, b.electronic.bandEnergy);
      near(
        b.electronic.charges.reduce((x, y) => x + y, 0),
        0,
      );
      a.forces.forEach((f, j) => equal(rot(f), b.forces[j]));
      if (i % 8 === 0) verify(L.sweepCSV(L.sweep(w)));
    }
    assert.ok(inside > 0 && inside < 128);
  }
});
test('CH₂ · 两氢置换、对称极限和不同键长的横向偶极', () => {
  const w = frame('methylene');
  const a = M.evaluate(w);
  const [u, v] = w.bodies.slice(1);
  for (const k of axes) [u[k], v[k]] = [v[k], u[k]];
  const b = M.evaluate(w);
  equal(a.permanent, b.permanent);
  equal(a.induced, b.induced);
  equal(a.forces[1], b.forces[2]);
  equal(a.electronic.rawDipole, b.electronic.rawDipole);
  near(a.electronic.charges[1], b.electronic.charges[2]);
  near(a.electronic.bonds[0].index, b.electronic.bonds[1].index);
  assert.ok(Math.abs(b.electronic.surface.lateral) > 0.001);
  near(a.electronic.surface.lateral, -b.electronic.surface.lateral);
  L.setGeometry(w, L.paper);
  const k = M.evaluate(w);
  near(k.electronic.surface.lateral, 0);
  near(k.electronic.tensor[0][2], 0);
  L.setGeometry(w, { r1: 1.09, r2: 1.09, angle: 101.9444881395 });
  const shift = norm(M.evaluate(w).permanent) - norm(k.permanent);
  assert.ok(shift > 0.02 && shift < 0.05);
});
test('同一构型、外场和世界规则给出相同密度，与接入时刻和选择顺序无关', () => {
  const V = require('../src/live-valence');
  for (const [key, p] of Object.entries(Q.channels)) assert.equal(V.lengths[key], p.r0);
  for (const key of initial) {
    const w = frame(key);
    L.setGeometry(w, key === 'nitrogen' ? { bohr: 1.86 } : L.paper);
    const d = w.chem.drive,
      before = M.evaluate(w);
    const orbitals = () => Q.valence(w, D.inspectChem(w), d.ids[0]);
    const first = orbitals();
    M.configure(w, null);
    L.connect(w, d.ids.slice().reverse(), d.field);
    const after = M.evaluate(w),
      second = orbitals();
    near(first.densityChange.norm, second.densityChange.norm, 1e-10);
    equal(before.electronic.rawDipole, after.electronic.rawDipole);
    equal(before.electronic.charges, after.electronic.charges.slice().reverse());
    equal(
      before.electronic.levels.map((l) => l.energy),
      after.electronic.levels.map((l) => l.energy),
    );
    equal(before.permanent, after.permanent);
    equal(before.induced, after.induced);
    // Changing the world rule changes hopping on the same coordinates,
    // both in the energy inspection and the visible orbital calculation.
    w.chem.settings.scale = 1.03;
    const scaled = M.evaluate(w).electronic;
    assert.equal(scaled.bondScale, 1.03);
    near(scaled.bandEnergy, orbitals().energy);
    assert.ok(Math.abs(scaled.bandEnergy - after.electronic.bandEnergy) > 0.01);
  }
});
test('拒绝伪造的响应版本或不可能的自旋，断键后撤场', () => {
  const w = frame('methylene'),
    d = w.chem.drive;
  for (const patch of [
    { response: null },
    { response: 'unknown' },
    { arbitrary: true },
    { spin: 2 },
  ]) {
    assert.equal(M.valid(w, { ...d, ...patch }), false);
  }
  assert.equal(M.valid(w, d), true);
  assert.throws(() => M.retune(w, [0, 0, Infinity]));
  w.chem.edges.pop();
  assert.equal(M.evaluate(w), null);
  D.reconcileChem(w);
  assert.ok(!w.chem.drive);
});
test('在原场景连接用户分子，保留其他原子、原速度和键势', () => {
  for (const key of initial) {
    const w = frame(key),
      ids = w.chem.drive.ids.slice();
    M.configure(w, null);
    D.add(w, 'h', { x: 4, y: 0, z: 1.85 });
    const before = structuredClone(w);
    L.connect(w, ids.slice().reverse());
    assert.deepEqual(w.bodies, before.bodies);
    assert.deepEqual(w.chem.settings, before.chem.settings);
    assert.deepEqual(w.chem.edges, before.chem.edges);
    assert.deepEqual(
      M.evaluate(w).atoms.map((a) => a.id),
      ids.slice().reverse(),
    );
    assert.throws(() => L.connect(w, ids));
    const out = D.inspectChem(w);
    const other = out.forces.get(w.bodies.at(-1));
    near(Math.hypot(...xyz(other)), 0);
    M.configure(w, null);
    assert.deepEqual(w, before);
    assert.throws(() => L.connect(w, [...ids, w.bodies.at(-1).id]));
    assert.ok(!w.chem.drive);
  }
});
test('三重态不使用单重态曲面，允许对照价轨道的自旋占据', () => {
  const w = frame('methylene'),
    d = w.chem.drive;
  d.spin = 3;
  const state = M.evaluate(w).electronic;
  assert.equal(state.surface.type, 'local');
  near(
    state.levels.reduce((s, r) => s + r.alpha - r.beta, 0),
    2,
  );
  assert.ok(Q.valence(w, D.inspectChem(w), d.ids[0]).open);
  gradient(w);
});
for (const key of initial)
  test(key + ' · 真实密度差在零场消失，翻转场时增减方向交换', () => {
    const w = frame(key),
      surface = require('../src/live-orbital-surface');
    const get = () => Q.valence(w, D.inspectChem(w), w.bodies[0].id);
    const a = get();
    const { matrix, trace } = a.densityChange;
    near(trace, 0, 1e-10);
    assert.ok(a.densityChange.norm > 1e-5);
    const step = 0.37,
      base = [-1, -0.6, 0.7],
      dims = [6, 4, 5];
    const values = (system) => {
      const grid = new Float64Array(120);
      const peak = surface.grid(system, w.bodies, 'response', base, step, dims, grid);
      assert.ok(peak > 0);
      let i = 0;
      for (let z = 0; z < dims[2]; z++)
        for (let y = 0; y < dims[1]; y++)
          for (let x = 0; x < dims[0]; x++) {
            const p = { x: x * step + base[0], y: y * step + base[1], z: z * step + base[2] };
            const direct = system.levels.reduce(
              (s, l, j) => s + l.occupation * Q.TB.amplitude(system, w.bodies, j, p) ** 2,
              0,
            );
            const raw = off.levels.reduce(
              (s, l, j) => s + l.occupation * Q.TB.amplitude(off, w.bodies, j, p) ** 2,
              0,
            );
            near(grid[i++], direct - raw, 2e-10);
          }
      return grid;
    };
    const plus = surface.build(a, w.bodies, 'response', 0.15);
    assert.ok(plus.some((f) => f.sign === 1) && plus.some((f) => f.sign === -1));
    M.retune(w, [0, 0, 0]);
    const off = get();
    assert.equal(off.densityChange.norm, 0);
    assert.equal(surface.build(off, w.bodies, 'response').length, 0);
    const a0 = values(a);
    M.retune(
      w,
      a.field.map((x) => -x),
    );
    const b = get(),
      b0 = values(b);
    const scalar = a0.reduce((s, x, i) => s + x * b0[i], 0) / (norm(a0) * norm(b0));
    assert.ok(scalar < -0.99, scalar);
    const flipped = structuredClone(a);
    flipped.levels.forEach((l) => {
      l.coeff = l.coeff.map((x) => -x);
    });
    assert.deepEqual(Q.TB.difference(flipped, off).matrix, matrix);
  });
test('键角扫描力矩与按弧度求得的能量导数相符，氮分子只标注三处留出距离', () => {
  for (const key of initial) {
    const w = frame(key);
    M.retune(w, [0.02, -0.02, 0.02]);
    const rows = L.sweep(w);
    assert.equal(verify(L.sweepCSV(rows)).count, rows.length);
    if (key === 'nitrogen') {
      assert.deepEqual(
        rows.filter((r) => r.reference_A3 !== '').map((r) => r.R_bohr),
        [1.75, 2.07, 2.6],
      );
      assert.equal(rows.filter((r) => r.in_training_range).length, 76);
      rows[9].reference_A3 = 3;
      assert.throws(() => verify(L.sweepCSV(rows)));
    } else {
      for (const a of [96, 99, 103.9, 108]) {
        L.setGeometry(w, { angle: a });
        const tau = L.bendForce(L.geometry(w), M.evaluate(w));
        const e = (v) => {
          L.setGeometry(w, { angle: v });
          return M.evaluate(w).energy;
        };
        near(tau, (e(a - 0.0001) - e(a + 0.0001)) / ((0.0002 * Math.PI) / 180), 2e-9);
      }
      rows[10].bend_torque_eV_rad += 1;
      assert.throws(() => verify(L.sweepCSV(rows)));
    }
  }
});
test('扫描在副本上求解，不覆盖初态，直读任一构型能复现结果', () => {
  for (const key of initial) {
    const w = frame(key);
    for (let i = 0; i < 13; i++) D.step(w);
    const before = structuredClone(w),
      rows = L.sweep(w);
    assert.deepEqual(w, before);
    assert.equal(rows.length, key === 'nitrogen' ? 86 : 61);
    assert.equal(L.sweepCSV(rows).trim().split('\n').length, rows.length + 1);
    assert.ok(!L.sweepCSV(rows).includes('NaN'));
    assert.equal(verify(L.sweepCSV(rows)).count, rows.length);
    const tampered = structuredClone(rows);
    tampered[10].energy_eV += 0.001;
    assert.throws(() => verify(L.sweepCSV(tampered)));
    const a = rows[17];
    L.setGeometry(w, key === 'nitrogen' ? { bohr: a.R_bohr } : { angle: a.angle_deg });
    const s = M.evaluate(w);
    near(norm(s.permanent), a.permanent_D);
    near(s.energy, a.energy_eV);
    near(s.electronic.tensorMean, a.alpha_A3);
    M.retune(w, [0, 0, 0]);
    const free = L.sweep(w)[17];
    near(free.induced_D, 0);
    near(free.energy_eV, 0);
    near(free.permanent_D, a.permanent_D);
    near(free.alpha_A3, a.alpha_A3);
  }
});
