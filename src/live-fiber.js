'use strict';
// Uniaxial thought experiment. Repeat identical oriented molecules with a
// user-specified, massless longitudinal connector. No crystalline phase is assumed.
const LiveFiber = (() => {
  const Nu =
    typeof module === 'object' && module.exports ? require('./live-nuclides.js') : LiveNuclides;
  const evA2 = 16.02176634; // N/m per eV/Å²
  const axes = ['x', 'y', 'z'];
  const config = {
    joint: ['连接刚度', 80, 0.1, 800, 'N/m'],
    gap: ['连接长度', 2, 0.1, 8, 'Å'],
    site: ['单链截面', 16, 1, 500, 'Å²'],
    fill: ['排布占比', 0.78, 0.01, 1, ''],
    length: ['试样标距', 10, 0.01, 1e4, 'mm'],
    section: ['试样截面', 0.1, 0.0001, 1e4, 'mm²'],
    strain: ['轴向应变', 1, -2, 2, '%'],
  };
  const defaults = Object.fromEntries(Object.entries(config).map(([k, v]) => [k, v[1]]));
  const params = (v) =>
    Object.entries(config).every(
      ([k, [, , lo, hi]]) => Number.isFinite(v[k]) && v[k] >= lo && v[k] <= hi,
    );
  function settings(options = {}) {
    const result = { ...defaults, ...options };
    if (!params(result) || Object.keys(result).some((k) => !Object.hasOwn(config, k)))
      throw Error('检查试样几何、连接刚度和应变范围');
    return result;
  }
  const delta = (x, i, j) => axes.map((_, k) => x[3 * j + k] - x[3 * i + k]);
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  function spans(m) {
    const rows = [];
    for (let i = 0; i < m.ids.length; i++)
      for (let j = i + 1; j < m.ids.length; j++) {
        const a = m.ids[i],
          b = m.ids[j],
          d = delta(m.minimum.x, i, j);
        const r = Math.hypot(...d);
        if (r >= 0.1) rows.push({ id: a + '/' + b, a, b, r, i, j });
      }
    // Prefer the greatest span. Keep ties independent of floating point noise.
    return rows.sort(
      (a, b) => Math.round(b.r * 1e6) - Math.round(a.r * 1e6) || a.a - b.a || a.b - b.b,
    );
  }
  function axial(m, id) {
    const rows = spans(m),
      pick = id == null ? rows[0] : rows.find((o) => o.id === id);
    if (!pick) throw Error('请在同一分子内指定两个不同的夹持端');
    const { a, b, i, j, r } = pick,
      axis = delta(m.minimum.x, i, j).map((x) => x / r);
    // Compliance b^T H^+ b. Rigid modes have zero projection on the end distance.
    const compliance = m.modes.map(
      (mode) => (dot(axis, delta(mode.displacement, i, j)) / mode.omega) ** 2,
    );
    const total = compliance.reduce((s, x) => s + x, 0),
      spring = evA2 / total;
    if (!Number.isFinite(spring) || spring < 1e-6 || spring > 1e7)
      throw Error('夹持方向缺少可靠的振动响应');
    return { a, b, span: r, spring, shares: compliance.map((v) => v / total) };
  }
  function make(m, id, options = {}) {
    const { a, b, span, spring } = axial(m, id);
    return {
      ...settings(options),
      a,
      b,
      span,
      spring,
      ids: m.ids.slice(),
      frame: m.frame,
      formula: m.formula,
      molar: m.molar,
    };
  }
  function connected(w, g) {
    const seen = new Set([g.a]);
    for (const id of seen)
      for (const e of w.chem.edges) {
        if (e.a === id) seen.add(e.b);
        if (e.b === id) seen.add(e.a);
      }
    return seen.size === g.ids.length && g.ids.every((id) => seen.has(id));
  }
  function valid(w, g) {
    if (
      !g ||
      typeof g !== 'object' ||
      Array.isArray(g) ||
      !params(g) ||
      Object.keys(g).length !== Object.keys(config).length + 8 ||
      !Array.isArray(g.ids) ||
      g.ids.length < 2 ||
      g.ids.length > 12 ||
      !Number.isSafeInteger(g.frame) ||
      g.frame < 0 ||
      g.frame > w.frame ||
      !Number.isFinite(g.span) ||
      g.span < 0.1 ||
      g.span > 60 ||
      !Number.isFinite(g.spring) ||
      g.spring < 1e-6 ||
      g.spring > 1e7 ||
      !g.ids.includes(g.a) ||
      !g.ids.includes(g.b) ||
      g.a === g.b ||
      new Set(g.ids).size !== g.ids.length
    )
      return false;
    let molar = 0;
    const counts = {},
      mass = Nu.mean;
    for (const id of g.ids) {
      const o = w.bodies.find((x) => x.id === id);
      if (!o || !Object.hasOwn(mass, o.k) || !Nu.valid(o)) return false;
      counts[o.k] = (counts[o.k] || 0) + 1;
      molar += Nu.weight(o);
    }
    const order = counts.c ? 'chno' : counts.n ? 'nho' : 'ho';
    const formula = [...order]
      .filter((k) => counts[k])
      .map((k) => k.toUpperCase() + (counts[k] === 1 ? '' : counts[k]))
      .join('');
    return formula === g.formula && g.molar === +molar.toFixed(6) && connected(w, g);
  }
  function predict(g) {
    const period = g.span + g.gap,
      unit = 1 / (1 / g.spring + 1 / g.joint),
      factor = g.fill / g.site;
    const modulus = unit * period * factor * 10; // GPa
    const density = (((g.molar * 1e27) / 6.02214076e23) * factor) / period;
    const sound = Math.sqrt((modulus * 1e9) / density);
    const stress = modulus * g.strain * 10; // MPa, strain entered as percent
    const elongation = (g.length * g.strain) / 100;
    const extension = (period * g.strain) / 100;
    return {
      period,
      unit,
      modulus,
      density,
      sound,
      stress,
      elongation,
      force: stress * g.section,
      stiffness: (modulus * 1000 * g.section) / g.length,
      span: g.span + (extension * unit) / g.spring,
    };
  }
  function read(w, g = w.chem?.gauge) {
    if (!g) return null;
    const a = w.bodies.find((o) => o.id === g.a),
      b = w.bodies.find((o) => o.id === g.b);
    if (!a || !b) return null;
    const r = Math.hypot(...axes.map((k) => b[k] - a[k]));
    const stretch = ((g.span + g.gap) * g.strain) / 100 + g.span - r;
    const tension = (g.joint * stretch) / evA2; // eV/Å
    const stress = ((g.joint * stretch * g.fill) / g.site) * 1e4;
    return {
      frame: w.frame,
      span: r,
      tension,
      stress,
      force: stress * g.section,
      energy: 0.5 * stretch * tension,
    };
  }
  function apply(w, out) {
    const g = w.chem?.gauge;
    if (!g) return out;
    const s = read(w, g),
      a = out.atoms.find((o) => o.id === g.a),
      b = out.atoms.find((o) => o.id === g.b);
    if (!s || !a || !b) return out;
    if (s.span > 1e-9)
      for (const k of axes) {
        const f = (s.tension * (b[k] - a[k])) / s.span;
        out.forces.get(a)[k] -= f;
        out.forces.get(b)[k] += f;
      }
    out.gauge = s;
    if (out.energy) {
      out.energy.fixture = s.energy;
      out.energy.total += s.energy;
    }
    return out;
  }
  return { config, defaults, settings, spans, axial, make, valid, connected, predict, read, apply };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveFiber;
