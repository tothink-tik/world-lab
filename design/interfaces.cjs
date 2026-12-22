'use strict';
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
const table = [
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
const outputs = {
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
    info: { title: 'World Lab · local workflow API', version: '1.3.0' },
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
module.exports = { call, table, tools, artifacts };
