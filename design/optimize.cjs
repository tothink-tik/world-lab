'use strict';
// A bounded, stateless local adapter. No model URL, network access, imported script or browser state.
const B = require('../src/live-builder.js');
const S = require('../src/live-search.js');
const P = require('../src/live-planner.js');
const { object, list, pick } = require('./domain.js');
const str = (maxLength) => ({ type: 'string', minLength: 1, maxLength, pattern: '\\S' });
const number = { type: 'number' },
  text = { type: 'string' },
  flag = { type: 'boolean' };
const setting = { oneOf: [text, number] };
const optional = (schema) => ({ ...schema, required: [] });
const maybe = { oneOf: [number, { type: 'null' }] };
const variable = object({ key: str(64), min: number, max: number });
const goal = object({
  key: str(64),
  op: pick(...Object.keys(S.ops)),
  value: number,
  tolerance: number,
  weight: number,
});
const input = optional(
  object({
    question: { type: 'string', minLength: 1, maxLength: 1200, pattern: '\\S' },
    kit: pick(...Object.keys(B.kinds)),
    presetJson: str(48000),
    changes: list(object({ key: str(64), value: setting }), 48),
    variables: list(variable, 5, 1),
    goals: list({ ...goal, required: ['key', 'op'] }, 5, 1),
    budget: { type: 'integer', minimum: 8, maximum: 96 },
    action: pick('draft', 'optimize'),
  }),
);
const vector = list(maybe, 5);
const trial = object({
  index: number,
  phase: text,
  params: list(number, 5),
  forecast: vector,
  measured: vector,
  training: number,
  loss: maybe,
  feasible: flag,
  complete: flag,
  reason: text,
  leader: maybe,
});
const output = object({
  kit: text,
  source: text,
  review: flag,
  notes: list(text, 512),
  presetJson: text,
  alternativeJson: text,
  inventory: list(object({ title: text, count: number }), 64),
  conditions: list(object({ key: text, name: text, unit: text, value: setting }), 64),
  variables: list(variable, 5),
  goals: list(goal, 5),
  budget: number,
  observables: list(object({ key: text, name: text, unit: text }), 5),
  trials: list(trial, 96),
  winner: maybe,
  verified: flag,
  feasible: flag,
  checks: list(object({ key: text, value: maybe, delta: maybe, pass: flag, reason: text }), 5),
  effects: list(
    object({
      key: text,
      base: number,
      probes: number,
      impacts: list(
        object({
          key: text,
          step: number,
          input: number,
          before: number,
          after: number,
          delta: number,
        }),
        480,
      ),
    }),
    5,
  ),
});
function run(args) {
  try {
    if (['kit', 'question', 'presetJson'].filter((k) => Object.hasOwn(args, k)).length !== 1)
      throw Error('请只选 question、kit 或 presetJson 中的一项');
    const parsed = args.question ? P.plan(args.question) : null;
    if (parsed && !parsed.plan) throw Error(parsed.notes.join(' '));
    let p = parsed
      ? parsed.plan
      : args.kit
        ? B.initial(args.kit)
        : B.validate(JSON.parse(args.presetJson));
    const k = B.kinds[p.kit],
      seen = new Set();
    for (const { key, value } of args.changes || []) {
      if (!Object.hasOwn(k.schema, key) || seen.has(key)) throw Error('初值重复或不适用');
      p.values[key] = value;
      seen.add(key);
    }
    if (!B.selected(p)) throw Error('该装置没有可用观测量');
    const spec = p.research || S.defaults(p);
    if (args.goals)
      spec.goals = args.goals.map((g) => {
        if (!Object.hasOwn(B.readouts(p), g.key) || (!S.isExtreme(g) && !Object.hasOwn(g, 'value')))
          throw Error('请指定有效的观测量和目标值');
        return { ...S.goal(p, g.key, g.op, 0), ...g };
      });
    if (args.variables) spec.variables = args.variables;
    if (args.budget !== undefined) spec.budget = args.budget;
    const goalsProvided = !!(args.goals || p.research);
    if (goalsProvided) p = S.attach(p, spec);
    const page = B.build(p);
    const keys = [...new Set(spec.goals.map((g) => g.key))];
    const result = {
      kit: p.kit,
      source: parsed?.route.source || '结构化条件',
      review: !!parsed?.review || !goalsProvided,
      notes: [
        ...(parsed?.notes || []),
        ...(parsed?.assumptions || []),
        ...(p.bench ? B.bench.audit(p, page.edits[0].state).warnings : []),
        ...(!goalsProvided ? ['请指定研究目标。'] : []),
      ],
      presetJson: JSON.stringify(p),
      alternativeJson: '',
      inventory: B.inventory(page.edits[0].state),
      conditions: Object.entries(k.schema).map(([key, f]) => ({
        key,
        name: f.name,
        value: p.values[key],
        unit: f.unit,
      })),
      variables: goalsProvided ? spec.variables : [],
      goals: goalsProvided ? spec.goals : [],
      budget: spec.budget,
      observables: keys.map((key) => ({
        key,
        name: B.readouts(p)[key].name,
        unit: B.readouts(p)[key].unit,
      })),
      trials: [],
      winner: null,
      feasible: false,
      verified: false,
      checks: [],
      effects: [],
    };
    if (args.action !== 'optimize') return result;
    if (result.review) throw Error('仍有条件或目标需核对，请先读取 draft，再提供确认后的预设');
    const out = B.complete(S.optimize(p));
    const audit = (out.alternative || out.base).audit;
    if (audit)
      result.notes.push(
        ...audit.checks,
        '运行核对 ' + audit.checkedFrames + ' 步' + (audit.failure ? '，' + audit.failure : ''),
        ...audit.analytic.map(
          (r) => r.method + ' 解析值 ' + r.expected + '，模拟值 ' + r.actual + '，误差 ' + r.error,
        ),
      );
    for (const item of out.rows) {
      const { audit, ...record } = item;
      const vector = (o) => keys.map((key) => o?.[key] ?? null);
      result.trials.push({
        ...record,
        forecast: vector(item.forecast),
        measured: vector(item.measured),
      });
    }
    for (const key of ['winner', 'feasible', 'verified', 'checks', 'effects'])
      result[key] = out[key];
    if (out.next) result.alternativeJson = JSON.stringify(out.next);
    return result;
  } catch (e) {
    throw new RangeError(e instanceof SyntaxError ? '预设 JSON 无效' : e.message);
  }
}
module.exports = { input, output, run };
