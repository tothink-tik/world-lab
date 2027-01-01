'use strict';
// Rerun all decisions from plain questions. Stored diagnostics are read only
// after integration. Do not use a downloaded result as the numerical input.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const A = require('../src/live-protocol'),
  IO = require('../src/live-protocol-io');
const Planner = require('../src/live-protocol-plan');
const B = require('../src/live-builder'),
  N = require('../src/live-notebook');
const write = process.argv.includes('--write');
const dir = path.join(__dirname, '..', 'examples');
const file = (id) => path.join(dir, 'World-Lab-v0.35-' + id + '.json');
const local = (data) => JSON.parse(JSON.stringify(data));
const put = (id, data) => fs.writeFileSync(file(id), JSON.stringify(data, null, 2) + '\n');
const names = [
  'ion',
  'bath',
  'gate',
  'pull',
  'thermal',
  'particle',
  'feedback',
  'limit',
  'replan',
  'stability',
  'feed',
];
assert.equal(A.examples.length, names.length);
const cases = A.examples.map(([title, question], i) => ({
  id: names[i],
  title,
  question,
  expected: i === 7 ? 'blocked' : 'passed',
  source: 'editor',
}));
function challenge(id, title, question, expected = 'passed', policy = {}) {
  cases.push({ id, title, question, expected, policy, source: 'additional' });
}
challenge(
  'co2',
  '碳离子到 CO₂',
  '用一个碳正离子和一个电子，再加两个氧原子制备 CO2，诱导偶极目标0.01 e·Å',
);
challenge(
  'nh3',
  '氮离子到 NH₃',
  '从一个氮正离子、一个电子和三个氢原子制备 NH3，要求诱导偶极0.008 e·Å。',
);
challenge(
  'methane',
  '碳离子到 CH₄',
  '从一个碳正离子与一个电子和四个氢原子制备 CH4，要求诱导偶极0.011 e·Å。',
);
challenge(
  'water',
  '氧离子到 H₂O',
  '用一个氧正离子、一个电子和两个氢原子制备 H2O，诱导偶极0.013 e·Å。',
);
challenge(
  'hydrogen',
  '电子和质子到氢分子',
  '先在空白场景放一个质子和一个电子，观察2fs，要求氢原子数1，达标即停。然后加入一个氢原子，观察6fs，记录从俘获到成键时差、成键数、指定键长。',
);
challenge(
  'channels',
  '三通道与相对目标',
  '先放一个电子，初速度(0.5,0.08,0) Å/fs，观察2 fs，记录末速度X、末速度Y、末位置X。然后观察3fs，要求末速度Y比上一阶段提高25%，记录末速度X。',
);
challenge(
  'scatter',
  '中子散射',
  '先让中子撞向质子，调节速度 X 0.1 到 0.6 Å/fs，要求散射时间2.5fs，观察6fs。然后记录末速度X，观察2fs。',
);
challenge(
  'extra-gate',
  '第二道光电门',
  '先从空白开始，零重力；小球位置(-1,0,1)m，速度(2,0,0)m/s；观察2秒，要求过门时间1秒。然后加装光电门位置(5,0,1)m，探测半径1m；观察2秒，记录过门时间。',
);
challenge(
  'drop',
  '落地后继续',
  '先让一个小球从3米高处落下，调节重力1到12m/s2，要求落地时间1秒，观察2秒。随后记录最终高度，观察1秒。',
);
challenge(
  'no-power',
  '封闭热浴',
  cases[1].question.replace('允许加装加热器', '禁止加装加热器'),
  'blocked',
);
challenge('locked', '保持仪表接线', cases[2].question, 'blocked', { align: false });
challenge('short', '限制通电时长', cases[8].question.replace('至4fs', '至2fs'), 'blocked');
challenge('drift', '不允许隔热', cases[9].question.replace('，允许自动隔热', ''), 'blocked');
challenge(
  'fixed-feed',
  '保持投料原位',
  cases[10].question.replace('允许调整', '不允许调整'),
  'blocked',
);
challenge('no-repair', '只观察耗散关闭时的俘获', cases[0].question, 'blocked', { repair: false });
challenge(
  'missing',
  '未测温度不可用作反馈',
  '先从空白开始，甲烷，观察5fs，要求成键数4。接着记录末温度比上一阶段升高2 K。最后测量诱导偶极。',
  'blocked',
);

function confirm(r) {
  if (!r.verified) {
    assert.throws(() => IO.scene(r));
    assert.equal(r.stages[r.resolved].status, 'blocked');
    assert.ok(r.stages.slice(r.resolved + 1).every((s) => s.status === 'skipped'));
    return;
  }
  const tape = new N.Tape(N.restore(local(IO.scene(r))));
  assert.equal(tape.page.edits.length, 1);
  assert.equal(tape.now.frame, 0);
  for (const stage of r.stages) {
    assert.equal(stage.from, tape.now.frame);
    while (tape.now.frame < stage.terminal.frame) {
      assert.ok(!tape.now.stop);
      tape.advance();
    }
    assert.deepEqual(local(Planner.snapshot(tape.now)), local(stage.terminal));
    assert.equal(stage.selected.audit.runtime, 'checked');
    assert.ok(stage.checks.every((g) => g.pass));
  }
  assert.equal(tape.now.stop, true);
  assert.equal(tape.now.frame, tape.now.program.end);
}
challenge(
  'auto-water',
  '由原料推导氢与水的交接',
  '用两对质子和电子和一个氧原子合成水分子，要求诱导偶极0.009 e·Å',
);
challenge('auto-h2', '按目标反推俘获与成键', '用两对电子和质子制备氢分子，诱导偶极达到0.004 e·Å');
challenge(
  'infer-motion',
  '提前采集后段所需速度',
  '先放一个电子，初速度(0.46,0.12,0) Å/fs，观察2fs，记录末位置X。然后观察3fs，要求末速度Y比上一阶段提高25%。最后关闭电场，观察2fs，记录末速度Y。',
);
challenge(
  'infer-drop',
  '提前采集后段所需高度',
  '先把小球放在零重力下，初速X 3m/s，观察2秒，测量末位置X。然后在同一场景让它的最终高度比上一步下降0.3米，调节重力0到2，观察1秒。',
);
challenge(
  'all-negative',
  '负向入射与撤场',
  '先放入电子，初速度(−0.5,0,0) Å/fs，观察2fs，记录末速度X。随后施加电场X -0.1 V/Å，观察4fs，记录末速度X。',
);
challenge(
  'supplement',
  '补足缺少的氢核',
  '先放一个氧原子，观察1fs，记录末速率。然后加入一个氢原子制成水分子，观察8fs，允许自动补料。最后调节电场X 0到0.2 V/Å，观察3fs，要求诱导偶极0.01 e·Å，追踪产物H2O，产物数至少1。',
);
challenge(
  'branch',
  '从一个氢原子继续构建',
  '先让一个质子和一个电子形成氢原子，然后形成甲烷，允许补料。',
);
challenge(
  'strict-feed',
  '固定不足的原料',
  '先放一个氧原子，观察1fs，记录末速率。然后加入一个氢原子制成水分子，观察8fs，禁止补料。最后调节电场X 0到0.2 V/Å，观察3fs，要求诱导偶极0.01 e·Å，追踪产物H2O，产物数至少1。',
  'blocked',
);
challenge(
  'strict-measure',
  '只测用户指定的位置',
  '先放一个电子，初速度(0.46,0.12,0) Å/fs，观察2fs，只记录末位置X。然后观察3fs，要求末速度Y比上一阶段提高25%。最后关闭电场，观察2fs，记录末速度Y。',
  'blocked',
);
challenge(
  'trace-h2',
  '从氢原子追踪指定分子',
  '先让两对电子和质子分别生成氢原子，然后让它们形成氢分子，最后施加电场X 0.1 V/Å，观察4 fs，记录诱导偶极。',
);
const runs = [];
for (const { id, title, question, expected, source, policy } of cases) {
  const input = IO.input(question, policy);
  if (write) put(id, input);
  const parsed = IO.read(fs.readFileSync(file(id), 'utf8'));
  assert.deepEqual(parsed, input);
  const result = B.complete(A.run(parsed.question, parsed.policy));
  assert.equal(result.status, expected, title + ' ' + result.stages.map((s) => s.reason).join(' '));
  assert.equal(result.verified, expected === 'passed');
  confirm(result);
  const stages = result.stages.map((s) => {
    const run = s.selected || s.last || s.original;
    const blocked = s.status !== 'passed';
    return {
      stage: s.index,
      status: s.status,
      from: s.from ?? null,
      to: s.terminal?.frame ?? null,
      ...(blocked ? { reason: s.reason } : {}),
      rounds: s.rounds.map((x) => x.status),
      edits: s.rounds.flatMap((x) => x.edits),
      readings: IO.rows(s).map(({ key, unit, initial, final, pass }) => ({
        key,
        unit,
        initial,
        final,
        pass,
      })),
      attempts: IO.trials(s),
      modelProposals: IO.searches(s)
        .flatMap((batch) => batch.rows)
        .filter((x) => x.forecast).length,
      controls: (s.controls || []).map((x) => ({
        key: x.key,
        valid: x.valid,
        passed: x.passed,
        values: x.values,
      })),
      ...(run?.stability && { stability: run.stability }),
      ...(run?.audit.analytic.length && { analytic: run.audit.analytic }),
      ...(run?.audit.peakHeatError != null && { heatErrorJ: run.audit.peakHeatError }),
    };
  });
  runs.push({
    id,
    title,
    source,
    status: result.status,
    verified: result.verified,
    frames: result.frames,
    stages,
  });
  console.log(id, result.status, stages.map((s) => s.rounds.join('→') || s.status).join(' / '));
}
const all = runs.flatMap((r) => r.stages);
const summary = {
  cases: runs.length,
  passed: runs.filter((r) => r.verified).length,
  blocked: runs.filter((r) => !r.verified).length,
  verifiedStages: all.filter((s) => s.status === 'passed').length,
  withdrawals: all.flatMap((s) => s.controls).length,
  attempts: all.reduce((n, s) => n + s.attempts, 0),
  modelProposals: all.reduce((n, s) => n + s.modelProposals, 0),
  frames: runs.reduce((n, r) => n + r.frames, 0),
};
const report = { version: '0.35.1', summary, runs };
if (write) put('checks', report);
const saved = JSON.parse(fs.readFileSync(file('checks'), 'utf8'));
assert.deepEqual(saved.summary, summary);
assert.equal(saved.runs.length, runs.length);
assert.equal(saved.version, report.version);
for (const [i, r] of runs.entries()) {
  const expected = saved.runs[i];
  assert.equal(expected.id, r.id);
  assert.equal(expected.status, r.status);
  assert.equal(expected.stages.length, r.stages.length);
  for (const [j, s] of r.stages.entries()) {
    const v = expected.stages[j];
    for (const key of ['stage', 'status', 'from', 'to', 'rounds', 'attempts', 'modelProposals'])
      assert.deepEqual(v[key], s[key], r.id + ' / ' + j + ' / ' + key);
    assert.equal(v.controls.length, s.controls.length);
    for (const [n, c] of s.controls.entries()) {
      const d = v.controls[n];
      assert.equal(c.key, d.key);
      assert.equal(c.valid, d.valid);
      assert.equal(c.passed, d.passed);
      for (const k of Object.keys(c.values)) near(c.values[k], d.values[k]);
    }
    assert.equal(v.readings.length, s.readings.length);
    for (const [n, c] of s.readings.entries()) {
      const t = v.readings[n];
      assert.equal(c.key, t.key);
      assert.equal(c.pass, t.pass);
      near(c.initial, t.initial);
      near(c.final, t.final);
    }
    if (s.heatErrorJ !== undefined) assert.ok(s.heatErrorJ < 1e-7);
    if (s.stability) assert.equal(s.stability.pass, s.status === 'passed');
    for (const line of s.analytic || []) assert.ok(line.error < 1e-5);
  }
}
function near(actual, reference) {
  if (actual === null || reference === null) assert.equal(actual, reference);
  else assert.ok(Math.abs(actual - reference) < 1e-7 * Math.max(1, Math.abs(reference)));
}
console.log(JSON.stringify(summary));
