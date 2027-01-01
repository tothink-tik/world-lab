'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/live-protocol');
const D = require('../src/live-dynamics');
const B = require('../src/live-builder');
const N = require('../src/live-notebook');
const IO = require('../src/live-protocol-io');
const T = require('../src/live-interventions');
const run = (q) => B.complete(A.run(typeof q === 'number' ? A.recovery[q][1] : q));
const near = (a, b, eps = 1e-7) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < eps, a + ' ≠ ' + b);
const live = (r) => new N.Tape(N.restore(JSON.parse(JSON.stringify(IO.scene(r)))));
const values = (r) => Object.fromEntries(IO.rows(r.stages.at(-1)).map((v) => [v.key, v.final]));
test('矩形推力由力积分，半秒后惯性飞行。动能、位移、冲量和解析值一致', () => {
  const r = run(6),
    t = live(r),
    s = r.stages[0].selected;
  assert.deepEqual(values(r), { velx: 2, posx: 1.75, pulseWork: 3, pulseImpulse: 2 });
  assert.ok(s.audit.analytic.length >= 4);
  assert.ok(s.audit.analytic.every((l) => l.error < 1e-10));
  assert.deepEqual(
    s.events.map((e) => e.frame),
    [1, 10],
  );
  const body = () => D.byId(t.now, 1),
    initial = body().vx;
  for (let i = 1; i <= 20; i++) {
    t.advance();
    near(body().vx, 1 + Math.min(i, 10) / 10);
    assert.equal(body().fx, 0);
    assert.equal(!!t.now.pulse, i < 10);
  }
  assert.equal(body().massKg, 2);
  near(s.audit.drive.pulseWork, (body().massKg * (body().vx ** 2 - initial ** 2)) / 2);
  near(s.audit.drive.pulseImpulse, body().massKg * (body().vx - initial));
});
test('相同电场对电子与质子冲量异号，时钟、受力和分段解析解逐一复验', () => {
  for (const particle of ['电子', '质子']) {
    const q = A.recovery[7][1].replace('电子', particle);
    const r = run(q),
      s = r.stages[0].selected,
      t = live(r),
      v = values(r);
    const first = D.byId(t.now, 1),
      m = D.mass(first);
    const f = particle === '电子' ? 0.2 : -0.2;
    assert.ok(s.audit.analytic.length >= 4);
    assert.ok(s.audit.analytic.every((l) => l.error < 1e-9));
    near(v.pulseImpulse, f);
    near(v.fieldWork, v.pulseWork);
    for (let i = 1; i <= 20; i++) {
      t.advance();
      near(t.now.rules.field, 0);
      near(D.byId(t.now, 1).vx, 0.2 + (f * Math.min(i, 10) * 0.1) / m, 1e-6);
      assert.equal(!!t.now.pulse, i < 10);
    }
    near(v.pulseWork, 0.5 * m * (D.byId(t.now, 1).vx ** 2 - 0.2 ** 2), 1e-6);
  }
});
test('施加有限电场脉冲，关断后保留用户设置的稳态场，计算各自的功', () => {
  const q = A.recovery[7][1].replace('初速X', '电场X 0.1 V/Å，初速X');
  const r = run(q),
    v = values(r),
    t = live(r);
  assert.ok(r.verified);
  for (let i = 1; i <= 20; i++) {
    t.advance();
    near(t.now.rules.field, 0.1);
  }
  near(v.velx, 0.2);
  near(v.fieldWork, 0);
  assert.ok(v.pulseWork > 0);
  assert.ok(r.stages[0].selected.audit.analytic.every((l) => l.error < 1e-9));
});
test('固定脉冲可出现在中间阶段，只作用于指定时段，恢复场景会重新产生开关事件', () => {
  const r = run(13),
    t = live(r);
  const events = [];
  assert.equal(t.now.pulse, undefined);
  for (let i = 0; i < 60; i++) {
    t.advance();
    for (const e of D.frameEvents(t.now))
      if (e.type === 'pulse') events.push([t.now.frame, e.active]);
  }
  assert.deepEqual(events, [
    [21, true],
    [30, false],
  ]);
  near(D.byId(t.now, 1).x, 4.75, 1e-5);
  assert.equal(t.now.pulse, undefined);
});
test('导入阶段拒绝跨段残留的脉冲、未授权时间、维度错误和额外状态', () => {
  const cmd = run(13).page.edits[0].state.program;
  assert.ok(T.validProgram(cmd, 'blank'));
  for (const bad of [
    { steps: 21 },
    { axis: 'xx' },
    { steps: 0 },
    { steps: 1.1 },
    { kind: 'electric' },
    { value: Infinity },
    { value: 10001 },
    { trajectory: [] },
  ]) {
    const edited = structuredClone(cmd);
    Object.assign(edited.commands[0].pulse.drive, bad);
    assert.throws(() => T.validProgram(edited, 'blank'));
  }
  const page = run(2).page;
  const world = page.edits[0].state;
  for (const prop of [
    { target: 200 },
    { at: 1 },
    { at: -1 },
    { target: 2 },
    { drive: { ...world.pulse.drive, steps: 21 } },
  ]) {
    const x = structuredClone(page);
    Object.assign(x.edits[0].state.pulse, prop);
    assert.throws(() => N.validate(x));
  }
});
test('不兼容量纲、超时、零或非整数时长，均不以默认驱动继续', () => {
  for (const spec of ['0秒', '1.1秒', '0.013秒']) {
    const q = A.recovery[6][1].replace('0.5秒', spec);
    assert.ok(!run(q).verified);
  }
  for (const bad of ['脉冲推力X 4V/Å', '脉冲电场X 0.2V/Å', '脉冲推力X 4N，脉冲推力X 2N']) {
    assert.ok(!run(A.recovery[6][1].replace('脉冲推力X 4N', bad)).verified);
  }
});
test('双体势阱余量取负相对能，能量和径向速度来自末帧原子状态', () => {
  const r = run(8),
    v = values(r),
    t = live(r);
  while (t.now.frame < r.stages[0].terminal.frame) t.advance();
  const [a, b] = t.now.bodies;
  const pair = D.chemistry.pair(a, b, t.now.chem.settings);
  near(v.pairDepth, -v.pairEnergy);
  near(v.pairEnergy, pair.K + pair.V);
  near(v.radialSpeed, pair.dr);
  assert.ok(v.pairEnergy < 0);
  const changed = run(A.recovery[8][1].replace('5fs', '3fs'));
  assert.notEqual(values(changed).radialSpeed, v.radialSpeed);
});
