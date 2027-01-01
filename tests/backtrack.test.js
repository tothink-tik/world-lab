'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/live-protocol');
const P = require('../src/live-protocol-plan');
const IO = require('../src/live-protocol-io');
const B = require('../src/live-builder');
const N = require('../src/live-notebook');
const q = (i) => A.recovery[i][1];
const run = (entry, options = {}) =>
  B.complete(A.run(typeof entry === 'number' ? q(entry) : entry, options));
const near = (x, y, d = 1e-5) =>
  assert.ok(Number.isFinite(x) && Math.abs(x - y) < d, x + ' vs ' + y);
function replay(r) {
  assert.ok(r.verified, r.stages.at(-1).reason);
  const t = new N.Tape(N.restore(JSON.parse(JSON.stringify(IO.scene(r)))));
  for (const s of r.stages) {
    assert.equal(t.now.frame, s.from);
    while (t.now.frame < s.terminal.frame) t.advance();
    assert.deepEqual(P.snapshot(t.now), s.terminal);
  }
  assert.equal(t.now.frame, r.checks.at(-1).frame);
  assert.ok(r.checks.every((c) => c.passed));
}
test('后段偏差触发真实的前段试算、撤回、重新积分和逐段复验', () => {
  let frames = 0;
  const events = [],
    it = A.run(q(0), {}, () => {
      frames++;
    });
  let r;
  for (;;) {
    const step = it.next();
    if (step.done) {
      r = step.value;
      break;
    }
    events.push(step.value);
  }
  replay(r);
  const b = r.backtracks[0];
  assert.deepEqual([b.failed, b.from, b.baseline.posx], [3, 1, 2.8]);
  assert.ok(frames >= r.frames);
  assert.ok(events.some((e) => e.event === 'trial' && e.segment === 2 && e.frame === 1));
  assert.equal(events.filter((e) => e.event === 'adopt').length, 1);
  assert.deepEqual(
    events.filter((e) => e.kind === 'replay').map((e) => e.tick),
    Array.from({ length: 70 }, (_, i) => i + 1),
  );
  assert.equal(b.before.at(-1).status, 'blocked');
  assert.deepEqual(
    b.controls.map((c) => c.failedAt),
    [3],
  );
  assert.equal(b.controls[0].values.posx, 2.8);
  near(b.after.posx, 4.2);
  near(b.applied[0], 0.6);
  assert.ok(b.rows.every((row) => row.trail.map((t) => t.stage).join(',') === '1,2,3'));
  assert.ok(b.rows.every((row) => row.params[0] >= 0.1 && row.params[0] <= 0.9));
  assert.ok(b.rows.some((row) => row.forecast));
  assert.equal(r.stages[2].original.readings.posx.value, 2.8);
  near(r.stages[2].selected.readings.posx.value, 4.2);
  assert.equal(r.stages[1].start.objects[0][5], r.stages[0].terminal.objects[0][5]);
});
test('电偏转器和推力器只在允许的上游安装，重力与电荷量纲分开', () => {
  for (const [i, kind, strength, key, target] of [
    [1, 'electric', -0.2, 'posy', 0.25],
    [2, 'thrust', 4, 'posx', 5.75],
  ]) {
    const r = run(i);
    replay(r);
    const b = r.backtracks[0];
    const w = r.page.edits[0].state;
    assert.equal(w.pulse.drive.kind, kind);
    assert.equal(w.pulse.drive.steps, 10);
    near(w.pulse.drive.value, strength);
    near(b.after[key], target);
    assert.match(b.boundary.lines.join(' '), /驱动冲量/);
    assert.equal(b.controls[0].values[key], b.baseline[key]);
    assert.ok(!r.stages[1].action.pulse);
    assert.equal(run(i, { hardware: false }).verified, false);
  }
});
test('中段修复 CO 断键时刻时保留第一段和同一对原子，撤回后恢复原断键读数', () => {
  const r = run(5),
    direct = run(5, { backtrack: false }),
    b = r.backtracks[0];
  replay(r);
  assert.deepEqual([b.failed, b.from, b.baseline.cleaveTime, b.after.cleaveTime], [3, 2, 5.1, 6]);
  assert.equal(b.controls[0].values.cleaveTime, 5.1);
  assert.deepEqual(r.stages[0], direct.stages[0]);
  assert.ok(b.priorBoundary.relative.E > 0 && b.boundary.relative.E < 0);
  near(b.boundary.relative.K + b.boundary.relative.V, b.boundary.relative.E);
  assert.equal(r.stages[1].start.bonds.length, 1);
  assert.equal(r.stages[2].terminal.bonds.length, 0);
  assert.ok(b.rows.every((row) => row.trail[0].from === 70));
});
test('补料要有明确授权。原分支缺氢，补料后再靠成键和场响应完成第三段', () => {
  const r = run(3),
    b = r.backtracks[0];
  replay(r);
  assert.deepEqual(
    [b.baseline.products, b.after.products, b.controls[0].values.products],
    [0, 1, 0],
  );
  assert.equal(b.before[0].terminal.objects.length, 1);
  assert.deepEqual(
    r.stages[0].start.objects.map((o) => o[1]),
    ['o', 'h'],
  );
  assert.deepEqual(
    r.stages[1].start.objects.map((o) => o[1]),
    ['o', 'h', 'h'],
  );
  assert.equal(r.stages[2].selected.readings.products.value, 1);
  near(r.stages[2].selected.readings.induced.value, 0.01);
  for (const text of [q(3).replace('允许补料', '禁止补料'), q(3).replace('允许补料，', '')]) {
    const blocked = run(text);
    assert.ok(!blocked.verified);
    assert.equal(blocked.stages[2].status, 'skipped');
    assert.equal(blocked.stages[0].terminal.objects.length, 1);
  }
});
test('热浴只在授权阶段供能且功率受限，后一段保持断电', () => {
  const r = run(4),
    b = r.backtracks[0];
  replay(r);
  assert.ok(b.applied[0] > 0 && b.applied[0] < 2500);
  assert.equal(b.axes[0].stage, 0);
  near(b.after.sphereK, 306, 0.1);
  assert.ok(b.controls[0].values.sphereK < 301);
  const low = run(q(4).replace('2500', '250'));
  assert.equal(low.verified, false);
  assert.ok(low.backtracks[0].rows.every((t) => t.params[0] <= 250));
  assert.ok(low.stages[1].rounds.every((d) => d.status !== 'heater'));
});
test('不同阶段的两个旋钮共同调整，逐项撤回分别破坏目标', () => {
  for (const [i, key, value] of [
    [9, 'posy', 1.2],
    [10, 'posz', -2],
    [18, 'velx', 0.7],
  ]) {
    const r = run(i),
      b = r.backtracks[0];
    replay(r);
    near(b.after[key], value);
    assert.equal(b.controls.length, 2);
    assert.ok(b.controls.every((c) => !c.passed));
    assert.equal(new Set(b.axes.map((a) => a.stage)).size, i === 9 ? 1 : 2);
  }
});
test('保护先前目标。两次回溯分配同一预算，第二次不能抹去第一次结果', () => {
  const r = run(14);
  replay(r);
  assert.equal(r.backtracks.length, 2);
  const [first, second] = r.backtracks;
  assert.equal(second.budget, 20 - first.rows.length);
  near(r.stages[1].selected.readings.posx.value, 1.2);
  near(r.stages[2].selected.readings.posy.value, 0.8);
  assert.ok(second.rows.some((row) => !row.feasible && row.where === 2 && row.trail.length === 2));
  const small = run(14, { branchBudget: first.rows.length });
  assert.ok(!small.verified);
  assert.equal(small.resolved, 2);
  near(small.stages[1].selected.readings.posx.value, first.after.posx);
  assert.deepEqual(small.stages[0].terminal, second.before[0].terminal);
  assert.throws(() => IO.scene(small));
});
test('保护前段约束并给出冲突证据。搜索未收敛不会被称为不可行', () => {
  const r = run(11),
    b = r.backtracks[0];
  assert.equal(r.verified, false);
  assert.equal(b.rows.length, 0);
  assert.deepEqual(b.conflict.allowed, [0.49, 0.51]);
  assert.deepEqual(b.conflict.required, [0.745, 0.755]);
  assert.equal(r.resolved, 1);
  assert.equal(r.stages[0].terminal.objects[0][2], 1);
  const small = run(0, { branchBudget: 1 });
  assert.equal(small.backtracks[0].conflict, undefined);
  assert.equal(small.backtracks[0].rows.length, 1);
  assert.equal(small.verified, false);
  assert.equal(small.stages[0].terminal.objects[0][2], 0.8);
});
test('锁定前序、仅诊断、零次修正、禁用回溯和固定本段均被尊重', () => {
  for (const policy of [{ repair: false }, { backtrack: false }, { repairLimit: 0 }]) {
    const r = run(0, policy);
    assert.ok(!r.verified && !r.backtracks.length);
  }
  for (const text of ['锁定前序', '只诊断', '本段锁定']) {
    const r = run(q(0).replace('先放', '先' + text + '，放'));
    assert.ok(!r.verified && !r.backtracks.length);
  }
  assert.ok(run(12).verified);
  assert.ok(!run(q(12).replace('小球', '小球，初速X 0 m/s')).verified);
  for (const policy of [
    { branchBudget: 0 },
    { branchBudget: 49 },
    { branchBudget: 1.1 },
    { backtrack: 0 },
    { learn: 'true' },
  ]) {
    assert.throws(() => A.plan(q(0), policy));
  }
});
test('追加探测器可同句记录。固定装置不会被移动，缺测保持为空，实际过门才算通过', () => {
  for (const [i, key, time] of [
    [15, 'gateTime', 1],
    [16, 'probeTime', 2],
    [17, 'cleaveTime', 1.7],
  ]) {
    const r = run(i),
      b = r.backtracks[0];
    replay(r);
    assert.equal(b.baseline[key], null);
    near(b.after[key], time);
    assert.equal(r.stages.at(-1).goals.length, 0);
    assert.equal(b.rows[0].complete, false);
    if (i !== 17) assert.equal(b.rows[1].phase, 'aim');
  }
  const miss = run(q(16).replace('1.2,0,1.25', '1.2,0,0'), { branchBudget: 4 });
  assert.equal(miss.verified, false);
  assert.equal(miss.stages[1].metric, 'probeTime');
  assert.ok(miss.backtracks[0].rows.every((t) => t.measured.probeTime === null));
});
test('交接达标后仍漂移，利用未过关的前段响应联合修正场强与发射速度，检查整个保持区间', () => {
  for (const target of [0.3, 0.26, 0.35]) {
    const text = q(19).replace('0.3 Å/fs。', '' + target + ' Å/fs。');
    const r = run(text),
      b = r.backtracks[0];
    replay(r);
    assert.ok(b.projected);
    assert.ok(b.rows.some((t) => t.where === 1 && !t.feasible && t.trail.length === 1));
    assert.ok(b.rows.some((t) => t.phase === 'project'));
    assert.ok(b.rows[0].trail.at(-1).stability.channels[0].failed);
    const s = r.stages[1].selected;
    assert.ok(s.stability.pass);
    assert.equal(s.readings.velx.samples.length, 41);
    assert.ok(
      s.readings.velx.samples.every((y) => Math.abs(y - target) <= r.stages[0].goals[0].tolerance),
    );
  }
});
test('与故障无关的冗余调节被撤回，最终方案重新积分', () => {
  const r = run(
    '先在零重力放一个小球，调节初速 X 1 到 5 m/s，观察1秒，记录末位置X。然后调节重力0到6 m/s²，观察1秒，要求末位置 X 8米，最终高度 -1 米。',
  );
  replay(r);
  const b = r.backtracks[0];
  assert.equal(b.edits.length, 1);
  assert.equal(b.applied[1], b.axes[1].value);
  assert.equal(b.discarded[0].passed, true);
  assert.equal(b.controls.length, 1);
});
