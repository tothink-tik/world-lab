'use strict';
const fs = require('node:fs');
const assert = require('node:assert/strict');
const path = require('node:path');
// Consume the immutable results only after predictions for all splits are
// complete. Keys include both withheld formulas and the remaining donors.
module.exports = function compare(rows, kind, precision) {
  const archive = fs
    .readFileSync(path.resolve(__dirname, '../examples/World-Lab-v0.27-' + kind + '.csv'), 'utf8')
    .trim()
    .split(/\r?\n/);
  const head = archive.shift().split(',');
  const tol = 10 ** -precision;
  const key = (formula, omitted, donors) => [formula, omitted, donors].join('|');
  const prior = new Map();
  for (const line of archive) {
    const fields = line.split(',');
    assert.equal(fields.length, head.length);
    const data = Object.fromEntries(head.map((k, i) => [k, fields[i]]));
    prior.set(key(data.formula, data.removed, data.donors), data);
  }
  assert.equal(prior.size, rows.length);
  let better = 0,
    worse = 0;
  const score = (group) => {
    const mae = (k) => group.reduce((a, b) => a + Math.abs(b[k]), 0) / group.length;
    return [mae('v027Error'), mae('error')];
  };
  for (const r of rows) {
    const k = key(r.formula, r.removed.join(' '), r.donors.join(' '));
    const old = prior.get(k);
    assert.ok(old, k);
    assert.ok(Math.abs(r.v027 - Number(old.estimate)) < tol, k);
    assert.ok(Math.abs(r.v027Error - Number(old.error)) < tol, k);
    assert.ok(Math.abs(r.reference - Number(old.reference)) < tol, k);
    prior.delete(k);
    const delta = Math.abs(r.error) - Math.abs(r.v027Error);
    if (delta > tol) worse++;
    if (delta < -tol) better++;
  }
  assert.equal(prior.size, 0);
  const nitrogen = rows.filter((x) => x.formula === 'N2');
  const values = score(nitrogen);
  console.log(
    kind + ' v0.27 → v0.28，MAE / Å³',
    score(rows),
    'N₂',
    values,
    '改善',
    better,
    '持平',
    rows.length - better - worse,
    '增大',
    worse,
  );
  // Exercise the same comparison used on both browser reports.
  const audit = require('../src/live-electronic-audit.js');
  const ui = audit.compare(rows, 'v027Error', 1e-8);
  assert.equal(ui.count, rows.length);
  assert.deepEqual([ui.better, ui.worse], [better, worse]);
  assert.deepEqual([ui.baseline, ui.current], score(rows));
  assert.equal(
    audit.compare(
      rows.map((r) => ({ ...r, v027Error: null })),
      'v027Error',
    ).count,
    0,
  );
  assert.equal(worse, 0);
  assert.ok(better > 0 && values[1] < 0.5 * values[0]);
  assert.ok(nitrogen.some((r) => r.capped));
};
