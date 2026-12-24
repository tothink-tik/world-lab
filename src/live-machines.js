'use strict';
// Construction tools operate on the exact same objects and connectors as the editor.
const LiveMachines = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const P = node ? require('./physics.js') : WorldPhysics;
  const N = node ? require('./live-notebook.js') : LiveNotebook;
  const Profiles = node ? require('./live-profiles.js') : LiveProfiles;
  const { body: B, geometry: G, structure: S } = D.macro;
  const { V, offset, basis, diff } = P;
  const pose = (q, f) => B.euler(B.turn(q, f));
  function seat(ramp, half, point) {
    if (!ramp) return point || V(0, 0, 1.25);
    const { i, n } = basis(ramp);
    return offset(
      offset(ramp, n, (ramp.thickness || 0) / 2),
      i,
      Math.sign(i.z) * Math.max(0, (ramp.length || 0) / 2 - half - 0.15),
    );
  }
  function addVehicle(w, ramp = null, point, settings = {}) {
    const {
      speed = ramp?.k === 'board' ? 0 : 9,
      limit = ramp?.k === 'board' ? 0 : 0.42,
      mass = 3.2,
    } = settings;
    const next = N.snapshot(w);
    if (!D.macro.enable(next)) throw Error('请在新分页中放置宏观装置');
    const q = basis(ramp || B.flat),
      origin = seat(ramp, 0.68, point);
    const at = (x, y, z) => ({ ...offset(origin, B.world(q, V(x, y, z))), ...B.euler(q) });
    const chassis = D.add(next, 'box', {
      ...at(0, 0, 0.365),
      length: 1.3,
      width: 0.58,
      height: 0.21,
      massKg: mass,
      mu: 0.4,
      rest: 0.05,
    });
    for (const x of [-0.46, 0.46])
      for (const y of [-0.4, 0.4]) {
        const wheel = D.add(next, 'wheel', {
          ...at(x, y, 0.22),
          radius: 0.22,
          width: 0.145,
          massKg: 0.42,
          mu: 0.85,
          rest: 0.08,
        });
        B.connect(next, chassis.id, wheel.id, { speed, limit });
      }
    if (!D.macro.valid(next)) throw Error('请检查车体参数和转轴数量');
    Object.assign(w, next);
    return chassis;
  }
  function forecastScene() {
    const w = D.blank();
    D.macro.enable(w);
    const b = D.add(w, 'ball', { z: 2 });
    D.add(w, 'plane', { ry: 0, z: 0, mu: 0.42 });
    D.add(w, 'meter', {
      x: 1.35,
      y: 0.1,
      z: 1.65,
      subject: b.id,
      channel: 'vz',
      threshold: 0,
      edge: 'rising',
    });
    for (const at of [10, 22])
      w.triggers.push({
        when: 'clock',
        at,
        action: 'pause',
        target: 0,
        source: 0,
        value: 0,
        done: false,
      });
    return w;
  }
  function spinScene() {
    const w = D.blank();
    D.macro.enable(w);
    w.macro.gravity = 0;
    const params = { z: 1.15, mu: 0, rest: 1 };
    const box = D.add(w, 'box', {
      ...params,
      x: -1.8,
      y: 0,
      vx: 1,
      massKg: 2,
      length: 0.6,
      width: 0.6,
      height: 0.6,
    });
    D.add(w, 'ball', { ...params, x: 1.8, y: 0.2, vx: -1, massKg: 1, radius: 0.2 });
    D.add(w, 'meter', {
      x: -1.4,
      y: 0.2,
      z: 2.25,
      subject: box.id,
      channel: 'angularSpeed',
      threshold: 1,
      edge: 'rising',
    });
    return w;
  }
  function driveScene() {
    const w = D.blank();
    addVehicle(w, null, V(-2.35, 0, 0));
    D.add(w, 'plane', { x: 0, y: 0, z: 0, ry: 0, rest: 0, mu: 0.82, separate: 'allow' });
    for (const x of [-0.55, 1.35])
      D.add(w, 'timer', { x, y: 0, z: 0.365, rad: 0.21, direction: 'positive' });
    D.add(w, 'meter', { x: -2.9, y: 1, z: 0.96, channel: 'speed', subject: 1, threshold: 1.7 });
    return w;
  }
  function tuneMotor(w, id, values, all = false) {
    const group = all ? S.component(w, id).map((o) => o.id) : [id];
    const hinges = (w.hinges || []).filter((s) => group.includes(s.b) || group.includes(s.a));
    if (!hinges.length) throw Error('请先选择有转轴的部件');
    const next = { ...w };
    for (const s of hinges) B.connect(next, s.a, s.b, values);
    w.hinges = next.hinges;
    return hinges.length;
  }
  // A stored structure is at rest, in the local frame of its support. Only
  // intrinsic parameters are copied. Contacts, transient forces and IDs are reset.
  const fields = [
    'massKg',
    'radius',
    'height',
    'length',
    'width',
    'mu',
    'rest',
    'cd',
    'fx',
    'fy',
    'fz',
    'tx',
    'ty',
    'tz',
    'pin',
    'cartPart',
    'material',
    'massMode',
    'profile',
    'rho',
  ];
  const copyParams = (b) =>
    Object.fromEntries(
      fields
        .filter((k) => Object.hasOwn(b, k))
        .map((k) => [k, k === 'profile' ? Profiles.restore(b[k]) : b[k]]),
    );
  function collectStructure(w, id, name) {
    if (!B.body(D.byId(w, id))) throw Error('先在场景中选一个宏观运动体');
    const group = S.component(w, id, true);
    const ids = new Map(group.map((b, i) => [b.id, i + 1]));
    const support = S.surfaces(w).find(({ touching }) => touching.some((i) => ids.has(i)));
    const frame = basis(support?.o || B.flat);
    const local = group.map((b) => ({
      k: b.k,
      ...B.toLocal(frame, diff(b, group[0])),
      ...pose(basis(b), (v) => B.toLocal(frame, v)),
      ...copyParams(b),
    }));
    const bounds = ['x', 'y', 'z'].map((k, j) => {
      const half = local.map((b) => G.extent(G.shape(b), B.axes[j]));
      const min = Math.min(...local.map((b, i) => b[k] - half[i]));
      const max = Math.max(...local.map((b, i) => b[k] + half[i]));
      return j === 2 ? min : (min + max) / 2;
    });
    for (const b of local) Object.assign(b, diff(b, V(...bounds)));
    const links = (items) =>
      (items || [])
        .filter((s) => ids.has(s.a) && ids.has(s.b))
        .map((s) => ({ ...s, a: ids.get(s.a), b: ids.get(s.b) }));
    return {
      name: String(name).trim().slice(0, 30) || '自制结构',
      selected: ids.get(id),
      balls: local,
      rods: links(w.rods),
      springs: links(w.springs),
      hinges: links(w.hinges),
    };
  }
  function placeStructure(w, sample, ramp, point) {
    if (
      !Array.isArray(sample?.balls) ||
      !sample.balls.length ||
      !Array.isArray(sample.rods) ||
      !Array.isArray(sample.springs) ||
      !Array.isArray(sample.hinges || []) ||
      !Number.isInteger(sample.selected) ||
      sample.selected < 1 ||
      sample.selected > sample.balls.length
    )
      throw Error('结构样本无效');
    if (
      sample.balls.length + w.bodies.length > 48 ||
      sample.rods.length + (w.rods?.length || 0) > 96 ||
      sample.springs.length + (w.springs?.length || 0) > 48 ||
      (sample.hinges?.length || 0) + (w.hinges?.length || 0) > 48
    )
      throw Error('本页剩余对象或连接数量不足');
    const next = N.snapshot(w);
    if (!D.macro.enable(next)) throw Error('旧版碰撞球使用微观单位，请新建宏观实验页');
    const frame = basis(ramp || B.flat);
    const items = sample.balls.map((b) => ({ k: 'ball', ...B.flat, ...b }));
    if (
      items.some(
        (b) =>
          !['ball', 'box', 'wheel'].includes(b.k) ||
          ![b.rx, b.ry, b.a, b.x, b.y, b.z].every(Number.isFinite),
      )
    )
      throw Error('结构类型或方向无效');
    const half = Math.max(...items.map((b) => Math.abs(b.x) + G.extent(G.shape(b), B.axes[0])));
    const origin = seat(ramp, half, point),
      ids = new Map();
    for (const [k, b] of items.entries()) {
      const pos = offset(origin, B.world(frame, b));
      if (
        typeof b.pin !== 'boolean' ||
        ![pos.x, pos.y, pos.z].every((x) => Number.isFinite(x) && Math.abs(x) <= D.positionLimit)
      )
        throw Error('结构位置无效');
      const o = D.add(next, b.k, {
        ...pos,
        ...pose(basis(b), (v) => B.world(frame, v)),
        ...copyParams(b),
      });
      ids.set(k + 1, o.id);
    }
    for (const s of sample.rods)
      (next.rods ??= []).push({ a: ids.get(s.a), b: ids.get(s.b), length: s.length });
    for (const s of sample.springs) D.macro.coupling.connect(next, ids.get(s.a), ids.get(s.b), s);
    for (const s of sample.hinges || [])
      (next.hinges ??= []).push({ ...s, a: ids.get(s.a), b: ids.get(s.b) });
    if (!D.macro.valid(next)) throw Error('结构参数无效，请检查尺寸、质量与连接');
    Object.assign(w, next);
    return D.byId(w, ids.get(sample.selected));
  }
  return {
    addVehicle,
    driveScene,
    forecastScene,
    spinScene,
    tuneMotor,
    collectStructure,
    placeStructure,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveMachines;
