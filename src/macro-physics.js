'use strict';
// SI rigid spheres. One scene tick advances 50 ms here and 0.1 fs in the microscopic model.
// The clocks share geometry and events, never mass, energy or impulses.
const MacroPhysics = (() => {
  const P = typeof module === 'object' && module.exports ? require('./physics.js') : WorldPhysics;
  const instruments = typeof module === 'object' && module.exports
    ? require('./macro-instruments.js') : MacroInstruments;
  const coupling = typeof module === 'object' && module.exports
    ? require('./macro-coupling.js') : MacroCoupling;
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
  const dragFactor = (r, o) => 0.5 * r.air * o.cd * Math.PI * o.radius ** 2;
  function read(r, o, world) {
    const v = speed(o),
      m = o.massKg,
      g = gravity(r),
      u = diff(v, wind(r));
    const drag = times(u, -dragFactor(r, o) * norm(u)),
      weight = times(g, m);
    const spring = world?.springs?.length ? coupling.force(world, o) : zero();
    const force = offset(offset(offset(weight, applied(o)), drag), spring);
    const kinetic = (m * inner(v, v)) / 2,
      rotational = (inertia(o) * norm(spin(o)) ** 2) / 2,
      potential = -m * inner(o, g);
    return {
      speed: norm(v),
      weight,
      drag,
      spring,
      force,
      acceleration: fixed(o) ? zero() : times(force, 1 / m),
      momentum: times(v, m),
      density: m / ((4 * Math.PI * o.radius ** 3) / 3),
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
    const pulse = (v) => vector(v) && Number.isSafeInteger(v.id) && v.id > 0 &&
      Number.isFinite(v.seconds) && v.seconds >= 0 && v.seconds <= frame * dt + 1e-8;
    if (o.impacts !== undefined &&
        (o.k !== 'plane' || !Number.isSafeInteger(o.impacts) || o.impacts < 0)) return false;
    if (o.lastGate !== undefined && (!isBall(o) || !pulse(o.lastGate))) return false;
    if (o.latest !== undefined) {
      const p = o.latest;
      if (!['probe', 'timer'].includes(o.k) || !pulse(p) ||
          !Number.isFinite(p.speed) || p.speed < 0 || p.target !== o.id) return false;
      if (o.k === 'timer' && !['positive','negative'].includes(p.direction)) return false;
      if (p.interval !== undefined && (!Number.isSafeInteger(p.fromGate) ||
          ![p.interval, p.distance, p.displacementRate].every((v) => Number.isFinite(v) && v >= 0) ||
          p.interval === 0)) return false;
    }
    const s = o.stepReading;
    return s === undefined || (isBall(o) && s && s.frame === frame &&
      [s.normalImpulse, s.tangentImpulse, s.meanNormal, s.meanTangent, s.actualAcceleration].every(vector));
  }
  function valid(w) {
    if (!coupling.valid(w)) return false;
    if (w.solverSteps !== undefined &&
        (!Number.isSafeInteger(w.solverSteps) || w.solverSteps < substeps)) return false;
    const r = w.macro;
    if (r === undefined) return !w.bodies.some(isBall);
    if (
      !r ||
      typeof r !== 'object' ||
      Array.isArray(r) ||
      Object.keys(environment).some((k) => !Number.isFinite(r[k]) || Math.abs(r[k]) > 10000) ||
      r.air < 0
    )
      return false;
    return w.bodies.every(
      (o) =>
        o.k !== 'ball' ||
        (Object.keys(sphere).every((k) => Number.isFinite(o[k]) && Math.abs(o[k]) < 1e12) &&
          o.massKg >= 0.001 &&
          o.massKg <= 1e6 &&
          o.radius >= 0.01 &&
          o.radius <= 100 &&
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
  function kick(r, o, t) {
    if (fixed(o)) return;
    const a = offset(gravity(r), applied(o), 1 / o.massKg);
    let v = offset(speed(o), a, t / 2);
    if (r.air && o.cd) {
      const flow = wind(r),
        u = diff(v, flow);
      v = offset(flow, u, 1 / (1 + (t * dragFactor(r, o) * norm(u)) / o.massKg));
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
      a.pin = true;
      put(a, zero());
      rotate(a, zero());
      measure.contact(a, b, n, stopped, -vn, true, at);
      return -vn;
    }
    if (vn >= -1e-10) return 0;
    const e = -vn > threshold ? Math.min(a.rest, b.rest) : 0;
    const j = (-(1 + e) * vn) / sum;
    const tangent = offset(v, n, -vn);
    // I = 2mr²/5. Each free sphere adds 1/m + r²/I to the inverse tangential mass.
    const friction = Math.min(norm(tangent) / (3.5 * sum), Math.sqrt(a.mu * b.mu) * j);
    const total = offset(times(n, j), unit(tangent), -friction);
    const before = isBall(b) && -vn > threshold ? [speed(a), speed(b)] : null;
    impulse(a, ra, total);
    if (ib) impulse(b, rb, times(total, -1));
    measure.contact(a, b, n, total, -vn, -vn > threshold, at, before);
    return -vn;
  }
  // Find first contact along each straight drift, including crossings between samples.
  function travel(balls, walls, t, start, measure, restSpeed) {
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
          for (const { o: b, n: normal } of walls) {
            if (b.solid === 'pass') continue;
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
      const threshold = restSpeed(a, b, n);
      resolve(a, b, n, gap, threshold, measure, start + (t - left));
    }
    // Bound the cost of over-constrained contact clusters.
    const complete = left <= 1e-12;
    advance(left);
    return complete;
  }
  function step(w, walls, metric) {
    delete w.solverLimited;
    delete w.solverSteps;
    const balls = w.bodies.filter(isBall);
    if (!balls.length) return;
    const r = w.macro, links = coupling.pairs(w);
    const count = coupling.subdivisions(links, dt, substeps);
    if (links.length) w.solverSteps = count;
    const h = dt / count;
    // Only normal acceleration contributes to resting contact. A sideways force
    // must not prevent restitution against the floor.
    const accelerations = new Map(balls.map((o) => [o, read(r, o, w).acceleration]));
    const restSpeed = (a, b, n) =>
      1.5 * h * Math.abs(inner(diff(accelerations.get(a), accelerations.get(b) || zero()), n));
    const measure = instruments.begin(w, balls, dt, metric);
    for (let substep = 0; substep < count; substep++) {
      for (const o of balls) kick(r, o, h / 2);
      coupling.kick(links, h / 2, false);
      if (!travel(balls, walls, h, substep * h, measure, restSpeed)) w.solverLimited = true;
      coupling.kick(links, h / 2, true);
      for (const o of balls) {
        kick(r, o, h / 2);
        if (fixed(o)) continue;
        // Finish the support impulse at rest, including static rolling friction.
        for (const { o: b, n } of walls) {
          if (b.solid !== 'bounce') continue;
          const d = inner(diff(o, b), n);
          if (Math.abs(d) - o.radius < 1e-9)
            resolve(o, b, d < 0 ? times(n, -1) : n, 0, restSpeed(o, b, n), measure, (substep + 1) * h);
        }
      }
    }
    measure.finish();
    if (w.solverLimited)
      metric(w, 'limit', '子步达到 32 次接触上限，本帧读数可能失准，请检查重叠物体或降低速度。');
  }
  return { dt, substeps, environment, sphere, coupling, isBall, valid, validReading, enable, read, inertia, step };
})();
if (typeof module === 'object' && module.exports) module.exports = MacroPhysics;
