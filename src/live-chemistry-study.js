'use strict';
// A local supervised experiment. Fit on virtual interventions, freeze, then
// let the editable world provide a new observation from the same instant.
const LiveChemistryStudy = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const L = node ? require('./live-chemistry-lab.js') : LiveChemistryLab;
  const P = node ? require('./physics.js') : WorldPhysics;
  const windows = Object.freeze([8, 16, 24]);
  function stepsFor(fs = 8) {
    if (!windows.includes(fs)) throw new RangeError('观察窗应为 8、16 或 24 fs');
    return Math.round(fs / D.DT);
  }
  const horizon = stepsFor();
  const version = 'world-lab/stretch-1';
  function design(w, id, work, control = 2, windowFs = 8) {
    stepsFor(windowFs);
    const bond = D.inspectChem(w).links.find((p) => p.edge && p.id === id);
    if (!bond || [bond.a, bond.b].some((o) => o.pin || o.held) || bond.r < 1e-8)
      throw new RangeError('请先选择两端可移动的键');
    if (!Number.isFinite(work) || work <= 0 || work > 50)
      throw new RangeError('拉伸能量应在 0 到 50 eV 之间');
    if (!Number.isFinite(control) || control <= 0 || control > 50)
      throw new RangeError('对照能量应大于 0 且不超过 50 eV');
    const span = Math.min(
      49,
      Math.max(6, D.chemistry.channels[bond.type].depth * D.chemistry.params(w).depth * 3.25),
    );
    const distinct = (x) => {
      while (Math.abs(x - work) < 1e-6 || Math.abs(x - control) < 1e-6) x += 0.001;
      return x;
    };
    const sample = (i) => distinct(+((i * span) / 20).toFixed(5));
    return {
      version,
      windowFs,
      first: w.frame,
      id,
      work,
      control,
      before: [D.vel(bond.a), D.vel(bond.b)],
      train: [0.1, 1, 2, 4, 6, 8, 10, 12, 14, 16, 20].map(sample),
      check: [3, 5, 7, 9, 15].map(sample),
    };
  }
  function readPoint(w, id) {
    const [a, b] = id.split('/').map(Number),
      x = D.byId(w, a),
      y = D.byId(w, b);
    const linked = !!w.chem?.edges.some((e) => e.a === a && e.b === b);
    return { r: x && y ? P.norm(P.diff(x, y)) : null, linked };
  }
  function* trial(seed, id, work, windowFs = 8) {
    const steps = stepsFor(windowFs);
    const w = structuredClone(seed);
    L.pulse(w, id, work);
    let peak = readPoint(w, id).r,
      brokenAt = null;
    for (let step = 1; step <= steps; step++) {
      D.step(w);
      const o = readPoint(w, id);
      if (o.r != null) peak = Math.max(peak, o.r);
      if (!o.linked) {
        brokenAt = step;
        break;
      }
      if (step % 8 === 0) yield;
    }
    return { work, peak, brokenAt };
  }
  // Keep each sample out of the training set when scoring it. Extrapolations
  // use the nearest endpoint and stay explicitly flagged.
  function predict(train, x) {
    const upper = train.findIndex((t) => t.work >= x);
    const left = train[upper < 0 ? train.length - 1 : Math.max(0, upper - 1)];
    const right = train[upper < 0 ? train.length - 1 : upper];
    const mix = left === right ? 0 : (x - left.work) / (right.work - left.work);
    const closest = mix <= 0.5 ? left : right;
    return {
      work: x,
      broken: closest.brokenAt !== null,
      peak: left.peak + (right.peak - left.peak) * mix,
      bracket: [left.work, right.work],
      outside: x < train[0].work || x > train.at(-1).work,
    };
  }
  const ordered = (run) => run.train.concat(run.probes || []).sort((a, b) => a.work - b.work);
  // Only training outcomes choose the next point. Split the widest interval
  // whose neighbours disagree, away from the fixed midpoint validation grid.
  function propose(run, grid) {
    const rows = ordered(run);
    let best = null;
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1],
        b = rows[i];
      if ((a.brokenAt == null) === (b.brokenAt == null)) continue;
      const width = b.work - a.work;
      if (!best || width > best.width) best = { a, b, width };
    }
    const skip = [...grid.check, run.work, run.control];
    if (!best) {
      // No contrasting pairs yet. Try one more setting beyond the initial
      // grid before declaring this window one-sided. Never sample either
      // user intervention, nor a point meant for checking.
      if (run.probes?.length) return null;
      const extra = rows[0].brokenAt == null ? [50, 49.9, 49.8] : [0.001, 0.002, 0.003];
      return (
        extra.find((x) =>
          [...skip, ...rows.map((o) => o.work)].every((y) => Math.abs(x - y) > 1e-6),
        ) ?? null
      );
    }
    for (const fraction of [0.382, 0.618, 0.42, 0.58, 0.33, 0.67, 0.45, 0.55]) {
      const x = +(best.a.work + fraction * best.width).toFixed(7);
      if (x > best.a.work && x < best.b.work && skip.every((y) => Math.abs(x - y) > 1e-6)) return x;
    }
    return null;
  }
  function score(run) {
    const series = ordered(run);
    const check = run.check.map((o) => {
      const prediction = predict(series, o.work),
        base = predict(run.train, o.work);
      return {
        ...o,
        prediction,
        correct: prediction.broken === (o.brokenAt !== null),
        error: Math.abs(o.peak - prediction.peak),
        baselineCorrect: base.broken === (o.brokenAt !== null),
        baselineError: Math.abs(o.peak - base.peak),
      };
    });
    return {
      check,
      correct: check.filter((o) => o.correct).length,
      baselineCorrect: check.filter((o) => o.baselineCorrect).length,
      mae: check.reduce((a, o) => a + o.error, 0) / check.length,
      baselineMae: check.reduce((a, o) => a + o.baselineError, 0) / check.length,
      prediction: predict(series, run.work),
      horizonFs: run.windowFs ?? 8,
      trainingBreaks: series.filter((x) => x.brokenAt != null).length,
      trainingCount: series.length,
    };
  }
  function* train(seed, id, work, control = 2, windowFs = 8) {
    const grid = design(seed, id, work, control, windowFs),
      run = { ...grid, train: [], probes: [], check: [] };
    let count = 0;
    function* observe(key, x) {
      const iter = trial(seed, id, x, windowFs);
      let step = iter.next();
      while (!step.done) {
        yield count;
        step = iter.next();
      }
      run[key].push(step.value);
      yield ++count;
    }
    for (const x of grid.train) yield* observe('train', x);
    for (let i = 0; i < 4; i++) {
      const x = propose(run, grid);
      if (x == null) break;
      yield* observe('probes', x);
    }
    // Observations for scoring are not generated until all choices are final.
    for (const x of grid.check) yield* observe('check', x);
    return run;
  }
  function restore(page) {
    const s = page.bondStudy;
    const fail = () => {
      throw new RangeError('断键学习记录与实验初态不符');
    };
    if (
      !s ||
      s.version !== version ||
      !Number.isSafeInteger(s.first) ||
      s.first < 0 ||
      s.first > page.end ||
      typeof s.id !== 'string' ||
      !/^\d{1,16}\/\d{1,16}$/.test(s.id)
    )
      fail();
    const seed = page.edits.find((e) => e.state.frame === s.first)?.state;
    if (
      !seed ||
      !D.frameEvents(seed).some(
        (e) => e.type === 'stretch' && e.a + '/' + e.b === s.id && e.work === s.work,
      )
    )
      fail();
    const prior = origin(seed, s);
    const grid = design(prior, s.id, s.work, s.control, s.windowFs),
      steps = stepsFor(s.windowFs),
      seen = new Set([s.work, s.control]);
    L.pulse(prior, s.id, s.work);
    for (const id of s.id.split('/').map(Number)) {
      if (P.norm(P.diff(D.vel(D.byId(prior, id)), D.vel(D.byId(seed, id)))) > 1e-8) fail();
    }
    const data = { ...grid };
    for (const split of ['train', 'check']) {
      if (!Array.isArray(s[split]) || s[split].length !== grid[split].length) fail();
      data[split] = grid[split].map((x, i) => {
        const o = s[split][i];
        if (
          o?.work !== x ||
          seen.has(x) ||
          !Number.isFinite(o.peak) ||
          o.peak < 0 ||
          o.peak > 2e9 ||
          (o.brokenAt !== null &&
            (!Number.isSafeInteger(o.brokenAt) || o.brokenAt < 1 || o.brokenAt > steps))
        )
          fail();
        seen.add(x);
        return { work: x, peak: o.peak, brokenAt: o.brokenAt };
      });
    }
    if (!Array.isArray(s.probes) || s.probes.length > 4) fail();
    data.probes = [];
    for (const o of s.probes) {
      const next = propose(data, grid);
      if (
        next === null ||
        o?.work !== next ||
        seen.has(next) ||
        !Number.isFinite(o.peak) ||
        o.peak < 0 ||
        o.peak > 2e9 ||
        (o.brokenAt !== null &&
          (!Number.isSafeInteger(o.brokenAt) || o.brokenAt < 1 || o.brokenAt > steps))
      )
        fail();
      seen.add(next);
      data.probes.push({ work: next, peak: o.peak, brokenAt: o.brokenAt });
    }
    if (data.probes.length < 4 && propose(data, grid) != null) fail();
    return data;
  }
  // Restore the pre-pulse velocities without changing positions or replaying
  // other edits at this time. This also works when a pulse is the first edit.
  function origin(seed, run) {
    const w = structuredClone(seed);
    const pair = run.id.split('/').map((id) => D.byId(w, Number(id)));
    if (!Array.isArray(run.before) || run.before.length !== 2 || pair.some((o) => !o))
      throw new RangeError('缺少干预前速度');
    for (let i = 0; i < 2; i++) {
      const v = run.before[i];
      if (!v || !['x', 'y', 'z'].every((k) => Number.isFinite(v[k]) && Math.abs(v[k]) <= 1e6))
        throw new RangeError('干预前速度无效');
      D.putV(pair[i], v);
    }
    const events = w.events;
    let match = events.length - 1;
    while (match >= 0) {
      const e = events[match];
      if (
        e.type === 'stretch' &&
        e.frame === w.frame &&
        e.a + '/' + e.b === run.id &&
        e.work === run.work
      )
        break;
      match--;
    }
    if (match < 0) throw new RangeError('缺少拉伸起点');
    events.splice(match, 1);
    return w;
  }
  function other(seed, run) {
    const w = origin(seed, run);
    L.pulse(w, run.id, run.control);
    return w;
  }
  // Save both series, including the last observed world for incremental replay.
  // Never look past the cursor or past an intervening edit. Rewinding before
  // the pulse and changing it gives the new trial a different seed object.
  const branches = new WeakMap();
  function report(tape) {
    const r = tape.page.bondStudy;
    if (!r || tape.page.frame < r.first) return null;
    const seed = tape.edits.get(r.first);
    if (!seed) return null;
    const result = score(r),
      limit = stepsFor(r.windowFs);
    let memo = branches.get(seed);
    if (!memo || memo.run !== r) {
      const initial = { step: 0, ...readPoint(seed, r.id) };
      memo = { run: r, w: other(seed, r), main: seed, series: [initial], measurements: [initial] };
      branches.set(seed, memo);
    }
    let count = 1,
      editedAt = null;
    for (let i = 1; i <= Math.min(limit, tape.page.frame - r.first); i++) {
      if (tape.edits.has(r.first + i)) {
        editedAt = i;
        break;
      }
      if (i >= memo.series.length) {
        D.step(memo.w);
        memo.series.push({ step: i, ...readPoint(memo.w, r.id) });
        memo.main = tape.replayFrame(r.first + i, memo.main);
        memo.measurements.push({ step: i, ...readPoint(memo.main, r.id) });
      }
      count++;
    }
    const actualRows = memo.measurements.slice(0, count);
    const trace = actualRows.map((p, i) => ({
      step: i,
      main: p.r,
      control: memo.series[i].r,
      mainLinked: p.linked,
      controlLinked: memo.series[i].linked,
    }));
    function metrics(rows) {
      const brokenAt = rows.find((o) => !o.linked)?.step ?? null;
      const steps = brokenAt ?? rows.length - 1;
      const peak = Math.max(...rows.slice(0, steps + 1).map((o) => o.r ?? 0));
      const done = brokenAt !== null || steps === limit;
      return { peak, brokenAt, steps, done, editedAt: done ? null : editedAt };
    }
    const actual = metrics(actualRows);
    actual.correct = actual.done ? result.prediction.broken === (actual.brokenAt !== null) : null;
    actual.error = actual.done ? Math.abs(actual.peak - result.prediction.peak) : null;
    const control = { work: r.control, ...metrics(memo.series.slice(0, actualRows.length)) };
    return { ...result, first: r.first, id: r.id, actual, control, trace };
  }
  function fork(tape, name, before = false) {
    const s = tape.page.bondStudy;
    if (!s || tape.page.frame < s.first) throw new RangeError('请先运行一次学习实验');
    const p = tape.fork(name);
    p.frame = s.first;
    p.running = false;
    p.selected = Number(s.id.split('/')[0]);
    p.particle = null;
    const source = tape.edits.get(s.first);
    const copy = new tape.constructor(p);
    if (before) {
      copy.change('恢复拉伸前初态', (w) => Object.assign(w, origin(source, s)));
      return p;
    }
    copy.change('同帧对照 · ' + s.control + ' eV', (w) => Object.assign(w, other(source, s)));
    p.bondStudy = structuredClone({ ...s, work: s.control, control: s.work });
    return p;
  }
  function describe(rep) {
    const { actual: a, prediction: p } = rep;
    const comparison = a.editedAt
      ? '第 ' + a.editedAt + ' 步有额外干预，停止评分。'
      : a.done
        ? (a.brokenAt ? '第 ' + a.brokenAt + ' 步断开' : '观察窗内保持连接') +
          '，峰值误差 ' +
          a.error.toFixed(4) +
          ' Å。'
        : '已观察 ' + a.steps + ' / ' + stepsFor(rep.horizonFs) + ' 步。';
    return (
      '键 ' +
      rep.id +
      ' · 输入 ' +
      p.work +
      ' eV，局部模型预测 ' +
      rep.horizonFs +
      ' fs 内' +
      (p.broken ? '断开' : '维持') +
      (p.outside ? '（超出训练区间）' : '') +
      '。' +
      comparison +
      ' 同帧对照 ' +
      rep.control.work +
      ' eV，' +
      (rep.control.brokenAt
        ? '第 ' + rep.control.brokenAt + ' 步断开。'
        : rep.control.done
          ? rep.horizonFs + ' fs 内保持连接。'
          : rep.control.editedAt
            ? '额外干预后停止。'
            : '正在核对。') +
      ' 另留出 ' +
      rep.check.length +
      ' 组模拟，初始判对 ' +
      rep.baselineCorrect +
      ' 组，主动探测后判对 ' +
      rep.correct +
      ' 组。训练共 ' +
      rep.trainingCount +
      ' 组，断开 ' +
      rep.trainingBreaks +
      ' 组。' +
      (rep.trainingBreaks === 0 || rep.trainingBreaks === rep.trainingCount
        ? '本次训练只出现一种结果，尚未确定转变区间。'
        : '')
    );
  }
  return {
    windows,
    stepsFor,
    ordered,
    propose,
    fork,
    horizon,
    version,
    design,
    trial,
    train,
    predict,
    score,
    restore,
    report,
    describe,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveChemistryStudy;
