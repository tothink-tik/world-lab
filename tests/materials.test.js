'use strict';
const { test } = require('node:test');
const strict = require('node:assert/strict');
const M = require('../src/materials.js'),
  S = require('../design/domain.js'),
  E = require('../design/engine.js');
const { model } = require('../src/physics.js');
const near = (a, b, tolerance = 1e-10) => strict.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);
const inputs = [model('p', -0.4, 0, 1), model('e', 0.4, 0, 1)];
const parents = inputs.map((o, index) => M.free({ objects: inputs, index, bzTesla: 0 }));
const h = M.atom(inputs, parents);
const report = E.run(S.presets[0]);
const h2 = M.molecule(report, [h, h], {});
const gas = M.transform(h2, 'gas', 20);
const cell = M.transform(gas, 'cell', 1);
const physics = M.transform(cell, 'physics', 1.25);
const solution = M.transform(physics, 'solution', 0.5);
test('大容积气样档案沿用现场温度，等温功保持量纲，未校准的溶解条件不可直接套用', () => {
  const hot = M.transform(gas, 'cell', 16.237, 356.55);
  const next = M.transform(hot, 'physics', 1.8);
  const nRT = 0.02 * 8.31446261815324 * 356.55;
  near(hot.state.temperature, 356.55);
  near(hot.state.pressure, nRT / 16.237);
  near(next.state.temperature, 356.55);
  near(next.state.pressure, nRT / (16.237 * 1.8));
  near(next.metrics.at(-1).value, nRT * Math.log(1.8));
  strict.throws(() => M.transform(next, 'solution', 0.5), /298.15/);
  strict.throws(() => M.transform(gas, 'cell', 1, NaN));
  strict.throws(() => M.transform(gas, 'cell', 60.1));
});
const membrane = M.transform(solution, 'membrane', 0.12);
test('电子与质子形成中性氢，只有持续束缚的双氢可作为放大样本', () => {
  strict.equal(h.state.charge, 0);
  strict.ok(h.state.massKg < parents[0].state.massKg + parents[1].state.massKg);
  near(h2.state.molar, 2.01565, 0.00001);
  strict.throws(() => M.atom(inputs, [parents[0], parents[0]]), /电子/);
  const failed = structuredClone(S.presets[0]);
  failed.scene.barrier = true;
  strict.throws(() => M.molecule(E.run(failed), [h, h], {}), /持续束缚/);
  strict.throws(() => M.transform(h, 'gas', 1), /原料/);
  strict.throws(() => M.transform(h2, 'gas', NaN));
  strict.throws(() => M.transform({ ...h2, checks: [{ ok: false }] }, 'gas', 1));
});
test('理想气样的摩尔质量、数量、压强与变容分支一致，原样本保持不变', () => {
  near(gas.metrics[0].value, 40.313, 0.001);
  near(gas.metrics[1].value, 1.204428152e22, 1e7);
  near(cell.state.pressure, 49.57914, 0.0001);
  near(physics.state.pressure * 1.25, cell.state.pressure);
  strict.equal(cell.state.volume, 1);
  strict.equal(gas.comparison.reference, 0.08988);
  strict.equal(physics.comparison.type, '定律自检');
  strict.ok(physics.metrics.at(-1).value > 0);
  strict.ok(M.transform(cell, 'physics', 0.8).metrics.at(-1).value < 0);
});
test('气液两相按有限库存守恒，亨利常数仅作校准输入', () => {
  const { n, remainingGas, b, water } = solution.state;
  near(n + remainingGas, gas.state.n);
  near(n, b * water);
  strict.ok(b < (physics.state.pressure * 0.00078) / 100);
  strict.equal(solution.comparison.type, '校准输入');
  strict.equal(solution.comparison.delta, null);
  strict.ok(M.transform(cell, 'solution', 0.5).state.b > b);
});
test('等量双室从不均匀状态单调趋于平衡，限于理想扩散', () => {
  const rows = membrane.series;
  strict.equal(rows.length, 13);
  for (const [i, row] of rows.entries()) {
    near(row.leftMicroMolKg + row.rightMicroMolKg, solution.state.b * 1e6);
    if (i) strict.ok(rows[i - 1].rightMicroMolKg < row.rightMicroMolKg);
    strict.ok(row.leftMicroMolKg > row.rightMicroMolKg);
  }
  strict.equal(membrane.comparison.reference, null);
  strict.throws(() => M.transform(solution, 'membrane', 0.51));
});
test('五种变换的模型仅使用九个拟合点，八个验证点与标签单独保存', () => {
  for (const [parent, stage] of [
    [h2, 'gas'],
    [gas, 'cell'],
    [cell, 'physics'],
    [cell, 'solution'],
    [solution, 'membrane'],
  ]) {
    const before = structuredClone(parent);
    const m = M.train(parent, stage);
    strict.equal(m.train.length, 9);
    strict.equal(m.validation.length, 8);
    strict.ok(Number.isFinite(m.mae));
    for (const p of m.train) near(M.infer(m.train, p.x), p.y);
    for (const p of m.validation) {
      strict.ok(!m.train.some((t) => t.x === p.x));
      near(M.infer(m.train, p.x), p.predicted);
      near(M.transform(parent, stage, p.x).metrics[0].value, p.y);
    }
    strict.deepEqual(parent, before);
    strict.throws(() => M.infer(m.train, -1));
  }
});
test('实测须填写来源。参考为零时只给绝对差，原始数值与内置对照不变', () => {
  const first = structuredClone(gas);
  strict.throws(() => M.measure(gas, 42, '   '));
  strict.throws(() => M.measure(gas, Infinity, '用户'));
  const obs = M.measure(gas, 0, '用户提供');
  strict.equal(obs.percent, null);
  strict.equal(obs.delta, gas.metrics[0].value);
  strict.deepEqual(gas, first);
});
