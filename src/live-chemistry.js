'use strict';
// Effective neutral-atom force field. No product table is used when integrating.
// Distances in Å, time in fs, energy in eV. See docs/lab-0.21.md for limitations.
const LiveChemistry = (() => {
  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./physics.js') : WorldPhysics;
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
    ho: { order: 1, r0: 0.96, depth: 4.8, alpha: 2.15 },
    ch: { order: 1, r0: 1.09, depth: 4.3, alpha: 1.93 },
    hn: { order: 1, r0: 1.01, depth: 4.1, alpha: 2.03 },
    co: { order: 2, r0: 1.16, depth: 7.6, alpha: 2.25 },
    oo: { order: 2, r0: 1.21, depth: 5.1, alpha: 2.35 },
    nn: { order: 3, r0: 1.1, depth: 9.7, alpha: 2.65 },
    cc: { order: 1, r0: 1.54, depth: 3.6, alpha: 1.85 },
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
  const active = (w) => Boolean(w.chem || w.bodies.some((o) => isAtom(o) && o.k !== 'h'));
  const schema = (x, names) =>
    x &&
    typeof x === 'object' &&
    !Array.isArray(x) &&
    Object.keys(x).length === names.length &&
    names.every((k) => Object.hasOwn(x, k));
  const params = (w) => w.chem?.settings || defaults;
  function validSettings(v) {
    return (
      schema(v, Object.keys(fields)) &&
      Object.entries(fields).every(
        ([k, [, , min, max]]) => Number.isFinite(v[k]) && v[k] >= min && v[k] <= max,
      )
    );
  }
  function configure(w, patch = {}) {
    const settings = { ...params(w), ...patch };
    if (!validSettings(settings)) throw Error('成键参数超出范围');
    w.chem = { settings, edges: w.chem?.edges || [], pending: w.chem?.pending || [] };
  }
  const key = (a, b) => (a.id < b.id ? a.id + '/' + b.id : b.id + '/' + a.id);
  const kind = (a, b) => (a.k < b.k ? a.k + b.k : b.k + a.k);
  const vel = (o) => V(o.vx, o.vy, o.vz);
  const inv = (o) => (o.held || o.pin ? 0 : 1 / mass[o.k]);
  const mu = (a, b) => 1 / (1 / mass[a.k] + 1 / mass[b.k]);
  const symbol = (o) => elements[o.k].symbol;
  const tag = (o) => symbol(o) + o.id;
  const linkName = (a, b) => tag(a) + ['', '–', '=', '≡'][channels[kind(a, b)].order] + tag(b);
  function valid(w) {
    const g = w.chem;
    if (g === undefined) return true;
    if (
      !schema(g, ['settings', 'edges', 'pending']) ||
      !validSettings(g.settings) ||
      ![g.edges, g.pending].every((ar) => Array.isArray(ar) && ar.length <= 96)
    )
      return false;
    const ids = new Map(w.bodies.map((o) => [o.id, o])),
      used = new Map(),
      seen = new Set();
    for (const list of [g.edges, g.pending])
      for (const e of list) {
        if (
          !schema(e, ['a', 'b', 'since']) ||
          !Number.isSafeInteger(e.since) ||
          e.since < 0 ||
          e.since > w.frame ||
          e.a >= e.b
        )
          return false;
        const a = ids.get(e.a),
          b = ids.get(e.b);
        if (!isAtom(a) || !isAtom(b) || !channels[kind(a, b)] || seen.has(key(a, b))) return false;
        seen.add(key(a, b));
        for (const o of [a, b]) {
          const n = (used.get(o) || 0) + channels[kind(a, b)].order;
          if (n > elements[o.k].capacity) return false;
          used.set(o, n);
        }
      }
    return true;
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
  function angle(a, center, b, s) {
    const l = diff(a, center),
      r = diff(b, center),
      la = norm(l),
      lb = norm(r);
    if (Math.min(la, lb) < 1e-6) return null;
    const u = times(l, 1 / la),
      v = times(r, 1 / lb),
      cos = Math.max(-1, Math.min(1, inner(u, v)));
    const target =
      center.k === 'o'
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
    const k = s.bend * s.depth * (linear ? 7 : 6);
    return {
      a,
      b,
      center,
      target,
      theta: (Math.acos(cos) * 180) / Math.PI,
      V: k * (linear ? err : 0.5 * err * err),
      slope: k * (linear ? 1 : err),
      vectors: [
        [a, da],
        [b, db],
        [center, dc],
      ],
    };
  }
  // Match already occupied valences first. Remaining channels compete by
  // scaled distance then stable atom IDs, independent of the scene list order.
  function evaluate(w, blocked, parts = w.bodies) {
    const s = params(w),
      atoms = parts.filter(isAtom).sort((a, b) => a.id - b.id);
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
          c = channels[kind(a, b)];
        if (blocked(a, b)) continue;
        if (!c || !s.depth || norm(diff(a, b)) >= 2.12 * c.r0 * s.scale) {
          excluded.push([a, b]);
          continue;
        }
        const p = pair(a, b, s);
        p.edge = stored.get(p.id);
        candidates.push(p);
      }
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
          const t = angle(ns[i], center, ns[j], s);
          if (!t) continue;
          angles.push(t);
          // Damping along grad(cos θ) conserves total linear and angular momentum.
          let rate = 0,
            inertia = 0;
          for (const [o, g] of t.vectors) {
            rate += inner(g, vel(o));
            inertia += inner(g, g) / mass[o.k];
          }
          const damping = s.bend > 0 && inertia > 1e-10 ? (s.drag * rate) / inertia : 0;
          for (const [o, g] of t.vectors) apply(o, g, -t.slope - damping);
        }
    return { atoms, links, engaged, forces, angles, remaining, repulsion };
  }
  function kick(w, parts, blocked, dt) {
    const out = evaluate(w, blocked, parts);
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
    const p = pair(a, b, params(w));
    metric(w, 'cleave', '断键 · ' + linkName(a, b) + ' · ' + why, a, {
      a: e.a,
      b: e.b,
      r: p.r,
      energy: p.E,
      order: p.order,
      since: e.since,
      reason: why,
    });
  }
  function remove(w, id, metric) {
    if (!w.chem) return;
    const keep = (e) => e.a !== id && e.b !== id;
    for (const e of w.chem.edges) if (!keep(e)) detached(w, e, '原子移除或展开', metric);
    w.chem = { ...w.chem, edges: w.chem.edges.filter(keep), pending: w.chem.pending.filter(keep) };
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
        edges.push(p.edge);
        kept.add(p.edge);
      }
    for (const e of w.chem?.edges || []) {
      if (kept.has(e)) continue;
      const a = w.bodies.find((x) => x.id === e.a),
        b = w.bodies.find((x) => x.id === e.b);
      detached(
        w,
        e,
        !s.depth ? '势阱关闭' : blocked(a, b) ? '隔离平面阻断' : '超过作用距离',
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
      edges.push({ a: a.id, b: b.id, since: w.frame });
      metric(w, 'bond', '成键 · ' + linkName(a, b), a, {
        a: a.id,
        b: b.id,
        r: p.r,
        energy: p.E,
        order: p.order,
        time,
      });
    }
    if (w.chem || pending.length || edges.length) w.chem = { settings: { ...s }, edges, pending };
    return out;
  }
  return {
    elements,
    channels,
    fields,
    defaults,
    mass,
    isAtom,
    active,
    params,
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
    update,
    remove,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveChemistry;
