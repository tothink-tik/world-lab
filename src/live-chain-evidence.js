'use strict';
const LiveChainEvidence = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const O = node ? require('./live-observations.js') : LiveObservations;
  const R = node ? require('./live-resolution.js') : LiveResolution;
  const P = node ? require('./physics.js') : WorldPhysics;
  const { norm, diff, xyz, inner, offset, times } = P;
  const M = D.macro,
    B = M.body,
    dt = M.dt;
  const fmt = (n) => (Number.isFinite(n) ? String(+n.toPrecision(5)) : '—');
  const sum = (rows, k) => rows.reduce((a, row) => a + row[k], 0);
  const average = (rows, k) => (rows.length ? sum(rows, k) / rows.length : null);
  const magnitude = (v) => (v && [v.x, v.y, v.z].every(Number.isFinite) ? norm(v) : null);
  function motion(e) {
    const a = e.wallMotion;
    if (
      a &&
      [a.mass, a.rotationBefore, a.rotationAfter, magnitude(a.before), magnitude(a.after)].every(
        Number.isFinite,
      )
    ) {
      const k = (v, r) => a.mass * inner(v, v) * 0.5 + r;
      return {
        before: k(a.before, a.rotationBefore),
        after: k(a.after, a.rotationAfter),
        p0: times(a.before, a.mass),
        p1: times(a.after, a.mass),
        scope: '单体与固定面',
      };
    }
    const pair = M.coupling.impact(e);
    if (!pair) return null;
    const total = (v) => offset(times(v[0], e.masses[0]), v[1], e.masses[1]);
    return {
      before: pair.beforeK + (pair.beforeR || 0),
      after: pair.afterK + (pair.afterR || 0),
      p0: total(e.before),
      p1: total(e.after),
      scope: pair.coupled ? '物体对与共同约束' : pair.supported ? '物体对含固定端' : '物体对',
    };
  }
  function species(w) {
    const counts = { p: 0, e: 0, h: 0, m: 0 };
    for (const o of w.bodies) if (Object.hasOwn(counts, o.k)) counts[o.k]++;
    return counts;
  }
  function cells(w) {
    const G = M.pneumatics,
      pairs = G.pairs(w);
    return w.bodies
      .filter((c) => c.k === 'cell')
      .map((c) => {
        const pair = pairs.find((p) => p.c === c),
          g = pair ? G.read(pair) : null;
        return {
          id: c.id,
          filled: !!c.feed,
          temperature: G.temperature(c),
          pressure: D.gas(c).pressure,
          volume: c.volume,
          stroke: g?.x ?? null,
          force: g?.force ?? null,
          work: g?.work ?? null,
        };
      });
  }
  function cellPairs(w, state) {
    return cells(w).flatMap((o) => {
      const p = state.cells.find((x) => x.id === o.id);
      return p
        ? [
            {
              id: o.id,
              actual: o,
              predicted: p,
              pressureError: Math.abs(o.pressure - p.pressure),
              strokeError:
                o.stroke != null && p.stroke != null ? Math.abs(o.stroke - p.stroke) : null,
            },
          ]
        : [];
    });
  }
  function gasStats(rows) {
    const index = new Map();
    for (const row of rows)
      for (const c of row.cells) {
        if (!index.has(c.id)) index.set(c.id, []);
        index.get(c.id).push({ ...c, frame: row.frame });
      }
    return [...index.entries()].map(([id, a]) => ({
      id,
      frames: a.length,
      fill: a.find((r) => r.actual.filled)?.frame ?? null,
      predictedFill: a.find((r) => r.predicted.filled)?.frame ?? null,
      pressureMAE: average(a, 'pressureError'),
      peakPressure: Math.max(...a.map((r) => r.pressureError)),
      strokeMAE: average(
        a.filter((r) => r.strokeError != null),
        'strokeError',
      ),
      peakStroke: Math.max(0, ...a.map((r) => r.strokeError ?? 0)),
      latest: a.at(-1),
    }));
  }
  function springState(w) {
    return M.coupling
      .pairs(w)
      .map((pair) => ({ a: pair.a.id, b: pair.b.id, ...M.coupling.read(pair) }));
  }
  const names = {
    h: '形成 H',
    m: '形成 H₂',
    fill: '取样',
    stop: '活塞止点',
    break: '解离',
    exchange: '重配',
    hit: '碰撞',
    sense: '进入探针',
    leave: '离开探针',
    cross: '通过光电门',
    meter: '仪表越阈',
    trigger: '联动',
    compress: '弹簧压缩',
    release: '弹簧复长',
  };
  const label = (w, i) => {
    const o = D.byId(w, i);
    return o ? (B.body(o) ? B.name(o) : D.labels[o.k] + ' ' + o.id) : '对象 ' + i;
  };
  function events(w, before = []) {
    const step = w.frame;
    const rows = [];
    for (const e of D.frameEvents(w)) {
      if (!Object.hasOwn(names, e.type)) continue;
      const id = e.id || 0,
        peer = e.target || 0,
        a = D.byId(w, id),
        b = D.byId(w, peer);
      if (e.type === 'hit' && !B.body(a) && !B.body(b)) continue;
      const ids = e.type === 'hit' ? [id, peer].sort((a, b) => a - b) : [id, peer];
      const micro = ['h', 'm', 'break', 'exchange'].includes(e.type);
      const title = micro
        ? names[e.type] + ' ' + id
        : e.type === 'fill'
          ? '气室 ' + id + ' 取样 H₂'
          : e.type === 'stop'
            ? '活塞 ' + id + ' 到达止点'
            : e.type === 'trigger'
              ? D.actions?.[e.action] || e.text || '联动'
              : e.type === 'hit'
                ? label(w, id) + ' × ' + label(w, peer)
                : e.type === 'cross'
                  ? label(w, id) + ' 过门 ' + peer
                  : e.type === 'meter'
                    ? '仪表 ' + id + (e.direction === 'positive' ? ' 升越阈值' : ' 降越阈值')
                    : label(w, id) + ' ' + names[e.type] + ' ' + peer;
      const event = {
        kind: e.type,
        frame: step,
        seconds: Number.isFinite(e.seconds) ? e.seconds : step * dt,
        id,
        peer,
        key: [
          e.type,
          ...ids,
          ...(e.parents || []),
          e.action || '',
          e.source || 0,
          e.direction || '',
        ].join('/'),
        title,
      };
      if (micro) event.fs = step * D.DT;
      if (e.type === 'trigger')
        Object.assign(event, { action: e.action, ok: e.ok, causeSeconds: e.causeSeconds });
      if (e.type === 'hit') {
        const m = motion(e);
        Object.assign(event, {
          normal: magnitude(e.normalImpulse),
          tangent: magnitude(e.tangentImpulse),
          closing: e.closing,
        });
        if (m) Object.assign(event, m, { deltaK: m.after - m.before, deltaP: diff(m.p1, m.p0) });
      }
      if (Number.isFinite(e.speed)) event.speed = e.speed;
      rows.push(event);
    }
    for (const s of springState(w)) {
      const old = before.find((u) => u.a === s.a && u.b === s.b);
      if (!old) continue;
      // Report crossings of a fixed -1 mm threshold, not a new event for
      // every substep. The sampled event time is the frame boundary.
      const tol = 0.001;
      const kind =
        s.extension < -tol && old.extension >= -tol
          ? 'compress'
          : s.extension >= -tol && old.extension < -tol
            ? 'release'
            : null;
      if (kind)
        rows.push({
          kind,
          frame: step,
          seconds: step * dt,
          id: s.a,
          peer: s.b,
          key: [kind, s.a, s.b].join('/'),
          title: names[kind] + ' ' + s.a + '–' + s.b,
          extension: s.extension,
          elastic: s.potential,
        });
    }
    return rows.sort((a, b) => a.seconds - b.seconds);
  }
  // Match independently by contact pair. Among maximum-cardinality, time-
  // ordered matches, minimize absolute time offsets. A greedy first match can
  // steal a closer observation from a later bounce against the same surface.
  function matchGroup(a, b, window, match) {
    if (!a.length || !b.length) return;
    const allowed = (p, q) => Math.abs(p.e.frame - q.e.frame) <= window;
    if (a.length === b.length && a.every((p, i) => allowed(p, b[i]))) {
      a.forEach((p, i) => match.set(p.index, b[i]));
      return;
    }
    const n = b.length,
      width = n + 1;
    let score = new Int32Array(width),
      cost = new Float64Array(width);
    let next = new Int32Array(width),
      error = new Float64Array(width);
    const path = new Uint8Array((a.length + 1) * width);
    for (let i = 1; i <= a.length; i++) {
      const p = a[i - 1];
      next[0] = 0;
      error[0] = 0;
      for (let j = 1; j <= n; j++) {
        const left = next[j - 1] > score[j] || (next[j - 1] === score[j] && error[j - 1] < cost[j]);
        next[j] = left ? next[j - 1] : score[j];
        error[j] = left ? error[j - 1] : cost[j];
        path[i * width + j] = left ? 1 : 0;
        if (allowed(p, b[j - 1])) {
          const hits = score[j - 1] + 1;
          const dt = cost[j - 1] + Math.abs(p.e.seconds - b[j - 1].e.seconds);
          if (hits > next[j] || (hits === next[j] && dt < error[j])) {
            path[i * width + j] = 2;
            next[j] = hits;
            error[j] = dt;
          }
        }
      }
      [score, next] = [next, score];
      [cost, error] = [error, cost];
    }
    let i = a.length,
      j = n;
    while (i && j) {
      const step = path[i * width + j];
      if (step === 2) {
        match.set(a[--i].index, b[--j]);
      } else if (step === 1) j--;
      else i--;
    }
  }
  function align(expected, observed, until, last, window = 2) {
    if (expected.length > 3000 || observed.length > 3000)
      throw Error('单个事件窗口最多核对 3000 条记录。');
    const links = [],
      seen = new Set(),
      byKey = new Map(),
      match = new Map();
    for (const [side, events] of [expected, observed].entries())
      for (const [index, e] of events.entries()) {
        if (!byKey.has(e.key)) byKey.set(e.key, [[], []]);
        byKey.get(e.key)[side].push({ index, e });
      }
    for (const [a, b] of byKey.values()) matchGroup(a, b, window, match);
    for (const [index, p] of expected.entries()) {
      const best = match.get(index);
      if (best) {
        seen.add(best.index);
        links.push({
          state: 'hit',
          predicted: p,
          observed: best.e,
          delta: best.e.seconds - p.seconds,
        });
      } else
        links.push({
          state: p.frame + window <= until || until >= last ? 'miss' : 'future',
          predicted: p,
        });
    }
    for (const [index, e] of observed.entries())
      if (!seen.has(index)) links.push({ state: 'extra', observed: e });
    links.sort((a, b) => (a.observed || a.predicted).seconds - (b.observed || b.predicted).seconds);
    const matched = seen.size,
      missed = links.filter((x) => x.state === 'miss').length,
      extra = observed.length - matched;
    const n = 2 * matched + missed + extra;
    return {
      links,
      matched,
      missed,
      extra,
      pending: expected.length - missed - matched,
      f1: n ? (2 * matched) / n : null,
    };
  }
  function error(w, forecast) {
    const f = w.frame - forecast.first,
      expected = forecast.states[f];
    if (!expected) return null;
    const rows = [];
    for (const b of expected.bodies) {
      const a = D.byId(w, b.id),
        start = D.byId(forecast.states[0], b.id);
      if (!B.body(a) || b.k !== a.k) continue;
      const baseline = offset(start, B.speed(start), dt * f);
      rows.push({
        id: b.id,
        position: norm(diff(a, b)),
        velocity: norm(diff(B.speed(a), B.speed(b))),
        linear: norm(diff(a, baseline)),
        spin: norm(diff(B.spin(a), B.spin(b))),
      });
    }
    const target = rows.find((r) => r.id === forecast.target);
    return {
      rows,
      position: average(rows, 'position'),
      velocity: average(rows, 'velocity'),
      linear: average(rows, 'linear'),
      changed:
        rows.length !== expected.bodies.length ||
        w.bodies.filter(B.body).length !== expected.bodies.length,
      target: target?.position ?? null,
    };
  }
  // Baseline for interventions. Keep this entirely out of calibration and
  // prediction. Advance the unedited simulation only up to observed time.
  const controls = new WeakMap();
  function contrast(tape, until) {
    const c = tape.page.chain;
    if (!c?.control || until <= c.control.frame) return null;
    const anchor = c.control,
      first = anchor.frame,
      last = c.root.seed.frame + c.root.span;
    const through = Math.min(until, last);
    if (through <= first) return null;
    let history = controls.get(anchor);
    if (!history) {
      history = [structuredClone(anchor)];
      controls.set(anchor, history);
    }
    while (history.at(-1).frame < through) {
      const before = history.at(-1);
      if (before.eventLimit || before.solverLimited) break;
      const w = D.step({ ...structuredClone({ ...before, events: [] }) });
      history.push(w);
    }
    const ref = [],
      actual = [];
    let position = null,
      dx = null,
      shift = null,
      limited = false;
    const target = c.root.target;
    for (let i = first + 1; i <= through; i++) {
      const v = history[i - first],
        w = tape.states[i];
      if (!v || !w || w.eventLimit || w.solverLimited || v.eventLimit || v.solverLimited) {
        limited = true;
        break;
      }
      ref.push(...events(v, springState(history[i - first - 1])));
      const prev = tape.states[i - 1];
      actual.push(...events(w, prev ? springState(prev) : []));
      if (ref.length > 3000 || actual.length > 3000) {
        limited = true;
        break;
      }
      const old = D.byId(v, target),
        o = D.byId(w, target);
      if (B.body(old) && B.body(o) && old.k === o.k) {
        dx = o.x - old.x;
        position = norm(diff(o, old));
        if (!shift && position > 0.001) shift = i;
      } else {
        position = null;
        dx = null;
      }
    }
    if (limited) return { limited: true, first, through, target };
    const match = align(ref, actual, through, last);
    const skipped = match.links.filter((x) => x.state === 'miss').map((x) => x.predicted);
    const added = match.links
      .filter((x) => x.state === 'extra' && (x.observed.frame + 2 <= through || through === last))
      .map((x) => x.observed);
    const shifted = match.links
      .filter((x) => x.state === 'hit' && Math.abs(x.delta) > 0.00001)
      .map((x) => ({ event: x.observed, delay: x.delta }));
    return { limited: false, first, through, target, shift, position, dx, skipped, added, shifted };
  }
  function consequence(c) {
    if (!c) return [];
    if (c.limited) return ['对照存在求解或记录上限，未判断干预影响。'];
    const notes = [];
    const describe = (ev) =>
      ev
        .slice(0, 4)
        .map((x) => x.title + '（' + x.frame + ' 步）')
        .join('、') + (ev.length > 4 ? '等 ' + ev.length + ' 项' : '');
    if (c.position != null)
      notes.push(
        '第 ' +
          c.through +
          ' 步，目标 ' +
          c.target +
          ' 与未改动模拟相距 ' +
          distance(c.position) +
          '。' +
          (c.shift ? '第 ' + c.shift + ' 步首次相差超过 1 mm。' : ''),
      );
    if (c.skipped.length) notes.push('干预后未再匹配到 ' + describe(c.skipped) + '。');
    if (c.added.length) notes.push('干预后新增 ' + describe(c.added) + '。');
    if (c.shifted.length) {
      const u = c.shifted[0];
      notes.push(
        '最早时间变化为「' +
          u.event.title +
          '」，' +
          (u.delay > 0 ? '延后' : '提前') +
          fmt(Math.abs(u.delay) * 1000) +
          ' ms。',
      );
    }
    return notes;
  }
  function measure(tape, forecast, original = null) {
    if (!forecast) return null;
    const { first, last, target } = forecast,
      until = Math.min(tape.now.frame, last);
    const rows = [],
      observed = [],
      limits = [],
      unavailable = [],
      byObject = new Map();
    let missing = 0,
      changed = 0,
      oldMean = [];
    for (let i = first + 1; i <= until; i++) {
      const w = tape.states[i];
      if (!w || !w.macro) {
        missing++;
        unavailable.push(i);
        continue;
      }
      const prior = tape.states[i - 1];
      const frame = error(w, forecast);
      if (frame.changed) changed++;
      if (w.eventLimit || w.solverLimited) limits.push(i);
      if (!frame.rows.length) {
        missing++;
        unavailable.push(i);
        continue;
      }
      for (const x of frame.rows) {
        const r = byObject.get(x.id) || { id: x.id, count: 0, position: 0, velocity: 0, peak: 0 };
        r.count++;
        r.position += x.position;
        r.velocity += x.velocity;
        r.peak = Math.max(x.position, r.peak);
        byObject.set(x.id, r);
      }
      const log = events(w, prior ? springState(prior) : []);
      if (observed.length + log.length > 3000) {
        if (!limits.includes(i)) limits.push(i);
      }
      observed.push(...log.slice(0, 3000 - observed.length));
      const o = D.byId(w, target),
        b = D.byId(forecast.states[i - first], target);
      const old = original && error(w, original);
      if (old)
        for (const a of frame.rows) {
          const previous = old.rows.find((y) => y.id === a.id);
          if (previous) oldMean.push({ old: previous.position, updated: a.position, frame: i });
        }
      const sys = M.coupling.totals(w);
      rows.push({
        frame: i,
        seconds: i * dt,
        position: frame.position,
        linear: frame.linear,
        velocity: frame.velocity,
        target: frame.target,
        cells: cellPairs(w, forecast.states[i - first]),
        species: species(w),
        predictedSpecies: forecast.states[i - first].species,
        previous: old?.position ?? null,
        range: forecast.envelope?.[i - first] ?? null,
        actual: B.body(o) ? xyz(o) : null,
        predicted: b ? xyz(b) : null,
        energy: sys.energy,
        kinetic: sys.kinetic,
        elastic: sys.elastic,
        momentum: sys.momentum,
        compression: Math.max(0, ...springState(w).map((s) => -s.extension)),
        events: log.length,
        flags: [
          w.eventLimit || w.solverLimited ? 'limit' : '',
          frame.changed ? 'objects' : '',
          tape.edits.has(i) ? 'edit' : '',
        ].filter(Boolean),
      });
    }
    const objects = [...byObject.values()]
      .map((r) => ({ ...r, position: r.position / r.count, velocity: r.velocity / r.count }))
      .sort((a, b) => b.position - a.position);
    const overlap = oldMean.length
      ? {
          old: average(oldMean, 'old'),
          updated: average(oldMean, 'updated'),
          count: oldMean.length,
          frames: new Set(oldMean.map((o) => o.frame)).size,
        }
      : null;
    const links = align(forecast.events, observed, until, last);
    const previous =
      original && until > first && original.last > first
        ? align(
            original.events.filter((e) => e.frame > first && e.frame <= last),
            observed.filter((e) => e.frame <= original.last),
            Math.min(until, original.last),
            Math.min(last, original.last),
          )
        : null;
    const changes = (tape.page.chain?.changes || []).filter(
      (c) => c.frame >= first && c.frame <= until,
    );
    const result = {
      first,
      last,
      until,
      gas: gasStats(rows),
      contrast: contrast(tape, until),
      rows,
      objects,
      observed,
      links,
      previous,
      missing,
      limits,
      unavailable,
      changed,
      overlap,
      changes,
      constrained: forecast.limited.length,
      method: forecast.method,
      complete:
        until === last && !missing && !limits.length && !forecast.limited.length && !changed,
      average: average(rows, 'position'),
      speed: average(rows, 'velocity'),
      linear: average(rows, 'linear'),
      peak: rows.length ? Math.max(...rows.map((x) => x.position)) : null,
      firstGap: rows.find((r) => r.position > 0.05)?.frame ?? null,
    };
    if (['refined', 'audit'].includes(forecast.profile))
      result.diagnostics = R.compare(tape, forecast, result, { align, error });
    if (tape.page.chain?.external)
      result.external = O.compare(tape.page.chain.external, tape, forecast);
    return result;
  }
  const distance = (n) =>
    !Number.isFinite(n)
      ? '—'
      : n === 0
        ? '0 m'
        : n < 0.01
          ? fmt(n * 1000) + ' mm'
          : n < 1
            ? fmt(n * 100) + ' cm'
            : fmt(n) + ' m';
  const vector = (v) => (v ? ['x', 'y', 'z'].map((k) => fmt(v[k])).join(' / ') : '—');
  const clean = (x) => String(x).replace(/[\r\n<>[\]`|*!_]/g, ' ');
  function signals(m, details = true) {
    const notes = [];
    if (m.limits.length || m.constrained)
      notes.push('有求解器或事件记录达到上限，需减速或缩短窗口。');
    if (m.changed) notes.push('场景组成已改变，只比较同编号、同类型的运动体。');
    if (m.missing) notes.push('缺少 ' + m.missing + ' 个可配对时刻，未按零误差计入。');
    if (m.method === 'reuse') notes.push('沿用首轮标定，未重新探测材料。');
    if (m.until < m.first) notes.push('尚未回到冻结时刻。');
    if (m.overlap)
      notes.push(
        '同一批 ' +
          m.overlap.count +
          ' 个位置，原预测 ' +
          distance(m.overlap.old) +
          '，重推 ' +
          distance(m.overlap.updated) +
          '。',
      );
    if (m.firstGap != null) notes.push('第 ' + m.firstGap + ' 步全体平均偏差首次超过 5 cm。');
    if (details && m.external) notes.push(...O.signals(m.external));
    if (details && m.diagnostics) notes.push(...R.signals(m.diagnostics));
    notes.push(...consequence(m.contrast));
    return notes;
  }
  function outline(m) {
    if (!m) return '';
    const l = m.links;
    return (
      (m.complete ? '窗口完成' : m.until < m.last ? '核对中' : '窗口有缺项') +
      ' · ' +
      m.rows.length +
      ' / ' +
      (m.last - m.first) +
      ' 步 · ' +
      m.objects.length +
      ' 个运动体。平均位置偏差 ' +
      distance(m.average) +
      '，初速度直线外推 ' +
      distance(m.linear) +
      '。事件匹配 ' +
      l.matched +
      ' 次，未发生 ' +
      l.missed +
      ' 次，额外发生 ' +
      l.extra +
      ' 次，待核对 ' +
      l.pending +
      ' 次。'
    );
  }
  function eventTime(e) {
    return !e
      ? '—'
      : (Number.isFinite(e.fs) ? fmt(e.fs) + ' fs' : fmt(e.seconds) + ' s') +
          '（第 ' +
          e.frame +
          ' 步）';
  }
  function markdown(m, forecast) {
    const c = forecast.check,
      l = m.links;
    return [
      '## 连续多体推演',
      '',
      '冻结于第 ' +
        m.first +
        ' 步，窗口终点为第 ' +
        m.last +
        ' 步，观测截至第 ' +
        m.until +
        ' 步。目标编号 ' +
        forecast.target +
        '。',
      '',
      outline(m),
      '',
      ...signals(m).map((x) => '- ' + clean(x)),
      ...m.changes.map((x) => '- 干预，第 ' + x.frame + ' 步，' + clean(x.action)),
      '',
      '从独立标定副本学习接触和弹簧参数。留出速度向量平均差 ' +
        fmt(c.speedMAE) +
        ' m/s' +
        (c.forceCount ? '，留出载荷平均差 ' + fmt(c.forceMAE) + ' N' : '') +
        '。位置按每步同身份运动体三维距离取均值，再按步平均。新旧对照仅取同物体、同时刻。',
      '预测和实时模拟共用力学方程，使用不同步长与参数。用模拟读数标定，未做实物验证。上下两次参数扰动只反映灵敏度。',
      '',
      ...(m.gas.length
        ? [
            '### 气室与负载',
            '',
            '按步同步，微观每步 0.1 fs，宏观每步 0.05 s。微观模拟以 H₂ 为取样模板，气量独立指定。两种时间尺度不代表真实连续时长。',
            '',
            ...m.gas.map(
              (o) =>
                '- 气室 ' +
                o.id +
                '，压强平均差 ' +
                fmt(o.pressureMAE) +
                ' kPa，峰值差 ' +
                fmt(o.peakPressure) +
                ' kPa' +
                (o.strokeMAE == null
                  ? ''
                  : '，行程平均差 ' +
                    distance(o.strokeMAE) +
                    '，峰值差 ' +
                    distance(o.peakStroke)) +
                '。',
            ),
            '',
          ]
        : []),
      '### 各运动体',
      '',
      '| 编号 | 步数 | 平均位置差 | 最大位置差 | 平均速度差 m/s |',
      '|---|---|---|---|---|',
      ...m.objects.map(
        (o) =>
          '| ' +
          [o.id, o.count, distance(o.position), distance(o.peak), fmt(o.velocity)].join(' | ') +
          ' |',
      ),
      '',
      ...(m.external ? [O.markdown(m.external), ''] : []),
      ...(m.diagnostics ? [R.markdown(m.diagnostics), ''] : []),
      '### 事件核对',
      '',
      '同一事件类型与相关对象，在 ±2 步内一对一匹配。弹簧以压缩 1 mm 为界。冲量单位为 N·s，能量含转动，单位为 J。多接触和固定约束可交换动量，同步接触的动能变化不可累加。',
      '',
      '| 事件 | 预测时刻 | 模拟时刻 | 核对 | 法向冲量 | 切向冲量 | 动能变化 | Δp 三轴 |',
      '|---|---|---|---|---|---|---|---|',
      ...l.links.map(
        ({ predicted: p, observed: a, state }) =>
          '| ' +
          [
            clean((a || p).title),
            eventTime(p),
            eventTime(a),
            status[state],
            fmt(a?.normal),
            fmt(a?.tangent),
            fmt(a?.deltaK),
            vector(a?.deltaP),
          ].join(' | ') +
          ' |',
      ),
    ].join('\n');
  }
  const status = { hit: '匹配', miss: '未发生', extra: '额外发生', future: '待核对' };
  function csv(m, events = false) {
    const v = (o) => [o?.x, o?.y, o?.z];
    const rows = events
      ? [
          'kind,id,peer,status,t_expected_s,t_sim_s,delta_s,micro_expected_fs,micro_sim_fs,normal_Ns,tangent_Ns,before_J,after_J,delta_J,delta_px,delta_py,delta_pz,scope,action,success'.split(
            ',',
          ),
          ...m.links.links.map(({ predicted: p, observed: a, state, delta }) => {
            const e = a || p;
            return [
              e.kind,
              e.id,
              e.peer,
              state,
              p?.seconds,
              a?.seconds,
              delta,
              p?.fs,
              a?.fs,
              a?.normal,
              a?.tangent,
              a?.before,
              a?.after,
              a?.deltaK,
              ...v(a?.deltaP),
              a?.scope,
              e.action,
              a?.ok,
            ];
          }),
        ]
      : [
          'frame,seconds,mean_position_m,mean_velocity_m_s,uniform_m,previous_mean_m,target_error_m,sensitivity_m,target_x_m,target_y_m,target_z_m,predicted_x_m,predicted_y_m,predicted_z_m,energy_J,kinetic_J,spring_J,momentum_x,momentum_y,momentum_z,max_compression_m,events,flags'.split(
            ',',
          ),
          ...m.rows.map((x) => [
            x.frame,
            x.seconds,
            x.position,
            x.velocity,
            x.linear,
            x.previous,
            x.target,
            x.range,
            ...v(x.actual),
            ...v(x.predicted),
            x.energy,
            x.kinetic,
            x.elastic,
            ...v(x.momentum),
            x.compression,
            x.events,
            x.flags.join('+'),
          ]),
        ];
    return (
      '\uFEFF' +
      rows
        .map((row) =>
          row
            .map((x) =>
              typeof x === 'string'
                ? x.replace(/^[=+@-]/, "'$&").replace(/[,\r\n]/g, ' ')
                : (x ?? ''),
            )
            .join(','),
        )
        .join('\r\n') +
      '\r\n'
    );
  }
  function gasCSV(m) {
    const rows = [
      [
        'frame',
        'macro_s',
        'micro_fs',
        'cell',
        'actual_fill',
        'forecast_fill',
        'pressure_kPa',
        'forecast_kPa',
        'volume_L',
        'forecast_L',
        'temperature_K',
        'forecast_K',
        'stroke_m',
        'forecast_m',
        'force_N',
        'forecast_N',
        'work_J',
        'forecast_J',
        'H',
        'forecast_H',
        'H2',
        'forecast_H2',
      ],
    ];
    for (const r of m.rows) {
      for (const { id, actual: a, predicted: p } of r.cells) {
        rows.push([
          r.frame,
          r.seconds,
          r.frame * D.DT,
          id,
          +a.filled,
          +p.filled,
          a.pressure,
          p.pressure,
          a.volume,
          p.volume,
          a.temperature,
          p.temperature,
          a.stroke,
          p.stroke,
          a.force,
          p.force,
          a.work,
          p.work,
          r.species.h,
          r.predictedSpecies.h,
          r.species.m,
          r.predictedSpecies.m,
        ]);
      }
    }
    return '\uFEFF' + rows.map((row) => row.join(',')).join('\r\n') + '\r\n';
  }
  return {
    species,
    cells,
    gasCSV,
    names,
    status,
    contrast,
    consequence,
    springState,
    events,
    align,
    error,
    measure,
    distance,
    vector,
    outline,
    signals,
    markdown,
    csv,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveChainEvidence;
