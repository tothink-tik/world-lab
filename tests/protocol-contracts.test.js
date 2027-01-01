'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/live-protocol');
const B = require('../src/live-builder');
const T = require('../src/live-interventions');
const N = require('../src/live-notebook');
const IO = require('../src/live-protocol-io');
const Provider = require('../src/live-plan-provider');
const { call } = require('../design/interfaces.cjs');
const q = (i) => A.examples[i][1];
const run = (s, o) => B.complete(A.run(s, o));
const feedback =
  '先放一个电子，初速度(0.5,0.08,0) Å/fs，观察2 fs，记录末速度X、末速度Y、末位置X。然后观察3fs，要求末速度Y比上一阶段提高25%，记录末速度X。';
const linked =
  '先在空白场景放一个质子和一个电子，观察2fs，要求氢原子数1，达标即停。然后加入一个氢原子，观察6fs，记录从俘获到成键时差、成键数、指定键长。';
test('多通道在同一步采集，前段没有输入目标时也能用实际测值设置下一段目标', () => {
  const r = run(feedback),
    [a, b] = r.stages;
  assert.ok(r.verified, b.reason);
  assert.deepEqual(a.goals, []);
  assert.deepEqual(
    a.checks.map((c) => c.value),
    [0.5, 0.08, 1],
  );
  for (const c of Object.values(a.selected.readings)) assert.equal(c.samples.length, 21);
  assert.equal(b.goals[0].value, 0.1);
  assert.equal(b.selected.readings.velx.value, 0.5);
  assert.equal(b.selected.readings.vely.value, 0.1);
  assert.match(b.notes.join(' '), /0\.08/);
  assert.ok(b.search.rows.some((o) => o.forecast && o.training > 1));
  const changed = run(feedback.replace('0.08', '0.12'));
  assert.equal(changed.stages[1].goals[0].value, 0.15);
});
test('捕获前后的身份跨段衔接，旧事件不能在后续新观察中重复计数', () => {
  const r = run(linked);
  assert.ok(r.verified);
  const [a, b] = r.stages;
  assert.deepEqual(b.selected.audit.link, {
    center: 3,
    partner: 4,
    captureFrame: 5,
    bondFrame: 13,
    delay: 0.8,
  });
  assert.equal(a.terminal.objects[0][0], 3);
  assert.deepEqual(b.action.require, [[3, 'h']]);
  assert.equal(b.action.parts[0].kind, 'h');
  assert.ok(b.selected.events.every((e) => e.frame > a.terminal.frame));
  assert.equal(b.selected.readings.bonds.value, 1);
  assert.ok(b.selected.readings.pairBond.value > 0);
});
test('后续阶段自动安装第二道门，沿用球的真实位置，计时从当前阶段开始', () => {
  const r = run(
    '先从空白开始，零重力；小球位置(-1,0,1)m，速度(2,0,0)m/s；观察2秒，要求过门时间1秒。然后加装光电门位置(5,0,1)m，探测半径1m；观察2秒，记录过门时间。',
  );
  const [a, b] = r.stages;
  assert.ok(r.verified, b.reason);
  assert.equal(a.rounds[0].status, 'addGate');
  assert.deepEqual(b.start.objects[0], a.terminal.objects[0]);
  assert.equal(b.start.objects[0][2], 3);
  assert.equal(b.action.parts[0].kind, 'timer');
  assert.equal(a.selected.value, 1);
  assert.equal(b.selected.value, 1);
});
test('碰撞时间和最大可传递速度互斥时停止，缺测不能写成零或沿用后续结果', () => {
  const r = run(q(7));
  assert.equal(r.verified, false);
  assert.deepEqual(
    r.stages.map((x) => x.status),
    ['blocked', 'skipped'],
  );
  assert.equal(r.resolved, 0);
  assert.match(r.stages[0].rounds[0].evidence[0], /上限为/);
  assert.equal(r.stages[1].selected, undefined);
  assert.equal(r.page, undefined);
  assert.match(IO.report(r), /未完成全部/);
  assert.throws(() => IO.scene(r));
});
test('条件导入只接受问题和权限，缓存读数、轨迹和结论不能绕过复算', () => {
  const r = run(q(6)),
    packet = IO.packet(r);
  const raw = JSON.parse(JSON.stringify(packet));
  raw.result.stages[0].selected.value = 42;
  raw.result.page.edits[0].state.bodies[0].vx = 2.5;
  raw.result.verified = false;
  const input = IO.read(JSON.stringify(raw));
  assert.deepEqual(input, IO.input(q(6)));
  assert.deepEqual(Object.keys(input), ['format', 'question', 'policy']);
  const fresh = run(input.question, input.policy);
  assert.ok(fresh.verified);
  assert.equal(fresh.stages[0].selected.value, 0.5);
  assert.deepEqual(fresh.page, r.page);
  assert.throws(() => IO.read(JSON.stringify({ ...input, answer: 1 })));
  assert.throws(() => IO.read(JSON.stringify({ ...input, policy: { repair: 2 } })));
  assert.throws(() => IO.read(JSON.stringify(IO.scene(r))));
});
test('禁止在干预中注入未来帧、传送坐标、非法材料、错误器材和越界时钟', () => {
  const page = run(q(6)).page,
    seed = page.edits[0].state;
  assert.ok(T.validProgram(seed.program, 'micro'));
  for (const mutate of [
    (p) => (p.end = 3601),
    (p) => (p.commands[1].at = p.commands[0].at),
    (p) => (p.commands[0].at = 0),
    (p) => (p.commands[0].frames = []),
    (p) => (p.commands[0].env.laser = 1),
    (p) => (p.commands[0].require[0] = null),
    (p) => p.commands[0].edit.push([1, 'x', 1]),
    (p) => p.commands[0].edit.push([1, 'massKg', 2]),
    (p) => (p.commands[0].env.field = Infinity),
    (p) => (p.commands[0].tune.bathPower = 900),
    (p) => p.commands[0].links.push([1, 2, 2]),
    (p) => p.commands[0].parts.push({ kind: 'ball', values: {} }),
    (p) => (p.commands[0].pull = { a: 1, b: 1, k: 1, length: 0.6 }),
  ]) {
    const copy = structuredClone(page);
    mutate(copy.edits[0].state.program);
    assert.throws(() => N.validate(copy));
  }
});
test('拒绝混入宏观时钟、未测通道、重复目标、虚构装置和不支持的测量', () => {
  const first = '先放电子，初速X 0.5 Å/fs，观察2 fs，记录末速度 X。然后';
  for (const [text, message] of [
    [first + '加入一个小球，测量末速率', /混用/],
    [first + '要求末速度 X 比第2阶段提高10%，观察2fs', /缺少/],
    [first + '只观察，要求末速度 X 0.7 Å\/fs，末速度 X 0.5 Å\/fs，观察2fs', /重复/],
    [first + '加入一个外星引擎', /未识别/],
    [first + '记录星球颜色', /未识别观测/],
    [first + '观察1fs，允许延长观察至3秒，记录末速度X', /单位/],
    [first + '保持2fs', /明确目标/],
  ]) {
    const r = run(text);
    assert.equal(r.status, 'blocked', text);
    assert.equal(r.resolved, 1, text);
    assert.match(r.stages[1].reason, message);
    assert.throws(() => IO.scene(r));
  }
});
test('可选的模型适配器仅发送问题并返回可编辑阶段，拒绝轨迹、脚本和超长提案', async () => {
  const question = '测量带电粒子经过电场前后的速度变化';
  const draft = {
    stages: [
      '放入电子，速度X 0.5 Å/fs，观察2fs，记录末速度X',
      '电场X 0.1 V/Å，观察2fs，记录末速度X',
    ],
    notes: ['以单个电子为对象'],
  };
  let count = 0;
  const result = await Provider.request(
    {
      endpoint: 'http://localhost:4131/v1/chat/completions',
      model: 'local-test',
      question,
      protocol: true,
    },
    undefined,
    async (url, opts) => {
      count++;
      const body = JSON.parse(opts.body);
      assert.equal(body.messages.length, 2);
      assert.equal(body.messages[1].content, question);
      assert.equal(opts.credentials, 'omit');
      assert.equal(opts.redirect, 'error');
      return new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify(draft) } }] }),
      );
    },
  );
  assert.equal(count, 1);
  assert.deepEqual(result.notes, draft.notes);
  assert.match(result.text, /第2阶段/);
  assert.ok(run(result.text).verified);
  for (const sample of [
    { ...draft, trajectory: [1] },
    { stages: ['<script>'] },
    { stages: ['https://example.org/'] },
    { stages: Array(7).fill('搭建小球') },
    { stages: ['x'.repeat(501)] },
  ]) {
    assert.throws(() => Provider.protocolProposal(JSON.stringify(sample)));
  }
});
test('world_protocol 草案零积分。执行返回连续页、撤回复验、总试算次数和保持核对', () => {
  const draft = call('world_protocol', { question: q(8) });
  assert.equal(draft.frames, 0);
  assert.equal(draft.sceneJson, '');
  assert.equal(draft.stages.length, 2);
  const result = call('world_protocol', { question: q(8), action: 'run' });
  assert.ok(result.verified);
  assert.ok(result.stages[0].attempts > 24 && result.stages[0].attempts <= 32);
  assert.match(result.stages[1].stability[0], /11 \/ 11/);
  assert.ok(result.stages[0].controls.length);
  const page = N.restore(JSON.parse(result.sceneJson));
  assert.equal(page.edits[0].state.program.end, 50);
  assert.equal(IO.read(result.inputJson).question, q(8));
  const blocked = call('world_protocol', { question: q(0), action: 'run', repair: false });
  assert.equal(blocked.sceneJson, '');
  assert.equal(blocked.status, 'blocked');
  assert.throws(() => call('world_protocol', { question: q(0), action: 'deploy' }));
});
