'use strict';
// Independent replays of the selected setups, plus an equally budgeted non-adaptive comparison.
// --write regenerates the versioned input fixtures and the compact evidence report.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const B = require('../src/live-builder.js'),
  N = require('../src/live-notebook.js');
const P = require('../src/live-planner.js'),
  S = require('../src/live-search.js');
const I = require('../src/live-intent.js'),
  Q = require('../src/live-questions.js');
const { call } = require('../design/interfaces.cjs');
const write = process.argv.includes('--write');
function fixture(id, data) {
  const name = path.join(__dirname, '..', 'examples', 'World-Lab-v0.33-' + id + '.json');
  if (write) fs.writeFileSync(name, JSON.stringify(data, null, 2) + '\n');
  const saved = JSON.parse(fs.readFileSync(name, 'utf8'));
  assert.deepEqual(saved, JSON.parse(JSON.stringify(data)), id);
  return saved;
}
const brief = (x) => (typeof x === 'number' ? +x.toPrecision(7) : x);
const probes = [
  ['atom', '电子围着质子转动时，半径会不会变大？'],
  ['atom', '想看一对质子电子的轨道'],
  ['pair', '让两颗氢原子从两边往中心靠拢'],
  ['water', '氧原子遇上两颗氢原子能成水吗'],
  ['water', 'H₂O 的 O–H 键长能达到多少？'],
  ['nitrogen', '氮气分子的横向极化受到场强怎样的影响'],
  ['nitrogen', '测一下 N2 在外加场里的诱导偶极'],
  ['methylene', '亚甲基的电偶极对不同键角敏感吗'],
  ['exchange', '如何观察氮原子与羟基之间的三体换键'],
  ['dihydrogen', '想测两个电子两个质子拼成的氢分子的键距'],
  ['drop', '从塔顶放手，球落地要多久才会回弹'],
  ['drop', '同一高度向下扔球，哪个先触地'],
  ['hurdle', '扔球越过一堵矮墙再落在圆圈里'],
  ['hurdle', '想让小球越过挡板，怎样选择出手的角度？'],
  ['duel', '小球迎面相撞之后，如何改变后一个的速度'],
  ['duel', '两颗球对撞可以让初始静止的右球加速吗'],
  ['launch', '把小石子抛出，仰角和滞空时长有关系吗'],
  ['launch', '让石头尽量飞远'],
  ['drive', '四轮小车提高电机转速会打滑吗'],
  ['spring', '请测量弹簧两端振子的周期'],
  ['incline', '球撞到斜板以后怎样运动'],
  ['cart', '小车沿着坡道滑过的水平距离'],
  ['piston', '密闭气体能推动活塞运动多远'],
  ['timing', '用双光电门记录钢球的速率'],
];
const training = new Set(Object.values(I.corpus).flat());
const routes = probes.map(([expected, q]) => {
  assert.ok(!training.has(q));
  const text = Q.normalise(q);
  return {
    question: q,
    expected,
    nearest: I.route(text).top[0]?.key || null,
    selected: P.intent(text).key || null,
  };
});
const count = (field) => routes.filter((r) => r[field] === r.expected).length;
console.log(
  'phrasing probes',
  routes.length,
  'nearest',
  count('nearest'),
  'hybrid',
  count('selected'),
);

const cases = P.examples.map(([, q], i) => [
  ['hurdle', 'lunar', 'duel', 'nitrogen', 'spring', 'water', 'assembly'][i],
  q,
]);
cases.push(
  ['water-refit', '再放开势阱深度 0.2 到 1.8 倍，最多 48 组。'],
  [
    'plane',
    '地球表面倾斜绝对平面11°，高度0.64米，摩擦系数0.12，恢复系数0.74，让1kg小球从2米高处抛出，调整初速度X和Z，使水平位移达到4米。',
  ],
  [
    'five',
    '在地球空气中抛球，速度4到11m/s，仰角20到65度，初始高度0.5到2.5米，半径3到12厘米，质量0.2到1.5千克，落点6.2米，飞行时间1.15秒，最高点不超过3.1米。',
  ],
);
let water = null,
  pages = 0;
const records = [];
for (const [id, question] of cases) {
  const mapping = P.plan(question, id === 'water-refit' ? water : null);
  assert.equal(mapping.review, false);
  const p = fixture(id, mapping.plan);
  const result = call('world_optimize', { presetJson: JSON.stringify(p), action: 'optimize' });
  assert.equal(result.verified, true);
  const r = result.trials[result.winner - 1],
    alt = JSON.parse(result.alternativeJson);
  if (id === 'water') water = alt;
  const baseline = B.complete(S.optimize(p, null, { spaceOnly: true }));
  const bm = baseline.rows[baseline.winner - 1];
  const inputs = [];
  for (const [candidate, row] of [
    [p, result.trials[0]],
    [alt, r],
  ]) {
    const notebook = new N.Tape(
      N.restore(JSON.parse(JSON.stringify({ version: N.version, page: B.build(candidate) }))),
    );
    while (notebook.page.frame < candidate.values.steps && !notebook.now.stop) notebook.advance();
    const y = B.observation(notebook);
    assert.ok(y?.readings, id);
    const read = result.observables.map((m) => y.readings[m.key].value);
    assert.deepEqual(read, row.measured);
    const reopened = new N.Tape(N.restore(JSON.parse(JSON.stringify(N.packet(notebook)))));
    assert.deepEqual(B.observation(reopened), y);
    inputs.push({ inputs: row.params.map(brief), readings: read.map(brief) });
    pages++;
  }
  const record = {
    id,
    question,
    source: id === 'water-refit' ? 'water B' : null,
    variables: p.research.variables.map((v) => v.key),
    observables: result.observables.map((m) => m.key),
    steps: p.values.steps,
    budget: p.research.budget,
    initial: inputs[0],
    chosen: inputs[1],
    candidate: result.winner,
    verified: result.verified,
    feasible: result.feasible,
    adaptive: {
      tested: result.trials.length,
      complete: result.trials.filter((t) => t.complete).length,
      forecasts: result.trials.filter((t) => t.training).length,
      loss: brief(r.loss),
    },
    fixedSequence: {
      tested: baseline.rows.length,
      feasible: baseline.feasible,
      loss: brief(bm?.loss ?? null),
    },
  };
  assert.ok(
    result.trials.some((t) => t.training > 0),
    id,
  );
  if (id === 'water') assert.equal(result.feasible, false);
  else assert.equal(result.feasible, true, id);
  records.push(record);
  console.log(
    id,
    result.feasible ? 'met' : 'residual',
    record.chosen.readings,
    'budget',
    record.budget,
    'loss',
    record.adaptive.loss,
    'fixed',
    record.fixedSequence.loss,
  );
}
assert.equal(records.length, cases.length);
const summary = {
  label:
    'Local simulation and planner regression only. These authored probes do not estimate user-population accuracy.',
  phrasing: {
    size: routes.length,
    nearest: count('nearest'),
    hybrid: count('selected'),
    rows: routes,
  },
  simulation: {
    pages,
    cases: records.length,
    reproduced: records.filter((r) => r.verified).length,
    met: records.filter((r) => r.feasible).length,
    fixedMet: records.filter((r) => r.fixedSequence.feasible).length,
    lowerLoss: records.filter((r) => r.adaptive.loss < r.fixedSequence.loss).length,
    records,
  },
};
fixture('checks', summary);
console.log(
  'verified pages',
  pages,
  'met',
  summary.simulation.met,
  'fixed',
  summary.simulation.fixedMet,
  'lower loss',
  summary.simulation.lowerLoss,
);
