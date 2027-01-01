'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../src/live-dynamics');
const A = require('../src/live-protocol');
const B = require('../src/live-builder');
const P = D.pulse,
  H = D.matter;
const near = (a, b, t = 1e-8) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < t, a + ' vs ' + b);
test('矩形、渐强、渐弱、三角的逐步积分在所有允许的步数下守恒，奇数步包含峰顶', () => {
  for (const profile of ['flat', 'rise', 'fall', 'triangle']) {
    for (let n = 1; n <= 600; n++) {
      const d = { profile, steps: n, kind: 'electric', axis: 'z', value: 0.7 },
        dt = 0.1;
      assert.ok(P.valid(d, false) && !P.valid(d, true));
      const s = Array.from({ length: n }, (_, j) => P.weight(d, j));
      assert.ok(s.every((t) => t > 0 && t <= 1));
      assert.equal(P.weight(d, -1), 0);
      assert.equal(P.weight(d, n), 0);
      near(
        s.reduce((a, b) => a + b, 0),
        profile === 'flat' ? n : n / 2,
      );
      const m = P.moments(d, dt, (n + 37) * dt);
      near(m.impulse, profile === 'flat' ? n * dt : (n * dt) / 2);
      if (profile === 'triangle' || profile === 'flat') near(m.first, (m.impulse * n * dt) / 2);
      if (profile === 'rise') near(m.first, (dt ** 2 * (4 * n * n - 1)) / 12);
      if (profile === 'fall') near(m.first, (dt ** 2 * (2 * n * n + 1)) / 12);
      const i = n >> 1;
      near(P.moments(d, dt, i * dt).impulse + P.moments(d, dt, (n - i) * dt, i).impulse, m.impulse);
    }
  }
  assert.ok(
    !P.valid({ kind: 'electric', axis: 'y', value: 0.5, steps: 5, profile: 'toString' }, false),
  );
});
test('四种脉冲真实进入小球与电子受力，撤场后按末速度运动，功与动能差相等', () => {
  for (const profile of ['矩形', '三角', '渐强', '渐弱'])
    for (const i of [6, 7]) {
      const q = A.recovery[i][1]
        .replace('脉冲', profile + '脉冲')
        .replace('0.5秒', '0.55秒')
        .replace('1fs', '1.1fs');
      const job = B.complete(A.run(q));
      assert.ok(job.verified);
      const out = job.stages[0].selected.readings;
      const ball = i === 6,
        init = ball ? 1 : 0.2,
        duration = ball ? 0.55 : 1.1,
        force = ball ? 4 : 0.2;
      const mass = ball ? 2 : D.mass(D.add(D.blank(), 'e'));
      const impulse = force * duration * (profile === '矩形' ? 1 : 0.5);
      near(out.pulseImpulse.value, impulse);
      near(out.velx.value, init + impulse / mass, 1e-7);
      near(out.pulseWork.value, (mass / 2) * (out.velx.value ** 2 - init ** 2), 2e-7);
      if (!ball) near(out.pulseWork.value, out.fieldWork.value);
      assert.ok(out.velx.samples.slice(11).every((x) => x === out.velx.value));
      assert.ok(out.pulseWork.samples.slice(11).every((x) => x === out.pulseWork.value));
    }
});
test('同冲量改变作用时刻会改变位移，独立优化终点', () => {
  const q = A.pairs[2][1];
  const results = ['渐强', '三角', '渐弱'].map((k) => {
    const problem = q.replace(
      '允许加装矩形推力器，推力上限8 N，脉冲时长0.5秒',
      '允许加装' + k + '推力器，推力上限8 N，脉冲时长0.75秒',
    );
    const r = B.complete(A.run(problem));
    assert.ok(r.verified);
    const control = r.backtracks[0].rows.find((t) => t.feasible).params[0];
    const result = r.stages[0].selected.readings;
    near(result.velx.value, 1 + (control * 0.75) / 4, 1e-6);
    near(r.stages[1].selected.readings.posx.value, 5.75, 0.02);
    return control;
  });
  assert.ok(results[0] > results[1] && results[1] > results[2]);
});
test('恒力夹具沿实际三维核间轴加载，逐分量核对势能梯度和双体动量', () => {
  const w = D.blank();
  const a = D.add(w, 'n', { x: -0.1, y: 0.1, z: 1 }),
    b = D.add(w, 'o', { x: 1.27, y: -0.53, z: 0.93 });
  D.chemistry.configure(w, { domains: true });
  w.pull = { a: 1, b: 2, force: 7.2 };
  const p = H.pull(w);
  assert.ok(H.validPull(w.pull));
  for (const x of [
    { force: 0 },
    { force: -2 },
    { force: 161 },
    { force: Infinity },
    { k: 4 },
    { length: 3 },
    { b: 1 },
  ])
    assert.ok(!H.validPull({ ...w.pull, ...x }));
  near(Math.hypot(...['x', 'y', 'z'].map((k) => p.force[k])), 7.2);
  for (const k of 'xyz') {
    const orig = a[k],
      dx = 1e-6;
    a[k] = orig + dx;
    const hi = H.pull(w).energy;
    a[k] = orig - dx;
    const lo = H.pull(w).energy;
    a[k] = orig;
    near(p.force[k], -(hi - lo) / (2 * dx), 1e-7);
  }
  const control = structuredClone(w);
  delete control.pull;
  for (let i = 0; i < 25; i++) {
    D.step(w);
    D.step(control);
    for (const k of ['vx', 'vy', 'vz']) near(D.mass(a) * a[k] + D.mass(b) * b[k], 0, 1e-8);
    near(H.pull(w).tension, -7.2);
  }
  assert.ok(a.vx < control.bodies[0].vx && b.vx > control.bodies[1].vx);
});
test('从目标时限安排两个驱动段、漂移和惯性复核，不擅自更改脉宽或上限', () => {
  const q = A.pairs[6][2];
  const plan = A.plan(q);
  assert.equal(plan.stages.length, 4);
  assert.match(plan.stages[0].text, /渐强推力器.*12 N.*0.8 s.*观察1 s/);
  assert.match(plan.stages[1].text, /三角推力器.*12 N.*0.8 s.*观察1 s/);
  assert.match(plan.stages[2].text, /2 s.*5.2 m.*1.2 m\/s/);
  const r = B.complete(A.run(q));
  const s = r.stages[3];
  assert.ok(s.verified && s.selected.readings.velx.samples.length === 21);
  assert.ok(
    s.selected.readings.velx.samples.every((x) => x === r.stages[2].selected.readings.velx.value),
  );
  assert.throws(() => A.plan(q.replace('最后2秒', '最后3秒')), /两个完整驱动窗口/);
  assert.throws(() => A.plan(q.replace('末速度X', '末速度Y')), /同轴/);
  assert.throws(() => A.plan(q + '只能一次驱动'.replace('只能', '只允许')), /单次驱动/);
});
test('规划拒绝额外未识别的条件、量纲错误、装置冲突和越权加装', () => {
  const q = A.pairs[1][2],
    m = A.pairs[0][2],
    ball = A.pairs[2][2];
  for (const problem of [
    q + '末速 3 Å/fs',
    q + '另加2 V/Å',
    q.replace('0.15 Å', '0.15 kg'),
    q.replace('5 fs', '7 fs'),
    q.replace('0.5', '-0.2'),
    q.replace('质子', '质子和电子'),
    q.replace('18 fs', '18.01 fs'),
    q + '禁止加装设备',
    m + '温度 230 K',
    m + '静长 2 Å',
    m + '初速0.01 Å/fs',
    m.replace('N2', 'CO2'),
    m.replace('N2', 'NaCl'),
    m.replace('60 eV/Å', '60 N'),
    m.replace('2.1 Å', '2.1 Å/kg'),
    m.replace('2.1 Å', '0 Å'),
    ball.replace('3 kg', '-3 kg'),
    ball.replace('3 kg', '3 mg'),
    ball.replace('12 N', '12 N/kg'),
    ball.replace('零重力', '重力9.8'),
    ball + '，固定动量 200000',
    A.pairs[5][2].replace('允许改用', '不允许改用'),
  ])
    assert.throws(() => A.plan(problem), undefined, problem);
  assert.throws(() => A.plan(m, { hardware: false }));
});
test('更换单位，调换条件顺序。对新目标、新物质和装置仍由数值驱动', () => {
  const p = A.plan(
    '请设计实验，允许安装恒力夹具，最大拉力50 eV/Å，自主制备氧分子，成键后第0.011 ps 原子间距达到235 pm。',
  );
  assert.match(p.stages[2].text, /2.35 Å/);
  assert.match(p.stages[1].text, /50 eV\/Å/);
  const a = A.plan(
    '请设计实验，最后3000 ms滑行，初速X 60 cm/s，质量3000 g的小球在4秒后到达X 520 cm，允许加装三角推力器，推力上限15 N。',
  );
  assert.match(a.stages[1].text, /5.2 m/);
  assert.match(a.stages[0].text, /3 kg.*0.6 m\/s/);
});
