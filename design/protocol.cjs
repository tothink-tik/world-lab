'use strict';
const B = require('../src/live-builder');
const A = require('../src/live-protocol');
const IO = require('../src/live-protocol-io');
const { object, list, pick } = require('./domain');
const num = { type: 'number' },
  text = { type: 'string' },
  flag = { type: 'boolean' };
const value = { oneOf: [num, { type: 'null' }] };
const input = {
  ...object({
    question: { type: 'string', minLength: 1, maxLength: 3600, pattern: '\\S' },
    action: pick('draft', 'run'),
    repair: flag,
    align: flag,
    hardware: flag,
    repairLimit: { type: 'integer', minimum: 0, maximum: 5 },
  }),
  required: ['question'],
};
const output = object({
  status: pick('draft', 'passed', 'blocked'),
  strategy: text,
  verified: flag,
  resolved: num,
  frames: num,
  stages: list(
    object({
      index: num,
      title: text,
      task: text,
      why: text,
      status: text,
      verified: flag,
      from: num,
      to: num,
      reason: text,
      notes: list(text, 256),
      readings: list(
        object({
          key: text,
          name: text,
          unit: text,
          target: text,
          initial: value,
          final: value,
          pass: flag,
          reason: text,
        }),
        6,
      ),
      rounds: list(
        object({
          kind: text,
          cause: text,
          evidence: list(text, 32),
          edits: list(text, 32),
          reason: text,
        }),
        16,
      ),
      attempts: num,
      winner: value,
      controls: list(text, 12),
      stability: list(text, 5),
    }),
    6,
    1,
  ),
  report: text,
  inputJson: text,
  sceneJson: text,
});
function run({ question, action = 'draft', ...policy }) {
  try {
    const solved = action === 'run';
    const result = solved ? B.complete(A.run(question, policy)) : A.plan(question, policy);
    return {
      status: result.status || 'draft',
      strategy: result.strategy,
      verified: !!result.verified,
      resolved: result.resolved || 0,
      frames: result.frames || 0,
      stages: result.stages.map((s) => ({
        index: s.index,
        title: s.title,
        task: s.text,
        why: s.why,
        status: s.status || 'pending',
        verified: !!s.verified,
        from: s.from ?? 0,
        to: s.terminal?.frame ?? s.from ?? 0,
        reason: s.reason || '',
        notes: s.notes || [],
        readings: IO.rows(s),
        rounds: (s.rounds || []).map((e) => ({
          kind: e.status,
          cause: e.cause,
          evidence: e.evidence,
          edits: e.edits,
          reason: e.reason || '',
        })),
        attempts: IO.trials(s),
        winner: s.search?.feasible ? s.search.winner : null,
        controls: IO.withdrawals(s),
        stability: IO.stability(s),
      })),
      report: solved ? IO.report(result) : '',
      inputJson: JSON.stringify(IO.input(question, policy)),
      sceneJson: result.verified ? JSON.stringify(IO.scene(result)) : '',
    };
  } catch (e) {
    throw new RangeError(e.message);
  }
}
module.exports = { input, output, run };
