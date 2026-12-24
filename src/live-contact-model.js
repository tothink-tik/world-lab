'use strict';
// The learner sees only kinematic observations in an orthogonal contact frame.
// It has no simulator dependency and does not receive either surface's material.
const LiveContactModel = (() => {
  const P = typeof module === 'object' && module.exports ? require('./physics.js') : WorldPhysics;
  const { V, offset, diff, times, inner, cross, norm, unit } = P;
  const zero = () => V(0, 0, 0);
  const near = (a, b) => Math.abs(a - b) < 1e-8 * Math.max(1, Math.abs(a), Math.abs(b));
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const valid = (x, max = 1e5) => Number.isFinite(x) && Math.abs(x) <= max;
  const kinds = { bounce: '反弹与摩擦', stick: '吸附停止', pass: '穿过表面' };
  const checks = Object.freeze(
    [
      { u: 1.65, t: 0.32, s: 0.08, angle: 32 },
      { u: 2.25, t: 3.4, s: -1.3, angle: 117 },
      { u: 1.4, t: 1.1, s: 2, angle: -57 },
      { u: 2.8, t: 7.3, s: -0.6, angle: 165 },
    ].map(Object.freeze),
  );
  function input(raw) {
    if (
      !raw ||
      !valid(raw.u, 20) ||
      raw.u < 0.1 ||
      !valid(raw.t, 60) ||
      raw.t < 0 ||
      !valid(raw.s, 20) ||
      !valid(raw.angle, 360)
    )
      throw Error('入射条件超出范围。法向 0.1～20，切向 0～60，轮缘速度 ±20 m/s，方位角 ±360°');
    const { u, t, s, angle } = raw;
    return { u, t, s, angle };
  }
  function observation(raw) {
    const { n, v, w } = raw || {};
    if (![n, v, w].every((x) => valid(x, 300))) throw Error('缺少碰撞后的速度观测');
    return { ...input(raw), n, v, w };
  }
  // u = closing speed, t = tangential speed, s = radius times spin;
  // n,v,w are the three corresponding signed readings after the experiment.
  function estimate(rows) {
    const tangential = rows.filter((r) => r.t > 0);
    const same = rows.every((r) => near(r.n, -r.u) && near(r.v, r.t) && near(r.w, r.s));
    const stopped = rows.every((r) => near(r.n, 0) && near(r.v, 0) && near(r.w, 0));
    if (same && tangential.length >= 2) return { mode: 'pass', complete: true };
    if (stopped && tangential.length >= 2) return { mode: 'stick', complete: true };
    const es = rows.map((r) => r.n / r.u),
      e = mean(es);
    if (tangential.length < 2) return { mode: 'pending', complete: false };
    if (!es.every((x) => near(x, e)) || e < -1e-8 || e > 1 + 1e-8)
      throw Error('法向读数无法由一个固定恢复系数解释，请核对实验条件');
    const base = { mode: 'bounce', e: Math.max(0, Math.min(1, e)) };
    const slopes = [],
      caps = [],
      spin = [];
    for (const r of tangential) {
      const delta = r.t - r.v;
      if (delta < -1e-8 || delta > r.t + 1e-8) throw Error('切向读数不满足减速假设');
      slopes.push(delta / r.t);
      caps.push(delta / (r.u + r.n));
      if (delta > 1e-10) spin.push(r.w / delta);
      else if (!near(r.w, 0)) throw Error('检测到未解释的额外旋转');
    }
    if (!spin.length)
      return { ...base, frictionless: true, mu: 0, beta: null, gain: null, complete: true };
    const gain = mean(spin),
      beta = Math.max(...slopes),
      mu = Math.max(...caps);
    if (!spin.every((k) => near(k, gain)) || gain < 0 || gain > 100)
      throw Error('自转响应不是稳定比例，请增加观测或更换模型');
    const proportional = slopes.every((k) => near(k, beta));
    const saturated = caps.every((k) => near(k, mu));
    if (proportional || saturated)
      return {
        ...base,
        complete: false,
        gain,
        ...(proportional
          ? { beta, muMin: mu, need: 'faster' }
          : { mu, betaMin: beta, need: 'slower' }),
      };
    if (!tangential.every((r) => near(r.t - r.v, Math.min(beta * r.t, mu * (r.u + r.n)))))
      throw Error('单一分段摩擦规律无法解释这些观测');
    return { ...base, complete: true, gain, beta, mu };
  }
  function choose(prior) {
    if (!prior.length) return { u: 1.35, t: 0, s: 0, angle: 0, reason: '正入射，记录法向变化' };
    if (prior.length === 1)
      return { u: 1.5, t: 0.54, s: 0, angle: 0, reason: '增加切向速度，检查摩擦与自转' };
    if (prior.length === 2)
      return { u: 1.9, t: 2.28, s: 0, angle: 90, reason: '更换方位与入射比，区分滑动和停止' };
    const fit = estimate(prior);
    if (fit.complete) return null;
    const last = prior.at(-1);
    const u = prior.length % 2 ? 1.25 : 1.7;
    const ratios = prior.filter((r) => r.t > 0).map((r) => r.t / r.u);
    const ratio = fit.need === 'faster' ? Math.max(...ratios) * 2.5 : Math.min(...ratios) / 5;
    if (ratio > 34 || ratio < 1e-7) return null;
    return {
      u,
      t: ratio * u,
      s: 0,
      angle: (last.angle + 67) % 360,
      reason:
        fit.need === 'faster'
          ? '只有比例段，增加切速寻找滑动上限'
          : '只有滑动段，降低切速测量比例段',
    };
  }
  function calibrate(rows) {
    if (!Array.isArray(rows) || rows.length < 3 || rows.length > 12)
      throw Error('需要 3 至 12 次探测');
    const training = [];
    for (const raw of rows) {
      const expected = choose(training),
        r = observation(raw);
      if (!expected || !['u', 't', 's', 'angle'].every((k) => near(expected[k], r[k])))
        throw Error('探测数据不符合逐步选点顺序');
      training.push({ ...r, reason: expected.reason });
    }
    return { training, fit: estimate(training) };
  }
  const slowdown = (m, u, q) => (m.frictionless ? 0 : Math.min(m.beta * q, m.mu * (1 + m.e) * u));
  function predict(model, raw) {
    const { u, t, s } = input(raw);
    if (!model?.complete) throw Error('样本不足，请增加探测次数');
    if (model.mode === 'pass') return { n: -u, v: t, w: s };
    if (model.mode === 'stick') return { n: 0, v: 0, w: 0 };
    const d = slowdown(model, u, Math.abs(t - s)) * Math.sign(t - s);
    return { n: model.e * u, v: t - d, w: s + (model.gain || 0) * d };
  }
  function score(model, rows) {
    if (!model.complete) {
      if (rows?.length !== 0) throw Error('未完成拟合，不能添加检验结果');
      return { tests: [] };
    }
    if (!Array.isArray(rows) || rows.length !== checks.length) throw Error('请保留四次独立核对');
    const tests = checks.map((spec, i) => {
      const a = observation(rows[i]);
      if (!['u', 't', 's', 'angle'].every((k) => near(a[k], spec[k])))
        throw Error('留出观测与入射条件不符');
      const p = predict(model, spec);
      return {
        ...a,
        predicted: p,
        velocityError: Math.hypot(a.n - p.n, a.v - p.v),
        spinError: Math.abs(a.w - p.w),
        freeError: Math.hypot(a.n + a.u, a.v - a.t),
      };
    });
    const avg = (k) => mean(tests.map((r) => r[k]));
    return { tests, velocity: avg('velocityError'), rim: avg('spinError'), free: avg('freeError') };
  }
  // Known geometry, initial conditions and prescribed acceleration only.
  // Use a continuous analytical trajectory, independent of D.step's substeps.
  function initial(raw) {
    const vec = (p) => {
      if (!p || ![p.x, p.y, p.z].every((x) => valid(x, 1e12))) throw Error('三维向量无效');
      return V(p.x || 0, p.y || 0, p.z || 0);
    };
    const { first, target, wall, radius } = raw || {};
    if (
      !Number.isSafeInteger(first) ||
      first < 0 ||
      first > 1e6 ||
      ![target, wall].every((i) => Number.isSafeInteger(i) && i > 0) ||
      target === wall ||
      !valid(radius, 100) ||
      radius <= 0
    )
      throw Error('检查预测起点、对象与半径');
    const normal = vec(raw.normal);
    if (!near(norm(normal), 1)) throw Error('接触法向必须是单位向量');
    return {
      first,
      target,
      wall,
      radius,
      normal,
      start: vec(raw.start),
      velocity: vec(raw.velocity),
      omega: vec(raw.omega),
      acc: vec(raw.acc),
      origin: vec(raw.origin),
    };
  }
  function solve(p, m, dt) {
    if (!m?.complete) throw Error('请先增加探测次数再预测');
    const { start, velocity, normal: n, radius: r, omega, origin, acc } = p;
    const gap = inner(diff(start, origin), n) - r,
      b = inner(velocity, n),
      a = inner(acc, n);
    if (gap < 0.0001) throw Error('请让球离开平面至少 0.1 mm，或换入射条件在新页核对');
    const disc = b * b - 2 * a * gap;
    const u = Math.sqrt(Math.max(disc, 0));
    const time = b <= 0 ? (2 * gap) / (u - b) : (-u - b) / a;
    if (disc <= 0 || !Number.isFinite(time) || time <= 0 || time > 5)
      throw Error('按当前运动，5 秒内没有有效入射。可换条件在新页核对');
    if (u < 0.05) throw Error('入射速度太低，请提高速度再检查回弹');
    const free = (t) => ({
      point: offset(offset(start, velocity, t), acc, (t * t) / 2),
      v: offset(velocity, acc, t),
      spin: omega,
    });
    const incident = free(time),
      v = incident.v;
    const slip = offset(offset(v, n, u), cross(omega, n), -r);
    const delta = m.mode === 'bounce' ? times(unit(slip), slowdown(m, u, norm(slip))) : zero();
    const departed =
      m.mode === 'stick'
        ? zero()
        : m.mode === 'pass'
          ? v
          : diff(offset(v, n, (1 + m.e) * u), delta);
    const spin = m.mode === 'stick' ? zero() : offset(omega, cross(n, delta), (m.gain || 0) / r);
    const returnTime = a < 0 && m.mode === 'bounce' ? (2 * m.e * u) / -a : Infinity;
    const steps = Math.min(Math.ceil(time / dt) + 9, Math.floor((time + returnTime - 1e-8) / dt));
    if (steps * dt <= time) throw Error('下次接触太近，缺少独立的撞后读数，请用无重力新页核对');
    const after = (t) => {
      const d = t - time;
      if (d < 0 || m.mode === 'pass') return free(t);
      if (m.mode === 'stick') return { point: incident.point, v: zero(), spin };
      return {
        point: offset(offset(incident.point, departed, d), acc, (d * d) / 2),
        v: offset(departed, acc, d),
        spin,
      };
    };
    return { time, steps, free, after, incident, departed, spin };
  }
  return { kinds, checks, input, observation, choose, calibrate, predict, score, initial, solve };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveContactModel;
