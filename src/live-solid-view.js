'use strict';
// The same basis and dimensions as the contact solver. Markers on tyres follow
// the integrated spin. Neither distance travelled nor wall time drives rotation.
function createSolidView({ proj, seg, line, polygon, ring, dot, text, ctx, pick, eye }) {
  const D = LiveDynamics,
    B = D.macro.body;
  const { V, diff, offset, times, unit, inner, norm, basis } = WorldPhysics;
  const circle = 2 * Math.PI;
  const lamp = unit(V(-0.2, -0.52, 1));
  const material = (o, fallback) => B.materials[o.material]?.color || fallback;
  function tone(c, k) {
    const rgb = [1, 3, 5].map((i) =>
      Math.min(255, Math.round(k * parseInt(c.slice(i, i + 2), 16))),
    );
    return 'rgb(' + rgb.join(',') + ')';
  }
  function tools(o) {
    const q = basis(o),
      p = proj(o);
    const pos = (x, y, z) => offset(o, B.world(q, V(x, y, z)));
    const pt = (...r) => proj(pos(...r));
    const sees = (direction, point) => inner(direction, diff(eye(), point)) > 0;
    function face(pts, c, edge, alpha = 1, width = 0.8) {
      polygon(pts, c, alpha, edge, width);
      pick({ o, p, r: 3, corners: pts });
    }
    return { q, p, pos, pt, sees, face };
  }
  function box(o, sel, vehicle) {
    const { q, p, pt, sees, face } = tools(o);
    const d = B.dimensions(o),
      color = material(o, vehicle ? '#25a999' : '#e9ac57');
    const axes = [q.i, q.j, q.n];
    const rim = sel ? '#cefff4' : tone(color, 1.28);
    let size = 0;
    for (const [k, axis] of axes.entries())
      for (const sign of [1, -1]) {
        const normal = times(axis, sign);
        if (!sees(normal, offset(o, normal, d[k]))) continue;
        const paint = (a, b) => {
          const v = [0, 0, 0];
          v[k] = d[k] * sign;
          v[(k + 1) % 3] = d[(k + 1) % 3] * a;
          v[(k + 2) % 3] = d[(k + 2) % 3] * b;
          return pt(...v);
        };
        const rect = (a, b, c, h) => [paint(a, c), paint(b, c), paint(b, h), paint(a, h)];
        const points = rect(-1, 1, -1, 1);
        size = Math.max(size, ...points.map((v) => Math.hypot(v.x - p.x, v.y - p.y)));
        face(points, tone(color, 0.58 + 0.54 * inner(lamp, normal)), rim, 1, sel ? 1.45 : 0.9);
        if (!vehicle || k !== 2) {
          line([paint(-0.8, -0.82), paint(0.8, -0.82), paint(0.8, 0.82)], '#112d42', 1, 0.34);
          for (const a of [-0.8, 0.8])
            for (const b of [-0.82, 0.82])
              dot(paint(a, b), Math.max(0.8, Math.min(2, p.f * 0.018)), '#192c3c', 0.64);
        } else {
          polygon(rect(-0.83, 0.24, -0.82, 0.82), '#113c4e', 1, '#9aecdd');
          for (let i = 0; i < 6; i++)
            line(
              [paint(-0.71 + i * 0.155, -0.57), paint(-0.71 + i * 0.155, 0.57)],
              '#75d4ca',
              1.35,
            );
          line([paint(0.48, -0.6), paint(0.76, 0), paint(0.48, 0.6)], '#eaffd8', 2.4);
        }
      }
    return Math.max(10, Math.min(size, p.f * B.extent(o)));
  }
  function wheel(o, sel) {
    const { q, p, pos, pt, sees, face } = tools(o);
    const r = o.radius,
      h = o.width / 2,
      N = 32;
    const point = (a, y, k = 1) => pt(k * r * Math.cos(a), y, k * r * Math.sin(a));
    const rim = (y, k = 1) => Array.from({ length: N }, (_, i) => point((circle * i) / N, y, k));
    const edge = sel ? '#abf9e6' : '#94afc5',
      c = material(o, '#54657f');
    for (let i = 0; i < N; i++) {
      const a = (circle * i) / N,
        b = (circle * (i + 1)) / N,
        m = (a + b) / 2;
      const normal = offset(times(q.i, Math.cos(m)), q.n, Math.sin(m));
      if (!sees(normal, pos(r * Math.cos(m), 0, r * Math.sin(m)))) continue;
      const pts = [point(a, -h), point(a, h), point(b, h), point(b, -h)];
      const color = tone(c, (i % 2 === 0 ? 0.72 : 0.84) + 0.34 * inner(lamp, normal));
      face(pts, color, color, 1, 0.55);
      if (!(i % 2)) line([point(m, -h), point(m, h)], '#071625', 1, 0.7);
      line([pts[0], pts[3]], edge, sel ? 1.5 : 0.7);
      line([pts[1], pts[2]], edge, sel ? 1.5 : 0.7);
    }
    for (const sign of [-1, 1]) {
      const y = sign * h;
      if (!sees(times(q.j, sign), pos(0, y, 0))) continue;
      face(rim(y), tone(c, 0.64 + 0.2 * inner(lamp, times(q.j, sign))), edge, 1, sel ? 1.8 : 0.9);
      polygon(rim(y, 0.7), '#102233', 1, '#779ab9', 1);
      for (let i = 0; i < 6; i++) {
        const m = (i * circle) / 6;
        const pts = [
          point(m - 0.26, y, 0.22),
          point(m - 0.15, y, 0.65),
          point(m + 0.15, y, 0.65),
          point(m + 0.26, y, 0.22),
        ];
        polygon(pts, i ? '#a2b9cb' : '#ffb353', 1);
      }
      polygon(rim(y, 0.3), '#132637', 1, '#b0d9f3', 1);
      polygon(rim(y, 0.15), '#ffbf64', 1);
      line([point(0, y, 0.69), point(0, y, 0.98)], '#ffd07b', 2.75);
    }
    return Math.max(8, r * p.f);
  }
  function axes(w, sel) {
    for (const h of B.hinges(w)) {
      const r = B.jointRead(h),
        active = sel === h.a || sel === h.b;
      const begin = offset(r.pivot, r.axis, inner(diff(h.a, r.pivot), r.axis));
      const stroke = active ? '#ffcf8a' : '#80adc7';
      seg(begin, r.pivot, '#102132', 7);
      seg(begin, r.pivot, stroke, 4);
      seg(begin, r.pivot, '#ffefd3', 1.25);
      if (active && h.b.k !== 'wheel')
        seg(offset(r.pivot, r.axis, -0.22), offset(r.pivot, r.axis, 0.22), stroke, 1.8);
    }
  }
  function chamber(o, s, sel) {
    const { pos, p, pt, face } = tools(o);
    const N = 24,
      dead = Math.min(1.2, s.base / (s.area * 0.1));
    const seat = Math.min(dead, s.arm - s.stroke - 0.36);
    const back = seat - dead,
      head = seat + s.x,
      end = seat + s.stroke;
    const r = Math.min(0.42, 0.16 + 0.039 * Math.sqrt(s.area));
    const loop = (x, radius = r) =>
      Array.from({ length: N }, (_, k) =>
        pt(x, radius * Math.cos((k * circle) / N), radius * Math.sin((k * circle) / N)),
      );
    const rect = (x, y, k) => {
      const l = loop(x, k),
        h = loop(y, k),
        walls = l.map((v, i) => [v, l[(i + 1) % N], h[(i + 1) % N], h[i]]);
      return walls.sort((a, b) => b[0].d - a[0].d);
    };
    const c = sel ? '#c3fff3' : '#69d5ed',
      pressure = o.committedPressure ?? D.gas(o).pressure,
      delta = pressure - s.outside;
    const gas = delta >= 0 ? '#49e5b6' : '#67beff';
    // Side windows and barrel are schematic. Length of the free stroke is SI.
    for (const wall of rect(back, end, r)) face(wall, '#225572', null, 0.17);
    if (o.feed)
      for (const wall of rect(back, head, r * 0.93))
        polygon(wall, gas, 0.11 + Math.min(0.32, pressure / 550));
    const width = Math.max(2, Math.min(24, p.f * 0.082));
    seg(pos(head, 0, 0), pos(s.arm + s.x, 0, 0), '#13293a', width + 2);
    seg(pos(head, 0, 0), pos(s.arm + s.x, 0, 0), '#afc8df', width);
    seg(pos(head, 0, 0), pos(s.arm + s.x, 0, 0), '#e0efff', width * 0.25);
    for (const k of [1, -1]) {
      line([pt(back, 0, r * k), pt(end, 0, r * k)], c, 1.3);
      line([pt(back, r * k, 0), pt(end, r * k, 0)], '#9bc8e8', 0.8, 0.63);
    }
    for (let i = 0; i <= 10; i++) {
      const x = seat + (s.stroke * i) / 10;
      line([pt(x, 0, r), pt(x, 0, r + (i % 5 ? 0.036 : 0.077))], c, 1);
    }
    face(loop(back), '#153c51', c, 0.92, 1.4);
    for (const wall of rect(head - 0.035, head + 0.035, r * 0.94)) polygon(wall, '#bf843e', 1);
    face(loop(head + 0.035, r * 0.94), '#fdb362', '#ffe4b5', 0.93);
    face(loop(end), '#537686', c, 0.13);
    // Spectral gas pressure travels with its collision-aware label in the viewport.
    if (o.feed && !o.spectralGas) {
      const a = pt(0.5 * (head + back), 0, -r);
      text(pressure.toFixed(1) + ' kPa', { x: a.x, y: a.y + 18 }, gas, 12, 'center', true);
    }
    return Math.max(12, Math.min(46, p.f * r));
  }
  function meter(o, w, sel) {
    const p = proj(o),
      source = D.byId(w, o.subject);
    const [name, unit] = D.meter.channels[o.channel];
    const active = o.lastCrossing != null && w.frame * D.macro.dt - o.lastCrossing < 0.4;
    const c = active ? '#ffc17a' : sel ? '#e2fff6' : '#83dfd9';
    const state = source
      ? o.samples && D.meter.read(w, o) != null
        ? +o.reading.toPrecision(4) + ' ' + unit
        : '等待采样'
      : '未连接';
    if (source) seg(source, o, c, sel ? 1.4 : 0.9, sel ? 0.95 : 0.48, [4, 4]);
    const width = Math.max(94, 14 + Math.max(state.length * 7, name.length * 12 + 29));
    // Move only the screen-space readout. Keep the 3-D object and probe at
    // their edited coordinates, including during camera rotation.
    if (source && D.macro.isBody(source)) {
      const q = proj(source),
        size = Math.max(16, (source.radius || 0.25) * q.f + 8);
      const right = ctx.canvas.clientWidth;
      if (Math.abs(q.x - p.x) < width / 2 + size && Math.abs(q.y - p.y) < 21 + size) {
        const anchor = { ...p };
        const dx = size + width / 2 + 9;
        const side =
          q.x + dx + width / 2 > right || (q.x > p.x && q.x - dx - width / 2 > 0) ? -1 : 1;
        p.x = q.x + side * dx;
        line([anchor, p], c, 1, 0.65, [3, 3]);
        dot(anchor, 2.5, c);
      }
    }
    const h = 42,
      x = p.x - width / 2,
      y = p.y - h / 2;
    ctx.save();
    ctx.fillStyle = '#0a2030';
    ctx.fillRect(x, y, width, h);
    ctx.lineWidth = sel ? 2 : 1;
    ctx.strokeStyle = c;
    ctx.strokeRect(x, y, width, h);
    ctx.fillStyle = active ? '#ffb663' : '#194559';
    ctx.fillRect(x + 1, y + 1, 3, h - 2);
    text(o.id + ' · ' + name, { x: p.x + 1, y: p.y - 9 }, '#bed6e1', 10);
    text(state, { x: p.x + 1, y: p.y + 8 }, c, 12, 'center', true);
    ctx.restore();
    pick({ o, p, r: 14, box: { x, y, w: width, h } });
    return 22;
  }
  return { box, wheel, axes, chamber, meter, material };
}
