'use strict';
const H = require('../src/hydrogen.js');
const W = require('../src/weights.js');
const P = require('../src/physics.js');

// Deliberately omit the three UI examples. This benchmark compares free motion
// and interactions, with no active barrier so the baseline has the same geometry.
function evaluate() {
  const runs = [];
  for (const speed of [0.062, 0.099, 0.173, 0.271, 0.341, 0.419]) {
    for (const impact of [0, 0.26, 0.72, 1.12]) {
      for (const strength of [0.75, 1.25]) {
        const scene = H.preset('B');
        scene.rules.strength = strength;
        scene.rules.damping = 0.044;
        scene.a[0].y = impact / 2;
        scene.a[1].y = -impact / 2;
        scene.a[0].vx = speed;
        scene.a[1].vx = -0.068;
        scene.a[1].vz = 0.003;
        const prediction = H.predict(scene, W);
        const reference = H.simulate(scene);
        const f = reference.points[0];
        const linear = {
          points: reference.points.map(({ t }) => ({
            p: P.offset(f.p, f.v, t),
            q: P.offset(f.q, f.w, t),
          })),
        };
        runs.push({
          speed,
          impact,
          strength,
          predicted: prediction.result,
          actual: reference.result,
          learned: H.compare(prediction, reference).mae,
          baseline: H.compare(linear, reference).mae,
        });
      }
    }
  }
  const mean = (k) => runs.reduce((s, r) => s + r[k], 0) / runs.length;
  return {
    count: runs.length,
    correct: runs.filter((x) => x.predicted === x.actual).length,
    positionMAE: mean('learned'),
    linearMAE: mean('baseline'),
    worstMAE: Math.max(...runs.map((x) => x.learned)),
    examplesByResult: runs.reduce((m, x) => {
      m[x.actual] = (m[x.actual] || 0) + 1;
      return m;
    }, {}),
  };
}
if (require.main === module) console.log(evaluate());
module.exports = { evaluate };
