'use strict';
// Source measurements are from section 2.3 of the 2017 teaching example.
// Heights are independent releases from rest, not frames of one recording.
// The scene and the contact fit never take the time table as an input.
const LiveFreeFall = (() => {
  const D =
    typeof module === 'object' && module.exports ? require('./live-dynamics.js') : LiveDynamics;
  const url =
    'https://aldebaran.feld.cvut.cz/vyuka/fyzika_1_oi/Labs/02-Free_Fall_sample.pdf#page=1';
  const initialHeight = 1.2;
  const distance = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95];
  const samples = [
    { massKg: 0.0168, diameterMm: 15.99, ms: [142, 201, 247, 285, 319, 349, 377, 403, 428, 440] },
    { massKg: 0.0189, diameterMm: 16.67, ms: [143, 202, 247, 285, 318, 350, 377, 403, 428, 440] },
  ];
  function scene() {
    const w = D.blank();
    D.macro.enable(w);
    w.macro.gravity = 9.81;
    w.macro.air = 0;
    for (const [i, s] of samples.entries())
      D.add(w, 'ball', {
        x: i ? 0.37 : -0.37,
        y: 0,
        z: initialHeight,
        vx: 0,
        vy: 0,
        vz: 0,
        massKg: s.massKg,
        radius: s.diameterMm / 2000,
        rest: 0.48,
        mu: 0.32,
      });
    D.add(w, 'plane', { x: 0, y: 0, z: 0, ry: 0, rest: 0.62, mu: 0.35, separate: 'allow' });
    return w;
  }
  function record(id) {
    const s = id === 1 || id === 2 ? samples[id - 1] : null;
    if (!s) throw Error('请为落体对照选择原来的球 1 或 2。');
    const rows = s.ms.map((ms, i) => ms / 1000 + ',' + (initialHeight - distance[i]).toFixed(3));
    return {
      target: id,
      kind: 'reference',
      source: 'ČVUT 2017 · §2.3 · 钢球 ' + id,
      fitGravity: true,
      interpolation: 'hermite',
      csv: ['t_s,z_m', ...rows].join('\n'),
    };
  }
  return { url, scene, record };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveFreeFall;
