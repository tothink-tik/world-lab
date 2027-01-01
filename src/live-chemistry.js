'use strict';
// Effective neutral-atom force field. No product table is used when integrating.
// Distances in Å, time in fs, energy in eV. See docs/lab-0.21.md for limitations.
const LiveChemistry = (() => {
  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./physics.js') : WorldPhysics;
  const matter = node ? require('./live-matter.js') : LiveMatter;
  const TB = node ? require('./live-valence.js') : LiveValence;
  const Motion = node ? require('./live-field-motion.js') : LiveFieldMotion;
  const Fiber = node ? require('./live-fiber.js') : LiveFiber;
  const Nu =
    typeof module === 'object' && module.exports ? require('./live-nuclides.js') : LiveNuclides;
  const H = node ? require('./hydrogen.js') : Hydrogen;
  const { V, offset, diff, inner, norm, times } = P;
  const elements = {
    h: { symbol: 'H', weight: 1.008, capacity: 1 },
    c: { symbol: 'C', weight: 12.011, capacity: 4 },
    n: { symbol: 'N', weight: 14.007, capacity: 3 },
    o: { symbol: 'O', weight: 15.999, capacity: 2 },
  };
  // Rounded equilibrium lengths. Well depths and widths are sandbox parameters.
  const channels = {
    // H-H is resolved atom by atom only in reactive mode. Legacy scenes use
    // the historical composite and its internal Morse oscillator unchanged.
    hh: { order: 1, r0: H.EQUILIBRIUM, depth: H.DEPTH, alpha: H.WIDTH },
    ho: { order: 1, r0: TB.lengths.ho, depth: 4.8, alpha: 2.15 },
    ch: { order: 1, r0: TB.lengths.ch, depth: 4.3, alpha: 1.93 },
    hn: { order: 1, r0: TB.lengths.hn, depth: 4.1, alpha: 2.03 },
    co: { order: 2, r0: TB.lengths.co, depth: 7.6, alpha: 2.25 },
    // Optional N–O link for the nitrogen-oxide experiments. Effective single
    // connection, with mixed N–N and O–O parameters. No electronic bond-order claim.
    no: { order: 1, r0: TB.lengths.no, depth: Math.sqrt(9.7 * 5.1), alpha: (2.65 + 2.35) / 2 },
    oo: { order: 2, r0: TB.lengths.oo, depth: 5.1, alpha: 2.35 },
    nn: { order: 3, r0: TB.lengths.nn, depth: 9.7, alpha: 2.65 },
    cc: { order: 1, r0: TB.lengths.cc, depth: 3.6, alpha: 1.85 },
    // Only enabled by the blank electron-domain model. Mixed single-link
    // estimate from the C and N channels, without a molecular lookup.
    cn: {
      order: 1,
      r0: TB.lengths.cn,
      depth: Math.sqrt(3.6 * 9.7 * 0.55),
      alpha: 2.1,
    },
  };
  const mass = Object.fromEntries(
    Object.entries(elements).map(([k, o]) => [k, H.MASS * (o.weight / elements.h.weight)]),
  );
  const fields = {
    depth: ['势阱深度', 1, 0, 3, 0.05, '×'],
    drag: ['键伸缩耗散', 0.085, 0, 0.5, 0.005, 'fs⁻¹'],
    bend: ['弯曲刚度', 1, 0, 4, 0.1, '×'],
    scale: ['平衡键长', 1, 0.75, 1.35, 0.01, '×'],
    dwell: ['持续束缚', 0.8, 0.1, 8, 0.1, 'fs'],
    waterAngle: ['H–O–H 目标角', 104.5, 45, 180, 0.5, '°'],
  };
  const defaults = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, v[1]]));
  const isAtom = (o) => Boolean(o && typeof o.k === 'string' && Object.hasOwn(elements, o.k));
  const active = (w) =>
    Boolean(w.chem || w.bodies.some((o) => isAtom(o) && (o.k !== 'h' || o.nuclide)));
  const schema = (x, names) =>
    x &&
    typeof x === 'object' &&
    !Array.isArray(x) &&
    Object.keys(x).length === names.length &&
    names.every((k) => Object.hasOwn(x, k));
  const params = (w) => w.chem?.settings || defaults;
  // In a same-mass transfer comparison the original specimen retains its
  // own stiffness. A term crossing the group boundary uses the page law.
  function settingsFor(w, ids, uniform = false) {
    const c = w.chem?.control,
      s = params(w);
    if (!c) return s;
    const inside = ids.filter((id) => c.ids.includes(id)).length;
    if (!inside) return s;
    if (inside === ids.length)
      return { ...(c.savedSurface ? s : withoutSurface(s)), depth: c.depth, bend: c.bend };
    if (uniform) throw Error('该分子跨越两种受力参数，请先在测振面板统一参数');
    return s;
  }
  function clearControl(w) {
    if (!w.chem?.control) return;
    if (w.chem.gauge?.ids.some((id) => w.chem.control.ids.includes(id))) delete w.chem.gauge;
    delete w.chem.control;
  }
  // An angular surface is addressed by the centre and its entire first shell.
  // A different coordination (e.g. another H has attached) uses the generic law.
  const jointTerms = ['armA', 'armB', 'mixA', 'mixB', 'mixAB'];
  function withoutSurface(s) {
    const { site, stateAngle, stateK, umbrella, armA, armB, mixA, mixB, mixAB, ...rest } = s;
    return rest;
  }
  function siteOf(center, atoms) {
    return (
      center.k +
      atoms
        .map((a) => a.k)
        .sort()
        .join('')
    );
  }
  function validSettings(v) {
    return (
      schema(v, [
        ...Object.keys(fields),
        ...(v?.nitrogenOxygen === true ? ['nitrogenOxygen'] : []),
        ...(v?.domains === true ? ['domains'] : []),
        ...(typeof v?.site === 'string' ? ['site', 'stateAngle', 'stateK', 'umbrella'] : []),
        ...(v?.armA !== undefined ? jointTerms : []),
      ]) &&
      (v.armA === undefined ||
        (typeof v.site === 'string' &&
          v.site.length === 3 &&
          v.site[1] < v.site[2] &&
          [v.armA, v.armB].every((t) => Number.isFinite(t) && Math.abs(t - 1) <= 0.081) &&
          [v.mixA, v.mixB, v.mixAB].every((t) => Number.isFinite(t) && Math.abs(t) <= 0.45))) &&
      (v.site === undefined ||
        (/^[cn][chno]{2,3}$/.test(v.site) &&
          Number.isFinite(v.stateAngle) &&
          v.stateAngle >= 60 &&
          v.stateAngle <= (v.site.length === 4 ? 120 : 175) &&
          Number.isFinite(v.stateK) &&
          v.stateK > 0 &&
          v.stateK <= 120 &&
          Number.isFinite(v.umbrella) &&
          v.umbrella >= 0 &&
          v.umbrella <= 30 &&
          (v.umbrella === 0 || (v.site.length === 4 && v.stateAngle === 120)))) &&
      Object.entries(fields).every(
        ([k, [, , min, max]]) => Number.isFinite(v[k]) && v[k] >= min && v[k] <= max,
      )
    );
  }
  function configure(w, patch = {}) {
    let settings = { ...params(w), ...patch };
    if (patch.site === null) settings = withoutSurface(settings);
    if (patch.site !== undefined && patch.armA === undefined)
      for (const k of jointTerms) delete settings[k];
    if (patch.nitrogenOxygen === false) delete settings.nitrogenOxygen;
    if (patch.domains === false) delete settings.domains;
    if (!validSettings(settings)) throw Error('成键参数超出范围');
    if (
      w.chem?.gauge &&
      Object.keys({ ...params(w), ...settings }).some(
        (k) => !['drag', 'dwell'].includes(k) && params(w)[k] !== settings[k],
      )
    )
      delete w.chem.gauge;
    if (settings.depth !== params(w).depth || settings.bend !== params(w).bend) clearControl(w);
    let { edges = [], pending = [] } = w.chem || {};
    if (params(w).nitrogenOxygen && !settings.nitrogenOxygen) {
      // Remove the disabled links atomically. Other bonds and the nuclear
      // positions and velocities stay intact. Undo is a normal tape edit.
      const byId = new Map(w.bodies.map((p) => [p.id, p]));
      const keep = (e) => kind(byId.get(e.a), byId.get(e.b)) !== 'no';
      edges = edges.filter(keep);
      pending = pending.filter(keep);
    }
    w.chem = { ...w.chem, settings, edges, pending };
  }
  const key = (a, b) => (a.id < b.id ? a.id + '/' + b.id : b.id + '/' + a.id);
  const kind = (a, b) => (a.k < b.k ? a.k + b.k : b.k + a.k);
  const vel = (o) => V(o.vx, o.vy, o.vz);
  const atomMass = (o) => (o.nuclide ? Nu.inertia(o) : mass[o.k]);
  const compactPair = (a, b) => a.k === 'h' && b.k === 'h' && !a.nuclide && !b.nuclide;
  const inv = (o) => (o.held || o.pin ? 0 : 1 / atomMass(o));
  const mu = (a, b) => 1 / (1 / atomMass(a) + 1 / atomMass(b));
  const symbol = (o) => (o.nuclide ? Nu.symbol(o) : elements[o.k].symbol);
  const tag = (o) => symbol(o) + o.id;
  const linkName = (a, b, order = channels[kind(a, b)].order) =>
    tag(a) + ['', '–', '=', '≡'][order] + tag(b);
  function valid(w) {
    if (!w.bodies.every(Nu.valid)) return false;
    const g = w.chem;
    if (g === undefined) return true;
    if (
      !schema(g, [
        'settings',
        'edges',
        'pending',
        ...(g.reaction !== undefined ? ['reaction'] : []),
        ...(g.gauge !== undefined ? ['gauge'] : []),
        ...(g.drive !== undefined ? ['drive'] : []),
        ...(g.control !== undefined ? ['control'] : []),
      ]) ||
      (g.reaction !== undefined && !validReaction(g.reaction)) ||
      (g.drive !== undefined && !Motion.valid(w, g.drive)) ||
      !validSettings(g.settings) ||
      ![g.edges, g.pending].every((ar) => Array.isArray(ar) && ar.length <= 96)
    )
      return false;
    const ids = new Map(w.bodies.map((o) => [o.id, o])),
      used = new Map(),
      seen = new Set();
    if (g.control !== undefined) {
      const c = g.control;
      if (
        !schema(c, [
          'ids',
          'depth',
          'bend',
          ...(c.savedSurface === true ? ['savedSurface'] : []),
        ]) ||
        !Array.isArray(c.ids) ||
        c.ids.length < 2 ||
        c.ids.length > 12 ||
        new Set(c.ids).size !== c.ids.length ||
        !Array.from(c.ids).every(
          (id) => Number.isSafeInteger(id) && id > 0 && isAtom(ids.get(id)),
        ) ||
        !(c.depth > 0) ||
        !validSettings({ ...g.settings, depth: c.depth, bend: c.bend })
      )
        return false;
    }
    for (const list of [g.edges, g.pending])
      for (const e of list) {
        if (
          !schema(e, ['a', 'b', 'since', ...(e.order !== undefined ? ['order'] : [])]) ||
          !Number.isSafeInteger(e.since) ||
          e.since < 0 ||
          e.since > w.frame ||
          e.a >= e.b
        )
          return false;
        const a = ids.get(e.a),
          b = ids.get(e.b);
        if (
          !isAtom(a) ||
          !isAtom(b) ||
          (!g.reaction && compactPair(a, b)) ||
          !channels[kind(a, b)] ||
          (e.order !== undefined &&
            (!Number.isInteger(e.order) ||
              e.order < 1 ||
              e.order > channels[kind(a, b)].order ||
              list !== g.edges)) ||
          (kind(a, b) === 'no' && !g.settings.nitrogenOxygen) ||
          (kind(a, b) === 'cn' && !g.settings.domains) ||
          seen.has(key(a, b))
        )
          return false;
        seen.add(key(a, b));
        for (const o of [a, b]) {
          const n =
            (used.get(o) || 0) +
            (g.reaction && g.settings.domains ? 1 : channels[kind(a, b)].order);
          if (n > elements[o.k].capacity) return false;
          used.set(o, n);
        }
      }
    return g.gauge === undefined || Fiber.valid(w, g.gauge);
  }

  // V and dV/dr share the same C1 cutoff. Linear continuation at the inner
  // guard limits the impulse when two atoms are placed on top of one another.
  function well(c, r, s) {
    const r0 = c.r0 * s.scale,
      low = 0.68 * r0,
      cutoff = 2.12 * r0,
      start = 1.5 * r0;
    const z = Math.exp(-c.alpha * (Math.max(low, r) - r0)),
      d = c.depth * s.depth;
    const g = 2 * c.alpha * d * z * (1 - z);
    const v = d * z * (z - 2) + g * Math.min(0, r - low);
    const x = Math.max(0, Math.min(1, (r - start) / (cutoff - start)));
    const smooth = (1 - x) ** 2 * (1 + 2 * x);
    return {
      r0,
      cutoff,
      V: v * smooth,
      gradient: g * smooth - (6 * v * x * (1 - x)) / (cutoff - start),
      smooth,
    };
  }
  function pair(a, b, s) {
    const c = channels[kind(a, b)],
      delta = diff(b, a),
      r = norm(delta),
      u = r > 1e-9 ? times(delta, 1 / r) : V(1, 0, 0);
    const dv = diff(vel(b), vel(a)),
      reduced = mu(a, b);
    const K = 0.5 * reduced * inner(dv, dv),
      dr = inner(dv, u);
    const field = well(c, r, s);
    return {
      a,
      b,
      id: key(a, b),
      type: kind(a, b),
      order: c.order,
      r,
      u,
      dr,
      K,
      ...field,
      E: K + field.V,
      reduced,
    };
  }
  // Apply only to this complete two-arm shell. Keep the base pair channel,
  // binding rules and every other molecule intact. Fade the energy AND its
  // gradient together outside the neighborhood of the equilibrium bonds.
  function stretchBend(a, center, b, s, la, lb, u, v, k, err) {
    const left = a.k < b.k;
    function arm(atom, r, first) {
      const ch = channels[kind(atom, center)];
      const ratio = first ? s.armA : s.armB;
      const base = well(ch, r, s),
        shifted = well(ch, r, { ...s, scale: s.scale * ratio });
      const near = 1.1 * base.r0,
        span = 0.4 * base.r0;
      const t = Math.max(0, Math.min(1, (r - near) / span));
      const stiffness = 2 * ch.depth * s.depth * ch.alpha ** 2;
      return {
        x: r - shifted.r0,
        d: shifted.gradient - base.gradient,
        energy: shifted.V - base.V,
        stiffness,
        mix: (first ? s.mixA : s.mixB) * Math.sqrt(stiffness * k),
        w: 1 - t * t * (3 - 2 * t),
        dw: (-6 * t * (1 - t)) / span,
      };
    }
    const p = arm(a, la, left),
      q = arm(b, lb, !left);
    const pq = s.mixAB * Math.sqrt(p.stiffness * q.stiffness);
    const slope = p.x * p.mix + q.x * q.mix,
      w = p.w * q.w;
    const e = p.energy + q.energy + slope * err + pq * p.x * q.x;
    const radialA = w * (p.d + p.mix * err + pq * q.x) + p.dw * q.w * e;
    const radialB = w * (q.d + q.mix * err + pq * p.x) + q.dw * p.w * e;
    const g = times(u, radialA),
      h = times(v, radialB);
    return {
      e: e * w,
      slope: slope * w,
      gradients: [
        [a, g],
        [b, h],
        [center, times(offset(g, h), -1)],
      ],
    };
  }
  function angle(a, center, b, s, shell = [a, b]) {
    const l = diff(a, center),
      r = diff(b, center),
      la = norm(l),
      lb = norm(r);
    if (Math.min(la, lb) < 1e-6) return null;
    const u = times(l, 1 / la),
      v = times(r, 1 / lb),
      cos = Math.max(-1, Math.min(1, inner(u, v)));
    const local = s.site && s.site === siteOf(center, shell);
    const target = local
      ? s.stateAngle
      : s.domains
        ? matter.domains(center, shell, (x, y) => channels[kind(x, y)]?.order || 1).theta
        : center.k === 'o'
          ? s.waterAngle
          : center.k === 'n'
            ? 106.7
            : a.k === 'o' && b.k === 'o'
              ? 180
              : a.k === 'o' || b.k === 'o'
                ? 120
                : 109.47;
    const err = cos - Math.cos((target * Math.PI) / 180);
    const linear = target === 180;
    const da = times(offset(v, u, -cos), 1 / la),
      db = times(offset(u, v, -cos), 1 / lb),
      dc = times(offset(da, db), -1);
    const k = s.bend * s.depth * (local ? s.stateK : linear ? 7 : 6);
    const extra =
      local && s.armA !== undefined ? stretchBend(a, center, b, s, la, lb, u, v, k, err) : null;
    return {
      a,
      b,
      center,
      target,
      theta: (Math.acos(cos) * 180) / Math.PI,
      V: k * (linear ? err : 0.5 * err * err) + (extra?.e ?? 0),
      slope: k * (linear ? 1 : err) + (extra?.slope ?? 0),
      ...(extra ? { radial: extra.gradients } : {}),
      vectors: [
        [a, da],
        [b, db],
        [center, dc],
      ],
    };
  }
  // A four-body out-of-plane term for a trigonal carbon with one double
  // bond. A signed unit-vector triple product vanishes in either orientation.
  function planar(center, arms, s, apply, local) {
    if (center.k !== 'c' || arms.length < 3 || !s.bend) return 0;
    let energy = 0;
    for (let i = 0; i < arms.length; i++)
      for (let j = i + 1; j < arms.length; j++)
        for (let k = j + 1; k < arms.length; k++) {
          const group = [arms[i], arms[j], arms[k]];
          const atoms = group.map((p) => (p.a === center ? p.b : p.a));
          const law = local ? local(center, ...atoms) : s;
          const spring =
            arms.length === 3 && law.umbrella && law.site === siteOf(center, atoms)
              ? law.umbrella
              : 0;
          if (!spring && group.reduce((q, p) => q + p.order, 0) !== 4) continue;
          const r = atoms.map((a) => diff(a, center));
          if (r.some((v) => norm(v) < 1e-6)) continue;
          const u = r.map((v) => times(v, 1 / norm(v)));
          const d = inner(u[0], P.cross(u[1], u[2]));
          const weight = group.reduce((v, p) => v * (p.weight ?? 1), 1);
          const fixed = (spring || 4) * law.depth * law.bend;
          energy += 0.5 * fixed * d * d * weight;
          for (let m = 0; m < 3; m++) {
            const v = P.cross(u[(m + 1) % 3], u[(m + 2) % 3]);
            const grad = times(offset(v, u[m], -d), 1 / norm(r[m]));
            apply(atoms[m], grad, -fixed * d * weight);
            apply(center, grad, fixed * d * weight);
            if (weight && group[m].weight != null)
              group[m].response += (0.5 * fixed * d * d * weight) / group[m].weight;
          }
        }
    return energy;
  }
  const reactionFields = {
    competition: ['配位竞争', 2.3, 0, 8, 0.1],
    coupling: ['电子力权重', 0.025, 0, 0.2, 0.005],
    hopping: ['轨道跃迁倍率', 1, 0, 2, 0.05],
  };
  const reactiveDefaults = Object.fromEntries(
    Object.entries(reactionFields).map(([k, v]) => [k, v[1]]),
  );
  const validReaction = (r) =>
    schema(r, Object.keys(reactionFields)) &&
    Object.entries(reactionFields).every(
      ([k, [, , lo, hi]]) => Number.isFinite(r[k]) && r[k] >= lo && r[k] <= hi,
    );
  function react(w, patch = {}) {
    const next = patch == null ? null : { ...reactiveDefaults, ...w.chem?.reaction, ...patch };
    if (next && !validReaction(next)) throw Error('检查多体竞争、电子力和跃迁倍率的范围');
    configure(w);
    if (w.chem.gauge && JSON.stringify(next) !== JSON.stringify(w.chem.reaction || null))
      delete w.chem.gauge;
    if (next) w.chem.reaction = next;
    else delete w.chem.reaction;
  }
  // The attractive part is shared as competing neighbours enter a coordination
  // shell. Occupancy of an edge is a readout only; it does not gate these forces.
  function many(atoms, candidates, excluded, s, mode, local) {
    const forces = new Map(atoms.map((a) => [a, V(0, 0, 0)]));
    const apply = (o, f, n) => forces.set(o, offset(forces.get(o), f, n));
    const engaged = new Set(atoms.filter((a) => a.k === 'h').map((a) => a.id)),
      neighbors = new Map(atoms.map((o) => [o, []]));
    const remaining = new Map(atoms.map((o) => [o, elements[o.k].capacity]));
    const scores = new Map(atoms.map((o) => [o, 0]));
    const angular = [],
      angles = [],
      links = [],
      competitions = [];
    const energy = { pairs: 0, angles: 0, repulsion: 0, electronic: 0 };
    for (const p of candidates) {
      // Competing sigma links use one slot each. The diagnostic integer order
      // is assigned after the force calculation; only smooth weights enter U.
      if (s.domains && p.order > 1) {
        p.maximum = p.order;
        p.order = 1;
      }
      const t = Math.min(1, Math.max(0, (p.r / p.r0 - 1.04) / 0.88));
      p.weight = (1 - t) ** 2 * (1 + 2 * t);
      p.dWeight = (-6 * t * (1 - t)) / (0.88 * p.r0);
      p.response = 0;
      for (const atom of [p.a, p.b]) {
        engaged.add(atom.id);
        neighbors.get(atom).push(p);
        scores.set(atom, scores.get(atom) + p.order * p.weight);
      }
    }
    if (s.domains)
      for (const p of candidates) {
        if (!p.maximum) continue;
        const others = [...neighbors.get(p.a), ...neighbors.get(p.b)].filter((q) => q !== p);
        const demand = (o) => neighbors.get(o).reduce((z, q) => (q === p ? z : z + q.weight), 0);
        const need = (o) =>
          Math.min(1, Math.max(0, demand(o) + p.maximum - elements[o.k].capacity));
        const x = need(p.a),
          y = need(p.b),
          smooth = (t) => t * t * (3 - 2 * t);
        const mix = 1 - (1 - smooth(x)) * (1 - smooth(y));
        // Phenomenological broad well when other ligands share the valence.
        // The old cutoff also gates the longer-range term and its gradient.
        const base = channels[p.type],
          law = local ? local(p.a, p.b) : s;
        const single = well({ ...base, r0: base.r0 * 1.18, depth: base.depth * 0.55 }, p.r, law);
        const t = Math.max(0, Math.min(1, (p.r / p.r0 - 1.5) / 0.62));
        const taper = (-6 * t * (1 - t)) / (0.62 * p.r0);
        const delta = single.V * p.smooth - p.V;
        p.V += mix * delta;
        p.gradient += mix * (single.gradient * p.smooth + single.V * taper - p.gradient);
        p.share = mix;
        for (const q of others) {
          const atA = q.a === p.a || q.b === p.a,
            v = atA ? x : y;
          q.response += delta * 6 * v * (1 - v) * (1 - smooth(atA ? y : x));
        }
      }
    for (const p of candidates) {
      const excess = (o) =>
        Math.max(0, scores.get(o) - p.order * p.weight + p.order - elements[o.k].capacity);
      const ca = excess(p.a),
        cb = excess(p.b);
      const b = 1 / Math.sqrt(1 + mode.competition * (ca * ca + cb * cb));
      p.bondFactor = b;
      p.effective = p.order * p.weight * b;
      const c = channels[p.type],
        low = 0.68 * p.r0;
      const z = Math.exp(-c.alpha * (Math.max(low, p.r) - p.r0));
      const base = -2 * c.depth * (local ? local(p.a, p.b) : s).depth * z;
      const a = base * (1 - c.alpha * Math.min(0, p.r - low));
      const t = Math.max(0, Math.min(1, (p.r / p.r0 - 1.5) / 0.62));
      const radial = -base * c.alpha * p.smooth - (a * 6 * t * (1 - t)) / (0.62 * p.r0);
      p.V += (b - 1) * a * p.smooth;
      p.gradient += (b - 1) * radial;
      p.E = p.V + p.K;
      energy.pairs += p.V;
      // Each attractive energy depends on every other distance at both ends.
      for (const [o, ex] of [
        [p.a, ca],
        [p.b, cb],
      ]) {
        if (ex <= 0) continue;
        const coefficient = -a * p.smooth * mode.competition * b ** 3 * ex;
        for (const q of neighbors.get(o)) if (q !== p) q.response += coefficient * q.order;
      }
    }
    const other = (p, o) => (p.a === o ? p.b : p.a);
    for (const [center, list] of neighbors) {
      const active = list.filter((p) => p.weight > 0);
      energy.angles += planar(center, active, s, apply, local);
      if (
        active.length >= 2 &&
        active.reduce((v, p) => v + p.order, 0) > elements[center.k].capacity
      ) {
        competitions.push({
          id: center.id,
          capacity: elements[center.k].capacity,
          load: scores.get(center),
          partners: active.map((p) => ({
            id: other(p, center).id,
            pair: p.id,
            r: p.r,
            weight: p.weight,
            factor: p.bondFactor,
            effective: p.effective,
          })),
        });
      }
      for (let i = 0; i < active.length; i++)
        for (let j = i + 1; j < active.length; j++) {
          const p = active[i],
            q = active[j];
          if (p.order + q.order > elements[center.k].capacity) continue;
          const a = other(p, center),
            b = other(q, center),
            law = local ? local(a, center, b) : s;
          const t = angle(
            a,
            center,
            b,
            law,
            law.site || law.domains ? active.map((r) => other(r, center)) : undefined,
          );
          if (!t) continue;
          const weight = p.weight * q.weight;
          p.response += t.V * q.weight;
          q.response += t.V * p.weight;
          if (t.radial) for (const [o, g] of t.radial) apply(o, g, -weight);
          t.V *= weight;
          t.slope *= weight;
          angular.push(t);
          energy.angles += t.V;
          let rate = 0,
            inertia = 0;
          for (const [a, g] of t.vectors) {
            rate += inner(g, vel(a));
            inertia += inner(g, g) / atomMass(a);
          }
          const drag = law.bend && inertia > 1e-10 ? (weight * s.drag * rate) / inertia : 0;
          for (const [a, g] of t.vectors) apply(a, g, -t.slope - drag);
        }
    }
    // Topological observation uses a small hysteresis around equal fractional
    // orders. It never changes the mechanical energy or the adjacency for forces.
    const priority = (p) => p.bondFactor * p.weight + 0.04 * Number(!!p.edge) - (0.01 * p.r) / p.r0;
    candidates.sort((p, q) => priority(q) - priority(p) || p.a.id - q.a.id || p.b.id - q.b.id);
    const confirmed = new Set();
    for (const p of candidates) {
      p.gradient += p.response * p.dWeight;
      const g = p.gradient + s.drag * p.weight * p.reduced * p.dr;
      apply(p.a, p.u, g);
      apply(p.b, p.u, -g);
      if (s.domains && !p.edge && (p.r > 1.32 * p.r0 || p.E >= -0.01)) continue;
      if (remaining.get(p.a) < p.order || remaining.get(p.b) < p.order) continue;
      links.push(p);
      remaining.set(p.a, remaining.get(p.a) - p.order);
      remaining.set(p.b, remaining.get(p.b) - p.order);
      if (p.edge) confirmed.add(p.id);
    }
    if (s.domains)
      for (const p of links) {
        if (!p.maximum) continue;
        const extra = Math.min(p.maximum - 1, remaining.get(p.a), remaining.get(p.b));
        p.order += extra;
        p.effective *= 1 + (1 - p.share) * (p.maximum - 1);
        for (const o of [p.a, p.b]) remaining.set(o, remaining.get(o) - extra);
      }
    for (const t of angular)
      if (confirmed.has(key(t.center, t.a)) && confirmed.has(key(t.center, t.b))) angles.push(t);
    for (const [a, b] of excluded) {
      if (a.k === 'h' && b.k === 'h' && !engaged.has(a.id) && !engaged.has(b.id)) continue;
      const d = diff(b, a),
        r = norm(d);
      const gap = (a.k === 'h' ? 0.31 : 0.44) + (b.k === 'h' ? 0.31 : 0.44) - r;
      if (gap <= 0) continue;
      energy.repulsion += 45 * gap * gap;
      const u = r > 1e-9 ? times(d, 1 / r) : V(1, 0, 0);
      apply(a, u, -90 * gap);
      apply(b, u, 90 * gap);
    }
    const correction = TB.correction(
      atoms,
      candidates,
      neighbors,
      (a) => elements[a.k].capacity,
      mode.hopping,
      apply,
      mode.coupling,
    );
    energy.electronic = correction.total;
    energy.total = energy.pairs + energy.angles + energy.repulsion + energy.electronic;
    return {
      atoms,
      links,
      candidates,
      forces,
      angles,
      engaged,
      remaining,
      repulsion: energy.repulsion,
      correction,
      competitions,
      energy,
    };
  }
  function valence(w, out, id) {
    const active = w.chem?.drive;
    const d = active?.response && [active, active.partner].find((s) => s?.ids.includes(id));
    if (d && Motion.bound(w, active)) {
      const points = d.ids.map((i) => w.bodies.find((a) => a.id === i)).map((a) => [a.x, a.y, a.z]);
      const hopping = w.chem?.reaction?.hopping ?? 1;
      const scale = params(w).scale;
      const field = Motion.signal(d, w.frame)?.field ?? d.field;
      const on = Motion.Response.orbitals({ ...d, field }, points, hopping, scale);
      const off = field.some(Boolean)
        ? Motion.Response.orbitals({ ...d, field: [0, 0, 0] }, points, hopping, scale)
        : on;
      return { ...on, field: field.slice(), spin: d.spin, densityChange: TB.difference(on, off) };
    }
    const list =
      out.electronic ||
      TB.components(out.atoms, out.candidates, w.chem?.reaction?.hopping ?? 1, id);
    return list.find((o) => o.ids.includes(id)) || null;
  }
  // Match already occupied valences first. Remaining channels compete by
  // scaled distance then stable atom IDs, independent of the scene list order.
  // Blank-world bond response. For d=b-a, t=d·E,
  // U=-w(r)[q0*t + (alpha*t² + beta*|E|²)/2]. Both force and dipole
  // are analytic derivatives of this same energy, including dw/dr. Only
  // effective parameters are used. Calibrated Motion scenes have priority.
  function polarize(w, out) {
    const scale = w.rules?.polarize;
    if (!scale || w.chem?.drive || !out.candidates?.length) return out;
    const E = V(w.rules.field, w.rules.fieldY || 0, w.rules.fieldZ || 0),
      E2 = inner(E, E);
    const value = (k) => {
      const s = TB.sites[k];
      return s.p == null ? s.s : (s.s + 3 * s.p) / 4;
    };
    const response = {
      energy: 0,
      moment: V(0, 0, 0),
      induced: V(0, 0, 0),
      charge: new Map(),
      pairs: [],
    };
    for (const p of out.candidates) {
      if (!p.smooth) continue;
      const { a, b, r0, r } = p,
        d = diff(b, a),
        t = inner(d, E);
      const q0 = (value(b.k) - value(a.k)) / 24;
      const alpha = 0.065 * Math.sqrt(p.maximum || p.order),
        beta = 0.02 * r0 * r0;
      const x = Math.max(0, Math.min(1, (r / r0 - 1.5) / 0.62));
      const weight = scale * p.smooth,
        derivative = (-scale * 6 * x * (1 - x)) / (0.62 * r0);
      const term = q0 * t + 0.5 * (alpha * t * t + beta * E2),
        q = weight * (q0 + alpha * t);
      const induced = offset(times(d, weight * alpha * t), E, weight * beta);
      const force = offset(times(E, -q), p.u, -term * derivative);
      if (E2) {
        out.forces.set(a, offset(out.forces.get(a), force));
        out.forces.set(b, offset(out.forces.get(b), force, -1));
        p.V -= weight * term;
        p.E -= weight * term;
      }
      response.charge.set(a.id, (response.charge.get(a.id) || 0) - q);
      response.charge.set(b.id, (response.charge.get(b.id) || 0) + q);
      response.energy -= weight * term;
      response.moment = offset(offset(response.moment, d, weight * q0), induced);
      response.induced = offset(response.induced, induced);
      response.pairs.push({ id: p.id, q, force });
    }
    if (out.energy) {
      out.energy.polarization = response.energy;
      out.energy.total += response.energy;
    }
    out.polarization = response;
    return out;
  }
  function evaluate(w, blocked, parts = w.bodies, frame = w.frame) {
    return Motion.apply(w, polarize(w, internal(w, blocked, parts)), frame);
  }
  function internal(w, blocked, parts) {
    const s = params(w),
      atoms = parts.filter(isAtom).sort((a, b) => a.id - b.id);
    const control = w.chem?.control,
      group = control && new Set(control.ids);
    const original = control && settingsFor(w, control.ids);
    const local = control
      ? (...members) => (members.every((o) => group.has(o.id)) ? original : s)
      : null;
    const stored = new Map((w.chem?.edges || []).map((e) => [e.a + '/' + e.b, e]));
    const remaining = new Map(atoms.map((o) => [o, elements[o.k].capacity]));
    const candidates = [],
      excluded = [],
      links = [],
      engaged = new Set(),
      neighbours = new Map();
    const forces = new Map(atoms.map((o) => [o, V(0, 0, 0)]));
    const apply = (o, f, n) => forces.set(o, offset(forces.get(o), f, n));
    for (let i = 0; i < atoms.length; i++)
      for (let j = i + 1; j < atoms.length; j++) {
        const a = atoms[i],
          b = atoms[j],
          c =
            (!w.chem?.reaction && compactPair(a, b)) ||
            (!s.nitrogenOxygen && kind(a, b) === 'no') ||
            (!s.domains && kind(a, b) === 'cn')
              ? null
              : channels[kind(a, b)];
        if (blocked(a, b)) continue;
        const law = local ? local(a, b) : s;
        if (!c || !law.depth || norm(diff(a, b)) >= 2.12 * c.r0 * s.scale) {
          excluded.push([a, b]);
          continue;
        }
        const p = pair(a, b, law);
        p.edge = stored.get(p.id);
        candidates.push(p);
      }
    if (w.chem?.reaction)
      return Fiber.apply(w, many(atoms, candidates, excluded, s, w.chem.reaction, local));
    candidates.sort(
      (p, q) =>
        Number(!!q.edge) - Number(!!p.edge) ||
        p.r / p.r0 - q.r / q.r0 ||
        p.a.id - q.a.id ||
        p.b.id - q.b.id,
    );
    for (const p of candidates) {
      const { a, b, order } = p;
      if (remaining.get(a) < order || remaining.get(b) < order) {
        excluded.push([a, b]);
        continue;
      }
      for (const x of [a, b]) {
        remaining.set(x, remaining.get(x) - order);
        engaged.add(x.id);
        if (p.edge) {
          if (!neighbours.has(x)) neighbours.set(x, []);
          neighbours.get(x).push(x === a ? b : a);
        }
      }
      links.push(p);
      const gradient = p.gradient + s.drag * p.smooth * p.reduced * p.dr;
      apply(a, p.u, gradient);
      apply(b, p.u, -gradient);
    }
    // Excluded atoms repel at short range. A free H pair keeps the legacy H2 model.
    let repulsion = 0;
    for (const [a, b] of excluded) {
      if (a.k === 'h' && b.k === 'h' && !engaged.has(a.id) && !engaged.has(b.id)) continue;
      const delta = diff(b, a),
        r = norm(delta),
        gap = (a.k === 'h' ? 0.31 : 0.44) + (b.k === 'h' ? 0.31 : 0.44) - r;
      if (gap <= 0) continue;
      const u = r > 1e-9 ? times(delta, 1 / r) : V(1, 0, 0);
      repulsion += 45 * gap * gap;
      apply(a, u, -90 * gap);
      apply(b, u, 90 * gap);
    }
    const angles = [];
    for (const [center, ns] of neighbours)
      for (let i = 0; i < ns.length; i++)
        for (let j = i + 1; j < ns.length; j++) {
          const law = local ? local(ns[i], center, ns[j]) : s;
          const t = angle(ns[i], center, ns[j], law, ns);
          if (!t) continue;
          angles.push(t);
          if (t.radial) for (const [o, g] of t.radial) apply(o, g, -1);
          // Damping along grad(cos θ) conserves total linear and angular momentum.
          let rate = 0,
            inertia = 0;
          for (const [o, g] of t.vectors) {
            rate += inner(g, vel(o));
            inertia += inner(g, g) / atomMass(o);
          }
          const damping = law.bend > 0 && inertia > 1e-10 ? (s.drag * rate) / inertia : 0;
          for (const [o, g] of t.vectors) apply(o, g, -t.slope - damping);
        }
    let improper = 0;
    for (const [center, ns] of neighbours)
      if (center.k === 'c' && ns.length >= 3)
        improper += planar(
          center,
          links.filter((p) => p.edge && (p.a === center || p.b === center)),
          s,
          apply,
          local,
        );
    return Fiber.apply(w, {
      atoms,
      links,
      candidates,
      engaged,
      forces,
      angles,
      remaining,
      repulsion,
      improper,
    });
  }
  function reactionPoint(w, out) {
    const kin = out.atoms.reduce((s, o) => s + 0.5 * atomMass(o) * inner(vel(o), vel(o)), 0);
    const momentum = out.atoms.reduce((sum, a) => offset(sum, vel(a), atomMass(a)), V(0, 0, 0));
    return {
      frame: w.frame,
      settings: w.chem?.reaction ? { ...w.chem.reaction } : null,
      atoms: out.atoms.map((a) => ({
        id: a.id,
        k: a.k,
        x: a.x,
        y: a.y,
        z: a.z,
        vx: a.vx,
        vy: a.vy,
        vz: a.vz,
        force: out.forces.get(a),
      })),
      pairs: out.candidates.map((p) => ({
        id: p.id,
        r: p.r,
        kind: p.type,
        effective: p.effective ?? null,
        factor: p.bondFactor ?? null,
        linked: !!p.edge && out.links.includes(p),
        potential: p.V,
      })),
      competitions: out.competitions || [],
      energy: out.energy ? { ...out.energy, kinetic: kin, combined: kin + out.energy.total } : null,
      correction: out.correction || null,
      momentum,
      events: w.events.filter(
        (e) => e.frame === w.frame && ['swap', 'bond', 'cleave', 'reaction'].includes(e.type),
      ),
    };
  }
  function kick(w, parts, blocked, dt, frame = w.frame) {
    const out = evaluate(w, blocked, parts, frame);
    for (const [o, f] of out.forces) {
      const factor = dt * inv(o);
      if (factor) {
        o.vx += factor * f.x;
        o.vy += factor * f.y;
        o.vz += factor * f.z;
      }
    }
    return out.engaged;
  }
  function detached(w, e, why, metric) {
    const a = w.bodies.find((x) => x.id === e.a),
      b = w.bodies.find((x) => x.id === e.b);
    if (!a || !b) return;
    const p = pair(a, b, settingsFor(w, [a.id, b.id]));
    metric(w, 'cleave', '断键 · ' + linkName(a, b, e.order) + ' · ' + why, a, {
      a: e.a,
      b: e.b,
      r: p.r,
      energy: p.E,
      order: e.order ?? p.order,
      since: e.since,
      reason: why,
    });
  }
  function remove(w, id, metric) {
    if (!w.chem) return;
    if (w.chem.drive?.ids.includes(id) || w.chem.drive?.partner?.ids.includes(id))
      delete w.chem.drive;
    if (w.chem.gauge?.ids.includes(id)) release(w, metric, '夹持对象已移除');
    const keep = (e) => e.a !== id && e.b !== id;
    for (const e of w.chem.edges) if (!keep(e)) detached(w, e, '原子移除或展开', metric);
    if (w.chem.control?.ids.includes(id)) clearControl(w);
    w.chem = { ...w.chem, edges: w.chem.edges.filter(keep), pending: w.chem.pending.filter(keep) };
  }
  function release(w, metric, reason = '用户卸载') {
    if (!w.chem?.gauge) return;
    const { a, b } = w.chem.gauge;
    delete w.chem.gauge;
    if (metric) metric(w, 'fixture', '解除夹持 · ' + reason, null, { a, b });
  }
  function update(w, blocked, metric, dt, tick = true) {
    const out = evaluate(w, blocked),
      s = params(w),
      edges = [],
      pending = [];
    const prev = new Map((w.chem?.pending || []).map((e) => [e.a + '/' + e.b, e]));
    const kept = new Set();
    for (const p of out.links)
      if (p.edge) {
        if (s.domains && w.chem?.reaction && p.edge.order !== p.order) {
          if (p.edge.order !== undefined)
            metric(
              w,
              'order',
              '配位改变 · ' +
                linkName(p.a, p.b, p.edge.order) +
                ' → ' +
                linkName(p.a, p.b, p.order),
              p.a,
              { a: p.a.id, b: p.b.id, previous: p.edge.order, order: p.order },
            );
          edges.push({ ...p.edge, order: p.order });
        } else edges.push(p.edge);
        kept.add(p.edge);
      }
    for (const e of w.chem?.edges || []) {
      if (kept.has(e)) continue;
      const a = w.bodies.find((x) => x.id === e.a),
        b = w.bodies.find((x) => x.id === e.b);
      detached(
        w,
        e,
        !s.depth
          ? '势阱关闭'
          : blocked(a, b)
            ? '隔离平面阻断'
            : w.chem?.reaction && out.candidates.some((p) => p.edge === e)
              ? '竞争配位切换'
              : '超过作用距离',
        metric,
      );
    }
    for (const p of out.links) {
      const { a, b } = p;
      if (p.edge || p.r > 1.32 * p.r0 || p.E >= -0.01 || a.held || b.held) continue;
      const entry = prev.get(p.id);
      if (!tick && !entry) continue;
      const e = entry || { a: a.id, b: b.id, since: w.frame };
      const time = (w.frame - e.since + 1) * dt;
      if (!tick || time + 1e-10 < s.dwell) {
        pending.push(e);
        continue;
      }
      edges.push({
        a: a.id,
        b: b.id,
        since: w.frame,
        ...(s.domains && w.chem?.reaction ? { order: p.order } : {}),
      });
      metric(w, 'bond', '成键 · ' + linkName(a, b, p.order), a, {
        a: a.id,
        b: b.id,
        r: p.r,
        energy: p.E,
        order: p.order,
        time,
      });
      if (w.chem?.reaction) {
        for (const [shared, incoming] of [
          [a, b],
          [b, a],
        ]) {
          const old = w.events.findLast(
            (e) =>
              e.type === 'cleave' &&
              e.reason === '竞争配位切换' &&
              (e.a === shared.id || e.b === shared.id),
          );
          if (!old || w.frame - old.frame > Math.round((s.dwell + 8) / dt)) continue;
          const previous = old.a === shared.id ? old.b : old.a;
          if (
            previous === incoming.id ||
            w.events.some((e) => e.type === 'swap' && e.id === shared.id && e.frame >= old.frame)
          )
            continue;
          const original = w.bodies.find((x) => x.id === previous);
          if (!isAtom(original)) continue;
          metric(
            w,
            'swap',
            '伙伴变更 · ' + tag(shared) + ' 从 ' + tag(original) + ' 转向 ' + tag(incoming),
            shared,
            {
              old: previous,
              partner: incoming.id,
              lostAt: old.frame,
              interval: (w.frame - old.frame) * dt,
            },
          );
        }
      }
    }
    if (w.chem || pending.length || edges.length)
      w.chem = { ...w.chem, settings: { ...s }, edges, pending };
    if (w.chem?.drive && !Motion.bound(w, w.chem.drive)) delete w.chem.drive;
    if (w.chem?.gauge && !Fiber.connected(w, w.chem.gauge)) release(w, metric, '分子连接已改变');
    return out;
  }
  return {
    elements,
    Motion,
    Fiber,
    release,
    channels,
    TB,
    react,
    reactionFields,
    reactiveDefaults,
    validReaction,
    valence,
    fields,
    defaults,
    mass,
    atomMass,
    compactPair,
    Nu,
    isAtom,
    active,
    params,
    settingsFor,
    withoutSurface,
    jointTerms,
    siteOf,
    clearControl,
    validSettings,
    configure,
    valid,
    key,
    kind,
    tag,
    symbol,
    linkName,
    well,
    pair,
    angle,
    evaluate,
    kick,
    reactionPoint,
    update,
    remove,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveChemistry;
