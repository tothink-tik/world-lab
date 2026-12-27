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
  function* surface(sample, model, spin, depth = model.settings.depth) {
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
    const springs =
      shape &&
      shape.arms.length === 2 &&
      nuclei.kinds[shape.arms[0]] !== nuclei.kinds[shape.arms[1]]
        ? sample.atoms.map((atom, i) => {
            if (i === shape.center) return 0;
            const channel = chemistry.channels[chemistry.kind(atom, sample.atoms[shape.center])];
            return 2 * channel.alpha ** 2 * channel.depth * depth;
          })
        : null;
    const scan = yield* task({
      ...nuclei,
      job: 'bend',
      multiplicity: rank.selected,
      bonds,
      springs,
    });
    return { rank, scan };
  }
  function* atRest({ rank, scan }, model, monitor = false) {
    const { state, dipole, polar, issue } = yield* task({
      job: 'properties',
      compare: rank.selected === 1 && rank.winner === 3,
      monitor,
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
  function responseRow(raw, feature, curvature, spin) {
    const induced = (raw * 0.001 * S.debye) / G.bohr ** 3;
    const supported = Number.isFinite(curvature) && curvature > 0;
    const fraction = supported ? induced ** 2 / (induced ** 2 + feature ** 2) : 0;
    // Open-shell MP2 curvature can be particularly fragile. Never use it
    // to offset an open-shell response, even when the molecule is nonpolar.
    const offset = spin === 1 && supported ? 0.5 * fraction * (curvature - raw) : 0;
    return { raw, feature, curvature, spin, fraction, offset };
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
  function damp(r, current, weight, consensus) {
    const middle = (a, b, c) => Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
    const center = consensus ? middle(r.prior, r.combined, r.curvature) : current;
    const edge = middle(r.raw, r.curvature, center);
    const predicted = current + weight * ((center + edge) / 2 - current);
    return { center, edge, predicted };
  }
  function checkResponse(rows, query, forecast, before, risks) {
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
      adjustment: 0,
    };
    // Each inner row has its OWN two predictions and support, with the
    // corresponding donor removed. Do not use the outer test molecule here.
    const valid = (r) => r.prior > 0 && r.combined > 0 && Number.isFinite(r.prior + r.combined);
    if (
      !use ||
      !(priorError < rawError && combinedError < rawError) ||
      !valid(forecast) ||
      !rows.every(valid)
    ) {
      report.reason = 'evidence';
      return report;
    }
    let error = 0;
    for (const [i, r] of rows.entries()) {
      const others = rows.filter((_, j) => j !== i);
      const w = support(others, r).weight;
      if (w > 0) report.folds++;
      const value = w > 0 ? damp(r, r.inner, w, true).predicted : r.inner;
      error += Math.abs(value - r.target);
    }
    if (report.folds) report.mae = error / rows.length;
    if (reason) return report;
    if (report.mae != null && report.mae > trainedError + 1e-12) {
      report.reason = 'validation';
      return report;
    }
    // Without an eligible inner example only shrink excess beyond the
    // electronic interval. Do not replace the chosen fit with the median.
    const useMedian = report.folds > 0;
    const { center, edge, predicted } = damp({ ...query, ...forecast }, before, weight, useMedian);
    report.center = center;
    report.edge = edge;
    if (!(predicted > 0) || !Number.isFinite(predicted)) {
      report.reason = 'unavailable';
    } else if (Math.abs(predicted - before) < 1e-12) {
      report.reason = 'unchanged';
    } else {
      report.adjustment = predicted - before;
      report.mode = useMedian ? 'consensus' : 'limited';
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
    const use =
      Number.isFinite(baseCandidate) &&
      baseCandidate > 0 &&
      usable.length >= 3 &&
      trainedError < rawError;
    const baseMethod = use ? (alternate ? 'combined' : 'ridge') : 'raw';
    const beforeGuard = use ? baseCandidate : (query?.raw ?? null);
    const guard =
      method === alphaFit
        ? checkResponse(checks, query, forecast, beforeGuard, {
            priorError,
            combinedError,
            rawError,
            trainedError,
            use,
          })
        : null;
    const candidate = guard?.adjustment ? baseCandidate + guard.adjustment : baseCandidate;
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
              selected: guard.mode !== 'none' ? guard.mode : baseMethod,
              baseline:
                forecast.prior > 0 && usable.length >= 3 && priorError < rawError
                  ? forecast.prior
                  : (query?.raw ?? null),
            },
          }
        : {}),
      predicted: use ? candidate : (query?.raw ?? null),
    };
  }
  function regress(rows, query, method) {
    const result = estimate(rows, query, method);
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
    }
    return result;
  }
  function transfer(context, props, data, moments = []) {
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
    return {
      alpha: regress(
        alpha,
        polar?.stable
          ? responseRow(
              polar.mean,
              polar.descriptor,
              polar.curvature?.stable ? polar.curvature.mean : null,
              props.state.multiplicity,
            )
          : null,
        alphaFit,
      ),
      mu: regress(
        dipole.weak ? [] : mu,
        dipole.weak
          ? { raw: dipole.weak.magnitude, feature: 0 }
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
        value: 0.6651 * S.debye,
        label: 'Traore 等 · CCSD(T)/CBS 对照',
        url: 'https://www.lct.jussieu.fr/pagesperso/toulouse/publications/TraTouGin-JCP-22-sup.pdf#page=10',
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
    return {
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
  function predict(context, props, reading, show) {
    const { rank, scan, state, dipole, polar, issue } = props;
    const { request, gas } = reading;
    const { alpha, mu } = transfer(context, props, request.data, request.moments);
    const vector = dipole.weak?.vector ?? dipole.diffuse ?? dipole.vector;
    const permanent =
      mu.use && norm(vector) > 0 ? mul(vector, mu.predicted / norm(vector)) : vector.slice();
    const tensor =
      alpha.predicted > 0 ? polar.matrix.map((r) => mul(r, alpha.predicted / polar.mean)) : null;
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
    if (scan?.fallback) notes.push('联合弛豫未采用 · ' + scan.fallback + '，保留固定键长结果。');
    if (dipole.weak)
      notes.push(
        '发现能量更低的破缺对称解。偶极使用低自旋 UMP2，行列式混有其他自旋成分。角势、布居和极化率仍用原选定态。',
      );
    if (dipole.weakIssue) notes.push('低自旋核对 · ' + dipole.weakIssue);
    if (issue) notes.push('弥散基计算未完成 · ' + issue);
    if (!polar?.stable) notes.push('极化张量未通过正定性、互易性或双步长检查，暂停介电推演。');
    if (polar?.stable && !polar.curvature?.stable)
      notes.push('MP2 能量曲率未通过检验，只报告 HF 三轴响应。');
    else if (polar?.stable && Math.abs(polar.curvature.mean - polar.mean) > 0.1 * polar.mean)
      notes.push('HF 响应和 MP2 能量曲率所得均值相差超过 10%，极化率对方法敏感。');
    if (dipole.disagreement > 0.1)
      notes.push('两套基组给出的永久偶极矢量相差超过 0.1 D，请核查基组和键长。');
    if (alpha.predicted !== null && !alpha.use)
      notes.push('其他物质的内层复验未支持极化率校正，保留三轴原值。');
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
      field: { permanent, magnitude: norm(permanent), tensor, induced, total },
    };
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
        (alpha.predicted == null ? '不可用' : alpha.use ? '采用残差校正' : '保留原值') +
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
              (q.dipole.weak.cluster
                ? '限制性 CCSD(T) 独立计算为 ' + q.dipole.weak.cluster.magnitude.toFixed(5) + ' D。'
                : ''),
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
                limited: '因内层缺少可比样本，只减弱超出 HF 和 MP2 区间的偏移',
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
      joint.springs.forEach((v, i) =>
        rows.push(['spring_' + (i + 1), f, 'eV/A^2', null, v, null, null, 'radial_prior']),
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
          'broken_UMP2',
        ],
        ['spin_mixed_S2', f, '1', q.state.s2, branch.s2, null, null, 'broken_UHF'],
        ['lowering', f, 'eV', null, branch.lowering, null, null, 'broken_UHF'],
        ['drift_S2', f, '1', null, branch.drift, null, null, 'broken_UHF'],
        ['step_sensitivity', f, 'D', null, branch.delta, null, null, 'broken_UMP2'],
      );
      if (branch.cluster) {
        const alt = q.reference?.aux.find((r) => r.property === 'mu');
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
    const v = q.alpha.response;
    if (v) {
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
        ['alpha_guard_center', f, 'A^3', g.center, g.edge, null, null, g.mode],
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
  // Rigidly orient the equilibrium response in the laboratory frame.
  // Horn's least-squares proper rotation removes translation and retains
  // the molecular handedness. A linear rotor has a degenerate azimuth;
  // its transverse tensor components were averaged in the body frame.
  function rotate(ref, points) {
    const centre = (x) => axes.map((_, j) => sum(x, (v) => v[j]) / x.length);
    const a = centre(ref),
      b = centre(points);
    const R = ref.map((v) => plus(v, mul(a, -1))),
      P = points.map((v) => plus(v, mul(b, -1)));
    const M = axes.map((_, i) => axes.map((_, j) => sum(R, (r, k) => r[i] * P[k][j])));
    const tr = M[0][0] + M[1][1] + M[2][2];
    const d = [M[1][2] - M[2][1], M[2][0] - M[0][2], M[0][1] - M[1][0]];
    const horn = [
      [tr, ...d],
      ...M.map((r, i) => [d[i], ...r.map((v, j) => v + M[j][i] - (i === j ? tr : 0))]),
    ];
    const [c, ...u] = D.chemistry.TB.diagonalize(horn, 1e-12).at(-1).coeff;
    const apply = (v, sign = 1) =>
      plus(mul(v, c * c - dot(u, u)), plus(mul(u, 2 * dot(u, v)), mul(cross(u, v), sign * 2 * c)));
    const rmsd = Math.sqrt(sum(R, (r, i) => norm(plus(P[i], mul(apply(r), -1))) ** 2) / R.length);
    return { apply, rmsd, centre: b };
  }
  function current(w, setup) {
    const model = setup.arms[1].model;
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
  function oriented(w, setup, electric, snapshot = null) {
    const positions = current(w, setup);
    if (!positions) return null;
    const model = setup.arms[1].model;
    // Never project a future sample backwards through the time line. A
    // field change is allowed (linear response), a different fit is not.
    const sameFit = (a, b) =>
      ['data', 'moments'].every((k) => JSON.stringify(a[k] ?? []) === JSON.stringify(b[k] ?? []));
    const valid =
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
    const field = apply(electric.request.field, -1);
    const induced = tensor
      ? apply(tensor.map((v) => (dot(v, field) * S.debye) / (G.hartree * G.bohr ** 2)))
      : null;
    return {
      centre,
      rmsd,
      frame: valid ? snapshot.frame : null,
      permanent: apply(permanent),
      induced,
    };
  }
  // This is a new electronic calculation for a measured geometry. The
  // snapshot is separate from the prepared trial, learning and scoring.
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
    );
    const { electronic: e } = predict(context, result, { request: probe, gas: reading.gas }, false);
    return {
      version: 'world-lab/electronic-frame-1',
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
      formula: s.formula,
      spin: s.spin,
      symmetry: s.state.symmetry?.label ?? null,
      angle: s.angle,
      s2: s.state.s2,
      magnitude: s.field.magnitude,
      mu: s.field.permanent.slice(),
      alpha: s.alpha.predicted,
      rawMu: s.dipole.weak?.magnitude ?? s.dipole.diffuseMagnitude ?? s.dipole.magnitude,
      momentS2: s.dipole.weak?.s2 ?? null,
      alphaMethod: s.alpha.response.selected,
      rawAlpha: s.polar?.stable ? s.polar.mean : null,
      field: s.probe.field.slice(),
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
      'frame,formula,multiplicity,spatial,angle_deg,S2,mu_D,mu_x_D,mu_y_D,mu_z_D,alpha_A3,raw_mu_D,raw_alpha_A3,field_x_V_A,field_y_V_A,field_z_V_A,mu_corrected,alpha_corrected,broken_S2,alpha_method';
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
            r.momentS2,
            r.alphaMethod,
          ]
            .map((x) => (typeof x === 'number' ? +x.toFixed(8) : (x ?? '')))
            .join(','),
        ),
      ].join('\n') + '\n'
    );
  }
  return {
    appendReading,
    traceCSV,
    surface,
    atRest,
    predict,
    allowed,
    describe,
    csv,
    liveAngle,
    perturb,
    oriented,
    snapshotTask,
    rotate,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveElectronic;
