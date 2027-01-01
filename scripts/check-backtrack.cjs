'use strict';
// Independent runs start from plain questions. No result file or validation
// goal is ever supplied to the optimizer as a historical observation.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const A = require('../src/live-protocol');
const B = require('../src/live-builder');
const P = require('../src/live-protocol-plan');
const N = require('../src/live-notebook');
const IO = require('../src/live-protocol-io');
const E = A.experience;
const write = process.argv.includes('--write');
const cases = [
  'launch',
  'deflect',
  'push',
  'feed',
  'heater',
  'co',
  'thrust',
  'electric',
  'co-energy',
  'joint',
  'different',
  'protected',
  'infer',
  'second',
  'twice',
  'gate',
  'probe',
  'break',
  'velocity',
  'hold',
  'coast',
  'drift',
  'unload',
];
assert.equal(A.recovery.length, cases.length);
const dir = path.resolve(__dirname, '..', 'examples');
const file = (id) => path.join(dir, 'World-Lab-v0.36-' + id + '.json');
const q = (i) => A.recovery[i][1];
const plain = (x) => JSON.parse(JSON.stringify(x));
function compare(x, y, label) {
  if (typeof x === 'number') {
    assert.ok(
      Number.isFinite(y) && Math.abs(x - y) < 1e-7 * Math.max(1, Math.abs(x)),
      label + ' ' + x + ' ≠ ' + y,
    );
  } else if (x && typeof x === 'object') {
    assert.ok(y && typeof y === 'object' && Array.isArray(x) === Array.isArray(y), label);
    assert.deepEqual(Object.keys(x).sort(), Object.keys(y).sort(), label);
    for (const k of Object.keys(x)) compare(x[k], y[k], label + '.' + k);
  } else assert.equal(x, y, label);
}
function save(id, obj) {
  if (write) fs.writeFileSync(file(id), JSON.stringify(obj, null, 2) + '\n');
  else compare(plain(obj), JSON.parse(fs.readFileSync(file(id), 'utf8')), id);
}
function execute(input, library) {
  const r = B.complete(A.run(input.question, input.policy, null, library));
  assert.ok(r.frames <= 120000);
  assert.ok(r.backtracks.reduce((n, b) => n + b.rows.length, 0) <= r.policy.branchBudget);
  assert.equal(r.resolved, r.checks.length);
  for (const b of r.backtracks) {
    for (const row of b.rows) {
      assert.ok(row.trail.slice(0, -1).every((s) => s.passed));
      if (row.feasible) assert.equal(row.trail.at(-1).stage, b.failed);
      row.params.forEach((v, i) => assert.ok(v >= b.axes[i].min && v <= b.axes[i].max));
    }
    if (b.verified) {
      assert.ok(b.edits.length && b.rows[b.winner - 1].feasible);
      assert.ok(b.controls.every((c) => c.trail.length > 0));
    }
  }
  assert.deepEqual(IO.read(JSON.stringify(IO.packet(r))), input);
  if (!r.verified) {
    assert.throws(() => IO.scene(r));
    return r;
  }
  const scene = plain(IO.scene(r));
  assert.equal(scene.page.edits.length, 1);
  const t = new N.Tape(N.restore(scene));
  assert.equal(t.now.frame, 0);
  for (const s of r.stages) {
    assert.equal(t.now.frame, s.from);
    const sample = s.selected;
    for (const ch of Object.values(sample.readings))
      assert.equal(ch.samples.length, sample.steps + 1);
    if (sample.stability) assert.ok(sample.stability.pass);
    if (sample.audit.load) assert.ok(sample.audit.load.maxError < 1e-7);
    for (const c of sample.audit.analytic) assert.ok(c.error < 1e-5);
    for (let j = 0; j < sample.steps; j++) t.advance();
    assert.deepEqual(P.snapshot(t.now), s.terminal);
  }
  return r;
}
const variants = [
  ...cases.map((id, i) => [id, q(i), {}, i !== 11]),
  ['disabled', q(0), { backtrack: false }, false],
  ['strict-feed', q(3).replace('允许补料', '禁止补料'), {}, false],
  ['no-thruster', q(2), { hardware: false }, false],
  ['budget', q(14), { branchBudget: 6 }, false],
  ['low-power', q(4).replace('2500', '250'), { branchBudget: 6 }, false],
  ['blocked-probe', q(16).replace('1.2,0,1.25', '1.2,0,0'), { branchBudget: 4 }, false],
  ['unreachable', q(2).replace('5.75米', '12米'), { branchBudget: 7 }, false],
  [
    'fixed-load',
    '先从空白搭建 CO，观察7 fs，要求成键数至少1。然后安装拉伸器，拉伸器静长3.6 Å，调节拉伸器刚度3到24 eV/Å²，观察6fs，记录末间距、拉伸器做功、峰值拉力、拉伸势能、相对机械能。最后拆下拉伸器，只观察12fs，要求首次断键时刻 3 fs。',
    {},
    true,
  ],
];
const examples = variants.map(([id, question, policy, expected]) => {
  const input = IO.input(question, policy);
  save(id, input);
  const r = execute(input, E.empty());
  assert.equal(r.verified, expected, id);
  return {
    id,
    verified: r.verified,
    stages: r.stages.length,
    resolved: r.resolved,
    trialSteps: r.frames,
    acceptedSteps: r.checks.at(-1)?.frame ?? 0,
    readings: IO.rows(r.stages.at(-1)).map(({ key, unit, initial, final }) => ({
      key,
      unit,
      initial,
      final,
    })),
    added: r.learning.added,
    backtracks: r.backtracks.map((b) => ({
      failed: b.failed,
      from: b.from,
      attempts: b.rows.length,
      verified: b.verified,
      adjustments: b.edits,
      winner: b.winner,
      rechecked: b.controls.map((c) => ({
        stage: c.stage,
        failedAt: c.failedAt,
        passed: c.passed,
      })),
      ...(b.conflict && { conflict: b.conflict }),
    })),
  };
});
const tests = [
  [0, '4.2 Å', ' Å', [2.1, 3.5, 5.25, 6]],
  [1, '0.25 Å', ' Å', [-0.26, 0.1, 0.2, 0.32]],
  [2, '5.75米', '米', [2.1, 4.1, 6.3, 7.5]],
  [4, '306 K', ' K', [301, 303, 304, 309]],
  [5, '6fs。', 'fs。', [5.5, 5.8, 6.4, 7]],
];
const holdout = [];
for (const [i, from, unit, targets] of tests) {
  const first = E.empty();
  const source = execute(IO.input(q(i), {}), first);
  assert.ok(source.verified);
  const snapshot = E.encode(first);
  for (const target of targets) {
    const text = q(i).replace(from, target + unit);
    assert.notEqual(text, q(i));
    const input = IO.input(text, {});
    const cold = execute(input, null);
    const warm = execute(input, E.read(snapshot));
    const comparison = IO.comparison(cold, warm);
    assert.equal(comparison.sameQuestion, true);
    assert.equal(warm.learning.before, E.count(first));
    const p = warm.learning.proposals[0],
      key = warm.stages.at(-1).metric;
    holdout.push({
      family: cases[i],
      target,
      unit: IO.rows(warm.stages.at(-1))[0].unit,
      trained: E.count(first),
      key,
      cold: comparison.cold,
      warm: comparison.warm,
      comparable: comparison.comparable,
      assisted: comparison.assisted,
      prediction: p?.forecast?.[key] ?? null,
      firstMeasured: p?.measured?.[key] ?? null,
      final: IO.rows(warm.stages.at(-1))[0].final,
    });
  }
}
const paired = holdout.filter((h) => h.comparable);
const total = (arm, key) => paired.reduce((sum, r) => sum + r[arm][key], 0);
const summary = {
  cases: examples.length,
  verified: examples.filter((e) => e.verified).length,
  expectedBlocked: examples.filter((e) => !e.verified).length,
  adopted: examples.reduce((sum, e) => sum + e.backtracks.filter((b) => b.verified).length, 0),
  newTargets: holdout.length,
  comparable: paired.length,
  assisted: paired.filter((e) => e.assisted).length,
  fewer: paired.filter((h) => h.warm.trials < h.cold.trials).length,
  equal: paired.filter((h) => h.warm.trials === h.cold.trials).length,
  more: paired.filter((h) => h.warm.trials > h.cold.trials).length,
  coldTrials: total('cold', 'trials'),
  warmTrials: total('warm', 'trials'),
  coldSteps: total('cold', 'frames'),
  warmSteps: total('warm', 'frames'),
};
assert.equal(examples.length, 31);
assert.ok(summary.comparable >= 16 && summary.fewer >= 10);
save('checks', { format: 'world-lab/backtrack-checks-1', summary, examples, holdout });
console.log(JSON.stringify(summary));
