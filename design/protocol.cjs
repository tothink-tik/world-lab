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
    sourceQuestion: { type: 'string', minLength: 1, maxLength: 3600, pattern: '\\S' },
    transfer: flag,
    repair: flag,
    align: flag,
    hardware: flag,
    repairLimit: { type: 'integer', minimum: 0, maximum: 5 },
    backtrack: flag,
    branchBudget: { type: 'integer', minimum: 1, maximum: 48 },
    learn: flag,
    historyJson: { type: 'string', maxLength: 40000 },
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
        24,
      ),
      attempts: num,
      winner: value,
      controls: list(text, 12),
      stability: list(text, 5),
    }),
    6,
    1,
  ),
  backtracks: list(
    object({
      failed: num,
      from: num,
      verified: flag,
      attempts: num,
      winner: value,
      reason: text,
      edits: list(text, 16),
      evidence: list(text, 64),
    }),
    5,
  ),
  learning: object({
    enabled: flag,
    before: num,
    after: num,
    added: num,
    matched: num,
    proposals: list(text, 64),
    returned: num,
  }),
  historyJson: text,
  redesign: text,
  connectivity: text,
  transferTrials: list(
    object({
      stage: num,
      attempt: num,
      scope: text,
      method: text,
      destination: text,
      key: text,
      unit: text,
      sourceIds: list(text, 8),
      sources: list(text, 8),
      samples: num,
      prediction: num,
      observation: value,
      inputs: text,
      target: value,
      tolerance: num,
      forceModel: text,
      localRefit: text,
      linear: value,
      fixed: flag,
      residual: value,
      firstStep: value,
      mae: value,
      matched: flag,
      verified: flag,
      diagnosis: text,
      revision: text,
      after: value,
      predictedTrace: list(num, 601),
      observedTrace: list(value, 601),
      finalTrace: list(value, 601),
      finalValue: value,
    }),
    64,
  ),
  comparison: object({
    isolated: flag,
    sourceSteps: num,
    sourceSamples: num,
    coldTrials: value,
    warmTrials: value,
    comparable: flag,
  }),
  report: text,
  inputJson: text,
  sceneJson: text,
});
function run({ question, action = 'draft', historyJson = '', sourceQuestion, ...policy }) {
  try {
    const solved = action === 'run';
    if (typeof historyJson !== 'string' || historyJson.length > 40000)
      throw Error('历史样本输入超限');
    const E = A.experience,
      book = historyJson ? E.read(historyJson) : E.empty();
    if (sourceQuestion !== undefined && historyJson)
      throw Error('对照只从来源问题学习，请单独传入 sourceQuestion 或 historyJson');
    const conditions = IO.input(question, policy, sourceQuestion);
    const result = solved
      ? B.complete(
          sourceQuestion !== undefined
            ? A.paired(sourceQuestion, question, policy, null, book)
            : A.run(question, policy, null, book),
        )
      : A.plan(question, policy);
    const data = E.encode(book, 40000);
    const m = result.learning;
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
      backtracks: (result.backtracks || []).map((b) => ({
        failed: b.failed,
        from: b.from,
        verified: b.verified,
        attempts: b.rows.length,
        winner: b.winner,
        reason: b.reason,
        edits: b.edits,
        evidence: IO.rewindLines(b),
      })),
      learning: {
        enabled: m?.enabled ?? false,
        before: m?.before ?? 0,
        after: m?.after ?? 0,
        added: m?.added ?? 0,
        matched: m?.matched ?? 0,
        proposals: (m?.proposals || []).map(IO.describeTransfer),
        returned: E.count(E.read(data)),
      },
      historyJson: data,
      redesign: IO.redesign(result),
      connectivity: IO.connectivity(result),
      transferTrials: IO.transfers(result).map((v) => ({
        stage: v.stage,
        attempt: v.attempt,
        scope: v.scope,
        method: v.method,
        destination: v.destination,
        key: v.key,
        unit: v.unit,
        sourceIds: v.sources.map((s) => s.id),
        sources: v.sources.map((s) => s.source),
        samples: IO.sourceCount(v),
        inputs: IO.inputs(v),
        target: v.target,
        tolerance: v.tolerance,
        forceModel: IO.fitLine(v),
        localRefit: IO.adjustedLine(v),
        linear: v.law?.linear ?? null,
        fixed: !!v.fixed,
        prediction: v.forecast,
        observation: v.observed,
        residual: v.error,
        firstStep: v.first?.step ?? null,
        mae: v.mean,
        matched: !v.mismatch,
        verified: v.verified,
        diagnosis: v.reason,
        revision: v.correction?.text || '',
        after: v.correction?.observed ?? null,
        predictedTrace: v.trace || [],
        observedTrace: v.actual || [],
        finalTrace: v.finalTrace || [],
        finalValue: v.final ?? null,
      })),
      comparison: {
        isolated: !!result.training,
        sourceSteps: result.training?.source.frames || 0,
        sourceSamples: result.training?.samples || 0,
        coldTrials: result.comparison?.cold.trials ?? null,
        warmTrials: result.comparison?.warm.trials ?? null,
        comparable: !!result.comparison?.comparable,
      },
      report: solved ? IO.report(result) : '',
      inputJson: JSON.stringify(conditions),
      sceneJson: result.verified ? JSON.stringify(IO.scene(result)) : '',
    };
  } catch (e) {
    throw new RangeError(e.message);
  }
}
module.exports = { input, output, run };
