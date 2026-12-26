'use strict';
// The world solver owns each composite's centre and cross-site impulses.
// Drawing members in either view never inserts an extra charge in that solver.
const AtomicScale = (() => {
  const P = typeof module === 'object' && module.exports ? require('./physics.js') : WorldPhysics;
  const { V, offset, diff, inner, norm, basis, xyz } = P;
  const K = typeof module === 'object' && module.exports ? require('./mechanics.js') : LabMechanics;
  const Nu =
    typeof module === 'object' && module.exports ? require('./live-nuclides.js') : LiveNuclides;
  const masses = K.constants.mass;
  const inverse = (o) => (o.nuclide ? 1 / Nu.nucleus(o) + 1 / masses.e : K.inv);
  const vel = (o) => V(o.vx, o.vy, o.vz);
  const composite = (o) => o?.k === 'h' || o?.k === 'm';
  const identity = (o) => String(o.uid ?? o.id);
  const validId = (id) => typeof id === 'string' && /^(?:\d{1,16}|H\d{1,16}\.[12][pe])$/.test(id);
  const vector = (v) => v && [v.x, v.y, v.z].every((n) => Number.isFinite(n) && Math.abs(n) < 1e6);
  const validGroup = (name) =>
    name === undefined ||
    (typeof name === 'string' && name.length <= 24 && !/[\x00-\x1f\x7f]/.test(name));
  const validSite = (s) =>
    s &&
    validId(s.p) &&
    validId(s.e) &&
    s.p !== s.e &&
    validGroup(s.pOwner) &&
    validGroup(s.eOwner) &&
    vector(s.r) &&
    vector(s.v) &&
    Number.isFinite(s.strength) &&
    s.strength > 0 &&
    s.strength <= 10;
  function pair(a, b, strength) {
    const [p, e] = a.k === 'p' ? [a, b] : [b, a];
    return {
      p: identity(p),
      e: identity(e),
      r: diff(e, p),
      v: diff(vel(e), vel(p)),
      strength,
      ...(p.owner ? { pOwner: p.owner } : {}),
      ...(e.owner ? { eOwner: e.owner } : {}),
    };
  }
  // Circular relative speed for the same softened force integrated by advance().
  const circularSpeed = (radius, strength = 1, nucleus = null) =>
    K.speed(radius, strength, nucleus ? inverse(nucleus) : K.inv);
  // A template with no recorded phase needs deterministic initial conditions.
  // Legacy H samples can supply both relative vectors from their original parts.
  function template(o, i) {
    const prefix = `H${o.id}.${i + 1}`;
    const p = Array.isArray(o.parts) && o.parts.find((x) => x?.k === 'p');
    const e = Array.isArray(o.parts) && o.parts.find((x) => x?.k === 'e');
    const sign = i === 0 ? 1 : -1;
    const captured = p && e && vector(p) && vector(e) && vector(vel(p)) && vector(vel(e));
    const radius = 0.529;
    const speed = circularSpeed(radius, 1, o);
    return {
      p: prefix + 'p',
      e: prefix + 'e',
      r: captured ? diff(e, p) : V(0, 0, sign * radius),
      v: captured ? diff(vel(e), vel(p)) : V(speed * sign, 0, 0),
      strength: 1,
    };
  }
  function sites(o) {
    if (!composite(o)) return [];
    return o.sites ?? Array.from({ length: o.k === 'h' ? 1 : 2 }, (_, i) => template(o, i));
  }
  function initialize(o) {
    if (!composite(o)) return;
    if (o.sites !== undefined && !valid(o)) throw Error('粒子内部状态无效');
    o.sites = sites(o).map((s, i) => ({ ...s, p: `H${o.id}.${i + 1}p`, e: `H${o.id}.${i + 1}e` }));
  }
  function valid(o) {
    if (!Nu.valid(o) || !validGroup(o.owner)) return false;
    if (o.uid !== undefined && (!['p', 'e'].includes(o.k) || !validId(o.uid))) return false;
    if (o.sites === undefined) return true;
    return (
      composite(o) &&
      Array.isArray(o.sites) &&
      o.sites.length === (o.k === 'h' ? 1 : 2) &&
      o.sites.every(validSite)
    );
  }
  // Integrate the captured pair here, between cross-site kicks in LiveDynamics.
  function advance(o, dt, count, field = null, trace = null) {
    if (!composite(o) || o.pin) return;
    const inverseMass = inverse(o);
    o.sites = sites(o).map((s) => {
      let { r, v } = s;
      const half = -0.5 * dt * K.constants.coupling * inverseMass * s.strength;
      const kick = () => {
        const next = offset(v, r, half / K.denominator(inner(r, r)));
        return field ? offset(next, field, -0.5 * dt * inverseMass) : next;
      };
      const capture = trace && trace.e === s.e && trace.p === s.p;
      for (let j = 0; j < count; j++) {
        const r0 = r,
          v0 = v;
        const halfV = kick();
        r = offset(r, halfV, dt);
        v = halfV;
        v = kick();
        if (capture) trace.steps.push({ r0, v0, halfV, r1: r, v1: v, dt });
      }
      return { ...s, r, v };
    });
  }
  function relativeVelocity(o) {
    const n = basis(o).i;
    return offset(P.times(n, o.rv), P.cross(o.angular || V(0, 0, 0), n), 1 / o.bond);
  }
  function components(o) {
    return sites(o).map((s, i) => {
      const side = i === 0 ? -0.5 : 0.5;
      const axis = o.k === 'm' ? basis(o).i : null;
      const center = axis ? offset(o, axis, side * o.bond) : xyz(o);
      const velocity = axis ? offset(vel(o), relativeVelocity(o), side) : vel(o);
      const mp = Nu.nucleus(o);
      function part(k, f) {
        const v = offset(velocity, s.v, f);
        return {
          k,
          ...(k === 'p' ? Nu.fields(o) : {}),
          uid: s[k],
          ...offset(center, s.r, f),
          vx: v.x,
          vy: v.y,
          vz: v.z,
          ...(s[k + 'Owner'] ? { owner: s[k + 'Owner'] } : {}),
        };
      }
      return {
        center,
        p: part('p', -masses.e / (mp + masses.e)),
        e: part('e', mp / (mp + masses.e)),
        distance: norm(s.r),
      };
    });
  }
  // Look up the constituent by its permanent ID, even across capture or splitting.
  function members(o) {
    if (o.k === 'p' || o.k === 'e')
      return [{ uid: identity(o), k: o.k, host: o, index: -1, partner: null, state: o }];
    if (!composite(o)) return [];
    return components(o).flatMap((pair, index) =>
      ['p', 'e'].map((k) => ({
        uid: pair[k].uid,
        k,
        host: o,
        index,
        partner: pair[k === 'p' ? 'e' : 'p'].uid,
        state: pair[k],
      })),
    );
  }
  const list = (w) => w.bodies.flatMap(members);
  function find(w, uid) {
    if (!uid) return;
    for (const o of w.bodies) {
      if (composite(o) && !sites(o).some((s) => s.p === uid || s.e === uid)) continue;
      const item = members(o).find((p) => p.uid === uid);
      if (item) return item;
    }
  }
  return {
    members,
    inverse,
    list,
    find,
    mechanics: K,
    circularSpeed,
    validGroup,
    validId,
    masses,
    relativeVelocity,
    identity,
    composite,
    pair,
    sites,
    initialize,
    valid,
    advance,
    components,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = AtomicScale;
