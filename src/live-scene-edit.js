'use strict';
// Editor objects deliberately live outside the dynamics world. Visibility,
// selection and names cannot influence a force, trigger or observation.
const LiveSceneEdit = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const P = node ? require('./physics.js') : WorldPhysics;
  const { V, xyz, basis, offset, times, diff } = P;
  const M = D.macro,
    B = M.body;
  const zero = () => V(0, 0, 0);
  const validPoint = (p) =>
    p && [p.x, p.y, p.z].every((n) => Number.isFinite(n) && Math.abs(n) <= D.positionLimit);
  const unique = (a) => [...new Set(a)];
  const idsOk = (ids) =>
    Array.isArray(ids) &&
    ids.length <= 48 &&
    ids.every((i) => Number.isSafeInteger(i) && i > 0) &&
    new Set(ids).size === ids.length;
  // Frame paths in projection space with headroom for the toolbar and labels.
  // Use only the frozen forecast, a free-flight baseline and already recorded positions.
  function framePaths(points, margin = 0.25, angles) {
    if (!points.length) throw Error('没有可取景的轨迹');
    const yaw = angles?.yaw ?? 0.28,
      pitch = angles?.pitch ?? 0.34;
    const x = V(Math.cos(yaw), Math.sin(yaw), 0);
    const z = V(
      -Math.sin(yaw) * Math.cos(pitch),
      Math.cos(yaw) * Math.cos(pitch),
      -Math.sin(pitch),
    );
    const y = P.cross(x, z);
    const center = [x, y, z].reduce(
      (p, axis) => {
        const coords = points.map((q) => P.inner(q, axis));
        return offset(p, axis, (Math.min(...coords) + Math.max(...coords)) * 0.5);
      },
      V(0, 0, 0),
    );
    let zoom = 1.38;
    for (const q of points) {
      const d = diff(q, center),
        f = Math.max(3, 20 + P.inner(d, z)) / 20;
      zoom = Math.min(
        zoom,
        (4.05 * f) / (Math.abs(P.inner(d, x)) + margin),
        (2.25 * f) / (Math.abs(P.inner(d, y)) + margin),
      );
    }
    return { center, yaw, pitch, zoom: Math.max(0.001, zoom) };
  }
  function validLayout(layout) {
    if (layout === undefined) return true;
    const label = (x) =>
      typeof x === 'string' && x.trim().length > 0 && x.length <= 28 && !/[\x00-\x1f\x7f]/.test(x);
    return (
      !!layout &&
      typeof layout === 'object' &&
      !Array.isArray(layout) &&
      ['hidden', 'locked', 'selection', 'solo'].every((k) => idsOk(layout[k])) &&
      Array.isArray(layout.groups) &&
      layout.groups.length <= 48 &&
      layout.groups.every((g) => g && label(g.name) && idsOk(g.ids) && g.ids.length) &&
      new Set(layout.groups.map((g) => g.name)).size === layout.groups.length &&
      Number.isFinite(layout.snap) &&
      layout.snap >= 0 &&
      layout.snap <= 1000
    );
  }
  function blank() {
    return { selection: [], groups: [], hidden: [], locked: [], solo: [], snap: 0 };
  }
  function picked(w, p) {
    if (!D.byId(w, p.selected)) return [];
    const ids = p.layout?.selection || [];
    return ids.includes(p.selected) ? ids.filter((id) => D.byId(w, id)) : [p.selected];
  }
  function choose(p, ids, active = ids.at(-1)) {
    const selection = unique(ids);
    if (!idsOk(selection)) throw Error('请选择有效的场景对象');
    p.selected = selection.includes(active) ? active : selection.at(-1) || 0;
    (p.layout ??= blank()).selection = selection;
    delete p.particle;
  }
  function visibility(w, p) {
    const view = p.layout;
    const hidden = new Set(view?.hidden);
    if (view?.solo.some((id) => D.byId(w, id)))
      for (const o of w.bodies) if (!view.solo.includes(o.id)) hidden.add(o.id);
    return hidden;
  }
  function toggle(p, kind, ids) {
    const view = (p.layout ??= blank());
    if (!idsOk(ids)) throw Error('对象编号有误');
    if (kind === 'show') {
      view.solo = [];
      view.hidden = [];
      return;
    }
    if (!ids.length) throw Error('请先选择对象');
    if (kind === 'solo') {
      view.solo =
        view.solo.length === ids.length && ids.every((i) => view.solo.includes(i))
          ? []
          : ids.slice();
      view.hidden = view.hidden.filter((i) => !ids.includes(i));
    } else if (kind === 'hidden' || kind === 'locked') {
      view[kind] = ids.every((i) => view[kind].includes(i))
        ? view[kind].filter((i) => !ids.includes(i))
        : unique([...view[kind], ...ids]);
      if (kind === 'hidden' && view.solo.length) view.solo = [];
    } else throw Error('无效编辑操作');
  }
  function addGroup(p, name, ids) {
    const view = (p.layout ??= blank());
    const groups = view.groups.concat({ name: name.trim(), ids: unique(ids) });
    if (!validLayout({ ...view, groups }))
      throw Error('请使用 1 至 28 字的不重复组名，最多保存 48 组');
    view.groups = groups;
  }
  function prune(p, w, removed = []) {
    const v = p.layout;
    if (!v) return;
    const keep = (id) => !removed.includes(id) && id < w.next;
    for (const k of ['selection', 'hidden', 'locked', 'solo']) v[k] = v[k].filter(keep);
    v.groups = v.groups.map((g) => ({ ...g, ids: g.ids.filter(keep) })).filter((g) => g.ids.length);
  }
  function closure(w, ids, options = {}) {
    if (!idsOk(ids) || !ids.length || ids.some((id) => !D.byId(w, id)))
      throw Error('请先选择当前场景中的对象');
    const selected = new Set(ids);
    const links = [
      ...(w.rods || []),
      ...(w.hinges || []),
      ...(w.pistons || []).map((s) => ({ a: s.cell, b: s.load })),
      ...(options.springs ? w.springs || [] : []),
    ];
    for (const id of selected)
      for (const link of links) {
        if (link.a === id) selected.add(link.b);
        if (link.b === id) selected.add(link.a);
      }
    if (options.meters)
      for (const m of w.bodies) if (m.k === 'meter' && selected.has(m.subject)) selected.add(m.id);
    return [...selected];
  }
  function editable(p, ids) {
    const locked = ids.filter((i) => p.layout?.locked.includes(i));
    if (locked.length) throw Error('对象 ' + locked.join('、') + ' 已锁定摆放，请在编辑面板解锁');
  }
  function origin(objects, active, mode, point) {
    if (mode === 'world') return zero();
    if (mode === 'cursor') {
      if (!validPoint(point)) throw Error('请先在视口设置放置点');
      return xyz(point);
    }
    if (mode === 'center')
      return times(
        objects.reduce((a, b) => offset(a, b), zero()),
        1 / objects.length,
      );
    return xyz(objects.find((o) => o.id === active) || objects[0]);
  }
  function snap(v, increment) {
    if (!increment) return xyz(v);
    const round = (n) => D.round(Math.round(n / increment) * increment);
    return V(round(v.x), round(v.y), round(v.z));
  }
  const dims = {
    board: ['length', 'width', 'thickness'],
    ball: ['radius'],
    wheel: ['radius', 'width'],
    box: ['length', 'width', 'height'],
  };
  function resize(o, scale) {
    if (['plane', 'meter'].includes(o.k)) return;
    if (!dims[o.k] || !D.isSI({ macro: true }, o))
      throw Error('尺寸缩放只支持宏观刚体、有限板和它们之间的距离');
    const patch = Object.fromEntries(dims[o.k].map((k) => [k, o[k] * scale]));
    // Do not silently change a manually specified mass.
    if (B.body(o)) B.apply(o, patch);
    else Object.assign(o, patch);
  }
  function transform(w, ids, options = {}) {
    const list = options.exact ? ids : closure(w, ids);
    const {
      translate = zero(),
      rotate = zero(),
      scale = 1,
      active = ids[0],
      pivot = 'active',
      point,
      base,
      rotateMotion = false,
    } = options;
    if (
      !list.length ||
      !validPoint(translate) ||
      !validPoint(rotate) ||
      !Number.isFinite(scale) ||
      scale <= 0 ||
      scale > 100
    )
      throw Error('检查平移量、角度和比例，比例范围为 0 至 100 且不能为 0');
    const at = new Set(list);
    const objects = list.map((id) => base?.find((o) => o.id === id) || D.byId(w, id));
    if (objects.some((o) => !o)) throw Error('场景中的选择已变化');
    if (scale !== 1 && w.pistons?.some((s) => at.has(s.cell) || at.has(s.load)))
      throw Error('缩放气缸前，请先在联动中分离负载');
    const center = origin(objects, active, pivot, point);
    const rotation = basis({ rx: rotate.x, ry: rotate.y, a: rotate.z }),
      R = (v) => B.world(rotation, v);
    const turning = rotate.x !== 0 || rotate.y !== 0 || rotate.z !== 0;
    const changed = objects.map((start) => {
      const o = { ...D.byId(w, start.id) };
      const position =
        !turning && scale === 1
          ? offset(start, translate)
          : offset(offset(center, translate), R(diff(start, center)), scale);
      if (!validPoint(position)) throw Error('变换会使物体超出位置范围');
      Object.assign(o, position);
      if (scale !== 1) resize(o, scale);
      if (turning || base) {
        const f = turning
          ? B.euler(B.turn(basis(start), R))
          : { rx: start.rx, ry: start.ry, a: start.a };
        Object.assign(o, f);
        if (M.isBall(o)) {
          const marker = R(V(start.mx, start.my, start.mz));
          Object.assign(o, { mx: marker.x, my: marker.y, mz: marker.z });
        }
        if (D.scale.composite(start))
          o.sites = D.scale.sites(start).map((s) => ({ ...s, r: R(s.r), v: R(s.v) }));
        if (start.angular) o.angular = R(start.angular);
        if (rotateMotion) {
          D.putV(o, R(D.vel(start)));
          if (M.isBody(o)) B.rotate(o, R(V(start.wx, start.wy, start.wz)));
        }
      }
      delete o.stepReading;
      delete o.lastGate;
      if (o.k === 'probe') o.inside = [];
      return o;
    });
    const next = {
      ...w,
      bodies: w.bodies.map((o) => (at.has(o.id) ? changed.find((b) => b.id === o.id) : o)),
    };
    if (scale !== 1)
      for (const k of ['rods', 'springs', 'hinges'])
        if (w[k])
          next[k] = w[k].map((s) =>
            !at.has(s.a) || !at.has(s.b)
              ? s
              : k === 'hinges'
                ? { ...s, anchorA: times(s.anchorA, scale), anchorB: times(s.anchorB, scale) }
                : { ...s, length: s.length * scale },
          );
    if (!M.valid(next) || !D.validParticles(next))
      throw Error('变换后尺寸、连接或质量超出可用范围，已保留原场景');
    const touches = (k) => k.split('/').some((i) => at.has(+i));
    next.pairs = Object.fromEntries(Object.entries(w.pairs).filter(([k]) => !touches(k)));
    if (w.rigidContacts) next.rigidContacts = w.rigidContacts.filter((k) => !touches(k));
    Object.assign(w, next);
    return list;
  }
  // Displace parallel copies far enough that the selected solids' projected
  // extents cannot intersect. Respect a user-specified offset, including overlap.
  function spacing(w, ids) {
    const g = M.geometry;
    const all = w.bodies.filter((o) => B.body(o) || o.k === 'board');
    const moving = all.filter((o) => ids.includes(o.id));
    if (!moving.length) return V(0, 1, 0);
    const bounds = (o) =>
      B.axes.map((axis, i) => {
        const center = o[['x', 'y', 'z'][i]],
          length = g.extent(g.shape(o), axis);
        return [center - length, center + length];
      });
    const parts = moving.map(bounds),
      others = all.map(bounds);
    const lowest = Math.min(...parts.map((s) => s[1][0])),
      highest = Math.max(...parts.map((s) => s[1][1]));
    const step = Math.max(1, Math.ceil((highest - lowest + 0.05) * 20) / 20);
    const overlaps = ([lo, hi], [left, right], d = 0) =>
      lo + d < right + 1e-7 && hi + d > left - 1e-7;
    const collision = (d) =>
      parts.some((a) =>
        others.some((b) => overlaps(a[0], b[0]) && overlaps(a[2], b[2]) && overlaps(a[1], b[1], d)),
      );
    for (let k = 1; k <= 48; k++)
      for (const sign of [1, -1]) {
        const d = sign * k * step;
        if (!collision(d) && ids.every((id) => validPoint(offset(D.byId(w, id), V(0, d, 0)))))
          return V(0, d, 0);
      }
    throw Error('附近无法自动放置，请填写副本平移量');
  }
  function duplicate(w, ids, delta, lookup = () => null) {
    if (!idsOk(ids) || !ids.length || ids.some((id) => !D.byId(w, id)))
      throw Error('请先选择要复制的对象');
    if (w.bodies.length + ids.length > 48) throw Error('没有足够的空位，单页最多 48 件对象');
    delta ??= spacing(w, ids);
    if (!validPoint(delta)) throw Error('复制偏移量无效');
    const next = structuredClone(w),
      table = new Map(),
      aliases = new Map();
    for (const id of ids) {
      const src = D.byId(w, id);
      const item = structuredClone(src);
      for (const k of [
        'id',
        'held',
        'uid',
        'born',
        'lastGate',
        'stepReading',
        'impacts',
        'latest',
        'createdFrame',
      ])
        delete item[k];
      item.origin = lookup(src) || item.origin || null;
      if (['timer', 'probe'].includes(item.k)) Object.assign(item, { hits: 0, lastSpeed: 0 });
      if (item.k === 'probe') {
        item.inside = [];
        if (item.meter) item.meter.start = 0;
      }
      if (item.k === 'meter') D.meter.reset(item);
      if (item.k === 'screen') item.hits = 0;
      if (item.k === 'beam') item.last = -1000;
      const pos = offset(src, delta);
      if (!validPoint(pos)) throw Error('副本超出位置范围');
      const o = D.add(next, src.k, { ...item, ...pos });
      table.set(id, o.id);
      const members = D.scale.members(o);
      D.scale.members(src).forEach((m, i) => aliases.set(m.uid, members[i].uid));
    }
    for (const [from, to] of table) {
      const copy = D.byId(next, to),
        src = D.byId(w, from);
      if (copy.k === 'meter') {
        copy.subject = table.get(src.subject) || 0;
        copy.reference = table.get(src.reference) || 0;
      }
      if (copy.spectralGas) copy.spectralGas.peer = table.get(D.pneumatics.Law.peer(src)) || 0;
      if (copy.k === 'cell' && table.has(src.feed) && D.byId(w, src.feed)?.k === 'm')
        D.fill(next, copy, D.byId(next, table.get(src.feed)));
    }
    for (const [id, peer] of Object.entries(w.targets || {}))
      if (aliases.has(id) && (peer === 'free' || aliases.has(peer)))
        next.targets[aliases.get(id)] = peer === 'free' ? 'free' : aliases.get(peer);
    for (const k of ['rods', 'springs', 'hinges'])
      for (const s of w[k] || [])
        if (table.has(s.a) && table.has(s.b))
          next[k].push({ ...structuredClone(s), a: table.get(s.a), b: table.get(s.b) });
    for (const s of w.pistons || [])
      if (table.has(s.cell) && table.has(s.load)) {
        const copy = { ...s, cell: table.get(s.cell), load: table.get(s.load) };
        D.pneumatics.reset(copy);
        next.pistons.push(copy);
      }
    if (w.chem) {
      for (const e of w.chem.edges)
        if (table.has(e.a) && table.has(e.b)) {
          const a = table.get(e.a),
            b = table.get(e.b);
          next.chem.edges.push({ a: Math.min(a, b), b: Math.max(a, b), since: w.frame });
        }
      D.reconcileChem(next);
    }
    D.meter.reconcile(next);
    if (!D.validParticles(next) || !D.meter.valid(next) || !M.valid(next))
      throw Error('副本的连接或物性无效，原场景保持不变');
    Object.assign(w, next);
    return table;
  }
  // Copy-on-write layout and physics edits use the same history. Undoing a
  // run restores the precise timeline cursor as well as the objects.
  class History {
    constructor(limit = 20) {
      this.limit = limit;
      this.back = [];
      this.forward = [];
    }
    accept(saved) {
      this.back.push(saved);
      if (this.back.length > this.limit) this.back.shift();
      this.forward.length = 0;
    }
    go(current, reverse = false) {
      const [from, to] = reverse ? [this.forward, this.back] : [this.back, this.forward];
      if (!from.length) return null;
      to.push(structuredClone(current));
      return from.pop();
    }
  }
  return {
    blank,
    framePaths,
    validLayout,
    picked,
    choose,
    visibility,
    toggle,
    addGroup,
    prune,
    closure,
    editable,
    origin,
    snap,
    transform,
    spacing,
    duplicate,
    History,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveSceneEdit;
