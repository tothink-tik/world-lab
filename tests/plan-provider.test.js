'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const L = require('../src/live-plan-provider.js');
const B = require('../src/live-builder.js');
const S = require('../src/live-search.js');
const data = {
  kit: 'launch',
  settings: { mass: 0.4, radius: 0.1, pitch: 36, speed: 7, air: 1.225, windX: -1 },
  parts: [{ kind: 'timer', values: { x: 2, z: 1.2, rad: 3 } }],
  variables: [
    { key: 'speed', min: 4, max: 9 },
    { key: 'pitch', min: 20, max: 60 },
  ],
  goals: [
    { key: 'range', op: 'target', value: 6 },
    { key: 'landing', op: 'target', value: 1.1 },
  ],
  budget: 24,
};
const params = {
  endpoint: 'http://localhost:8123/v1/chat/completions',
  model: 'local-test',
  key: 'test-only',
  question: '用投掷的球考察场地',
};
test('语言模型只能提出参数，过门与落点必须在本地模拟', () => {
  const raw = {
    choices: [
      { message: { content: '\x60\x60\x60json\n' + JSON.stringify(data) + '\n\x60\x60\x60' } },
    ],
  };
  const r = L.proposal(raw);
  assert.equal(r.plan.values.pitch, 36);
  assert.equal(r.plan.parts[0].kind, 'timer');
  assert.equal(r.review, false);
  const result = B.complete(S.optimize(r.plan));
  assert.ok(result.verified && result.feasible);
  assert.ok(result.alternative.events.some((e) => e.text.includes('过门')));
  const broad = L.proposal({ ...data, settings: { ...data.settings, radius: 0.2 } });
  const limited = B.complete(S.optimize(broad.plan));
  assert.equal(limited.feasible, false);
  assert.ok(limited.verified && limited.checks.some((c) => !c.pass));
  const q = L.proposal(data, '质量500g的小球抛出，飞行时间1.5秒，射程4米。');
  assert.equal(q.review, true);
  assert.ok(q.notes.some((x) => x.includes('质量')));
});
test('拒绝未知装置、可执行字段、注入结果、越界、超预算和非法器材', () => {
  for (const raw of [
    { ...data, kit: '__proto__' },
    { ...data, trajectory: [1, 2, 3] },
    { ...data, settings: { ...data.settings, speed: 112 } },
    { ...data, settings: JSON.parse('{"__proto__":{}}') },
    { ...data, goals: [{ key: 'range', op: 'target' }] },
    { ...data, goals: [{ key: 'range', op: 'target', value: 6, prediction: 6 }] },
    { ...data, variables: [{ key: 'constructor', min: 0, max: 1 }] },
    { ...data, parts: [{ kind: 'script', values: {} }] },
    { ...data, parts: [{ kind: 'ball', values: { eval: 1 } }] },
    { ...data, budget: 97 },
    'no json',
    { notes: ['模型不支持'] },
  ])
    assert.throws(() => L.proposal(raw));
});
test('只有显式请求访问自选模型，重定向与浏览器凭据关闭，密钥不进提问和实验数据', async () => {
  const ctl = new AbortController();
  const reply = async (url, options) => {
    assert.equal(url, params.endpoint);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.headers.Authorization, 'Bearer test-only');
    assert.ok(!options.body.includes(params.key));
    const envelope = JSON.parse(options.body);
    assert.equal(envelope.messages.length, 2);
    assert.equal(envelope.messages[1].content, params.question);
    assert.match(envelope.messages[0].content, /hurdle/);
    return new Response(
      JSON.stringify({ choices: [{ message: { content: JSON.stringify(data) } }] }),
    );
  };
  const answer = await L.request(params, ctl.signal, reply);
  assert.ok(!JSON.stringify(answer).includes(params.key));
  assert.equal(answer.plan.kit, 'launch');
  for (const endpoint of [
    'http://example.org',
    'https://foo:bar@example.org',
    'file:///test',
    'https://example.org/?token=x',
    'javascript:alert(1)',
  ]) {
    let sent = false;
    await assert.rejects(
      L.request({ ...params, endpoint }, ctl.signal, async () => {
        sent = true;
      }),
    );
    assert.equal(sent, false);
  }
  await assert.rejects(L.request(params, ctl.signal, async () => new Response('x'.repeat(65537))));
  ctl.abort();
  await assert.rejects(L.request(params, ctl.signal, reply), /停止/);
});
