'use strict';
// Independent numerical sensitivity and binding diagnostics. No function in
// this module adjusts the world, chooses a winner, or trains on the reference.
const LiveResolution = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const W = node ? require('./hydrogen-refined.js') : HydrogenRefined;
  const old = node ? require('./weights.js') : HydrogenWeights;
  const { dt, body } = D.macro;
  const names = { fast: '快速预测', primary: '同步预测', half: '加密复算', actual: '主模拟' };
  const n = (x) => (Number.isFinite(x) ? String(+x.toPrecision(6)) : '—');
  const mean = (a) => (a.length ? a.reduce((t, x) => t + x, 0) / a.length : null);
  const time = (x) => (Number.isFinite(x) ? x.toFixed(6) : '—');
  const columns = ['fast', 'primary', 'half', 'actual'];
  function sample(w, mode = 'actual') {
    const rigid = w.bodies.some(body.rigid);
    const steps = w.solverSteps ?? (mode === 'fast' ? 9 : D.macro.substeps);
    const g = Math.hypot(w.macro.gx, w.macro.gy, w.macro.gravity);
    const atoms = w.bodies.filter((o) => o.k === 'h');
    const pairs = [];
    const range = (mode === 'fast' ? old : W).range;
    for (let i = 0; i < atoms.length; i++)
      for (let j = 0; j < i; j++) {
        const a = atoms[j],
          b = atoms[i];
        if (D.blocked(w, a, b) || a.held || b.held) continue;
        const { r, energy, time } = D.contact(a, b, w);
        pairs.push({ key: D.identity(a, b), r, energy, time, bond: false });
      }
    // A successful reaction consumes both H atoms. Keep the actual terminal
    // sample with its parent IDs so the last 0.1 fs does not disappear.
    for (const e of D.frameEvents(w))
      if (
        e.type === 'm' &&
        e.parents?.length === 2 &&
        Number.isFinite(e.r) &&
        Number.isFinite(e.time) &&
        Number.isFinite(e.energy)
      )
        pairs.push({
          key: [...e.parents].sort((a, b) => a - b).join('/'),
          r: e.r,
          energy: e.energy,
          time: e.time,
          bond: true,
        });
    pairs.sort((a, b) => b.time - a.time || a.r - b.r);
    return {
      steps,
      threshold: rigid ? Math.max(1e-6, ((4.5 * dt) / steps) * g) : null,
      count: pairs.length,
      pairs: pairs.slice(0, 8),
      outside: mode === 'actual' ? 0 : pairs.filter((x) => x.r < range[0] || x.r > range[1]).length,
    };
  }
  function scores(links, positions, pressure, stroke, observed) {
    const valid = links.links.filter((x) => x.state === 'hit');
    const macro = valid.filter((x) => x.observed.fs == null);
    const micro = valid.filter((x) => x.observed.fs != null);
    return {
      position: mean(positions),
      matched: links.matched,
      extra: links.extra,
      missed: links.missed,
      sameFrame: valid.filter((x) => x.predicted.frame === x.observed.frame).length,
      pending: links.pending,
      f1: links.f1,
      observed,
      secondsMAE: mean(macro.map((x) => Math.abs(x.delta))),
      fsMAE: mean(micro.map((x) => Math.abs(x.predicted.fs - x.observed.fs))),
      pressureMAE: mean(pressure),
      strokeMAE: mean(stroke),
    };
  }
  // Count contacts by object pair AND frame, not just by title. The event
  // ledger uses its own ±2-frame tolerance and reports timing separately.
  function contacts(paths, until) {
    const groups = new Map();
    for (const [key, events] of Object.entries(paths))
      for (const e of events) {
        if (e.kind !== 'hit' || e.frame > until) continue;
        const id = e.frame + ':' + e.key;
        if (!groups.has(id))
          groups.set(id, {
            frame: e.frame,
            pair: [e.id, e.peer].sort((a, b) => a - b).join('/'),
            times: {},
          });
        const group = groups.get(id);
        (group.times[key] ??= []).push({
          seconds: e.seconds,
          closing: e.closing,
          normal: e.normal,
        });
      }
    return [...groups.values()]
      .sort((a, b) => a.frame - b.frame)
      .flatMap((g) => {
        const counts = Object.keys(paths).map((k) => (g.times[k] ??= []).length);
        const changed = Math.max(...counts) !== Math.min(...counts);
        return changed || Math.max(...counts) > 1 ? [{ ...g, changed }] : [];
      });
  }
  const sampleCache = new WeakMap();
  function observed(w) {
    if (!sampleCache.has(w)) sampleCache.set(w, sample(w));
    return sampleCache.get(w);
  }
  function compare(tape, a, m, { align, error }) {
    const variants = { primary: a, ...a.alternatives };
    const groups = {};
    const series = [],
      bonds = [],
      events = { actual: m.observed },
      metrics = {};
    const list = Object.keys(variants);
    for (const [key, p] of Object.entries(variants)) {
      events[key] = p.events;
      groups[key] = { positions: [], pressure: [], stroke: [], outside: 0 };
    }
    let clipped = 0;
    for (const row of m.rows) {
      const frame = row.frame,
        w = tape.states[frame],
        i = frame - a.first;
      const actual = observed(w);
      const samples = { actual };
      const position = {},
        pressure = {},
        stroke = {};
      for (const [key, path] of Object.entries(variants)) {
        const state = path.states[i],
          d = state.diagnostics;
        samples[key] = d;
        const g = groups[key];
        g.outside += d.outside;
        position[key] = key === 'primary' ? row.position : (error(w, path)?.position ?? null);
        if (position[key] != null) g.positions.push(position[key]);
        let p = [],
          s = [];
        for (const z of row.cells) {
          const c = state.cells.find((c) => c.id === z.id);
          if (!c) continue;
          p.push(Math.abs(c.pressure - z.actual.pressure));
          if (c.stroke != null && z.actual.stroke != null)
            s.push(Math.abs(c.stroke - z.actual.stroke));
        }
        pressure[key] = mean(p);
        stroke[key] = mean(s);
        g.pressure.push(...p);
        g.stroke.push(...s);
      }
      const steps = {},
        threshold = {},
        pairs = new Map();
      for (const [key, d] of Object.entries(samples)) {
        steps[key] = d.steps;
        threshold[key] = d.threshold;
        if (d.count > d.pairs.length) clipped++;
        for (const p of d.pairs) {
          if (!pairs.has(p.key)) pairs.set(p.key, { frame, key: p.key });
          pairs.get(p.key)[key] = p;
        }
      }
      for (const b of pairs.values()) {
        b.disagree = list.filter((k) => b.actual && b[k] && b[k].time !== b.actual.time);
        bonds.push(b);
      }
      series.push({ frame, steps, threshold, position, pressure, stroke });
    }
    for (const [key, path] of Object.entries(variants)) {
      const g = groups[key];
      const links = key === 'primary' ? m.links : align(path.events, m.observed, m.until, m.last);
      metrics[key] = {
        ...scores(links, g.positions, g.pressure, g.stroke, m.observed.length),
        outside: g.outside,
      };
    }
    const bursts = contacts(events, m.until);
    const first = bonds.find((b) => b.disagree.length) || null;
    const terminal = Object.fromEntries(
      Object.keys(events).map((k) => [k, bonds.find((b) => b[k]?.bond)?.frame ?? null]),
    );
    return {
      profile: a.profile,
      resolution: a.resolution ?? 0.01,
      training: {
        name: W.name,
        domain: W.range,
        examples: W.examples,
        trajectories: W.trajectories,
      },
      metrics,
      series,
      bursts,
      bonds,
      clipped,
      first,
      terminal,
      through: m.until,
      complete: m.complete,
    };
  }
  function signals(d) {
    const notes = [],
      b = d.first;
    if (d.metrics.fast && d.series.length) {
      const describe = (key) => names[key] + ' ' + n(d.metrics[key].position * 1000) + ' mm';
      notes.push(
        '同一组标定读数下的平均位置误差为' +
          ['fast', 'primary', 'half'].map(describe).join('，') +
          '。',
      );
    }
    const z = d.bursts.find((x) => x.changed);
    if (z)
      notes.push(
        '第 ' +
          z.frame +
          ' 步对象 ' +
          z.pair +
          ' 的帧内接触数不同。逐次核对时刻，跨帧移动也会改变计数。',
      );
    if (b)
      notes.push(
        '第 ' +
          b.frame +
          ' 步氢原子 ' +
          b.key +
          ' 的束缚计时首次分叉。' +
          b.disagree.map((k) => names[k] + ' ' + n(b[k].time) + ' fs').join('，') +
          '，主模拟 ' +
          n(b.actual.time) +
          ' fs。',
      );
    if (d.clipped) notes.push('氢原子配对较多，每条路径每步仅展示计时最长或距离最近的八对。');
    if (Object.values(d.metrics).some((x) => x.outside))
      notes.push('有氢原子间距超出力模型训练区间，相关结果属于外推。');
    return notes;
  }
  function markdown(d) {
    const keys = columns.filter((k) => d.metrics[k]);
    const z = d.bursts.find((x) => x.changed) || d.bursts[0],
      b = d.first;
    return [
      '### 步长与成键核对',
      '',
      '标定读数分辨率 ' +
        n(d.resolution) +
        ' m/s 与 ' +
        n(d.resolution) +
        ' N。同步预测使用主模拟的积分设置，接触参数由探测读数拟合。加密复算只对宏观部分请求双倍子步，受求解器上限约束。',
      '',
      '| 路径 | 位置均差 m | 事件匹配 / 观测 | 同步数匹配 | 宏观时差均值 s | 微观时差均值 fs | 压力均差 kPa | 行程均差 m |',
      '|---|---|---|---|---|---|---|---|',
      ...keys.map((k) => {
        const x = d.metrics[k];
        return (
          '| ' +
          [
            names[k],
            n(x.position),
            x.matched + ' / ' + x.observed,
            x.sameFrame,
            n(x.secondsMAE),
            n(x.fsMAE),
            n(x.pressureMAE),
            n(x.strokeMAE),
          ].join(' | ') +
          ' |'
        );
      }),
      '',
      ...(z
        ? [
            '第 ' + z.frame + ' 步，对象 ' + z.pair + '。同一物体可多次短时分离再接触。',
            '',
            ...columns
              .filter((k) => z.times[k])
              .map(
                (k) =>
                  '- ' +
                  names[k] +
                  ' · ' +
                  (z.times[k].map((t) => time(t.seconds) + ' s').join('、') || '本步无碰撞'),
              ),
            '',
          ]
        : []),
      ...(b
        ? [
            '氢原子 ' + b.key + ' 在第 ' + b.frame + ' 步的第一处计时差异',
            '',
            ...columns
              .filter((k) => b[k])
              .map(
                (k) =>
                  '- ' +
                  names[k] +
                  ' · ' +
                  n(b[k].r) +
                  ' Å，' +
                  n(b[k].energy) +
                  ' eV，累计 ' +
                  n(b[k].time) +
                  ' fs。',
              ),
            '',
          ]
        : []),
      d.training.name +
        ' 从 ' +
        d.training.trajectories +
        ' 条模拟轨迹学习自由氢原子之间的径向加速度。成键判据、传感器和气室方程共用。步长对照检验数值敏感性，现实准确度需要独立观测。',
    ].join('\n');
  }
  function csv(d, binding = false) {
    const keys = columns.filter((k) => d.metrics[k] || k === 'actual');
    const fields = binding
      ? ['r_A', 'energy_eV', 'bound_fs', 'formed']
      : [
          'substeps',
          'impact_threshold_m_s',
          'position_error_m',
          'pressure_mae_kPa',
          'stroke_mae_m',
        ];
    const header = [
      'frame',
      ...(binding ? ['atom_a', 'atom_b'] : []),
      ...keys.flatMap((k) => fields.map((f) => k + '_' + f)),
    ];
    const rows = binding
      ? d.bonds.map((r) => [
          r.frame,
          ...r.key.split('/'),
          ...keys.flatMap((k) => [r[k]?.r, r[k]?.energy, r[k]?.time, r[k] ? +r[k].bond : null]),
        ])
      : d.series.map((r) => [
          r.frame,
          ...keys.flatMap((k) => [
            r.steps[k],
            r.threshold[k],
            r.position[k],
            r.pressure[k],
            r.stroke[k],
          ]),
        ]);
    return [header, ...rows].map((row) => row.join(',')).join('\n') + '\n';
  }
  return { names, columns, sample, compare, signals, markdown, csv };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveResolution;
