'use strict';
// Rebuild public examples only from the live solver. No DOM, account or browser
// storage is read. In normal mode even the generated files are read-only.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js'),
  C = require('../src/live-controls.js');
const N = require('../src/live-notebook.js'),
  A = require('../src/live-discovery.js');
const R = require('../src/live-rebound.js'),
  M = require('../src/live-measure.js');
const { call } = require('../design/interfaces.cjs');
const root = path.resolve(__dirname, '..');
const prefix = 'examples/World-Lab-v0.17-';
const titles = {
  drive: '四轮驱动与打滑',
  spin: '偏心撞击与自转',
  piston: '氢气推动活塞',
  forecast: '落体预测与反弹',
};
const stringify = (obj) => JSON.stringify(obj, null, 2) + '\n';
const fmt = (v, d = 5) => (Number.isFinite(v) ? String(+v.toFixed(d)) : '—');
const near = (x, y, tol = 1e-8) => assert.ok(Math.abs(x - y) <= tol, x + ' vs ' + y);
const until = (t, f) => {
  while (t.now.frame < f) {
    t.advance();
    assert.ok(!t.now.solverLimited && !t.now.eventLimit, '数值预算不足');
  }
};
function tape(k, w) {
  const p = N.page(titles[k], w);
  p.macroStarter = k;
  if (k === 'piston') p.selected = w.bodies.find((o) => o.k === 'cell').id;
  return new N.Tape(N.validate(p));
}
function drive(t) {
  until(t, 60);
  const w = t.now;
  const gates = w.events.filter((e) => e.type === 'cross' && e.id === 1);
  const joints = D.macro.body.hinges(w).map(D.macro.body.jointRead);
  const balance = N.balance(t);
  assert.equal(joints.length, 4);
  return {
    vx: w.bodies[0].vx,
    wheel: joints[0].rate,
    gate: gates[1]?.seconds - gates[0]?.seconds,
    anchor: Math.max(...joints.map((j) => j.error)),
    momentumX: balance.after.momentum.x,
  };
}
function spin(t) {
  until(t, 60);
  const b = N.balance(t);
  const hit = t.now.events.find((e) => e.type === 'hit');
  near(b.deltaL, 0);
  near(b.deltaP, 0);
  near(b.deltaE, 0);
  return { hit: hit.seconds, rotation: b.after.rotation, rate: t.now.bodies[0].wz };
}
function piston(t) {
  until(t, 259);
  const h = t.now.events.filter((e) => e.type === 'h');
  assert.deepEqual(
    h.map((e) => e.frame),
    [5, 5],
  );
  const component = D.pneumatics.pairs(t.now)[0];
  const sample = component.c.sample;
  assert.equal(new Set(sample.components).size, 4);
  assert.equal(sample.frame, 259);
  const initial = D.pneumatics.read(component);
  until(t, 299);
  const after = D.pneumatics.read(D.pneumatics.pairs(t.now)[0]);
  near(after.liquid + after.gas, initial.total);
  const learn = A.run(t.now, { kind: 'gas', query: 1.4 });
  near(learn.parameters.amount, initial.total);
  const { z, probe } = A.createProbe(t.now, learn, 1.4);
  const p = N.page('新气室', z);
  p.probe = probe;
  const trial = new N.Tape(N.validate(p));
  assert.equal(N.verification(trial).status, 'pending');
  until(trial, 1);
  near(N.verification(trial).actual, learn.query.predicted);
  return {
    pressure: initial.pressure,
    x: after.x,
    work: after.work,
    gasWork: after.gasWork,
    query: learn.query.predicted,
  };
}
function falling(t) {
  until(t, 10);
  assert.ok(t.now.stop);
  const r = A.meterStudy(t, 3);
  assert.equal(r.series.checked.length, 0);
  const frozen = structuredClone(r.series.future);
  until(t, 22);
  Object.assign(r.series, A.meterCheck(t, r));
  assert.equal(r.series.checked.length, 12);
  assert.deepEqual(r.series.future, frozen);
  near(A.restore(JSON.parse(stringify(r))).series.metrics.mae, r.series.metrics.mae);
  assert.ok(t.now.stop);
  return r;
}
function transfer(t, r, z) {
  const { record, w } = R.trial(t, r, z);
  const p = N.page('换高度复验', w);
  p.rebound = record;
  p.edits[0].action = '冻结两种预测';
  const trial = new N.Tape(N.validate(p));
  const forecast = R.trajectory(record);
  assert.deepEqual(R.measure(trial).rows, []);
  until(trial, record.last);
  const result = R.measure(trial);
  assert.ok(result.complete && !result.edited);
  const packet = N.packet(trial, forecast);
  assert.deepEqual(R.measure(new N.Tape(N.restore(JSON.parse(stringify(packet))))), result);
  return { packet, record, result };
}
function compute() {
  const files = {};
  const pairs = {};
  for (const key of Object.keys(titles)) {
    const initial = C[key + 'Scene']();
    const text = stringify(N.packet(tape(key, initial)));
    files[prefix + key + '.json'] = text;
    // Use the same import path as a player; no future steps in these files.
    const base = new N.Tape(N.restore(JSON.parse(text)));
    assert.equal(base.now.frame, 0);
    assert.equal(base.now.events.length, 0);
    pairs[key] = [base, tape(key, C.variation(key, initial).w)];
  }
  const [car, slip] = pairs.drive.map(drive);
  near(car.vx, 1.98, 0.001);
  near(car.wheel, 9, 0.001);
  near(car.gate, 1.9 / 1.98, 0.001);
  near(slip.vx, 0, 0.0001);
  near(slip.momentumX, 0, 1e-7);
  assert.ok(car.anchor < 1e-4 && Number.isNaN(slip.gate));
  const [off, center] = pairs.spin.map(spin);
  near(off.rotation, 0.79338842975);
  near(center.rotation, 0);
  const [high, low] = pairs.piston.map(piston);
  near(high.pressure / low.pressure, 33 / 24);
  assert.ok(high.x > low.x);
  const [source] = pairs.forecast;
  const [fall, pass] = pairs.forecast.map(falling);
  assert.ok(fall.series.metrics.mae > 9);
  near(pass.series.metrics.mae, 0);
  const { record, result, packet } = transfer(source, fall, 3);
  const sweep = [1.12, 1.4, 1.85, 2.4, 3, 4, 6.6].map((z) => {
    const q = transfer(source, fall, z).result;
    assert.ok(q.revised < q.baseline / 50);
    return { z, n: q.rows.length, base: q.baseline, revised: q.revised };
  });
  const request = {
    kind: 'table',
    scene: {
      balls: [{ x: 0, y: 0, z: 2, massKg: 1 }],
      planes: [{ z: 0, ry: 0 }],
      meters: [{ subject: 1, channel: 'vz' }],
    },
    meterSeries: { id: 3, steps: 10, ahead: 12, reboundZ: 3 },
  };
  const api = call('world_discover', request);
  assert.deepEqual(api.rebound.rows, result.rows);
  const [one, two] = [A.templates.standard, A.templates.refine].map((workflow) =>
    A.run(D.blank(), { kind: 'thermal', workflow, holdout: [450, 800, 1300] }),
  );
  for (const r of [one, two]) assert.ok(r.training.every((p) => !r.hold.includes(p.x)));
  assert.ok(two.metrics.mae < one.metrics.mae);
  const data = { car, slip, off, center, high, low, fall, pass, record, result, sweep, one, two };
  files[prefix + 'learn.json'] = stringify(fall);
  files[prefix + 'thermal.json'] = stringify(two);
  // v0.17 snapshots predate the additional substep force breakdown. Only this
  // frozen file keeps the old schema. All original readings are checked verbatim.
  for (const frame of packet.frames) {
    for (const b of frame.bodies) if (b.stepReading) delete b.stepReading.ledger;
    for (const event of frame.events) delete event.wallMotion;
  }
  files[prefix + 'rebound.json'] = stringify(packet);
  files[prefix + 'rebound.csv'] = R.csv(result).replaceAll('\r\n', '\n');
  files[prefix + 'drive.csv'] = M.deviceCsv(pairs.drive[0]).replaceAll('\r\n', '\n');
  files[prefix + 'request.json'] = stringify(request);
  files['docs/verification-0.17.md'] = report(data);
  files['docs/rebound.svg'] = graph(data);
  return { data, files };
}
// The plot is a numerical report. Its vertices are generated from the readings,
// in the same units and at the same sample times as the downloadable CSV.
function graph({ fall, result, record }) {
  const head =
    '<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="436" viewBox="0 0 1120 436" role="img" aria-labelledby="title desc">' +
    '<title id="title">从两米落体学习反弹，再从三米检验</title><desc id="desc">自由落体预测在接触后偏离仪表。加入由旧读数推断的反弹后，新高度下误差减少。</desc>' +
    '<rect width="1120" height="436" rx="18" fill="#101a26"/><g font-family="Segoe UI, Noto Sans CJK SC, Microsoft YaHei, sans-serif">';
  const label = (x, y, s, size = 15, c = '#afc2d4', align = 'start', weight = 400) =>
    '<text x="' +
    x +
    '" y="' +
    y +
    '" text-anchor="' +
    align +
    '" fill="' +
    c +
    '" font-size="' +
    size +
    '" font-weight="' +
    weight +
    '">' +
    s +
    '</text>';
  const line = (x, y, end, bottom, color = '#2c4053', dash = 'none') =>
    '<path d="M' +
    x +
    ' ' +
    y +
    'L' +
    end +
    ' ' +
    bottom +
    '" stroke="' +
    color +
    '" stroke-dasharray="' +
    dash +
    '"/>';
  const x = (t) => +(38 + (436 * t) / 1.25).toFixed(2),
    y = (v) => +(184 - 9.4 * v).toFixed(2);
  const trace = (data, key, color, dash = 'none') =>
    '<polyline stroke="' +
    color +
    '" stroke-dasharray="' +
    dash +
    '" fill="none" stroke-width="2.7" points="' +
    data.map((p) => x(p.t) + ',' + y(p[key])).join(' ') +
    '"/>';
  function panel(left, title, samples, time, caption, learned = false) {
    let s =
      '<g transform="translate(' +
      left +
      ' 0)">' +
      label(0, 51, title, 22, '#ecf5ff', 'start', 600) +
      label(0, 82, '竖直速度  m/s') +
      label(474, 82, '接触约 ' + fmt(time, 3) + ' s', 15, '#c5addf', 'end');
    for (const v of [-12, -8, -4, 0, 4, 8])
      s +=
        line(38, y(v), 474, y(v), v ? '#27394a' : '#496074') +
        label(26, y(v) + 5, v, 13, '#8fa8bf', 'end');
    for (const t of [0, 0.25, 0.5, 0.75, 1, 1.25])
      s += label(x(t), 321, t, 13, '#8fa8bf', 'middle');
    s += line(x(time), 99, x(time), 299, '#8889ac', '4 4');
    if (!learned)
      s +=
        line(x(0.5), 99, x(0.5), 299, '#56869e', '4 4') +
        label(x(0.5) - 9, 118, '0.50 s 冻结', 12, '#8cc9ed', 'end');
    s += trace(samples, 'base', '#ffbe85', '7 5');
    if (learned) s += trace(samples, 'vz', '#cbadff');
    for (const p of samples)
      s +=
        '<circle cx="' + x(p.t) + '" cy="' + y(p.y) + '" r="3.6" fill="#72e8c7" stroke="#142b32"/>';
    return (
      s +
      label(474, 342, '时间  s', 13, '#8fa8bf', 'end') +
      label(0, 365, caption, 16, '#f0f5fe', 'start', 600) +
      '</g>'
    );
  }
  const ground = [
    ...fall.data.map((p) => ({
      t: p.x,
      y: p.y,
      base: fall.fit.coefficients.slope * p.x + fall.fit.coefficients.intercept,
    })),
    ...fall.series.checked.map((p) => ({ t: p.x, y: p.y, base: p.predicted })),
  ];
  return (
    head +
    panel(
      44,
      '01　球心 2 m  ·  首次预测',
      ground,
      fall.series.hit.seconds,
      '冻结后 ' +
        fall.series.checked.length +
        ' 次读数　MAE ' +
        fmt(fall.series.metrics.mae, 3) +
        ' m/s',
    ) +
    panel(
      596,
      '02　球心 3 m  ·  换高度复验',
      result.rows,
      record.time,
      '全程 ' +
        result.rows.length +
        ' 次读数　MAE ' +
        fmt(result.baseline, 3) +
        ' → ' +
        fmt(result.revised, 4) +
        ' m/s',
      true,
    ) +
    line(44, 387, 1076, 387) +
    label(44, 414, '●  模拟仪表', 15, '#72e8c7') +
    label(190, 414, '┄  自由落体预测', 15, '#ffbe85') +
    label(377, 414, '━  学习后的单次反弹预测', 15, '#cbadff') +
    label(1076, 414, '两图统计区间不同，请在右图内比较模型。', 14, '#9eb2c7', 'end') +
    '</g></svg>\n'
  );
}
function report({
  car,
  slip,
  off,
  center,
  high,
  low,
  fall,
  pass,
  record,
  result,
  sweep,
  one,
  two,
}) {
  const p = record.parameters;
  const hit = fall.series.hit.seconds;
  const first = fall.series.checked.find((r) => Math.abs(r.residual) > 0.00001);
  const rows = sweep.map(
    (r) => '| ' + [r.z, r.n, fmt(r.base, 6), fmt(r.revised, 6)].join(' | ') + ' |',
  );
  return [
    '# World Lab v0.17 · 独立复验记录',
    '',
    '在项目根目录运行 `npm run check:lab`。脚本读取四个初态的生成器，在内存中先导出再导入，用网页同一套求解器重做实验，并核对随仓库提供的数据。运行 `node scripts/check-lab.cjs --write` 会重建本报告、曲线与 v0.17 示例文件。',
    '',
    '## 从一次失败的预测学习反弹',
    '',
    '![两米学习和三米复验的速度曲线](rebound.svg)',
    '',
    '1. 从[落体初态](../examples/World-Lab-v0.17-forecast.json)开始，球心距水平面 2 m，半径 0.25 m。仪表每 0.05 s 记录一次竖直速度，到 0.50 s 暂停。末段 ' +
      fall.hold.length +
      ' 点只核对，训练使用前段中的 ' +
      fall.training.length +
      ' 点。冻结后续 12 次预测时尚未获得这些读数。',
    '2. 平面反弹时，模拟器记录首次碰撞约在 ' +
      fmt(hit, 7) +
      ' s。第一个明显偏差在 ' +
      fmt(first.x, 2) +
      ' s，预测减读数为 ' +
      fmt(first.residual, 6) +
      ' m/s。后续 12 次平均绝对误差为 ' +
      fmt(fall.series.metrics.mae, 6) +
      ' m/s。只改为放行，误差为 ' +
      pass.series.metrics.mae.toExponential(2) +
      ' m/s。因而这次偏差可用接触解释，不能直接归因为重力变化。',
    '3. 对接触前速度拟合 v(t) = v₀ − gt。用初始间隙 h 算出入射速率 u = √(v₀² + 2gh) 和正的触地时刻。触地后至下次接触前，速度相对自由飞行的增量应为 (1 + e)u。用 ' +
      p.count +
      ' 个连续读数反推 e ≈ ' +
      fmt(p.e, 6) +
      '，向下加速度约 ' +
      fmt(p.g) +
      ' m/s²。该拟合只读取几何输入和速度数据。接触日志只用于事后核对。',
    '4. 复制原初态，改球心 Z 为 3 m，冻结自由落体与单次反弹两条预测，然后独立运行。预计 ' +
      fmt(record.time, 6) +
      ' s 首次触地，' +
      result.rows.length +
      ' 个同一时刻的读数上，两种预测的平均绝对误差分别为 **' +
      fmt(result.baseline, 6) +
      ' 和 ' +
      fmt(result.revised, 6) +
      ' m/s**。两组比较的采样窗口一致。换高度后按预计首次反弹自动设置停止时刻。',
    '',
    '[原始学习档案](../examples/World-Lab-v0.17-learn.json) · [已完成复验的场景](../examples/World-Lab-v0.17-rebound.json) · [逐步读数与有符号误差](../examples/World-Lab-v0.17-rebound.csv) · [API 请求体](../examples/World-Lab-v0.17-request.json)',
    '',
    '### 同一组训练数据，分别改变释放高度',
    '',
    '| 球心初始 Z (m) | 采样数 | 自由落体 MAE (m/s) | 单次反弹 MAE (m/s) |',
    '| ---: | ---: | ---: | ---: |',
    ...rows,
    '',
    '只比较每一行内部的两个模型。观测窗口随高度变化，结束在预计第二次接触前。标准样例使用无空气阻力的单球与静止水平面。估计值接近有效恢复系数 0.8，时间离散和接触子步产生的偏差仍然存在。曲线上的点来自模拟，连线仅辅助阅读。',
    '',
    '## 机械与气室对照',
    '',
    '| 初态与观察时刻 | 只改一个条件 | 原组 | 对照组 |',
    '| --- | --- | ---: | ---: |',
    '| [四轮驱动](../examples/World-Lab-v0.17-drive.json) · 3 s 车架 X 速度 | 地面摩擦 0.82 → 0 | ' +
      fmt(car.vx, 6) +
      ' m/s | ' +
      fmt(slip.vx, 7) +
      ' m/s |',
    '| [偏心撞击](../examples/World-Lab-v0.17-spin.json) · 3 s 总转动能 | 球心 Y 从 0.2 m 改为 0 | ' +
      fmt(off.rotation, 6) +
      ' J | ' +
      fmt(center.rotation, 6) +
      ' J |',
    '| [氢气缸](../examples/World-Lab-v0.17-piston.json) · 取样瞬间氢分压 | 33 → 24 mmol | ' +
      fmt(high.pressure, 4) +
      ' kPa | ' +
      fmt(low.pressure, 4) +
      ' kPa |',
    '| 同上 · 取样 2 s 后行程 | 同上 | ' + fmt(high.x, 6) + ' m | ' + fmt(low.x, 6) + ' m |',
    '| 同上 · 扣除背压的功 | 同上 | ' + fmt(high.work, 5) + ' J | ' + fmt(low.work, 5) + ' J |',
    '',
    '- 两门相距 1.9 m，过门时间差 ' +
      fmt(car.gate, 6) +
      ' s。轴相对角速率约 ' +
      fmt(car.wheel, 4) +
      ' rad/s，乘以 0.22 m 得到的轮缘速度与车架速度接近。光滑地面上没有水平牵引力，轮转而系统总水平动量维持零附近，车架微小速度包括约束求解误差。[仪表数据](../examples/World-Lab-v0.17-drive.csv)',
    '- 两个撞击实验都在 ' +
      fmt(off.hit) +
      ' s 首次相撞。偏心冲量产生力矩，方块角速度约 ' +
      fmt(off.rate, 6) +
      ' rad/s。两组的系统动量、质心系角动量和机械能差量绝对值均小于 10⁻⁸（SI）。',
    '- 第 5 步形成两个 H，第 259 步形成 H₂ 并被气室取样。宏观量由实验者指定，微观轨迹按 fs 计时，机械运动按 s 计时。用气室压强拟合气量后，在独立的 1.4 L 气室核对到 ' +
      fmt(high.query, 5) +
      ' kPa 和 ' +
      fmt(low.query, 5) +
      ' kPa。这里复验的是同一理想气体模型。',
    '',
    '## 参考表和适用范围',
    '',
    '取内置的 [NIST-JANAF H-050](https://janaf.nist.gov/tables/H-050.html) 氢气定压摩尔热容表，固定排除 450、800、1300 K。' +
      one.training.length +
      ' 条训练记录时 MAE 为 ' +
      fmt(one.metrics.mae, 6) +
      ' J/(mol·K)，' +
      two.training.length +
      ' 条时为 ' +
      fmt(two.metrics.mae, 6) +
      ' J/(mol·K)。[两轮选点档案](../examples/World-Lab-v0.17-thermal.json)保存拟合过程和留出误差。',
    '',
    '这组测试只支持同表插值和限定条件的模拟复算。重建的机械实验没有独立实物测量。材料系数是可修改的初值，微观氢是有效模型，不能直接推出任意物质的反应机理或实际设备性能。',
    '',
  ].join('\n');
}
function verify(write = false) {
  const { files, data } = compute();
  for (const [name, contents] of Object.entries(files)) {
    const dest = path.join(root, name);
    if (write) fs.writeFileSync(dest, contents);
    const saved = fs.readFileSync(dest, 'utf8').replace(/\r\n/g, '\n');
    if (saved !== contents)
      throw Error('复算与仓库样例不一致，请在已验证的 Node 版本上复核 ' + name);
  }
  console.log(
    '四组对照、七个未参与训练的高度、热容留出与 API 一致性均通过。核对 ' +
      Object.keys(files).length +
      ' 份文件。',
  );
  console.log(R.note(data.record, data.result));
}
if (require.main === module) verify(process.argv.includes('--write'));
module.exports = { compute, verify };
