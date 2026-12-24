'use strict';
// Geometric contact manifolds for SI rigid scenes. Normal points from b into a.
// Distances in m. The finite cylinder is aligned with the local Y direction.
const MacroContact = (() => {
  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./physics.js') : WorldPhysics;
  const B = node ? require('./macro-body.js') : MacroBody;
  const { V, norm, inner, times, unit, offset, diff, cross, basis } = P;
  const eps = 2e-6;
  const clamp = (x, a, b) => Math.min(b, Math.max(x, a));
  const sign = (x) => (x < 0 ? -1 : 1);
  function shape(o, q = basis(o)) {
    const kind = o.k === 'board' ? 'box' : o.k;
    const axes = [q.i, q.j, q.n];
    const half = kind === 'plane' ? null : B.dimensions(o);
    return { o, q, kind, axes, half, radius: o.radius, bound: half ? B.extent(o) : Infinity };
  }
  function extent(s, n) {
    if (s.kind === 'ball') return s.radius;
    if (s.kind === 'wheel')
      return (
        s.half[1] * Math.abs(inner(s.q.j, n)) +
        s.radius * Math.hypot(inner(s.q.i, n), inner(s.q.n, n))
      );
    return (
      Math.abs(inner(s.axes[0], n)) * s.half[0] +
      Math.abs(inner(s.axes[1], n)) * s.half[1] +
      Math.abs(inner(s.axes[2], n)) * s.half[2]
    );
  }
  function corners(s) {
    const x = times(s.q.i, s.half[0]),
      y = times(s.q.j, s.half[1]),
      z = times(s.q.n, s.half[2]);
    const points = [];
    for (const a of [-1, 1])
      for (const b of [-1, 1])
        for (const c of [-1, 1]) points.push(offset(offset(offset(s.o, x, a), y, b), z, c));
    return points;
  }
  // Candidates on the support feature. On a horizontal axle both rim
  // endpoints participate. A standing disc distributes support over its face.
  function support(s, d, tol = eps) {
    if (s.kind === 'ball') return [offset(s.o, d, s.radius)];
    if (s.kind === 'wheel') {
      const axial = inner(d, s.q.j),
        radial = offset(d, s.q.j, -axial);
      const r = norm(radial),
        tips = [];
      const signs = 2 * Math.abs(axial) * s.half[1] <= tol ? [-1, 1] : [sign(axial)];
      for (const a of signs) {
        const center = offset(s.o, s.q.j, a * s.half[1]);
        if (r * s.radius > tol / 2) tips.push(offset(center, radial, s.radius / r));
        else
          for (const axis of [s.q.i, s.q.n])
            for (const u of [-1, 1]) tips.push(offset(center, axis, s.radius * u));
      }
      return tips;
    }
    const points = [P.xyz(s.o)];
    for (let j = 0; j < 3; j++) {
      const dn = inner(s.axes[j], d),
        len = points.length;
      for (let i = 0; i < len; i++) {
        const prev = points[i];
        points[i] = offset(prev, s.axes[j], s.half[j] * sign(dn));
        if (Math.abs(dn) * s.half[j] * 2 <= tol)
          points.push(offset(prev, s.axes[j], -s.half[j] * sign(dn)));
      }
    }
    return points;
  }
  function plane(a, b) {
    const d = inner(diff(a.o, b.o), b.q.n);
    const n = times(b.q.n, sign(d));
    const gap = Math.abs(d) - extent(a, n);
    if (gap > eps) return [];
    const points = support(a, times(n, -1), Math.max(eps * 8, -gap + eps));
    const out = [];
    for (const v of points) {
      const g = inner(diff(v, b.o), n);
      if (g <= eps) out.push({ n, gap: g, p: offset(v, n, -g / 2) });
    }
    return out;
  }
  function sphere(a, b) {
    const d = diff(a.o, b.o);
    let n, gap;
    if (b.kind === 'ball') {
      const len = norm(d);
      n = len > 1e-12 ? times(d, 1 / len) : V(1, 0, 0);
      gap = len - a.radius - b.radius;
    } else if (b.kind === 'wheel') {
      const y = inner(d, b.q.j),
        q = offset(d, b.q.j, -y),
        r = norm(q);
      const u = r > 1e-12 ? times(q, 1 / r) : b.q.i;
      const dy = Math.abs(y) - b.half[1],
        dr = r - b.radius;
      if (dy > 0 && dr > 0) {
        n = unit(offset(times(b.q.j, dy * sign(y)), u, dr));
        gap = Math.hypot(dy, dr) - a.radius;
      } else {
        gap = Math.max(dy, dr) - a.radius;
        n = dy > dr ? times(b.q.j, sign(y)) : u;
      }
    } else {
      let nearest = -Infinity,
        out = V(0, 0, 0);
      for (let j = 0; j < 3; j++) {
        const x = inner(d, b.axes[j]),
          g = Math.abs(x) - b.half[j];
        if (g > 0) out = offset(out, b.axes[j], sign(x) * g);
        if (g > nearest) {
          nearest = g;
          n = times(b.axes[j], sign(x));
        }
      }
      if (nearest > 0) {
        n = unit(out);
        nearest = norm(out);
      }
      gap = nearest - a.radius;
    }
    return gap <= eps ? [{ n, gap, p: offset(a.o, n, -a.radius - gap / 2) }] : [];
  }
  function clip(points, axis, limit) {
    if (!points.length) return points;
    const out = [];
    let p = points.at(-1),
      d = inner(p, axis) - limit;
    for (const q of points) {
      const g = inner(q, axis) - limit;
      if (d <= 0 !== g <= 0) out.push(offset(p, diff(q, p), d / (d - g)));
      if (g <= 0) out.push(q);
      d = g;
      p = q;
    }
    return out;
  }
  function centroid(points) {
    let c = V(0, 0, 0);
    for (const p of points) c = offset(c, p);
    return times(c, 1 / points.length);
  }
  function face(a, b, n, depth) {
    if (b.kind !== 'box') return [];
    const j = b.axes.findIndex((axis) => Math.abs(inner(axis, n)) > 1 - 1e-8);
    if (j < 0) return [];
    const direction = times(n, -1);
    let tips;
    if (a.kind === 'box') {
      let k = 0;
      for (let i = 1; i < 3; i++)
        if (Math.abs(inner(a.axes[i], n)) > Math.abs(inner(a.axes[k], n))) k = i;
      const c = offset(a.o, a.axes[k], sign(inner(a.axes[k], direction)) * a.half[k]);
      const u = (k + 1) % 3,
        v = (k + 2) % 3;
      tips = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([x, y]) => offset(offset(c, a.axes[u], a.half[u] * x), a.axes[v], a.half[v] * y));
    } else tips = support(a, direction, Math.max(eps * 8, -depth + eps));
    for (let i = 0; i < 3; i++) {
      if (i === j) continue;
      for (const s of [-1, 1]) {
        const axis = times(b.axes[i], s);
        tips = clip(tips, axis, inner(axis, b.o) + b.half[i]);
      }
    }
    const out = [];
    for (const v of tips) {
      const gap = inner(diff(v, b.o), n) - b.half[j];
      const p = offset(v, n, -gap / 2);
      if (gap > eps || out.some((c) => norm(diff(c.p, p)) < 1e-8)) continue;
      out.push({ n, gap, p });
    }
    return out;
  }
  // Segment-segment closest pair for rim/end and edge-edge contacts.
  function edges(a, b) {
    if (a.length !== 2 || b.length !== 2) return times(offset(centroid(a), centroid(b)), 0.5);
    const d = diff(a[1], a[0]),
      e = diff(b[1], b[0]),
      r = diff(a[0], b[0]);
    const x = inner(d, d),
      y = inner(e, e),
      h = inner(d, e),
      f = inner(r, d),
      g = inner(r, e);
    let u = x * y - h * h > 1e-14 ? clamp((h * g - y * f) / (x * y - h * h), 0, 1) : 0.5;
    const v = y ? clamp((g + h * u) / y, 0, 1) : 0;
    if (x) u = clamp((h * v - f) / x, 0, 1);
    return times(offset(offset(a[0], d, u), offset(b[0], e, v)), 0.5);
  }
  const reversed = (hits) => hits.map(({ n, gap, p }) => ({ n: times(n, -1), gap, p }));
  function convex(a, b) {
    const center = diff(a.o, b.o);
    let gap = -Infinity,
      n;
    function consider(axis) {
      const length = norm(axis);
      if (length < 1e-9) return true;
      const u = times(axis, 1 / length);
      const signed = inner(center, u);
      const g = Math.abs(signed) - extent(a, u) - extent(b, u);
      if (g > eps) return false;
      if (g > gap + 1e-9) {
        gap = g;
        n = times(u, sign(signed));
      }
      return true;
    }
    const axes = (s) => (s.kind === 'wheel' ? [s.q.j] : s.axes);
    for (const axis of [...axes(a), ...axes(b)]) if (!consider(axis)) return [];
    for (const i of axes(a)) for (const j of axes(b)) if (!consider(cross(i, j))) return [];
    // Additional radial directions for finite cylinders, including the nearest
    // point of a box edge in the plane perpendicular to the wheel's axis.
    for (const [s, t] of [
      [a, b],
      [b, a],
    ])
      if (s.kind === 'wheel') {
        const axle = s.q.j;
        const radial = (v) => offset(v, axle, -inner(v, axle));
        if (!consider(radial(center))) return [];
        if (t.kind === 'wheel') {
          for (const sign of [-1, 1]) {
            const rim = offset(t.o, t.q.j, t.half[1] * sign);
            const u = radial(diff(rim, s.o));
            if (!consider(u)) return [];
          }
        } else {
          const vertices = corners(t).map((v) => diff(v, s.o));
          for (let k = 0; k < 8; k++) {
            const v = radial(vertices[k]);
            if (!consider(v)) return [];
            for (const bit of [1, 2, 4])
              if (!(k & bit)) {
                const e = diff(radial(vertices[k + bit]), v);
                const t2 = inner(e, e);
                if (t2 > 1e-14 && !consider(offset(v, e, clamp(-inner(v, e) / t2, 0, 1))))
                  return [];
              }
          }
        }
      }
    const patch = face(a, b, n, gap);
    if (patch.length) return patch;
    const reverse = face(b, a, times(n, -1), gap);
    if (reverse.length) return reversed(reverse);
    const p = edges(support(a, times(n, -1)), support(b, n));
    return [{ n, gap, p }];
  }
  function contacts(a, b) {
    if (b.kind === 'plane') return plane(a, b);
    if (a.kind === 'plane') return reversed(plane(b, a));
    const delta = diff(a.o, b.o);
    if (inner(delta, delta) > (a.bound + b.bound + eps) ** 2) return [];
    if (a.kind === 'ball') return sphere(a, b);
    if (b.kind === 'ball') return reversed(sphere(b, a));
    return convex(a, b);
  }
  return { shape, contacts, extent, support, corners };
})();
if (typeof module === 'object' && module.exports) module.exports = MacroContact;
