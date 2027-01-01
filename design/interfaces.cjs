'use strict';
const apiVersion = '1.29.0';
const S = require('./domain.js');
const E = require('./engine.js');
const L = require('../src/study.js');
const P = require('../src/particles.js');
const I = require('../src/inquiry.js');
const { object, list, pick } = S;
const templates = () => ({ templates: structuredClone(S.presets) });
const validate = ({ workflow }) => {
  const problems = S.problems(workflow);
  return { valid: problems.length === 0, problems };
};
const Models = require('../src/live-models.js'),
  D = require('../src/live-dynamics.js'),
  C = require('../src/live-controls.js');
const A = D.scale,
  K = A.mechanics;
const num11 = (minimum, maximum) => ({ type: 'number', minimum, maximum });
const formulaInput = object({ id: pick(...Models.cases.map((c) => c.id)), x: { type: 'number' } });
const params = object({});
for (const fields of Object.values(Models.extras))
  for (const [name, , , , lo, hi] of fields) params.properties[name] = num11(lo, hi);
formulaInput.properties.params = params;
function solveFormula({ id, x, params = {} }) {
  const fields = (Models.extras[id] || []).map((r) => r[0]);
  if (Object.keys(params).some((k) => !fields.includes(k)))
    throw new RangeError('参数不适用于所选模型');
  const r = Models.manual(id, x, params);
  return {
    id,
    x,
    metric: r.metric,
    value: r.value,
    unit: r.unit,
    formula: r.formula,
    observations: r.observations.map((v) => v.join(' ').trim()),
    scope: r.why,
    reference: r.ref ?? null,
  };
}
const mechanicalInput = object({
  rows: { type: 'string', minLength: 1, maxLength: 2500, pattern: '\\S' },
  steps: { type: 'integer', minimum: 1, maximum: 200 },
  follow: {
    type: 'string',
    minLength: 1,
    maxLength: 22,
    pattern: '^([0-9]{1,16}|H[0-9]{1,16}\\.[12][pe])$',
  },
});
const rules11 = object({});
for (const [k, s] of Object.entries(C.rules))
  rules11.properties[k] = s.type === 'checkbox' ? { type: 'boolean' } : num11(s.min, s.max);
mechanicalInput.properties.rules = rules11;
mechanicalInput.properties.orbit = object({
  radius: num11(0.05, 2.5),
  factor: num11(0, 1.3),
  inclination: num11(0, 180),
  node: num11(-360, 360),
  phase: num11(-360, 360),
  radial: num11(-2, 2),
  reverse: { type: 'boolean' },
});
function simulateLive({ rows, steps, follow, rules = {}, orbit }) {
  let w = C.prepare(D.blank(), { world: rules }, rows).w;
  if (!A.find(w, follow)) throw new RangeError('请提供初态中存在的粒子编号');
  if (orbit) w = C.prepare(w, {}, '', { ...C.orbitDraft(w, 'p:' + follow), ...orbit }).w;
  const frames = [],
    events = [];
  for (let i = 0; i <= steps; i++) {
    if (i) D.step(w);
    const part = A.find(w, follow);
    if (!part) throw new RangeError('粒子不在当前场景');
    const { x, y, z } = part.state;
    frames.push({
      frame: w.frame,
      fs: w.frame * D.DT,
      position: { x, y, z },
      velocity: D.vel(part.state),
      host: part.host.k,
      partner: part.partner,
      ion: D.ion(w),
    });
    for (const e of w.events)
      if (i && e.frame === i) events.push({ frame: i, type: e.type, text: e.text });
    if (w.stop) break;
  }
  return { follow, dt: D.DT, substeps: K.constants.substeps, frames, events, stopped: w.stop };
}

const siInput = object({
  steps: { type: 'integer', minimum: 1, maximum: 200 },
  balls: list(
    object({
      x: num11(-D.positionLimit, D.positionLimit),
      y: num11(-D.positionLimit, D.positionLimit),
      z: num11(-D.positionLimit, D.positionLimit),
      massKg: num11(C.sphere.massKg.min, C.sphere.massKg.max),
    }),
    12,
    1,
  ),
});
const trial = C.macroScene();
const schemaOf = (id) => C.resolve(trial, 'o:' + id).schema;
function optionalFields(schema, specs) {
  for (const [k, s] of Object.entries(specs))
    schema.properties[k] =
      s.type === 'checkbox'
        ? { type: 'boolean' }
        : s.type === 'select'
          ? pick(...Object.keys(s.choices))
          : num11(s.min, s.max);
}
optionalFields(siInput.properties.balls.items, schemaOf(1));
siInput.properties.environment = object({});
optionalFields(siInput.properties.environment, C.macroRules);
const wallInput = object({});
const { x, y, z, rx, ry, a, mu, rest, solid } = schemaOf(2);
optionalFields(wallInput, { x, y, z, rx, ry, a, mu, rest, solid });
siInput.properties.planes = list(wallInput, 8);
const instrumentInput = object({ kind: pick('timer', 'probe') });
const timerSchema = C.resolve(C.timingScene(), 'o:2').schema;
optionalFields(instrumentInput, timerSchema);
siInput.properties.instruments = list(instrumentInput, 12);
const springInput = object({
  a: { type: 'integer', minimum: 1, maximum: 12 },
  b: { type: 'integer', minimum: 1, maximum: 12 },
  ...Object.fromEntries(Object.entries(D.macro.coupling.bounds).map(([k, r]) => [k, num11(...r)])),
});
siInput.properties.springs = list(springInput, 48);
const boardInput = object({});
optionalFields(boardInput, schemaOf(D.add(trial, 'board').id));
siInput.properties.boards = list(boardInput, 8);
siInput.properties.rods = list(
  object({ a: springInput.properties.a, b: springInput.properties.b }),
  66,
);
const machines = require('./machines.cjs');
const learningInput = machines.setup(siInput, optionalFields);
function simulateMacro(args) {
  const scene = machines.buildScene(args);
  const { steps } = args;
  const { w, objects, devices } = scene;
  const frames = [];
  for (let i = 0; i <= steps; i++) {
    if (i) D.step(w);
    frames.push({
      seconds: i * D.macro.dt,
      substeps: w.solverSteps || D.macro.substeps,
      system: D.macro.coupling.totals(w),
      rods: D.macro.structure.inspect(w).rows,
      balls: objects.map((o) => machines.basic(w, o)),
      ...machines.extra(scene),
      contacts: D.frameEvents(w)
        .filter((e) => e.type === 'hit')
        .map((e) => e.text),
      instruments: devices.map((o) => ({
        id: o.id,
        kind: o.k,
        hits: o.hits,
        latest: o.latest || null,
      })),
      events: D.frameEvents(w),
      incomplete: !!(w.solverLimited || w.eventLimit),
    });
    if (w.stop) break;
  }
  return { dt: D.macro.dt, substeps: D.macro.substeps, frames };
}

const contact = require('./contact.cjs');
const chain = require('./chain.cjs');
const chemistry = require('./chemistry.cjs');
const structure = require('./structure.cjs');
const isotope = require('./isotope.cjs');
const referenceStudy = require('./reference.cjs');
const setup = require('./setup.cjs');
const optimize = require('./optimize.cjs');
const protocol = require('./protocol.cjs');
const table = [
  [
    'world_protocol',
    'POST',
    '/v1/protocol',
    '从 question 生成连续实验，默认 draft。run 从空场景逐段积分。repair、align、hardware、backtrack 控制修正、对准、加装与回溯。repairLimit 限制每段修正次数，branchBudget 限制全程回溯试算组数。learn 控制学习，transfer 控制跨实验迁移。可传回 historyJson，或用 sourceQuestion 独立训练并比较目标实验的两种解法。autoSource 依据目标选择不同物质或装置，grid 用 materials 与 loads 列表指定包括主实验在内至多 16 组定载盲测。forceLearning 默认启用电子响应。transferTrials 含事先预测、三项模型对照、实际读数和偏差，schedules 给出候选时序，gridTrials 汇总各次盲测。无服务端持久存储。仅全部通过后返回可导入的 sceneJson。',
    protocol.input,
    protocol.run,
  ],
  [
    'world_optimize',
    'POST',
    '/v1/optimize',
    '用 question、kit 或 presetJson 之一构建联合实验。问题以“从空白开始”开头可逐件装配，notes 给出装置核对与适用的解析检查。action 默认 draft，optimize 在模拟中学习并联合调整 1–5 个 variables，核对 1–5 个 goals。预算 8–96 组，候选要从第 0 步复算。读数向量按 observables 排列，缺失为 null。verified 表示时序复现，feasible 表示满足要求。不会访问外网或写入实验页。',
    optimize.input,
    optimize.run,
  ],
  [
    'world_setup',
    'POST',
    '/v1/setup',
    '从 question、kit 或 presetJson 之一生成实验预设。默认 draft，返回器材、单位、条件和需要核对的提示。changes 按字段单位覆盖初态。trial 用模拟器试算，compare 只改 axis 的另一值 other，optimize 扫描单个参数使 metric 接近 goal。返回的 presetJson 与 alternativeJson 可另存为 JSON 在搭建器中载入。',
    setup.input,
    setup.run,
  ],
  [
    'world_reference',
    'POST',
    '/v1/reference',
    '同初态比较两种 CH₂ 永久偶极或 N₂ 极化率模型。molecule 选 ch2 或 n2，a、b 共用初始核坐标、初速度和外场。CH₂ 选 ch2-{方法}-{起点}。raw 为原始 DZ，core 按各自参考随键长、键角作全电子修正，cas 为纯单重态 CASSCF，pure 加上共同校准项。r 和 u 为受限与非受限起点。seedS2 只估计 UHF 初始行列式。N₂ 可选 n2-tz、n2-qz 或文献均值加 QZ 方向差 n2-lang、文献均值加外推方向差 n2-limit、双向外推加芯层修正 n2-core。legacy 重现 v0.30。geometry 可选，设置后清零核速度。CH₂ 填 r1、r2（Å）和 angle（度），N₂ 填 bohr。field 为三轴峰值（V/Å）。wave 可选 cosine 交变或 pulse 单脉冲，durationFs 为 0.1 fs 的整数倍。steps 默认 0，最长 600 步。every 仅改变采样。输出含初末帧、轨迹、逐原子场力、偶极矢量差及位置均方根差。',
    referenceStudy.input,
    referenceStudy.run,
  ],
  [
    'world_isotope',
    'POST',
    '/v1/isotope',
    '从 preset 或 atoms 实际积分 steps 步，默认 water。选 atom 所在分子，A 用轻同位素，B 的 target 依原子编号升序指定各质量数，例如水用 [16,2,2]。mode 从 0 起，默认最高频。work 每份激发 eV，stop 采样步数，every 仅稀疏输出。T 为 K，pressure 为 kPa。learn=true 整组留出该物质并训练，reveal=true 才揭示可匹配的光谱和热容参考。两组独立由逐步坐标测周期。calibration 可选。source=transfer 基于结构学习，整种排除同位素家族。可加 calibration.spin，0 自动比较两个自旋候选，1 至 4 指定多重度，省略沿用紧束缚。电子态使用中性小分子，最多 60 个基函数。可传 driveStart 从指定帧按 probe.field 对 B 施加均匀外场。motion.rows 返回逐原子受力、速度、有场与无场坐标，单位 eV/Å、Å/fs、Å，转矩和势能为 eV，独立于原 rows。probe.singlet 默认优先自旋纯电子对，可选 mixed 或 pair，需要当前构型有相应单重态解。电子对只开放一对电子。线性分子 axial 按平行、垂直排列。probe.field 为三轴 V/Å，probe.data 可替换供体极化率 Å³。electronic 随 electric 返回，含同构型能量、键角扫描、永久偶极、三轴极化率与留出检验。pool 可选 core 或 extended，omit 额外移除物质，data 可替换训练谱线。同质量 A 保留原受力，B 用迁移受力。可传 heating，输入 heat 总热量 J 或 endT 终温 K 二选一，initial 初温 K、pressure 压强 kPa、mmol 气量可选。source=light 拟合 A，others 排除当前分子式，custom 需提供按升序排列的 A 的 bands（cm⁻¹）。kind 选 fundamental 或 harmonic。vary 选 depth、bend 或 joint。observedB 仅在校准后对照玩家提供的同口径 B 波数，按升序重复简并项，reveal=true 时单独给出误差。device.source 可选 field、learned、guarded，或 calibration 用同一个 B 做校准前后双缸对照。',
    isotope.input,
    isotope.run,
  ],
  [
    'world_structure',
    'POST',
    '/v1/structure',
    '按步积分可编辑的 H、C、N、O 体系。默认 exchange，speed 为入射速度 Å/fs，offset 为偏移 Å。也可传其他 preset 或最多 8 个 atoms。reaction 启用多体竞争，null 恢复旧规则。atom 选末帧的原子编号。thermal 计算分子振动和气相热容，learn 排除目标物质再训练，reveal 事后评分。measured 可替换其他物质的训练点（formula、T、cp）。validation=true 追加验证加权结果。install 选 field、pair 或 guarded 接入气缸。T 温度 K、outside 外压 kPa、volume 容积 L、amount 气量 mmol、mass 负载 kg。fiber 以独立副本弛豫装夹，可选 pair（如 6/7）、应变 strain（%）、连接刚度 joint（N/m）、单链截面 site（Å²）和观察步数 observeSteps。宏观与微观时钟独立。',
    structure.input,
    structure.run,
  ],
  [
    'world_chemistry',
    'POST',
    '/v1/chemistry',
    '从可编辑初态逐步积分中性原子。可传 preset 或 1 至 12 个 atoms，坐标为 Å，速度为 Å/fs。steps 最多 1200，每步 0.1 fs。stretch 用 at、键 id（如 1/6）与 work（eV）施加拉伸，learn=true 时先训练，再观察 windowFs 指定的 8、16 或 24 fs（默认 8）。control 设置同帧对照能量（默认 2 eV）。dose 用末态原子 id、moles 和水平推力 force（N）取样，observeSteps 可指定宏观步数，pair=true 增加同力双倍质量对照。参考几何参与校准。',
    chemistry.input,
    chemistry.run,
  ],
  [
    'world_chain',
    'POST',
    '/v1/chain',
    '多体装置的参数辨识、连续预测与干预对照，使用 SI 单位。默认七体连锁装置，可选 preset=transducer 的氢气活塞或 fall 的双钢球落体（附公开教学样例读数，target 为 1 或 2），最多 360 步。自建宏观 scene 最多 100 步。微观与宏观仅按步号同步，前者用 fs，气压用 kPa。change.at 为干预步，默认 0。move 改门或探针的 Y 坐标，spring 和 detach 使用从 0 起的弹簧索引，gravity 的 id 为 0。其余操作用对象编号。干预后仅比较共同的后续时刻。profile 可选 fast（兼容默认）、refined（同步预测）或 audit（三路核对）。resolution 设置标定读数分辨率，默认 0.01。external 仅用于外部核对。CSV 首列 frame 或 t_s，其他列可用 x_m、y_m、z_m、pressure_kPa、stroke_m，分别指定 target 物体或 cell 气室。位置插值 interpolation 可选 linear 或 hermite。fitGravity 可请求用前半段 z_m 读数估计自由落体重力，后半段单独复核。',
    chain.input(siInput),
    chain.run,
  ],
  [
    'world_contact',
    'POST',
    '/v1/contact',
    '三维球面接触辨识。球和平面为 SI 初态。run 可选 learn、live 或 trial。trial 的 u、t、s 为法向入速、切向入速和轮缘速度，单位 m/s，angle 为度。condition 只在冻结后改变表面作用。可先用自定义数据求球的材料参数，也可附加外部观测。',
    contact.input(siInput, learningInput),
    contact.run,
  ],
  [
    'world_macro',
    'POST',
    '/v1/macro',
    'SI 球、方块、圆柱、转轴电机、弹簧、杆、板、氢气缸与仪表。物体从 1 起按 balls、rigids、cells、planes、instruments、boards、meters 排号。',
    siInput,
    simulateMacro,
  ],
  [
    'world_discover',
    'POST',
    '/v1/discover',
    '在独立试样或输入表中主动选点、拟合未知性质、冻结预测、核验留出点并返回可复用的训练数据。支持自定义工作流与从仪表学习。meterSeries.reboundZ 可切换高度独立核对单次反弹。',
    learningInput,
    machines.discover,
  ],
  [
    'world_model',
    'POST',
    '/v1/model',
    '按案例编号和数值输入计算物性或计量关系，附公式、观测量及适用范围',
    formulaInput,
    solveFormula,
  ],
  [
    'world_integrate',
    'POST',
    '/v1/integrate',
    '按 CSV 初态、场强与可选 3D 环绕参数进行经典模型积分，追踪一颗粒子，位置 Å、时间 fs',
    mechanicalInput,
    simulateLive,
  ],
  [
    'world_inquire',
    'POST',
    '/v1/inquire',
    '依据自定义公式或数值样本主动选点，预测性质、核对参考值并输出报告',
    I.input,
    I.response,
  ],
  [
    'world_particle',
    'POST',
    '/v1/particle',
    '读取电子或质子的性质、单位、实验界限和来源',
    object({ kind: pick('e', 'p') }),
    ({ kind }) => P.catalog(kind),
  ],
  [
    'world_observe',
    'POST',
    '/v1/observe',
    '计算自由点电荷的瞬时力、动量、能量和自旋磁响应，位置 Å，速度 Å/fs，磁场 T',
    S.observation,
    ({ objects, index, bzTesla }) => P.observe(objects, index, bzTesla),
  ],
  ['world_templates', 'GET', '/v1/templates', '列出可复制的工作流模板', object({}), templates],
  [
    'world_validate',
    'POST',
    '/v1/validate',
    '检查工作流格式与执行顺序',
    object({ workflow: S.draft }),
    validate,
  ],
  [
    'world_predict',
    'POST',
    '/v1/predict',
    '用本地 RBF 模型预测双氢状态与核间距',
    object({ scene: S.scene }),
    (p) => E.predict(p.scene),
  ],
  [
    'world_run',
    'POST',
    '/v1/run',
    '在隔离副本上执行工作流并返回报告',
    S.input,
    (p) => E.run(p.workflow),
  ],
  [
    'world_study',
    'POST',
    '/v1/study',
    '对给定初态扫描 33 个初速度，学习局部结局并用留出速度评估，不读取私人档案',
    object({
      scene: S.scene,
      lo: S.controlsSchema.properties.speed,
      hi: S.controlsSchema.properties.speed,
    }),
    ({ scene, lo, hi }) => L.fit(scene, lo, hi),
  ],
];
const text = { type: 'string' },
  number = { type: 'number' },
  flag = { type: 'boolean' };
const nullable = (type) => ({ oneOf: [type, { type: 'null' }] });
const ionState = object({ energy: number, force: number });
const ionComparison = nullable(
  object({
    r: number,
    a0: number,
    hartree: number,
    overlap: number,
    protons: list(text, 2, 2),
    electron: text,
    plus: ionState,
    minus: ionState,
  }),
);
const measure = {
  result: S.sign,
  closest: number,
  closestTime: number,
  endDistance: number,
  endEnergy: number,
  hits: number,
  distanceA: list(number, 401, 401),
};
const time = { intervalFs: number, steps: { const: 400, type: 'integer' } };
const fact = S.noteRequest.properties.observations.items;
const report = object({
  format: { type: 'string', const: 'world-lab/report-1' },
  engine: text,
  workflow: S.flow,
  ...time,
  trace: list(object({ step: pick(...S.kindIds), state: pick('done', 'skipped') }), 7, 1),
  observations: list(fact, 5, 1),
});
Object.assign(report.properties, {
  isolated: flag,
  predict: object({ model: text, ...measure }),
  simulate: object(measure),
  verify: object({
    mae: number,
    peak: number,
    threshold: number,
    firstFs: nullable(number),
    agreement: flag,
  }),
  change: object({
    field: pick(...Object.keys(E.fields)),
    from: { oneOf: [flag, number] },
    to: { oneOf: [flag, number] },
    ...measure,
  }),
  reality: object({
    source: text,
    url: text,
    dataRevision: text,
    state: pick('estimate', 'unavailable', 'custom'),
    metric: text,
    unit: text,
    reference: number,
    calculated: nullable(number),
    delta: nullable(number),
    percent: nullable(number),
    worldShift: nullable(number),
    equilibrium: object({
      state: pick('calibration'),
      reference: number,
      parameter: number,
      unit: text,
    }),
    reason: text,
  }),
  analyze: S.advice,
  adviceRequest: S.noteRequest,
  summary: object({
    title: text,
    conditions: text,
    conclusion: text,
    evidence: list(text, 5),
    hypothesis: nullable(text),
    nextTest: nullable(text),
    limits: list(text, 3),
  }),
});
const point = { speed: number, result: S.sign, source: pick('sweep') };
const vec = object({ x: number, y: number, z: number });
const gateSample = object({
  id: number,
  target: number,
  x: number,
  y: number,
  z: number,
  seconds: number,
  speed: number,
});
Object.assign(gateSample.properties, {
  direction: pick('positive', 'negative'),
  fromGate: number,
  interval: number,
  distance: number,
  displacementRate: number,
});
const measurementEvent = object({ frame: number, type: text, text });
Object.assign(measurementEvent.properties, gateSample.properties, {
  closing: number,
  normalImpulse: vec,
  tangentImpulse: vec,
  before: list(vec, 2, 2),
  after: list(vec, 2, 2),
  masses: list(number, 2, 2),
  point: vec,
  supported: flag,
  wallMotion: object({
    mass: number,
    before: vec,
    after: vec,
    spinBefore: vec,
    spinAfter: vec,
    rotationBefore: number,
    rotationAfter: number,
  }),
});
const stepReading = object({
  frame: number,
  normalImpulse: vec,
  tangentImpulse: vec,
  meanNormal: vec,
  meanTangent: vec,
  actualAcceleration: vec,
});
stepReading.properties.meanRod = vec;
const outputs = {
  world_protocol: protocol.output,
  world_setup: setup.output,
  world_optimize: optimize.output,
  world_reference: referenceStudy.output,
  world_isotope: isotope.output,
  world_structure: structure.output,
  world_chemistry: chemistry.output,
  world_chain: chain.output,
  world_contact: contact.output,
  world_discover: machines.output,
  world_macro: object({
    dt: number,
    substeps: number,
    frames: list(
      object({
        seconds: number,
        substeps: number,
        system: object({
          mass: number,
          center: vec,
          velocity: vec,
          momentum: vec,
          angular: vec,
          translation: number,
          rotation: number,
          kinetic: number,
          gravitational: number,
          elastic: number,
          energy: number,
        }),
        rods: list(
          object({ a: number, b: number, length: number, actual: number, error: number }),
          66,
        ),
        balls: list(
          object({
            id: number,
            massKg: number,
            position: vec,
            velocity: vec,
            omega: vec,
            momentum: vec,
            force: vec,
            spring: vec,
            stepReading: nullable(stepReading),
            energy: number,
          }),
          12,
          1,
        ),
        contacts: list(text, 4196),
        events: list(measurementEvent, 4196),
        incomplete: flag,
        instruments: list(
          object({
            id: number,
            kind: pick('timer', 'probe'),
            hits: number,
            latest: nullable(gateSample),
          }),
          12,
        ),
      }),
      201,
      1,
    ),
  }),
  world_model: object({
    id: text,
    x: number,
    metric: text,
    value: number,
    unit: text,
    formula: text,
    observations: list(text, 32),
    scope: text,
    reference: nullable(number),
  }),
  world_integrate: object({
    follow: text,
    dt: number,
    substeps: number,
    frames: list(
      object({
        frame: number,
        fs: number,
        position: vec,
        velocity: vec,
        host: text,
        partner: nullable(text),
        ion: ionComparison,
      }),
      201,
      1,
    ),
    events: list(object({ frame: number, type: text, text }), 20000),
    stopped: flag,
  }),
  world_inquire: object({
    version: text,
    report: text,
    predictions: list(
      object({
        label: text,
        unit: text,
        predicted: number,
        observed: nullable(number),
        reference: nullable(number),
        delta: nullable(number),
      }),
      4,
      1,
    ),
    train: list(I.point, 14, 5),
    rounds: list(object({ x: number, question: text, outcome: text }), 10, 1),
  }),
  world_particle: object({
    version: text,
    kind: pick('e', 'p'),
    name: text,
    symbol: text,
    properties: list(
      object({
        code: text,
        label: text,
        group: text,
        value: { oneOf: [text, number] },
        unit: text,
        uncertainty: nullable(number),
        relation: pick('=', '<', '>'),
        confidence: nullable(number),
        source: text,
        note: text,
      }),
      256,
      1,
    ),
    sources: list(object({ id: text, label: text, url: text }), 32, 1),
  }),
  world_observe: object({
    kind: pick('e', 'p'),
    positionAngstrom: vec,
    velocityMps: vec,
    speedMps: number,
    ms: S.spin,
    bzTesla: number,
    gamma: number,
    momentumKgMps: vec,
    momentumNorm: number,
    kineticEv: number,
    wavelengthM: nullable(number),
    momentZJPerT: nullable(number),
    zeemanEv: nullable(number),
    splittingEv: number,
    larmorMHz: number,
    coupled: number,
    isolated: number,
    overlap: flag,
    potentialEv: nullable(number),
    electricForceN: nullable(vec),
    magneticForceN: vec,
    totalForceN: nullable(vec),
    forceNormN: nullable(number),
  }),
  world_validate: object({ valid: flag, problems: list(text, 32) }),
  world_templates: object({ templates: list(S.flow, 12) }),
  world_predict: object({ model: text, ...time, ...measure }),
  world_run: report,
  world_study: object({
    format: pick('world-lab/study-1'),
    engine: text,
    algorithm: pick('nearest-velocity/1'),
    scene: S.scene,
    lo: number,
    hi: number,
    train: list(object(point), 17, 17),
    validation: list(object({ ...point, prediction: S.sign, neighbour: number }), 16, 16),
    correct: number,
    baseline: S.sign,
    baselineCorrect: number,
    changes: list(object({ a: number, b: number }), 16),
    historyCount: number,
  }),
};
machines.extendOutput(outputs.world_macro.properties.frames.items, measurementEvent, stepReading);
const tools = table.map(([name, , , description, inputSchema]) => ({
  name,
  description,
  inputSchema,
  outputSchema: outputs[name],
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
}));
function call(name, args) {
  const item = table.find((t) => t[0] === name);
  if (!item) throw new RangeError('工具不存在');
  const issue = S.check(item[4], args);
  if (issue) throw new RangeError(issue);
  const answer = item[5](args);
  const defect = S.check(outputs[name], answer);
  if (defect) throw new Error('无效输出 ' + defect);
  return answer;
}
function openapi() {
  const json = (schema) => ({ 'application/json': { schema } });
  const problem = object({ error: text });
  const paths = {};
  for (const [name, method, path, description, input] of table) {
    const responses = {
      200: { description: '成功', content: json(outputs[name]) },
      default: { description: '请求失败', content: json(problem) },
    };
    const spec = { operationId: name, summary: description, responses };
    if (method !== 'GET') spec.requestBody = { required: true, content: json(input) };
    paths[path] = { [method.toLowerCase()]: spec };
  }
  return {
    openapi: '3.1.1',
    info: { title: 'World Lab · local workflow API', version: apiVersion },
    servers: [{ url: 'http://127.0.0.1:8787' }],
    security: [{ localToken: [] }],
    components: { securitySchemes: { localToken: { type: 'http', scheme: 'bearer' } } },
    paths,
  };
}
function artifacts() {
  return {
    'openapi.json': openapi(),
    'mcp-tools.json': { tools },
    'workflow.schema.json': S.draft,
    'ai-advice.json': { requestSchema: S.noteRequest, responseSchema: S.advice },
    'example.flow.json': S.presets[0],
    'example.inquiry.json': I.presets.thermal,
  };
}
if (require.main === module) {
  const fs = require('node:fs'),
    path = require('node:path'),
    dir = path.join(__dirname, 'contracts');
  fs.mkdirSync(dir, { recursive: true });
  for (const [file, value] of Object.entries(artifacts()))
    fs.writeFileSync(path.join(dir, file), JSON.stringify(value, null, 2) + '\n');
}
module.exports = { call, table, tools, artifacts, apiVersion };
