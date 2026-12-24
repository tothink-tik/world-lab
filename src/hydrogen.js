// Reduced two-body dynamics for world simulation and model training. Units are Å, fs, eV.
// The geometric constraints and bath are shared between both rollouts.
// The reference evaluates a Morse force. The learned rollout receives only
// a fitted radial acceleration function and runs at a coarser time step.
const Hydrogen = (() => {
  'use strict';
  const P = typeof module === 'object' && module.exports ? require('./physics.js') : WorldPhysics;
  const { V, xyz, diff, offset, inner, norm, times, basis, newPlane, model } = P;
  const EQUILIBRIUM = 0.74144;
  const MASS = 104.4,
    DEPTH = 4.6,
    WIDTH = 1.9;
  const STEP = 0.1,
    FRAMES = 400,
    WINDOW = 80;
  const DEFAULTS = Object.freeze({ strength: 1, damping: 0.055 });
  const titles = {
    barrier: '隔离反弹',
    bound: '持续束缚',
    scattered: '相遇后分离',
    missed: '未接近',
    pending: '暂未判定',
  };

  function preset(id = 'B') {
    const left = { ...model('h', -1.9, 0), vx: id === 'C' ? 0.3 : 0.085, vy: 0, vz: 0 };
    const right = { ...model('h', 1.9, 0), vx: -0.085, vy: 0, vz: 0 };
    const wall = { ...newPlane(-0.55, 0, 1.6, 0, 90), separate: id === 'A' ? 'block' : 'allow' };
    return { a: [left, right, wall], rules: { ...DEFAULTS } };
  }

  function potential(r) {
    const z = Math.exp(-WIDTH * (r - EQUILIBRIUM));
    return DEPTH * z * (z - 2);
  }

  // Positive values accelerate the first nucleus toward the second.
  function referenceAcceleration(r) {
    const z = Math.exp(-WIDTH * (r - EQUILIBRIUM));
    return (2 * DEPTH * WIDTH * z * (1 - z)) / MASS;
  }

  function fittedAcceleration(weights) {
    if (!weights || !weights.coefficients?.length) return null;
    const { start, spacing, sigma, coefficients } = weights;
    return (r) => {
      let out = 0;
      for (let j = 0; j < coefficients.length; j++) {
        const d = (r - start - spacing * j) / sigma;
        if (Math.abs(d) < 6) out += coefficients[j] * Math.exp(-0.5 * d * d);
      }
      return out;
    };
  }

  // Beyond the largest observed separation, Gaussian edge oscillations
  // would introduce spurious forces. Continue the learned positive tail
  // with a decay rate estimated from two in-domain samples. No reference
  // force is used here. At the short end extrapolate the local tangent.
  function boundedFit(weights) {
    const fit = fittedAcceleration(weights);
    const [lo, hi] = weights.range;
    const left = fit(lo),
      right = Math.max(0, fit(hi));
    const slope = (fit(lo + 0.001) - left) / 0.001;
    const decay = Math.max(
      0.01,
      Math.log(Math.max(1, fit(hi - 0.4) / Math.max(1e-15, right))) / 0.4,
    );
    return (r) =>
      r < lo ? left + slope * (r - lo) : r > hi ? right * Math.exp(-decay * (r - hi)) : fit(r);
  }

  function validate(scene) {
    if (!Array.isArray(scene?.a) || scene.a.length < 2 || scene.a.length > 8)
      return '需要两个氢原子';
    if (!['strength', 'damping'].every((k) => Number.isFinite(scene.rules?.[k])))
      return '缺少环境参数';
    const { strength, damping } = scene.rules;
    if (strength < 0.4 || strength > 1.6 || damping < 0 || damping > 0.15)
      return '环境参数超出范围';
    for (const [i, item] of scene.a.entries()) {
      if (item?.k !== (i < 2 ? 'h' : 'plane')) return '前两个对象必须是氢原子，其余为平面';
      if (
        !['x', 'y', 'z', 'a'].every((k) => Number.isFinite(item[k])) ||
        Math.abs(item.x) > 4.5 ||
        Math.abs(item.y) > 3 ||
        item.z < -3 ||
        item.z > 4.5 ||
        Math.abs(item.a) > 180
      )
        return '坐标超出范围';
      if (
        i < 2 &&
        !['vx', 'vy', 'vz'].every((k) => Number.isFinite(item[k]) && Math.abs(item[k]) <= 0.5)
      )
        return '各轴速度上限为 0.5 Å/fs';
      if (
        i >= 2 &&
        (!['rx', 'ry'].every((k) => Number.isFinite(item[k]) && Math.abs(item[k]) <= 180) ||
          !['block', 'allow'].includes(item.separate))
      )
        return '平面参数有误';
      if (
        i >= 2 &&
        item.separate === 'block' &&
        scene.a.slice(0, 2).some((h) => Math.abs(P.signed(item, h)) < 0.001)
      )
        return '请将原子移离隔离平面';
    }
    if (norm(diff(scene.a[0], scene.a[1])) < 0.45) return '初始核间距需至少 0.45 Å';
    return '';
  }

  // A reflecting plane has no edges. The side is fixed by the initial position.
  function drift(p, v, dt, walls) {
    let count = 0;
    for (let k = 0; k < 8 && dt > 1e-10; k++) {
      let t = dt,
        hit = null;
      for (const { anchor, n } of walls) {
        const vn = inner(v, n);
        if (vn >= -1e-10) continue;
        const time = -inner(diff(p, anchor), n) / vn;
        if (time >= -1e-8 && time <= t) {
          t = Math.max(time, 0);
          hit = n;
        }
      }
      p = offset(p, v, t);
      if (!hit) break;
      dt -= t;
      v = offset(v, hit, -2 * inner(v, hit));
      count++;
    }
    return { p, v, count };
  }

  function outcome(points, isolated) {
    const last = points.at(-1);
    if (isolated) return last.hits ? 'barrier' : 'missed';
    if (
      last.t >= WINDOW * STEP &&
      points.slice(-WINDOW - 1).every((p) => p.energy < -0.01 && p.r < 1.9)
    )
      return 'bound';
    const close = points.some((p) => p.r <= 1.5);
    if (close && last.r > 2 && last.energy > 0 && last.r > points.at(-2).r) return 'scattered';
    return close ? 'pending' : 'missed';
  }

  function rollout(scene, acceleration, substeps, frames = FRAMES, interval = STEP) {
    const problem = validate(scene);
    if (problem) throw new RangeError(problem);
    if (typeof acceleration !== 'function') throw new Error('缺少径向加速度模型');
    let [p, q] = scene.a.slice(0, 2).map(xyz);
    let [v, w] = scene.a.slice(0, 2).map((h) => V(h.vx, h.vy, h.vz));
    const planes = scene.a.slice(2).filter((o) => o.separate === 'block');
    const constraints = [p, q].map((initial) =>
      planes.map((anchor) => {
        const n = basis(anchor).n;
        return { anchor, n: inner(diff(initial, anchor), n) > 0 ? n : times(n, -1) };
      }),
    );
    const isolated = constraints[0].some((c, i) => inner(c.n, constraints[1][i].n) < 0);
    const { strength, damping } = scene.rules,
      dt = interval / substeps;
    let heat = 0,
      hits = 0,
      firstImpact = null,
      closest = Infinity,
      closestTime = 0;
    const points = [];
    function kick(h) {
      if (isolated) return;
      const d = diff(q, p),
        r = Math.max(norm(d), 1e-8);
      const a = (h * acceleration(r) * strength) / r;
      v = offset(v, d, a);
      w = offset(w, d, -a);
    }
    function bath(h) {
      if (isolated || !damping) return;
      const r = norm(diff(q, p));
      // Dissipate relative motion near the well; keep the centre of mass moving.
      const f = Math.exp(-h * damping * Math.max(0, Math.min(1, (2 - r) / 0.6)));
      const rel = diff(v, w);
      heat += (MASS * inner(rel, rel) * (1 - f * f)) / 4;
      v = offset(v, rel, (f - 1) / 2);
      w = offset(w, rel, (1 - f) / 2);
    }
    function sample(i) {
      const r = norm(diff(q, p)),
        dv = diff(v, w);
      const energy = (MASS * inner(dv, dv)) / 4 + (isolated ? 0 : strength * potential(r));
      const t = i * interval;
      if (r < closest) {
        closest = r;
        closestTime = t;
      }
      points.push({ p, q, v, w, t, r, energy, heat, hits });
    }
    sample(0);
    for (let i = 1; i <= frames; i++) {
      for (let j = 0; j < substeps; j++) {
        bath(dt / 2);
        kick(dt / 2);
        const left = drift(p, v, dt, constraints[0]),
          right = drift(q, w, dt, constraints[1]);
        p = left.p;
        v = left.v;
        q = right.p;
        w = right.v;
        hits += left.count + right.count;
        if (hits && firstImpact === null) firstImpact = (i - 1) * interval + (j + 1) * dt;
        kick(dt / 2);
        bath(dt / 2);
      }
      sample(i);
    }
    return {
      points,
      isolated,
      firstImpact,
      closest,
      closestTime,
      result: outcome(points, isolated),
    };
  }
  const simulate = (scene) => rollout(scene, referenceAcceleration, 5);
  const predict = (scene, weights) => rollout(scene, fittedAcceleration(weights), 1);
  function compare(pred, actual) {
    if (pred.points.length !== actual.points.length) throw new RangeError('采样时间不匹配');
    let sum = 0,
      peak = 0,
      first = null;
    const errors = pred.points.map((s, i) => {
      const r = actual.points[i];
      const error = (norm(diff(s.p, r.p)) + norm(diff(s.q, r.q))) / 2;
      sum += error;
      peak = Math.max(peak, error);
      if (first === null && error >= 0.05) first = s.t;
      return error;
    });
    return { mae: sum / errors.length, peak, first, errors };
  }

  return {
    preset,
    DEFAULTS,
    STEP,
    FRAMES,
    EQUILIBRIUM,
    MASS,
    DEPTH,
    WIDTH,
    titles,
    validate,
    predict,
    simulate,
    compare,
    rollout,
    referenceAcceleration,
    fittedAcceleration,
    boundedFit,
    potential,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Hydrogen;
