'use strict';
// Leave-one-species-out frequency calibration against gas-phase Shomate Cp.
// Labels are only read for the accepted training formulas, then separately for grading.
const LiveTransfer = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const L = node ? require('./live-chemistry-lab.js') : LiveChemistryLab;
  const M = node ? require('./live-modes.js') : LiveModes;
  const { Law } = M;
  const grid = Object.freeze([500, 600, 700, 800, 900, 1000]);
  const standards = Object.freeze({
    H2O: 'water',
    CH4: 'methane',
    NH3: 'ammonia',
    CO2: 'carbon',
    O2: 'oxygen',
    N2: 'nitrogen',
  });
  const ids = {
    H2: 1333740,
    H2O: 7732185,
    CH4: 74828,
    NH3: 7664417,
    CO2: 124389,
    O2: 7782447,
    N2: 7727379,
    CH2O: 50000,
    HO: 3352576,
    NH: 13774920,
  };
  // A..E in the common 500..1000 K interval, NIST Chemistry WebBook SRD 69.
  // Oxygen has a break at 700 K. Nitrogen uses the 500..2000 K branch.
  const coefficients = {
    H2: [33.066178, -11.363417, 11.432816, -2.772874, -0.158558],
    H2O: [30.092, 6.832514, 6.793435, -2.53448, 0.082139],
    CH4: [-0.703029, 108.4773, -42.52157, 5.862788, 0.678565],
    NH3: [19.99563, 49.77119, -15.37599, 1.921168, 0.189174],
    CO2: [24.99735, 55.18696, -33.69137, 7.948387, -0.136638],
    O2: [31.32234, -20.23531, 57.86644, -36.50624, -0.007374],
    N2: [19.50583, 19.88705, -8.598535, 1.369784, 0.527601],
    CH2O: [5.193767, 93.23249, -44.85457, 7.882279, 0.551175],
    HO: [32.27768, -11.36291, 13.60545, -3.846486, -0.001335],
    NH: [31.31766, -8.931544, 11.58629, -2.544099, -0.041861],
  };
  const url = (formula) =>
    Object.hasOwn(ids, formula)
      ? 'https://webbook.nist.gov/cgi/cbook.cgi?ID=C' +
        ids[formula] +
        '&Mask=1&Type=JANAFG&Table=on'
      : null;
  function reference(formula, T) {
    if (!Number.isFinite(T) || T < 500 || T > 1000 || !Object.hasOwn(coefficients, formula))
      return null;
    const [a, b, c, d, e] =
      formula === 'NH' && T >= 800
        ? [28.0592, 5.10084, -0.767827, 0.056843, -1.05472]
        : formula === 'O2' && T >= 700
          ? [30.03235, 8.772972, -3.988133, 0.788313, -0.741599]
          : coefficients[formula];
    const t = T / 1000;
    return a + b * t + c * t * t + d * t ** 3 + e / (t * t);
  }
  // NIST CCCBDB experimental pages (exp2x.asp?casno=<id>), cm^-1.
  // Expand E and Pi twice, T2 three times. No frequencies are read by train().
  // Fundamentals include anharmonic effects. Only a separate harmonic column is
  // directly comparable to a Hessian. Do not substitute one for the other.
  const observed = {
    H2O: [
      [1595, 3657, 3756],
      [1649, 3832, 3943],
    ],
    CH4: [[1306, 1306, 1306, 1534, 1534, 2917, 3019, 3019, 3019]],
    NH3: [[950, 1627, 1627, 3337, 3444, 3444]],
    CO2: [
      [667, 667, 1333, 2349],
      [672, 672, 1351, 2396],
    ],
    O2: [[1556], [1580]],
    N2: [[2330], [2359]],
    CH2O: [[1167, 1249, 1500, 1746, 2782, 2843]],
    HO: [[3570], [3738]],
    NH: [[3126], [3283]],
    H2: [[4161], [4401]],
  };
  function spectralCheck(model, fit) {
    if (!model.confirmed || !Object.hasOwn(observed, model.formula)) return null;
    const [fundamentals, harmonics] = observed[model.formula];
    if (fundamentals.length !== model.modes.length) return null;
    if (fit.heldOut !== model.formula || fit.trainedOn.includes(model.formula))
      throw Error('请先排除目标物质，再核对振动频谱');
    // Sorted one-dimensional matching minimizes absolute deviations without
    // claiming that individual symmetry assignments were identified.
    const ascending = (a, b) => a - b;
    const raw = model.modes.map((m) => m.nu).sort(ascending);
    const learned = correct(model, fit.beta).sort(ascending);
    const rows = fundamentals.map((fundamental, i) => ({
      rank: i + 1,
      field: raw[i],
      learned: learned[i],
      fundamental,
      harmonic: harmonics?.[i] ?? null,
    }));
    const against = (key) => {
      const error = (row, k) => Math.abs(row[k] - row[key]);
      const average = (k) => rows.reduce((s, r) => s + error(r, k), 0) / rows.length;
      return {
        points: rows.length,
        field: average('field'),
        learned: average('learned'),
        wins: rows.filter((r) => error(r, 'learned') < error(r, 'field')).length,
      };
    };
    return {
      source: 'https://cccbdb.nist.gov/exp2x.asp?casno=' + ids[model.formula],
      rows,
      fundamental: against('fundamental'),
      harmonic: harmonics ? against('harmonic') : null,
    };
  }
  const features = ['常数', '氢参与率', '弯曲分量', '平均绝对部分电荷', '相对波数'];
  const descriptor = (model, m) => [
    1,
    m.hydrogen,
    1 - m.stretch,
    Math.min(1, model.polarity ?? 0),
    (m.nu - 1800) / 1800,
  ];
  const cache = new Map();
  // Yield between batches for the browser. No saved temperatures, frequencies or
  // fitted coefficients are substituted for calculating a standard's modes.
  function* build(formula) {
    if (!Object.hasOwn(standards, formula)) throw Error('未收录的训练物质');
    if (!cache.has(formula)) {
      const w = L.scene(standards[formula]);
      for (let i = 1; i <= 180; i++) {
        D.step(w);
        if (i % 24 === 0) yield { formula, step: i };
      }
      const result = M.calculate(w, w.bodies[0].id);
      if (result.formula !== formula || !result.confirmed)
        throw Error('标准样本未形成预期的独立结构');
      cache.set(formula, result);
    }
    return structuredClone(cache.get(formula));
  }
  function complete(iterator) {
    let next;
    do {
      next = iterator.next();
    } while (!next.done);
    return next.value;
  }
  const standard = (formula) => complete(build(formula));
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
  const ridge = 12;
  const maxShift = 0.4;
  const scale = (x, beta) => Math.exp(maxShift * Math.tanh(dot(x, beta) / maxShift));
  // A bounded log-frequency correction preserves positive heat capacity.
  function correct(model, beta) {
    return model.modes.map((m) => m.nu * scale(descriptor(model, m), beta));
  }
  function train(sets, heldOut, read = reference) {
    const list = sets.map((m) => m.formula);
    if (
      !sets.length ||
      new Set(list).size !== list.length ||
      list.includes(heldOut) ||
      list.some((f) => !Object.hasOwn(standards, f))
    )
      throw Error('训练物质重复、缺失或含目标物质');
    const rows = sets.flatMap((m) => grid.map((T) => ({ m, T, label: read(m.formula, T) })));
    if (rows.some((r) => !Number.isFinite(r.label))) throw Error('训练参考热容无效');
    function objective(beta) {
      let loss = ridge * dot(beta, beta);
      const gradient = beta.map((x) => 2 * ridge * x);
      for (const { m, T, label } of rows) {
        const spectrum = correct(m, beta),
          q = Law.state({ linear: m.linear, spectrum }, T);
        const err = q.cp - label;
        loss += err * err;
        for (let k = 0; k < m.modes.length; k++) {
          const x = (Law.thetaFactor * spectrum[k]) / T;
          const f = descriptor(m, m.modes[k]);
          const y = Math.exp(-x);
          const jac =
            q.vibrational[k] *
            (2 - (x * (1 + y)) / (1 - y)) *
            (1 - Math.tanh(dot(f, beta) / maxShift) ** 2);
          f.forEach((z, j) => (gradient[j] += 2 * err * jac * z));
        }
      }
      return { loss, gradient };
    }
    const zero = features.map(() => 0);
    let beta = zero,
      prev = objective(beta),
      iteration = 0;
    const initialLoss = prev.loss;
    // Inverse-BFGS with backtracking avoids a tiny fixed learning rate for
    // nearly collinear descriptors. All updates use only the training rows.
    const eye = () => zero.map((_, j) => zero.map((_, k) => (j === k ? 0.001 : 0)));
    let h = eye();
    for (; iteration < 90; iteration++) {
      const { gradient, loss } = prev;
      if (dot(gradient, gradient) < 1e-12) break;
      let direction = h.map((r) => -dot(r, gradient));
      if (dot(gradient, direction) >= 0) direction = gradient.map((x) => -0.001 * x);
      let next,
        b,
        step = 1;
      for (let l = 0; l < 26; l++) {
        b = beta.map((v, j) => v + step * direction[j]);
        next = objective(b);
        if (next.loss <= loss + 1e-4 * step * dot(direction, gradient)) break;
        step *= 0.5;
      }
      if (!(next.loss < loss)) break;
      const s = b.map((v, j) => v - beta[j]),
        y = next.gradient.map((v, j) => v - gradient[j]),
        sy = dot(s, y);
      if (sy > 1e-14) {
        const v = h.map((r) => dot(r, y));
        const f = (sy + dot(y, v)) / (sy * sy);
        h = h.map((r, i) =>
          r.map((z, j) => z + f * s[i] * s[j] - (s[i] * v[j] + v[i] * s[j]) / sy),
        );
      } else h = eye();
      beta = b;
      prev = next;
    }
    return {
      heldOut,
      trainedOn: list,
      rows: rows.length,
      features: [...features],
      beta,
      initialLoss,
      loss: prev.loss,
      iteration,
      ridge,
      maxShift,
      training: sets.map((m) => ({
        formula: m.formula,
        spectrum: m.spectrum.slice(),
        source: url(m.formula),
        observations: rows.filter((r) => r.m === m).map(({ T, label }) => ({ T, cp: label })),
      })),
    };
  }
  // User observations replace a training label at the matching species and
  // temperature. No labels for the target are accepted, including on restore.
  function measurements(rows = [], excluded) {
    if (!Array.isArray(rows) || rows.length > 36) throw Error('测量表最多 36 行');
    const seen = new Set();
    return rows.map((row, i) => {
      const key = '测量第 ' + (i + 1) + ' 行';
      if (
        !row ||
        typeof row !== 'object' ||
        Object.keys(row).length !== 3 ||
        typeof row.formula !== 'string' ||
        !Object.hasOwn(standards, row.formula) ||
        !grid.includes(row.T) ||
        !Number.isFinite(row.cp) ||
        row.cp <= 0 ||
        row.cp > 300
      )
        throw Error(key + ' 需要训练物质、500 至 1000 K 的整百温度和 (0, 300] 内的热容');
      if (row.formula === excluded)
        throw Error(key + ' 属于目标物质 ' + excluded + '，请从训练表移除');
      const id = row.formula + '/' + row.T;
      if (seen.has(id)) throw Error(key + ' 的物质与温度重复');
      seen.add(id);
      return { formula: row.formula, T: row.T, cp: row.cp };
    });
  }
  function parseCSV(text, excluded) {
    if (typeof text !== 'string' || text.length > 4200) throw Error('测量表过长');
    const lines = text
      .trim()
      .split(/\r?\n/)
      .map((r) => r.trim())
      .filter(Boolean);
    if (/^formula\s*[,，\t]\s*T(?:_K)?\s*[,，\t]\s*cp(?:_J_molK)?$/i.test(lines[0])) lines.shift();
    return measurements(
      lines.map((line, i) => {
        const cells = line.split(/[,，\t]/).map((c) => c.trim());
        if (
          cells.length !== 3 ||
          !cells.slice(1).every((v) => /^[+]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v))
        )
          throw Error('第 ' + (i + 1) + ' 行需要分子式、温度和热容三列');
        return { formula: cells[0], T: +cells[1], cp: +cells[2] };
      }),
      excluded,
    );
  }
  const toCSV = (rows) => (rows || []).map((r) => [r.formula, r.T, r.cp].join(',')).join('\n');
  function* fitTask(model, overrides = []) {
    const measured = measurements(overrides, model.formula);
    const replace = (formula, T) => measured.find((r) => r.formula === formula && T === r.T);
    const read = (formula, T) => replace(formula, T)?.cp ?? reference(formula, T);
    const sets = [];
    for (const f of Object.keys(standards))
      if (f !== model.formula) {
        sets.push(yield* build(f));
        yield { formula: f, step: 180 };
      }
    const fit = train(sets, model.formula, read);
    for (const row of fit.training)
      for (const point of row.observations) point.custom = !!replace(row.formula, point.T);
    // Remove a second species in turn to report sensitivity to the small
    // training pool. This is a diagnostic, not a statistical error bar.
    const holdbacks = [];
    for (const m of sets) {
      yield { omit: m.formula };
      const other = train(
        sets.filter((other) => other !== m),
        model.formula,
        read,
      );
      holdbacks.push({ omit: m.formula, beta: other.beta });
    }
    return {
      ...fit,
      measured,
      holdbacks,
      spectrum: correct(model, fit.beta),
      extrapolation:
        !Object.hasOwn(standards, model.formula) ||
        !!model.reaction ||
        model.polarity === null ||
        Object.keys(D.chemistry.defaults).some(
          (k) => !['drag', 'dwell'].includes(k) && model.settings[k] !== D.chemistry.defaults[k],
        ),
    };
  }
  const fit = (model, rows) => complete(fitTask(model, rows));
  function predict(model, fit, T, pressure = 101.325) {
    if (fit.heldOut !== model.formula || fit.trainedOn.includes(model.formula))
      throw Error('目标物质与训练集不独立');
    const spectrum = correct(model, fit.beta);
    const variation = (fit.holdbacks || []).map((h) => ({
      omit: h.omit,
      cp: Law.state({ linear: model.linear, spectrum: correct(model, h.beta) }, T).cp,
    }));
    return {
      T,
      pressure,
      formula: model.formula,
      variation,
      field: Law.read(model, T, pressure),
      learned: Law.read({ ...model, spectrum }, T, pressure),
      outside: T < 500 || T > 1000 || fit.extrapolation,
    };
  }
  function compare(model, fit, T) {
    const estimate = predict(model, fit, T);
    const actual = model.confirmed ? reference(model.formula, T) : null;
    const field = estimate.field.cp,
      learned = estimate.learned.cp;
    return {
      T,
      formula: model.formula,
      field,
      learned,
      actual,
      fieldError: actual == null ? null : field - actual,
      learnedError: actual == null ? null : learned - actual,
      outside: estimate.outside,
      source: actual == null ? null : url(model.formula),
    };
  }
  function score(rows) {
    const valid = rows.filter((r) => Number.isFinite(r.actual));
    const mae = (k) =>
      valid.length ? valid.reduce((sum, r) => sum + Math.abs(r[k]), 0) / valid.length : null;
    return {
      points: valid.length,
      field: mae('fieldError'),
      learned: mae('learnedError'),
      wins: valid.filter((r) => Math.abs(r.learnedError) < Math.abs(r.fieldError)).length,
    };
  }
  function evaluate(models = Object.keys(standards).map(standard)) {
    const folds = models.map((model) => {
      const trained = fit(model),
        rows = grid.map((T) => compare(model, trained, T));
      return {
        formula: model.formula,
        trainedOn: trained.trainedOn,
        trainingRows: trained.rows,
        coefficients: trained.beta,
        rows,
        summary: score(rows),
      };
    });
    return { folds, summary: score(folds.flatMap((f) => f.rows)) };
  }
  return {
    grid,
    standards,
    reference,
    spectralCheck,
    url,
    measurements,
    parseCSV,
    toCSV,
    standard,
    train,
    fitTask,
    fit,
    correct,
    predict,
    compare,
    score,
    evaluate,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveTransfer;
