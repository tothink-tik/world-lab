'use strict';
// Positive displacement is along the chamber's local +X. L·kPa = N·m.
// A fixed guide constrains the attached centre, never the shape's orientation.
const Pneumatics = (() => {
  const node = typeof module === 'object' && module.exports;
  const Law = node ? require('./live-gas-law.js') : LiveGasLaw;
  const P = node ? require('./physics.js') : WorldPhysics;
  const B = node ? require('./macro-body.js') : MacroBody;
  const { basis, inner, diff, norm, offset, times } = P;
  const constants = Object.freeze({
    R: 8.31446261815324,
    T: 298.15,
    NA: 6.02214076e23,
    kH: 0.00078,
  });
  const { R, T, kH } = constants;
  const defaults = Object.freeze({
    area: 5,
    base: 0.5,
    stroke: 1.25,
    outside: 101.325,
    damping: 6,
    mode: 'isothermal',
    gamma: 1.4,
    arm: 0.88,
  });
  const bounds = {
    area: [0.1, 100],
    base: [0.5, 10],
    stroke: [0.01, 5],
    outside: [0, 1000],
    damping: [0, 500],
    gamma: [1.01, 2],
    arm: [0.1, 10],
  };
  const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const find = (w, id) => w.bodies.find((o) => o.id === id);
  const link = (w, id) => w.pistons?.find((s) => s.cell === id || s.load === id);
  const pairs = (w) =>
    (w.pistons || []).map((s) => ({ s, c: find(w, s.cell), b: find(w, s.load) }));
  const temperature = (c) => c.temperature ?? T;
  const liters = (s, x) => s.base + s.area * 0.1 * x;
  const mol = (c) => (c.feed ? c.amount * 0.001 : 0);
  function gas(c) {
    const n = mol(c),
      temp = temperature(c);
    const pressure = n / (c.volume / (R * temp) + (kH * c.water) / 100);
    const liquid = kH * pressure * c.water * 10;
    return { pressure, liquid, gas: n * 1000 - liquid, total: n * 1000 };
  }
  function geometry(c, s, x = s.x) {
    const axis = basis(c).i;
    return { axis, start: offset(c, axis, s.arm), point: offset(c, axis, s.arm + x) };
  }
  function read({ s, c, b }) {
    const { axis, point } = geometry(c, s),
      p = gas(c);
    const force = (p.pressure - s.outside) * s.area * 0.1;
    const speed = inner(axis, B.speed(b));
    return {
      cell: s.cell,
      load: s.load,
      ...(c.spectralGas
        ? {
            substance: c.spectralGas.formula,
            source: c.spectralGas.source,
            thermal: Law.read(c.spectralGas, temperature(c), p.pressure),
          }
        : {}),
      axis,
      x: s.x,
      speed,
      volume: c.volume,
      temperature: temperature(c),
      ...p,
      force,
      dampingForce: -s.damping * speed,
      power: force * speed,
      gasWork: s.gasWork,
      backWork: s.backWork,
      work: s.gasWork - s.backWork,
      heatLoss: s.heatLoss,
      stopLoss: s.stopLoss,
      alignment: norm(diff(b, point)),
      mode: s.mode,
      travel: s.x / s.stroke,
      atStop: s.x <= 0 ? 'in' : s.x >= s.stroke ? 'out' : '',
    };
  }
  function valid(w) {
    if (w.bodies.some((o) => !Law.valid(o, w.frame))) return false;
    if (
      w.bodies.some(
        (o) =>
          o.k === 'cell' &&
          (!(temperature(o) > 0) ||
            !Number.isFinite(temperature(o)) ||
            temperature(o) > 1e7 ||
            (o.water > 0 && temperature(o) !== T)),
      )
    )
      return false;
    if (w.pistons === undefined) return true;
    if (!Array.isArray(w.pistons) || w.pistons.length > 24) return false;
    const ids = new Set();
    for (const s of w.pistons) {
      if (!s || ids.has(s.cell) || ids.has(s.load) || !['isothermal', 'adiabatic'].includes(s.mode))
        return false;
      const c = find(w, s.cell),
        b = find(w, s.load);
      if (c?.k !== 'cell' || !B.body(b) || !w.macro || (c.water > 0 && s.mode !== 'isothermal'))
        return false;
      ids.add(s.cell);
      ids.add(s.load);
      if (
        !Object.entries(bounds).every(
          ([k, [min, max]]) => Number.isFinite(s[k]) && s[k] >= min && s[k] <= max,
        )
      )
        return false;
      if (
        ![s.x, s.gasWork, s.backWork, s.heatLoss, s.stopLoss, c.volume].every(Number.isFinite) ||
        s.x < 0 ||
        s.x > s.stroke ||
        s.heatLoss < 0 ||
        s.stopLoss < 0 ||
        Math.abs(liters(s, s.x) - c.volume) > 1e-7
      )
        return false;
    }
    return true;
  }
  function reset(s) {
    Object.assign(s, { gasWork: 0, backWork: 0, heatLoss: 0, stopLoss: 0 });
  }
  // Work is accumulated from the pressure integral, independent of the
  // velocity integrator. Water is allowed only in the 298.15 K equilibrium case.
  function update(c, s, x) {
    const v0 = c.volume,
      v = liters(s, x),
      t = temperature(c);
    if (v === v0) {
      s.x = x;
      return;
    }
    if (c.spectralGas && s.mode === 'adiabatic') {
      const sample = Law.adiabatic(c.spectralGas, t, v / v0);
      c.temperature = sample.T;
      s.gamma = sample.gamma;
      s.gasWork += mol(c) * sample.work;
    } else if (c.feed && s.mode === 'adiabatic') {
      c.temperature = t * Math.pow(v0 / v, s.gamma - 1);
      s.gasWork += (mol(c) * R * (t - c.temperature)) / (s.gamma - 1);
    } else {
      const dissolved = (kH * c.water * R * t) / 100;
      s.gasWork += mol(c) * R * t * Math.log1p((v - v0) / (v0 + dissolved));
    }
    s.backWork += s.outside * (v - v0);
    s.x = x;
    c.volume = c.target = v;
  }
  function connect(w, cell, load, options = {}) {
    const c = find(w, cell),
      prev = link(w, cell);
    if (c?.k !== 'cell') throw Error('请选气室');
    const list = (w.pistons || []).filter((p) => p.cell !== cell);
    if (load == null) {
      w.pistons = list;
      c.target = c.volume;
      return;
    }
    const b = find(w, load);
    if (!B.body(b) || list.some((p) => p.load === load))
      throw Error('请选择未被其他气室占用的宏观负载');
    const s = { ...defaults, ...prev, cell, load };
    for (const k of [...Object.keys(bounds), 'mode'])
      if (Object.hasOwn(options, k)) s[k] = options[k];
    if (c.spectralGas) s.gamma = Law.state(c.spectralGas, temperature(c)).gamma;
    s.x = options.x ?? prev?.x ?? 0;
    reset(s);
    const volume = liters(s, s.x);
    const trial = {
      ...w,
      pistons: [...list, s],
      bodies: w.bodies.map((o) => (o === c ? { ...c, volume } : o)),
    };
    if (!valid(trial)) throw Error('检查气缸尺寸、行程和温度。含水时仅支持 298.15 K 等温');
    c.volume = c.target = volume;
    w.pistons = trial.pistons;
    align(w, cell);
  }
  // An imposed displacement (dragging the load) also compresses the gas.
  function align(w, id) {
    const s = link(w, id);
    if (!s) return;
    const c = find(w, s.cell),
      b = find(w, s.load),
      { axis, start, point } = geometry(c, s);
    if (id === s.cell) Object.assign(b, point);
    else {
      const x = clamp(inner(diff(b, start), axis), 0, s.stroke);
      update(c, s, x);
      Object.assign(b, offset(start, axis, x));
    }
    B.put(b, times(axis, inner(axis, B.speed(b))));
    delete b.lastGate;
  }
  function solver(w, dt, metric) {
    if (!w.pistons?.length) return null;
    const active = pairs(w).map((p) => ({
      ...p,
      ...geometry(p.c, p.s),
      stop: p.s.x === 0 ? 'in' : p.s.x === p.s.stroke ? 'out' : '',
    }));
    let need = 24;
    for (const { s, c, b } of active) {
      const upperGamma = c.spectralGas ? 1.4 : s.gamma;
      const upper =
        ((mol(c) * R * temperature(c)) / s.base) *
        (s.mode === 'adiabatic' ? (c.volume / s.base) ** (upperGamma - 1) : 1);
      const k = ((s.mode === 'adiabatic' ? upperGamma : 1) * upper * (0.1 * s.area) ** 2) / s.base;
      need = Math.max(need, Math.ceil(dt * Math.sqrt(k / b.massKg) * 16));
    }
    function constrain(measure) {
      for (const p of active) {
        const { s, c, b, axis, start } = p;
        const x = clamp(inner(diff(b, start), axis), 0, s.stroke);
        update(c, s, x);
        Object.assign(b, offset(start, axis, x));
        const velocity = B.speed(b),
          v = inner(velocity, axis);
        const stop = x <= 0 ? 'in' : x >= s.stroke ? 'out' : '';
        const block = stop === 'in' ? v < 0 : stop === 'out' && v > 0;
        if (block) s.stopLoss += 0.5 * b.massKg * v * v;
        if (block && stop !== p.stop && Math.abs(v) > 0.001)
          metric(w, 'stop', '活塞 ' + c.id + (stop === 'in' ? ' 到达内止点' : ' 到达外止点'), c, {
            target: b.id,
            speed: v,
            x,
          });
        p.stop = stop;
        if (!B.fixed(b)) {
          const next = times(axis, block ? 0 : v);
          measure.reaction(b, 'guide', diff(next, velocity), b.massKg);
          B.put(b, next);
        }
      }
    }
    function kick(h, measure) {
      for (const { s, c, b, axis } of active) {
        if (B.fixed(b)) continue;
        const f = (gas(c).pressure - s.outside) * s.area * 0.1;
        const u = inner(axis, B.speed(b)),
          m = b.massKg,
          d = s.damping;
        const factor = d === 0 ? h / m : -Math.expm1((-h * d) / m) / d;
        const dv = (f - d * u) * factor;
        B.put(b, offset(B.speed(b), axis, dv));
        measure.reaction(b, 'piston', axis, dv * m);
        if (d > 0) s.heatLoss += d * h * (u + dv / 2) ** 2;
      }
    }
    return {
      need,
      constrain,
      before(h, m) {
        kick(h / 2, m);
      },
      after(h, m) {
        constrain(m);
        kick(h / 2, m);
      },
    };
  }
  return {
    Law,
    constants,
    defaults,
    bounds,
    link,
    pairs,
    geometry,
    gas,
    temperature,
    read,
    valid,
    connect,
    align,
    solver,
    reset,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = Pneumatics;
