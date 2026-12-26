'use strict';
// The HTTP and MCP transports use the same live initial conditions, integrator,
// mode assignment, zero-crossing measurement and held-out model as the UI.
const { object, list, pick } = require('./domain.js');
const S = require('./structure.cjs');
const { selection, score, cpRow, gas } = S.types;
const I = require('../src/live-isotope.js');
const D = require('../src/live-dynamics.js');
const L = require('../src/live-chemistry-lab.js');
const num = { type: 'number' },
  str = { type: 'string', maxLength: 500 },
  bool = { type: 'boolean' };
const nullable = (s) => ({ oneOf: [s, { type: 'null' }] });
const maybe = nullable(num);
const bound = (minimum, maximum, type = 'number') => ({ type, minimum, maximum });
const int = (minimum, maximum) => bound(minimum, maximum, 'integer');
const from = S.input.properties;
const input = object({ steps: from.steps });
const controls = {
  mode: int(0, 18),
  target: list(int(1, 18), 8, 2),
  work: bound(0.00001, 0.08),
  T: bound(100, 3000),
  pressure: bound(0.01, 10000),
  stop: int(10, 2400),
};
const calibrationProps = {
  source: pick('light', 'others', 'custom'),
  kind: pick('fundamental', 'harmonic'),
  vary: pick('joint', 'depth', 'bend'),
};
const customBands = list(bound(1, 20000), 19, 1);
const calibration = object({});
Object.assign(calibration.properties, calibrationProps, { bands: customBands });
const request = object(calibrationProps);
request.properties.bands = customBands;
const device = object({});
Object.assign(device.properties, {
  source: pick('field', 'learned', 'guarded', 'calibration'),
  observeSteps: int(1, 120),
  T: bound(200, 1000),
  outside: bound(0, 1000),
  mass: bound(0.5, 500),
  volume: bound(0.5, 5),
  amount: bound(1, 40),
});
Object.assign(
  input.properties,
  Object.fromEntries(
    ['preset', 'atoms', 'settings', 'reaction', 'atom', 'speed', 'offset'].map((k) => [k, from[k]]),
  ),
  controls,
  { learn: bool, reveal: bool, every: int(1, 2400), device, calibration, observedB: customBands },
);
const wave = list(num, 19, 1);
const arm = object({
  label: str,
  formula: str,
  kinds: list(str, 8, 2),
  ids: list(num, 8, 2),
  nuclides: list(num, 8, 2),
  molar: num,
  spectrum: wave,
  mode: num,
  nu: num,
  periodFs: num,
  gap: maybe,
  polarity: maybe,
  measurement: object({ cycles: num, periodFs: maybe, nu: maybe, spreadPct: maybe }),
  errorPct: maybe,
  gas,
  solid: object({ modulus: num, density: num, sound: num, period: num, unit: num }),
  reference: nullable(
    object({
      kind: pick('fundamental', 'harmonic'),
      bands: wave,
      cp298: maybe,
      source: str,
      cpField298: num,
      cpError298: maybe,
      errorPct: wave,
    }),
  ),
});
const mode = object({
  i: num,
  j: num,
  overlap: num,
  sign: num,
  light: num,
  heavy: num,
  shiftPct: num,
  ambiguous: bool,
});
const learned = object({
  label: str,
  selection,
  gas,
  current: cpRow,
  rows: list(cpRow, 6),
  summary: score,
  source: nullable(str),
  naturalProxy: nullable(bool),
});
const cylinder = object({ T: num, pressure: num, x: num, work: num, volume: num });
const controlsFit = object({ depth: num, bend: num });
const fitResult = object({
  request,
  formula: str,
  keys: list(pick('depth', 'bend'), 2, 1),
  original: controlsFit,
  params: controlsFit,
  history: list(object({ depth: num, bend: num, loss: num }), 9, 1),
  reason: pick('limit', 'residual', 'stationary', 'noImprovement'),
  training: list(
    object({ formula: str, url: nullable(str), bands: wave, before: wave, after: wave }),
    6,
    1,
  ),
  role: pick('isotope', 'family', 'repeat', 'unverified'),
  baselineMode: int(0, 18),
  baselineLightMode: int(0, 18),
  overlap: bound(0, 1),
  ambiguous: bool,
  measurement: arm.properties.measurement,
  before: wave,
  after: wave,
  maeBefore: maybe,
  maeAfter: maybe,
  cp: object({
    T: num,
    before: num,
    after: num,
    reference: maybe,
    url: nullable(str),
    naturalProxy: nullable(bool),
    contributions: list(
      object({
        beforeMode: num,
        afterMode: num,
        overlap: num,
        ambiguous: bool,
        before: num,
        after: num,
        delta: num,
      }),
      19,
      1,
    ),
    residual: num,
    series: list(object({ T: num, before: num, after: num, actual: num }), 6),
    maeBefore: maybe,
    maeAfter: maybe,
  }),
});
fitResult.properties.external = object({
  source: pick('player'),
  bands: wave,
  maeBefore: num,
  maeAfter: num,
});
const motion = object({ frame: num, fs: num, A: maybe, B: maybe });
motion.properties.B0 = maybe;
const peak = object({ frame: num, seconds: num, value: num });
const twin = object({
  A: num,
  B: num,
  first: str,
  second: str,
  from: num,
  method: str,
  edits: list(num, 0),
  convention: str,
  peaks: object({
    start: num,
    end: num,
    deltaK: peak,
    deltaKPa: peak,
    deltaMm: peak,
    deltaJ: peak,
  }),
  rows: list(
    object({
      frame: num,
      seconds: num,
      A: cylinder,
      B: cylinder,
      deltaK: num,
      deltaKPa: num,
      deltaJ: num,
      deltaMm: num,
    }),
    121,
    2,
  ),
});
const output = object({
  version: pick(I.version),
  sourceFrame: num,
  sourceIds: list(num, 8, 2),
  dtFs: num,
  every: num,
  until: num,
  options: object(controls),
  matched: list(mode, 19, 1),
  followup: nullable(
    object({
      index: num,
      errorPct: num,
      field: nullable(pick('mode', 'work', 'stop')),
      value: maybe,
      finding: str,
      reason: str,
    }),
  ),
  revealed: bool,
  A: arm,
  B: arm,
  shift: object({
    massPct: num,
    nuPct: num,
    measuredPct: maybe,
    cp: num,
    soundPct: num,
    densityPct: num,
    modulusPct: num,
    solidSpeedPct: num,
  }),
  rows: list(motion, 161, 2),
  learning: nullable(
    object({
      heldOut: str,
      trainedOn: list(str, 6, 1),
      beta: list(num, 12, 1),
      A: learned,
      B: learned,
    }),
  ),
  devices: list(twin, 1),
  notes: list(str, 6),
});
output.properties.calibration = fitResult;
function compact({ axis, solid: { modulus, density, sound, period, unit }, ...other }) {
  return { ...other, solid: { modulus, density, sound, period, unit } };
}
function run(args) {
  const {
    steps,
    learn = false,
    reveal = false,
    stop = I.defaults.stop,
    every = Math.max(1, Math.ceil(stop / 120)),
  } = args;
  if (Math.ceil(stop / every) > 160) throw Error('请增大 every，最多 160 个输出区间');
  const w = S.seed(args, 'water');
  let budget = 35000;
  for (let i = 0; i < steps; i++) {
    D.step(w);
    if (w.chem.reaction && w.bodies.length > 4) {
      const field = D.inspectChem(w);
      budget -= field.correction.count * 3 + field.candidates.length;
      if (budget < 0) throw Error('密集电子计算超出预算，缩短步数再试');
    }
  }
  const group = L.analyze(w).find((g) =>
    args.atom == null ? g.bonds.length : g.ids.includes(args.atom),
  );
  if (!group?.bonds.length) throw Error('取样时未找到选定分子，请调整初态、原子编号或 steps');
  if (w.chem.reaction && group.ids.length > 4 && stop * group.ids.length ** 2 > 24000)
    throw Error('多体计算超出预算，缩短 stop 再试');
  const opts = Object.fromEntries(
    Object.keys(controls)
      .filter((k) => Object.hasOwn(args, k))
      .map((k) => [k, args[k]]),
  );
  const sample = L.specimen(w, group.ids[0]);
  if (args.device?.source === 'calibration' && !args.calibration)
    throw Error('校准双缸需要 calibration');
  if (['learned', 'guarded'].includes(args.device?.source) && !learn)
    throw Error('修正频谱装缸需要 learn=true');
  const result = I.run(sample, opts, reveal, learn, args.device, args.calibration, args.observedB);
  const { version, sourceFrame, until, options, matched, revealed, A, B, shift, rows, learning } =
    result;
  const reduce = ({ training, ...rest }) => rest;
  return {
    version,
    sourceFrame,
    sourceIds: sample.atoms.map((a) => a.id),
    dtFs: D.DT,
    every,
    until,
    options,
    matched,
    revealed,
    A: compact(A),
    B: compact(B),
    shift,
    followup: result.followup,
    ...(result.calibration ? { calibration: result.calibration } : {}),
    rows: rows.filter((r) => r.frame % every === 0 || r.frame === until),
    devices: result.devices,
    learning: learning ? reduce(learning) : null,
    notes: [
      'A 采用各元素最轻的稳定同位素，B 按 sourceIds 顺序指定质量数。自由分子等能量激发，未求解核过程。',
      '位置投影 Å，时间 fs，质量 g/mol，波数 cm⁻¹。模式下标从 0 开始。周期使用全部积分步，every 只改变输出点数。',
      '气体为干燥理想气体，Cₚ 单位 J/(mol·K)。假想链采用默认连接件。密度 kg/m³，声速 m/s，轴向模量 GPa。',
      '双缸取样使用两份冻结频谱，宏观时钟 s，行程 m，气体做功 J。差值按 B 减 A，deltaMm 为 mm。',
      '热容学习独立使用原参数，整组排除目标分子式，验证加权只使用其余训练物质。参考基频与模型谐频口径不同。',
      ...(result.calibration
        ? [
            'B0 是原参数下独立积分的 B 投影。光谱误差按升序统计。校准双缸用同一 B 的两份频谱，A 缸为原参数，B 缸为校准后。峰值保留方向。',
          ]
        : []),
    ],
  };
}
module.exports = { input, output, run };
