'use strict';
// SI body properties shared by the live solver, editor, notebook and API.
// Contact coefficients here are editable scenario presets, not measured pairs.
const MacroBody = (() => {
  const P = typeof module === 'object' && module.exports ? require('./physics.js') : WorldPhysics;
  const { V, diff, offset, times, inner, norm, unit, cross, basis } = P;
  const zero = () => V(0, 0, 0);
  const flat = { rx: 0, ry: 0, a: 0 };
  const axes = [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)];
  const fixed = (o) => !!(o.pin || o.held);
  const rigid = (o) => o?.k === 'box' || o?.k === 'wheel';
  const body = (o) => (o?.k === 'ball' || rigid(o)) && o.massKg !== undefined;
  const labels = { ball: '球', box: '方块', wheel: '车轮', board: '有限板', plane: '平面' };
  const name = (b) => (labels[b.k] || '物体') + ' ' + b.id;
  const speed = (o) => (fixed(o) ? zero() : V(o.vx, o.vy, o.vz));
  const spin = (o) => (fixed(o) ? zero() : V(o.wx, o.wy, o.wz));
  const put = (o, v) => {
    o.vx = v.x;
    o.vy = v.y;
    o.vz = v.z;
  };
  const rotate = (o, v) => {
    o.wx = v.x;
    o.wy = v.y;
    o.wz = v.z;
  };
  // The solver, the inspector and intervention trials share this mixing rule.
  function contactLaw(a, b) {
    return { rest: Math.min(a.rest, b.rest), mu: Math.sqrt(a.mu * b.mu) };
  }
  const materials = Object.freeze({
    wood: { name: '木质', rho: 600, rest: 0.36, mu: 0.46, color: '#dba66c' },
    alloy: { name: '铝质', rho: 2700, rest: 0.44, mu: 0.29, color: '#99c8e1' },
    steel: { name: '钢质', rho: 7850, rest: 0.55, mu: 0.2, color: '#9aaaba' },
    rubber: { name: '橡胶', rho: 1100, rest: 0.74, mu: 0.92, color: '#72839c' },
    foam: { name: '泡沫', rho: 38, rest: 0.12, mu: 0.58, color: '#c4e9df' },
    ice: { name: '冰面', rho: 917, rest: 0.24, mu: 0.045, color: '#70ddff' },
  });
  const materialNames = Object.fromEntries([
    ['custom', '自定义'],
    ...Object.entries(materials).map(([k, v]) => [k, v.name]),
  ]);
  const defaults = {
    box: { length: 0.8, width: 0.52, height: 0.36, massKg: 2, mu: 0.46, rest: 0.25, cd: 1.05 },
    wheel: { radius: 0.31, width: 0.16, massKg: 1, mu: 0.84, rest: 0.12, cd: 0.85 },
  };
  function dimensions(o) {
    if (o.k === 'box') return [o.length / 2, o.width / 2, o.height / 2];
    if (o.k === 'board') return [o.length / 2, o.width / 2, o.thickness / 2];
    return [o.radius, o.k === 'wheel' ? o.width / 2 : o.radius, o.radius];
  }
  function volume(o) {
    if (o.k === 'box') return o.length * o.width * o.height;
    if (o.k === 'wheel') return Math.PI * o.radius ** 2 * o.width;
    return (4 * Math.PI * o.radius ** 3) / 3;
  }
  function extent(o) {
    if (o.k === 'ball') return o.radius;
    if (o.k === 'wheel') return Math.hypot(o.radius, o.width / 2);
    return Math.hypot(...dimensions(o));
  }
  // The local Y direction is the cylinder's axle.
  function moments(o) {
    const m = o.massKg;
    if (o.k === 'box') {
      const a = o.length ** 2,
        b = o.width ** 2,
        c = o.height ** 2;
      return V((m * (b + c)) / 12, (m * (a + c)) / 12, (m * (a + b)) / 12);
    }
    if (o.k === 'wheel') {
      const t = (m * (3 * o.radius ** 2 + o.width ** 2)) / 12;
      return V(t, (m * o.radius ** 2) / 2, t);
    }
    const I = 0.4 * m * o.radius ** 2;
    return V(I, I, I);
  }
  function toLocal(q, v) {
    return V(inner(q.i, v), inner(q.j, v), inner(q.n, v));
  }
  function world(q, v) {
    return V(
      q.i.x * v.x + q.j.x * v.y + q.n.x * v.z,
      q.i.y * v.x + q.j.y * v.y + q.n.y * v.z,
      q.i.z * v.x + q.j.z * v.y + q.n.z * v.z,
    );
  }
  function transform(q, d, v) {
    const x = inner(q.i, v) * d.x,
      y = inner(q.j, v) * d.y,
      z = inner(q.n, v) * d.z;
    return V(
      q.i.x * x + q.j.x * y + q.n.x * z,
      q.i.y * x + q.j.y * y + q.n.y * z,
      q.i.z * x + q.j.z * y + q.n.z * z,
    );
  }
  const inverseMoments = (I) => V(1 / I.x, 1 / I.y, 1 / I.z);
  function rotational(o) {
    if (fixed(o)) return 0;
    if (o.k === 'ball') return 0.2 * o.massKg * o.radius ** 2 * (o.wx ** 2 + o.wy ** 2 + o.wz ** 2);
    const v = spin(o);
    return 0.5 * inner(v, transform(basis(o), moments(o), v));
  }
  function area(o, flow) {
    if (o.k === 'ball') return Math.PI * o.radius ** 2;
    const d = toLocal(basis(o), unit(flow));
    if (o.k === 'wheel')
      return (
        Math.PI * o.radius ** 2 * Math.abs(d.y) + 2 * o.radius * o.width * Math.hypot(d.x, d.z)
      );
    return (
      Math.abs(d.x) * o.width * o.height +
      Math.abs(d.y) * o.length * o.height +
      Math.abs(d.z) * o.width * o.length
    );
  }
  function euler(q) {
    const scale = 180 / Math.PI,
      c = Math.hypot(q.i.x, q.i.y);
    return {
      rx: c > 1e-10 ? scale * Math.atan2(q.j.z, q.n.z) || 0 : 0,
      ry: scale * Math.atan2(-q.i.z, c) || 0,
      a: scale * (c > 1e-10 ? Math.atan2(q.i.y, q.i.x) : Math.atan2(-q.j.x, q.j.y)) || 0,
    };
  }
  function rotation(omega, dt) {
    const speed = norm(omega);
    if (speed < 1e-14) return (v) => v;
    const axis = times(omega, 1 / speed),
      c = Math.cos(speed * dt),
      s = Math.sin(speed * dt);
    return (v) => offset(offset(times(v, c), cross(axis, v), s), axis, inner(axis, v) * (1 - c));
  }
  function turn(q, R) {
    const i = unit(R(q.i)),
      n = unit(cross(i, R(q.j)));
    return { i, j: cross(n, i), n };
  }
  function reorient(o, before, after) {
    const vector = (v) => world(after, toLocal(before, v));
    if (rigid(o)) Object.assign(o, euler(turn(basis(o), vector)));
    if (o.k === 'ball') {
      const m = vector(V(o.mx, o.my, o.mz));
      o.mx = m.x;
      o.my = m.y;
      o.mz = m.z;
    }
  }
  function apply(o, patch) {
    const next = { ...o };
    if (Object.hasOwn(patch, 'material')) {
      if (!Object.hasOwn(materialNames, patch.material)) throw Error('未知材料');
      const material = materials[patch.material];
      if (material) {
        next.mu = material.mu;
        next.rest = material.rest;
        if (body(o)) {
          next.rho = material.rho;
          next.massMode = 'density';
        }
      }
    }
    Object.assign(next, patch);
    if (body(next)) {
      if (Object.hasOwn(patch, 'massKg') && !patch.massMode) next.massMode = 'manual';
      if (Object.hasOwn(patch, 'rho') && !patch.massMode && !Object.hasOwn(patch, 'massKg'))
        next.massMode = 'density';
      if (next.massMode === 'density') {
        next.rho ??= o.massKg / volume(o);
        next.massKg = next.rho * volume(next);
      }
      if (!Number.isFinite(next.massKg) || next.massKg < 0.001 || next.massKg > 1e6)
        throw Error('当前尺寸与密度对应质量超出 0.001 至 10⁶ kg，请改变尺寸或设置手动质量');
    }
    if (next.material && next.material !== 'custom') {
      const m = materials[next.material];
      if (!m || m.mu !== next.mu || m.rest !== next.rest || (body(next) && next.rho !== m.rho))
        next.material = 'custom';
    }
    if (patch.material && patch.material !== 'custom' && !patch.profile) {
      delete next.profile;
      delete o.profile;
    }
    Object.assign(o, next);
    return o;
  }
  function valid(o) {
    if (o.material !== undefined && !Object.hasOwn(materialNames, o.material)) return false;
    if (!body(o)) return !rigid(o);
    if (o.massMode !== undefined && !['manual', 'density'].includes(o.massMode)) return false;
    if (o.rho !== undefined && (!Number.isFinite(o.rho) || o.rho <= 0 || o.rho > 1e9)) return false;
    if (
      o.massMode === 'density' &&
      (!o.rho || Math.abs(o.massKg - volume(o) * o.rho) > 1e-8 * o.massKg)
    )
      return false;
    if (rigid(o) && !dimensions(o).every((x) => Number.isFinite(x) && x >= 0.005 && x <= 50))
      return false;
    if (o.k === 'wheel' && o.radius < 0.01) return false;
    return ['tx', 'ty', 'tz'].every(
      (k) => o[k] === undefined || (Number.isFinite(o[k]) && Math.abs(o[k]) <= 1e5),
    );
  }
  function bearing(w, s) {
    const a = w.bodies.find((o) => o.id === s.a),
      b = w.bodies.find((o) => o.id === s.b);
    if (!rigid(a) || !rigid(b) || a === b) throw Error('转轴连接两个不同的方块或车轮');
    return { a, b, s };
  }
  const between = (s, a, b) => (s.a === a && s.b === b) || (s.a === b && s.b === a);
  const hinges = (w) => (w.hinges || []).map((s) => bearing(w, s));
  function validHinges(w) {
    if (w.hinges === undefined) return true;
    if (!Array.isArray(w.hinges) || w.hinges.length > 48) return false;
    const seen = new Set();
    for (const s of w.hinges) {
      if (!s || typeof s !== 'object') return false;
      try {
        bearing(w, s);
      } catch {
        return false;
      }
      const id = [s.a, s.b].sort().join('/');
      if (
        seen.has(id) ||
        [...(w.rods || []), ...(w.springs || [])].some((r) => between(r, s.a, s.b))
      )
        return false;
      seen.add(id);
      for (const v of [s.anchorA, s.anchorB, s.axisA, s.axisB])
        if (!v || ![v.x, v.y, v.z].every((x) => Number.isFinite(x) && Math.abs(x) <= 1000))
          return false;
      if (
        Math.abs(norm(s.axisA) - 1) > 1e-6 ||
        Math.abs(norm(s.axisB) - 1) > 1e-6 ||
        !Number.isFinite(s.speed) ||
        Math.abs(s.speed) > 1000 ||
        !Number.isFinite(s.limit) ||
        s.limit < 0 ||
        s.limit > 1e5 ||
        !Number.isFinite(s.damping) ||
        s.damping < 0 ||
        s.damping > 1e4
      )
        return false;
    }
    return true;
  }
  function connect(w, a, b, settings = {}) {
    const prev = (w.hinges || []).find((s) => between(s, a, b));
    const list = (w.hinges || []).filter((s) => !between(s, a, b));
    if (settings) {
      const { a: left, b: right } = bearing(w, { a, b });
      const A = basis(left),
        B = basis(right);
      const pivot = settings.pivot || P.xyz(right);
      const axis = unit(settings.axis || B.j);
      const anchors =
        prev && prev.a === a && !settings.axis && !settings.pivot
          ? prev
          : {
              anchorA: toLocal(A, diff(pivot, left)),
              anchorB: toLocal(B, diff(pivot, right)),
              axisA: toLocal(A, axis),
              axisB: toLocal(B, axis),
            };
      list.push({
        a,
        b,
        anchorA: anchors.anchorA,
        anchorB: anchors.anchorB,
        axisA: anchors.axisA,
        axisB: anchors.axisB,
        speed: settings.speed ?? prev?.speed ?? 0,
        limit: settings.limit ?? prev?.limit ?? 0,
        damping: settings.damping ?? prev?.damping ?? 0,
      });
    }
    if (!validHinges({ ...w, hinges: list }))
      throw Error('检查轴向、电机限矩与阻尼。请先解除同一对物体上的杆或弹簧');
    w.hinges = list;
  }
  function jointRead({ a, b, s }) {
    const A = basis(a),
      B = basis(b);
    const axis = unit(world(A, s.axisA));
    const axisB = unit(world(B, s.axisB));
    const left = offset(a, world(A, s.anchorA)),
      right = offset(b, world(B, s.anchorB));
    const rate = inner(diff(spin(b), spin(a)), axis);
    return {
      a: a.id,
      b: b.id,
      pivot: left,
      other: right,
      axis,
      rate,
      error: norm(diff(left, right)),
      misalignment: norm(diff(axis, axisB)),
    };
  }
  return {
    zero,
    flat,
    axes,
    rigid,
    body,
    name,
    fixed,
    speed,
    spin,
    put,
    rotate,
    materials,
    contactLaw,
    materialNames,
    defaults,
    dimensions,
    volume,
    extent,
    moments,
    toLocal,
    world,
    transform,
    inverseMoments,
    rotational,
    area,
    euler,
    rotation,
    turn,
    reorient,
    apply,
    valid,
    between,
    hinges,
    connect,
    validHinges,
    jointRead,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = MacroBody;
