'use strict';
const test = require('node:test'),
  assert = require('node:assert/strict');
const N = require('../src/live-notebook'),
  D = require('../src/live-dynamics'),
  P = require('../src/physics');
const T = require('../src/live-impact'),
  L = require('../src/live-contact-model');
const close = (x, y, tol = 1e-8) => assert.ok(Math.abs(x - y) < tol, x + ' ≠ ' + y);
function study() {
  const w = T.scene(),
    p = N.page('斜面', w),
    t = new N.Tape(p);
  while (p.frame < 5) t.advance();
  const { now } = t,
    [a, b] = now.bodies;
  const pre = structuredClone(now),
    r = T.explore(now, a, b);
  assert.deepEqual(now, pre);
  p.impact = T.freeze(now, a, b, r);
  return t;
}
function finish(t) {
  while (t.now.frame < t.page.impact.run.last) t.advance();
  return T.measure(t);
}
test('斜面 11° 上先学再测，分析解与真实积分有可见但较小的差异', () => {
  const t = study(),
    r = t.page.impact;
  assert.equal(t.now.frame, 5);
  assert.equal(r.tests.length, 4);
  assert.equal(r.run.last, 22);
  close(r.fit.e, 0.74);
  close(r.fit.mu, Math.sqrt(0.11 * 0.18));
  close(r.fit.beta, 2 / 7);
  close(r.fit.gain, 2.5);
  assert.equal(T.measure(t).count, 0);
  const prediction = T.trajectory(r),
    m = finish(t);
  assert.equal(m.rows.length, 17);
  assert.equal(m.complete, true);
  assert.ok(m.mean > 0.001 && m.mean < 0.02 && m.free > 5 && m.position < 0.01);
  assert.equal(N.compare(t.now, prediction).mae, m.rows.at(-1).position);
  assert.match(T.markdown(t), /逐步核对 17\/17/);
  assert.ok(
    T.csv(t)
      .split('\n')
      .every((line) => line.split(',').length === 23),
  );
  assert.match(N.summarize(t, prediction).rows.join(' '), /AI 碰撞/);
});
test('自适应选点随摩擦改变，单一范围只给界限，不伪造检验结果', () => {
  const w = T.scene(),
    [a, b] = w.bodies;
  for (const [mu, need] of [
    [0.006, 'slower'],
    [0.98, 'faster'],
  ]) {
    a.mu = b.mu = mu;
    const short = T.explore(w, a, b, 3);
    assert.equal(short.fit.complete, false);
    assert.equal(short.fit.need, need);
    assert.equal(short.tests.length, 0);
    assert.throws(() => T.freeze(w, a, b, short));
    const r = T.explore(w, a, b);
    assert.ok(r.training.length > 3);
    close(r.fit.mu, mu);
    assert.deepEqual(r.training.slice(0, 3), short.training);
    assert.ok(r.training.every((row) => !L.checks.some((x) => row.u === x.u && row.t === x.t)));
  }
  assert.throws(() => T.explore(w, a, b, 500));
});
test('吸附、无摩擦、零恢复和放行按观测区分', () => {
  const w = T.scene(),
    [a, b] = w.bodies;
  for (const mode of ['pass', 'stick', 'bounce']) {
    b.solid = mode;
    a.mu = 0;
    a.rest = 0;
    const r = T.explore(w, a, b);
    assert.equal(r.fit.mode, mode);
    assert.ok(r.velocity < 1e-10);
    if (mode === 'bounce') assert.equal(r.fit.frictionless, true);
  }
});
test('128 个三维朝向、速度和材料组合由数值求解器独立测量，包含反向自转', () => {
  const w = T.scene(),
    [a, b] = w.bodies;
  for (let i = 0; i < 128; i++) {
    const mu = (i % 13) / 12;
    a.mu = mu;
    b.mu = 1 - mu * 0.35;
    a.rest = (i % 17) / 16;
    b.rest = (110 - (i % 33)) / 110;
    b.rx = ((i * 47) % 312) - 156;
    b.ry = ((i * 73) % 360) - 180;
    b.a = ((i * 53) % 300) - 150;
    a.radius = 0.09 + (i % 10) * 0.12;
    a.massKg = 0.8 + (i % 23);
    const r = T.explore(w, a, b);
    close(r.fit.mu, Math.sqrt(a.mu * b.mu));
    close(r.fit.e, Math.min(a.rest, b.rest));
    assert.ok(r.velocity < 1e-9 && r.rim < 1e-9);
    const { record, w: copy } = T.trial(w, a, b, r, {
      u: 1.7,
      t: 2.85,
      s: i % 2 ? 3.3 : -1.15,
      angle: (i * 19) % 360,
    });
    const p = N.page('核对', copy);
    p.impact = record;
    const t = new N.Tape(p),
      metrics = finish(t);
    assert.ok(metrics.mean < 1e-8 && metrics.position < 1e-8 && metrics.rim < 1e-8);
  }
});
test('两轨同框保留镜头方向，在竖屏、横屏及近景缩放后同时涵盖两种终点', () => {
  const E = require('../src/live-scene-edit');
  const { states } = T.trajectory(study().page.impact);
  const points = states.flatMap((x) => [x.bodies[0], x.baseline.point]);
  for (const angles of [
    undefined,
    { yaw: 1, pitch: -1.1, zoom: 7 },
    { yaw: -2.4, pitch: 0.35, zoom: 7 },
  ]) {
    const c = E.framePaths(points, 0.35, angles);
    if (angles) {
      assert.equal(c.yaw, angles.yaw);
      assert.equal(c.pitch, angles.pitch);
    }
    const a = c.yaw,
      b = c.pitch;
    const side = P.V(Math.cos(a), Math.sin(a), 0);
    const dir = P.V(-Math.sin(a) * Math.cos(b), Math.cos(a) * Math.cos(b), -Math.sin(b));
    const up = P.cross(side, dir);
    for (const [w, h] of [
      [742, 447],
      [380, 224],
      [320, 510],
    ]) {
      const s = Math.min(w / 10.7, h / 6.9) * c.zoom;
      for (const q of points) {
        const d = P.diff(q, c.center),
          f = (s * 20) / Math.max(3, 20 + P.inner(d, dir));
        const x = w / 2 + P.inner(d, side) * f,
          y = h * 0.52 - P.inner(d, up) * f;
        assert.ok(x > 0.1 * w && x < 0.9 * w && y > 0.18 * h && y < 0.86 * h);
      }
    }
  }
});
test('同一初态只改表面作用，预测与参考页完全相同，保留原页且只改一个物理字段', () => {
  const control = study();
  finish(control);
  const before = structuredClone(control.page);
  const fork = new N.Tape(N.contactFork(control, '放行', 'pass'));
  const r = control.page.impact;
  const expected = structuredClone(control.states[r.run.first]);
  expected.bodies[1].solid = 'pass';
  expected.stop = false;
  assert.deepEqual(fork.now, expected);
  assert.deepEqual(T.trajectory(fork.page.impact), T.trajectory(r));
  const m = finish(fork);
  assert.ok(m.free < 1e-8 && m.mean > 5 && m.rows.at(-1).position > 4.7);
  assert.ok(m.condition && !m.edited);
  assert.deepEqual(control.page, before);
  assert.throws(() => N.contactFork(fork, '重复', 'pass'));
});
test('从逐步读数解释偏差，给出超差步和复验建议，缺测和干预不作因果归因', () => {
  const t = study(),
    r = t.page.impact;
  assert.equal(T.interpret(r, T.measure(t)), null);
  t.advance();
  assert.match(T.interpret(r, T.measure(t)).result, /尚未结束/);
  const a = finish(t),
    review = T.interpret(r, a);
  assert.equal(review.first, null);
  assert.match(review.result, /降至/);
  const f = new N.Tape(N.contactFork(t, '放行', 'pass')),
    m = finish(f),
    z = T.interpret(f.page.impact, m);
  assert.equal(z.first, 13);
  assert.match(z.result, /无接触运动/);
  assert.match(z.evidence, /4.77285/);
  assert.match(T.markdown(f), /偏差分析与下一次复验/);
  for (const v of [{ missed: 1 }, { edited: true }])
    assert.match(T.interpret(r, { ...a, ...v }).result, /不能将偏差/);
});
test('同帧干预不丢失旧预测，错误读数、缺帧和历史分支均有标记', () => {
  const t = study(),
    p = t.page,
    r = p.impact;
  t.change('外力', (w) => {
    w.bodies[0].fx = 2;
  });
  finish(t);
  assert.equal(T.measure(t).edited, true);
  assert.throws(() => N.contactFork(t, '旧初态', 'pass'));
  const frozen = T.trajectory(r);
  t.states[10].solverLimited = true;
  delete t.states[15];
  const m = T.measure(t);
  assert.equal(m.complete, false);
  assert.equal(m.missed, 2);
  t.seek(3);
  assert.equal(T.measure(t).rows.length, 0);
  assert.deepEqual(frozen, T.trajectory(r));
});
test('导入重算模型与预测，不采信导入参数或误差。改动训练顺序和伪造法向会被拒绝', () => {
  const t = study();
  finish(t);
  const packet = N.packet(t, T.trajectory(t.page.impact));
  assert.equal(packet.impactCheck.rows.length, 17);
  const r = packet.page.impact;
  r.fit.mu = 123;
  r.velocity = 110;
  r.tests[0].predicted.n = 555;
  r.run.last = 1e12;
  const imported = N.restore(JSON.parse(JSON.stringify(packet)));
  assert.deepEqual(imported.impact, t.page.impact);
  const reloaded = new N.Tape(imported);
  assert.deepEqual(T.measure(reloaded), T.measure(t));
  const tamper = structuredClone(r);
  tamper.training.reverse();
  assert.throws(() => T.restore(tamper));
  r.run.normal = P.V(0, 0, 2);
  assert.throws(() => N.restore(packet), /法向/);
});
test('外部观测只作核对，不参与拟合，缺少切向速度时不能给出切向误差', () => {
  const t = study(),
    r = t.page.impact;
  const a = T.attach(r, '假设输入，测试专用', '1, .72\n2 1.56');
  assert.deepEqual(a.fit, r.fit);
  assert.equal(a.reference.tangent, null);
  close(a.reference.normal, 0.05);
  const b = T.attach(a, '测试数据', '2,1,0,1.4,0.86,0.51');
  assert.deepEqual(b.fit, r.fit);
  assert.deepEqual(b.tests, r.tests);
  close(b.reference.tangent, 0.1457142857142858);
  b.reference.normal = 99;
  close(T.restore(b).reference.normal, 0.08);
  t.page.impact = b;
  assert.match(T.markdown(t), /测试数据/);
  assert.match(T.csv(t), /external/);
  for (const data of ['1,', '3 , NaN', '0,0', '1 2 3', '3,4,5,6,7,Infinity'])
    assert.throws(() => T.attach(a, '数据', data));
  assert.throws(() => T.attach(a, '', '3,4'));
});
test('不满足恒定加速度和单次碰撞条件时清楚拒绝，斜面反面支持三轴加速度', () => {
  const w = T.scene(),
    [a, b] = w.bodies,
    r = T.explore(w, a, b);
  w.macro.air = 1.2;
  assert.throws(() => T.freeze(w, a, b, r), /空气阻力/);
  w.macro.air = 0;
  a.pin = true;
  assert.throws(() => T.freeze(w, a, b, r), /固定/);
  a.pin = false;
  const n = P.basis(b).n;
  Object.assign(a, P.offset(b, n, -1.4));
  D.macro.body.put(a, P.times(n, 2.2));
  Object.assign(w.macro, { gravity: -2, gx: 1.3, gy: -0.17 });
  const frozen = T.freeze(w, a, b, r);
  close(P.inner(frozen.run.normal, n), -1);
  const p = N.page('反向', w);
  p.impact = frozen;
  const m = finish(new N.Tape(p));
  assert.ok(m.mean < 0.025 && m.free > 1);
});
