'use strict';
// Recompute genuine source observations, not the saved evaluation. Freeze
// the training set separately for every held-out experiment.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const A = require('../src/live-protocol');
const B = require('../src/live-builder');
const P = require('../src/live-protocol-plan');
const IO = require('../src/live-protocol-io');
const N = require('../src/live-notebook');
const E = A.experience;
const Radial = require('../src/live-radial-response');
const write = process.argv.includes('--write');
const previous = process.argv.includes('--v037');
if (previous && write) throw Error('历史基准只读');
const model = previous ? { forceLearning: false } : {};
const here = path.resolve(__dirname, '..', 'examples');
const ids = [
  'clamp',
  'deflector',
  'thruster',
  'bath',
  'rupture',
  'switch',
  'velocity',
  'two-fields',
  'light',
  'probe',
];
assert.ok(A.pairs.length >= ids.length);
const near = (a, b, d = 1e-6) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < d, a + ' vs ' + b);
const save = (name, x) => {
  const file = path.join(
    here,
    (previous ? 'World-Lab-v0.37-' : 'World-Lab-v0.38-') + name + '.json',
  );
  if (write) fs.writeFileSync(file, JSON.stringify(x, null, 2) + '\n');
  else
    assert.deepEqual(
      JSON.parse(fs.readFileSync(file, 'utf8')),
      JSON.parse(JSON.stringify(x)),
      name,
    );
};
function replay(r) {
  if (!r.verified) {
    assert.throws(() => IO.scene(r));
    return;
  }
  const t = new N.Tape(N.restore(JSON.parse(JSON.stringify(IO.scene(r)))));
  for (const s of r.stages) {
    while (t.now.frame < s.terminal.frame) t.advance();
    assert.deepEqual(P.snapshot(t.now), s.terminal);
  }
  assert.equal(r.checks.length, r.stages.length);
  assert.ok(r.checks.every((x) => x.passed));
}
function readings(r) {
  return IO.transfers(r).map((v) => {
    if (v.actual) {
      const delta = v.actual.map((y, i) => y - v.trace[i]);
      near(Math.max(...delta.map(Math.abs)), Math.abs(v.worst.delta));
      assert.equal(
        delta.findIndex((d) => Math.abs(d) > v.tolerance),
        v.first?.step ?? -1,
      );
    }
    if (v.correction?.accepted) near(v.correction.observed, v.target, v.tolerance + 1e-7);
    return {
      key: v.key,
      unit: v.unit,
      fixed: !!v.fixed,
      replaced: !!r.replan?.transfers.includes(v),
      settings: IO.inputs(v),
      target: v.target,
      tolerance: v.tolerance,
      prediction: v.forecast,
      observed: v.observed,
      first: v.first?.step ?? null,
      mae: v.mean,
      mismatch: v.mismatch,
      corrections: v.correction?.retried || 0,
      final: v.final,
      ...(v.law && { linear: v.law.linear, localSlope: v.law.slope, points: v.law.points }),
      ...(v.refit && { reidentified: v.refit.observed }),
    };
  });
}
const paired = A.pairs.slice(0, ids.length).map(([label, x, y], i) => {
  const input = IO.input(y, {}, x);
  const r = B.complete(A.paired(x, y, model));
  save(ids[i], input);
  assert.deepEqual(IO.read(JSON.stringify(IO.packet(r))), IO.input(y, model, x));
  assert.ok(
    r.training.isolated &&
      r.training.source.verified &&
      r.comparison.comparable &&
      r.comparison.assisted,
  );
  assert.equal(r.learning.before, r.training.samples);
  replay(r);
  const signals = readings(r);
  assert.ok(signals.some((v) => !v.replaced));
  for (const v of signals) {
    if (v.fixed) assert.ok(v.target === null && !v.mismatch);
    else if (v.replaced) assert.equal(v.final, null);
    else assert.ok(Number.isFinite(v.final) && Math.abs(v.final - v.target) <= v.tolerance);
  }
  return {
    id: ids[i],
    label,
    source: {
      trials: r.training.source.attempts,
      frames: r.training.source.frames,
      samples: r.training.samples,
    },
    comparison: r.comparison,
    stages: r.stages.length,
    replacement: r.replan?.replacement,
    signals,
  };
});
// None of these questions supplies a measured target result to the solver.
const cases = [];
const add = (train, id, question) => cases.push({ id, train, question });
for (const [mol, g] of [
  ['O2', 2.35],
  ['NO', 2.35],
  ['H2', 1.28],
  ['N2', 2.35],
  ['CH', 2.35],
  ['CN', 2.35],
  ['OH', 1.6],
]) {
  add(
    0,
    'CO-' + mol,
    A.pairs[0][2].replace('N2', mol).replace('2.1', String(g)).replace('13', '11'),
  );
}
add(
  0,
  'same-molecule-new-device',
  A.pairs[0][2].replace('N2', 'CO').replace('2.1', '2.35').replace('13', '11'),
);
add(
  0,
  'same-device-new-molecule',
  A.pairs[0][1].replace('CO', 'N2').replace('2.1', '1.95').replace('13', '12'),
);
for (const [i, [axis, time, width, profile, goal]] of [
  ['X', 17, 4, '渐弱', 0.13],
  ['X', 20, 5, '渐强', -0.09],
  ['Y', 21, 7, '矩形', -0.21],
  ['Y', 23, 9, '三角', 0.18],
].entries()) {
  add(
    1,
    'particle-' + i,
    A.pairs[1][2]
      .replace('18 fs', time + ' fs')
      .replace('5 fs', width + ' fs')
      .replace('三角', profile)
      .replace('Y', axis)
      .replace('0.15', goal),
  );
}
for (const [i, [mass, profile, target]] of [
  [2.5, '渐弱', 4.3],
  [3.4, '三角', 2.1],
  [2.8, '矩形', 4],
  [1.7, '渐强', 6.12],
].entries()) {
  add(
    2,
    'motion-' + i,
    A.pairs[2][2]
      .replace('3 kg', mass + ' kg')
      .replace('渐强', profile)
      .replace('5.2', target),
  );
}
for (const [i, [amount, C, goal]] of [
  [0.65, 640, 304],
  [0.75, 710, 303],
  [0.85, 880, 302],
  [0.92, 910, 301],
].entries()) {
  add(
    3,
    'bath-' + i,
    A.pairs[3][2]
      .replace('0.8 kg', amount + ' kg')
      .replace('800', C)
      .replace('303 K', goal + ' K'),
  );
}
add(
  1,
  'position-velocity-p',
  A.pairs[7][2].replace('0.09', '0.074').replace('0.0056', '0.0047').replace('三角', '矩形'),
);
add(
  2,
  'position-velocity-ball',
  A.pairs[6][2].replace('5.2', '4.7').replace('1.2 m/s', '1.3 m/s').replace('3 kg', '2.7 kg'),
);
add(4, 'timed-cleave', A.pairs[4][2].replace('3 fs', '2.7 fs'));
const libraries = new Map();
function library(i) {
  const source = A.pairs[i][1];
  if (!libraries.has(source)) {
    const b = E.empty();
    const prior = B.complete(A.run(source, model, null, b));
    assert.ok(prior.verified);
    libraries.set(source, {
      raw: E.encode(b),
      frames: prior.frames,
      samples: E.count(b),
      attempts: IO.attempts(prior),
    });
  }
  return E.read(libraries.get(source).raw);
}
const holdout = cases.map(({ id, train, question }) => {
  const b = library(train),
    frozen = E.encode(b);
  const cold = B.complete(A.run(question, { learn: false }));
  const warm = B.complete(A.run(question, model, null, b));
  const comparison = IO.comparison(cold, warm);
  assert.equal(E.encode(library(train)), frozen);
  assert.equal(warm.learning.matched, 0);
  assert.ok(!cold.learning.enabled && !cold.learning.transfers.length);
  replay(cold);
  replay(warm);
  const signals = readings(warm);
  assert.ok(signals.length > 0, 'unexpected fallback ' + id);
  assert.ok(
    signals.every((s) => s.observed !== null && Number.isFinite(s.observed)),
    id,
  );
  return { id, trainedOn: ids[train], question, comparison, signals };
});
// A forward test, distinct from the inverse task. Stop at the forecast
// before the proposed run starts. Infer a frozen local gain from the
// source model at one baseline. Predict a grid of independently fixed
// forces before measuring ANY of them. The forward runs have no target.
const forward = [];
const grids = [
  ...['N2', 'O2', 'NO', 'CN'].map((k) => [k, 13, [21, 24, 27]]),
  ['C2', 9.5, [9, 17, 26]],
  ['NH', 9.5, [4, 6, 9]],
  ['OH', 9.5, [4, 7, 10]],
  ['CH', 9.5, [5, 7, 11]],
  ['H2', 9.5, [6, 7, 8]],
];
for (const [species, fsTime, loads] of grids) {
  const draft = (distance) =>
    A.plan(
      A.pairs[0][2]
        .replace('N2', species)
        .replace('13 fs', fsTime + ' fs')
        .replace('2.1 Å', distance + ' Å'),
    );
  function estimate(distance) {
    const b = library(0),
      before = E.encode(b),
      it = A.run(draft(distance).question, model, null, b);
    let point;
    for (const e of it)
      if (e.kind === 'transfer' && e.event === 'forecast') {
        point = e.insight;
        break;
      }
    assert.ok(point && !point.actual && point.law, species + ' should produce a radial model');
    assert.equal(E.encode(b), before);
    return { x0: point.originInput, y0: point.origin, slope: point.law.linearGain, law: point.law };
  }
  const frozen = estimate(2.1);
  // The auxiliary objective only triggers model fitting. The gain must
  // be invariant to that objective, never fitted from a target trial.
  const changed = estimate(2.23);
  near(changed.slope, frozen.slope, 1e-6);
  const probes = loads.map((force) => ({
    force,
    prediction: Radial.fixed(frozen.law, force),
    unadjusted:
      frozen.law.priorOffset == null
        ? Radial.fixed(frozen.law, force)
        : Radial.fixed(
            { ...frozen.law, coefficients: frozen.law.prior, offset: frozen.law.priorOffset },
            force,
          ),
    linear: +(frozen.y0 + (force - frozen.x0) * frozen.slope).toFixed(7),
    question: A.pairs[9][2]
      .replace('N2', species)
      .replace('13 fs', fsTime + ' fs')
      .replace('24 eV', force + ' eV'),
  }));
  for (const probe of probes) {
    near(Radial.fixed(changed.law, probe.force), probe.prediction, 1e-7);
    assert.ok(!probe.question.includes('调节') && !probe.question.includes('要求末间距'));
    const r = B.complete(
      A.run(probe.question, { ...model, backtrack: false, repair: false }, null, library(0)),
    );
    assert.ok(r.verified && r.backtracks.length === 0);
    const frozenPrediction = r.learning.transfers[0];
    assert.ok(frozenPrediction.fixed && frozenPrediction.target === null);
    near(frozenPrediction.forecast, probe.prediction, 1e-6);
    assert.equal(r.probe.input, probe.force);
    replay(r);
    const measured = r.stages.at(-1).selected.readings.distance.value;
    forward.push({
      ...probe,
      species,
      fsTime,
      originForce: frozen.x0,
      originDistance: frozen.y0,
      measured,
      linearError: +Math.abs(measured - probe.linear).toFixed(previous ? 7 : 10),
      unadjustedError: +Math.abs(measured - probe.unadjusted).toFixed(previous ? 7 : 10),
      absError: +Math.abs(measured - probe.prediction).toFixed(previous ? 7 : 10),
      unchangedError: +Math.abs(measured - frozen.y0).toFixed(previous ? 7 : 10),
    });
  }
}
const q = A.pairs[0][2];
const short = B.complete(
  A.run(A.pairs[8][2], { ...model, branchBudget: previous ? 2 : 1 }, null, library(0)),
);
assert.ok(!short.verified && short.resolved === 2);
assert.throws(() => IO.scene(short));
const off = B.complete(A.run(q, { transfer: false }, null, library(0)));
const mismatch = B.complete(A.run(A.pairs[1][2], {}, null, library(0)));
assert.ok(
  off.verified &&
    mismatch.verified &&
    !off.learning.transfers.length &&
    !mismatch.learning.transfers.length,
);
const stress = [6, 7].map((i) => {
  const b = library(i);
  for (const g of b.groups) for (const row of g.data) row[g.n] *= 1.25;
  const r = B.complete(A.run(A.pairs[i][2], {}, null, b));
  assert.ok(r.verified);
  replay(r);
  const signals = readings(r);
  assert.ok(signals.some((v) => v.mismatch) && signals.every((v) => v.corrections > 0));
  return { id: ids[i], scale: 1.25, signals };
});
const comparable = holdout.filter((r) => r.comparison.comparable);
const count = (cases, p) => cases.filter(p).length;
const sum = (cases, f) => cases.reduce((n, c) => n + f(c), 0);
const scores = (cases) => ({
  n: cases.length,
  within001: count(cases, (r) => r.absError <= 0.01),
  mae: +(sum(cases, (r) => r.absError) / cases.length).toFixed(previous ? 6 : 10),
  max: Math.max(...cases.map((r) => r.absError)),
  unadjustedMAE: +(sum(cases, (r) => r.unadjustedError) / cases.length).toFixed(previous ? 6 : 10),
  linearMAE: +(sum(cases, (r) => r.linearError) / cases.length).toFixed(previous ? 6 : 10),
});
const summary = {
  pairs: paired.length,
  holdout: holdout.length,
  comparable: comparable.length,
  independentPassed: count(holdout, (r) => r.comparison.cold.verified),
  assistedPassed: count(holdout, (r) => r.comparison.warm.verified),
  initialOutsideTolerance: count(holdout, (r) => r.signals.some((v) => v.mismatch)),
  fewer: count(comparable, (r) => r.comparison.warm.trials < r.comparison.cold.trials),
  equal: count(comparable, (r) => r.comparison.warm.trials === r.comparison.cold.trials),
  more: count(comparable, (r) => r.comparison.warm.trials > r.comparison.cold.trials),
  trials: sum(comparable, (r) => r.comparison.cold.trials),
  withHistory: sum(comparable, (r) => r.comparison.warm.trials),
  coldSteps: sum(comparable, (r) => r.comparison.cold.frames),
  warmSteps: sum(comparable, (r) => r.comparison.warm.frames),
  preparationSteps: sum([...libraries.values()], (v) => v.frames),
  forward: forward.length,
  within001: count(forward, (r) => r.absError <= 0.01),
  initialGrid: scores(forward.slice(0, 12)),
  additionalGrid: scores(forward.slice(12)),
  maeAngstrom: +(sum(forward, (r) => r.absError) / forward.length).toFixed(previous ? 6 : 10),
  maxErrorAngstrom: Math.max(...forward.map((r) => r.absError)),
  unchangedMAE: +(sum(forward, (r) => r.unchangedError) / forward.length).toFixed(
    previous ? 6 : 10,
  ),
  biasedSources: stress.length,
  guards: 3,
};
console.log(JSON.stringify(summary));
assert.equal(holdout.length, 24);
assert.equal(summary.assistedPassed, holdout.length);
assert.ok(summary.withHistory < summary.trials && summary.maeAngstrom < summary.unchangedMAE);
save('evaluation', {
  format: 'world-lab/transfer-checks-1',
  summary,
  paired,
  holdout,
  forward,
  stress,
});
