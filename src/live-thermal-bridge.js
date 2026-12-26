'use strict';
// Copy the spectrum once, then evolve every cell with its own macroscopic clock.
// Subsequent edits to the original molecule do not rewrite previously sampled gas.
const LiveThermalBridge = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const L = node ? require('./live-chemistry-lab.js') : LiveChemistryLab;
  const M = node ? require('./live-modes.js') : LiveModes;
  const T = node ? require('./live-transfer.js') : LiveTransfer;
  const defaults = { T: 700, amount: 20, outside: 101.325, mass: 22, volume: 0.6 };
  const ranges = {
    T: [200, 1000],
    amount: [1, 40],
    outside: [0, 1000],
    mass: [0.5, 500],
    volume: [0.5, 5],
  };
  function sample(model, fit = null, guarded = false) {
    if (fit && (model.formula !== fit.heldOut || fit.trainedOn.includes(model.formula)))
      throw Error('训练集必须排除当前物质');
    const selection = fit && guarded ? T.guard(model, fit) : null;
    return {
      version: 1,
      ids: [...model.ids],
      frame: model.frame,
      kinds: [...model.kinds],
      ...(model.nuclides ? { nuclides: model.nuclides.slice() } : {}),
      formula: model.formula,
      molar: model.molar,
      linear: model.linear,
      raw: model.spectrum.slice(),
      spectrum: selection
        ? selection.spectrum.slice()
        : fit
          ? T.correct(model, fit.beta)
          : model.spectrum.slice(),
      ...(selection ? { guardWeight: selection.weight } : {}),
      source: fit ? 'learned' : 'field',
      trainedOn: fit ? fit.trainedOn.slice() : [],
    };
  }
  // Reserve the whole travel lane rather than spawning the load in a wall.
  function slots(w, count) {
    const G = D.macro.geometry,
      obstacles = w.bodies
        .filter(
          (o) => D.macro.isBody(o) || (['board', 'plane'].includes(o.k) && o.solid !== 'pass'),
        )
        .map(G.shape);
    const cells = w.bodies.filter((o) => o.k === 'cell');
    for (const z of [0.85, 2.4, 4, 5.6])
      for (const x of [-1.25, 2.45, -4.95]) {
        const result = [];
        for (const y of [-1.78, 1.78, -3.3, 3.3, -4.82, 4.82]) {
          if (
            cells.some(
              (c) => Math.abs(c.x - x) < 3.6 && Math.abs(c.y - y) < 1.22 && Math.abs(c.z - z) < 1.2,
            )
          )
            continue;
          const guard = G.shape({
            k: 'box',
            x: x + 2.1,
            y,
            z,
            length: 2.02,
            width: 0.64,
            height: 0.64,
            rx: 0,
            ry: 0,
            a: 0,
          });
          if (obstacles.some((o) => G.contacts(guard, o).length)) continue;
          result.push({ x, y, z });
          if (result.length === count) return result;
        }
      }
    throw Error('没有可用的气缸行程，请先移动障碍物');
  }
  function install(w, model, options = {}, fit = null, guarded = false) {
    if (!M.sameSample(w, model)) throw Error('分子已改变，请重新计算频谱');
    const gases = [sample(model)];
    if (fit) gases.push(sample(model, fit, guarded));
    return putCells(w, gases, options);
  }
  function sourceName(g) {
    if (g.calibrationPair) return g.isotopeArm === 'A' ? '校准前' : '校准后';
    if (g.source === 'field') return g.fittedField ? '已校准' : '原始';
    return g.guardWeight != null ? '验证加权' : '学习';
  }
  function putCells(w, gases, options) {
    const v = { ...defaults, ...options };
    if (
      !Object.entries(ranges).every(
        ([key, [min, max]]) => Number.isFinite(v[key]) && v[key] >= min && v[key] <= max,
      )
    )
      throw Error('检查温度、气量、外压、初始体积和负载范围');
    const count = gases.length;
    if (w.bodies.length + 2 * count > 48) throw Error('本页剩余对象空间不足，双缸需要四个位置');
    const trial = structuredClone(w),
      points = slots(trial, count);
    if (!D.macro.enable(trial))
      throw Error('旧式微观碰撞球与宏观气缸不兼容，请在新页放入分子再取样');
    if (!w.macro) trial.macro.gravity = 0;
    const installed = points.map((point, i) => {
      const gas = gases[i];
      const c = D.add(trial, 'cell', {
        ...point,
        volume: v.volume,
        target: v.volume,
        feed: gas.ids[0],
        amount: v.amount,
        temperature: v.T,
        water: 0,
        intake: false,
        spectralGas: gas,
      });
      const b = D.add(trial, 'ball', {
        ...point,
        x: point.x + 1.6,
        radius: 0.245,
        massKg: v.mass,
        vx: 0,
        vy: 0,
        vz: 0,
      });
      D.pneumatics.connect(trial, c.id, b.id, {
        mode: 'adiabatic',
        outside: v.outside,
        area: 8,
        base: v.volume,
        arm: 1.6,
        stroke: 1.1,
        damping: 20,
      });
      D.metric(
        trial,
        'spectrum',
        (gas.isotopeArm ? gas.isotopeArm + ' · ' : '') +
          L.sub(D.chemistry.Nu.sampleName(gas)) +
          ' · ' +
          sourceName(gas) +
          '频谱 → 气室 ' +
          c.id,
        c,
        { gas, load: b.id, options: { ...v } },
      );
      return { cell: c.id, load: b.id, source: gas.source };
    });
    for (const [i, p] of installed.entries())
      D.byId(trial, p.cell).spectralGas.peer = installed[1 - i]?.cell ?? 0;
    Object.assign(w, trial);
    return installed;
  }
  // Compare two frozen isotope spectra without changing the pressure law.
  // Every chamber owns its spectrum, including when a user edits the source.
  function installTwins(w, setup, options = {}, method = 'field') {
    if (!['field', 'learned', 'guarded', 'calibration'].includes(method))
      throw Error('请选择频谱来源');
    const { arms, study } = setup;
    if (arms.length !== 2 || arms[0].model.formula !== arms[1].model.formula)
      throw Error('需要同一组同位素样本');
    if (method === 'field' && setup.calibration?.fit?.transfer?.liveControl) method = 'calibration';
    if (method === 'calibration') {
      if (!setup.calibration) throw Error('请先进行光谱校准');
      const before = setup.calibration.base.arms[1].model,
        after = arms[1].model;
      if (
        before.formula !== after.formula ||
        before.kinds.join() !== after.kinds.join() ||
        before.nuclides.join() !== after.nuclides.join() ||
        before.ids.join() !== after.ids.join()
      )
        throw Error('校准前后必须使用同一 B 样本');
      return putCells(
        w,
        [before, after].map((model, i) => ({
          ...sample(model),
          calibrationPair: true,
          isotopeArm: i ? 'B' : 'A',
          ...(i ? { fittedField: true } : {}),
        })),
        options,
      );
    }
    if (method !== 'field' && !study.trained) throw Error('请先运行跨物质学习');
    const input = method !== 'field' && setup.calibration ? setup.calibration.base.arms : arms;
    const fit = method === 'field' ? null : setup.fit || T.fit(input[0].model);
    if (fit) setup.fit = fit;
    const gases = input.map(({ model }, i) => ({
      ...sample(model, fit, method === 'guarded'),
      isotopeArm: i ? 'B' : 'A',
      ...(setup.calibration && !fit ? { fittedField: true } : {}),
    }));
    return putCells(w, gases, options);
  }
  function twins(w) {
    const pairs = D.pneumatics.pairs(w);
    const results = [];
    for (const a of pairs) {
      const first = a.c.spectralGas;
      if (first?.isotopeArm !== 'A') continue;
      const b = pairs.find((p) => p.c.id === M.Law.peer(a.c));
      const second = b?.c.spectralGas;
      if (
        second?.isotopeArm !== 'B' ||
        M.Law.peer(b.c) !== a.c.id ||
        M.Law.installedAt(a.c) !== M.Law.installedAt(b.c) ||
        first.source !== second.source ||
        first.guardWeight !== second.guardWeight ||
        first.calibrationPair !== second.calibrationPair ||
        (first.calibrationPair
          ? first.nuclides.join() !== second.nuclides.join() ||
            first.ids.join() !== second.ids.join() ||
            first.fittedField ||
            !second.fittedField
          : first.fittedField !== second.fittedField) ||
        first.formula !== second.formula ||
        first.kinds.join() !== second.kinds.join()
      )
        continue;
      results.push({
        A: a.c.id,
        B: b.c.id,
        first: (first.calibrationPair ? '前 · ' : '') + D.chemistry.Nu.sampleName(first),
        second: (first.calibrationPair ? '后 · ' : '') + D.chemistry.Nu.sampleName(second),
        from: M.Law.installedAt(a.c),
        method: first.calibrationPair
          ? 'calibration'
          : first.guardWeight == null
            ? first.source
            : 'guarded',
      });
    }
    return results.sort((a, b) => b.from - a.from || b.A - a.A);
  }
  function twinRow(w, pair) {
    if (w.frame < pair.from) return null;
    const a = D.byId(w, pair.A),
      b = D.byId(w, pair.B);
    if (
      a?.spectralGas?.isotopeArm !== 'A' ||
      b?.spectralGas?.isotopeArm !== 'B' ||
      M.Law.peer(a) !== b.id ||
      M.Law.peer(b) !== a.id ||
      M.Law.installedAt(a) !== pair.from ||
      M.Law.installedAt(b) !== pair.from
    )
      return null;
    const sensor = (c) => {
      const load = D.pneumatics.link(w, c.id);
      if (!load) return null;
      return {
        T: D.pneumatics.temperature(c),
        pressure: D.gas(c).pressure,
        x: load.x,
        work: load.gasWork,
        volume: c.volume,
      };
    };
    const A = sensor(a),
      B = sensor(b);
    if (!A || !B) return null;
    return {
      frame: w.frame,
      seconds: (w.frame - pair.from) * D.macro.dt,
      A,
      B,
      deltaK: B.T - A.T,
      deltaKPa: B.pressure - A.pressure,
      deltaJ: B.work - A.work,
      deltaMm: (B.x - A.x) * 1000,
    };
  }
  // Peaks retain the sign, the step, and the time. A short preview can
  // only claim a peak within its own window, never over the full history.
  function peaks(rows) {
    if (!rows.length) return null;
    const peak = (key) => {
      const max = rows.reduce((best, r) => (Math.abs(r[key]) > Math.abs(best[key]) ? r : best));
      return { frame: max.frame, seconds: max.seconds, value: max[key] };
    };
    return {
      start: rows[0].frame,
      end: rows.at(-1).frame,
      deltaMm: peak('deltaMm'),
      deltaJ: peak('deltaJ'),
      deltaK: peak('deltaK'),
      deltaKPa: peak('deltaKPa'),
    };
  }
  function twinTrace(tape, pair = twins(tape.now)[0], limit = null) {
    if (!pair) return null;
    const end = tape.now.frame;
    const from = limit == null ? pair.from : Math.max(pair.from, end - limit + 1);
    const rows = [];
    for (let i = from; i <= end; i++) {
      if (!tape.states[i]) {
        rows.length = 0;
        for (const state of tape.history(end)) {
          if (state.frame < from) continue;
          const value = twinRow(state, pair);
          if (value) rows.push(value);
        }
        break;
      }
      const value = twinRow(tape.states[i], pair);
      if (value) rows.push(value);
    }
    const edits = tape.page.edits
      .filter((e) => e.state.frame > pair.from && e.state.frame <= end)
      .map((e) => e.state.frame);
    return { ...pair, rows, edits, peaks: peaks(rows), convention: 'B - A' };
  }
  function readings(w) {
    return D.pneumatics
      .pairs(w)
      .filter((p) => p.c.spectralGas)
      .map((p) => {
        const r = D.pneumatics.read(p);
        return {
          cell: r.cell,
          load: r.load,
          formula: r.substance,
          source: r.source,
          at: w.frame,
          seconds: (w.frame - M.Law.installedAt(p.c)) * D.macro.dt,
          T: r.temperature,
          volume: r.volume,
          pressure: r.pressure,
          cp: r.thermal.cp,
          gamma: r.thermal.gamma,
          sound: r.thermal.sound,
          density: r.thermal.density,
          bulk: r.thermal.bulk,
          x: r.x,
          v: r.speed,
          force: r.force,
          work: r.gasWork,
          net: r.work,
          amount: p.c.amount,
          mode: r.mode,
        };
      });
  }
  // A comparison belongs to a particular simultaneous sampling, not to two
  // adjacent cards in the UI. A later single cylinder does not hide the pair.
  function comparisonPair(w, selected) {
    const ports = D.pneumatics.pairs(w);
    const pairs = [];
    for (const { s, c } of ports) {
      const gas = c.spectralGas;
      if (gas?.source !== 'learned') continue;
      const ref = ports.find((o) => o.c.id === M.Law.peer(c));
      const a = ref?.c.spectralGas;
      if (
        a?.source !== 'field' ||
        M.Law.peer(ref.c) !== c.id ||
        M.Law.installedAt(ref.c) !== M.Law.installedAt(c) ||
        a.frame !== gas.frame ||
        a.formula !== gas.formula ||
        a.nuclides?.join() !== gas.nuclides?.join() ||
        a.ids.join() !== gas.ids.join() ||
        a.raw.join() !== gas.raw.join()
      )
        continue;
      pairs.push({
        field: ref.c.id,
        learned: c.id,
        from: M.Law.installedAt(c),
        formula: gas.formula,
        targeted: [ref.c.id, c.id, ref.s.load, s.load].includes(selected),
      });
    }
    pairs.sort((a, b) => b.from - a.from || b.field - a.field);
    return pairs.find((p) => p.targeted) || pairs[0] || null;
  }
  function difference(w, pair) {
    if (!pair || w.frame < pair.from) return null;
    const first = D.byId(w, pair.field),
      second = D.byId(w, pair.learned);
    const a = D.pneumatics.link(w, pair.field),
      b = D.pneumatics.link(w, pair.learned);
    if (
      !a ||
      !b ||
      first?.spectralGas?.source !== 'field' ||
      second?.spectralGas?.source !== 'learned' ||
      M.Law.peer(first) !== second.id ||
      M.Law.peer(second) !== first.id ||
      M.Law.installedAt(first) !== pair.from ||
      M.Law.installedAt(second) !== pair.from
    )
      return null;
    const fieldK = D.pneumatics.temperature(first),
      learnedK = D.pneumatics.temperature(second);
    return {
      frame: w.frame,
      seconds: (w.frame - pair.from) * D.macro.dt,
      fieldK,
      learnedK,
      deltaK: learnedK - fieldK,
      deltaMm: (b.x - a.x) * 1000,
      deltaJ: b.gasWork - a.gasWork,
      deltaKPa: D.gas(second).pressure - D.gas(first).pressure,
    };
  }
  function pairedTrace(tape, selected) {
    const pair = comparisonPair(tape.now, selected);
    if (!pair) return null;
    const { field, learned, from, formula } = pair;
    const rows = [];
    for (const state of tape.history(tape.now.frame)) {
      const row = difference(state, pair);
      if (row) rows.push(row);
    }
    return { field, learned, from, formula, convention: 'learned - field', rows };
  }
  const saved = new WeakMap();
  function restore(study, end) {
    if (
      !study ||
      study.version !== 1 ||
      study.sample?.frame > end ||
      study.sample?.atoms?.length > 12 ||
      typeof study.trained !== 'boolean' ||
      typeof study.revealed !== 'boolean' ||
      (study.revealed && !study.trained) ||
      !Number.isFinite(study.T) ||
      study.T < 200 ||
      study.T > 1000 ||
      !Number.isFinite(study.pressure) ||
      study.pressure < 0 ||
      study.pressure > 1000
    )
      throw Error('分子推演参数或记录时刻无效');
    const { sample, group } = L.read(study.sample);
    const measured = T.measurements(study.measured, group.formula);
    if (!study.trained && measured.length) throw Error('未训练记录不应绑定测量表');
    return {
      version: 1,
      sample,
      measured,
      trained: study.trained,
      revealed: study.revealed,
      T: study.T,
      pressure: study.pressure,
    };
  }
  function recall(study) {
    if (!saved.has(study)) {
      const { sample } = L.read(study.sample);
      const isolated = D.blank();
      isolated.frame = sample.frame;
      isolated.bodies = sample.atoms;
      D.chemistry.configure(isolated, sample.settings);
      isolated.chem.edges = sample.edges;
      if (sample.reaction) D.chemistry.react(isolated, sample.reaction);
      const modes = M.calculate(isolated, sample.atoms[0].id);
      saved.set(study, { modes, fit: study.trained ? T.fit(modes, study.measured) : null });
    }
    return saved.get(study);
  }
  function record(sample, modes, fit, revealed, Tgas, pressure) {
    const value = {
      version: 1,
      sample,
      measured: fit?.measured || [],
      trained: !!fit,
      revealed: !!fit && revealed,
      T: Tgas,
      pressure,
    };
    saved.set(value, { modes, fit });
    return value;
  }
  function results(w, study) {
    const { modes, fit } = recall(study);
    const { T: Tgas, pressure, revealed } = study;
    const prediction = fit
      ? T.predict(modes, fit, Tgas, pressure)
      : { field: M.Law.read(modes, Tgas, pressure) };
    const evaluation = fit && revealed ? T.grid.map((t) => T.compare(modes, fit, t)) : [];
    return {
      version: 'world-lab/spectrum-1',
      study,
      modes,
      fit,
      prediction,
      evaluation,
      validation: fit ? T.review(modes, fit, Tgas, pressure, revealed) : null,
      summary: T.score(evaluation),
      spectralCheck: fit && revealed ? T.spectralCheck(modes, fit) : null,
      reference: revealed && modes.confirmed ? T.reference(modes.formula, Tgas) : null,
      source: revealed && modes.confirmed ? T.url(modes.formula) : null,
      cells: readings(w),
    };
  }
  function report(w, id, Tgas = 700, pressure = 101.325, learn = true, show = true, measured = []) {
    if (!learn && measured.length) throw Error('请开启学习再传入测量点');
    const modes = M.calculate(w, id),
      fit = learn ? T.fit(modes, measured) : null;
    return results(w, record(L.specimen(w, id), modes, fit, show, Tgas, pressure));
  }
  function describe(w, study) {
    const data = results(w, study),
      p = data.prediction,
      r = data.summary;
    const rows = [
      data.modes.label +
        ' · 第 ' +
        data.modes.frame +
        ' 步取样。' +
        data.modes.modes.length +
        ' 个振动模式，' +
        p.field.T +
        ' K 时原始定压摩尔热容 ' +
        p.field.cp.toFixed(4) +
        ' J/(mol·K)，干气体声速 ' +
        p.field.sound.toFixed(2) +
        ' m/s。',
    ];
    if (data.fit)
      rows.push(
        '训练物质 ' +
          data.fit.trainedOn.join('、') +
          '。整种排除 ' +
          data.fit.heldOut +
          '，学习预测热容 ' +
          p.learned.cp.toFixed(4) +
          ' J/(mol·K)。' +
          (data.prediction.outside ? '超出训练范围。' : ''),
      );
    if (p.variation?.length) {
      const v = p.variation.map((x) => x.cp);
      rows.push(
        '其中 ' +
          data.fit.measured.length +
          ' 个训练点来自用户。逐一再移除一种训练物质，预测值从 ' +
          Math.min(...v).toFixed(4) +
          ' 到 ' +
          Math.max(...v).toFixed(4) +
          ' J/(mol·K)。此范围只描述样本敏感性。',
      );
    }
    if (data.reference != null)
      rows.push('NIST 气相热容 ' + data.reference.toFixed(4) + ' J/(mol·K)。' + data.source);
    if (r.points)
      rows.push(
        '六个温度点的平均绝对误差，原始 ' +
          r.field.toFixed(4) +
          '，学习 ' +
          r.learned.toFixed(4) +
          ' J/(mol·K)。学习结果改善 ' +
          r.wins +
          '/' +
          r.points +
          '。',
      );
    if (data.spectralCheck) {
      const { fundamental, harmonic, source } = data.spectralCheck;
      const compare = (r) => r.field.toFixed(2) + ' → ' + r.learned.toFixed(2) + ' cm⁻¹';
      rows.push(
        '振动波数按升序比较。相对基频的平均绝对偏差 ' +
          compare(fundamental) +
          (harmonic ? '，相对谐振参考 ' + compare(harmonic) : '，缺少谐振参考') +
          '。热容训练未使用此表。' +
          source,
      );
    }
    return rows;
  }
  return {
    defaults,
    ranges,
    sample,
    install,
    installTwins,
    twins,
    twinRow,
    peaks,
    sourceName,
    twinTrace,
    readings,
    comparisonPair,
    difference,
    pairedTrace,
    report,
    restore,
    recall,
    record,
    results,
    describe,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveThermalBridge;
