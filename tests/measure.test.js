'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics.js');
const N = require('../src/live-notebook.js');
const C = require('../src/live-controls.js');
const R = require('../src/live-measure.js');
const P = require('../src/physics.js');
const { call } = require('../design/interfaces.cjs');
const close = (x, y, tol = 1e-9) => assert.ok(Math.abs(x - y) < tol, `${x} ≠ ${y}`);
function world(gravity = 0) {
  const w = D.blank();
  D.macro.enable(w);
  w.macro.gravity = gravity;
  return w;
}
const ball = (w, options = {}) =>
  D.add(w, 'ball', { z: 1.25, x: -0.5, vx: 20, rest: 1, radius: 0.1, ...options });
const run = (t, n) => { for (let i = 0; i < n; i++) t.advance(); };

test('高速球穿过小探针和光电门，帧内时刻、位置、读数按运动次序记录', () => {
  const w = world();
  const b = ball(w);
  const gate = D.add(w, 'timer');
  const sensor = D.add(w, 'probe', { rad: 0.1 });
  D.step(w);
  assert.deepEqual(w.events.map((e) => e.type), ['sense', 'cross', 'leave']);
  for (const [i, t] of [0.02, 0.025, 0.03].entries()) {
    close(w.events[i].seconds, t);
    close(w.events[i].x, 20 * t - 0.5);
    close(w.events[i].speed, 20);
  }
  close(b.x, 0.5);
  assert.deepEqual(sensor.inside, []);
  assert.equal(sensor.hits, 1);
  assert.equal(gate.hits, 1);
  D.step(w);
  assert.equal(sensor.hits, 1);
  assert.equal(gate.hits, 1);
});

test('球心在帧界过门只计一次，沿门移动、门外通过和相切不计', () => {
  const w = world();
  ball(w, { vx: 10 });
  ball(w, { vx: 10, y: 1 });
  ball(w, { x: 0, vx: 0, vy: 1, y: -1 });
  const forward = D.add(w, 'timer', { direction: 'positive', rad: 0.2 });
  const backward = D.add(w, 'timer', { direction: 'negative' });
  const tangent = D.add(w, 'probe', { rad: 0.1, y: 0.1 });
  D.step(w);
  close(forward.latest.seconds, 0.05);
  D.step(w);
  assert.equal(forward.hits, 1);
  assert.equal(backward.hits, 0);
  assert.equal(tangent.hits, 0);
});

test('任意倾角的圆盘按法向判定，传感器不改变轨迹', () => {
  const w = world();
  const sensor = D.add(w, 'timer', { a: 34, rx: 27, ry: -52, direction: 'negative', rad: 0.012 });
  const n = P.basis(sensor).n;
  const b = ball(w, { ...P.offset(sensor, n, 0.75), vx: -30*n.x, vy: -30*n.y, vz: -30*n.z });
  const control = N.snapshot(w);
  D.remove(control, sensor.id);
  D.step(w);
  D.step(control);
  close(sensor.latest.seconds, 0.025);
  close(sensor.latest.speed, 30);
  assert.deepEqual(P.xyz(b), P.xyz(control.bodies[0]));
  assert.deepEqual(D.vel(b), D.vel(control.bodies[0]));
});

test('同一帧往返 5 次，每次碰撞、通过和探针进出都有独立记录', () => {
  const w = world();
  const b = ball(w, { x: -0.25, vx: 100 });
  D.add(w, 'plane', { x: -0.6, rest: 1 });
  D.add(w, 'plane', { x: 0.6, rest: 1 });
  const gate = D.add(w, 'timer');
  const probe = D.add(w, 'probe', { rad: 0.02 });
  D.step(w);
  assert.equal(gate.hits, 5);
  assert.equal(probe.hits, 5);
  assert.equal(w.events.length, 20);
  for (let i = 0; i < 5; i++) {
    const [enter, crossing, leave, hit] = w.events.slice(4*i, 4*i+4);
    assert.deepEqual([enter.type, crossing.type, leave.type, hit.type], ['sense','cross','leave','hit']);
    assert.equal(crossing.direction, i % 2 ? 'negative' : 'positive');
    close(crossing.seconds, 0.0025 + i * 0.01);
    close(hit.seconds, 0.0075 + i * 0.01);
    close(hit.normalImpulse.x, i % 2 ? 200 : -200);
  }
  close(b.stepReading.normalImpulse.x, -200);
  close(b.stepReading.actualAcceleration.x, -4000);
  assert.equal(C.measure(w, 'o:3', 'targets'), 3);
});

test('静止球的平均支持力平衡重力，滚动接触含切向冲量，无假反弹', () => {
  const w = world(9.81);
  const b = ball(w, { z: 0.1, vx: 0, massKg: 2 });
  D.add(w, 'plane', { z: 0, ry: 0, mu: 0.6 });
  D.step(w);
  const s = b.stepReading;
  close(s.meanNormal.z, 19.62);
  close(s.actualAcceleration.z, 0);
  close(C.measure(w, 'o:1', 'meanNormal'), 19.62);
  close(C.measure(w, 'o:1', 'acceleration'), 9.81);
  close(C.measure(w, 'o:1', 'actualAcceleration'), 0);
  b.vx = 3;
  D.step(w);
  assert.ok(b.stepReading.tangentImpulse.x < 0);
  close(b.stepReading.meanTangent.x / b.massKg, b.stepReading.actualAcceleration.x);
  close(s.tangentImpulse.x, 0);
  assert.equal(w.events.length, 0);
});

test('两球接触冲量等大反向，吸附时切向与法向动量都被消除', () => {
  const w = world();
  const a = ball(w), b = ball(w, { x: 0.5, vx: -20, massKg: 2 });
  D.step(w);
  close(a.stepReading.normalImpulse.x + b.stepReading.normalImpulse.x, 0);
  const stuck = world();
  const c = ball(stuck, { vy: 3 });
  D.add(stuck, 'plane', { solid: 'stick' });
  D.step(stuck);
  close(c.stepReading.normalImpulse.x, -20);
  close(c.stepReading.tangentImpulse.y, -3);
  assert.equal(c.pin, true);
});

test('双门按同一球配对，反向穿过同一扇门不制造虚假位移', () => {
  const w = world();
  ball(w, { y: -0.25 });
  ball(w, { x: -0.4, y: 0.25, vx: 14 });
  D.add(w, 'timer', { x: 0.2 });
  D.add(w, 'timer', { x: -0.2 });
  D.step(w);
  const last = w.events.filter((e) => e.interval);
  assert.equal(last.length, 2);
  for (const e of last) {
    close(e.distance, 0.4);
    close(e.displacementRate, e.id === 1 ? 20 : 14);
    assert.equal(e.fromGate, 4);
  }
  const t = new N.Tape(N.page('双门', C.timingScene()));
  run(t, 50);
  const passes = t.now.events.filter((e) => e.type === 'cross');
  assert.deepEqual(passes.map((e) => e.target), [2, 3, 3, 2]);
  close(passes[1].interval, 2/3);
  assert.equal(passes[2].interval, undefined);
  close(passes[3].displacementRate, 3);
});

test('重复联动在帧末执行，保留过门时刻与动作生效时刻', () => {
  const w = C.timingScene();
  for (const repeat of [false, true])
    w.triggers.push({ when:'cross', action:'pause', source:2, target:0, at:0, value:0, done:false, repeat });
  const t = new N.Tape(N.page('计时', w));
  run(t, 6);
  assert.equal(t.now.stop, true);
  close(t.now.events.at(-1).seconds, 0.3);
  close(t.now.events.at(-1).causeSeconds, 0.8 / 3);
  run(t, 44);
  assert.deepEqual(t.now.triggers.map((x) => x.runs), [1,2]);
});

test('存档、从历史分支与 CSV 均使用实际当前帧，不将空缺补为零', () => {
  const t = new N.Tape(N.page('计时', C.timingScene()));
  run(t, 10);
  t.change('中途编辑', (w) => { w.bodies[0].massKg = 2; });
  run(t, 40);
  const packet = N.packet(t);
  const clone = new N.Tape(N.restore(JSON.parse(JSON.stringify(packet))));
  assert.deepEqual(N.packet(clone).frames, packet.frames);
  assert.match(packet.summary.rows.join(' '), /平均速度大小 3 m\/s/);
  assert.equal(R.series(t, 1, 'actualAcceleration', 0, 5)[0], null);
  assert.equal(R.series(t, 1, 'speed', 49, 53).at(-1), null);
  for (const events of [false, true]) {
    const s = R.csv(t, events);
    assert.equal(s, R.csv(clone, events));
    const lines = s.trim().split('\r\n');
    assert.equal(lines.length, events ? 6 : 52);
    assert.ok(lines.every((l) => l.split(',').length === lines[0].split(',').length));
  }
  clone.seek(10);
  assert.equal(R.csv(clone,true).trim().split('\r\n').length, 2);
  clone.change('移动', (w) => Object.assign(w, C.prepare(w, { 'o:1': { x: 0.4 } }).w));
  run(clone, 6);
  assert.equal(clone.now.bodies[2].latest.interval, undefined);
  assert.equal(t.page.end, 50);
});

test('过窄的两墙使求解达到上限，图表和导出明确标记读数不完整', () => {
  const w = world();
  ball(w, { x: 0, vx: 0 });
  for (const x of [-0.08, 0.08]) D.add(w, 'plane', { x });
  const t = new N.Tape(N.page('冲突约束', w));
  t.advance();
  assert.ok(t.now.solverLimited);
  assert.ok(N.packet(t).frames[1].incomplete);
  assert.equal(R.series(t, 1, 'speed', 0, 1)[1], null);
  assert.ok(R.csv(t).trim().endsWith(',1'));
  t.change('移走一面墙', (s) => D.remove(s, 3));
  t.advance();
  assert.ok(!t.now.solverLimited);
});

test('高密度观测导出超出浏览器近期日志的事件，溢出不污染下一帧', () => {
  const w = world();
  for (let i=0; i<6; i++) ball(w, { y: (i-2.5)*0.3, vx: 80, x: -2 });
  for (let i=0; i<12; i++) D.add(w, 'probe', { rad: 1 });
  const t = new N.Tape(N.page('多仪器', w));
  t.advance();
  assert.equal(t.now.events.length, 100);
  assert.equal(D.frameEvents(t.now).length, 144);
  t.change('存档', () => {});
  t.advance();
  const result = N.packet(t);
  assert.equal(result.frames[1].events.length, 144);
  assert.equal(result.frames[2].events.length, 0);
  N.restore(result);
});

test('API、MCP 与场景共用计时与受力读数，拒绝无效设置及损坏的读数', () => {
  const input = {
    steps: 1, environment: {gravity:0}, balls: [{ x:-0.5,y:0,z:1.25,vx:20,massKg:1 }],
    instruments: [{kind:'timer',rad:0.1},{kind:'probe',rad:0.1}],
  };
  const r = call('world_macro', input).frames[1];
  assert.deepEqual(r.events.map((e) => e.type), ['sense','cross','leave']);
  close(r.instruments[0].latest.seconds, 0.025);
  close(r.balls[0].stepReading.actualAcceleration.x, 0);
  assert.throws(() => call('world_macro', {...input,instruments:[{kind:'timer', direction:'bad'}]}));
  const t = new N.Tape(N.page('校验', C.timingScene()));
  run(t, 8);
  t.change('存档', () => {});
  for (const mutate of [
    (s) => {s[1].latest.seconds = -1;},
    (s) => {s[1].direction = 'bad';},
    (s) => {s[0].stepReading.meanNormal = null;},
  ]) {
    const f = structuredClone(t.page);
    mutate(f.edits.at(-1).state.bodies);
    assert.throws(() => N.validate(f));
  }
});
