'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const H = require('../src/hydrogen.js');
const P = require('../src/physics.js');
const S = require('../design/domain.js');
const E = require('../design/engine.js');
const L = require('../src/study.js');
const { call } = require('../design/interfaces.cjs');

function richPair() {
  const source = H.preset('B');
  Object.assign(source.a[0], {
    y: 0.28,
    vy: -0.01,
    parts: [P.model('p', -0.7, 0, 0), P.model('e', 0.7, 0, 0)],
  });
  Object.assign(source.a[1], { z: 1.72, vz: -0.004 });
  Object.assign(source.a[2], { rx: 18, locked: true });
  source.a.push({ ...P.newPlane(2.4, 0, 1.55, 0, 51), separate: 'allow' });
  return source;
}
const workflow = (scene, i = 0) => ({ ...structuredClone(S.presets[i]), scene });
test('完整三维快照往返保留平面、速度、锁定与自制 H 的子结构，忽略视角', () => {
  const live = richPair(),
    scene = S.capture(live);
  live.a[0].parts[1].x = 9;
  assert.equal(scene.atoms[0].parts[1].x, 0.7);
  const entry = S.snapshot(scene);
  assert.deepEqual(S.capture({ ...entry, cam: { zoom: 3 } }), scene);
  assert.equal(entry.a[1].vz, -0.004);
  assert.equal(entry.a[2].locked, true);
  assert.equal(entry.a[3].ry, 51);
  const r = call('world_run', { workflow: workflow(scene) });
  assert.deepEqual(
    r.simulate.distanceA,
    H.simulate(richPair()).points.map((p) => p.r),
  );
  assert.deepEqual(call('world_predict', { scene }).distanceA, r.predict.distanceA);
  assert.equal(r.adviceRequest.scene.speed, 0.085);
  assert(!r.adviceRequest.scene.atoms);
});
test('三维单变量对照只改变指定值，原数据不随之变化', () => {
  const scene = S.capture(richPair());
  const r = E.run(workflow(scene, 1)),
    alt = L.branch(r);
  assert.equal(alt.atoms[0].vx, 0.3);
  assert.equal(r.simulate.result, 'bound');
  assert.equal(r.change.result, 'scattered');
  alt.atoms[0].vx = 0.085;
  assert.deepEqual(alt, scene);
  assert.deepEqual(r.workflow.scene, scene);
});
test('无平面布局禁止修改不存在的边界，同侧反射面不会被误判为隔离', () => {
  const no = S.capture(H.preset('B'));
  no.planes = [];
  const r = E.run(workflow(no));
  assert.match(r.summary.conditions, /无平面/);
  assert.throws(() => E.run(workflow(no, 2)), /添加绝对平面/);
  const off = H.preset('A');
  off.a[2].x = -3;
  const side = E.run(workflow(S.capture(off)));
  assert.equal(side.isolated, false);
  assert.doesNotMatch(side.analyze.hypothesis, /隔离/);
});
test('拒绝穿过原子中心的隔离面、类型错误及无效的结构数据', () => {
  const bad = H.preset('A');
  bad.a[2].x = bad.a[0].x;
  assert.throws(() => S.capture(bad), /移离/);
  const f = S.capture(richPair());
  f.atoms[0].parts[0].k = 'e';
  assert.throws(() => E.run(workflow(f)), /质子/);
  const g = S.capture(richPair());
  g.planes[1].rx = NaN;
  assert.throws(() => call('world_predict', { scene: g }), RangeError);
});
test('学习轨迹复算并保留初态、动作和 401 帧，两条分支都不混入预测字段', () => {
  const r = E.run(workflow(S.capture(richPair()), 1));
  const data = L.episode(r);
  assert.equal(data.runs.length, 2);
  assert.equal(data.runs[0].action, null);
  assert.equal(data.runs[1].action.to, 0.3);
  for (const row of data.runs) {
    assert.equal(row.frames.length, 401);
    assert.equal(row.frames.at(-1)[0], 40);
    assert(row.frames.every((f) => f.length === data.columns.length && f.every(Number.isFinite)));
    assert.equal(row.initial.atoms[0].vx, row.frames[0][7]);
    assert(!row.predict);
  }
  r.simulate.distanceA[10] += 0.1;
  assert.throws(() => L.episode(r), /不一致/);
});
test('学习集和验证点没有重复速度，基线只从训练标签取得', () => {
  const m = L.fit(S.base, 0, 0.4);
  assert.equal(m.train.length, 17);
  assert.equal(m.validation.length, 16);
  assert.equal(new Set([...m.train, ...m.validation].map((r) => r.speed)).size, 33);
  assert.equal(m.correct, 15);
  assert.equal(m.baselineCorrect, 9);
  const p = L.query(m, 0.232);
  m.validation.forEach((r) => {
    r.result = 'barrier';
  });
  assert.deepEqual(L.query(m, 0.232), p);
  assert.throws(() => L.query(m, 0.45), RangeError);
  assert.throws(() => L.fit(S.base, 0.31, 0.3), RangeError);
});
test('档案按其余动力学条件匹配，去重并移除验证集中的已知初速', () => {
  const r = E.run(workflow({ ...S.base, speed: 0.2375 }, 1));
  const unrelated = E.run(workflow({ ...S.base, speed: 0.111, damping: 0 }));
  const altered = E.run(workflow(S.capture(richPair())));
  const predOnly = E.run({
    ...workflow({ ...S.base, speed: 0.204 }),
    steps: [{ kind: 'predict' }],
  });
  const paired = [r, r, unrelated, altered, predOnly];
  const m = L.fit(S.capture(H.preset('B')), 0, 0.4, paired);
  assert.equal(m.historyCount, 2);
  assert.equal(m.validation.length, 15);
  assert(!m.validation.some((p) => p.speed === 0.2375));
  assert.equal(L.query(m, 0.2375).sample, 'train');
  assert.equal(L.query(m, 0.2375).result, r.simulate.result);
  assert.notEqual(L.query(L.fit(S.base, 0, 0.4), 0.2375).result, r.simulate.result);
});
test('本地 API 与工作台用同一份快照学习，服务不能从请求读取其他实验档案', () => {
  const scene = S.capture(richPair());
  const args = { scene, lo: 0, hi: 0.4 };
  assert.deepEqual(call('world_study', args), L.fit(scene, 0, 0.4));
  assert.throws(() => call('world_study', { ...args, history: [{}] }), RangeError);
});
