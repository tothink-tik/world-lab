'use strict';
// Fit the parameters of the live potential. No force or displayed trajectory is
// prescribed by a band. Training receives a parent sample, never the B arm.
const LiveCalibration = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const L = node ? require('./live-chemistry-lab.js') : LiveChemistryLab;
  const M = node ? require('./live-modes.js') : LiveModes;
  const T = node ? require('./live-transfer.js') : LiveTransfer;
  const Field = node ? require('./live-field-transfer.js') : LiveFieldTransfer;
  const Q = D.chemistry,
    Nu = Q.Nu;
  const cccb = (id) => 'https://cccbdb.nist.gov/exp2x.asp?casno=' + id + '&charge=0';
  const book = (id, mask) => 'https://webbook.nist.gov/cgi/cbook.cgi?ID=C' + id + '&Mask=' + mask;
  // Sorted fundamentals in cm^-1. Repeated entries are physical degeneracies.
  // Keep the three hydrogen harmonic constants separate from fundamentals.
  const deuterated = {
    HDO: [cccb(14940637), [1402, 2727, 3707]],
    'D₂O': [cccb(7789200), [1178, 2671, 2788]],
    'ND₃': [cccb(13550497), [748, 1191, 1191, 2420, 2564, 2564]],
    'CD₄': [book(558203, 800), [996, 996, 996, 1092, 1092, 2109, 2259, 2259, 2259]],
  };
  function parent(formula, kind) {
    if (kind === 'harmonic' && formula === 'H2')
      return { kind, bands: [4401.213], source: book(1333740, 1000) };
    return T.bands(formula, kind);
  }
  function bands(m, kind) {
    if (!m.parentGas || !m.nuclides || !['harmonic', 'fundamental'].includes(kind)) return null;
    let count = 0;
    for (const [i, n] of m.nuclides.entries()) {
      if (n === Nu.light(m.kinds[i])) continue;
      if (n !== 2 || m.kinds[i] !== 'h') return null;
      count++;
    }
    let r;
    if (!count) r = parent(m.formula, kind);
    else if (kind === 'harmonic' && m.formula === 'H2')
      r = {
        kind,
        bands: [count === 1 ? 3813.15 : 3115.5],
        source: book(count === 1 ? 13983205 : 7782390, 1000),
      };
    else if (kind === 'fundamental') {
      const label = Nu.sampleName(m);
      const entry = deuterated[label];
      if (entry) r = { kind, bands: entry[1].slice(), source: entry[0] };
    }
    if (!r || r.bands.length !== m.spectrum.length) return null;
    const cp298 = m.formula === 'H2O' && kind === 'fundamental' ? [33.6, null, 34.26][count] : null;
    return { ...r, cp298 };
  }
  function parse(text) {
    const clean = text.trim();
    if (!clean || clean.length > 1024) throw Error('请按升序填写完整光谱，单位 cm⁻¹');
    return clean.split(/\s*[,，;；]\s*|\s+/u).map((token) => {
      if (!/^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(token))
        throw Error('波数须为数字，请检查空项和单位');
      return Number(token);
    });
  }
  const defaults = (formula) => ({
    source: 'light',
    kind: formula === 'H2' ? 'harmonic' : 'fundamental',
    vary: 'joint',
  });
  function controls(opts, formula) {
    if (
      !opts ||
      typeof opts !== 'object' ||
      Array.isArray(opts) ||
      Object.keys(opts).some(
        (k) =>
          ![
            'source',
            'kind',
            'vary',
            'bands',
            ...(opts.source === 'transfer' ? ['pool', 'omit', 'data', 'spin'] : []),
          ].includes(k),
      )
    )
      throw Error('未知光谱校准参数');
    const cfg = { ...defaults(formula), ...opts };
    if (
      !['light', 'others', 'custom', 'transfer'].includes(cfg.source) ||
      !['fundamental', 'harmonic'].includes(cfg.kind) ||
      !['depth', 'bend', 'joint'].includes(cfg.vary)
    )
      throw Error('光谱校准选项无效');
    if (Object.hasOwn(cfg, 'spin') && (!Number.isInteger(cfg.spin) || cfg.spin < 0 || cfg.spin > 4))
      throw Error('自旋输入为 0 自动选择或指定多重度 1 至 4');
    if (cfg.source === 'custom') {
      cfg.bands = measured(cfg.bands);
    } else if (Object.hasOwn(cfg, 'bands')) throw Error('只有自填光谱可以传入波数');
    if (cfg.source === 'transfer') Object.assign(cfg, Field.controls(cfg, formula, measured));
    return cfg;
  }
  function measured(b) {
    if (
      !Array.isArray(b) ||
      !b.length ||
      b.length > 31 ||
      Array.from(b).some(
        (v, i) => !Number.isFinite(v) || v < 1 || v > 20000 || (i > 0 && v < b[i - 1]),
      )
    )
      throw Error('自填光谱须在 1–20000 cm⁻¹ 之间并按升序排列，简并项需重复填写');
    return b.slice();
  }
  const standards = new Map();
  function* specimen(formula) {
    if (!standards.has(formula)) {
      const w = L.scene(T.standards[formula]);
      for (let i = 1; i <= 180; i++) {
        D.step(w);
        if (i % 30 === 0) yield { stage: 'build', formula, step: i };
      }
      const raw = L.specimen(w, w.bodies[0].id);
      const { group } = L.read(raw);
      if (!L.gasMatch(group) || group.formula !== formula)
        throw Error('训练物质没有形成指定的连接');
      standards.set(formula, raw);
    }
    return standards.get(formula);
  }
  // Remove all tags, motion and inter-fragment forces before evaluating any
  // residual. Every trial relaxes and differentiates the actual energy again.
  function fixture(raw, formula, ref) {
    const w = D.blank();
    Q.configure(w, { ...raw.settings, drag: 0 });
    if (raw.reaction) Q.react(w, raw.reaction);
    const atoms = raw.atoms.map((a) => ({ ...a, nuclide: Nu.light(a.k), vx: 0, vy: 0, vz: 0 }));
    const id = L.place(w, { ...raw, atoms }, { x: 0, y: 0, z: 1.4 });
    return { w, id, formula, ref };
  }
  function* fixtures(sample, group, cfg) {
    const { formula } = group;
    if (cfg.source !== 'others') {
      const ref =
        cfg.source === 'custom'
          ? { bands: cfg.bands, source: null }
          : L.parentGasMatch(group)
            ? parent(formula, cfg.kind)
            : null;
      if (!ref) throw Error('该轻样本没有同口径谱线，请更换口径、跨物质拟合或自填');
      return [fixture(sample, formula, ref)];
    }
    const pool = [];
    for (const name of Object.keys(T.standards)) {
      if (name === formula) continue;
      const ref = parent(name, cfg.kind);
      if (!ref) continue;
      const standard = yield* specimen(name);
      // Use the player's global depth and bend as the common starting point.
      // Leave each calibration standard's geometry and interaction law intact.
      pool.push(
        fixture(
          {
            ...standard,
            settings: {
              ...standard.settings,
              depth: sample.settings.depth,
              bend: sample.settings.bend,
            },
          },
          name,
          ref,
        ),
      );
    }
    if (!pool.length) throw Error('没有可用的跨物质光谱训练集');
    return pool;
  }
  const dot = (x, y) => x.reduce((s, v, i) => s + v * y[i], 0);
  // Residuals have equal weight per molecule, then equal weight per mode.
  function* evaluate(pool, params) {
    const residual = [],
      spectra = [];
    for (const { w, id, ref, formula } of pool) {
      Q.configure(w, params);
      const m = M.calculate(w, id);
      if (m.formula !== formula || m.spectrum.length !== ref.bands.length)
        throw Error(
          formula + ' 需要 ' + m.spectrum.length + ' 条波数，收到 ' + ref.bands.length + ' 条',
        );
      const weight = 1 / Math.sqrt(ref.bands.length * pool.length);
      spectra.push(m.spectrum.slice());
      for (const [i, nu] of m.spectrum.entries()) {
        if (!(nu > 0 && Number.isFinite(nu))) throw Error('出现不稳定振动模式');
        residual.push(weight * Math.log(nu / ref.bands[i]));
      }
      yield { stage: 'solve', formula };
    }
    return { residual, spectra, loss: Math.sqrt(dot(residual, residual)) };
  }
  const limits = { depth: 3, bend: 4 };
  // Damped Gauss-Newton in log parameter space. Finite-difference columns
  // include geometric relaxation, angular coupling and any reactive terms.
  function* fitTask(raw, options = {}) {
    const { sample, group } = L.read(raw);
    const cfg = controls(options, group.formula);
    const { depth, bend } = sample.settings;
    const original = { depth, bend };
    if (!(depth > 0)) throw Error('需要正的势阱深度');
    if (cfg.source === 'transfer')
      return yield* Field.fitTask(group, cfg, original, fitTask, sample);
    const pool = yield* fixtures(sample, group, cfg);
    const angular = pool.some((f) => f.w.bodies.length > 2);
    if (cfg.vary === 'bend' && !angular) throw Error('双原子没有弯曲自由度，请改为拟合势阱深度');
    const keys = cfg.vary === 'joint' ? (angular ? ['depth', 'bend'] : ['depth']) : [cfg.vary];
    if (angular && !(bend > 0)) throw Error('请先设置正的弯曲刚度');
    let params = { ...original },
      current = yield* evaluate(pool, params);
    const initial = current;
    const history = [{ ...params, loss: current.loss }];
    let reason = 'limit';
    for (let step = 1; step <= 8; step++) {
      yield { stage: 'iteration', step, loss: current.loss };
      if (current.loss < 1e-8) {
        reason = 'residual';
        break;
      }
      const columns = [];
      for (const key of keys) {
        const h = params[key] * Math.exp(0.001) > limits[key] ? -0.001 : 0.001;
        const next = yield* evaluate(pool, { ...params, [key]: params[key] * Math.exp(h) });
        columns.push(next.residual.map((v, i) => (v - current.residual[i]) / h));
      }
      const [x, y] = columns;
      const ridge = 1e-6;
      const a = dot(x, x) + ridge,
        b = y ? dot(x, y) : 0,
        c = y ? dot(y, y) + ridge : 1;
      const u = -dot(x, current.residual),
        v = y ? -dot(y, current.residual) : 0,
        det = a * c - b * b;
      const delta = [(c * u - b * v) / det, (a * v - b * u) / det].slice(0, keys.length);
      const norm = Math.max(...delta.map(Math.abs));
      if (!Number.isFinite(norm)) throw Error('参数校准未收敛');
      if (norm < 2e-6) {
        reason = 'stationary';
        break;
      }
      let accepted = false;
      for (let back = 0; back < 7; back++) {
        const scale = Math.min(1, 0.55 / norm) * 2 ** -back;
        const trial = { ...params };
        for (const [i, key] of keys.entries())
          trial[key] = Math.min(
            limits[key],
            Math.max(Math.min(0.02, original[key]), params[key] * Math.exp(delta[i] * scale)),
          );
        if (keys.every((k) => trial[k] === params[k])) break;
        const next = yield* evaluate(pool, trial);
        if (next.loss + 1e-10 >= current.loss) continue;
        current = next;
        params = trial;
        history.push({ ...params, loss: current.loss });
        accepted = true;
        break;
      }
      if (!accepted) {
        reason = 'noImprovement';
        break;
      }
    }
    return {
      request: cfg,
      formula: group.formula,
      keys,
      original,
      params,
      history,
      reason,
      training: pool.map(({ formula, ref }, i) => ({
        formula,
        url: ref.source,
        bands: ref.bands.slice(),
        before: initial.spectra[i],
        after: current.spectra[i],
      })),
    };
  }
  function fit(raw, options) {
    const steps = fitTask(raw, options);
    let r;
    do {
      r = steps.next();
    } while (!r.done);
    return r.value;
  }
  return { defaults, bands, parse, measured, controls, fitTask, fit, geometry: Field.geometry };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveCalibration;
