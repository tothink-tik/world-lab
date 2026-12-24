'use strict';
// Mixed 3-D SI dynamics. Reconstructed from serializable data each frame.
// No solver cache, previous UI state or wall clock is needed for replay.
const MacroRigid = (() => {
  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./physics.js') : WorldPhysics;
  const B = node ? require('./macro-body.js') : MacroBody;
  const G = node ? require('./macro-contact.js') : MacroContact;
  const { V, offset, diff, times, norm, inner, cross, unit, basis } = P;
  const { zero, fixed, speed, spin } = B;
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  function body(o) {
    const moving = B.body(o);
    const q = basis(o),
      I = moving ? B.moments(o) : zero();
    return {
      o,
      q,
      I,
      inv: moving && !fixed(o) ? 1 / o.massKg : 0,
      diag: moving ? B.inverseMoments(I) : zero(),
      shape: G.shape(o, q),
    };
  }
  function invI(a, v) {
    return a.inv ? B.transform(a.q, a.diag, v) : zero();
  }
  function kick(a, h, airKick, env, measure) {
    const o = a.o;
    if (!a.inv) return;
    airKick(env, o, h, measure);
    if (o.tx || o.ty || o.tz)
      B.rotate(o, offset(spin(o), invI(a, V(o.tx || 0, o.ty || 0, o.tz || 0)), h));
  }
  function drift(a, h) {
    if (!a.inv) return;
    const o = a.o;
    o.x += o.vx * h;
    o.y += o.vy * h;
    o.z += o.vz * h;
    const w = spin(o);
    if (inner(w, w) < 1e-24) return;
    if (o.k === 'ball') {
      const m = unit(B.rotation(w, h)(V(o.mx, o.my, o.mz)));
      o.mx = m.x;
      o.my = m.y;
      o.mz = m.z;
      return;
    }
    // Midpoint orientation under a conserved world angular momentum.
    const L = B.transform(a.q, a.I, w);
    const mid = B.turn(a.q, B.rotation(w, h / 2));
    const wm = B.transform(mid, a.diag, L);
    a.q = B.turn(a.q, B.rotation(wm, h));
    B.rotate(o, invI(a, L));
    Object.assign(o, B.euler(a.q));
    a.shape = G.shape(o, a.q);
  }
  function tangents(n) {
    const t = unit(cross(n, Math.abs(n.z) < 0.8 ? B.axes[2] : B.axes[1]));
    return [t, cross(n, t)];
  }
  // Constraint Jv = target with effective inverse mass J M⁻¹ Jᵀ.
  function row(a, b, n, ra, rb, target = 0) {
    const angular = !ra;
    const ar = angular ? n : cross(ra, n),
      br = angular ? n : cross(rb, n);
    const dA = invI(a, ar),
      dB = invI(b, br);
    const k = (angular ? 0 : a.inv + b.inv) + inner(ar, dA) + inner(br, dB);
    return { a, b, n, ar, br, dA, dB, angular, m: k > 1e-20 ? 1 / k : 0, target, j: 0 };
  }
  function rate(r) {
    const l = r.a.o,
      b = r.b.o;
    let v = 0;
    if (r.a.inv) {
      v = l.wx * r.ar.x + l.wy * r.ar.y + l.wz * r.ar.z;
      if (!r.angular) v += l.vx * r.n.x + l.vy * r.n.y + l.vz * r.n.z;
    }
    if (r.b.inv) {
      v -= b.wx * r.br.x + b.wy * r.br.y + b.wz * r.br.z;
      if (!r.angular) v -= b.vx * r.n.x + b.vy * r.n.y + b.vz * r.n.z;
    }
    return v;
  }
  function impulse(r, value) {
    const j = value - r.j;
    if (Math.abs(j) < 1e-15) return;
    r.j = value;
    const { a, b, n, dA, dB } = r;
    if (a.inv) {
      const o = a.o;
      if (!r.angular) {
        const f = j * a.inv;
        o.vx += f * n.x;
        o.vy += f * n.y;
        o.vz += f * n.z;
      }
      o.wx += j * dA.x;
      o.wy += j * dA.y;
      o.wz += j * dA.z;
    }
    if (b.inv) {
      const o = b.o;
      if (!r.angular) {
        const f = j * b.inv;
        o.vx -= f * n.x;
        o.vy -= f * n.y;
        o.vz -= f * n.z;
      }
      o.wx -= j * dB.x;
      o.wy -= j * dB.y;
      o.wz -= j * dB.z;
    }
  }
  const candidate = (r) => r.j + (r.target - rate(r)) * r.m;
  function constraint(a, b, s, h) {
    const ra = B.world(a.q, s.anchorA),
      rb = B.world(b.q, s.anchorB);
    const delta = diff(offset(a.o, ra), offset(b.o, rb));
    const n = B.world(a.q, s.axisA),
      v = B.world(b.q, s.axisB);
    let tilt = cross(n, v);
    if (inner(n, v) < -0.99 && norm(tilt) < 1e-8) tilt = tangents(n)[0];
    const correction = (x) => clamp((x * 0.22) / h, -2, 2);
    const linear = B.axes.map((d) => row(a, b, d, ra, rb, -correction(inner(delta, d))));
    const angular = tangents(n).map((d) => row(a, b, d, null, null, correction(inner(tilt, d))));
    const motor = row(a, b, times(n, -1), null, null, s.speed);
    const damping = motor.m ? rate(motor) * motor.m * Math.expm1((-s.damping * h) / motor.m) : 0;
    if (damping) impulse(motor, damping);
    return { s, a, b, linear, angular, motor, damping, limit: s.limit * h };
  }
  function solveJoint(c) {
    for (const r of c.linear) impulse(r, candidate(r));
    for (const r of c.angular) impulse(r, candidate(r));
    if (c.limit)
      impulse(c.motor, clamp(candidate(c.motor), c.damping - c.limit, c.damping + c.limit));
  }
  function measureJoint(c, measure) {
    const { a, b } = c;
    for (const r of c.linear) {
      measure.reaction(a.o, 'joint', r.n, r.j);
      measure.reaction(b.o, 'joint', r.n, -r.j);
      measure.reaction(a.o, 'tau', r.ar, r.j);
      measure.reaction(b.o, 'tau', r.br, -r.j);
    }
    for (const r of [...c.angular, c.motor]) {
      measure.reaction(a.o, 'tau', r.n, r.j);
      measure.reaction(b.o, 'tau', r.n, -r.j);
    }
  }
  function pair(a, b, threshold, old, h) {
    if (!a.inv && !b.inv) return null;
    if (b.o.solid === 'pass') return null;
    const manifold = G.contacts(a.shape, b.shape);
    if (!manifold.length) return null;
    const key = a.o.id + '/' + b.o.id;
    const rows = [];
    let closest = 0,
      approach = 0,
      impactPoint = manifold[0].p;
    const n = manifold[0].n,
      [u, v] = tangents(n);
    const { mu, rest } = B.contactLaw(a.o, b.o);
    for (const c of manifold) {
      const ra = offset(diff(c.p, a.o), n, c.gap / 2),
        rb = offset(diff(c.p, b.o), n, -c.gap / 2);
      const normal = row(a, b, n, ra, rb);
      const closing = -rate(normal);
      if (closing > approach) {
        approach = closing;
        impactPoint = c.p;
      }
      closest = Math.min(closest, c.gap);
      normal.target = !old.has(key) && closing > threshold ? rest * closing : 0;
      rows.push({ normal, fu: row(a, b, u, ra, rb), fv: row(a, b, v, ra, rb) });
    }
    // Position projection changes no speeds; no kinetic energy is added by
    // the overlap correction itself.
    if (closest < 0) {
      const d = -closest / (a.inv + b.inv);
      if (a.inv) Object.assign(a.o, offset(a.o, n, d * a.inv));
      if (b.inv) Object.assign(b.o, offset(b.o, n, -d * b.inv));
    }
    // Two rim contacts share a normal constraint. Solving them in sequence
    // biases the wheel to one side, even in a perfectly symmetric drop.
    let patch;
    if (rows.length === 2) {
      const e = rows[0].normal,
        f = rows[1].normal;
      const coupling = a.inv + b.inv + inner(e.ar, f.dA) + inner(e.br, f.dB);
      const det = 1 / (e.m * f.m) - coupling ** 2;
      if (det > 1e-12 / (e.m * f.m)) {
        const p = offset(
          times(offset(manifold[0].p, manifold[1].p), 0.5),
          n,
          ((manifold[0].gap + manifold[1].gap) * (b.inv - a.inv)) / (4 * (a.inv + b.inv)),
        );
        const ra = diff(p, a.o),
          rb = diff(p, b.o);
        patch = {
          e,
          f,
          coupling,
          det,
          fu: row(a, b, u, ra, rb),
          fv: row(a, b, v, ra, rb),
          twist: row(a, b, n, null, null),
          radius: norm(diff(manifold[0].p, p)),
        };
      }
    }
    const impact = !old.has(key) && approach > threshold;
    const approachState =
      impact && B.body(b.o)
        ? {
            before: [speed(a.o), speed(b.o)],
            spin: [spin(a.o), spin(b.o)],
            rotation: B.rotational(a.o) + B.rotational(b.o),
          }
        : impact
          ? {
              wall: {
                mass: a.o.massKg,
                before: speed(a.o),
                spinBefore: spin(a.o),
                rotationBefore: B.rotational(a.o),
              },
            }
          : null;
    return {
      key,
      a,
      b,
      n,
      mu,
      rows,
      patch,
      approach,
      impactPoint,
      impact,
      approachState,
      when: approach > threshold ? clamp(h + closest / approach, 0, h) : h,
    };
  }
  function solveContact(c) {
    if (c.patch) {
      const { e, f, coupling: k, det, fu, fv, twist, radius } = c.patch;
      const x = e.target - rate(e) + e.j / e.m + k * f.j;
      const y = f.target - rate(f) + f.j / f.m + k * e.j;
      let l = (x / f.m - k * y) / det,
        r = (y / e.m - k * x) / det;
      if (l < 0 || r < 0) {
        l = Math.max(0, x * e.m);
        r = 0;
        if (y > k * l) {
          l = 0;
          r = Math.max(0, y * f.m);
        }
      }
      impulse(e, l);
      impulse(f, r);
      const u = candidate(fu),
        v = candidate(fv),
        m = c.mu * (l + r);
      const scale = u * u + v * v > m * m ? m / Math.sqrt(u * u + v * v) : 1;
      impulse(fu, u * scale);
      impulse(fv, v * scale);
      const maxT = radius * Math.sqrt(Math.max(0, m * m - fu.j ** 2 - fv.j ** 2));
      impulse(twist, clamp(candidate(twist), -maxT, maxT));
      return;
    }
    for (const { normal, fu, fv } of c.rows) {
      impulse(normal, Math.max(0, candidate(normal)));
      const u = candidate(fu),
        v = candidate(fv);
      const m = c.mu * normal.j,
        q = u * u + v * v;
      const scale = q > m * m ? m / Math.sqrt(q) : 1;
      impulse(fu, u * scale);
      impulse(fv, v * scale);
    }
  }
  function observe(c, measure, time) {
    let total = zero();
    for (const { normal, fu, fv } of c.rows)
      for (const r of [normal, fu, fv]) total = offset(total, r.n, r.j);
    if (c.patch) for (const r of [c.patch.fu, c.patch.fv]) total = offset(total, r.n, r.j);
    const a = c.a.o,
      b = c.b.o;
    if (b.solid === 'stick' && c.a.inv) {
      total = offset(total, speed(a), -a.massKg);
      a.pin = true;
      c.a.inv = 0;
      B.put(a, zero());
      B.rotate(a, zero());
      c.impact = true;
    }
    measure.contact(
      a,
      b,
      c.n,
      total,
      c.approach,
      c.impact,
      time + c.when,
      c.approachState?.before,
      c.impactPoint,
      c.approachState,
    );
  }
  function step(w, dt, ops, metric) {
    const { instruments, coupling, structure, airKick } = ops;
    const list = w.bodies.filter(B.body),
      objects = list.map(body);
    const walls = w.bodies.filter((o) => o.k === 'board' || o.k === 'plane').map(body);
    const lookup = new Map(objects.map((a) => [a.o.id, a]));
    const joints = B.hinges(w).map(({ a, b, s }) => ({
      a: lookup.get(a.id),
      b: lookup.get(b.id),
      s,
    }));
    const rods = structure.pairs(w),
      springs = coupling.pairs(w);
    const linked = new Set(joints.map(({ a, b }) => [a.o.id, b.o.id].sort().join('/')));
    const pairs = [];
    for (let i = 0; i < objects.length; i++) {
      const a = objects[i];
      for (const wall of walls) pairs.push([a, wall]);
      for (let j = 0; j < i; j++) {
        const b = objects[j];
        if (!linked.has([a.o.id, b.o.id].sort().join('/'))) pairs.push([a, b]);
      }
    }
    const env = w.macro;
    const gravity = Math.hypot(env.gx, env.gy, env.gravity);
    const minSize = Math.min(...objects.map((a) => Math.min(...a.shape.half)));
    const peak = Math.max(
      ...objects.map(
        (a) =>
          norm(speed(a.o)) +
          norm(spin(a.o)) * a.shape.bound +
          dt * (gravity + a.inv * Math.hypot(a.o.fx, a.o.fy, a.o.fz)),
      ),
    );
    const need =
      (ops.subdivide ? 2 : 1) *
      coupling.subdivisions(
        springs,
        dt,
        Math.max(
          ops.reduced ? 16 : 20,
          ops.piston?.need || 0,
          Math.ceil((peak * dt) / (minSize * 0.65)),
        ),
      );
    const steps = Math.min(400, need),
      h = dt / steps;
    w.solverSteps = steps;
    const measure = instruments.begin(w, list, dt, metric);
    let old = new Set(w.rigidContacts || []);
    const iterations = ops.reduced ? (joints.length ? 12 : 10) : joints.length ? 16 : 12;
    let maxGap = 0;
    function constrain(at, delta, horizon) {
      const active = [];
      const threshold = Math.max(1e-6, 4.5 * h * gravity);
      for (const [a, b] of pairs) {
        const c = pair(a, b, threshold, old, horizon);
        if (c) active.push(c);
      }
      const locks = joints.map(({ a, b, s }) => constraint(a, b, s, delta));
      for (let it = 0; it < iterations; it++) {
        const backwards = it % 2;
        if (rods.length) maxGap = structure.project(rods, measure, true);
        for (let i = 0; i < locks.length; i++)
          solveJoint(locks[backwards ? locks.length - 1 - i : i]);
        for (let i = 0; i < active.length; i++)
          solveContact(active[backwards ? active.length - 1 - i : i]);
      }
      for (const c of locks) measureJoint(c, measure);
      active.sort((a, b) => a.when - b.when);
      for (const c of active) observe(c, measure, at);
      old = new Set(active.map((c) => c.key));
      if (ops.piston) ops.piston.constrain(measure);
    }
    // Enforce contacts before the first drift, and between successive
    // half-kicks. This also avoids a spurious vertical velocity in the
    // chassis when its wheels are resting on a support.
    for (let step = 0; step < steps; step++) {
      const at = step * h;
      for (const a of objects) kick(a, h / 2, airKick, env, measure);
      coupling.kick(springs, h / 2, false, measure);
      if (ops.piston) ops.piston.before(h, measure);
      constrain(Math.max(0, at - h), step === 0 ? h / 2 : h, step === 0 ? 0 : h);
      for (const a of objects) {
        measure.segment(a.o, speed(a.o), h, at);
        drift(a, h);
      }
      measure.flush();
      coupling.kick(springs, h / 2, true, measure);
      for (const a of objects) kick(a, h / 2, airKick, env, measure);
      if (ops.piston) ops.piston.after(h, measure);
    }
    constrain(dt - h, h / 2, h);
    w.rigidContacts = [...old];
    measure.finish();
    if (joints.length)
      maxGap = Math.max(
        maxGap,
        ...joints.map(({ s, a, b }) => {
          const r = B.jointRead({ s, a: a.o, b: b.o });
          return Math.max(r.error, r.misalignment * 0.1);
        }),
      );
    if (need > steps || maxGap > 0.003) {
      w.solverLimited = true;
      metric(
        w,
        'limit',
        need > steps
          ? '本帧达到刚体细分上限，请减速或增大最薄尺寸。'
          : '连接偏差过大，请检查相互穿插、固定端与轴向。',
      );
    }
  }
  return { step };
})();
if (typeof module === 'object' && module.exports) module.exports = MacroRigid;
