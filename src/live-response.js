'use strict';
// Geometry derivatives of a neutral adiabatic electrostatic model.
// Length Å, field V/Å, dipoles eÅ internally, alpha Å^3, energy eV.
// The browser knows coefficients, never the held-out rows.
const LiveResponse = (() => {
  const node = typeof module === 'object' && module.exports;
  const table = node ? require('./live-response-data.js') : LiveResponseData;
  const law = node ? require('./live-reference.js') : LiveReference;
  const V = node ? require('./live-valence.js') : LiveValence;
  const axes = [0, 1, 2],
    debye = 4.803204713,
    bohr = 0.529177210544;
  const volume = 1 / (27.211386245981 * bohr);
  const zero = () => [0, 0, 0];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const size = (a) => Math.hypot(...a);
  const normal = (u, v) => sub(v, mul(u, dot(u, v)));
  const mapT = (T, x) => T.map((row) => dot(row, x));
  const flavour = (d) => {
    if (d.spin !== 1) return 'local';
    const key = d.kinds.slice().sort().join('');
    if (key === 'nn') return 'n2';
    if (key === 'chh' && d.method === 'cluster') {
      const center = d.ids[d.kinds.indexOf('c')];
      if (d.links.length === 2 && d.links.every((k) => k.split('/').map(Number).includes(center)))
        return 'ch2';
    }
    return 'local';
  };
  function poly(c, x) {
    let value = 0,
      slope = 0;
    for (let j = c.length - 1; j >= 0; j--) {
      slope = slope * x + value;
      value = value * x + c[j];
    }
    return [value, slope];
  }
  // Bounded C1 continuation. Outside the data interval the derivatives
  // decay; neither the extra distance nor the value is a validation point.
  function nitrogen(distance, curve) {
    const r = distance / bohr,
      end = Math.min(2.6, Math.max(1.75, r));
    const excess = Math.tanh((r - end) / 0.06);
    const x = (end + 0.06 * excess - 2.175) / 0.425;
    const dx = ((1 - excess * excess) * bohr ** 2) / 0.425;
    const independent = ['n2-tz', 'n2-qz', 'n2-core'].includes(curve);
    const geometry = {
      bohr: r,
      distance,
      within: r >= 1.75 - 1e-10 && r <= 2.6 + 1e-10,
      insideTrainingRange: independent
        ? r >= 1.725 - 1e-10 && r <= 2.625 + 1e-10
        : r >= 1.8 - 1e-10 && r <= 2.55 + 1e-10,
    };
    // The two directional polynomials already carry their own trace.
    // Do not even read the Lang curve or old anisotropy in this branch.
    if (independent) return { ...geometry, curve, ...law.nPair(x, dx / bohr ** 3, curve) };
    const [mean, slope] = poly(table.n2.mean, x);
    if (curve)
      return {
        ...geometry,
        curve,
        ...law.nPair(x, dx / bohr ** 3, curve, mean * bohr ** 3, slope * bohr ** 3),
      };
    const [split, ds] = poly(table.n2.split, x);
    return {
      ...geometry,
      mean: mean * bohr ** 3,
      derivative: slope * dx,
      parallel: (mean + (split * 2) / 3) * bohr ** 3,
      transverse: (mean - split / 3) * bohr ** 3,
      dParallel: (slope + (ds * 2) / 3) * dx,
      dTransverse: (slope - ds / 3) * dx,
    };
  }
  function rotor(P, F, curve) {
    const dr = sub(P[1], P[0]),
      r = size(dr);
    if (r < 1e-8) return null;
    const n = mul(dr, 1 / r),
      p = nitrogen(r, curve);
    const { parallel: a, transverse: b, dParallel: da, dTransverse: db } = p;
    const f = dot(n, F),
      s = dot(F, F);
    const tensor = n.map((x, i) => n.map((y, j) => Number(i === j) * b + (a - b) * x * y));
    const radial = 0.5 * volume * (db * s + (da - db) * f * f);
    const force = add(mul(n, radial), mul(normal(n, F), (volume * (a - b) * f) / r));
    return {
      forces: [mul(force, -1), force],
      permanent: zero(),
      induced: mul(mapT(tensor, F), volume),
      tensor,
      surface: { type: 'n2', ...p, radial },
    };
  }
  // Shape coordinates: symmetric stretch, bend, asymmetric stretch.
  // Coefficients in D. Carry their derivatives for the nuclear gradient.
  function even(coeff, x, y, z) {
    const [a, b, c, d, e, f, g, h, i, j, k] = coeff;
    return [
      a +
        b * x +
        c * y +
        d * x * x +
        e * x * y +
        f * y * y +
        g * z * z +
        h * x * x * y +
        i * x * y * y +
        j * x * z * z +
        k * y * z * z,
      b + 2 * d * x + e * y + 2 * h * x * y + i * y * y + j * z * z,
      c + e * x + 2 * f * y + h * x * x + 2 * i * x * y + k * z * z,
      2 * z * (g + j * x + k * y),
    ];
  }
  const odd = ([l, m, n], x, y, z) => [z * (l + m * x + n * y), m * z, n * z, l + m * x + n * y];
  function methylene(r1, r2, angle, curve) {
    const x = ((r1 + r2) * 0.5 - 1.105) / 0.045,
      y = (angle - 102) / 6,
      z = (r1 - r2) / 0.07;
    const { axial, lateral } = curve
      ? law.chPair(x, y, z, curve)
      : {
          axial: even(table.ch2.bisector, x, y, z),
          lateral: odd(table.ch2.lateral, x, y, z),
        };
    const [xx, yy, zz] = table.ch2.diagonal.map((c) => even(c, x, y, z));
    const xz = odd(table.ch2.mixed, x, y, z);
    // Quintic transition outside the fitted box. Its first two derivatives
    // vanish at both ends, so energy, force and local stiffness agree
    // when a vibration crosses a boundary of the calibration domain.
    const coords = [x, y, z],
      fade = [],
      gradient = [];
    for (const v of coords) {
      const t = Math.min(1, Math.max(0, Math.abs(v) - 1));
      fade.push(
        t < 0.5 ? 1 - t ** 3 * (10 - 15 * t + 6 * t * t) : (1 - t) ** 3 * (1 + 3 * t + 6 * t * t),
      );
      gradient.push(-30 * t * t * (1 - t) ** 2 * Math.sign(v));
    }
    const weight = fade[0] * fade[1] * fade[2];
    const dw = gradient.map((g, i) => g * fade[(i + 1) % 3] * fade[(i + 2) % 3]);
    return {
      r1,
      r2,
      angle,
      within: coords.every((v) => Math.abs(v) <= 1 + 1e-10),
      axial,
      lateral,
      xx,
      yy,
      zz,
      xz,
      weight,
      dw,
    };
  }
  function carbon(P, F, center, curve) {
    const [i, j] = axes.filter((v) => v !== center);
    const a = sub(P[i], P[center]),
      b = sub(P[j], P[center]),
      r1 = size(a),
      r2 = size(b);
    if (Math.min(r1, r2) < 1e-9) return null;
    const u = mul(a, 1 / r1),
      v = mul(b, 1 / r2),
      cos = Math.max(-1, Math.min(1, dot(u, v)));
    const p = methylene(r1, r2, (Math.acos(cos) * 180) / Math.PI, curve);
    if (!p.weight) return null;
    const lz = size(add(u, v)),
      lx = size(sub(u, v));
    const z = mul(add(u, v), 1 / lz),
      x = mul(sub(u, v), 1 / lx);
    const { axial, lateral, xx, yy, zz, xz } = p;
    const permanent = mul(add(mul(z, axial[0]), mul(x, lateral[0])), 1 / debye);
    // Reflection symmetry makes the normal direction an eigenvector.
    // Eliminate it via yy I to avoid choosing a sign for the plane normal.
    const tensor = axes.map((k) =>
      axes.map(
        (l) =>
          Number(k === l) * yy[0] +
          (xx[0] - yy[0]) * x[k] * x[l] +
          (zz[0] - yy[0]) * z[k] * z[l] +
          xz[0] * (x[k] * z[l] + z[k] * x[l]),
      ),
    );
    const induced = mul(mapT(tensor, F), volume);
    const fx = dot(F, x),
      fz = dot(F, z),
      fy2 = dot(F, F) - fx * fx - fz * fz;
    // Gradient of -U at fixed body axes, then the two normalized body
    // axes themselves. The derivative of the fade applies to both terms.
    function correction(shift) {
      const du = [1, 2, 3].map(
        (k) =>
          p.weight *
            ((axial[k] * fz + lateral[k] * fx) / debye +
              0.5 *
                volume *
                (xx[k] * fx * fx + yy[k] * fy2 + zz[k] * fz * fz + 2 * xz[k] * fx * fz)) +
          p.dw[k - 1] * shift,
      );
      const stretch = du[0] / 0.09,
        asym = du[2] / 0.07;
      const bend = (-du[1] * 30) / (Math.PI * Math.sqrt(1 - cos * cos));
      const gz = mul(
        normal(z, F),
        (p.weight * (axial[0] / debye + volume * ((zz[0] - yy[0]) * fz + xz[0] * fx))) / lz,
      );
      const gx = mul(
        normal(x, F),
        (p.weight * (lateral[0] / debye + volume * ((xx[0] - yy[0]) * fx + xz[0] * fz))) / lx,
      );
      const left = add(
        mul(u, stretch + asym),
        mul(normal(u, add(add(gz, gx), mul(v, bend))), 1 / r1),
      );
      const right = add(
        mul(v, stretch - asym),
        mul(normal(v, add(sub(gz, gx), mul(u, bend))), 1 / r2),
      );
      const forces = [];
      forces[i] = left;
      forces[j] = right;
      forces[center] = mul(add(left, right), -1);
      return forces;
    }
    return { permanent, induced, tensor, correction, p };
  }
  // Local size approximation for unsupported tensors. A homothetic
  // displacement scales a volume cubically near the reference; bound
  // the size perturbation smoothly for a strongly distorted specimen.
  function sizeResponse(P, ref) {
    const square = (ps) => ps.reduce((a, r) => a + dot(r, r), 0);
    const n0 = square(ref),
      r = Math.sqrt(square(P) / n0);
    const z = Math.tanh((r - 1) / 0.2),
      b = 1 + 0.2 * z;
    return {
      factor: b ** 3,
      grad: (3 * b * b * (1 - z * z)) / (n0 * Math.max(1e-12, r)),
      ratio: r,
    };
  }
  // base(t) transports the equilibrium law. This preserves its
  // straight-molecule limit in the fallback domain.
  function field(d, P, apply, base) {
    const kind = flavour(d),
      F = d.field;
    if (kind === 'n2') {
      const r = rotor(P, F, d.curve);
      if (r) return r;
    }
    const shape = kind === 'ch2' ? carbon(P, F, d.kinds.indexOf('c'), d.curve) : null;
    const w = shape?.p.weight ?? 0;
    const regular = base(d);
    const surface =
      kind === 'ch2'
        ? {
            type: 'ch2',
            ...(d.curve ? { curve: d.curve } : {}),
            within: !!shape?.p.within,
            weight: w,
            ...(shape
              ? {
                  r1: shape.p.r1,
                  r2: shape.p.r2,
                  angle: shape.p.angle,
                  bisector: shape.p.axial[0],
                  lateral: shape.p.lateral[0],
                }
              : {}),
            baseline: size(regular.permanent) * debye,
          }
        : { type: 'local', within: false };
    if (w === 1)
      return {
        permanent: shape.permanent,
        induced: shape.induced,
        tensor: shape.tensor,
        forces: shape.correction(0),
        surface,
      };
    const { factor, grad, ratio } = sizeResponse(P, d.ref);
    surface.ratio = ratio;
    const old = base({ ...d, tensor: d.tensor.map((row) => mul(row, factor)) });
    const derivative = 0.5 * dot(regular.induced, F) * grad;
    const forces = old.forces.map((g, i) => add(g, mul(P[i], derivative)));
    const tensor = axes.map((i) => {
      const e = zero();
      e[i] = 1;
      if (d.kinds.length === 3) {
        const bend = base({ ...d, field: e }, true);
        if (bend) return mul(bend.induced, factor / volume);
      }
      return mul(apply(mapT(d.tensor, apply(e, -1))), factor);
    });
    if (!shape) return { forces, induced: old.induced, permanent: old.permanent, surface, tensor };
    const shift =
      dot(sub(shape.permanent, old.permanent), F) + 0.5 * dot(sub(shape.induced, old.induced), F);
    const extra = shape.correction(shift);
    const mix = (a, b) => add(mul(a, 1 - w), mul(b, w));
    return {
      forces: forces.map((g, i) => add(mul(g, 1 - w), extra[i])),
      surface,
      tensor: tensor.map((row, i) => mix(row, shape.tensor[i])),
      permanent: mix(old.permanent, shape.permanent),
      induced: mix(old.induced, shape.induced),
    };
  }
  // Field-split levels and the density matrix are evaluated at the
  // CURRENT coordinates. The valence model does not carry the equilibrium
  // calculation's diffuse orbitals or the missing core populations.
  function orbitals(d, P, hopping, scale = 1) {
    const atoms = P.map(([x, y, z], i) => ({ id: d.ids[i], k: d.kinds[i], x, y, z }));
    const pairs = d.links.map((id) => {
      const [i, j] = id.split('/').map((s) => d.ids.indexOf(Number(s)));
      const v = sub(P[j], P[i]),
        r = size(v);
      // d.ref is the orientation anchor of the frozen control, not the
      // orbital radius. Reconnecting at a different R must leave the same
      // Hamiltonian for the same coordinates, field and world settings.
      const key = [atoms[i].k, atoms[j].k].sort().join('');
      const r0 = V.lengths[key] * scale;
      const [x, y, z] = mul(v, 1 / Math.max(r, 1e-12));
      return { id, a: atoms[i], b: atoms[j], u: { x, y, z }, r, r0 };
    });
    return V.inField(atoms, pairs, hopping, d.field, d.spin);
  }
  function supported(d) {
    const n = d.kinds.reduce((s, k) => s + V.sites[k].n, 0);
    const count = d.kinds.reduce((s, k) => s + V.orbitals(k).length, 0);
    const alpha = (n + d.spin - 1) / 2;
    return count <= V.limit && Number.isInteger(alpha) && alpha <= count && alpha <= n;
  }
  function inspect(d, P, hopping, response, solve, scale = 1) {
    const r = orbitals(d, P, hopping, scale);
    const s = response.surface;
    if (s.type === 'ch2' && s.curve && s.within) {
      const s2 = law.seedS2(s.r1, s.r2, s.angle);
      if (s2 !== null) s.seedS2 = s2;
    }
    // Among neutral populations near the valence solution, find the
    // smallest joint change of charges and local dipoles that represents
    // the energy-conjugate total moment. The 0.2 Å soft length keeps
    // nearly collinear sites well conditioned. A transverse moment MUST
    // remain possible even if all atomic coordinates lie on one line.
    const target = add(response.permanent, response.induced);
    const first = (q) => P.reduce((s, p, i) => add(s, mul(p, q[i])), zero());
    const raw = r.populations.map((o) => o.charge - r.net / P.length);
    const G = axes.map((i) =>
      axes.map((j) => P.reduce((s, p) => s + p[i] * p[j], i === j ? 0.04 : 0)),
    );
    const v = solve(G, sub(target, first(raw)), 1e-12);
    const q = raw.map((n, i) => n + dot(P[i], v));
    const net = q.reduce((s, x) => s + x, 0);
    const charges = q.map((x) => x - net / q.length);
    const local = mul(sub(target, first(charges)), debye);
    const tensorMean = response.tensor.reduce((a, row, i) => a + row[i] / 3, 0);
    return {
      model: 'adiabatic-1',
      spin: d.spin,
      hopping,
      bondScale: scale,
      tensor: response.tensor,
      tensorMean,
      surface: response.surface,
      charges,
      local,
      electrons: r.electrons,
      gap: r.gap,
      bandEnergy: r.energy,
      rawDipole: mul(r.dipole, debye),
      populations: r.populations,
      bonds: r.interactions.map((b) => ({ id: b.id, index: b.index })),
      levels: r.levels.map(({ energy, occupation, alpha, beta }) => ({
        energy,
        occupation,
        alpha,
        beta,
      })),
    };
  }
  function anchor(d, points) {
    const type = flavour(d);
    const r =
      type === 'n2'
        ? rotor(points, zero(), d.curve)
        : type === 'ch2'
          ? carbon(points, zero(), d.kinds.indexOf('c'), d.curve)
          : null;
    if (!r || (type === 'n2' ? !r.surface.within : !r.p.within))
      throw Error(
        type === 'n2'
          ? '先把 N–N 核间距调到 1.75–2.60 a₀'
          : '先把平均 C–H 键长调到 1.060–1.150 Å、键长差不超过 0.070 Å、键角调到 96–108°',
      );
    return { permanent: mul(r.permanent, debye), tensor: r.tensor };
  }
  return { supported, flavour, methylene, nitrogen, field, inspect, orbitals, anchor, law };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveResponse;
