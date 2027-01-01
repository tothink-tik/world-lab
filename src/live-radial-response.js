'use strict';
// Identify a reduced one-dimensional force law from actual trajectory
// increments. This module never runs the scene, changes a world or reads
// the target's candidate measurements.
const LiveRadialResponse = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics') : LiveDynamics;
  const Surface = node ? require('./live-bond-response') : LiveBondResponse;
  const round = (x) => Number(x.toPrecision(10));
  const clip = (x, low = 0, high = 1) => Math.max(low, Math.min(high, x));
  const dot = (x, a) => x[0] * a[0] + x[1] * a[1] + x[2] * a[2];
  function valid(g, minimum = 3) {
    return (
      !!g &&
      typeof g === 'object' &&
      !Array.isArray(g) &&
      Object.keys(g).sort().join(',') ===
        'coefficients,drives,error,points' + (Object.hasOwn(g, 'surface') ? ',surface' : '') &&
      (!Object.hasOwn(g, 'surface') || Surface.valid(g.surface)) &&
      Number.isInteger(g.drives) &&
      g.drives >= minimum &&
      g.drives <= 64 &&
      Number.isInteger(g.points) &&
      g.points >= 24 &&
      g.points <= 120000 &&
      Number.isFinite(g.error) &&
      g.error >= 0 &&
      g.error <= 0.12 &&
      Array.isArray(g.coefficients) &&
      g.coefficients.length === 3 &&
      g.coefficients.every((c) => Number.isFinite(c) && c > 0 && c < 12)
    );
  }
  function describe(records, axis, d, forceLearning = true) {
    if (d?.family !== 'length') return null;
    const stage = axis.stage ?? 0;
    const phase = records[stage],
      w = phase.start,
      c = w.chem;
    if (
      !c?.reaction ||
      !c.settings.domains ||
      c.control ||
      c.surface ||
      !c.settings.drag ||
      ['field', 'fieldY', 'fieldZ', 'magX', 'magY', 'magZ'].some((k) => w.rules[k])
    )
      return null;
    const [a, b] = w.bodies;
    const p = D.chemistry.pair(a, b, c.settings);
    const ch = D.chemistry.channels[d.kind];
    // Reject non-radial motion, other bodies and changed laws. Their forces
    // cannot be separated from these three terms using two sensors.
    if (
      !ch ||
      Math.abs(p.K - 0.5 * p.reduced * p.dr ** 2) > 1e-6 ||
      !w.pull ||
      records
        .slice(stage)
        .some(
          (s) =>
            s.start.chem?.settings?.scale !== c.settings.scale ||
            s.start.chem.settings.depth !== c.settings.depth ||
            s.start.chem.settings.drag !== c.settings.drag ||
            ['field', 'fieldY', 'fieldZ', 'magX', 'magY', 'magZ'].some((k) => s.start.rules[k]),
        )
    )
      return null;
    const total = records.slice(stage).reduce((n, s) => n + s.result.steps, 0);
    return {
      stage,
      ...(forceLearning && {
        kind: d.kind,
        hopping: c.reaction.hopping,
        coupling: c.reaction.coupling,
      }),
      initial: p.r,
      speed: p.dr,
      equilibrium: p.r0,
      alpha: ch.alpha,
      forceScale: d.setting,
      mass: p.reduced,
      drag: c.settings.drag,
      tick: d.tick,
      rig: d.rig,
      length: w.pull.length,
      active: Math.round(d.duration / d.tick),
      total,
      window: records.at(-1).result.steps,
    };
  }
  // Dimensionless basis: two screened distance terms and a velocity term.
  // The cutoff and mass, length and time scales are part of the sandbox.
  // Attraction, repulsion and damping multipliers are fitted, not supplied.
  function features(m, r, v) {
    const u = r / m.equilibrium;
    const z = Math.exp(-m.alpha * (r - m.equilibrium));
    const a = clip((u - 1.5) / 0.62),
      s = (1 - a) ** 2 * (1 + 2 * a);
    const taper = (6 * a * (1 - a)) / (0.62 * m.equilibrium * m.alpha);
    const b = clip((u - 1.04) / 0.88);
    return [
      z * (s + taper),
      -z * z * (2 * s + taper),
      (m.drag * m.mass * v * (1 - b) ** 2 * (1 + 2 * b)) / m.forceScale,
    ];
  }
  const external = (m, k, r) => (m.rig === 'clamp' ? k : k * (m.length - r));
  function learner(m) {
    if (!m) return null;
    const response = Surface.experiment(m);
    const rows = [],
      drives = new Set();
    function record(row, records) {
      if (!row.complete || !records || drives.has(row.params[0])) return;
      const k = row.params[0];
      for (const s of records.slice(m.stage)) {
        const r = s.result.readings.distance?.samples,
          v = s.result.readings.radialSpeed?.samples;
        const load = s.start.pull;
        if (
          !r ||
          v?.length !== r.length ||
          !load ||
          (m.rig === 'clamp' ? load.force !== k : load.k !== k || load.length !== m.length)
        )
          continue;
        response?.observe(k, r, v);
        for (let i = 1; i < r.length; i++) {
          if (![r[i - 1], r[i], v[i - 1], v[i]].every(Number.isFinite)) continue;
          const relative = (r[i - 1] + r[i]) / (2 * m.equilibrium);
          if (relative < 0.7 || relative > 2.12) continue;
          const lhs = features(m, r[i - 1], v[i - 1]),
            rhs = features(m, r[i], v[i]);
          const acceleration = (v[i] - v[i - 1]) / m.tick;
          const applied = (external(m, k, r[i - 1]) + external(m, k, r[i])) / 2;
          const response = (applied - m.mass * acceleration) / m.forceScale;
          rows.push([lhs.map((x, j) => (x + rhs[j]) / 2), response, 1]);
          drives.add(k);
        }
      }
    }
    function fit(solve, minimum = 3) {
      if (drives.size < minimum || rows.length < 24) return null;
      const coefficients = solve(3, rows, 1e-8).map(round);
      const error = Math.sqrt(
        rows.reduce((t, [x, y]) => t + (dot(x, coefficients) - y) ** 2, 0) / rows.length,
      );
      const model = { points: rows.length, drives: drives.size, coefficients, error: round(error) };
      const surface = response?.learn(solve, minimum);
      if (surface) model.surface = surface;
      return valid(model, minimum) ? model : null;
    }
    function condition(prior, solve) {
      if (!prior || drives.size !== 1 || rows.length < 8) return null;
      if (response && prior.surface) {
        const result = response.adapt(prior.surface, solve);
        if (result) return { ...prior, surface: result };
        return prior;
      }
      // Ridge on the *difference* from the coefficients identified in
      // other experiments. No trial at a proposed setting is used here.
      const base = prior.coefficients;
      const residual = rows.map(([x, y]) => [x, y - dot(x, base), 1]);
      const scale = rows.reduce((s, [x]) => s + dot(x, x), 0) / 3;
      const delta = solve(3, residual, Math.max(1e-7, 0.01 * scale));
      const coefficients = base.map((c, i) => round(c + delta[i]));
      if (
        !coefficients.every(
          (v, i) => Number.isFinite(v) && v > 0 && v < 12 && Math.abs(delta[i]) <= 0.2 * base[i],
        )
      )
        return null;
      const rms = (a) =>
        Math.sqrt(rows.reduce((s, [x, y]) => s + (dot(x, a) - y) ** 2, 0) / rows.length);
      const before = rms(base),
        after = rms(coefficients);
      if (!(after < before)) return null;
      return {
        ...prior,
        coefficients,
        prior: base,
        baselineFit: { points: rows.length, before: round(before), after: round(after) },
      };
    }
    return { record, fit, condition };
  }
  // A coarse midpoint forecast. No 3D force calls, bond transitions,
  // trajectory lookups or access to observations from another trial.
  function path(m, law, k) {
    if (law.length === 4 && m.kind) return Surface.predict(m, law, k);
    let r = m.initial,
      v = m.speed;
    const dt = m.tick,
      out = [];
    for (let j = 0; j <= m.total; j++) {
      if (!(r > 0.68 * m.equilibrium && r < 1e4) || !Number.isFinite(v)) return null;
      if (j >= m.total - m.window) out.push(r);
      if (j === m.total) break;
      const force = (x, u) =>
        ((j < m.active ? external(m, k, x) : 0) - m.forceScale * dot(features(m, x, u), law)) /
        m.mass;
      const halfSpeed = v + dt * 0.5 * force(r, v);
      const halfPosition = r + dt * 0.5 * v;
      r += dt * halfSpeed;
      v += dt * force(halfPosition, halfSpeed);
    }
    return out;
  }
  function forecast(m, fit, x0, base) {
    if (!m || !fit?.radial || base?.length !== m.window + 1 || !base.every(Number.isFinite))
      return null;
    const law = fit.radial.coefficients;
    const start = path(m, law, x0);
    if (!start) return null;
    const offset = base.map((y, j) => y - start[j]);
    const mismatch = Math.max(...offset.map(Math.abs));
    if (mismatch > 0.12) return null;
    return {
      mismatch,
      offset: offset.at(-1),
      project(x) {
        const raw = path(m, law, x);
        return raw?.map((p, i) => round(p + offset[i])) || null;
      },
    };
  }
  function propose(m, fit, d, goal, base, observed, baseline, fixedInput = null) {
    if (!m || !fit?.radial) return null;
    const enhanced = m.kind && fit.radial.surface;
    if (enhanced) {
      const radial = {
        ...enhanced,
        sourceIds: enhanced.sourceIds || fit.radial.sourceIds,
        order: 4,
      };
      const proposal = propose(
        m,
        { ...fit, radial },
        d,
        goal,
        base,
        observed,
        baseline,
        fixedInput,
      );
      if (proposal) return proposal;
    }
    const x0 = d.lo + d.span * base[0],
      y0 = observed.distance;
    const model = forecast(m, fit, x0, baseline);
    if (!model || !Number.isFinite(y0)) return null;
    const min = d.lo || Math.min(d.span * 0.001, 1e-4),
      max = d.lo + d.span;
    const candidates = [];
    let calls = 0;
    function probe(x) {
      const trace = model.project(x);
      calls++;
      if (!trace || trace.some((y) => !Number.isFinite(y) || y <= 0)) return null;
      const p = { x, trace, error: fixedInput === null ? trace.at(-1) - goal.value : 0 };
      candidates.push(p);
      return p;
    }
    if (fixedInput !== null) {
      if (!(fixedInput > 0 && fixedInput <= max) || !probe(fixedInput)) return null;
    } else {
      let a = probe(min),
        b = probe(max);
      if (!a || !b || a.error > b.error) return null;
      for (let i = 0; i < 22 && a.error < 0 && b.error > 0; i++) {
        const c = probe((a.x + b.x) / 2);
        if (!c) break;
        if (Math.abs(c.error) < 1e-6) break;
        if (c.error < 0) a = c;
        else b = c;
      }
    }
    const best = candidates.sort((x, y) => Math.abs(x.error) - Math.abs(y.error))[0];
    if (
      !best ||
      (fixedInput === null &&
        (Math.abs(best.x - x0) / d.span < 1e-7 ||
          Math.abs(best.error) >= Math.abs(y0 - goal.value)))
    )
      return null;
    const value = best.trace.at(-1),
      gain = d.gain * fit.slope;
    const linear = round(y0 + (best.x - x0) * gain);
    const width = Math.max(0.001 * best.x, d.span * 1e-5);
    const ha = clip(best.x - width, min, max),
      hb = clip(best.x + width, min, max);
    const gradient = (model.project(hb)?.at(-1) - model.project(ha)?.at(-1)) / (hb - ha);
    calls += 2;
    const law = {
      ...fit.radial,
      adjustment: round(model.mismatch),
      linear,
      linearGain: round(gain),
      calls,
      slope: Number.isFinite(gradient) ? round(gradient) : null,
      offset: model.offset,
      condition: m,
    };
    if (law.prior) {
      const unadjusted = forecast(m, { radial: { coefficients: law.prior } }, x0, baseline);
      if (unadjusted) law.priorOffset = unadjusted.offset;
    }
    const insight = {
      method: law.order === 4 ? '电子响应与径向受力学习' : '径向受力拟合与加载预测',
      family: 'length',
      destination: fit.destination,
      sources: fit.sources,
      axisUnit: m.rig === 'clamp' ? 'eV/Å' : 'eV/Å²',
      timeUnit: 'fs',
      dt: d.tick,
      key: 'distance',
      fixed: fixedInput !== null,
      target: fixedInput === null ? goal.value : null,
      tolerance: goal.tolerance,
      input: round(best.x),
      origin: y0,
      originInput: round(x0),
      forecast: value,
      gain: round(fit.slope),
      trace: best.trace,
      law,
      constrained: best.x === min || best.x === max,
    };
    return {
      x: [clip((best.x - d.lo) / d.span)],
      pred: { distance: { value } },
      trained: fit.count,
      insight,
    };
  }
  // Forward check at a fixed load, using only the frozen forecast state.
  function fixed(law, x) {
    if (
      !Number.isFinite(x) ||
      x < 0 ||
      !Number.isInteger(law?.condition?.total) ||
      law.condition.total < 1 ||
      law.condition.total > 3600
    )
      return null;
    const r = path(law.condition, law.coefficients, x)?.at(-1);
    return Number.isFinite(r) ? round(r + law.offset) : null;
  }
  return { valid, describe, learner, forecast, propose, fixed };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveRadialResponse;
