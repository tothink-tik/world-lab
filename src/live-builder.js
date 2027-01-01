'use strict';
// A setup describes initial conditions only. Both the bench and the preview
// build ordinary notebook pages and run the same fixed-step integrator.
const LiveBuilder = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const N = node ? require('./live-notebook.js') : LiveNotebook;
  const C = node ? require('./live-controls.js') : LiveControls;
  const P = node ? require('./physics.js') : WorldPhysics;
  const Q = node ? require('./live-chemistry-lab.js') : LiveChemistryLab;
  const R = node ? require('./live-response-lab.js') : LiveResponseLab;
  const F = node ? require('./live-field-motion.js') : LiveFieldMotion;
  const Chain = node ? require('./live-chain.js') : LiveChain;
  const Impact = node ? require('./live-impact.js') : LiveImpact;
  const E = node ? require('./live-scene-edit.js') : LiveSceneEdit;
  const bench = node ? require('./live-bench.js') : LiveBench;
  const readouts = (p) => (p.bench ? bench.readouts(p) : kinds[p.kit].read);
  function instrument(input, settings = {}, metric = null) {
    const p = structuredClone(input);
    if (!p.bench) bench.prepare(p);
    Object.assign(p.bench, settings);
    for (const item of p.parts)
      if (item.kind === 'ball') {
        item.values.tempK ??= 293.15;
        item.values.heatCapacity ??= 900;
      }
    delete p.research;
    p.mode = 'compare';
    return choice(p, metric || (p.kit === 'blank' ? 'posz' : p.bench.b ? 'distance' : 'speed'));
  }
  const format = 'world-lab/setup-1';
  const own = (o, k) => Object.hasOwn(o, k);
  const num = (name, unit, value, min, max, step = 0.01) => ({ name, unit, value, min, max, step });
  const pick = (name, value, options) => ({ name, value, options, unit: '' });
  const val = (f, value) => ({ ...f, value });
  const gravity = num('重力 −Z', 'm/s²', 9.81, -100, 100);
  const air = num('空气密度', 'kg/m³', 0, 0, 30);
  const windX = num('风速 X', 'm/s', 0, -100, 100);
  const mass = num('质量', 'kg', 1, 0.001, 10000, 0.1);
  const radius = num('半径', 'm', 0.2, 0.01, 2, 0.01);
  const height = num('球底离地', 'm', 2, 0.01, 100, 0.1);
  const rest = num('恢复系数', '', 0.65, 0, 1, 0.05);
  const mu = num('摩擦系数', '', 0.35, 0, 1, 0.05);
  const angle = num('坡角', '°', 18, 0, 36, 1);
  const speed = (name, v) => num(name, 'm/s', v, -100, 100, 0.1);
  const massB = num('B 球质量', 'kg', 2, 0.001, 10000, 0.1);
  const macroEnv = {
    gravity,
    air,
    windX,
    gx: num('重力 X', 'm/s²', 0, -100, 100),
    gy: num('重力 Y', 'm/s²', 0, -100, 100),
    windY: speed('风速 Y', 0),
    windZ: speed('风速 Z', 0),
  };
  const microEnv = Object.fromEntries(
    Object.entries(C.rules)
      .filter(([k]) => k !== 'polarize' && !D.matter.magnetic.includes(k))
      .map(([k, f]) => [
        k,
        k === 'exchange'
          ? pick('竞争重配', 'allow', { allow: '允许', block: '禁止' })
          : num(f.name, f.unit, k === 'cooling' ? 0.02 : D.rules[k], f.min, f.max, f.step),
      ]),
  );
  const field = {
    ex: num('电场 X', 'V/Å', 0.012, -0.02, 0.02, 0.001),
    ey: num('电场 Y', 'V/Å', -0.004, -0.02, 0.02, 0.001),
    ez: num('电场 Z', 'V/Å', 0.016, -0.02, 0.02, 0.001),
    wave: pick('场的波形', 'constant', { constant: '恒定场', cosine: '余弦场', pulse: '脉冲场' }),
    cycle: num('周期或脉宽', 'fs', 12, 2, 200, 0.1),
  };
  const chemFields = Object.fromEntries(
    Object.entries(D.chemistry.fields).map(([id, [name, v, lo, hi, step, unit]]) => [
      id,
      num(name, unit, v, lo, hi, step),
    ]),
  );
  const composition = { ...chemFields, ...microEnv };
  // Template-specific terms should not be offered for unrelated molecules.
  delete composition.waterAngle;
  const contact = {
    mass: { ...mass, name: 'A 球质量' },
    massB,
    vx: speed('A 球速度 X', 2),
    vxB: speed('B 球速度 X', -1),
    rest: val(rest, 1),
    offset: num('B 球偏移 Y', 'm', 0, -1.5, 1.5),
    mu: val(mu, 0),
  };
  const clock = (frames) => ({
    steps: num('观察步数', '步', frames, 1, 600, 1),
    rate: pick('实时倍率', '1', { 0.25: '¼×', 0.5: '½×', 1: '1×', 2: '2×', 4: '4×', 8: '8×' }),
    pause: pick('到达观察步数', 'yes', { yes: '自动暂停', no: '继续运行' }),
  });
  const kinds = {};
  function kit(key, title, macro, frames, fields, options = {}) {
    const env = options.env ?? (macro ? macroEnv : microEnv);
    const schema = { ...fields, ...env, ...clock(frames) };
    kinds[key] = {
      key,
      title,
      macro,
      dt: macro ? D.macro.dt : D.DT,
      unit: macro ? 's' : 'fs',
      fields,
      env,
      schema,
      note: options.note || '',
      starter: options.starter,
      read: options.read || {},
      focus: options.focus || 1,
      level: options.level || (macro ? 'micro' : 'atom'),
      seed: options.seed || {},
      example: options.example || '',
    };
  }
  // Each readout specifies a measured quantity, a single adjustable parameter
  // and a bounded search interval in that parameter's own unit.
  const measure = (name, unit, axis, goal, other, lo, hi) => ({
    name,
    unit,
    axis,
    goal,
    other,
    lo,
    hi,
  });
  kit(
    'drop',
    '落体与反弹',
    true,
    80,
    { height, mass, rest, radius, vz: speed('初速度 Z', 0), mu },
    {
      note: '初始高度和反弹高度以球底到平面的距离计，场景仪表读球心高度。反弹峰值按步采样。',
      read: {
        bounce: measure('首次反弹高度', 'm', 'rest', 1, 0.9, 0, 1),
        landing: measure('首次触地时间', 's', 'height', 0.8, 4, 0.05, 8),
        impact: measure('触地法向速度', 'm/s', 'height', 5, 1, 0.05, 8),
      },
    },
  );
  kit(
    'launch',
    '抛体与落点',
    true,
    80,
    {
      height: val(height, 1.2),
      speed: num('发射速度', 'm/s', 5, 0, 100, 0.1),
      pitch: num('仰角', '°', 40, -90, 90, 1),
      mass,
      radius,
      rest,
      mu,
    },
    {
      read: {
        range: measure('首次落点 X', 'm', 'speed', 5, 8, 0.1, 15),
        height: measure('最高离地', 'm', 'pitch', 2, 60, 0, 90),
        landing: measure('首次触地时间', 's', 'height', 1, 2, 0.05, 8),
        launchSpeed: measure('实际初速大小', 'm/s', 'speed', 5, 8, 0.1, 15),
      },
      note: '从 X = 0 发射。仰角从 +X 朝 +Z 量起，落点取首次触地位置。',
    },
  );
  kit(
    'hurdle',
    '越障与定点落地',
    true,
    54,
    {
      ...kinds.launch.fields,
      speed: val(kinds.launch.fields.speed, 6),
      radius: val(radius, 0.05),
      barX: num('障碍位置 X', 'm', 3, 0.5, 80),
      barHeight: num('障碍高度', 'm', 1.6, 0.1, 20),
    },
    {
      read: {
        ...kinds.launch.read,
        clearance: measure('越障净空', 'm', 'pitch', 0.15, 50, 10, 70),
      },
      note: '竖板参与真实碰撞。净空取首次着地前，球心正向经过板中央光电门时球底高出板顶的距离。撞板、绕行或未越过时无净空读数。',
    },
  );
  kit('duel', '两球对撞', true, 44, contact, {
    starter: 'duel',
    seed: { gravity: 0 },
    note: '沿 X 相向运动。给两球同一恢复系数，偏移 Y 可改变碰撞方向。',
    read: {
      transfer: measure('首撞后 B 球速度 X', 'm/s', 'vx', 1.5, 3, 0, 6),
      hitTime: measure('两球首撞时间', 's', 'vx', 1, 1, 0.1, 5),
    },
  });
  kit(
    'spring',
    '弹簧双球',
    true,
    120,
    {
      mass: contact.mass,
      massB,
      stiffness: num('劲度系数', 'N/m', 6, 0.1, 500, 0.5),
      damping: num('弹簧阻尼', 'N·s/m', 0.08, 0, 30, 0.01),
      length: num('原长', 'm', 2.2, 0.2, 5, 0.1),
    },
    {
      starter: 'spring',
      seed: { gravity: 0 },
      note: '两球初距 3 m。用相邻两次同向穿越原长的时间差估计周期。',
      read: {
        period: measure('振动周期', 's', 'stiffness', 1.5, 12, 1, 36),
        extension: measure('末帧伸长', 'm', 'damping', 0, 1.5, 0, 3),
      },
    },
  );
  kit(
    'cart',
    '斜坡与小车',
    true,
    46,
    {
      angle,
      mass: val({ ...mass, name: '载荷' }, 1.2),
      mu: val(mu, 0.65),
      fx: num('推力 X', 'N', 0, -100, 100, 0.1),
    },
    {
      starter: 'cart',
      note: '改变坡角时把小车与支撑板一起转动，地面保持水平。',
      read: { dx: measure('载荷水平位移', 'm', 'angle', 3, 24, 3, 32) },
    },
  );
  kit(
    'drive',
    '四轮驱动与打滑',
    true,
    48,
    {
      mu: val(mu, 0.82),
      motor: num('电机转速', 'rad/s', 9, -60, 60, 1),
      limit: num('最大扭矩', 'N·m', 0.42, 0, 10, 0.01),
      mass: val({ ...mass, name: '车架质量' }, 3.2),
    },
    {
      starter: 'drive',
      note: '转轴驱动四个轮子。两个光电门和速率表记录运动。',
      read: {
        dx: measure('车架水平位移', 'm', 'motor', 3, 5, 0, 18),
        finalSpeed: measure('末帧车速', 'm/s', 'mu', 1.4, 0, 0, 1.2),
      },
    },
  );
  kit(
    'cascade',
    '斜坡碰撞与弹簧车',
    true,
    60,
    {},
    {
      starter: 'cascade',
      focus: 5,
      note: '球推动方块，弹簧牵动车架，光电门控制放行。',
      read: { dx: measure('车架水平位移', 'm', 'gravity', 2, 1.62, 1, 15) },
    },
  );
  kit(
    'piston',
    '氢气与活塞',
    true,
    315,
    {
      amount: num('气量', 'mmol', 33, 1, 100, 1),
      outside: num('外压', 'kPa', 101.325, 1, 300, 0.1),
      mass: val({ ...mass, name: '负载质量' }, 2.4),
    },
    {
      starter: 'piston',
      focus: 5,
      note: '先由四个粒子合成 H₂，再取样驱动负载。宏观每步 0.05 s，微观每步 0.1 fs，两者独立。',
      read: { stroke: measure('末帧活塞行程', 'm', 'amount', 0.4, 24, 16, 45) },
    },
  );
  kit(
    'atom',
    '质子与电子 → 氢原子',
    false,
    80,
    {
      distance: num('初始间距', 'Å', 0.529, 0.2, 4, 0.001),
      ratio: num('环绕速度倍率', '×', 1, 0, 3, 0.05),
      tilt: num('轨道倾角', '°', 50, 0, 180, 1),
    },
    {
      level: 'micro',
      note: '在给定轨道面上按软化库仑模型设置初速。内部轨迹是模型示意，束缚由求解器判定。',
      read: { separation: measure('末帧质子电子间距', 'Å', 'ratio', 0.6, 1.6, 0.6, 1.5) },
    },
  );
  kit(
    'pair',
    '双氢原子相遇',
    false,
    400,
    {
      distance: num('初始核间距', 'Å', 3.8, 0.4, 12, 0.1),
      vx: num('H₁ 速度 X', 'Å/fs', 0.085, -0.5, 0.5, 0.005),
      vxB: num('H₂ 速度 X', 'Å/fs', -0.085, -0.5, 0.5, 0.005),
    },
    {
      note: '从两颗独立的氢原子起算。观察核间距和是否持续束缚，可在主场景点推演未来。',
      seed: { cross: 0 },
      read: { gap: measure('末帧核间距', 'Å', 'vx', 0.8, 0.3, 0.02, 0.36) },
    },
  );
  const approach = (v) => num('每对粒子靠近速度', 'Å/fs', v, 0, 0.25, 0.001);
  const bondLength = measure('末帧平均键长', 'Å', 'approach', 0.96, 0.04, 0.005, 0.09);
  kit(
    'dihydrogen',
    '四粒子 → 氢分子 H₂',
    false,
    275,
    { approach: approach(0.04) },
    {
      starter: 'dihydrogen',
      env: composition,
      note: '两对质子与电子先形成氢原子。可切换微观和原子层级，成键后再读键长。',
      read: { bond: { ...bondLength, goal: 0.75, other: 0.065 } },
    },
  );
  kit(
    'water',
    '四粒子与氧 → 水分子',
    false,
    150,
    { approach: approach(0.024) },
    {
      starter: 'water',
      env: composition,
      note: '由一个氧原子和两对质子、电子起算。仅在形成两条 O–H 键后测量 H–O–H 夹角。',
      read: {
        angle: measure('末帧键角', '°', 'approach', 104.5, 0.04, 0.005, 0.065),
        bond: bondLength,
      },
    },
  );
  kit(
    'exchange',
    '三体换键 · N 与 O–H',
    false,
    280,
    {
      incoming: num('N 入射速率', 'Å/fs', 0.09, 0, 0.4, 0.005),
      offset: num('碰撞偏移', 'Å', 0.05, -3, 3, 0.01),
    },
    {
      starter: 'exchange',
      env: composition,
      focus: 2,
      read: { nh: measure('末帧 N–H 间距', 'Å', 'incoming', 1, 0.065, 0.04, 0.13) },
    },
  );
  kit(
    'nitrogen',
    'N₂ · 电场与极化率',
    false,
    45,
    { bohr: num('初始核间距', 'a₀', 2.22, 1.68, 2.67, 0.01) },
    {
      starter: 'nitrogen',
      env: field,
      note: '通过初始核间距改变电子响应，电场参与受力。读数随原子实际运动更新。',
      seed: { ex: 0, ey: 0, ez: 0.02 },
      read: {
        parallel: measure('末帧轴向极化率', 'Å³', 'bohr', 2.2, 2.074, 1.75, 2.6),
        transverse: measure('末帧横向极化率', 'Å³', 'bohr', 1.53, 2.074, 1.75, 2.6),
        induced: measure('末帧诱导偶极', 'D', 'ez', 0.008, 0, 0, 0.02),
      },
    },
  );
  kit(
    'methylene',
    'CH₂ · 单重态电响应',
    false,
    60,
    {
      angle: num('初始键角', '°', 104, 90, 114, 0.1),
      r1: num('C–H₁', 'Å', 1.112, 1, 1.21, 0.001),
      r2: num('C–H₂', 'Å', 1.078, 1, 1.21, 0.001),
    },
    {
      starter: 'methylene',
      env: field,
      note: '使用单重态响应曲面，几何与电场均进入原子的受力计算。',
      read: {
        dipole: measure('末帧永久偶极', 'D', 'angle', 1.69, 102.38, 92, 112),
        induced: measure('末帧诱导偶极', 'D', 'ez', 0.012, 0, 0, 0.02),
      },
    },
  );
  for (const [key, title] of Object.entries(Q.starts)) {
    if (own(kinds, key)) continue;
    kit(
      key,
      title,
      false,
      150,
      {},
      {
        starter: key,
        env: composition,
        note: '按分子模型初始化，在最后一帧对已形成的键取平均。',
        read: { bond: measure('末帧平均键长', 'Å', 'drag', 1.1, 0.2, 0, 0.4) },
      },
    );
  }
  kit(
    'incline',
    '斜面碰撞',
    true,
    32,
    {
      angle: val(angle, 11),
      height: val({ ...height, name: '球心 Z' }, 2.22),
      mass,
      rest: val(rest, 0.74),
      mu: val(mu, 0.11),
      vx: speed('初速度 X', 2.4),
      vz: speed('初速度 Z', -0.15),
    },
    {
      starter: 'incline',
      note: '改变绝对平面的 Y 轴倾角。保留光滑球的侧向初速 0.76 m/s，观察碰撞和水平位移。',
      read: { dx: measure('末帧水平位移', 'm', 'angle', 5, 22, 0, 36) },
    },
  );
  kit(
    'ramp',
    '绝对平面与投球',
    true,
    48,
    {
      ...kinds.incline.fields,
      vy: speed('初速度 Y', 0),
      planeZ: num('平面中心 Z', 'm', 0, -20, 20),
      angle: num('平面倾角 Y', '°', 11, -80, 80, 1),
      azimuth: num('平面方位角 Z', '°', 0, -180, 180, 1),
    },
    {
      read: {
        ...kinds.incline.read,
        finalSpeed: measure('末帧速率', 'm/s', 'rest', 3, 0.9, 0, 1),
        position: measure('末帧球心高度', 'm', 'vz', 1.2, 2, -3, 4),
        landing: measure('首次碰板时间', 's', 'height', 0.6, 3, 0.5, 5),
      },
      note: '平面中心位于 (0, 0, Z)，先倾斜再绕 Z 旋转。初始高度为球心 Z，水平位移沿 X 测量。',
    },
  );
  kit(
    'mass',
    '同力与不同质量',
    true,
    24,
    {
      mass: contact.mass,
      massB,
      fx: num('推力 X', 'N', 4, -100, 100, 0.1),
      height: val({ ...height, name: '初始球心 Z' }, 1.8),
    },
    {
      starter: 'mass',
      note: '给两球施加相同水平力，计算 A 球与 B 球沿 X 的速度差。',
      read: { deltaV: measure('末帧速度差 A − B', 'm/s', 'massB', 1, 3, 0.3, 5) },
    },
  );
  for (const [key, title, starter, frames] of [
    ['chain', '连续传撞', 'chain', 45],
    ['spin', '偏心撞击与自转', 'spin', 55],
    ['timing', '双门测速', 'timing', 50],
  ]) {
    kit(
      key,
      title,
      true,
      frames,
      {},
      {
        starter,
        seed: ['chain', 'spin', 'timing'].includes(key) ? { gravity: 0 } : {},
        read: { dx: measure('首个物体水平位移', 'm', 'air', 1, 1.225, 0, 10) },
      },
    );
  }
  kit(
    'blank',
    '空白实验台',
    true,
    60,
    {},
    {
      note: '先选环境，再添加物体、仪器和边界，也可以先建空白页，进入三维台继续拖放。',
      read: {
        position: measure('首个运动体末帧 Z', 'm', 'gravity', 0.5, 1.62, 0, 15),
        gateTime: measure('首个运动体首次过门时间', 's', 'gravity', 0.8, 1.62, 0, 15),
        gateSpeed: measure('首个运动体首次过门速率', 'm/s', 'gravity', 3, 1.62, 0, 15),
        finalSpeed: measure('首个运动体末速', 'm/s', 'gravity', 3, 1.62, 0, 15),
        dx: measure('首个运动体水平位移', 'm', 'windX', 1, 5, -10, 10),
      },
    },
  );
  kit(
    'micro',
    '空白微观环境',
    false,
    100,
    {},
    {
      level: 'micro',
      note: '添加粒子、光源或绝对平面。需要同时放置宏观仪器时，从空白实验台开始。',
    },
  );

  const defaults = (s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v.value]));
  function choice(plan, metric) {
    const m = readouts(plan)[metric];
    if (!m) throw Error('没有这项观测');
    return { ...plan, metric, axis: m.axis, goal: m.goal, other: m.other };
  }
  function initial(key = 'drop') {
    if (typeof key !== 'string' || !own(kinds, key)) throw Error('请选择已支持的实验');
    const k = kinds[key],
      metric = Object.keys(k.read)[0];
    const plan = {
      format,
      kit: key,
      name: k.title.slice(0, 28),
      values: { ...defaults(k.schema), ...k.seed },
      parts: [],
      mode: 'compare',
    };
    return metric ? choice(plan, metric) : plan;
  }
  // Copy only the initial physical state. No timeline, storage keys, unrelated
  // pages, user questions or derived analysis are part of the new experiment.
  function capture(page) {
    const state = page.edits?.[0]?.state;
    if (!state || state.frame !== 0 || !state.bodies.length)
      throw Error('本页初态没有器材，请在第 0 步搭建后再读取');
    const plan = initial(state.macro ? 'blank' : 'micro');
    const actions = state.triggers.filter((t) => t.when === 'clock' && t.action === 'pause');
    if (actions.length > 1 || actions.some((t) => t.at > 600 || t.at < 1 || t.repeat))
      throw Error('本页有多段或特殊的时钟暂停，请直接复制场景页以保留原联动');
    const settings = state.macro || state.rules;
    for (const id of Object.keys(kinds[plan.kit].env)) {
      if (own(settings, id))
        plan.values[id] = id === 'exchange' ? (settings[id] ? 'allow' : 'block') : settings[id];
    }
    plan.values.steps = actions[0]?.at || plan.values.steps;
    plan.values.pause = actions.length ? 'yes' : 'no';
    plan.values.rate = String(page.rate || 1);
    plan.name = (page.name.trim() + ' · 初态').slice(0, 28);
    const world = structuredClone(state);
    // Explicitly capture just the first apparatus, excluding future actions.
    delete world.program;
    world.events = [];
    delete world.overflow;
    plan.source = { world, level: page.level || 'micro' };
    return validate(plan);
  }
  const stations = {
    vacuum: ['地球 · 真空', { gravity: 9.81, air: 0 }],
    air: ['地球 · 有空气', { gravity: 9.81, air: 1.225 }],
    moon: ['月球近似', { gravity: 1.62, air: 0 }],
    free: ['零重力', { gravity: 0, air: 0 }],
  };
  const microStations = {
    neutral: ['无外场', { field: 0, fieldY: 0, fieldZ: 0 }],
    probe: ['弱场 +Z', { field: 0, fieldY: 0, fieldZ: 0.01 }],
    reverse: ['反向 −Z', { field: 0, fieldY: 0, fieldZ: -0.01 }],
  };
  function environments(plan) {
    const k = kinds[plan.kit];
    if (k.macro)
      return Object.fromEntries(
        Object.entries(stations).map(([id, [label, fields]]) => [
          id,
          [label, { ...defaults(macroEnv), ...fields }],
        ]),
      );
    if (k.env === field)
      return {
        neutral: ['无外场', { ex: 0, ey: 0, ez: 0, wave: 'constant' }],
        along: ['沿 X', { ex: 0.02, ey: 0, ez: 0, wave: 'constant' }],
        across: ['沿 Z', { ex: 0, ey: 0, ez: 0.02, wave: 'constant' }],
        oscillate: ['余弦场', { ex: 0, ey: 0, ez: 0.02, wave: 'cosine' }],
      };
    return microStations;
  }
  const microTypes = ['p', 'e', 'neutron', 'ion', 'h', 'o', 'c', 'n', 'm'];
  const commonTypes = ['plane', 'beam', 'gate', 'screen', 'probe', ...microTypes];
  const macroTypes = ['ball', 'box', 'wheel', 'board', 'timer', 'meter', 'cell'];
  function allowed(plan) {
    return kinds[plan.kit].macro ? [...macroTypes, ...commonTypes] : commonTypes;
  }
  function partSchema(plan, kind) {
    if (!allowed(plan).includes(kind)) throw Error('当前实验不支持该器材，请检查单位');
    const micro =
      microTypes.includes(kind) ||
      !kinds[plan.kit].macro ||
      ['beam', 'gate', 'screen'].includes(kind);
    const unit = micro ? 'Å' : 'm',
      sp = micro ? 'Å/fs' : 'm/s';
    const fields = {
      x: num('位置 X', unit, 0, -1000, 1000, 0.1),
      y: num('位置 Y', unit, 0, -1000, 1000, 0.1),
      z: num('位置 Z', unit, kind === 'plane' ? 0 : 1.25, -1000, 1000, 0.1),
    };
    if (microTypes.includes(kind) || ['ball', 'box', 'wheel'].includes(kind)) {
      if (kind === 'ion')
        Object.assign(fields, {
          protons: num('质子数 Z', '', 2, 2, 10, 1),
          neutrons: num('中子数 N', '', 2, 0, 20, 1),
          electrons: num('电子数', '', 1, 0, 10, 1),
        });
      for (const k of 'xyz')
        fields['v' + k] = num(
          '速度 ' + k.toUpperCase(),
          sp,
          0,
          micro ? -5 : -100,
          micro ? 5 : 100,
          micro ? 0.005 : 0.1,
        );
    }
    if (['plane', 'board', 'beam', 'gate', 'screen', 'timer', 'box', 'wheel'].includes(kind)) {
      for (const [key, label] of [
        ['rx', 'X'],
        ['ry', 'Y'],
        ['a', 'Z'],
      ])
        fields[key] = num(
          '旋转 ' + label,
          '°',
          key === 'ry' && ['gate', 'screen', 'timer'].includes(kind) ? 90 : 0,
          -360,
          360,
          1,
        );
    }
    if (['ball', 'box', 'wheel'].includes(kind)) Object.assign(fields, { massKg: mass, rest, mu });
    if (['ball', 'wheel'].includes(kind)) fields.radius = radius;
    if (plan.bench && kind === 'ball') {
      fields.tempK = num('初始温度', 'K', 293.15, 1, 5000);
      fields.heatCapacity = num('质量比热容', 'J/(kg·K)', 900, 1, 1e5);
    }
    if (['box', 'board'].includes(kind))
      Object.assign(fields, {
        length: num('长', 'm', kind === 'board' ? 4 : 0.5, 0.05, 20),
        width: num('宽', 'm', kind === 'board' ? 1.5 : 0.5, 0.05, 20),
      });
    if (kind === 'box') fields.height = num('高', 'm', 0.5, 0.05, 20);
    if (['board', 'plane'].includes(kind))
      Object.assign(fields, {
        rest,
        mu,
        solid: pick('表面', 'bounce', { bounce: '碰撞反弹', stick: '吸附固定', pass: '允许穿过' }),
      });
    if (kind === 'plane')
      Object.assign(fields, {
        separate: pick('跨面作用', 'allow', { allow: '允许作用', block: '隔离' }),
        light: pick('光线', 'mirror', { mirror: '反射', transmit: '透射', absorb: '吸收' }),
      });
    if (kind === 'beam') fields.energy = num('光子能量', 'eV', 15, 0.1, 100, 0.1);
    if (kind === 'gate') fields.aperture = num('孔半径', 'Å', 0.32, 0.01, 0.8);
    if (kind === 'probe' || kind === 'timer') fields.rad = num('探测半径', unit, 0.65, 0.05, 10);
    if (kind === 'meter')
      Object.assign(fields, {
        subject: num('对象编号', '', 1, 1, 48, 1),
        channel: pick(
          '测量量',
          'speed',
          Object.fromEntries(
            Object.entries(D.meter.channels).map(([k, v]) => [k, v[0] + ' · ' + v[1]]),
          ),
        ),
        every: num('采样间隔', '步', 1, 1, 400, 1),
      });
    if (kind === 'cell')
      Object.assign(fields, {
        amount: num('气量', 'mmol', 20, 0, 1000),
        volume: num('容积', 'L', 1.36, 0.5, 100),
      });
    return fields;
  }
  const part = (plan, kind, values = {}) => ({
    kind,
    values: { ...defaults(partSchema(plan, kind)), ...values },
  });
  function checkValue(f, v) {
    if (f.options) {
      if (typeof v !== 'string' || !own(f.options, v)) throw Error('请检查「' + f.name + '」选项');
    } else if (
      !Number.isFinite(v) ||
      v < f.min ||
      v > f.max ||
      (f.step === 1 && ['步', ''].includes(f.unit) && !Number.isInteger(v))
    ) {
      throw Error(
        f.name +
          '应在 ' +
          f.min +
          ' 至 ' +
          f.max +
          ' ' +
          f.unit +
          ' 之间' +
          (f.unit === '步' ? '，请填整数' : ''),
      );
    }
  }
  const record = (o) =>
    o !== null &&
    typeof o === 'object' &&
    !Array.isArray(o) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(o));
  function exact(v, keys) {
    if (!record(v) || Object.keys(v).length !== keys.length || keys.some((k) => !own(v, k)))
      throw Error('预设字段不完整或包含不支持的内容');
  }
  function checkFields(values, schema) {
    exact(values, Object.keys(schema));
    for (const [key, f] of Object.entries(schema)) checkValue(f, values[key]);
  }
  function axes(plan) {
    const k = kinds[plan.kit];
    return Object.keys(k.schema).filter(
      (key) =>
        !k.schema[key].options &&
        !['rate', 'steps'].includes(key) &&
        !(key === 'cycle' && plan.values.wave === 'constant'),
    );
  }
  function validate(plan) {
    if (!record(plan) || plan.format !== format) throw Error('请使用世界实验室导出的条件预设 JSON');
    const base = initial(plan.kit),
      k = kinds[plan.kit];
    const keys = Object.keys(base);
    if (own(plan, 'bench')) {
      bench.validate(plan);
      if (!base.metric) keys.push('goal', 'other', 'axis', 'metric');
      keys.push('bench');
    }
    if (own(plan, 'source')) {
      if (!['blank', 'micro'].includes(plan.kit)) throw Error('仅空白模板允许引用本页初态');
      exact(plan.source, ['world', 'level']);
      const { world, level } = plan.source;
      if (
        !record(world) ||
        world.program !== undefined ||
        !!world.macro !== k.macro ||
        !['atom', 'micro'].includes(level) ||
        world.frame !== 0 ||
        !Array.isArray(world.bodies) ||
        !world.bodies.length ||
        JSON.stringify(world).length > 95000
      )
        throw Error('初态单位、大小或对象不适用');
      N.validate(N.page('预设来源', world));
      keys.push('source');
    }
    if (own(plan, 'research')) keys.push('research');
    exact(plan, keys);
    if (
      typeof plan.name !== 'string' ||
      !plan.name.trim() ||
      plan.name.length > 28 ||
      /[\u0000-\u001f]/.test(plan.name)
    )
      throw Error('实验名称需为 1 至 28 个字符');
    if (!Array.isArray(plan.parts) || plan.parts.length > 24) throw Error('最多追加 24 件器材');
    checkFields(plan.values, k.schema);
    if (
      k.env === field &&
      Math.abs(plan.values.cycle * 10 - Math.round(plan.values.cycle * 10)) > 1e-8
    )
      throw Error('周期请精确到 0.1 fs');
    for (const item of plan.parts) {
      exact(item, ['kind', 'values']);
      checkFields(item.values, partSchema(plan, item.kind));
      if (item.kind === 'ion' && !D.matter.valid({ ...item.values, k: 'ion' }))
        throw Error('离子电子数不能超过质子数加 1');
    }
    if (!['compare', 'target', 'max', 'min'].includes(plan.mode))
      throw Error('请选择对照或目标优化');
    if (base.metric || plan.bench) {
      if (
        typeof plan.metric !== 'string' ||
        !own(readouts(plan), plan.metric) ||
        !axes(plan).includes(plan.axis)
      )
        throw Error('请检查观测量与调节参数');
      checkValue(k.schema[plan.axis], plan.other);
      if (!Number.isFinite(plan.goal) || Math.abs(plan.goal) > 1e6)
        throw Error('请填写有效的目标读数');
    }
    if (own(plan, 'research')) (node ? require('./live-search.js') : LiveSearch).validate(plan);
    return plan;
  }
  function seedAtom(w, v) {
    const A = D.scale,
      { axis, tangent } = A.mechanics.orientation(v.tilt, 28, 35);
    const m = A.masses,
      center = P.V(0, 0, 1.35);
    const speed = A.circularSpeed(v.distance, v.electric) * v.ratio;
    for (const [k, f] of [
      ['p', -m.e / (m.e + m.p)],
      ['e', m.p / (m.e + m.p)],
    ]) {
      const pos = P.offset(center, axis, v.distance * f),
        vel = P.times(tangent, speed * f);
      D.add(w, k, { ...pos, vx: vel.x, vy: vel.y, vz: vel.z });
    }
  }
  function apparatus(plan) {
    const { kit: key, values: v } = plan,
      k = kinds[key];
    let w = D.blank(),
      camera;
    switch (key) {
      case 'drop':
      case 'launch':
      case 'hurdle': {
        D.macro.enable(w);
        const a = (v.pitch * Math.PI) / 180;
        const b = D.add(w, 'ball', {
          z: v.height + v.radius,
          radius: v.radius,
          massKg: v.mass,
          mu: v.mu,
          rest: v.rest,
          vx: key === 'drop' ? 0 : v.speed * Math.cos(a),
          vz: key === 'drop' ? v.vz : v.speed * Math.sin(a),
        });
        D.add(w, 'plane', { z: 0, ry: 0, rest: v.rest, mu: v.mu, separate: 'allow' });
        D.add(w, 'meter', {
          subject: b.id,
          channel: key === 'drop' ? 'z' : 'vx',
          edge: 'off',
          x: -1.92,
          y: 0.25,
          z: Math.min(1.4, v.height * 0.6 + 0.6),
        });
        if (key === 'hurdle') {
          if (v.barX <= v.radius + 0.07) throw Error('起点与障碍重叠，请增大障碍距离或缩小球半径');
          D.add(w, 'board', {
            x: v.barX,
            z: v.barHeight / 2,
            length: v.barHeight,
            width: 2,
            ry: 90,
            rest: 0.15,
            mu: 0.35,
          });
          D.add(w, 'timer', {
            x: v.barX,
            z: v.barHeight + 1.5,
            ry: 90,
            rad: 3.5,
            direction: 'positive',
          });
        }
        const g = Math.max(0.05, v.gravity);
        const t = Math.min(
          v.steps * D.macro.dt,
          (b.vz + Math.sqrt(b.vz * b.vz + 2 * g * v.height)) / g,
        );
        const peak = Math.max(v.barHeight || 0, b.z + Math.max(0, b.vz) ** 2 / (2 * g));
        const dx = Math.max(v.barX || 0, b.vx * t);
        camera = {
          yaw: 0.18,
          pitch: 0.25,
          center: P.V(dx / 2, 0, peak / 2),
          zoom: Math.max(0.01, Math.min(1.7, 4.5 / (peak + 0.8), 8 / (dx + 1.7))),
        };
        break;
      }
      case 'duel':
      case 'spring': {
        w = C.interactionScene(key);
        const [a, b] = w.bodies;
        a.massKg = v.mass;
        b.massKg = v.massB;
        if (key === 'duel') {
          for (const o of [a, b]) Object.assign(o, { mu: v.mu, rest: v.rest });
          a.vx = v.vx;
          b.vx = v.vxB;
          b.y = v.offset;
        } else
          Object.assign(w.springs[0], {
            length: v.length,
            stiffness: v.stiffness,
            damping: v.damping,
          });
        D.add(w, 'meter', {
          x: 0.2,
          y: 0.8,
          z: 2.3,
          channel: key === 'duel' ? 'vx' : 'extension',
          subject: b.id,
          reference: a.id,
          edge: 'off',
        });
        break;
      }
      case 'cart': {
        w = C.cartScene();
        const board = w.bodies.find((o) => o.k === 'board');
        board.mu = v.mu;
        C.tuneCart(w, 1, board.id, { ry: v.angle, massKg: v.mass, fx: v.fx });
        break;
      }
      case 'drive':
        w = C.driveScene();
        w.bodies[0].massKg = v.mass;
        w.bodies.find((o) => o.k === 'plane').mu = v.mu;
        C.tuneMotor(w, 1, { speed: v.motor, limit: v.limit, damping: 0 }, true);
        break;
      case 'cascade':
        w = Chain.scene();
        break;
      case 'incline':
      case 'ramp':
        w = Impact.scene();
        Object.assign(w.bodies[0], {
          massKg: v.mass,
          rest: v.rest,
          mu: v.mu,
          z: v.height,
          vx: v.vx,
          vz: v.vz,
        });
        Object.assign(w.bodies[1], { ry: v.angle, rest: v.rest, mu: v.mu });
        if (key === 'ramp') {
          Object.assign(w.bodies[0], { vy: v.vy });
          Object.assign(w.bodies[1], { z: v.planeZ, a: v.azimuth });
          const normal = P.basis(w.bodies[1]).n;
          if (P.inner(P.diff(w.bodies[0], w.bodies[1]), normal) < w.bodies[0].radius - 1e-8)
            throw Error('小球初态需位于绝对平面上方，请检查球心高度和倾角');
        }
        break;
      case 'mass':
        w = C.massScene();
        for (const [i, b] of w.bodies.slice(0, 2).entries())
          Object.assign(b, { massKg: i ? v.massB : v.mass, fx: v.fx, z: v.height });
        break;
      case 'chain':
        w = C.interactionScene('chain');
        break;
      case 'spin':
        w = C.spinScene();
        break;
      case 'timing':
        w = C.timingScene();
        break;
      case 'piston':
        w = C.pistonScene();
        w.bodies.find((o) => o.k === 'cell').amount = v.amount;
        w.bodies.find((o) => o.k === 'box').massKg = v.mass;
        w.pistons[0].outside = v.outside;
        break;
      case 'atom':
        seedAtom(w, v);
        camera = {
          center: P.V(0, 0, 1.35),
          pitch: 0.28,
          yaw: 0.2,
          zoom: Math.min(4, 2.1 / v.distance),
        };
        break;
      case 'pair':
        for (const side of [-1, 1])
          D.add(w, 'h', { x: side * v.distance * 0.5, z: 1.4, vx: side < 0 ? v.vx : v.vxB });
        camera = {
          center: P.V(0, 0, 1.4),
          pitch: 0.27,
          yaw: 0.1,
          zoom: Math.min(2.2, 7 / (v.distance + 0.8)),
        };
        break;
      case 'methylene':
      case 'nitrogen': {
        const page = R.page(key, '', 'current');
        w = page.edits[0].state;
        camera = page.camera;
        R.setGeometry(
          w,
          key === 'nitrogen' ? { bohr: v.bohr } : { angle: v.angle, r1: v.r1, r2: v.r2 },
        );
        F.retune(w, [v.ex, v.ey, v.ez]);
        F.program(w, v.wave, v.cycle);
        break;
      }
      case 'blank':
      case 'micro':
        if (plan.source) w = structuredClone(plan.source.world);
        if (k.macro) D.macro.enable(w);
        break;
      default: {
        w = Q.scene(key, 0, key === 'exchange' ? { speed: v.incoming, offset: v.offset } : {});
        if (['water', 'dihydrogen'].includes(key)) {
          const d = v.approach - k.fields.approach.value;
          for (const o of w.bodies.filter((o) => o.k === 'p' || o.k === 'e'))
            o.vx += (o.id <= (key === 'water' ? 3 : 2) ? 1 : -1) * d;
        }
      }
    }
    if (k.macro) {
      for (const key of Object.keys(macroEnv)) w.macro[key] = v[key];
    } else if (k.env !== field) {
      for (const id of Object.keys(k.env))
        if (own(D.rules, id)) w.rules[id] = id === 'exchange' ? v[id] === 'allow' : v[id];
      if (k.env === composition)
        D.chemistry.configure(
          w,
          Object.fromEntries(
            Object.keys(chemFields)
              .filter((id) => own(v, id))
              .map((id) => [id, v[id]]),
          ),
        );
    }
    w.triggers = w.triggers.filter((t) => t.when !== 'clock' || t.action !== 'pause');
    if (v.pause === 'yes')
      w.triggers.push({
        when: 'clock',
        at: v.steps,
        action: 'pause',
        target: 0,
        source: 0,
        repeat: false,
        value: 0,
        done: false,
      });
    for (const { kind, values } of plan.parts) {
      if (kind === 'cell') D.add(w, kind, { ...values, target: values.volume });
      else if (kind === 'meter') {
        const b = D.byId(w, values.subject);
        if (
          !b ||
          !(D.macro.isBody(b) || b.k === 'cell') ||
          !own(D.meter.available(b), values.channel)
        )
          throw Error('仪表请绑定到先加入的运动物体或气室，并选用对应通道');
        D.add(w, kind, { ...values, edge: 'off' });
      } else D.add(w, kind, values);
    }
    if (plan.bench) bench.configure(plan, w);
    return { w, camera };
  }
  function build(plan) {
    validate(plan);
    const k = kinds[plan.kit],
      { w, camera } = apparatus(plan);
    const p = N.page(plan.name.trim(), w);
    if (plan.bench) {
      const audit = bench.audit(plan, w);
      if (!audit.ok) throw Error(audit.errors.join('；'));
    }
    p.level = plan.source?.level || k.level;
    p.running = false;
    p.rate = Number(plan.values.rate);
    if (k.starter) p.macroStarter = k.starter;
    if (k.env === field) p.structureTab = 'electron';
    if (camera) p.camera = camera;
    if (w.bodies.length)
      p.selected =
        plan.kit === 'blank'
          ? (w.bodies.find(D.macro.isBody) || w.bodies[0]).id
          : plan.source
            ? w.bodies[0].id
            : k.focus;
    if (!camera && (plan.source || plan.parts.length)) p.camera = frame(p);
    if (plan.bench) p.selected = plan.bench.a;
    p.edits[0].action = '搭建 · ' + k.title;
    p.setup = structuredClone(plan);
    return N.validate(p);
  }
  function inventory(w) {
    const counts = new Map();
    const add = (title, n) => {
      if (n) counts.set(title, (counts.get(title) || 0) + n);
    };
    for (const b of w.bodies)
      add(b.k === 'meter' ? '仪表 · ' + D.meter.channels[b.channel][0] : D.labels[b.k], 1);
    for (const [list, label] of [
      ['springs', '弹簧'],
      ['rods', '连杆'],
      ['hinges', '转轴'],
      ['pistons', '气缸'],
    ])
      add(label, w[list]?.length);
    add('事件联动', w.triggers.filter((t) => t.when !== 'clock').length);
    return Array.from(counts, ([title, count]) => ({ title, count }));
  }
  function frame(page) {
    if (page.camera) return structuredClone(page.camera);
    const w = page.edits[0].state,
      points = w.bodies.filter((o) => o.k !== 'plane');
    if (!points.length) return { center: P.V(0, 0, 0.5), zoom: 1, pitch: 0.4, yaw: 0.2 };
    const fit = E.framePaths(points, 0.6);
    if (!w.macro) fit.zoom = Math.min(2.4, fit.zoom * 1.32);
    if (page.macroStarter === 'cascade')
      return { center: P.V(0, 0, 0.8), zoom: 1.05, pitch: 0.32, yaw: -0.2 };
    if (page.macroStarter === 'cart')
      return { center: P.V(-0.6, 0, 1.4), zoom: 1.48, pitch: 0.4, yaw: 0.36 };
    return fit;
  }
  function frameTrial(tape) {
    if (!tape.now.frame || !tape.now.macro) return frame(tape.page);
    const start = tape.states[0] || tape.page.edits[0].state;
    const points = start.bodies.filter((b) => b.k !== 'plane' && b.k !== 'meter');
    for (const w of tape.states)
      if (w) for (const b of w.bodies) if (D.macro.isBody(b)) points.push(b);
    if (!points.length) return frame(tape.page);
    const { yaw, pitch } = frame(tape.page);
    return E.framePaths(points, 0.48, { yaw, pitch });
  }

  const length = (a, b) => P.norm(P.diff(a, b));
  const tidy = (x) => (Number.isFinite(x) ? +x.toPrecision(9) : null);
  function selected(plan) {
    if (
      plan.kit === 'blank' &&
      !plan.parts.some((p) => ['ball', 'box', 'wheel'].includes(p.kind)) &&
      !plan.source?.world.bodies.some(D.macro.isBody)
    )
      return null;
    return readouts(plan)[plan.metric] || null;
  }
  function monitor(plan, start) {
    const key = selected(plan) ? plan.metric : null;
    const focus =
        plan.kit === 'blank' ? start.bodies.find(D.macro.isBody)?.id : kinds[plan.kit].focus,
      first = D.byId(start, focus);
    const x = first?.x || 0;
    const events = [],
      samples = [],
      crossings = [];
    let landing = null,
      hit = null,
      apex = null,
      top = false,
      highest = null,
      last = null,
      acquired = false,
      cross = null,
      blocked = false,
      gate = null;
    function step(w) {
      const b = D.byId(w, focus),
        next = D.frameEvents(w);
      for (const e of next) {
        if (e.type !== 'trigger' && events.length < 12)
          events.push({ frame: w.frame, text: e.text });
        if (e.type === 'hit' && e.id === 1 && e.target === 2 && e.wallMotion) {
          if (!landing) landing = e;
          else if (apex !== null) top = true;
        }
        if (
          e.type === 'hit' &&
          e.after &&
          ((e.id === 1 && e.target === 2) || (e.id === 2 && e.target === 1))
        )
          hit ??= e;
        if (e.type === 'fill') acquired = true;
        if (e.id === focus && e.type === 'cross' && (!gate || e.seconds < gate.seconds)) gate = e;
        if (key === 'clearance' && e.id === 1) {
          if (e.type === 'hit' && e.target === 4 && (!landing || e.seconds <= landing.seconds))
            blocked = true;
          if (
            e.type === 'cross' &&
            e.target === 5 &&
            e.direction === 'positive' &&
            (!landing || e.seconds < landing.seconds) &&
            Math.abs(e.y) <= 1
          )
            cross ??= e;
        }
      }
      function sample() {
        switch (key) {
          case 'bounce':
          case 'height': {
            const z = Math.max(0, b.z - b.radius);
            highest = Math.max(highest ?? 0, z);
            if (landing && !top) {
              apex = Math.max(apex ?? 0, z);
              if (b.vz <= 0 || !landing.wallMotion.after.z) top = true;
            }
            return z;
          }
          case 'landing':
          case 'impact':
            return b.z - b.radius;
          case 'clearance':
            return b.z - b.radius - plan.values.barHeight;
          case 'range':
          case 'dx':
            return b.x - x;
          case 'position':
            return b.z;
          case 'gateTime':
            return b.x;
          case 'gateSpeed':
          case 'launchSpeed':
            return P.norm(D.vel(b));
          case 'deltaV':
            return b.vx - D.byId(w, 2).vx;
          case 'hitTime':
          case 'transfer':
            return D.byId(w, 2).vx;
          case 'finalSpeed':
            return P.norm(D.vel(b));
          case 'period':
          case 'extension': {
            const extension = length(b, D.byId(w, 2)) - w.springs[0].length;
            if (last > 0 && extension <= 0)
              crossings.push((w.frame - 1 + last / (last - extension)) * D.macro.dt);
            return extension;
          }
          case 'stroke':
            return acquired ? w.pistons[0].x : null;
          case 'separation': {
            const a = D.scale.find(w, '1'),
              e = D.scale.find(w, '2');
            return a && e ? length(a.state, e.state) : null;
          }
          case 'gap': {
            const a = D.scale.find(w, 'H1.1p'),
              e = D.scale.find(w, 'H2.1p');
            if (!a || !e) return null;
            if (a.host === e.host && a.host.k === 'm') return a.host.bond;
            return a.host.k === 'h' && e.host.k === 'h' ? length(a.host, e.host) : null;
          }
          case 'nh': {
            const n = D.byId(w, 3),
              h = D.byId(w, 2);
            return n && h ? length(n, h) : null;
          }
          case 'angle':
          case 'bond': {
            const r = D.inspectChem(w);
            if (key === 'angle') return r?.angles.find((a) => a.center.k === 'o')?.theta ?? null;
            if (!r?.links.length) return null;
            return r.links.reduce((s, l) => s + l.r, 0) / r.links.length;
          }
          case 'dipole':
          case 'induced':
          case 'parallel':
          case 'transverse': {
            const state = F.evaluate(w, w.chem.drive);
            if (!state) return null;
            if (key === 'dipole' || key === 'induced')
              return Math.hypot(...(key === 'dipole' ? state.permanent : state.induced));
            return state.electronic?.surface?.[key] ?? null;
          }
          default:
            return null;
        }
      }
      last = sample();
      samples.push(tidy(last));
    }
    function result() {
      const measured = selected(plan);
      const v = plan.values;
      let value = last,
        reason = '',
        trace = measured ? [measured.name.replace('末帧', ''), measured.unit] : ['场景', ''];
      switch (key) {
        case 'bounce':
          value = top ? apex : null;
          trace = ['球底离地', 'm'];
          break;
        case 'landing':
          value = landing?.seconds;
          trace = ['球底离地', 'm'];
          break;
        case 'launchSpeed':
          value = samples[0];
          trace = ['速率', 'm/s'];
          break;
        case 'impact':
          value = landing?.closing;
          trace = ['球底离地', 'm'];
          break;
        case 'height':
          value = highest;
          trace = ['球底离地', 'm'];
          break;
        case 'range':
          value = landing?.x;
          trace = ['水平位移', 'm'];
          break;
        case 'clearance':
          value =
            !blocked && cross && (!landing || cross.seconds < landing.seconds)
              ? cross.z - first.radius - v.barHeight
              : null;
          trace = ['球底相对板顶高度', 'm'];
          break;
        case 'transfer':
          value = hit?.after[hit.id === 2 ? 0 : 1]?.x;
          trace = ['B 球速度 X', 'm/s'];
          break;
        case 'gateTime':
          value = gate?.seconds;
          trace = ['位置 X', 'm'];
          break;
        case 'gateSpeed':
          value = gate?.speed;
          trace = ['速率', 'm/s'];
          break;
        case 'hitTime':
          value = hit?.seconds;
          trace = ['B 球速度 X', 'm/s'];
          break;
        case 'period':
          value = crossings.length >= 2 ? crossings[1] - crossings[0] : null;
          trace = ['弹簧伸长', 'm'];
          break;
      }
      if (measured && !Number.isFinite(value)) {
        if (['bounce', 'landing', 'impact', 'range'].includes(key))
          reason = landing
            ? '仍在上升，延长观察步数再试'
            : '还没触地，请检查重力、初速度或延长观察步数';
        else if (key === 'clearance')
          reason = blocked ? '落地前撞到障碍板' : '着地前未正向越过板顶光电门';
        else if (key === 'gateTime' || key === 'gateSpeed')
          reason = '首个运动体尚未过门，请检查光电门位置、方向和观测时长';
        else if (['transfer', 'hitTime'].includes(key))
          reason = '两球未相撞，检查相对速度、偏移或延长时间';
        else if (key === 'period') reason = '未测得完整周期，请改变初始伸长、减小阻尼或延长时间';
        else if (key === 'stroke') reason = '气室尚未取样，请等待 H₂ 形成';
        else if (['angle', 'bond'].includes(key))
          reason = '末帧缺少所需化学键，检查成键事件或延长观察';
        else reason = '观察对象或响应条件不再适用';
      }
      return {
        metric: key || null,
        unit: measured?.unit || '',
        value: tidy(value),
        reason,
        trace,
        samples,
        events,
        steps: samples.length - 1,
        dt: kinds[plan.kit].dt,
        axisValue: v[plan.axis] ?? null,
      };
    }
    return { step, result };
  }
  // One physical trajectory for all channels, including actual published pages.
  function instruments(plan, start) {
    if (plan.bench) return bench.instruments(plan, start);
    if (!plan.research) return monitor(plan, start);
    const channels = [...new Set([plan.metric, ...plan.research.goals.map((g) => g.key)])].map(
      (metric) => monitor({ ...plan, metric }, start),
    );
    return {
      step(w) {
        for (const c of channels) c.step(w);
      },
      result() {
        const readings = channels.map((c) => c.result());
        return {
          ...readings[0],
          readings: Object.fromEntries(
            readings.map(({ metric, value, unit, reason, trace, samples }) => [
              metric,
              { value, unit, reason, trace, samples },
            ]),
          ),
        };
      },
    };
  }
  function* trial(plan, view = null) {
    const page = build(plan);
    const tape = new N.Tape(page);
    const watch = instruments(plan, tape.now);
    watch.step(tape.now);
    for (let i = 0; i < plan.values.steps; i++) {
      tape.advance();
      const w = tape.now;
      if (
        w.bodies.some((o) => !['x', 'y', 'z', 'vx', 'vy', 'vz'].every((k) => Number.isFinite(o[k])))
      )
        throw Error('积分出现无效值，请减小速度、受力或观察步数');
      watch.step(w);
      if (view) view(tape, watch.live?.());
      if (view || i % 3 === 0 || w.stop) yield { frame: w.frame, total: plan.values.steps };
      if (w.stop) break;
    }
    return watch.result();
  }
  function complete(task) {
    for (;;) {
      const item = task.next();
      if (item.done) return item.value;
    }
  }
  function comparePlan(plan) {
    validate(plan);
    if (!selected(plan)) throw Error('请先选择带观测量的实验');
    return validate({
      ...structuredClone(plan),
      values: { ...plan.values, [plan.axis]: plan.other },
    });
  }
  function span(plan) {
    const m = selected(plan),
      f = kinds[plan.kit].schema[plan.axis],
      v = plan.values[plan.axis];
    if (!f || !m) throw Error('该方案没有可优化的观测量');
    if (m.axis === plan.axis) return [Math.min(v, m.lo), Math.max(v, m.hi)];
    if (plan.axis === 'pitch') return [Math.min(v, 0), 90];
    const r = Math.max(Math.abs(v) * 0.75, Math.abs(plan.other - v), f.step * 5);
    return [Math.max(f.min, v - r), Math.min(f.max, v + r)];
  }
  // The first pass brackets plausible controls. The second pass refines
  // near the best measured candidate. The original point always competes.
  function* explore(plan) {
    validate(plan);
    if (!selected(plan)) throw Error('请先选择观测项');
    const v = plan.values[plan.axis],
      target = plan.goal;
    const rows = [],
      seen = new Set();
    let best = null,
      base = null;
    const test = function* (value) {
      if (seen.has(value)) return;
      seen.add(value);
      const next = { ...plan, values: { ...plan.values, [plan.axis]: value } };
      let r;
      try {
        const work = trial(next);
        for (;;) {
          const step = work.next();
          if (step.done) {
            r = step.value;
            break;
          }
          yield { ...step.value, attempt: rows.length + 1, value };
        }
      } catch (err) {
        if (!rows.length || plan.mode === 'compare') throw err;
        rows.push({ parameter: value, value: null, reason: err.message });
        return;
      }
      if (!base) base = r;
      const error =
        r.value === null
          ? null
          : plan.mode === 'max'
            ? -r.value
            : plan.mode === 'min'
              ? r.value
              : Math.abs(r.value - target);
      rows.push({ parameter: value, value: r.value, reason: r.reason });
      if (plan.mode === 'compare' || (error !== null && (!best || error < best.error - 1e-10)))
        best = { error, parameter: value, run: r };
    };
    yield* test(v);
    if (plan.mode === 'compare') {
      if (v === plan.other) throw Error('A、B 条件相同，请给 B 组设置不同的值');
      yield* test(plan.other);
    } else {
      const [lo, hi] = span(plan);
      const key = plan.axis;
      const round = (x) =>
        Math.max(lo, Math.min(hi, key === 'cycle' ? +x.toFixed(1) : +x.toPrecision(8)));
      const step = (hi - lo) / 8;
      for (let i = 0; i <= 8; i++) yield* test(round(lo + step * i));
      if (best) {
        const center = best.parameter;
        for (const i of [-3, -2, -1, 1, 2, 3]) yield* test(round(center + (i * step) / 4));
        // A local interpolation only proposes another input. Never replace
        // a simulated readout with the fitted line itself.
        for (let i = 0; i < 3 && plan.mode === 'target'; i++) {
          if (best.error < 1e-7) break;
          const ordered = rows
            .filter((r) => r.value !== null)
            .sort((a, b) => a.parameter - b.parameter);
          const j = ordered.findIndex((r) => r.parameter === best.parameter);
          const near = [ordered[j - 1], ordered[j + 1]]
            .filter(Boolean)
            .find((r) => (target - r.value) * (target - best.run.value) < 0);
          if (!near) break;
          const next = round(
            best.parameter +
              ((target - best.run.value) * (near.parameter - best.parameter)) /
                (near.value - best.run.value),
          );
          if (seen.has(next)) break;
          yield* test(next);
        }
        if (plan.mode === 'max' || plan.mode === 'min') {
          const local = best.parameter;
          for (const i of [-2, -1, 1, 2]) yield* test(round(local + (i * step) / 16));
        }
      }
    }
    const changed = !!best && best.parameter !== v;
    const next = changed
      ? { ...structuredClone(plan), values: { ...plan.values, [plan.axis]: best.parameter } }
      : null;
    return { mode: plan.mode, base, alternative: changed ? best.run : null, rows, next };
  }
  // Resolve from actual committed frames. A later edit must not turn a
  // design target into a measurement or carry a previous run's value.
  const verified = new WeakMap();
  function observation(tape) {
    const p = tape.page,
      s = p.setup;
    if (!s || !selected(s) || tape.now.frame < s.values.steps) return null;
    const until = s.values.steps;
    const cached = verified.get(p);
    const token = tape.states[until];
    if (cached && token && cached.token === token && cached.setup === s) return cached.observation;
    if (
      p.edits.some(
        (e, i) => e.state.frame <= until && (i > 0 || !e.action.startsWith('搭建 · ')),
      ) ||
      Object.keys(p.moves || {}).some((n) => Number(n) <= until)
    )
      return { value: null, reason: '观察期内手动改过场景，原方案需重新试算' };
    try {
      const m = instruments(s, tape.states[0]);
      for (const w of tape.history(until)) m.step(w);
      const r = m.result();
      const result = {
        metric: s.metric,
        step: until,
        unit: r.unit,
        value: r.value,
        reason: r.reason,
      };
      if (r.readings)
        result.readings = Object.fromEntries(
          Object.entries(r.readings).map(([id, { value, unit, reason }]) => [
            id,
            { value, unit, reason },
          ]),
        );
      if (r.audit) result.audit = r.audit;
      if (token) verified.set(p, { setup: s, token, observation: result });
      return result;
    } catch {
      return { value: null, reason: '对象与预设不匹配，无法核对原观测量' };
    }
  }
  function describe(tape) {
    const r = observation(tape);
    if (!r) return '';
    if (r.readings && tape.page.setup.research)
      return (node ? require('./live-search.js') : LiveSearch).describe(tape.page.setup, r);
    if (r.reason) return r.reason;
    const s = tape.page.setup,
      m = selected(s);
    const diff =
      s.mode === 'target'
        ? '，与目标相差 ' + Number(Math.abs(r.value - s.goal).toPrecision(4)) + ' ' + m.unit
        : '';
    return (
      '第 ' +
      r.step +
      ' 步 · ' +
      m.name +
      ' ' +
      Number(r.value.toPrecision(7)) +
      ' ' +
      m.unit +
      diff
    );
  }
  return {
    format,
    bohr: R.bohr,
    kinds,
    readouts,
    bench,
    instrument,
    instruments,
    initial,
    capture,
    choice,
    axes,
    environments,
    allowed,
    partSchema,
    part,
    validate,
    build,
    frame,
    frameTrial,
    inventory,
    monitor,
    trial,
    complete,
    comparePlan,
    span,
    selected,
    explore,
    tidy,
    observation,
    describe,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveBuilder;
