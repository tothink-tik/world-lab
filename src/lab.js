(() => {
  'use strict';
  const {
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
    axes,
    traceRay,
  } = WorldPhysics;
  const simulate = () => WorldPhysics.simulate(ball(), planeList());
  const ray = (src) => traceRay(src, s.a);
  const colors = { x: 'red', y: 'jade', z: 'blue' },
    angles = { x: 'rx', y: 'ry', z: 'a' };
  const root = document.getElementById('wm-plane-lab'),
    q = (s) => root.querySelector(s),
    all = (s) => Array.from(root.querySelectorAll(s));
  const cv = q('canvas'),
    ctx = cv.getContext('2d'),
    pick = q('#wm-pick'),
    alt = q('#wm-altitude'),
    lock = q('#wm-lock'),
    del = q('#wm-delete'),
    main = q('#wm-main'),
    split = q('#wm-break');
  const names = {
    plane: '绝对平面',
    ball: '试验球',
    light: '光源',
    gate: '小孔板',
    screen: '接收屏',
    p: '质子',
    e: '电子',
    h: '氢原子',
    m: '氢分子',
  };
  const glyph = {
    plane: '▱',
    ball: '●',
    light: '☀',
    gate: '◉',
    screen: '▤',
    p: 'p⁺',
    e: 'e⁻',
    h: 'H',
    m: 'H₂',
  };
  const hue = {
    plane: 'cyan',
    ball: 'red',
    light: 'red',
    gate: 'cyan',
    screen: 'blue',
    p: 'red',
    e: 'blue',
    h: 'cyan',
    m: 'purple',
  };
  const bounds = { x: [-4.5, 4.5], y: [-3, 3], z: [-3, 4.5], a: [-180, 180] };
  const clip = (x, a, b) => Math.max(a, Math.min(x, b)),
    round = (x) => Math.round(x * 100) / 100;
  const { PI, sin, cos, hypot } = Math;
  const laws = {
    pair: [
      'separate',
      [
        ['block', '隔离并反射'],
        ['allow', '自由穿透'],
      ],
    ],
    mechanics: [
      'solid',
      [
        ['bounce', '碰撞与反弹'],
        ['stick', '接触后吸附'],
        ['pass', '自由穿透'],
      ],
    ],
    optics: [
      'light',
      [
        ['mirror', '镜面反射'],
        ['absorb', '完全吸收'],
        ['transmit', '完全透射'],
      ],
    ],
    atom: [
      'separate',
      [
        ['block', '隔离两侧粒子'],
        ['allow', '允许跨面组合'],
      ],
    ],
  };
  const response = q('#wm-response'),
    timebar = q('#wm-time'),
    startOver = q('#wm-restart'),
    menu = q('#wm-popup'),
    drop = q('#wm-drop');
  let editTool = 'move',
    keyEdit = null,
    handles = [],
    track = null,
    frame = 0,
    playing = false,
    anim = 0,
    flightStart = 0;
  const planeList = () => s.a.filter((o) => o.k === 'plane'),
    ball = () => s.a.find((o) => o.k === 'ball');
  const separates = (a, b) => planeList().find((o) => ParticlePhysics.blocked(o, a, b));
  const activePlane = (o) =>
    mode === 'mechanics'
      ? o.solid !== 'pass'
      : mode === 'optics'
        ? o.light !== 'transmit'
        : o.separate !== 'allow';
  const compound = (o) => o && (o.k === 'h' || o.k === 'm');
  const lens = () => ({ yaw: 0.62, pitch: 0.38, zoom: 1, mode: 'angle', dx: 0, dy: 0 });
  const make = (a, sel) => ({
    a,
    sel,
    history: [{ a: structuredClone(a), sel, text: '初始场景' }],
    at: 0,
    cam: lens(),
  });
  function pairScene() {
    const { a, rules } = Hydrogen.preset('B');
    const scene = make(a, 0);
    scene.rules = rules;
    scene.history[0].rules = { ...rules };
    scene.history[0].text = 'B 穿透';
    return scene;
  }
  const isPair = () => mode === 'pair';
  const pairRate = 80;
  const timelineRate = () => (isPair() ? pairRate : FPS);
  let savedPair = null;
  let scenes = {
    pair: pairScene(),
    mechanics: make([newPlane(0, 0, 0.64, 0, 11, 0), newBall()], 0),
    optics: make([model('light', -3.3, 0), model('gate', 0, 0), model('screen', 3.25, 0)], 1),
    atom: make([model('p', -2.3, -0.45, 1.15), model('e', 2.3, 0.45, 2.15)], 1),
  };
  let mode = 'pair',
    s = scenes[mode],
    cam = s.cam,
    samples = [],
    drag = null,
    marks = [],
    act = null,
    W = 1,
    H = 1,
    u = 1,
    col = {};
  const options = { grid: true, labels: true, verticals: true };
  const sampleData = {};
  const selected = () => s.a[s.sel],
    numbered = (o, i) =>
      names[o.k] +
      (s.a.filter((a) => a.k === o.k).length > 1
        ? ' ' + s.a.slice(0, i + 1).filter((a) => a.k === o.k).length
        : '');
  const STORAGE_KEY = 'world-lab.scene.v1';
  function restore() {
    try {
      const z = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (!z || z.v !== 1 || !['pair', 'mechanics', 'optics', 'atom'].includes(z.mode)) return;
      if (z.scenes && !z.scenes.pair) z.scenes.pair = pairScene();
      for (const key of Object.keys(scenes)) {
        const sc = z.scenes?.[key];
        if (
          !Array.isArray(sc?.a) ||
          sc.a.length > 8 ||
          !sc.cam ||
          !Array.isArray(sc.history) ||
          !sc.history[sc.at]
        )
          return;
        if (
          key === 'pair' &&
          (!sc.rules || !sc.history.every((f) => f.rules && Array.isArray(f.a)))
        )
          return;
        if (
          !sc.a.every(
            (o) =>
              Object.hasOwn(names, o.k) && Object.keys(bounds).every((k) => Number.isFinite(o[k])),
          )
        )
          return;
      }
      scenes = z.scenes;
      mode = z.mode;
      s = scenes[mode];
      cam = s.cam;
      samples = z.samples || [];
      Object.assign(sampleData, z.sampleData || {});
    } catch {
      /* A blocked or malformed local save must not prevent startup. */
    }
  }
  function keep() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ v: 1, scenes, mode, samples, sampleData }),
      );
    } catch {
      document.getElementById('save-status').textContent =
        '浏览器未允许本地保存，当前实验仅在本次打开期间有效。';
    }
  }
  function record(text) {
    const f = {
      a: structuredClone(s.a),
      ...(isPair() ? { rules: { ...s.rules } } : mode === 'atom' ? { bz: s.bz ?? 0 } : {}),
      text: (s.at === s.history.length - 1 ? '' : '分支 ') + text,
      sel: s.sel,
    };
    s.history.push(f);
    if (s.history.length > 8) s.history.splice(1, 1);
    s.at = s.history.length - 1;
    render();
    keep();
  }
  function palette() {
    const p = document.createElement('span');
    root.append(p);
    for (const n of [
      'sel',
      'jade',
      'chalk',
      'fog',
      'floor',
      'paper',
      'ink',
      'on',
      'fg',
      'mutedink',
      'edge',
      'line',
      'slab',
      'metal',
      'dark',
      'shine',
      'red',
      'blue',
      'cyan',
      'purple',
      'glass',
      'surface',
      'laser',
    ]) {
      p.style.color = 'var(--' + n + ')';
      col[n] = getComputedStyle(p).color;
    }
    p.remove();
  }
  function recompute() {
    if (isPair()) {
      const stamp = PairExperiment.stamp(s);
      if (track?.source && track.stamp === stamp) return;
      pause();
      frame = 0;
      if (savedPair?.stamp === stamp) {
        track = savedPair.track;
        frame = savedPair.frame;
      } else track = { ...PairExperiment.prepare(s), stamp };
      savedPair = null;
      return;
    }
    if (mode !== 'mechanics') {
      if (track) pause();
      track = null;
      frame = 0;
      return;
    }
    const stamp = JSON.stringify(s.a);
    if (track?.stamp === stamp) return;
    pause();
    frame = 0;
    track = { ...simulate(), stamp };
  }
  function pause() {
    playing = false;
    cancelAnimationFrame(anim);
    anim = 0;
  }
  function refreshTime() {
    if (isPair() && track) {
      PairExperiment.refresh(track, frame, playing);
      return;
    }
    if (mode !== 'mechanics' || !track) return;
    const last = track.points.length - 1;
    frame = clip(frame, 0, Math.max(last, 0));
    const f = track.points[frame],
      b = ball(),
      done = frame === last && last > 0;
    timebar.max = Math.max(1, last);
    timebar.value = frame;
    timebar.disabled = last < 1;
    startOver.disabled = frame === 0 && !playing;
    q('#wm-clock').textContent = (frame / FPS).toFixed(2) + ' s';
    main.textContent = !b
      ? '加入试验球'
      : playing
        ? '暂停'
        : done
          ? '再次运行'
          : frame
            ? '继续运行'
            : '开始实验';
    main.disabled = b ? !!track.inside : s.a.length >= 8;
    if (!b) return;
    let head = '',
      detail = '';
    if (track.inside) {
      head = '起始位置与平面重叠';
      detail = '请调整试验球或平面的位置';
    } else if (frame === 0 && !playing) {
      head = track.contacts.length
        ? '模拟接触 ' + track.contacts.length + ' 次' + (track.stuck ? ' · 吸附停止' : '')
        : '模拟无接触';
      const first = track.contacts[0];
      detail = first
        ? '首次接触 ' + (first.t / FPS).toFixed(2) + ' s　·　虚线为模拟轨迹'
        : '自由飞行　·　虚线为模拟轨迹';
    } else {
      head =
        '接触 ' +
        f.num +
        ' 次　·　' +
        (done
          ? track.stuck
            ? '已吸附'
            : track.escaped
              ? '离开观测区'
              : track.atRest
                ? '已静止'
                : '运行结束'
          : playing
            ? '运行中'
            : '已暂停');
      detail = '高度 ' + f.p.z.toFixed(2) + ' m　·　速度 ' + norm(f.v).toFixed(2) + ' m/s';
    }
    const reader = q('#wm-read'),
      sub = q('#wm-sub');
    if (reader.textContent !== head) reader.textContent = head;
    if (sub.textContent !== detail) sub.textContent = detail;
  }
  function tick(now) {
    if (!playing || !track) return;
    frame = Math.max(0, Math.round(((now - flightStart) * timelineRate()) / 1000));
    if (frame >= track.points.length - 1) {
      frame = track.points.length - 1;
      pause();
      refreshTime();
      draw();
      keep();
      if (isPair()) archivePair();
      return;
    }
    refreshTime();
    draw();
    anim = requestAnimationFrame(tick);
  }
  function play() {
    if (!isPair() && !ball()) {
      add('ball');
      return;
    }
    if (!track || track.inside || track.problem) return;
    if (playing) {
      pause();
      refreshTime();
      draw();
      keep();
      return;
    }
    if (isPair()) PairExperiment.verify(track);
    if (frame >= track.points.length - 1) frame = 0;
    keyEdit = null;
    flightStart = performance.now() - (frame * 1000) / timelineRate();
    playing = true;
    refreshTime();
    anim = requestAnimationFrame(tick);
  }
  startOver.onclick = () => {
    pause();
    frame = 0;
    refreshTime();
    draw();
    keep();
  };
  timebar.oninput = () => {
    pause();
    if (isPair()) PairExperiment.verify(track);
    frame = timebar.valueAsNumber;
    refreshTime();
    draw();
  };
  timebar.onchange = keep;
  function jumpTo(i) {
    if (!isPair() || !track || track.problem) return;
    pause();
    PairExperiment.verify(track);
    frame = clip(i, 0, Hydrogen.FRAMES);
    refreshTime();
    draw();
  }
  q('#step').onclick = () => jumpTo(frame + 10);
  q('#error-mode').onclick = () => {
    PairExperiment.togglePlot();
    refreshTime();
  };
  q('#chart').addEventListener('pointerdown', (e) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    jumpTo(PairExperiment.chartIndex(e));
  });
  q('#chart').addEventListener('pointermove', (e) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) jumpTo(PairExperiment.chartIndex(e));
  });
  q('#export').onclick = () => {
    if (isPair() && track?.run && frame === Hydrogen.FRAMES) PairExperiment.download(track);
  };
  q('#pin').onclick = () => {
    if (isPair() && track?.run && frame === Hydrogen.FRAMES) {
      s.reference = PairExperiment.plain(s);
      PairExperiment.controls(s);
      refreshTime();
      keep();
    }
  };
  q('#unpin').onclick = () => {
    delete scenes.pair.reference;
    PairExperiment.controls(s);
    refreshTime();
    keep();
  };
  for (const el of all('[data-rule]')) {
    const k = el.dataset.rule;
    el.oninput = () => {
      s.rules[k] = el.valueAsNumber;
      sync(el);
    };
    el.onchange = () => record((k === 'strength' ? '强度 ' : '耗散 ') + s.rules[k]);
  }

  function loadTrial(id, source = null) {
    pause();
    frame = 0;
    savedPair = null;
    track = null;
    editTool = 'move';
    const preset = Hydrogen.preset(id);
    mode = 'pair';
    s = scenes.pair;
    cam = s.cam;
    for (const [i, h] of preset.a.slice(0, 2).entries()) {
      const parts = source || s.a[i]?.parts;
      if (parts?.length) h.parts = structuredClone(parts);
      const originId = source ? sampleData.hId : s.a[i]?.originId;
      if (originId) h.originId = originId;
    }
    s.a = preset.a;
    s.sel = 0;
    s.rules = preset.rules;
    record(source ? '自制 H × 2' : { A: 'A 隔离', B: 'B 穿透', C: 'C 高速' }[id]);
  }
  all('[data-case]').forEach((b) => (b.onclick = () => loadTrial(b.dataset.case)));
  q('#use-sample').onclick = () => loadTrial('B', sampleData.h);
  function transferPair(pair) {
    // Preserve the geometry, including the orientation of separating planes.
    const direction = unit(diff(pair.r, pair.l));
    const atoms = [pair.l, pair.r].map((h, i) => {
      const v = times(direction, i === 0 ? 0.085 : -0.085);
      return {
        ...structuredClone(h),
        vx: roundVelocity(v.x),
        vy: roundVelocity(v.y),
        vz: roundVelocity(v.z),
      };
    });
    const planes = structuredClone(planeList());
    pause();
    frame = 0;
    track = null;
    savedPair = null;
    editTool = 'move';
    mode = 'pair';
    s = scenes.pair;
    cam = s.cam;
    s.a = [...atoms, ...planes];
    s.rules = { ...Hydrogen.DEFAULTS };
    s.sel = 0;
    record('粒子台 · 原位导入');
  }
  const roundVelocity = (v) => Math.round(v * 1000) / 1000;
  function archivePair() {
    if (!track?.run || frame !== Hydrogen.FRAMES || track.archived) return;
    root.dispatchEvent(new CustomEvent('pair-complete'));
    track.archived = true;
  }
  q('#collect').onclick = () => {
    if (!isPair() || track?.run?.result !== 'bound' || frame !== Hydrogen.FRAMES) return;
    archivePair();
    const f = track.run.points.at(-1);
    const centre = times(offset(f.p, f.q), 0.5);
    const molecule = model('m', 0, 0, 1.6);
    molecule.parts = [f.p, f.q].map((point, i) => ({
      ...model('h', 0, 0, 0),
      ...diff(point, centre),
      ...(s.a[i].originId ? { originId: s.a[i].originId } : {}),
      parts: structuredClone(
        s.a[i].parts?.length ? s.a[i].parts : [model('p', -0.55, 0, 0), model('e', 0.55, 0, 0)],
      ),
    }));
    molecule.observation = { r: f.r, energy: f.energy, source: track.source };
    molecule.originId = ResearchLog.logMolecule(LabSpec.capture(s), molecule);
    sampleData.mId = molecule.originId;
    if (!samples.includes('m')) samples.push('m');
    sampleData.m = structuredClone(molecule.parts);
    sampleData.lastObservation = structuredClone(molecule.observation);
    savedPair = { track, frame, stamp: track.stamp };
    pause();
    frame = 0;
    editTool = 'move';
    mode = 'atom';
    s = scenes.atom;
    cam = s.cam;
    s.a = [molecule];
    s.sel = 0;
    record('收录 H₂ · 束缚态');
  };
  function local(o, x, y, z) {
    const d = axes(o);
    return { x: o.x + d.x * x - d.y * y, y: o.y + d.y * x + d.x * y, z: o.z + z };
  }
  function proj(p) {
    const c = cos(cam.yaw),
      v = sin(cam.yaw),
      a = cos(cam.pitch),
      b = sin(cam.pitch);
    const h = v * p.x - c * p.y,
      z = p.z - 1.46,
      depth = h * a + z * b;
    const scale =
      u * (cam.mode === 'top' || cam.mode === 'front' ? 1 : 21 / Math.max(6, 21 - depth));
    return {
      x: W * 0.5 + cam.dx + scale * (c * p.x + v * p.y),
      y:
        H * (['angle', 'orbit'].includes(cam.mode) ? 0.438 : 0.48) +
        cam.dy +
        scale * (h * b - z * a),
      scale,
      depth,
    };
  }
  function unproject(x, y, o) {
    const A = (x - W * 0.5 - cam.dx) / u,
      B = (y - H * (['angle', 'orbit'].includes(cam.mode) ? 0.438 : 0.48) - cam.dy) / u;
    if (cam.mode === 'front') return { x: A, y: o.y, z: 1.46 - B };
    const c = cos(cam.yaw),
      v = sin(cam.yaw),
      a = cos(cam.pitch),
      b = sin(cam.pitch),
      z = o.z - 1.46;
    const d = cam.mode === 'top' ? 0 : 1 / 21,
      depth = (z + B * a) / Math.max(0.045, b + B * a * d),
      f = 1 - depth * d,
      h = B * f * b + depth * a;
    return { x: A * f * c + h * v, y: A * f * v - h * c, z: o.z };
  }
  function path(pts, closed = false) {
    if (!pts.length) return;
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    if (closed) ctx.closePath();
  }
  function line(pts, stroke, w = 1, alpha = 1, dash = []) {
    ctx.beginPath();
    path(pts);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = w;
    ctx.setLineDash(dash);
    ctx.globalAlpha = alpha;
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
  }
  function poly(pts, fill, alpha = 1, stroke = null, w = 1) {
    ctx.beginPath();
    path(pts, true);
    ctx.fillStyle = fill;
    ctx.globalAlpha = alpha;
    ctx.fill();
    ctx.globalAlpha = 1;
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = w;
      ctx.stroke();
    }
  }
  function dot(p, r, c, a = 1) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(0, r), 0, 2 * PI);
    ctx.fillStyle = c;
    ctx.globalAlpha = a;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  function glow(p, r, c, a) {
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    g.addColorStop(0, c);
    g.addColorStop(1, 'transparent');
    dot(p, r, g, a);
  }
  function floorRing(o, r, z = 0, stretch = 1) {
    return Array.from({ length: 61 }, (_, i) =>
      proj(local(o, cos((i * PI) / 30) * r, sin((i * PI) / 30) * r * stretch, z - o.z)),
    );
  }
  const pt = (x, y, z) => proj({ x, y, z });
  function drawTable() {
    const rect = (z) => [
      pt(-4.85, -3.35, z),
      pt(4.85, -3.35, z),
      pt(4.85, 3.35, z),
      pt(-4.85, 3.35, z),
    ];
    const top = rect(0),
      bottom = rect(-0.13);
    poly(bottom, col.metal, 0.24);
    for (let i = 0; i < 4; i++) {
      let j = (i + 1) % 4;
      poly([top[i], bottom[i], bottom[j], top[j]], col.line, 0.28);
    }
    poly(top, col.slab, 0.94, col.line, 0.85);
    if (options.grid) {
      for (let i = -9; i <= 9; i++)
        line(
          [pt(i / 2, -3.35, 0), pt(i / 2, 3.35, 0)],
          col.line,
          i === 0 ? 1.4 : 0.82,
          i === 0 ? 0.64 : i % 2 ? 0.22 : 0.38,
        );
      for (let i = -6; i <= 6; i++)
        line(
          [pt(-4.85, i / 2, 0), pt(4.85, i / 2, 0)],
          col.line,
          i === 0 ? 1.4 : 0.82,
          i === 0 ? 0.64 : i % 2 ? 0.22 : 0.38,
        );
    }
    for (const x of [-4.62, 4.62])
      for (const y of [-3.14, 3.14]) {
        dot(pt(x, y, 0), 2.5, col.metal, 0.65);
        dot(pt(x, y, 0.018), 1, col.shine, 0.9);
      }
  }
  function drawAxis() {
    const p = { x: 45, y: H - 40 },
      a = pt(0, 0, 1.46);
    for (const [vec, n, c] of [
      [[1, 0, 1.46], 'X', col.red],
      [[0, 1, 1.46], 'Y', col.jade],
      [[0, 0, 2.46], 'Z', col.blue],
    ]) {
      const b = pt(...vec),
        dx = (b.x - a.x) / u,
        dy = (b.y - a.y) / u;
      if (hypot(dx, dy) < 0.12) continue;
      const end = { x: p.x + dx * 25, y: p.y + dy * 25 };
      line([p, end], c, 1.8);
      dot(end, 2.65, c);
      ctx.fillStyle = c;
      ctx.font = '600 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(n, p.x + dx * 36, p.y + dy * 36);
    }
    dot(p, 3.3, col.fg);
  }
  function drawFoot(o, i) {
    const base = pt(o.x, o.y, 0),
      here = proj(o),
      sel = s.sel === i;
    const c = sel ? col.ink : col.line,
      screen = o.k === 'gate' || o.k === 'screen';
    const shadow = floorRing(o, screen ? 0.22 : 0.64, 0.01, screen ? 5.7 : 0.86);
    poly(shadow, col.dark, 0.12);
    if (options.verticals && o.z > 0) line([base, here], c, 1, 0.75, [4, 4]);
    if (sel) line(floorRing(o, 0.46, 0.025), c, 1.5, 0.8);
    dot(base, 3, c, 0.85);
  }
  function face(o, dx, dy, dz, offset = 0) {
    return [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a, b]) => proj(local(o, dx, a * dy, offset + b * dz)));
  }
  function sleeve(o, x0, x1, r, h, c) {
    const a = face(o, x0, r, h),
      b = face(o, x1, r, h),
      faces = [];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      faces.push({ p: [a[i], b[i], b[j], a[j]], color: [col.dark, col.metal, c, col.metal][i] });
    }
    faces.push({ p: a, color: col.dark }, { p: b, color: col.metal });
    const order = (f) => f.p.reduce((v, p) => v + p.depth, 0) / 4;
    for (const f of faces.sort((x, y) => order(x) - order(y))) poly(f.p, f.color, 1, col.line, 0.8);
  }
  function aperture(o, r, dx = 0) {
    return Array.from({ length: 49 }, (_, i) =>
      proj(local(o, dx, cos((PI * i) / 24) * r, sin((PI * i) / 24) * r)),
    );
  }
  function apparatus(o, i) {
    const isGate = o.k === 'gate',
      sel = s.sel === i,
      p = proj(o);
    if (o.k === 'light') {
      const foot = local(o, -0.3, 0, -o.z),
        b = proj(foot),
        t = proj(local(o, -0.3, 0, 0));
      poly(floorRing(foot, 0.44, 0), col.metal, 1, col.dark);
      line([b, t], col.dark, Math.max(4, p.scale * 0.114));
      line([b, t], col.line, 2.5);
      sleeve(o, -0.73, -0.08, 0.31, 0.28, col.red);
      sleeve(o, -0.1, 0.07, 0.2, 0.2, col.dark);
      poly(aperture(o, 0.15, 0.075), col.dark);
      const eye = proj(local(o, 0.09, 0, 0));
      glow(eye, p.scale * 0.37, col.laser, 0.9);
      dot(eye, p.scale * 0.085, col.shine);
    } else {
      for (const y of [-0.78, 0.78]) {
        const b = local(o, 0, y, -o.z);
        poly(floorRing(b, 0.2, 0, 0.72), col.metal);
        line([proj(b), proj(local(o, 0, y, -1.04))], col.metal, Math.max(2, p.scale * 0.063));
      }
      const front = face(o, 0.035, 1.25, 1.06),
        rear = face(o, -0.035, 1.25, 1.06);
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        poly([front[i], rear[i], rear[j], front[j]], col.metal, 0.9);
      }
      const visible = front[0].depth > rear[0].depth ? front : rear;
      ctx.beginPath();
      path(visible, true);
      if (isGate) path(aperture(o, 0.36), true);
      ctx.fillStyle = isGate ? col.metal : col.surface;
      ctx.globalAlpha = isGate ? 0.9 : 0.94;
      ctx.fill('evenodd');
      ctx.globalAlpha = 1;
      ctx.strokeStyle = sel ? col.ink : col.line;
      ctx.lineWidth = sel ? 2.1 : 1.3;
      ctx.stroke();
      if (isGate) {
        line(aperture(o, 0.42), col.shine, 1.2, 0.83);
        line(aperture(o, 0.57), col.shine, 0.8, 0.46, [3, 4]);
      } else {
        for (let n = -2; n <= 2; n++) {
          line(
            [proj(local(o, 0, n * 0.4, -1)), proj(local(o, 0, n * 0.4, 1))],
            col.metal,
            0.8,
            n === 0 ? 0.7 : 0.35,
          );
          line(
            [proj(local(o, 0, -1.18, n * 0.4)), proj(local(o, 0, 1.18, n * 0.4))],
            col.metal,
            0.8,
            n === 0 ? 0.7 : 0.35,
          );
        }
        line(aperture(o, 0.63), col.metal, 0.9, 0.6);
      }
    }
  }
  function drawRay(r) {
    for (const seg of r.segments) {
      const a = proj(seg.p),
        b = proj(seg.end);
      line([a, b], col.laser, 8, 0.12);
      line([a, b], col.laser, 3.4, 0.68);
      line([a, b], col.laser, 1.5, 1);
      if (hypot(a.x - b.x, a.y - b.y) > 46)
        arrow(
          { x: 0.48 * a.x + 0.52 * b.x, y: 0.48 * a.y + 0.52 * b.y },
          { x: 0.39 * a.x + 0.61 * b.x, y: 0.39 * a.y + 0.61 * b.y },
          col.laser,
          5,
        );
      if (seg.hit) {
        glow(b, 20, col.laser, 0.91);
        dot(b, 5, col.laser, 0.94);
        dot(b, 2.4, col.shine);
      }
    }
  }

  function sphere(p, r, k) {
    const c = col[hue[k]],
      g = ctx.createRadialGradient(p.x - 0.32 * r, p.y - 0.4 * r, 0.015 * r, p.x, p.y, 1.08 * r);
    g.addColorStop(0, col.shine);
    g.addColorStop(0.27, c);
    g.addColorStop(0.7, c);
    g.addColorStop(1, col.dark);
    glow(p, r * 1.6, c, 0.35);
    dot(p, r, g);
    dot(p, r, c, 0.19);
    if (k === 'ball') return;
    ctx.fillStyle = col.shine;
    ctx.font = '600 ' + Math.max(11, r * 0.85) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(k === 'p' ? '＋' : '−', p.x, p.y);
  }
  const pointset = [];
  let seed = 953;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  for (let i = 0; i < 1750; i++) {
    const a = rand() * 2 * PI,
      z = rand() * 2 - 1,
      r = Math.sqrt(1 - z * z),
      d = Math.min(1.45, -Math.log(rand() * rand()) * 0.34);
    pointset.push([r * cos(a) * d, r * sin(a) * d, z * d, rand() * 0.64 + 0.16]);
  }
  // Direction only. Display lengths are independent of the force magnitude.
  function drawForces() {
    s.a.forEach((o, i) => {
      if (!['e', 'p'].includes(o.k)) return;
      const f = ParticlePhysics.observe(s.a, i, s.bz ?? 0).totalForceN;
      if (!f || !norm(f)) return;
      const p = proj(o),
        tip = proj(offset(o, unit(f))),
        dx = tip.x - p.x,
        dy = tip.y - p.y,
        len = hypot(dx, dy);
      if (len < 0.1 * p.scale) return;
      const r = p.scale * (o.k === 'e' ? 0.45 : 0.78) + 5;
      const point = (t) => ({ x: p.x + (t * dx) / len, y: p.y + (t * dy) / len });
      arrow(point(r), point(r + Math.min(49, 0.8 * len)), col.purple, 7);
    });
  }
  function matter(o) {
    const p = proj(o);
    if (!compound(o)) {
      sphere(p, p.scale * (o.k === 'p' ? 0.78 : 0.45), o.k);
      return;
    }
    const double = o.k === 'm',
      c = col[double ? 'purple' : 'cyan'];
    glow(p, 1.75 * p.scale, c, 0.36);
    const f = axes(o);
    for (const t of pointset) {
      const x = t[0] * (double ? 1.52 : 1.12),
        y = t[1] * (double ? 0.81 : 1.12);
      const m = pt(
        o.x + x * f.x - y * f.y,
        o.y + x * f.y + y * f.x,
        o.z + t[2] * (double ? 0.8 : 1.12),
      );
      dot(m, Math.max(0.65, m.scale * 0.017), c, t[3]);
    }
    const pts = double ? [-0.65, 0.65] : [0];
    for (const p1 of pts.map((t) => proj(local(o, t, 0, 0))).sort((a, b) => a.depth - b.depth))
      sphere(p1, p1.scale * 0.24, 'p');
  }
  function objLabel(p, str, sel) {
    ctx.font =
      (sel ? '600 ' : '500 ') + (W < 480 ? '11' : '12') + 'px "Microsoft YaHei",sans-serif';
    const w = ctx.measureText(str).width + 17,
      h = 23,
      x = clip(p.x, w / 2 + 3, W - w / 2 - 3),
      y = clip(p.y, 55, H - 19);
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, 7);
    ctx.fillStyle = sel ? col.ink : col.paper;
    ctx.fill();
    ctx.strokeStyle = sel ? col.ink : col.edge;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = sel ? col.on : col.fg;
    ctx.fillText(str, x, y);
    return { x, y, w };
  }
  function activePair() {
    let b = null;
    for (let i = 0; i < s.a.length; i++)
      for (let j = i + 1; j < s.a.length; j++) {
        const l = s.a[i],
          r = s.a[j],
          g = [l.k, r.k].sort().join('');
        if (!['ep', 'hh'].includes(g)) continue;
        const d = hypot(l.x - r.x, l.y - r.y, l.z - r.z);
        if (!b || d < b.d)
          b = { i, j, l, r, d, barrier: separates(l, r), k: g === 'ep' ? 'h' : 'm' };
      }
    return b;
  }
  function arrow(a, b, c, r = 7) {
    const d = Math.atan2(b.y - a.y, b.x - a.x);
    const tip = (t) => ({ x: b.x - r * 1.42 * cos(d + t), y: b.y - r * 1.42 * sin(d + t) });
    line([a, tip(0)], c, 2.1);
    poly([b, tip(0.46), tip(-0.46)], c);
  }
  function worldGrid() {
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, col.fog);
    bg.addColorStop(1, col.chalk);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    if (!options.grid) return;
    for (let i = -20; i <= 20; i++) {
      const v = i * 0.5;
      if (i === 0) continue;
      const f = i % 2 ? 0.12 : 0.23;
      line([pt(v, -8, 0), pt(v, 8, 0)], col.line, 0.83, f);
      line([pt(-10, v, 0), pt(10, v, 0)], col.line, 0.83, f);
    }
    line([pt(-10, 0, 0), pt(10, 0, 0)], col.red, 1.1, 0.5);
    line([pt(0, -8, 0), pt(0, 8, 0)], col.jade, 1.1, 0.52);
  }
  function planeMesh(o, i) {
    const sel = s.sel === i,
      b = basis(o),
      c = activePlane(o) ? (sel ? col.cyan : col.blue) : col.line;
    const edge = sel ? col.sel : c;
    const lc = (x, y) => proj(offset(offset(o, b.i, x), b.j, y));
    const vertical = Math.abs(b.n.z) < 0.45;
    const a = vertical ? 2.15 : 3.65,
      d = vertical ? 2.7 : 2.55;
    const corners = [lc(-a, -d), lc(a, -d), lc(a, d), lc(-a, d)];
    const op = activePlane(o) ? (sel ? 0.17 : 0.095) : 0.038;
    if (activePlane(o)) {
      const fade = [
        lc(-a * 1.7, -d * 1.7),
        lc(a * 1.7, -d * 1.7),
        lc(a * 1.7, d * 1.7),
        lc(-a * 1.7, d * 1.7),
      ];
      poly(fade, c, op * 0.25);
    }
    poly(corners, c, op);
    for (let m = -Math.floor(a * 2); m <= a * 2; m++) {
      const x = m / 2;
      line(
        [lc(x, -d), lc(x, d)],
        c,
        m === 0 ? 1.35 : 0.85,
        m === 0 ? 0.55 : !activePlane(o) ? 0.15 : m % 2 ? 0.23 : 0.35,
      );
    }
    for (let m = -Math.floor(d * 2); m <= d * 2; m++) {
      const y = m / 2;
      line(
        [lc(-a, y), lc(a, y)],
        c,
        m === 0 ? 1.35 : 0.85,
        m === 0 ? 0.55 : !activePlane(o) ? 0.15 : m % 2 ? 0.23 : 0.35,
      );
    }
    for (const sign of [-1, 1]) {
      for (const k of [-1, 0, 1]) {
        line([lc(k * a, sign * d), lc(k * a, sign * (d + 1.2))], c, 1, 0.4, [4, 4]);
        line([lc(sign * a, k * d), lc(sign * (a + 1.2), k * d)], c, 1, 0.4, [4, 4]);
      }
    }
    line(
      [...corners, corners[0]],
      edge,
      sel ? 1.9 : 1.25,
      sel ? 1 : 0.76,
      activePlane(o) ? [] : [6, 5],
    );
    const p = proj(o),
      base = pt(o.x, o.y, 0);
    if (options.verticals && Math.abs(o.z) > 0.1) line([base, p], edge, 1.1, 0.86, [3, 4]);
    if (sel) {
      for (const v of corners) {
        dot(v, 3.2, edge);
        dot(v, 1.45, col.paper);
      }
    }
    dot(p, 5, edge);
    dot(p, 2.25, col.paper);
    return { corners, spot: vertical ? lc(0, -d * 0.82) : lc(-a * 0.48, -d * 0.88) };
  }
  function pathOfBall() {
    if (!track || !ball()) return;
    const { points, contacts } = track;
    const ps = points.map((t) => proj(t.p));
    if (ps.length > 1) {
      line(ps, col.paper, 3, 0.48, [3, 5]);
      line(ps, col.fg, 1.8, 0.75, [3, 5]);
      if (frame > 0) line(ps.slice(0, frame + 1), col.ink, 2.5, 0.95);
    }
    for (const hit of contacts) {
      const v = proj(hit.p),
        f = proj(hit.surface),
        c = hit.t <= frame ? col.ink : col.sel;
      line([f, v], c, 1, 0.75, [2, 2]);
      dot(f, 2.75, c);
      dot(v, 4, c);
      dot(v, 1.9, col.paper);
    }
    const here = points[frame] || points[0];
    if (!here) return;
    const p = here.p;
    if (options.verticals && frame === 0) {
      const above = planeList()
        .map((o) => ({ o, n: basis(o).n }))
        .filter((t) => Math.abs(t.n.z) > 0.0001 && activePlane(t.o))
        .map((t) => inner(t.n, diff(t.o, p)) / t.n.z)
        .filter((z) => z <= 0);
      const z = above.length ? p.z + Math.max(...above) : 0;
      const foot = pt(p.x, p.y, z);
      line([proj(p), foot], col.line, 1, 0.72, [3, 5]);
      dot(foot, 3, col.line, 0.76);
    }
    if (frame > 0) {
      const first = ps[0];
      ctx.beginPath();
      ctx.arc(first.x, first.y, Math.max(4, ball().radius * first.scale), 0, Math.PI * 2);
      ctx.strokeStyle = col.line;
      ctx.stroke();
    }
  }
  function cursorMark() {
    if (!s.cursor && editTool !== 'cursor') return;
    const p = proj(s.cursor || V(0, 0, 0));
    for (let i = 0; i < 8; i++) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 8, (i * PI) / 4, ((i + 1) * PI) / 4);
      ctx.strokeStyle = i % 2 ? col.red : col.fg;
      ctx.lineWidth = 1.7;
      ctx.stroke();
    }
    line(
      [
        { x: p.x - 13, y: p.y },
        { x: p.x + 13, y: p.y },
      ],
      col.fg,
      1,
    );
    line(
      [
        { x: p.x, y: p.y - 13 },
        { x: p.x, y: p.y + 13 },
      ],
      col.fg,
      1,
    );
  }
  function gizmo() {
    handles = [];
    const o = selected();
    if (
      !o ||
      o.locked ||
      editTool === 'cursor' ||
      ((isPair() || o.k === 'ball') && (frame || playing))
    )
      return;
    const p = proj(o),
      size = clip(W * 0.1, 42, 64),
      spin = editTool === 'spin' && canRotate(o);
    const ks = spin && o.k !== 'plane' ? ['z'] : ['x', 'y', 'z'];
    const addHandle = (axis, pts, dragDir) => handles.push({ axis, pts, dragDir });
    for (const axis of ks) {
      const c = col[colors[axis]],
        dir = dirs[axis];
      if (spin) {
        const n = { x: dirs.y, y: dirs.z, z: dirs.x }[axis],
          m = cross(dir, n);
        const pts = Array.from({ length: 81 }, (_, i) => {
          const t = (i * PI) / 40;
          return proj(
            offset(
              offset(o, n, ((cos(t) * size) / p.scale) * 0.84),
              m,
              ((sin(t) * size) / p.scale) * 0.84,
            ),
          );
        });
        line(pts, col.paper, 3.7, 0.7);
        line(pts, c, 2, 0.96);
        addHandle(axis, pts, null);
      } else {
        const t = proj(offset(o, dir, 1)),
          div = hypot(t.x - p.x, t.y - p.y);
        if (div < 1.7) continue;
        const dx = (t.x - p.x) / div,
          dy = (t.y - p.y) / div;
        const span = clip(
          Math.min(
            (dx > 0 ? W - p.x - 20 : p.x - 20) / (Math.abs(dx) || 0.001),
            (dy > 0 ? H - p.y - 20 : p.y - 20) / (Math.abs(dy) || 0.001),
          ),
          21,
          size,
        );
        const end = { x: p.x + dx * span, y: p.y + dy * span },
          start = { x: p.x + dx * 6, y: p.y + dy * 6 };
        line([start, end], col.paper, 4, 0.8);
        arrow(start, end, c, 8);
        const label = { x: p.x + dx * (span + 10), y: p.y + dy * (span + 10) };
        dot(label, 8.5, col.paper, 0.95);
        ctx.fillStyle = c;
        ctx.font = '600 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(axis.toUpperCase(), label.x, label.y);
        addHandle(axis, [{ x: p.x + 17 * dx, y: p.y + 17 * dy }, label], {
          x: dx / div,
          y: dy / div,
        });
      }
    }
    dot(p, 5.3, col.sel);
    dot(p, 2.55, col.paper);
  }
  function handleAt(p) {
    let best = null,
      dmin = matchMedia('(pointer:coarse)').matches ? 14 : 9;
    for (const h of handles)
      for (let i = 1; i < h.pts.length; i++) {
        const a = h.pts[i - 1],
          b = h.pts[i],
          dx = b.x - a.x,
          dy = b.y - a.y;
        const t = clip(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        const d = hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
        if (d < dmin) {
          best = h;
          dmin = d;
        }
      }
    return best;
  }
  function canRotate(o) {
    return !!o && ['plane', 'light', 'gate', 'screen', 'm'].includes(o.k);
  }
  function displayPosition(o) {
    if (isPair() && o.k === 'h' && track?.run && frame > 0)
      return track.run.points[frame][o === s.a[0] ? 'p' : 'q'];
    return o.k === 'ball' && track?.points[frame] ? track.points[frame].p : o;
  }
  // The two clouds are visual guides. Dynamics act on the nuclear centres.
  function hydrogenCloud(o, i) {
    const point = displayPosition(o),
      p = proj(point);
    const color = i === 0 ? col.cyan : col.purple;
    const r = Math.max(9, p.scale * 0.64);
    const base = pt(point.x, point.y, 0);
    dot(base, 3, color, 0.7);
    line([base, p], color, 1, 0.65, [3, 4]);
    glow(p, r * 1.52, color, 0.48);
    for (let k = 0; k < pointset.length; k += 2) {
      const t = pointset[k],
        a = pt(point.x + t[0] * 0.56, point.y + t[1] * 0.56, point.z + t[2] * 0.56);
      dot(a, Math.max(0.6, p.scale * 0.015), color, t[3] * 0.84);
    }
    const rad = Math.max(4.2, p.scale * 0.16);
    const g = ctx.createRadialGradient(p.x - 0.32 * rad, p.y - 0.4 * rad, 0, p.x, p.y, rad * 1.12);
    g.addColorStop(0, col.shine);
    g.addColorStop(0.4, color);
    g.addColorStop(1, col.dark);
    dot(p, rad, g);
    if (!frame) {
      const v = V(o.vx, o.vy, o.vz);
      if (norm(v) > 0.0001) {
        const a = proj(offset(point, unit(v), 0.32)),
          b = proj(offset(point, unit(v), 0.32 + Math.min(0.95, norm(v) * 4.8)));
        if (hypot(b.x - a.x, b.y - a.y) > 10) arrow(a, b, color, 6);
      }
    }
  }
  function showPaths() {
    if (!track || track.problem) return;
    for (const axis of ['p', 'q']) {
      if (track.forecast) {
        const path = track.forecast.points
          .filter((p, i) => i % 3 === 0 || i === Hydrogen.FRAMES)
          .map((x) => proj(x[axis]));
        line(path, col.blue, 1.8, 0.66, [4, 5]);
        const expected = proj(track.forecast.points[frame][axis]);
        if (frame) dot(expected, 3, col.blue, 0.8);
      }
      if (frame && track.run)
        line(
          track.points.slice(0, frame + 1).map((x) => proj(x[axis])),
          col.ink,
          2,
          0.8,
        );
    }
    const points = [displayPosition(s.a[0]), displayPosition(s.a[1])];
    line(points.map(proj), col.metal, 1.25, 0.8, [3, 5]);
  }
  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    u =
      Math.min(
        W / (mode === 'mechanics' ? 10.65 : isPair() ? 8.75 : 11.7),
        H / (cam.mode === 'top' ? 8.0 : isPair() ? 6.5 : 7.78),
      ) * cam.zoom;
    if (isPair() && frame > 0 && track?.run) {
      const f = track.points[frame];
      for (const point of [f.p, f.q]) {
        const m = proj(point);
        const useW = W > 470 ? 0.41 : 0.38,
          useH = H > 330 ? 0.32 : 0.28;
        const span = Math.max(
          Math.abs(m.x - W / 2 - cam.dx) / (W * useW),
          Math.abs(m.y - H * 0.45 - cam.dy) / (H * useH),
        );
        if (span > 1) u /= span;
      }
    }
    if (mode === 'mechanics' || isPair()) worldGrid();
    else drawTable();

    const pair = isPair() ? null : activePair();
    if (pair)
      line([proj(pair.l), proj(pair.r)], pair.barrier ? col.red : col.ink, 1.6, 0.9, [5, 6]);
    const items = s.a
      .map((o, i) => ({ o, i, p: proj(displayPosition(o)) }))
      .sort((a, b) => a.p.depth - b.p.depth);
    for (const item of items) if (item.o.k === 'plane') item.mesh = planeMesh(item.o, item.i);
    if (mode === 'mechanics') pathOfBall();
    if (isPair()) showPaths();
    if (mode === 'atom') drawForces();
    for (const { o, i, p } of items) {
      if (o.k === 'plane') continue;
      if (isPair()) {
        hydrogenCloud(o, i);
        continue;
      }
      if (o.k === 'ball') {
        sphere(p, Math.max(4, o.radius * p.scale), 'ball');
        continue;
      }
      drawFoot(o, i);
      if (mode === 'optics') apparatus(o, i);
      else matter(o);
    }
    if (mode === 'optics')
      s.a
        .filter((o) => o.k === 'light')
        .map(ray)
        .forEach(drawRay);
    marks = items;
    for (const item of marks) {
      const { o, i, p } = item,
        active = i === s.sel;
      const dim =
        {
          gate: 1.09,
          screen: 1.09,
          light: 0.44,
          p: 0.78,
          e: 0.45,
          h: isPair() ? 0.56 : 0.98,
          m: 1,
          plane: 0.15,
          ball: o.radius,
        }[o.k] * p.scale;
      item.r = Math.max(15, dim + 4);
      const spot =
        o.k === 'plane'
          ? item.mesh.spot
          : o.k === 'ball'
            ? { x: p.x, y: p.y - dim - 20 }
            : { x: p.x, y: p.y + dim + 22 };
      if (isPair() && o.k === 'h') {
        if (frame) {
          spot.x = p.x + (i === 0 ? -42 : 42);
          spot.y = p.y + (i === 0 ? -34 : 35);
        } else {
          spot.x = p.x + (i === 0 ? -25 : 25);
          spot.y = p.y + dim + 19;
        }
      }
      if (isPair() && o.k === 'plane') {
        spot.x = p.x;
        spot.y = p.y - Math.min(118, p.scale * 1.55);
      }
      if (
        options.labels &&
        (o.k !== 'ball' || !frame) &&
        p.x > -8 &&
        p.x < W + 8 &&
        p.y > -8 &&
        p.y < H + 8
      ) {
        if (o.k === 'plane' && hypot(spot.x - p.x, spot.y - p.y) < 50) {
          spot.x = p.x - 65;
          spot.y = p.y + 28;
        }
        if (o.k === 'plane') line([spot, p], active ? col.sel : col.line, 1, 0.7, [3, 4]);
        if (active && o.k !== 'plane' && o.k !== 'ball' && canRotate(o) && editTool === 'spin')
          spot.y = Math.max(spot.y, p.y + 66);
        if (o.k === 'ball' && (active || spot.y < 56 || cam.mode === 'front')) {
          spot.x += (p.x < 70 ? 1 : -1) * (dim + 38);
          spot.y = p.y + 1;
        }
        item.label = objLabel(
          spot,
          (isPair() && o.k === 'plane'
            ? numbered(o, i) + (o.separate === 'block' ? ' · 隔离' : ' · 穿透')
            : numbered(o, i)) + (o.locked ? ' · 锁定' : ''),
          active,
        );
      }
    }
    cursorMark();
    gizmo();

    drawAxis();
    const visible = cam.mode === 'top' ? 'X / Y' : cam.mode === 'front' ? 'X / Z' : '三维';
    q('.readout').textContent =
      visible +
      '　·　' +
      (mode === 'mechanics'
        ? '1 格 = 1 m'
        : isPair()
          ? '1 格 = 0.5 Å'
          : mode === 'atom'
            ? '1 格 = 1 Å'
            : Math.round((cam.pitch / PI) * 180) + '°');
    const hint = q('.modehint');
    hint.hidden = !keyEdit && editTool !== 'cursor';
    hint.textContent = keyEdit
      ? (keyEdit.tool === 'spin' ? '旋转 ' : '移动 ') +
        (keyEdit.axis ? keyEdit.axis.toUpperCase() + '　' + keyEdit.chars : 'X / Y / Z')
      : editTool === 'cursor'
        ? '定位游标 · 下一次添加位置'
        : '';
    q('#wm-fit').textContent = Math.round(cam.zoom * 100) + '%';
    all('[data-view]').forEach((el) =>
      el.setAttribute('aria-pressed', String(el.dataset.view === cam.mode)),
    );
  }
  function info() {
    const o = selected(),
      a = s.a,
      p = activePair();
    let head = '',
      extra = '',
      button = '',
      doIt = null;
    const product = q('#wm-product');
    product.hidden = mode !== 'atom' || !compound(o) || !o.originId;
    product.textContent = o?.k === 'm' ? '继续制作气样' : '查看物质档案';
    product.onclick = () =>
      root.dispatchEvent(new CustomEvent('open-product', { detail: o?.originId }));
    q('#step').hidden = !isPair();
    if (isPair()) {
      split.hidden = true;
      document.getElementById('lab-note').textContent =
        '完整播放或收录后自动记入实验档案。拖动时间轴可回看，调整初态会重新预测。';
      timebar.parentElement.hidden = false;
      startOver.hidden = false;
      main.hidden = false;
      act = play;
      refreshTime();
      return;
    }
    split.hidden = !compound(o);
    split.disabled = !o || o.locked || a.length >= 8;
    const mechanics = mode === 'mechanics';
    document.getElementById('lab-note').textContent = mechanics
      ? '试着添加第二块绝对平面。切换吸附和穿透，比较接触次数和最终位置。'
      : mode === 'optics'
        ? '添加反射平面，旋转它，观察光斑是否落在接收屏上。'
        : '紫色箭头表示瞬时合力方向。球体大小为示意，H 按规则制备，双氢由有效势推演。';
    timebar.parentElement.hidden = !mechanics;
    startOver.hidden = !mechanics;
    if (mechanics) {
      main.hidden = false;
      act = play;
      if (!ball()) {
        q('#wm-read').textContent = '等待加入试验球';
        q('#wm-sub').textContent = '可用平面 ' + planeList().length + ' 个';
      }
      refreshTime();
      return;
    }
    if (mode === 'optics') {
      const rr = a.filter((o) => o.k === 'light').map(ray),
        g = rr.filter((r) => r.hit?.k === 'gate').length,
        h = rr.filter((r) => r.hit?.k === 'screen').length;
      head =
        rr.length === 0
          ? '等待放入光源'
          : rr.length > 1
            ? '命中接收屏 ' + h + ' 束，遮挡 ' + g + ' 束'
            : h
              ? '光斑落在接收屏'
              : g
                ? '光线被小孔板挡住'
                : '光线未命中接收屏';
      extra =
        rr.length === 1
          ? '光程 ' + rr[0].t.toFixed(2) + ' 格　·　几何光线示意'
          : '按光源与板面的实际位置计算';
      if (rr.some((r) => r.hit?.light === 'absorb'))
        head =
          rr.length === 1
            ? '光线被绝对平面吸收'
            : head + ' · ' + rr.filter((r) => r.hit?.light === 'absorb').length + ' 束被吸收';
      const count = rr.reduce((a, r) => a + r.refl, 0);
      if (count) head = '反射 ' + count + ' 次　·　' + head;
      if (rr.some((r) => r.hit?.light === 'mirror')) head = '达到 10 次反射上限';
      const gate = a.find((t) => t.k === 'gate');
      if (gate) {
        button = gate.z === 1.6 ? '小孔板升高 0.6 格' : '小孔板回到 1.6 格';
        doIt = () => {
          s.sel = a.indexOf(gate);
          gate.z = gate.z === 1.6 ? 2.2 : 1.6;
          record('小孔板 Z ' + gate.z);
        };
      }
      main.disabled = !!gate?.locked;
    } else {
      main.disabled = false;
      if (p?.k === 'm') {
        head = '双氢初态 · 核间距 ' + p.d.toFixed(2) + ' Å';
        extra = p.barrier
          ? '将保留隔离平面，运行后检查反射。'
          : '将按当前布局推演，初速沿两核连线相向设置。';
        button = '推演双氢实验';
        doIt = () => transferPair(p);
      } else if (p?.barrier) {
        head = '绝对平面隔开了粒子';
        extra = '组合规则示例　·　仅同侧可组合';
        button = '演示合成';
        main.disabled = true;
      } else if (p) {
        head = '粒间距 ' + p.d.toFixed(2) + ' Å　·　' + names[p.k] + '示例';
        extra = p.d ? '合成将保留制备时的位置、速度和自旋。' : '请先分开位置重合的电荷。';
        button = '演示合成';
        main.disabled = !p.d || p.l.locked || p.r.locked;
        doIt = () => {
          const z = model(
            p.k,
            round((p.l.x + p.r.x) / 2),
            round((p.l.y + p.r.y) / 2),
            round((p.l.z + p.r.z) / 2),
          );
          z.parts = [p.l, p.r].map((o) => ({
            ...structuredClone(o),
            preparedBz: s.bz ?? 0,
            x: round(o.x - z.x),
            y: round(o.y - z.y),
            z: round(o.z - z.z),
          }));
          z.originId = ResearchLog.logAtom(s.a, s.bz ?? 0, [p.i, p.j], z.parts);
          s.a = s.a.filter((o, i) => i !== p.i && i !== p.j);
          s.a.push(z);
          s.sel = s.a.length - 1;
          record('合成 ' + glyph[z.k]);
        };
      } else if (compound(o)) {
        const stored =
          samples.includes(o.k) && (!o.originId || sampleData[o.k + 'Id'] === o.originId);
        head = names[o.k] + (stored ? '已收录' : '已形成');
        extra = '预设产物　·　可整组移动或拆开调整';
        button = stored
          ? '再放一份 ' + glyph[o.k]
          : samples.includes(o.k)
            ? '更新快捷样本'
            : '收入材料库';
        if (o.observation)
          extra = '模拟样本 · 末态核间距 ' + o.observation.r.toFixed(3) + ' Å · 可逐层拆开';
        main.disabled = stored && a.length >= 8;
        doIt = () => {
          if (stored) add(o.k);
          else {
            if (!samples.includes(o.k)) samples.push(o.k);
            sampleData[o.k + 'Id'] = o.originId;
            sampleData[o.k] = structuredClone(o.parts || []);
            record('收录 ' + glyph[o.k]);
          }
        };
      } else {
        head = a.length ? '可继续放入粒子' : '当前实验台为空';
        extra = '放入电子和质子，改变它们的位置以观察受力。';
        button = a.some((t) => t.k === 'p') ? '加入电子' : '加入质子';
        doIt = () => add(a.some((t) => t.k === 'p') ? 'e' : 'p');
        main.disabled = a.length >= 8;
      }
    }
    q('#wm-read').textContent = head;
    q('#wm-sub').textContent = extra;
    main.hidden = !button;
    main.textContent = button;
    act = doIt;
  }
  function setField(el, v, skip) {
    if (el === skip) return;
    if (v == null) {
      if (el.value !== '') el.value = '';
      return;
    }
    if (el.valueAsNumber !== v) el.value = String(v);
  }
  function sync(skip) {
    const o = selected();
    if (isPair()) PairExperiment.controls(s);
    recompute();
    const isPlane = o?.k === 'plane',
      isBall = o?.k === 'ball' || (isPair() && o?.k === 'h'),
      free = mode === 'atom' && ['p', 'e'].includes(o?.k),
      locked = !o || o.locked;
    if (editTool === 'spin' && !canRotate(o)) editTool = 'move';
    all('[data-tool]').forEach((el) => {
      el.setAttribute('aria-pressed', String(el.dataset.tool === editTool));
      el.disabled = el.dataset.tool === 'spin' && (!canRotate(o) || locked);
    });
    const zmin = isPlane || mode === 'mechanics' || isPair() ? -3 : 0;
    q('[data-axis="z"]').min = alt.min = String(zmin);
    all('[data-axis]').forEach((el) => {
      el.disabled = locked;
      setField(el, o ? round(o[el.dataset.axis]) : null, skip);
    });
    setField(alt, o ? o.z : 0, skip);
    alt.disabled = locked;
    alt.hidden = isPlane || isBall || free;
    ParticleUI.update(mode === 'atom' ? s.a : [], s.sel, s.bz ?? 0, skip);
    q('#wm-unit').textContent =
      mode === 'mechanics' ? 'm' : isPair() || mode === 'atom' ? 'Å' : '格';
    lock.disabled = !o;
    del.disabled = locked || (isPair() && !isPlane);
    lock.setAttribute('aria-label', o?.locked ? '解除锁定' : '锁定编辑');
    lock.setAttribute('aria-pressed', String(!!o?.locked));
    q('#wm-shackle').setAttribute('d', 'M6 8V6a4 4 0 0 1 8 0' + (o?.locked ? 'v2' : ''));
    q('#wm-angle-field').hidden = isPlane || !canRotate(o);
    q('#wm-vel').hidden = !(isBall || free);
    q('#wm-rot').hidden = !isPlane;
    q('#wm-physics').hidden = !isPlane;
    q('#wm-ball-panel').hidden = !isBall || isPair();
    const other = q('#wm-other');
    other.hidden = !!o;
    other.textContent = '请选择要添加的对象';
    if (isPlane) {
      for (const el of all('[data-plane]')) {
        el.disabled = locked;
        setField(el, o[el.dataset.plane], skip);
      }
      const [key, effects] = laws[mode];
      if (response.dataset.field !== key) {
        response.dataset.field = key;
        response.replaceChildren();
        effects.forEach(([id, name]) => response.add(new Option(name, id)));
      }
      response.disabled = locked;
      response.value = o[key];
      q('#wm-fields').hidden = mode !== 'mechanics' || o.solid !== 'bounce';
      q('#wm-type').textContent =
        mode === 'mechanics'
          ? '双面 · 固定'
          : mode === 'optics'
            ? '光学'
            : isPair()
              ? '微观边界'
              : '组合规则';
      q('#wm-e-val').textContent = o.rest.toFixed(2);
      q('#wm-f-val').textContent = o.mu.toFixed(2);
    }
    q('#velocity-unit').textContent = isPair() || free ? 'Å/fs' : 'm/s';
    if (isBall || free) {
      for (const el of all('[data-velocity]')) {
        el.disabled = locked;
        el.min = isPair() ? '-0.5' : '-9';
        el.max = isPair() ? '0.5' : '9';
        el.step = isPair() ? '0.005' : free ? '0.001' : '0.1';
        setField(el, o[el.dataset.velocity] ?? 0, skip);
      }
      if (o.k === 'ball') q('#wm-r-val').textContent = o.radius.toFixed(2) + ' m';
    }
    for (const el of all('[data-coef]')) {
      el.disabled = locked;
      if (o && o[el.dataset.coef] != null) setField(el, o[el.dataset.coef], skip);
    }
    pick.value = String(s.sel);
    info();
    draw();
  }
  function render() {
    root.classList.toggle('pair-mode', isPair());
    q('#world-actions').hidden = !isPair();
    for (const selector of ['#comparison', '#cases', '.pair-rules', '#probe'])
      q(selector).hidden = !isPair();
    q('#use-sample').hidden = !(mode === 'atom' && samples.includes('h'));
    q('#scene-kind').textContent = isPair() ? '双体模型　/　40 fs' : '场景编辑';
    if (!isPair()) q('#step').hidden = true;
    all('[data-lab]').forEach((el) =>
      el.setAttribute('aria-pressed', String(el.dataset.lab === mode)),
    );
    const shelf = q('.pal');
    shelf.replaceChildren();
    q('#wm-add').disabled = drop.disabled = s.a.length >= 8;
    menu.hidden = true;
    drop.setAttribute('aria-expanded', 'false');
    keyEdit = null;
    if (mode === 'mechanics' && ball()) {
      const b = document.createElement('button'),
        icon = document.createElement('i');
      b.type = 'button';
      b.id = 'wm-ball-select';
      b.style.setProperty('--tone', 'var(--red)');
      icon.textContent = '●';
      b.append(icon, ' 试验球');
      b.onclick = () => {
        s.sel = s.a.indexOf(ball());
        sync();
        keep();
      };
      shelf.append(b);
    }
    for (const k of isPair()
      ? []
      : mode === 'mechanics'
        ? ball()
          ? []
          : ['ball']
        : mode === 'optics'
          ? ['light', 'gate', 'screen']
          : ['p', 'e', 'h', 'm']) {
      const el = document.createElement('button'),
        icon = document.createElement('i');
      el.type = 'button';
      el.dataset.kind = k;
      el.style.setProperty('--tone', 'var(--' + hue[k] + ')');
      icon.textContent = glyph[k];
      el.append(icon, ' ' + names[k]);
      el.disabled = s.a.length >= 8 || (['h', 'm'].includes(k) && !samples.includes(k));
      el.setAttribute('aria-label', '放入' + names[k]);
      el.onclick = () => add(k);
      shelf.append(el);
    }
    pick.replaceChildren();
    pick.disabled = !s.a.length;
    s.a.forEach((o, i) => pick.add(new Option(numbered(o, i), i)));
    if (!s.a.length) pick.add(new Option('未选择', -1));
    const history = q('#wm-trail');
    history.replaceChildren();
    s.history.forEach((f, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = f.text;
      b.setAttribute('aria-pressed', String(i === s.at));
      b.onclick = () => {
        pause();
        frame = 0;
        s.at = i;
        s.a = structuredClone(f.a);
        if (isPair()) s.rules = { ...f.rules };
        if (mode === 'atom') s.bz = f.bz ?? 0;
        s.sel = f.sel;
        render();
        keep();
      };
      history.append(b);
    });
    sync();
  }
  function popup(open) {
    if (drop.disabled) open = false;
    menu.hidden = !open;
    drop.setAttribute('aria-expanded', String(open));
    if (open) q('[data-plan]').focus();
  }
  drop.onclick = () => popup(menu.hidden);
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.insert') && !menu.hidden) popup(false);
  });
  function insertPlane(orientation) {
    if (s.a.length >= 8) return;
    const list = planeList(),
      auto = !orientation;
    if (!orientation) orientation = mode !== 'mechanics' || list.length ? 'yz' : 'xy';
    let v = s.cursor;
    if (!v) {
      const n = list.filter(
        (o) =>
          Math.abs(
            inner(basis(o).n, dirs[orientation === 'xy' ? 'z' : orientation === 'xz' ? 'y' : 'x']),
          ) > 0.99,
      ).length;
      const pos = mode === 'optics' ? 1.45 : mode === 'atom' ? 0 : list.length ? 1.8 : 0;
      const h = [0, -1.5, 1.5, -2.5, 2.5, 0.8, -0.8, 3][n] || 0;
      v =
        orientation === 'xy'
          ? V(0, 0, h)
          : orientation === 'xz'
            ? V(0, h, 1.55)
            : V(
                n
                  ? clip([pos, -pos || -1.75, 2.9, -3.05, 0.55, -0.6, 3.9, -4.2][n], -4.5, 4.5)
                  : pos,
                0,
                1.55,
              );
    }
    const p = newPlane(
      v.x,
      v.y,
      v.z,
      orientation === 'xz' ? -90 : 0,
      orientation === 'yz' ? 90 : 0,
      0,
    );
    if (auto && orientation === 'yz' && mode === 'optics') p.a = -23;
    s.a.push(p);
    s.sel = s.a.length - 1;
    editTool = 'move';
    popup(false);
    record(auto && mode === 'optics' ? '添加反射平面' : '添加平面 ' + orientation.toUpperCase());
  }
  q('#wm-add').onclick = () => insertPlane();
  all('[data-plan]').forEach((b) => (b.onclick = () => insertPlane(b.dataset.plan)));
  all('[data-tool]').forEach(
    (b) =>
      (b.onclick = () => {
        keyEdit = null;
        editTool = editTool === 'cursor' && b.dataset.tool === 'cursor' ? 'move' : b.dataset.tool;
        sync();
      }),
  );
  response.onchange = () => {
    const o = selected();
    if (!o || o.k !== 'plane' || o.locked) return;
    o[response.dataset.field] = response.value;
    record(response.selectedOptions[0].textContent);
  };
  for (const el of all('[data-coef]')) {
    const k = el.dataset.coef;
    const label = { rest: '恢复', mu: '摩擦', radius: '半径' }[k];
    el.oninput = () => {
      const o = selected();
      if (!o || o.locked || o[k] == null) return;
      o[k] = el.valueAsNumber;
      sync(el);
    };
    el.onchange = () => {
      const o = selected();
      if (o && !o.locked && o[k] != null) record(label + ' ' + o[k].toFixed(2));
    };
  }
  function add(k, pos) {
    if (s.a.length >= 8) return;
    if (k === 'ball' && ball()) return;
    if (!pos && s.cursor) pos = s.cursor;
    if (k === 'ball') {
      s.a.push(pos ? newBall(pos.x, pos.y, pos.z) : newBall());
      s.sel = s.a.length - 1;
      editTool = 'move';
      record('加入试验球');
      return;
    }
    if (!pos) {
      const pts = [
        [0, 0],
        [2.3, 0.5],
        [-2.3, -0.5],
        [0, 2],
        [0, -2],
        [-3, 2.1],
        [3, -2.1],
        [3, 2.1],
        [-3, -2.1],
      ];
      const room = ([x, y]) => Math.min(10, ...s.a.map((t) => hypot(x - t.x, y - t.y)));
      const xy = pts.find((t) => room(t) > 1.5) || pts.sort((a, b) => room(b) - room(a))[0];
      pos = { x: xy[0], y: xy[1], z: 1.6 };
    }
    const placed = model(k, pos.x, pos.y, pos.z);
    if (sampleData[k]?.length) placed.parts = structuredClone(sampleData[k]);
    if (sampleData[k + 'Id']) placed.originId = sampleData[k + 'Id'];
    if (k === 'm' && sampleData.lastObservation)
      placed.observation = structuredClone(sampleData.lastObservation);
    s.a.push(placed);
    s.sel = s.a.length - 1;
    record('放入' + names[k]);
  }
  function setAxis(o, key, value) {
    if (mode === 'atom' && ['vx', 'vy', 'vz'].includes(key)) {
      o[key] = roundVelocity(clip(value, -9, 9));
      return;
    }
    if (isPair() && ['vx', 'vy', 'vz'].includes(key)) {
      o[key] = roundVelocity(clip(value, -0.5, 0.5));
      return;
    }
    o[key] = round(
      clip(
        value,
        ...(key === 'z' && o.k !== 'plane' && mode !== 'mechanics' && !isPair()
          ? [0, 4.5]
          : bounds[key] || (['vx', 'vy', 'vz'].includes(key) ? [-9, 9] : [-180, 180])),
      ),
    );
  }
  function assign(o, v) {
    for (const key of ['x', 'y', 'z']) setAxis(o, key, v[key]);
  }
  function resize() {
    const rect = cv.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    W = rect.width;
    H = rect.height;
    const d = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * d;
    cv.height = H * d;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    draw();
  }
  function camera(kind) {
    Object.assign(cam, lens());
    cam.mode = kind;
    if (kind === 'top') {
      cam.yaw = 0;
      cam.pitch = PI / 2;
    }
    if (kind === 'front') {
      cam.yaw = 0;
      cam.pitch = 0;
    }
    draw();
    keep();
  }
  all('[data-view]').forEach((b) => (b.onclick = () => camera(b.dataset.view)));
  all('[data-lab]').forEach(
    (b) =>
      (b.onclick = () => {
        if (mode === b.dataset.lab) return;
        if (isPair() && track) savedPair = { track, frame, stamp: track.stamp };
        pause();
        frame = 0;
        editTool = 'move';
        mode = b.dataset.lab;
        s = scenes[mode];
        cam = s.cam;
        render();
        keep();
      }),
  );
  q('#wm-fit').onclick = () => camera('angle');
  function zoom(n) {
    cam.zoom = clip(cam.zoom * n, 0.6, 2.45);
    draw();
    keep();
  }
  all('[data-zoom]').forEach(
    (b) => (b.onclick = () => zoom(b.dataset.zoom === '1' ? 1.16 : 1 / 1.16)),
  );
  cv.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey) return;
      e.preventDefault();
      zoom(Math.exp(-clip(e.deltaY, -100, 100) * 0.002));
    },
    { passive: false },
  );
  pick.onchange = () => {
    keyEdit = null;
    s.sel = +pick.value;
    sync();
    keep();
  };
  lock.onclick = () => {
    const o = selected();
    if (o) {
      o.locked = !o.locked;
      record((o.locked ? '锁定' : '解锁') + names[o.k]);
    }
  };
  del.onclick = () => {
    const o = selected();
    if (!o || o.locked || (isPair() && o.k !== 'plane')) return;
    s.a.splice(s.sel, 1);
    s.sel = Math.min(s.sel, s.a.length - 1);
    record('移除' + names[o.k]);
  };
  main.onclick = () => {
    if (act) act();
  };
  split.onclick = () => {
    const o = selected();
    if (isPair() || !compound(o) || o.locked || s.a.length >= 8) return;
    const ps =
      o.parts ||
      (o.k === 'h'
        ? [model('p', -1, 0, 0), model('e', 1, 0, 0)]
        : [model('h', -1, 0, 0), model('h', 1, 0, 0)]);
    const parts = ps.map((p) => {
      const v = structuredClone(p);
      v.a = ((p.a + o.a + 540) % 360) - 180;
      assign(v, local(o, p.x, p.y, p.z));
      return v;
    });
    s.a.splice(s.sel, 1, ...parts);
    record('拆开' + names[o.k]);
  };
  for (const el of [...all('[data-axis],[data-plane],[data-velocity]'), alt]) {
    const key = el === alt ? 'z' : el.dataset.axis || el.dataset.plane || el.dataset.velocity;
    function edit() {
      const v = el.valueAsNumber,
        o = selected();
      if (!o || o.locked || !Number.isFinite(v)) return;
      setAxis(o, key, v);
      sync(el);
    }
    el.oninput = edit;
    el.onchange = () => {
      edit();
      const o = selected();
      if (!o) return;
      const prev = s.history[s.at].a[s.sel];
      if (prev?.[key] !== o[key])
        record(
          el.dataset.plane
            ? '旋转 ' + { rx: 'X', ry: 'Y', a: 'Z' }[key] + o[key] + '°'
            : el.dataset.velocity
              ? '初速 ' + key.slice(-1).toUpperCase() + ' ' + o[key]
              : key.toUpperCase() + ' ' + o[key],
        );
      else sync();
    };
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        el.blur();
        sync();
      }
    });
  }
  const spin = q('#particle-spin'),
    magnet = q('#particle-field');
  spin.onchange = () => {
    const o = selected();
    if (mode !== 'atom' || !['e', 'p'].includes(o?.k) || o.locked) return;
    o.ms = spin.value === '' ? null : Number(spin.value);
    record(names[o.k] + ' 自旋 ' + spin.selectedOptions[0].text);
  };
  magnet.oninput = () => {
    if (mode !== 'atom' || !Number.isFinite(magnet.valueAsNumber)) return;
    s.bz = clip(magnet.valueAsNumber, -100, 100);
    sync(magnet);
  };
  magnet.onchange = () => {
    if (mode !== 'atom') return;
    magnet.oninput();
    if ((s.history[s.at].bz ?? 0) !== (s.bz ?? 0)) record('磁场 ' + s.bz + ' T');
    else sync();
  };
  function cancelKey() {
    if (keyEdit && selected() === keyEdit.o) Object.assign(selected(), keyEdit.old);
    keyEdit = null;
    sync();
  }
  function useKey() {
    if (!keyEdit) return;
    const r = keyEdit,
      o = selected();
    keyEdit = null;
    if (o === r.o && JSON.stringify(o) !== JSON.stringify(r.old))
      record((r.tool === 'spin' ? '旋转' : '移动') + names[o.k]);
    else sync();
  }
  document.addEventListener('keydown', (e) => {
    if (root.closest('main').hidden || document.querySelector('dialog[open]')) return;
    if (e.metaKey || e.altKey || e.ctrlKey || drag) return;
    const key = e.key.toLowerCase(),
      field = e.target.matches('input,select,textarea,[contenteditable="true"]');
    if (key === 'escape') {
      if (!menu.hidden) {
        popup(false);
        drop.focus();
      } else {
        editTool = 'move';
        cancelKey();
      }
      return;
    }
    if (key === 'a' && e.shiftKey && !e.target.matches('input[type=number]')) {
      e.preventDefault();
      cancelKey();
      popup(true);
      return;
    }
    if (field || !menu.hidden) return;
    const o = selected();
    if (key === ' ' && (mode === 'mechanics' || isPair()) && e.target.tagName !== 'BUTTON') {
      e.preventDefault();
      if (!main.disabled) play();
      return;
    }
    if (!o || o.locked) return;
    if (key === 'delete') {
      e.preventDefault();
      del.click();
      return;
    }
    if (key === 'g' || (key === 'r' && canRotate(o))) {
      e.preventDefault();
      if (keyEdit) cancelKey();
      editTool = key === 'g' ? 'move' : 'spin';
      keyEdit = {
        o,
        tool: editTool,
        axis: editTool === 'spin' && o.k !== 'plane' ? 'z' : '',
        chars: '',
        old: { ...o },
      };
      sync();
      return;
    }
    if (!keyEdit || keyEdit.o !== o) return;
    const r = keyEdit;
    if (['x', 'y', 'z'].includes(key) && (r.tool === 'move' || o.k === 'plane' || key === 'z')) {
      Object.assign(o, r.old);
      r.axis = key;
      r.chars = '';
      sync();
      e.preventDefault();
      return;
    }
    if (key === 'enter') {
      e.preventDefault();
      useKey();
      return;
    }
    if (!r.axis) return;
    if (key === 'backspace') r.chars = r.chars.slice(0, -1);
    else if ('0123456789.-'.includes(key) && key.length === 1 && r.chars.length < 8) r.chars += key;
    else return;
    e.preventDefault();
    const val = Number(r.chars),
      name = r.tool === 'spin' ? angles[r.axis] : r.axis;
    if (Number.isFinite(val)) setAxis(o, name, r.old[name] + val);
    sync();
  });
  function setCursor(p) {
    const v = unproject(p.x, p.y, s.cursor || V(0, 0, 0));
    const marker = V(0, 0, 0);
    assign(marker, v);
    s.cursor = marker;
    editTool = 'move';
    sync();
    keep();
  }
  function edgeHit(p) {
    if (!s.a.length) return null;
    let best = null,
      min = 7,
      innerFace = null;
    for (const item of marks) {
      if (!item.mesh) continue;
      const v = item.mesh.corners;
      let inside = false;
      for (let i = 0, j = 3; i < 4; j = i++) {
        const a = v[i],
          b = v[j];
        if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
          inside = !inside;
      }
      if (inside && innerFace?.i !== s.sel) innerFace = item;
      for (let n = 0; n < 4; n++) {
        const a = v[n],
          b = v[(n + 1) % 4],
          dx = b.x - a.x,
          dy = b.y - a.y;
        const t = clip(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
        const r = hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
        if (r < min) {
          best = item;
          min = r;
        }
      }
    }
    return best || innerFace;
  }
  function point(e) {
    const r = cv.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function hitTest(p) {
    for (const item of marks.slice().reverse()) {
      const v = item.label;
      if (v && Math.abs(v.x - p.x) < v.w / 2 + 3 && Math.abs(v.y - p.y) < 15) return item;
      if (hypot(p.x - item.p.x, p.y - item.p.y) < item.r) return item;
    }
    return edgeHit(p);
  }
  cv.oncontextmenu = (e) => e.preventDefault();
  root.addEventListener('pointerdown', (e) => {
    if (drag) return;
    if (keyEdit) useKey();
    const addBtn = e.target.closest('[data-kind]');
    if ((!addBtn && e.target !== cv) || addBtn?.disabled) return;
    const p = point(e),
      hit = hitTest(p),
      handle = handleAt(p);
    let type = 'orbit';
    if (addBtn) type = 'new';
    else if (editTool === 'cursor' || (e.button === 2 && e.shiftKey)) {
      setCursor(p);
      return;
    } else if (e.button === 2 || e.button === 1) type = 'pan';
    else if (handle) type = editTool === 'spin' ? 'spinaxis' : 'axis';
    else if (hit) {
      s.sel = hit.i;
      type = selected().locked ? 'fixed' : e.shiftKey ? 'z' : 'move';
      if ((selected().k === 'ball' || isPair()) && type !== 'fixed' && (playing || frame)) {
        pause();
        frame = 0;
        type = 'fixed';
      }
      sync();
    }
    const o = selected(),
      el = addBtn || cv;
    drag = {
      id: e.pointerId,
      type,
      el,
      p,
      handle,
      k: addBtn?.dataset.kind,
      old: o ? { ...o } : null,
      cam: { ...cam },
      center: o ? proj(o) : null,
      moved: false,
    };

    el.setPointerCapture(e.pointerId);
  });
  root.addEventListener('pointermove', (e) => {
    const p = point(e);
    if (!drag) {
      if (e.target === cv)
        cv.style.cursor =
          editTool === 'cursor' ? 'crosshair' : handleAt(p) || hitTest(p) ? 'move' : 'grab';
      return;
    }
    if (e.pointerId !== drag.id) return;
    const d = drag,
      dx = p.x - d.p.x,
      dy = p.y - d.p.y;
    if (!d.moved && hypot(dx, dy) < 3) return;
    d.moved = true;
    if (d.type === 'orbit') {
      cam.mode = d.cam.mode === 'angle' || d.cam.mode === 'orbit' ? 'orbit' : 'free';
      cam.yaw = d.cam.yaw + dx * 0.01;
      cam.pitch = clip(d.cam.pitch + dy * 0.007, 0.19, 1.55);
      draw();
    } else if (d.type === 'pan') {
      cam.dx = clip(d.cam.dx + dx, -W * 0.8, W * 0.8);
      cam.dy = clip(d.cam.dy + dy, -H * 0.75, H * 0.75);
      draw();
    } else if (d.type === 'new') {
      const r = root.getBoundingClientRect(),
        g = q('.ghost3');
      g.hidden = false;
      g.textContent = names[d.k];
      g.style.left = e.clientX - r.left + 'px';
      g.style.top = e.clientY - r.top + 'px';
    } else if (d.type === 'axis' || d.type === 'spinaxis') {
      const o = selected(),
        h = d.handle,
        axis = h.axis;
      if (!o || o.locked) return;
      if (d.type === 'axis') {
        setAxis(o, axis, d.old[axis] + dx * h.dragDir.x + dy * h.dragDir.y);
      } else {
        const key = angles[axis],
          pos = d.center;
        let a = Math.atan2(p.y - pos.y, p.x - pos.x) - Math.atan2(d.p.y - pos.y, d.p.x - pos.x);
        const area = h.pts
          .slice(1)
          .reduce(
            (s, v, i) =>
              s + (h.pts[i].x - pos.x) * (v.y - pos.y) - (v.x - pos.x) * (h.pts[i].y - pos.y),
            0,
          );
        const angle = Math.abs(area) < 300 ? (dx - dy) * 0.95 : ((a * 180) / PI) * Math.sign(area);
        o[key] = Math.round(((d.old[key] + angle + 900) % 360) - 180);
      }
      sync();
    } else if (d.type === 'move' || d.type === 'z') {
      const o = selected();
      if (!o || o.locked) return;
      if (d.type === 'z')
        setAxis(o, 'z', d.old.z - dy / (d.center.scale * Math.max(0.45, cos(cam.pitch))));
      else assign(o, unproject(d.center.x + dx, d.center.y + dy, d.old));
      sync();
    }
  });
  function finish(e) {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag,
      p = point(e);
    drag = null;
    q('.ghost3').hidden = true;
    if (e.type === 'pointercancel') {
      if (d.old && ['move', 'z', 'axis', 'spinaxis'].includes(d.type))
        Object.assign(selected(), d.old);
      Object.assign(cam, d.cam);
      sync();
      return;
    }
    if (d.type === 'new' && d.moved) {
      const silence = (ev) => {
        ev.preventDefault();
        ev.stopImmediatePropagation();
      };
      d.el.addEventListener('click', silence, { once: true, capture: true });
      setTimeout(() => d.el.removeEventListener('click', silence, true), 220);
      if (p.x >= 0 && p.y >= 0 && p.x <= W && p.y <= H) {
        const a = model(d.k, 0, 0);
        assign(a, unproject(p.x, p.y, a));
        add(d.k, a);
      }
      return;
    }
    if (
      ['move', 'z', 'axis', 'spinaxis'].includes(d.type) &&
      d.moved &&
      selected() &&
      ['x', 'y', 'z', 'rx', 'ry', 'a'].some((key) => selected()[key] !== d.old[key])
    ) {
      record((d.type === 'spinaxis' ? '旋转' : '移动') + names[selected().k]);
      return;
    }
    if (d.type !== 'new') keep();
  }
  root.addEventListener('pointerup', finish);
  root.addEventListener('pointercancel', finish);
  // Only snapshots cross the boundary. Camera, pointer and playback stay in this view.
  window.WorldViewport = Object.freeze({
    capture: () => LabSpec.capture(scenes.pair),
    currentId: () => (mode === 'atom' ? selected()?.originId : null),
    startAtoms() {
      pause();
      frame = 0;
      mode = 'atom';
      s = scenes.atom;
      cam = s.cam;
      s.a = [model('p', -2.3, -0.45, 1.15), model('e', 2.3, 0.45, 2.15)];
      s.bz = 0;
      s.sel = 1;
      record('新制备 · p⁺ 与 e⁻');
    },
    useMaterial(row) {
      if (row.kind === 'atom') {
        sampleData.h = structuredClone(row.state.parts);
        sampleData.hId = row.id;
        if (!samples.includes('h')) samples.push('h');
        loadTrial('B', sampleData.h);
      } else if (row.kind === 'molecule') {
        pause();
        frame = 0;
        mode = 'atom';
        s = scenes.atom;
        cam = s.cam;
        s.a = [{ ...structuredClone(row.state.prototype), originId: row.id }];
        s.sel = 0;
        record('载入已存 H₂');
      }
    },
    isPair,
    leave() {
      pause();
      keyEdit = null;
      refreshTime();
      keep();
    },
    enter() {
      resize();
      render();
    },
    load(data, { label = '工作流初态', reference = null, at = 0 } = {}) {
      const src = LabSpec.snapshot(data);
      const ref = reference ? LabSpec.snapshot(reference) : null;
      pause();
      frame = 0;
      savedPair = null;
      track = null;
      editTool = 'move';
      mode = 'pair';
      s = scenes.pair;
      cam = s.cam;
      s.a = src.a.map((o) => (o.k === 'plane' ? { ...newPlane(0, 0, 0), ...o } : o));
      s.sel = 0;
      s.rules = src.rules;
      if (ref) s.reference = PairExperiment.plain(ref);
      else delete s.reference;
      record(label);
      if (at) {
        jumpTo(at);
        track.archived = true;
      }
    },
  });
  restore();
  palette();
  new ResizeObserver(() => {
    if (isPair() && track) PairExperiment.plot(track, frame);
  }).observe(q('#chart'));
  resize();
  render();
  new ResizeObserver(resize).observe(cv);
  matchMedia('(prefers-color-scheme:dark)').addEventListener('change', () => {
    palette();
    draw();
    if (isPair() && track) PairExperiment.plot(track, frame);
  });
})();
