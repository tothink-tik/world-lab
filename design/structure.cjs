'use strict';
// Spectral, reactive and thermodynamic observations share the browser integrator.
const { object, list, pick } = require('./domain.js');
const D = require('../src/live-dynamics.js'),
  Q = D.chemistry;
const L = require('../src/live-chemistry-lab.js');
const G = require('../src/live-thermal-bridge.js');
const M = require('../src/live-modes.js'),
  F = Q.Fiber;
const base = require('./chemistry.cjs').input.properties;
const optional = (fields, extras) => {
  const schema = object({ ...fields });
  Object.assign(schema.properties, extras);
  return schema;
};
const num = { type: 'number' },
  bool = { type: 'boolean' },
  str = { type: 'string', maxLength: 500 };
const range = (minimum, maximum, type = 'number') => ({ type, minimum, maximum });
const int = (min, max) => range(min, max, 'integer');
const nullable = (s) => ({ oneOf: [s, { type: 'null' }] });
const maybe = nullable(num);
const reaction = Object.fromEntries(
  Object.entries(Q.reactionFields).map(([k, [, , a, b]]) => [k, range(a, b)]),
);
const controls = Object.fromEntries(Object.entries(G.ranges).map(([k, r]) => [k, range(...r)]));
const fiberArgs = Object.fromEntries(
  Object.entries(F.config).map(([k, [, , lo, hi]]) => [k, range(lo, hi)]),
);
const observations = list(
  object({
    formula: pick('H2O', 'CH4', 'NH3', 'CO2', 'O2', 'N2'),
    T: { type: 'integer', enum: [500, 600, 700, 800, 900, 1000] },
    cp: range(0.001, 300),
  }),
  36,
);
const input = optional(
  { steps: int(0, 600) },
  {
    preset: pick(...Object.keys(L.starts)),
    atoms: list(base.atoms.items, 8, 1),
    settings: base.settings,
    atom: int(1, 1000000),
    every: int(1, 600),
    speed: range(0, 0.4),
    offset: range(-3, 3),
    reaction: nullable(optional({}, reaction)),
    fiber: optional(
      {},
      {
        ...fiberArgs,
        pair: { type: 'string', pattern: '^[1-9][0-9]{0,5}/[1-9][0-9]{0,5}$', maxLength: 13 },
        observeSteps: int(1, 500),
      },
    ),
    thermal: optional(
      {},
      {
        ...controls,
        measured: observations,
        learn: bool,
        reveal: bool,
        install: pick('field', 'pair', 'guarded'),
        validation: bool,
        observeSteps: int(1, 120),
      },
    ),
  },
);
const vec = object({ x: num, y: num, z: num });
const pair = object({
  id: str,
  r: num,
  kind: str,
  effective: maybe,
  factor: maybe,
  linked: bool,
  potential: num,
});
const atom = object({
  id: num,
  k: str,
  x: num,
  y: num,
  z: num,
  vx: num,
  vy: num,
  vz: num,
  force: vec,
});
const frame = object({
  frame: num,
  fs: num,
  atoms: list(atom, 8),
  pairs: list(pair, 28),
  competitions: list(
    object({
      id: num,
      capacity: num,
      load: num,
      partners: list(
        object({ id: num, pair: str, r: num, weight: num, factor: num, effective: num }),
        7,
      ),
    }),
    8,
  ),
  energy: nullable(
    object({
      pairs: num,
      angles: num,
      repulsion: num,
      electronic: num,
      total: num,
      kinetic: num,
      combined: num,
    }),
  ),
  correction: nullable(object({ pair: num, three: num, count: num, total: num })),
  momentum: vec,
});
const ids = list(num, 8, 1);
const electrons = object({
  ids,
  electrons: num,
  dimension: num,
  net: num,
  open: bool,
  homo: num,
  lumo: num,
  gap: maybe,
  dipoleEA: num,
  energy: num,
  separated: num,
  shift: num,
  dipole: list(num, 3, 3),
  basis: list(object({ id: num, label: str, onsite: num }), 32, 1),
  levels: list(object({ energy: num, coeff: list(num, 32, 1), occupation: num }), 32, 1),
  interactions: list(object({ a: num, b: num, id: str, index: num, gradient: vec }), 28),
  populations: list(
    object({
      id: num,
      k: str,
      neutral: num,
      population: num,
      charge: num,
      occupancies: list(num, 4, 1),
    }),
    8,
    1,
  ),
});
const spectrum = list(num, 24, 1);
const gas = object({
  cv: num,
  cp: num,
  gamma: num,
  internal: num,
  entropy: num,
  vibrational: spectrum,
  T: num,
  pressure: num,
  density: num,
  sound: num,
  bulk: num,
  cpMass: num,
});
const fit = object({
  measured: observations,
  holdbacks: list(object({ omit: str, beta: list(num, 12, 1) }), 6, 1),
  heldOut: str,
  trainedOn: list(str, 6, 1),
  rows: num,
  features: list(str, 12, 1),
  beta: list(num, 12, 1),
  initialLoss: num,
  loss: num,
  iteration: num,
  ridge: num,
  maxShift: num,
  spectrum,
  extrapolation: bool,
  training: list(
    object({
      formula: str,
      spectrum,
      source: str,
      observations: list(object({ T: num, cp: num, custom: bool }), 6, 6),
    }),
    6,
    1,
  ),
});
const selection = object({
  method: str,
  domain: str,
  donors: list(str, 6),
  points: num,
  innerWeight: num,
  families: num,
  supported: num,
  coverage: num,
  weight: num,
  innerRmse: object({ raw: maybe, learned: maybe, selected: maybe }),
  spectrum,
});
const score = object({
  points: num,
  field: maybe,
  learned: maybe,
  wins: num,
  guarded: maybe,
  winsOverField: num,
  tiesWithField: num,
  winsOverLearned: num,
  tiesWithLearned: num,
});
const cpRow = object({
  T: num,
  field: num,
  learned: num,
  guarded: num,
  actual: maybe,
  fieldError: maybe,
  learnedError: maybe,
  guardedError: maybe,
});
const report = object({
  formula: str,
  ids,
  molar: num,
  linear: bool,
  confirmed: bool,
  residual: num,
  asymmetry: num,
  modes: list(
    object({
      index: num,
      omega: num,
      nu: num,
      hydrogen: num,
      stretch: num,
      vector: spectrum,
      displacement: spectrum,
    }),
    19,
    1,
  ),
  fit: nullable(fit),
  variation: list(object({ omit: str, cp: num }), 6),
  field: gas,
  learned: nullable(gas),
  outside: bool,
  reference: maybe,
  source: nullable(str),
  evaluation: list(
    object({
      T: num,
      formula: str,
      field: num,
      learned: num,
      actual: maybe,
      fieldError: maybe,
      learnedError: maybe,
      outside: bool,
      source: nullable(str),
    }),
    6,
  ),
  spectralCheck: nullable(
    object({
      source: str,
      rows: list(
        object({ rank: num, field: num, learned: num, fundamental: num, harmonic: maybe }),
        19,
        1,
      ),
      fundamental: object({ points: num, field: num, learned: num, wins: num }),
      harmonic: nullable(object({ points: num, field: num, learned: num, wins: num })),
    }),
  ),
  summary: object({ points: num, field: maybe, learned: maybe, wins: num }),
  cells: list(
    list(
      object({
        cell: num,
        load: num,
        formula: str,
        source: str,
        at: num,
        seconds: num,
        T: num,
        volume: num,
        pressure: num,
        cp: num,
        gamma: num,
        sound: num,
        density: num,
        bulk: num,
        x: num,
        v: num,
        force: num,
        work: num,
        net: num,
        amount: num,
        mode: str,
      }),
      2,
      1,
    ),
    121,
  ),
});
const onGauge = { frame: num, span: num, tension: num, stress: num, force: num, energy: num };
const relaxed = object({ ...onGauge, strain: num, residual: num });
const fiberReport = object({
  gauge: object({
    ...fiberArgs,
    a: num,
    b: num,
    span: num,
    spring: num,
    ids,
    frame: num,
    formula: str,
    molar: num,
  }),
  inferred: object({
    period: num,
    unit: num,
    modulus: num,
    density: num,
    sound: num,
    stress: num,
    elongation: num,
    force: num,
    stiffness: num,
    span: num,
  }),
  actual: relaxed,
  minus: relaxed,
  plus: relaxed,
  measured: num,
  errorPct: num,
  contributions: spectrum,
  trace: list(object(onGauge), 501, 1),
  detached: bool,
});
function fiber(w, id, { pair, observeSteps = 180, ...settings }) {
  const model = M.calculate(w, id),
    report = M.testFiber(w, model, pair, settings),
    copy = structuredClone(w);
  M.mount(copy, model, pair, settings);
  const trace = [];
  for (let i = 0; i <= observeSteps; i++) {
    if (i) D.step(copy);
    if (!copy.chem.gauge) break;
    trace.push(F.read(copy));
  }
  return { ...report, trace, detached: !copy.chem.gauge };
}
const output = object({
  version: str,
  dtFs: num,
  dtS: num,
  settings: base.settings,
  reaction: nullable(object(reaction)),
  frames: list(frame, 101, 1),
  events: list(object({ frame: num, type: str, text: str }), 4096),
  truncated: bool,
  groups: list(object({ formula: str, ids, bonds: list(str, 16) }), 8),
  atom: maybe,
  electrons: nullable(electrons),
  thermal: nullable(report),
  fiber: nullable(fiberReport),
  notes: list(str, 6),
});
report.properties.validation = object({
  selection,
  prediction: gas,
  summary: score,
  rows: list(
    object({ ...cpRow.properties, formula: str, outside: bool, source: nullable(str) }),
    6,
  ),
});
function material(w, id, options) {
  const {
    learn = false,
    reveal = false,
    validation = false,
    measured = [],
    T = 700,
    outside = 101.325,
    install,
    observeSteps,
    ...device
  } = options;
  if (!learn && (reveal || validation || install === 'pair' || install === 'guarded'))
    throw Error('揭示参考或双缸需要 learn=true');
  if (!install && (observeSteps != null || Object.keys(device).length))
    throw Error('指定气缸参数或观察步数时应设置 install');
  const {
    modes: m,
    fit,
    prediction: p,
    reference,
    source,
    evaluation,
    spectralCheck,
    validation: review,
    summary,
  } = G.report(w, id, T, outside, learn, reveal, measured);
  const cells = [];
  if (install) {
    const copy = structuredClone(w);
    G.install(
      copy,
      m,
      { ...device, T, outside },
      install === 'field' ? null : fit,
      install === 'guarded',
    );
    for (let i = 0; i <= (observeSteps ?? 20); i++) {
      if (i) D.step(copy);
      cells.push(G.readings(copy));
    }
  }
  return {
    ...(validation || install === 'guarded' ? { validation: review } : {}),
    formula: m.formula,
    ids: m.ids,
    molar: m.molar,
    linear: m.linear,
    confirmed: m.confirmed,
    residual: m.minimum.residual,
    asymmetry: m.asymmetry,
    modes: m.modes,
    fit,
    variation: p.variation || [],
    field: p.field,
    learned: p.learned ?? null,
    outside: !!p.outside,
    reference,
    source,
    evaluation,
    spectralCheck,
    summary,
    cells,
  };
}
function seed(args, fallback = 'exchange') {
  const { atoms, preset, speed, offset, settings } = args;
  if (atoms && preset) throw Error('预设和自设原子只能选择一个');
  if ((atoms || (preset ?? fallback) !== 'exchange') && (speed != null || offset != null))
    throw Error('speed 和 offset 仅限 exchange');
  const w = atoms ? D.blank() : L.scene(preset || fallback, 0, { speed, offset });
  if (atoms)
    for (const { k, ...o } of atoms) {
      if (o.pin && (o.vx || o.vy || o.vz)) throw Error('固定粒子不能同时设置初速度');
      D.add(w, k, o);
    }
  Q.configure(w, settings);
  if (Object.hasOwn(args, 'reaction')) Q.react(w, args.reaction);
  return w;
}
function run(args) {
  const { steps, atom, thermal, every = Math.max(1, Math.ceil(steps / 48)) } = args;
  if (Math.ceil(steps / every) > 100) throw Error('增大 every，最多 100 个区间');
  const w = seed(args);
  const frames = [],
    events = [];
  let truncated = false;
  // Limit the total number of local diagonalizations for dense custom scenes.
  let budget = 35000;
  for (let i = 0; i <= steps; i++) {
    if (i) D.step(w);
    let field;
    if (w.chem.reaction && w.bodies.length > 4) {
      field = D.inspectChem(w);
      budget -= field.correction.count * 3 + field.candidates.length;
      if (budget < 0) throw Error('密集电子计算超出接口预算，请缩短步数或降低原子数');
    }
    if (i % every === 0 || i === steps) {
      const { frame, atoms, pairs, competitions, energy, correction, momentum } = Q.reactionPoint(
        w,
        field || D.inspectChem(w),
      );
      frames.push({
        frame,
        fs: frame * D.DT,
        atoms,
        pairs,
        competitions,
        energy,
        correction,
        momentum,
      });
    }
    for (const e of D.frameEvents(w)) {
      if (events.length < 4096) events.push({ frame: i, type: e.type, text: e.text });
      else truncated = true;
    }
  }
  const field = D.inspectChem(w),
    groups = L.analyze(w, field);
  const id = atom ?? groups.find((g) => g.bonds.length)?.ids[0] ?? field.atoms[0]?.id ?? null;
  if (atom != null && !field.atoms.some((a) => a.id === atom))
    throw Error('末帧没有该原子，请按末帧编号选择');
  return {
    version: 'world-lab/structure-1',
    dtFs: D.DT,
    dtS: D.macro.dt,
    settings: Q.params(w),
    reaction: w.chem.reaction || null,
    frames,
    events,
    truncated,
    groups: groups.map((g) => ({
      formula: g.formula,
      ids: g.ids,
      bonds: g.bonds.map((b) => b.id),
    })),
    atom: id,
    electrons: id ? Q.valence(w, field, id) : null,
    fiber: args.fiber ? fiber(w, id, args.fiber) : null,
    thermal: thermal ? material(w, id, thermal) : null,
    notes: [
      '原子位置 Å，速度 Å/fs，力 eV/Å，能量 eV。总能量只汇总启用多体规则的中性原子模型。',
      '电子结构为接触团簇的正交价轨道模型。HOMO 与 LUMO 下标从 0 起，部分占据时能隙记为 0。',
      '频率 cm⁻¹，定压摩尔热容 J/(mol·K)，干气体压强 kPa，体积 L，温度 K，做功 J。气缸以装入时为计时零点。',
      '轴向试样按无质量连接的理想定向链计算，模量 GPa，应力 MPa，试样拉力 N。静态核对与动态读数分别计算。',
    ],
  };
}
module.exports = { input, output, run, seed, types: { selection, score, cpRow, gas } };
