'use strict';
// Scalar system identification from calibrated instruments only. No simulator,
// geometry, material presets or future frames are available to this module.
const LiveChainModel = (() => {
  const version = 'world-lab/chain-fit-1';
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const setup = Object.freeze({
    speeds: [1.13, 1.79, 2.41],
    check: 1.57,
    stretch: [0.133, 0.259, 0.411],
    rate: [0.387, 0.825, 1.275],
    test: [0.17, 0.46],
    speedRes: 0.01,
    forceRes: 0.01,
  });
  function slope(inputs, observations, res, max, min = 0) {
    if (
      !Array.isArray(observations) ||
      observations.length !== inputs.length ||
      observations.some((y) => !Number.isFinite(y) || y < 0 || y > 500)
    )
      throw Error('标定读数无效');
    let xy = 0,
      xx = 0,
      total = 0;
    for (let i = 0; i < inputs.length; i++) {
      const x = inputs[i],
        y = observations[i];
      xy += x * y;
      xx += x * x;
      total += x;
    }
    const c = xy / xx,
      d = (res * 0.5 * total) / xx;
    if (c < min - d - 1e-8 || c > max + d + 1e-8) throw Error('拟合超出材料适用范围');
    return { value: clamp(c, min, max), low: clamp(c - d, min, max), high: clamp(c + d, min, max) };
  }
  const resolutions = Object.freeze([0.01, 0.001, 0.0001]);
  function resolution(raw) {
    if (raw.resolution === undefined) return setup.speedRes;
    if (!resolutions.includes(raw.resolution))
      throw Error('标定分辨率应为 0.01、0.001 或 0.0001。');
    return raw.resolution;
  }
  function surface(raw, res) {
    // The reference sphere has e=1 and mu=1. A steep tangential / normal
    // ratio keeps the measurement in the sliding part of the response.
    const e = slope(setup.speeds, raw.normal, res, 1);
    const q = slope(setup.speeds, raw.loss, res, 2 * Math.SQRT2);
    const mu = (a, b) => clamp((a / (1 + b)) ** 2, 0, 2);
    return {
      id: raw.id,
      e,
      mu: { value: mu(q.value, e.value), low: mu(q.low, e.high), high: mu(q.high, e.low) },
    };
  }
  function spring(raw, res) {
    return {
      a: raw.a,
      b: raw.b,
      k: slope(setup.stretch, raw.loads, res, 200, 0.01),
      d: slope(setup.rate, raw.drag, res, 50),
    };
  }
  function fit(raw) {
    if (
      !raw ||
      raw.version !== version ||
      !Array.isArray(raw.surfaces) ||
      !Array.isArray(raw.springs)
    )
      throw Error('请使用本版装置辨识记录');
    const res = resolution(raw);
    return {
      version,
      surfaces: raw.surfaces.map((x) => surface(x, res)),
      springs: raw.springs.map((x) => spring(x, res)),
    };
  }
  // Holdout readings are consumed exclusively after fitting.
  function check(model, raw) {
    const errors = model.surfaces.map((p, i) => {
      const c = raw.surfaces[i].check;
      const v = setup.check,
        predicted = v * p.e.value;
      const loss = (predicted + v) * Math.sqrt(p.mu.value);
      return Math.hypot(predicted - c.n, loss - c.loss);
    });
    const forces = model.springs.map((p, i) =>
      Math.abs(setup.test[0] * p.k.value + setup.test[1] * p.d.value - raw.springs[i].check),
    );
    const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    return {
      surfaceCount: errors.length,
      forceCount: forces.length,
      speedMAE: mean(errors),
      forceMAE: mean(forces),
    };
  }
  return { setup, version, fit, check, resolution, resolutions };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveChainModel;
