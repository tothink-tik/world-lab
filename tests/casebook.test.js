'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const C = require('../src/casebook.js'),
  R = require('../src/reality.js'),
  I = require('../src/inquiry.js'),
  M = require('../src/materials.js');
const old = require('../examples/World-Lab-v0.3-simulation.json'),
  archive = require('../examples/World-Lab-v0.4-research.json');
const verify = require('../scripts/verify-research.cjs');
const close = (a, b, delta = 1e-8) =>
  assert.ok(Math.abs(a - b) <= delta, `${a} is different from ${b}`);
const v = (id, x) => C.solve(id, x).value;
test('22 个案例能在上下限和初值执行，结果包含效果、推理、复验和资料范围', () => {
  assert.equal(new Set(C.list.map((c) => c.id)).size, 22);
  for (const c of C.list) {
    for (const x of [c.control.min, c.control.initial, c.control.max]) {
      const r = C.solve(c.id, x);
      assert.ok(Number.isFinite(r.value));
      for (const k of ['effect', 'formula', 'why', 'test'])
        assert.ok(r[k].length > 6, c.id + ' ' + k);
      assert.ok(c.refs.every((k) => C.sources[k][1].startsWith('https://')));
      const p = R.example(c.id, x);
      assert.equal(R.steps(p).length, p.level ? 4 : 0);
      const md = R.page(c.id, x);
      assert.doesNotMatch(md, /undefined|NaN|Infinity/);
    }
    assert.throws(() => C.solve(c.id, c.control.min - 1));
    assert.throws(() => C.solve(c.id, NaN));
  }
  assert.throws(() => C.solve('A01', 805));
  assert.throws(() => C.solve('X01', 2.5));
  assert.throws(() => C.solve('P99'));
  assert.equal((R.fullReport().match(/### 现实对应/g) || []).length, 22);
});
test('荷质比、电离能、波数与同条件密度保留偏差，改变温度后撤销历史密度差', () => {
  assert.ok(v('P01') < 0 && v('P02') > 0);
  close(v('P01', 2) * 2, v('P01'));
  close(v('P04'), 13.5982872643);
  close(C.solve('P05').percent, -3.7857052391);
  close(v('P05', 1.44) / v('P05'), 1.2);
  close(C.solve('P06').percent, 0.05373278);
  assert.equal(C.solve('P06', 300).ref, undefined);
  assert.equal(R.example('P05', 1.1).level, 0);
});
test('同一电荷可对应不同组成，短暂接近不能当成持续束缚', () => {
  assert.equal(R.example('C01', 1).level, 1);
  assert.equal(R.example('C01', 2).level, 0);
  assert.equal(C.solve('C02', 0.085).outcome, 'bound');
  assert.equal(C.solve('C02', 0.2375).outcome, 'pending');
  assert.equal(C.solve('C02', 0.3).outcome, 'scattered');
  assert.equal(C.solve('C02').trajectory.length, 401);
  assert.equal(R.example('C02', 0.2375).level, 0);
  assert.equal(R.example('C02', 0.085).name, '氢分子 H₂');
  close(v('C06', 0.74144), -4.6);
});
test('气室、溶解平衡与外部摩尔分数对照分开核算，氢分压变化后只报估计', () => {
  close(v('P07', 1), 2 * v('P07', 2));
  close(v('P08', 1.25) / v('P08', 1), 0.8);
  close(v('P09', 20), 0.02 * 6.02214076e23, 1e7);
  close(v('C03'), 0.11309719545);
  close(v('C04', 100), 2 * v('C04', 50));
  const r = C.solve('C05');
  close(r.value, 790.335);
  close(r.ref, 792.1157924545);
  close(r.percent, -0.22481466365);
  assert.equal(C.solve('C05', 100).ref, undefined);
  assert.notEqual(C.experiment().solution.metrics[3].value, 101.325);
});
test('给定反应模型只检验明确的假设与计量上限', () => {
  close(v('C07', Math.LN2 / 0.1), 5);
  close(v('C08a', 0.7), 1.4);
  close(v('C08b', 0), 7);
  close(v('C08b', 0.1) + v('C08b', -0.1), 14);
  close(v('C09', 1.5), 1);
  close(v('C09', 0.3), 0.3);
  assert.equal(R.example('C09', 0).level, 0);
});
test('15 次留出预测严格隔离目标记录，重现两个误差分布', () => {
  const rows = C.holdout();
  assert.equal(rows.length, 15);
  assert.equal(C.csvRows('A01').length, 16);
  for (const row of rows) {
    assert.equal(new Set(row.train).size, 9);
    assert(!row.train.includes(row.x));
    assert(!row.train.includes(800));
    assert.equal(row.steps.length, 5);
  }
  close(C.solve('A01').mean, 0.06964427463);
  close(C.solve('A02').mean, 0.02776333155);
  assert.equal(C.solve('A01').maxAt, 700);
  assert.equal(C.solve('A02').maxAt, 700);
});
test('625 个唯一组合分别核对气相、气液守恒和分压，初始案例可复现', () => {
  const all = C.grid();
  assert.equal(all.length, 625);
  assert.equal(new Set(all.map((x) => [x.n, x.v, x.ratio, x.water].join('/'))).size, 625);
  for (const { n, dissolved, remaining, pass, p1, p2, ratio, residual, peq } of all) {
    assert.ok(pass);
    assert.ok(residual < 1e-10);
    assert.ok(peq < p2);
    close(n, dissolved + remaining);
    close(p1, p2 * ratio);
  }
  const baseline = C.solve('X01').scan;
  assert.deepEqual([baseline.n, baseline.v, baseline.ratio, baseline.water], [20, 1.36, 1.25, 0.5]);
  close(baseline.dissolved, v('C03'));
  assert.equal(C.csvRows('X01').length, 626);
});
test('档案中的物质按对象与实际数量显示层级，变体与失效样本不自动继承用途', () => {
  const get = (k) => old.records.find((r) => r.kind === k);
  for (const [k, level] of Object.entries({
    e: 1,
    p: 1,
    atom: 1,
    molecule: 1,
    gas: 2,
    cell: 3,
    physics: 3,
    solution: 2,
    membrane: 3,
  })) {
    const p = R.material(get(k));
    assert.equal(p.level, level, k);
    assert.ok(p.refs.every((r) => R.sources[r][1]));
  }
  const altered = structuredClone(get('molecule'));
  altered.state.custom = true;
  assert.equal(R.material(altered).level, 0);
  assert.equal(R.material(M.transform(altered, 'gas', 20)).level, 0);
  const failed = structuredClone(get('atom'));
  failed.checks[0].ok = false;
  assert.equal(R.material(failed).level, 0);
  assert.equal(R.material({ kind: 'specimen' }).level, 0);
  assert.equal(R.material(get('molecule')).gasMol, undefined);
  assert.match(R.steps(R.material(get('gas')))[3], /1.3175 Wh/);
  close(R.electricalWork(0.04), 2.6349);
  assert.equal(R.inquiry(I.run(I.presets.e)).level, 0);
  assert.equal(R.inquiry(I.run({ ...I.presets.e, x: 1 })).level, 1);
  assert.equal(R.inquiry(I.run({ ...I.presets.gas, name: '水' })).level, 0);
  const changed = structuredClone(I.presets.thermal);
  changed.rows[0].y[0] += 1;
  assert.equal(R.inquiry(I.run(changed)).level, 0);
});
test('自填候选严格独立，保存原料来源并防止脚本进入 Markdown', () => {
  const packet = structuredClone(archive),
    p = packet.records.find((r) => r.kind === 'specimen');
  const claim = {
    ...Object.fromEntries(Object.keys(R.declaration).map((k) => [k, '<x>'])),
    level: 2,
  };
  assert.throws(() => R.annotate(p, { ...claim, level: 9 }));
  assert.throws(() => R.annotate(p, { ...claim, source: '' }));
  const newRow = { ...R.annotate(p, claim), id: 'claim1', parents: [p.id], links: [] };
  const card = R.material(newRow);
  assert.ok(card.userClaim);
  assert.doesNotMatch(R.markdown(card), /<x>/);
  packet.records.push(newRow);
  assert.equal(verify(packet).counterpart, 1);
  newRow.propertiesUsed[0].value = 0;
  assert.throws(() => verify(packet));
});
test('并列提问按性质顺序选择，并保留旧版研究数据回放', () => {
  assert.ok(I.run(I.presets.e).trace.every((t) => t.field === 0));
  assert.equal(verify(old).solution, 1);
  assert.equal(verify(archive).inquiry, 5);
});
