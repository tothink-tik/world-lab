'use strict';
// Fit one piecewise-ballistic hypothesis to a previous velocity trace. Neither fit
// nor project has access to the simulator, its gravity, surfaces or event log.
const LiveRebound = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const L = node ? require('./learning.js') : ObservationLearning;
  const A = node ? require('./live-discovery.js') : LiveDiscovery;
  const dt = D.macro.dt,
    version = 'world-lab/rebound-1';
  const near = (a, b, tol = 1e-7) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
  const finite = (x) => Number.isFinite(x) && Math.abs(x) < 1e5;
  const fmt = (v) => (Number.isFinite(v) ? String(+v.toPrecision(6)) : '—');
  function contact(gap, g, v0) {
    if (!finite(gap) || gap < 0.01) throw Error('球底须高于平面至少 0.01 m');
    const speed = Math.sqrt(v0 * v0 + 2 * g * gap);
    // Select the future descending root without subtractive cancellation.
    return { speed, time: v0 < 0 ? (2 * gap) / (speed - v0) : (v0 + speed) / g };
  }
  function fit({ gap, training, later }) {
    const before = L.samples(training, 4),
      samples = L.samples(later, 2);
    if (
      before[0].x < 0 ||
      before.at(-1).x >= samples[0].x ||
      ![...before, ...samples].every((r) => finite(r.x) && finite(r.y))
    )
      throw Error('训练时刻与后续采样必须分开');
    const model = L.train(before, 'linear');
    const { slope, intercept: v0 } = model.coefficients;
    const g = -slope;
    if (!finite(g) || g < 0.001 || !finite(v0) || model.cv > 1e-5)
      throw Error('初段记录不符合竖直匀加速假设');
    const { time, speed } = contact(gap, g, v0);
    if (time <= before.at(-1).x) throw Error('训练阶段已经发生接触');
    // The velocity jump relative to free fall is constant until the next hit.
    // Exclude a sample exactly on the contact boundary (pre/post is ambiguous).
    const jumps = [];
    for (const { x, y } of samples) {
      const jump = y - (v0 - g * x);
      if (x < time - 1e-5 && Math.abs(jump) > 1e-4) throw Error('预计接触前已有明显偏差');
      if (x <= time + 1e-5) continue;
      if (jumps.length && !near(jumps[0], jump, 1e-5)) break;
      jumps.push(jump);
    }
    if (jumps.length < 2) throw Error('需要首次接触后的至少两次连续自由运动读数');
    const raw = jumps.reduce((a, b) => a + b, 0) / jumps.length / speed - 1;
    if (!finite(raw) || raw < 0.03 || raw > 1.02)
      throw Error('没有可辨识的被动反弹，请换用带反弹的平面');
    return { g, v0, time, speed, e: Math.min(1, raw), raw, count: jumps.length };
  }
  function canonical(data) {
    if (
      data?.version !== version ||
      ![data.meter, data.subject, data.plane].every((v) => Number.isSafeInteger(v) && v > 0) ||
      new Set([data.meter, data.subject, data.plane]).size !== 3 ||
      ![data.radius, data.floor, data.sourceZ, data.z, data.x, data.y].every(finite) ||
      data.radius <= 0 ||
      near(data.z, data.sourceZ)
    )
      throw Error('请选择与原实验不同且有效的初始高度');
    const { meter, subject, plane, radius, floor, sourceZ, z, x, y } = data;
    const training = L.samples(data.training, 4),
      later = L.samples(data.later, 2);
    const parameters = fit({ gap: sourceZ - floor - radius, training, later });
    const { g, v0, e } = parameters;
    const { time, speed } = contact(z - floor - radius, g, v0);
    // Stop before the next contact. The hypothesis contains only one bounce.
    const last = Math.min(
      Math.floor((time + (2 * e * speed) / g - 1e-5) / dt),
      Math.ceil(time / dt) + 10,
    );
    if (time < 2 * dt || last > 400 || last < Math.ceil(time / dt) + 2)
      throw Error('当前高度不适合分辨一次反弹，请调整高度后再试');
    return {
      version,
      meter,
      subject,
      plane,
      radius,
      floor,
      sourceZ,
      z,
      x,
      y,
      training,
      later,
      parameters,
      time,
      speed,
      last,
    };
  }
  function predict(r, i) {
    const { g, v0, e } = r.parameters;
    const t = i * dt,
      base = v0 - g * t,
      after = Math.max(0, t - r.time);
    const rise = (1 + e) * r.speed;
    return {
      frame: i,
      t,
      base,
      vz: base + (t > r.time ? rise : 0),
      z: r.z + v0 * t - (g * t * t) / 2 + after * rise,
    };
  }
  function trajectory(r) {
    const states = Array.from({ length: r.last + 1 }, (_, frame) => {
      const { z, vz } = predict(r, frame);
      return {
        frame,
        bodies: [
          { id: r.subject, k: 'ball', x: r.x, y: r.y, z, vx: 0, vy: 0, vz, radius: r.radius },
        ],
      };
    });
    return {
      first: 0,
      last: r.last,
      model: '单次反弹回归',
      target: r.subject,
      parameters: { ...r.parameters },
      states,
    };
  }
  // This adapter supplies the learner with geometry and measured data only.
  function prepare(tape, result, z) {
    const r = A.restore(result),
      s = r.series,
      w = tape.states[0];
    if (!w || !s || s.channel !== 'vz' || s.every !== 1 || r.fit?.kind !== 'linear')
      throw Error('请从每步采样的 Z 速度仪表训练自由落体直线');
    const b = D.byId(w, s.subject),
      m = D.byId(w, s.id),
      surfaces = w.bodies.filter((o) => o.k === 'plane');
    const wall = surfaces[0];
    if (
      b?.k !== 'ball' ||
      b.pin ||
      b.held ||
      b.vx ||
      b.vy ||
      b.fx ||
      b.fy ||
      w.macro?.gx ||
      w.macro?.gy ||
      w.macro?.air ||
      surfaces.length !== 1 ||
      wall.rx ||
      wall.ry ||
      wall.solid !== 'bounce' ||
      w.bodies.some((o) => o !== b && o !== wall && o.k !== 'meter') ||
      m?.channel !== 'vz' ||
      m.subject !== b.id ||
      w.triggers.some((o) => o.action !== 'pause') ||
      tape.page.edits.some((e) => e.state.frame > 0 && e.state.frame <= tape.now.frame)
    )
      throw Error('需要同页单球竖直运动、单个水平反弹面和全程未变的条件');
    const checked = A.meterCheck(tape, r);
    if (checked.intervened || checked.interrupted || checked.checked.length !== s.future.length)
      throw Error('请先在原条件下完成整段预测核对');
    const training = L.samples(r.training, 4);
    for (const row of training) {
      const i = Math.round(row.x / dt),
        state = tape.states[i],
        sensor = state && D.byId(state, s.id);
      if (sensor?.readAt !== i || !near(row.x, i * dt) || !near(sensor.reading, row.y))
        throw Error('训练集与本页实际读数不符');
    }
    const seed = canonical({
      version,
      meter: m.id,
      subject: b.id,
      plane: wall.id,
      x: b.x,
      y: b.y,
      z,
      radius: b.radius,
      floor: wall.z,
      sourceZ: b.z,
      training,
      later: checked.checked,
    });
    return seed;
  }
  function trial(tape, result, z) {
    const record = prepare(tape, result, z);
    // Freeze both hypotheses before advancing the new independent world.
    const w = structuredClone(tape.states[0]);
    D.byId(w, record.subject).z = z;
    w.triggers = [
      {
        when: 'clock',
        at: record.last,
        action: 'pause',
        target: 0,
        source: 0,
        value: 0,
        done: false,
      },
    ];
    return { record, w };
  }
  function measure(tape) {
    const r = tape.page.rebound;
    if (!r) return null;
    const upto = Math.min(tape.now.frame, r.last),
      rows = [];
    let missed = 0;
    for (let i = 1; i <= upto; i++) {
      const w = tape.states[i],
        m = w && D.byId(w, r.meter),
        b = w && D.byId(w, r.subject);
      if (
        !b ||
        b.k !== 'ball' ||
        m?.k !== 'meter' ||
        m.subject !== b.id ||
        m.channel !== 'vz' ||
        m.readAt !== i ||
        !Number.isFinite(m.reading) ||
        w.eventLimit ||
        w.solverLimited
      ) {
        missed++;
        continue;
      }
      const p = predict(r, i);
      rows.push({
        ...p,
        y: m.reading,
        actualZ: b.z,
        baseError: p.base - m.reading,
        error: p.vz - m.reading,
      });
    }
    const mean = (key) =>
      rows.length ? rows.reduce((s, p) => s + Math.abs(p[key]), 0) / rows.length : null;
    const edited =
      tape.page.edits[0].action !== '冻结两种预测' ||
      tape.page.edits.some((e, i) => i > 0 && e.state.frame <= upto) ||
      tape.now.events.some((e) => e.frame <= upto && e.type === 'trigger' && e.action !== 'pause');
    return {
      upto,
      rows,
      missed,
      edited,
      baseline: mean('baseError'),
      revised: mean('error'),
      complete: !missed && rows.length === r.last,
    };
  }
  function note(r, q) {
    const intro =
      '从球心 Z = ' +
      fmt(r.sourceZ) +
      ' m 的观测估计向下加速度 ' +
      fmt(r.parameters.g) +
      ' m/s² 和组合恢复系数 ' +
      fmt(r.parameters.e) +
      '。改用球心 Z = ' +
      fmt(r.z) +
      ' m，预计首次接触在 ' +
      fmt(r.time) +
      ' s。';
    const result = q.rows.length
      ? '已核对 ' +
        q.rows.length +
        ' / ' +
        r.last +
        ' 次。竖直速度平均绝对误差，自由落体 ' +
        fmt(q.baseline) +
        ' m/s，单次反弹 ' +
        fmt(q.revised) +
        ' m/s。'
      : '等待本页独立采样。';
    return (
      intro +
      result +
      (q.edited ? '复验条件有改动。' : '') +
      (q.missed ? '有 ' + q.missed + ' 步缺测。' : '') +
      '只检验一次竖直反弹，不能分离两种材料的贡献。'
    );
  }
  function csv(q) {
    return (
      [
        'frame,t_s,free_vz_m_s,bounce_vz_m_s,measured_vz_m_s,free_error_m_s,bounce_error_m_s,bounce_z_m,measured_z_m',
        ...q.rows.map((p) =>
          [p.frame, p.t, p.base, p.vz, p.y, p.baseError, p.error, p.z, p.actualZ].join(','),
        ),
      ].join('\r\n') + '\r\n'
    );
  }
  return { fit, canonical, predict, trajectory, prepare, trial, measure, note, csv };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveRebound;
