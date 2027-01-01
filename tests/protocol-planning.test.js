'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../src/live-builder');
const A = require('../src/live-protocol');
const P = require('../src/live-protocol-plan');
const IO = require('../src/live-protocol-io');
const N = require('../src/live-notebook');
const D = require('../src/live-dynamics');
const simulate = (text, policy) => B.complete(A.run(text, policy));
const measured = (s, key) => s.selected.readings[key].value;
const motion =
  '先放一个电子，初速度(0.46,0.12,0) Å/fs，观察2fs，记录末位置X。然后观察3fs，要求末速度Y比上一阶段提高25%。最后关闭电场，观察2fs，记录末速度Y。';
const free =
  '先把小球放在零重力下，初速X 3m/s，观察2秒，测量末位置X。然后在同一场景让它的最终高度比上一步下降0.3米，调节重力0到2，观察1秒。';
const oneH = '先让一个质子和一个电子形成氢原子，然后形成水分子，允许补料。';
const charge = '用两对质子和电子和一个氧原子合成水分子，要求诱导偶极0.009 e·Å';
const short =
  '先放一个氧原子，观察1fs，记录末速率。然后加入一个氢原子制成水分子，观察8fs，允许自动补料。最后调节电场X 0到0.2 V/Å，观察3fs，要求诱导偶极0.01 e·Å，追踪产物H2O，产物数至少1。';
test('根据后续目标提前采集运动量，引用的是测值，修改目标不会更改上游初态或运动', () => {
  const draft = A.plan(motion);
  assert.deepEqual(draft.stages[0].requestedBy, [{ key: 'vely', stage: 2 }]);
  assert.ok(!('result' in draft.stages[0]));
  const normal = simulate(motion),
    other = simulate(motion.replace('25%', '10%'));
  assert.ok(normal.verified && other.verified);
  const [a, b, c] = normal.stages;
  assert.deepEqual(a.selected.readings, other.stages[0].selected.readings);
  assert.deepEqual(a.terminal, other.stages[0].terminal);
  assert.equal(measured(a, 'vely'), 0.12);
  assert.equal(measured(b, 'vely'), 0.15);
  assert.equal(measured(c, 'vely'), 0.15);
  assert.equal(measured(other.stages[1], 'vely'), 0.132);
  assert.match(a.notes.join(' '), /提前采集/);
  assert.equal(IO.rows(a).length, 2);
  const denied = simulate(motion.replace('记录末位置', '只记录末位置'));
  assert.ok(!denied.verified);
  assert.deepEqual(denied.stages[0].watch, ['posx']);
  assert.match(denied.stages[1].reason, /缺少/);
});
test('中文上一步、带空格的阶段引用与负号不会误识别为步长、分段或正速度', () => {
  for (const q of [free, free.replace('上一步', ' 第1阶段'), free.replace('上一步', '上一轮')]) {
    const r = simulate(q);
    assert.equal(r.stages.length, 2);
    assert.ok(r.verified);
    assert.equal(measured(r.stages[0], 'posz'), 1);
    assert.equal(measured(r.stages[1], 'posz'), 0.7);
    assert.ok(Math.abs(r.stages[1].action.env.gravity - 0.6) < 1e-5);
  }
  const neg = simulate(
    '先放入电子，初速度(−0.5,0,0) Å/fs，观察2fs，记录末速度X。随后施加电场X -0.1 V/Å，观察4fs，记录末速度X。',
  );
  assert.equal(neg.stages[0].start.objects[0][5], -0.5);
  assert.ok(measured(neg.stages[1], 'velx') < 0);
});
test('单个产物问题从电子与质子反推三个阶段，氧、氢核和电子全程守恒', () => {
  const r = simulate(charge);
  assert.equal(r.strategy, '由目标反推前序条件');
  assert.ok(r.verified);
  const [a, b, c] = r.stages;
  assert.deepEqual(
    a.start.objects.map((o) => o[1]),
    ['o', 'p', 'e', 'p', 'e'],
  );
  assert.equal(a.start.counts.freeElectrons, 2);
  assert.equal(a.terminal.counts.freeElectrons, 0);
  assert.equal(a.terminal.counts.hydrogen, 2);
  assert.equal(a.terminal.frame, 5);
  assert.equal(b.start.bonds.length, 0);
  assert.equal(b.terminal.products[0].formula, 'H2O');
  assert.equal(measured(b, 'productAge'), 2);
  assert.deepEqual(b.terminal.objects, c.start.objects);
  assert.equal(measured(c, 'induced'), 0.009);
  for (const s of r.stages)
    for (const k of ['protons', 'electrons', 'neutrons', 'charge'])
      assert.equal(s.terminal.counts[k], a.start.counts[k]);
  assert.ok(r.page.edits[0].state.program.commands.every((x) => x.parts.length === 0));
});
test('用自然语言制备氢分子时验证真正连通。只有一个氢原子时不能当作制备成功', () => {
  const r = simulate(
    '先让两对电子和质子分别生成氢原子，然后让它们形成氢分子，最后施加电场X 0.1 V/Å，观察4 fs，记录诱导偶极。',
  );
  assert.ok(r.verified);
  assert.equal(r.stages[0].goals[0].value, 2);
  assert.equal(r.stages[1].metric, 'products');
  assert.equal(r.stages[1].terminal.products[0].formula, 'H2');
  assert.equal(r.stages[1].terminal.products[0].ids.length, 2);
  const fail = simulate('先放一个质子和一个电子形成氢原子。然后让它们形成氢分子，观察4fs。');
  assert.equal(fail.status, 'blocked');
  assert.equal(fail.stages[1].original.readings.products.value, 0);
  assert.match(fail.stages[1].rounds[0].evidence.join(' '), /H 核需要 2 个，已有 1 个/);
  assert.throws(() => A.plan('先放一个碳原子，然后加入一个氧原子形成CO，追踪产物CO2'), /不一致/);
});
test('缺料先运行再按核数补料，控制组只撤销补料，锁定条件永远优先', () => {
  const r = simulate(short),
    s = r.stages[1];
  assert.ok(r.verified);
  assert.equal(s.rounds[0].status, 'supplement');
  assert.equal(s.original.readings.products.value, 0);
  assert.equal(s.original.audit.initialCounts.protons, 9);
  assert.equal(s.start.counts.protons, 10);
  assert.equal(s.start.counts.electrons, 10);
  assert.deepEqual(s.start.bonds, []);
  assert.deepEqual(
    s.action.parts.map((x) => x.kind),
    ['h', 'h'],
  );
  assert.equal(s.controls[0].key, 'supplement');
  assert.equal(s.controls[0].values.products, 0);
  assert.equal(measured(s, 'products'), 1);
  assert.equal(measured(r.stages[2], 'induced'), 0.01);
  const before = N.restore(JSON.parse(JSON.stringify(IO.scene(r)))).edits[0].state;
  assert.equal(before.bodies.length, 1);
  assert.equal(before.program.commands[0].parts.length, 2);
  for (const rr of [
    simulate(short, { hardware: false }),
    simulate(short.replace('允许自动补料', '不允许补料')),
    simulate(short, { repair: false }),
    simulate(short, { repairLimit: 0 }),
  ]) {
    assert.equal(rr.status, 'blocked');
    assert.equal(rr.resolved, 1);
    assert.equal(rr.stages[1].rounds[0].edits.length, 0);
    assert.equal(rr.stages[2].status, 'skipped');
  }
  assert.throws(
    () => A.plan('用一个氧正离子、一个电子和一个氢原子制备水分子，禁止补料。'),
    /禁止补料/,
  );
});
test('从同一氢原子按价态容量投放新增原子，未硬写分子连接和末帧', () => {
  for (const [name, formula, center, count] of [
    ['水分子', 'H2O', 'o', 2],
    ['氨分子', 'NH3', 'n', 3],
    ['甲烷', 'CH4', 'c', 4],
  ]) {
    const r = simulate(oneH.replace('水分子', name));
    assert.ok(r.verified, name + ' ' + r.stages[1].reason);
    const s = r.stages[1];
    assert.equal(s.action.parts[0].kind, center);
    assert.deepEqual(s.start.bonds, []);
    assert.equal(s.terminal.bonds.length, count);
    assert.equal(s.terminal.products[0].formula, formula);
    assert.deepEqual(s.start.objects[0], r.stages[0].terminal.objects[0]);
    assert.equal(s.controls[0].passed, false);
  }
});
test('物料上界按核种计算，空缺电子不增加原子核，氢分子有两个氢核', () => {
  const w = D.blank();
  D.add(w, 'ion', { protons: 8, electrons: 7, neutrons: 8 });
  D.add(w, 'e');
  D.add(w, 'm');
  assert.deepEqual(P.deficit(w, 'H2O', 1), []);
  assert.deepEqual(P.deficit(w, 'H2O', 2), [
    { k: 'h', need: 4, have: 2, missing: 2 },
    { k: 'o', need: 2, have: 1, missing: 1 },
  ]);
  assert.throws(() => P.supplement(w, { parts: [] }, [{ k: 'c', missing: 1e6 }]), /上限/);
});
