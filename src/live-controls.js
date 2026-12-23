'use strict';
// The simulation and its control panel share this schema and numerical solver.
const LiveControls = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const N = node ? require('./live-notebook.js') : LiveNotebook;
  const P = node ? require('./physics.js') : WorldPhysics;
  const A = D.scale;
  const axes = ['x', 'y', 'z'],
    speeds = ['vx', 'vy', 'vz'],
    angles = ['rx', 'ry', 'a'];
  const number = (name, min, max, unit = '', step = 0.01) => ({
    type: 'number',
    name,
    min,
    max,
    unit,
    step,
  });
  const flag = (name) => ({ type: 'checkbox', name });
  const menu = (name, choices) => ({ type: 'select', name, choices });
  const rules = {
    electric: number('电荷作用', 0, 2, '×'),
    cross: number('跨组作用', 0, 1, '×'),
    exchange: flag('允许竞争重配'),
    strength: number('双氢势', 0, 1.6, '×'),
    field: number('电场 X', -1, 1, 'V/Å'),
    fieldY: number('电场 Y', -1, 1, 'V/Å'),
    fieldZ: number('电场 Z', -1, 1, 'V/Å'),
    gravity: number('微观重力 −Z', -10, 10, 'Å/fs²', 0.001),
    cooling: number('俘获耗散', 0, 1, 'fs⁻¹'),
    damping: number('双氢耗散', 0, 0.15, 'fs⁻¹', 0.005),
  };
  const macroRules = {
    gravity: number('重力 −Z', -10000, 10000, 'm/s²', 0.1),
    gx: number('重力 X', -10000, 10000, 'm/s²'),
    gy: number('重力 Y', -10000, 10000, 'm/s²'),
    air: number('空气密度', 0, 10000, 'kg/m³'),
    windX: number('风速 X', -10000, 10000, 'm/s'),
    windY: number('风速 Y', -10000, 10000, 'm/s'),
    windZ: number('风速 Z', -10000, 10000, 'm/s'),
  };
  const sphere = {
    massKg: number('质量', 0.001, 1e6, 'kg', 0.1),
    radius: number('半径', 0.01, 100, 'm'),
    rest: number('恢复系数', 0, 1),
    mu: number('摩擦系数', 0, 2),
    cd: number('阻力系数', 0, 5),
    ...Object.fromEntries(
      axes.map((a) => ['f' + a, number('持续外力 ' + a.toUpperCase(), -1e5, 1e5, 'N', 0.1)]),
    ),
    ...Object.fromEntries(
      axes.map((a) => ['w' + a, number('角速度 ' + a.toUpperCase(), -10000, 10000, 'rad/s', 0.1)]),
    ),
  };
  const specific = {
    m: { bond: number('键长', 0.28, 2.5, 'Å'), rv: number('伸缩速度', -1, 1, 'Å/fs') },
    plane: {
      solid: menu('运动接触', { bounce: '碰撞反弹', stick: '吸附固定', pass: '允许穿过' }),
      separate: menu('跨面作用', { allow: '允许作用', block: '隔离' }),
      light: menu('光路', { mirror: '反射', absorb: '吸收', transmit: '透射' }),
      rest: number('恢复系数', 0, 1),
      mu: number('切向损失', 0, 1),
    },
    beam: {
      on: flag('光源开启'),
      energy: number('光子能量', 0.1, 25, 'eV', 0.1),
      period: number('脉冲间隔', 0.5, 12, 'fs', 0.1),
    },
    gate: { aperture: number('通光半径', 0.04, 0.8, 'Å') },
    ball: {
      massScale: number('模拟质量', 0.1, 1e5, 'eV·fs²/Å²', 0.1),
      radius: number('球半径', 0.1, 0.8, 'Å'),
    },
    probe: { rad: number('探测半径', 0.1, 4, 'Å') },
    timer: {
      rad: number('门半径', 0.01, 100, 'm', 0.05),
      direction: menu('计数方向', { both: '双向', positive: '沿法向', negative: '逆法向' }),
    },
    cell: {
      intake: flag('自动取样'),
      amount: number('气量', 1, 40, 'mmol', 0.1),
      volume: number('当前容积', 0.5, 3, 'L'),
      target: number('目标容积', 0.5, 3, 'L'),
      water: number('用水量', 0, 2, 'kg', 0.05),
    },
  };
  const keyOf = (o, uid) =>
    uid ? 'p:' + uid : !o ? '' : D.charge(o) ? 'p:' + A.identity(o) : 'o:' + o.id;
  const nameOf = (p) => D.labels[p.k] + ' ' + p.uid;
  function resolve(w, key) {
    if (key === 'macro' && w.macro)
      return { key, label: '宏观环境', data: w.macro, schema: macroRules };
    if (key === 'world')
      return {
        key,
        label: '世界规则',
        data: { cross: 0, exchange: false, fieldY: 0, fieldZ: 0, ...w.rules },
        schema: rules,
      };
    const p = key.startsWith('p:') ? A.find(w, key.slice(2)) : null;
    const host = p?.host || (key.startsWith('o:') ? D.byId(w, Number(key.slice(2))) : null);
    if (!host || key !== keyOf(host, p?.uid)) return null;
    const k = p?.k || host.k,
      si = D.isSI(w, host);
    const data = { ...(p?.state || host) },
      schema = {};
    for (const a of axes)
      schema[a] = number(
        '位置 ' + a.toUpperCase(),
        -D.positionLimit,
        D.positionLimit,
        si ? 'm' : 'Å',
        0.05,
      );
    if (D.mobile(host)) {
      for (const a of speeds)
        schema[a] = number(
          '速度 ' + a[1].toUpperCase(),
          si ? -1000 : -6,
          si ? 1000 : 6,
          si ? 'm/s' : 'Å/fs',
        );
      if (!p || p.index < 0) schema.pin = flag('固定位置');
    }
    if (!['p', 'e', 'h', 'ball'].includes(k))
      for (const [i, a] of angles.entries())
        schema[a] = number('旋转 ' + 'XYZ'[i], -360, 360, '°', 1);
    Object.assign(schema, D.macro.isBall(host) ? sphere : specific[k]);
    if (si && k === 'probe') schema.rad = number('探测半径', 0.01, 100, 'm');
    if (si && k === 'plane') schema.mu = number('摩擦系数', 0, 1);
    if (k === 'ball' && !si) data.massScale = D.mass(host);
    if (k === 'cell') {
      const feeds = { none: '未取样' };
      for (const b of w.bodies) if (b.k === 'm') feeds[b.id] = 'H₂ ' + b.id;
      if (host.feed && !feeds[host.feed]) feeds[host.feed] = '已取样 H₂ ' + host.feed;
      data.feed = host.feed ? String(host.feed) : 'none';
      schema.feed = menu('样本来源', feeds);
    }
    if (p) {
      data.owner = p.state.owner || '';
      data.partner = D.targetOf(w, p.uid);
      const choices = { auto: '自动配对', free: '保持自由' };
      for (const peer of A.list(w))
        if (peer.k !== k) choices[peer.uid] = nameOf(peer) + (peer.partner ? ' · 已束缚' : '');
      schema.partner = menu('配对目标', choices);
      schema.owner = { name: '所属方', type: 'text' };
    }
    return { key, k, p, host, data, schema, label: p ? nameOf(p) : D.labels[k] + ' ' + host.id };
  }
  function targets(w) {
    const all = [];
    for (const host of w.bodies) {
      if (!D.charge(host)) all.push([keyOf(host), D.labels[host.k] + ' ' + host.id]);
      for (const p of A.members(host))
        all.push([
          keyOf(host, p.uid),
          nameOf(p) + (p.index < 0 ? '' : `  ·  ${D.symbols[host.k]} ${host.id}`),
        ]);
    }
    return all;
  }
  const scalar = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  function parse(spec, raw) {
    if (!spec) throw Error('对象已变化，请检查待填参数');
    if (spec.type === 'number') {
      const value = Number(raw);
      if (
        !scalar.test(String(raw).trim()) ||
        !Number.isFinite(value) ||
        value < spec.min ||
        value > spec.max
      )
        throw Error(`${spec.name} 需在 ${spec.min} 至 ${spec.max} ${spec.unit} 之间`);
      return value;
    }
    if (spec.type === 'checkbox' && typeof raw === 'boolean') return raw;
    if (spec.type === 'select' && typeof raw === 'string' && Object.hasOwn(spec.choices, raw))
      return raw;
    if (spec.type === 'text' && typeof raw === 'string' && A.validGroup(raw)) return raw.trim();
    throw Error(spec.name + ' 填写无效');
  }
  const aliases = {
    p: 'p',
    'p+': 'p',
    'p⁺': 'p',
    e: 'e',
    'e-': 'e',
    'e⁻': 'e',
    h: 'h',
    h2: 'm',
    'h₂': 'm',
    m: 'm',
    ...Object.fromEntries(Object.entries(D.labels).map(([k, v]) => [v, k])),
  };
  function parseRows(text = '', si = true) {
    const rows = [];
    const lines = text.trim().split(/\r?\n/);
    if (lines.length > 49) throw Error('每页最多 48 件对象');
    for (const [i, line] of lines.entries()) {
      if (!line.trim()) continue;
      const parts = line
        .trim()
        .toLowerCase()
        .split(/ *[,，\t] *| +/);
      const type = parts.shift();
      if (!i && ['类型', 'type', 'kind'].includes(type)) continue;
      const k = Object.hasOwn(aliases, type) ? aliases[type] : type;
      const moving = D.mobile({ k });
      if (
        !Object.hasOwn(D.labels, k) ||
        !(
          parts.length === 3 ||
          (moving && parts.length === 6) ||
          (si && k === 'ball' && parts.length === 7)
        )
      )
        throw Error(`第 ${i + 1} 行请填类型和三轴位置，运动物体可再填三轴速度`);
      const data = {};
      try {
        [...axes, ...(moving ? speeds : [])].forEach((key, j) => {
          const limit = j < 3 ? D.positionLimit : si && k === 'ball' ? 1000 : 6;
          data[key] = parse(number(key, -limit, limit), parts[j] ?? 0);
        });
        if (parts.length === 7) data.massKg = parse(sphere.massKg, parts[6]);
      } catch (e) {
        throw Error(`第 ${i + 1} 行 · ${e.message}`);
      }
      rows.push({ k, data });
    }
    if (text.trim() && !rows.length) throw Error('请在表头下填写对象数据');
    return rows;
  }
  function clearTimers(w, id) {
    for (const k of Object.keys(w.pairs)) if (k.split('/').includes(String(id))) delete w.pairs[k];
  }
  function editObject(w, o, values) {
    const { feed, ...attrs } = values;
    if ((attrs.pin ?? o.pin) && speeds.some((k) => attrs[k]))
      throw Error('请先解除固定，或在同一批中取消固定');
    Object.assign(o, attrs);
    if (D.macro.isBall(o) && axes.some((key) => key in attrs)) delete o.lastGate;
    if (D.macro.isBall(o) && (attrs.pin ?? o.pin)) {
      if (attrs.wx || attrs.wy || attrs.wz) throw Error('请先解除固定，再设置角速度');
      Object.assign(o, { wx: 0, wy: 0, wz: 0 });
    }
    if (attrs.pin === true) D.putV(o, P.V(0, 0, 0));
    if (angles.some((a) => Object.hasOwn(attrs, a))) D.steer(o);
    if (attrs.on === true) o.last = -1000;
    if (feed === 'none') {
      o.feed = null;
      o.origin = null;
      o.custom = false;
      if (!Object.hasOwn(attrs, 'intake')) o.intake = false;
    } else if (feed && Number(feed) !== o.feed) D.fill(w, o, D.byId(w, Number(feed)));
    if (o.k === 'plane') w.pairs = {};
    else if (D.mobile(o)) clearTimers(w, o.id);
  }
  // Resolve permanent particle IDs on the current frame, never by their row index.
  function prepare(world, patches = {}, text = '', orbit = null) {
    const w = N.snapshot(world),
      added = [],
      changes = [],
      plans = [],
      pairings = new Map();
    const rows = parseRows(text, !w.bodies.some((o) => o.k === 'ball' && !D.macro.isBall(o)));
    if (rows.some((r) => r.k === 'ball' || r.k === 'timer') && !D.macro.enable(w) &&
        rows.some((r) => r.k === 'timer'))
      throw Error('旧版碰撞球使用微观单位，请新建空白页布置光电门');
    for (const [key, patch] of Object.entries(patches)) {
      const item = resolve(w, key);
      if (!item) throw Error(`目标 ${key.slice(2)} 已变化，请清除或修正输入`);
      const values = {};
      for (const [field, raw] of Object.entries(patch)) {
        const spec = Object.hasOwn(item.schema, field) && item.schema[field];
        try {
          values[field] = parse(spec, raw);
        } catch (e) {
          throw Error(`${item.label} · ${e.message}`);
        }
        changes.push({
          key,
          field,
          label: item.label + ' ' + spec.name,
          from: item.data[field],
          to: values[field],
          unit: spec.unit || '',
        });
      }
      if (!Object.keys(values).length) continue;
      plans.push({ key, item, values });
      if (item.p && 'partner' in values) {
        const uid = item.p.uid,
          to = values.partner;
        const link = (u, t) => {
          if (pairings.has(u) && pairings.get(u) !== t)
            throw Error('同一颗粒子有多个配对目标，请统一设置');
          pairings.set(u, t);
        };
        link(uid, to);
        if (!['auto', 'free'].includes(to)) link(to, uid);
      }
    }
    for (const { item } of plans)
      if (item.p?.index >= 0 && Object.hasOwn(patches, keyOf(item.host)))
        throw Error('同一组合的整体与组分请分两次调整');
    for (const { key, values } of plans)
      if (key === 'world') {
        Object.assign(w.rules, values);
        w.pairs = {};
      }
    for (const { key, values, item } of plans) {
      if (key === 'world') continue;
      if (key === 'macro') {
        Object.assign(w.macro, values);
        continue;
      }
      if (!item.p) editObject(w, item.host, values);
      else {
        const uid = item.p.uid,
          p = A.find(w, uid);
        const { partner, pin, ...attrs } = values;
        if (pin !== undefined && p.index >= 0) throw Error('这颗粒子已被俘获，请改为固定整体');
        if ((pin ?? p.host.pin) && speeds.some((k) => attrs[k]))
          throw Error('取消固定后才能设置非零速度');
        if (pin !== undefined) editObject(w, p.host, { pin });
        if (Object.keys(attrs).length) D.editParticle(w, uid, attrs);
      }
    }
    for (const [uid, to] of pairings) if (D.targetOf(w, uid) !== to) D.assign(w, uid, to);
    if (w.bodies.length + rows.length > 48) throw Error('本页最多容纳 48 件对象，请减少新增行');
    for (const { k, data } of rows) added.push(keyOf(D.add(w, k, data)));
    const orbits = orbit ? setOrbit(w, orbit, patches) : [];
    changes.push(...orbits);
    const summary = changes
      .slice(0, 3)
      .map((c) =>
        c.field === 'orbit'
          ? `电子 ${c.e} 绕质子 ${c.p} · ${c.plane} ${c.reverse ? '反向 ' : ''}${c.radius} Å · ${D.round(c.to)} Å/fs`
          : `${c.label} → ${c.to}${c.unit}`,
      );
    if (changes.length > 3) summary.push(`共 ${changes.length} 项`);
    if (added.length) summary.push(`新增 ${added.length} 件对象`);
    const split = w.events
      .slice()
      .reverse()
      .some((e) => e.frame === w.frame && e.type === 'extract' && !world.events.includes(e));
    if (summary.length)
      D.metric(w, 'controls', '控制面板 · ' + summary.join('，'), null, { changes, added, rows });
    w.stop = false;
    return { w, added, changes, split, orbits };
  }
  const planes = { XZ: P.V(0, -1, 0), XY: P.V(0, 0, 1), YZ: P.V(1, 0, 0) };
  function orbitDraft(w, key) {
    const item = resolve(w, key);
    const pairs = [];
    if (item?.p) {
      const p = item.p;
      const link = counterpart(w, key);
      if (!link) throw Error('请先在本页添加异号粒子');
      const peer = link.peer;
      pairs.push(p.k === 'p' ? { p: p.uid, e: peer.uid } : { p: peer.uid, e: p.uid });
    } else if (item && A.composite(item.host)) {
      for (const { p, e } of A.sites(item.host)) pairs.push({ p, e });
    } else throw Error('请选中电子、质子、氢原子或氢分子');
    return {
      pairs,
      radius: 0.529,
      plane: '3D',
      inclination: 55,
      node: 25,
      phase: 35,
      radial: 0,
      factor: 1,
      reverse: false,
    };
  }
  // Set two-body initial conditions only. The normal integrator owns every future frame.
  function setOrbit(w, orbit, patches = {}) {
    const radius = parse(number('环绕半径', 0.05, 5, 'Å'), orbit.radius);
    const factor = parse(number('切向速率倍率', 0, 1.3, '×'), orbit.factor);
    const spatial = orbit.plane === '3D';
    if (!spatial && !Object.hasOwn(planes, orbit.plane)) throw Error('请选择环绕平面');
    const angles = spatial
      ? {
          inclination: parse(number('轨道倾角', 0, 180, '°'), orbit.inclination),
          node: parse(number('升交点经度', -360, 360, '°'), orbit.node),
          phase: parse(number('初始相位', -360, 360, '°'), orbit.phase),
        }
      : {};
    const radial = parse(number('径向速度', -2, 2, 'Å/fs'), orbit.radial ?? 0);
    const basis = spatial
      ? A.mechanics.orientation(angles.inclination, angles.node, angles.phase)
      : null;
    const normal = basis?.normal || planes[orbit.plane];
    return orbit.pairs.map(({ p, e }) => {
      const proton = A.find(w, p),
        electron = A.find(w, e);
      if (proton?.k !== 'p' || electron?.k !== 'e') throw Error('环绕对象已变化，请重新选择');
      for (const member of [proton, electron]) {
        if (member.host.pin || member.host.held) throw Error('请先取消固定并松开环绕对象');
        if ([...axes, ...speeds].some((k) => Object.hasOwn(patches['p:' + member.uid] || {}, k)))
          throw Error('同一粒子的坐标、速度与环绕初态请分两次应用');
      }
      const bound = proton.partner === e;
      if (!bound && (proton.index >= 0 || electron.index >= 0))
        throw Error('已有其他束缚对象，请先指定配对目标');
      if (bound && radius > 2.5) throw Error('已束缚的半径上限为 2.5 Å，请缩小半径或先取出组分');
      const site = bound ? A.sites(proton.host)[proton.index] : null;
      const strength = bound ? site.strength : w.rules.electric;
      if (!strength) throw Error('请先开启电荷作用');
      const a = proton.state,
        b = electron.state,
        delta = P.diff(b, a),
        dv = P.diff(D.vel(b), D.vel(a));
      const ray = P.offset(delta, normal, -P.inner(delta, normal));
      const axis =
        basis?.axis ||
        (P.norm(ray) > 1e-8 ? P.unit(ray) : orbit.plane === 'YZ' ? P.V(0, 1, 0) : P.V(1, 0, 0));
      const speed = A.circularSpeed(radius, strength) * factor;
      const r = P.times(axis, radius),
        v = P.offset(P.times(P.cross(normal, axis), orbit.reverse ? -speed : speed), axis, radial);
      if (bound) {
        proton.host.sites = A.sites(proton.host).map((s, i) =>
          i === proton.index ? { ...s, r, v } : s,
        );
      } else {
        const fraction = D.mass(b) / (D.mass(a) + D.mass(b));
        const center = P.offset(a, delta, fraction),
          bulk = P.offset(D.vel(a), dv, fraction);
        for (const [o, f] of [
          [a, -fraction],
          [b, 1 - fraction],
        ]) {
          Object.assign(o, P.offset(center, r, f));
          D.putV(o, P.offset(bulk, v, f));
          clearTimers(w, o.id);
        }
        if (D.connections(w, e).find((x) => x.peer.uid === p).blocked)
          throw Error('环绕粒子之间有隔离平面');
      }
      return {
        key: 'p:' + e,
        field: 'orbit',
        label: `电子 ${e} 绕质子 ${p} · 相对速率`,
        from: P.norm(dv),
        to: P.norm(v),
        radial,
        tangential: speed,
        ...angles,
        normal,
        unit: ' Å/fs',
        p,
        e,
        radius,
        plane: orbit.plane,
        reverse: orbit.reverse,
        factor,
      };
    });
  }
  function massScene() {
    const w = D.blank();
    D.macro.enable(w);
    for (const massKg of [1, 2])
      D.add(w, 'ball', {
        x: -1.5,
        y: massKg === 1 ? -0.8 : 0.8,
        z: 1.8,
        fx: 4,
        massKg,
        rest: 0.75,
      });
    D.add(w, 'plane', { z: 0, ry: 0, mu: 0.45, rest: 0.85 });
    return w;
  }
  function macroScene() {
    const w = D.blank();
    D.macro.enable(w);
    D.add(w, 'ball', { x: -1.8, z: 1.5, vx: 2.2, vz: 3.5, wy: 1.2 });
    D.add(w, 'plane', { z: 0, ry: 0, rest: 0.85, mu: 0.42 });
    return w;
  }
  function timingScene() {
    const w = D.blank();
    D.macro.enable(w);
    w.macro.gravity = 0;
    D.add(w, 'ball', { x: -1.8, z: 1.25, vx: 3, rest: 1, mu: 0 });
    for (const x of [-1, 1]) D.add(w, 'timer', { x });
    for (const x of [-2.6, 2.6]) D.add(w, 'plane', { x, rest: 1, mu: 0 });
    return w;
  }
  // Only the initial conditions are supplied. Every outcome uses the editable live world.
  function interactionScene(kind) {
    const w = D.blank();
    D.macro.enable(w);
    w.macro.gravity = 0;
    const ball = (x, vx, massKg = 1, y = 0) => D.add(w, 'ball', {
      x, y, z: 1.3, vx, massKg, radius: 0.32, rest: 1, mu: 0,
    });
    if (kind === 'spring') {
      const a = ball(-1.5, 0), b = ball(1.5, 0, 2);
      D.macro.coupling.connect(w, a.id, b.id, { length: 2.2, stiffness: 6, damping: 0.08 });
      return w;
    }
    if (kind === 'chain') {
      ball(-2.2, 2.25);
      for (const x of [-0.7, 0.45, 1.6]) ball(x, 0);
    } else {
      ball(-2.08, 2);
      ball(1.2, -1, 2, kind === 'glance' ? 0.4 : 0);
    }
    for (const x of [-3.1, 3.1]) D.add(w, 'plane', { x, rest: 1, mu: 0, separate: 'allow' });
    // Visible and removable side walls keep oblique rebounds in the working area.
    if (kind !== 'chain')
      for (const y of [-2.5, 2.5]) D.add(w, 'plane', { y, a: 90, rest: 1, mu: 0, separate: 'allow' });
    return w;
  }
  // Apply a single intervention to a copy of the player's actual first frame.
  function variation(kind, initial) {
    if (!initial.macro || !kind) return null;
    const w = N.snapshot(initial);
    const balls = w.bodies.filter(D.macro.isBall);
    const b = balls[1];
    if (!balls.length || balls.some((o) => o.held)) return null;
    let name;
    if (kind === 'timing' && !balls[0].pin) {
      const a = balls[0];
      a.vx = a.vx && Math.abs(a.vx) >= 0.001 ? a.vx / 2 : 3;
      name = '球 ' + a.id + ' 的 X 初速度改为 ' + +a.vx.toPrecision(5) + ' m/s';
    } else if (!b) return null;
    else if (kind === 'mass') {
      w.macro.air = w.macro.air === 1.225 ? 0 : 1.225;
      name = '空气密度改为 ' + w.macro.air + ' kg/m³';
    } else if (kind === 'duel') {
      b.y += 0.4;
      name = '球 ' + b.id + ' 的 Y 坐标 +0.4 m';
    } else if (kind === 'glance') {
      b.rest = b.rest === 0.3 ? 1 : 0.3;
      name = '球 ' + b.id + ' 的恢复系数改为 ' + b.rest;
    } else if (kind === 'chain') {
      b.massKg *= b.massKg <= 5e5 ? 2 : 0.5;
      name = '球 ' + b.id + ' 的质量改为 ' + +b.massKg.toFixed(4) + ' kg';
    } else if (kind === 'spring' && w.springs?.length) {
      const s = w.springs[0];
      s.damping = s.damping === 1.5 ? 0 : 1.5;
      name = '弹簧阻尼改为 ' + s.damping + ' N·s/m';
    } else return null;
    if (!D.macro.valid(w)) return null;
    return { w, name };
  }
  function defaultScene(spatial = true) {
    const w = D.seed(0.02);
    w.rules.cooling = 0.02;
    for (const o of w.bodies.filter((o) => o.k === 'e')) {
      const draft = orbitDraft(w, keyOf(o));
      if (!spatial) draft.plane = 'XZ';
      else
        Object.assign(
          draft,
          o.x < 0
            ? { inclination: 58, node: 28, phase: 120 }
            : { inclination: 114, node: -34, phase: 60 },
        );
      setOrbit(w, draft);
    }
    return w;
  }
  function exchangeScene() {
    const w = D.blank(),
      h = D.add(w, 'h');
    h.sites[0].r = P.V(1.1, 0, 0);
    h.sites[0].v = P.V(0, 0.48, 0);
    const e = A.find(w, h.sites[0].e).state;
    D.add(w, 'p', { x: e.x + 0.38, vy: e.vy, z: e.z });
    return w;
  }
  function point(w, key) {
    if (key.startsWith('p:')) return A.find(w, key.slice(2))?.state;
    if (key.startsWith('o:')) return D.byId(w, Number(key.slice(2)));
  }
  function metrics(item) {
    const names = {};
    if (!item?.host) return { count: ['对象数量', '件'] };
    if (item.p) Object.assign(names, { gap: ['异号间距', 'Å'], force: ['吸引项', 'eV/Å'] });
    if (item.p || A.composite(item.host))
      for (const a of axes)
        names['rel' + a] = [(item.k === 'm' ? '首对 ' : '') + '电子相对 ' + a.toUpperCase(), 'Å'];
    if (item.k === 'm')
      Object.assign(names, {
        bond: ['键长', 'Å'],
        energy: ['相对能量', 'eV'],
        rv: ['伸缩速度', 'Å/fs'],
      });
    if (item.k === 'cell')
      Object.assign(names, {
        pressure: ['氢分压', 'kPa'],
        liquid: ['液相量', 'mmol'],
        volume: ['气相容积', 'L'],
      });
    if (['gate', 'plane', 'beam'].includes(item.k)) names.hitLight = ['光束命中', '束'];
    if (item.k === 'beam') names.energy = ['光子能量', 'eV'];
    if (['screen', 'probe', 'timer'].includes(item.k)) names.hits = ['累计命中', '次'];
    if (item.k === 'timer')
      Object.assign(names, {
        lastSpeed: ['过门速率', 'm/s'],
        interval: ['双门时间差', 's'],
        displacementRate: ['平均速度大小', 'm/s'],
      });
    const length = item.schema.x.unit,
      speedUnit = item.schema.vx?.unit;
    if (D.macro.isBall(item.host))
      Object.assign(names, {
        z: ['高度 Z', 'm'],
        kinetic: ['平动动能', 'J'],
        potential: ['重力势能', 'J'],
        rotational: ['转动动能', 'J'],
        energy: ['机械能', 'J'],
        momentum: ['动量大小', 'kg·m/s'],
        acceleration: ['自由加速度', 'm/s²'],
        actualAcceleration: ['实算加速度大小', 'm/s²'],
        meanNormal: ['平均法向力大小', 'N'],
        meanTangent: ['平均切向力大小', 'N'],
        drag: ['阻力大小', 'N'],
      });
    if (D.mobile(item.host)) names.speed = ['速率', speedUnit];
    for (const k of axes) names[k] ??= ['位置 ' + k.toUpperCase(), length];
    if (D.mobile(item.host))
      for (const k of speeds) names[k] = ['速度 ' + k[1].toUpperCase(), speedUnit];
    if (item.k === 'plane') names.targets = ['接触次数', '次'];
    names.count = ['对象数量', '件'];
    return names;
  }
  function counterpart(w, key) {
    if (!key.startsWith('p:')) return null;
    return D.connections(w, key.slice(2)).sort(
      (a, b) => Number(b.designated || b.bond) - Number(a.designated || a.bond) || a.r - b.r,
    )[0];
  }
  function measure(w, key, kind, peer) {
    if (kind === 'count') return w.bodies.length;
    const o = point(w, key);
    if (!o) return null;
    if (o.k === 'timer' && ['interval', 'displacementRate', 'lastSpeed'].includes(kind))
      return o.latest?.[kind === 'lastSpeed' ? 'speed' : kind] ?? null;
    if (D.macro.isBall(o) && ['actualAcceleration', 'meanNormal', 'meanTangent'].includes(kind))
      return o.stepReading ? P.norm(o.stepReading[kind]) : null;
    if (kind.startsWith('rel')) {
      const axis = kind[3];
      if (A.composite(o)) return A.sites(o)[0].r[axis];
      const other = peer ? A.find(w, peer) : counterpart(w, key)?.peer;
      return other ? (o[axis] - other.state[axis]) * (o.k === 'p' ? -1 : 1) : null;
    }
    if (kind === 'gap' || kind === 'force') {
      const rel = peer
        ? D.connections(w, key.slice(2)).find((r) => r.peer.uid === peer)
        : counterpart(w, key);
      return rel ? (kind === 'gap' ? rel.r : rel.force) : null;
    }
    if (
      D.macro.isBall(o) &&
      ['energy', 'rotational', 'kinetic', 'potential', 'momentum', 'acceleration', 'drag'].includes(
        kind,
      )
    ) {
      const v = D.macro.read(w.macro, o, w)[kind];
      return typeof v === 'number' ? v : P.norm(v);
    }
    if (kind === 'speed') return P.norm(D.vel(o));
    if (kind === 'pressure' || kind === 'liquid') return D.gas(o)[kind];
    if (kind === 'energy' && o.k === 'm') return D.molecule(o, w.rules.strength).energy;
    if (kind === 'targets')
      return w.macro ? (o.impacts || 0) : w.events.filter((e) => e.type === 'hit' && e.target === o.id).length;
    if (kind === 'hitLight')
      return w.bodies.filter(
        (x) =>
          x.k === 'beam' &&
          x.on &&
          (x === o ? D.ray(w, x).at(-1)?.target : D.ray(w, x).some((hit) => hit.target === o)),
      ).length;
    return typeof o[kind] === 'number' ? o[kind] : null;
  }
  // A preview never archives products. The UI can advance this iterator within a
  // frame budget, so even a full page does not have to finish in a single draw.
  function* preview(prepared, key, kind, steps = 20) {
    if (!Number.isInteger(steps) || steps < 1 || steps > 100) throw Error('预演步数无效');
    const w = N.snapshot(prepared.w);
    const peer =
      ['gap', 'force'].includes(kind) || kind.startsWith('rel')
        ? counterpart(w, key)?.peer.uid
        : null;
    const keys = Array.from(
      new Set(
        [key, ...prepared.changes.map((c) => c.key), ...prepared.added].filter(
          (x) => x && x !== 'world' && x !== 'macro',
        ),
      ),
    ).slice(0, 48);
    if (!keys.length) keys.push(...w.bodies.filter(D.mobile).map((o) => keyOf(o)));
    const paths = keys.map((key) => ({ key, points: [] }));
    const samples = [];
    for (let i = 0; i <= steps; i++) {
      if (i > 0) D.step(w);
      for (const path of paths) {
        const p = point(w, path.key);
        if (p) path.points.push(P.xyz(p));
      }
      const value = measure(w, key, kind, peer);
      samples.push(value);
      if (
        (value != null && !Number.isFinite(value)) ||
        w.bodies.some((o) => !Number.isFinite(o.x + o.y + o.z))
      )
        throw Error('预演数值超出范围，请降低参数');
      if (w.stop || i === steps) break;
      yield;
    }
    const last = w.events
      .filter(
        (e) =>
          e.frame > prepared.w.frame &&
          (e.product || e.type === 'break' || e.type === 'hit' || e.type === 'trigger'),
      )
      .at(-1);
    return {
      paths,
      peer,
      samples,
      frames: samples.length - 1,
      notice: last?.text || '',
      frame: prepared.w.frame,
    };
  }
  return {
    macroRules,
    sphere,
    macroScene,
    timingScene,
    interactionScene,
    variation,
    massScene,
    defaultScene,
    exchangeScene,
    orbitDraft,
    rules,
    axes,
    speeds,
    angles,
    resolve,
    keyOf,
    targets,
    parse,
    parseRows,
    prepare,
    point,
    metrics,
    counterpart,
    measure,
    preview,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveControls;
