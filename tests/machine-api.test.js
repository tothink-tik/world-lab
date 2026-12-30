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
const incline = require('../examples/World-Lab-v0.18-request.json');
const published = require('../examples/World-Lab-v0.17-request.json');
const electronicRequest = require('../examples/World-Lab-v0.26-request.json');
const pairRequest = require('../examples/World-Lab-v0.27-request.json');
const nitrogenRequest = {
  ...electronicRequest,
  preset: 'nitrogen',
  target: [14, 14],
  reveal: false,
};
const transferRequest = require('../examples/World-Lab-v0.25-request.json');
const isotopeRequest = require('../examples/World-Lab-v0.23-request.json');
const calibrationRequest = require('../examples/World-Lab-v0.24-request.json');
const spectrumRequest = require('../examples/World-Lab-v0.22-request.json');
const exchangeRequest = require('../examples/World-Lab-v0.22-exchange-request.json');
const waterStretch = require('../examples/World-Lab-v0.21-request.json');
const oxygenStretch = require('../examples/World-Lab-v0.21-oxygen-request.json');
const pairedLoads = require('../examples/World-Lab-v0.21-loads-request.json');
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
test('world_contact 重现斜面、换条件、导入观测和表格材料，拒绝无效的组合', () => {
  const r = call('world_contact', incline);
  near(r.fit.e, 0.74);
  near(r.fit.mu, Math.sqrt(0.11 * 0.18));
  near(r.measured.mean, 0.00800371189612113);
  const q = call('world_contact', { ...incline, condition: 'pass' });
  near(q.measured.free, 0);
  assert.ok(q.measured.mean > 5);
  assert.deepEqual(r.training, q.training);
  const material = {
    field: 'rho',
    data: Array.from({ length: 9 }, (_, x) => ({ x, y: 1 - 0.03 * x })),
    unitX: '°C',
    unitY: 'g/cm³',
    x: '温度',
    y: '密度',
    source: '假设',
    query: 4,
  };
  const a = call('world_contact', {
    ...incline,
    material,
    reference: {
      source: '测试',
      data: [
        [1, 0.75],
        [2, 1, 0, 1.4, 0.85, 0.23],
      ],
    },
  });
  near(a.material.value, 880);
  near(a.reference.normal, 0.045);
  const b = call('world_contact', {
    ...incline,
    run: 'trial',
    trial: { u: 2, t: 3, s: 1, angle: 24 },
  });
  near(b.measured.mean, 0);
  const short = call('world_contact', {
    ...incline,
    budget: 3,
    plane: { mu: 1 },
    ball: { ...incline.ball, mu: 1 },
  });
  assert.equal(short.fit.complete, false);
  assert.equal(short.measured, undefined);
  for (const patch of [
    { budget: 2 },
    { run: 'trial' },
    { material: { ...material, unitY: 'kPa' } },
    { reference: { source: 'a', data: [[3, 4, 5]] } },
    { condition: 'other' },
    { mode: 'bad' },
  ])
    assert.throws(() => call('world_contact', { ...incline, ...patch }));
});
test('MCP stdio 实际握手后连续运行电机、气体学习与接触辨识，错误参数独立返回', () => {
  const requests = [
    ['world_macro', { ...motor, steps: 4 }],
    ['world_discover', { kind: 'gas', scene: gas }],
    ['world_discover', published],
    ['world_isotope', isotopeRequest],
    ['world_isotope', calibrationRequest],
    ['world_setup', { question: '真空中从 2 米高处释放小球，目标反弹高度 1 米', action: 'optimize' }],
    ['world_optimize', { question: '小球落下，释放高度1到4米，恢复系数0.1到0.9，落地时间0.7秒，反弹高度1米。', action:'optimize',budget:15 }],
    ['world_isotope', transferRequest],
    ['world_isotope', electronicRequest],
    ['world_isotope', nitrogenRequest],
    ['world_isotope', pairRequest],
    ['world_structure', spectrumRequest],
    ['world_structure', exchangeRequest],
    ['world_chemistry', waterStretch],
    ['world_chemistry', oxygenStretch],
    ['world_chemistry', pairedLoads],
    ['world_chain', { preset: 'fall', steps: 12, profile: 'audit', resolution: 0.0001, target: 2 }],
    ['world_chain', { steps: 4, change: { kind: 'move', id: 10, value: 1.2, at: 1 } }],
    ['world_contact', incline],
    ['world_contact', { ...incline, condition: 'pass' }],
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
    msg(2 + requests.length, 'tools/call', { name: 'world_macro', arguments: { steps: 4 } }),
  ];
  const child = spawnSync(process.execPath, [join(__dirname, '../design/bridge.cjs'), '--stdio'], {
    encoding: 'utf8',
    input: lines.map((v) => JSON.stringify(v)).join('\n') + '\n',
    // Includes the angle scan, the N₂ tensor and independent singlet solvers.
    timeout: 150000,
    maxBuffer: 4 * 1024 * 1024,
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
  assert.equal(data[requests.length + 1].isError, true);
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
  // Each response is followed by a CPU-bound independent simulation on
  // the same event loop. Avoid racing a pooled socket's idle timeout while
  // computing the expected result. Exercise a fresh authenticated request.
  const post = (path, data) =>
    fetch(url + path, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + secret,
        'Content-Type': 'application/json',
        Connection: 'close',
      },
      body: JSON.stringify(data),
    });
  for (const [path, args] of [
    ['setup', { question: '地球和月球上，小球从2米落下谁先落地', action: 'compare' }],
    ['optimize', { question: '真空中抛球，速度4到9m/s，仰角15到70度，要求落点5米，飞行时间1秒。',action:'optimize',budget:16 }],
    ['isotope', isotopeRequest],
    ['isotope', calibrationRequest],
    ['isotope', transferRequest],
    ['isotope', electronicRequest],
    ['isotope', nitrogenRequest],
    ['isotope', pairRequest],
    ['structure', spectrumRequest],
    ['structure', exchangeRequest],
    ['chemistry', waterStretch],
    ['chemistry', oxygenStretch],
    ['chemistry', pairedLoads],
    ['macro', { ...gas, steps: 7 }],
    ['discover', { kind: 'flight', scene: gas, trajectorySteps: 12 }],
    ['discover', published],
    [
      'chain',
      {
        preset: 'fall',
        steps: 12,
        profile: 'audit',
        resolution: 0.001,
        external: {
          source: '复查输入',
          kind: 'reference',
          target: 1,
          csv: 't_s,z_m\n0.32,0.71',
          interpolation: 'hermite',
        },
      },
    ],
    ['chain', { steps: 4, change: { kind: 'detach', id: 0 } }],
    ['contact', incline],
    ['contact', { ...incline, condition: 'pass' }],
  ]) {
    const response = await post(path, args);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), clean(call('world_' + path, args)));
  }
  assert.equal((await post('chemistry', { ...oxygenStretch, steps: 181 })).status, 422);
  const contaminated = {
    ...electronicRequest,
    probe: { moments: [{ formula: 'CH2', dipole: 1 }] },
  };
  assert.ok((await post('isotope', contaminated)).status >= 400);
  assert.ok((await post('discover', { kind: 'gas', scene: {} })).status >= 400);
});
