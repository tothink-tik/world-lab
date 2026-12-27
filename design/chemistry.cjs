'use strict';
const { object, list, pick } = require('./domain.js');
const D = require('../src/live-dynamics.js');
const N = require('../src/live-notebook.js');
const L = require('../src/live-chemistry-lab.js');
const S = require('../src/live-chemistry-study.js');
const P = require('../src/physics.js');
const optional = (fields, extra) => {
  const schema = object({ ...fields });
  Object.assign(schema.properties, extra);
  return schema;
};
const number = { type: 'number' },
  flag = { type: 'boolean' },
  text = { type: 'string', maxLength: 512 };
const limit = (minimum, maximum, type = 'number') => ({ type, minimum, maximum });
const int = (min, max) => limit(min, max, 'integer');
const nullable = (s) => ({ oneOf: [s, { type: 'null' }] });
const position = limit(-1e4, 1e4),
  speed = limit(-6, 6);
const settings = optional(
  {},
  Object.fromEntries(
    Object.entries(D.chemistry.fields).map(([k, [, , min, max]]) => [k, limit(min, max)]),
  ),
);
settings.properties.nitrogenOxygen = flag;
const input = optional(
  { steps: int(1, 1200) },
  {
    preset: pick(...Object.keys(L.labels)),
    atoms: list(
      optional(
        { k: pick('h', 'o', 'c', 'n', 'p', 'e'), x: position, y: position, z: position },
        { vx: speed, vy: speed, vz: speed, pin: flag },
      ),
      12,
      1,
    ),
    settings,
    every: int(1, 1200),
    stretch: optional(
      {
        at: int(0, 1199),
        id: { type: 'string', pattern: '^[1-9][0-9]{0,5}/[1-9][0-9]{0,5}$', maxLength: 13 },
        work: limit(0.001, 50),
      },
      {
        learn: flag,
        control: limit(0.001, 50),
        windowFs: { type: 'integer', enum: [...S.windows] },
      },
    ),
    dose: optional(
      { id: int(1, 1e6), moles: limit(0.001, 10000), force: limit(-1000, 1000) },
      { pair: flag, observeSteps: int(1, 120) },
    ),
  },
);
const point = object({ x: number, y: number, z: number });
const edge = object({
  id: text,
  a: number,
  b: number,
  type: text,
  order: number,
  since: number,
  label: text,
  r: number,
  dr: number,
  energy: number,
  potential: number,
  r0: number,
  cutoff: number,
});
const angle = object({
  a: number,
  b: number,
  center: number,
  theta: number,
  target: number,
  potential: number,
});
const rotor = object({
  unit: text,
  axes: list(
    object({
      axis: text,
      moment: number,
      value: nullable(number),
      reference: nullable(number),
      errorPct: nullable(number),
    }),
    3,
    3,
  ),
});
const group = object({
  ids: list(number, 12, 1),
  formula: text,
  molar: number,
  bonds: list(edge, 24),
  angles: list(angle, 72),
  center: point,
  velocity: point,
  internal: number,
  potential: number,
  rotor: nullable(rotor),
  reference: nullable(
    object({
      name: text,
      cas: number,
      url: text,
      r: number,
      theta: nullable(number),
      count: number,
      lengthError: list(number, 24),
      angleError: list(number, 72),
      calibrated: flag,
    }),
  ),
});
const observation = object({ work: number, brokenAt: nullable(number), peak: number });
const prediction = object({
  work: number,
  broken: flag,
  peak: number,
  bracket: list(number, 2, 2),
  outside: flag,
});
const validation = object({
  ...observation.properties,
  prediction,
  correct: flag,
  error: number,
  baselineCorrect: flag,
  baselineError: number,
});
const study = object({
  first: number,
  id: text,
  horizonFs: number,
  trainingBreaks: number,
  trainingCount: number,
  train: list(observation, 11, 11),
  probes: list(observation, 4),
  baselineCorrect: number,
  baselineMae: number,
  check: list(validation, 5, 5),
  correct: number,
  mae: number,
  prediction,
  control: object({
    work: number,
    peak: number,
    brokenAt: nullable(number),
    steps: number,
    done: flag,
    editedAt: nullable(number),
  }),
  trace: list(
    object({
      step: number,
      main: nullable(number),
      control: nullable(number),
      mainLinked: flag,
      controlLinked: flag,
    }),
    S.stepsFor(S.windows.at(-1)) + 1,
    1,
  ),
  actual: object({
    peak: number,
    brokenAt: nullable(number),
    steps: number,
    done: flag,
    editedAt: nullable(number),
    correct: nullable(flag),
    error: nullable(number),
  }),
});
const reading = object({
  id: number,
  moles: number,
  kg: number,
  x: number,
  y: number,
  z: number,
  vx: number,
  fx: number,
  forceOnlyAx: number,
  actualAx: nullable(number),
});
const output = object({
  dtFs: number,
  settings,
  frames: list(
    object({
      frame: number,
      fs: number,
      atoms: list(object({ id: number, k: text, position: point, velocity: point }), 12),
      links: list(object({ id: text, order: number, r: number, energy: number, linked: flag }), 24),
    }),
    123,
  ),
  events: list(object({ frame: number, type: text, text }), 4096),
  truncated: flag,
  groups: list(group, 12),
  study: nullable(study),
  dose: nullable(
    object({
      formula: text,
      molar: number,
      moles: number,
      kg: number,
      force: number,
      ax: number,
      trace: list(object({ elapsedS: number, loads: list(reading, 2, 1) }), 121),
    }),
  ),
  notes: list(text, 30),
});
function run({
  steps,
  preset,
  atoms,
  settings = {},
  stretch,
  dose,
  every = Math.max(1, Math.ceil(steps / 100)),
}) {
  if (atoms && preset) throw new RangeError('请选择预设或自定义原子，二者只能提供一项');
  if (Math.ceil(steps / every) > 120) throw new RangeError('请增大 every，最多返回 120 个采样区间');
  if (stretch?.control != null && !stretch.learn)
    throw new RangeError('设置对照能量时应启用 learn');
  if (stretch?.windowFs != null && !stretch.learn) throw new RangeError('指定观察窗时应启用 learn');
  const need = S.stepsFor(stretch?.windowFs);
  if (stretch && (stretch.at >= steps || (stretch.learn && stretch.at + need > steps)))
    throw new RangeError('干预必须在最后一步前，学习后至少留 ' + need + ' 步实测');
  const w = atoms ? D.blank() : L.scene(preset || 'water');
  if (atoms)
    for (const { k, ...attrs } of atoms) {
      if (attrs.pin && (attrs.vx || attrs.vy || attrs.vz))
        throw new RangeError('固定原子不能设置非零速度');
      D.add(w, k, attrs);
    }
  D.chemistry.configure(w, settings);
  const t = new N.Tape(N.page('分子实验', w)),
    frames = [],
    events = [];
  let truncated = false;
  for (let i = 0; i <= steps; i++) {
    if (i) t.advance();
    if (i === stretch?.at) {
      const { id, work, learn } = stretch;
      let run;
      if (learn) {
        const iter = S.train(t.now, id, work, stretch.control, stretch.windowFs);
        let next = iter.next();
        while (!next.done) next = iter.next();
        run = next.value;
      }
      t.change('施加拉伸', (s) => L.pulse(s, id, work));
      if (learn) t.page.bondStudy = run;
    }
    for (const e of D.frameEvents(t.now)) {
      if (events.length < 4096) events.push({ frame: i, type: e.type, text: e.text });
      else truncated = true;
    }
    if (i % every === 0 || i === steps || i === stretch?.at) {
      frames.push({
        frame: i,
        fs: i / 10,
        atoms: t.now.bodies.map((o) => ({
          id: o.id,
          k: o.k,
          position: P.xyz(o),
          velocity: D.vel(o),
        })),
        links: D.inspectChem(t.now).links.map((p) => ({
          id: p.id,
          order: p.order,
          r: p.r,
          energy: p.E,
          linked: !!p.edge,
        })),
      });
    }
  }
  const groups = L.analyze(t.now).map(
    ({
      ids,
      formula,
      molar,
      bonds,
      angles,
      center,
      velocity,
      internal,
      potential,
      rotor,
      reference,
    }) => ({
      ids,
      formula,
      molar,
      bonds,
      angles,
      center,
      velocity,
      internal,
      potential,
      rotor,
      reference,
    }),
  );
  let sample = null;
  if (dose) {
    const amount = L.dose(
      groups.find((g) => g.ids.includes(dose.id)),
      dose.moles,
    );
    const trace = [],
      span = dose.observeSteps ?? (dose.pair ? 10 : 0);
    if (span) {
      // Continue on a private copy. The endpoint above remains the actual
      // molecular observation even if a later molecular change occurs.
      const sim = structuredClone(t.now);
      const payloads = L.loads(sim, dose.id, dose.moles, dose.force, dose.pair);
      for (let j = 0; j <= span; j++) {
        if (j) D.step(sim);
        trace.push({ elapsedS: j * D.macro.dt, loads: payloads.map((o) => L.loadReading(sim, o)) });
      }
    }
    sample = { ...amount, force: dose.force, ax: dose.force / amount.kg, trace };
  }
  return {
    dtFs: D.DT,
    settings: D.chemistry.params(w),
    frames,
    events,
    truncated,
    groups,
    dose: sample,
    study: t.page.bondStudy
      ? { train: t.page.bondStudy.train, probes: t.page.bondStudy.probes, ...S.report(t) }
      : null,
    notes: [
      '中性原子有效势，几何经校准。键长用 Å，能量用 eV，摩尔质量用 g/mol。取样加速度仅计外力。',
      ...L.summary(t.now),
    ],
  };
}
module.exports = { input, output, run };
