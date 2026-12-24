'use strict';
// Independent holdout readings. The forecaster and contact learner never
// receive this file. Timestamps use the absolute mechanical experiment clock.
const LiveObservations = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const P = D.macro.pneumatics;
  const dt = D.macro.dt,
    maxBytes = 65536,
    maxRows = 720;
  const labels = {
    x_m: 'X 位置',
    y_m: 'Y 位置',
    z_m: 'Z 位置',
    pressure_kPa: '气压',
    stroke_m: '活塞行程',
  };
  const reasons = {
    ok: '已比较',
    early: '早于本轮',
    later: '超出本轮',
    pending: '待运行',
    missing: '缺少状态',
    edit: '跨越修改',
    jump: '跨越取样',
    impact: '跨越碰撞',
    limit: '求解器受限',
  };
  const units = (k) => (k === 'pressure_kPa' ? 'kPa' : 'm');
  const axis = (k) => ['x_m', 'y_m', 'z_m'].includes(k);
  const numeric = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
  const id = (x) => Number.isSafeInteger(x) && x > 0 && x <= 1e6;
  const fmt = (x) => (Number.isFinite(x) ? String(+x.toPrecision(6)) : '—');
  function parse(text) {
    if (typeof text !== 'string' || text.length > maxBytes)
      throw Error('请输入不超过 64 KiB 的数字 CSV。');
    const lines = text
      .replace(/^\uFEFF/, '')
      .trim()
      .split(/\r\n?|\n/);
    if (lines.length < 2 || lines.length > maxRows + 1)
      throw Error('请提供一行列名和 1 至 720 行读数。');
    const [clock, ...keys] = lines[0].split(',').map((s) => s.trim());
    if (!['t_s', 'frame'].includes(clock))
      throw Error('首列应为 t_s（全局秒数）或 frame（全局步号）。');
    if (
      !keys.length ||
      new Set(keys).size !== keys.length ||
      !keys.every((k) => Object.hasOwn(labels, k))
    )
      throw Error('请从 x_m、y_m、z_m、pressure_kPa、stroke_m 中选取不重复的列。');
    let previous = -1;
    const rows = lines.slice(1).map((line, i) => {
      const cells = line.split(',').map((s) => s.trim());
      const fail = (err) => {
        throw Error('第 ' + (i + 2) + ' 行' + err);
      };
      if (cells.length !== keys.length + 1) fail('的列数和表头不一致。');
      if (cells.some((s) => !numeric.test(s) || !Number.isFinite(+s) || Math.abs(+s) > 1e12))
        fail('请填入有限数字，不能留空或使用公式。');
      const [x, ...values] = cells.map(Number);
      if (x < 0 || (clock === 'frame' && !Number.isSafeInteger(x)))
        fail('的时间必须非负，步号必须是整数。');
      if (keys.some((k, j) => k === 'pressure_kPa' && values[j] < 0)) fail('的绝对压强不能为负。');
      let f = clock === 'frame' ? x : x / dt;
      if (Math.abs(f - Math.round(f)) < 1e-8) f = Math.round(f);
      if (f > 1e6 || f <= previous) fail('的时刻必须严格递增，且不能超过第 1000000 步。');
      previous = f;
      return { frame: f, seconds: clock === 'frame' ? x * dt : x, values };
    });
    return { keys, rows, clock };
  }
  function restore(input) {
    if (
      !input ||
      typeof input.source !== 'string' ||
      !input.source.trim() ||
      input.source.length > 80 ||
      /[\x00-\x1f\x7f]/.test(input.source)
    )
      throw Error('请用 1 至 80 个字填写读数来源。');
    if (!['instrument', 'reference'].includes(input.kind)) throw Error('请选择实测或参考数据。');
    if (input.interpolation !== undefined && !['linear', 'hermite'].includes(input.interpolation))
      throw Error('位置插值方式无效。');
    if (input.fitGravity !== undefined && typeof input.fitGravity !== 'boolean')
      throw Error('重力估计选项无效。');
    const { keys } = parse(input.csv);
    if (input.fitGravity && !keys.includes('z_m')) throw Error('估计重力需要 z_m 高度列。');
    const body = keys.some(axis),
      gas = keys.some((k) => !axis(k));
    if (body && !id(input.target)) throw Error('位置列需要选定跟踪物体。');
    if (gas && !id(input.cell)) throw Error('气压或行程列需要选定气室。');
    return {
      kind: input.kind,
      ...(input.fitGravity ? { fitGravity: true } : {}),
      ...(input.interpolation ? { interpolation: input.interpolation } : {}),
      source: input.source.trim(),
      csv: input.csv.trim(),
      ...(body ? { target: input.target } : {}),
      ...(gas ? { cell: input.cell } : {}),
    };
  }
  function bind(input, initial) {
    const data = restore(input);
    if (data.target && !initial.bodies.some((o) => o.id === data.target && D.macro.isBody(o)))
      throw Error('本轮初态找不到这个运动体。');
    const cell = initial.bodies.find((o) => o.id === data.cell && o.k === 'cell');
    if (data.cell && !cell) throw Error('本轮初态找不到这个气室。');
    if (parse(data.csv).keys.includes('stroke_m') && !P.pairs(initial).some((p) => p.c === cell))
      throw Error('请选择装有活塞的气室。');
    return data;
  }
  function extract(w, s, reading, key) {
    if (!w || !s || !w.macro) return null;
    if (axis(key)) {
      const a = D.byId(w, reading.target),
        p = D.byId(s, reading.target);
      if (!D.macro.isBody(a) || a.k !== p?.k) return null;
      const v = 'v' + key[0];
      return { simulated: a[key[0]], predicted: p[key[0]], simulatedV: a[v], predictedV: p[v] };
    }
    const c = D.byId(w, reading.cell),
      p = s.cells.find((x) => x.id === reading.cell);
    if (c?.k !== 'cell' || !p) return null;
    const pressure = key === 'pressure_kPa';
    const pair = !pressure && P.pairs(w).find((x) => x.c === c);
    const simulated = pressure ? D.gas(c).pressure : pair ? P.read(pair).x : null;
    const predicted = pressure ? p.pressure : p.stroke;
    if (!Number.isFinite(simulated) || !Number.isFinite(predicted)) return null;
    return { simulated, predicted, filled: !!c.feed, expected: p.filled };
  }
  function stats(rows, key) {
    let bias = 0,
      abs = 0,
      sq = 0,
      peak = -1,
      at = null;
    for (const r of rows) {
      const e = r[key] - r.measured;
      bias += e;
      abs += Math.abs(e);
      sq += e * e;
      if (Math.abs(e) > peak) {
        peak = Math.abs(e);
        at = r.frame;
      }
    }
    const n = rows.length;
    return n ? { mae: abs / n, rmse: Math.sqrt(sq / n), bias: bias / n, peak, at } : null;
  }
  // An opt-in second analysis, separate from the frozen forecast. No paired
  // height from the back half enters the gravity estimate. Require a pure
  // vertical free-flight equation and a fully observed ordered holdout.
  function gravity(tape, a, channel, target) {
    const samples = channel.samples;
    if (samples.length < 6) return { reason: '至少需要六个有序的高度读数。' };
    if (samples.some((s) => s.status === 'pending')) return { reason: '等待读数时刻全部到达。' };
    const excluded = [
      ...new Set(samples.filter((s) => s.status !== 'ok').map((s) => reasons[s.status])),
    ];
    if (excluded.length)
      return { reason: '存在无法使用的高度读数（' + excluded.join('、') + '）。' };
    const seed = tape.states[a.first],
      ball = seed && D.byId(seed, target);
    if (
      !D.macro.isBall(ball) ||
      ball.pin ||
      ball.held ||
      seed.macro.air ||
      ball.fz ||
      ['springs', 'pistons', 'hinges', 'rods', 'triggers'].some((key) => seed[key]?.length)
    )
      return { reason: '只适用于无空气、无竖向外力、无机械连接或联动的自由球。' };
    const end = Math.ceil(samples.at(-1).frame);
    for (let i = a.first + 1; i <= end; i++) {
      const w = tape.states[i];
      if (
        !w ||
        w.solverLimited ||
        w.eventLimit ||
        tape.edits.has(i) ||
        tape.page.moves?.[i] ||
        D.frameEvents(w).some((e) => e.type === 'hit' && [e.id, e.target].includes(target))
      )
        return { reason: '取样结束前出现手动修改、碰撞或缺帧。' };
    }
    const rows = samples.map((s) => {
      const t = (s.frame - a.first) * dt;
      return { x: 0.5 * t * t, y: ball.z + ball.vz * t - s.measured, seconds: s.seconds };
    });
    const n = Math.floor(rows.length / 2);
    const train = rows.slice(0, n),
      test = rows.slice(n);
    const sum = (f) => train.reduce((s, r) => s + f(r), 0);
    const xx = sum((r) => r.x * r.x);
    if (xx < 1e-14) return { reason: '采样时间过短，无法稳定估计重力。' };
    const estimated = sum((r) => r.x * r.y) / xx;
    const baseline = seed.macro.gravity;
    if (!Number.isFinite(estimated) || Math.abs(estimated) > 1e4)
      return { reason: '拟合值超出范围，请检查坐标、秒和米。' };
    const mae = (g, items) => items.reduce((s, r) => s + Math.abs(r.y - r.x * g), 0) / items.length;
    return {
      estimated,
      baseline,
      train: n,
      test: test.length,
      cutoff: train.at(-1).seconds,
      trainMAE: mae(estimated, train),
      baseMAE: mae(baseline, test),
      testMAE: mae(estimated, test),
    };
  }
  function gravityNote(g) {
    if (g.reason) return '重力估计暂不可用。' + g.reason;
    return (
      '仅用前 ' +
      g.train +
      ' 点拟合出 g = ' +
      fmt(g.estimated) +
      ' m/s²。后 ' +
      g.test +
      ' 点高度平均绝对误差从 ' +
      fmt(g.baseMAE * 1000) +
      ' mm ' +
      (g.testMAE > g.baseMAE ? '增至 ' : g.testMAE < g.baseMAE ? '降至 ' : '保持在 ') +
      fmt(g.testMAE * 1000) +
      ' mm。'
    );
  }
  function compare(input, tape, a) {
    const data = restore(input),
      { keys, rows } = parse(data.csv);
    const until = Math.min(tape.now.frame, a.last);
    const interpolation = data.interpolation ?? 'linear';
    const impact = (e) =>
      ['hit', 'stop'].includes(e.kind ?? e.type) && [e.id, e.peer, e.target].includes(data.target);
    const contacts = new Set(a.events.filter(impact).map((e) => e.frame));
    const channels = keys.map((key, j) => {
      const samples = rows.map(({ frame, seconds, values }) => {
        const left = Math.floor(frame),
          right = Math.ceil(frame),
          mix = frame - left;
        const base = { frame, seconds, measured: values[j] };
        const skip = (status) => ({ ...base, status, predicted: null, simulated: null });
        if (frame < a.first) return skip('early');
        if (frame > a.last) return skip('later');
        if (right > until) return skip('pending');
        const l = tape.states[left],
          r = tape.states[right];
        if (!l || !r) return skip('missing');
        if (
          l.eventLimit ||
          r.eventLimit ||
          l.solverLimited ||
          r.solverLimited ||
          a.limited.some((x) => x.band === 'value' && (x.frame === left || x.frame === right))
        )
          return skip('limit');
        if (mix && (tape.edits.has(right) || tape.page.moves?.[right])) return skip('edit');
        if (mix && axis(key) && (contacts.has(right) || D.frameEvents(r).some(impact)))
          return skip('impact');
        const x = extract(l, a.states[left - a.first], data, key);
        const y = mix ? extract(r, a.states[right - a.first], data, key) : x;
        if (!x || !y) return skip('missing');
        if (mix && key === 'pressure_kPa' && (x.filled !== y.filled || x.expected !== y.expected))
          return skip('jump');
        const lerp = (k) => {
          if (!mix || !axis(key) || interpolation !== 'hermite') return x[k] + mix * (y[k] - x[k]);
          // Cubic Hermite through adjacent observed positions and velocities.
          // It recovers constant-acceleration motion between samples exactly.
          const u = mix,
            v = 1 - u;
          return (
            x[k] +
            u * u * (3 - 2 * u) * (y[k] - x[k]) +
            dt * u * v * (v * x[k + 'V'] - u * y[k + 'V'])
          );
        };
        return {
          ...base,
          status: 'ok',
          predicted: lerp('predicted'),
          simulated: lerp('simulated'),
        };
      });
      const used = samples.filter((x) => x.status === 'ok');
      const pending = samples.filter((x) => x.status === 'pending').length;
      return {
        key,
        unit: units(key),
        used: used.length,
        pending,
        skipped: samples.length - pending - used.length,
        interpolated: used.filter((x) => !Number.isInteger(x.frame)).length,
        predicted: stats(used, 'predicted'),
        simulated: stats(used, 'simulated'),
        samples,
      };
    });
    return {
      ...(data.fitGravity
        ? {
            gravity: gravity(
              tape,
              a,
              channels.find((c) => c.key === 'z_m'),
              data.target,
            ),
          }
        : {}),
      kind: data.kind,
      interpolation,
      source: data.source,
      target: data.target ?? null,
      cell: data.cell ?? null,
      total: rows.length,
      until,
      channels,
    };
  }
  function signals(m) {
    return [
      ...(m.gravity ? [gravityNote(m.gravity)] : []),
      ...m.channels.map(
        (c) =>
          labels[c.key] +
          '外部对照 ' +
          c.used +
          '/' +
          m.total +
          ' 点' +
          (c.used
            ? '，预测与模拟平均绝对误差分别为 ' +
              fmt(c.predicted.mae) +
              ' 和 ' +
              fmt(c.simulated.mae) +
              ' ' +
              c.unit
            : '') +
          (c.skipped ? '，排除 ' + c.skipped + ' 点' : '') +
          (c.pending ? '，待运行 ' + c.pending + ' 点' : '') +
          '。',
      ),
    ];
  }
  function markdown(m) {
    const source = m.source.replace(/[\\<>\[\]|`!*_&~]/g, ' ');
    return [
      '### 外部测量对照',
      '',
      (m.kind === 'instrument' ? '使用者标为实测' : '使用者提供的参考记录') +
        ' · ' +
        source +
        (m.target ? ' · 物体 ' + m.target : '') +
        (m.cell ? ' · 气室 ' + m.cell : '') +
        '。公开样例和用户数据均未独立复测，冻结预测不会读取外部数据。',
      ...(m.gravity
        ? [
            '',
            gravityNote(m.gravity),
            '自由落体估计按初始位置与垂直速度固定的一元最小二乘计算。世界参数不会自动修改。',
            '',
          ]
        : []),
      '按场景绝对时间对齐。位置使用' +
        (m.interpolation === 'hermite' ? '位置与速度三次 Hermite 插值' : '线性插值') +
        '，压强和行程使用线性插值。跳过越界、缺失、跨编辑、跨碰撞的位置与跨取样的压强跳变。偏差方向为计算值减读数。',
      '',
      '| 观测量 | 路径 | 已用 / 总数 | 插值 | 排除 | 待运行 | MAE | RMSE | 平均偏差 | 最大绝对偏差 |',
      '|---|---|---|---|---|---|---|---|---|---|',
      ...m.channels.flatMap((c) =>
        ['predicted', 'simulated'].map(
          (k) =>
            '| ' +
            [
              labels[c.key] + ' ' + c.unit,
              k === 'predicted' ? '预测' : '主模拟',
              c.used + ' / ' + m.total,
              c.interpolated,
              c.skipped,
              c.pending,
              fmt(c[k]?.mae),
              fmt(c[k]?.rmse),
              fmt(c[k]?.bias),
              fmt(c[k]?.peak),
            ].join(' | ') +
            ' |',
        ),
      ),
    ].join('\n');
  }
  function csv(m) {
    const rows = [
      [
        'frame',
        't_s',
        'object_id',
        'quantity',
        'measured',
        'predicted',
        'simulated',
        'prediction_error',
        'simulation_error',
        'status',
      ],
    ];
    for (const c of m.channels)
      for (const x of c.samples)
        rows.push([
          x.frame,
          x.seconds,
          axis(c.key) ? m.target : m.cell,
          c.key,
          x.measured,
          x.predicted,
          x.simulated,
          x.status === 'ok' ? x.predicted - x.measured : null,
          x.status === 'ok' ? x.simulated - x.measured : null,
          x.status,
        ]);
    return rows.map((x) => x.join(',')).join('\n') + '\n';
  }
  return {
    labels,
    units,
    reasons,
    maxBytes,
    maxRows,
    parse,
    bind,
    restore,
    compare,
    signals,
    markdown,
    csv,
    gravityNote,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveObservations;
