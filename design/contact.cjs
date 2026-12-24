'use strict';
// Local-only, stateless adapters. Model fitting and motion use the same modules
// as the interactive workbench. No executable expressions or remote requests.
const { object, list, pick } = require('./domain.js');
const machines = require('./machines.cjs');
const D = require('../src/live-dynamics.js');
const N = require('../src/live-notebook.js');
const T = require('../src/live-impact.js');
const A = require('../src/live-discovery.js');
const R = require('../src/live-profiles.js');
const num = (minimum, maximum) => ({ type: 'number', minimum, maximum });
const int = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const number = { type: 'number' },
  text = { type: 'string' },
  bool = { type: 'boolean' };
const string = { type: 'string', minLength: 1, maxLength: 180 };
const optional = (required, extra) => {
  const schema = object(required);
  Object.assign(schema.properties, extra);
  return schema;
};
const nullable = (s) => ({ oneOf: [s, { type: 'null' }] });
const xyz = object({ x: number, y: number, z: number });
const speed = { u: num(0.1, 20), t: num(0, 60), s: num(-20, 20), angle: num(-360, 360) };
const after = { n: number, v: number, w: number };
const modes = pick('bounce', 'pass', 'stick');
const prop = pick(...Object.keys(R.names));
const reference = object({
  source: string,
  data: list({ oneOf: [list(number, 2, 2), list(number, 6, 6)] }, 64, 1),
});
function input(scene, learn) {
  const s = scene.properties;
  const { data, x, y, unitX, unitY, mode, holdout, query, source } = learn.properties;
  const material = optional(
    { field: prop, data, x, y, unitX, unitY, query, source },
    { mode, holdout },
  );
  return optional(
    { ball: s.balls.items, plane: s.planes.items },
    {
      budget: int(3, 12),
      advance: int(0, 80),
      environment: s.environment,
      material,
      reference,
      run: pick('learn', 'live', 'trial'),
      condition: modes,
      trial: object(speed),
    },
  );
}
const check = object({
  ...speed,
  ...after,
  predicted: object(after),
  velocityError: number,
  spinError: number,
  freeError: number,
});
const row = object({
  frame: number,
  seconds: number,
  incoming: number,
  expected: number,
  velocity: number,
  free: number,
  rim: number,
  position: number,
  predicted: xyz,
  actual: xyz,
  prediction: xyz,
  measured: xyz,
});
const output = optional(
  {
    version: text,
    source: object({
      subject: number,
      plane: number,
      frame: number,
      rx: number,
      ry: number,
      a: number,
      budget: number,
    }),
    training: list(object({ ...speed, ...after, reason: text }), 12, 3),
    fit: optional(
      { mode: modes, complete: bool },
      {
        e: number,
        mu: nullable(number),
        beta: nullable(number),
        gain: nullable(number),
        frictionless: bool,
        need: pick('faster', 'slower'),
        muMin: number,
        betaMin: number,
      },
    ),
    tests: list(check, 4),
    report: text,
  },
  {
    velocity: number,
    rim: number,
    free: number,
    material: object({
      field: prop,
      value: number,
      unit: text,
      massKg: number,
      source: text,
      holdoutMae: nullable(number),
    }),
    reference: object({
      ...reference.properties,
      normal: number,
      tangent: nullable(number),
      rim: nullable(number),
      rows: list(
        optional(
          { u: number, observed: number, expected: number, delta: number },
          { vtDelta: number, rimDelta: number },
        ),
        64,
        1,
      ),
    }),
    run: object({
      condition: pick('live', 'trial', 'pass', 'bounce', 'stick'),
      first: number,
      target: number,
      wall: number,
      radius: number,
      normal: xyz,
      start: xyz,
      velocity: xyz,
      omega: xyz,
      acc: xyz,
      origin: xyz,
      time: number,
      last: number,
    }),
    measured: object({
      rows: list(row, 110),
      count: number,
      missed: number,
      complete: bool,
      edited: bool,
      condition: bool,
      mean: nullable(number),
      free: nullable(number),
      position: nullable(number),
      rim: nullable(number),
      peak: nullable(number),
    }),
  },
);
function compute({
  ball,
  plane,
  environment,
  budget,
  advance = 0,
  run = 'learn',
  trial,
  condition,
  reference,
  material,
}) {
  if ((run === 'trial') !== !!trial) throw Error('只有 trial 模式需要填写入射条件');
  if (run === 'learn' && condition) throw Error('只学习时不能设置核对阶段的表面作用');
  const { w } = machines.buildScene({ balls: [ball], planes: [plane], environment });
  let data;
  if (material) {
    const { field, query, ...cfg } = material;
    const result = A.run(w, { ...cfg, kind: 'table' });
    const value = R.learn(result, field, query);
    const snapshot = { ...R.extract(w.bodies[0]), [field]: value.value, learn: value.evidence };
    R.apply(w, [1], snapshot);
    data = {
      field,
      value: value.value,
      unit: R.units[field],
      massKg: w.bodies[0].massKg,
      source: value.evidence.source,
      holdoutMae: value.hold?.mae ?? null,
    };
  }
  let tape = new N.Tape(N.page('接触试验', w));
  for (let i = 0; i < advance; i++) tape.advance();
  const state = tape.now,
    [a, b] = state.bodies;
  let r = T.explore(state, a, b, budget);
  if (r.fit.complete) {
    if (reference) r = T.restore({ ...r, reference });
    if (run === 'trial') {
      const fresh = T.trial(state, a, b, r, trial, condition);
      tape = new N.Tape(N.page('换入射条件', fresh.w));
      r = fresh.record;
    } else if (run === 'live') {
      r = T.freeze(state, a, b, r);
      if (condition) {
        tape.page.impact = r;
        tape = new N.Tape(N.contactFork(tape, '同初态对照', condition));
        r = tape.page.impact;
      }
    }
  }
  tape.page.impact = r;
  if (r.run) while (tape.now.frame < r.run.last) tape.advance();
  return {
    ...r,
    ...(data ? { material: data } : {}),
    ...(r.run ? { measured: T.measure(tape) } : {}),
    report: T.markdown(tape),
  };
}
function run(args) {
  try {
    return compute(args);
  } catch (error) {
    throw new RangeError(error.message);
  }
}
module.exports = { input, output, run };
