'use strict';
// Contact calibration adapter and continuous forecasts. Only the instrument
// adapter sees hidden material parameters. Reconstruction uses a masked seed.
const LiveChain = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const P = node ? require('./physics.js') : WorldPhysics;
  const N = node ? require('./live-notebook.js') : LiveNotebook;
  const Machine = node ? require('./live-machines.js') : LiveMachines;
  const Learner = node ? require('./live-chain-model.js') : LiveChainModel;
  const T = node ? require('./live-impact.js') : LiveImpact;
  const O = node ? require('./live-observations.js') : LiveObservations;
  const R = node ? require('./live-resolution.js') : LiveResolution;
  const Evidence = node ? require('./live-chain-evidence.js') : LiveChainEvidence;
  const M = D.macro,
    B = M.body,
    dt = M.dt;
  const version = 'world-lab/chain-1';
  const { norm, diff, xyz, inner, V, offset } = P;
  const isSurface = (o) => B.body(o) || o.k === 'plane' || o.k === 'board';
  const q = (x, step) => Math.max(0, +(Math.round(x / step) * step).toFixed(5));
  const { setup } = Learner;
  function scene() {
    const w = D.blank();
    D.macro.enable(w);
    const a = (22 * Math.PI) / 180,
      l = 3.15,
      h = 0.12,
      end = -1.28;
    const surface = P.V(end - (l / 2) * Math.cos(a), 0, (l / 2) * Math.sin(a));
    const n = P.V(Math.sin(a), 0, Math.cos(a)),
      i = P.V(Math.cos(a), 0, -Math.sin(a));
    const launch = P.offset(P.offset(surface, i, -l / 2 + 0.4), n, 0.345);
    D.add(w, 'ball', {
      ...launch,
      radius: 0.34,
      vx: 0.24,
      vz: -0.1,
      wy: 0.71,
      mu: 0.44,
      massKg: 2.8,
      rest: 0.62,
    });
    D.add(w, 'board', {
      ...P.offset(surface, n, -h / 2),
      length: l,
      width: 1.4,
      thickness: h,
      ry: 22,
      rest: 0.06,
      mu: 0.63,
    });
    D.add(w, 'plane', { x: 0, y: 0, z: 0, ry: 0, rest: 0.07, mu: 0.44, separate: 'allow' });
    const block = D.add(w, 'box', {
      x: -0.48,
      y: 0,
      z: 0.365,
      length: 0.68,
      width: 0.7,
      height: 0.73,
      massKg: 1.28,
      mu: 0.1,
      rest: 0.38,
    });
    const chassis = Machine.addVehicle(w, null, P.V(1.42, 0, 0), {
      speed: 0,
      limit: 0.045,
      mass: 1.35,
    });
    D.macro.coupling.connect(w, block.id, chassis.id, { length: 1.9, stiffness: 58, damping: 2.5 });
    const gate = D.add(w, 'timer', { x: 1.96, y: 0, z: 0.365, rad: 0.24, direction: 'positive' });
    const wall = D.add(w, 'plane', {
      x: 3.82,
      y: 0,
      z: 0.68,
      ry: 90,
      rest: 0.3,
      mu: 0.1,
      separate: 'allow',
    });
    w.triggers.push(
      {
        when: 'cross',
        at: 0,
        action: 'open',
        target: wall.id,
        source: gate.id,
        value: 0,
        done: false,
      },
      {
        when: 'cross',
        at: 0,
        action: 'motor',
        target: chassis.id,
        source: gate.id,
        value: 8,
        done: false,
      },
    );
    return w;
  }
  function suitable(w, span) {
    if (!w.macro || !w.bodies.some(B.body)) throw Error('请先放入宏观碰撞球、方块或车轮。');
    if (w.bodies.some((o) => o.held)) throw Error('请先放下正在拖动的对象。');
    if (!Number.isSafeInteger(span) || span < 1 || span > 360 || w.frame + span > 1e6)
      throw Error('预测步数应为 1 至 360 步，并处于场景时间范围内。');

    if (!M.valid(w)) throw Error('请检查连接、质量与材料参数。');
  }
  function calibrate(o, res) {
    const w = D.blank();
    M.enable(w);
    // Probe a copy of the surface with a unit reference sphere. The model
    // never receives the hidden coefficients or the original trajectory.
    const b = D.add(w, 'ball', { massKg: 1, radius: 0.25, rest: 1, mu: 1 });
    const p = D.add(w, 'plane', { x: 0, y: 0, z: 0, ry: 0, rest: o.rest, mu: o.mu });
    const read = (u) => {
      const t = 12 * u,
        r = T.probe(w, b, p, { u, t, s: 0, angle: 0 });
      return { n: q(r.n, res), loss: q(t - r.v, res) };
    };
    const observations = setup.speeds.map(read);
    return {
      id: o.id,
      normal: observations.map((o) => o.n),
      loss: observations.map((o) => o.loss),
      check: read(setup.check),
    };
  }
  function calibrateLink(s, res) {
    const read = (extension, rate) => {
      const a = { ...V(0, 0, 0), vx: 0, vy: 0, vz: 0 },
        b = { ...V(s.length + extension, 0, 0), vx: rate, vy: 0, vz: 0 };
      return q(M.coupling.read({ s, a, b }).load, res);
    };
    return {
      a: s.a,
      b: s.b,
      loads: setup.stretch.map((x) => read(x, 0)),
      drag: setup.rate.map((x) => read(0, x)),
      check: read(...setup.test),
    };
  }
  function scrub(source) {
    const seed = structuredClone(source);
    seed.events = [];
    seed.stop = false;
    delete seed.overflow;
    delete seed.eventLimit;
    delete seed.solverLimited;
    for (const o of seed.bodies) {
      delete o.stepReading;
      delete o.profile;
      delete o.material;
      if (isSurface(o)) o.mu = o.rest = 0;
    }
    for (const s of seed.springs || []) {
      s.stiffness = 1;
      s.damping = 0;
    }
    return seed;
  }
  // Reuse only the original observations for the same numbered contacts.
  // No new trials or hidden coefficients are queried in this mode.
  function transfer(w, old) {
    const source = restoreRun(old);
    const surfaces = new Map(source.raw.surfaces.map((s) => [s.id, s]));
    const requireKnown = (x) => {
      if (!x) throw Error('新接触对象或弹簧没有原始标定。请关闭沿用标定后再推演。');
      return x;
    };
    return {
      version: Learner.version,
      ...(source.raw.resolution !== undefined ? { resolution: source.raw.resolution } : {}),
      surfaces: w.bodies
        .filter(isSurface)
        .map((o) => requireKnown(D.byId(source.seed, o.id)?.k === o.k && surfaces.get(o.id))),
      springs: (w.springs || []).map((o) =>
        requireKnown(source.raw.springs.find((s) => s.a === o.a && s.b === o.b)),
      ),
    };
  }
  const profiles = Object.freeze(['fast', 'refined', 'audit']);
  function freeze(
    w,
    { span = 70, target, range = true, calibration = null, profile, resolution } = {},
  ) {
    const res = Learner.resolution({ resolution });
    if (calibration && resolution !== undefined && res !== Learner.resolution(calibration.raw))
      throw Error('沿用标定时分辨率必须和初次标定一致。');
    suitable(w, span);
    const m = N.snapshot(w);
    const id = B.body(D.byId(m, target)) ? target : m.bodies.find(B.body).id;
    const raw = calibration
      ? transfer(m, calibration)
      : {
          version: Learner.version,
          ...(resolution !== undefined ? { resolution } : {}),
          surfaces: m.bodies.filter(isSurface).map((o) => calibrate(o, res)),
          springs: (m.springs || []).map((s) => calibrateLink(s, res)),
        };
    const seed = scrub(m);
    return restoreRun({
      version,
      seed,
      raw,
      span,
      target: id,
      range,
      ...(profile !== undefined ? { profile } : {}),
      method: calibration ? 'reuse' : 'probes',
    });
  }
  function validateState(seed) {
    const page = N.page('核对预测初态');
    if (!seed.frame) page.edits = [];
    page.edits.push({ state: seed, action: '冻结时刻' });
    page.frame = page.end = seed.frame;
    N.validate(page);
  }
  function restoreRun(r) {
    const fail = () => {
      throw Error('冻结模型的初态、读数或对象编号不完整。');
    };
    if (
      r?.version !== version ||
      !r.seed ||
      !Number.isSafeInteger(r.seed.frame) ||
      r.seed.frame < 0 ||
      !Array.isArray(r.seed.bodies) ||
      r.seed.bodies.length > 48 ||
      typeof r.range !== 'boolean' ||
      !Array.isArray(r.raw?.surfaces) ||
      !Array.isArray(r.raw?.springs) ||
      r.raw.version !== Learner.version
    )
      fail();
    if (r.profile !== undefined && !profiles.includes(r.profile)) fail();
    if (r.method !== undefined && !['probes', 'reuse'].includes(r.method)) fail();
    const seed = scrub(r.seed);
    validateState(seed);
    suitable(seed, r.span);
    if (!B.body(D.byId(seed, r.target))) fail();
    const bodies = seed.bodies.filter(isSurface),
      links = seed.springs || [];
    if (bodies.length !== r.raw.surfaces.length || links.length !== r.raw.springs.length) fail();
    const finite = (x) => Number.isFinite(x) && x >= 0 && x <= 500;
    const read = (arr) => {
      if (!Array.isArray(arr) || arr.length !== 3 || !arr.every(finite)) fail();
      return arr.slice();
    };
    const surfaces = bodies.map(({ id }, i) => {
      const o = r.raw.surfaces[i];
      if (o?.id !== id || !finite(o.check?.n) || !finite(o.check.loss)) fail();
      return {
        id,
        normal: read(o.normal),
        loss: read(o.loss),
        check: { n: o.check.n, loss: o.check.loss },
      };
    });
    const springs = links.map(({ a, b }, i) => {
      const s = r.raw.springs[i];
      if (s?.a !== a || s.b !== b || !finite(s.check)) fail();
      return { a, b, loads: read(s.loads), drag: read(s.drag), check: s.check };
    });
    const raw = {
      version: Learner.version,
      ...(r.raw.resolution !== undefined ? { resolution: r.raw.resolution } : {}),
      surfaces,
      springs,
    };
    Learner.fit(raw);
    return {
      version,
      seed,
      raw,
      span: r.span,
      target: r.target,
      range: r.range,
      ...(r.profile !== undefined ? { profile: r.profile } : {}),
      method: r.method ?? 'probes',
    };
  }
  function compose(r, fit, band) {
    const world = structuredClone(r.seed);
    for (const p of fit.surfaces) {
      const o = D.byId(world, p.id);
      o.rest = p.e[band];
      o.mu = Math.min(o.k === 'plane' ? 1 : 2, p.mu[band]);
    }
    for (const [i, p] of fit.springs.entries()) {
      const s = world.springs[i];
      s.stiffness = p.k[band];
      s.damping = p.d[band];
    }
    return world;
  }
  function snapshot(world) {
    const bodies = world.bodies.filter(B.body).map((o) => ({
      k: o.k,
      id: o.id,
      massKg: o.massKg,
      ...xyz(o),
      vx: o.vx,
      vy: o.vy,
      vz: o.vz,
      wx: o.wx,
      wy: o.wy,
      wz: o.wz,
      radius: o.radius,
      rx: o.rx,
      ry: o.ry,
      a: o.a,
    }));
    if (
      bodies.some(
        (o) => ![o.x, o.y, o.z, o.vx, o.vy, o.vz, o.wx, o.wy, o.wz].every(Number.isFinite),
      )
    )
      throw Error('轨迹数值发散，请调整初态或缩短窗口。');
    return {
      frame: world.frame,
      bodies,
      cells: Evidence.cells(world),
      species: Evidence.species(world),
    };
  }
  function paths(r) {
    const mode = r.profile === 'audit' ? 'refined' : r.profile || 'fast';
    const list = [{ band: 'value', mode }];
    if (r.range) for (const band of ['low', 'high']) list.push({ band, mode });
    if (r.profile === 'audit')
      for (const mode of ['fast', 'half']) list.push({ band: mode, mode, compare: true });
    return list;
  }
  function* integrate(r) {
    const fit = Learner.fit(r.raw),
      check = Learner.check(fit, r.raw);
    const first = r.seed.frame,
      states = [],
      events = [],
      limited = [],
      envelope = [],
      alternatives = {};
    const runs = paths(r);
    for (const { band, mode, compare } of runs) {
      const w = compose(r, fit, compare ? 'value' : band);
      const path = compare
        ? (alternatives[band] = {
            first,
            last: first + r.span,
            target: r.target,
            states: [],
            events: [],
          })
        : { states, events };
      for (let step = 0; step <= r.span; step++) {
        let before;
        if (step) {
          before = Evidence.springState(w);
          D.projectMechanical(w, mode);
        }
        const state = snapshot(w);
        if (band === 'value' || compare) {
          if (r.profile && r.profile !== 'fast' && step) state.diagnostics = R.sample(w, mode);
          path.states.push(state);
          if (!compare) envelope.push(0);
          if (step) path.events.push(...Evidence.events(w, before));
          if (path.events.length > 3000) throw Error('接触事件过密，请缩短预测窗口。');
        } else {
          const p = D.byId(state, r.target),
            a = D.byId(states[step], r.target);
          envelope[step] = Math.max(envelope[step], norm(diff(p, a)));
        }
        if (w.solverLimited || w.eventLimit) limited.push({ band, frame: w.frame });
        if (step) yield { band, step, total: r.span, bands: runs.length };
      }
    }
    return {
      ...(r.profile ? { profile: r.profile } : {}),
      ...(r.raw.resolution !== undefined ? { resolution: r.raw.resolution } : {}),
      ...(r.profile === 'audit' ? { alternatives } : {}),
      type: 'chain',
      method: r.method,
      model: '多体连续推演',
      target: r.target,
      first,
      last: first + r.span,
      states,
      events,
      envelope: r.range ? envelope : null,
      limited,
      parameters: fit,
      check,
    };
  }
  function project(record) {
    const it = integrate(restoreRun(record));
    let r;
    do {
      r = it.next();
    } while (!r.done);
    return r.value;
  }
  function make(record) {
    return { version, root: record, changes: [] };
  }
  function restore(raw) {
    if (raw?.version !== version || !Array.isArray(raw.changes) || raw.changes.length > 128)
      throw Error('连续推演档案格式不符。');
    const root = restoreRun(raw.root),
      recent = raw.recent ? restoreRun(raw.recent) : null;
    if (recent && recent.seed.frame < root.seed.frame) throw Error('新预测早于原始预测。');
    if (
      root.method !== 'probes' ||
      (recent?.method === 'reuse' &&
        JSON.stringify(transfer(recent.seed, root)) !== JSON.stringify(recent.raw))
    )
      throw Error('沿用的标定与原始记录不一致。');
    const changes = raw.changes.map(({ frame, action }) => {
      if (
        !Number.isInteger(frame) ||
        frame < root.seed.frame ||
        frame > 1e6 ||
        typeof action !== 'string' ||
        action.length > 140
      )
        throw Error('无效的干预记录。');
      return { frame, action };
    });
    const control = raw.control;
    if (control) {
      if (
        !Number.isSafeInteger(control.frame) ||
        control.frame !== changes[0]?.frame ||
        control.frame > root.seed.frame + root.span
      )
        throw Error('未改动的对照初态无效。');
      validateState(control);
    }
    return {
      version,
      root,
      changes,
      ...(recent ? { recent } : {}),
      ...(control ? { control } : {}),
      ...(raw.external !== undefined ? { external: O.restore(raw.external) } : {}),
    };
  }
  function annotate(p, frame, action, before) {
    const c = p.chain;
    if (!c) return;
    if (frame < c.root.seed.frame) {
      delete p.chain;
      return;
    }
    if (c.recent && frame < c.recent.seed.frame) delete c.recent;
    c.changes = c.changes.filter((x) => x.frame <= frame);
    if (
      before &&
      frame <= c.root.seed.frame + c.root.span &&
      (!c.control || c.control.frame > frame)
    ) {
      c.control = structuredClone({ ...before, events: [] });
      delete c.control.overflow;
    }
    if (frame <= end(c)) c.changes.push({ frame, action: String(action).slice(0, 140) });
    if (c.changes.length > 128) c.changes.splice(1, c.changes.length - 128);
  }
  const current = (c) => c?.recent || c?.root;
  const end = (c) => (c ? current(c).seed.frame + current(c).span : null);
  function rebase(c, w, options = {}) {
    if (!c || w.frame < c.root.seed.frame) throw Error('请先在本页冻结一次预测。');
    const remaining = end(c) - w.frame;
    const recent = freeze(w, {
      span: remaining > 0 ? remaining : current(c).span,
      range: current(c).range,
      profile: current(c).profile,
      resolution: options.reuse ? c.root.raw.resolution : current(c).raw.resolution,
      target: c.root.target,
      ...options,
      calibration: options.reuse ? c.root : null,
    });
    return { ...c, recent };
  }
  // The experiment editor owns the actual initial state, never the learner.
  // Fork at the first freeze and change exactly one independent condition.
  function variations(w) {
    const result = [];
    const add = (kind, id, label, value, min, max, title) =>
      result.push({ kind, id, label, value, min, max, title });
    for (const o of w.bodies.filter((o) => o.k === 'cell')) {
      add(
        'amount',
        o.id,
        '气室 ' + o.id + ' · 取样量 mmol',
        +(o.amount >= 20 ? o.amount * 0.6 : o.amount + 10).toFixed(4),
        1,
        40,
        '改变气室 ' + o.id + ' 取样量',
      );
    }
    for (const o of w.bodies.filter((o) => o.k === 'timer' || o.k === 'probe')) {
      const d = Math.max(1.2, o.rad * 2.4);
      add(
        'move',
        o.id,
        D.labels[o.k] + ' ' + o.id + ' · Y 位置',
        +(o.y + d).toFixed(4),
        -1e6,
        1e6,
        '移开' + D.labels[o.k] + ' ' + o.id,
      );
    }
    for (const [i, s] of (w.springs || []).entries()) {
      const name = '弹簧 ' + s.a + '–' + s.b;
      add('detach', i, name + ' · 断开', null, null, null, '断开' + name);
      add(
        'spring',
        i,
        name + ' · 刚度 N/m',
        Math.max(0.01, s.stiffness * 0.5),
        0.01,
        200,
        '改变' + name + '刚度',
      );
    }
    for (const o of w.bodies.filter(B.body)) {
      add(
        'mass',
        o.id,
        B.name(o) + ' · 质量 kg',
        o.massKg < 1e6 ? Math.min(o.massKg * 2, 1e6) : 5e5,
        0.001,
        1e6,
        '改变' + B.name(o) + '质量',
      );
      add(
        'vx',
        o.id,
        B.name(o) + ' · X 速度 m/s',
        o.vx ? 0 : 0.5,
        -1000,
        1000,
        '改变' + B.name(o) + '速度',
      );
      add('mu', o.id, B.name(o) + ' · 摩擦系数', o.mu ? 0 : 0.5, 0, 2, '改变' + B.name(o) + '摩擦');
    }
    add('gravity', 0, '重力 m/s²', w.macro.gravity ? 0 : 9.81, -1e4, 1e4, '改变重力');
    for (const o of w.bodies.filter((o) => ['plane', 'board'].includes(o.k)))
      add(
        'mu',
        o.id,
        D.labels[o.k] + ' ' + o.id + ' · 摩擦系数',
        o.mu ? 0 : 0.5,
        0,
        o.k === 'plane' ? 1 : 2,
        '改变接触摩擦',
      );
    return result;
  }
  function intervene(w, { kind, id, value }) {
    const choice = variations(w).find((c) => c.kind === kind && c.id === id);
    if (!choice) throw Error('当前初态没有这项条件。');
    if (kind === 'detach') {
      w.springs.splice(id, 1);
      return choice.title;
    }
    if (!Number.isFinite(value) || value < choice.min || value > choice.max)
      throw Error('请检查该条件的数值和范围。');
    const o = kind === 'gravity' ? w.macro : kind === 'spring' ? w.springs[id] : D.byId(w, id);
    const key = { mass: 'massKg', move: 'y', spring: 'stiffness' }[kind] || kind;
    const old = o[key];
    if (old === value) throw Error('新值与原值相同，请换一个值。');
    if (kind === 'mass') o.massMode = 'manual';
    if (kind === 'amount' && o.feed) {
      const s = M.pneumatics.link(w, id);
      if (s) M.pneumatics.reset(s);
    }
    o[key] = value;
    if (!M.valid(w)) throw Error('改动后的条件不适用于该装置。');
    return choice.label + ' ' + +old.toPrecision(5) + ' → ' + +value.toPrecision(5);
  }
  // This path never rewrites the source page, including its future edits.
  // Calibrate an unedited baseline at the cursor, then make the intervention.
  function forkHere(tape, choice, name, settings = {}) {
    const c = tape.page.chain,
      prev = current(c);
    if (!prev) throw Error('请先冻结原始预测。');
    const remain = end(c) - tape.now.frame;
    const r = freeze(tape.now, {
      target: settings.target ?? prev.target,
      span: remain > 0 && remain <= 360 ? remain : (settings.span ?? prev.span),
      range: settings.range ?? prev.range,
      profile: settings.profile ?? prev.profile,
      resolution: settings.resolution ?? prev.raw.resolution,
    });
    const p = tape.fork(name);
    p.chain = make(r);
    p.running = false;
    p.compareName = tape.page.name;
    const branch = new N.Tape(p),
      w = N.snapshot(branch.now),
      action = intervene(w, choice);
    branch.change('单变量 · ' + action, (next) => Object.assign(next, w));
    return N.validate(p);
  }
  function fork(tape, choice, name) {
    const c = tape.page.chain;
    if (!c || c.root.seed.frame > tape.page.end) throw Error('请先冻结原始预测。');
    const at = c.root.seed.frame;
    if (c.changes.some((x) => x.frame <= at))
      throw Error('原初态已修改，请回原页或从当前状态另开新一轮。');
    const p = tape.fork(name);
    p.frame = at;
    p.running = false;
    p.compareName = tape.page.name;
    p.chain = make(p.chain.root);
    const branch = new N.Tape(p);
    const w = N.snapshot(branch.now);
    const action = intervene(w, choice);
    branch.change('单变量 · ' + action, (next) => Object.assign(next, w));
    return N.validate(p);
  }
  function dataset(tape, forecast, m = Evidence.measure(tape, forecast, forecast.prior)) {
    const c = tape.page.chain;
    if (!c || !m) throw Error('缺少连续推演记录。');
    const r =
      c.recent && c.recent.seed.frame === forecast.first && tape.now.frame >= forecast.first
        ? c.recent
        : c.root;
    const input = structuredClone(r);
    const held = { surfaces: [], springs: [] };
    for (const kind of ['surfaces', 'springs']) {
      for (const item of input.raw[kind]) {
        held[kind].push({
          ...(kind === 'surfaces' ? { id: item.id } : { a: item.a, b: item.b }),
          check: item.check,
        });
        delete item.check;
      }
    }
    return {
      version: 'world-lab/chain-dataset-1',
      unitSystem: 'SI',
      dt,
      microStepFs: D.DT,
      cellUnits: {
        volume: 'L',
        pressure: 'kPa',
        temperature: 'K',
        stroke: 'm',
        force: 'N',
        work: 'J',
      },
      input,
      calibrationHoldout: held,
      prediction: {
        ...(forecast.profile ? { profile: forecast.profile } : {}),
        ...(forecast.alternatives ? { alternatives: forecast.alternatives } : {}),
        states: forecast.states,
        events: forecast.events,
        parameters: forecast.parameters,
        check: forecast.check,
      },
      observations: m.rows.map((row) => snapshot(tape.states[row.frame])),
      events: m.observed,
      edits: m.changes,
      contrast: m.contrast,
      metrics: {
        position: m.average,
        speed: m.speed,
        constantVelocity: m.linear,
        overlap: m.overlap,
        complete: m.complete,
      },
      ...(m.diagnostics ? { diagnostics: m.diagnostics } : {}),
      ...(m.external ? { externalHoldout: m.external } : {}),
      notes: Evidence.signals(m),
    };
  }
  return {
    version,
    scene,
    dataset,
    suitable,
    profiles,
    paths,
    freeze,
    restoreRun,
    project,
    integrate,
    make,
    restore,
    annotate,
    current,
    end,
    rebase,
    variations,
    intervene,
    fork,
    forkHere,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveChain;
