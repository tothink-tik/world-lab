'use strict';
// Shared input and output constraints for the HTTP and MCP adapters.
const S = require('./domain.js');
const D = require('../src/live-dynamics.js'),
  C = require('../src/live-controls.js');
const A = require('../src/live-discovery.js'),
  N = require('../src/live-notebook.js');
const R = require('../src/live-rebound.js');
const { object, list, pick } = S;
const B = D.macro.body,
  G = D.pneumatics;
const number = { type: 'number' },
  text = { type: 'string' },
  flag = { type: 'boolean' };
const num = (minimum, maximum) => ({ type: 'number', minimum, maximum });
const int = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const optional = (required, additions) => {
  const s = object(required);
  Object.assign(s.properties, additions);
  return s;
};
const rangeFields = (bounds) =>
  Object.fromEntries(Object.entries(bounds).map(([k, [lo, hi]]) => [k, num(lo, hi)]));
const id = int(1, 48),
  endpoint = int(1, 12);
const nullable = (s) => ({ oneOf: [s, { type: 'null' }] });
const vec = object({ x: number, y: number, z: number });
const axis = object({ x: num(-1000, 1000), y: num(-1000, 1000), z: num(-1000, 1000) });
const point = object({
  x: num(-D.positionLimit, D.positionLimit),
  y: num(-D.positionLimit, D.positionLimit),
  z: num(-D.positionLimit, D.positionLimit),
});
const posFields = {
  ...point.properties,
  rx: num(-360, 360),
  ry: num(-360, 360),
  a: num(-360, 360),
};
const indices = { a: endpoint, b: endpoint };
const hinge = optional(indices, {
  axis,
  pivot: point,
  speed: num(-1000, 1000),
  limit: num(0, 1e5),
  damping: num(0, 1e4),
});
const piston = optional(
  { load: endpoint },
  { ...rangeFields(G.bounds), mode: pick('isothermal', 'adiabatic'), x: num(0, 5) },
);
const cell = optional(
  { species: pick('H2'), amount: num(1, 40) },
  { ...posFields, volume: num(0.5, 60), water: num(0, 2), temperature: num(1, 1000), piston },
);
const sensor = optional(
  { subject: id, channel: pick(...Object.keys(D.meter.channels)) },
  {
    ...posFields,
    reference: int(0, 12),
    every: int(1, 400),
    threshold: num(-1e12, 1e12),
    edge: pick('off', 'rising', 'falling', 'both'),
  },
);
const sample = optional({ x: num(-1e12, 1e12), y: num(-1e15, 1e15) }, { ax: number, ay: number });
const xy = object({ x: number, y: number });
function setup(si, fields) {
  const scene = si.properties;
  const rigid = (kind) => {
    const w = D.blank(),
      o = D.add(w, kind);
    const input = object({ kind: pick(kind), ...point.properties });
    fields(input, C.resolve(w, C.keyOf(o)).schema);
    return input;
  };
  si.required = ['steps'];
  scene.balls.minItems = 0;
  scene.rigids = list({ oneOf: [rigid('box'), rigid('wheel')] }, 12);
  scene.hinges = list(hinge, 48);
  scene.cells = list(cell, 8);
  scene.meters = list(sensor, 12);
  scene.planes.items.properties.material = pick(...Object.keys(B.materialNames));
  const { steps, ...props } = scene;
  const input = optional(
    { kind: pick(...Object.keys(A.tasks)) },
    {
      scene: optional({}, props),
      id,
      peer: int(0, 48),
      n: int(1, 20),
      mode: pick('auto', ...Object.keys(A.names)),
      range: list(number, 2, 2),
      holdout: list(number, 12, 1),
      workflow: list(pick(...Object.keys(A.stages)), 14, 1),
      query: num(-1e12, 1e12),
      trajectorySteps: int(1, 400),
      data: list(xy, 64, 6),
      reference: list(xy, 64, 1),
      meterSeries: optional(
        { id, steps: int(6, 399) },
        { ahead: int(1, 24), window: int(6, 400), reboundZ: num(-10000, 10000) },
      ),
      title: { type: 'string', maxLength: 32 },
      x: { type: 'string', maxLength: 32 },
      y: { type: 'string', maxLength: 32 },
      unitX: { type: 'string', maxLength: 32 },
      unitY: { type: 'string', maxLength: 32 },
      source: { type: 'string', maxLength: 180 },
      referenceSource: { type: 'string', maxLength: 180 },
      reuse: optional(
        { kind: pick(...Object.keys(A.tasks)), training: list(sample, 48) },
        {
          id,
          peer: int(0, 48),
          temperature: number,
          water: number,
          x: text,
          y: text,
          unitX: text,
          unitY: text,
        },
      ),
    },
  );
  return input;
}
function build({
  balls = [],
  rigids = [],
  environment = {},
  planes = [],
  instruments = [],
  springs = [],
  boards = [],
  rods = [],
  hinges = [],
  cells = [],
  meters = [],
}) {
  const w = D.blank();
  D.macro.enable(w);
  Object.assign(w.macro, environment);
  const size = balls.length + rigids.length;
  if (size > 12 || (!size && !cells.length))
    throw new RangeError('需要 1 至 12 个运动体或非空气室');
  if (size + planes.length + boards.length + instruments.length + cells.length + meters.length > 48)
    throw new RangeError('每页最多 48 件对象');
  const add = (k, fields) => {
    if (fields.pin && (fields.vx || fields.vy || fields.vz || fields.wx || fields.wy || fields.wz))
      throw new RangeError('固定物体的速度和角速度应为零');
    return D.add(w, k, fields);
  };
  const objects = balls.map((b) => add('ball', b));
  const solids = rigids.map(({ kind, ...attrs }) => add(kind, attrs));
  const chambers = cells.map(({ species, piston, ...attrs }) =>
    add('cell', { ...attrs, target: attrs.volume ?? 1.36, intake: false }),
  );
  for (const plane of planes) {
    const o = add('plane', { z: 0, ry: 0, ...(plane.material ? {} : { mu: 0.42 }), ...plane });
    if (o.mu > 1) throw new RangeError('平面摩擦系数无效');
  }
  const devices = instruments.map(({ kind, ...attrs }) => add(kind, attrs));
  for (const board of boards) add('board', board);
  if (springs.length) {
    w.springs = structuredClone(springs);
    if (!D.macro.coupling.valid(w))
      throw new RangeError('弹簧两端须为不同且存在的运动体，同一对只连接一次');
  }
  for (const { a, b } of rods) {
    if (w.rods?.some((s) => B.between(s, a, b))) throw new RangeError('同一对只连接一次');
    D.macro.structure.connect(w, a, b);
  }
  for (const { a, b, ...p } of hinges) {
    if (w.hinges?.some((s) => B.between(s, a, b))) throw new RangeError('重复转轴');
    if (p.axis && Math.hypot(p.axis.x, p.axis.y, p.axis.z) < 1e-9)
      throw new RangeError('轴向不能为零');
    B.connect(w, a, b, p);
  }
  const gauges = meters.map((s) => add('meter', s));
  // Each declaration supplies a fresh H₂ template rather than a fabricated
  // trajectory. Reserve its source ID outside the set of API scene objects.
  const source = D.blank();
  source.next = w.next;
  for (const [i, c] of chambers.entries()) {
    D.fill(w, c, D.add(source, 'm'));
    const p = cells[i].piston;
    if (p) G.connect(w, c.id, p.load, p);
  }
  w.next = source.next;
  w.events = [];
  if (!D.macro.valid(w) || !D.meter.valid(w))
    throw new RangeError('装置、材料、读数、连接或环境参数无效');
  return { w, objects, devices, solids, chambers, gauges };
}
function buildScene(args) {
  try {
    return build(args);
  } catch (error) {
    throw new RangeError(error.message);
  }
}
function basic(w, o) {
  const s = D.macro.read(w.macro, o, w);
  return {
    id: o.id,
    massKg: o.massKg,
    position: { x: o.x, y: o.y, z: o.z },
    velocity: D.vel(o),
    omega: { x: o.wx, y: o.wy, z: o.wz },
    momentum: s.momentum,
    force: s.force,
    spring: s.spring,
    stepReading: o.stepReading || null,
    energy: s.energy,
  };
}
function extra(scene) {
  const { w, solids, chambers, gauges } = scene;
  return {
    rigids: solids.map((o) => ({
      ...basic(w, o),
      kind: o.k,
      orientation: { rx: o.rx, ry: o.ry, a: o.a },
      moments: B.moments(o),
      density: o.massKg / B.volume(o),
      width: o.width,
      ...(o.k === 'wheel' ? { radius: o.radius } : { length: o.length, height: o.height }),
    })),
    hinges: B.hinges(w).map((p) => ({
      ...B.jointRead(p),
      speed: p.s.speed,
      limit: p.s.limit,
      damping: p.s.damping,
    })),
    cells: chambers.map((o) => ({
      id: o.id,
      ...D.gas(o),
      volume: o.volume,
      temperature: G.temperature(o),
    })),
    pistons: G.pairs(w).map(G.read),
    meters: gauges.map((o) => ({
      id: o.id,
      subject: o.subject,
      channel: o.channel,
      unit: D.meter.channels[o.channel][1],
      reading: o.reading ?? null,
      low: o.low ?? null,
      high: o.high ?? null,
      readAt: o.readAt ?? null,
      samples: o.samples,
      crossings: o.crossings,
    })),
  };
}
function extendOutput(frame, measurementEvent, stepReading) {
  const gasFields = {
    pressure: number,
    temperature: number,
    volume: number,
    total: number,
    liquid: number,
    gas: number,
  };
  const parts = frame.properties;
  parts.balls.minItems = 0;
  Object.assign(parts, {
    rigids: list(
      optional(
        {
          ...parts.balls.items.properties,
          kind: pick('box', 'wheel'),
          width: number,
          orientation: object({ rx: number, ry: number, a: number }),
          moments: vec,
          density: number,
        },
        { radius: number, length: number, height: number },
      ),
      12,
    ),
    hinges: list(
      object({
        a: id,
        b: id,
        pivot: vec,
        other: vec,
        axis: vec,
        rate: number,
        error: number,
        misalignment: number,
        speed: number,
        limit: number,
        damping: number,
      }),
      48,
    ),
    cells: list(object({ id, ...gasFields }), 8),
    pistons: list(
      object({
        cell: id,
        load: id,
        axis: vec,
        x: number,
        speed: number,
        ...gasFields,
        force: number,
        dampingForce: number,
        power: number,
        gasWork: number,
        backWork: number,
        work: number,
        heatLoss: number,
        stopLoss: number,
        alignment: number,
        mode: pick('isothermal', 'adiabatic'),
        travel: number,
        atStop: text,
      }),
      8,
    ),
    meters: list(
      object({
        id,
        subject: id,
        channel: text,
        unit: text,
        reading: nullable(number),
        low: nullable(number),
        high: nullable(number),
        readAt: nullable(number),
        samples: number,
        crossings: number,
      }),
      12,
    ),
  });
  frame.required.push('rigids', 'hinges', 'cells', 'pistons', 'meters');
  Object.assign(measurementEvent.properties, {
    threshold: number,
    value: number,
    channel: text,
    action: text,
    previous: number,
    previousFrame: number,
    spinBefore: list(vec, 2, 2),
    spinAfter: list(vec, 2, 2),
    rotationBefore: number,
    rotationAfter: number,
  });
  Object.assign(stepReading.properties, {
    ledger: optional(
      {
        mass: num(0.001, 1e6),
        weight: vec,
        applied: vec,
        peers: list(object({ id, normal: vec, tangent: vec, impacts: int(0, 1000000) }), 47),
      },
      { drag: vec, spring: vec },
    ),
    meanJoint: vec,
    meanAxleTorque: vec,
    meanPiston: vec,
    meanGuide: vec,
    angularAcceleration: vec,
  });
}
const evaluation = object({ x: number, y: number, predicted: number, residual: number });
const stats = object({
  n: number,
  mae: number,
  rmse: number,
  max: number,
  relativeCount: number,
  mape: nullable(number),
});
const estimate = object({});
for (const k of Object.keys(A.labels)) estimate.properties[k] = number;
const output = object({
  kind: text,
  source: text,
  control: text,
  workflow: list(text, 14),
  reused: number,
  reuse: optional(
    { kind: text, training: list(sample, 48), x: text, y: text, unitX: text, unitY: text },
    { id, peer: int(0, 48), temperature: number, water: number },
  ),
  holdout: list(number, 12),
  model: nullable(
    optional(
      { kind: text },
      { center: number, scale: number, a: number, b: number, c: number, points: list(xy, 48) },
    ),
  ),
  estimates: estimate,
  validation: list(evaluation, 12),
  metrics: nullable(stats),
  reference: list(evaluation, 64),
  referenceMetrics: nullable(stats),
  scores: list(object({ kind: text, mae: number, rmse: number }), 5),
  query: nullable(object({ x: number, predicted: number, outside: flag })),
  trajectory: list(object({ seconds: number, position: vec, velocity: vec }), 401),
  series: nullable(
    object({
      id,
      subject: id,
      channel: text,
      every: number,
      observed: number,
      last: number,
      future: list(object({ frame: number, x: number, predicted: number }), 24),
      checked: list(evaluation, 24),
      metrics: nullable(stats),
    }),
  ),
  rebound: nullable(
    object({
      sourceZ: number,
      z: number,
      acceleration: number,
      restitution: number,
      hitTime: number,
      baseline: number,
      revised: number,
      complete: flag,
      rows: list(
        object({
          frame: number,
          t: number,
          base: number,
          vz: number,
          z: number,
          y: number,
          actualZ: number,
          baseError: number,
          error: number,
        }),
        400,
      ),
    }),
  ),
  notes: list(text, 24),
  report: text,
});
function discover(args) {
  const { scene, trajectorySteps, reuse, meterSeries, ...options } = args;
  const w = scene ? buildScene(scene).w : D.blank();
  if (reuse) {
    const { training, ...def } = reuse;
    options.previous = { version: A.version, training, def };
  }
  try {
    let r,
      rebound = null,
      comparison = '';
    if (meterSeries) {
      if (
        options.kind !== 'table' ||
        !scene ||
        reuse ||
        trajectorySteps ||
        Object.keys(options).some((k) => !['kind', 'n', 'mode', 'workflow'].includes(k))
      )
        throw Error('仪表学习需要 table 和 scene，不能同时指定外部表格、自选留出或其他模型');
      const tape = new N.Tape(N.page('仪表学习', w));
      const { steps, id } = meterSeries;
      const meter = D.byId(w, id);
      if (meter?.k !== 'meter') throw Error('找不到指定的仪表');
      const ahead = meterSeries.ahead ?? Math.min(12, Math.floor((400 - steps) / meter.every));
      if (ahead < 1 || steps + ahead * meter.every > 400)
        throw Error('试验和后续核对合计最多 400 步');
      for (let i = 0; i < steps; i++) tape.advance();
      r = A.meterStudy(tape, id, { ...options, ahead, window: meterSeries.window });
      if (r.series.future.length) {
        const end = r.series.future.at(-1).frame;
        while (tape.now.frame < end) tape.advance();
        Object.assign(r.series, A.meterCheck(tape, r));
      }
      if (meterSeries.reboundZ !== undefined) {
        const { w, record } = R.trial(tape, r, meterSeries.reboundZ);
        if (record.last + tape.now.frame > 400) throw Error('换高度复验和原实验合计最多 400 步');
        const p = N.page('换高度复验', w);
        p.rebound = record;
        p.edits[0].action = '冻结两种预测';
        const test = new N.Tape(N.validate(p));
        for (let i = 0; i < record.last; i++) test.advance();
        const check = R.measure(test);
        if (!check.complete) throw Error('换高度复验存在缺测');
        const { sourceZ, z, parameters, time } = record;
        const { baseline, revised, complete, rows } = check;
        rebound = {
          sourceZ,
          z,
          acceleration: parameters.g,
          restitution: parameters.e,
          hitTime: time,
          baseline,
          revised,
          complete,
          rows,
        };
        comparison = '\n\n## 换高度复验\n\n' + R.note(record, check) + '\n';
      }
    } else r = A.run(w, options);
    const d = r.def;
    const trajectory = trajectorySteps
      ? A.trajectory(w, d.id, r, trajectorySteps).states.map(({ frame, bodies: [o] }) => ({
          seconds: frame * D.macro.dt,
          position: { x: o.x, y: o.y, z: o.z },
          velocity: D.vel(o),
        }))
      : [];
    return {
      kind: d.kind,
      source: d.source,
      control: d.control,
      workflow: r.workflow,
      reused: r.reused,
      reuse: {
        ...Object.fromEntries(
          ['kind', 'id', 'peer', 'temperature', 'water', 'x', 'y', 'unitX', 'unitY']
            .filter((k) => Object.hasOwn(d, k))
            .map((k) => [k, d[k]]),
        ),
        training: r.training.map(({ x, y, ax, ay }) => ({
          x,
          y,
          ...(ax !== undefined ? { ax, ay } : {}),
        })),
      },
      holdout: r.hold,
      model: r.fit?.model ?? null,
      estimates: r.parameters,
      validation: r.validation.map(compact),
      metrics: r.metrics ?? null,
      reference: r.reference.map(compact),
      referenceMetrics: r.referenceMetrics ?? null,
      series: r.series
        ? {
            id: r.series.id,
            subject: r.series.subject,
            channel: r.series.channel,
            every: r.series.every,
            observed: r.series.observed,
            last: r.series.last,
            future: r.series.future,
            checked: r.series.checked,
            metrics: r.series.metrics ?? null,
          }
        : null,
      scores: r.fit?.scores || [],
      query: r.query ?? null,
      trajectory,
      rebound,
      notes: r.notes,
      report: A.report(r) + comparison,
    };
  } catch (error) {
    throw new RangeError(error.message);
  }
}
function compact({ x, y, predicted, residual }) {
  return { x, y, predicted, residual };
}
module.exports = { setup, buildScene, basic, extra, extendOutput, output, discover };
