'use strict';
// A bounded, deterministic request. No live workspace or external source is read.
const { object, list, pick } = require('./domain.js');
const Machines = require('./machines.cjs');
const F = require('../src/live-free-fall.js');
const O = require('../src/live-observations.js');
const R = require('../src/live-resolution.js');
const L = require('../src/live-chain-model.js');
const D = require('../src/live-dynamics.js');
const N = require('../src/live-notebook.js');
const K = require('../src/live-chain.js');
const C = require('../src/live-controls.js');
const E = require('../src/live-chain-evidence.js');
const number = { type: 'number' },
  flag = { type: 'boolean' },
  text = { type: 'string', maxLength: 1024 };
const int = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const optional = (required, extras) => {
  const o = object(required);
  Object.assign(o.properties, extras);
  return o;
};
const nullable = (s) => ({ oneOf: [s, { type: 'null' }] });
const value = nullable(number),
  point = object({ x: number, y: number, z: number });
function input(schema) {
  const { steps, ...fields } = schema.properties;
  return optional(
    { steps: int(1, 360) },
    {
      preset: pick('cascade', 'transducer', 'fall'),
      scene: optional({}, fields),
      target: int(1, 48),
      profile: pick(...K.profiles),
      resolution: { type: 'number', enum: L.resolutions },
      external: optional(
        {
          kind: pick('reference', 'instrument'),
          source: { type: 'string', maxLength: 80 },
          csv: { type: 'string', maxLength: O.maxBytes },
        },
        {
          target: int(1, 48),
          cell: int(1, 48),
          fitGravity: flag,
          interpolation: pick('linear', 'hermite'),
        },
      ),
      range: flag,
      reuse: flag,
      change: optional(
        {
          kind: pick('amount', 'move', 'spring', 'detach', 'mass', 'vx', 'mu', 'gravity'),
          id: int(0, 64),
        },
        {
          value: number,
          at: int(0, 359),
        },
      ),
    },
  );
}
const step = int(0, 360),
  id = int(0, 48),
  count = int(0, 6000);
const output = object({
  version: text,
  method: pick('probes', 'reuse'),
  dt: number,
  microStepFs: number,
  first: step,
  last: step,
  until: step,
  complete: flag,
  target: id,
  bodyCount: id,
  intervention: nullable(text),
  summary: text,
  notes: list(text, 36),
  check: object({ surfaceCount: id, forceCount: count, speedMAE: value, forceMAE: value }),
  surfaces: list(object({ id, e: number, mu: number }), 48),
  springs: list(object({ a: id, b: id, k: number, d: number }), 64),
  position: value,
  speed: value,
  constantVelocity: value,
  overlap: nullable(object({ old: number, updated: number, count, frames: step })),
  contrast: nullable(
    object({
      through: step,
      target: id,
      firstShift: nullable(step),
      distance: value,
      dx: value,
      missing: list(text, 3000),
      added: list(text, 3000),
    }),
  ),
  scores: object({ matched: count, missed: count, extra: count, pending: count, f1: value }),
  events: list(
    object({
      kind: text,
      title: text,
      id,
      peer: id,
      state: pick('hit', 'miss', 'extra', 'future'),
      expected: value,
      observed: value,
      delta: value,
      expectedFs: value,
      observedFs: value,
      normal: value,
      tangent: value,
      deltaK: value,
      deltaP: nullable(point),
    }),
    6000,
  ),
  rows: list(
    object({
      frame: step,
      seconds: number,
      position: number,
      velocity: number,
      previous: value,
      linear: number,
      range: value,
      target: value,
      predicted: nullable(point),
      actual: nullable(point),
    }),
    360,
  ),
  chambers: list(
    object({
      id,
      pressureMAE: number,
      strokeMAE: value,
      peakPressure: number,
      peakStroke: value,
      series: list(
        object({
          frame: step,
          forecastKPa: number,
          actualKPa: number,
          forecastM: value,
          actualM: value,
        }),
        360,
      ),
    }),
    8,
  ),
  objects: list(object({ id, count, position: number, velocity: number, peak: number }), 48),
});
const channelStats = nullable(
  object({ mae: number, rmse: number, bias: number, peak: number, at: number }),
);
const mode = pick('fast', 'primary', 'half', 'actual');
const summarySchema = object({
  key: mode,
  position: value,
  matched: count,
  sameFrame: count,
  observed: count,
  extra: count,
  missed: count,
  pending: count,
  f1: value,
  secondsMAE: value,
  fsMAE: value,
  pressureMAE: value,
  strokeMAE: value,
  outside: int(0, 500000),
});
const firstReading = object({ key: mode, r: number, energy: number, time: number, bond: flag });
const sample = object({
  frame: number,
  seconds: number,
  measured: number,
  status: pick(...Object.keys(O.reasons)),
  predicted: value,
  simulated: value,
});
Object.assign(output.properties, {
  profile: pick(...K.profiles),
  resolution: { type: 'number', enum: L.resolutions },
  diagnostics: object({
    training: object({
      name: text,
      domain: list(number, 2, 2),
      examples: int(1, 1e6),
      trajectories: count,
    }),
    metrics: list(summarySchema, 3, 1),
    first: nullable(object({ frame: step, pair: text, readings: list(firstReading, 4, 1) })),
    firstBond: list(object({ key: mode, frame: nullable(step) }), 4),
    contacts: list(
      object({
        frame: step,
        pair: text,
        changed: flag,
        paths: list(
          object({
            key: mode,
            count,
            steps: int(1, 1e6),
            threshold: value,
            seconds: list(number, 3000),
          }),
          4,
        ),
      }),
      12000,
    ),
    clipped: count,
  }),
  external: optional(
    {
      kind: pick('reference', 'instrument'),
      interpolation: pick('linear', 'hermite'),
      source: text,
      target: nullable(id),
      cell: nullable(id),
      total: count,
      until: step,
      channels: list(
        object({
          key: pick(...Object.keys(O.labels)),
          unit: pick('m', 'kPa'),
          used: count,
          pending: count,
          skipped: count,
          interpolated: count,
          predicted: channelStats,
          simulated: channelStats,
          samples: list(sample, O.maxRows),
        }),
        5,
      ),
    },
    {
      gravity: {
        oneOf: [
          object({ reason: text }),
          object({
            estimated: number,
            baseline: number,
            train: count,
            test: count,
            cutoff: number,
            trainMAE: number,
            baseMAE: number,
            testMAE: number,
          }),
        ],
      },
    },
  ),
});
function diagnostics(d) {
  const first = d.first;
  return {
    training: d.training,
    metrics: Object.entries(d.metrics).map(([key, x]) => ({ key, ...x })),
    first: first
      ? {
          frame: first.frame,
          pair: first.key,
          readings: R.columns.filter((k) => first[k]).map((key) => ({ ...first[key], key })),
        }
      : null,
    firstBond: Object.entries(d.terminal).map(([key, frame]) => ({ key, frame })),
    contacts: d.bursts.flatMap((z) => {
      const s = d.series.find((r) => r.frame === z.frame);
      if (!s) return [];
      return [
        {
          frame: z.frame,
          pair: z.pair,
          changed: z.changed,
          paths: Object.entries(z.times).map(([key, times]) => ({
            key,
            count: times.length,
            steps: s.steps[key],
            threshold: s.threshold[key],
            seconds: times.map((x) => x.seconds),
          })),
        },
      ];
    }),
    clipped: d.clipped,
  };
}
function compute({
  scene,
  target,
  steps,
  range = false,
  change,
  preset,
  reuse = false,
  profile,
  resolution,
  external,
}) {
  if (reuse && !change) throw Error('沿用原标定需要先指定干预。');
  if (scene && preset) throw Error('只能选用一种场景来源。');
  if (scene && steps > 100) throw Error('自建接口场景每次最多 100 步。');
  const w = scene
    ? Machines.buildScene(scene).w
    : preset === 'fall'
      ? F.scene()
      : preset === 'transducer'
        ? C.pistonScene()
        : K.scene();
  target ??= scene
    ? w.bodies.find(D.macro.isBody)?.id
    : preset === 'fall'
      ? 1
      : preset === 'transducer'
        ? 6
        : 5;
  if (!D.macro.isBody(D.byId(w, target))) throw Error('目标编号必须是场景中的运动体。');
  if (
    change &&
    ((change.at ?? 0) >= steps || (change.kind === 'detach') === (change.value !== undefined))
  )
    throw Error('请在窗口结束前干预。断开连接不填数值，其他条件需提供数值。');
  const p = N.validate(N.page('推演', w)),
    t = new N.Tape(p);
  p.chain = K.make(K.freeze(w, { target, span: steps, range, profile, resolution }));
  if (external) p.chain.external = O.bind(external, w);
  else if (preset === 'fall') p.chain.external = F.record(target);
  const original = K.project(p.chain.root);
  let a = original,
    intervention = null;
  while (p.frame < steps) {
    if (change && p.frame === (change.at ?? 0)) {
      t.change('单变量干预', (state) => {
        intervention = K.intervene(state, change);
      });
      p.chain = K.rebase(p.chain, t.now, { reuse });
      a = K.project(p.chain.recent);
    }
    t.advance();
    if (t.now.stop || t.now.eventLimit || t.now.solverLimited) break;
  }
  const m = E.measure(t, a, a === original ? null : original),
    l = m.links,
    c = m.contrast;
  if (l.links.length > 6000 || m.observed.length > 3000) throw Error('事件过密，请缩短窗口。');
  return {
    version: K.version,
    method: a.method,
    ...(profile ? { profile } : {}),
    ...(resolution !== undefined ? { resolution } : {}),
    ...(m.diagnostics ? { diagnostics: diagnostics(m.diagnostics) } : {}),
    ...(m.external ? { external: m.external } : {}),
    dt: D.macro.dt,
    microStepFs: D.DT,
    target,
    first: m.first,
    last: m.last,
    until: m.until,
    complete: m.complete,
    bodyCount: a.states[0].bodies.length,
    intervention,
    summary: E.outline(m),
    notes: E.signals(m),
    check: a.check,
    surfaces: a.parameters.surfaces.map((x) => ({ id: x.id, e: x.e.value, mu: x.mu.value })),
    springs: a.parameters.springs.map((x) => ({ a: x.a, b: x.b, k: x.k.value, d: x.d.value })),
    position: m.average,
    speed: m.speed,
    constantVelocity: m.linear,
    overlap: m.overlap,
    contrast:
      c && !c.limited
        ? {
            through: c.through,
            target: c.target,
            distance: c.position,
            dx: c.dx,
            firstShift: c.shift,
            missing: c.skipped.map((e) => e.title),
            added: c.added.map((e) => e.title),
          }
        : null,
    scores: { matched: l.matched, missed: l.missed, extra: l.extra, pending: l.pending, f1: l.f1 },
    events: l.links.map(({ observed: s, predicted: p, delta, state }) => {
      const e = s || p;
      return {
        kind: e.kind,
        title: e.title,
        id: e.id,
        peer: e.peer,
        state,
        expected: p?.seconds ?? null,
        observed: s?.seconds ?? null,
        delta: delta ?? null,
        expectedFs: p?.fs ?? null,
        observedFs: s?.fs ?? null,
        normal: s?.normal ?? null,
        tangent: s?.tangent ?? null,
        deltaK: s?.deltaK ?? null,
        deltaP: s?.deltaP ?? null,
      };
    }),
    rows: m.rows.map(
      ({
        frame,
        seconds,
        position,
        velocity,
        previous,
        linear,
        range,
        target,
        predicted,
        actual,
      }) => ({
        frame,
        seconds,
        position,
        velocity,
        previous,
        linear,
        range,
        target,
        predicted,
        actual,
      }),
    ),
    chambers: m.gas.map((g) => ({
      id: g.id,
      pressureMAE: g.pressureMAE,
      strokeMAE: g.strokeMAE,
      peakPressure: g.peakPressure,
      peakStroke: g.strokeMAE == null ? null : g.peakStroke,
      series: m.rows.flatMap((r) =>
        r.cells
          .filter((c) => c.id === g.id)
          .map((c) => ({
            frame: r.frame,
            forecastKPa: c.predicted.pressure,
            actualKPa: c.actual.pressure,
            forecastM: c.predicted.stroke,
            actualM: c.actual.stroke,
          })),
      ),
    })),
    objects: m.objects,
  };
}
function run(args) {
  try {
    return compute(args);
  } catch (e) {
    throw new RangeError(e.message);
  }
}
module.exports = { input, output, run };
