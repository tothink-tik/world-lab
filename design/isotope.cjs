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
  source: pick('light', 'others', 'custom', 'transfer'),
  kind: pick('fundamental', 'harmonic'),
  vary: pick('joint', 'depth', 'bend'),
};
const customBands = list(bound(1, 20000), 19, 1);
const trainingFormula = pick(...require('../src/live-field-transfer.js').library);
const probeData = list(object({ formula: trainingFormula, alpha: bound(0, 100) }), 10);
const probeMoments = list(object({ formula: trainingFormula, dipole: bound(0, 100) }), 10);
const probeAxes = list(bound(-0.02, 0.02), 3, 3);
const singletMethod = pick('mixed', 'pair', 'cluster');
const curves = D.chemistry.Motion.Response.law.options;
const curve = pick(...curves.ch2, ...curves.n2);
const probeQuery = object({});
Object.assign(probeQuery.properties, {
  field: probeAxes,
  data: probeData,
  moments: probeMoments,
  singlet: singletMethod,
  refine: bool,
  adaptive: bool,
  curve,
});
const poolOptions = {
  spin: int(0, 4),
  pool: pick('core', 'extended'),
  omit: list(trainingFormula, 10),
  data: list(object({ formula: trainingFormula, bands: customBands }), 10),
};
const heatCommon = { initial: bound(100, 3000), pressure: bound(0.01, 10000), mmol: bound(1, 100) };
const heatModes = [{ heat: bound(-5000, 5000) }, { endT: bound(100, 3000) }];
const heatQuery = {
  oneOf: heatModes.map((mode) => {
    const q = object({ ...mode });
    Object.assign(q.properties, heatCommon);
    return q;
  }),
};
const calibration = object({});
Object.assign(calibration.properties, calibrationProps, poolOptions, { bands: customBands });
const request = object(calibrationProps);
Object.assign(request.properties, poolOptions, { bands: customBands });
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
  {
    learn: bool,
    reveal: bool,
    every: int(1, 2400),
    device,
    calibration,
    observedB: customBands,
    heating: heatQuery,
    probe: probeQuery,
    driveStart: int(0, 2399),
    driveTarget: pick('B', 'A', 'both', 'opposed'),
    driveWave: object({ kind: pick('cosine', 'pulse'), durationFs: bound(2, 200) }),
  },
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
  reason: pick('limit', 'residual', 'stationary', 'noImprovement', 'transfer'),
  training: list(
    object({ formula: str, url: nullable(str), bands: wave, before: wave, after: wave }),
    10,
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
const feature = object({
  families: list(str, 8, 1),
  atoms: int(2, 12),
  hydrogen: bound(0, 1),
  orders: list(bound(0, 1), 3, 3),
  chargeH: maybe,
});
const axisFit = object({
  slope: bound(0, 1),
  shift: num,
  folds: list(object({ formula: trainingFormula, estimated: num, actual: num }), 10),
});
fitResult.properties.geometry = object({
  rows: list(
    object({
      key: str,
      unit: pick('Å', '°'),
      count: int(1, 240),
      value: num,
      reference: maybe,
      delta: maybe,
    }),
    52,
  ),
  url: nullable(str),
  note: nullable(str),
  shared: bool,
});
fitResult.properties.transfer = object({
  method: pick('local-stiffness-1'),
  shape: feature,
  liveControl: bool,
  stretch: axisFit,
  angular: axisFit,
  donors: list(
    object({
      formula: trainingFormula,
      shape: feature,
      custom: bool,
      stretchWeight: bound(0, 1),
      angleWeight: bound(0, 1),
      fit: controlsFit,
      history: fitResult.properties.history,
      omitted: controlsFit,
      cpWithout: num,
      deltaCp: num,
    }),
    10,
    1,
  ),
});
const vec = list(num, 3, 3),
  counts = list(int(0, 12), 4, 4);
const electric = object({
  request: object({ field: probeAxes, data: probeData }),
  measurement: nullable(
    object({
      step: num,
      diff: num,
      skew: num,
      stable: bool,
      tensor: nullable(list(vec, 3, 3)),
      alpha: maybe,
    }),
  ),
  field: nullable(
    object({
      permanent: vec,
      dipole: num,
      induced: vec,
      magnitude: num,
      open: bool,
      net: num,
      charges: list(
        object({ id: int(1, 1000000), k: pick('h', 'c', 'n', 'o'), charge: num, delta: num }),
        12,
        2,
      ),
    }),
  ),
  learning: object({
    target: object({ formula: str, counts, raw: maybe }),
    method: pick('positive-atom-ridge-1'),
    trained: nullable(
      object({ beta: list(num, 5, 5), iterations: int(1, 2000), perAtom: num, predicted: num }),
    ),
    rows: list(
      object({
        formula: trainingFormula,
        counts,
        raw: num,
        alpha: num,
        custom: bool,
        without: maybe,
        inner: maybe,
      }),
      10,
    ),
    source: str,
    inner: object({ count: int(0, 10), mae: maybe }),
  }),
  gas: object({
    alpha: maybe,
    source: pick('learned', 'raw', 'none', 'electronic'),
    route: pick('field', 'learned'),
    pressure: num,
    start: num,
    end: num,
    initial: maybe,
    final: maybe,
  }),
  reference: nullable(
    object({ alpha: maybe, dipole: maybe, alphaUrl: nullable(str), dipoleUrl: nullable(str) }),
  ),
});
// Optional. Older transfer requests do not run an electronic calculation.
electric.properties.request.properties.moments = probeMoments;
electric.properties.request.properties.singlet = singletMethod;
electric.properties.request.properties.refine = bool;
electric.properties.request.properties.adaptive = bool;
electric.properties.request.properties.curve = curve;
const multiplicity = int(1, 4);
const tensor = list(vec, 3, 3);
const stateProps = {
  multiplicity,
  alpha: num,
  beta: num,
  energy: num,
  total: num,
  s2: num,
  ideal: num,
  iterations: num,
  error: num,
  atoms: list(
    object({ k: pick('c', 'h', 'n', 'o'), alpha: num, beta: num, spin: num, charge: num }),
    8,
    2,
  ),
  symmetry: nullable(
    object({
      group: str,
      label: nullable(str),
      residual: num,
      probes: list(object({ operation: str, overlap: num }), 10),
    }),
  ),
  levels: list(object({ homo: maybe, lumo: maybe }), 2, 1),
};
const regression = object({
  weights: nullable(list(num, 2, 2)),
  rows: list(
    object({
      formula: trainingFormula,
      raw: num,
      feature: num,
      target: num,
      custom: bool,
      prior: maybe,
      combined: maybe,
      inner: maybe,
      without: maybe,
      usedWithout: bool,
    }),
    10,
  ),
  rawError: maybe,
  trainedError: maybe,
  candidate: maybe,
  use: bool,
  predicted: maybe,
});
const axisPair = list(num, 2, 2);
const clusterCheck = nullable(
  object({
    magnitude: num,
    vector: vec,
    frozen: num,
    step: num,
    iterations: num,
    residual: num,
    t1: num,
    largest: num,
  }),
);
const pairedSolution = nullable(
  object({
    active: int(1, 26),
    atoms: stateProps.atoms,
    maxS2: num,
    frozen: num,
    configurations: num,
    iterations: num,
    residual: num,
    energy: num,
    correction: num,
    s2: num,
    occupations: list(num, 26, 1),
    referenceWeight: num,
    delta: num,
    drift: num,
    vector: vec,
    magnitude: num,
  }),
);
pairedSolution.oneOf[0].properties.expanded = object({
  basis: pick('augDZ'),
  active: int(1, 40),
  configurations: num,
  magnitude: num,
  s2: num,
  maxS2: num,
  delta: num,
  difference: num,
});
const mixedBasis = object({
  basis: pick('response', 'plus'),
  s2: num,
  lowering: num,
  delta: num,
  drift: num,
  hf: num,
  vector: vec,
  magnitude: num,
});
electric.properties.electronic = object({
  rank: object({
    requested: int(0, 4),
    electrons: num,
    selected: multiplicity,
    winner: nullable(multiplicity),
    hfWinner: nullable(multiplicity),
    gap: maybe,
    failed: list(object({ multiplicity, reason: str }), 1),
    candidates: list(object({ ...stateProps, correlation: num, minDenominator: maybe }), 2, 1),
  }),
  scan: nullable(
    object({
      site: str,
      center: int(0, 7),
      arms: list(int(0, 7), 3, 2),
      lengths: list(num, 3, 2),
      initial: num,
      optimum: maybe,
      umbrella: num,
      stiffness: maybe,
      points: list(object({ angle: num, energy: num, s2: num, above: num }), 12, 1),
    }),
  ),
  state: object(stateProps),
  dipole: object({
    step: num,
    vector: vec,
    magnitude: num,
    hf: vec,
    hfMagnitude: num,
    diffuse: nullable(vec),
    diffuseMagnitude: maybe,
    disagreement: maybe,
    pair: pairedSolution,
    weakIssue: nullable(str),
    weak: nullable(
      object({
        s2: num,
        lowering: num,
        drift: num,
        delta: num,
        vector: vec,
        magnitude: num,
        hf: num,
        cluster: clusterCheck,
        expanded: clusterCheck,
        spread: maybe,
        bases: list(mixedBasis, 2, 1),
      }),
    ),
  }),
  polar: nullable(
    object({
      step: num,
      stable: bool,
      linear: bool,
      axial: nullable(object({ axis: vec, hf: axisPair, mp2: nullable(axisPair) })),
      mean: num,
      matrix: tensor,
      planar: nullable(object({ shape: bound(0, 1), change: num, matrix: tensor })),
      convergence: num,
      asymmetry: num,
      descriptor: num,
      fieldError: maybe,
      curvature: nullable(object({ mean: num, convergence: num, stable: bool })),
    }),
  ),
  mu: regression,
  alpha: regression,
  notes: list(str, 18),
  field: object({
    momentS2: num,
    momentAtoms: stateProps.atoms,
    tensorMean: maybe,
    method: pick('pair', 'dual', 'mixed', 'diffuse', 'compact', 'cluster'),
    axial: nullable(
      object({
        predicted: axisPair,
        scaled: axisPair,
        previous: axisPair,
        v027: axisPair,
        weight: bound(0, 1),
      }),
    ),
    permanent: vec,
    magnitude: num,
    tensor: nullable(tensor),
    induced: nullable(vec),
    total: nullable(vec),
  }),
  reference: nullable(
    object({
      axial: nullable(object({ components: axisPair, url: str })),
      ground: multiplicity,
      matched: bool,
      url: str,
      symmetry: str,
      agreement: nullable(bool),
      conflict: bool,
      symmetryUrl: str,
      theory: object({ dipole: maybe, alpha: maybe, dipoleUrl: str, alphaUrl: str }),
      equilibrium: nullable(
        object({
          angle: num,
          angleUncertainty: num,
          CH: num,
          CHUncertainty: num,
          CO: num,
          COUncertainty: num,
          url: str,
          methodUrl: str,
        }),
      ),
      aux: list(object({ property: pick('angle', 'mu'), label: str, value: num, url: str }), 4),
    }),
  ),
});
// Optional fields only occur for unlike arms or for the response regression.
const electronic = electric.properties.electronic.properties;
// Only the response-law identifier is stored on a drive. Density, levels
// and moments are current-frame outputs, never accepted as user input.
const surface = object({ type: pick('n2', 'ch2', 'local'), within: bool });
surface.properties.insideTrainingRange = bool;
surface.properties.curve = curve;
surface.properties.seedS2 = num;
for (const key of [
  'bohr',
  'distance',
  'mean',
  'derivative',
  'parallel',
  'transverse',
  'dParallel',
  'dTransverse',
  'radial',
  'r1',
  'r2',
  'angle',
  'bisector',
  'lateral',
  'weight',
  'ratio',
  'baseline',
])
  surface.properties[key] = num;
const liveState = object({
  model: pick('adiabatic-1'),
  spin: int(1, 4),
  hopping: bound(0, 2),
  bondScale: bound(0.75, 1.35),
  tensor,
  tensorMean: num,
  surface,
  charges: list(num, 8, 2),
  local: vec,
  electrons: int(1, 64),
  gap: maybe,
  bandEnergy: num,
  rawDipole: vec,
  populations: list(
    object({
      id: num,
      k: pick('h', 'c', 'n', 'o'),
      neutral: num,
      population: num,
      charge: num,
      occupancies: list(num, 4, 1),
    }),
    8,
    2,
  ),
  bonds: list(object({ id: str, index: num }), 16, 1),
  levels: list(object({ energy: num, occupation: num, alpha: num, beta: num }), 32, 2),
});
electronic.field.properties.live = liveState;
electronic.field.properties.fixed = object({
  permanent: vec,
  magnitude: num,
  tensor,
  tensorMean: num,
  axial: electronic.field.properties.axial,
});
const directionProps = electronic.polar.oneOf[0];
directionProps.properties.second = structuredClone(directionProps);
directionProps.properties.secondIssue = str;
electronic.field.properties.trial = object({
  weight: bound(0, 1),
  previousMean: num,
  previousAxes: nullable(axisPair),
  candidateMean: num,
});
electronic.dipole.properties.refined = object({
  vector: vec,
  magnitude: num,
  delta: num,
  referenceS2: num,
  basisDifference: maybe,
  half: clusterCheck.oneOf[0],
});
const scan = electronic.scan.oneOf[0].properties;
const pair = list(num, 2, 2);
scan.joint = object({
  fixed: num,
  fixedSCS: maybe,
  surfaces: list(
    object({ basis: pick('p631', 'plus'), energy: num, s2: num, fixed: maybe, gradient: vec }),
    2,
    1,
  ),
  springs: pair,
  radial: pair,
  local: pair,
  orders: nullable(list(int(1, 3), 2, 2)),
  prior: pick('multiple', 'both'),
  lengths: pair,
  coupling: vec,
  evaluations: num,
  trace: list(object({ lengths: pair, angle: num, drop: num, residual: num }), 12, 1),
});
scan.fallback = str;
Object.assign(regression.properties.rows.items.properties, {
  spin: multiplicity,
  curvature: maybe,
  fraction: num,
  offset: num,
});
const responseMethod = pick(
  'raw',
  'ridge',
  'combined',
  'consensus',
  'limited',
  'bounded',
  'sparse',
  'soft',
  'curvature',
  'compact',
  'extended',
);
regression.properties.response = object({
  priorError: maybe,
  combinedError: maybe,
  prior: maybe,
  combined: maybe,
  alternateWeights: nullable(pair),
  fraction: maybe,
  offset: maybe,
  baseMethod: pick('raw', 'ridge', 'combined'),
  beforeGuard: maybe,
  guard: object({
    low: maybe,
    high: maybe,
    weight: bound(0, 1),
    folds: int(0, 10),
    mae: maybe,
    mode: pick(
      'none',
      'consensus',
      'limited',
      'bounded',
      'sparse',
      'soft',
      'curvature',
      'compact',
      'extended',
    ),
    reason: nullable(
      pick('unavailable', 'open', 'polar', 'range', 'evidence', 'validation', 'unchanged', 'spin'),
    ),
    center: maybe,
    edge: maybe,
    retain: nullable(bound(0, 1)),
    adjustment: num,
  }),
  selected: responseMethod,
  previous: maybe,
  v027: maybe,
  sensitivity: nullable(
    object({
      runs: int(1, 55),
      low: num,
      high: num,
      changes: int(0, 55),
      worst: object({ predicted: num, omit: list(trainingFormula, 2, 1), method: responseMethod }),
    }),
  ),
  baseline: maybe,
});
Object.assign(regression.properties.response.properties, { v028: maybe, refined: bool });
Object.assign(regression.properties.response.properties.guard.properties, {
  capped: bool,
  ceiling: num,
  priorMode: str,
  logSlope: num,
});
const inc = object({ cp: num, h: num, s: num });
const accuracy = object({ count: int(1, 6), raw: num, field: num, learned: num });
const end = object({
  endT: num,
  initialL: num,
  finalL: num,
  deltaL: num,
  cp: num,
  cv: num,
  gamma: num,
  deltaH: num,
  deltaS: num,
  heat: num,
  work: num,
  deltaU: num,
  closure: num,
});
const heating = object({
  meta: object({
    method: pick('isobaric-transfer-1'),
    formula: str,
    label: str,
    thermalWeight: bound(0, 1),
    recommended: pick('field', 'learned'),
    support: object({
      modes: int(1, 31),
      coverage: list(object({ formula: trainingFormula, modes: int(1, 31) }), 6),
    }),
    thermalSources: list(trainingFormula, 6),
    inner: list(trainingFormula, 6),
    correction: object({
      sources: list(
        object({ formula: trainingFormula, weight: bound(0, 1), values: list(num, 6, 6) }),
        10,
      ),
      values: list(num, 6, 6),
    }),
    outside: bool,
  }),
  request: { oneOf: heatModes.map((mode) => object({ ...heatCommon, ...mode })) },
  end: object({ raw: end, field: end, learned: end, reference: nullable(end) }),
  sensitivity: list(object({ formula: trainingFormula, endT: maybe, heat: maybe, cp: maybe }), 10),
  outside: bool,
  url: nullable(str),
  naturalProxy: nullable(bool),
  rows: list(
    object({ T: num, raw: inc, field: inc, learned: inc, reference: nullable(inc) }),
    6,
    6,
  ),
  summary: nullable(object({ cp: accuracy, h: accuracy, s: accuracy })),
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
  notes: list(str, 10),
});
output.properties.calibration = fitResult;
output.properties.heating = heating;
output.properties.electric = electric;
output.properties.motion = object({
  start: int(0, 2399),
  rows: list(
    object({
      frame: num,
      field: probeAxes,
      source: maybe,
      method: str,
      energy: num,
      permanentEnergy: num,
      inducedEnergy: num,
      permanent: vec,
      induced: vec,
      net: vec,
      power: num,
      torque: vec,
      torqueGap: num,
      peak: num,
      rms: num,
      members: list(
        object({
          id: num,
          k: pick('h', 'c', 'n', 'o'),
          charge: num,
          position: vec,
          free: vec,
          velocity: vec,
          freeVelocity: vec,
          force: vec,
          distance: num,
          pinned: bool,
        }),
        8,
        2,
      ),
    }),
    161,
    2,
  ),
});
const fieldRow = output.properties.motion.properties.rows.items;
fieldRow.properties.electronic = liveState;
fieldRow.properties.wave = object({
  kind: pick('cosine', 'pulse'),
  origin: int(0, 2399),
  duration: bound(2, 200),
  peak: probeAxes,
  factor: bound(-1, 1),
  field: probeAxes,
  rate: vec,
  power: num,
});
fieldRow.properties.partner = structuredClone(fieldRow);
fieldRow.properties.target = pick('A', 'both', 'opposed');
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
  if (args.driveTarget !== undefined && args.driveStart === undefined)
    throw Error('driveTarget 必须同时指定 driveStart');
  if (args.driveWave) {
    if (args.driveStart === undefined) throw Error('driveWave 必须同时指定 driveStart');
    const ticks = args.driveWave.durationFs * 10;
    if (Math.abs(ticks - Math.round(ticks)) > 1e-9) throw Error('调场时长须为 0.1 fs 的整数倍');
  }
  if (
    args.driveStart !== undefined &&
    (args.calibration?.spin === undefined || args.driveStart >= stop)
  )
    throw Error('driveStart 需要电子态并且必须小于 stop');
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
  if (args.probe?.refine !== undefined && args.calibration?.spin === undefined)
    throw Error('refine 需要启用电子态');
  if (args.probe?.adaptive !== undefined && args.calibration?.spin === undefined)
    throw Error('adaptive 需要启用电子态');
  if (args.probe?.singlet && args.calibration?.spin === undefined)
    throw Error('单重态偶极选择需要开启电子态');
  if (args.probe?.moments && args.calibration?.spin === undefined)
    throw Error('偶极训练需要启用电子态');
  if (args.probe && args.calibration?.source !== 'transfer')
    throw Error('电场探针需要 calibration.source=transfer');
  if (args.heating && args.calibration?.source !== 'transfer')
    throw Error('定压推演需要 calibration.source=transfer');
  const heat = args.heating
    ? {
        initial: opts.T ?? I.defaults.T,
        pressure: opts.pressure ?? I.defaults.pressure,
        mmol: 20,
        ...args.heating,
      }
    : undefined;
  const result = I.run(
    sample,
    opts,
    reveal,
    learn,
    args.device,
    args.calibration,
    args.observedB,
    heat,
    args.probe,
    args.driveStart,
    args.driveTarget,
    args.driveWave,
  );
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
    ...(result.heating ? { heating: result.heating } : {}),
    ...(result.electric ? { electric: result.electric } : {}),
    ...(result.motion
      ? {
          motion: {
            start: result.motion.start,
            rows: result.motion.rows.filter(
              (r) => (r.frame - result.motion.start) % every === 0 || r.frame === until,
            ),
          },
        }
      : {}),
    rows: rows.filter((r) => r.frame % every === 0 || r.frame === until),
    devices: result.devices,
    learning: learning ? reduce(learning) : null,
    notes: [
      ...(result.heating
        ? [
            result.calibration.transfer.liveControl
              ? '同质量，A 原受力，B 迁移受力。B0 使用 A 的逐步投影。'
              : '同位素不同，A 和 B 都用迁移受力。B0 为单独积分的原参数对照。',
            ...(result.electric?.electronic
              ? [
                  'electronic 比较两个自旋候选。总能量单位 Eₕ，gap 和 above 为 eV。轨道边界为 eV。scan.points 是最终键长下的切片。电学响应取弛豫后 B 的结构。回归只拟合供体残差，坐标顺序 XYZ。axial 数组按平行、垂直排列。sensitivity 只变更电学训练数据。' +
                    (args.probe?.adaptive
                      ? 'motion.rows 中的 electronic 随坐标和电场更新。levels 为价轨道近似。CH₂、N₂ 使用几何响应面，local 为局部尺度估计。选择 TZ 或 QZ 时两个方向使用相同的有限场基组，文献均值另用 N₂ 的 24 个间距校准。'
                      : ''),
                ]
              : []),
            '电场探针在 B 平衡几何上比较，场 V/Å，偶极 D，电荷 e，极化率体积 Å³。回归系数按 H、C、N、O、原始极化率排列。相对介电常数限诱导电子贡献。driveStart 开启施力，driveTarget 选 A、B（默认）、both（同向）或 opposed（A 反向）。双组时 motion.rows 每行给 B 和 partner 内的 A，原 rows 保留无场基准。' +
              (args.driveWave
                ? 'driveWave 以 driveStart 为起点，probe.field 为峰值。cosine 为余弦交变场，pulse 为单次正弦平方脉冲，时长以 fs 计。field 为瞬时场，wave.rate 为时间导数，wave.power 为调场功率，power 为对核运动的功率，单位 eV/fs。'
                : ''),
            '定压推演仅使用取样 B，heat、work、deltaU 为 J，deltaH 为 J/mol，deltaS 和热容为 J/(mol·K)，体积 L。rows 的焓变和熵变相对 500 K，end 相对指定初温。联合估计单独使用热容学习，learn 控制旧版详细输出。',
          ]
        : []),
      'A 采用各元素最轻的稳定同位素，B 按 sourceIds 顺序指定质量数。自由分子等能量激发，未求解核过程。',
      '位置投影 Å，时间 fs，质量 g/mol，波数 cm⁻¹。模式下标从 0 开始。周期使用全部积分步，every 只改变输出点数。',
      '气体为干燥理想气体，Cₚ 单位 J/(mol·K)。假想链采用默认连接件。密度 kg/m³，声速 m/s，轴向模量 GPa。',
      '双缸取样使用两份冻结频谱，宏观时钟 s，行程 m，气体做功 J。差值按 B 减 A，deltaMm 为 mm。',
      '热容学习独立使用原参数，整组排除目标分子式，验证加权只使用其余训练物质。参考基频与模型谐频口径不同。',
      ...(result.calibration
        ? [
            (result.heating ? '' : 'B0 是原参数下独立积分的 B 投影。') +
              '光谱误差按升序统计。校准双缸用同一 B 的两份频谱，A 缸为原参数，B 缸为校准后。峰值保留方向。',
          ]
        : []),
    ],
  };
}
module.exports = { input, output, run };
