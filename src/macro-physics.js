'use strict';
// SI rigid spheres. One scene tick advances 50 ms here and 0.1 fs in the microscopic model.
// The clocks share geometry and events, never mass, energy or impulses.
const MacroPhysics = (() => {
  const P = typeof module === 'object' && module.exports ? require('./physics.js') : WorldPhysics;
  const body =
    typeof module === 'object' && module.exports ? require('./macro-body.js') : MacroBody;
  const geometry =
    typeof module === 'object' && module.exports ? require('./macro-contact.js') : MacroContact;
  const rigid =
    typeof module === 'object' && module.exports ? require('./macro-rigid.js') : MacroRigid;
  const pneumatics =
    typeof module === 'object' && module.exports ? require('./pneumatics.js') : Pneumatics;
  const instruments =
    typeof module === 'object' && module.exports
      ? require('./macro-instruments.js')
      : MacroInstruments;
  const coupling =
    typeof module === 'object' && module.exports ? require('./macro-coupling.js') : MacroCoupling;
  const structure =
    typeof module === 'object' && module.exports ? require('./macro-structure.js') : MacroStructure;
  const { V, diff, offset, times, inner, norm, cross, unit } = P;
  const dt = 0.05,
    substeps = 12;
  const environment = Object.freeze({
    gravity: 9.81,
    gx: 0,
    gy: 0,
    air: 0,
    windX: 0,
    windY: 0,
    windZ: 0,
  });
  const sphere = Object.freeze({
    massKg: 1,
    radius: 0.25,
    rest: 0.8,
    mu: 0.35,
    cd: 0.47,
    fx: 0,
    fy: 0,
    fz: 0,
    wx: 0,
    wy: 0,
    wz: 0,
    mx: 0,
    my: 0,
    mz: 1,
  });
  const isBall = (o) => o?.k === 'ball' && o.massKg !== undefined;
  const fixed = (o) => o.pin || o.held;
  const zero = () => V(0, 0, 0);
  const speed = (o) => (fixed(o) ? zero() : V(o.vx, o.vy, o.vz));
  const spin = (o) => (fixed(o) ? zero() : V(o.wx, o.wy, o.wz));
  const put = (o, v) => Object.assign(o, { vx: v.x, vy: v.y, vz: v.z });
  const rotate = (o, v) => Object.assign(o, { wx: v.x, wy: v.y, wz: v.z });
  const inertia = (o) => 0.4 * o.massKg * o.radius ** 2;
  const gravity = (r) => V(r.gx, r.gy, -r.gravity);
  const wind = (r) => V(r.windX, r.windY, r.windZ);
  const applied = (o) => V(o.fx, o.fy, o.fz);
  // Infinite quiescent liquid below Z = surface. The displaced volume is an
  // exact spherical cap. Drag uses the displaced fraction as an area proxy.
  // A zero heat capacity setting denotes the original thermostatted reservoir.
  const bath = { fluid: 0, surface: 0, bathK: 293.15, film: 0, bathCapacity: 0, bathPower: 0 };
  function immersion(r, o) {
    if (!r.fluid || !isBall(o)) return 0;
    const t = Math.max(0, Math.min(2, 1 + ((r.surface ?? 0) - o.z) / o.radius));
    return (t * t * (3 - t)) / 4;
  }
  const buoyancy = (r, o) => times(gravity(r), -(r.fluid || 0) * body.volume(o) * immersion(r, o));
  const dragFactor = (r, o, flow, fraction = 0) =>
    0.5 * (r.air * (1 - fraction) + (r.fluid || 0) * fraction) * o.cd * body.area(o, flow);
  const medium = (r, f) => times(wind(r), 1 - f);
  function heatInventory(w) {
    if (!w.macro?.bathCapacity) return null;
    return w.bodies.reduce(
      (sum, o) =>
        sum + (isBall(o) && o.tempK != null ? o.massKg * (o.heatCapacity ?? 900) * o.tempK : 0),
      w.macro.bathCapacity * w.macro.bathK,
    );
  }
  function exchangeHeat(w) {
    const r = w.macro;
    if (!r?.film && !r?.bathPower) return;
    const finite = r.bathCapacity > 0;
    const bodies = w.bodies.filter((o) => isBall(o) && o.tempK != null);
    // For a finite reservoir the temperature difference decays exponentially
    // with rate hA(1/Cs+1/Cb). Exchange exactly the same energy on each side.
    // Use symmetric splitting for several objects sharing this reservoir.
    const power = finite ? r.bathPower || 0 : 0;
    const oldBath = r.bathK;
    const previous = power ? bodies.map((o) => [o, o.tempK, o.bathHeat]) : null;
    function transfer(o, duration, powered = false) {
      const area =
        4 *
        Math.PI *
        o.radius ** 2 *
        (r.fluid ? Math.max(0, Math.min(1, (1 + ((r.surface ?? 0) - o.z) / o.radius) / 2)) : 1);
      const capacity = o.massKg * (o.heatCapacity ?? 900),
        bathT = r.bathK ?? 293.15;
      const effective = finite
        ? (capacity * r.bathCapacity) / (capacity + r.bathCapacity)
        : capacity;
      const x = (r.film * area * duration) / effective;
      const loss = -Math.expm1(-x);
      const delta = (bathT - o.tempK) * loss;
      // Constant input into the bath, integrated along with the exchange.
      const external = powered ? power * duration : 0;
      const response = x < 1e-5 ? x * (0.5 - x / 6 + (x * x) / 24) : 1 - loss / x;
      const q =
        effective * delta + (external ? ((external * effective) / r.bathCapacity) * response : 0);
      o.tempK += finite ? q / capacity : delta;
      if (finite) r.bathK += (external - q) / r.bathCapacity;
      o.bathHeat = (o.bathHeat || 0) + q;
    }
    if (!finite || bodies.length <= 1) {
      for (const o of bodies) transfer(o, dt, true);
      if (!bodies.length && power) r.bathK += (power * dt) / r.bathCapacity;
    } else {
      r.bathK += (power * dt) / (2 * r.bathCapacity);
      bodies.sort((a, b) => a.id - b.id);
      for (const o of bodies) transfer(o, dt / 2);
      for (let j = bodies.length - 1; j >= 0; j--) transfer(bodies[j], dt / 2);
      r.bathK += (power * dt) / (2 * r.bathCapacity);
    }
    if (power && (!(r.bathK <= 5000) || bodies.some((o) => !(o.tempK <= 5000)))) {
      // Reject the entire electrical pulse. Recompute this interval with no
      // supply, so both the accepted energy and the saved state stay valid.
      r.bathK = oldBath;
      r.bathPower = 0;
      for (const [o, t, q] of previous) {
        o.tempK = t;
        if (q === undefined) delete o.bathHeat;
        else o.bathHeat = q;
      }
      exchangeHeat(w);
      return false;
    }
    return true;
  }
  function read(r, o, world) {
    const v = speed(o),
      m = o.massKg,
      g = gravity(r),
      f = immersion(r, o),
      u = diff(v, medium(r, f));
    const drag = times(u, -dragFactor(r, o, u, f) * norm(u)),
      weight = times(g, m);
    const spring = world?.springs?.length ? coupling.force(world, o) : zero();
    const lift = buoyancy(r, o);
    const force = offset(offset(offset(offset(weight, applied(o)), drag), spring), lift);
    const kinetic = (m * inner(v, v)) / 2,
      rotational = body.rotational(o),
      potential = -m * inner(o, g);
    return {
      speed: norm(v),
      weight,
      buoyancy: lift,
      immersion: f,
      drag,
      spring,
      force,
      acceleration: fixed(o) ? zero() : times(force, 1 / m),
      momentum: times(v, m),
      density: m / body.volume(o),
      kinetic,
      rotational,
      potential,
      energy: kinetic + rotational + potential,
    };
  }
  function enable(w) {
    if (w.bodies.some((o) => o.k === 'ball' && !isBall(o))) return false;
    w.macro ??= { ...environment };
    return true;
  }
  function validReading(o, frame) {
    const vector = (v) => v && [v.x, v.y, v.z].every(Number.isFinite);
    const pulse = (v) =>
      vector(v) &&
      Number.isSafeInteger(v.id) &&
      v.id > 0 &&
      Number.isFinite(v.seconds) &&
      v.seconds >= 0 &&
      v.seconds <= frame * dt + 1e-8;
    if (
      o.impacts !== undefined &&
      (!['plane', 'board'].includes(o.k) || !Number.isSafeInteger(o.impacts) || o.impacts < 0)
    )
      return false;
    if (o.lastGate !== undefined && (!body.body(o) || !pulse(o.lastGate))) return false;
    if (o.latest !== undefined) {
      const p = o.latest;
      if (
        !['probe', 'timer'].includes(o.k) ||
        !pulse(p) ||
        !Number.isFinite(p.speed) ||
        p.speed < 0 ||
        p.target !== o.id
      )
        return false;
      if (o.k === 'timer' && !['positive', 'negative'].includes(p.direction)) return false;
      if (
        p.interval !== undefined &&
        (!Number.isSafeInteger(p.fromGate) ||
          ![p.interval, p.distance, p.displacementRate].every(
            (v) => Number.isFinite(v) && v >= 0,
          ) ||
          p.interval === 0)
      )
        return false;
    }
    const s = o.stepReading;
    return (
      s === undefined ||
      (body.body(o) &&
        s &&
        s.frame === frame &&
        (s.ledger === undefined ||
          (s.ledger &&
            Number.isFinite(s.ledger.mass) &&
            s.ledger.mass > 0 &&
            vector(s.ledger.weight) &&
            vector(s.ledger.applied) &&
            ['drag', 'buoyancy', 'spring'].every(
              (k) => s.ledger[k] === undefined || vector(s.ledger[k]),
            ) &&
            Array.isArray(s.ledger.peers) &&
            s.ledger.peers.length < 48 &&
            s.ledger.peers.every(
              (p) =>
                p &&
                Number.isSafeInteger(p.id) &&
                p.id > 0 &&
                p.id !== o.id &&
                Number.isSafeInteger(p.impacts) &&
                p.impacts >= 0 &&
                vector(p.normal) &&
                vector(p.tangent),
            ) &&
            new Set(s.ledger.peers.map((p) => p.id)).size === s.ledger.peers.length)) &&
        [
          'meanRod',
          'meanJoint',
          'meanAxleTorque',
          'angularAcceleration',
          'meanPiston',
          'meanGuide',
        ].every((k) => s[k] === undefined || vector(s[k])) &&
        [
          s.normalImpulse,
          s.tangentImpulse,
          s.meanNormal,
          s.meanTangent,
          s.actualAcceleration,
        ].every(vector))
    );
  }
  function valid(w) {
    if (
      !pneumatics.valid(w) ||
      !coupling.valid(w) ||
      !structure.valid(w) ||
      !body.validHinges(w) ||
      !w.bodies.every(body.valid)
    )
      return false;
    if (
      w.rigidContacts !== undefined &&
      (!Array.isArray(w.rigidContacts) ||
        w.rigidContacts.length > 2304 ||
        w.rigidContacts.some((p) => typeof p !== 'string' || !/^\d+\/\d+$/.test(p)))
    )
      return false;
    if (
      w.solverSteps !== undefined &&
      (!Number.isSafeInteger(w.solverSteps) || w.solverSteps < substeps)
    )
      return false;
    const r = w.macro;
    if (r === undefined) return !w.bodies.some(body.body);
    if (
      !r ||
      typeof r !== 'object' ||
      Array.isArray(r) ||
      Object.keys(environment).some((k) => !Number.isFinite(r[k]) || Math.abs(r[k]) > 10000) ||
      r.air < 0 ||
      Object.entries({
        fluid: [0, 10000],
        surface: [-1000, 1000],
        bathK: [1, 5000],
        film: [0, 1e5],
        bathCapacity: [0, 1e8],
        bathPower: [0, 1000000],
      }).some(
        ([k, [lo, hi]]) => r[k] !== undefined && (!Number.isFinite(r[k]) || r[k] < lo || r[k] > hi),
      ) ||
      (r.bathCapacity > 0 && (r.bathCapacity < 0.01 || !Number.isFinite(r.bathK))) ||
      (r.bathPower > 0 && !r.bathCapacity) ||
      (r.fluid > 0 && (r.gx !== 0 || r.gy !== 0 || r.gravity < 0)) ||
      w.bodies.some((o) =>
        Object.entries({ tempK: [1, 5000], heatCapacity: [1, 1e5], bathHeat: [-1e18, 1e18] }).some(
          ([k, [lo, hi]]) =>
            o[k] !== undefined && (!isBall(o) || !Number.isFinite(o[k]) || o[k] < lo || o[k] > hi),
        ),
      )
    )
      return false;
    return w.bodies.every(
      (o) =>
        (o.k !== 'ball' && !body.rigid(o)) ||
        (Object.keys(sphere).every(
          (k) =>
            (o.k === 'box' && k === 'radius') || (Number.isFinite(o[k]) && Math.abs(o[k]) < 1e12),
        ) &&
          o.massKg >= 0.001 &&
          o.massKg <= 1e6 &&
          (o.k === 'box' || (o.radius >= (o.k === 'ball' ? 0.005 : 0.01) && o.radius <= 100)) &&
          o.rest >= 0 &&
          o.rest <= 1 &&
          o.mu >= 0 &&
          o.mu <= 2 &&
          o.cd >= 0 &&
          o.cd <= 5 &&
          ['fx', 'fy', 'fz'].every((k) => Math.abs(o[k]) <= 1e5) &&
          Math.abs(norm(V(o.mx, o.my, o.mz)) - 1) < 1e-5),
    );
  }
  // Solve quadratic drag relative to the moving medium exactly over each split kick.
  function kick(r, o, t, measure) {
    if (fixed(o)) return;
    const g = gravity(r),
      push = applied(o);
    const f = immersion(r, o),
      lift = buoyancy(r, o);
    const a = offset(g, offset(push, lift), 1 / o.massKg);
    if (f) measure.reaction(o, 'buoyancy', lift, t);
    measure.reaction(o, 'weight', g, t * o.massKg);
    measure.reaction(o, 'applied', push, t);
    let v = offset(speed(o), a, t / 2);
    if ((r.air || f) && o.cd) {
      const flow = medium(r, f),
        u = diff(v, flow);
      const next = offset(flow, u, 1 / (1 + (t * dragFactor(r, o, u, f) * norm(u)) / o.massKg));
      measure.reaction(o, 'drag', diff(next, v), o.massKg);
      v = next;
    }
    put(o, offset(v, a, t / 2));
  }
  function drift(o, t) {
    if (fixed(o)) return;
    Object.assign(o, offset(o, speed(o), t));
    const w = spin(o),
      angle = norm(w) * t;
    if (!angle) return;
    const n = unit(w),
      marker = V(o.mx, o.my, o.mz);
    const next = unit(
      offset(
        offset(times(marker, Math.cos(angle)), cross(n, marker), Math.sin(angle)),
        n,
        inner(marker, n) * (1 - Math.cos(angle)),
      ),
    );
    o.mx = next.x;
    o.my = next.y;
    o.mz = next.z;
  }
  const inverse = (o) => (isBall(o) && !fixed(o) ? 1 / o.massKg : 0);
  function impulse(o, arm, j) {
    if (!inverse(o)) return;
    put(o, offset(speed(o), j, 1 / o.massKg));
    rotate(o, offset(spin(o), cross(arm, j), 1 / inertia(o)));
  }
  // Normal points from the wall or sphere b towards sphere a.
  function resolve(a, b, n, gap, threshold, measure, at) {
    const ia = inverse(a),
      ib = inverse(b),
      sum = ia + ib;
    if (!sum) return 0;
    if (gap < 0) {
      if (ia) Object.assign(a, offset(a, n, (-gap * ia) / sum));
      if (ib) Object.assign(b, offset(b, n, (gap * ib) / sum));
    }
    const ra = times(n, -a.radius),
      rb = times(n, b.radius || 0);
    const va = offset(speed(a), cross(spin(a), ra));
    const vb = ib ? offset(speed(b), cross(spin(b), rb)) : zero();
    const v = diff(va, vb),
      vn = inner(v, n);
    if (b.solid === 'stick' && vn <= 0) {
      const stopped = times(speed(a), -a.massKg);
      const state = {
        wall: {
          mass: a.massKg,
          before: speed(a),
          spinBefore: spin(a),
          rotationBefore: body.rotational(a),
        },
      };
      a.pin = true;
      put(a, zero());
      rotate(a, zero());
      measure.contact(a, b, n, stopped, -vn, true, at, null, null, state);
      return -vn;
    }
    if (vn >= -1e-10) return 0;
    const law = body.contactLaw(a, b);
    const e = -vn > threshold ? law.rest : 0;
    const j = (-(1 + e) * vn) / sum;
    const tangent = offset(v, n, -vn);
    // I = 2mr²/5. Each free sphere adds 1/m + r²/I to the inverse tangential mass.
    const friction = Math.min(norm(tangent) / (3.5 * sum), law.mu * j);
    const total = offset(times(n, j), unit(tangent), -friction);
    const before = isBall(b) && -vn > threshold ? [speed(a), speed(b)] : null;
    const approachState = before
      ? { spin: [spin(a), spin(b)], rotation: body.rotational(a) + body.rotational(b) }
      : !isBall(b) && -vn > threshold
        ? {
            wall: {
              mass: a.massKg,
              before: speed(a),
              spinBefore: spin(a),
              rotationBefore: body.rotational(a),
            },
          }
        : null;
    impulse(a, ra, total);
    if (ib) impulse(b, rb, times(total, -1));
    measure.contact(a, b, n, total, -vn, -vn > threshold, at, before, null, approachState);
    return -vn;
  }
  // Find first contact along each straight drift, including crossings between samples.
  function travel(balls, walls, t, start, measure, restSpeed, supported) {
    let left = t;
    function advance(duration) {
      if (duration <= 0) return;
      for (const o of balls) {
        measure.segment(o, speed(o), duration, start + (t - left));
        drift(o, duration);
      }
      measure.flush();
      left -= duration;
    }
    for (let pass = 0; pass < 32 && left > 1e-12; pass++) {
      let hit = null,
        elapsed = left;
      for (let i = 0; i < balls.length; i++) {
        const a = balls[i],
          v = speed(a);
        if (!fixed(a))
          for (const { o: b, n: normal, shape } of walls) {
            if (b.solid === 'pass') continue;
            if (shape) {
              const contact = structure.sweep(shape, a, v, elapsed);
              if (contact) {
                hit = { a, b, n: contact.n, gap: contact.gap };
                elapsed = contact.time;
              }
              continue;
            }
            const d = inner(diff(a, b), normal),
              n = d < 0 ? times(normal, -1) : normal;
            const gap = Math.abs(d) - a.radius,
              vn = inner(v, n);
            if (vn >= -1e-10 && gap >= -1e-9) continue;
            const time = gap <= 0 ? 0 : -gap / vn;
            if (time <= elapsed) {
              hit = { a, b, n, gap: Math.min(0, gap) };
              elapsed = time;
            }
          }
        for (let j = 0; j < i; j++) {
          const b = balls[j];
          if (fixed(a) && fixed(b)) continue;
          const d = diff(a, b),
            u = diff(v, speed(b)),
            radius = a.radius + b.radius;
          const c = inner(d, d) - radius * radius,
            approach = inner(d, u);
          let time = 0;
          if (c >= -1e-10) {
            if (approach >= -1e-10) continue;
            const disc = approach ** 2 - inner(u, u) * c;
            if (disc <= 0) continue;
            time = Math.max(0, c / (-approach + Math.sqrt(disc)));
          }
          if (time <= elapsed) {
            const r = offset(d, u, time),
              length = norm(r);
            hit = {
              a,
              b,
              n: length ? times(r, 1 / length) : V(1, 0, 0),
              gap: Math.min(0, length - radius),
            };
            elapsed = time;
          }
        }
      }
      advance(elapsed);
      if (!hit) return true;
      const { a, b, n, gap } = hit;
      const threshold =
        t - left <= 1e-10 && supported?.get(a)?.has(b) ? Infinity : restSpeed(a, b, n);
      resolve(a, b, n, gap, threshold, measure, start + (t - left));
    }
    // Bound the cost of over-constrained contact clusters.
    const complete = left <= 1e-12;
    advance(left);
    return complete;
  }
  function separation(o, { o: b, n, shape }) {
    if (shape) return structure.closest(shape, o);
    const d = inner(diff(o, b), n);
    return { gap: Math.abs(d) - o.radius, n: d < 0 ? times(n, -1) : n };
  }
  function step(w, walls, metric, quality = false) {
    const reduced = quality === true,
      subdivide = quality === 'half';
    delete w.solverLimited;
    delete w.solverSteps;
    const piston = pneumatics.solver(w, dt, metric);
    if (w.bodies.some(body.rigid))
      return rigid.step(
        w,
        dt,
        { instruments, coupling, structure, airKick: kick, piston, reduced, subdivide },
        metric,
      );
    delete w.rigidContacts;
    const balls = w.bodies.filter(isBall);
    if (!balls.length) return;
    const r = w.macro,
      links = coupling.pairs(w);
    const rods = structure.pairs(w);
    // Large mass ratios slow convergence when the load presses a light
    // roller against a support. Bound the work for pathological assemblies.
    const passes = rods.reduce(
      (n, { a, b }) => {
        if (fixed(a) || fixed(b)) return n;
        const ratio = Math.max(a.massKg / b.massKg, b.massKg / a.massKg);
        return Math.max(n, Math.min(80, Math.ceil(5 * Math.sqrt(ratio))));
      },
      rods.length ? 12 : 1,
    );
    const boards = w.bodies.filter((o) => o.k === 'board');
    if (boards.length) walls = walls.concat(boards.map((o) => ({ o, shape: structure.box(o) })));
    const requested =
      (subdivide ? 2 : 1) *
      Math.max(
        coupling.subdivisions(links, dt, rods.length ? 24 : reduced ? 9 : substeps),
        piston?.need || 0,
      );
    const count = piston || subdivide ? Math.min(400, requested) : requested;
    if (requested > count) w.solverLimited = true;
    if (links.length || rods.length || piston || subdivide) w.solverSteps = count;
    const h = dt / count;
    // Only normal acceleration contributes to resting contact. A sideways force
    // must not prevent restitution against the floor.
    const accelerations = new Map(balls.map((o) => [o, read(r, o, w).acceleration]));
    const restSpeed = (a, b, n) =>
      1.5 * h * Math.abs(inner(diff(accelerations.get(a), accelerations.get(b) || zero()), n));
    const measure = instruments.begin(w, balls, dt, metric);
    const supported = rods.length ? new Map() : null;
    for (let substep = 0; substep < count; substep++) {
      // A heavy payload can press a resting roller down faster than g*h.
      // Do not count the repeated support impulses as fresh impacts. Only
      // suppress restitution at t=0 for contacts at rest before the kick.
      if (supported) {
        supported.clear();
        for (const o of balls)
          for (const wall of walls) {
            if (fixed(o) || wall.o.solid !== 'bounce') continue;
            const c = separation(o, wall);
            if (Math.abs(c.gap) > 1e-9 || Math.abs(inner(speed(o), c.n)) > 1e-8) continue;
            if (!supported.has(o)) supported.set(o, new Set());
            supported.get(o).add(wall.o);
          }
      }
      for (const o of balls) kick(r, o, h / 2, measure);
      coupling.kick(links, h / 2, false, measure);
      if (rods.length) for (let i = 0; i < 6; i++) structure.project(rods, measure, false);
      if (piston) {
        piston.before(h, measure);
        piston.constrain(measure);
      }
      if (!travel(balls, walls, h, substep * h, measure, restSpeed, supported))
        w.solverLimited = true;
      coupling.kick(links, h / 2, true, measure);
      for (const o of balls) kick(r, o, h / 2, measure);
      if (piston) piston.after(h, measure);
      // Alternate support and rod impulses so a load can be carried by several balls.
      for (let pass = 0; pass < passes; pass++) {
        if (rods.length) structure.project(rods, measure, true);
        for (const o of balls) {
          if (fixed(o)) continue;
          for (const wall of walls) {
            const b = wall.o;
            if (b.solid !== 'bounce') continue;
            const c = separation(o, wall);
            if (c.gap < 1e-9)
              resolve(
                o,
                b,
                c.n,
                c.gap,
                pass || supported?.get(o)?.has(b) ? Infinity : restSpeed(o, b, c.n),
                measure,
                (substep + 1) * h,
              );
          }
        }
      }
      if (piston) piston.constrain(measure);
    }
    measure.finish();
    if (rods.length && structure.inspect(w).error > 0.001) {
      w.solverLimited = true;
      metric(w, 'limit', '定长杆误差超过 1 mm，请检查固定点、物体重叠或过大的外力。');
      return;
    }
    if (w.solverLimited)
      metric(
        w,
        'limit',
        piston
          ? '活塞或接触超出子步预算，读数可能失准。'
          : '子步达到 32 次接触上限，本帧读数可能失准，请检查重叠物体或降低速度。',
      );
  }
  return {
    dt,
    substeps,
    bath,
    immersion,
    buoyancy,
    exchangeHeat,
    heatInventory,
    environment,
    sphere,
    pneumatics,
    coupling,
    structure,
    body,
    geometry,
    isBody: body.body,
    isBall,
    valid,
    validReading,
    enable,
    read,
    inertia,
    step,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = MacroPhysics;
