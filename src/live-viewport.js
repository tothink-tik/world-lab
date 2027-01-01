'use strict';
function createSpaceCanvas(canvas, api) {
  const D = LiveDynamics,
    P = WorldPhysics;
  const { V, diff, inner, offset, times, norm, unit, basis } = P;
  const ctx = canvas.getContext('2d', { alpha: false }),
    tau = 2 * Math.PI;
  const colors = {
    p: '#ff8057',
    neutron: '#c9def0',
    ion: '#e2a1ff',
    e: '#54cdff',
    h: '#76eadd',
    o: '#ff846e',
    c: '#c4cfdf',
    n: '#86a9ff',
    m: '#6af8c4',
    plane: '#9faafe',
    board: '#6ae1da',
    beam: '#ffba60',
    gate: '#ffbd67',
    probe: '#e39cff',
    timer: '#52e4dc',
    screen: '#6ab1ee',
    ball: '#f7bb59',
    box: '#f1b876',
    wheel: '#94d3ef',
    meter: '#82dfda',
    roller: '#74ccff',
    cell: '#73d8e9',
  };
  const axes = [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)],
    axisColors = ['#ff746a', '#71db91', '#69b2ff'];
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const init = () => ({ yaw: 0.34, pitch: 0.38, zoom: 1, center: V(0, 0, 1.28) });
  let cam = init(),
    W = 0,
    H = 0,
    S,
    forward,
    right,
    up,
    items = [],
    gizmos = [],
    down = null,
    oldDraw,
    omitted = new Set();
  const setCamera = (c) => {
    cam = c || init();
  };
  function view() {
    W = canvas.clientWidth;
    H = canvas.clientHeight;
    const px = Math.min(devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(W * px) || canvas.height !== Math.round(H * px)) {
      canvas.width = Math.round(W * px);
      canvas.height = Math.round(H * px);
    }
    ctx.setTransform(px, 0, 0, px, 0, 0);
    S = Math.min(W / 10.7, H / 6.9) * cam.zoom;
    const a = cam.yaw,
      b = cam.pitch;
    right = V(Math.cos(a), Math.sin(a), 0);
    forward = V(-Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), -Math.sin(b));
    up = P.cross(right, forward);
  }
  function proj(o) {
    const d = diff(o, cam.center),
      depth = inner(d, forward);
    const f = (S * 20) / Math.max(3, 20 + depth);
    return { x: W / 2 + inner(d, right) * f, y: H * 0.52 - inner(d, up) * f, d: depth, f };
  }
  function world(x, y, point) {
    const eye = offset(cam.center, forward, -20);
    const direction = offset(
      offset(times(forward, 20), right, (x - W / 2) / S),
      up,
      (H * 0.52 - y) / S,
    );
    const normal = Math.abs(forward.z) > 0.14 ? axes[2] : forward;
    if (Math.abs(inner(direction, normal)) < 0.1) return point;
    return offset(eye, direction, inner(diff(point, eye), normal) / inner(direction, normal));
  }
  function path(points) {
    ctx.beginPath();
    for (const [i, q] of points.entries())
      if (i === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
  }
  function line(list, c, l = 1, a = 1, dash = []) {
    if (list.length < 2) return;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.setLineDash(dash);
    ctx.lineWidth = l;
    ctx.strokeStyle = c;
    ctx.globalAlpha = a;
    path(list);
    ctx.stroke();
    ctx.restore();
  }
  const seg = (a, b, ...args) => line([proj(a), proj(b)], ...args);
  function dot(p, r, c, alpha = 1) {
    ctx.save();
    ctx.fillStyle = c;
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, tau);
    ctx.fill();
    ctx.restore();
  }
  function ring(p, r, c, alpha = 1, width = 1, dash = []) {
    ctx.save();
    ctx.strokeStyle = c;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, tau);
    ctx.stroke();
    ctx.restore();
  }
  function halo(p, r, color, alpha = 0.4) {
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    g.addColorStop(0, color);
    g.addColorStop(0.4, color + '60');
    g.addColorStop(1, color + '00');
    dot(p, r, g, alpha);
  }
  function polygon(points, c, alpha, border, width = 1) {
    ctx.save();
    path(points);
    ctx.closePath();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = c;
    ctx.fill();
    if (border) {
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = border;
      ctx.lineWidth = width;
      ctx.stroke();
    }
    ctx.restore();
  }
  function text(s, p, color, size = 11, align = 'center', bold = false) {
    ctx.save();
    ctx.font = `${bold ? 600 : 400} ${size}px 'Segoe UI', 'Microsoft YaHei UI',sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(s, p.x, p.y);
    ctx.restore();
  }
  const solids = createSolidView({
    proj,
    seg,
    line,
    polygon,
    ring,
    dot,
    text,
    ctx,
    pick: (it) => items.push(it),
    eye: () => offset(cam.center, forward, -20),
  });
  function sphere(p, r, k, tint) {
    const c = tint || colors[k],
      dark = tint
        ? '#22598d'
        : {
            p: '#9e3627',
            neutron: '#465970',
            ion: '#873bbe',
            e: '#0a5ca9',
            h: '#147c82',
            o: '#a93732',
            c: '#546883',
            n: '#385aaf',
            m: '#0c875e',
            ball: '#925527',
          }[k];
    halo(p, r * 2.3, c, 0.29);
    const g = ctx.createRadialGradient(p.x - r * 0.34, p.y - r * 0.5, r * 0.04, p.x, p.y, r * 1.05);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.17, c);
    g.addColorStop(0.45, c);
    g.addColorStop(0.86, dark);
    g.addColorStop(0.96, c);
    g.addColorStop(1, dark);
    dot(p, r, g);
    ring(p, r, '#ffffff', 0.24);
  }
  function floor(t) {
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#101821');
    bg.addColorStop(1, '#151f2b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    halo({ x: W * 0.51, y: H * 0.5 }, Math.min(W * 0.79, H * 0.96), '#2b5066', 0.29);
    if (!t.grid) return;
    const N = 13,
      cx = Math.round(cam.center.x),
      cy = Math.round(cam.center.y);
    for (let j = -N * 2; j <= N * 2; j++) {
      const v = j / 2,
        alpha = j % 2 === 0 ? 0.38 : 0.15;
      const x = cx + v,
        y = cy + v;
      seg(
        V(x, cy - N, 0),
        V(x, cy + N, 0),
        x === 0 ? '#5cd789' : '#43607a',
        1,
        x === 0 ? 0.53 : alpha,
      );
      seg(
        V(cx - N, y, 0),
        V(cx + N, y, 0),
        y === 0 ? '#ed776d' : '#43607a',
        1,
        y === 0 ? 0.53 : alpha,
      );
    }
    for (let i = -6; i <= 6; i++)
      for (let j = -6; j <= 6; j++) dot(proj(V(cx + i, cy + j, 0)), 1, '#84afc9', 0.46);
    const p = proj(V(0, 0, 0));
    ring(p, 6, '#d6e9ed', 0.65);
    dot(p, 1.5, '#efffff');
  }
  function bathSurface(w, labels) {
    const r = w.macro;
    if (!r?.fluid) return;
    const z = r.surface ?? 0,
      c = V(cam.center.x, cam.center.y, z),
      n = V(0, 0, 1);
    const forwardFlat = P.cross(n, right);
    const span = Math.max(0.15, Math.min(60, (W * 0.62) / S)),
      depth = span * 0.55;
    const point = (i, j) => offset(offset(c, right, i * span), forwardFlat, j * depth);
    const rim = [point(-1, -1), point(1, -1), point(1, 1), point(-1, 1)].map(proj);
    polygon(rim, '#378ebc', 0.18);
    for (let i = -5; i <= 5; i++) {
      seg(point(i / 5, -1), point(i / 5, 1), '#65deed', 1, 0.23);
      seg(point(-1, i / 5), point(1, i / 5), '#65deed', 1, 0.3);
    }
    seg(point(-1, 0), point(1, 0), '#5acdec', 1.25, 0.68, [4, 5]);
    for (const o of w.bodies.filter(D.macro.isBall)) {
      const sq = o.radius ** 2 - (o.z - z) ** 2;
      if (sq <= 0) continue;
      const ringPoints = [];
      for (let j = 0; j <= 48; j++) {
        const t = (tau * j) / 48;
        ringPoints.push(
          proj(V(o.x + Math.sqrt(sq) * Math.cos(t), o.y + Math.sqrt(sq) * Math.sin(t), z)),
        );
      }
      line(ringPoints, '#94f9fa', 1.5, 0.93);
    }
    if (labels)
      text(
        '液面 ' +
          Number(z.toPrecision(5)) +
          ' m   ·   ' +
          Number(r.fluid.toPrecision(5)) +
          ' kg/m³',
        { x: 13, y: 17 },
        '#a2e9ff',
        11,
        'left',
        true,
      );
  }
  function actuators(w, labels) {
    if (w.pulse) {
      const { drive: d, target } = w.pulse,
        anchor = D.byId(w, target);
      if (anchor) {
        const u = V(0, 0, 0);
        u[d.axis] = 1;
        const direction = Math.sign(d.value * (w.macro ? 1 : D.charge(anchor)));
        const side = d.axis === 'z' ? V(0, 1, 0) : V(0, 0, 1),
          c = w.macro ? '#ffc073' : '#85e6ff';
        if (direction)
          velocityArrow(
            anchor,
            times(u, direction * 0.74 * D.pulse.weight(d, w.frame - w.pulse.at)),
            20,
            c,
          );
        if (!w.macro) {
          for (const sign of [-1, 1]) {
            const a = offset(anchor, u, sign * 0.62);
            line([proj(offset(a, side, -0.38)), proj(offset(a, side, 0.38))], c, 3, 0.6);
          }
        }
      }
    }
    const load = D.matter.pull(w);
    if (load && !D.blocked(w, load.a, load.b)) {
      const n = unit(diff(load.b, load.a)),
        tangent = unit(P.cross(n, Math.abs(n.z) < 0.9 ? V(0, 0, 1) : V(0, 1, 0)));
      const c = load.tension < 0 ? '#ffba72' : '#85d2ff';
      const center = offset(load.a, n, load.r / 2);
      const height = Math.min(0.28, load.r * 0.22);
      const path = [
        load.a,
        offset(load.a, tangent, height),
        offset(load.b, tangent, height),
        load.b,
      ].map(proj);
      line(path, c, 1.4, 0.7, [4, 3]);
      for (const [o, s] of [
        [load.a, 1],
        [load.b, -1],
      ]) {
        const anchor = proj(offset(o, tangent, height));
        dot(anchor, 3, c, 0.92);
        velocityArrow(
          o,
          times(
            n,
            Math.sign(load.tension) * s * Math.min(0.55, Math.log1p(Math.abs(load.tension)) * 0.14),
          ),
          14,
          c,
        );
      }
      if (labels) {
        const p = proj(offset(center, tangent, height));
        text(
          (w.pull.force ? '恒力夹具  ' : '拉伸器  ') +
            Number(Math.abs(load.tension).toPrecision(4)) +
            ' eV/Å',
          { x: p.x, y: p.y - 30 },
          c,
          11,
          'center',
          true,
        );
      }
    }
    const r = w.macro;
    if (!r?.bathCapacity) return;
    if (labels) {
      text(
        '热浴  ' + r.bathK.toFixed(2) + ' K    ' + Number((r.bathPower || 0).toPrecision(5)) + ' W',
        { x: 13, y: r.fluid ? 36 : 18 },
        '#ffcc8a',
        11,
        'left',
        true,
      );
    }
    for (const ball of w.bodies.filter((o) => D.macro.isBall(o) && o.tempK != null)) {
      const p = proj(ball),
        gap = r.bathK - ball.tempK,
        color = gap > 0 ? '#f6a354' : '#79dbff';
      const radius = Math.max(12, p.f * ball.radius) + 7;
      const area =
        4 *
        Math.PI *
        ball.radius ** 2 *
        (r.fluid ? Math.max(0, Math.min(1, (1 + (r.surface - ball.z) / ball.radius) / 2)) : 1);
      const watts = area * r.film * gap;
      if (Math.abs(watts) > 1e-5) {
        const len = Math.min(29, Math.log1p(Math.abs(watts)) * 3);
        for (let j = 0; j < 10; j++) {
          const u = (tau * (j + 0.5)) / 10;
          const point = (d, t = 0) => ({
            x: p.x + d * Math.cos(u) - t * Math.sin(u),
            y: p.y + d * Math.sin(u) + t * Math.cos(u),
          });
          const start = radius + (gap > 0 ? len : 0),
            end = radius + (gap < 0 ? len : 0);
          line([point(start), point(end)], color, 1.7, 0.8);
          const base = end + Math.sign(gap) * Math.min(5, len / 2);
          line([point(base, -2.4), point(end), point(base, 2.4)], color, 1.4, 0.85);
        }
      }
      if (labels)
        text(
          ball.tempK.toFixed(2) +
            ' K  ' +
            (watts > 0 ? '+' : '') +
            Number(watts.toPrecision(4)) +
            ' W',
          { x: p.x, y: p.y + radius + 40 },
          color,
          11,
          'center',
          true,
        );
    }
  }
  function fieldDirections(w, labels) {
    if (!labels || w.macro || (!w.rules.polarize && !D.matter.magnetic.some((k) => w.rules[k])))
      return;
    const r = w.rules;
    let row = 0;
    for (const [name, v, tint, u] of [
      ['B', V(r.magX || 0, r.magY || 0, r.magZ || 0), '#9ab9ff', 'T'],
      ['E', V(r.field, r.fieldY || 0, r.fieldZ || 0), '#ffd485', 'V/Å'],
    ]) {
      if (!norm(v)) continue;
      const n = unit(v);
      text(
        name + '  ' + Number(norm(v).toPrecision(5)) + ' ' + u,
        { x: 13, y: 17 + row++ * 17 },
        tint,
        11,
        'left',
        true,
      );
      const dir = P.cross(n, Math.abs(n.z) < 0.8 ? V(0, 0, 1) : V(0, 1, 0));
      const side = unit(dir),
        up = P.cross(n, side),
        gap = Math.min(4, Math.max(0.1, 58 / S));
      const arrow = times(n, 0.16 * gap);
      for (let j = -2; j <= 2; j++)
        for (let k = -1; k <= 1; k++) {
          if (!j && !k) continue;
          const mid = offset(offset(cam.center, side, j * gap * 1.6), up, k * gap * 1.6);
          const head = proj(offset(mid, arrow)),
            tail = proj(offset(mid, arrow, -1));
          const len = Math.hypot(head.x - tail.x, head.y - tail.y);
          if (len < 3) continue;
          const end = offset2(head, tail, 4),
            dx = (head.y - end.y) * 0.58,
            dy = (end.x - head.x) * 0.58;
          line([tail, head], tint, 1, 0.39);
          line(
            [{ x: end.x + dx, y: end.y + dy }, head, { x: end.x - dx, y: end.y - dy }],
            tint,
            1.25,
            0.62,
          );
        }
    }
  }
  function board(o, sel) {
    const {
      axes: [i, j, n],
      half: [l, h, d],
    } = D.macro.structure.box(o);
    const pt = (x, y, z) => proj(offset(offset(offset(o, i, x), j, y), n, z));
    const color = o.solid === 'stick' ? '#dcadff' : solids.material(o, colors.board);
    const ghost = o.solid === 'pass';
    const face = (z) => [pt(-l, -h, z), pt(l, -h, z), pt(l, h, z), pt(-l, h, z)];
    const top = face(d),
      bottom = face(-d);
    const sides = [0, 1, 2, 3].map((k) => {
      const next = (k + 1) % 4;
      return [top[k], top[next], bottom[next], bottom[k]];
    });
    const depth = (corners) => corners.reduce((s, p) => s + p.d, 0);
    const surface = depth(top) < depth(bottom) ? top : bottom;
    const z = surface === top ? d : -d;
    const faces = [...sides, top, bottom].sort((a, b) => depth(b) - depth(a));
    for (const corners of faces) {
      const paint =
        corners === surface ? '#266073' : sides.includes(corners) ? '#174154' : '#102a3c';
      polygon(corners, paint, ghost ? 0.08 : 0.93, sel ? '#c8fff4' : color, sel ? 1.6 : 0.85);
      items.push({ o, p: proj(o), r: 5, corners });
    }
    for (const s of [-1, 1]) {
      const y = s * h * 0.85;
      line([pt(-l, y, z), pt(l, y, z)], '#93ebfa', 1.35, 0.75);
      line([pt(s * l, -h, z), pt(s * l, h, z)], '#ffbe66', 3.2);
    }
    line([pt(-l, 0, z), pt(l, 0, z)], '#a6eaee', 1.1, 0.65, [6, 6]);
    for (let k = 1; k * 0.25 < 2 * l; k++) {
      const x = -l + k * 0.25;
      line([pt(x, -h, z), pt(x, -h * (k % 4 ? 0.9 : 0.74), z)], '#e0fcff', 1.2, 0.8);
    }
  }
  function rods(w, selected) {
    for (const { a, b } of D.macro.structure.pairs(w)) {
      const active = a === selected || b === selected;
      const width = Math.max(2, Math.min(9, proj(a).f * 0.047));
      seg(a, b, '#0a1c2d', width + 2);
      seg(a, b, active ? '#54cfc3' : '#678798', width);
      seg(a, b, active ? '#e3ffed' : '#cde2e9', width * 0.36);
    }
  }
  function plane(o, sel) {
    const b = basis(o),
      screen = o.k === 'screen' || o.k === 'gate',
      a = screen ? 1 : 2.3,
      h = screen ? 0.86 : 2.8;
    const pt = (x, y) => proj(offset(offset(o, b.i, x), b.j, y));
    const corners = [pt(-a, -h), pt(a, -h), pt(a, h), pt(-a, h)];
    const free = o.solid === 'pass' && o.separate === 'allow';
    const color = screen ? colors.screen : free ? '#6de8bf' : colors.plane;
    if (!sel && o.solid === 'bounce' && o.separate === 'allow') {
      polygon(corners, color, 0.035);
      line([...corners, corners[0]], color, 1.15, 0.47);
      line([pt(0, -h), pt(0, h)], color, 1.1, 0.45, [5, 5]);
      for (const q of corners) dot(q, 2, color);
      ring(proj(o), 4, color, 0.8);
      items.push({ o, p: proj(o), r: 12, corners, edgesOnly: true });
      return;
    }
    if (o.k === 'gate') {
      const points = Array.from({ length: 65 }, (_, i) =>
        pt(o.aperture * Math.cos((i * tau) / 64), o.aperture * Math.sin((i * tau) / 64)),
      );
      ctx.save();
      path(corners);
      ctx.closePath();
      ctx.moveTo(points[0].x, points[0].y);
      for (const p of points) ctx.lineTo(p.x, p.y);
      ctx.fillStyle = '#bf95674d';
      ctx.fill('evenodd');
      ctx.restore();
      line([...corners, corners[0]], colors.gate, sel ? 2 : 1);
      line(points, colors.gate, 2);
      items.push({ o, p: proj(o), r: 17, corners });
      return;
    }
    polygon(
      corners,
      color,
      screen ? 0.22 : free ? 0.035 : 0.104,
      sel ? '#e1e8ff' : color,
      sel ? 1.7 : 1,
    );
    for (let i = -4; i <= 4; i++) {
      line([pt(i * 0.2 * a, -h), pt(i * 0.2 * a, h)], color, 1, 0.22);
      line([pt(-a, i * 0.2 * h), pt(a, i * 0.2 * h)], color, 1, 0.22);
    }
    for (const p of corners) {
      dot(p, 3, color);
      dot(p, 1.5, '#19273a');
    }
    const end = proj(offset(o, b.n, 0.76));
    line([proj(o), end], color, 1.5, 0.95, [3, 3]);
    dot(end, 3, color);
    items.push({ o, p: proj(o), r: 16, corners });
  }
  function lightPath(w, s) {
    const beam = D.ray(w, s),
      c = colors.beam;
    for (const { start, end, target } of beam) {
      const a = proj(start),
        b = proj(end);
      line([a, b], c, 10, 0.08);
      line([a, b], c, 4, 0.25);
      line([a, b], '#ffe194', 1.36, 0.95);
      const pulse = Math.max(0, 1 - (w.frame - s.last) / Math.max(1, Math.min(5, s.period / D.DT)));
      if (pulse) line([a, b], '#fffdda', 3 + pulse * 5, pulse * 0.85);
      if (target) {
        halo(b, 20, c, 0.9);
        dot(b, 3, '#fff6ce');
      }
    }
  }
  function chamber(o, w) {
    const b = basis(o),
      piston = -0.99 + 0.64 * o.volume;
    const v = (x, y, z) => proj(offset(offset(offset(o, b.i, x), b.j, y), b.n, z));
    const rect = (x) => [
      v(x, -0.66, -0.76),
      v(x, 0.66, -0.76),
      v(x, 0.66, 0.76),
      v(x, -0.66, 0.76),
    ];
    const a = rect(-1),
      end = rect(1),
      head = rect(piston),
      c = colors.cell;
    polygon(a, c, 0.08, c);
    for (let i = 0; i < 4; i++) line([a[i], end[i]], c, 1.15, 0.64);
    if (o.feed) {
      const gas = D.gas(o);
      const opacity = 0.07 + 0.42 * (1 - Math.exp(-gas.pressure / 60));
      for (let j = 0; j < 4; j++)
        polygon([a[j], a[(j + 1) % 4], head[(j + 1) % 4], head[j]], '#49c4ed', opacity * 0.6);
    }
    polygon(end, c, 0.07, c);
    polygon(head, '#79def7', 0.27, '#b1e7ff', 2);
    line([v(piston, 0, 0), v(1.53, 0, 0)], '#84a5b5', 6);
    if (o.water > 0) {
      const z = -0.75 + o.water * 0.22;
      polygon(
        [v(-1, -0.65, z), v(-1, 0.65, z), v(piston, 0.65, z), v(piston, -0.65, z)],
        '#4f9cfa',
        0.52,
        '#93cbff',
      );
    }
    const g = D.gas(o);
    text(o.feed ? g.pressure.toFixed(2) + ' kPa' : '等待 H₂', v(0, 0, 1.16), c, 13, 'center', true);
  }

  function bondDisplay(o, w, sel) {
    const n = basis(o).i;
    const { force } = D.molecule(o, w.rules.strength);
    const centers = [offset(o, n, -o.bond / 2), offset(o, n, o.bond / 2)];
    const marks = centers.map(proj),
      p = proj(o);
    const color = force >= 0 ? '#5fe3c4' : '#ffac70';
    const width = Math.max(1.2, p.f * 0.046);
    line(marks, color, width * 3, 0.27);
    line(marks, color, width, 0.95);
    if (sel) {
      const digits = o.bond.toFixed(4) + ' Å';
      const y = Math.max(...marks.map((v) => v.y)) + Math.max(22, 0.23 * p.f) + 9;
      const x = p.x;
      ctx.fillStyle = '#0a1623db';
      ctx.beginPath();
      ctx.roundRect(x - 47, y - 11, 94, 22, 5);
      ctx.fill();
      text(digits, { x, y }, color, 12, 'center', true);
    }
    return centers;
  }
  // Show the actual velocities of the two sites, including the tangential part.
  function velocityArrow(pos, vel, r, color = '#b1e6ff', name = '') {
    const start = proj(pos),
      end = proj(offset(pos, vel, 3));
    const px = Math.hypot(end.x - start.x, end.y - start.y);
    if (px < 1.5) return;
    const a = offset2(start, end, r + 3),
      b = offset2(start, end, r + 3 + Math.min(80, px));
    const tail = offset2(b, a, Math.min(6, px * 0.55));
    const x = (tail.y - b.y) * 0.57,
      y = (b.x - tail.x) * 0.57;
    line([a, b], color, 1.8, 0.95);
    polygon([b, { x: tail.x + x, y: tail.y + y }, { x: tail.x - x, y: tail.y - y }], color, 0.95);
    if (name) {
      const at = offset2(b, a, -15);
      halo(at, 25, '#061521', 0.9);
      text(name, at, color, 12, 'center', true);
    }
  }
  function forceDiagram(w, o, r) {
    const tape = oldDraw[0];
    const live = tape.now;
    const measured = LiveBalance.forces(
      live,
      D.byId(live, o.id),
      tape.edits.has(live.frame) && live.frame > 0,
    );
    if (!measured) return;
    const loads = measured.rows
      .filter((row) => row.value > 1e-9)
      .map((row) => [row.vector, row.label, row.color]);
    if (!loads.length) return;
    const largest = Math.max(...loads.map(([v]) => norm(v)));
    const scale = Math.min(22, H / 24) / (proj(o).f * largest);
    for (const [v, name, c] of loads)
      velocityArrow(
        o,
        times(v, scale),
        r + 5,
        c,
        (H < 300 && norm(v) < 0.2 * largest) || name === '弹力' ? '' : name,
      );
  }
  function spring(pair) {
    const { a, b } = pair;
    const { length, load } = D.macro.coupling.read(pair);
    const G = D.macro.geometry;
    const extent = (o) => G.extent(G.shape(o), unit(diff(a, b)));
    const ra = extent(a),
      rb = extent(b);
    const span = length - ra - rb;
    if (span < 0.002) return;
    const n = unit(diff(b, a)),
      u = unit(P.cross(n, Math.abs(n.z) < 0.97 ? axes[2] : axes[1]));
    const v = P.cross(n, u),
      size = Math.min(span / 6, ra * 0.45, rb * 0.45, 0.16);
    const c = load >= 0 ? '#73dbc9' : '#f3a77d';
    const coil = Array.from({ length: 161 }, (_, k) => {
      const t = k / 160,
        angle = 10 * tau * t;
      const rad = size * Math.min(1, t * 15, (1 - t) * 15);
      const p = offset(a, n, ra + t * span);
      return proj(offset(offset(p, u, rad * Math.cos(angle)), v, rad * Math.sin(angle)));
    });
    line(coil, '#08151f', 4, 0.87);
    line(coil, c, 1.7, 0.94);
    if (H > 170) {
      const middle = proj(offset(a, n, length / 2));
      text(
        (load >= 0 ? '拉 ' : '推 ') + Math.abs(load).toFixed(2) + ' N',
        { x: middle.x, y: middle.y + middle.f * size + 17 },
        c,
        12,
        'center',
        true,
      );
    }
  }
  function microBody(o, w, sel) {
    const pairs = D.scale.components(o);
    const p = proj(o);
    let reach = 0;
    if (pairs.length === 2) bondDisplay(o, w, sel);
    for (const [index, { center, p: proton, e: electron }] of pairs.entries()) {
      const q = proj(center),
        a = proj(proton),
        b = proj(electron);
      const pr = Math.max(7, a.f * 0.154),
        er = Math.max(5.5, b.f * 0.091);
      halo(q, q.f * 0.68, colors.h, 0.19);
      line([a, b], '#abdecf', 1.1, 0.68, [3, 3]);
      halo(a, pr * 3.7, colors.p, 0.25);
      halo(b, er * 4, colors.e, 0.35);
      sphere(a, pr, 'p');
      text('+', a, '#fff', Math.max(11, pr * 1.3), 'center', true);
      // Keep both signs legible even when their projections coincide.
      if (Math.hypot(a.x - b.x, a.y - b.y) < pr + er) {
        ring(b, er + 2, colors.e, 0.95, 1.6);
        const label = { x: a.x - pr - 7, y: a.y - pr - 4 };
        line([a, label], colors.p, 1, 0.8);
        text('+', label, colors.p, 15, 'center', true);
      }
      sphere(b, er, 'e');
      text('−', b, '#fff', Math.max(10, er * 1.6), 'center', true);
      for (const [point, r] of [
        [a, pr],
        [b, er],
      ]) {
        items.push({
          o,
          p: point,
          r: Math.max(12, r + 4),
          part: { index, k: point === a ? 'p' : 'e' },
        });
        reach = Math.max(reach, Math.hypot(point.x - p.x, point.y - p.y) + r);
      }
      if (sel) ring(q, pr + 6, '#b6ffe6', 0.85, 1, [2, 4]);
    }
    items.push({ o, p, r: Math.max(13, p.f * 0.15) });
    return reach;
  }
  function body(o, w, sel, micro, forces) {
    if (micro && D.scale.composite(o)) return microBody(o, w, sel);
    const p = proj(o),
      c = colors[o.k],
      f = p.f;
    let r = Math.max(
      7,
      f *
        ({
          e: 0.118,
          p: 0.205,
          neutron: 0.205,
          ion: 0.32,
          h: 0.215,
          c: 0.305,
          n: 0.29,
          o: 0.28,
          m: 0.19,
          ball: o.radius,
          beam: 0.14,
        }[o.k] || 0.2),
    );
    if (o.k === 'meter') return solids.meter(o, w, sel);
    if (D.macro.body.rigid(o)) {
      const vehicle = o.k === 'box' && w.hinges?.some((s) => s.a === o.id);
      r = o.k === 'wheel' ? solids.wheel(o, sel) : solids.box(o, sel, vehicle);
      if (sel && forces) forceDiagram(w, o, r);
      else if (sel && !o.pin && !o.held) velocityArrow(o, times(D.vel(o), 0.12), r);
      items.push({ o, p, r: Math.min(11, r) });
      return r;
    }
    if (o.k === 'timer') {
      const { i, j, n } = basis(o);
      const point = (a) => proj(offset(offset(o, i, o.rad * Math.cos(a)), j, o.rad * Math.sin(a)));
      const hoop = Array.from({ length: 65 }, (_, k) => point((k * tau) / 64));
      const active = o.latest && w.frame * D.macro.dt - o.latest.seconds < 0.25;
      polygon(hoop, c, active ? 0.26 : 0.055, c, 1);
      line(hoop, c, active ? 3.5 : 1.8, active || sel ? 1 : 0.76);
      line([point(0), point(Math.PI)], c, 1.2, 0.7, [4, 4]);
      for (const k of [0, Math.PI]) {
        const q = point(k);
        dot(q, 5, '#14323a');
        ring(q, 5, c, 1, 2);
        dot(q, 2, active ? 'white' : c);
      }
      if (sel)
        velocityArrow(
          o,
          times(n, (o.direction === 'negative' ? -1 : 1) * 0.24),
          8,
          c,
          o.direction === 'negative' ? '−n' : '+n',
        );
      ring(p, 4, c);
      r = 10;
    } else if (o.k === 'probe') {
      const b = basis(o);
      for (const [u, v] of [
        [b.i, b.j],
        [b.j, b.n],
        [b.n, b.i],
      ]) {
        const points = Array.from({ length: 65 }, (_, i) =>
          proj(
            offset(
              offset(o, u, o.rad * Math.cos((i * tau) / 64)),
              v,
              o.rad * Math.sin((i * tau) / 64),
            ),
          ),
        );
        line(points, c, 1.2, o.inside.length ? 0.95 : 0.65, [4, 3]);
      }
      if (o.inside.length) halo(p, o.rad * f, c, 0.29);
      ring(p, 6, c);
      dot(p, 2, c);
      r = 9;
    } else if (o.k === 'beam') {
      const n = basis(o).i,
        a = proj(offset(o, n, -0.52)),
        b = proj(offset(o, n, 0.17));
      line([a, b], '#030b14', 24);
      line([a, b], '#657a93', 20);
      line([a, b], '#313e51', 16);
      line([p, b], c, 17);
      dot(b, 6, o.on ? '#fffccb' : '#635240');
      r = 17;
    } else if (o.k === 'cell') {
      const piston = D.pneumatics.link(w, o.id);
      if (piston) return solids.chamber(o, piston, sel);
      chamber(o, w);
      r = 32;
    } else if (o.k === 'm') {
      const points = bondDisplay(o, w, sel);
      const dv = D.scale.relativeVelocity(o);
      r = 0;
      for (const i of [0, 1].sort((i, j) => proj(points[j]).d - proj(points[i]).d)) {
        const v = points[i],
          q = proj(v);
        const radius = Math.max(8, q.f * 0.173);
        if (sel && !o.pin) velocityArrow(v, offset(D.vel(o), dv, i === 0 ? -0.5 : 0.5), radius);
        sphere(q, radius, 'm');
        text('H', q, '#0b4335', Math.max(12, radius * 1.15), 'center', true);
        if (sel) ring(q, radius + 4, '#c2ffe9', 0.85, 1);
        items.push({ o, p: q, r: Math.max(14, radius + 4), part: { index: i, k: 'h' } });
        r = Math.max(r, radius + Math.hypot(q.x - p.x, q.y - p.y));
      }
    } else {
      if (D.chemistry.isAtom(o) && sel && !o.pin) velocityArrow(o, D.vel(o), r);
      if (o.k === 'e' || o.k === 'p') halo(p, r * 4, c, 0.28);
      sphere(
        p,
        r,
        o.k,
        solids.material(
          o,
          D.macro.isBody(o) && (o.cartPart === 'roller' || (!o.cartPart && o.id % 2 === 0))
            ? '#74ccff'
            : null,
        ),
      );
      if (D.macro.isBody(o)) {
        if (forces && (sel || w.springs?.some((s) => s.a === o.id || s.b === o.id)))
          forceDiagram(w, o, r);
        else if (!o.pin && !o.held && (sel || o.cartPart !== 'roller'))
          velocityArrow(o, times(D.vel(o), 0.1), r);
        const marker = V(o.mx, o.my, o.mz);
        const visible = inner(marker, forward) < 0 ? marker : times(marker, -1);
        const dot = proj(offset(o, visible, o.radius * 0.94));
        ring(dot, Math.max(1.6, r * 0.15), '#492a08', 0.95, 2);
      }
      if (o.k === 'ion' || o.k === 'neutron') {
        if (sel && !o.pin) velocityArrow(o, D.vel(o), r);
        text(D.matter.label(o), p, '#241f45', Math.max(10, r * 0.83), 'center', true);
      }
      if (D.chemistry.isAtom(o))
        text(
          o.nuclide ? D.chemistry.Nu.symbol(o) : D.symbols[o.k],
          p,
          o.k === 'o' ? '#4d1c1b' : '#102d3f',
          Math.max(10, r * 1.1),
          'center',
          true,
        );
      if (o.k === 'p' || o.k === 'e')
        text(
          o.k === 'p' ? '+' : '−',
          { x: p.x, y: p.y + 0.1 },
          '#fff',
          Math.max(12, r * 1.2),
          'center',
          true,
        );
    }
    items.push({ o, p, r: o.k === 'm' ? 14 : Math.max(16, r + 6) });
    if (sel && o.k !== 'cell' && o.k !== 'm') {
      ring(p, r + 7, '#cbfff1', 0.9, 1.25);
      ring(p, r + 11, '#a1e2db', 0.4, 1, [2, 5]);
    }
    return r;
  }
  let surface = null;
  function orbital(w, field, choice) {
    const system = D.chemistry.valence(w, field, choice.id);
    if (!system || system.skipped) return;
    const delta = choice.difference && !!system.densityChange;
    const level = delta
      ? 'response'
      : choice.level === 'lumo'
        ? system.lumo
        : choice.level === 'homo'
          ? system.homo
          : Number(choice.level);
    if (delta ? !system.densityChange.norm : !system.levels[level]) return;
    const atoms = system.ids.map((id) => D.byId(w, id));
    if (atoms.some((o) => !o || omitted.has(o.id))) return;
    const key = system.ids.join('/') + '|' + level + '|' + choice.fraction;
    const token =
      key +
      '|' +
      atoms.map((a) => [a.x, a.y, a.z].join(',')).join('/') +
      '|' +
      (delta
        ? system.densityChange.matrix.flat().join(',')
        : system.levels[level].energy + '|' + system.levels[level].coeff.join(',')) +
      '|' +
      (system.field?.join(',') ?? '');
    if (surface?.token !== token) {
      const coeff = delta ? [] : system.levels[level].coeff;
      if (
        !delta &&
        key === surface?.key &&
        surface.coeff.length === coeff.length &&
        coeff.reduce((v, x, i) => v + x * surface.coeff[i], 0) < 0
      )
        for (let i = 0; i < coeff.length; i++) coeff[i] *= -1;
      surface = {
        key,
        token,
        coeff,
        faces: LiveOrbitalSurface.build(system, atoms, level, choice.fraction),
      };
    }
    const faces = surface.faces.map((face) => {
      const [a, b, , d] = face.vertices;
      const n = unit(P.cross(diff(b, a), diff(d, a)));
      const points = face.vertices.map(proj);
      const facing = Math.abs(inner(n, forward));
      const light = Math.min(1, 0.18 + 0.57 * facing + 0.23 * Math.abs(inner(n, up)));
      return { points, depth: points.reduce((x, t) => x + t.d, 0), light, sign: face.sign };
    });
    ctx.save();
    ctx.lineJoin = 'round';
    for (const face of faces.sort((a, b) => b.depth - a.depth)) {
      const c = face.sign > 0 ? [54, 226, 184] : [172, 143, 255];
      ctx.fillStyle = ctx.strokeStyle =
        'rgb(' + c.map((x) => Math.min(255, Math.round(x * face.light + 19))).join(',') + ')';
      ctx.beginPath();
      face.points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
      ctx.closePath();
      ctx.globalAlpha = 0.36;
      ctx.fill();
      ctx.globalAlpha = 0.23;
      ctx.lineWidth = 0.85;
      ctx.stroke();
    }
    ctx.restore();
  }
  function drawBonds(w, selected, opt) {
    if (!D.chemistry.active(w) && !opt.labOrbital) return false;
    const field = D.inspectChem(w);
    if (opt.labOrbital) orbital(w, field, opt.labOrbital);
    if (w.chem?.gauge) {
      const g = w.chem.gauge,
        a = D.byId(w, g.a),
        b = D.byId(w, g.b);
      if (a && b && !omitted.has(g.a) && !omitted.has(g.b)) {
        const p = proj(a),
          q = proj(b),
          r = Math.hypot(p.x - q.x, p.y - q.y);
        if (r > 6) {
          const sign = field.gauge.tension >= 0 ? 1 : -1;
          const tone = sign > 0 ? '#ffbf79' : '#87d4ff';
          const span = Math.min(44, 9 + 19 * Math.abs(field.gauge.tension));
          for (const [x, y] of [
            [p, q],
            [q, p],
          ]) {
            const u = (x.x - y.x) / r,
              v = (x.y - y.y) / r;
            const pos = (s, t = 0) => ({ x: x.x + u * s - v * t, y: x.y + v * s + u * t });
            const outer = Math.min(56, Math.max(28, x.f * 0.34));
            const start = outer + (sign < 0 ? span : 0),
              end = start + span * sign;
            line([pos(outer, -14), pos(outer, 14)], tone, 3, 0.95);
            line([pos(start), pos(end)], tone, 2, 0.94);
            line([pos(end - 7 * sign, -4), pos(end), pos(end - 7 * sign, 4)], tone, 2, 0.94);
          }
          if (opt.labels)
            text(
              (field.gauge.stress > 0 ? '+' : '') + field.gauge.stress.toFixed(2) + ' MPa',
              { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 - 36 },
              tone,
              12,
              'center',
              true,
            );
        }
      }
    }
    if (w.chem?.reaction)
      for (const p of field.candidates) {
        if (
          field.links.includes(p) ||
          p.weight < 0.001 ||
          omitted.has(p.a.id) ||
          omitted.has(p.b.id)
        )
          continue;
        line(
          [proj(p.a), proj(p.b)],
          '#ffb965',
          1.1 + 3 * p.effective,
          0.42 + 0.5 * p.weight,
          [3, 4],
        );
      }
    for (const link of field.links) {
      const { a, b, edge, r, r0, order } = link;
      if (omitted.has(a.id) || omitted.has(b.id)) continue;
      const p = proj(a),
        q = proj(b);
      const length = Math.hypot(q.x - p.x, q.y - p.y);
      if (length < 2) continue;
      const dx = (p.y - q.y) / length,
        dy = (q.x - p.x) / length;
      const selectedLink = opt.bondId === link.id;
      const near = selected === a.id || selected === b.id;
      const emphasis = selectedLink || (!opt.bondId && near);
      if (!edge) {
        line([p, q], link.E < 0 ? '#72dacf' : '#fbc275', emphasis ? 2 : 1.35, 0.72, [4, 5]);
      } else {
        const stretch = Math.abs(r / r0 - 1),
          hot = stretch > 0.26;
        const c = hot ? '#ffb967' : emphasis ? '#afffe9' : '#87b8cf';
        const width = Math.min(9, Math.max(3, 0.065 * p.f)) / (order > 1 ? 1.55 : 1);
        const delta = width + 2.5;
        for (let i = 0; i < order; i++) {
          const t = (i - (order - 1) / 2) * delta;
          const pair = [p, q].map((x) => ({ x: x.x + dx * t, y: x.y + dy * t }));
          line(pair, '#0a212e', width + 3, 0.92);
          line(pair, c, width, hot ? 0.96 : 0.84);
          line(
            pair.map((x) => ({ x: x.x + dx * width * 0.22, y: x.y + dy * width * 0.22 })),
            '#ffffff',
            Math.max(1, width * 0.21),
            0.58,
          );
        }
      }
      if (emphasis && opt.labels && length > 80) {
        const flip = dy < 0 ? -1 : 1;
        const t = { x: (p.x + q.x) / 2 + dx * 17 * flip, y: (p.y + q.y) / 2 + dy * 17 * flip };
        text(r.toFixed(3) + ' Å', t, edge ? '#bcf7ed' : '#d0d5e0', 11, 'center', true);
      }
    }
    return field.atoms.some((a) => a.id === selected);
  }
  // A dashed ring is always the real, independently integrated position.
  // Only the thin displacement line may be enlarged. Never modify world
  // coordinates, projection, hit testing or the saved measurement.
  function fieldOverlay(tape, gain, arm) {
    if (!gain) return;
    const trace = LiveElectronic.driveTrace(tape);
    const row = trace && (arm === 'A' && trace.last.partner ? trace.last.partner : trace.last);
    if (!row?.field.some(Boolean)) return;
    for (const m of row.members) {
      const base = V(...m.free),
        p = proj(base),
        real = V(...m.position);
      if (m.distance > 1e-9) {
        const capped = gain * m.distance > 2.2;
        const target = proj(offset(base, diff(real, base), capped ? 2.2 / m.distance : gain));
        line([p, target], '#061925', 3.4, 0.85);
        line([p, target], '#68f1df', 1.6, 0.98, [3, 2]);
        if (capped) text('↑', { x: target.x, y: target.y - 8 }, '#83ffef', 12, 'center', true);
        else dot(target, 2.5, '#7dfbed');
      }
      if (m.distance > 1e-9) ring(p, 6, '#071a26', 0.9, 3.2);
      if (m.distance > 1e-9) ring(p, 6, '#81fff2', 1, 1.7, [4, 2]);
    }
  }
  function twinOverlay(w, tape, opt, used) {
    const single =
      !tape.page.isotopeStudy &&
      w.chem?.drive &&
      !w.chem.drive.target &&
      opt.level !== 'micro' &&
      LiveFieldMotion.Response.flavour(w.chem.drive) !== 'local';
    const control = single
      ? {
          page: tape.page,
          setup: { electronic: {}, arms: [{ model: { ids: w.chem.drive.ids } }] },
          vector: opt.liveVector ?? (w.chem.drive.kinds[0] === 'n' ? 'induced' : 'permanent'),
          compareGain: 0,
        }
      : opt.twinMotion;
    if (
      !control ||
      control.page !== tape.page ||
      (!single && !tape.page.isotopeStudy) ||
      (!control.setup.electronic &&
        tape.page.edits.some((e) => e.state.frame > 0 && e.state.frame <= w.frame))
    )
      return false;
    const electronic = control.setup.electronic;
    const edited =
      electronic && tape.page.edits.some((e) => e.state.frame > 0 && e.state.frame <= w.frame);
    for (const [i, { model, ref }] of control.setup.arms.entries()) {
      const atoms = model.ids.map((id) => D.byId(w, id));
      if (!atoms.every(Boolean) || atoms.some((a) => omitted.has(a.id))) return false;
      const tint = i ? '#ffb978' : '#7fe7cb';
      const arm = i || single ? 'B' : 'A';
      const drive = LiveFieldMotion.forArm(w.chem?.drive, arm);
      const state = drive && opt.level !== 'micro' ? LiveFieldMotion.evaluate(w, drive) : null;
      const centers = atoms.map(proj);
      const x = centers.reduce((s, p) => s + p.x, 0) / atoms.length;
      const top = Math.min(...centers.map((p) => p.y));
      const spacing = Math.min(80, Math.max(35, centers[0].f * 0.55));
      // Leave the selected nitrogen's 84 px translation handle legible
      // even with the bond pointing almost straight into the camera.
      const y =
        single && atoms.length === 2
          ? Math.min(top - spacing, Math.max(72, top - 122))
          : top - spacing;
      const vector =
        state && control.vector && control.vector !== 'off'
          ? { ...state, centre: state.origin, frame: drive.source, axis: true }
          : i === 1 &&
              !w.chem?.drive &&
              electronic &&
              control.vector &&
              control.vector !== 'off' &&
              opt.level !== 'micro'
            ? LiveElectronic.oriented(
                w,
                control.setup,
                LiveIsotope.probe(control.setup),
                control.point,
              )
            : null;
      const glyph = vector ? LiveElectronic.arrow(vector, control.vector) : null;
      // The one-molecule lab uses a closer camera. Fit vectors to the
      // visible volume independently of the nuclear and orbital scales.
      if (single && glyph) {
        const length = glyph.magnitude * (control.vector === 'induced' ? 72 : 0.75);
        glyph.length = Math.min(1.28, length);
        glyph.label = glyph.label.replace(/ ↑$/, '') + (length > 1.28 ? ' ↑' : '');
      }
      const a = glyph ? proj(V(...vector.centre)) : null;
      const b = glyph ? proj(offset(V(...vector.centre), V(...glyph.unit), glyph.length)) : null;
      let badge = x;
      if (opt.labels || opt.level === 'atom') {
        const side = control.setup.calibration?.fit.transfer?.liveControl
          ? i
            ? 'B · 迁移  '
            : 'A · 原参数  '
          : i
            ? 'B   '
            : 'A   ';
        const angle = electronic?.scan && LiveElectronic.liveAngle(w, model, electronic.scan);
        const name = single
          ? (drive.kinds[0] === 'n' ? 'N₂  ' : 'CH₂  ') +
            (drive.response ? '实时响应' : '固定参数') +
            (state?.electronic?.surface?.bohr != null
              ? '   ' + state.electronic.surface.bohr.toFixed(3) + ' a₀'
              : state?.electronic?.surface?.angle != null
                ? '   ' + state.electronic.surface.angle.toFixed(2) + '°'
                : '')
          : ((state?.wave?.field ?? drive?.field)?.some(Boolean)
              ? arm +
                (i === 0 && w.chem.drive.target === 'opposed' ? ' · 反向场 ' : ' · 外场 ') +
                (control.compareGain > 1 ? 'Δ×' + control.compareGain + '  ' : ' ')
              : edited
                ? arm + ' · '
                : side) +
            model.label +
            (angle != null && W > 480 ? '  ' + angle.toFixed(1) + '°' : '');
        ctx.save();
        ctx.font = 'bold 14px "Segoe UI",sans-serif';
        const width = ctx.measureText(name).width + 22;
        // Keep the name off the dipole shaft when it crosses this label.
        if (b && b.y < y + 15 && a.y > y - 15 && a.y - b.y > 1) {
          const hit = a.x + (b.x - a.x) * Math.min(1, Math.max(0, (a.y - y) / (a.y - b.y)));
          if (Math.abs(hit - x) < width / 2 + 12) {
            const candidate = hit - width / 2 - 15;
            badge = candidate > width / 2 + 2 ? candidate : hit + width / 2 + 15;
            badge = Math.min(W - width / 2 - 2, Math.max(width / 2 + 2, badge));
          }
        }
        ctx.fillStyle = 'rgba(10,22,31,0.92)';
        ctx.fillRect(badge - width / 2, y - 13, width, 26);
        used.push({ x: badge - width / 2, y: y - 13, w: width, h: 27 });
        line(
          [
            { x: badge - width / 2, y: y + 13 },
            { x: badge + width / 2, y: y + 13 },
          ],
          tint,
          2,
        );
        text(name, { x: badge, y }, tint, 14, 'center', true);
        ctx.restore();
      }
      // The imposed field has a fixed-length guide. Place its chevron
      // behind the origin so a parallel response does not cover it.
      if (vector?.axis && control.vector === 'induced') {
        const f = state?.wave?.field ?? drive?.field ?? control.setup.study.probe.field;
        const strength = Math.hypot(...f);
        if (strength > 0) {
          const u = V(...f.map((x) => x / strength)),
            o = V(...vector.centre);
          const tail = proj(offset(o, u, single ? -0.88 : -1.45)),
            tip = proj(offset(o, u, single ? 1.2 : 1.85));
          const length = Math.hypot(tip.x - tail.x, tip.y - tail.y);
          const ink = '#ffcf76';
          if (length > 16 && length < 2 * Math.max(W, H)) {
            const dx = (tip.x - tail.x) / length,
              dy = (tip.y - tail.y) / length;
            const at = (s, t) => ({ x: tail.x + s * dx - t * dy, y: tail.y + s * dy + t * dx });
            const mark = Math.min(length * 0.22, 22);
            line([tail, tip], '#091823', 3.5, 0.7, [5, 5]);
            line([tail, tip], ink, 1.55, 0.95, [5, 5]);
            line([at(mark - 5, -3), at(mark, 0), at(mark - 5, 3)], ink, 1.9);
            const spot = at(-10, 0);
            dot(spot, 8, '#091823');
            text('E', spot, ink, 11, 'center', true);
          } else if (length <= 16) {
            const centre = proj(o);
            text(
              'E ' + (tip.d < tail.d ? '⊙' : '⊗'),
              { x: centre.x - 24, y: centre.y + 18 },
              ink,
              12,
              'center',
              true,
            );
          }
        }
      }
      if (glyph) {
        const size = Math.hypot(b.x - a.x, b.y - a.y);
        const tint = control.vector === 'induced' ? '#ceabff' : '#8fd9ff';
        if (size < 2 * Math.max(W, H) && b.x > 0 && b.x < W && b.y > 0 && b.y < H) {
          const dx = (b.x - a.x) / Math.max(0.1, size),
            dy = (b.y - a.y) / Math.max(0.1, size);
          if (size > 5) {
            const head = Math.min(9, 0.32 * size);
            const wing = (s) => ({
              x: b.x - head * dx + 0.46 * head * s * dy,
              y: b.y - head * dy - 0.46 * head * s * dx,
            });
            const pts = [wing(1), b, wing(-1)];
            line([a, b], '#061929', 5, 0.86);
            line([a, b], tint, 2.2);
            line(pts, '#061929', 5, 0.9);
            line(pts, tint, 2.5);
          }
          dot(a, 2.8, tint);
          // Nearly end-on arrows remain legible even if foreshortened.
          const symbol =
            size < 5 && Math.abs(b.d - a.d) > 0.15
              ? (b.d < a.d ? '⊙ ' : '⊗ ') + glyph.label
              : glyph.label;
          const label =
            W >= 560
              ? symbol +
                (state || vector.electronic
                  ? ' · 当前'
                  : vector.frame == null
                    ? ' · 平衡'
                    : ' · #' + vector.frame)
              : symbol;
          ctx.save();
          ctx.font = '600 12px "Segoe UI",sans-serif';
          const width = ctx.measureText(label).width + 14;
          const right = dx >= -0.1 ? b.x + width + 10 < W : b.x < width + 10;
          let tx = b.x + (right ? 1 : -1) * (width / 2 + 9);
          let ty = b.y + (Math.abs(dx) > 0.45 ? (dy >= 0 ? 17 : -17) : 0);
          if (Math.abs(ty - y) < 26 && Math.abs(tx - badge) < width / 2 + 90)
            ty = y + (ty < y ? -29 : 29);
          // Small bending moments reverse rapidly. A label tied to their tip
          // would blink from side to side on top of the nuclei.
          if (
            size < 24 ||
            centers.some((p) => Math.abs(p.x - tx) < width / 2 + 22 && Math.abs(p.y - ty) < 30)
          ) {
            tx = x;
            ty = Math.max(...centers.map((p) => p.y)) + 54;
            if (ty > H - 22) ty = y - 28;
          }
          const pos = {
            x: Math.min(W - width / 2 - 2, Math.max(width / 2 + 2, tx)),
            y: Math.min(H - 14, Math.max(14, ty)),
          };
          ctx.fillStyle = '#07192de0';
          ctx.fillRect(pos.x - width / 2, pos.y - 10, width, 20);
          used.push({ x: pos.x - width / 2, y: pos.y - 10, w: width, h: 20 });
          text(label, pos, tint, 12, 'center', true);
          ctx.restore();
        }
      }
      if (state) {
        fieldOverlay(tape, control.compareGain, arm);
        if (state?.peak > 1e-13)
          for (const [j, atom] of state.atoms.entries()) {
            const f = state.forces[j],
              r = Math.hypot(...f);
            if (r < state.peak * 1e-5) continue;
            const unit = V(...f.map((a) => a / r));
            const base = proj(offset(atom, unit, 0.23));
            const end = proj(offset(atom, unit, 0.23 + (0.82 * r) / state.peak));
            const length = Math.hypot(end.x - base.x, end.y - base.y);
            const color = '#ffc166';
            if (length < 4) {
              text(
                end.d < base.d ? '⊙' : '⊗',
                { x: base.x + 15, y: base.y - 12 },
                color,
                14,
                'center',
                true,
              );
              continue;
            }
            const ux = (end.x - base.x) / length,
              uy = (end.y - base.y) / length;
            const wing = (s) => ({
              x: end.x - ux * 7 + uy * 3 * s,
              y: end.y - uy * 7 - ux * 3 * s,
            });
            line([base, end], '#12212d', 5, 0.9);
            line([base, end], color, 2.3);
            line([wing(-1), end, wing(1)], color, 2.3);
          }
      }
      if (edited || !control.arrows || opt.level === 'micro') continue;
      for (const [j, atom] of atoms.entries()) {
        const base = V(...ref.slice(3 * j, 3 * j + 3)),
          from = proj(base);
        const end = proj(offset(base, diff(atom, base), 30));
        // Offset both ends by the same screen vector. The vector itself stays
        // the 3D projection of the true displacement, clear of the atom symbol.
        const dx = from.x - x,
          dy = from.y - centers.reduce((s, p) => s + p.y, 0) / atoms.length;
        const len2 = Math.hypot(dx, dy);
        const radius = 16 + Math.min(30, from.f * 0.28);
        const offsetX = len2 > 1 ? (dx * radius) / len2 : 0,
          offsetY = len2 > 1 ? (dy * radius) / len2 : radius;
        for (const p of [from, end]) {
          p.x += offsetX;
          p.y += offsetY;
        }
        dot(from, 3, tint, 0.85);
        const len = Math.hypot(end.x - from.x, end.y - from.y);
        if (len < 1 || len > Math.max(W, H)) continue;
        line([from, end], '#091824', 4, 0.85);
        line([from, end], tint, 2);
        if (len > 7) {
          const x = (end.x - from.x) / len,
            y = (end.y - from.y) / len;
          const head = (s) => ({ x: end.x - 6 * x + s * 3 * y, y: end.y - 6 * y - s * 3 * x });
          line([head(1), end, head(-1)], tint, 2);
        }
        dot(from, 1.4, '#112639');
      }
    }
    return true;
  }
  function tip(o, sel, r, used, micro, groupCenter) {
    const c = colors[o.k],
      p = proj(o);
    const showPair = micro && D.scale.composite(o);
    const desc = o.spectralGas
      ? LiveThermalBridge.sourceName(o.spectralGas) +
        ' #' +
        o.id +
        ' · ' +
        LiveChemistryLab.sub(D.chemistry.Nu.sampleName(o.spectralGas)) +
        ' ' +
        D.gas(o).pressure.toFixed(1) +
        ' kPa'
      : showPair
        ? o.k === 'h'
          ? 'p⁺  ' + D.scale.sites(o)[0].p + '   ·   e⁻  ' + D.scale.sites(o)[0].e + '   束缚'
          : '2p⁺ · 2e⁻   分子'
        : D.macro.body.rigid(o)
          ? D.macro.body.name(o)
          : D.macro.isBody(o)
            ? (o.batch
                ? LiveChemistryLab.sub(D.chemistry.Nu.sampleName(o.batch)) + ' 载荷 '
                : o.cartPart === 'load'
                  ? '载荷 '
                  : o.cartPart === 'roller'
                    ? '滚动球 '
                    : '球 ') + o.id
            : o.nuclide
              ? D.chemistry.Nu.symbol(o) + (o.k === 'p' ? '⁺ 核 ' : ' 原子 ') + o.id
              : D.symbols[o.k] +
                '  ' +
                D.labels[o.k] +
                ' ' +
                String(D.scale.identity(o)).padStart(2, '0');
    const title =
      (o.pin ? '▸ ' : '') +
      desc +
      (D.macro.isBody(o) ? ' · ' + +o.massKg.toPrecision(5) + ' kg' : '') +
      (o.k === 'timer' ? ' · ' + o.hits + ' 次' : '') +
      (o.owner ? ' · ' + o.owner : '');
    ctx.font = '12px "Segoe UI","Microsoft YaHei UI",sans-serif';
    const w = ctx.measureText(title).width + 20,
      dir =
        (D.macro.isBody(o) || o.k === 'timer') &&
        groupCenter != null &&
        p.x > w + 40 &&
        p.x < W - w - 40
          ? p.x > groupCenter
            ? 1
            : -1
          : p.x > W * 0.5
            ? -1
            : 1;
    const preferred = p.y - r - (o.k === 'timer' ? 66 : 29);
    const candidates = [];
    for (const shift of [0, -28, 28, -56, 56, 84, -84, 112, -112])
      for (const side of [dir, -dir]) {
        const x = D.clamp(p.x + side * (r + 22) + (side < 0 ? -w : 0), 7, W - w - 7);
        const y = (preferred < 10 ? p.y + r + 22 : preferred) + shift;
        if (
          y < 48 ||
          y > H - (o.spectralGas ? 106 : 30) ||
          used.some(
            (m) =>
              m.y < y + 25 && m.y + (m.h || 22) + 3 > y && m.x < x + w + 4 && m.x + m.w + 4 > x,
          )
        )
          continue;
        candidates.push({ x, y, side });
      }
    if (!candidates.length) return;
    const { x, y, side } = candidates[0];
    if (y > H - 24 || p.x < 0 || p.x > W || p.y < 0 || p.y > H) return;
    used.push({ x, w, y });
    const corner = { x: side === 1 ? x : x + w, y: y + 11 };
    line([offset2(p, corner, r + 3), corner], c, 0.85, 0.63);
    ctx.fillStyle = sel ? '#244244' : '#111d2aef';
    ctx.strokeStyle = sel ? '#76e4c8' : '#394a5a';
    ctx.beginPath();
    ctx.roundRect(x, y, w, 22, 5);
    ctx.fill();
    ctx.stroke();
    text(title, { x: x + w / 2, y: y + 11.5 }, sel ? '#d6fff5' : c, 12);
    items.push({ o, box: { x, y, w, h: 22 } });
  }
  const offset2 = (a, b, r) => {
    const t = r / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  };
  function axesAt(center, handle = false) {
    const list = axes
      .map((axis, j) => {
        const d = { x: inner(axis, right), y: -inner(axis, up) },
          v = handle ? 84 : 26;
        const p = { x: center.x + d.x * v, y: center.y + d.y * v };
        return { p, j, depth: inner(axis, forward) };
      })
      .sort((a, b) => b.depth - a.depth);
    for (const { p, j } of list) {
      if (handle && Math.hypot(p.x - center.x, p.y - center.y) < 23) continue;
      const c = axisColors[j],
        ch = 'XYZ'[j];
      line([center, p], c, handle ? 2 : 1.6);
      if (handle) {
        const q = offset2(p, center, 11),
          x = (p.y - q.y) * 0.4,
          y = (q.x - p.x) * 0.4;
        polygon([p, { x: q.x + x, y: q.y + y }, { x: q.x - x, y: q.y - y }], c, 1);
        text(
          ch,
          offset2(center, p, Math.hypot(p.x - center.x, p.y - center.y) + 11),
          c,
          12,
          'center',
          true,
        );
        gizmos.push({ a: offset2(center, p, 14), b: p, j });
      } else {
        dot(p, 8, c);
        text(ch, p, '#121b25', 10, 'center', true);
      }
    }
    if (handle) {
      dot(center, 4, '#ffffff');
      ring(center, 7, '#fff', 0.78);
    }
  }
  function paths(states, start, end, predicted, alpha, micro = false) {
    const paths = new Map();
    for (let i = start; i <= end; i++) {
      const state = states[i];
      if (!state) continue;
      for (const o of state.bodies) {
        if (!D.mobile(o) || omitted.has(o.id)) continue;
        if (!predicted && micro && D.scale.composite(o)) {
          for (const pair of D.scale.components(o))
            for (const part of [pair.p, pair.e]) {
              const key = part.k + part.uid;
              if (!paths.has(key)) paths.set(key, { k: part.k, list: [] });
              paths.get(key).list.push(proj(part));
            }
          continue;
        }
        if (o.k === 'm') {
          const axis = basis(o).i;
          for (const k of [-1, 1]) {
            const key = 'm' + o.id + '/' + k;
            if (!paths.has(key)) paths.set(key, { k: 'm', list: [] });
            paths.get(key).list.push(proj(offset(o, axis, k * o.bond * 0.5)));
          }
          continue;
        }

        const key = o.k + D.scale.identity(o);
        if (!paths.has(key))
          paths.set(key, { k: o.cartPart === 'roller' ? 'roller' : o.k, list: [] });
        paths.get(key).list.push(proj(o));
      }
    }
    for (const { k, list } of paths.values()) {
      if (list.length < 2) continue;
      if (predicted) {
        line(list, '#d8c0ff', 1.4, 0.72 * alpha, [4, 5]);
        ring(list.at(-1), 4, '#d8c0ff', 0.9);
      } else {
        for (let j = 0; j < 8; j++) {
          const p = list.slice(
            Math.floor((list.length * j) / 8),
            Math.floor((list.length * (j + 1)) / 8) + 1,
          );
          line(
            p,
            colors[k],
            k === 'roller' ? 1 : 2,
            (0.1 + 0.084 * j) * (k === 'roller' ? 0.56 : 1),
          );
          if (k !== 'roller') line(p, colors[k], 5, 0.04 + 0.012 * j);
        }
      }
    }
  }
  function drawChargeLinks(w, opt) {
    const p = D.scale.find(w, opt.particle);
    if (!p || opt.level !== 'micro') return false;
    const a = proj(p.state),
      rows = D.connections(w, p.uid);
    // Use the same particle positions as the renderer. Only the actual
    // interaction term changes the line width. A highlighted preview is a guide.
    const focus = opt.peer || D.targetOf(w, p.uid);
    for (const row of rows) {
      const selected = focus === row.peer.uid;
      if (!selected && (!row.force || row.bond)) continue;
      const b = proj(row.peer.state);
      const strength = Math.min(1, Math.sqrt(Math.abs(row.force)));
      const color = row.blocked ? '#ff8b79' : selected ? '#ffe19a' : '#75cef8';
      const width = selected ? 2.1 : 1 + strength * 1.45;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const alpha = selected ? 1 : 0.36 + strength * 0.55;
      line([a, b], color, width, alpha, row.blocked || !row.force ? [2, 6] : [6, 4]);
      if (selected)
        ring(b, Math.max(13, b.f * (p.k === 'e' ? 0.17 : 0.12)) + 5, color, 0.96, 1.8, [5, 3]);
      if (length > (selected ? 95 : 165)) {
        const mid = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 - 9 };
        const label =
          (selected ? D.symbols[row.peer.k] + ' ' + row.peer.uid + '  ' : '') +
          (row.blocked ? '隔离' : row.r.toFixed(2) + ' Å');
        text(label, mid, color, 11, 'center', selected);
      }
    }
    return rows.length > 0;
  }
  // A projected Z ruler is anchored at the initial horizontal position.
  // It is an instrument overlay. No sampled value is written into the world.
  function observedHeights(data, zero) {
    const c = data?.channels.find((x) => x.key === 'z_m');
    if (!c || !zero) return;
    const rows = c.samples.filter((s) => s.status === 'ok');
    if (!rows.length) return;
    const color = '#ffcb80';
    const anchor = proj(zero);
    const side = zero.x >= 0 ? 1 : -1;
    const at = (z) => {
      const p = proj({ ...zero, z });
      return { ...p, x: p.x + side * 54 };
    };
    const inside = (p) => p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H && p.d > -17;
    const ticks = rows.map((x) => at(x.measured)).filter(inside);
    if (!ticks.length) return;
    const top = at(zero.z);
    if (inside(top)) {
      line([anchor, top], color, 0.9, 0.46, [3, 3]);
      text(
        'Z 读数 · ' + data.target,
        { x: top.x, y: top.y - 13 },
        color,
        10,
        side < 0 ? 'right' : 'left',
      );
    }
    const low = Math.min(...rows.map((s) => s.measured), zero.z),
      high = Math.max(...rows.map((s) => s.measured), zero.z);
    if (inside(at(high)) && inside(at(low))) line([at(high), at(low)], color, 0.9, 0.62);
    const stride = Math.max(1, Math.ceil(ticks.length / 88));
    for (const [i, pt] of ticks.entries()) {
      if (i % stride && i !== ticks.length - 1) continue;
      line(
        [
          { ...pt, x: pt.x - side * 4 },
          { ...pt, x: pt.x + side * 4 },
        ],
        color,
        1.2,
        0.86,
      );
    }
    const last = rows.at(-1),
      q = at(last.measured),
      p = at(last.simulated);
    if (inside(q)) {
      ring(q, 4.1, color, 1, 1.4);
      text(
        +last.measured.toPrecision(4) + ' m',
        { x: q.x + side * 10, y: q.y + 3 },
        color,
        11,
        side < 0 ? 'right' : 'left',
      );
    }
    if (inside(p))
      line(
        [
          { ...p, x: p.x - side * 8 },
          { ...p, x: p.x - side * 18 },
        ],
        '#67efd5',
        2.4,
        0.96,
      );
  }
  function draw(tape, forecast, selected, opt, time = performance.now()) {
    oldDraw = [tape, forecast, selected, opt];
    view();
    if (!W || !H) return;
    let w = tape.now;
    if (opt.playing && opt.fraction != null && w.frame > 0) {
      const before = tape.states[w.frame - 1];
      const bodies = w.bodies.map((o) => {
        const start = D.byId(before, o.id);
        if (
          !start ||
          start.k !== o.k ||
          o.held ||
          start.held ||
          w.frame === tape.page.edits.at(-1)?.state.frame
        )
          return o;
        const result = { ...o };
        if (o.k === 'cell') result.committedPressure = D.gas(o).pressure;
        if (D.macro.body.rigid(o)) {
          const B = D.macro.body,
            q0 = basis(start),
            q1 = basis(o);
          const blend = (v) => offset(v, diff(B.world(q1, B.toLocal(q0, v)), v), opt.fraction);
          if (inner(q0.i, q1.i) > -0.95 && inner(q0.j, q1.j) > -0.95)
            Object.assign(result, B.euler(B.turn(q0, blend)));
        }
        for (const k of ['x', 'y', 'z', 'bond', 'volume'])
          if (Number.isFinite(o[k]))
            result[k] = o[k] * opt.fraction + start[k] * (1 - opt.fraction);
        if (o.k === 'm') {
          const u = basis(start).i,
            v = basis(o).i;
          const n = unit(offset(u, diff(v, u), opt.fraction));
          result.a = (Math.atan2(n.y, n.x) * 180) / Math.PI;
          result.ry = (-Math.asin(D.clamp(n.z, -1, 1)) * 180) / Math.PI;
          result.rv = start.rv + (o.rv - start.rv) * opt.fraction;
        }
        if (opt.level === 'micro' && D.scale.composite(o)) {
          const was = D.scale.sites(start);
          result.sites = D.scale
            .sites(o)
            .map((s, i) => ({ ...s, r: offset(was[i].r, diff(s.r, was[i].r), opt.fraction) }));
        }
        return result;
      });
      w = { ...w, bodies };
      if (w.pistons?.length)
        w.pistons = w.pistons.map((s) => ({
          ...s,
          x: (D.byId(w, s.cell).volume - s.base) / (0.1 * s.area),
        }));
    }
    const picks = LiveSceneEdit.picked(w, tape.page);
    omitted = LiveSceneEdit.visibility(w, tape.page);
    if (omitted.size) {
      const visible = (id) => !omitted.has(id);
      const connections = {};
      for (const k of ['springs', 'rods', 'hinges'])
        if (w[k]) connections[k] = w[k].filter((s) => visible(s.a) && visible(s.b));
      if (w.pistons)
        connections.pistons = w.pistons.filter((s) => visible(s.cell) && visible(s.load));
      w = {
        ...w,
        ...connections,
        bodies: w.bodies.filter((o) => visible(o.id)),
        events: w.events.filter((e) => visible(e.id) && visible(e.target)),
      };
    }
    const cur = D.byId(w, selected);
    if (opt.follow && D.macro.isBody(cur) && !cur.held && !grab) {
      if (opt.follow === 'loads' && cur.batch) {
        const loads = w.bodies.filter((o) => o.batch);
        const mid = (k) =>
          (Math.max(...loads.map((o) => o[k])) + Math.min(...loads.map((o) => o[k]))) / 2;
        cam.center = V(mid('x'), mid('y'), mid('z'));
        // Hold the whole group in frame. Zoom follows only the visible
        // bounding spheres, with extra space reserved for labels.
        let zoom = 1.8;
        const base = Math.min(W / 10.7, H / 6.9);
        for (const o of loads) {
          const d = diff(o, cam.center),
            margin = 1.2 * o.radius;
          const depth = Math.max(3, 20 + inner(d, forward) - margin) / 20;
          zoom = Math.min(
            zoom,
            (W * 0.35 * depth) / (base * (Math.abs(inner(d, right)) + margin)),
            (H * 0.31 * depth) / (base * (Math.abs(inner(d, up)) + margin)),
          );
        }
        cam.zoom = D.clamp(zoom, 0.001, 1.8);
        S = base * cam.zoom;
      } else
        cam.center = w.hinges?.some((s) => s.a === cur.id)
          ? offset(cur, V(0.38, 0, 0.1))
          : cur.cartPart === 'load'
            ? offset(cur, V(0.83, 0, -0.4))
            : P.xyz(cur);
    }
    items = [];
    gizmos = [];
    floor(opt);
    bathSurface(w, opt.labels);
    fieldDirections(w, opt.labels);
    const order = w.bodies.slice().sort((a, b) => proj(b).d - proj(a).d);
    for (const o of order) {
      if (!D.mobile(o)) continue;
      const p = proj({ ...o, z: 0 });
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(1, Math.abs(Math.sin(cam.pitch)) + 0.08);
      halo({ x: 0, y: 0 }, p.f * (o.k === 'm' ? 0.85 : 0.52), '#000000', 0.47);
      ring({ x: 0, y: 0 }, p.f * 0.235, colors[o.k], 0.35);
      ctx.restore();
      if (opt.grid) line([p, proj(o)], colors[o.k], 0.95, 0.28, [3, 4]);
    }
    for (const o of order) if (['plane', 'screen', 'gate'].includes(o.k)) plane(o, o === cur);
    for (const o of order) if (o.k === 'board') board(o, o === cur);
    let marker;
    if (forecast && w.frame >= forecast.first && w.frame <= forecast.last) {
      const from = forecast.target && opt.trails ? 0 : w.frame - forecast.first;
      if (
        forecast.prior &&
        opt.trails &&
        w.frame <= forecast.prior.last &&
        !omitted.has(forecast.prior.target)
      ) {
        const old = forecast.prior,
          list = old.states
            .slice(Math.max(0, forecast.first - old.first))
            .map((s) => D.byId(s, old.target))
            .filter(Boolean)
            .map((o) => proj(o));
        if (list.length > 1) {
          line(list, '#ffc180', 2, 0.86, [6, 4]);
          ring(list.at(-1), 5, '#ffc180', 0.95);
        }
      }
      paths(forecast.states, from, forecast.states.length - 1, true, 1);
      if (opt.trails && opt.observations?.target && !omitted.has(opt.observations.target)) {
        observedHeights(opt.observations, D.byId(forecast.states[0], opt.observations.target));
      }
      if (forecast.target && opt.trails && !omitted.has(forecast.target)) {
        const guess = D.byId(forecast.states[w.frame - forecast.first], forecast.target),
          actual = D.byId(w, forecast.target);
        if (guess && actual) {
          const g = proj(guess),
            a = proj(actual);
          if (Math.hypot(g.x - a.x, g.y - a.y) > Math.max(12, (actual.radius || 0) * a.f + 6)) {
            marker = { a, g };
            line([a, g], '#dbc5ff', 1.2, 0.82, [2, 4]);
          }
        }
      }
    }
    if (opt.trails) {
      let start = Math.max(0, w.frame - 144);
      // Never connect two positions across a user edit.
      for (let i = w.frame; i > start; i--)
        if (tape.edits.has(i)) {
          start = i;
          break;
        }
      paths(tape.states, start, w.frame, false, 1, opt.level === 'micro');
    }
    for (const o of order) if (o.k === 'beam') lightPath(w, o);
    const gauge = D.gauge(w, selected);
    const showChem = drawBonds(w, selected, opt);
    actuators(w, opt.labels);
    const links = drawChargeLinks(w, opt) || showChem;
    for (const pair of D.macro.coupling.pairs(w)) spring(pair);
    if (w.rods?.length) rods(w, cur);
    if (w.hinges?.length) solids.axes(w, cur);
    if (
      !links &&
      cur &&
      gauge?.b &&
      !gauge.blocked &&
      !w.hinges?.some((s) => D.macro.body.between(s, cur.id, gauge.b.id)) &&
      !w.rods?.some((s) => D.macro.structure.between(s, cur.id, gauge.b.id)) &&
      !w.springs?.some((s) => D.macro.coupling.between(s, cur.id, gauge.b.id))
    ) {
      const a = proj(cur),
        b = proj(gauge.b);
      line([a, b], gauge.time ? '#67e7b7' : '#bed3e3', 1, gauge.time ? 0.9 : 0.44, [3, 5]);
      if (Math.hypot(a.x - b.x, a.y - b.y) > 122)
        text(
          gauge.r.toFixed(2) + (D.macro.isBody(cur) ? ' m' : ' Å'),
          { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 + 14 },
          '#d5e7ef',
          11,
        );
    }
    const labels = [];
    if (opt.level === 'micro' && opt.rotation) {
      const { center, axis, origin, v } = opt.rotation;
      for (const [at, vector, name, color] of [
        [center, axis, 'ω', '#8ff8bb'],
        [origin, v, 'v', '#83d4ff'],
      ]) {
        if (!vector || norm(vector) < 1e-8) continue;
        const a = proj(at),
          b = proj(offset(at, vector, name === 'ω' ? 1.15 : 0.85));
        if (Math.hypot(b.x - a.x, b.y - a.y) < 2) continue;
        line([a, b], color, 1.6, 0.9);
        const end = offset2(b, a, 7),
          dx = (b.y - end.y) * 0.5,
          dy = (end.x - b.x) * 0.5;
        polygon(
          [b, { x: end.x + dx, y: end.y + dy }, { x: end.x - dx, y: end.y - dy }],
          color,
          0.94,
        );
        text(name, { x: b.x + 8, y: b.y - 6 }, color, 13, 'center', true);
      }
    }
    if (opt.trial) {
      for (const trial of opt.trial) {
        const pts = trial.points.map(proj);
        if (!pts.length) continue;
        line(pts, '#ffc675', 2.2, 0.95, [5, 4]);
        ring(pts[0], 7, '#ffcf83', 0.82, 1.5, [3, 3]);
        ring(pts.at(-1), 4, '#ffcf83', 1, 1.8);
      }
    }
    const layers = order.slice().sort((a, b) => Number(a.k === 'meter') - Number(b.k === 'meter'));
    for (const o of layers) {
      let r = 10;
      if (!['screen', 'gate', 'plane', 'board'].includes(o.k))
        r = body(o, w, o === cur, opt.level === 'micro', opt.forces);
      if (o === cur && opt.particle && D.scale.composite(o)) {
        const member = D.scale.members(o).find((p) => p.uid === opt.particle);
        if (member) {
          const point = proj(
            opt.level === 'micro' ? member.state : D.scale.components(o)[member.index].center,
          );
          const radius = Math.max(
            10,
            point.f * (opt.level === 'atom' ? 0.21 : member.k === 'e' ? 0.11 : 0.17),
          );
          ring(point, radius + 4, '#ffe6a5', 1, 2);
          ring(point, radius + 8, '#ffd980', 0.75, 1, [2, 3]);
        }
      }
      if (picks.length > 1 && picks.includes(o.id)) {
        const pos = proj(o);
        const size = Math.max(12, Math.min(r + 6, 72));
        ring(pos, size, o === cur ? '#fff4b2' : '#76e9c4', 0.98, 1.8, [5, 3]);
        dot(
          { x: pos.x + size * 0.707, y: pos.y - size * 0.707 },
          3.5,
          o === cur ? '#fff4b2' : '#76e9c4',
          1,
        );
      }
      labels.push([o, o === cur, r]);
    }
    for (const e of w.events.slice(-14)) {
      if (!['h', 'm', 'break', 'hit', 'light', 'cross', 'sense'].includes(e.type)) continue;
      const age = (w.frame - e.frame) / 17;
      if (age > 1 || age < 0 || !Number.isFinite(e.x)) continue;
      const p = proj(
          e.point && [e.point.x, e.point.y, e.point.z].every(Number.isFinite) ? e.point : e,
        ),
        c = e.type === 'break' ? '#ffc55a' : e.type === 'hit' ? '#e8b5ff' : '#68f8d3';
      if (e.type === 'cross' || e.type === 'sense') {
        ring(p, 5 + age * p.f * 0.4, e.type === 'cross' ? colors.timer : colors.probe, 1 - age, 2);
        continue;
      }
      ring(p, 13 + age * p.f * 1.15, c, (1 - age) * 0.8, 2);
      halo(p, p.f * 0.9, c, (1 - age) * 0.6);
      for (let i = 0; i < 15; i++) {
        const phi = i * 2.39996,
          r = (1.15 + 0.4 * Math.cos(i * 1.55)) * age * p.f;
        dot({ x: p.x + Math.sin(phi) * r, y: p.y + Math.cos(phi) * r }, 2, c, 1 - age);
      }
    }
    // Reserve dynamic molecule and dipole readouts before placing tags.
    const used = items.filter((i) => i.box && i.o?.k === 'meter').map((i) => i.box);
    const twins = twinOverlay(w, tape, opt, used);
    const centers = labels.filter(([o]) => D.macro.isBody(o)).map(([o]) => proj(o).x);
    const groupCenter =
      centers.length > 1 ? (Math.min(...centers) + Math.max(...centers)) / 2 : null;
    if (marker) {
      // Keep the frozen position visible even if the meter lies above it.
      const g = marker.g,
        color = '#e0ceff';
      dot(g, 7, '#302448', 0.9);
      ring(g, 6, color, 1, 1.8);
      dot(g, 2, color);
      if (opt.labels) {
        const spot = [
          { x: g.x + 12, y: g.y - 11 },
          { x: g.x - 52, y: g.y - 11 },
          { x: g.x - 20, y: g.y + 12 },
          { x: g.x - 20, y: g.y - 34 },
        ].find(
          ({ x, y }) =>
            x > 0 &&
            x + 40 < W &&
            y > 0 &&
            y + 22 < H &&
            !used.some((b) => x < b.x + b.w && x + 40 > b.x && y < b.y + b.h && y + 22 > b.y),
        );
        if (spot) {
          ctx.save();
          ctx.fillStyle = '#302448';
          ctx.fillRect(spot.x, spot.y, 40, 22);
          ctx.restore();
          text('预测', { x: spot.x + 20, y: spot.y + 11 }, color, 11, 'center', true);
          used.push({ ...spot, w: 40, h: 22 });
        }
      }
    }
    for (const [o, sel, r] of labels) {
      if (!D.mobile(o) && o.k !== 'cell') continue;
      const pt = proj(o),
        size = Math.max(9, Math.min(r, 60));
      used.push({ x: pt.x - size, y: pt.y - size, w: 2 * size, h: 2 * size });
    }
    if (w.pulse && opt.labels) {
      // Reserve space before object captions are placed, away from meter boxes.
      const { drive: d, at } = w.pulse;
      const left = at + d.steps - w.frame;
      const label = D.pulse.describe(d) + ' · 剩余 ' + left + ' 步';
      const c = w.macro ? '#ffc073' : '#85e6ff';
      ctx.save();
      ctx.font = "600 11px 'Segoe UI', 'Microsoft YaHei UI', sans-serif";
      const width = Math.min(W - 16, Math.ceil(ctx.measureText(label).width) + 18);
      const candidates = [
        { x: 10, y: 10 },
        { x: Math.max(8, (W - width) / 2), y: 10 },
        { x: 10, y: 42 },
      ];
      const place =
        candidates.find((s) =>
          used.every(
            (box) =>
              s.x + width < box.x || s.x > box.x + box.w || s.y + 25 < box.y || s.y > box.y + box.h,
          ),
        ) || candidates[0];
      const { x, y } = place;
      ctx.fillStyle = '#0c1a28ed';
      ctx.fillRect(x, y, width, 25);
      ctx.fillStyle = c;
      ctx.fillRect(x, y + 23, (width * left) / d.steps, 2);
      text(label, { x: x + width / 2, y: y + 12 }, c, 11, 'center', true);
      ctx.restore();
      used.push({ x, y, w: width, h: 26 });
    }
    for (const [o, sel, r] of labels.sort((a, b) => Number(b[1]) - Number(a[1]))) {
      if (o.k === 'meter' || (!sel && o.k === 'wheel' && w.hinges?.some((s) => s.b === o.id)))
        continue;
      if (!sel && o.cartPart === 'roller' && w.rods?.some((s) => s.a === o.id || s.b === o.id))
        continue;
      if (!sel && o.k === 'board' && w.rods?.length) continue;
      if (!sel && o.k === 'plane' && centers.length && (H < 320 || o.separate === 'allow'))
        continue;
      if (
        D.chemistry.isAtom(o) &&
        D.chemistry.active(w) &&
        (W < 510 || H < 290 || (twins && (!sel || opt.twinMotion?.setup.electronic))) &&
        opt.level === 'atom'
      )
        continue;
      if (opt.labels || sel)
        tip(o, sel, r, used, opt.level === 'micro', o.k === 'timer' ? W / 2 : groupCenter);
    }
    if (opt.cursor) {
      const p = proj(opt.cursor);
      ring(p, 8, '#ffb577');
      line(
        [
          { x: p.x - 13, y: p.y },
          { x: p.x + 13, y: p.y },
        ],
        '#ffd4ac',
      );
      line(
        [
          { x: p.x, y: p.y - 13 },
          { x: p.x, y: p.y + 13 },
        ],
        '#ffd4ac',
      );
    }
    if (cur && opt.tool === 'move' && !opt.playing) axesAt(proj(cur), true);
    if (down?.mode === 'rect' && down.end) {
      ctx.save();
      ctx.fillStyle = 'rgba(72,230,193,0.10)';
      ctx.strokeStyle = '#80ebce';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 3]);
      const box = [down.p.x, down.p.y, down.end.x - down.p.x, down.end.y - down.p.y];
      ctx.fillRect(...box);
      ctx.strokeRect(...box);
      ctx.restore();
    }
    axesAt({ x: W - 51, y: 55 });
    const bar = D.clamp(Math.pow(2, Math.round(Math.log2(68 / S))), 0.0625, 16);
    const px = bar * S;
    line(
      [
        { x: 19, y: H - 26 },
        { x: 19, y: H - 20 },
        { x: 19 + px, y: H - 20 },
        { x: 19 + px, y: H - 26 },
      ],
      '#9eb5c6',
      1.1,
    );
    text(
      w.macro && w.bodies.some((o) => ['p', 'e', 'h', 'm'].includes(o.k))
        ? cur && !D.isSI(w, cur)
          ? '微观 ' + bar + ' Å'
          : '宏观 ' + bar + ' m'
        : `${bar} ${w.macro ? (cur && !D.isSI(w, cur) ? 'Å' : 'm') : 'Å'}`,
      { x: 19 + px / 2, y: H - 34 },
      '#a3becf',
      11,
    );
  }

  function loc(e) {
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function close(p, a, b) {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      t = D.clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
  }
  function pick(p) {
    const list = [...items].reverse();
    for (const it of list) {
      const r = it.box;
      if (r && p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h) return it;
    }
    const hits = list.filter((it) => it.p && Math.hypot(p.x - it.p.x, p.y - it.p.y) < it.r);
    hits.sort(
      (a, b) =>
        Number(!!b.part) - Number(!!a.part) ||
        Math.hypot(p.x - a.p.x, p.y - a.p.y) - Math.hypot(p.x - b.p.x, p.y - b.p.y),
    );
    if (hits.length) return hits[0];
    for (const it of list)
      if (it.corners) {
        let inside = false;
        for (let i = 0; i < it.corners.length; i++) {
          const a = it.corners[i],
            b = it.corners[(i + 1) % it.corners.length];
          if (close(p, a, b) < 6) return it;
          if (a.y > p.y !== b.y > p.y && p.x < a.x + ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y))
            inside = !inside;
        }
        if (inside && !it.edgesOnly) return it;
      }
  }
  const redraw = () => {
    if (oldDraw) draw(...oldDraw);
  };
  // The camera translates in world space. Zoom changes only its field of view.
  const heldKeys = new Set(),
    navKeys = ['a', 'd', 'w', 's', 'q', 'e', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'];
  let grab = null,
    lastPointer = null,
    lastTime = 0,
    fast = false;
  function navText() {
    const [tape, , selected] = oldDraw || [];
    const unitLabel = tape && D.isSI(tape.now, D.byId(tape.now, selected)) ? 'm' : 'Å';
    if (grab) {
      const label = grab.axis == null ? '自由移动' : 'XYZ'[grab.axis] + ' 轴';
      return `${label} · ${['x', 'y', 'z'].map((k) => grab.pos[k].toFixed(2)).join('  ')} ${unitLabel} · 回车确认 / Esc 取消`;
    }
    const eye = offset(cam.center, forward, -20);
    return `镜头 XYZ  ${[eye.x, eye.y, eye.z].map((v) => v.toFixed(2)).join('  ')} ${unitLabel}`;
  }
  function fly(seconds) {
    const axis = (p, n) => Number(heldKeys.has(p)) - Number(heldKeys.has(n));
    const amount = seconds * (fast ? 10 : 3.6);
    const move = offset(
      offset(times(forward, axis('w', 's')), right, axis('d', 'a')),
      axes[2],
      axis('e', 'q'),
    );
    if (norm(move) && oldDraw?.[3].follow) api.freeCamera();
    cam.center = offset(cam.center, move, amount / Math.max(1, norm(move)));
    cam.yaw += axis('arrowleft', 'arrowright') * seconds * 1.3;
    cam.pitch = wrap(cam.pitch + axis('arrowdown', 'arrowup') * seconds * 1.3);
    view();
    api.motion(navText());
  }
  function navigate(time) {
    if (heldKeys.size) fly(Math.max(0, Math.min(0.06, (time - lastTime) / 1000)));
    lastTime = time;
  }
  function stopNav() {
    if (heldKeys.size) {
      heldKeys.clear();
      api.camera(cam);
    }
  }
  function finishGrab(cancel) {
    if (!grab) return;
    grab = null;
    if (cancel) api.cancel();
    else api.commit();
    api.motion(cancel ? '已取消移动' : '移动已写入时间轴');
  }
  function setGrab(target) {
    grab.pos = Object.fromEntries(
      ['x', 'y', 'z'].map((k) => [k, D.clamp(target[k], -D.positionLimit, D.positionLimit)]),
    );
    api.drag(grab.id, grab.pos);
    api.motion(navText());
  }
  function grabPointer(p) {
    if (!grab.anchor) grab.anchor = proj(grab.base);
    const dx = p.x - grab.anchor.x,
      dy = p.y - grab.anchor.y;
    if (grab.axis == null) {
      const scale = proj(grab.base).f;
      setGrab(offset(offset(grab.base, right, dx / scale), up, -dy / scale));
    } else {
      const axis = axes[grab.axis],
        a = proj(grab.base),
        b = proj(offset(grab.base, axis));
      const u = b.x - a.x,
        v = b.y - a.y,
        len = u * u + v * v;
      setGrab(offset(grab.base, axis, len > 4 ? (u * dx + v * dy) / len : (dx - dy) / S));
    }
  }
  function keydown(e) {
    if (down && e.key === 'Escape') {
      const cancel = down.drag && ['move', 'rotate'].includes(down.mode);
      down = null;
      if (cancel) api.cancel();
      redraw();
      return true;
    }
    if (!oldDraw || down || e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return false;
    const key = e.key.toLowerCase();
    if (grab) {
      if (key === 'escape' || key === 'enter') {
        finishGrab(key === 'escape');
        return true;
      }
      if (['x', 'y', 'z'].includes(key) && !e.repeat) {
        const i = 'xyz'.indexOf(key);
        grab.axis = grab.axis === i ? null : i;
        grab.anchor = lastPointer;
        grab.base = grab.pos;
        api.motion(navText());
      }
      if (['arrowright', 'arrowleft', 'arrowup', 'arrowdown', 'pageup', 'pagedown'].includes(key)) {
        const sign = ['arrowright', 'arrowup', 'pageup'].includes(key) ? 1 : -1;
        const axis =
          grab.axis ??
          (key.startsWith('page') ? 2 : ['arrowright', 'arrowleft'].includes(key) ? 0 : 1);
        setGrab(offset(grab.pos, axes[axis], sign * (e.shiftKey ? 0.01 : 0.1)));
        grab.base = grab.pos;
        grab.anchor = lastPointer;
      }
      return true;
    }
    if (key === 'g' && !e.repeat) {
      const [tape, , id, opt] = oldDraw;
      const host = D.byId(tape.now, id);
      if (!host) {
        api.motion('请先选中要移动的对象');
        return true;
      }
      stopNav();
      const member = D.scale.find(tape.now, opt.particle);
      const part =
        member?.host === host && member.index >= 0 ? { index: member.index, k: member.k } : null;
      const o = api.begin(id, part);
      if (!o) return true;
      canvas.focus({ preventScroll: true });
      grab = { id: o.id, pos: P.xyz(o), base: P.xyz(o), anchor: lastPointer, axis: null };
      api.motion(navText());
      return true;
    }
    if (!navKeys.includes(key) || (e.shiftKey && key.startsWith('arrow'))) return false;
    fast = e.shiftKey;
    if (!heldKeys.has(key)) {
      heldKeys.add(key);
      lastTime = performance.now();
      fly(1 / 25);
      redraw();
    }
    return true;
  }
  function releaseKey(e) {
    if (e.key === 'Shift') fast = false;
    if (heldKeys.delete(e.key.toLowerCase()) && !heldKeys.size) api.camera(cam);
  }
  function finishInput() {
    stopNav();
    if (grab) finishGrab(false);
  }
  window.addEventListener('keyup', releaseKey);
  window.addEventListener('blur', finishInput);
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (e.target !== canvas) finishInput();
    },
    true,
  );
  document.addEventListener('focusin', (e) => {
    if (e.target.matches('input,textarea,select,[contenteditable]')) finishInput();
  });
  canvas.onpointerleave = () => {
    lastPointer = null;
  };

  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onpointerdown = (e) => {
    if (!oldDraw || down) return;
    canvas.focus({ preventScroll: true });
    if (grab) {
      e.preventDefault();
      finishGrab(e.button !== 0);
      return;
    }
    stopNav();
    const p = loc(e),
      [tape, , id, opt] = oldDraw;
    const object = pick(p);
    // A handle projected onto a different body's centre must not steal its drag.
    const direct =
      object &&
      object.o.id !== id &&
      (object.box ||
        (object.p &&
          !object.corners &&
          Math.hypot(p.x - object.p.x, p.y - object.p.y) < Math.max(8, object.r - 6)));
    const axis = direct ? undefined : gizmos.find((a) => close(p, a.a, a.b) < 9);
    const picked = axis && !e.shiftKey ? null : object;
    if (e.button === 0 && opt.tool === 'rect') {
      canvas.setPointerCapture(e.pointerId);
      down = { mode: 'rect', p, add: e.ctrlKey || e.metaKey || e.shiftKey };
      return;
    }
    if (e.button === 0 && e.shiftKey && picked?.o && api.pairWith(picked.o.id, picked.part)) return;
    const hit = axis ? D.byId(tape.now, id) : picked?.o;
    const mode =
      e.button !== 0
        ? 'pan'
        : e.shiftKey || opt.tool === 'cursor'
          ? 'cursor'
          : hit && opt.tool !== 'orbit'
            ? opt.tool
            : 'orbit';
    if (mode === 'cursor') {
      api.cursor(world(p.x, p.y, V(0, 0, 1.25)));
      return;
    }
    const multi = (e.ctrlKey || e.metaKey) && !axis && hit && ['move', 'rotate'].includes(mode);
    const part =
      mode === 'move' &&
      !multi &&
      !e.ctrlKey &&
      !e.metaKey &&
      LiveSceneEdit.picked(tape.now, tape.page).length < 2
        ? picked?.part
        : null;
    if ((mode === 'move' || mode === 'rotate') && !multi) api.select(hit.id, part, true);
    canvas.setPointerCapture(e.pointerId);
    down = {
      p,
      mode,
      start: structuredClone(cam),
      item: hit && { ...hit },
      part,
      multi: !!multi,
      axis: axis?.j,
      base: hit && world(p.x, p.y, hit),
    };
  };
  canvas.onpointermove = (e) => {
    const p = loc(e);
    lastPointer = p;
    if (grab) {
      grabPointer(p);
      return;
    }
    if (!down) {
      canvas.style.cursor = pick(p) || gizmos.some((a) => close(p, a.a, a.b) < 9) ? 'move' : 'grab';
      return;
    }
    const { start, mode, item, axis, base } = down;
    const dx = p.x - down.p.x,
      dy = p.y - down.p.y;
    if (!down.drag && Math.hypot(dx, dy) < 3) return;
    if (mode === 'rect') {
      down.drag = true;
      down.end = p;
      redraw();
      return;
    }
    if (!down.drag && item && ['move', 'rotate'].includes(mode)) {
      if (down.multi) api.select(item.id, null, true);
      const current = api.begin(item.id, down.part);
      if (!current) {
        down = null;
        return;
      }
      Object.assign(item, current);
      Object.assign(base, world(down.p.x, down.p.y, current));
    }
    down.drag = true;
    if (mode === 'orbit') {
      cam.yaw = start.yaw - dx * 0.008;
      cam.pitch = wrap(start.pitch + dy * 0.008);
      redraw();
    } else if (mode === 'pan') {
      api.freeCamera();
      cam.center = offset(offset(start.center, right, -dx / S), up, dy / S);
      redraw();
    } else if (item) {
      if (mode === 'rotate') {
        api.drag(item.id, { a: (item.a + dx * 0.54) % 360, ry: (item.ry + dy * 0.54) % 360 });
        return;
      }
      let v;
      if (axis != null) {
        const a = proj(item),
          b = proj(offset(item, axes[axis])),
          u = b.x - a.x,
          k = b.y - a.y;
        v = offset(item, axes[axis], (dx * u + dy * k) / (u * u + k * k || 1));
      } else if (e.altKey) v = offset(item, axes[2], -dy / S);
      else v = offset(item, diff(world(p.x, p.y, item), base));
      api.drag(
        item.id,
        Object.fromEntries(
          ['x', 'y', 'z'].map((key) => [
            key,
            D.round(D.clamp(v[key], -D.positionLimit, D.positionLimit)),
          ]),
        ),
      );
    }
  };
  function upPointer() {
    if (!down) return;
    if (down.mode === 'rect') {
      const { p, end, add } = down;
      down = null;
      const inside = (pos) =>
        end &&
        pos.x >= Math.min(p.x, end.x) &&
        pos.x <= Math.max(p.x, end.x) &&
        pos.y >= Math.min(p.y, end.y) &&
        pos.y <= Math.max(p.y, end.y);
      const list = oldDraw[0].now.bodies
        .filter((o) => !omitted.has(o.id) && inside(proj(o)))
        .map((o) => o.id);
      const item = !end && pick(p);
      if (item) list.push(item.o.id);
      api.box(list, add);
      redraw();
      return;
    }
    if (!down.drag && down.multi) api.multi(down.item.id);
    if (down.drag && ['move', 'rotate'].includes(down.mode)) api.commit();
    if (down.drag && ['orbit', 'pan'].includes(down.mode)) api.camera(cam);
    if (!down.drag && !down.item && down.mode === 'orbit') api.select(0);
    down = null;
  }
  canvas.onpointerup = canvas.onlostpointercapture = upPointer;
  canvas.onpointercancel = () => {
    if (down) keydown({ key: 'Escape' });
  };
  canvas.onwheel = (e) => {
    e.preventDefault();
    if (oldDraw?.[3].follow === 'loads') api.freeCamera();
    cam.zoom = D.clamp(cam.zoom * Math.exp(-e.deltaY * 0.0012), 0.001, 7);
    redraw();
    api.camera(cam);
  };
  canvas.ondragover = (e) => {
    e.preventDefault();
  };
  canvas.ondrop = (e) => {
    e.preventDefault();
    const p = loc(e);
    api.drop(e.dataTransfer.getData('text/plain'), world(p.x, p.y, V(0, 0, 1.25)));
  };
  function orient(kind, o) {
    if (kind === 'reset') {
      api.freeCamera();
      cam = init();
    } else if (kind === 'track' && o) cam.center = P.xyz(o);
    else if (kind === 'focus' && o) {
      cam.center = P.xyz(o);
      cam.zoom = 1.75;
    } else if (kind === 'top') {
      cam.pitch = Math.PI / 2;
      cam.yaw = 0;
    } else if (kind === 'front') {
      cam.pitch = 0;
      cam.yaw = 0;
    } else if (kind === 'side') {
      cam.pitch = 0;
      cam.yaw = Math.PI / 2;
    }
    redraw();
    api.camera(cam);
  }
  return {
    draw,
    init,
    orient,
    setCamera,
    proj,
    redraw,
    colors,
    keydown,
    navigate,
    finishInput,
    grabbing: () => !!grab,
  };
}
