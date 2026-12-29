'use strict';
// Coupling between the electronic solver, live force field and holdout
// experiment. The worker sees neither reference values nor formula names.
const LiveElectronic = (() => {
  const node = typeof module === 'object' && module.exports;
  const J = node ? require('./live-quantum.js') : LiveQuantum;
  const G = node ? require('./live-gaussian.js') : LiveGaussian;
  const S = node ? require('./live-scf.js') : LiveSCF;
  const chemistry = node ? require('./live-chemistry.js') : LiveChemistry;
  const table = node ? require('./live-electronic-basis.js') : LiveElectronicBasis;
  const E = node ? require('./live-electric.js') : LiveElectric;
  const cache = new Map();
  function worker() {
    // Source is composed only from the same bundled, trusted solver code.
    // The specimen is sent by structured clone and never inserted into JS.
    const source = [
      "'use strict';",
      'const LiveValence=(' + createLiveValence.toString() + ')();',
      'const LiveGaussian=(' + createLiveGaussian.toString() + ')();',
      'const LiveSCF=(' + createLiveSCF.toString() + ')();',
      'const LiveCluster=(' + createLiveCluster.toString() + ')();',
      'const LivePair=(' + createLivePair.toString() + ')();',
      'const LiveSymmetry=(' + createLiveSymmetry.toString() + ')();',
      'const solver=(' + createLiveQuantum.toString() + ')();',
      'self.onmessage=({data})=>{try {postMessage({result:solver.execute(data,progress=>postMessage({progress}))});}catch(e){postMessage({error:e.message});}};',
    ].join('\n');
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    try {
      return new Worker(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  function* task(input) {
    const key = JSON.stringify(input);
    if (!cache.has(key)) {
      let result;
      const run = (progress, done, fail, background = false) => {
        const fallback = () =>
          background ? fail(Error('自动采样需要浏览器支持后台计算，仍可手动重算当前帧')) : done();
        let job;
        try {
          job = worker();
        } catch {
          return void fallback();
        }
        job.onmessage = ({ data }) => {
          if (data.progress) return progress(data.progress);
          job.terminate();
          if (data.error) return fail(Error(data.error));
          result = data.result;
          done();
        };
        job.onerror = (e) => {
          e.preventDefault();
          job.terminate();
          // E.g. a local HTML viewer disallows blob workers. Same equations
          // remain available via execute() when the generator is resumed.
          fallback();
        };
        job.postMessage(input);
        return () => job.terminate();
      };
      if (input.job === 'bend' && !J.site(input)) return null;
      yield { stage: 'electronic', run };
      const value = result === undefined ? J.execute(input) : result;
      if (cache.size >= 96) cache.delete(cache.keys().next().value);
      cache.set(key, value);
    }
    return structuredClone(cache.get(key));
  }
  function* surface(sample, model, spin, depth = model.settings.depth, useOrder = true) {
    const find = (id) => sample.atoms.findIndex((a) => a.id === id);
    const nuclei = { kinds: model.kinds, points: model.minimum.x };
    const options = J.spins(nuclei.kinds);
    if (spin !== 0 && !options.includes(spin))
      throw Error('多重度与电子数不匹配，可选 ' + options.join('、'));
    const rank = yield* task({ ...nuclei, job: 'rank', spin: 0 });
    rank.requested = spin;
    if (spin) {
      const failed = rank.failed.find((r) => r.multiplicity === spin);
      if (failed) throw Error(failed.reason);
      rank.selected = spin;
    }
    const bonds = sample.edges.map((e) => [find(e.a), find(e.b)]);
    const shape = J.site({ ...nuclei, bonds });
    const channelAt = (atom) =>
      chemistry.channels[chemistry.kind(atom, sample.atoms[shape.center])];
    const springs =
      shape &&
      shape.arms.length === 2 &&
      nuclei.kinds[shape.arms[0]] !== nuclei.kinds[shape.arms[1]]
        ? sample.atoms.map((atom, i) => {
            if (i === shape.center) return 0;
            const channel = channelAt(atom);
            return 2 * channel.alpha ** 2 * channel.depth * depth;
          })
        : null;
    const scan = yield* task({
      ...nuclei,
      job: 'bend',
      multiplicity: rank.selected,
      bonds,
      springs,
      orders:
        useOrder && springs
          ? sample.atoms.map((atom, i) => (i === shape.center ? 0 : channelAt(atom).order))
          : null,
    });
    return { rank, scan };
  }
  function* atRest({ rank, scan }, model, monitor = false, refine = false) {
    const { state, dipole, polar, issue } = yield* task({
      job: 'properties',
      compare: rank.selected === 1 && rank.winner === 3,
      monitor,
      refine,
      kinds: model.kinds,
      points: model.minimum.x,
      multiplicity: rank.selected,
    });
    return { rank, scan, state, dipole, polar, issue };
  }
  const sum = (xs, fn) => xs.reduce((s, x, i) => s + fn(x, i), 0);
  const dot = (a, b) => sum(a, (x, i) => x * b[i]);
  const mul = (a, c) => a.map((x) => x * c);
  const norm = (a) => Math.hypot(...a);
  // Unit ridge on the *residual* of the finite-field prediction. No
  // per-formula intercept. Units in this feature map are Å³ and D.
  // Retain the existing residual ridge as a candidate. A second fit starts
  // from the midpoint of HF and MP2 curvature where a permanent dipole is
  // too weak to be informative. This is a statistical prior, not a field law.
  // F0 is fixed: turning the player's probe cannot retrain the estimator.
  function responseRow(raw, feature, curvature, spin, refine = false) {
    const induced = (raw * 0.001 * S.debye) / G.bohr ** 3;
    const supported = Number.isFinite(curvature) && curvature > 0;
    const fraction = supported ? induced ** 2 / (induced ** 2 + feature ** 2) : 0;
    // Open-shell MP2 curvature can be particularly fragile. Never use it
    // to offset an open-shell response, even when the molecule is nonpolar.
    const offset = spin === 1 && supported ? 0.5 * fraction * (curvature - raw) : 0;
    return { raw, feature, curvature, spin, fraction, offset, ...(refine ? { refine } : {}) };
  }
  function alphaFit(rows, withResponse = false) {
    if (rows.length < 3) return null;
    const a = 1 + sum(rows, (r) => r.raw ** 2),
      b = sum(rows, (r) => r.raw * r.feature),
      c = 1 + sum(rows, (r) => r.feature ** 2);
    const residual = (r) => r.target - r.raw - (withResponse ? r.offset : 0);
    const u = sum(rows, (r) => residual(r) * r.raw),
      v = sum(rows, (r) => residual(r) * r.feature);
    const det = a * c - b * b;
    return [(c * u - b * v) / det, (a * v - b * u) / det];
  }
  function dipoleFit(rows) {
    if (rows.length < 2) return null;
    return [sum(rows, (r) => (r.target - r.raw) * r.raw) / (1 + sum(rows, (r) => r.raw ** 2)), 0];
  }
  // A calibrated electronic volume is not required to lie between HF and MP2.
  // This is a soft extrapolation penalty. It is used only inside the training
  // range, for a closed shell with a reproducible, weak permanent dipole.
  function support(pool, r) {
    const low = pool.length ? Math.min(...pool.map((d) => d.raw)) : null;
    const high = pool.length ? Math.max(...pool.map((d) => d.raw)) : null;
    let reason = null;
    if (!r || !(r.raw > 0) || !(r.curvature > 0)) reason = 'unavailable';
    else if (r.spin !== 1) reason = 'open';
    else if (!(r.fraction > 0.5)) reason = 'polar';
    else if (!(low != null && r.raw > low && r.raw < high)) reason = 'range';
    // Taper to zero within one percent of a boundary to avoid a jump
    // during the live geometry scan. The diagnostic field stays fixed.
    const weight = reason
      ? 0
      : Math.min(1, (r.raw - low) / (0.01 * r.raw), (high - r.raw) / (0.01 * r.raw)) *
        (2 * r.fraction - 1);
    return { low, high, weight, reason };
  }
  function damp(r, current, weight, consensus, legacy, boundOnly = false) {
    const middle = (a, b, c) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
    const median = middle(r.prior, r.combined, r.curvature);
    // Without a comparable validation fold, move just halfway toward
    // the model median. Avoid a discontinuous winner-takes-all choice.
    const center = boundOnly
      ? current
      : consensus
        ? median
        : legacy
          ? current
          : (current + median) / 2;
    const edge = middle(r.raw, r.curvature, center);
    // Saturate excess at half the distance between the two independent
    // responses. Their separation sets the scale, not an observed label.
    const scale = Math.abs(r.raw - r.curvature),
      excess = Math.abs(center - edge);
    const retain = legacy || !excess ? 0.5 : (0.5 * scale) / (scale + excess);
    const limited = edge + (center - edge) * retain;
    const predicted = current + weight * (limited - current);
    return { center, edge, retain, predicted };
  }
  function checkResponse(rows, query, forecast, before, risks, legacy = false) {
    const { priorError, combinedError, rawError, trainedError, use } = risks;
    const { low, high, weight, reason } = support(rows, query);
    const report = {
      low,
      high,
      weight,
      folds: 0,
      mae: null,
      mode: 'none',
      reason,
      center: null,
      edge: null,
      retain: null,
      adjustment: 0,
    };
    // Each inner row has its OWN two predictions and support, with the
    // corresponding donor removed. Do not use the outer test molecule here.
    const valid = (r) => r.prior > 0 && r.combined > 0 && Number.isFinite(r.prior + r.combined);
    if (!legacy && use && query) {
      // If HF and MP2 disagree beyond the existing 10% sensitivity
      // threshold, don't infer an open-shell nonpolar scale from a
      // different spin sector. Preserve a supported residual otherwise.
      if (
        query.spin !== 1 &&
        query.fraction > 0.5 &&
        Math.abs(query.raw - query.curvature) > 0.1 * query.raw &&
        !rows.some((d) => d.spin === query.spin && d.fraction > 0.5)
      ) {
        report.reason = 'spin';
        report.adjustment = query.raw - before;
        return report;
      }
      // The dipole column is identically zero for a completely nonpolar
      // training set. A closed-shell polar query then has no learned
      // dipole slope. Retain a separate, direct energy-curvature result.
      if (
        query.spin === 1 &&
        query.curvature > 0 &&
        query.fraction < 0.5 &&
        rows.every((d) => d.feature === 0)
      ) {
        report.mode = 'curvature';
        report.reason = null;
        report.adjustment = query.curvature - before;
        return report;
      }
    }
    if (
      !use ||
      !(priorError < rawError && combinedError < rawError) ||
      !valid(forecast) ||
      !rows.every(valid)
    ) {
      report.reason = 'evidence';
      return report;
    }
    // Below the donor range there is no evidence for transferring
    // the response offset. Taper toward the simpler ridge in the same
    // one-percent band as the original range test.
    if (
      !legacy &&
      reason === 'range' &&
      query.raw < low &&
      query.fraction > 0.5 &&
      query.spin === 1
    ) {
      const taper = Math.min(1, (low - query.raw) / (0.01 * query.raw)) * (2 * query.fraction - 1);
      const delta = taper * (forecast.prior - before);
      if (Math.abs(delta) > 1e-12 && risks.stableDirection()) {
        report.weight = taper;
        report.adjustment = delta;
        report.mode = 'compact';
        report.reason = null;
        return report;
      }
    }
    // Above both the response and the correlation-offset ranges, a
    // slope fit has never seen the required energy correction. Increase the
    // role of the physical candidate only by the unsupported fraction.
    if (
      !legacy &&
      reason === 'range' &&
      query.raw > high &&
      query.spin === 1 &&
      query.fraction > 0.5
    ) {
      const limit = Math.max(...rows.map((d) => Math.abs(d.offset)));
      const width = Math.abs(query.offset);
      const taper =
        width > limit
          ? Math.min(1, (query.raw - high) / (0.01 * query.raw)) *
            (1 - limit / width) *
            (2 * query.fraction - 1)
          : 0;
      const delta = taper * (forecast.combined - before);
      if (Math.abs(delta) > 1e-12 && risks.stableDirection(false)) {
        report.mode = 'extended';
        report.reason = null;
        report.adjustment = delta;
        report.weight = taper;
        return report;
      }
    }
    let error = 0,
      boundError = 0;
    for (const [i, r] of rows.entries()) {
      const others = rows.filter((_, j) => j !== i);
      const w = support(others, r).weight;
      if (w > 0) report.folds++;
      const value = w > 0 ? damp(r, r.inner, w, true, legacy).predicted : r.inner;
      error += Math.abs(value - r.target);
      const bounded =
        w > 0 && !legacy ? damp(r, r.inner, w, false, false, true).predicted : r.inner;
      boundError += Math.abs(bounded - r.target);
    }
    if (report.folds) report.mae = error / rows.length;
    if (reason) return report;
    const boundOnly = report.mae != null && report.mae > trainedError + 1e-12;
    if (boundOnly) {
      // If the ensemble fails, independently validate just the shrinkage
      // of excessive extrapolation, leaving the chosen regression intact.
      if (legacy || boundError / rows.length > trainedError + 1e-12) {
        report.reason = 'validation';
        return report;
      }
      report.mae = boundError / rows.length;
    }
    const useMedian = report.folds > 0;
    const { center, edge, retain, predicted } = damp(
      { ...query, ...forecast },
      before,
      weight,
      useMedian,
      legacy,
      boundOnly,
    );
    report.retain = retain;
    report.center = center;
    report.edge = edge;
    if (!(predicted > 0) || !Number.isFinite(predicted)) {
      report.reason = 'unavailable';
    } else if (Math.abs(predicted - before) < 1e-12) {
      report.reason = 'unchanged';
    } else {
      report.adjustment = predicted - before;
      report.mode = boundOnly ? 'bounded' : useMedian ? 'consensus' : 'limited';
    }
    return report;
  }
  function estimate(rows, query, method) {
    function fit(pool) {
      const weights = method(pool);
      if (!weights) return null;
      return { weights, alternate: method === alphaFit ? alphaFit(pool, true) : null };
    }
    function predict(model, r) {
      if (!model || !r) return { prior: null, combined: null };
      const apply = (w) => r.raw * (1 + w[0]) + r.feature * w[1];
      const prior = apply(model.weights);
      const combined = model.alternate
        ? prior + r.fraction * (apply(model.alternate) + r.offset - prior)
        : null;
      return { prior, combined };
    }
    const model = fit(rows);
    const checks = rows.map((r, i) => ({
      ...r,
      ...predict(fit(rows.filter((_, j) => i !== j)), r),
    }));
    const usable = checks.filter((r) => r.prior != null);
    const mae = (k) =>
      usable.length ? sum(usable, (r) => Math.abs(r[k] - r.target)) / usable.length : null;
    const rawError = mae('raw'),
      priorError = mae('prior'),
      combinedError = model?.alternate ? mae('combined') : null;
    const alternate = combinedError !== null && combinedError < priorError;
    const pick = (r) => (alternate ? r.combined : r.prior);
    const trainedError = alternate ? combinedError : priorError;
    const forecast = predict(model, query);
    const baseCandidate = pick(forecast);
    for (const r of checks) r.inner = pick(r);
    // Choose between both regressions and no correction on the same donors.
    const trained =
      Number.isFinite(baseCandidate) &&
      baseCandidate > 0 &&
      usable.length >= 3 &&
      trainedError < rawError;
    const baseMethod = trained ? (alternate ? 'combined' : 'ridge') : 'raw';
    const beforeGuard = trained ? baseCandidate : (query?.raw ?? null);
    // For a small-system extrapolation require one spare observation:
    // after each deletion both fits must still admit a validation fold.
    // For a physical offset beyond the upper range only the fit contrast
    // is used. It must keep its sign when any one donor is removed.
    const stableDirection = (validate = true) =>
      rows.length >= (validate ? 5 : 4) &&
      rows.every((_, i) => {
        const r = predict(fit(rows.filter((_, j) => j !== i)), query);
        return (
          r.prior > 0 &&
          r.combined > 0 &&
          (r.prior - r.combined) * (forecast.prior - forecast.combined) > 0
        );
      });
    const risks = {
      priorError,
      combinedError,
      rawError,
      trainedError,
      use: trained,
      stableDirection,
    };
    const isAlpha = method === alphaFit;
    const guard = isAlpha ? checkResponse(checks, query, forecast, beforeGuard, risks) : null;
    // Compare against the prior release using the same geometry and the
    // same donors, including any custom training observations.
    const previous =
      isAlpha && beforeGuard != null
        ? beforeGuard + checkResponse(checks, query, forecast, beforeGuard, risks, true).adjustment
        : null;
    const use = trained && guard?.reason !== 'spin' && guard?.mode !== 'curvature';
    // Four donors leave no independent validation after two deletions.
    // If both regressions overshoot the entire physical interval, take
    // the midpoint between MP2 and a residual capped by the same offset
    // used in the joint fit. Never extrapolate the cap to a small molecule
    // lying beyond all donor response widths. No query labels or names.
    const v027 = isAlpha
      ? guard.mode === 'curvature'
        ? query.curvature
        : use
          ? baseCandidate + guard.adjustment
          : (query?.raw ?? null)
      : null;
    if (
      isAlpha &&
      use &&
      query.spin === 1 &&
      query.fraction > 0.5 &&
      query.offset > 0 &&
      (rows.length < 5 || guard.mode === 'bounded') &&
      Math.min(forecast.prior, forecast.combined) > query.curvature &&
      query.raw <= guard.high &&
      rows.some((r) => r.curvature > 0 && query.raw >= r.raw - Math.abs(r.raw - r.curvature))
    ) {
      const center = guard.center ?? beforeGuard,
        edge = query.curvature;
      const excess = center - edge;
      if (excess > 0) {
        const weight = 2 * query.fraction - 1;
        const retain = Math.min(1, query.offset / excess) / 2;
        const target = edge + excess * retain;
        Object.assign(guard, {
          mode: 'sparse',
          reason: null,
          center,
          edge,
          retain,
          weight,
          ceiling: edge + query.offset / 2,
          capped: excess > query.offset,
          priorMode: guard.mode,
          adjustment: v027 + weight * (target - v027) - beforeGuard,
          mae: null,
        });
      }
    }
    const v028 = !isAlpha
      ? null
      : guard.mode === 'curvature'
        ? query.curvature
        : use
          ? baseCandidate + guard.adjustment
          : (query?.raw ?? null);
    // Preserve the old ceiling as a diagnostic. Above it, let the training
    // signal grow logarithmically rather than collapsing every donor pool
    // onto a single number. Scale the slope by the *relative* half-spread of
    // the two physical responses. This regularizer uses no target label.
    if (isAlpha && query?.refine && guard.capped && guard.mode === 'sparse') {
      const width = query.offset;
      const ratio = (guard.center - guard.edge) / width;
      // Only interpolate the residual if BOTH response calculations are
      // bracketed by the donor range. Outside that interval retain the
      // conservative saturation and taper at the same 1% width as support().
      const margin = Math.min(query.raw - guard.low, guard.high - query.curvature);
      const supportWeight = Math.max(0, Math.min(1, margin / (0.01 * query.raw)));
      const slope = (supportWeight * width) / (query.raw + width);
      const delta = guard.weight * (width / 2) * slope * Math.log(ratio);
      if (Number.isFinite(delta) && delta > 0) {
        guard.mode = 'soft';
        guard.capped = false;
        guard.logSlope = slope;
        guard.retain = (1 + slope * Math.log(ratio)) / (2 * ratio);
        guard.adjustment += delta;
      }
    }
    const candidate = guard?.adjustment ? baseCandidate + guard.adjustment : baseCandidate;
    const predicted =
      guard?.mode === 'curvature' ? query.curvature : use ? candidate : (query?.raw ?? null);
    return {
      weights: model?.weights ?? null,
      rows: checks,
      rawError,
      trainedError,
      candidate,
      use,
      ...(method === alphaFit
        ? {
            response: {
              priorError,
              combinedError,
              prior: forecast.prior,
              combined: forecast.combined,
              alternateWeights: model?.alternate ?? null,
              fraction: query?.fraction ?? null,
              offset: query?.offset ?? null,
              baseMethod,
              beforeGuard,
              guard,
              previous,
              v027,
              ...(query?.refine ? { v028, refined: true } : {}),
              selected:
                guard.reason === 'spin' ? 'raw' : guard.mode !== 'none' ? guard.mode : baseMethod,
              baseline:
                forecast.prior > 0 && usable.length >= 3 && priorError < rawError
                  ? forecast.prior
                  : (query?.raw ?? null),
            },
          }
        : {}),
      predicted,
    };
  }
  function regress(rows, query, method) {
    const result = estimate(rows, query, method);
    // Hold molecular geometry fixed. Refit after removing one and two
    // labels, retaining at least four for the inner leave-one-out test.
    // This envelope describes sensitivity, not a confidence interval.
    const values = [];
    const record = (d, discard) => {
      if (d.predicted != null && d.rows.length >= 4)
        values.push({ predicted: d.predicted, omit: discard, method: d.response.selected });
    };
    // Removing one donor can also flip the decision to use the learned
    // correction. Rebuild the inner validation each time, not just the fit.
    for (const [i, r] of result.rows.entries()) {
      const reduced = estimate(
        rows.filter((_, j) => j !== i),
        query,
        method,
      );
      r.without = reduced.predicted;
      r.usedWithout = reduced.use;
      if (method === alphaFit && query) record(reduced, [r.formula]);
    }
    if (method === alphaFit) {
      if (rows.length >= 6 && query)
        for (let i = 0; i < rows.length; i++)
          for (let j = i + 1; j < rows.length; j++) {
            const reduced = estimate(
              rows.filter((_, k) => i !== k && j !== k),
              query,
              method,
            );
            record(reduced, [rows[i].formula, rows[j].formula]);
          }
      const base = result.predicted;
      const displace = (v) => Math.abs(v.predicted - base);
      result.response.sensitivity = values.length
        ? {
            runs: values.length,
            low: Math.min(base, ...values.map((v) => v.predicted)),
            high: Math.max(base, ...values.map((v) => v.predicted)),
            changes: values.filter((v) => v.method !== result.response.selected).length,
            worst: values.reduce((u, v) => (displace(v) > displace(u) ? v : u)),
          }
        : null;
    }
    return result;
  }
  // Conditional-donor sensitivity. The electronic solve and the upstream
  // geometry stay fixed. Enumerate actual admissible electrical donors only.
  function subsets(e) {
    const pool = e.alpha.rows,
      polar = e.polar;
    if (!polar?.stable || pool.length < 4) return [];
    if (pool.length > 10) throw Error('训练样本超出删样复验范围');
    const query = responseRow(
      polar.mean,
      polar.descriptor,
      polar.curvature?.stable ? polar.curvature.mean : null,
      e.state.multiplicity,
      e.alpha.response.refined,
    );
    const list = [];
    for (let mask = 0; mask < 2 ** pool.length; mask++) {
      const omit = [],
        rows = [];
      for (const [i, row] of pool.entries()) {
        if (mask & (1 << i)) omit.push(row.formula);
        else rows.push(row);
      }
      if (omit.length > 3 || rows.length < 4) continue;
      const { predicted, response, use } = estimate(rows, query, alphaFit);
      list.push({
        omit,
        donors: rows.map((d) => d.formula),
        predicted,
        previous: response.previous,
        v027: response.v027,
        v028: response.v028,
        method: response.selected,
        guard: response.guard,
        reason: response.guard.reason,
        prior: response.beforeGuard,
        ridge: response.baseline,
        corrected: use,
      });
    }
    return list;
  }
  function momentBranch(dipole, method) {
    if (method === 'cluster') {
      if (!dipole.refined || !dipole.pair) throw Error('当前构型没有通过双步长检验的扩展耦合簇解');
      return dipole.refined;
    }
    if (method === 'pair' && !dipole.pair) throw Error('当前构型没有可用的自旋纯电子对解');
    if (method === 'mixed' && !dipole.weak) throw Error('当前构型没有可用的低自旋分支');
    // A broken-symmetry solution is diagnostic unless requested explicitly.
    // The default can fall back to restricted MP2, never silently to UMP2.
    return method === 'mixed' ? dipole.weak : (dipole.pair ?? null);
  }
  function transfer(context, props, data, moments = [], method, refine = false) {
    const alpha = [],
      mu = [];
    for (const { formula } of context.basis) {
      if (formula === context.material.formula) throw Error('目标与供体未隔离');
      if (!Object.hasOwn(table, formula)) continue;
      const d = table[formula],
        labels = E.donor(formula);
      const custom = data.find((r) => r.formula === formula);
      if (custom || labels.alpha !== null)
        alpha.push({
          formula,
          ...responseRow(d.alpha, d.descriptor, d.curvature, d.spin),
          target: custom?.alpha ?? labels.alpha,
          custom: !!custom,
        });
      // Symmetry-enforced zeros contain no scale information.
      const measurement = moments.find((r) => r.formula === formula);
      if (measurement || labels.dipole > 0)
        mu.push({
          formula,
          raw: d.dipole,
          feature: 0,
          target: measurement?.dipole ?? labels.dipole,
          custom: !!measurement,
        });
    }
    const { polar, dipole } = props;
    const fixed = momentBranch(dipole, method);
    return {
      alpha: regress(
        alpha,
        polar?.stable
          ? responseRow(
              polar.mean,
              polar.descriptor,
              polar.curvature?.stable ? polar.curvature.mean : null,
              props.state.multiplicity,
              refine,
            )
          : null,
        alphaFit,
      ),
      mu: regress(
        fixed ? [] : mu,
        fixed
          ? { raw: fixed.magnitude, feature: 0 }
          : dipole.diffuse
            ? { raw: dipole.diffuseMagnitude, feature: 0 }
            : null,
        dipoleFit,
      ),
    };
  }
  // Reference access is isolated in the reveal path. Matching requires the
  // same connectivity, light isotopologue and the appropriate multiplicity.
  const states = {
    H2: [1, 1333740],
    H2O: [1, 7732185],
    NH3: [1, 7664417],
    CH4: [1, 74828],
    CO2: [1, 124389],
    O2: [3, 7782447],
    N2: [1, 7727379],
    CH2O: [1, 50000],
    CO: [1, 630080],
    HO: [2, 3352576],
    NH: [3, 13774920],
    CH: [2, 3315375],
    NH2: [2, 13770406],
    CH2: [3, 2465567],
    CH3: [2, 2229074],
    CHO: [2, 2597446],
    NO: [2, 10102439],
    NO2: [2, 10102440],
  };
  const stateOf = (m) =>
    m.parentGas && Object.hasOwn(states, m.formula) ? states[m.formula] : null;
  // Some CCCBDB records omit Σ reflection parity or give a resolved Ω.
  // Match only the common spin-free part. Treat CH3's conflicting records
  // as a documented separate case, never as a way to choose an orbital.
  const spatial = {
    H2: 'Σg',
    H2O: 'A₁',
    NH3: 'A₁',
    CH4: 'A₁',
    CO2: 'Σg',
    O2: 'Σg',
    N2: 'Σg',
    CH2O: 'A₁',
    CO: 'Σ',
    HO: 'Π',
    NH: 'Σ⁻',
    CH: 'Π',
    NH2: 'B₁',
    CH2: 'B₁',
    CH3: 'A₂″',
    CHO: 'A′',
    NO: 'Π',
    NO2: 'A₁',
  };
  function spatialMatch(formula, state) {
    const label = state.symmetry?.label;
    if (!label || !Object.hasOwn(spatial, formula)) return null;
    const target = spatial[formula];
    return (
      target === label || (['Σ', 'Σg'].includes(target) && target === label.replace(/[⁺⁻]$/, ''))
    );
  }
  function allowed(setup, show) {
    if (!show || !setup.electronic) return !!show;
    const { rank } = setup.electronic;
    const state = stateOf(setup.arms[1].model);
    return state
      ? state[0] === rank.selected &&
          spatialMatch(setup.arms[1].model.formula, setup.electronic.state) !== false
      : rank.winner === rank.selected;
  }
  // Independent open-shell reference calculations. These live on the
  // reveal side only, not in the worker, fit, library or model selection.
  // Both are equilibrium CCSD(T)/CBS data, Table 2 of each cited paper.
  const theoryMu = {
    HO: 1.655,
    NH: 1.5433,
    NH2: 1.7853,
    CHO: 1.6912,
    CH2: 0.5862,
    CH: 1.4328,
    NO: 0.1271,
    NO2: 0.335,
  };
  const theoryAlpha = {
    HO: 1.159,
    NH: 1.452,
    NH2: 1.784,
    CHO: 2.485,
    CH2: 2.143,
    CH3: 2.341,
    NO: 1.723,
    O2: 1.561,
  };
  const theoryMuUrl = 'https://arxiv.org/pdf/1709.05075#page=8';
  const theoryAlphaUrl = 'https://escholarship.org/content/qt5gc590cq/qt5gc590cq.pdf#page=6';
  function reference(material, rank, state) {
    const entry = stateOf(material);
    const mass = { h: 1, c: 12, n: 14, o: 16 };
    if (!entry || !material.nuclides?.every((n, i) => n === mass[material.kinds[i]])) return null;
    const [ground, cas] = entry;
    const url = 'https://cccbdb.nist.gov/exp2x.asp?casno=' + cas + '&charge=0';
    const symmetry = spatial[material.formula],
      agreement = spatialMatch(material.formula, state);
    const conflict = material.formula === 'CH3';
    const symmetryUrl = conflict
      ? 'https://www.nist.gov/system/files/documents/mml/csd/informatics_research/app_b2_rev.pdf#page=10'
      : material.formula === 'NH'
        ? 'https://webbook.nist.gov/cgi/cbook.cgi?ID=C13774920&Mask=1029&Units=CAL'
        : url;
    const matched = rank.selected === ground && agreement !== false;
    const aux = [];
    const alternate =
      material.formula === 'CH2' && rank.selected === 1 && state.symmetry?.label === 'A₁';
    const theory = {
      dipole: alternate ? 1.4942 : matched ? (theoryMu[material.formula] ?? null) : null,
      alpha: matched ? (theoryAlpha[material.formula] ?? null) : null,
      dipoleUrl: theoryMuUrl,
      alphaUrl: theoryAlphaUrl,
    };
    if (material.formula === 'CH2') {
      aux.push({
        property: 'angle',
        value: rank.selected === 1 ? 102.4 : 133.93,
        label: '实验平衡角 · ' + (rank.selected === 1 ? '单重态' : '三重态'),
        url: 'https://www.mdpi.com/1422-0067/6/1/157',
      });
      if (matched)
        aux.push({
          property: 'mu',
          value: 0.57,
          label: 'CDMS 采用的理论值',
          url: 'https://cdms.astro.uni-koeln.de/cdms/portal/species/21?pf=nsi-2',
        });
    }
    if (alternate)
      aux.push({
        property: 'mu',
        value: 0.673 * S.debye,
        label: 'Sherrill 等 · TZ2P 全组态相互作用',
        url: 'https://vergil.chemistry.gatech.edu/static/pdfs/sherrill_1998_ch2_tz2p.pdf#page=3',
      });
    if (alternate)
      aux.push({
        property: 'mu',
        value: 0.6651 * S.debye,
        label: 'Traore 等 · CCSD(T)/CBS 对照',
        url: 'https://www.lct.jussieu.fr/pagesperso/toulouse/publications/TraTouGin-JCP-22.pdf#page=4',
      });
    if (matched && material.formula === 'NH2')
      aux.push({
        property: 'mu',
        value: 1.82,
        label: 'CDMS · 由 NHD 推得',
        url: 'https://cdms.astro.uni-koeln.de/cdms/portal/catalog/25/',
      });
    if (matched && material.formula === 'CHO')
      aux.push(
        {
          property: 'mu',
          value: Math.hypot(1.3626, 0.7),
          label: 'HCO 目录分量合成',
          url: 'https://cdms.astro.uni-koeln.de/cdms/portal/species/92?pf=catalog',
        },
        {
          property: 'angle',
          value: 124.6,
          label: 'CCSD(T) 理论平衡角',
          url: 'https://doi.org/10.1021/jp0223298',
        },
      );
    // Spectroscopically inferred equilibrium structure. Keep this separate
    // from CCCBDB's historical record and from the theoretical geometry.
    // Tarczay et al. SI Table 1 also distinguishes r0 from re.
    const equilibrium =
      matched && material.formula === 'CHO'
        ? {
            angle: 124.43,
            angleUncertainty: 0.25,
            CH: 1.1191,
            CHUncertainty: 0.005,
            CO: 1.1754,
            COUncertainty: 0.0015,
            url: 'https://pubs.acs.org/jpcafh/article-supplement/868844/pdf/jp103789x_si_001/#page=2',
            methodUrl: 'https://www.sciencedirect.com/science/article/pii/0022286086802952',
          }
        : null;
    // Static W4 components, Table IX, in atomic units (zz along the
    // molecule, xx transverse). Never used by the learning or field code.
    const w4 =
      matched && { CO: [15.42, 11.81], CO2: [26.61, 12.75], N2: [14.72, 10.16] }[material.formula];
    const axial = w4
      ? {
          components: w4.map((x) => x * G.bohr ** 3),
          url: 'https://api.research-repository.uwa.edu.au/ws/portalfiles/portal/9219610/1.3489113.pdf#page=15',
        }
      : null;
    return {
      axial,
      ground,
      matched,
      url,
      aux,
      symmetry,
      agreement,
      conflict,
      symmetryUrl,
      theory,
      equilibrium,
    };
  }
  // A gas-table scalar and a fixed-nuclei directional response are different
  // estimators. Retain the learned scalar for gas properties. If it lies
  // between two stable calculations, move the tensor trace halfway toward
  // the energy curvature, never further than the distance to HF allows.
  // A continuous taper removes the correction at either endpoint. No W4
  // values (or target names) enter the fit.
  function singleTensor(polar, alpha, state) {
    const mean = alpha.predicted;
    if (!(mean > 0)) return { tensor: null, axial: null, tensorMean: null };
    const base = polar.matrix.map((r) => mul(r, mean / polar.mean));
    const fallback = { tensor: base, axial: null, tensorMean: mean };
    const weight = state.multiplicity === 1 ? Math.max(0, 2 * alpha.response.fraction - 1) : 0;
    const curvature = polar.curvature?.stable ? polar.curvature.mean : null;
    const d = mean - polar.mean,
      delta = curvature - mean;
    const shift =
      curvature > 0 && d * delta > 0
        ? (Math.sign(delta) * Math.min(Math.abs(d), Math.abs(delta))) / 2
        : 0;
    const mp = polar.planar;
    if (!polar.axial) {
      if (!mp || !weight || !curvature) return fallback;
      const w = weight * mp.shape;
      const tensorMean = mean + w * shift;
      const tensor = base.map((row, i) =>
        row.map((x, j) => {
          const isotropic = i === j ? mean - (polar.mean + curvature) / 2 + shift : 0;
          return x + w * ((polar.matrix[i][j] + mp.matrix[i][j]) / 2 + isotropic - x);
        }),
      );
      if (chemistry.TB.diagonalize(tensor, 1e-12)[0].energy <= 0) return fallback;
      return { tensor, tensorMean, axial: null };
    }
    const { axis, hf, mp2 } = polar.axial;
    const diff = ([a, b]) => a - b;
    const scaled = mul(hf, mean / polar.mean);
    const old = mul(hf, (alpha.response.previous ?? mean) / polar.mean);
    const blend = mp2 ? weight : 0;
    const report = { scaled, previous: old, predicted: scaled, v027: scaled, weight: 0 };
    fallback.axial = report;
    if (!blend) return fallback;
    const target = (diff(hf) + diff(mp2)) / 2;
    const gap = diff(scaled) + blend * (target - diff(scaled));
    const tensorMean = mean + blend * shift;
    const transverse = tensorMean - gap / 3,
      parallel = tensorMean + (2 * gap) / 3;
    if (!(parallel > 0 && transverse > 0 && Number.isFinite(gap))) return fallback;
    const prior = alpha.response.v027 ?? mean;
    const oldGap = ((1 - blend) * diff(hf) * prior) / polar.mean + blend * target;
    report.v027 = [prior + (2 * oldGap) / 3, prior - oldGap / 3];
    report.predicted = [parallel, transverse];
    report.weight = blend;
    return {
      tensor: axis.map((x, i) => axis.map((y, j) => gap * x * y + (i === j ? transverse : 0))),
      axial: report,
      tensorMean,
    };
  }
  // Check a second basis independently. For each basis, require that the gas
  // estimate lies inside the HF/MP2 interval, with the same sign of correlation.
  // The 1% shoulder is the same relative scale as support(). Reference values
  // are looked up only after assembling the response.
  function responseTensor(polar, alpha, state) {
    const base = singleTensor(polar, alpha, state);
    const second = polar?.second;
    if (!alpha.response.refined || !base.tensor || !second || state.multiplicity !== 1) return base;
    const scalar = alpha.predicted;
    const support = (p) => {
      const hf = p.mean,
        mp = p.curvature.mean;
      const distance = Math.min(scalar - Math.min(hf, mp), Math.max(hf, mp) - scalar);
      return Math.max(0, Math.min(1, distance / (0.01 * scalar)));
    };
    const aligned = (polar.curvature.mean - polar.mean) * (second.curvature.mean - second.mean) > 0;
    const weight = aligned
      ? Math.min(support(polar), support(second)) *
        Math.max(0, 2 * alpha.response.fraction - 1) *
        (second.planar?.shape ?? 1)
      : 0;
    const prior = alpha.response.v028;
    const old =
      prior > 0 && prior !== scalar
        ? singleTensor(polar, { ...alpha, predicted: prior }, state)
        : base;
    const trial = {
      weight,
      previousMean: base.tensorMean,
      previousAxes: old.axial?.predicted ?? null,
      candidateMean: (base.tensorMean + polar.curvature.mean + second.curvature.mean) / 3,
    };
    if (!weight) return { ...base, trial };
    // Separate the scalar and traceless parts. Use the same mathematics for
    // a slightly bent molecule and its linear limit, retaining mixed terms.
    const iso = (i, j) => +(i === j);
    const ax = second.axial;
    const mp = ax
      ? ax.axis.map((x, i) =>
          ax.axis.map((y, j) => (ax.mp2[0] - ax.mp2[1]) * x * y + iso(i, j) * ax.mp2[1]),
        )
      : second.planar.matrix;
    const offset = trial.candidateMean - (second.mean + second.curvature.mean) / 2;
    const tensor = base.tensor.map((row, i) =>
      row.map((v, j) => {
        const target = (second.matrix[i][j] + mp[i][j]) / 2 + iso(i, j) * offset;
        return v + weight * (target - v);
      }),
    );
    if (chemistry.TB.diagonalize(tensor, 1e-12)[0].energy <= 0)
      return { ...base, trial: { ...trial, weight: 0 } };
    const tensorMean = sum(tensor, (row, i) => row[i]) / 3;
    let axial = null;
    if (ax && base.axial) {
      const parallel = dot(
        ax.axis,
        tensor.map((row) => dot(row, ax.axis)),
      );
      axial = { ...base.axial, predicted: [parallel, (3 * tensorMean - parallel) / 2] };
    }
    return { tensor, tensorMean, axial, trial };
  }
  function predict(context, props, reading, show, coordinates = null) {
    const { rank, scan, state, dipole, polar, issue } = props;
    const { request, gas } = reading;
    const selected = request.singlet ?? (request.refine && dipole.refined ? 'cluster' : undefined);
    const { alpha, mu } = transfer(
      context,
      props,
      request.data,
      request.moments,
      selected,
      request.refine,
    );
    const branch = momentBranch(dipole, selected);
    const vector = branch?.vector ?? dipole.diffuse ?? dipole.vector;
    const method =
      selected === 'cluster'
        ? 'cluster'
        : branch === dipole.pair && branch
          ? 'pair'
          : branch
            ? branch.bases.length === 2
              ? 'dual'
              : 'mixed'
            : dipole.diffuse
              ? 'diffuse'
              : 'compact';
    const permanent =
      mu.use && norm(vector) > 0 ? mul(vector, mu.predicted / norm(vector)) : vector.slice();
    const momentS2 = branch?.referenceS2 ?? branch?.s2 ?? state.s2;
    const momentAtoms = ['pair', 'cluster'].includes(method) ? dipole.pair.atoms : state.atoms;
    const { tensor, axial, tensorMean, trial } = responseTensor(polar, alpha, state);
    const induced =
      tensor?.map((r) => (dot(r, request.field) * S.debye) / (G.hartree * G.bohr ** 2)) ?? null;
    const total = induced?.map((v, i) => v + permanent[i]) ?? null;
    const ref = show ? reference(context.material, rank, state) : null;
    const notes = [];
    if (!state.symmetry?.label)
      notes.push('占据轨道未能稳定归类或构型超出支持范围，不判定空间对称性。');
    if (ref?.conflict)
      notes.push('CH₃ 的 CCCBDB 页面与 NIST 热力学附录标注不同，此处单列附录的基态对称性。');
    if (!rank.winner) notes.push('存在未收敛的自旋候选，不能判定最低态。');
    else if (rank.gap < 0.5)
      notes.push('同构型的候选能量相差不足 0.5 eV，排序可能随基组和几何改变。');
    if (rank.winner && rank.winner !== rank.selected)
      notes.push('正在检验指定多重度，能量最低的候选另有其态。');
    if (ref && !ref.matched) notes.push('所选态与表列基态不同，已隔离基态的光谱、热容和电学真值。');
    if (state.s2 - state.ideal > 0.1) notes.push('自旋污染明显，单行列式近似需复核。');
    if (scan?.optimum === null) notes.push('扫描未包围稳定极小值，保留原角势。');
    if (scan?.joint && !scan.joint.orders)
      notes.push('已按旧存档的双键长约束复原初态。新页复验可应用按键级调整的模型。');
    if (scan?.fallback) notes.push('联合弛豫未采用 · ' + scan.fallback + '，保留固定键长结果。');
    if (dipole.weak)
      notes.push(
        '对照用的低自旋 UHF 行列式混有其他自旋成分。' +
          (method === 'cluster'
            ? '单点对照采用限制性 CCSD(T) 双步长能量导数。自旋读数指受限参考行列式。'
            : method === 'pair'
              ? '参考偶极和初始布居取自自旋纯电子对解。'
              : method === 'dual'
                ? '永久偶极取两套 UMP2 矢量的均值，仍有自旋混合。'
                : method === 'mixed'
                  ? '永久偶极使用单套 UMP2。'
                  : '电子对解不可用，永久偶极退回受限计算。') +
          (request.adaptive && tensor
            ? '实时场力取当前构型的响应能梯度。角势单独计算。'
            : '固定模式保留参考构型的电荷与极化率参数。'),
      );
    if (dipole.pair) notes.push('电子对解只开放最高占据轨道与全部虚轨道，其余电子对保持双占据。');
    if ((dipole.weak?.spread ?? 0) > 0.1)
      notes.push('对照用的两套 UMP2 偶极相差超过 0.1 D。基组选择会明显影响该分支。');
    if (dipole.weakIssue) notes.push('低自旋核对 · ' + dipole.weakIssue);
    if (issue) notes.push('弥散基计算未完成 · ' + issue);
    if (polar?.secondIssue) notes.push('扩展方向计算未采用 · ' + polar.secondIssue);
    if (!polar?.stable) notes.push('极化张量未通过正定性、互易性或双步长检查，暂停介电推演。');
    if (polar?.stable && !polar.curvature?.stable)
      notes.push('MP2 能量曲率未通过检验，只报告 HF 三轴响应。');
    else if (polar?.stable && Math.abs(polar.curvature.mean - polar.mean) > 0.1 * polar.mean)
      notes.push('HF 响应和 MP2 能量曲率所得均值相差超过 10%，极化率对方法敏感。');
    if (dipole.disagreement > 0.1)
      notes.push('两套基组给出的永久偶极矢量相差超过 0.1 D，请核查基组和键长。');
    if (alpha.response.guard.reason === 'spin')
      notes.push('同自旋的非极性供体不足，且两种响应相差超过 10%。保留 HF 均值。');
    else if (alpha.response.selected === 'curvature')
      notes.push('极性训练列全为零，本次均值使用电子能量曲率。');
    else if (alpha.predicted !== null && !alpha.use)
      notes.push('内层复验未支持极化率均值校正，保留 HF 均值。');
    if (
      alpha.response.sensitivity &&
      Math.abs(alpha.response.sensitivity.worst.predicted - alpha.predicted) >
        0.05 * alpha.predicted
    )
      notes.push('在固定几何上移除一至两种供体后，极化率变动超过 5%，请检查训练库。');
    const electronic = {
      rank,
      scan,
      state,
      dipole,
      polar,
      mu,
      alpha,
      notes,
      reference: ref,
      field: {
        method,
        ...(trial ? { trial } : {}),
        momentS2,
        momentAtoms,
        tensorMean,
        permanent,
        magnitude: norm(permanent),
        tensor,
        axial,
        induced,
        total,
      },
    };
    if (request.curve && !tensor) throw Error('当前电子态缺少有效极化张量');
    if (request.adaptive && tensor) {
      const f = electronic.field;
      const fixed = {
        permanent: f.permanent,
        magnitude: f.magnitude,
        tensor: f.tensor,
        tensorMean: f.tensorMean,
        axial: f.axial,
      };
      const m = context.material;
      const ref = coordinates ?? equilibrium(m);
      const d = adaptiveInput(m, ref, context.links, request.field, electronic, request.curve);
      const law = chemistry.Motion.Response.law;
      if (request.curve && !law.valid(chemistry.Motion.Response.flavour(d), request.curve))
        throw Error('请选择与分子匹配的参考方法。CH₂ 需要单重态和扩展耦合簇，N₂ 需要单重态。');
      if (!chemistry.Motion.Response.supported(d))
        throw Error('实时求解需要有效的多重度且最多支持 32 个价轨道');
      const result = chemistry.Motion.response(
        d,
        ref,
        m.reaction?.hopping ?? 1,
        m.settings?.scale ?? 1,
      );
      const state = result.electronic;
      const permanent = mul(result.permanent, chemistry.Motion.debye);
      const induced = mul(result.induced, chemistry.Motion.debye);
      Object.assign(f, {
        fixed,
        live: state,
        ...(law.mixed(state.surface.curve) && state.surface.seedS2 != null
          ? { momentS2: state.surface.seedS2 }
          : {}),
        tensor: state.tensor,
        tensorMean: state.tensorMean,
        permanent,
        magnitude: norm(permanent),
        induced,
        total: plus(permanent, induced),
      });
      if (state.surface.type === 'n2' && f.axial)
        f.axial = { ...f.axial, predicted: [state.surface.parallel, state.surface.transverse] };
      notes.push(
        request.curve
          ? '当前电场响应采用 ' +
              law.titles[request.curve] +
              '。单点和跨物质回归保留各自的参考方法。'
          : state.surface.type === 'n2'
            ? '当前张量均值由 N₂ 的 24 个固定核间距拟合。三处留出检验与气体回归、整种物质留出分别报告。'
            : state.surface.type === 'ch2'
              ? '单重态的永久偶极和极化张量随两根键长和键角更新。超出适用范围后过渡到局部近似。'
              : '实时张量使用局部尺度近似。',
      );
    }
    return {
      ...reading,
      electronic,
      gas: {
        ...gas,
        alpha: alpha.predicted,
        source: alpha.predicted == null ? 'none' : 'electronic',
        initial: E.dielectric(gas.pressure, gas.start, alpha.predicted),
        final: E.dielectric(gas.pressure, gas.end, alpha.predicted),
      },
    };
  }
  function describe(e) {
    const q = e.electronic;
    if (!q) return [];
    const { rank: r, state: s, scan, field, alpha } = q;
    const theory = q.reference?.theory;
    const comparison = [];
    for (const [name, k, pred, units] of [
      ['偶极', 'dipole', field.magnitude, 'D'],
      ['极化率', 'alpha', alpha.predicted, 'Å³'],
    ]) {
      if (theory?.[k] != null && pred != null)
        comparison.push(name + '相差 ' + (pred - theory[k]).toFixed(5) + ' ' + units);
    }
    return [
      '中性 ' +
        r.electrons +
        ' 电子，MP2 同构型最低候选 ' +
        (r.winner ?? '未定') +
        '，采用多重度 ' +
        r.selected +
        '，占据 α / β 为 ' +
        s.alpha +
        ' / ' +
        s.beta +
        '，〈S²〉为 ' +
        s.s2.toFixed(5) +
        '。' +
        '弛豫构型的轨道对称性为 ' +
        (s.symmetry?.label ? s.symmetry.group + ' / ' + s.symmetry.label : '未判定') +
        '。' +
        (q.reference ? '表列基态多重度为 ' + q.reference.ground + '。' : ''),
      ...(scan
        ? [
            (scan.joint ? '原键角 ' : '固定键长扫描从 ') +
              scan.initial.toFixed(2) +
              (scan.joint
                ? '°，固定键长为 ' + scan.joint.fixed.toFixed(3) + '°，联合弛豫到 '
                : '° 对照到 ') +
              (scan.optimum === null ? '未确定' : scan.optimum.toFixed(2) + '°') +
              '，后续运动使用局部势。',
          ]
        : []),
      ...(q.reference?.equilibrium && scan?.optimum != null
        ? [
            'HCO 光谱反推的平衡角为 ' +
              q.reference.equilibrium.angle +
              '°，计算偏差 ' +
              (scan.optimum - q.reference.equilibrium.angle).toFixed(4) +
              '°。单列核对，保留历史表值评分。',
          ]
        : []),
      'B 平衡构型永久偶极 ' +
        field.magnitude.toFixed(5) +
        ' D，平均电子极化率体积 ' +
        (alpha.predicted == null ? '不可用' : alpha.predicted.toFixed(5) + ' Å³') +
        '。' +
        '偶极和极化率分别使用 ' +
        q.mu.rows.length +
        ' 和 ' +
        alpha.rows.length +
        ' 种其他物质做内层复验。' +
        '偶极' +
        (q.mu.use ? '采用比例校正' : '保留直接计算值') +
        '，极化率' +
        (alpha.predicted == null
          ? '不可用'
          : alpha.use
            ? '采用残差校正'
            : alpha.response.selected === 'curvature'
              ? '使用稳定的能量曲率'
              : '保留原值') +
        '。',
      ...(q.dipole.weak
        ? [
            '受限 MP2 偶极 ' +
              q.dipole.diffuseMagnitude?.toFixed(5) +
              ' D，破缺对称 UMP2 偶极 ' +
              q.dipole.weak.magnitude.toFixed(5) +
              ' D，低自旋分支 〈S²〉 ' +
              q.dipole.weak.s2.toFixed(5) +
              '。' +
              (q.dipole.weak.spread != null
                ? '两基组矢量差为 ' + q.dipole.weak.spread.toFixed(5) + ' D。'
                : '') +
              (q.dipole.weak.cluster
                ? '限制性 CCSD(T) 小基组为 ' + q.dipole.weak.cluster.magnitude.toFixed(5) + ' D。'
                : '') +
              (q.dipole.weak.expanded
                ? '扩展基组为 ' + q.dipole.weak.expanded.magnitude.toFixed(5) + ' D。'
                : ''),
          ]
        : []),
      ...(scan?.joint?.surfaces.length === 2
        ? [
            '双基组 SCS-MP2 等权平均能量，在 ' +
              scan.joint.evaluations +
              ' 个构型上同时优化两根键长与夹角。两套梯度各自保存在电子态 CSV。',
          ]
        : []),
      ...(q.dipole.pair
        ? [
            '自旋纯电子对偶极 ' +
              q.dipole.pair.magnitude.toFixed(5) +
              ' D，开放 ' +
              q.dipole.pair.active +
              ' 个轨道，组态数 ' +
              q.dipole.pair.configurations +
              '。',
          ]
        : []),
      ...(field.axial
        ? [
            '沿轴 / 横向极化率 ' +
              field.axial.predicted.map((x) => x.toFixed(5)).join(' / ') +
              ' Å³。方向张量均值 ' +
              field.tensorMean.toFixed(5) +
              ' Å³。' +
              (q.reference?.axial
                ? 'W4 理论分量 ' +
                  q.reference.axial.components.map((x) => x.toFixed(5)).join(' / ') +
                  ' Å³。'
                : ''),
          ]
        : []),
      ...(alpha.response.sensitivity
        ? [
            '固定几何额外重训 ' +
              alpha.response.sensitivity.runs +
              ' 次，含原配置的极化率范围为 ' +
              alpha.response.sensitivity.low.toFixed(5) +
              ' 至 ' +
              alpha.response.sensitivity.high.toFixed(5) +
              ' Å³。最大变动来自移除 ' +
              alpha.response.sensitivity.worst.omit.join('、') +
              '。',
          ]
        : []),
      ...(alpha.response?.baseline != null
        ? [
            '极化率的原残差模型含回退为 ' +
              alpha.response.baseline.toFixed(5) +
              ' Å³，本次' +
              {
                raw: '保留 HF 响应',
                ridge: '使用原残差模型',
                combined: '采用能量曲率与响应的联合校正',
                consensus: '用两项回归和 MP2 的中位数复核，并减弱区间外偏移',
                limited: '内层缺少可比样本，仅向中位数移动一半，再限制外推',
                bounded: '只限制超出 HF 和 MP2 区间的部分',
                compact: '在训练范围下方按重训方向向原回归过渡',
                extended: '向带能量曲率的模型过渡',
                curvature: '使用 MP2 能量曲率',
              }[alpha.response.selected] +
              '。',
          ]
        : []),
      ...(comparison.length
        ? ['与独立 CCSD(T) 平衡构型理论值相比，' + comparison.join('，') + '。未计入实测误差。']
        : []),
      ...q.notes,
    ];
  }
  function csv(r) {
    const e = r.electric,
      q = e.electronic;
    const rows = [
      [
        'property',
        'sample',
        'unit',
        'raw',
        'predicted',
        'reference',
        'other_donors_only',
        'source',
      ],
    ];
    const f = r.B.formula;
    rows.push(['specimen_frame', f, 'step', null, r.sourceFrame, null, null, 'source_scene']);
    for (const c of q.rank.candidates)
      rows.push([
        'spin_' + c.multiplicity,
        f,
        'Eh',
        c.energy,
        c.total,
        null,
        null,
        'HF_MP2_vertical',
      ]);
    const symmetry = q.state.symmetry;
    if (symmetry) {
      rows.push([
        'spatial',
        f,
        symmetry.group,
        null,
        symmetry.label,
        q.reference?.symmetry,
        null,
        q.reference?.symmetryUrl,
      ]);
      for (const p of symmetry.probes)
        rows.push([
          'overlap_' + p.operation,
          f,
          '1',
          p.overlap,
          null,
          null,
          null,
          'HF_determinant',
        ]);
    }
    for (const t of q.scan?.points || [])
      rows.push([
        'angle_' + t.angle,
        f,
        'eV',
        null,
        t.above,
        null,
        null,
        q.scan.joint ? 'SCS_MP2_relative' : 'MP2_relative',
      ]);
    const angle = r.calibration.geometry.rows.find((r) => r.unit === '°');
    if (q.scan)
      rows.push([
        'angle',
        f,
        'deg',
        q.scan.initial,
        angle?.value,
        angle?.reference,
        null,
        r.calibration.geometry.url,
      ]);
    const benchmark = q.reference?.equilibrium;
    if (benchmark)
      for (const { key, value } of r.calibration.geometry.rows) {
        const k = key === 'HCO' ? 'angle' : key;
        if (!['CH', 'CO', 'angle'].includes(k)) continue;
        rows.push([
          k + '_equilibrium',
          f,
          k === 'angle' ? 'deg' : 'angstrom',
          null,
          value,
          benchmark[k],
          null,
          benchmark.url,
        ]);
        rows.push([
          k + '_reported_uncertainty',
          f,
          k === 'angle' ? 'deg' : 'angstrom',
          null,
          null,
          benchmark[k + 'Uncertainty'],
          null,
          benchmark.methodUrl,
        ]);
      }
    const joint = q.scan?.joint;
    if (joint) {
      rows.push([
        'angle_relaxation',
        f,
        'deg',
        joint.fixed,
        q.scan.optimum,
        angle?.reference,
        null,
        r.calibration.geometry.url,
      ]);
      rows.push([
        'angle_fixed_scs',
        f,
        'deg',
        joint.fixed,
        joint.fixedSCS,
        angle?.reference,
        null,
        'local_quadratic_SCS_MP2',
      ]);
      for (const [i, t] of joint.trace.entries()) {
        for (let j = 0; j < 2; j++)
          rows.push([
            'arm_' + (j + 1) + '_step_' + i,
            f,
            'angstrom',
            q.scan.lengths[j],
            t.lengths[j],
            null,
            null,
            'joint_SCS_MP2',
          ]);
        rows.push(['angle_step_' + i, f, 'deg', joint.fixed, t.angle, null, null, 'joint_SCS_MP2']);
        rows.push(['drop_step_' + i, f, 'eV', 0, t.drop, null, null, 'energy_with_springs']);
      }
      for (const t of joint.surfaces) {
        rows.push(['energy_' + t.basis, f, 'hartree', null, t.energy, null, t.s2, 'SCS_MP2']);
        for (const [i, v] of t.gradient.entries())
          rows.push([
            'derivative_' + t.basis + '_' + ['arm1', 'arm2', 'angle'][i],
            f,
            i === 2 ? 'eV/deg' : 'eV/A',
            null,
            v,
            null,
            null,
            'with_radial_prior',
          ]);
      }
      joint.springs.forEach((v, i) =>
        rows.push(['spring_' + (i + 1), f, 'eV/A^2', null, v, null, null, 'radial_prior']),
      );
      joint.local.forEach((v, i) =>
        rows.push([
          'force_curvature_' + (i + 1),
          f,
          'eV/A^2',
          joint.radial[i],
          v,
          null,
          joint.orders?.[i],
          joint.prior,
        ]),
      );
      joint.coupling.forEach((v, i) =>
        rows.push(['mix_' + ['a', 'b', 'ab'][i], f, '1', null, v, null, null, 'reduced_hessian']),
      );
    }
    const branch = q.dipole.weak;
    if (branch) {
      rows.push(
        [
          'dipole_spin_mixed',
          f,
          'D',
          q.dipole.diffuseMagnitude,
          branch.magnitude,
          q.reference?.theory.dipole,
          null,
          branch.bases.length === 2 ? 'dual_UMP2' : 'broken_UMP2',
        ],
        ['spin_mixed_S2', f, '1', q.state.s2, branch.s2, null, null, 'broken_UHF'],
        ['lowering', f, 'eV', null, branch.lowering, null, null, 'broken_UHF'],
        ['drift_S2', f, '1', null, branch.drift, null, null, 'broken_UHF'],
        ['step_sensitivity', f, 'D', null, branch.delta, null, null, 'broken_UMP2'],
      );
      for (const t of branch.bases) {
        rows.push([
          'dipole_' + t.basis,
          f,
          'D',
          t.hf,
          t.magnitude,
          q.reference?.theory.dipole,
          t.delta,
          'broken_UMP2',
        ]);
        rows.push(['spin_' + t.basis, f, '1', t.drift, t.s2, null, t.lowering, 'broken_UHF']);
      }
      rows.push([
        'basis_vector_spread',
        f,
        'D',
        null,
        branch.spread,
        null,
        null,
        'response_vs_plus',
      ]);
      const alt = q.reference?.aux.find((r) => r.property === 'mu' && r.label.includes('CBS'));
      if (branch.expanded)
        rows.push([
          'restricted_augmented',
          f,
          'D',
          branch.cluster?.magnitude,
          branch.expanded.magnitude,
          alt?.value,
          branch.expanded.residual,
          alt?.url ?? 'RCCSD(T)_aug-cc-pVDZ_6d',
        ]);
      if (branch.cluster) {
        rows.push([
          'restricted_triples',
          f,
          'D',
          q.dipole.diffuseMagnitude,
          branch.cluster.magnitude,
          alt?.value,
          null,
          alt?.url ?? 'frozen_core_RCCSD(T)',
        ]);
      }
    }
    const pair = q.dipole.pair;
    if (pair) {
      const fc = q.reference?.aux.find((a) => a.label.includes('TZ2P'));
      rows.push([
        'pair_dipole',
        f,
        'D',
        q.dipole.magnitude,
        pair.magnitude,
        fc?.value,
        pair.delta,
        fc?.url ?? 'CASCI_pair',
      ]);
      rows.push(['pair_S2', f, '1', null, pair.s2, null, pair.residual, 'exchange']);
      rows.push([
        'pair_weight',
        f,
        '1',
        null,
        pair.referenceWeight,
        null,
        pair.configurations,
        'reference_configuration',
      ]);
      pair.occupations.forEach((t, i) =>
        rows.push(['pair_occupation_' + (i + 1), f, 'e', null, t, null, null, 'natural_orbitals']),
      );
    }
    const precise = q.dipole.refined;
    if (precise) {
      rows.push(
        ['cluster_full', f, 'D', null, q.dipole.weak.expanded.magnitude, null, 0.001, 'RCCSD(T)'],
        ['cluster_half', f, 'D', null, precise.half.magnitude, null, 0.0005, 'RCCSD(T)'],
        [
          'cluster_richardson',
          f,
          'D',
          q.dipole.pair.magnitude,
          precise.magnitude,
          null,
          precise.delta,
          'RCCSD(T)_augDZ_6d',
        ],
        ['cluster_reference_S2', f, '1', null, precise.referenceS2, 0, null, 'RHF_reference'],
      );
    }
    rows.push([
      'active_moment',
      f,
      'D',
      null,
      q.field.magnitude,
      e.reference?.dipole,
      null,
      q.field.live?.surface.curve ??
        (q.field.live ? 'adiabatic_' + q.field.live.surface.type : q.field.method),
    ]);
    rows.push([
      'active_moment_S2',
      f,
      '1',
      q.state.s2,
      q.field.momentS2,
      q.state.ideal,
      null,
      q.field.live?.surface.curve ?? q.field.method,
    ]);
    if (q.dipole.pair) {
      const p = q.dipole.pair;
      rows.push(['pair_max_S2', f, '1', null, p.maxS2, 0, null, 'all_fields']);
      for (const [i, a] of p.atoms.entries())
        rows.push([
          'pair_charge_' + (i + 1),
          f,
          'e',
          q.state.atoms[i].charge,
          a.charge,
          null,
          null,
          'CI_Mulliken',
        ]);
      if (p.expanded)
        rows.push(
          [
            'pair_augDZ',
            f,
            'D',
            p.magnitude,
            p.expanded.magnitude,
            null,
            p.expanded.difference,
            'aug-cc-pVDZ_6d',
          ],
          ['pair_augDZ_max_S2', f, '1', null, p.expanded.maxS2, 0, null, 'all_fields'],
        );
    }
    rows.push([
      'field_tensor_mean',
      f,
      'A^3',
      q.alpha.predicted,
      q.field.tensorMean,
      null,
      null,
      'directional_response',
    ]);
    if (q.field.live) {
      const t = q.field.live;
      rows.push(
        [
          'instant_trace',
          f,
          'A^3',
          q.field.fixed.tensorMean,
          t.tensorMean,
          null,
          +t.surface.within,
          t.surface.curve ?? t.surface.type,
        ],
        [
          'instant_dipole',
          f,
          'D',
          q.field.fixed.magnitude,
          q.field.magnitude,
          null,
          null,
          t.surface.curve ?? t.surface.type,
        ],
        ['instant_gap', f, 'eV', null, t.gap, null, null, 'valence_sp'],
      );
    }
    if (q.field.axial) {
      const iso = (a) => (a ? (a[0] + 2 * a[1]) / 3 : null);
      rows.push([
        'alpha_isotropic',
        f,
        'A^3',
        iso(q.field.axial.previous),
        iso(q.field.axial.predicted),
        iso(q.reference?.axial?.components),
        iso(q.polar.axial.mp2),
        q.reference?.axial?.url ?? 'linear_tensor',
      ]);
      for (const [i, name] of ['parallel', 'transverse', 'anisotropy'].entries()) {
        const val = (a) => (a ? (i === 2 ? a[0] - a[1] : a[i]) : null);
        rows.push([
          'alpha_' + name,
          f,
          'A^3',
          val(q.field.axial.previous),
          val(q.field.axial.predicted),
          val(q.reference?.axial?.components),
          val(q.polar.axial.mp2),
          q.reference?.axial?.url ?? 'linear_tensor',
        ]);
      }
    }
    const v = q.alpha.response;
    if (v) {
      if (v.refined) {
        rows.push([
          'alpha_v028',
          f,
          'A^3',
          v.v028,
          q.alpha.predicted,
          e.reference?.alpha,
          v.guard.logSlope,
          v.guard.mode,
        ]);
        const trial = q.field.trial;
        if (trial) {
          const second = q.polar.second;
          rows.push(
            [
              'dual_curvature',
              f,
              'A^3',
              q.polar.curvature.mean,
              second.curvature.mean,
              null,
              second.curvature.convergence,
              'MP2_augDZ_6d',
            ],
            [
              'dual_tensor',
              f,
              'A^3',
              trial.previousMean,
              q.field.fixed?.tensorMean ?? q.field.tensorMean,
              null,
              trial.weight,
              'interval_weight',
            ],
          );
          if (trial.previousAxes)
            for (const [i, key] of ['parallel', 'transverse'].entries())
              rows.push([
                'dual_' + key,
                f,
                'A^3',
                trial.previousAxes[i],
                (q.field.fixed?.axial ?? q.field.axial).predicted[i],
                q.reference?.axial?.components[i],
                second.axial.mp2[i],
                'augDZ_6d',
              ]);
        }
      }
      rows.push([
        'alpha_release',
        f,
        'A^3',
        v.previous,
        q.alpha.predicted,
        e.reference?.alpha,
        null,
        'v0.26.1_vs_now',
      ]);
      if (v.sensitivity) {
        const s = v.sensitivity;
        rows.push(['fixed_geometry_range', f, 'A^3', s.low, s.high, null, s.runs, 'sensitivity']);
        rows.push([
          'max_shift',
          f,
          'A^3',
          q.alpha.predicted,
          s.worst.predicted,
          null,
          s.changes,
          s.worst.omit.join('+'),
        ]);
      }
      rows.push(
        [
          'alpha_compare',
          f,
          'A^3',
          v.baseline,
          q.alpha.predicted,
          e.reference?.alpha,
          v.combined,
          v.selected,
        ],
        [
          'alpha_inner_MAE',
          f,
          'A^3',
          v.priorError,
          v.combinedError,
          null,
          q.alpha.rawError,
          'other_donors_only',
        ],
        ['alpha_fraction', f, '1', null, v.fraction, null, null, 'fixed_diagnostic_field'],
        ['alpha_offset', f, 'A^3', null, v.offset, null, null, 'curvature_prior'],
      );
      const g = v.guard;
      rows.push(
        [
          'alpha_adjustment',
          f,
          'A^3',
          v.beforeGuard,
          q.alpha.predicted,
          e.reference?.alpha,
          g.adjustment,
          g.reason ?? g.mode,
        ],
        ['alpha_support', f, 'A^3', g.low, q.polar?.mean, null, g.high, 'training_range'],
        ['alpha_guard_weight', f, '1', null, g.weight, null, g.folds, 'eligible_inner_folds'],
        ['alpha_guard_MAE', f, 'A^3', q.alpha.trainedError, g.mae, null, null, 'inner_only'],
        ['alpha_v027', f, 'A^3', v.v027, q.alpha.predicted, e.reference?.alpha, g.ceiling, g.mode],
        ['alpha_guard_center', f, 'A^3', g.center, g.edge, null, g.retain, g.mode],
      );
      for (const d of q.alpha.rows)
        rows.push([
          'alpha_inner',
          d.formula,
          'A^3',
          d.prior,
          d.combined,
          d.target,
          d.without,
          d.custom ? 'player' : 'NIST',
        ]);
    }
    for (const k of ['mu', 'alpha']) {
      const d = q[k],
        u = k === 'mu' ? 'D' : 'A^3',
        name = k === 'mu' ? 'dipole' : k;
      rows.push([
        name,
        f,
        u,
        k === 'mu' ? q.dipole.diffuseMagnitude : q.polar?.mean,
        k === 'mu' ? q.field.magnitude : d.predicted,
        e.reference?.[name],
        d.candidate,
        e.reference?.[name + 'Url'],
      ]);
      for (const x of d.rows)
        rows.push([
          name + '_donor',
          x.formula,
          u,
          x.raw,
          x.inner,
          x.target,
          x.without,
          x.custom ? 'player' : 'NIST',
        ]);
    }
    const theory = q.reference?.theory;
    for (const [k, pred, u] of [
      ['dipole', q.field.magnitude, 'D'],
      ['alpha', q.alpha.predicted, 'A^3'],
    ]) {
      if (theory?.[k] != null)
        rows.push([k + '_CCSD_T', f, u, null, pred, theory[k], null, theory[k + 'Url']]);
    }
    if (q.polar?.curvature)
      rows.push([
        'alpha_MP2_check',
        f,
        'A^3',
        q.polar.curvature.mean,
        null,
        e.reference?.alpha,
        null,
        q.polar.curvature.stable ? 'MP2_curvature' : 'unstable',
      ]);
    for (const a of q.reference?.aux || [])
      rows.push([
        a.property + '_secondary',
        f,
        a.property === 'angle' ? 'deg' : 'D',
        null,
        a.property === 'angle' ? angle?.value : q.field.magnitude,
        a.value,
        null,
        a.url,
      ]);
    for (const [i, a] of q.state.atoms.entries())
      rows.push(['spin_population', a.k + (i + 1), 'e', a.charge, a.spin, null, null, 'Mulliken']);
    // This CSV refers to the prepared B model. Lab-frame observations
    // carry the measured orientation and their own response source.
    for (const [name, vector, unit] of [
      ['field', e.request.field, 'V/A'],
      ['mu_permanent', q.field.permanent, 'D'],
      ['mu_induced', q.field.induced, 'D'],
      ['mu_total', q.field.total, 'D'],
    ])
      if (vector) {
        for (const [j, x] of vector.entries())
          rows.push([name + '_' + 'xyz'[j], f, unit, null, x, null, null, 'prepared_B']);
        rows.push([name + '_norm', f, unit, null, norm(vector), null, null, 'prepared_B']);
      }
    for (const [i, row] of (q.field.tensor || []).entries())
      for (const [j, value] of row.entries())
        rows.push([
          'tensor_' + 'xyz'[i] + 'xyz'[j],
          f,
          'A^3',
          q.polar.matrix[i][j],
          value,
          null,
          null,
          'HF_response',
        ]);
    return rows.map((row) => row.join(',')).join('\n');
  }
  // Read the two original local environments from live bodies. If a bond
  // breaks or changes partners the electronic scan no longer describes it.
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  function sites(w, model, scan) {
    const atoms = model.ids.map((id) => D.byId(w, id));
    if (!scan || !w.chem || atoms.some((a, i) => !a || a.k !== model.kinds[i])) return null;
    const centre = atoms[scan.center],
      arms = scan.arms.map((i) => atoms[i]);
    const idSet = new Set(model.ids);
    const links = w.chem.edges.filter((e) => idSet.has(e.a) || idSet.has(e.b));
    if (
      links.length !== arms.length ||
      !arms.every((a) =>
        links.some(
          (e) => (e.a === a.id && e.b === centre.id) || (e.b === a.id && e.a === centre.id),
        ),
      )
    )
      return null;
    return { atoms, centre, arms };
  }
  const axes = ['x', 'y', 'z'];
  const delta = (a, b) => axes.map((t) => a[t] - b[t]);
  const unit = (v) => {
    const r = norm(v);
    if (r < 1e-8) throw Error('臂长或旋转轴不明确，请先分开重合的原子');
    return mul(v, 1 / r);
  };
  const plus = (v, u) => v.map((x, i) => x + u[i]);
  const cross = (x, y) =>
    [0, 1, 2].map((i) => x[(i + 1) % 3] * y[(i + 2) % 3] - x[(i + 2) % 3] * y[(i + 1) % 3]);
  function liveAngle(w, model, scan) {
    const site = sites(w, model, scan);
    if (!site) return null;
    const vec = site.arms.map((a) => delta(a, site.centre));
    if (vec.some((v) => norm(v) < 1e-8)) return null;
    const u = vec.map(unit),
      angles = [];
    for (let i = 0; i < u.length; i++)
      for (let j = 0; j < i; j++)
        angles.push((Math.acos(Math.min(1, Math.max(-1, dot(u[i], u[j])))) * 180) / Math.PI);
    return sum(angles, (v) => v) / angles.length;
  }
  function perturb(w, model, scan, degrees) {
    if (
      !scan ||
      !Number.isFinite(degrees) ||
      degrees < scan.points[0].angle ||
      degrees > scan.points.at(-1).angle
    )
      throw Error('角度必须在扫描区间内');
    if (!w.frame) throw Error('请先前进一步再干预，保留初始对照');
    const s = sites(w, model, scan);
    if (!s || s.atoms.some((a) => a.held || a.pin || w.chem.gauge?.ids.includes(a.id)))
      throw Error('请保留 B 组原有连接并解除固定或装夹');
    const v = s.arms.map((a) => delta(a, s.centre));
    const unitV = v.map(unit),
      c = Math.cos((degrees * Math.PI) / 180);
    const x = unitV[0];
    let dirs;
    if (v.length === 2) {
      const y = unit(plus(unitV[1], mul(x, -dot(x, unitV[1]))));
      dirs = [x, plus(mul(x, c), mul(y, Math.sqrt(1 - c * c)))];
    } else {
      const n = unit(cross(plus(unitV[1], mul(x, -1)), plus(unitV[2], mul(x, -1))));
      const z = Math.sign(dot(x, n) || 1) * Math.sqrt(Math.max(0, (1 + 2 * c) / 3));
      const a = unit(plus(x, mul(n, -dot(n, x)))),
        b = cross(n, a);
      dirs = unitV.map((_, i) => {
        const t = (i * 2 * Math.PI) / 3;
        return plus(
          mul(n, z),
          mul(plus(mul(a, Math.cos(t)), mul(b, Math.sin(t))), Math.sqrt(1 - z * z)),
        );
      });
    }
    // Apply work through coordinates, without changing the centre of mass,
    // velocity components or the force itself. Subsequent frames are free.
    const shifts = dirs.map((d, i) => plus(mul(d, norm(v[i])), mul(v[i], -1)));
    const mass = sum(s.atoms, (a) => D.mass(a));
    for (const [j, k] of axes.entries()) {
      const change = sum(s.arms, (a, i) => shifts[i][j] * D.mass(a)) / mass;
      for (const a of s.atoms) a[k] -= change;
      for (const [i, a] of s.arms.entries()) a[k] += shifts[i][j];
    }
  }
  const { rotate } = chemistry.Motion;
  function current(w, setup, arm = 1) {
    const model = setup.arms[arm].model;
    if (!setup.electronic || !w.chem) return null;
    const ids = model.ids,
      atoms = ids.map((id) => D.byId(w, id));
    if (atoms.some((a, i) => !a || a.k !== model.kinds[i])) return null;
    const connected = w.chem.edges.filter((e) => ids.includes(e.a) || ids.includes(e.b));
    const sample = setup.study.sample,
      member = (id) => ids[sample.atoms.findIndex((a) => a.id === id)];
    if (
      connected.length !== sample.edges.length ||
      sample.edges.some((e) => {
        const a = member(e.a),
          b = member(e.b);
        return !connected.some((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
      })
    )
      return null;
    return atoms.map((a) => axes.map((t) => a[t]));
  }
  // Pin the same atom pair to the equilibrium geometry. Choosing the
  // longest current separation every frame can swap labels while vibrating.
  function measuringLine(model, positions) {
    let a = -1,
      b = -1,
      length = 1e-9;
    const ref = model.minimum.x;
    for (let i = 0; i < positions.length; i++) {
      for (let j = i + 1; j < positions.length; j++) {
        const d = Math.hypot(...[0, 1, 2].map((k) => ref[3 * j + k] - ref[3 * i + k]));
        if (d > length + 1e-9) {
          a = i;
          b = j;
          length = d;
        }
      }
    }
    if (a < 0) return null;
    const v = plus(positions[b], mul(positions[a], -1));
    const size = norm(v);
    if (!(size > 1e-9)) return null;
    const id = (i) => model.kinds[i].toUpperCase() + model.ids[i];
    return { axis: mul(v, 1 / size), from: id(a), to: id(b) };
  }
  const equilibrium = (m) => m.kinds.map((_, i) => m.minimum.x.slice(3 * i, 3 * i + 3));
  function adaptiveInput(m, reference, links, field, e, curve) {
    const fixed = e.field.fixed ?? e.field;
    const ref = reference.map((x) =>
      x.map((v, j) => v - sum(reference, (p) => p[j]) / reference.length),
    );
    return {
      ids: m.ids,
      kinds: m.kinds,
      links,
      ref,
      field,
      spin: e.rank.selected,
      method: e.field.method,
      response: 'adiabatic-1',
      ...(curve ? { curve } : {}),
      tensor: fixed.tensor,
      permanent: fixed.permanent,
      q: chemistry.Motion.effective(
        ref,
        fixed.permanent,
        e.field.momentAtoms.map((a) => a.charge),
      ),
    };
  }
  function oriented(w, setup, electric, snapshot = null) {
    const positions = current(w, setup);
    if (!positions) return null;
    const model = setup.arms[1].model;
    // Never project a future sample backwards through the time line. A
    // field change is allowed (linear response), a different fit is not.
    const sameFit = (a, b) =>
      (a.singlet ?? null) === (b.singlet ?? null) &&
      !!a.refine === !!b.refine &&
      !!a.adaptive === !!b.adaptive &&
      a.curve === b.curve &&
      ['data', 'moments'].every((k) => JSON.stringify(a[k] ?? []) === JSON.stringify(b[k] ?? []));
    const valid =
      !electric.request.adaptive &&
      snapshot &&
      snapshot.frame <= w.frame &&
      snapshot.spin === setup.electronic.rank.selected &&
      snapshot.formula === model.formula &&
      snapshot.ids.length === model.ids.length &&
      snapshot.ids.every((id, i) => id === model.ids[i]) &&
      sameFit(snapshot.probe, electric.request);
    const ref = valid
      ? snapshot.positions
      : model.kinds.map((_, i) => model.minimum.x.slice(3 * i, 3 * i + 3));

    const { apply, rmsd, centre } = rotate(ref, positions);
    if (valid && snapshot.frame === w.frame && rmsd > 1e-6) return oriented(w, setup, electric);
    const { permanent, tensor } = valid ? snapshot.field : electric.electronic.field;
    const principal = (valid ? snapshot.polar : electric.electronic.polar)?.axial?.axis;
    // A bent or otherwise asymmetric frame may have no symmetry axis.
    // Its atom pair defines the control coordinates only. Keep all nine
    // entries of the actual tensor in the lab frame: T_lab = R T R^t.
    const line = principal ? null : measuringLine(model, positions);
    if (electric.request.adaptive && tensor) {
      const links = w.chem.edges
        .filter((e) => model.ids.includes(e.a) && model.ids.includes(e.b))
        .map((e) => e.a + '/' + e.b)
        .sort();
      const d = adaptiveInput(
        model,
        ref,
        links,
        electric.request.field,
        electric.electronic,
        electric.request.curve,
      );
      const v = chemistry.Motion.response(
        d,
        positions,
        w.chem?.reaction?.hopping ?? 1,
        w.chem?.settings?.scale ?? 1,
      );
      return {
        centre,
        rmsd,
        frame: null,
        liveStep: w.frame,
        axis: principal ? apply(principal) : (line?.axis ?? null),
        line,
        tensor: v.electronic.tensor,
        permanent: mul(v.permanent, chemistry.Motion.debye),
        induced: mul(v.induced, chemistry.Motion.debye),
        electronic: v.electronic,
      };
    }
    const basis = tensor
      ? [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ].map((e) => apply(e, -1))
      : null;
    const columns = basis?.map((v) => apply(tensor.map((row) => dot(row, v))));
    const lab = columns?.map((_, i) => columns.map((c) => c[i])) ?? null;
    const induced =
      lab?.map((row) => (dot(row, electric.request.field) * S.debye) / (G.hartree * G.bohr ** 2)) ??
      null;
    return {
      centre,
      rmsd,
      frame: valid ? snapshot.frame : null,
      axis: principal ? apply(principal) : (line?.axis ?? null),
      line,
      tensor: lab,
      permanent: apply(permanent),
      induced,
    };
  }
  // A fixed linear scale in the scene (Å per D), with separate magnification
  // for the much smaller induced moment. Camera projection happens later.
  function arrow(vector, kind) {
    const induced = kind === 'induced';
    if (!induced && kind !== 'permanent') return null;
    const v = vector?.[kind];
    if (!v?.every(Number.isFinite) || v.length !== 3) return null;
    const magnitude = norm(v);
    if (!(magnitude > (induced ? 1e-7 : 1e-5))) return null;
    const length = magnitude * (induced ? 400 : 1);
    return {
      unit: mul(v, 1 / magnitude),
      magnitude,
      length: Math.min(2.7, length),
      capped: length > 2.7,
      label:
        (induced ? 'Δμ ' : 'μ ') +
        magnitude.toFixed(induced ? 6 : 4) +
        ' D' +
        (length > 2.7 ? ' ↑' : ''),
    };
  }
  // An intervention changes the laboratory field, not nuclear positions.
  // Angles live in a right-handed lab basis (n, u, n x u). Use the
  // Cartesian direction least parallel to n to avoid normalizing noise.
  function fieldBasis(direction) {
    const axis = mul(direction, 1 / norm(direction));
    const at = axis.map(Math.abs).indexOf(Math.min(...axis.map(Math.abs)));
    const v = axis.map((a, i) => Number(i === at) - a * axis[at]);
    const u = mul(v, 1 / norm(v));
    return { axis, u, v: cross(axis, u), zero: 'XYZ'[at] };
  }
  function angleProbe(direction, field, degrees, azimuth = 0, magnitude) {
    const valid = (v) =>
      Array.isArray(v) && v.length === 3 && Number.isFinite(norm(v)) && v.every(Number.isFinite);
    if (!valid(direction) || norm(direction) < 1e-9) throw Error('当前分子轴不可用');
    if (!valid(field)) throw Error('请填写三轴电场');
    if (!Number.isFinite(degrees) || degrees < 0 || degrees > 90)
      throw Error('调场角度应在 0° 到 90° 之间');
    if (!Number.isFinite(azimuth) || azimuth < 0 || azimuth > 360)
      throw Error('方位角应在 0° 到 360° 之间');
    if (
      magnitude !== undefined &&
      (!Number.isFinite(magnitude) || magnitude < 0 || magnitude > Math.sqrt(3) * 0.02)
    )
      throw Error('场强应在 0 到 0.034641 V/Å 之间');
    const { axis, u, v } = fieldBasis(direction);
    const radians = (degrees * Math.PI) / 180;
    const phi = (azimuth * Math.PI) / 180;
    const lateral = plus(mul(u, Math.cos(phi)), mul(v, Math.sin(phi)));
    const vector = plus(
      mul(axis, degrees === 90 ? 0 : Math.cos(radians)),
      mul(lateral, Math.sin(radians)),
    );
    const strength = Math.min(
      magnitude ?? (norm(field) || 0.005),
      0.02 / Math.max(...vector.map(Math.abs)),
    );
    return mul(vector, strength).map((x) => Math.max(-0.02, Math.min(0.02, x)));
  }
  function alignProbe(direction, field, transverse = false) {
    return angleProbe(direction, field, transverse ? 90 : 0);
  }
  // Use the actual lab vectors. At oblique angles the induced moment need
  // not be parallel to the field, so |mu|/|E| is not alpha along E.
  function fieldReading(pose, field) {
    if (!pose?.axis || !pose.induced || !(norm(pose.axis) > 0)) return null;
    const strength = norm(field),
      magnitude = norm(pose.induced);
    const angle = (a, b) => (180 / Math.PI) * Math.atan2(norm(cross(a, b)), Math.abs(dot(a, b)));
    const projection = strength ? dot(pose.induced, field) / strength : null;
    const { axis, u, v, zero } = fieldBasis(pose.axis);
    const x = dot(field, u),
      y = dot(field, v),
      z = dot(field, axis);
    const bearing =
      Math.hypot(x, y) > 1e-10 * strength ? ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360 : null;
    return {
      azimuth: bearing != null && bearing > 360 - 1e-9 ? 0 : bearing,
      zero,
      direction: Math.abs(z) > 1e-10 * strength ? Math.sign(z) : 0,
      strength,
      magnitude,
      projection,
      angle: strength ? angle(pose.axis, field) : null,
      deflection: strength && magnitude ? angle(pose.induced, field) : null,
      alpha: strength ? ((projection / strength) * (G.hartree * G.bohr ** 2)) / S.debye : null,
    };
  }
  // The force law captures the last eligible electronic solution. Later
  // background samples are observations, never unrecorded changes of law.
  function drive(w, setup, electric, sample = null, target = 'B') {
    const needsA = target !== 'B';
    const needsB = target !== 'A';
    if (needsA && !current(w, setup, 0)) throw Error('A 组的连接已改变，请先恢复原分子');
    const pose = needsB ? oriented(w, setup, electric, sample) : null;
    if (needsB && !pose?.tensor) throw Error('需要完整的 B 组与有效的极化张量');
    const m = setup.arms[1].model,
      a = setup.arms[0].model,
      source = pose?.frame ?? null,
      e = source == null ? electric.electronic : sample;
    if (!e?.field.tensor) throw Error('需要有效的极化张量');
    const fixed = e.field.fixed ?? e.field;
    if (needsA && (a.ids.length !== m.ids.length || m.kinds.some((k, i) => k !== a.kinds[i])))
      throw Error('两组原子种类或顺序不匹配');
    // Field parameters are transferred between isotopologues at fixed
    // geometry. Each arm rotates the reference independently and retains its
    // own masses, velocities and intramolecular force law. A alone never
    // silently uses a time-dependent B snapshot.
    const reference =
      source == null
        ? m.kinds.map((_, i) => m.minimum.x.slice(3 * i, 3 * i + 3))
        : sample.positions;
    chemistry.Motion.configure(
      w,
      {
        ids: needsB ? m.ids : a.ids,
        kinds: m.kinds,
        ref: reference,
        source,
        q: e.field.momentAtoms.map((a) => a.charge),
        permanent: fixed.permanent,
        tensor: fixed.tensor,
        ...(electric.request.adaptive ? { response: 'adiabatic-1' } : {}),
        ...(electric.request.curve ? { curve: electric.request.curve } : {}),
        ...(w.chem?.drive?.wave ? { wave: w.chem.drive.wave } : {}),
        field: electric.request.field,
        spin: setup.electronic.rank.selected,
        method: e.field.method,
      },
      target,
      a.ids,
    );
  }
  function regionRow(w, free, drive) {
    const read = chemistry.Motion.evaluate(w, drive);
    if (!read) return null;
    const {
      forces,
      atoms,
      peak,
      energy,
      net,
      power,
      torque,
      torqueGap,
      permanent,
      induced,
      permanentEnergy,
      inducedEnergy,
    } = read;
    const members = atoms.map((a, i) => {
      const b = D.byId(free, a.id);
      if (!b || b.k !== a.k) return null;
      const xyz = (o) => [o.x, o.y, o.z],
        vel = (o) => [o.vx, o.vy, o.vz];
      return {
        id: a.id,
        k: a.k,
        charge: read.electronic?.charges[i] ?? drive.q[i],
        position: xyz(a),
        free: xyz(b),
        velocity: vel(a),
        freeVelocity: vel(b),
        force: forces[i],
        distance: norm(delta(a, b)),
        pinned: !!(a.pin || a.held),
      };
    });
    if (members.some((a) => !a)) return null;
    const rms = Math.sqrt(sum(members, (a) => a.distance ** 2) / members.length);
    return {
      frame: w.frame,
      field: (read.wave?.field ?? drive.field).slice(),
      ...(read.wave ? { wave: read.wave } : {}),
      source: drive.source,
      method: drive.method,
      ...(read.electronic ? { electronic: read.electronic } : {}),
      energy,
      permanentEnergy,
      inducedEnergy,
      permanent,
      induced,
      net,
      power,
      torque,
      torqueGap,
      peak,
      rms,
      members,
    };
  }
  function drivenRow(w, free) {
    const drive = w.chem?.drive;
    if (!drive) return null;
    const primary = regionRow(w, free, drive);
    if (!primary) return null;
    if (drive.target) primary.target = drive.target;
    if (drive.partner) {
      primary.partner = regionRow(w, free, drive.partner);
      if (!primary.partner) return null;
    }
    return primary;
  }
  // A matched zero-field copy starts at the most recent edit, never from
  // the A arm (which may have different masses or bond parameters).
  const controlsBySeed = new WeakMap();
  function driveTrace(tape) {
    const w = tape.now;
    if (!w.chem?.drive) return null;
    const seed = tape.page.edits.findLast((e) => e.state.frame <= w.frame)?.state;
    if (!seed?.chem?.drive) return null;
    // Keep bounded windows. A rewind rebuilds the comparison from its
    // boundary instead of revealing samples lying in the future.
    const first = seed.frame + 2400 * Math.max(0, Math.floor((w.frame - seed.frame - 1) / 2400));
    const cached = controlsBySeed.get(tape);
    let track = cached;
    if (!track || track.first !== first || track.seed !== seed || track.free.frame > w.frame) {
      let start = seed;
      if (first > seed.frame) {
        const index = Math.floor(first / 600) * 600;
        start = tape.states[first] ?? tape.states[index] ?? seed;
        while (start.frame < first) start = tape.replayFrame(start.frame + 1, start);
      }
      const free = structuredClone(start);
      chemistry.Motion.configure(free, null);
      track = { seed, first, free, actual: start, rows: [drivenRow(start, free)] };
      controlsBySeed.set(tape, track);
    }
    while (track.free.frame < w.frame && track.rows.at(-1)) {
      const n = track.free.frame + 1;
      if (tape.page.moves?.[n]) return null;
      const actual = tape.states[n] ?? tape.replayFrame(n, track.actual);
      track.actual = actual;
      D.step(track.free);
      track.rows.push(drivenRow(actual, track.free));
    }
    if (!track.rows.at(-1)) return null;
    return { first, last: track.rows.at(-1), rows: track.rows };
  }
  function motionCSV(tape) {
    const trace = driveTrace(tape);
    if (!trace) throw Error('请先施加电场并完成有效测量');
    const names = (label, unit) => axes.map((k) => label + '_' + k + '_' + unit);
    const live = !!trace.last.electronic;
    const records = [
      [
        'control_start',
        'control_end',
        'atom_count',
        'frame',
        'time_fs',
        'tensor_source',
        'dipole_method',
        'atom_id',
        'element',
        'pinned',
        'effective_charge_e',
        ...names('field', 'V_A'),
        ...names('force', 'eV_A'),
        ...names('position', 'A'),
        ...names('control', 'A'),
        ...names('velocity', 'A_fs'),
        ...names('control_velocity', 'A_fs'),
        'distance_A',
        'rms_A',
        'permanent_energy_eV',
        'induced_energy_eV',
        'field_energy_eV',
        'power_eV_fs',
        ...names('torque', 'eV'),
        ...names('permanent', 'D'),
        ...names('induced', 'D'),
        'net_force_eV_A',
        'torque_residual_eV',
        ...(live
          ? [
              'response_model',
              'surface',
              ...(trace.last.electronic?.surface.curve ? ['response_curve'] : []),
              'in_domain',
              'multiplicity',
              'hopping',
              'bond_scale',
              'valence_e',
              'population_e',
              'valence_charge_e',
              'local_x_D',
              'local_y_D',
              'local_z_D',
              'alpha_mean_A3',
              ...axes.flatMap((i) => axes.map((j) => 'alpha_' + i + j + '_A3')),
              'band_energy_eV',
              'gap_eV',
              'orbital_eV',
              'alpha_occupation',
              'beta_occupation',
              'bond_indices',
            ]
          : []),
        ...(trace.last.wave
          ? [
              'waveform',
              'wave_origin',
              'duration_fs',
              ...names('peak', 'V_A'),
              ...names('field_rate', 'V_A_fs'),
              'wave_power_eV_fs',
            ]
          : []),
        ...(trace.last.target ? ['specimen', 'drive_target'] : []),
      ],
    ];
    const record = (r, arm) => {
      const e = r.electronic;
      for (const [i, a] of r.members.entries())
        records.push([
          trace.first,
          trace.last.frame,
          r.members.length,
          r.frame,
          (r.frame - trace.first) * D.DT,
          live ? 'instantaneous' : (r.source ?? 'equilibrium'),
          r.method,
          a.id,
          a.k,
          +a.pinned,
          a.charge,
          ...r.field,
          ...a.force,
          ...a.position,
          ...a.free,
          ...a.velocity,
          ...a.freeVelocity,
          a.distance,
          r.rms,
          r.permanentEnergy,
          r.inducedEnergy,
          r.energy,
          r.power,
          ...r.torque,
          ...r.permanent,
          ...r.induced,
          norm(r.net),
          r.torqueGap,
          ...(live
            ? [
                e.model,
                e.surface.type,
                ...(e.surface.curve ? [e.surface.curve] : []),
                +e.surface.within,
                e.spin,
                e.hopping,
                e.bondScale,
                e.electrons,
                e.populations[i].population,
                e.populations[i].charge,
                ...e.local,
                e.tensorMean,
                ...e.tensor.flat(),
                e.bandEnergy,
                e.gap ?? '',
                ...['energy', 'alpha', 'beta'].map((k) => e.levels.map((l) => l[k]).join('|')),
                e.bonds.map((b) => b.id + '=' + b.index).join('|'),
              ]
            : []),
          ...(r.wave
            ? [
                r.wave.kind,
                r.wave.origin,
                r.wave.duration,
                ...r.wave.peak,
                ...r.wave.rate,
                r.wave.power,
              ]
            : []),
          ...(trace.last.target ? [arm, trace.last.target] : []),
        ]);
    };
    for (const r of trace.rows) {
      if (r.partner) record(r.partner, 'A');
      record(r, r.target === 'A' ? 'A' : 'B');
    }
    return records.map((row) => row.join(',')).join('\n') + '\n';
  }
  function recordField(rows, w, setup, electric, sample) {
    const pose = oriented(w, setup, electric, sample),
      field = electric.request.field;
    const reading = fieldReading(pose, field);
    if (!reading) return false;
    const { formula } = setup.arms[1].model;
    const current = pose.frame == null ? electric.electronic : sample;
    const record = {
      frame: w.frame,
      formula,
      spin: setup.electronic.rank.selected,
      source: pose.liveStep ?? pose.frame,
      specimen: setup.study.sample.frame,
      rmsd: pose.rmsd,
      method: pose.electronic?.surface.type ?? current.alpha.response.selected,
      ...reading,
      field: field.slice(),
      axis: pose.axis,
      line: pose.line,
      tensor: pose.tensor,
      permanent: pose.permanent,
      total: plus(pose.permanent, pose.induced),
      induced: pose.induced,
      axial:
        pose.electronic && !pose.line
          ? axialAt(pose.tensor, pose.axis)
          : (current.field.axial?.predicted.slice() ?? [null, null]),
    };
    while (rows.length && rows.at(-1).frame > w.frame) rows.pop();
    rows.push(record);
    if (rows.length > 64) rows.splice(0, rows.length - 64);
    return true;
  }
  function axialAt(tensor, n) {
    const along = dot(
      n,
      tensor.map((row) => dot(row, n)),
    );
    return [along, (sum(tensor, (row, j) => row[j]) - along) / 2];
  }
  function fieldCSV(rows) {
    const header =
      'frame,formula,multiplicity,tensor_source,rmsd_A,alpha_method,field_V_A,field_x_V_A,field_y_V_A,field_z_V_A,axis_x,axis_y,axis_z,angle_deg,induced_D,induced_x_D,induced_y_D,induced_z_D,projection_D,deflection_deg,alpha_along_field_A3,alpha_parallel_A3,alpha_transverse_A3,axis_type,atom_from,atom_to,azimuth_deg,azimuth_zero,axis_sign,alpha_xx_A3,alpha_xy_A3,alpha_xz_A3,alpha_yx_A3,alpha_yy_A3,alpha_yz_A3,alpha_zx_A3,alpha_zy_A3,alpha_zz_A3,permanent_x_D,permanent_y_D,permanent_z_D,total_x_D,total_y_D,total_z_D,specimen_frame';
    return (
      [
        header,
        ...rows.map((r) =>
          [
            r.frame,
            r.formula,
            r.spin,
            r.source ?? 'equilibrium',
            r.rmsd,
            r.method,
            r.strength,
            ...r.field,
            ...r.axis,
            r.angle,
            r.magnitude,
            ...r.induced,
            r.projection,
            r.deflection,
            r.alpha,
            ...r.axial,
            r.line ? 'atom_pair' : 'linear',
            r.line?.from,
            r.line?.to,
            r.azimuth,
            r.zero,
            r.direction,
            ...r.tensor.flat(),
            ...r.permanent,
            ...r.total,
            r.specimen,
          ]
            .map((x) => (typeof x === 'number' ? +x.toPrecision(12) : (x ?? '')))
            .join(','),
        ),
      ].join('\n') + '\n'
    );
  }
  // This is a new electronic calculation for a measured geometry. The
  // snapshot is separate from the prepared trial, learning and scoring.
  function* compositeTask(sample) {
    const base = sample.polar?.second?.axial?.mp2;
    if (!base) throw Error('需要收敛的扩展基组轴向响应');
    const check = yield* task({
      job: 'postMP2',
      kinds: sample.kinds,
      points: sample.positions.flat(),
      multiplicity: sample.spin,
    });
    const axes = base.map((x, i) => x + check.delta[i]);
    if (!axes.every((x) => Number.isFinite(x) && x > 0)) throw Error('复合轴向响应非正定');
    return { ...check, axes, mean: (axes[0] + 2 * axes[1]) / 3 };
  }
  function* snapshotTask(w, setup, context, reading) {
    const positions = current(w, setup);
    if (!positions) throw Error('B 的连接或组成已改变，请重新取样');
    const { kinds, ids, formula } = setup.arms[1].model;
    const frame = w.frame,
      probe = structuredClone(reading.request);
    const { rank, scan } = setup.electronic;
    const angle = scan ? liveAngle(w, setup.arms[1].model, scan) : null;
    const result = yield* atRest(
      { rank, scan: null },
      { kinds, minimum: { x: positions.flat() } },
      true,
      probe.refine ?? probe.singlet === 'cluster',
    );
    const { electronic: e } = predict(
      context,
      result,
      { request: probe, gas: reading.gas },
      false,
      positions,
    );
    return {
      version: 'world-lab/electronic-frame-1',
      sourceFrame: setup.study.sample.frame,
      frame,
      formula,
      ids: ids.slice(),
      kinds: kinds.slice(),
      positions,
      angle,
      probe,
      spin: rank.selected,
      state: e.state,
      dipole: e.dipole,
      polar: e.polar,
      alpha: e.alpha,
      mu: e.mu,
      field: e.field,
      notes: e.notes,
      units: {
        positions: 'angstrom',
        angle: 'degree',
        electricField: 'V/angstrom',
        dipole: 'D',
        polarizability: 'angstrom^3',
        energy: 'hartree',
      },
    };
  }
  // Each observation corresponds to a real electronic solve, never an
  // interpolated display frame. Keep only the newest branch after a rewind.
  function appendReading(rows, s) {
    const point = {
      frame: s.frame,
      specimen: s.sourceFrame,
      formula: s.formula,
      spin: s.spin,
      symmetry: s.state.symmetry?.label ?? null,
      angle: s.angle,
      s2: s.state.s2,
      magnitude: s.field.magnitude,
      mu: s.field.permanent.slice(),
      alpha: s.alpha.predicted,
      rawMu:
        momentBranch(s.dipole, s.field.method === 'cluster' ? 'cluster' : s.probe.singlet)
          ?.magnitude ??
        s.dipole.diffuseMagnitude ??
        s.dipole.magnitude,
      method: s.field.live?.surface.curve ?? s.field.method,
      pairMu: s.dipole.pair?.magnitude ?? null,
      pairS2: s.dipole.pair?.s2 ?? null,
      spread: s.dipole.weak?.spread ?? null,
      momentS2: s.field.momentS2,
      brokenS2: s.dipole.weak?.s2 ?? null,
      tensorMean: s.field.tensor ? sum(s.field.tensor, (r, i) => r[i]) / 3 : null,
      alphaMethod: s.alpha.response.selected,
      rawAlpha: s.polar?.stable ? s.polar.mean : null,
      field: s.probe.field.slice(),
      induced: s.field.induced?.slice() ?? null,
      total: s.field.total?.slice() ?? null,
      learnedMu: s.mu.use,
      learnedAlpha: s.alpha.use,
    };
    return [
      ...rows
        .filter((r) => r.frame < s.frame && r.formula === s.formula && r.spin === s.spin)
        .slice(-63),
      point,
    ];
  }
  function traceCSV(rows) {
    const head =
      'frame,formula,multiplicity,spatial,angle_deg,S2,mu_D,mu_x_D,mu_y_D,mu_z_D,alpha_A3,raw_mu_D,raw_alpha_A3,field_x_V_A,field_y_V_A,field_z_V_A,mu_corrected,alpha_corrected,broken_S2,alpha_method,dipole_method,pair_mu_D,pair_S2,basis_spread_D,induced_x_D,induced_y_D,induced_z_D,total_x_D,total_y_D,total_z_D,specimen_frame,active_moment_S2,tensor_mean_A3';
    return (
      [
        head,
        ...rows.map((r) =>
          [
            r.frame,
            r.formula,
            r.spin,
            r.symmetry,
            r.angle,
            r.s2,
            r.magnitude,
            ...r.mu,
            r.alpha,
            r.rawMu,
            r.rawAlpha,
            ...r.field,
            r.learnedMu,
            r.learnedAlpha,
            r.brokenS2,
            r.alphaMethod,
            r.method,
            r.pairMu,
            r.pairS2,
            r.spread,
            ...(r.induced ?? [null, null, null]),
            ...(r.total ?? [null, null, null]),
            r.specimen,
            r.momentS2,
            r.tensorMean,
          ]
            .map((x) => (typeof x === 'number' ? +x.toPrecision(12) : (x ?? '')))
            .join(','),
        ),
      ].join('\n') + '\n'
    );
  }
  return {
    appendReading,
    subsets,
    traceCSV,
    surface,
    atRest,
    predict,
    allowed,
    describe,
    csv,
    liveAngle,
    perturb,
    current,
    oriented,
    snapshotTask,
    compositeTask,
    alignProbe,
    angleProbe,
    fieldReading,
    drive,
    driveTrace,
    drivenRow,
    motionCSV,
    recordField,
    fieldCSV,
    arrow,
    rotate,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveElectronic;
