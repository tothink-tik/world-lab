'use strict';
// Stationary oriented boxes and massless, freely hinged centre-to-centre rods (SI).
const MacroStructure = (() => {
  const P = typeof module === 'object' && module.exports ? require('./physics.js') : WorldPhysics;
  const B = typeof module === 'object' && module.exports ? require('./macro-body.js') : MacroBody;
  const G =
    typeof module === 'object' && module.exports ? require('./macro-contact.js') : MacroContact;
  const { V, diff, inner, norm, offset, times, basis } = P;
  const board = Object.freeze({
    length: 4.4,
    width: 1.8,
    thickness: 0.14,
    ry: 18,
    mu: 0.65,
    rest: 0.08,
    solid: 'bounce',
  });
  function box(o) {
    const { i, j, n } = basis(o);
    return { o, axes: [i, j, n], half: [o.length / 2, o.width / 2, o.thickness / 2] };
  }
  function closest(shape, p) {
    const q = diff(p, shape.o);
    let out = V(0, 0, 0),
      depth = Infinity,
      face;
    for (let j = 2; j >= 0; j--) {
      const axis = shape.axes[j],
        x = inner(q, axis),
        d = shape.half[j] - Math.abs(x);
      if (d < depth) {
        depth = d;
        face = x < 0 ? times(axis, -1) : axis;
      }
      if (d < 0) out = offset(out, axis, x < 0 ? d : -d);
    }
    if (depth >= 0) return { n: face, gap: -depth - p.radius };
    const distance = norm(out);
    return { n: times(out, 1 / distance), gap: distance - p.radius };
  }
  // Between crossings of the six face planes, squared distance to the solid
  // is a quadratic involving only the outside coordinates. This also handles
  // swept edge/corner contacts without the false positives of an inflated AABB.
  function sweep(shape, a, v, limit) {
    const start = closest(shape, a);
    if (start.gap < -1e-9) return { ...start, time: 0 };
    if (inner(v, start.n) >= -1e-10) return null;
    if (start.gap <= 0) return { ...start, time: 0 };
    if (start.gap > norm(v) * limit + 1e-10) return null;
    const q = diff(a, shape.o),
      half = shape.half;
    const x = shape.axes.map((e) => inner(q, e)),
      u = shape.axes.map((e) => inner(v, e));
    const cuts = [0, limit];
    for (let j = 0; j < 3; j++) {
      if (!u[j]) continue;
      for (const sign of [-1, 1]) {
        const t = (sign * half[j] - x[j]) / u[j];
        if (t > 0 && t < limit) cuts.push(t);
      }
    }
    cuts.sort((a, b) => a - b);
    for (let k = 1; k < cuts.length; k++) {
      const lo = cuts[k - 1],
        hi = cuts[k];
      let A = 0,
        B = 0,
        C = -(a.radius ** 2);
      for (let j = 0; j < 3; j++) {
        const m = x[j] + (u[j] * (lo + hi)) / 2;
        if (Math.abs(m) <= half[j]) continue;
        const d = x[j] + u[j] * lo - Math.sign(m) * half[j];
        A += u[j] * u[j];
        B += d * u[j];
        C += d * d;
      }
      const disc = B * B - A * C;
      if (B >= 0 || disc <= 0) continue;
      const t = lo + Math.max(0, C / (-B + Math.sqrt(disc)));
      if (t > hi + 1e-12) continue;
      const time = Math.min(limit, t);
      const { n } = closest(shape, { ...offset(a, v, time), radius: a.radius });
      if (inner(n, v) < -1e-10) return { n, gap: 0, time };
    }
    return null;
  }
  const between = (s, a, b) => (s.a === a && s.b === b) || (s.a === b && s.b === a);
  const ball = (w, id) => w.bodies.find((o) => o.id === id && B.body(o) && o.massKg > 0);
  function valid(w) {
    for (const o of w.bodies) {
      if (o.cartPart !== undefined && (o.k !== 'ball' || !['load', 'roller'].includes(o.cartPart)))
        return false;
      if (o.k !== 'board') continue;
      if (
        !w.macro ||
        !['bounce', 'pass', 'stick'].includes(o.solid) ||
        ![o.rx, o.ry, o.a, o.rest, o.mu].every(Number.isFinite) ||
        o.rest < 0 ||
        o.rest > 1 ||
        o.mu < 0 ||
        o.mu > 2 ||
        ![o.length, o.width, o.thickness].every((x) => Number.isFinite(x) && x >= 0.01 && x <= 100)
      )
        return false;
    }
    if (w.rods === undefined) return true;
    if (!Array.isArray(w.rods) || w.rods.length > 96) return false;
    const seen = new Set();
    for (const s of w.rods) {
      if (!s || s.a === s.b) return false;
      const a = ball(w, s.a),
        b = ball(w, s.b);
      const key = [s.a, s.b].sort().join('/');
      if (
        !a ||
        !b ||
        seen.has(key) ||
        w.springs?.some((p) => between(p, s.a, s.b)) ||
        !Number.isFinite(s.length) ||
        s.length <= 0 ||
        s.length > 100 ||
        s.length + 1e-10 < Math.min(...B.dimensions(a)) + Math.min(...B.dimensions(b))
      )
        return false;
      seen.add(key);
    }
    return true;
  }
  function connect(w, a, b, on = true) {
    const rods = (w.rods || []).filter((s) => !between(s, a, b));
    if (on) {
      const left = ball(w, a),
        right = ball(w, b);
      if (!left || !right || a === b) throw Error('请选择两颗不同的宏观球');
      if (w.springs?.some((s) => between(s, a, b))) throw Error('请先拆除这两球间的弹簧');
      if (w.hinges?.some((s) => between(s, a, b))) throw Error('请先拆除这两个物体间的转轴');
      rods.push({ a, b, length: norm(diff(right, left)) });
    }
    if (!valid({ ...w, rods }))
      throw Error('检查球体重叠与间距。每根杆最长 100 m，每页最多 96 根。');
    w.rods = rods;
  }
  function pairs(w) {
    return (w.rods || []).map((s) => ({ s, a: ball(w, s.a), b: ball(w, s.b) }));
  }
  function inspect(w) {
    const rows = pairs(w).map(({ s, a, b }) => {
      const length = norm(diff(a, b));
      return { ...s, actual: length, error: length - s.length };
    });
    return { rows, error: Math.max(0, ...rows.map((r) => Math.abs(r.error))) };
  }
  // Geometric near-contact, independent of impact events or force thresholds.
  function surfaces(w) {
    const balls = w.bodies.filter(B.body);
    return w.bodies
      .filter((o) => o.k === 'board' || o.k === 'plane')
      .map((o) => {
        const shape = o.k === 'board' ? box(o) : null;
        const n = shape ? shape.axes[2] : basis(o).n;
        const boundary = G.shape(o);
        const touching = balls.filter(
          (b) =>
            o.solid !== 'pass' &&
            (B.rigid(b)
              ? G.contacts(G.shape(b), boundary).length > 0
              : (shape ? closest(shape, b).gap : Math.abs(inner(diff(b, o), n)) - b.radius) <=
                1e-5),
        );
        return { o, touching: touching.map((b) => b.id) };
      });
  }
  // Independent no-slip check. The solver never uses this analytical value.
  // For a translating frame, each solid roller contributes I/r² = 2m/5
  // to the effective inertia along the board's longitudinal axis.
  function rolling(w) {
    if (
      !w.macro ||
      w.macro.air ||
      w.rods?.length !== 10 ||
      w.springs?.length ||
      w.solverLimited ||
      w.eventLimit
    )
      return null;
    const balls = w.bodies.filter((o) => o.k === 'ball');
    const wheels = balls.filter((o) => o.cartPart === 'roller');
    const load = balls.find((o) => o.cartPart === 'load');
    if (balls.length !== 5 || !load || wheels.length !== 4 || balls.some((o) => o.pin || o.held))
      return null;
    const contacts = surfaces(w).filter((s) => s.touching.length);
    if (
      contacts.length !== 1 ||
      contacts[0].o.k !== 'board' ||
      contacts[0].o.solid !== 'bounce' ||
      contacts[0].touching.length !== 4 ||
      contacts[0].touching.includes(load.id)
    )
      return null;
    const ramp = contacts[0].o,
      { i, n } = basis(ramp);
    const velocity = (b) => V(b.vx, b.vy, b.vz);
    for (const b of wheels) {
      const slip = offset(velocity(b), P.cross(V(b.wx, b.wy, b.wz), times(n, -b.radius)));
      if (
        !b.mu ||
        !ramp.mu ||
        inner(diff(b, ramp), n) <= 0 ||
        norm(slip) > 0.001 ||
        norm(diff(velocity(b), velocity(load))) > 0.001
      )
        return null;
    }
    const total = balls.reduce((m, b) => m + b.massKg, 0);
    const inertia = wheels.reduce((m, b) => m + 0.4 * b.massKg, 0);
    const g = V(w.macro.gx, w.macro.gy, -w.macro.gravity);
    const applied = balls.reduce((s, b) => s + inner(V(b.fx, b.fy, b.fz), i), 0);
    const expected = (total * inner(g, i) + applied) / (total + inertia);
    const observed =
      balls.every((b) => b.stepReading?.frame === w.frame) &&
      !w.events.some(
        (e) => e.frame === w.frame && ['hit', 'controls', 'trigger', 'move'].includes(e.type),
      );
    const actual = observed
      ? balls.reduce((s, b) => s + b.massKg * inner(b.stepReading.actualAcceleration, i), 0) / total
      : null;
    return { expected, actual, error: observed ? actual - expected : null };
  }
  function component(w, start, includeSprings = false) {
    const group = new Set([start]);
    const links = [
      ...(w.rods || []),
      ...(w.hinges || []),
      ...(includeSprings ? w.springs || [] : []),
    ];
    for (const id of group)
      for (const s of links) {
        if (s.a === id) group.add(s.b);
        if (s.b === id) group.add(s.a);
      }
    return w.bodies.filter((b) => group.has(b.id));
  }
  function translate(w, o, delta) {
    if (!w.rods?.length && !w.hinges?.length) return;
    const others = component(w, o.id).filter((b) => b !== o);
    if (others.some((b) => b.held || b.pin)) return;
    for (const b of others) {
      Object.assign(b, offset(b, delta));
      delete b.lastGate;
    }
  }
  const inverse = (o) => (o.pin || o.held ? 0 : 1 / o.massKg);
  // Sequentially remove axial motion, sharing both corrections by inverse mass.
  // Only velocity impulses contribute to the dynamometer.
  function project(links, measure, positions) {
    let error = 0;
    for (const { a, b, s } of links) {
      const ia = inverse(a),
        ib = inverse(b),
        sum = ia + ib;
      const d = diff(b, a),
        l = norm(d),
        gap = l - s.length;
      error = Math.max(error, Math.abs(gap));
      if (!sum) continue;
      const n = l ? times(d, 1 / l) : V(1, 0, 0);
      if (positions && Math.abs(gap) > 1e-11) {
        if (ia) Object.assign(a, offset(a, n, (gap * ia) / sum));
        if (ib) Object.assign(b, offset(b, n, (-gap * ib) / sum));
      }
      const axial = (o) => o.vx * n.x + o.vy * n.y + o.vz * n.z;
      const j = ((ib ? axial(b) : 0) - (ia ? axial(a) : 0)) / sum;
      if (Math.abs(j) < 1e-13) continue;
      for (const [o, sign, inv] of [
        [a, 1, ia],
        [b, -1, ib],
      ]) {
        if (!inv) continue;
        o.vx += n.x * sign * inv * j;
        o.vy += n.y * sign * inv * j;
        o.vz += n.z * sign * inv * j;
        measure.rod(o, n, sign * j);
      }
    }
    return error;
  }
  return {
    board,
    box,
    closest,
    sweep,
    valid,
    between,
    connect,
    pairs,
    inspect,
    surfaces,
    rolling,
    component,
    translate,
    project,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = MacroStructure;
