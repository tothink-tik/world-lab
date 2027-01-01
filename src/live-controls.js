'use strict';
// The simulation and its control panel share this schema and numerical solver.
const LiveControls = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const N = node ? require('./live-notebook.js') : LiveNotebook;
  const P = node ? require('./physics.js') : WorldPhysics;
  const A = D.scale;
  const machines = node ? require('./live-machines.js') : LiveMachines;
  const B = D.macro.body;
  const { addVehicle, driveScene, tuneMotor, collectStructure, placeStructure } = machines;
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
    polarize: number('通用键场响应', 0, 2, '×', 0.05),
    ...Object.fromEntries(
      D.matter.magnetic.map((k) => [k, number('磁场 ' + k.at(-1), -1e6, 1e6, 'T', 100)]),
    ),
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
    fluid: number('液体密度', 0, 10000, 'kg/m³', 1),
    surface: number('液面高度', -1000, 1000, 'm'),
    bathK: number('环境温度', 1, 5000, 'K'),
    film: number('对流换热系数', 0, 1e5, 'W/(m²·K)'),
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
    radius: number('半径', 0.005, 100, 'm'),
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
  function bodySchema(o) {
    const s = {
      ...sphere,
      material: menu('接触材料', B.materialNames),
      massMode: menu('质量来源', { manual: '手动质量', density: '密度 × 体积' }),
      rho: number('材料密度', 1e-9, 1e9, 'kg/m³', 0.1),
    };
    if (B.rigid(o)) {
      s.width = number('宽度 Y', 0.01, 100, 'm');
      if (o.k === 'box') {
        delete s.radius;
        s.length = number('长度 X', 0.01, 100, 'm');
        s.height = number('高度 Z', 0.01, 100, 'm');
      }
      for (const a of axes) s['t' + a] = number('外力矩 ' + a.toUpperCase(), -1e5, 1e5, 'N·m', 0.1);
    }
    return s;
  }
  const specific = {
    m: { bond: number('键长', 0.28, 2.5, 'Å'), rv: number('伸缩速度', -1, 1, 'Å/fs') },
    board: {
      length: number('板长', 0.01, 100, 'm'),
      width: number('板宽', 0.01, 100, 'm'),
      thickness: number('板厚', 0.01, 100, 'm'),
      solid: menu('表面', { bounce: '碰撞反弹', stick: '吸附固定', pass: '允许穿过' }),
      rest: number('恢复系数', 0, 1),
      mu: number('摩擦系数', 0, 2),
    },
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
      volume: number('当前容积', 0.5, 60, 'L'),
      target: number('目标容积', 0.5, 60, 'L'),
      temperature: number('温度', 1, 1000, 'K', 0.1),
      water: number('用水量', 0, 2, 'kg', 0.05),
    },
  };
  const keyOf = (o, uid) =>
    uid ? 'p:' + uid : !o ? '' : D.matter.free(o) ? 'p:' + A.identity(o) : 'o:' + o.id;
  const nameOf = (p) => D.labels[p.k] + ' ' + p.uid;
  function resolve(w, key) {
    if (key === 'macro' && w.macro)
      return { key, label: '宏观环境', data: { ...D.macro.bath, ...w.macro }, schema: macroRules };
    if (key === 'world')
      return {
        key,
        label: '世界规则',
        data: {
          cross: 0,
          exchange: false,
          fieldY: 0,
          fieldZ: 0,
          magX: 0,
          magY: 0,
          magZ: 0,
          polarize: 0,
          ...w.rules,
        },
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
    Object.assign(schema, B.body(host) ? bodySchema(host) : specific[k]);
    if (k === 'ion')
      Object.assign(schema, {
        protons: number('质子数 Z', 2, 10, '', 1),
        neutrons: number('中子数 N', 0, 20, '', 1),
        electrons: number('电子数', 0, 10, '', 1),
      });
    if (B.body(host)) {
      if (k === 'ball') {
        data.tempK ??= 293.15;
        data.heatCapacity ??= 900;
        schema.tempK = number('球温', 1, 5000, 'K');
        schema.heatCapacity = number('质量比热容', 1, 1e5, 'J/(kg·K)');
      }
      data.massMode ??= 'manual';
      data.rho ??= host.massKg / B.volume(host);
    }
    if (si && ['board', 'plane'].includes(k)) schema.material = menu('接触材料', B.materialNames);
    if (schema.material) data.material ??= 'custom';
    if (si && k === 'probe') schema.rad = number('探测半径', 0.01, 100, 'm');
    if (si && k === 'plane') schema.mu = number('摩擦系数', 0, 1);
    if (k === 'ball' && !si) data.massScale = D.mass(host);
    if (k === 'meter') {
      const choices = { 0: '未连接' },
        refs = { 0: '仪表原点 / 第一条连接' };
      for (const b of w.bodies) {
        if (D.meter.eligible(b)) choices[b.id] = D.labels[b.k] + ' ' + b.id;
        if (B.body(b)) refs[b.id] = B.name(b);
      }
      Object.assign(schema, {
        subject: menu('测量对象', choices),
        channel: menu('测量量', D.meter.names),
        reference: menu('参考物体', refs),
        every: number('采样间隔', 1, 400, '步', 1),
        threshold: number('触发阈值', -1e12, 1e12, D.meter.channels[data.channel][1]),
        edge: menu('触发方向', { rising: '上升', falling: '下降', both: '双向', off: '只测量' }),
      });
      data.subject = String(host.subject);
      data.reference = String(host.reference);
    }
    if (k === 'cell') {
      data.temperature = D.pneumatics.temperature(host);
      if (D.pneumatics.link(w, host.id)) {
        delete schema.target;
        delete schema.volume;
      }
      const feeds = { none: '未取样' };
      for (const b of w.bodies) if (b.k === 'm') feeds[b.id] = 'H₂ ' + b.id;
      if (host.spectralGas) {
        delete schema.water;
        delete schema.intake;
        feeds[host.feed] = D.chemistry.Nu.sampleName(host.spectralGas) + ' · 振动气样';
      }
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
      if (!D.matter.free(host)) all.push([keyOf(host), D.labels[host.k] + ' ' + host.id]);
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
    方块: 'box',
    车轮: 'wheel',
    轮: 'wheel',
    球: 'ball',
    'p+': 'p',
    'p⁺': 'p',
    e: 'e',
    'e-': 'e',
    'e⁻': 'e',
    h: 'h',
    c: 'c',
    n: 'n',
    o: 'o',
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
          (si && ['ball', 'box', 'wheel'].includes(k) && parts.length === 7)
        )
      )
        throw Error(`第 ${i + 1} 行请填类型和三轴位置，运动物体可再填三轴速度`);
      const data = {};
      try {
        [...axes, ...(moving ? speeds : [])].forEach((key, j) => {
          const limit =
            j < 3 ? D.positionLimit : si && ['ball', 'box', 'wheel'].includes(k) ? 1000 : 6;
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
    if (o.k === 'meter') {
      for (const key of ['subject', 'reference']) if (key in attrs) attrs[key] = Number(attrs[key]);
      if (Object.keys(attrs).some((k) => !axes.includes(k) && attrs[k] !== o[k])) D.meter.reset(o);
    }
    if ((attrs.pin ?? o.pin) && speeds.some((k) => attrs[k]))
      throw Error('请先解除固定，或在同一批中取消固定');
    if (B.body(o) || attrs.material) {
      if (B.rigid(o) && angles.some((a) => a in attrs)) D.turnGroup(w, o, attrs);
      if (
        B.body(o) &&
        w.hinges?.some((s) => s.a === o.id || s.b === o.id) &&
        axes.some((a) => a in attrs)
      )
        D.macro.structure.translate(w, o, P.diff({ ...o, ...attrs }, o));
      B.apply(o, attrs);
    } else Object.assign(o, attrs);
    if (D.macro.isBody(o) && axes.some((key) => key in attrs)) delete o.lastGate;
    if (D.macro.isBody(o) && (attrs.pin ?? o.pin)) {
      if (attrs.wx || attrs.wy || attrs.wz) throw Error('请先解除固定，再设置角速度');
      Object.assign(o, { wx: 0, wy: 0, wz: 0 });
    }
    if (attrs.pin === true) D.putV(o, P.V(0, 0, 0));
    if (angles.some((a) => Object.hasOwn(attrs, a))) D.steer(o);
    if (attrs.on === true) o.last = -1000;
    if (feed === 'none') {
      D.emptyCell(w, o);
      if (Object.hasOwn(attrs, 'intake')) o.intake = attrs.intake;
    } else if (feed && Number(feed) !== o.feed) D.fill(w, o, D.byId(w, Number(feed)));
    if (o.spectralGas && o.water) throw Error('分子振动气样限干气体，请先移除该气样');
    if (o.spectralGas && 'temperature' in attrs) {
      const p = D.pneumatics.link(w, o.id);
      if (p) p.gamma = D.pneumatics.Law.state(o.spectralGas, o.temperature).gamma;
    }
    if (D.pneumatics.link(w, o.id)) {
      if (axes.concat(angles).some((k) => k in attrs)) D.pneumatics.align(w, o.id);
      if (o.k === 'cell' && 'amount' in attrs) D.pneumatics.reset(D.pneumatics.link(w, o.id));
    }
    if (
      o.k === 'cell' &&
      o.water > 0 &&
      (D.pneumatics.temperature(o) !== D.gasConstants.T ||
        D.pneumatics.link(w, o.id)?.mode === 'adiabatic')
    )
      throw Error('含水时只支持 298.15 K 等温。请将用水量调为 0，或调整温度和工作模式。');
    if (!D.matter.valid(o)) throw Error('请检查离子的整数核组成及电子数');
    D.matter.neutralize(o);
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
    const rows = parseRows(text, !w.bodies.some((o) => o.k === 'ball' && !D.macro.isBody(o)));
    if (
      rows.some((r) => ['ball', 'box', 'wheel', 'board', 'timer', 'meter'].includes(r.k)) &&
      !D.macro.enable(w) &&
      rows.some((r) => ['board', 'timer', 'box', 'wheel', 'meter'].includes(r.k))
    )
      throw Error('旧版碰撞球使用微观单位，请新建空白页布置宏观器材');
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
    if (!D.macro.structure.valid(w))
      throw Error('请检查板尺寸与定长杆，球的半径之和不能大于杆长。');
    if (!D.meter.valid(w))
      throw Error('选择与测量量匹配的负载或气室，参考物体须不同，间隔须为整步');
    if (!D.pneumatics.valid(w)) throw Error('含水时仅支持 298.15 K 等温，或将水量设为 0 后改温度');
    if (!D.macro.valid(w)) throw Error('宏观参数超出范围，请检查质量、几何尺寸与连接');
    D.reconcileChem(w);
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
      const speed = A.circularSpeed(radius, strength, a) * factor;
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
        label: `电子 ${e} 绕${a.nuclide === 2 ? '氘核' : '质子'} ${p} · 相对速率`,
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
  // Add ordinary, independently editable balls and rods. No cart controller runs
  // after insertion. The surface basis is used only to set initial coordinates.
  function addCart(w, ramp = null, center = P.V(0, 0, 1.25), massKg = 1.2, fx = 0) {
    if (w.bodies.length > 43 || (w.rods?.length || 0) > 86)
      throw Error('小车需要 5 个对象和 10 根杆的空间');
    if (!D.macro.enable(w)) throw Error('旧版球使用微观单位，请另建一页');
    const { i, j, n } = P.basis(ramp || { rx: 0, ry: 0, a: 0 });
    const radius = 0.18;
    const base = ramp
      ? P.offset(
          P.offset(ramp, n, ramp.thickness / 2 + radius),
          i,
          Math.sign(i.z) * Math.max(0, ramp.length / 2 - 0.81),
        )
      : center;
    const common = { rest: 0.04, mu: 0.75 };
    const cargo = D.add(w, 'ball', {
      ...P.offset(base, n, 0.4),
      ...common,
      radius: 0.235,
      massKg,
      fx,
      cartPart: 'load',
    });
    const members = [cargo];
    for (const x of [-0.48, 0.48])
      for (const y of [-0.33, 0.33]) {
        const wheel = D.add(w, 'ball', {
          ...P.offset(P.offset(base, i, x), j, y),
          ...common,
          radius,
          massKg: 0.35,
          cartPart: 'roller',
        });
        for (const b of members) D.macro.structure.connect(w, b.id, wheel.id);
        members.push(wheel);
      }
    return cargo;
  }
  function cartScene() {
    const w = D.blank();
    const ramp = { ...D.macro.structure.board, rx: 0, a: 0, x: -0.8, y: 0, z: 1.35 };
    addCart(w, ramp);
    D.add(w, 'board', ramp);
    D.add(w, 'plane', { z: 0, ry: 0, rest: 0.1, mu: 0.6, separate: 'allow' });
    return w;
  }
  function tuneCart(w, loadId, boardId, settings) {
    const load = D.byId(w, loadId),
      ramp = D.byId(w, boardId);
    if (!D.macro.isBody(load) || ramp?.k !== 'board') throw Error('需要当前页中的载荷球与有限板');
    const ry = parse(resolve(w, keyOf(ramp)).schema.ry, settings.ry);
    const massKg = parse(sphere.massKg, settings.massKg),
      fx = parse(sphere.fx, settings.fx);
    // Only the initial setup follows a change of incline. During a run the
    // board alone turns, so moving the support can actually release the load.
    if (!w.frame && ry !== ramp.ry) {
      const before = P.basis(ramp),
        after = P.basis({ ...ramp, ry });
      const group = D.macro.structure.component(w, load.id);
      if (group.some((b) => b.pin || b.held)) throw Error('调整初态坡角前，请先解除小车的固定');
      for (const b of group) {
        const local = P.diff(b, ramp);
        let pos = P.xyz(ramp);
        for (const k of ['i', 'j', 'n']) pos = P.offset(pos, after[k], P.inner(local, before[k]));
        Object.assign(b, pos);
      }
    }
    ramp.ry = ry;
    Object.assign(load, { massKg, fx });
    return `板 ${boardId} 旋转 Y ${ry}° · 载荷 ${massKg} kg · X 推力 ${fx} N`;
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
    const ball = (x, vx, massKg = 1, y = 0) =>
      D.add(w, 'ball', {
        x,
        y,
        z: 1.3,
        vx,
        massKg,
        radius: 0.32,
        rest: 1,
        mu: 0,
      });
    if (kind === 'spring') {
      const a = ball(-1.5, 0),
        b = ball(1.5, 0, 2);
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
      for (const y of [-2.5, 2.5])
        D.add(w, 'plane', { y, a: 90, rest: 1, mu: 0, separate: 'allow' });
    return w;
  }
  // Apply a single intervention to a copy of the player's actual first frame.
  function variation(kind, initial) {
    if (!initial.macro || !kind) return null;
    const w = N.snapshot(initial);
    const balls = w.bodies.filter(D.macro.isBody);
    const b = balls[1];
    if (!balls.length || balls.some((o) => o.held)) return null;
    let name;
    if (kind === 'forecast') {
      const floor = w.bodies.find((o) => o.k === 'plane');
      if (!floor) return null;
      floor.solid = floor.solid === 'pass' ? 'bounce' : 'pass';
      name = '平面改为' + (floor.solid === 'pass' ? '放行' : '反弹');
    } else if (kind === 'piston') {
      const chamber = w.bodies.find((o) => o.k === 'cell' && D.pneumatics.link(w, o.id));
      if (!chamber) return null;
      chamber.amount = chamber.amount === 24 ? 33 : 24;
      name = '指定气量改为 ' + chamber.amount + ' mmol';
    } else if (kind === 'drive') {
      const floor = w.bodies.find((o) => o.k === 'plane' && o.solid === 'bounce');
      if (!floor || !w.hinges?.length) return null;
      floor.mu = floor.mu === 0 ? 0.82 : 0;
      if (floor.material) floor.material = 'custom';
      name = '地面摩擦系数改为 ' + floor.mu;
    } else if (kind === 'timing' && !balls[0].pin) {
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
    } else if (kind === 'spin' && balls[0].k === 'box' && b.k === 'ball') {
      b.y = balls[0].y + (b.y === balls[0].y ? 0.2 : 0);
      name = '球 ' + b.id + ' 的 Y 坐标改为 ' + b.y + ' m';
    } else if (kind === 'glance') {
      b.rest = b.rest === 0.3 ? 1 : 0.3;
      name = '球 ' + b.id + ' 的恢复系数改为 ' + b.rest;
    } else if (kind === 'chain') {
      b.massKg *= b.massKg <= 5e5 ? 2 : 0.5;
      name = '球 ' + b.id + ' 的质量改为 ' + +b.massKg.toFixed(4) + ' kg';
    } else if (kind === 'cart') {
      const load = balls.find((o) => o.cartPart === 'load');
      if (!load || load.pin || !w.rods?.some((s) => s.a === load.id || s.b === load.id))
        return null;
      load.fx = load.fx === 3 ? 0 : 3;
      name = '载荷球 ' + load.id + ' 的 X 推力改为 ' + load.fx + ' N';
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
  function pistonScene() {
    const w = defaultScene();
    const c = D.add(w, 'cell', { x: -0.56, y: -0.74, z: 0.7, amount: 33 });
    const b = D.add(w, 'box', { length: 0.48, width: 0.48, height: 0.48, massKg: 2.4 });
    D.pneumatics.connect(w, c.id, b.id, { arm: 2.7 });
    D.add(w, 'meter', {
      x: -1.65,
      y: -0.83,
      z: 0.52,
      subject: c.id,
      channel: 'pressure',
      threshold: 101.325,
      edge: 'both',
    });
    D.add(w, 'meter', {
      x: 2.64,
      y: -1.24,
      z: 0.12,
      subject: c.id,
      channel: 'stroke',
      threshold: 0.6,
    });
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
    if (!item.p && D.chemistry.isAtom(item.host))
      Object.assign(names, {
        bondCount: ['已成键数', '条'],
        bondForce: ['中性原子相互作用力', 'eV/Å'],
        bondLength: ['平均键长', 'Å'],
      });
    if (item.k === 'm')
      Object.assign(names, {
        bond: ['键长', 'Å'],
        energy: ['相对能量', 'eV'],
        rv: ['伸缩速度', 'Å/fs'],
      });
    if (item.k === 'meter') {
      const [name, unit] = D.meter.channels[item.host.channel];
      Object.assign(names, {
        reading: [name, unit],
        low: ['最小值', unit],
        high: ['最大值', unit],
        crossings: ['越过阈值', '次'],
      });
    }
    if (item.k === 'cell')
      Object.assign(names, {
        pressure: [item.host.spectralGas ? '气体压强' : '氢分压', 'kPa'],
        liquid: ['液相量', 'mmol'],
        volume: ['气相容积', 'L'],
        temperature: ['温度', 'K'],
        ...(!item.schema.target
          ? {
              stroke: ['活塞行程', 'm'],
              pistonForce: ['压差推力', 'N'],
              gasWork: ['气体做功', 'J'],
              work: ['扣背压净功', 'J'],
              power: ['压差功率', 'W'],
            }
          : {}),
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
    if (D.macro.isBody(item.host))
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
        meanRod: ['杆合力大小', 'N'],
        drag: ['阻力大小', 'N'],
        angularSpeed: ['角速率', 'rad/s'],
        meanJoint: ['转轴合力大小', 'N'],
        meanAxleTorque: ['轴转矩大小', 'N·m'],
        angularAcceleration: ['角加速度大小', 'rad/s²'],
      });
    if (D.mobile(item.host)) names.speed = ['速率', speedUnit];
    for (const k of axes) names[k] ??= ['位置 ' + k.toUpperCase(), length];
    if (D.mobile(item.host))
      for (const k of speeds) names[k] = ['速度 ' + k[1].toUpperCase(), speedUnit];
    if (item.k === 'plane' || item.k === 'board') names.targets = ['撞击次数', '次'];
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
    if (['bondCount', 'bondForce', 'bondLength'].includes(kind)) {
      if (!D.chemistry.isAtom(o)) return null;
      const out = D.inspectChem(w);
      if (kind === 'bondForce') return P.norm(out.forces.get(o));
      const pairs = out.links.filter((p) => p.edge && (p.a === o || p.b === o));
      if (kind === 'bondCount') return pairs.length;
      return pairs.length ? pairs.reduce((sum, p) => sum + p.r, 0) / pairs.length : null;
    }
    if (o.k === 'timer' && ['interval', 'displacementRate', 'lastSpeed'].includes(kind))
      return o.latest?.[kind === 'lastSpeed' ? 'speed' : kind] ?? null;
    if (kind === 'angularSpeed' && B.body(o)) return P.norm(B.spin(o));
    if (
      B.body(o) &&
      [
        'actualAcceleration',
        'meanNormal',
        'meanTangent',
        'meanRod',
        'meanJoint',
        'meanAxleTorque',
        'angularAcceleration',
      ].includes(kind)
    )
      return o.stepReading?.[kind] ? P.norm(o.stepReading[kind]) : null;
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
      D.macro.isBody(o) &&
      ['energy', 'rotational', 'kinetic', 'potential', 'momentum', 'acceleration', 'drag'].includes(
        kind,
      )
    ) {
      const v = D.macro.read(w.macro, o, w)[kind];
      return typeof v === 'number' ? v : P.norm(v);
    }
    if (o.k === 'cell') {
      if (kind === 'temperature') return D.pneumatics.temperature(o);
      if (['stroke', 'pistonForce', 'gasWork', 'work', 'power'].includes(kind))
        return D.meter.read(w, { subject: o.id, channel: kind === 'pistonForce' ? 'force' : kind });
    }
    if (kind === 'speed') return P.norm(D.vel(o));
    if (kind === 'pressure' || kind === 'liquid') return D.gas(o)[kind];
    if (kind === 'energy' && o.k === 'm') return D.molecule(o, w.rules.strength).energy;
    if (kind === 'targets')
      return w.macro
        ? o.impacts || 0
        : w.events.filter((e) => e.type === 'hit' && e.target === o.id).length;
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
    forecastScene: machines.forecastScene,
    spinScene: machines.spinScene,
    pistonScene,
    driveScene,
    addVehicle,
    tuneMotor,
    bodySchema,
    cartScene,
    addCart,
    collectStructure,
    placeStructure,
    tuneCart,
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
