'use strict';
// Browser comparison. Every fold starts from a live scene. No examples,
// scores, experimental target or precomputed trajectory enter the task.
const LiveElectronicAudit = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const L = node ? require('./live-chemistry-lab.js') : LiveChemistryLab;
  const I = node ? require('./live-isotope.js') : LiveIsotope;
  const C = node ? require('./live-calibration.js') : LiveCalibration;
  const X = node ? require('./live-field-transfer.js') : LiveFieldTransfer;
  const T = node ? require('./live-transfer.js') : LiveTransfer;
  const E = node ? require('./live-electric.js') : LiveElectric;
  const Electronic = node ? require('./live-electronic.js') : LiveElectronic;
  const G = node ? require('./live-gaussian.js') : LiveGaussian;
  // Only these independent variables are passed to the solver. Table I
  // labels are scoped to post-hoc scoring below.
  const separations = Object.freeze([1.75, 2.07, 2.6]);
  const scenes = {
    H2O: ['water'],
    CH4: ['methane'],
    NH3: ['ammonia'],
    CO2: ['carbon'],
    O2: ['oxygen'],
    N2: ['nitrogen'],
    CH2O: ['formaldehyde'],
    HO: ['exchange', 20, 2],
    NH: ['exchange', 280, 2],
    H2: ['dihydrogen', 150, 5],
    NH2: ['amino'],
    CHO: ['formyl'],
    CO: ['monoxide'],
    CH: ['methylidyne'],
    CH2: ['methylene'],
    CH3: ['methyl'],
    NO: ['nitric'],
    NO2: ['nitro'],
  };
  // The four checks mix angles, dipoles and volumes. They must never be averaged.
  const focus = {
    CHO: { property: 'angle', unit: '°', before: 'fixed_MP2', after: 'joint_SCS_MP2' },
    CH2: {
      property: 'dipole',
      unit: 'D',
      theory: true,
      spin: 1,
      before: 'RMP2',
      after: 'broken_UMP2',
    },
    CO2: { property: 'alpha', unit: 'Å³', before: 'HF_ridge' },
    N2: { property: 'alpha', unit: 'Å³', before: 'HF_ridge' },
  };
  const groups = {
    focus: {
      title: '本轮四项 · 偏差复核',
      property: 'mixed',
      unit: '',
      items: ['N2', 'CO2', 'CH2', 'CHO'],
    },
    double: {
      title: 'CO₂ 和 N₂ · 同时留出',
      property: 'alpha',
      unit: 'Å³',
      items: ['N2', 'CO2'],
      exclude: ['N2', 'CO2'],
    },
    methaneOut: {
      title: '再移除 CH₄ · 两种目标',
      property: 'alpha',
      unit: 'Å³',
      items: ['N2', 'CO2'],
      exclude: ['N2', 'CO2', 'CH4'],
      guardTest: true,
    },
    sweep: {
      title: '训练集敏感性 · 移除供体',
      property: 'alpha',
      unit: 'Å³',
      items: ['N2', 'CO2'],
      exclude: ['N2', 'CO2'],
      guardTest: true,
      sweep: true,
    },
    sparse: {
      title: '仅保留极性供体 · 2 种目标',
      property: 'alpha',
      unit: 'Å³',
      items: ['N2', 'CO2'],
      exclude: ['N2', 'CO2', 'CH4', 'O2', 'H2'],
    },
    distance: {
      title: 'N₂ · 改变核间距',
      property: 'fixedAlpha',
      unit: 'Å³',
      items: ['N2'],
      exclude: ['N2'],
    },
    angle: {
      title: '键角 · 4 种',
      property: 'angle',
      unit: '°',
      items: ['CH2', 'CH3', 'NH2', 'CHO'],
    },
    spin: {
      title: '自旋态 · 18 种',
      property: 'spin',
      unit: '',
      items: [
        'CH',
        'CH2',
        'CH3',
        'NH2',
        'CHO',
        'HO',
        'NH',
        'O2',
        'NO',
        'NO2',
        'H2',
        'H2O',
        'CO',
        'NH3',
        'CH4',
        'CO2',
        'N2',
        'CH2O',
      ],
    },
    dipole: {
      title: '永久偶极 · 6 种',
      property: 'dipole',
      unit: 'D',
      items: ['H2O', 'NH3', 'CH2O', 'HO', 'CH', 'CO'],
    },
    alpha: {
      title: '极化率 · 8 种',
      property: 'alpha',
      unit: 'Å³',
      items: ['H2O', 'CH4', 'NH3', 'CO2', 'O2', 'N2', 'CH2O', 'H2'],
    },
    stability: {
      title: '固定几何 · 训练库删样',
      property: 'alpha',
      unit: 'Å³',
      raw: true,
      items: ['N2', 'CO2', 'H2', 'O2', 'H2O', 'CH4', 'NH3', 'CH2O'],
    },
    openMu: {
      title: '理论偶极 · 6 种',
      theory: true,
      property: 'dipole',
      unit: 'D',
      items: ['CH2', 'CH', 'NH2', 'CHO', 'HO', 'NH'],
    },
    openAlpha: {
      title: '理论极化率 · 7 种',
      theory: true,
      property: 'alpha',
      unit: 'Å³',
      items: ['CH2', 'CH3', 'NH2', 'CHO', 'HO', 'NH', 'O2'],
    },
    oxides: {
      title: '氮氧极化率 · 2 种',
      raw: true,
      property: 'alpha',
      unit: 'Å³',
      items: ['NO', 'NO2'],
    },
  };
  function settings(study) {
    const { kind, vary, pool, omit, data } = study.calibration;
    const { data: alpha, moments = [] } = study.probe;
    return structuredClone({
      kind,
      vary,
      pool,
      omit,
      data,
      alpha,
      moments,
      ...(study.probe.refine ? { refine: true } : {}),
      ...(study.probe.adaptive ? { adaptive: true } : {}),
    });
  }
  // Enumerate only eligible donors from this session. Extra omissions are
  // applied identically to spectra, force training, dipoles and volumes.
  function plan(key, profile) {
    const group = Object.hasOwn(groups, key) && groups[key];
    if (!group) throw Error('不支持的复验组');
    if (key === 'distance')
      return separations.map((bohr, i) => ({ formula: 'N2', caseId: i + 1, bohr }));
    if (!group.sweep) return group.items.map((formula) => ({ formula }));
    const available = X.names(profile.pool ?? 'extended').filter(
      (f) =>
        !group.exclude.includes(f) &&
        !(profile.omit ?? []).includes(f) &&
        ((profile.data ?? []).some((row) => row.formula === f) ||
          T.bands(f, profile.kind ?? 'fundamental')),
    );
    const donors = available.filter(
      (f) => (profile.alpha ?? []).some((row) => row.formula === f) || E.donor(f).alpha !== null,
    );
    const cases = [[]];
    for (const f of donors) cases.push([f]);
    for (const [i, f] of donors.entries()) for (const g of donors.slice(0, i)) cases.push([g, f]);
    return cases
      .filter((extra) => extra.length < available.length)
      .flatMap((extra, i) =>
        group.items.map((formula) => ({ formula, extra: [...extra], caseId: i + 1 })),
      );
  }
  function* trial(key, formula, profile, { extra = [], caseId = null } = {}) {
    const group = Object.hasOwn(groups, key) && groups[key];
    if (!group || !group.items.includes(formula)) throw Error('不支持的复验样本');
    const [scene, n = 150, id = 1] = scenes[formula],
      w = L.scene(scene);
    for (let i = 0; i < n; i++) {
      D.step(w);
      if (i % 15 === 14) yield { stage: 'prepare', step: i + 1 };
    }
    const sample = L.specimen(w, id);
    if (L.read(sample).group.formula !== formula) throw Error('初态没有形成指定分子');
    const options = { mode: 0, target: sample.atoms.map((a) => D.chemistry.Nu.light(a.k)) };
    const { pool = 'extended', kind = 'fundamental', vary = 'joint' } = profile;
    const withheld = [
      ...new Set([...(group.exclude ?? [formula]), ...(profile.omit ?? []), ...extra]),
    ];
    const drop = withheld.filter((f) => X.names(pool).includes(f));
    const held = (rows) => (rows ?? []).filter((d) => !withheld.includes(d.formula));
    const cfg = {
      source: 'transfer',
      kind,
      vary,
      pool,
      omit: drop.filter((f) => f !== formula),
      data: held(profile.data),
    };
    const probe = { data: held(profile.alpha) };
    const moments = held(profile.moments);
    let baseline = null;
    if (!group.raw && !group.exclude && ['alpha', 'dipole'].includes(group.property)) {
      const legacy = yield* I.prepareTask(sample, options, cfg);
      const before = I.probe(legacy, probe, false);
      baseline =
        group.property === 'dipole'
          ? before.field.dipole
          : (before.learning.trained?.predicted ?? null);
    }
    const test = key === 'focus' ? focus[formula] : null;
    // The two scalar stress tests intentionally omit the much more costly
    // second *directional* basis. It cannot affect the gas regression.
    const extended = !!profile.refine && !['stability', 'sweep', 'distance'].includes(key);
    const setup = yield* I.prepareTask(
      sample,
      options,
      { ...cfg, spin: test?.spin ?? 0 },
      'bondOrder',
      extended,
    );
    const e = I.setProbe(setup, {
      ...probe,
      moments,
      ...(profile.refine ? { refine: true } : {}),
    }).electronic;
    if (
      e.reference ||
      [e.mu, e.alpha].some((fit) => fit.rows.some((r) => withheld.includes(r.formula)))
    )
      throw Error('无法隔离目标分子');
    if (key === 'distance') {
      const R = separations[caseId - 1];
      if (!R || !Number.isInteger(caseId)) throw Error('核间距序号无效');
      const world = structuredClone(setup.w);
      const points = Electronic.current(world, setup);
      const axis = points[1].map((v, i) => v - points[0][i]);
      const scale = (R * G.bohr) / Math.hypot(...axis);
      for (const [i, id] of setup.arms[1].model.ids.entries()) {
        const a = D.byId(world, id);
        for (const [j, k] of ['x', 'y', 'z'].entries())
          a[k] = (points[0][j] + points[1][j]) / 2 + (i - 0.5) * scale * axis[j];
      }
      // Solve at the constrained positions, without a force step, geometry
      // relaxation, or time/temperature averaging.
      const sample = yield* I.snapshotTask(world, setup);
      if (
        sample.spin !== 1 ||
        !sample.polar?.stable ||
        !Number.isFinite(sample.field.tensorMean) ||
        sample.alpha.rows.some((row) => withheld.includes(row.formula))
      )
        throw Error('当前核间距未得到有效的单重态响应');
      const composite = profile.refine ? yield* Electronic.compositeTask(sample) : null;
      // Keep the entire-species blind calculation untouched. Only the
      // separate distance experiment consults the fitted N2 surface.
      const r = Math.hypot(...sample.positions[0].map((x, i) => x - sample.positions[1][i]));
      return {
        key,
        formula,
        caseId,
        sample,
        withheld,
        composite,
        ...(profile.adaptive ? { geometry: D.chemistry.Motion.Response.nitrogen(r) } : {}),
      };
    }
    if (group.property === 'angle') baseline = e.scan?.initial ?? null;
    if (group.property === 'spin') baseline = e.rank.hfWinner;
    if (group.raw) baseline = e.polar?.stable ? e.polar.mean : null;
    if (group.exclude)
      baseline = group.guardTest ? e.alpha.response.beforeGuard : e.alpha.response.baseline;
    if (test)
      baseline =
        test.property === 'angle'
          ? (e.scan?.joint?.fixed ?? null)
          : test.property === 'dipole'
            ? e.dipole.diffuseMagnitude
            : e.alpha.response.baseline;
    return { key, formula, baseline, setup, withheld, extra, caseId };
  }
  function scoreDistance({ sample, caseId, withheld, composite: c, geometry }, reveal) {
    // Lang et al., JCP 165 (2026), DOI 10.1063/5.0353670. Table I,
    // fixed-nuclei totals, expanded uncertainty k=2. Values are in a.u.
    const fixed = reveal
      ? [
          [9.8255, 0.008],
          [11.642, 0.012],
          [14.856, 0.04],
        ][caseId - 1]
      : null;
    const reference = fixed ? fixed[0] * G.bohr ** 3 : null;
    const uncertainty = fixed ? fixed[1] * G.bohr ** 3 : null;
    const direct = sample.field.tensorMean;
    const estimate = c?.mean ?? direct;
    const error = (v) => (reference == null || v == null ? null : v - reference);
    const [a, b] = sample.positions;
    const distance = Math.hypot(...a.map((x, i) => x - b[i]));
    return {
      formula: sample.formula,
      spin: sample.spin,
      property: 'fixedAlpha',
      ...(geometry
        ? {
            calibration: 'N2_R_24_other_positions',
            calibrated: geometry.mean,
            calibratedParallel: geometry.parallel,
            calibratedTransverse: geometry.transverse,
            derivative: geometry.derivative,
            calibratedError: error(geometry.mean),
            calibratedWithin: fixed ? Math.abs(error(geometry.mean)) <= uncertainty : null,
          }
        : {}),
      unit: 'Å³',
      caseId,
      design: 'fixed_nuclei',
      bohr: separations[caseId - 1],
      distance,
      estimate,
      reference,
      uncertainty,
      error: error(estimate),
      direct,
      directError: error(direct),
      method: c ? 'augDZ_MP2_plus_frozen_delta_CCSD(T)' : 'transfer_tensor',
      parallel: c?.axes[0] ?? null,
      transverse: c?.axes[1] ?? null,
      deltaParallel: c?.delta[0] ?? null,
      deltaTransverse: c?.delta[1] ?? null,
      fullParallel: c?.full[0] ?? null,
      fullTransverse: c?.full[1] ?? null,
      halfParallel: c?.half[0] ?? null,
      halfTransverse: c?.half[1] ?? null,
      step: c?.step ?? null,
      difference: c?.difference ?? null,
      t1: c?.t1 ?? null,
      residual: c?.residual ?? null,
      within: fixed ? Math.abs(error(estimate)) <= uncertainty : null,
      raw: sample.polar.mean,
      rawError: error(sample.polar.mean),
      scalar: sample.alpha.predicted,
      dualWeight: sample.field.trial?.weight ?? null,
      firstMP2: sample.polar.curvature?.stable ? sample.polar.curvature.mean : null,
      secondMP2: sample.polar.second?.curvature.mean ?? null,
      donors: sample.alpha.rows.map((row) => row.formula),
      excluded: withheld,
      referenceType: 'Lang_fixed_nuclei_k2',
      source: fixed ? 'https://arxiv.org/pdf/2607.21261#page=8' : null,
    };
  }
  function score(fold, reveal = false) {
    const { key, formula, baseline, setup, withheld, extra, caseId } = fold;
    if (key === 'distance') return scoreDistance(fold, reveal);
    const test = key === 'focus' ? focus[formula] : null;
    const { property, theory, unit } = test ?? groups[key];
    const reading = I.probe(setup, undefined, reveal);
    const q = reading.electronic;
    let estimate, reference, source;
    if (property === 'spin') {
      estimate = q.rank.winner;
      reference = q.reference?.ground ?? null;
      source = reference === null ? null : q.reference.url;
    } else if (property === 'angle') {
      const geom = C.geometry(setup.study.sample, setup.arms[1].model, !!q.reference?.matched);
      const angle = geom.rows.find((r) => r.unit === '°');
      estimate = q.scan?.optimum != null ? (angle?.value ?? null) : null;
      reference = angle?.reference ?? null;
      source = reference === null ? null : geom.url;
    } else {
      estimate = property === 'dipole' ? q.field.magnitude : q.alpha.predicted;
      const labels = theory ? q.reference?.theory : reading.reference;
      reference = labels?.[property] ?? null;
      source = reference === null ? null : labels[property + 'Url'];
    }
    const fit = property === 'alpha' ? q.alpha : property === 'dipole' ? q.mu : null;
    const raw =
      property === 'alpha'
        ? q.polar?.stable
          ? q.polar.mean
          : null
        : property === 'dipole'
          ? (q.dipole.diffuseMagnitude ?? q.dipole.magnitude)
          : null;
    const eq = property === 'angle' ? q.reference?.equilibrium : null;
    const response = property === 'alpha' ? q.alpha.response : null;
    const err = (v) => (reference == null || v == null ? null : v - reference);
    const joint = property === 'angle' ? q.scan?.joint : null;
    const bond = (element) => {
      if (!joint) return null;
      const index = q.scan.arms.findIndex((i) => setup.arms[1].model.kinds[i] === element);
      return index >= 0 ? joint.lengths[index] : null;
    };
    const w = property === 'dipole' ? q.dipole.weak : null;
    const pair = property === 'dipole' ? q.dipole.pair : null;
    const axes = property === 'alpha' ? q.field.axial : null;
    const diff = (v) => (v ? v[0] - v[1] : null);
    const other = w
      ? q.reference?.aux.find((r) => r.property === 'mu' && r.label.includes('CBS'))
      : null;
    return {
      formula,
      property,
      unit,
      referenceType: theory ? 'CCSD(T)' : 'NIST',
      spin: q.rank.selected,
      spatial: q.state.symmetry?.label ?? null,
      baseline,
      raw,
      estimate,
      reference,
      error: err(estimate),
      rawError: err(raw),
      priorError: err(baseline),
      equilibriumAngle: eq?.angle ?? null,
      equilibriumError: eq && estimate != null ? estimate - eq.angle : null,
      equilibriumSource: eq?.url ?? null,
      source,
      correction: fit?.use ?? null,
      methodBefore:
        test?.before ??
        (groups[key].guardTest ? response.baseMethod : groups[key].exclude ? 'HF_ridge' : null),
      excluded: withheld,
      caseId,
      removed: extra,
      ridgeBaseline: response?.baseline ?? null,
      ridgeError: err(response?.baseline),
      beforeGuard: response?.beforeGuard ?? null,
      beforeGuardError: err(response?.beforeGuard),
      guardMode: response?.guard.mode ?? null,
      guardReason: response?.guard.reason ?? null,
      guardWeight: response?.guard.weight ?? null,
      guardFolds: response?.guard.folds ?? null,
      guardMAE: response?.guard.mae ?? null,
      methodAfter:
        test?.property === 'angle'
          ? q.scan?.joint
            ? q.scan.joint.surfaces.length === 2
              ? 'dual_joint_SCS_MP2'
              : test.after
            : 'fixed_MP2'
          : test?.property === 'dipole'
            ? q.field.method === 'cluster'
              ? 'RCCSD(T)_two_step'
              : q.field.method === 'pair'
                ? 'pair_CI'
                : q.dipole.weak
                  ? q.field.method === 'dual'
                    ? 'dual_UMP2'
                    : test.after
                  : 'MP2'
            : property === 'alpha'
              ? q.alpha.response.selected
              : null,
      design: groups[key].sweep ? 'rebuild_scene' : 'single',
      v027: response?.v027 ?? null,
      v027Error: err(response?.v027),
      ...(reading.request.refine
        ? {
            v028: response?.v028 ?? pair?.magnitude ?? null,
            v028Error: err(response?.v028 ?? pair?.magnitude),
            logSlope: response?.guard.logSlope ?? null,
            dualWeight: q.field.trial?.weight ?? null,
            priorParallel: q.field.trial?.previousAxes?.[0] ?? null,
            priorTransverse: q.field.trial?.previousAxes?.[1] ?? null,
            clusterDelta: q.dipole.refined?.delta ?? null,
          }
        : {}),
      capped: response?.guard.capped ?? null,
      previous: response?.previous ?? null,
      previousError: err(response?.previous),
      sensitivityLow: response?.sensitivity?.low ?? null,
      sensitivityHigh: response?.sensitivity?.high ?? null,
      sensitiveRemoval: response?.sensitivity?.worst.omit ?? null,
      parallel: axes?.predicted[0] ?? null,
      transverse: axes?.predicted[1] ?? null,
      anisotropy: diff(axes?.predicted),
      priorAnisotropy: diff(axes?.previous),
      anisotropyW4: axes ? diff(q.reference?.axial?.components) : null,
      axisSource: axes ? (q.reference?.axial?.url ?? null) : null,
      CH: bond('h'),
      CO: bond('o'),
      referenceCH: eq?.CH ?? null,
      referenceCO: eq?.CO ?? null,
      singleBasisD: w?.bases[0].magnitude ?? null,
      plusBasisD: w?.bases[1]?.magnitude ?? null,
      spreadD: w?.spread ?? null,
      pairD: pair?.magnitude ?? null,
      pairS2: pair?.s2 ?? null,
      expandedD: w?.expanded?.magnitude ?? null,
      restrictedRefD: other?.value ?? null,
      restrictedSource: other?.url ?? null,
      momentS2: property === 'dipole' ? q.field.momentS2 : null,
      clusterD: property === 'dipole' ? (q.dipole.weak?.cluster?.magnitude ?? null) : null,
      methodWarning:
        test?.property === 'dipole'
          ? (q.dipole.weakIssue ??
            (['dual', 'mixed'].includes(q.field.method) ? 'spin_mixed' : null))
          : test?.property === 'angle'
            ? (q.scan?.fallback ?? null)
            : null,
      donors: fit?.rows.map((d) => d.formula) ?? [],
    };
  }
  function stability(fold, reveal = false) {
    const { setup, formula, withheld } = fold;
    const q = I.probe(setup, undefined, false).electronic;
    const forecasts = Electronic.subsets(q);
    const ref = reveal ? I.probe(setup, undefined, true).reference : null;
    const reference = ref?.alpha ?? null;
    const error = (v) => (reference != null && v != null ? v - reference : null);
    return forecasts.map((r, i) => ({
      formula,
      property: 'alpha',
      unit: 'Å³',
      referenceType: 'NIST',
      spin: q.rank.selected,
      spatial: q.state.symmetry?.label ?? null,
      baseline: r.previous,
      v027: r.v027,
      v027Error: error(r.v027),
      ...(setup.study.probe.refine
        ? {
            v028: r.v028,
            v028Error: error(r.v028),
            logSlope: r.guard.logSlope ?? null,
          }
        : {}),
      capped: r.guard.capped ?? null,
      previous: r.previous,
      previousError: error(r.previous),
      ridgeBaseline: r.ridge,
      ridgeError: error(r.ridge),
      raw: q.polar.mean,
      estimate: r.predicted,
      reference,
      error: error(r.predicted),
      rawError: error(q.polar.mean),
      priorError: error(r.previous),
      source: reference == null ? null : ref.alphaUrl,
      correction: r.corrected,
      donors: r.donors,
      methodBefore: 'v0.26.1',
      methodAfter: r.method,
      excluded: withheld,
      removed: r.omit,
      caseId: i + 1,
      guardReason: r.reason,
      guardMode: r.guard.mode,
      guardWeight: r.guard.weight,
      guardFolds: r.guard.folds,
      guardMAE: r.guard.mae,
      beforeGuard: r.prior,
      beforeGuardError: error(r.prior),
      design: 'fixed_geometry',
    }));
  }
  function compare(rows, prior = 'priorError', tolerance = 0) {
    const paired = rows.filter((r) => r.error != null && r[prior] != null);
    const comparable =
      new Set(rows.map((r) => r.property + '|' + r.unit + '|' + r.referenceType)).size === 1;
    const mae = (key) =>
      comparable && paired.length
        ? paired.reduce((s, r) => s + Math.abs(r[key]), 0) / paired.length
        : null;
    return {
      count: paired.length,
      baseline: mae(prior),
      current: mae('error'),
      raw: paired.length && paired.every((r) => r.rawError != null) ? mae('rawError') : null,
      hits: paired.filter((r) => r.error === 0).length,
      priorHits: paired.filter((r) => r[prior] === 0).length,
      worse: paired.filter((r) => Math.abs(r.error) > Math.abs(r[prior]) + tolerance).length,
      better: paired.filter((r) => Math.abs(r.error) < Math.abs(r[prior]) - tolerance).length,
    };
  }
  // Vary the scoring label, not the predictions. Half a printed last
  // digit is a sensitivity scenario, never an experimental error bar.
  function resolution(rows) {
    const n = rows.filter(
      (r) => r.formula === 'N2' && r.property === 'alpha' && r.reference != null && r.v028 != null,
    );
    if (!n.length) return [];
    const scores = [-0.0005, 0, 0.0005].map((delta) => ({
      label: delta === 0 ? 'NIST' : 'rounding',
      target: n[0].reference + delta,
    }));
    // Separate thermal values are context only. The prediction is static
    // at one geometry and has no temperature model.
    for (const [K, au] of [
      [273.16, 11.735585],
      [303, 11.735962],
    ])
      scores.push({ label: 'Lang_' + K + 'K', target: au * G.bohr ** 3 });
    return scores.map(({ label, target }) => {
      const c = compare(
        n.map((r) => ({ ...r, error: r.estimate - target, priorError: r.v028 - target })),
        'priorError',
        1e-8,
      );
      return {
        label,
        target,
        count: c.count,
        baseline: c.baseline,
        current: c.current,
        better: c.better,
        worse: c.worse,
      };
    });
  }
  function csv(rows) {
    const encode = (s) =>
      typeof s === 'string' && /[,\n\r"]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
    const keys =
      rows[0]?.design === 'fixed_nuclei'
        ? [
            'formula',
            'property',
            'unit',
            'design',
            'spin',
            'caseId',
            'bohr',
            'distance',
            ...(rows[0].calibration
              ? [
                  'calibration',
                  'calibrated',
                  'calibratedParallel',
                  'calibratedTransverse',
                  'derivative',
                  'calibratedError',
                  'calibratedWithin',
                ]
              : []),
            'estimate',
            'reference',
            'uncertainty',
            'error',
            'within',
            'direct',
            'directError',
            'method',
            'raw',
            'rawError',
            'scalar',
            'firstMP2',
            'secondMP2',
            'dualWeight',
            'parallel',
            'transverse',
            'deltaParallel',
            'deltaTransverse',
            'step',
            'fullParallel',
            'fullTransverse',
            'halfParallel',
            'halfTransverse',
            'difference',
            't1',
            'residual',
            'donors',
            'excluded',
            'referenceType',
            'source',
          ]
        : [
            'formula',
            'property',
            'unit',
            'referenceType',
            'spin',
            'spatial',
            'baseline',
            'raw',
            'estimate',
            'reference',
            'error',
            'rawError',
            'priorError',
            'source',
            'correction',
            'donors',
            'methodBefore',
            'methodAfter',
            'excluded',
            'momentS2',
            'clusterD',
            'methodWarning',
            'equilibriumAngle',
            'equilibriumError',
            'equilibriumSource',
            'caseId',
            'removed',
            'ridgeBaseline',
            'ridgeError',
            'beforeGuard',
            'beforeGuardError',
            'guardMode',
            'guardReason',
            'guardWeight',
            'guardFolds',
            'guardMAE',
            'design',
            'previous',
            'previousError',
            'sensitivityLow',
            'sensitivityHigh',
            'sensitiveRemoval',
            'parallel',
            'transverse',
            'anisotropy',
            'priorAnisotropy',
            'anisotropyW4',
            'axisSource',
            'CH',
            'CO',
            'referenceCH',
            'referenceCO',
            'singleBasisD',
            'plusBasisD',
            'spreadD',
            'pairD',
            'pairS2',
            'expandedD',
            'restrictedRefD',
            'restrictedSource',
            'v027',
            'v027Error',
            'capped',
            ...(rows.some((r) => Object.hasOwn(r, 'v028'))
              ? [
                  'v028',
                  'v028Error',
                  'logSlope',
                  'dualWeight',
                  'priorParallel',
                  'priorTransverse',
                  'clusterDelta',
                ]
              : []),
          ];
    return (
      [
        keys.join(','),
        ...rows.map((r) =>
          keys.map((k) => encode(Array.isArray(r[k]) ? r[k].join(' ') : (r[k] ?? ''))).join(','),
        ),
      ].join('\n') + '\n'
    );
  }
  return { groups, settings, plan, trial, score, stability, compare, resolution, csv };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveElectronicAudit;
