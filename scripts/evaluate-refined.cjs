'use strict';
// Held-out 3D scattering experiments. Neither force fit uses these starting
// separations, directions, velocities or dissipative environments.
const H = require('../src/hydrogen.js');
const P = require('../src/physics.js');
const W = require('../src/hydrogen-refined.js');
const old = require('../src/weights.js');
function holdout() {
  const fits = [H.fittedAcceleration(old), H.boundedFit(W)];
  const results = [];
  for (const distance of [2.26, 4.04, 5.38])
    for (const speed of [0.052, 0.117, 0.192, 0.257, 0.397])
      for (const impact of [0, 0.28, 0.85])
        for (const [strength, damping] of [
          [0.71, 0.029],
          [1.31, 0.069],
        ]) {
          const scene = H.preset('B');
          Object.assign(scene.rules, { strength, damping });
          const u = P.unit(P.V(3, 2, 1)),
            n = P.unit(P.V(-2, 3, 0));
          const p = P.offset(P.times(u, distance / 2), n, impact / 2);
          for (const [i, s] of [-1, 1].entries()) {
            const v = P.offset(P.times(u, -s * (i ? 0.073 : speed)), P.V(0, 0, 0.004), s);
            Object.assign(scene.a[i], P.times(p, s), { vx: v.x, vy: v.y, vz: v.z });
          }
          const truth = H.rollout(scene, H.referenceAcceleration, 5);
          const run = (f) => {
            // Identical integration intervals isolate the learned force law.
            const model = H.rollout(scene, f, 5);
            const e = H.compare(model, truth);
            return { position: e.mae, peak: e.peak, result: model.result };
          };
          const [fast, refined] = fits.map(run);
          results.push({
            distance,
            speed,
            impact,
            strength,
            damping,
            truth: truth.result,
            fast,
            refined,
          });
        }
  const score = (k) => ({
    correct: results.filter((r) => r[k].result === r.truth).length,
    mean: results.reduce((s, r) => s + r[k].position, 0) / results.length,
    peak: Math.max(...results.map((r) => r[k].peak)),
  });
  return {
    count: results.length,
    outcomes: results.reduce((s, r) => {
      s[r.truth] = (s[r.truth] || 0) + 1;
      return s;
    }, {}),
    fast: score('fast'),
    refined: score('refined'),
    results,
  };
}
if (require.main === module) {
  const { results, ...s } = holdout();
  console.log(JSON.stringify(s, null, 2));
}
module.exports = { holdout };
