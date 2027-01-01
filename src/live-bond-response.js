'use strict';
// Static electronic descriptors are independent of the actuator, initial
// velocities and target. All four mechanical multipliers are fitted from
// measured increments. No scene solver or target observations enter predict.
const LiveBondResponse = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics') : LiveDynamics;
  const clamp = (t) => Math.min(1, Math.max(0, t));
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const round = (x) => Number(x.toPrecision(10));
  const spectrum = new Map();
  const upper = 2.12,
    lower = 0.68,
    grid = 288;
  const cutoffStart = Math.round(((1.5 - lower) * grid) / (upper - lower));
  function table(kind, hopping) {
    const key = kind + ':' + hopping;
    if (spectrum.has(key)) return spectrum.get(key);
    if (
      !Object.hasOwn(D.chemistry.channels, kind) ||
      !Number.isFinite(hopping) ||
      hopping < 0 ||
      hopping > 2
    )
      throw Error('双原子电子特征无效');
    const a = { id: 1, k: kind[0], x: 0, y: 0, z: 0 },
      b = { id: 2, k: kind[1], x: 0, y: 0, z: 0 };
    const values = new Float64Array(grid + 1);
    for (let j = 0; j < grid; j++) {
      const r = (b.x = lower + ((upper - lower) * j) / grid);
      const bond = { id: '1:2', a, b, r, r0: 1, u: { x: 1, y: 0, z: 0 } };
      const orbital = D.chemistry.TB.solve([a, b], [bond], hopping);
      values[j] = orbital.interactions[0]?.gradient.x ?? 0;
    }
    if (spectrum.size >= 24) spectrum.delete(spectrum.keys().next().value);
    spectrum.set(key, values);
    return values;
  }
  // Local polynomial interpolation in relative distance. Both the value and
  // the force vanish at the upper end of the active range.
  function at(t, x) {
    if (x >= upper) return 0;
    const j = ((Math.max(lower, x) - lower) * grid) / (upper - lower);
    // The hopping envelope starts tapering at 1.5 r0. Its force has
    // different one-sided derivatives there. Never fit across that knot.
    const a =
        x < 1.5
          ? Math.max(0, Math.min(cutoffStart - 3, Math.floor(j) - 1))
          : Math.max(cutoffStart, Math.min(grid - 3, Math.floor(j) - 1)),
      u = j - a;
    return (
      (-t[a] * (u - 1) * (u - 2) * (u - 3)) / 6 +
      (t[a + 1] * u * (u - 2) * (u - 3)) / 2 -
      (t[a + 2] * u * (u - 1) * (u - 3)) / 2 +
      (t[a + 3] * u * (u - 1) * (u - 2)) / 6
    );
  }
  function kernel(m) {
    const chart = table(m.kind, m.hopping);
    const { equilibrium: r0, alpha, drag, mass, forceScale } = m;
    const ratio = m.coupling / (r0 * forceScale),
      damp = (drag * mass) / forceScale;
    const h = m.tick / D.substeps;
    const load = (x, r) => (m.rig === 'clamp' ? x : x * (m.length - r));
    function basis(r, v) {
      const u = r / r0;
      if (u >= upper) return [0, 0, 0, 0];
      const z = Math.exp(-alpha * (Math.max(lower * r0, r) - r0));
      const a = clamp((u - 1.5) / 0.62),
        s = (1 - a) ** 2 * (1 + 2 * a);
      const taper = (6 * a * (1 - a)) / (0.62 * r0 * alpha);
      const b = clamp((u - 1.04) / 0.88);
      return [
        z * (s + taper),
        -z * z * (2 * s + taper),
        damp * v * (1 - b) ** 2 * (1 + 2 * b),
        ratio * at(chart, u),
      ];
    }
    // Independent scalar projection along the internuclear axis. The
    // external work is evaluated at both ends of each split step.
    function advance(r, v, x, c) {
      for (let j = 0; j < D.substeps; j++) {
        v += (0.5 * h * (load(x, r) - forceScale * dot(basis(r, v), c))) / mass;
        r += h * v;
        v += (0.5 * h * (load(x, r) - forceScale * dot(basis(r, v), c))) / mass;
      }
      return [r, v];
    }
    return { basis, advance, load };
  }
  function valid(m) {
    return (
      !!m &&
      typeof m === 'object' &&
      !Array.isArray(m) &&
      Object.keys(m).sort().join(',') === 'coefficients,drives,error,points,span' &&
      Number.isInteger(m.drives) &&
      m.drives >= 2 &&
      m.drives <= 64 &&
      Number.isInteger(m.points) &&
      m.points >= 24 &&
      m.points <= 120000 &&
      Number.isFinite(m.error) &&
      m.error >= 0 &&
      m.error <= 0.08 &&
      Array.isArray(m.coefficients) &&
      m.coefficients.length === 4 &&
      m.coefficients.every((x) => Number.isFinite(x) && x > 0 && x < 12) &&
      Array.isArray(m.span) &&
      m.span.length === 2 &&
      m.span.every((x) => Number.isFinite(x) && x >= 0.65 && x <= 2.15) &&
      m.span[0] < m.span[1]
    );
  }
  function experiment(m) {
    if (!m || !m.kind || !(m.coupling > 0 && m.hopping > 0)) return null;
    const { advance, basis, load } = kernel(m);
    const data = [],
      tracks = new Set();
    function observe(x, r, v) {
      if (!r || !v || r.length !== v.length || !Number.isFinite(x)) return;
      for (let i = 1; i < r.length; i++) {
        const left = r[i - 1],
          right = r[i],
          u = v[i - 1],
          w = v[i];
        if (
          ![left, right, u, w].every(Number.isFinite) ||
          Math.min(left, right) < lower * m.equilibrium ||
          Math.max(left, right) > upper * m.equilibrium
        )
          continue;
        data.push({ x, left, right, u, w });
        tracks.add(x);
      }
    }
    // Local shooting with measured r and dr as independent initial states.
    // The normal equations operate on the data from one *source* run only.
    function regression(solve, initial = null, priorStrength = 0) {
      if (data.length < (initial ? 8 : 24)) return null;
      const d = m.mass / (m.tick * m.forceScale);
      const seed = data.map(({ x, left, right, u, w }) => {
        const b = basis(left, u),
          c = basis(right, w);
        const y = (load(x, left) + load(x, right)) / (2 * m.forceScale) - d * (w - u);
        return [b.map((z, j) => (z + c[j]) / 2), y, 1];
      });
      const norm = Array.from({ length: 4 }, (_, i) =>
        Math.sqrt(seed.reduce((s, [b]) => s + b[i] * b[i], 0) / seed.length),
      );
      if (norm.some((t) => !(t > 1e-9))) return null;
      const scaled = (rows) => rows.map(([a, y, w]) => [a.map((z, j) => z / norm[j]), y, w]);
      let c = initial ? initial.slice() : solve(4, scaled(seed), 1e-9).map((z, j) => z / norm[j]);
      const response = (o, weights) => d * (advance(o.left, o.u, o.x, weights)[1] - o.w);
      const rms = (weights) =>
        Math.sqrt(data.reduce((s, o) => s + response(o, weights) ** 2, 0) / data.length);
      const before = rms(c);
      for (let step = 0; step < (initial ? 2 : 4); step++) {
        const rows = data.map((o) => {
          const y = response(o, c);
          const jac = c.map((w, j) => {
            const temp = c.slice(),
              dx = 1e-5 * Math.max(1, Math.abs(w));
            temp[j] += dx;
            return (response(o, temp) - y) / dx;
          });
          return [jac, -y, 1];
        });
        if (initial)
          for (let j = 0; j < 4; j++) {
            const dir = [0, 0, 0, 0];
            dir[j] = 1;
            rows.push([dir, initial[j] - c[j], priorStrength * data.length]);
          }
        const delta = solve(4, scaled(rows), 1e-10).map((z, j) => z / norm[j]);
        const next = c.map((v, j) => v + delta[j]);
        if (!next.every(Number.isFinite) || rms(next) > rms(c) + 1e-10) break;
        c = next;
        if (Math.max(...delta.map(Math.abs)) < 1e-7) break;
      }
      if (c.some((v) => !(v > 0 && v < 12))) return null;
      return {
        coefficients: c.map(round),
        points: data.length,
        drives: tracks.size,
        span: [
          round(data.reduce((v, o) => Math.min(v, o.left, o.right), Infinity) / m.equilibrium),
          round(data.reduce((v, o) => Math.max(v, o.left, o.right), 0) / m.equilibrium),
        ],
        error: round(rms(c)),
        before: round(before),
      };
    }
    function learn(solve, min = 3) {
      if (tracks.size < min) return null;
      const result = regression(solve);
      if (!result) return null;
      delete result.before;
      return valid(result) ? result : null;
    }
    function adapt(prior, solve) {
      if (!prior || tracks.size !== 1) return null;
      const r = regression(solve, prior.coefficients, 1e-5);
      if (
        !r ||
        r.error >= r.before ||
        r.coefficients.some(
          (c, i) => Math.abs(c - prior.coefficients[i]) > 0.2 * prior.coefficients[i],
        )
      )
        return null;
      // A reduction in training error alone is expected with four new
      // coefficients. Penalize them more strongly on short baselines
      // (AICc-style heuristic; consecutive increments are correlated).
      const k = r.coefficients.length,
        n = r.points;
      const penalty = 2 * k + (2 * k * (k + 1)) / (n - k - 1);
      if (n <= k + 1 || 2 * n * Math.log(r.before / Math.max(1e-12, r.error)) <= penalty)
        return null;
      return {
        ...prior,
        prior: prior.coefficients,
        coefficients: r.coefficients,
        baselineFit: { points: r.points, before: r.before, after: r.error },
      };
    }
    return { observe, learn, adapt };
  }
  function predict(m, c, x) {
    const { advance } = kernel(m);
    let r = m.initial,
      v = m.speed;
    const out = [];
    for (let t = 0; t <= m.total; t++) {
      if (!(r > lower * m.equilibrium && r < 1e4) || !Number.isFinite(v)) return null;
      if (t >= m.total - m.window) out.push(r);
      if (t === m.total) break;
      [r, v] = advance(r, v, t < m.active ? x : 0, c);
    }
    return out;
  }
  return { experiment, predict, valid, kernel, tableSize: grid + 1 };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveBondResponse;
