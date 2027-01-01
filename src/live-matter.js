'use strict';
// Counts are integers. The reduced dynamical masses below are in eV fs²/Å².
// The nuclear composition is an input. No trajectories describe nuclear reactions.
const LiveMatter = (() => {
  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./physics.js') : WorldPhysics;
  const K = node ? require('./mechanics.js') : LabMechanics;
  const Nu = node ? require('./live-nuclides.js') : LiveNuclides;
  const H = node ? require('./hydrogen.js') : Hydrogen;
  const { V, offset, diff, norm, inner, cross, times } = P;
  const symbols = ['', 'H', 'He', 'Li', 'Be', 'B', 'C', 'N', 'O', 'F', 'Ne'];
  const numbers = { h: 1, c: 6, n: 7, o: 8 };
  const defaults = [0, 0, 2, 4, 5, 6, 6, 7, 8, 10, 10];
  const neutron = (H.MASS * 1.00866491606) / Nu.mean.h;
  const core = { protons: 2, neutrons: 2, electrons: 1 };
  const magnetic = ['magX', 'magY', 'magZ'];
  const free = (o) => o?.k === 'p' || o?.k === 'e';
  const charge = (o) =>
    o.k === 'p' ? 1 : o.k === 'e' ? -1 : o.k === 'ion' ? o.protons - o.electrons : 0;
  function valid(o) {
    if (o.k !== 'ion') return true;
    return (
      [o.protons, o.neutrons, o.electrons].every(Number.isInteger) &&
      o.protons >= 2 &&
      o.protons <= 10 &&
      o.neutrons >= 0 &&
      o.neutrons <= 20 &&
      o.electrons >= 0 &&
      o.electrons <= Math.min(10, o.protons + 1)
    );
  }
  function levels(e) {
    const fill = [Math.min(e, 2), Math.max(0, Math.min(e - 2, 2)), Math.max(0, e - 4)];
    return {
      K: fill[0],
      L: fill[1] + fill[2],
      orbitals:
        fill
          .map((n, i) => (n ? ['1s', '2s', '2p'][i] + n : ''))
          .filter(Boolean)
          .join(' ') || '空壳',
    };
  }
  function label(o) {
    if (o.k === 'neutron') return 'n⁰';
    if (o.k !== 'ion') return '';
    const q = charge(o);
    return (
      symbols[o.protons] + (q ? (Math.abs(q) === 1 ? '' : Math.abs(q)) + (q > 0 ? '+' : '−') : '')
    );
  }
  function inventory(o) {
    if (o.k === 'ion')
      return { ...core, protons: o.protons, neutrons: o.neutrons, electrons: o.electrons };
    if (o.k === 'neutron') return { protons: 0, neutrons: 1, electrons: 0 };
    if (o.k === 'e') return { protons: 0, neutrons: 0, electrons: 1 };
    if (o.k === 'm') return { protons: 2, neutrons: 0, electrons: 2 };
    const z = o.k === 'p' ? 1 : numbers[o.k];
    if (!z) return null;
    return {
      protons: z,
      neutrons: o.nuclide ? o.nuclide - z : defaults[z],
      electrons: o.k === 'p' ? 0 : z,
    };
  }
  function ledger(w) {
    let protons = 0,
      neutrons = 0,
      electrons = 0,
      freeElectrons = 0,
      freeProtons = 0,
      hydrogen = 0;
    for (const o of w.bodies) {
      const m = inventory(o);
      if (!m) continue;
      protons += m.protons;
      neutrons += m.neutrons;
      electrons += m.electrons;
      if (o.k === 'e') freeElectrons++;
      if (o.k === 'p') freeProtons++;
      if (o.k === 'h' || o.k === 'm') hydrogen += m.protons;
    }
    return {
      protons,
      neutrons,
      electrons,
      charge: protons - electrons,
      freeElectrons,
      freeProtons,
      hydrogen,
    };
  }
  // A supported, neutralised centre can join the existing reactive force field.
  function atom(o) {
    const k = symbols[o.protons]?.toLowerCase(),
      nuclide = o.protons + o.neutrons;
    return ['c', 'n', 'o'].includes(k) && Nu.valid({ k, nuclide }) ? { k, nuclide } : null;
  }
  function inertia(o) {
    if (o.k === 'neutron') return neutron;
    const a = atom(o);
    return (
      (a ? Nu.inertia(a) : (H.MASS * (o.protons + o.neutrons)) / Nu.mean.h) -
      charge(o) * K.constants.mass.e
    );
  }
  function neutralize(o) {
    if (o.k !== 'ion' || charge(o)) return false;
    const a = atom(o);
    if (!a) return false;
    Object.assign(o, a);
    delete o.protons;
    delete o.neutrons;
    delete o.electrons;
    return true;
  }
  // Centred magnetic rotation. 1 Å/fs × 1 T = 1e-5 V/Å.
  // The Cayley transform leaves the speed unchanged for every rotation.
  function rotate(o, rules, m, dt) {
    const q = charge(o);
    if (!q || o.pin || o.held) return;
    const qdt = (q * 1e-5 * dt) / (2 * m);
    const t = V((rules.magX || 0) * qdt, (rules.magY || 0) * qdt, (rules.magZ || 0) * qdt);
    const v = V(o.vx, o.vy, o.vz),
      mid = offset(v, cross(v, t));
    const u = offset(v, cross(mid, t), 2 / (1 + inner(t, t)));
    o.vx = u.x;
    o.vy = u.y;
    o.vz = u.z;
  }
  // Exact drift of one mobile charge during a tick of spatially uniform
  // fields. The drive is piecewise constant, so the velocity rotation and
  // its first two time integrals give displacement without phase drift.
  function freeField(o, rules, m, h) {
    const q = charge(o),
      B = V(rules.magX || 0, rules.magY || 0, rules.magZ || 0);
    const b = norm(B);
    if (!b || !q || o.pin || o.held || !['e', 'p', 'ion'].includes(o.k)) return false;
    const axis = times(B, 1 / b);
    const a = V(
      (q * (rules.field || 0)) / m,
      (q * (rules.fieldY || 0)) / m,
      (q * (rules.fieldZ || 0)) / m - (rules.gravity || 0),
    );
    const v = V(o.vx, o.vy, o.vz),
      theta = (h * q * b * 1e-5) / m,
      t2 = theta * theta;
    const first = 2 * Math.sin(theta / 2) ** 2;
    // Avoid subtracting nearly equal quantities in the weak-field limit.
    const A =
      Math.abs(theta) < 0.02
        ? theta * (1 / 6 - t2 / 120 + (t2 * t2) / 5040)
        : (theta - Math.sin(theta)) / t2;
    const C =
      Math.abs(theta) < 0.02 ? t2 * (1 / 24 - t2 / 720 + (t2 * t2) / 40320) : 0.5 - first / t2;
    const S = theta === 0 ? 0 : first / theta;
    const rotate = (x, p, s, c) => {
      const k = cross(x, axis);
      return offset(offset(times(x, p), k, s), cross(k, axis), c);
    };
    const u = offset(rotate(v, 1, Math.sin(theta), first), rotate(a, 1, S, theta * A), h);
    const dr = offset(times(rotate(v, 1, S, theta * A), h), rotate(a, 0.5, A, C), h * h);
    for (const k of 'xyz') {
      o[k] += dr[k];
      o['v' + k] = u[k];
    }
    return true;
  }
  // Phenomenological hard cores at sandbox scale. Do not infer cross sections.
  function scatter(a, b, ma, mb) {
    if (!inventory(a) || !inventory(b) || a.k === 'e' || b.k === 'e') return null;
    const r = diff(b, a),
      d = norm(r),
      u = d > 1e-12 ? times(r, 1 / d) : V(1, 0, 0);
    if (d >= 0.32) return null;
    const ia = a.pin || a.held ? 0 : 1 / ma,
      ib = b.pin || b.held ? 0 : 1 / mb;
    if (!ia && !ib) return null;
    const v = V(b.vx - a.vx, b.vy - a.vy, b.vz - a.vz),
      closing = -inner(v, u);
    const j = Math.max(0, (2 * closing) / (ia + ib));
    for (const k of 'xyz') {
      const delta = ((0.32 - d) * u[k]) / (ia + ib);
      a[k] -= ia * delta;
      b[k] += ib * delta;
      a['v' + k] -= j * ia * u[k];
      b['v' + k] += j * ib * u[k];
    }
    return j || null;
  }
  // Integer lone-pair counts and a bond count determine the ideal direction.
  // No molecular name or reference angle is used by this law.
  function domains(center, shell, order) {
    const valence = { c: 4, n: 5, o: 6 }[center.k] || 1;
    const used = shell.reduce((s, p) => s + order(center, p), 0);
    const lone = Math.max(0, Math.floor((valence - used) / 2));
    const regions = shell.length + lone;
    return {
      lone,
      regions,
      theta: regions <= 2 ? 180 : regions === 3 ? 120 : (Math.acos(-1 / 3) * 180) / Math.PI,
    };
  }
  // Segment/sphere entry on a force-free drift substep. The incoming particle
  // can cross the whole instrument between two recorded trajectory samples.
  function probeEntry(from, to, sensor) {
    const u = diff(to, from),
      r = diff(from, sensor),
      a = inner(u, u),
      c = inner(r, r) - sensor.rad * sensor.rad,
      b = inner(r, u);
    if (a < 1e-26 || c <= 0 || b >= 0) return null;
    const d = b * b - a * c;
    if (d < 0) return null;
    const t = c / (-b + Math.sqrt(d));
    return t <= 1 && t >= 0 ? t : null;
  }

  // External actuator, independent of the bond classifier. It remains attached
  // to the same atom IDs when their chemical connection breaks.
  function validPull(load) {
    if (load && Object.hasOwn(load, 'force'))
      return (
        Object.keys(load).length === 3 &&
        [load.a, load.b].every((x) => Number.isSafeInteger(x) && x > 0) &&
        load.a !== load.b &&
        Number.isFinite(load.force) &&
        load.force > 0 &&
        load.force <= 160
      );
    return (
      !!load &&
      Object.keys(load).length === 4 &&
      [load.a, load.b].every((x) => Number.isSafeInteger(x) && x > 0) &&
      load.a !== load.b &&
      Number.isFinite(load.k) &&
      load.k > 0 &&
      load.k <= 80 &&
      Number.isFinite(load.length) &&
      load.length >= 0.25 &&
      load.length <= 12
    );
  }
  function pull(w) {
    const c = w.pull;
    if (!c) return null;
    const a = w.bodies.find((o) => o.id === c.a),
      b = w.bodies.find((o) => o.id === c.b);
    if (!a || !b || !numbers[a.k] || !numbers[b.k]) return null;
    const d = diff(b, a),
      r = norm(d);
    if (r < 1e-10) return null;
    // A constant-force actuator follows the internuclear axis. It applies
    // opposite forces. The arbitrary potential zero is at vanishing distance.
    if (c.force !== undefined)
      return { a, b, r, tension: -c.force, energy: -c.force * r, force: times(d, -c.force / r) };
    const extension = r - c.length,
      tension = c.k * extension;
    return { a, b, r, tension, energy: 0.5 * tension * extension, force: times(d, tension / r) };
  }
  // Inventory of connected components, never inferred from a count of edges
  // alone. Signatures include atom identities, so exchanges reset residence.
  function composition(counts) {
    const signature = ['c', 'h', 'n', 'o']
      .map((k) => (counts[k] ? k.toUpperCase() + (counts[k] === 1 ? '' : counts[k]) : ''))
      .join('');
    // Conventional labels only. Connectivity and atomic inventory are measured separately.
    return { HO: 'OH', H3N: 'NH3', H2N: 'NH2', HN: 'NH' }[signature] || signature;
  }
  function compounds(w) {
    const nodes = new Map(),
      parts = [];
    for (const a of w.bodies) {
      if (a.k === 'm') parts.push({ formula: 'H2', ids: [a.id] });
      if (numbers[a.k]) nodes.set(a.id, { k: a.k, peers: [] });
    }
    for (const { a, b } of w.chem?.edges || []) {
      if (!nodes.has(a) || !nodes.has(b)) continue;
      nodes.get(a).peers.push(b);
      nodes.get(b).peers.push(a);
    }
    const seen = new Set();
    for (const id of nodes.keys()) {
      if (seen.has(id)) continue;
      const ids = [],
        stack = [id],
        tally = {};
      while (stack.length) {
        const i = stack.pop();
        if (seen.has(i)) continue;
        seen.add(i);
        ids.push(i);
        const atom = nodes.get(i);
        tally[atom.k] = (tally[atom.k] || 0) + 1;
        stack.push(...atom.peers);
      }
      parts.push({ ids: ids.sort((a, b) => a - b), formula: composition(tally) });
    }
    return parts;
  }
  return {
    symbols,
    numbers,
    defaults,
    neutron,
    core,
    free,
    valid,
    levels,
    charge,
    inventory,
    ledger,
    label,
    magnetic,
    rotate,
    freeField,
    scatter,
    atom,
    inertia,
    neutralize,
    domains,
    probeEntry,
    validPull,
    pull,
    compounds,
    composition,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveMatter;
