'use strict';
// Springs attach to sphere centres. State consists of immutable endpoint IDs and
// material constants. Forces, lengths and energies are always derived from the scene.
const MacroCoupling = (() => {
  const P = typeof module === 'object' && module.exports ? require('./physics.js') : WorldPhysics;
  const { V, norm, inner, diff, offset, times } = P;
  const fixed = (b) => b.pin || b.held;
  const velocity = (b) => fixed(b) ? V(0, 0, 0) : V(b.vx, b.vy, b.vz);
  const inverse = (b) => fixed(b) ? 0 : 1 / b.massKg;
  const ball = (w, id) => w.bodies.find((o) => o.id === id && o.k === 'ball' && o.massKg > 0);
  const between = (s, i, j) => (s.a === i && s.b === j) || (s.a === j && s.b === i);
  const bounds = { length: [0.02, 100], stiffness: [0.01, 200], damping: [0, 50] };
  function valid(w) {
    if (w.springs === undefined) return true;
    if (!Array.isArray(w.springs) || w.springs.length > 48) return false;
    const seen = new Set();
    for (const s of w.springs) {
      if (!s || !ball(w, s.a) || !ball(w, s.b) || s.a === s.b) return false;
      const key = [s.a, s.b].sort().join('/');
      if (seen.has(key)) return false;
      seen.add(key);
      for (const [k, [min, max]] of Object.entries(bounds))
        if (!Number.isFinite(s[k]) || s[k] < min || s[k] > max) return false;
    }
    return true;
  }
  function connect(w, a, b, params) {
    const springs = (w.springs || []).filter((s) => !between(s, a, b));
    if (params) {
      const { length, stiffness, damping } = params;
      springs.push({ a, b, length, stiffness, damping });
    }
    if (!valid({ ...w, springs })) throw Error('请选两颗不同的宏观球，并检查原长、刚度与阻尼。最多 48 根弹簧。');
    w.springs = springs;
  }
  function pairs(w) {
    return (w.springs || []).map((s) => ({ s, a: ball(w, s.a), b: ball(w, s.b) }));
  }
  function read({ s, a, b }) {
    const d = diff(b, a), length = norm(d);
    const n = length ? times(d, 1 / length) : V(1, 0, 0);
    const extension = length - s.length;
    const radial = inner(diff(velocity(b), velocity(a)), n);
    const load = s.stiffness * extension + s.damping * radial;
    return { length, extension, radial, load, force: times(n, load),
      potential: 0.5 * s.stiffness * extension ** 2, dissipatedPower: s.damping * radial ** 2 };
  }
  function force(w, o) {
    let f = V(0, 0, 0);
    for (const pair of pairs(w)) {
      if (o.id !== pair.a.id && o.id !== pair.b.id) continue;
      f = offset(f, read(pair).force, pair.a.id === o.id ? 1 : -1);
    }
    return f;
  }
  // An upper bound for the fastest spring mode of the connected network.
  function subdivisions(links, dt, minimum) {
    const degrees = new Map();
    let peak = 0;
    for (const { a, b, s } of links)
      for (const o of [a, b]) {
        const rate = (degrees.get(o) || 0) + s.stiffness * inverse(o);
        degrees.set(o, rate);
        peak = Math.max(peak, rate);
      }
    return Math.max(minimum, Math.ceil(dt * Math.sqrt(2 * peak) / 0.5));
  }
  // At fixed separation the relative axial velocity obeys a linear ODE. Integrate
  // the damper exactly during this kick, then apply equal and opposite impulses.
  function kick(links, t, reverse) {
    for (let i = 0; i < links.length; i++) {
      const pair = links[reverse ? links.length - i - 1 : i];
      const { a, b, s } = pair;
      const ia = inverse(a), ib = inverse(b);
      if (!ia && !ib) continue;
      const rate = (ia + ib) * s.damping;
      const impulse = times(read(pair).force, rate ? -Math.expm1(-rate * t) / rate : t);
      for (const [o, k] of [[a, ia], [b, -ib]]) {
        if (!k) continue;
        o.vx += impulse.x * k;
        o.vy += impulse.y * k;
        o.vz += impulse.z * k;
      }
    }
  }
  function totals(w) {
    let momentum = V(0, 0, 0), kinetic = 0, gravitational = 0, elastic = 0;
    for (const o of w.bodies) {
      if (o.k !== 'ball' || !o.massKg) continue;
      const v = velocity(o), m = o.massKg;
      momentum = offset(momentum, v, m);
      kinetic += 0.5 * m * inner(v, v);
      if (!fixed(o)) kinetic += 0.2 * m * o.radius ** 2 * (o.wx ** 2 + o.wy ** 2 + o.wz ** 2);
      gravitational += m * (w.macro.gravity * o.z - w.macro.gx * o.x - w.macro.gy * o.y);
    }
    for (const pair of pairs(w)) elastic += read(pair).potential;
    return { momentum, kinetic, gravitational, elastic, energy: kinetic + gravitational + elastic };
  }
  function impact(e) {
    if (e.type !== 'hit' || ![e.before, e.after, e.masses].every((v) => Array.isArray(v) && v.length === 2) ||
        ![e.id, e.target, e.seconds, ...e.masses].every(Number.isFinite) ||
        ![...e.before, ...e.after].every((v) => v && [v.x, v.y, v.z].every(Number.isFinite))) return null;
    const [m, n] = e.masses;
    const momentum = ([a, b]) => offset(times(a, m), b, n);
    const kinetic = ([a, b]) => (m * inner(a,a) + n * inner(b,b)) / 2;
    const transfer = times(diff(e.after[0], e.before[0]), m);
    const drift = norm(diff(momentum(e.after), momentum(e.before)));
    const rows = [e.id, e.target].map((id, i) => ({
      id, mass: e.masses[i], before:e.before[i], after:e.after[i],
    })).sort((a,b) => a.id - b.id);
    return { rows, seconds: e.seconds, supported: e.supported, impulse: norm(transfer),
      drift, beforeK: kinetic(e.before), afterK: kinetic(e.after) };
  }
  function explain(hit) {
    const [a, b] = hit.rows;
    if (hit.supported) return '一端被固定或抓住，支撑端可向外界传递动量。';
    const fmt = (x) => String(+x.toFixed(5));
    const change = (p) => norm(diff(p.after, p.before));
    const transfer = `两球受到方向相反的冲量，大小各为 ${fmt(hit.impulse)} N·s。`;
    const speeds = `按 Δv = J/m，球 ${a.id} 和球 ${b.id} 的速度变化量大小分别为 ${fmt(change(a))} 和 ${fmt(change(b))} m/s。`;
    const delta = hit.afterK - hit.beforeK;
    const energy = Math.abs(delta) < 1e-8 * Math.max(1,hit.beforeK)
      ? '本次接触前后，两球总平动动能在计算精度内相同。'
      : `总平动动能${delta < 0 ? '下降' : '增加'} ${fmt(Math.abs(delta))} J。可检查恢复系数、摩擦和自转能量。`;
    return transfer + speeds + energy;
  }
  return { valid, connect, between, bounds, pairs, read, force, kick, subdivisions, totals, impact, explain };
})();
if (typeof module === 'object' && module.exports) module.exports = MacroCoupling;
