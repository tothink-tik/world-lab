'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../src/inquiry.js');
const { call } = require('../design/interfaces.cjs');
const { trainingRows, cell } = require('../scripts/training-data.cjs');
const example = (k) => structuredClone(I.presets[k]);
const thermal = () => example('thermal');
const base = I.run(thermal());
const change = (r, i = 0) => ({
  x: I.brief(r).remainingSamples[i],
  field: 0,
  question: '这个点的变化有多大？',
  hypothesis: '升温后热容变大。',
});

test('多输出模型先预测再对照，目标行和手填参考不能改变训练和选点', () => {
  const v = thermal();
  v.rows.push({ x: 800, y: [-121, 91] });
  v.fields[0].reference = 'manual';
  v.fields[0].manual = { name: '对照样本', conditions: '测试用', source: '隔离测试', value: 50000 };
  const next = I.run(v);
  assert.deepEqual(base.train, next.train);
  assert.deepEqual(base.trace, next.trace);
  assert(!next.train.some((r) => r.x === 800));
  assert.equal(next.train.length, 9);
  assert.equal(next.findings[0].predicted, base.findings[0].predicted);
  assert.equal(next.findings[0].observed, -121);
  assert.equal(next.findings[0].referenceResidual, -50121);
  assert.equal(base.findings[0].observed, null);
  assert.equal(base.findings[0].reference.value, 29.624);
  assert.equal(base.findings[1].reference.value, 159.548);
  assert.ok(Math.abs(base.findings[0].percent) < 0.1);
  assert.ok(
    base.trace.every(
      (s, i) =>
        s.x === base.train[i + 4].x &&
        s.before[1] === (i ? base.trace[i - 1].after[1] : base.findings[1].prior),
    ),
  );
  assert.equal(base.findings[0].predicted, base.trace.at(-1).after[0]);
});
test('检查样本数量、列数、来源、外推与重复点，剩余点用完就停止', () => {
  for (const [update, re] of [
    [(v) => v.rows.push(v.rows[0]), /重复/],
    [(v) => (v.rows.length = 4), /5 行/],
    [(v) => (v.rows.length = 6), /外推/],
    [(v) => v.rows[0].y.pop(), /每行/],
    [(v) => (v.source = ''), /来源/],
    [(v) => (v.rounds = 11), /检查/],
    [(v) => (v.x = v.lo), /范围/],
    [(v) => (v.extra = true), /检查/],
    [(v) => (v.fields[0].label = v.fields[1].label), /重复/],
    [(v) => (v.fields[0].unit = 'J'), /换算/],
    [(v) => (v.unit = '°C'), /温度/],
    [(v) => (v.rows[0].y[0] = NaN), /检查/],
  ]) {
    const v = thermal();
    update(v);
    assert.throws(() => I.run(v), re);
  }
  const v = thermal();
  v.rows = [...v.rows.slice(0, 3), ...v.rows.slice(-2)];
  const r = I.run(v);
  assert.equal(r.trace.length, 1);
  assert.deepEqual(I.brief(r).remainingSamples, []);
  assert.throws(() => I.follow(r), /实测/);
});
test('缺少同温参考保留未知，对照不会替换留出的真实行', () => {
  const v = thermal();
  v.x = 805;
  const r = I.run(v);
  assert.equal(r.findings[0].reference, null);
  assert.equal(r.findings[0].delta, null);
  assert.match(r.findings[0].note, /无该温度/);
  v.x = 700;
  const other = I.run(v);
  assert.equal(other.findings[0].observed, 29.441);
  assert.equal(other.findings[0].referenceResidual, 0);
  assert.ok(!other.train.some((t) => t.x === 700));
});
test('气体只在参考温压匹配时给出密度对照，按单项差排序', () => {
  const gas = example('gas');
  const f = I.run(gas).findings[0];
  assert.equal(f.peers.length, 4);
  assert.match(f.peers[0].name, /氢气/);
  gas.parameters[0].value = 299;
  const mismatch = I.run(gas).findings[0];
  assert.equal(mismatch.reference, null);
  assert.deepEqual(mismatch.peers, []);
  assert.match(mismatch.note, /不匹配/);
});
test('受限算式允许负指数和前序性质，不允许代码、除零、溢出或前向依赖', () => {
  const evalAt = (s) => I.compile(s, ['x'])({ x: 2 });
  assert.equal(evalAt('-x^2 + 2^-2'), -3.75);
  assert.equal(evalAt('2^3^2'), 512);
  assert.equal(evalAt('log(exp(1)) + abs(-2) + sqrt(9) + pi - pi'), 6);
  assert.equal(evalAt('1e-30 * 2'), 2e-30);
  for (const s of [
    'eval(x)',
    'x.constructor',
    'Math.PI',
    'constructor',
    '(x +',
    '1/(1/0)',
    'sqrt(-1)',
    'exp(990)',
    'x;1',
    'xx',
    '2x',
    '2..1',
    '2^',
  ])
    assert.throws(() => evalAt(s));
  const v = example('e');
  v.fields[0].rule = 'y2 + x';
  assert.throws(() => I.run(v), /符号/);
});
test('自设粒子保留来源和标记，预测值可复用为参数，零参考避免伪造相对差', () => {
  const v = example('blank');
  Object.assign(v, {
    name: '样本 A',
    question: '一项变化如何影响另一项？',
    variable: '倍率',
    parameters: [{ label: '比例', value: 2, unit: '1' }],
    fields: [
      { label: '一级', unit: '1', rule: 'a * x', reference: 'none' },
      {
        label: '二级',
        unit: '1',
        rule: 'y1 + x',
        reference: 'manual',
        manual: { name: '基线', value: 0, source: '测试', conditions: '模拟' },
      },
    ],
  });
  const r = I.run(v),
    sample = I.specimen(r);
  assert.equal(sample.classification, 'model-estimate');
  assert.equal(sample.properties[1].verified, 3);
  assert.equal(sample.properties[1].value, r.findings[1].predicted);
  assert.equal(r.findings[1].percent, null);
  assert.equal(r.findings[1].referenceResidual, 3);
  v.parameters[0].value = sample.properties[1].value;
  const q = I.run(v);
  assert.equal(q.findings[0].observed, sample.properties[1].value);
  assert.equal(r.spec.parameters[0].value, 2);
});
test('电子和质子按标准质量复算荷质比与磁矩，保留符号和微小量', () => {
  for (const k of ['p', 'e']) {
    const v = example(k);
    v.x = 1;
    const r = I.run(v);
    for (const f of r.findings) {
      assert.ok(Math.abs(f.referenceResidual / f.reference.value) < 1e-9);
      assert.equal(Math.sign(f.observed), k === 'p' ? 1 : -1);
      assert.equal(f.delta, f.predicted - f.reference.value);
      assert.equal(f.modelDelta, f.predicted - f.observed);
    }
    assert.ok(Math.abs(r.findings[1].observed) < 1e-22);
  }
});
test('单变量复验产生独立分支，测量规则偏差变化并保留初始输入', () => {
  const v = example('atom'),
    r = I.run(v),
    s = I.follow(r);
  assert.equal(s.x, 1);
  assert.equal(r.spec.x, 1.05);
  assert.deepEqual(s.parameters, v.parameters);
  assert.ok(
    Math.abs(I.run(s).findings[0].referenceResidual) < Math.abs(r.findings[0].referenceResidual),
  );
  assert.deepEqual(v, r.spec);
  assert.equal(r.findings[0].peers.length, 5);
});
test('外部提议只复验新坐标，只发送摘要，建议不能提供观测或注入代码', () => {
  const brief = I.brief(base),
    patch = change(base);
  assert.ok(!('rows' in brief || 'train' in brief || 'parameters' in brief));
  const feedback = I.review(base, patch);
  assert.equal(feedback.observed, base.spec.rows.find((r) => r.x === patch.x).y[0]);
  assert.equal(feedback.predicted, I.predictAt(base, patch.x)[0]);
  assert.match(I.report(base, feedback), /外部模型建议与本地复验/);
  for (const bad of [
    null,
    [],
    { ...patch, x: 800 },
    { ...patch, x: 9000 },
    { ...patch, x: 809 },
    { ...patch, x: base.train[0].x },
    { ...patch, field: -1 },
    { ...patch, observed: 1 },
    { ...patch, question: ' ' },
    { ...patch, hypothesis: 'a'.repeat(321) },
  ])
    assert.throws(() => I.review(base, bad));
  assert.deepEqual(base, I.run(thermal()));
});
test('归档导入仅重读定义，忽略已保存答案与过期假设，接口与内核数值一致', () => {
  const fake = structuredClone(base);
  fake.findings[0].predicted = 0;
  const r = { id: 'a', kind: 'inquiry', result: fake };
  const s = { id: 'b', kind: 'specimen', parents: ['a'] };
  for (const packet of [
    thermal(),
    { format: I.version, result: fake },
    { format: 'world-lab/research-1', selection: 'b', records: [r, s] },
    { format: 'world-lab/research-1', selection: null, records: [r, s] },
  ]) {
    const v = I.importSpec(packet);
    assert.deepEqual(I.run(v), base);
  }
  assert.throws(() =>
    I.importSpec({ format: 'world-lab/research-1', selection: 'b', records: [s] }),
  );
  const out = call('world_inquire', thermal());
  assert.equal(out.predictions[0].predicted, base.findings[0].predicted);
  assert.match(out.report, /NIST-JANAF/);
  assert.match(out.report, /相对差/);
  assert.equal(out.rounds.length, 5);
});
test('训练导出逐项区分初始、选点前预测、目标和现实资料', () => {
  const table = trainingRows({
    format: 'world-lab/research-1',
    records: [
      { id: 'unit', kind: 'inquiry', result: base, followup: I.review(base, change(base)) },
    ],
  });
  assert.equal(table.length, 24);
  assert.ok(table.every((r) => r.length === 13));
  assert.equal(table[1][9], '');
  assert.equal(table[9][9], base.trace[0].predicted[0]);
  assert.equal(table[9][10], base.trace[0].measured[0]);
  assert.equal(table.filter((t) => t[2] === '现实对照').length, 2);
  assert.equal(table.filter((t) => t[6] === 800 && t[2].startsWith('主动')).length, 0);
  assert.equal(table.at(-1)[2], '外部建议复验');
  assert.equal(cell('=x'), '"\'=x"');
});
test('复算时保留极小量的相对精度，能识别被改写的电子磁矩与样本', () => {
  const verify = require('../scripts/verify-research.cjs');
  const result = I.run(example('e'));
  const packet = JSON.parse(
    JSON.stringify({
      format: 'world-lab/research-1',
      engine: require('../design/engine.js').engine,
      catalogs: ['p', 'e'].map(require('../src/particles.js').catalog),
      trajectoryModel: require('../src/weights.js'),
      records: [
        { kind: 'inquiry', id: 'a', parents: [], links: [], result, followup: null },
        { ...I.specimen(result), id: 'b', parents: ['a'], links: [] },
      ],
    }),
  );
  assert.deepEqual(verify(packet), { inquiry: 1, specimen: 1 });
  packet.records[0].result.findings[1].disagreement +=
    Number.EPSILON * Math.abs(result.findings[1].predicted);
  verify(packet);
  packet.records[1].properties[1].value *= 1.001;
  assert.throws(() => verify(packet), /数值不一致/);
  packet.records.pop();
  packet.records[0].result.findings[1].predicted = 0;
  assert.throws(() => verify(packet), /数值不一致/);
});
test('只有输入量时允许提议第一项性质，提供者看不到参考答案，采纳后保留推导依据', () => {
  const v = example('e');
  v.fields = example('blank').fields;
  const request = I.designBrief(v);
  assert.equal(request.existing.length, 0);
  assert.equal(request.parameters[0].symbol, 'a');
  assert.ok(request.references.every((x) => !Object.hasOwn(x, 'value')));
  const suggestion = require('../docs/example.property.json');
  const extended = I.extend(v, suggestion);
  assert.equal(extended.fields.length, 1);
  assert.equal(v.fields[0].rule, '');
  const result = I.run(extended);
  assert.equal(result.findings[0].observed, v.parameters[0].value * v.x);
  assert.equal(result.findings[0].reference.value, v.parameters[0].value);
  assert.match(I.report(result), /外部模型提议/);
  const other = I.extend(extended, {
    label: '荷质比',
    unit: 'C/kg',
    rule: 'b / y1',
    reference: 'echargeMass',
    reason: '假设保持电荷不变。',
  });
  assert.equal(
    I.run(other).findings[1].observed,
    v.parameters[1].value / result.findings[0].observed,
  );
  assert.deepEqual(call('world_inquire', other), I.response(other));
});
test('未采纳或无效的性质提议不能改变原始结果，拒绝新命令、无来源常数和区间奇点', () => {
  const v = example('e');
  const idea = require('../docs/example.property.json');
  for (const patch of [
    { rule: 'y3' },
    { rule: 'Math.sqrt(x)' },
    { rule: '42' },
    { rule: 'x / (x - 0.5)' },
    { unit: 'm' },
    { reference: 'invalid' },
    { reason: '' },
    { execute: 'x' },
  ]) {
    assert.throws(() => I.extend(v, { ...idea, ...patch }));
  }
  assert.throws(() => I.extend(thermal(), idea), /规则模式/);
  assert.deepEqual(v, I.presets.e);
  assert.equal(I.extend(v, idea).fields.length, 3);
});
