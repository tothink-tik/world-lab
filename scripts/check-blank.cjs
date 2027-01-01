'use strict';
// There are no target frames in the fixtures below. Every measurement is
// recomputed through the same time step used by the 3-D pages.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const B = require('../src/live-builder'),
  D = require('../src/live-dynamics'),
  N = require('../src/live-notebook');
const P = require('../src/live-planner'),
  S = require('../src/live-search');
const folder = path.join(__dirname, '..', 'examples');
const write = process.argv.includes('--write');
const name = 'World-Lab-v0.34-';
const clean = (x) => JSON.parse(JSON.stringify(x));
function store(id, data) {
  const file = path.join(folder, name + id + '.json');
  if (write) fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  return file;
}
function replay(p, run) {
  const built = B.build(clean(p)),
    t = new N.Tape(built);
  let peak = 0;
  for (let i = 0; i < p.values.steps; i++) {
    t.advance();
    peak = Math.max(peak, t.now.chem?.edges.length || 0);
  }
  const result = B.observation(t),
    saved = clean({ version: N.version, page: t.page });
  assert.equal(result.step, p.values.steps);
  assert.deepEqual(B.observation(new N.Tape(N.restore(saved))), result);
  for (const [k, v] of Object.entries(result.readings))
    assert.equal(v.value, run.readings[k].value, k);
  return {
    frame: result.step,
    peak,
    events: run.events,
    final: D.matter.ledger(t.now),
    audit: result.audit,
  };
}
const examples = P.inventor.examples;
const cases = [
  ...examples,
  [
    '指定单球弹簧',
    '空白场景里搭一个小球与弹簧连接，调节劲度系数 1–60 N/m，目标振动周期 1 秒，观察 4 秒，最多24组。',
  ],
  [
    '变更磁场目标',
    '空白场景中让电子沿 X 轴入射，初速 (0.46,0,0.07) Å/fs，磁场 Z 0 到 130000 T，观察 6 fs，目标末位置 Y 1.35 Å，最多16组。',
  ],
  ['对撞可达对照', examples[6][1].replace('1.6 m/s', '1.3 m/s')],
  ['换热范围受限', examples[2][1].replace('100 到 6000', '100 到 2000')],
  ['成键观察时刻变更', examples[0][1].replace('13 fs', '15 fs')],
];
const expected = new Set(['对撞边界', '换热范围受限', '成键观察时刻变更']);
const runs = [];
for (const [title, question] of cases) {
  const parsed = P.plan(question),
    p = parsed.plan;
  assert.ok(p && !parsed.review, title + ' ' + parsed.notes.join(' '));
  assert.ok(!p.source && p.bench && p.research);
  const initial = B.build(p).edits[0].state;
  assert.equal(initial.frame, 0);
  assert.equal(initial.chem?.edges?.length || 0, 0);
  assert.equal(initial.bodies.length, p.parts.length);
  const input = clean(p);
  const result = B.complete(S.optimize(p));
  assert.deepEqual(p, input);
  assert.ok(result.verified, title);
  assert.equal(result.feasible, !expected.has(title), title + ' ' + JSON.stringify(result.checks));
  const a = replay(p, result.base),
    b = result.next ? replay(result.next, result.alternative) : a;
  const selected = result.rows[result.winner - 1];
  assert.ok(result.rows.every((row) => !row.training || row.training < row.index));
  const index = runs.length;
  if (index < examples.length)
    store(['free', 'magnet', 'bath', 'gate', 'ion', 'polar', 'limit', 'sequence'][index], p);
  runs.push({
    title,
    question,
    kit: p.kit,
    inputs: B.inventory(initial),
    variables: result.variables,
    goals: result.goals,
    verified: result.verified,
    feasible: result.feasible,
    attempts: result.rows.length,
    learnt: result.rows.filter((row) => row.forecast).length,
    first: result.rows[0].measured,
    selected: selected.measured,
    params: selected.params,
    winner: selected.index,
    checks: result.checks,
    evidence: b,
    baselineEvents: a.events,
  });
  console.log(
    title,
    result.winner + '/' + result.rows.length,
    selected.measured,
    result.feasible ? '达标' : '条件未同时满足',
  );
}
const ion = runs.find((r) => r.title === '离子俘获').evidence.audit;
assert.equal(ion.initialCounts.freeElectrons, 1);
assert.equal(ion.initialCounts.electrons, 2);
assert.equal(ion.finalCounts.freeElectrons, 0);
assert.equal(ion.finalCounts.charge, 0);
assert.deepEqual(ion.changes, [
  { frame: 5, center: 1, electron: 2, before: 1, after: 2, orbitals: '1s2', charge: 0 },
]);
const sequence = runs.find((r) => r.title === '俘获后成键');
assert.equal(sequence.first.linkDelay, 0.7);
assert.deepEqual(sequence.evidence.audit.link, {
  center: 1,
  partner: 3,
  captureFrame: 5,
  bondFrame: 37,
  delay: 3.2,
});
const probe = P.inventor.plan(examples[0][1]).plan;
const control = clean(probe);
control.research.goals[1].value = 77;
control.research.goals[2].value = 1.73;
const integrate = (p) => B.complete(B.trial(p));
const trajectory = integrate(probe);
assert.deepEqual(integrate(control).readings, trajectory.readings);
const off = clean(probe);
off.values.electric = 0;
const offRun = integrate(off);
assert.equal(offRun.readings.bonds.value, 0);
assert.equal(offRun.readings.angle.value, null);
const missed = clean(P.inventor.plan(examples[3][1]).plan);
missed.parts[2].values.z = 30;
const miss = B.complete(S.optimize(missed));
assert.ok(!miss.feasible && !miss.verified && !miss.winner);
const crossed = clean(missed);
crossed.parts[3].values.subject = 1;
assert.throws(() => B.build(crossed), /仪表/);
const report = {
  // Keep the published blank-bench reference tied to its original release.
  version: '0.34.1',
  runs,
  controls: {
    changedGoalsIdentical: true,
    electricalOffBonds: offRun.value,
    missingGate: {
      verified: miss.verified,
      feasible: miss.feasible,
      firstReason: miss.rows[0].reason,
    },
    wrongInstrumentRejected: true,
  },
};
const file = store('checks', report);
if (!write && fs.existsSync(file)) {
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.version, report.version);
  assert.deepEqual(saved.controls, report.controls);
  assert.equal(saved.runs.length, runs.length);
  for (let i = 0; i < runs.length; i++) {
    const v = saved.runs[i],
      r = runs[i];
    assert.equal(v.question, r.question);
    assert.equal(v.verified, r.verified);
    assert.equal(v.feasible, r.feasible);
    assert.deepEqual(v.inputs, r.inputs);
    for (const key of ['initialCounts', 'finalCounts', 'changes', 'link'])
      assert.deepEqual(v.evidence.audit[key], r.evidence.audit[key]);
    for (const g of r.goals)
      assert.ok(
        Math.abs(v.selected[g.key] - r.selected[g.key]) < Math.max(1e-6, g.tolerance * 0.01),
      );
  }
}
console.log(
  '完成',
  runs.length,
  '组，达标',
  runs.filter((r) => r.feasible).length,
  '组。另含目标隔离、关电、漏测、误接四组核对。',
);
