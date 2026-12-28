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
  const C = node ? require('./live-calibration.js') : LiveCalibration;
  const Heat = node ? require('./live-calorimetry.js') : LiveCalorimetry;
  const E = node ? require('./live-electric.js') : LiveElectric;
  const Electronic = node ? require('./live-electronic.js') : LiveElectronic;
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
  // Only save original input + request. The two fitted coefficients, reference
  // data and time series are derived again when opening an imported notebook.
  function* prepareTask(
    raw,
    options = {},
    calibration = null,
    radialModel = 'bondOrder',
    refine = false,
  ) {
    if (typeof refine !== 'boolean') throw Error('精算开关必须为布尔值');
    if (calibration === null) return pair(raw, options);
    const { sample } = L.read(raw);
    if (Object.hasOwn(calibration, 'spin')) sample.settings = Q.withoutSurface(sample.settings);
    const cfg = controls(options);
    validate(sample.atoms, cfg.target === undefined ? suggest(sample.atoms) : cfg.target);
    const fit = yield* C.fitTask(sample, calibration);
    const input = { ...sample, settings: { ...sample.settings, ...fit.params } };
    const target = cfg.target ?? suggest(sample.atoms);
    const split = !!fit.transfer && target.every((n, i) => n === Nu.light(sample.atoms[i].k));
    if (fit.transfer) fit.transfer.liveControl = split;
    let base, quantum;
    if (fit.request.spin !== undefined) {
      base = pair(sample, cfg);
      quantum = yield* Electronic.surface(
        sample,
        base.arms[0].model,
        fit.request.spin,
        input.settings.depth,
        radialModel === 'bondOrder',
      );
      if (quantum.scan?.optimum) {
        const { site, optimum, umbrella } = quantum.scan;
        const { joint, arms, lengths } = quantum.scan;
        if (joint) {
          const first = sample.atoms[arms[0]].k < sample.atoms[arms[1]].k ? 0 : 1;
          const scale = (i) => joint.lengths[i] / lengths[i];
          Object.assign(input.settings, {
            armA: scale(first),
            armB: scale(1 - first),
            mixA: joint.coupling[first],
            mixB: joint.coupling[1 - first],
            mixAB: joint.coupling[2],
          });
        }
        Object.assign(input.settings, {
          site,
          stateAngle: optimum,
          stateK: quantum.scan.stiffness ?? 6,
          umbrella,
        });
      }
    }
    const control = split
      ? { ...fit.original, ...(sample.settings.site ? { savedSurface: true } : {}) }
      : null;
    const setup = pair(input, cfg, control);
    if (quantum)
      setup.electronic = yield* Electronic.atRest(quantum, setup.arms[1].model, false, refine);
    const { study, arms } = setup;
    study.sample = sample;
    study.calibration = fit.request;
    // The radial restraint changes both the Hessian and the initial positions.
    // Persist the choice of force model, never a fitted geometry or a result.
    if (quantum) study.radialModel = radialModel;
    // Identify the same B vibration in the unmodified potential. Do not
    // assume that frequency order is invariant under changes of stiffness.
    base ??= pair(sample, study.options);
    const modes = match(arms[1].model.modes, base.arms[1].model.modes);
    const mapping = modes[arms[1].index];
    if (mapping.j !== base.arms[1].index) {
      const mode = base.matched.find((m) => m.j === mapping.j).i;
      base = pair(sample, { ...study.options, mode });
    }
    setup.calibration = { fit, base, mapping, modes };
    if (fit.transfer) {
      const skipped = fit.request.omit;
      const model = base.arms[0].model;
      if (
        Object.keys(Learn.standards).filter((f) => f !== model.formula && !skipped.includes(f))
          .length >= 2
      ) {
        const task = Learn.fitTask(model, [], skipped);
        while (true) {
          const r = task.next();
          if (r.done) {
            setup.fit = r.value;
            break;
          }
          yield { stage: 'thermal', ...r.value };
        }
      }
      const current = arms[1].model;
      const cp = (m) => M.Law.state(m, study.options.T).cp;
      // Re-solve the physical B specimen after omitting each donor in turn.
      // These are sensitivity checks, not independent reference observations.
      setup.heldBack = [];
      for (const d of fit.transfer.donors) {
        const p = d.omitted;
        let without = current;
        if (p.depth !== fit.params.depth || p.bend !== fit.params.bend) {
          const f = D.blank();
          Q.configure(f, { ...input.settings, ...p, drag: 0 });
          if (sample.reaction) Q.react(f, sample.reaction);
          const atoms = sample.atoms.map((a, i) => ({
            ...a,
            nuclide: study.options.target[i],
            vx: 0,
            vy: 0,
            vz: 0,
          }));
          const id = L.place(f, { ...sample, atoms }, { x: 0, y: 0, z: 1.4 });
          without = M.calculate(f, id);
        }
        setup.heldBack.push({
          formula: d.formula,
          spectrum: without.spectrum.slice(),
          linear: without.linear,
        });
        d.cpWithout = cp(without);
        d.deltaCp = d.cpWithout - cp(current);
        yield { stage: 'sensitivity', formula: d.formula };
      }
      study.heating = Heat.defaults(study.options);
      study.probe = E.defaults();
      if (refine && quantum) study.probe.refine = true;
      probes.set(setup, { model: yield* E.prepareTask(setup) });
    }
    return setup;
  }
  const probes = new WeakMap();
  function probe(setup, query = setup.study.probe, show = setup.study.revealed) {
    const p = probes.get(setup);
    if (!p) throw Error('电学推演需要结构迁移实验');
    const heat = heating(setup, undefined, show);
    // Validate before any cache lookup: NaN, null and sparse slots must
    // never alias a legitimate field value after serialization.
    const input = E.controls(
      query,
      p.model.basis.map((x) => x.formula),
      !!setup.electronic,
    );
    const key = JSON.stringify([input, !!show]);
    if (key !== p.key || p.heat !== heat) {
      const legacy = E.predict(
        p.model,
        input,
        heat,
        Electronic.allowed(setup, show),
        !!setup.electronic,
      );
      p.result = setup.electronic
        ? Electronic.predict(p.model, setup.electronic, legacy, show)
        : legacy;
      p.key = key;
      p.heat = heat;
    }
    return p.result;
  }
  function snapshotTask(w, setup) {
    if (!setup.electronic) throw Error('请先开启电子态分析');
    return Electronic.snapshotTask(w, setup, probes.get(setup).model, probe(setup));
  }
  function setProbe(setup, query) {
    const result = probe(setup, query);
    setup.study.probe = structuredClone(result.request);
    return result;
  }
  const heaters = new WeakMap();
  function heating(setup, query = setup.study.heating, show = setup.study.revealed) {
    show = Electronic.allowed(setup, show);
    let heat = heaters.get(setup);
    if (!heat || heat.fit !== setup.fit) {
      heat = { model: Heat.prepare(setup), fit: setup.fit };
      heaters.set(setup, heat);
    }
    const input = Heat.controls(query);
    const id = JSON.stringify([input, !!show]);
    if (id !== heat.key) {
      heat.last = Heat.predict(heat.model, input, !!show);
      heat.key = id;
    }
    return heat.last;
  }
  function setHeating(setup, query) {
    const value = heating(setup, query);
    setup.study.heating = { ...value.request };
    return value;
  }
  function prepare(raw, options = {}, calibration = null, refine = false) {
    return complete(prepareTask(raw, options, calibration, 'bondOrder', refine));
  }
  function complete(it) {
    let result;
    do {
      result = it.next();
    } while (!result.done);
    return result.value;
  }
  function pair(raw, options, control = null) {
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
    if (control) w.chem.control = { ids: atoms.map((_, i) => a + i), ...control };
    const initial = control ? M.calculate(w, a).minimum.x : equilibrium;
    const b = insert(target, Math.max(...atoms.map((x) => Math.abs(x.x))) * 2 + 8);
    const xs = equilibrium.filter((_, i) => i % 3 === 0);
    const gap =
      2.12 * Math.max(...Object.values(Q.channels).map((c) => c.r0)) * sample.settings.scale + 0.8;
    const separation = control
      ? Math.max(...initial.filter((_, i) => i % 3 === 0)) -
        center(initial, 0) +
        center(equilibrium, 0) -
        Math.min(...xs) +
        gap
      : Math.max(...xs) - Math.min(...xs) + gap;
    for (const [j, start] of [a, b].entries()) {
      const coords = j ? equilibrium : initial;
      const shift = [(j - 0.5) * separation, 0, 1.4].map((x, k) => x - center(coords, k));
      coords.forEach((x, i) => {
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
  // A separate copy integrates the original B, one step per observed step.
  // Cache only its current state and scalar projection. Never run ahead of the
  // visible world or include a future observation after a rewind or edit.
  const controlsBySetup = new WeakMap();
  function baseline(setup, rows) {
    if (!setup.calibration) return;
    if (setup.calibration.fit.transfer?.liveControl) {
      for (const row of rows) row.B0 = row.A;
      return;
    }
    const base = setup.calibration.base;
    let track = controlsBySetup.get(setup);
    if (!track) {
      track = { w: structuredClone(base.w), values: [point(base.w, base.arms[1])] };
      controlsBySetup.set(setup, track);
    }
    for (const row of rows) {
      while (track.w.frame < row.frame) track.values.push(point(D.step(track.w), base.arms[1]));
      row.B0 = track.values[row.frame];
    }
  }
  const cache = new WeakMap();
  // Pages keep inputs only. Imported labels and measurements cannot replace
  // either the force calculation or the observed trace.
  function checkStudy(study) {
    if (
      study?.format !== format ||
      typeof study.revealed !== 'boolean' ||
      typeof study.trained !== 'boolean' ||
      !study.options ||
      !Array.isArray(study.options.target) ||
      !Number.isInteger(study.options.mode)
    )
      throw Error('同位素实验记录格式无效');
  }
  // The browser may yield to the same Worker used when creating a study.
  // Never restore from a saved result or trust caller-provided predictions.
  function* recoverTask(study) {
    checkStudy(study);
    // v0.26 pages have no model marker. Their initial state must still match
    // the original two-restraint solve, subject to all the usual checks.
    if (
      Object.hasOwn(study, 'radialModel') &&
      (!['bondOrder', 'both'].includes(study.radialModel) ||
        !Object.hasOwn(study.calibration ?? {}, 'spin'))
    )
      throw Error('未知的键长约束模型');
    const result = yield* prepareTask(
      study.sample,
      study.options,
      study.calibration,
      study.radialModel ?? 'both',
      study.probe?.refine ?? study.probe?.singlet === 'cluster',
    );
    if (Object.hasOwn(study, 'heating')) setHeating(result, study.heating);
    if (Object.hasOwn(study, 'probe')) setProbe(result, study.probe);
    if (Object.hasOwn(study, 'observedB')) setObservation(result, study.observedB);
    result.study.revealed = study.revealed;
    result.study.trained = study.trained;
    return result;
  }
  function recover(study) {
    return complete(recoverTask(study));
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
  // Finite differences amplify the last digits of an electronic energy.
  // On V8 builds the same dual-basis scan can differ by ~4e-7 eV in
  // curvature. Compare only regenerated terms at their solver precision.
  // Do not change the saved state, the global comparator, or the tolerance
  // on coordinates, operator input, topology, or subsequent interventions.
  function sameSurface(saved, computed, scan) {
    if (!scan?.optimum || !saved?.settings || !computed?.settings) return same(saved, computed);
    const epsilon = { stateAngle: 2e-7, stateK: 2e-6, umbrella: 2e-6 };
    if (scan.joint) Object.assign(epsilon, { mixA: 5e-8, mixB: 5e-8, mixAB: 5e-8 });
    const settings = { ...saved.settings };
    for (const [key, limit] of Object.entries(epsilon)) {
      const a = settings[key],
        b = computed.settings[key];
      if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) < limit) settings[key] = b;
    }
    return same({ ...saved, settings }, computed);
  }
  function recoverPage(page) {
    return complete(recoverPageTask(page));
  }
  function* recoverPageTask(page) {
    const result = yield* recoverTask(page.isotopeStudy);
    return bindPage(page, result);
  }
  // A just-computed local result may be adopted exactly once on launch.
  // Imports still run recoverTask. Never accept a serialized solver cache.
  function bindPage(page, result) {
    if (result.electronic && !probes.has(result)) throw Error('缺少本地电子态求解结果');
    const start = page.edits[0].state;
    if (
      start.frame !== 0 ||
      start.bodies.length !== result.w.bodies.length ||
      !sameSurface(start.chem, result.w.chem, result.electronic?.scan) ||
      ['rules', 'bodies', 'triggers'].some((k) => !same(start[k], result.w[k]))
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
  // Reproduce the *inputs*, never copy a rendered frame or a result trace.
  // Share immutable fits, but isolate the study, probe cache and timeline.
  const trialField = Object.freeze([0.015, 0.019, 0.012]);
  const trialLength = 650;
  function fieldTrial(source, target, name = '电场复验') {
    const N = node ? require('./live-notebook.js') : LiveNotebook;
    const origin = readPage(source);
    if (!origin?.electronic) throw Error('需要先计算电子态');
    const page = N.page(name, source.edits[0].state);
    const setup = { ...origin, study: structuredClone(origin.study) };
    probes.set(setup, { model: probes.get(origin).model });
    const reading = setProbe(setup, { ...setup.study.probe, field: trialField.slice() });
    bindPage(page, setup);
    page.structureTab = 'isotope';
    page.level = 'atom';
    page.rate = 2;
    page.selected = setup.arms[target === 'A' ? 0 : 1].model.ids[0];
    page.macroStarter = source.macroStarter;
    if (source.camera) page.camera = structuredClone(source.camera);
    const tape = new N.Tape(page);
    tape.advance();
    const label = { A: '仅 A', B: '仅 B', both: '同向', opposed: '反向' }[target];
    tape.change('三轴场复验 · ' + label, (w) => {
      const timer = w.triggers.find((t) => t.when === 'clock' && t.action === 'pause');
      if (!timer) throw Error('缺少实验计时器');
      timer.at = w.frame + trialLength;
      Electronic.drive(w, setup, reading, null, target);
    });
    return page;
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
    baseline(setup, rows);
    const data = { rows, edited };
    if (end === setup.study.options.stop) {
      rows.forEach(Object.freeze);
      Object.freeze(rows);
      windows.set(tape, { setup, edits: p.edits, end, data: Object.freeze(data) });
    }
    return data;
  }
  // Scoring uses a matching isotopologue and a single type of band.
  function reference(model, kind = model.formula === 'H2' ? 'harmonic' : 'fundamental') {
    return C.bands(model, kind);
  }
  function compare(model, kind) {
    const row = reference(model, kind);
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
  // Player observations are scored only after preparation and separately
  // from built-in references. They never enter the objective, motion or gas.
  function setObservation(setup, values) {
    if (!setup?.calibration) throw Error('实测对照需要先进行光谱校准');
    if (values === null) {
      delete setup.study.observedB;
      return;
    }
    const clean = C.measured(values);
    const n = setup.arms[1].model.spectrum.length;
    if (clean.length !== n)
      throw Error('B 样本需要 ' + n + ' 条谱线，收到 ' + clean.length + ' 条');
    setup.study.observedB = clean;
  }
  // Compare like with like. Error summaries use sorted bands, not an
  // assignment of spectroscopic symmetry. An identical B is a repeat.
  function calibrationSummary(setup, rows, b, show) {
    const { fit, base, mapping } = setup.calibration;
    const arm = base.arms[1],
      m = arm.model,
      after = setup.arms[1].model;
    const { T } = setup.study.options;
    const sameMass = after.nuclides.every((n, i) => n === Nu.light(after.kinds[i]));
    const ref = b.reference;
    const err = (spectrum, values = ref.bands) =>
      spectrum.reduce((s, v, i) => s + Math.abs(v - values[i]), 0) / spectrum.length;
    const observed = show && setup.study.observedB;
    const cp = show ? cpReference(after, T) : null;
    const original = M.Law.state(m, T);
    const beforeCp = original.cp,
      afterCp = b.gas.cp;
    // Translational and rotational terms cancel for identical composition
    // and geometry class. Compare matched eigenspaces, not sorted ranks.
    const contributions = setup.calibration.modes.map(({ i, j, overlap, ambiguous }) => {
      const before = original.vibrational[j],
        after = b.gas.vibrational[i];
      return {
        beforeMode: j,
        afterMode: i,
        overlap,
        ambiguous,
        before,
        after,
        delta: after - before,
      };
    });
    const residual = afterCp - beforeCp - contributions.reduce((s, row) => s + row.delta, 0);
    const comparison = show ? cpReference(after, 700) : null;
    const series = comparison
      ? Learn.grid.map((t) => ({
          T: t,
          before: M.Law.state(m, t).cp,
          after: M.Law.state(after, t).cp,
          actual: cpReference(after, t).value,
        }))
      : [];
    const mae = (k) =>
      series.length
        ? series.reduce((s, r) => s + Math.abs(r[k] - r.actual), 0) / series.length
        : null;
    return {
      ...fit,
      ...(fit.transfer ? { geometry: C.geometry(setup.study.sample, after, show) } : {}),
      role:
        fit.request.source === 'custom'
          ? 'unverified'
          : ['others', 'transfer'].includes(fit.request.source)
            ? 'family'
            : sameMass
              ? 'repeat'
              : 'isotope',
      baselineMode: arm.index,
      baselineLightMode: base.study.options.mode,
      overlap: mapping.overlap,
      ambiguous: mapping.ambiguous,
      measurement: measure(rows, 'B0'),
      before: m.spectrum.slice(),
      after: after.spectrum.slice(),
      ...(observed
        ? {
            external: {
              source: 'player',
              bands: observed.slice(),
              maeBefore: err(m.spectrum, observed),
              maeAfter: err(after.spectrum, observed),
            },
          }
        : {}),
      maeBefore: ref ? err(m.spectrum) : null,
      maeAfter: ref ? err(after.spectrum) : null,
      cp: {
        T,
        before: beforeCp,
        after: afterCp,
        contributions,
        residual,
        reference: cp?.value ?? null,
        url: comparison?.url ?? null,
        naturalProxy: comparison?.naturalProxy ?? null,
        series,
        maeBefore: mae('before'),
        maeAfter: mae('after'),
      },
    };
  }
  function heatCSV(report, digits = 10) {
    const c = report.calibration;
    if (!c) throw Error('请先完成光谱校准');
    const m = c.cp;
    const temps = [...new Set([m.T, ...m.series.map((x) => x.T)])].sort((a, b) => a - b);
    const lines = temps.map((t) => {
      const row = t === m.T ? { ...m, actual: m.reference } : m.series.find((x) => x.T === t);
      const b = report.learning?.B;
      const learn = t === m.T ? b?.current : b?.rows.find((x) => x.T === t);
      return [t, row.before, row.after, row.actual, learn?.learned, learn?.guarded]
        .map((x) => (Number.isFinite(x) ? Number(x.toFixed(digits)) : ''))
        .join(',');
    });
    return (
      ['T_K,Cp_before,Cp_calibrated,Cp_reference,Cp_learned,Cp_guarded', ...lines].join('\n') + '\n'
    );
  }
  function calibrationCSV(row, digits = 10) {
    const c = row.calibration;
    if (!c) throw Error('请先完成光谱校准');
    const headers = [
      'rank',
      'before_cm-1',
      'after_cm-1',
      'reference_cm-1',
      'before_error_pct',
      'after_error_pct',
      ...(c.external ? ['player_cm-1', 'before_player_error_pct', 'after_player_error_pct'] : []),
    ];
    const lines = c.before.map((v, i) => {
      const ref = row.B.reference?.bands[i],
        user = c.external?.bands[i];
      return [
        i + 1,
        v,
        c.after[i],
        ref,
        ref ? pct(v, ref) : null,
        ref ? pct(c.after[i], ref) : null,
        ...(user ? [user, pct(v, user), pct(c.after[i], user)] : []),
      ]
        .map((x) => (Number.isFinite(x) ? Number(x.toFixed(digits)) : ''))
        .join(',');
    });
    return [headers.join(','), ...lines].join('\n') + '\n';
  }
  function summarize(setup, observation, show = setup.study.revealed) {
    const { study, arms, matched } = setup;
    const ground = Electronic.allowed(setup, show);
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
        reference: ground ? compare(m, study.calibration?.kind) : null,
      };
    });
    const [a, b] = data;
    return {
      version,
      options: study.options,
      sourceFrame: study.sample.frame,
      ...(setup.calibration
        ? { calibration: calibrationSummary(setup, observation.rows, b, ground) }
        : {}),
      ...(study.heating ? { heating: heating(setup, study.heating, show) } : {}),
      ...(study.probe ? { electric: probe(setup, study.probe, show) } : {}),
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
  const cpReference = Heat.reference;
  function learn(setup, fit = null, show = setup.study.revealed) {
    show = Electronic.allowed(setup, show);
    const { T, pressure } = setup.study.options;
    // Parallel estimates. The thermal learner was trained on original
    // potentials. Stacking that correction on a fitted field would count
    // part of the frequency shift twice and would break the holdout.
    const input = setup.calibration?.base || setup;
    const model = input.arms[0].model;
    // The pair must share the same excluded family and the same coefficients.
    const omitted = setup.study.calibration?.omit ?? [];
    const f = fit || setup.fit || Learn.fit(model, [], omitted);
    if (f.trainedOn.some((x) => omitted.includes(x))) throw Error('热容训练集包含已移除物质');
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
    const [A, B] = input.arms.map(compareArm);
    return { heldOut: f.heldOut, trainedOn: f.trainedOn, beta: f.beta, training: f.training, A, B };
  }
  function describeCalibration(r) {
    const c = r.calibration;
    const dominant = c.cp.contributions.reduce((best, x) =>
      Math.abs(x.delta) > Math.abs(best.delta) ? x : best,
    );
    const what = {
      family: '整组排除 ' + c.formula,
      isotope: '只拟合轻同位素',
      repeat: '同质量复验',
      unverified: '自填数据，来源待核',
    }[c.role];
    return [
      '在 ' +
        c.cp.T +
        ' K，B 的振动热容变化合计 ' +
        (c.cp.after - c.cp.before).toFixed(5) +
        ' J/(mol·K)。' +
        (Math.abs(dominant.delta) < 1e-7
          ? '各模式贡献接近不变。'
          : dominant.ambiguous
            ? '最显著的模式存在混合或简并，贡献归属不唯一。'
            : '其中模式 ' +
              (dominant.beforeMode + 1) +
              ' → ' +
              (dominant.afterMode + 1) +
              ' 贡献 ' +
              dominant.delta.toFixed(5) +
              ' J/(mol·K)。'),
      ...(c.external
        ? [
            '玩家提供的 B 光谱仅作独立展示，来源未验证。平均绝对误差 ' +
              c.external.maeBefore.toFixed(3) +
              ' → ' +
              c.external.maeAfter.toFixed(3) +
              ' cm⁻¹。',
          ]
        : []),
      ...(c.cp.series.length
        ? [
            'B 样本在 500–1000 K 的六点热容平均绝对误差为 ' +
              c.cp.maeBefore.toFixed(4) +
              ' → ' +
              c.cp.maeAfter.toFixed(4) +
              ' J/(mol·K)。' +
              (r.learning ? '热容学习以原参数为起点，独立对照。' : ''),
          ]
        : []),
      '光谱校准 · ' +
        what +
        '，' +
        (c.request.kind === 'harmonic' ? '谐振常数' : '基频等效') +
        '。势阱深度 ' +
        c.original.depth.toFixed(4) +
        ' → ' +
        c.params.depth.toFixed(4) +
        '，弯曲刚度 ' +
        c.original.bend.toFixed(4) +
        ' → ' +
        c.params.bend.toFixed(4) +
        '。',
      'B 样本 ' +
        r.B.label +
        '。' +
        (c.maeBefore === null
          ? '没有已揭示的同口径参考值。'
          : '全谱平均绝对误差 ' +
            c.maeBefore.toFixed(2) +
            ' → ' +
            c.maeAfter.toFixed(2) +
            ' cm⁻¹。') +
        (c.measurement.nu && r.B.measurement.nu
          ? '原参数和校准后的轨迹波数分别为 ' +
            c.measurement.nu.toFixed(2) +
            ' 和 ' +
            r.B.measurement.nu.toFixed(2) +
            ' cm⁻¹。'
          : '当前周期不足。') +
        (c.ambiguous ? '振型混合或简并，无法唯一指认。' : ''),
    ];
  }
  function describeProbe(e) {
    const { measurement: m, learning: l, reference: r, gas: g } = e;
    const show = (v, units) => (v == null ? '暂无可靠值' : v.toFixed(5) + ' ' + units);
    return [
      ...Electronic.describe(e),
      '紧束缚探针固定 B 的平衡几何，零场偶极矩 ' +
        show(e.field?.dipole, 'D') +
        '，当前场诱导分量 ' +
        show(e.field?.magnitude, 'D') +
        '。' +
        (e.field?.open ? '存在部分占据轨道。' : ''),
      '紧束缚平均极化率体积，原始 ' +
        show(m?.alpha, 'Å³') +
        '，用 ' +
        l.rows.length +
        ' 种其他物质学习后 ' +
        show(l.trained?.predicted, 'Å³') +
        '。' +
        (r
          ? '可匹配的表值为 ' + show(r.alpha, 'Å³') + '，永久偶极矩为 ' + show(r.dipole, 'D') + '。'
          : '未使用目标表值。'),
      (e.electronic ? '定压过程采用电子态面板的极化率。' : '') +
        '定压过程的相对介电常数只估计诱导电子贡献，' +
        (g.initial != null && g.final != null
          ? g.initial.toFixed(8) + ' → ' + g.final.toFixed(8)
          : '缺少适用的极化率') +
        '。不含永久偶极取向效应。',
    ];
  }
  function describeField(trace) {
    if (!trace) return [];
    const { last: b, first, rows } = trace;
    const single = (arm, sample) =>
      arm +
      ' 组外场 · ' +
      sample.field.map((x) => x.toFixed(5)).join(' / ') +
      ' V/Å。外场势能 ' +
      sample.energy.toExponential(4) +
      ' eV，较同初态无场对照的原子 RMS 位移 ' +
      sample.rms.toExponential(4) +
      ' Å。' +
      (sample.electronic
        ? '实时响应 · 永久偶极 ' +
          Math.hypot(...sample.permanent).toFixed(6) +
          ' D，诱导偶极 ' +
          Math.hypot(...sample.induced).toFixed(6) +
          ' D，平均极化率 ' +
          sample.electronic.tensorMean.toFixed(6) +
          ' Å³，' +
          sample.electronic.electrons +
          ' 个价电子。' +
          (sample.electronic.surface.within ? '' : '采用局部近似或拟合域外延伸。')
        : '');
    if (!b.partner) return [single(b.target === 'A' ? 'A' : 'B', b)];
    // Work only with the visible segment. A rewind or a change of field
    // must not import the old branch's maximum into the new summary.
    const gap = (r) => r.rms - r.partner.rms;
    const peak = rows.reduce((a, r) => (Math.abs(gap(r)) > Math.abs(gap(a)) ? r : a));
    const elapsed = (r) => ((r.frame - first) * D.DT).toFixed(1);
    const title =
      b.field.every((v) => v === 0) && !b.wave
        ? '零场'
        : b.target === 'opposed'
          ? '反向场'
          : '同向场';
    return [
      '双组' +
        title +
        (b.wave ? (b.wave.kind === 'pulse' ? '单脉冲' : '余弦调制') : '') +
        ' · 第 ' +
        first +
        ' 至 ' +
        b.frame +
        ' 步，已对照 ' +
        elapsed(b) +
        ' fs。总外场势能 ' +
        (b.energy + b.partner.energy).toExponential(4) +
        ' eV。',
      single('A', b.partner),
      single('B', b),
      Math.abs(gap(peak)) < 1e-16
        ? '本段两组相对各自无场副本的 RMS 位移重合。'
        : '末帧 RMS 位移差 B − A 为 ' +
          gap(b).toExponential(4) +
          ' Å。差值绝对值峰值为 ' +
          Math.abs(gap(peak)).toExponential(4) +
          ' Å，首次出现在本段第 ' +
          elapsed(peak) +
          ' fs（场景第 ' +
          peak.frame +
          ' 步）。',
    ];
  }
  function describe(tape) {
    const reportRow = report(tape, undefined, true);
    const { A, B, shift, edited, until, options, heating: heat } = reportRow;
    const transfer = reportRow.calibration?.transfer;
    const split = transfer?.liveControl;
    return [
      ...describeField(reportRow.externalField ? Electronic.driveTrace(tape) : null),
      (split ? '受力对照 · ' : '同位素对照 · ') +
        A.label +
        ' / ' +
        B.label +
        (split
          ? '。A 保留原分子内力参数，B 使用迁移参数。质量相同，各注入 '
          : '。同一势能面、同一平衡几何，各注入 ') +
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
      ...(reportRow.calibration ? describeCalibration(reportRow) : []),
      ...(reportRow.calibration?.geometry?.note ? [reportRow.calibration.geometry.note] : []),
      ...(heat
        ? [
            '结构迁移排除 ' +
              heat.meta.formula +
              ' 及其同位素。' +
              transfer.donors.length +
              ' 种光谱中，' +
              transfer.donors.filter((d) => d.angleWeight + d.stretchWeight > 0).length +
              ' 种有直接权重。' +
              (heat.meta.outside ? '热容涉及结构或条件外推。' : '') +
              (heat.outside ? '温度超出验证区间。' : ''),
            (heat.meta.recommended === 'field'
              ? '建议先用结构迁移。同类热容训练集没有更少振动模式的样本，同模式数的样本不足两种。'
              : '建议先用联合估计。') + '建议只看训练覆盖，揭示后也不更换路径。',
            '定压推演 · ' +
              heat.request.mmol +
              ' mmol，' +
              heat.request.pressure +
              ' kPa，从 ' +
              heat.request.initial +
              ' K 开始。' +
              (heat.request.heat != null
                ? '吸热 ' + heat.request.heat.toFixed(4) + ' J。'
                : '指定终温 ' + heat.request.endT.toFixed(4) + ' K。') +
              ['raw', 'field', 'learned', 'reference']
                .flatMap((k, i) => {
                  const r = heat.end[k];
                  return r
                    ? [
                        ['原参数', '结构迁移', '联合估计', '气相参考换算'][i] +
                          '得到 ' +
                          r.endT.toFixed(3) +
                          ' K、' +
                          r.heat.toFixed(3) +
                          ' J，膨胀功 ' +
                          r.work.toFixed(4) +
                          ' J。',
                      ]
                    : [];
                })
                .join(''),
            ...(heat.summary
              ? [
                  '六个温点的热容平均绝对误差分别为 ' +
                    ['raw', 'field', 'learned']
                      .map((k) => heat.summary.cp[k].toFixed(4))
                      .join('、') +
                    ' J/(mol·K)，顺序为原参数、结构迁移和联合估计。焓变、熵变与参考终温共用热容数据。',
                ]
              : []),
          ]
        : []),
      ...(reportRow.electric ? describeProbe(reportRow.electric) : []),
      ...(reportRow.followup ? [reportRow.followup.finding + reportRow.followup.reason] : []),
      ...reportRow.devices.map((device) => {
        const row = device.rows.at(-1);
        return (
          (device.method === 'calibration' ? '同一 B 样本校准前后双缸 ' : '同位素气缸 ') +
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
      ...(tape.now.chem?.drive ? { externalField: Electronic.driveTrace(tape)?.last ?? null } : {}),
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
          [
            'step',
            'fs',
            'q_A_Angstrom',
            'q_B_Angstrom',
            ...(record.rows[0] && Object.hasOwn(record.rows[0], 'B0')
              ? ['q_B_original_Angstrom']
              : []),
          ],
          ...record.rows.map((v) => [
            v.frame,
            v.fs,
            v.A,
            v.B,
            ...(Object.hasOwn(v, 'B0') ? [v.B0] : []),
          ]),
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
  function run(
    sample,
    options,
    show = false,
    train = false,
    device = null,
    calibration = null,
    observedB = undefined,
    heatRequest = undefined,
    probeRequest = undefined,
    driveStart = undefined,
    driveTarget = 'B',
    driveWave = undefined,
  ) {
    const setup = prepare(
      sample,
      options,
      calibration,
      probeRequest?.refine ?? probeRequest?.singlet === 'cluster',
    );
    if (observedB !== undefined) setObservation(setup, observedB);
    if (heatRequest !== undefined) setHeating(setup, heatRequest);
    if (probeRequest !== undefined) setProbe(setup, probeRequest);
    const w = setup.w;
    const rows = [samplePoint(w, setup.arms)];
    const motion = [];
    let driven;
    if (
      driveStart !== undefined &&
      (!setup.electronic ||
        !Number.isSafeInteger(driveStart) ||
        driveStart < 0 ||
        driveStart >= setup.study.options.stop)
    )
      throw Error('施力起点需要电子态，且在 0 至 stop − 1 步之间');
    for (let i = 0; i < setup.study.options.stop; i++) {
      if (i === driveStart) {
        driven = structuredClone(w);
        Electronic.drive(driven, setup, probe(setup), null, driveTarget);
        if (driveWave) Q.Motion.program(driven, driveWave.kind, driveWave.durationFs);
        motion.push(Electronic.drivenRow(driven, w));
      }
      rows.push(samplePoint(D.step(w), setup.arms));
      if (driven) {
        const row = Electronic.drivenRow(D.step(driven), w);
        if (!row) throw Error('外场作用期间分子连接已改变，不能继续按原张量核对');
        motion.push(row);
      }
    }
    baseline(setup, rows);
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
      devices.push({ ...pair, rows: data, edits: [], peaks: G.peaks(data), convention: 'B - A' });
    }
    return {
      ...summarize(setup, { rows, edited: null }, show),
      sample: setup.study.sample,
      rows,
      ...(driven ? { motion: { start: driveStart, rows: motion } } : {}),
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
    heating,
    setHeating,
    probe,
    setProbe,
    snapshotTask,
    controls,
    suggest,
    substitute,
    match,
    prepareTask,
    prepare,
    calibrationCSV,
    heatCSV,
    setObservation,
    point,
    samplePoint,
    measure,
    checkStudy,
    recover,
    recoverPageTask,
    recoverPage,
    bindPage,
    fieldTrial,
    trialField,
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
