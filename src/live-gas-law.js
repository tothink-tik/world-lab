'use strict';
// Ideal gas with a frozen molecular spectrum and temperature-dependent heat
// capacities. Frequencies are cm^-1, temperature is K, pressure is kPa.
const LiveGasLaw = (() => {
  const Nu =
    typeof module === 'object' && module.exports ? require('./live-nuclides.js') : LiveNuclides;
  const R = 8.31446261815324;
  const thetaFactor = (6.62607015e-34 * 29979245800) / 1.380649e-23;
  const base = (linear) => (linear ? 2.5 : 3);
  function state(gas, T) {
    if (!Number.isFinite(T) || T <= 0) throw Error('绝对温度应大于 0 K');
    let cv = base(gas.linear),
      u = cv * T,
      s = cv * Math.log(T);
    const vibrational = [];
    for (const nu of gas.spectrum) {
      const theta = thetaFactor * nu,
        x = theta / T;
      const y = Math.exp(-x),
        d = -Math.expm1(-x);
      const c = x > 500 ? 0 : y * (x / d) ** 2;
      cv += c;
      u += (theta * y) / d;
      s += x > 500 ? 0 : (x * y) / d - Math.log(d);
      vibrational.push(R * c);
    }
    return {
      cv: R * cv,
      cp: R * (cv + 1),
      gamma: 1 + 1 / cv,
      internal: R * u,
      entropy: R * s,
      vibrational,
    };
  }
  function read(gas, T, pressure = 101.325) {
    if (!Number.isFinite(pressure) || pressure < 0 || !Number.isFinite(gas.molar) || gas.molar <= 0)
      throw Error('请检查压强和摩尔质量');
    const q = state(gas, T);
    return {
      ...q,
      T,
      pressure,
      density: (pressure * gas.molar) / (R * T),
      sound: Math.sqrt((q.gamma * R * T * 1000) / gas.molar),
      bulk: q.gamma * pressure,
      cpMass: (q.cp * 1000) / gas.molar,
    };
  }
  // For a reversible adiabatic move ΔS/R = integral(Cv/R d ln T)+ln(V1/V0)=0.
  // Solve for log T, not a single frozen gamma. A physical bracket bounds Newton.
  function adiabatic(gas, T, ratio) {
    if (!Number.isFinite(ratio) || ratio <= 0) throw Error('体积比应为正数');
    const a = state(gas, T);
    if (ratio === 1) return { T, work: 0, gamma: a.gamma, residual: 0 };
    const d = Math.log(ratio),
      lo = -d / base(gas.linear),
      hi = -d / (base(gas.linear) + gas.spectrum.length);
    let min = Math.min(lo, hi),
      max = Math.max(lo, hi),
      t = (-R * d) / a.cv;
    for (let j = 0; j < 24; j++) {
      const finalT = T * Math.exp(t),
        b = state(gas, finalT),
        residual = b.entropy - a.entropy + R * d;
      if (Math.abs(residual) < 3e-11)
        return { T: finalT, work: a.internal - b.internal, gamma: b.gamma, residual };
      if (residual > 0) max = t;
      else min = t;
      const next = t - residual / b.cv;
      t = next > min && next < max ? next : (min + max) / 2;
    }
    throw Error('绝热温度未收敛，请减小体积变化');
  }
  // A cloned device starts its own clock, but retains the molecular sample's date.
  const installedAt = (cell) => Math.max(cell.createdFrame ?? 0, cell.spectralGas.frame);
  // v0.22.0 installed a control and its fitted copy in consecutive cell/load
  // slots. Only use that layout for archives with no explicit peer field.
  function peer(cell) {
    const g = cell?.spectralGas;
    if (!g) return 0;
    return g.peer ?? cell.id + (g.source === 'field' ? 2 : -2);
  }
  function valid(o, frame) {
    const g = o.spectralGas;
    if (g === undefined) return true;
    if (
      !g ||
      o.k !== 'cell' ||
      o.water !== 0 ||
      o.recipe ||
      o.sample ||
      g.version !== 1 ||
      !Array.isArray(g.ids) ||
      g.ids.length < 2 ||
      g.ids.length > 12 ||
      new Set(g.ids).size !== g.ids.length ||
      !g.ids.every((i) => Number.isSafeInteger(i) && i > 0) ||
      o.feed !== g.ids[0] ||
      !Number.isSafeInteger(g.frame) ||
      g.frame < 0 ||
      g.frame > frame ||
      (g.peer !== undefined && (!Number.isSafeInteger(g.peer) || g.peer < 0 || g.peer === o.id)) ||
      typeof g.linear !== 'boolean' ||
      !['learned', 'field'].includes(g.source) ||
      !Array.isArray(g.kinds) ||
      g.kinds.length !== g.ids.length ||
      (g.isotopeArm !== undefined &&
        (!['A', 'B'].includes(g.isotopeArm) ||
          !Array.isArray(g.nuclides) ||
          g.nuclides.includes(0))) ||
      (g.fittedField !== undefined && (g.fittedField !== true || !g.isotopeArm)) ||
      (g.calibrationPair !== undefined &&
        (g.calibrationPair !== true ||
          !g.isotopeArm ||
          g.source !== 'field' ||
          (g.isotopeArm === 'B') !== !!g.fittedField)) ||
      (g.guardWeight !== undefined &&
        (g.source !== 'learned' ||
          !Number.isFinite(g.guardWeight) ||
          g.guardWeight < 0 ||
          g.guardWeight > 1)) ||
      !Array.isArray(g.trainedOn) ||
      g.trainedOn.length > 6 ||
      new Set(g.trainedOn).size !== g.trainedOn.length ||
      !g.trainedOn.every(
        (k) => ['CH4', 'H2O', 'NH3', 'CO2', 'O2', 'N2'].includes(k) && k !== g.formula,
      ) ||
      (g.source === 'learned') !== g.trainedOn.length > 0
    )
      return false;
    if (g.nuclides !== undefined && !Nu.validSignature(g.kinds, g.nuclides)) return false;
    const weights = Nu.mean;
    const counts = {};
    let mass = 0;
    for (const [i, k] of g.kinds.entries()) {
      if (typeof k !== 'string' || !Object.hasOwn(weights, k)) return false;
      counts[k] = (counts[k] || 0) + 1;
      mass += Nu.weight(Nu.fromSignature(k, g.nuclides?.[i] ?? 0));
    }
    const order = counts.c ? 'chno' : counts.n ? 'nho' : 'ho';
    const formula = [...order]
      .filter((k) => counts[k])
      .map((k) => k.toUpperCase() + (counts[k] === 1 ? '' : counts[k]))
      .join('');
    const len = g.ids.length * 3 - (g.linear ? 5 : 6);
    return (
      g.formula === formula &&
      g.molar === +mass.toFixed(6) &&
      len > 0 &&
      [g.spectrum, g.raw].every(
        (list) =>
          Array.isArray(list) &&
          list.length === len &&
          list.every((x) => Number.isFinite(x) && x > 0 && x <= 1e6),
      ) &&
      (g.source !== 'field' || g.spectrum.every((v, i) => v === g.raw[i]))
    );
  }
  return { R, thetaFactor, state, read, adiabatic, valid, installedAt, peer };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveGasLaw;
