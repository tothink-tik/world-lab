'use strict';
// Independent prospective run. Outputs predictions, never reads evaluation labels.
// Keep the original forecast file fixed even under check-transfer --write.
const D = require('../src/live-dynamics.js');
const L = require('../src/live-chemistry-lab.js');
const I = require('../src/live-isotope.js');
const assert = require('node:assert/strict');
const presets = ['methylene', 'methyl'];
function forecast() {
  const conditions = {
    steps: 150,
    atom: 1,
    mode: 0,
    T: 700,
    pressure: 101.325,
    heating: { initial: 700, mmol: 20, pressure: 101.325, heat: 150 },
    calibration: { source: 'transfer', kind: 'fundamental', pool: 'extended', vary: 'joint' },
  };
  const outputs = presets.map((preset) => {
    const w = L.scene(preset);
    for (let i = 0; i < conditions.steps; i++) D.step(w);
    const raw = L.specimen(w, conditions.atom),
      target = raw.atoms.map((o) => D.chemistry.Nu.light(o.k));
    const s = I.prepare(
      raw,
      { mode: conditions.mode, target, T: conditions.T, pressure: conditions.pressure },
      conditions.calibration,
    );
    I.setHeating(s, conditions.heating);
    const {
      calibration: c,
      heating: h,
      electric: e,
      B: b,
    } = I.summarize(s, { rows: [], edited: null }, false);
    assert.equal(b.reference, null);
    assert.equal(h.summary, null);
    assert.equal(e.reference, null);
    const sources = c.training.map((x) => x.formula);
    const electric = e.learning.rows.map((x) => x.formula);
    for (const group of [sources, h.meta.thermalSources, electric])
      assert.ok(!group.includes(b.formula));
    return {
      preset,
      formula: b.formula,
      target,
      sources,
      electric,
      thermal: h.meta.thermalSources,
      params: c.params,
      rawSpectrum: c.before,
      predictedSpectrum: b.spectrum,
      route: h.meta.recommended,
      cp: h.rows.map(({ T, raw, field, learned }) => ({
        T,
        raw: raw.cp,
        field: field.cp,
        learned: learned.cp,
      })),
      endT: { raw: h.end.raw.endT, field: h.end.field.endT, learned: h.end.learned.endT },
      alpha: e.learning.trained.predicted,
      dipole: e.field.dipole,
    };
  });
  return JSON.parse(
    JSON.stringify({ conditions, outputs }, (k, v) => (typeof v === 'number' ? +v.toFixed(5) : v)),
  );
}
if (require.main === module) console.log(JSON.stringify(forecast(), null, 2));
module.exports = { forecast, presets };
