'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const S = require('./domain.js');
const E = require('./engine.js');
const { call, artifacts } = require('./interfaces.cjs');
const { server, session, protocolVersion } = require('./bridge.cjs');
const flow = (i = 0) => structuredClone(S.presets[i]);
const withSteps = (...kinds) => ({ ...flow(), steps: kinds.map((k) => S.stepOf(k)) });
const json = (v) => JSON.parse(JSON.stringify(v));
test('草稿可空，运行前必须写问题并添加步骤', () => {
  assert.equal(S.check(S.draft, S.blank()), '');
  assert.equal(call('world_validate', { workflow: S.blank() }).valid, false);
  assert.throws(() => E.run(S.blank()), RangeError);
  assert.throws(() => E.run(withSteps()), RangeError);
});
test('4 份内置流程可执行，修改副本不改变模板', () => {
  const result = call('world_templates', {});
  assert.equal(result.templates.length, 4);
  for (const workflow of result.templates) {
    assert.equal(call('world_validate', { workflow }).valid, true);
    assert.deepEqual(call('world_run', { workflow }), E.run(workflow));
  }
  result.templates[0].scene.speed = 0.321;
  assert.equal(S.presets[0].scene.speed, 0.085);
});
test('禁止先模拟后预测、缺失依赖、重复步骤、提前总结', () => {
  for (const steps of [
    ['simulate', 'predict'],
    ['simulate', 'verify'],
    ['verify'],
    ['predict', 'predict'],
    ['summary', 'simulate'],
    ['simulate', 'summary', 'reality'],
  ]) {
    assert.throws(() => E.run(withSteps(...steps)), RangeError);
  }
  const f = flow();
  f.steps = f.steps.filter((x) => x.kind !== 'verify');
  assert.match(S.problems(f)[0], /核验预测/);
});
test('按类型和范围拒绝错误的输入及外部命令', () => {
  for (const scene of [
    { speed: Infinity },
    { speed: 0.51 },
    { damping: -1 },
    { strength: '1' },
    { barrier: 1 },
    { url: 'x' },
  ]) {
    assert.throws(() => E.predict({ ...S.base, ...scene }), RangeError);
  }
  const f = flow();
  f.steps[0] = { kind: 'eval', script: 'invalid' };
  assert.throws(() => call('world_run', { workflow: f }), RangeError);
  assert.throws(
    () => call('world_predict', { scene: { ...S.base }, command: 'anything' }),
    RangeError,
  );
  assert.throws(() => call('missing', {}), RangeError);
});
test('单变量对照独立计算，重跑保持数值，历史快照不会随输入改变', () => {
  const f = flow(1),
    r = E.run(f);
  assert.equal(r.simulate.result, 'bound');
  assert.equal(r.change.result, 'scattered');
  assert.deepEqual(E.run(f), r);
  f.scene.speed = 0.3;
  assert.equal(r.workflow.scene.speed, 0.085);
  assert.throws(() => E.run(f), /相同/);
  f.steps[2].value = true;
  assert.throws(() => E.run(f), /类型/);
});
test('预测入口独立，阈值只改变首次达到时刻', () => {
  const f = flow(),
    r = E.run(f);
  assert.equal(r.predict.distanceA.length, 401);
  assert.deepEqual(call('world_predict', { scene: S.base }).distanceA, r.predict.distanceA);
  assert.equal(r.verify.firstFs, null);
  f.steps[2].threshold = 0.001;
  const z = E.run(f);
  assert.ok(z.verify.firstFs > 0);
  assert.equal(z.verify.mae, r.verify.mae);
  const only = E.run(withSteps('predict'));
  assert.ok(!only.simulate && !only.summary);
});
test('现实比较使用势能曲率，校准量不计作精度', () => {
  const f = flow(3);
  const x = E.run(f).reality;
  assert.equal(x.state, 'estimate');
  assert.equal(x.equilibrium.state, 'calibration');
  assert.ok(Math.abs(x.calculated - 4234.59) < 0.01);
  assert.ok(Math.abs(x.percent + 3.786) < 0.001);
  f.scene.strength = 1.1;
  const altered = E.run(f).reality;
  assert.equal(altered.state, 'custom');
  assert.ok(Math.abs(altered.calculated / x.calculated - Math.sqrt(1.1)) < 1e-8);
  assert.ok(altered.worldShift > 0);
});
test('隔离和高速分离时不虚构分子观测量', () => {
  for (const change of [{ barrier: true }, { speed: 0.3 }]) {
    const f = flow(3);
    Object.assign(f.scene, change);
    const x = E.run(f).reality;
    assert.equal(x.state, 'unavailable');
    assert.equal(x.percent, null);
    assert.equal(x.delta, null);
    assert.equal(x.calculated, null);
  }
});
test('条件跳过要有记录，未运行的建议不能进入总结', () => {
  const f = withSteps('simulate', 'analyze', 'summary');
  f.steps[1].when = 'unbound';
  const r = E.run(f);
  assert.equal(r.trace[1].state, 'skipped');
  assert.ok(!r.analyze && !r.adviceRequest && !r.summary.hypothesis);
});
test('观察期内暂未判定时，禁止进入已明确失败的分支', () => {
  const f = withSteps('simulate', 'analyze', 'summary');
  f.scene.speed = 0.233;
  f.steps[1].when = 'unbound';
  const r = E.run(f);
  assert.equal(r.simulate.result, 'pending');
  assert.equal(r.trace[1].state, 'skipped');
});
test('外部 AI 只接收已生成的摘要，响应需引用实际证据且不改写报告', async () => {
  const r = E.run(flow()),
    before = structuredClone(r);
  const note = { hypothesis: '假设', evidence: ['simulate'], nextTest: '改变速度' };
  const result = await E.requestAdvice(r, async (p) => {
    assert.equal(p.observations.length, 4);
    assert.ok(!JSON.stringify(p).includes('distanceA'));
    p.scene.speed = 0;
    return note;
  });
  assert.deepEqual(result, note);
  assert.deepEqual(r, before);
  await assert.rejects(
    E.requestAdvice(r, async () => ({ ...note, evidence: ['change'] })),
    RangeError,
  );
  await assert.rejects(
    E.requestAdvice(r, async () => ({ ...note, command: 'write' })),
    RangeError,
  );
  await assert.rejects(
    E.requestAdvice(r, async () => note, AbortSignal.abort()),
    { name: 'AbortError' },
  );
});
test('接口文档与实际工具定义一致', () => {
  for (const [name, definition] of Object.entries(artifacts())) {
    assert.deepEqual(
      JSON.parse(readFileSync(join(__dirname, 'contracts', name), 'utf8')),
      definition,
    );
  }
});

const msg = (id, method, params = {}) => ({ jsonrpc: '2.0', id, method, params });
const handshake = msg(1, 'initialize', {
  protocolVersion,
  capabilities: {},
  clientInfo: { name: 'check', version: '1' },
});
const ready = { jsonrpc: '2.0', method: 'notifications/initialized' };
test('MCP 握手与错误边界', () => {
  const send = session();
  assert.ok(send(msg(1, 'tools/list')).error);
  const initialized = send(handshake).result;
  assert.equal(initialized.protocolVersion, protocolVersion);
  assert.equal(initialized.serverInfo.version, require('./contracts/openapi.json').info.version);
  assert.equal(send(ready), undefined);
  const exposed = send(msg(2, 'tools/list')).result.tools.map((tool) => tool.name);
  assert.deepEqual(
    exposed.sort(),
    [
      'world_chain',
      'world_isotope',
      'world_reference',
      'world_setup',
      'world_protocol',
      'world_optimize',
      'world_structure',
      'world_chemistry',
      'world_contact',
      'world_macro',
      'world_discover',
      'world_model',
      'world_integrate',
      'world_inquire',
      'world_particle',
      'world_observe',
      'world_templates',
      'world_validate',
      'world_predict',
      'world_run',
      'world_study',
    ].sort(),
  );
  const research = send(
    msg(13, 'tools/call', {
      name: 'world_inquire',
      arguments: require('../src/inquiry.js').presets.thermal,
    }),
  );
  assert.equal(research.result.structuredContent.predictions[0].reference, 29.624);
  const electron = send(msg(7, 'tools/call', { name: 'world_particle', arguments: { kind: 'e' } }));
  assert.equal(electron.result.structuredContent.kind, 'e');
  const measured = send(
    msg(8, 'tools/call', {
      name: 'world_observe',
      arguments: { objects: [{ k: 'p', x: 0, y: 0, z: 1 }], index: 0, bzTesla: 1 },
    }),
  );
  assert.equal(measured.result.structuredContent.larmorMHz, 42.577478461);
  const fitted = send(
    msg(6, 'tools/call', { name: 'world_study', arguments: { scene: S.base, lo: 0, hi: 0.4 } }),
  );
  assert.equal(fitted.result.structuredContent.validation.length, 16);
  assert.equal(send(msg(3, 'tools/call', { name: 'unknown' })).error.code, -32602);
  assert.equal(
    send(msg(4, 'tools/call', { name: 'world_predict', arguments: {} })).result.isError,
    true,
  );
  assert.equal(
    send(msg(5, 'tools/call', { name: 'world_validate', arguments: { workflow: S.blank() } }))
      .result.structuredContent.valid,
    false,
  );
});
test('MCP 真实标准输入输出只返回 JSON-RPC，和内核一致', () => {
  const input = [
    handshake,
    ready,
    msg(2, 'tools/list'),
    msg(7, 'tools/call', { name: 'world_model', arguments: { id: 'C07', x: 10 } }),
    msg(8, 'tools/call', {
      name: 'world_integrate',
      arguments: { rows: 'p,0,0,1.25\ne,.529,0,1.25', steps: 10, follow: '2' },
    }),
    msg(3, 'tools/call', { name: 'world_run', arguments: { workflow: flow(2) } }),
  ];
  const out = spawnSync(process.execPath, [join(__dirname, 'bridge.cjs'), '--stdio'], {
    input: input.map((v) => JSON.stringify(v)).join('\n') + '\n',
    encoding: 'utf8',
    // Bound the complete child startup and JSON-RPC round trip. This is
    // a protocol test and can run beside the CPU-heavy electronic solver.
    timeout: 30000,
  });
  assert.ifError(out.error);
  assert.equal(out.status, 0, out.stderr);
  const lines = out.stdout
    .trim()
    .split('\n')
    .map((v) => JSON.parse(v));
  assert.deepEqual(
    lines.map((t) => t.id),
    [1, 2, 7, 8, 3],
  );
  assert.equal(lines[2].result.structuredContent.value, 10 * Math.exp(-1));
  assert.equal(lines[3].result.structuredContent.frames[10].partner, '1');
  const r = lines.at(-1).result;
  assert.equal(r.isError, false);
  assert.deepEqual(r.structuredContent, json(E.run(flow(2))));
  assert.deepEqual(JSON.parse(r.content[0].text), r.structuredContent);
});
test('本机 HTTP 仅接受鉴权请求，检查长度和来源，接口传输结果与内核一致', async (t) => {
  assert.throws(() => server('short'));
  const secret = randomBytes(32).toString('hex');
  const s = server(secret);
  s.listen(0, '127.0.0.1');
  await once(s, 'listening');
  t.after(() => {
    s.closeAllConnections();
    s.close();
  });
  const url = 'http://127.0.0.1:' + s.address().port + '/v1/';
  const h = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + secret };
  const post = (path, data, headers = h) =>
    fetch(url + path, { method: 'POST', body: JSON.stringify(data), headers });
  assert.equal((await fetch(url + 'templates')).status, 401);
  assert.equal((await post('predict', { scene: S.base }, { ...h, Origin: 'null' })).status, 403);
  assert.equal((await post('run', { workflow: S.blank() })).status, 422);
  assert.equal(
    (await post('run', { workflow: flow() }, { ...h, 'Content-Type': 'text/plain' })).status,
    415,
  );
  assert.equal((await post('run', { text: 'a'.repeat(65537) })).status, 413);
  assert.equal((await post('file', {})).status, 404);
  assert.deepEqual(await (await fetch(url + 'templates', { headers: h })).json(), {
    templates: S.presets,
  });
  for (const [name, args] of [
    ['validate', { workflow: flow() }],
    ['predict', { scene: S.base }],
    ['run', { workflow: flow() }],
    ['study', { scene: S.base, lo: 0, hi: 0.4 }],
    ['particle', { kind: 'p' }],
    ['model', { id: 'C07', x: 8, params: { initial: 15, rate: 0.2 } }],
    ['macro', { steps: 5, balls: [{ x: 0, y: 0, z: 5, massKg: 1 }] }],
    ['integrate', { rows: 'p,0,0,1.25\ne,.529,0,1.25', steps: 10, follow: '2' }],
    ['inquire', require('../src/inquiry.js').presets.e],
    ['discover', { kind: 'thermal', n: 7 }],
    ['observe', { objects: [{ k: 'e', x: 0, y: 0, z: 1 }], index: 0, bzTesla: 0 }],
  ]) {
    const out = await post(name, args);
    assert.equal(out.status, 200);
    assert.deepEqual(await out.json(), json(call('world_' + name, args)));
  }
});
