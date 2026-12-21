// The same pure functions run in a browser and in the Node.js tests.
const WorldPhysics = (() => {
  'use strict';
  const { PI, sin, cos, hypot } = Math;
  const FPS = 200,
    duration = 3;
  const model = (k, x, y, z = 1.6, a = 0) => ({ k, x, y, z, a, locked: false });
  const newPlane = (x, y, z, rx = 0, ry = 0, a = 0) => ({
    ...model('plane', x, y, z, a),
    rx,
    ry,
    solid: 'bounce',
    rest: 0.74,
    mu: 0.12,
    light: 'mirror',
    separate: 'block',
  });
  const newBall = (x = -2, y = 0, z = 3.25) => ({
    ...model('ball', x, y, z),
    radius: 0.25,
    vx: 1.05,
    vy: 0,
    vz: 0,
  });

  const V = (x, y, z) => ({ x, y, z }),
    xyz = (o) => V(o.x, o.y, o.z),
    diff = (a, b) => V(a.x - b.x, a.y - b.y, a.z - b.z),
    offset = (a, b, t = 1) => V(a.x + b.x * t, a.y + b.y * t, a.z + b.z * t);
  const inner = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z,
    norm = (v) => hypot(v.x, v.y, v.z),
    times = (a, t) => V(a.x * t, a.y * t, a.z * t),
    cross = (a, b) => V(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x),
    unit = (v) => times(v, 1 / (norm(v) || 1));
  const dirs = { x: V(1, 0, 0), y: V(0, 1, 0), z: V(0, 0, 1) };
  function basis(o) {
    const x = (o.rx * PI) / 180,
      y = (o.ry * PI) / 180,
      z = (o.a * PI) / 180;
    const i = V(cos(z) * cos(y), sin(z) * cos(y), -sin(y)),
      j = V(
        cos(z) * sin(y) * sin(x) - sin(z) * cos(x),
        sin(z) * sin(y) * sin(x) + cos(z) * cos(x),
        cos(y) * sin(x),
      );
    return { i, j, n: unit(cross(i, j)) };
  }
  function signed(o, p) {
    return inner(basis(o).n, diff(p, o));
  }

  function axes(o) {
    const a = (o.a * PI) / 180;
    return { x: cos(a), y: sin(a) };
  }

  // Resolve the earliest plane contact in each substep. The sign of the initial
  // distance selects the side of each infinite, two-sided contact surface.
  function simulate(b, planes) {
    const points = [],
      contacts = [];
    if (!b) return { points, contacts };
    let pos = xyz(b),
      vel = V(b.vx, b.vy, b.vz),
      stuck = false,
      escaped = false,
      atRest = false;
    const walls = planes
      .filter((o) => o.solid !== 'pass')
      .map((o) => {
        const n = basis(o).n;
        return { o, n: inner(n, diff(pos, o)) >= 0 ? n : times(n, -1), touch: false };
      });
    const r = b.radius,
      dt = 1 / FPS;
    const inside = walls.find((w) => inner(w.n, diff(pos, w.o)) < r - 1e-6);
    points.push({ p: pos, v: vel, num: 0 });
    if (inside) return { points, contacts, inside: inside.o };
    for (let t = 1; t <= FPS * duration; t++) {
      vel = offset(vel, dirs.z, -9.81 * dt);
      let left = dt;
      for (let step = 0; step < 6 && left > 1e-9; step++) {
        let best = null,
          when = left;
        for (const w of walls) {
          const gap = inner(w.n, diff(pos, w.o)) - r,
            vn = inner(vel, w.n);
          if (gap > 0.0005) w.touch = false;
          if (vn >= -1e-8) continue;
          const h = Math.max(0, -gap / vn);
          if (h <= when) {
            best = w;
            when = h;
          }
        }
        pos = offset(pos, vel, when);
        left -= when;
        if (!best) break;
        const { o, n } = best,
          normal = inner(vel, n);
        pos = offset(pos, n, r - inner(n, diff(pos, o)));
        if (!best.touch) {
          contacts.push({ t, p: pos, surface: offset(pos, n, -r), o });
          best.touch = true;
        }
        if (o.solid === 'stick') {
          vel = V(0, 0, 0);
          stuck = true;
          break;
        }
        // Ignore micro-bounces at rest. Friction acts on tangential velocity only.
        const e = -normal > 0.15 ? o.rest : 0;
        const vt = offset(vel, n, -normal),
          speed = norm(vt);
        vel = offset(
          times(vt, Math.max(0, 1 - (o.mu * (1 + e) * -normal) / (speed || 1))),
          n,
          -e * normal,
        );
      }
      points.push({ p: pos, v: vel, num: contacts.length });
      if (stuck) break;
      if (Math.abs(pos.x) > 7 || Math.abs(pos.y) > 5.5 || pos.z < -3.8 || pos.z > 8.5) {
        escaped = true;
        break;
      }
      if (t > 4 && norm(vel) < 0.00008 && norm(points[t - 1].v) < 0.00008) {
        atRest = true;
        break;
      }
    }
    return { points, contacts, stuck, escaped, atRest };
  }

  // Geometric optics only. Ignore self-intersections and cap repeated reflections.
  function traceRay(src, objects) {
    let p = xyz(src),
      v = { ...axes(src), z: 0 },
      hit = null,
      total = 0,
      refl = 0;
    const segments = [];
    for (let bounce = 0; bounce <= 10; bounce++) {
      let t = Infinity,
        normal = null;
      hit = null;
      for (const [key, limit] of [
        ['x', 5.3],
        ['y', 3.8],
        ['z', 5.4],
      ]) {
        if (Math.abs(v[key]) > 1e-7) t = Math.min(t, (limit * Math.sign(v[key]) - p[key]) / v[key]);
      }
      for (const o of objects) {
        if (
          !['gate', 'screen', 'plane'].includes(o.k) ||
          (o.k === 'plane' && o.light === 'transmit')
        )
          continue;
        const n = o.k === 'plane' ? basis(o).n : { ...axes(o), z: 0 },
          den = inner(v, n);
        if (Math.abs(den) < 1e-7) continue;
        const d = inner(diff(o, p), n) / den;
        if (d < 0.00001 || d > t) continue;
        if (o.k !== 'plane') {
          const a = diff(offset(p, v, d), o),
            dy = a.y * n.x - a.x * n.y;
          if (
            Math.abs(dy) > 1.25 ||
            Math.abs(a.z) > 1.06 ||
            (o.k === 'gate' && hypot(dy, a.z) <= 0.36)
          )
            continue;
        }
        t = d;
        hit = o;
        normal = n;
      }
      const end = offset(p, v, t);
      segments.push({ p, end, hit });
      total += t;
      if (hit?.k !== 'plane' || hit.light !== 'mirror' || bounce === 10) break;
      v = offset(v, normal, -2 * inner(normal, v));
      p = end;
      refl++;
    }
    return { src, t: total, hit, segments, refl };
  }

  return Object.freeze({
    FPS,
    model,
    newPlane,
    newBall,
    V,
    xyz,
    diff,
    offset,
    inner,
    norm,
    times,
    cross,
    unit,
    dirs,
    basis,
    signed,
    axes,
    simulate,
    traceRay,
  });
})();
if (typeof module !== 'undefined' && module.exports) module.exports = WorldPhysics;
