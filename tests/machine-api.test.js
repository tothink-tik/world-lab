'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path'),
  { randomBytes } = require('node:crypto'),
  { once } = require('node:events');
const { server, protocolVersion } = require('../design/bridge.cjs');
const { call } = require('../design/interfaces.cjs');
const D = require('../src/live-dynamics'),
  A = require('../src/live-discovery');
const { buildScene } = require('../design/machines.cjs');
const near = (a, b, t = 1e-9) => assert.ok(Math.abs(a - b) < t, a + ' != ' + b);
const published = require('../examples/World-Lab-v0.17-request.json');
const clean = (a) => JSON.parse(JSON.stringify(a));
const gas = {
  rigids: [{ kind: 'box', x: 0, y: 0, z: 1, massKg: 2.4 }],
  cells: [{ species: 'H2', amount: 33, piston: { load: 1 } }],
  meters: [{ subject: 2, channel: 'pressure', threshold: 132, edge: 'falling' }],
};
const motor = {
  rigids: [
    { kind: 'box', x: 0, y: 0, z: 1, pin: true },
    { kind: 'wheel', x: 0, y: -0.45, z: 1 },
  ],
  hinges: [{ a: 1, b: 2, speed: 5, limit: 1 }],
  meters: [{ subject: 2, channel: 'rate', threshold: 3 }],
};
test('world_macro 与实时内核逐帧一致，返回气样、活塞做功、仪表越阈和轴速', () => {
  for (const scene of [gas, motor]) {
    const baseline = structuredClone(scene);
    const out = call('world_macro', { ...scene, steps: 12 });
    assert.deepEqual(scene, baseline);
    const { w } = buildScene(scene);
    assert.equal(out.frames.length, 13);
    for (const [i, f] of out.frames.entries()) {
      if (i) D.step(w);
      near(f.seconds, i * D.macro.dt);
      const meter = f.meters[0];
      assert.equal(meter.samples, i);
      assert.equal(meter.reading, w.bodies.at(-1).reading ?? null);
      if (scene === gas) {
        const c = f.cells[0],
          p = f.pistons[0];
        near(c.pressure, (0.033 * D.gasConstants.R * c.temperature) / c.volume);
        near(c.volume, 0.5 + p.x * 0.5);
        near(p.alignment, 0);
        near(p.work, p.gasWork - p.backWork);
      } else {
        near(f.hinges[0].error, 0);
        if (i === 12) near(meter.reading, 5);
      }
    }
    assert.equal(out.frames.at(-1).meters[0].crossings, 1);
  }
});
test('world_macro 可独立使用气室、混合体和加速度计，编号按球、刚体、气室排列', () => {
  const eq = call('world_macro', {
    steps: 3,
    cells: [{ species: 'H2', amount: 18.4, volume: 5.11, temperature: 402 }],
  });
  near(eq.frames[3].cells[0].pressure, (0.0184 * D.gasConstants.R * 402) / 5.11);
  const scene = {
    balls: [{ x: -5, y: 0, z: 2, massKg: 2 }],
    rigids: [{ kind: 'box', x: 3, y: 0, z: 1, massKg: 5, fz: 16 }],
    cells: [{ species: 'H2', amount: 34, water: 0.3 }],
    meters: [
      { subject: 2, channel: 'az' },
      { subject: 3, channel: 'liquid' },
    ],
  };
  const f = call('world_macro', { ...scene, steps: 1 }).frames[1];
  assert.deepEqual([f.balls[0].id, f.rigids[0].id, f.cells[0].id], [1, 2, 3]);
  near(f.meters[0].reading, -9.81 + 16 / 5);
  near(f.meters[1].reading, f.cells[0].liquid);
});
test('拒绝越界器材、未支持物种、气液温度冲突、重复约束及错误传感器目标', () => {
  const invalid = [
    {},
    { ...gas, cells: [{ species: 'O2', amount: 10 }] },
    { cells: [{ species: 'H2', amount: 30, temperature: 310, water: 1 }] },
    { ...gas, cells: [{ ...gas.cells[0], piston: { load: 1, stroke: 0.2, x: 0.8 } }] },
    { ...gas, cells: [...gas.cells, ...gas.cells] },
    { ...motor, hinges: [...motor.hinges, ...motor.hinges] },
    { ...motor, hinges: [{ a: 1, b: 2, axis: { x: 0, y: 0, z: 0 } }] },
    { ...motor, meters: [{ subject: 2, channel: 'temperature' }] },
    { ...motor, meters: [{ subject: 1, channel: 'rate', reference: 44 }] },
    { ...motor, rigids: Array(12).fill(motor.rigids[0]), balls: [{ x: 0, y: 0, z: 3, massKg: 1 }] },
    { rigids: [{ kind: 'box', x: 0, y: 0, z: 1, pin: true, vx: 2 }] },
  ];
  for (const bad of invalid)
    assert.throws(() => call('world_macro', { ...bad, steps: 1 }), JSON.stringify(bad));
});
test('world_discover 接受单条独立对照，可回用训练集并核对物理单位和可选轨迹', () => {
  const opts = {
    kind: 'flight',
    scene: gas,
    trajectorySteps: 8,
    reference: [{ x: 0, y: -9.83 }],
    query: 2,
  };
  const a = call('world_discover', opts);
  near(a.estimates.massKg, 2.4);
  near(a.estimates.gravity, 9.81);
  near(a.referenceMetrics.mae, 0.02);
  near(a.query.predicted, 2 / 2.4 - 9.81);
  assert.equal(a.trajectory.length, 9);
  near(a.trajectory[8].velocity.z, -9.81 * 0.4);
  const b = call('world_discover', { ...opts, reuse: a.reuse, n: 3 });
  assert.equal(b.reused, 7);
  assert.equal(b.reuse.training.length, 10);
  const c = call('world_discover', { kind: 'gas', scene: gas });
  near(c.estimates.amount, 33);
  near(call('world_discover', { kind: 'gas', scene: gas, reuse: c.reuse }).estimates.amount, 33);
  assert.throws(() => call('world_discover', { ...opts, reuse: c.reuse }));
  assert.throws(() => call('world_discover', { kind: 'thermal', trajectorySteps: 4 }));
  assert.throws(() => call('world_discover', { kind: 'thermal', workflow: ['test'] }));
  assert.throws(() => call('world_discover', { kind: 'table', data: [{ x: 0, y: 0 }] }));
});
test('自定数值性质通过 API 查询，分批选点与学习界面的训练和报告一致', () => {
  const opts = {
    kind: 'table',
    data: Array.from({ length: 13 }, (_, x) => ({ x, y: 7 + 3 * x })),
    unitX: 'kPa',
    unitY: 'mm',
    source: '校准输入',
    workflow: A.templates.refine,
    query: 2.1,
    n: 4,
  };
  const r = call('world_discover', opts);
  const direct = A.run(D.blank(), opts);
  assert.deepEqual(r.model, direct.fit.model);
  assert.deepEqual(r.metrics, direct.metrics);
  near(r.query.predicted, 13.3);
  assert.equal(r.reuse.training.length, 8);
  assert.equal(r.report, A.report(direct));
});
test('MCP stdio 实际握手后连续运行电机和气体学习，错误参数独立返回', () => {
  const requests = [
    ['world_macro', { ...motor, steps: 4 }],
    ['world_discover', { kind: 'gas', scene: gas }],
    ['world_discover', published],
  ];
  const msg = (id, method, params) => ({ jsonrpc: '2.0', id, method, params });
  const lines = [
    msg(1, 'initialize', {
      protocolVersion,
      capabilities: {},
      clientInfo: { name: 'test', version: '1' },
    }),
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    ...requests.map(([name, args], i) => msg(i + 2, 'tools/call', { name, arguments: args })),
    msg(5, 'tools/call', { name: 'world_macro', arguments: { steps: 4 } }),
  ];
  const child = spawnSync(process.execPath, [join(__dirname, '../design/bridge.cjs'), '--stdio'], {
    encoding: 'utf8',
    input: lines.map((v) => JSON.stringify(v)).join('\n') + '\n',
    timeout: 10000,
    windowsHide: true,
  });
  assert.equal(child.status, 0, child.stderr);
  const data = child.stdout
    .trim()
    .split('\n')
    .map((s) => JSON.parse(s).result);
  for (const [i, [name, args]] of requests.entries()) {
    assert.equal(data[i + 1].isError, false);
    assert.deepEqual(data[i + 1].structuredContent, clean(call(name, args)));
  }
  assert.equal(data[4].isError, true);
});
test('鉴权 HTTP 实际传输气缸和学习请求，结果与工具调用一致', async (t) => {
  const secret = randomBytes(32).toString('hex'),
    listener = server(secret);
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  t.after(() => {
    listener.closeAllConnections();
    listener.close();
  });
  const url = 'http://127.0.0.1:' + listener.address().port + '/v1/';
  const post = (path, data) =>
    fetch(url + path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  for (const [path, args] of [
    ['macro', { ...gas, steps: 7 }],
    ['discover', { kind: 'flight', scene: gas, trajectorySteps: 12 }],
    ['discover', published],
  ]) {
    const response = await post(path, args);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), clean(call('world_' + path, args)));
  }
  assert.ok((await post('discover', { kind: 'gas', scene: {} })).status >= 400);
});
