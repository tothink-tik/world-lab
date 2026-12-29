'use strict';
// Quasistatic, spatially uniform field within each neutral specimen.
// A and B can have opposite fields in separate experimental regions.
// Å, V/Å, e, D, Å³, eV. Only the held input is stored in the time line.
// Versioned adaptive drives recompute the electronic response per force
// evaluation. Only the inputs, never an electronic trajectory, are saved.
const LiveFieldMotion = (() => {
  const V =
    typeof module === 'object' && module.exports ? require('./live-valence.js') : LiveValence;
  const Response =
    typeof module === 'object' && module.exports ? require('./live-response.js') : LiveResponse;
  const frameFs = (
    typeof module === 'object' && module.exports ? require('./atomic-scale.js') : AtomicScale
  ).mechanics.constants.frame;
  const axes = [0, 1, 2];
  const debye = 4.803204713;
  const volume = 1 / (27.211386245981 * 0.529177210544);
  const plus = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (v, k) => [v[0] * k, v[1] * k, v[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const sum = (xs, fn) => xs.reduce((s, x, i) => s + fn(x, i), 0);
  const norm = (v) => Math.hypot(...v);
  const mat = (T, x) => T.map((row) => dot(row, x));
  const centre = (points) => axes.map((j) => sum(points, (p) => p[j]) / points.length);
  const moment = (points, q) => axes.map((j) => sum(points, (x, i) => q[i] * x[j]));
  const coords = (a) => [a.x, a.y, a.z];
  const vector = (a, n, fn) => Array.isArray(a) && a.length === n && Array.from(a).every(fn);
  const bounded = (lim) => (x) => Number.isFinite(x) && Math.abs(x) <= lim;
  function goodTensor(t) {
    if (!vector(t, 3, (r) => vector(r, 3, bounded(250)))) return false;
    const [a, b, c] = t;
    return (
      axes.every((i) => axes.every((j) => Math.abs(t[i][j] - t[j][i]) < 1e-9)) &&
      a[0] > 0 &&
      a[0] * b[1] > a[1] * b[0] &&
      dot(a, cross(b, c)) > 0
    );
  }
  const edges = (w, ids) =>
    w.chem.edges
      .filter((e) => ids.includes(e.a) || ids.includes(e.b))
      .map((e) => e.a + '/' + e.b)
      .sort();
  function attached(w, d) {
    if (!Array.isArray(w?.chem?.edges) || !Array.isArray(w.bodies) || !d) return false;
    const current = edges(w, d.ids);
    return (
      current.length === d.links.length &&
      current.every((l, i) => l === d.links[i]) &&
      d.ids.every((id, i) => w.bodies.some((a) => a.id === id && a.k === d.kinds[i]))
    );
  }
  const keys = [
    'ids',
    'kinds',
    'links',
    'ref',
    'q',
    'permanent',
    'tensor',
    'field',
    'source',
    'start',
    'spin',
    'method',
  ];
  function validPart(w, d) {
    if (
      !d ||
      typeof d !== 'object' ||
      Array.isArray(d) ||
      Object.keys(d).length !==
        keys.length +
          Number(Object.hasOwn(d, 'response')) +
          Number(Object.hasOwn(d, 'wave')) +
          Number(Object.hasOwn(d, 'curve')) ||
      (Object.hasOwn(d, 'response') && d.response !== 'adiabatic-1') ||
      (Object.hasOwn(d, 'wave') && !validWave(d.wave, d.start)) ||
      !keys.every((k) => Object.hasOwn(d, k))
    )
      return false;
    const n = d.ids?.length;
    if (
      !(
        n >= 2 &&
        n <= 10 &&
        vector(d.ids, n, (id) => Number.isSafeInteger(id) && id > 0) &&
        new Set(d.ids).size === n &&
        vector(d.kinds, n, (k) => ['h', 'n', 'c', 'o'].includes(k)) &&
        Array.isArray(d.links) &&
        d.links.length >= n - 1 &&
        d.links.length <= n * 2 &&
        vector(d.ref, n, (v) => vector(v, 3, bounded(50))) &&
        norm(centre(d.ref)) < 1e-8 &&
        d.ref.some((v) => norm(v) > 0.05) &&
        vector(d.q, n, bounded(4)) &&
        Math.abs(sum(d.q, (x) => x)) < 1e-9 &&
        vector(d.permanent, 3, bounded(50)) &&
        goodTensor(d.tensor) &&
        vector(d.field, 3, bounded(0.02)) &&
        Number.isSafeInteger(d.start) &&
        d.start >= 0 &&
        d.start <= w.frame &&
        (d.source === null ||
          (Number.isSafeInteger(d.source) && d.source >= 0 && d.source <= d.start)) &&
        [1, 2, 3, 4].includes(d.spin) &&
        ['pair', 'compact', 'diffuse', 'dual', 'mixed', 'cluster'].includes(d.method) &&
        attached(w, d) &&
        (!d.response || Response.supported(d)) &&
        (!Object.hasOwn(d, 'curve') || Response.law.valid(Response.flavour(d), d.curve))
      )
    )
      return false;
    const reached = new Set([d.ids[0]]);
    for (let i = 1; i < n; i++)
      for (const { a, b } of w.chem.edges) {
        if (reached.has(a)) reached.add(b);
        if (reached.has(b)) reached.add(a);
      }
    return reached.size === n && d.ids.every((id) => reached.has(id));
  }
  // A v0.28 drive is the primary B specimen. Preserve its exact on-disk
  // shape. The optional partner never owns a partner of its own.
  const targets = Object.freeze(['B', 'A', 'both', 'opposed']);
  const targetOf = (d) => d?.target ?? 'B';
  const armOf = (d) => (targetOf(d) === 'A' ? 'A' : 'B');
  const forArm = (d, arm) => (armOf(d) === arm ? d : arm === 'A' ? d?.partner : undefined);
  function bound(w, d) {
    return attached(w, d) && (!d.partner || attached(w, d.partner));
  }
  function valid(w, d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return false;
    if (!Object.hasOwn(d, 'target')) return validPart(w, d);
    const { target, partner, ...primary } = d;
    if (!targets.includes(target) || target === 'B' || !validPart(w, primary)) return false;
    if (target === 'A') return !Object.hasOwn(d, 'partner');
    if (!validPart(w, partner) || partner.ids.some((id) => d.ids.includes(id))) return false;
    // Both regions use the same electronic model transferred by atom order.
    // An edit may change the sign of the field, not the charge or tensor.
    const s = target === 'opposed' ? -1 : 1;
    return (
      ['kinds', 'q', 'ref', 'tensor', 'permanent'].every(
        (k) => JSON.stringify(partner[k]) === JSON.stringify(d[k]),
      ) &&
      ['start', 'source', 'method', 'spin', 'response', 'curve'].every(
        (k) => partner[k] === d[k],
      ) &&
      ['kind', 'origin', 'ticks'].every((k) => partner.wave?.[k] === d.wave?.[k]) &&
      partner.field.every((x, i) => x === s * d.field[i])
    );
  }
  // Small symmetric pseudoinverse. The null direction for a linear rotor
  // carries no torque. Do not divide by a near-zero moment of inertia.
  function solve(T, b, ratio) {
    const eig = V.diagonalize(T, 1e-14),
      cut = Math.max(1e-12, ratio * eig.at(-1).energy);
    const x = [0, 0, 0];
    for (const { energy, coeff } of eig)
      if (energy > cut) {
        const a = dot(coeff, b) / energy;
        for (const j of axes) x[j] += a * coeff[j];
      }
    return x;
  }
  // Project the neutral population onto the supplied dipole. Components
  // outside the stable coordinate span stay as a rotating dipole, so one
  // almost-linear frame can never manufacture unbounded partial charges.
  function effective(ref, permanent, initial) {
    const mean = sum(initial, (x) => x) / initial.length;
    const q = initial.map((x) => x - mean);
    const gap = sub(mul(permanent, 1 / debye), moment(ref, q));
    const G = axes.map((i) => axes.map((j) => sum(ref, (r) => r[i] * r[j])));
    // A tiny transverse singular value would amplify electronic noise in q.
    // Keep that component in the smooth dipole response instead.
    const v = solve(G, gap, 1e-5);
    const corrected = q.map((x, i) => x + dot(v, ref[i]));
    if (corrected.some((x) => Math.abs(x) > 3)) return q;
    return corrected.map((x) => x - sum(corrected, (y) => y) / q.length);
  }
  // Rigidly orient the equilibrium response in the laboratory frame.
  // Horn's least-squares proper rotation removes translation and retains
  // the molecular handedness. A linear rotor has a degenerate azimuth;
  // its transverse tensor components were averaged in the body frame.
  function rotate(ref, points) {
    const centre = (x) => axes.map((_, j) => sum(x, (v) => v[j]) / x.length);
    const a = centre(ref),
      b = centre(points);
    const R = ref.map((v) => plus(v, mul(a, -1))),
      P = points.map((v) => plus(v, mul(b, -1)));
    const M = axes.map((_, i) => axes.map((_, j) => sum(R, (r, k) => r[i] * P[k][j])));
    const tr = M[0][0] + M[1][1] + M[2][2];
    const d = [M[1][2] - M[2][1], M[2][0] - M[0][2], M[0][1] - M[1][0]];
    const horn = [
      [tr, ...d],
      ...M.map((r, i) => [d[i], ...r.map((v, j) => v + M[j][i] - (i === j ? tr : 0))]),
    ];
    const [c, ...u] = V.diagonalize(horn, 1e-12).at(-1).coeff;
    const apply = (v, sign = 1) =>
      plus(mul(v, c * c - dot(u, u)), plus(mul(u, 2 * dot(u, v)), mul(cross(u, v), sign * 2 * c)));
    const rmsd = Math.sqrt(sum(R, (r, i) => norm(plus(P[i], mul(apply(r), -1))) ** 2) / R.length);
    return { apply, rmsd, centre: b, reference: R, current: P };
  }
  function configure(w, input, target = 'B', partnerIds = null) {
    if (!input) {
      if (w.chem) delete w.chem.drive;
      return;
    }
    if (!w.chem) throw Error('没有可加场的原子');
    if (!targets.includes(target)) throw Error('未知的电场作用对象');
    const ref = input.ref.map((x) => sub(x, centre(input.ref)));
    const d = structuredClone({
      ...input,
      ref,
      q: effective(ref, input.permanent, input.q),
      links: edges(w, input.ids),
      start: w.frame,
    });
    if (!validPart(w, d)) throw Error('加场需要中性完整的分子、有效的张量与三轴电场');
    if (target === 'both' || target === 'opposed') {
      if (!Array.isArray(partnerIds)) throw Error('需要第二组原子');
      d.partner = structuredClone({
        ...d,
        ids: partnerIds,
        links: edges(w, partnerIds),
        field: target === 'opposed' ? mul(d.field, -1) : d.field,
      });
    }
    if (target !== 'B') d.target = target;
    if (!valid(w, d)) throw Error('两组需各自完整，原子不能重叠');
    w.chem.drive = d;
  }
  function retune(w, field) {
    const d = w.chem?.drive;
    if (!d || !vector(field, 3, bounded(0.02))) throw Error('请检查电场或重新加场');
    const next = { ...d, field: [...field], start: w.frame };
    if (d.partner)
      next.partner = {
        ...d.partner,
        field: mul(field, d.target === 'opposed' ? -1 : 1),
        start: w.frame,
      };
    w.chem.drive = next;
  }
  // Each arm stores only the signed field amplitude, waveform,
  // start tick and length. Fractional ticks are the two endpoints of
  // each Verlet substep, independent of rendering and playback speed.
  function validWave(wave, start) {
    return (
      !!wave &&
      typeof wave === 'object' &&
      !Array.isArray(wave) &&
      Object.keys(wave).length === 3 &&
      ['kind', 'origin', 'ticks'].every((k) => Object.hasOwn(wave, k)) &&
      ['cosine', 'pulse'].includes(wave.kind) &&
      Number.isSafeInteger(wave.origin) &&
      wave.origin >= 0 &&
      wave.origin <= start &&
      Number.isSafeInteger(wave.ticks) &&
      wave.ticks >= 20 &&
      wave.ticks <= 2000
    );
  }
  function program(w, kind, durationFs = 12) {
    const d = w.chem?.drive;
    if (!d) throw Error('请先对当前分子加场');
    const next = { ...d, start: w.frame };
    if (kind === 'constant') delete next.wave;
    else {
      const ticks = Math.round(durationFs / frameFs);
      next.wave = { kind, origin: w.frame, ticks };
      if (
        !Number.isFinite(durationFs) ||
        Math.abs(ticks * frameFs - durationFs) > 1e-9 ||
        !validWave(next.wave, w.frame)
      )
        throw Error('请选择波形并填写 2 至 200 fs，精确到 0.1 fs');
    }
    if (d.partner) {
      next.partner = { ...d.partner, start: w.frame };
      if (next.wave) next.partner.wave = { ...next.wave };
      else delete next.partner.wave;
    }
    if (!valid(w, next)) throw Error('当前分子的外场已失效');
    w.chem.drive = next;
  }
  function signal(d, frame) {
    const wave = d.wave;
    if (!wave) return null;
    const { kind, origin, ticks } = wave;
    const t = frame - origin;
    const pulse = kind === 'pulse';
    const active = t >= 0 && (!pulse || t < ticks);
    const phase = (t % ticks) * ((2 * Math.PI) / ticks);
    const cosine = Math.cos(phase);
    const gain = !active ? 0 : pulse ? (1 - cosine) / 2 : cosine;
    const factor = Math.abs(gain) < 1e-14 ? 0 : gain;
    const duration = ticks * frameFs;
    const slope =
      !active || Math.abs(Math.sin(phase)) < 1e-14
        ? 0
        : (((pulse ? 1 : -2) * Math.PI) / duration) * Math.sin(phase);
    return {
      kind,
      origin,
      duration,
      peak: d.field.slice(),
      factor,
      field: mul(d.field, factor),
      rate: mul(d.field, slope),
    };
  }
  // U = -mu_perm . E - 1/2 E . alpha E. The half is ONLY in the
  // induction energy. dU/d(angle) uses the full induced moment.
  // Differentiating the best-fit rotation's stationarity condition
  // sum(Y_i cross P_i)=0 gives J dtheta = sum(Y_i cross dP_i).
  // This produces an energy gradient on *each* nucleus, even when the
  // original molecule is deformed. A translationally invariant energy
  // cannot accelerate the free neutral centre of mass in a uniform field.
  function rigidResponse(d, P, apply) {
    const Y = d.ref.map((v) => apply(v));
    const F = d.field;
    const rigid = apply(sub(mul(d.permanent, 1 / debye), moment(d.ref, d.q)));
    const permanent = plus(moment(P, d.q), rigid);
    const induced = mul(apply(mat(d.tensor, apply(F, -1))), volume);
    const extra = cross(plus(rigid, induced), F);
    const J = axes.map((i) =>
      axes.map((j) =>
        sum(Y, (y, k) => (i === j ? dot(y, P[k]) : 0) - 0.5 * (y[i] * P[k][j] + y[j] * P[k][i])),
      ),
    );
    const adjoint = solve(J, extra, 1e-10);
    const forces = Y.map((y, i) => plus(mul(F, d.q[i]), cross(adjoint, y)));
    return { forces, permanent, induced };
  }
  // The plane of a nearly straight triatomic can flip in one step. Do
  // not normalize its instantaneous bend. Keep the transverse isotropic
  // part, let the mixed terms vanish linearly and the transverse splitting
  // quadratically. The map is exact at the measured shape and has a smooth
  // derivative even when all three atoms lie on a line.
  function bendResponse(d, P) {
    if (d.ref.length !== 3) return null;
    const R = d.ref,
      F = d.field;
    const length = (i) => norm(sub(R[(i + 1) % 3], R[(i + 2) % 3]));
    const m = axes.reduce((i, j) => (length(j) > length(i) ? j : i), 0);
    const a = (m + 1) % 3,
      b = (m + 2) % 3;
    const transverse = (v, n) => sub(v, mul(n, dot(v, n)));
    const n0 = mul(sub(R[b], R[a]), 1 / length(m));
    const middle = (p) => sub(p[m], mul(plus(p[a], p[b]), 0.5));
    const h = transverse(middle(R), n0),
      height = norm(h);
    if (height < 1e-8 || height > 0.1 * length(m)) return null;
    const u0 = mul(h, 1 / height),
      basis = [n0, u0, cross(n0, u0)];
    const X = sub(P[b], P[a]),
      L = norm(X);
    if (L < 1e-8) return null;
    const n = mul(X, 1 / L),
      Y = middle(P);
    const t = transverse(Y, n),
      denom = height ** 2 + dot(t, t),
      scale = Math.sqrt(2 / denom);
    const u = mul(t, scale),
      A = [n, u, cross(n, u)];
    const T = basis.map((x) => basis.map((y) => dot(x, mat(d.tensor, y))));
    const avg = (T[1][1] + T[2][2]) / 2;
    for (const i of axes) T[i][i] -= avg;
    const coeff = mul(mat(T, mat(A, F)), volume);
    const residual = mat(basis, sub(mul(d.permanent, 1 / debye), moment(R, d.q)));
    const induced = plus(mul(F, volume * avg), moment(A, coeff));
    const permanent = plus(moment(P, d.q), moment(A, residual));
    // Differentiate -U with respect to n, u, n×u, then the independent
    // endpoint vector X and midpoint offset Y. The induction 1/2 cancels.
    const [g0, g1, g2] = plus(coeff, residual).map((c) => mul(F, c));
    let gn = plus(g0, cross(u, g2));
    const gu = plus(g1, cross(g2, n));
    const gt = mul(sub(gu, mul(t, dot(t, gu) / denom)), scale);
    const gy = transverse(gt, n);
    gn = sub(sub(gn, mul(Y, dot(gt, n))), mul(gt, dot(Y, n)));
    const gx = mul(transverse(gn, n), 1 / L);
    const forces = d.q.map((q, i) =>
      plus(mul(F, q), i === m ? gy : plus(mul(gy, -0.5), mul(gx, i === b ? 1 : -1))),
    );
    return { forces, induced, permanent };
  }
  function response(d, points, hopping = 1, scale = 1) {
    const { apply, current: P, rmsd, centre: origin } = rotate(d.ref, points);
    const base = (input, bendOnly = false) =>
      bendResponse(input, P) ?? (bendOnly ? null : rigidResponse(input, P, apply));
    const layer = d.response ? Response.field(d, P, apply, base) : base(d);
    const { forces, permanent, induced } = layer;
    return {
      origin,
      P,
      rmsd,
      forces,
      permanent,
      induced,
      ...(d.response ? { electronic: Response.inspect(d, P, hopping, layer, solve, scale) } : {}),
    };
  }
  function evaluate(w, d = w.chem?.drive, frame = w.frame) {
    if (!attached(w, d)) return null;
    const wave = signal(d, frame);
    if (wave) d = { ...d, field: wave.field };
    const atoms = d.ids.map((id) => w.bodies.find((a) => a.id === id));
    const { P, rmsd, origin, forces, induced, permanent, electronic } = response(
      d,
      atoms.map(coords),
      w.chem?.reaction?.hopping ?? 1,
      w.chem?.settings?.scale ?? 1,
    );
    const F = d.field;
    const torque = cross(plus(permanent, induced), F);
    const total = forces.reduce(plus, [0, 0, 0]);
    const actual = P.map((p, i) => cross(p, forces[i])).reduce(plus, [0, 0, 0]);
    const permanentEnergy = -dot(permanent, F);
    const inducedEnergy = -0.5 * dot(induced, F);
    const power = sum(forces, (f, i) => dot(f, [atoms[i].vx, atoms[i].vy, atoms[i].vz]));
    return {
      atoms,
      forces,
      origin,
      rmsd,
      permanent: mul(permanent, debye),
      induced: mul(induced, debye),
      peak: Math.max(...forces.map(norm)),
      net: total,
      torque,
      torqueGap: norm(sub(actual, torque)),
      permanentEnergy,
      inducedEnergy,
      energy: permanentEnergy + inducedEnergy,
      power,
      // Explicit time derivative of the interaction at fixed coordinates.
      // power above is the separate mechanical power delivered to the nuclei.
      ...(wave ? { wave: { ...wave, power: -dot(plus(permanent, induced), wave.rate) } } : {}),
      ...(electronic ? { electronic } : {}),
    };
  }
  function apply(w, out, frame = w.frame) {
    const d = w.chem?.drive;
    if (!d || (!d.response && !d.field.some(Boolean))) return out;
    const primary = evaluate(w, d, frame);
    const parts = d.partner ? [primary, evaluate(w, d.partner, frame)] : [primary];
    if (parts.some((r) => !r || !r.atoms.every((a) => out.forces.has(a)))) return out;
    for (const r of parts)
      for (const [i, a] of r.atoms.entries()) {
        const f = out.forces.get(a),
          g = r.forces[i];
        out.forces.set(a, { x: f.x + g[0], y: f.y + g[1], z: f.z + g[2] });
      }
    const energy = sum(parts, (r) => r.energy);
    out.drive = d.partner
      ? { A: parts[1], B: primary, energy, power: parts[1].power + primary.power }
      : primary;
    if (out.energy) {
      out.energy.field = energy;
      out.energy.total += energy;
    }
    return out;
  }
  return {
    response,
    effective,
    Response,
    configure,
    retune,
    program,
    signal,
    valid,
    bound,
    evaluate,
    apply,
    rotate,
    debye,
    volume,
    targets,
    targetOf,
    armOf,
    forArm,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveFieldMotion;
