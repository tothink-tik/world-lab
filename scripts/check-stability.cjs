'use strict';
// Fixed geometry stress test. One full scene per target; the ensuing refits
// change electrical labels alone. No saved estimates are used as inputs.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const Audit = require('../src/live-electronic-audit.js');
const file = path.resolve(__dirname, '../examples/World-Lab-v0.28-stability.csv');
const profile = { pool: 'extended', kind: 'fundamental', vary: 'joint' };
const all = [];
const run = (g) => {
  let t;
  do t = g.next();
  while (!t.done);
  return t.value;
};
const mean = (rows, k) => rows.reduce((s, r) => s + Math.abs(r[k]), 0) / rows.length;
function summarize(name, rows) {
  const before = mean(rows, 'priorError'),
    after = mean(rows, 'error');
  const better = rows.filter((r) => Math.abs(r.error) + 1e-8 < Math.abs(r.priorError)).length;
  const worse = rows.filter((r) => Math.abs(r.error) > Math.abs(r.priorError) + 1e-8).length;
  console.log(
    name,
    rows.length,
    'MAE',
    before.toFixed(6),
    '→',
    after.toFixed(6),
    '改善/持平/退步',
    better,
    rows.length - better - worse,
    worse,
  );
  return { before, after, better, worse };
}
for (const job of Audit.plan('stability', profile)) {
  const { formula } = job;
  const trial = run(Audit.trial('stability', formula, profile));
  const blind = Audit.stability(trial);
  assert.equal(blind.length, 64);
  assert.equal(new Set(blind.map((r) => r.donors.join(','))).size, 64);
  assert.ok(
    blind.every((r) =>
      [
        r.error,
        r.priorError,
        r.reference,
        r.source,
        r.rawError,
        r.previousError,
        r.ridgeError,
      ].every((v) => v === null),
    ),
  );
  assert.ok(!Audit.csv(blind).includes('cccbdb'));
  const visible = Audit.stability(trial, true);
  const control = Audit.score(trial, true);
  assert.equal(visible[0].estimate, control.estimate);
  assert.deepEqual(Audit.stability(trial, false), blind);
  for (const [i, r] of visible.entries()) {
    assert.equal(r.estimate, blind[i].estimate);
    assert.equal(r.previous, r.baseline);
    assert.equal(r.previousError, r.priorError);
    assert.equal(r.guardMode, blind[i].guardMode);
    assert.ok(r.guardMode && Number.isInteger(r.guardFolds));
    assert.ok(r.reference > 0 && r.estimate > 0 && r.baseline > 0);
    assert.ok(r.donors.length >= 4 && r.removed.length + r.donors.length === 7);
    assert.ok(!r.donors.includes(formula));
    assert.ok(r.removed.every((x) => !r.donors.includes(x) && x !== formula));
    assert.equal(r.design, 'fixed_geometry');
    if (r.removed.length <= 2) {
      assert.ok(
        r.estimate >= control.sensitivityLow - 1e-12 &&
          r.estimate <= control.sensitivityHigh + 1e-12,
      );
    }
  }
  const subtree = visible.filter((r) => r.removed.length <= 2);
  assert.equal(subtree.length, 29);
  assert.equal(Math.min(...subtree.map((r) => r.estimate)), control.sensitivityLow);
  assert.equal(Math.max(...subtree.map((r) => r.estimate)), control.sensitivityHigh);
  const stats = summarize(formula, visible);
  assert.ok(stats.after <= stats.before);
  all.push(...visible);
}
assert.equal(all.length, 512);
const standard = summarize(
  '完整供体库',
  all.filter((r) => !r.removed.length),
);
const result = summarize('全部重拟合', all);
assert.equal(standard.worse, 0);
assert.ok(standard.after < 0.019 && result.after < 0.03 && result.after < result.before);
require('./compare-retraining.cjs')(all, 'stability', 8);
const out = Audit.csv(
  all.map((r) =>
    Object.fromEntries(
      Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(8) : v]),
    ),
  ),
);
if (process.argv.includes('--write')) fs.writeFileSync(file, out);
assert.equal(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), out);
console.log('8 种目标，每种 64 套供体组合，仅变更极化率训练集。独立物质数为 8。');
