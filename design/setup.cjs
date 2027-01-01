'use strict';
// Stateless adapter for the local process. The strings presetJson and
// alternativeJson are the same files the browser imports in 我的预设.
const B = require('../src/live-builder.js');
const Q = require('../src/live-questions.js');
const Planner = require('../src/live-planner.js');
const { object, list, pick } = require('./domain.js');
const number = { type: 'number' },
  text = { type: 'string' };
const maybe = { oneOf: [number, { type: 'null' }] };
const setting = { oneOf: [number, text] };
const input = object({
  question: { type: 'string', minLength: 1, maxLength: 400, pattern: '\\S' },
  kit: pick(...Object.keys(B.kinds)),
  presetJson: { type: 'string', minLength: 1, maxLength: 48000 },
  action: pick('draft', 'trial', 'compare', 'optimize', 'maximize', 'minimize'),
  changes: list(object({ key: text, value: setting }), 48),
  metric: text,
  axis: text,
  goal: number,
  other: number,
});
input.required = [];
const reading = object({
  parameter: maybe,
  value: maybe,
  reason: text,
  steps: number,
  dt: number,
  trace: text,
  unit: text,
  samples: list(maybe, 601),
  events: list(object({ frame: number, text }), 40),
});
const output = object({
  kit: text,
  name: text,
  presetJson: text,
  alternativeJson: text,
  notes: list(text, 512),
  inventory: list(object({ title: text, count: number }), 64),
  settings: list(object({ key: text, name: text, value: setting, unit: text }), 48),
  metrics: list(object({ key: text, name: text, unit: text }), 64),
  metric: text,
  unit: text,
  axis: text,
  measurements: list(reading, 2),
  trials: list(object({ parameter: number, value: maybe, reason: text }), 24),
});
function run(args) {
  try {
    if (['question', 'kit', 'presetJson'].filter((key) => Object.hasOwn(args, key)).length !== 1)
      throw Error('请只提供 question、kit、presetJson 之一');
    const parsed = args.question
      ? Planner.inventor.active(args.question)
        ? Planner.plan(args.question)
        : Q.parse(args.question)
      : null;
    if (parsed && !parsed.plan) throw Error(parsed.notes.join(' '));
    let p = parsed
      ? parsed.plan
      : args.kit
        ? B.initial(args.kit)
        : B.validate(JSON.parse(args.presetJson));
    const k = B.kinds[p.kit],
      action = args.action || 'draft';
    if (p.research && !['draft', 'trial'].includes(action))
      throw Error('联合优化预设请使用 world_optimize');
    const edits = new Set();
    for (const change of args.changes || []) {
      if (!Object.hasOwn(k.schema, change.key) || edits.has(change.key))
        throw Error('设置不适用或重复');
      p.values[change.key] = change.value;
      edits.add(change.key);
    }
    if (args.metric !== undefined) {
      if (!Object.hasOwn(B.readouts(p), args.metric)) throw Error('当前实验不提供该观测量');
      p = B.choice(p, args.metric);
    }
    if (args.axis !== undefined) {
      if (!B.axes(p).includes(args.axis)) throw Error('此参数不能作为对照变量');
      p.axis = args.axis;
      p.other = p.values[args.axis];
    }
    if (Object.hasOwn(args, 'goal')) {
      p.goal = args.goal;
      p.mode = 'target';
    }
    if (Object.hasOwn(args, 'other')) {
      p.other = args.other;
      p.mode = 'compare';
    }
    if (
      (args.goal !== undefined && args.other !== undefined) ||
      (action === 'optimize' && args.other !== undefined) ||
      (action === 'compare' && args.goal !== undefined)
    )
      throw Error('请选择目标值或对照值');
    if (action === 'optimize') p.mode = 'target';
    if (action === 'maximize' || action === 'minimize') {
      if (args.goal !== undefined || args.other !== undefined)
        throw Error('取极值时不接受 goal 或 other');
      p.mode = action === 'maximize' ? 'max' : 'min';
    }
    if (action === 'compare') p.mode = 'compare';
    const page = B.build(p);
    const m = B.selected(p);
    const result = {
      kit: p.kit,
      name: p.name,
      presetJson: JSON.stringify(p),
      alternativeJson: '',
      notes: [
        ...(parsed?.notes || []),
        ...(p.bench ? B.bench.audit(p, page.edits[0].state).warnings : []),
      ],
      inventory: B.inventory(page.edits[0].state),
      settings: Object.entries(k.schema).map(([key, f]) => ({
        key,
        name: f.name,
        value: p.values[key],
        unit: f.unit,
      })),
      metrics: Object.entries(B.readouts(p)).map(([key, f]) => ({
        key,
        name: f.name,
        unit: f.unit,
      })),
      metric: p.metric || '',
      unit: m?.unit || '',
      axis: p.axis || '',
      measurements: [],
      trials: [],
    };
    if (action === 'draft') return result;
    if (parsed?.review) throw Error('部分问题尚未识别，请先生成草稿再确认预设');
    const measure = (r) => ({
      parameter: r.axisValue,
      value: r.value,
      reason: r.reason,
      steps: r.steps,
      dt: r.dt,
      trace: r.trace[0],
      unit: r.trace[1],
      samples: r.samples,
      events: r.events,
    });
    if (action === 'trial') result.measurements.push(measure(B.complete(B.trial(p))));
    else {
      const s = B.complete(B.explore(p));
      result.trials = s.rows;
      result.measurements.push(measure(s.base));
      if (s.alternative) {
        result.measurements.push(measure(s.alternative));
        result.alternativeJson = JSON.stringify(s.next);
      }
    }
    return result;
  } catch (e) {
    throw new RangeError(e instanceof SyntaxError ? '预设 JSON 格式无效' : e.message);
  }
}
module.exports = { run, input, output };
