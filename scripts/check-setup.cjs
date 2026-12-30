'use strict';
// Rebuild the published initial conditions and compare the interactive
// builder's isolated runs with independent notebook pages.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const B = require('../src/live-builder.js');
const Q = require('../src/live-questions.js');
const N = require('../src/live-notebook.js');
const { call } = require('../design/interfaces.cjs');
const prefix = path.resolve(__dirname, '../examples/World-Lab-v0.32-');
const write = process.argv.includes('--write');
const read = (suffix, packet) => {
  const filename = prefix + suffix + '.json';
  if (write) fs.writeFileSync(filename, JSON.stringify(packet, null, 2) + '\n', 'utf8');
  return JSON.parse(fs.readFileSync(filename, 'utf8'));
};
const cases = [
  ['moon', Q.examples[0][1], 'optimize'],
  ['time', Q.examples[4][1], 'compare'],
  ['water', Q.examples[2][1], 'trial'],
  ['nitrogen', Q.examples[3][1], 'compare'],
  ['launch', '以 5 m/s 初速度抛出一个小球，怎样改变仰角让射程最远？', 'maximize'],
];
const round = (n) => (n === null ? null : +n.toFixed(6));
const rows = [];
for (const [id, question, action] of cases) {
  const answer = call('world_setup', { question, action });
  const plan = JSON.parse(answer.presetJson);
  const file = read(id, plan);
  assert.deepEqual(file, plan);
  assert.deepEqual(Q.parse(question).plan, plan);
  const group = [file];
  if (answer.alternativeJson) group.push(JSON.parse(answer.alternativeJson));
  const readings = [];
  for (const [i, initial] of group.entries()) {
    const page = B.build(initial);
    const notebook = new N.Tape(
      N.restore(JSON.parse(JSON.stringify({ version: N.version, page }))),
    );
    while (notebook.page.frame < initial.values.steps && !notebook.now.stop) notebook.advance();
    const observation = B.observation(notebook);
    assert.equal(observation.value, answer.measurements[i].value);
    assert.ok(Number.isFinite(observation.value));
    readings.push({ input: initial.values[initial.axis], value: round(observation.value) });
    if (i)
      assert.deepEqual(
        Object.keys(initial.values).filter((k) => file.values[k] !== initial.values[k]),
        [initial.axis],
      );
  }
  rows.push({
    id,
    question,
    action,
    steps: plan.values.steps,
    axis: plan.axis,
    metric: plan.metric,
    unit: answer.unit,
    candidates: answer.trials.length,
    readings,
  });
}
const expected = read('checks', rows);
for (const [i, r] of rows.entries()) {
  const baseline = expected[i];
  assert.deepEqual({ ...baseline, readings: [] }, { ...r, readings: [] });
  assert.equal(r.readings.length, baseline.readings.length);
  for (const [j, value] of r.readings.entries()) {
    assert.ok(Math.abs(value.input - baseline.readings[j].input) < 1e-6);
    assert.ok(Math.abs(value.value - baseline.readings[j].value) < 2e-6);
  }
  console.log(r.id, r.action, r.axis, r.readings.map((x) => x.value).join(' → '), r.unit);
}
console.log(
  'Verified ' +
    rows.length +
    ' setups, ' +
    rows.reduce((sum, row) => sum + row.readings.length, 0) +
    ' independent pages.',
);
