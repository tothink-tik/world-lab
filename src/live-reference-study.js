'use strict';
// Two integrations with identical initial nuclei and electric waveform.
// Unlike a same-pose estimate, the second arm keeps its own velocities.
// Neither the on-screen notebook nor a replayed history is edited here.
const LiveReferenceStudy = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics') : LiveDynamics;
  const L = node ? require('./live-response-lab') : LiveResponseLab;
  const N = node ? require('./live-notebook') : LiveNotebook;
  const M = D.chemistry.Motion;
  const norm = (v) => Math.hypot(...v);
  const distance = (a, b) => norm(a.map((v, i) => v - b[i]));
  const pos = (a) => [a.x, a.y, a.z],
    vel = (a) => [a.vx, a.vy, a.vz];
  const clone = (w) => structuredClone(w);
  const close = (a, b) => distance(a, b) < 1e-13;
  const cache = new WeakMap();
  const reference = (d) => d.curve ?? 'legacy';

  function read(w) {
    const d = w.chem?.drive;
    if (!d?.response || d.target || !M.bound(w, d)) return null;
    const result = M.evaluate(w);
    if (!result?.electronic) return null;
    const e = result.electronic,
      s = e.surface;
    if (!['ch2', 'n2'].includes(s.type)) return null;
    return {
      field: [...(result.wave?.field ?? d.field)],
      state: {
        within: s.within,
        ...(Number.isFinite(s.seedS2) ? { seedS2: s.seedS2 } : {}),
        position: result.atoms.map(pos),
        velocity: result.atoms.map(vel),
        forces: result.forces,
        permanent: result.permanent,
        induced: result.induced,
        tensor: e.tensor,
        energy: result.energy,
        ...(s.type === 'n2'
          ? { bohr: s.bohr, parallel: s.parallel, transverse: s.transverse }
          : Number.isFinite(s.angle)
            ? { angle: s.angle, r1: s.r1, r2: s.r2 }
            : {}),
      },
    };
  }
  function measure(w, copy) {
    const a = read(w),
      b = read(copy);
    // Never keep using a field after a broken bond, or compare two
    // different phases after a user's intervention on the timeline.
    if (!a || !b || copy.frame !== w.frame || !close(a.field, b.field)) return null;
    const A = a.state,
      B = b.state;
    const rms = (u, v) =>
      Math.sqrt(u.reduce((s, p, i) => s + distance(p, v[i]) ** 2, 0) / u.length);
    return {
      frame: w.frame,
      field: a.field,
      a: A,
      b: B,
      positionRms: rms(A.position, B.position),
      forceRms: rms(A.forces, B.forces),
      permanentGap: distance(A.permanent, B.permanent),
      inducedGap: distance(A.induced, B.induced),
      energyChange: B.energy - A.energy,
    };
  }
  function start(w, alternative) {
    const copy = clone(w);
    L.curve(copy, alternative);
    const initial = measure(w, copy);
    if (!initial) throw Error('需要完整且已开启实时响应的单个分子');
    if (
      initial.positionRms !== 0 ||
      !initial.a.velocity.every((v, i) => close(v, initial.b.velocity[i]))
    )
      throw Error('对照初始状态不一致');
    return { copy, actual: w, first: w.frame, alternative, rows: [initial] };
  }
  // No look-ahead. Up to one 60 fs comparison interval. Rewind or
  // intervention invalidates the comparison, including all future rows.
  function track(tape, alternative) {
    const w = tape.now,
      d = w.chem?.drive;
    if (!d?.response || d.target || !M.bound(w, d)) return null;
    // A drag can arrive after this frame was already painted. Even an
    // unchanged frame number must not return pre-intervention readings.
    if (tape.page.moves?.[w.frame]) return null;
    const seed = tape.page.edits.findLast((e) => e.state.frame <= w.frame)?.state;
    if (!seed?.chem?.drive?.response) return null;
    const first = seed.frame + 600 * Math.max(0, Math.floor((w.frame - seed.frame - 1) / 600));
    let c = cache.get(tape);
    if (
      !c ||
      c.seed !== seed ||
      c.first !== first ||
      c.alternative !== alternative ||
      c.copy.frame > w.frame
    ) {
      let begin = tape.states[first] ?? tape.states[Math.floor(first / 600) * 600] ?? seed;
      if (begin.frame < seed.frame) begin = seed;
      while (begin.frame < first) begin = tape.replayFrame(begin.frame + 1, begin);
      c = start(begin, alternative);
      c.seed = seed;
      cache.set(tape, c);
    }
    if (tape.page.moves?.[c.copy.frame]) c.failedAt = c.copy.frame;
    if (c.failedAt != null && w.frame >= c.failedAt) return null;
    while (c.copy.frame < w.frame) {
      const n = c.copy.frame + 1;
      if (tape.page.moves?.[n]) {
        c.failedAt = n;
        return null;
      }
      c.actual = tape.states[n] ?? tape.replayFrame(n, c.actual);
      D.step(c.copy);
      const point = measure(c.actual, c.copy);
      if (!point) {
        c.failedAt = n;
        return null;
      }
      c.rows.push(point);
    }
    return { first, rows: c.rows, last: c.rows.at(-1), a: reference(d), b: alternative };
  }
  function units() {
    return {
      field: 'V/angstrom',
      position: 'angstrom',
      velocity: 'angstrom/fs',
      force: 'eV/angstrom',
      energy: 'eV',
      dipole: 'D',
      alpha: 'angstrom^3',
      angle: 'deg',
    };
  }
  // Capture the actual pose at the time of the click. The scan grid may
  // miss a literature geometry by a fraction of an angstrom. Do not snap
  // that geometry or replace a missing reference by a nearby observation.
  function exportPoint(tape) {
    const w = tape.now,
      g = L.geometry(w),
      observation = read(w);
    if (!g || !observation) throw Error('请先开启单个分子的实时响应');
    const d = w.chem.drive,
      law = M.Response.law,
      m = L.comparison(g);
    const { atoms, ...geometry } = g;
    const record = {
      format: 'world-lab/reference-point-1',
      version: N.version,
      frame: w.frame,
      time_fs: w.frame * D.DT,
      molecule: g.type,
      curve: reference(d),
      ids: [...d.ids],
      elements: [...d.kinds],
      geometry,
      geometryIds: atoms.map((a) => a.id),
      units: { ...units(), bohr: 'a0' },
      ...observation,
      comparison: null,
      page: clone(tape.page),
    };
    if (!m) return record;
    const methods = {};
    const curves = [...law.options[g.type], 'legacy'];
    if (g.type === 'n2') {
      const source = m.external;
      const diff = (a, b) => (b ? [a[0] - b[0], a[1] - b[1]] : null);
      const target = source ? [source.parallel, source.transverse] : null;
      for (const curve of curves) {
        const k = curve === 'legacy' ? curve : curve.slice(3);
        const values = m[k],
          direct = m.direct?.[k];
        methods[curve] = {
          name: law.titles[curve],
          values,
          minusGrid: diff(values, m.reference?.[k]),
          minusLiterature: diff(values, target),
          minusDirect: diff(values, direct),
          directMinusLiterature: direct ? diff(direct, target) : null,
        };
      }
      record.comparison = {
        components: ['parallel_A3', 'transverse_A3'],
        methods,
        grid: m.reference,
        literature: source,
        direct: m.direct ?? null,
        meanCheck: m.mean,
        coreMinusLangFit_A3: m.meanGap,
        coreMinusLangCheck_A3: m.coreMeanError,
        limitSplitError_A3: m.reference ? m.limit[0] - m.limit[1] - m.reference.split : null,
      };
    } else {
      const original = M.Response.methylene(g.r1, g.r2, g.angle);
      const target = m.reference?.key === 'paper' ? L.dipoleReference : null;
      for (const curve of curves) {
        const k = law.key[curve];
        const values = k ? m[k] : [original.axial[0], original.lateral[0]];
        const check =
          k?.startsWith('c') && m.reference?.core
            ? [m.reference.core[k === 'cr' ? 0 : 1], 0]
            : m.reference?.[k];
        methods[curve] = {
          name: law.titles[curve],
          values,
          norm_D: norm(values),
          vectorError_D: check ? distance(values, check) : null,
          normMinusDirect_D: check ? norm(values) - norm(check) : null,
          directMinusMatchedLiterature_D:
            target && check && (k === 'cr' || k === 'cu')
              ? norm(check) - (k === 'cr' ? target.restricted : target.unrestricted)
              : null,
          minusRestricted_D: target ? norm(values) - target.restricted : null,
          minusUnrestricted_D: target ? norm(values) - target.unrestricted : null,
        };
      }
      record.comparison = {
        components: ['bisector_D', 'lateral_D'],
        methods,
        grid: m.reference,
        literature: target
          ? {
              ...target,
              restrictedSource:
                'https://www.lct.jussieu.fr/pagesperso/toulouse/publications/TraTouGin-JCP-22-sup.pdf#page=10',
              unrestrictedSource: 'https://arxiv.org/pdf/1709.05075#page=8',
            }
          : null,
        seedS2: m.s2,
        gaps_D: { raw: m.rawGap, core: m.coreGap, singlet: m.pureGap, calibrated: m.calibratedGap },
      };
    }
    return record;
  }
  function report(w, rows, a, b, every = 1) {
    const d = w.chem.drive;
    return {
      format: 'world-lab/reference-1',
      molecule: M.Response.flavour(d),
      ids: [...d.ids],
      elements: [...d.kinds],
      a,
      b,
      dtFs: D.DT,
      every,
      peak: [...d.field],
      ...(d.wave
        ? { wave: { kind: d.wave.kind, origin: d.wave.origin, ticks: d.wave.ticks } }
        : {}),
      units: units(),
      start: rows[0].frame,
      end: rows.at(-1).frame,
      rows,
    };
  }
  function exportTrack(tape, alternative) {
    const result = track(tape, alternative);
    if (!result) throw Error('该段缺少连续的同初态数据。请在当前帧重新调场。');
    // Import only the scene and the comparison selection. Re-integrate
    // every frame from its edits even if exported readings are replaced.
    const page = clone(tape.page);
    page.referenceCurve = alternative;
    // Detach rows from the incremental plot. Advancing the experiment
    // must not append new data to an already exported report.
    return {
      ...report(tape.now, clone(result.rows), result.a, result.b),
      version: N.version,
      page,
    };
  }
  function run(args) {
    const { molecule, geometry, field, wave, steps = 0, every = 1 } = args;
    if (!['ch2', 'n2'].includes(molecule)) throw Error('未知的分子');
    const ch = molecule === 'ch2',
      a = args.a ?? (ch ? 'ch2-raw-u' : 'legacy'),
      b = args.b ?? M.Response.law.options[molecule][0];
    if (![a, b].every((k) => k === 'legacy' || M.Response.law.valid(molecule, k)))
      throw Error('参考模型与分子不匹配');
    if (
      !Number.isSafeInteger(steps) ||
      steps < 0 ||
      steps > 600 ||
      !Number.isSafeInteger(every) ||
      every < 1 ||
      every > 600
    )
      throw Error('对照最多 600 步');
    const w = L.page(ch ? 'methylene' : 'nitrogen', undefined, a).edits[0].state;
    if (geometry) {
      const keys = ch ? ['r1', 'r2', 'angle'] : ['bohr'];
      if (
        Object.keys(geometry).length !== keys.length ||
        keys.some((k) => !Number.isFinite(geometry[k]))
      )
        throw Error('请输入对应分子的完整核坐标');
      L.setGeometry(w, geometry);
    }
    if (field) M.retune(w, field);
    if (wave) M.program(w, wave.kind, wave.durationFs);
    const c = start(w, b);
    const rows = [c.rows[0]];
    for (let i = 1; i <= steps; i++) {
      D.step(w);
      D.step(c.copy);
      if (
        !w.chem?.drive ||
        !c.copy.chem?.drive ||
        !M.bound(w, w.chem.drive) ||
        !M.bound(c.copy, c.copy.chem.drive)
      )
        throw Error('对照时分子已断开');
      if (i % every === 0 || i === steps) {
        const point = measure(w, c.copy);
        if (!point) throw Error('对照中断，当前分子或外场已变化');
        rows.push(point);
      }
    }
    return report(w, rows, a, b, every);
  }
  return { run, track, exportTrack, exportPoint };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveReferenceStudy;
