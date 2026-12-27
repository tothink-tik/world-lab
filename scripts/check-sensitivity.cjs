'use strict';
// Full-scene stress test. The two target formulas remain excluded from
// every training channel. Each trial is built from atomic initial data.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const Audit = require('../src/live-electronic-audit.js');
const file = path.resolve(__dirname, '../examples/World-Lab-v0.28-sensitivity.csv');
const archived = fs
  .readFileSync(path.resolve(__dirname, '../examples/World-Lab-v0.26-sensitivity.csv'), 'utf8')
  .trim()
  .split(/\r?\n/)
  .slice(1);
const profile = { pool: 'extended', kind: 'fundamental', vary: 'joint' };
const tasks = Audit.plan('sweep', profile);
const rows = [];
const sweep = new Set();
assert.equal(tasks.length, 44);
function run(generator) {
  let part;
  do part = generator.next();
  while (!part.done);
  return part.value;
}
for (const task of tasks) {
  const fold = run(Audit.trial('sweep', task.formula, profile, task));
  const blind = Audit.score(fold, false);
  assert.ok(blind.estimate > 0 && blind.baseline > 0 && blind.ridgeBaseline > 0);
  assert.equal(blind.reference, null);
  assert.equal(blind.source, null);
  for (const k of ['error', 'priorError', 'rawError', 'beforeGuardError', 'ridgeError'])
    assert.equal(blind[k], null);
  const excluded = ['N2', 'CO2', ...task.extra];
  assert.deepEqual(blind.excluded, excluded);
  assert.equal(blind.donors.length, 6 - task.extra.length);
  const training = fold.setup.calibration.fit.transfer.donors.map((d) => d.formula);
  assert.ok(excluded.every((f) => !training.includes(f) && !blind.donors.includes(f)));
  const fingerprint = task.formula + '/' + [...blind.donors].sort().join('/');
  assert.ok(!sweep.has(fingerprint));
  sweep.add(fingerprint);
  const shown = Audit.score(fold, true);
  assert.equal(shown.referenceType, 'NIST');
  assert.equal(shown.estimate, blind.estimate);
  assert.equal(shown.baseline, shown.beforeGuard);
  assert.deepEqual(Audit.score(fold, false), blind);
  if (shown.guardMode === 'consensus') assert.ok(shown.guardFolds > 0 && shown.guardMAE !== null);
  if (shown.guardMode === 'limited') assert.ok(!shown.guardFolds && shown.guardMAE === null);
  const previous = archived[rows.length].split(',');
  assert.equal(shown.formula, previous[0]);
  assert.equal(shown.donors.join(' '), previous[15]);
  assert.ok(Math.abs(shown.previous - Number(previous[8])) < 1e-6);
  assert.equal(blind.anisotropyW4, null);
  assert.equal(blind.previousError, null);
  assert.ok(Number.isFinite(shown.anisotropyW4) && Number.isFinite(shown.anisotropy));
  rows.push(shown);
  console.log(
    task.caseId,
    task.extra.join('+') || 'all',
    shown.formula,
    shown.methodAfter,
    shown.estimate.toFixed(6),
  );
}
const mae = (batch, k) => batch.reduce((s, row) => s + Math.abs(row[k]), 0) / batch.length;
const show = (name, batch) => {
  const s = Audit.compare(batch);
  assert.equal(s.count, batch.length);
  console.log(
    name,
    batch.length,
    'MAE (Å³) · ridge / v0.26.0 / v0.26.1 / now',
    ...[mae(batch, 'ridgeError'), s.baseline, mae(batch, 'previousError'), s.current].map((v) =>
      v.toFixed(6),
    ),
    'better / same / worse',
    s.better,
    s.count - s.better - s.worse,
    s.worse,
  );
  return s;
};
for (const f of ['N2', 'CO2']) {
  const s = show(
    f,
    rows.filter((r) => r.formula === f),
  );
  assert.equal(s.count, 22);
  assert.ok(s.current < s.baseline);
}
for (const n of [6, 5, 4])
  show(
    n + ' donors',
    rows.filter((r) => r.donors.length === n),
  );
const results = show('All', rows);
assert.ok(results.current < 0.008);
assert.ok(results.current < mae(rows, 'previousError'));
for (const symbol of ['N2', 'CO2']) {
  const subset = rows.filter((r) => r.formula === symbol);
  assert.ok(mae(subset, 'error') < mae(subset, 'previousError'));
}
const worst = (k) => Math.max(...rows.map((x) => Math.abs(x[k])));
assert.ok(worst('error') < 0.04 && worst('error') < worst('previousError'));
console.log('最大偏差 v0.26.1 → now', worst('previousError'), worst('error'));
const pairs = rows.filter((r) => r.formula === 'N2' && r.removed.includes('CH4'));
assert.equal(pairs.length, 6);
assert.ok(pairs.every((r) => Math.abs(r.error) < Math.abs(r.priorError)));
require('./compare-retraining.cjs')(rows, 'sensitivity', 7);
const out = Audit.csv(
  rows.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(7) : v]),
    ),
  ),
);
if (process.argv.includes('--write')) fs.writeFileSync(file, out);
assert.equal(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), out);
console.log('22 种训练组合，44 次场景复验。两种目标重复测量，不能视为 44 种新物质。');
