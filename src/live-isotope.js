'use strict';
// Twin intervention. No frequency or reference value is used to move an atom.
// The solver integrates a one-off energy impulse with no drag in an isolated copy.
const LiveIsotope = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const L = node ? require('./live-chemistry-lab.js') : LiveChemistryLab;
  const M = node ? require('./live-modes.js') : LiveModes;
  const G = node ? require('./live-thermal-bridge.js') : LiveThermalBridge;
  const Learn = node ? require('./live-transfer.js') : LiveTransfer;
  const Q = D.chemistry,
    Nu = Q.Nu,
    F = Q.Fiber;
  const axes = ['x', 'y', 'z'];
  const format = 'world-lab/isotope-1';
  const version = 'world-lab/isotope-report-1';
  const defaults = Object.freeze({ T: 700, pressure: 101.325, work: 0.003, stop: 720 });
  const wavenumber = 1e15 / 29979245800;
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  const pct = (next, prev) => 100 * (next / prev - 1);
  function suggest(atoms) {
    const key = ['h', 'c', 'n', 'o'].find((k) => atoms.some((a) => a.k === k));
    if (atoms.some((a) => a.nuclide)) return atoms.map((a) => a.nuclide ?? Nu.light(a.k));
    return atoms.map((a) => (a.k === key ? Nu.heavy(a.k) : Nu.light(a.k)));
  }
  function validate(atoms, numbers, mean = false) {
    if (
      !Nu.validSignature(
        atoms.map((a) => a.k),
        numbers,
      ) ||
      (!mean && numbers.includes(0))
    )
      throw Error('每个原子都要选择匹配的稳定同位素');
  }
  function substitute(w, ids, numbers) {
    if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length)
      throw Error('未选中原子或包含重复编号');
    const atoms = ids.map((id) => D.byId(w, id));
    if (!atoms.every(Q.isAtom)) throw Error('请先选择中性原子');
    validate(atoms, numbers, true);
    const before = Nu.signature(atoms);
    if (before.join() === numbers.join()) throw Error('质量设置没有变化');
    const trial = structuredClone(w);
    for (const [i, id] of ids.entries()) {
      const a = D.byId(trial, id);
      if (numbers[i]) a.nuclide = numbers[i];
      else delete a.nuclide;
    }
    if (trial.chem?.gauge?.ids.some((id) => ids.includes(id)))
      Q.release(trial, D.metric, '同位素质量变更，请重新装夹');
    if (
      !trial.chem?.reaction &&
      trial.chem?.edges.some((e) => Q.compactPair(D.byId(trial, e.a), D.byId(trial, e.b)))
    )
      throw Error('还原逐原子 H₂ 的平均质量前，请先启用多体规则');
    D.reconcileChem(trial);
    if (!Q.valid(trial)) throw Error('替换会破坏当前连接，已取消');
    D.metric(trial, 'isotope', '外部替换同位素 · 保持位置和速度', D.byId(trial, ids[0]), {
      ids: ids.slice(),
      before,
      after: numbers.slice(),
      massChange: atoms.reduce((s, a) => s + D.mass(D.byId(trial, a.id)) - D.mass(a), 0),
    });
    Object.assign(w, trial);
  }
  // Maximum-weight one-to-one assignment. Simply sorting frequencies would
  // silently swap mode identities across level crossings. Degenerate or mixed
  // assignments are visible as ambiguous and must not be read as mode labels.
  function match(A, B) {
    const n = A.length;
    if (!n || B.length !== n) throw Error('两套结构的内部自由度不一致');
    const overlaps = A.map((a) => B.map((b) => dot(a.vector, b.vector)));
    const vector = () => Array(n + 1).fill(0);
    const u = vector(),
      v = vector(),
      p = vector(),
      way = vector();
    for (let i = 1; i <= n; i++) {
      p[0] = i;
      let j0 = 0;
      const min = vector().fill(Infinity),
        seen = vector();
      do {
        seen[j0] = 1;
        const absorb = p[j0];
        let step = Infinity,
          j1 = 0;
        for (let j = 1; j <= n; j++) {
          if (seen[j]) continue;
          const value = 1 - overlaps[absorb - 1][j - 1] ** 2 - u[absorb] - v[j];
          if (value < min[j]) {
            min[j] = value;
            way[j] = j0;
          }
          if (min[j] < step) {
            step = min[j];
            j1 = j;
          }
        }
        for (let j = 0; j <= n; j++) {
          if (seen[j]) {
            u[p[j]] += step;
            v[j] -= step;
          } else min[j] -= step;
        }
        j0 = j1;
      } while (p[j0]);
      do {
        const j1 = way[j0];
        p[j0] = p[j1];
        j0 = j1;
      } while (j0 !== 0);
    }
    const degenerate = (modes, i) =>
      modes.some((m, k) => i !== k && Math.abs(m.nu - modes[i].nu) < 0.02);
    return A.map((a, i) => {
      const j = p.indexOf(i + 1, 1) - 1;
      const signed = overlaps[i][j],
        overlap = Math.min(1, signed ** 2);
      return {
        i,
        j,
        overlap,
        sign: Math.sign(signed) || 1,
        light: a.nu,
        heavy: B[j].nu,
        shiftPct: pct(B[j].nu, a.nu),
        ambiguous: overlap < 0.7 || degenerate(A, i) || degenerate(B, j),
      };
    });
  }
  const bounded = (value, lo, hi, name) => {
    if (!Number.isFinite(value) || value < lo || value > hi)
      throw Error(name + ' 超出范围 ' + lo + '–' + hi);
    return value;
  };
  function controls(options = {}) {
    if (
      !options ||
      typeof options !== 'object' ||
      Array.isArray(options) ||
      Object.keys(options).some(
        (k) => !['T', 'pressure', 'stop', 'work', 'target', 'mode'].includes(k),
      )
    )
      throw Error('同位素实验参数无效');
    const cfg = { ...defaults, ...options };
    bounded(cfg.T, 100, 3000, '温度 K');
    bounded(cfg.pressure, 0.01, 10000, '压强 kPa');
    bounded(cfg.work, 0.00001, 0.08, '单份激发 eV');
    bounded(cfg.stop, 10, 2400, '采样步数');
    if (!Number.isInteger(cfg.stop)) throw Error('采样步数须为整数');
    return cfg;
  }
  function prepare(raw, options = {}) {
    const cfg = controls(options);
    const { sample } = L.read(raw);
    const atoms = sample.atoms;
    if (atoms.length > 12) throw Error('同位素振动对照支持 2 至 12 个原子');
    const light = atoms.map((a) => Nu.light(a.k));
    const target = cfg.target === undefined ? suggest(atoms) : cfg.target;
    validate(atoms, target);
    const w = D.blank();
    // Eliminate inter-specimen forces. The gap exceeds every pair cut-off.
    // The microscopic display still carries each hydrogen's electron state.
    Object.assign(w.rules, {
      cross: 0,
      gravity: 0,
      damping: 0,
      exchange: false,
      field: 0,
      fieldY: 0,
      fieldZ: 0,
    });
    Q.configure(w, { ...sample.settings, drag: 0 });
    if (sample.reaction) Q.react(w, sample.reaction);
    const insert = (list, x) => {
      const material = {
        ...sample,
        atoms: atoms.map((a, i) => ({ ...a, nuclide: list[i], vx: 0, vy: 0, vz: 0 })),
      };
      return L.place(w, material, { x, y: 0, z: 1.4 });
    };
    const center = (xyz, k) =>
      xyz.filter((_, i) => i % 3 === k).reduce((s, x) => s + x, 0) / atoms.length;
    const a = insert(light, 0);
    const equilibrium = M.calculate(w, a).minimum.x;
    const b = insert(target, Math.max(...atoms.map((x) => Math.abs(x.x))) * 2 + 8);
    const xs = equilibrium.filter((_, i) => i % 3 === 0);
    const gap =
      2.12 * Math.max(...Object.values(Q.channels).map((c) => c.r0)) * sample.settings.scale + 0.8;
    const separation = Math.max(...xs) - Math.min(...xs) + gap;
    for (const [j, start] of [a, b].entries()) {
      const shift = [(j - 0.5) * separation, 0, 1.4].map((x, k) => x - center(equilibrium, k));
      equilibrium.forEach((x, i) => {
        D.byId(w, start + Math.floor(i / 3))[axes[i % 3]] = x + shift[i % 3];
      });
    }
    const models = [a, b].map((id) => M.calculate(w, id));
    const matched = match(models[0].modes, models[1].modes);
    const mode = cfg.mode === undefined ? matched.length - 1 : cfg.mode;
    if (!Number.isInteger(mode) || !matched[mode]) throw Error('请选择已求得的振动模式');
    const selected = matched[mode];
    const optionsOut = { ...cfg, mode, target: target.slice() };
    const study = { format, sample, options: optionsOut, revealed: false, trained: false };
    const arms = models.map((model, i) => {
      const index = i ? selected.j : selected.i;
      const ref = model.ids.flatMap((id) => axes.map((k) => D.byId(w, id)[k]));
      const phase = i ? selected.sign : 1;
      const vector = model.modes[index].vector;
      const basis = ref.map(
        (_, k) => vector[k] * Math.sqrt(D.mass(D.byId(w, model.ids[Math.floor(k / 3)]))) * phase,
      );
      const axis = F.make(model, null);
      M.excite(w, model, index, cfg.work);
      if (phase < 0)
        for (const id of model.ids) {
          const atom = D.byId(w, id);
          for (const k of axes) atom['v' + k] *= -1;
        }
      return { model, index, ref, basis, axis };
    });
    w.triggers.push({
      when: 'clock',
      at: cfg.stop,
      action: 'pause',
      target: 0,
      source: 0,
      repeat: false,
      value: 0,
      done: false,
    });
    return { w, study, arms, matched, separation };
  }
  function point(w, arm) {
    const { model, ref, basis } = arm;
    const atoms = model.ids.map((id) => D.byId(w, id));
    if (atoms.some((a, i) => !a || a.k !== model.kinds[i] || a.nuclide !== model.nuclides[i]))
      return null;
    const delta = atoms.flatMap((a, i) => axes.map((k, j) => a[k] - ref[i * 3 + j]));
    return dot(delta, basis) / Math.sqrt(dot(basis, basis));
  }
  // Measure falling zero crossings of the integrated coordinate, using linear
  // sub-frame interpolation. A partial cycle never becomes a measured frequency.
  function measure(rows, key) {
    const crossings = [];
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1],
        b = rows[i];
      if (!Number.isFinite(a[key]) || !Number.isFinite(b[key])) break;
      if (a[key] > 0 && b[key] <= 0)
        crossings.push(a.fs + ((b.fs - a.fs) * a[key]) / (a[key] - b[key]));
    }
    const periods = crossings.slice(1).map((x, i) => x - crossings[i]);
    if (!periods.length) return { cycles: 0, periodFs: null, nu: null, spreadPct: null };
    const periodFs = periods.reduce((s, x) => s + x, 0) / periods.length;
    const spreadPct =
      periods.length > 1 ? (100 * (Math.max(...periods) - Math.min(...periods))) / periodFs : null;
    return { cycles: periods.length, periodFs, nu: wavenumber / periodFs, spreadPct };
  }
  function samplePoint(w, arms) {
    return { frame: w.frame, fs: w.frame * D.DT, A: point(w, arms[0]), B: point(w, arms[1]) };
  }
  const cache = new WeakMap();
  // Pages keep inputs only. Imported labels and measurements cannot replace
  // either the force calculation or the observed trace.
  function recover(study) {
    if (
      study?.format !== format ||
      typeof study.revealed !== 'boolean' ||
      typeof study.trained !== 'boolean' ||
      !study.options ||
      !Array.isArray(study.options.target) ||
      !Number.isInteger(study.options.mode)
    )
      throw Error('同位素实验记录格式无效');
    const result = prepare(study.sample, study.options);
    result.study.revealed = study.revealed;
    result.study.trained = study.trained;
    return result;
  }
  function same(a, b) {
    if (a === b) return true;
    if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-8;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length &&
      keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
    );
  }
  function recoverPage(page) {
    const result = recover(page.isotopeStudy);
    const start = page.edits[0].state;
    if (
      start.frame !== 0 ||
      start.bodies.length !== result.w.bodies.length ||
      ['rules', 'chem', 'bodies', 'triggers'].some((k) => !same(start[k], result.w[k]))
    )
      throw Error('同位素对照初态与记录不符，不能复用测量结果');
    page.isotopeStudy = result.study;
    cache.set(result.study, result);
    return result;
  }
  function readPage(page) {
    if (!page.isotopeStudy) return null;
    return cache.get(page.isotopeStudy) || recoverPage(page);
  }
  const verifiedSteps = new WeakSet();
  function isInstallation(tape, state) {
    if (verifiedSteps.has(state)) return true;
    if (
      !state.bodies.some((c) => c.createdFrame === state.frame && c.spectralGas?.isotopeArm === 'A')
    )
      return false;
    let previous = tape.states[state.frame - 1];
    if (!previous && state.frame > 0) for (const w of tape.history(state.frame - 1)) previous = w;
    if (!previous) return false;
    const expected = D.step(structuredClone(previous));
    const micro = (w) => ({
      rules: w.rules,
      chem: w.chem,
      particles: w.bodies.filter((o) => !D.macro.isBody(o) && o.k !== 'cell'),
      triggers: w.triggers.filter((t) => t.action !== 'pause'),
    });
    if (!same(micro(expected), micro(state))) return false;
    verifiedSteps.add(state);
    return true;
  }
  // Keep projected numbers only. Long-running apparatus experiments must
  // not replay the full microscopic window on every rendered frame.
  const windows = new WeakMap();
  function trace(tape) {
    const p = tape.page;
    const setup = readPage(p);
    if (!setup) return null;
    const end = Math.min(p.frame, setup.study.options.stop);
    const cached = windows.get(tape);
    if (cached?.setup === setup && cached.edits === p.edits && cached.end === end)
      return cached.data;
    let edited =
      p.edits.find(
        (e) => e.state.frame > 0 && e.state.frame <= end && !isInstallation(tape, e.state),
      )?.state.frame ?? null;
    if (p.moves)
      for (const key of Object.keys(p.moves)) {
        const n = Number(key);
        if (n > 0 && n <= end && (edited == null || n < edited)) edited = n;
      }
    const last = edited === null ? end : edited - 1;
    const rows = [];
    // Use the live states, never the forecast or future history. Only rebuild
    // missing states from the recorded intervention when opening an old page.
    for (let i = 0; i <= last; i++) {
      if (!tape.states[i]) {
        rows.length = 0;
        for (const w of tape.history(last)) rows.push(samplePoint(w, setup.arms));
        break;
      }
      rows.push(samplePoint(tape.states[i], setup.arms));
    }
    const data = { rows, edited };
    if (end === setup.study.options.stop) {
      rows.forEach(Object.freeze);
      Object.freeze(rows);
      windows.set(tape, { setup, edits: p.edits, end, data: Object.freeze(data) });
    }
    return data;
  }
  // Reference rows are accessed only after a request to reveal. They do not
  // enter preparation, projection, or the transfer fit. The measured bands
  // of water are fundamentals. Diatomics use the ground-state harmonic term.
  function reference(model) {
    if (!model.parentGas) return null;
    const nu = model.nuclides;
    if (
      !nu ||
      !model.ids.every(
        (_, i) => nu[i] === Nu.light(model.kinds[i]) || (model.kinds[i] === 'h' && nu[i] === 2),
      )
    )
      return null;
    const count = nu.filter((n) => n === 2).length;
    if (model.formula === 'H2O' && model.modes.length === 3 && count !== 1) {
      const heavy = count === 2;
      return {
        kind: 'fundamental',
        bands: heavy ? [1178, 2671, 2788] : [1595, 3657, 3756],
        cp298: heavy ? 34.26 : 33.6,
        source:
          'https://cccbdb.nist.gov/exp2x.asp?casno=' +
          (heavy ? '7789200' : '7732185') +
          '&charge=0',
      };
    }
    if (model.formula === 'H2' && model.modes.length === 1)
      return {
        kind: 'harmonic',
        bands: [[4401.213, 3813.15, 3115.5][count]],
        cp298: null,
        source:
          'https://webbook.nist.gov/cgi/cbook.cgi?ID=C' +
          ['1333740', '13983205', '7782390'][count] +
          '&Mask=1000',
      };
    return null;
  }
  function compare(model) {
    const row = reference(model);
    if (!row) return null;
    const cp298 = M.Law.state(model, 298.15).cp;
    return {
      ...row,
      cpField298: cp298,
      cpError298: row.cp298 == null ? null : cp298 - row.cp298,
      errorPct: model.spectrum.map((v, i) => pct(v, row.bands[i])),
    };
  }
  // After reveal, pick just one independent variable for the next experiment.
  // This operates on the frozen comparison only. It never corrects the model
  // with its own held-out reference, even when repeating the same mode.
  function followup(B, matched, options) {
    if (!B.reference) return null;
    const error = B.reference.errorPct;
    const j = error.reduce(
      (winner, x, k) => (Math.abs(x) > Math.abs(error[winner]) ? k : winner),
      0,
    );
    const pair = matched.find((m) => m.j === j);
    if (!pair) return null;
    const size = error[j];
    const text =
      'B 组 ' +
      B.label +
      ' 的模式 ' +
      (j + 1) +
      ' 偏差最大。预测 ' +
      B.spectrum[j].toFixed(2) +
      ' cm⁻¹，参考 ' +
      B.reference.bands[j] +
      ' cm⁻¹，偏差 ' +
      (size > 0 ? '+' : '') +
      size.toFixed(2) +
      '%。';
    const base = { index: j, errorPct: size, field: null, value: null, finding: text };
    if (pair.ambiguous)
      return { ...base, reason: '振型混合或简并，先结合相邻模式核对，不能唯一指定对应振型。' };
    if (pair.i !== options.mode)
      return {
        ...base,
        field: 'mode',
        value: pair.i,
        reason:
          '只把激发切到 A 模式 ' +
          (pair.i + 1) +
          ' 与 B 模式 ' +
          (j + 1) +
          '。若轨迹接近预测但偏离参考，优先核对势能参数和光谱口径。',
      };
    const needed = Math.ceil((2 * wavenumber) / Math.min(pair.light, pair.heavy) / D.DT);
    if (needed > options.stop && options.stop < 2400)
      return {
        ...base,
        field: 'stop',
        value: Math.min(2400, needed),
        reason:
          '当前窗口偏短。先延长到 ' + Math.min(2400, needed) + ' 步，以便取得完整的振动周期。',
      };
    if (options.work > 0.00001) {
      const work = Math.max(0.00001, Number((options.work / 4).toPrecision(8)));
      return {
        ...base,
        field: 'work',
        value: work,
        reason:
          '仅把每份激发降至 ' +
          work +
          ' eV。若轨迹波数更接近谐频预测，可进一步检查有限振幅的影响。',
      };
    }
    return { ...base, reason: '激发已在下限。可重点核对势能曲率和光谱参考的定义。' };
  }
  function summarize(setup, observation, show = setup.study.revealed) {
    const { study, arms, matched } = setup;
    const { T, pressure, mode } = study.options;
    const data = arms.map(({ model: m, index, axis }, i) => {
      const nu = m.spectrum[index];
      const measurement = measure(observation.rows, i ? 'B' : 'A');
      const gas = M.Law.read(m, T, pressure);
      const solid = F.predict(axis);
      return {
        label: m.label,
        formula: m.formula,
        ids: m.ids,
        nuclides: m.nuclides,
        kinds: m.kinds,
        molar: m.molar,
        spectrum: m.spectrum,
        mode: index,
        nu,
        periodFs: wavenumber / nu,
        gap: m.gap,
        polarity: m.polarity,
        measurement,
        errorPct: measurement.nu === null ? null : pct(measurement.nu, nu),
        gas,
        axis,
        solid,
        reference: show ? compare(m) : null,
      };
    });
    const [a, b] = data;
    return {
      version,
      options: study.options,
      sourceFrame: study.sample.frame,
      edited: observation.edited,
      until: observation.rows.at(-1)?.frame ?? 0,
      matched,
      selected: matched[mode],
      followup: followup(b, matched, study.options),
      revealed: show,
      A: a,
      B: b,
      shift: {
        massPct: pct(b.molar, a.molar),
        nuPct: pct(b.nu, a.nu),
        measuredPct:
          a.measurement.nu && b.measurement.nu ? pct(b.measurement.nu, a.measurement.nu) : null,
        cp: b.gas.cp - a.gas.cp,
        soundPct: pct(b.gas.sound, a.gas.sound),
        densityPct: pct(b.gas.density, a.gas.density),
        modulusPct: pct(b.solid.modulus, a.solid.modulus),
        solidSpeedPct: pct(b.solid.sound, a.solid.sound),
      },
    };
  }
  // Reference gas heat capacities are held apart from training. Only compare
  // labels with explicit isotope matches and within the common 500–1000 K grid.
  const gasTables = {
    'D₂O': [7789200, 28.2551, 15.31189, 5.482086, -3.744321, 0.093623],
    'D₂': [7782390, 32.684534, -14.841301, 21.064857, -7.204633, -0.066534],
    HD: [13983205, 31.24992, -7.58919, 9.011375, -1.914415, -0.047793],
  };
  function cpReference(m, T) {
    if (!Number.isFinite(T) || T < 500 || T > 1000 || !m.parentGas || !m.nuclides) return null;
    const record = gasTables[m.label];
    if (!record) {
      // A light-only parent may use an explicitly disclosed natural-abundance
      // proxy. Do not infer a heavy species' heat capacity from its parent.
      if (!m.nuclides.every((n, i) => n === Nu.light(m.kinds[i]))) return null;
      const value = Learn.reference(m.formula, T);
      return value == null ? null : { value, url: Learn.url(m.formula), naturalProxy: true };
    }
    if (!reference(m)) return null;
    const [id, a, b, c, d, e] = record,
      t = T / 1000;
    return {
      value: a + b * t + c * t * t + d * t ** 3 + e / (t * t),
      url: 'https://webbook.nist.gov/cgi/cbook.cgi?ID=C' + id + '&Mask=1&Type=JANAFG&Table=on',
      naturalProxy: false,
    };
  }
  function learn(setup, fit = null, show = setup.study.revealed) {
    const { T, pressure } = setup.study.options;
    const model = setup.arms[0].model;
    // The pair must share the same excluded family and the same coefficients.
    const f = fit || setup.fit || Learn.fit(model);
    if (f.heldOut !== model.formula || f.trainedOn.includes(model.formula))
      throw Error('目标物质已进入训练集');
    setup.fit = f;
    const compareArm = ({ model: m }) => {
      const { selection, prediction } = Learn.review(m, f, T, pressure, false);
      const spectrum = Learn.correct(m, f.beta);
      const row = (t) => {
        const field = M.Law.state(m, t).cp;
        const learned = M.Law.state({ ...m, spectrum }, t).cp;
        const guarded = M.Law.state({ ...m, spectrum: selection.spectrum }, t).cp;
        const actual = show ? (cpReference(m, t)?.value ?? null) : null;
        return {
          T: t,
          field,
          learned,
          guarded,
          actual,
          fieldError: actual == null ? null : field - actual,
          learnedError: actual == null ? null : learned - actual,
          guardedError: actual == null ? null : guarded - actual,
        };
      };
      const reference = show ? cpReference(m, 700) : null;
      const rows = reference ? Learn.grid.map(row) : [];
      return {
        label: m.label,
        selection,
        gas: prediction,
        current: row(T),
        rows,
        summary: Learn.guardScore(rows),
        source: reference?.url ?? null,
        naturalProxy: reference?.naturalProxy ?? null,
      };
    };
    const [A, B] = setup.arms.map(compareArm);
    return { heldOut: f.heldOut, trainedOn: f.trainedOn, beta: f.beta, training: f.training, A, B };
  }
  function describe(tape) {
    const reportRow = report(tape, undefined, true);
    const { A, B, shift, edited, until, options } = reportRow;
    return [
      '同位素对照 · ' +
        A.label +
        ' / ' +
        B.label +
        '。同一势能面、同一平衡几何，各注入 ' +
        options.work +
        ' eV，统计至第 ' +
        until +
        ' 步。' +
        (edited == null ? '' : '第 ' + edited + ' 步有人为干预，后续数据已隔离。'),
      '模式波数预计变化 ' +
        shift.nuPct.toFixed(3) +
        '%。' +
        (shift.measuredPct == null
          ? '完整周期还不足。'
          : '从逐步坐标测得变化 ' + shift.measuredPct.toFixed(3) + '%。') +
        (reportRow.selected.ambiguous ? '模式混合或简并，单一编号的对应不唯一。' : ''),
      options.T +
        ' K 干燥理想气体的摩尔热容差为 ' +
        shift.cp.toFixed(4) +
        ' J/(mol·K)，声速变化 ' +
        shift.soundPct.toFixed(3) +
        '%。' +
        '这是模型推算，未模拟凝结或固体晶格。',
      ...(reportRow.followup ? [reportRow.followup.finding + reportRow.followup.reason] : []),
      ...reportRow.devices.map((device) => {
        const row = device.rows.at(-1);
        return (
          '同位素气缸 ' +
          device.A +
          ' / ' +
          device.B +
          ' · ' +
          row.seconds.toFixed(2) +
          ' s 时 B−A 行程差 ' +
          row.deltaMm.toFixed(4) +
          ' mm，做功差 ' +
          row.deltaJ.toFixed(5) +
          ' J。' +
          (device.edits.length ? '装缸后存在另一次干预。' : '')
        );
      }),
      ...(reportRow.learning
        ? [
            '学习时整组排除 ' +
              reportRow.learning.heldOut +
              '，包括两份同位素样本。' +
              (reportRow.learning.B.summary.points
                ? 'B 组验证加权热容六点平均绝对误差为 ' +
                  reportRow.learning.B.summary.guarded.toFixed(4) +
                  ' J/(mol·K)。'
                : '尚无已揭示的 B 组热容对照。'),
          ]
        : []),
    ];
  }
  function report(tape, show = tape.page.isotopeStudy?.revealed, preview = false) {
    const setup = readPage(tape.page);
    if (!setup) throw Error('请先创建同位素对照');
    const observation = trace(tape);
    return {
      ...summarize(setup, observation, show),
      sample: setup.study.sample,
      rows: observation.rows,
      devices: G.twins(tape.now).map((pair) => G.twinTrace(tape, pair, preview ? 120 : null)),
      learning: setup.study.trained ? learn(setup, null, show) : null,
    };
  }
  // Numeric columns only. The same writer is used for player exports and the
  // reproducible reference files, with a fixed precision for the latter.
  function csv(record, device = false, digits = 12) {
    const data = device
      ? [
          [
            'step',
            's',
            'T_A_K',
            'T_B_K',
            'P_A_kPa',
            'P_B_kPa',
            'x_A_m',
            'x_B_m',
            'W_A_J',
            'W_B_J',
            'dT_K',
            'dP_kPa',
            'dx_mm',
            'dW_J',
          ],
          ...record.rows.map(({ frame, seconds, A, B, deltaK, deltaKPa, deltaMm, deltaJ }) => [
            frame,
            seconds,
            A.T,
            B.T,
            A.pressure,
            B.pressure,
            A.x,
            B.x,
            A.work,
            B.work,
            deltaK,
            deltaKPa,
            deltaMm,
            deltaJ,
          ]),
        ]
      : [
          ['step', 'fs', 'q_A_Angstrom', 'q_B_Angstrom'],
          ...record.rows.map((v) => [v.frame, v.fs, v.A, v.B]),
        ];
    return (
      data
        .map((row, i) =>
          row
            .map((v) => (i === 0 ? v : Number.isFinite(v) ? Number(v.toFixed(digits)) : ''))
            .join(','),
        )
        .join('\n') + '\n'
    );
  }
  function run(sample, options, show = false, train = false, device = null) {
    const setup = prepare(sample, options);
    const w = setup.w;
    const rows = [samplePoint(w, setup.arms)];
    for (let i = 0; i < setup.study.options.stop; i++)
      rows.push(samplePoint(D.step(w), setup.arms));
    const learning = train ? learn(setup, null, show) : null;
    const devices = [];
    if (device !== null) {
      const { source = 'field', observeSteps = 60, ...args } = device;
      if (!Number.isInteger(observeSteps) || observeSteps < 1 || observeSteps > 120)
        throw Error('气缸观察步数须为 1 至 120');
      setup.study.trained = train;
      G.installTwins(
        w,
        setup,
        {
          T: Math.max(200, Math.min(1000, setup.study.options.T)),
          outside: Math.min(1000, setup.study.options.pressure),
          ...args,
        },
        source,
      );
      const pair = G.twins(w)[0];
      const data = [G.twinRow(w, pair)];
      for (let i = 0; i < observeSteps; i++) data.push(G.twinRow(D.step(w), pair));
      devices.push({ ...pair, rows: data, edits: [], convention: 'B - A' });
    }
    return {
      ...summarize(setup, { rows, edited: null }, show),
      sample: setup.study.sample,
      rows,
      learning,
      devices,
    };
  }
  return {
    format,
    version,
    defaults,
    describe,
    learn,
    cpReference,
    controls,
    suggest,
    substitute,
    match,
    prepare,
    point,
    samplePoint,
    measure,
    recover,
    recoverPage,
    readPage,
    trace,
    compare,
    followup,
    summarize,
    report,
    csv,
    run,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveIsotope;
