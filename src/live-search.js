'use strict';
// Online local response models. An estimate may propose a point, never supply a measurement.
const LiveSearch = (() => {
  const B =
    typeof module === 'object' && module.exports ? require('./live-builder.js') : LiveBuilder;
  const ops = { target: '接近', atMost: '不超过', atLeast: '至少', max: '尽量大', min: '尽量小' };
  const phases = {
    transfer: '跨实验预测',
    calibrate: '实测偏差校正',
    aim: '根据探测窗口反推',
    project: '按前段约束校正',
    memory: '历史响应提议',
    correct: '根据新读数修正',
    base: '原始条件',
    design: '探索边界',
    learn: '响应模型提议',
    poll: '邻域复查',
    space: '补充采样',
    verify: '独立复算',
  };
  const preferences = {
    drop: ['height', 'rest', 'vz', 'radius', 'mass'],
    launch: ['speed', 'pitch', 'height', 'radius', 'mass'],
    hurdle: ['speed', 'pitch', 'height', 'radius', 'mass'],
    duel: ['vx', 'rest', 'vxB', 'offset', 'massB'],
    spring: ['stiffness', 'damping', 'length', 'massB'],
    cart: ['angle', 'fx', 'mu'],
    drive: ['motor', 'limit', 'mu'],
    piston: ['amount', 'outside', 'mass'],
    atom: ['distance', 'ratio', 'tilt'],
    pair: ['vx', 'vxB', 'distance'],
    water: ['approach', 'drag', 'bend'],
    dihydrogen: ['approach', 'drag'],
    exchange: ['incoming', 'offset'],
    nitrogen: ['bohr', 'ez', 'ex'],
    methylene: ['angle', 'ez', 'r1', 'r2'],
    incline: ['angle', 'vx', 'rest', 'mu'],
    ramp: ['angle', 'vx', 'vz', 'rest'],
    mass: ['fx', 'massB', 'mass'],
  };
  const domains = {
    speed: [2, 12],
    pitch: [10, 75],
    rest: [0, 1],
    mu: [0, 1],
    height: [0.2, 5],
    radius: [0.02, 0.3],
    vz: [-3, 3],
    mass: [0.1, 4],
    massB: [0.1, 5],
    vx: [0.4, 6],
    vxB: [-4, 0],
    offset: [-0.25, 0.25],
    drag: [0, 0.25],
    bend: [0.5, 1.5],
    approach: [0.005, 0.065],
    stiffness: [2, 36],
    damping: [0, 2],
    length: [0.5, 2.95],
    fx: [0, 8],
    motor: [2, 18],
    limit: [0.05, 1.5],
    amount: [17, 50],
    outside: [80, 150],
    ratio: [0.55, 1.35],
    tilt: [10, 160],
    bohr: [1.88, 2.44],
    ez: [0, 0.02],
    ex: [-0.02, 0.02],
    ey: [-0.02, 0.02],
    r1: [1.02, 1.19],
    r2: [1.02, 1.19],
    incoming: [0.04, 0.15],
    windX: [-5, 5],
    air: [0, 2],
  };
  const tolerance = {
    range: 0.05,
    height: 0.03,
    landing: 0.02,
    impact: 0.05,
    bounce: 0.02,
    transfer: 0.03,
    hitTime: 0.015,
    period: 0.02,
    extension: 0.02,
    stroke: 0.01,
    dx: 0.05,
    angle: 0.2,
    bond: 0.005,
    dipole: 0.005,
    induced: 0.0002,
    parallel: 0.002,
    transverse: 0.002,
    gap: 0.01,
    clearance: 0.02,
    separation: 0.01,
  };
  const finite = Number.isFinite;
  const own = (o, k) => Object.hasOwn(o, k);
  const round = (x) => (finite(x) ? +x.toPrecision(10) : null);
  const clip = (x, a = 0, b = 1) => Math.max(a, Math.min(x, b));
  function shape(o, keys) {
    if (
      !o ||
      typeof o !== 'object' ||
      Array.isArray(o) ||
      Object.keys(o).length !== keys.length ||
      !keys.every((k) => own(o, k))
    )
      throw Error('联合优化的参数格式不完整或有多余字段');
  }
  function controls(plan) {
    const result = Object.fromEntries(
      B.axes(plan).map((key) => [key, B.kinds[plan.kit].schema[key]]),
    );
    // Numeric fields on user-added parts are also addressable. No arbitrary key paths.
    plan.parts.forEach(({ kind }, i) => {
      for (const [field, f] of Object.entries(B.partSchema(plan, kind))) {
        if (
          !f.options &&
          !['subject', 'every', 'protons', 'neutrons', 'electrons'].includes(field) &&
          (!plan.bench || !['meter', 'timer', 'probe', 'screen'].includes(kind))
        )
          result['part.' + i + '.' + field] = { ...f, name: '器材 ' + (i + 1) + ' · ' + f.name };
      }
    });
    // A captured page is a copy of frame zero. Its body IDs are stable, unlike insertion order.
    if (plan.bench) Object.assign(result, B.bench.controls(plan));
    if ((plan.kit === 'blank' || plan.bench) && plan.source)
      for (const o of plan.source.world.bodies) {
        if (
          !['ball', 'box', 'wheel', 'plane', 'board', 'timer'].includes(o.k) &&
          !(plan.bench && B.bench.eligible(plan, o.k))
        )
          continue;
        if (plan.bench && o.k === 'timer') continue;
        for (const [field, f] of Object.entries(B.partSchema(plan, o.k))) {
          if (f.options || !finite(o[field]) || o[field] < f.min || o[field] > f.max) continue;
          if (
            !['vx', 'vy', 'vz', 'rest', 'mu', 'massKg', 'ry', 'rx', 'a', 'x', 'y', 'z'].includes(
              field,
            )
          )
            continue;
          if ((o.pin || o.held) && /^(?:vx|vy|vz)$/.test(field)) continue;
          if (['box', 'wheel'].includes(o.k) && ['a', 'rx', 'ry'].includes(field)) continue;
          result['body.' + o.id + '.' + field] = { ...f, name: '原物体 ' + o.id + ' · ' + f.name };
        }
      }
    return result;
  }
  function value(plan, key) {
    if (key.startsWith('bench.')) return plan.bench.values[key.slice(6)];
    if (key.startsWith('body.')) {
      const [, id, field] = key.split('.');
      return plan.source?.world.bodies.find((o) => o.id === +id)?.[field];
    }
    if (!key.startsWith('part.')) return plan.values[key];
    const [, i, field] = key.split('.');
    return plan.parts[i]?.values[field];
  }
  function assign(plan, key, x) {
    if (key.startsWith('bench.')) {
      plan.bench.values[key.slice(6)] = x;
      return;
    }
    if (key.startsWith('body.')) {
      const [, id, field] = key.split('.');
      plan.source.world.bodies.find((o) => o.id === +id)[field] = x;
    } else if (key.startsWith('part.')) {
      const [, i, field] = key.split('.');
      plan.parts[i].values[field] = x;
    } else plan.values[key] = x;
  }
  function variable(plan, key) {
    const f = controls(plan)[key];
    if (!f) throw Error('该条件不适用于当前实验');
    const v = value(plan, key),
      id = key.split('.').at(-1);
    let span = domains[id];
    if (id === 'angle') span = plan.kit === 'methylene' ? [92, 112] : [0, 35];
    if (id === 'distance') span = plan.kit === 'pair' ? [1, 6] : [0.34, 0.78];
    if (plan.kit === 'pair' && /^vxB?$/.test(key))
      span = key === 'vx' ? [0.02, 0.28] : [-0.28, -0.02];
    if (
      !B.kinds[plan.kit].macro &&
      ['vx', 'vy', 'vz', 'damping'].includes(id) &&
      plan.kit !== 'pair'
    )
      span = null;
    const radius = Math.max(Math.abs(v) * 0.6, f.step * 8);
    const [lo, hi] = span || [v - radius, v + radius];
    return { key, min: Math.max(f.min, Math.min(v, lo)), max: Math.min(f.max, Math.max(v, hi)) };
  }
  function goal(plan, key, op = 'target', target = B.readouts(plan)[key]?.goal) {
    return {
      key,
      op,
      value: target,
      tolerance: B.readouts(plan)[key]?.tol || tolerance[key] || 0.03,
      weight: 1,
    };
  }
  function defaults(plan, locked = []) {
    const axis = B.selected(plan);
    if (!axis) throw Error('请先搭好带观测量的装置');
    const f = controls(plan);
    let keys = preferences[plan.kit] || [axis.axis, ...B.axes(plan)];
    if (plan.kit === 'blank' || plan.bench) {
      keys = Object.keys(f).filter((k) => /^(part|body)\.\d+\.(vx|vz)$/.test(k));
      if (!keys.length) keys = B.axes(plan);
    }
    const ids = [...new Set(keys)].filter((id) => own(f, id) && !locked.includes(id)).slice(0, 2);
    return {
      variables: ids.map((id) => variable(plan, id)),
      goals: [goal(plan, plan.metric, plan.mode === 'compare' ? 'target' : plan.mode, plan.goal)],
      budget: ['drive', 'cart', 'piston', 'cascade', 'nitrogen', 'methylene'].includes(plan.kit)
        ? 24
        : 36,
    };
  }
  // Keep a conventional primary channel for older trial views and history.
  function sync(p) {
    const { goals, variables } = p.research;
    const first = goals[0];
    if (!first) throw Error('至少选择一项观测');
    p.metric = first.key;
    p.mode = ['max', 'min'].includes(first.op) ? first.op : 'target';
    p.goal = first.value;
    p.axis = variables.find((v) => B.axes(p).includes(v.key))?.key || B.readouts(p)[p.metric]?.axis;
    p.other = p.values[p.axis];
    return p;
  }
  function attach(plan, spec = defaults(plan)) {
    const p = structuredClone(plan);
    p.research = structuredClone(spec);
    return B.validate(sync(p));
  }
  function validate(plan) {
    const s = plan.research;
    shape(s, ['variables', 'goals', 'budget']);
    if (
      !B.selected(plan) ||
      !Array.isArray(s.variables) ||
      s.variables.length < 1 ||
      s.variables.length > 5 ||
      !Array.isArray(s.goals) ||
      s.goals.length < 1 ||
      s.goals.length > 5
    )
      throw Error('请选择 1–5 个可调条件和 1–5 项观测');
    if (!Number.isInteger(s.budget) || s.budget < 8 || s.budget > 96)
      throw Error('试算次数应为 8 至 96 的整数');
    const fields = controls(plan),
      seen = new Set();
    for (const v of s.variables) {
      shape(v, ['key', 'min', 'max']);
      const { key, min, max } = v;
      if (typeof key !== 'string' || !own(fields, key) || seen.has(key))
        throw Error('可调条件重复或不适用，请检查装置和波形');
      seen.add(key);
      const f = fields[key],
        x = value(plan, key);
      if (!finite(min) || !finite(max) || min < f.min || max > f.max || max - min < 1e-10)
        throw Error(
          f.name + ' 的上下限应递增，且在 ' + f.min + ' 到 ' + f.max + ' ' + f.unit + ' 内',
        );
      if (!finite(x) || x < min || x > max)
        throw Error(f.name + ' 的初值应在搜索范围内，请修改初值或范围');
      if (key === 'cycle' && [min, max].some((n) => Math.abs(n * 10 - Math.round(n * 10)) > 1e-8))
        throw Error('周期上下限需精确到 0.1 fs');
    }
    validateGoals(plan, s.goals);
    const primary = s.goals[0];
    if (
      primary.key !== plan.metric ||
      primary.value !== plan.goal ||
      plan.mode !== (isExtreme(primary) ? primary.op : 'target')
    )
      throw Error('主观测不一致，请重新设置研究目标');
    return plan;
  }
  // Fixed-condition stages have the same goal contract even without a search.
  function validateGoals(plan, goals) {
    if (!Array.isArray(goals) || !goals.length || goals.length > 5)
      throw Error('请选择 1–5 项观测');
    const read = B.readouts(plan),
      byKey = new Map();
    for (const g of goals) {
      shape(g, ['key', 'op', 'value', 'tolerance', 'weight']);
      if (
        typeof g.key !== 'string' ||
        !own(read, g.key) ||
        typeof g.op !== 'string' ||
        !own(ops, g.op) ||
        !finite(g.value) ||
        Math.abs(g.value) > 1e6 ||
        !finite(g.tolerance) ||
        g.tolerance < 1e-9 ||
        g.tolerance > 1e6 ||
        !finite(g.weight) ||
        g.weight < 0.01 ||
        g.weight > 100
      )
        throw Error('请检查观测量、目标、正容差和权重（0.01–100）');
      const other = byKey.get(g.key) || [];
      if (other.some((t) => t.op === g.op || (!isLimit(t) && !isLimit(g))))
        throw Error('同一观测量的目标重复');
      other.push(g);
      byKey.set(g.key, other);
      const lower = other.find((t) => t.op === 'atLeast')?.value ?? -Infinity,
        upper = other.find((t) => t.op === 'atMost')?.value ?? Infinity,
        exact = other.find((t) => t.op === 'target');
      if (
        lower > upper ||
        (exact && (exact.value + exact.tolerance < lower || exact.value - exact.tolerance > upper))
      )
        throw Error(read[g.key].name + ' 的目标和上下限相互矛盾');
    }
    return goals;
  }
  const isLimit = (g) => g.op === 'atLeast' || g.op === 'atMost';
  const isExtreme = (g) => g.op === 'min' || g.op === 'max';
  function gap(g, y) {
    if (!finite(y)) return null;
    if (isExtreme(g)) return 0;
    const d = y - g.value;
    if (g.op === 'atLeast') return Math.min(0, d);
    if (g.op === 'atMost') return Math.max(0, d);
    return d;
  }
  function assess(goals, readings) {
    let missing = 0,
      violation = 0,
      error = 0,
      utility = 0,
      extrema = 0,
      outside = 0;
    const checks = goals.map((g) => {
      const entry = readings[g.key],
        y = entry?.value,
        d = gap(g, y);
      const pass = d !== null && (isLimit(g) ? d === 0 : Math.abs(d) <= g.tolerance);
      if (d === null) missing++;
      else if (isLimit(g)) violation += g.weight * (d / g.tolerance) ** 2;
      else if (isExtreme(g)) {
        utility += (g.weight * (g.op === 'max' ? -1 : 1) * y) / g.tolerance;
        extrema++;
      } else {
        error += g.weight * (d / g.tolerance) ** 2;
        if (!pass) outside++;
      }
      return {
        key: g.key,
        value: finite(y) ? y : null,
        delta: round(d),
        pass,
        reason: entry?.reason || '',
      };
    });
    // Hard bounds outrank target tolerances. Once all targets fit, improve the requested extrema.
    const rank = [
      missing,
      violation > 0 ? 1 : 0,
      violation,
      outside ? 1 : 0,
      outside || !extrema ? error : 0,
      utility,
      error,
    ];
    return {
      rank,
      checks,
      complete: missing === 0,
      feasible: !missing && !violation && !outside,
      loss: missing ? null : round(Math.sqrt(error + violation)),
    };
  }
  function compare(a, b) {
    for (let i = 0; i < a.rank.length; i++) {
      const d = a.rank[i] - b.rank[i];
      if (d !== 0) return d;
    }
    return 0;
  }
  function describe(p, r) {
    const m = B.readouts(p),
      s = assess(p.research.goals, r.readings);
    return (
      '第 ' +
      r.step +
      ' 步 · ' +
      s.checks
        .map((c, i) => {
          const g = p.research.goals[i];
          return (
            m[c.key].name +
            ' ' +
            (c.value === null
              ? '未测得（' + c.reason + '）'
              : round(c.value) + ' ' + m[c.key].unit) +
            '（' +
            ops[g.op] +
            (isExtreme(g) ? '' : g.value + (isLimit(g) ? '' : ' ± ' + g.tolerance)) +
            (c.value === null || isExtreme(g) ? '' : c.pass ? '，符合' : '，未达') +
            '）'
          );
        })
        .join(' · ')
    );
  }
  // Only report one-factor contrasts actually evaluated at the original setting.
  function effects(variables, goals, rows) {
    const a = rows[0];
    return variables.map((v, i) => {
      const probes = rows
        .slice(1)
        .filter(
          (b) =>
            b.params[i] !== a.params[i] && b.params.every((x, j) => i === j || x === a.params[j]),
        );
      const impacts = [];
      for (const b of probes)
        for (const key of new Set(goals.map((g) => g.key))) {
          const before = a.measured[key],
            after = b.measured[key];
          if (finite(before) && finite(after))
            impacts.push({
              key,
              step: b.index,
              input: b.params[i],
              before,
              after,
              delta: round(after - before),
            });
        }
      return { key: v.key, base: a.params[i], probes: probes.length, impacts };
    });
  }
  const radical = (i, b) => {
    let v = 0,
      r = 1;
    while (i > 0) {
      r /= b;
      v += (i % b) * r;
      i = Math.floor(i / b);
    }
    return v;
  };
  const primes = [2, 3, 5, 7, 11];
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  const norm = (x) => Math.sqrt(dot(x, x));
  const dist = (a, b) => norm(sub(a, b));
  function solve(n, rows, lambda) {
    // Ridge least squares with pivoting on small systems (at most 5 dimensions).
    const m = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n + 1 }, (_, j) => (i === j ? lambda : 0)),
    );
    for (const [a, y, w] of rows)
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) m[i][j] += a[i] * a[j] * w;
        m[i][n] += a[i] * y * w;
      }
    for (let i = 0; i < n; i++) {
      let k = i;
      for (let j = i + 1; j < n; j++) if (Math.abs(m[j][i]) > Math.abs(m[k][i])) k = j;
      [m[k], m[i]] = [m[i], m[k]];
      const u = m[i][i];
      if (Math.abs(u) < 1e-20) return Array(n).fill(0);
      for (let j = i; j <= n; j++) m[i][j] /= u;
      for (let h = 0; h < n; h++)
        if (h !== i) {
          const b = m[h][i];
          for (let j = i; j <= n; j++) m[h][j] -= b * m[i][j];
        }
    }
    return m.map((row) => row[n]);
  }
  // Saturating one axis changes the optimum on the others. Resolve the residual
  // on the free axes instead of just clipping the unconstrained step.
  function boundedMove(center, equations, scale) {
    const n = center.length,
      move = Array(n).fill(0),
      fixed = new Set();
    for (let k = 0; k < n; k++) {
      const active = center.map((_, i) => i).filter((i) => !fixed.has(i));
      const rows = equations.map(([a, y, w]) => [active.map((i) => a[i]), y - dot(a, move), w]);
      const m = solve(active.length, rows, 1e-5);
      let largest = 0,
        block = -1,
        edge = 0;
      for (const [j, i] of active.entries()) {
        const d = clip(m[j], Math.max(-scale, -center[i]), Math.min(scale, 1 - center[i]));
        if (Math.abs(d - m[j]) > largest) {
          largest = Math.abs(d - m[j]);
          block = i;
          edge = d;
        }
      }
      if (block < 0) {
        for (const [j, i] of active.entries()) move[i] = m[j];
        break;
      }
      fixed.add(block);
      move[block] = edge;
    }
    return move;
  }
  function fit(history, best, goals) {
    const n = best.x.length,
      slopes = {},
      v = best.measured;
    const near = history
      .filter((r) => r.complete && r !== best)
      .map((r) => ({ r, dx: sub(r.x, best.x), d: dist(r.x, best.x) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, n * 3 + 3);
    if (near.length < n) return null;
    for (const { key } of goals) {
      slopes[key] = solve(
        n,
        near.map(({ r, dx, d }) => [dx, r.measured[key] - v[key], 1 / (d * d + 1e-12) ** 1.35]),
        1e-6,
      );
    }
    const predict = (x) =>
      Object.fromEntries(
        Object.keys(slopes).map((k) => [k, { value: v[k] + dot(slopes[k], sub(x, best.x)) }]),
      );
    return { slopes, predict, count: near.length + 1 };
  }
  function propose(state) {
    const { history: h, best, goals, scale, base, seen, encode, seed } = state;
    const n = base.length,
      i = h.length;
    const center = best?.x || base;
    const points = [],
      queued = new Set();
    const model = best?.complete && goals.length ? fit(h, best, goals) : null;
    const add = (candidate, phase) => {
      const p = encode(candidate);
      if (queued.has(p.token) || seen.has(p.token)) return;
      queued.add(p.token);
      const pred = model?.predict(p.x);
      const minD = Math.min(...h.map((row) => dist(row.x, p.x)));
      points.push({
        ...p,
        phase,
        minD,
        pred,
        trained: model?.count || 0,
        quality: pred ? assess(goals, pred) : null,
      });
    };
    if (!i) return { ...encode(base), phase: 'base' };
    if (i === 1)
      add(
        base.map(() => 0.5),
        'design',
      );
    // Opposite perturbations around the original design identify single-axis responses.
    if (i <= 2 * n + 1) {
      for (let j = 0; j < n; j++)
        for (const side of [1, -1]) {
          const x = base.slice();
          x[j] = clip(x[j] + side * 0.285);
          add(x, 'design');
        }
      if (points.length) return points[0];
    }
    if (model) {
      const equations = [],
        gradient = Array(n).fill(0);
      for (const g of goals) {
        const d = gap(g, best.measured[g.key]);
        const a = model.slopes[g.key].map((z) => z / g.tolerance);
        if (isExtreme(g)) {
          for (let j = 0; j < n; j++) gradient[j] += g.weight * (g.op === 'max' ? 1 : -1) * a[j];
        } else if (!isLimit(g) || d) equations.push([a, -d / g.tolerance, g.weight]);
      }
      const move = solve(n, equations, 1e-5);
      const limit = Math.max(1, norm(move) / scale);
      if (move.some((v, i) => v / limit + center[i] > 1 || v / limit + center[i] < 0)) {
        const bounded = boundedMove(center, equations, scale);
        for (const f of [1, 0.5])
          add(
            center.map((v, i) => v + f * bounded[i]),
            'learn',
          );
      }
      for (const fraction of [1, 0.55, 0.25]) {
        add(
          center.map((v, j) => v + (fraction * move[j]) / limit),
          'learn',
        );
        if (norm(gradient) > 0)
          add(
            center.map((v, j) => v + (fraction * scale * gradient[j]) / norm(gradient)),
            'learn',
          );
      }
      // Active limits are projected using the learnt slopes and then rechecked in the simulator.
      const constrained = center.map((v, j) => clip(v + move[j] / limit));
      for (const g of goals.filter(isLimit)) {
        const d = gap(g, model.predict(constrained)[g.key].value),
          a = model.slopes[g.key];
        if (!d || !dot(a, a)) continue;
        for (let j = 0; j < n; j++) constrained[j] = clip(constrained[j] - (a[j] * d) / dot(a, a));
      }
      add(constrained, 'learn');
    }
    for (let j = 0; j < n; j++)
      for (const sign of [-1, 1]) {
        const x = center.slice();
        x[j] += sign * scale;
        add(x, 'poll');
      }
    for (let j = 1; j <= 26; j++) {
      const x = base.map((_, k) => radical(seed + j + i * 29, primes[k]));
      add(x, 'space');
      if (model)
        add(
          x.map((v, k) => center[k] + (2 * v - 1) * scale),
          'learn',
        );
    }
    if (!points.length) return null;
    const wide = points.filter((p) => p.phase === 'space').sort((a, b) => b.minD - a.minD)[0];
    if ((!model || i % 7 === 0) && wide) return wide;
    if (!model) return points[0];
    const local = points
      .filter((p) => p.phase !== 'space' && p.minD > 1e-10)
      .sort((a, b) => compare(a.quality, b.quality) || b.minD - a.minD);
    const pick = local[0] || wide || points[0];
    if (compare(pick.quality, best) >= 0 && i % 3 === 0 && wide) return wide;
    return { ...pick, trained: model.count };
  }
  // At most one suggestion per search. The current, independently measured
  // baseline is always first. An old result never participates in ranking.
  function recall(state, predict) {
    if (!predict) return null;
    if (state.transferred === 'transfer' && predict.correct) {
      const adjusted = predict.correct(state.history);
      if (adjusted) {
        const p = state.encode(adjusted.x);
        if (!state.seen.has(p.token))
          return { ...p, phase: 'calibrate', pred: adjusted.pred, trained: 2 };
      }
      if (state.base.length > 1) return null;
    }
    // After a cross-device or material prediction, use only THIS experiment's
    // residuals. A sparse event may not have existed at the baseline.
    if (
      state.transferred === 'transfer' &&
      state.history.length >= 2 &&
      state.history.length <= (state.boundedProbe ? 12 : 6) &&
      state.base.length === 1 &&
      state.goals.length === 1
    ) {
      const g = state.goals[0],
        goal = g.value;
      const measured = state.history
        .filter((r) => r.complete && finite(r.measured[g.key]))
        .sort((a, b) => Math.abs(a.measured[g.key] - goal) - Math.abs(b.measured[g.key] - goal));
      const a = measured[0];
      if (a && !a.feasible) {
        const ya = a.measured[g.key];
        const b =
          measured.find((r) => r !== a && (r.measured[g.key] - goal) * (ya - goal) < 0) ||
          measured.find((r) => r !== a && Math.abs(r.measured[g.key] - ya) > 1e-10);
        if (b) {
          const dy = b.measured[g.key] - ya,
            dx = b.x[0] - a.x[0];
          if (Math.abs(dx) > 1e-8 && Math.abs(dy) > 1e-9) {
            let gradient = dy / dx,
              shift = clip((goal - ya) / gradient, -0.4, 0.4);
            // A steep dissociation curve can pin the secant to one end
            // of a bracket. Prefer a nearer, measured slope on that side
            // if it points into the bracket. Keep a bounded step.
            if (state.boundedProbe && shift / dx > 0 && shift / dx < 0.12) {
              const near = measured.find(
                (r) =>
                  r !== a &&
                  r !== b &&
                  (r.x[0] - a.x[0]) * dx < 0 &&
                  Math.abs(r.x[0] - a.x[0]) < Math.abs(dx) &&
                  (r.measured[g.key] - ya) * dy < 0,
              );
              if (near) {
                const delta = near.x[0] - a.x[0];
                gradient = (near.measured[g.key] - ya) / delta;
                const step = (goal - ya) / gradient;
                shift =
                  Math.sign(dx) *
                  Math.max(
                    Math.abs(shift),
                    Math.min(Math.abs(step), 4 * Math.abs(delta), 0.35 * Math.abs(dx)),
                  );
              }
            }
            const p = state.encode([clip(a.x[0] + shift)]);
            if (!state.seen.has(p.token) && Math.abs(p.x[0] - a.x[0]) > 1e-7)
              return {
                ...p,
                phase: 'calibrate',
                pred: { [g.key]: { value: ya + (p.x[0] - a.x[0]) * gradient } },
                trained: 2,
              };
          }
        } else if (state.history.length === 2 && g.key === 'cleaveTime') {
          const p = state.encode([
            clip(state.history[1].x[0] + clip(((ya - goal) / Math.max(1, goal)) * 0.25, -0.2, 0.2)),
          ]);
          if (!state.seen.has(p.token)) return { ...p, phase: 'calibrate', trained: 1 };
        }
      }
      return null;
    }
    // If the first transfer overshoots, interpolate on two *freshly*
    // measured points. Do not use the historical forecast as a measurement.
    if (
      state.history.length === 2 &&
      state.transferred &&
      state.base.length === 1 &&
      state.goals.length === 1
    ) {
      const [a, b] = state.history,
        g = state.goals[0];
      const y0 = a.measured[g.key],
        y1 = b.measured[g.key];
      if (
        a.complete &&
        b.complete &&
        !b.feasible &&
        g.op === 'target' &&
        Math.abs(y1 - y0) > 1e-10
      ) {
        const t = (g.value - y0) / (y1 - y0);
        if (t > 0 && t < 1) {
          const p = state.encode([a.x[0] + t * (b.x[0] - a.x[0])]);
          if (!state.seen.has(p.token))
            return { ...p, phase: 'correct', pred: { [g.key]: { value: g.value } }, trained: 2 };
        }
      }
    }
    if (state.history.length !== 1 || (!state.history[0].complete && !predict.missing)) return null;
    const hint = predict(state.base, state.history[0].measured);
    if (
      !hint ||
      hint.x.length !== state.base.length ||
      !hint.x.every((v) => finite(v) && v >= 0 && v <= 1)
    )
      return null;
    const p = state.encode(hint.x);
    if (state.seen.has(p.token)) return null;
    state.transferred = hint.insight ? 'transfer' : 'memory';
    state.boundedProbe = !!(hint.insight?.guarded || hint.insight?.law);
    return {
      ...p,
      phase: state.transferred,
      pred: hint.pred,
      trained: hint.trained,
      ...(hint.insight && { insight: hint.insight }),
    };
  }
  // The same active search can span several stages; the caller performs the
  // actual integrations and must attest every earlier constraint before add().
  function experiment(axes, goals, predict, aim, protect) {
    if (
      !axes.length ||
      axes.length > 5 ||
      axes.some(
        (a) =>
          ![a.min, a.max, a.value].every(finite) ||
          a.max <= a.min ||
          a.value < a.min ||
          a.value > a.max,
      )
    )
      throw Error('跨段调节范围无效');
    const from = (v) => v.map((t, i) => (t - axes[i].min) / (axes[i].max - axes[i].min));
    const base = from(axes.map((v) => v.value));
    const encode = (z) => {
      const params = axes.map((v, i) =>
        z[i] === base[i]
          ? v.value
          : clip(round(v.min + clip(z[i]) * (v.max - v.min)), v.min, v.max),
      );
      return { params, x: from(params), token: params.join(',') };
    };
    const state = {
      history: [],
      best: null,
      goals,
      scale: 0.38,
      base,
      seen: new Set(),
      encode,
      seed: 0,
    };
    function next() {
      const directed = aim && state.history.length === 1 ? encode(from(aim)) : null;
      let p =
        recall(state, predict) ||
        (directed && !state.seen.has(directed.token)
          ? { ...directed, phase: 'aim' }
          : propose(state));
      if (p && protect && p.phase !== 'memory' && p.phase !== 'transfer' && p.phase !== 'base') {
        const correction = protect(p.x);
        if (correction) {
          const candidate = encode(correction.x);
          if (!state.seen.has(candidate.token) && candidate.token !== p.token)
            p = { ...candidate, phase: 'project', trained: correction.samples };
        }
      }
      if (!p || state.seen.has(p.token)) return null;
      state.seen.add(p.token);
      return p;
    }
    function add(point, readings, valid = true) {
      const r = assess(goals, valid ? readings : {});
      const measured = Object.fromEntries(
        goals.map((g) => [g.key, valid ? (readings[g.key]?.value ?? null) : null]),
      );
      const row = { ...r, x: point.x, measured, index: state.history.length + 1 };
      const improved = !state.best || compare(row, state.best) < 0;
      if (improved) state.best = row;
      if (row.index > axes.length * 2 + 2 && point.phase !== 'space')
        state.scale = clip(state.scale * (improved ? 1.2 : 0.6), 0.00001, 0.44);
      state.history.push(row);
      return {
        ...row,
        phase: point.phase,
        params: point.params,
        training: point.trained || 0,
        forecast: point.pred
          ? Object.fromEntries(Object.entries(point.pred).map(([k, v]) => [k, round(v.value)]))
          : null,
      };
    }
    return { next, add };
  }
  function materialize(plan, params) {
    const checked = B.validate(plan);
    const axes = checked.research?.variables;
    if (!axes || !Array.isArray(params) || axes.length !== params.length || !params.every(finite))
      throw Error('试算变量与当前装置不匹配');
    const p = structuredClone(checked);
    axes.forEach((v, j) => assign(p, v.key, params[j]));
    return B.validate(sync(p));
  }
  function* optimize(input, view = null, options = {}) {
    const plan = structuredClone(B.validate(input));
    if (!plan.research) throw Error('请先选择联合优化目标');
    const { variables, goals, budget } = plan.research;
    const a = variables.map((v) => value(plan, v.key));
    const from = (z) =>
      z.map((x, i) => (x - variables[i].min) / (variables[i].max - variables[i].min));
    const base = from(a);
    const encode = (x) => {
      const params = x.map((v, i) => {
        const { min, max, key } = variables[i],
          y = min + (max - min) * clip(v);
        return v === base[i] ? a[i] : clip(key === 'cycle' ? +y.toFixed(1) : round(y), min, max);
      });
      return { x: from(params), params, token: params.join(',') };
    };
    const history = [],
      seen = new Set();
    const state = { history, best: null, goals, scale: 0.31, base, seen, encode, seed: 0 };
    const rows = [];
    let baseline = null,
      chosen = null,
      winningRun = null;
    const run = function* (p, index, phase, params) {
      const trial = (options.trial || B.trial)(p, view);
      for (;;) {
        const step = trial.next();
        if (step.done) return step.value;
        yield {
          ...step.value,
          attempt: index,
          phase,
          params,
          budget,
          records: rows.length,
          best: state.best?.complete ? state.best.index : null,
        };
      }
    };
    while (rows.length < budget) {
      const i = rows.length + 1;
      const point =
        options.spaceOnly && i > 1
          ? encode(base.map((_, j) => radical(i - 1, primes[j])))
          : recall(state, options.prior) || propose(state);
      if (!point || seen.has(point.token)) break;
      seen.add(point.token);
      const { params, x, phase = 'space', pred } = point;
      if (point.insight)
        yield {
          kind: 'transfer',
          event: 'forecast',
          insight: structuredClone(point.insight),
          attempt: i,
          budget,
        };
      const p = structuredClone(plan);
      variables.forEach((v, j) => assign(p, v.key, params[j]));
      sync(p);
      let r = null,
        failure = '';
      try {
        r = yield* run(p, i, phase, params);
        if (options.required?.some((k) => !finite(r.readings[k]?.value)))
          failure = '本组缺少要求同步记录的读数';
        if (
          r.steps !== plan.values.steps &&
          !(options.until && r.steps > 0 && r.steps < plan.values.steps)
        )
          failure = '未完成指定观察步数';
      } catch (e) {
        if (i === 1) throw e;
        failure = e.message;
      }
      if (i === 1) baseline = r;
      const readings = failure ? {} : r.readings;
      const report = assess(goals, readings);
      const measured = Object.fromEntries(
        goals.map((g) => [g.key, readings[g.key]?.value ?? null]),
      );
      const row = { index: i, x, ...report, measured };
      const improved = !state.best || compare(row, state.best) < 0;
      if (improved) {
        state.best = row;
        if (report.complete) {
          chosen = p;
          winningRun = r;
        }
      }
      if (i > 2 * x.length + 2 && phase !== 'space')
        state.scale = clip(state.scale * (improved ? 1.12 : 0.6), 0.00001, 0.44);
      history.push(row);
      const forecast = pred
        ? Object.fromEntries(Object.entries(pred).map(([key, t]) => [key, round(t.value)]))
        : null;
      const reasons = [
        ...new Set([failure, ...report.checks.map((c) => c.reason)].filter(Boolean)),
      ];
      const record = {
        ...(r?.audit
          ? {
              audit: {
                valid: r.audit.runtime === 'checked',
                frames: r.audit.checkedFrames,
                analytic: r.audit.analytic,
              },
            }
          : {}),
        index: i,
        phase,
        params,
        forecast,
        training: point.trained || 0,
        measured,
        loss: report.loss,
        feasible: report.feasible,
        complete: report.complete,
        reason: reasons.join('、'),
        leader: state.best.complete ? state.best.index : null,
      };
      rows.push(record);
      const check = options.observe?.(record, r, point);
      if (check) yield { kind: 'transfer', event: 'compare', insight: check, attempt: i, budget };
      yield {
        frame: plan.values.steps,
        total: plan.values.steps,
        attempt: i,
        budget,
        params,
        phase,
        record,
        best: state.best.complete ? state.best.index : null,
      };
      if (
        state.best.feasible &&
        !goals.some(isExtreme) &&
        (state.best.loss === 0 || phase === 'transfer' || phase === 'calibrate')
      )
        break;
    }
    let verified = false;
    const best = state.best;
    if (chosen) {
      const again = yield* run(chosen, rows.length, 'verify', rows[best.index - 1].params);
      if (
        again.steps !== (options.until ? winningRun.steps : chosen.values.steps) ||
        JSON.stringify(again.readings) !== JSON.stringify(winningRun.readings)
      )
        throw Error('候选独立复算未通过，已停止采用');
      verified = true;
      winningRun = again;
    }
    const changed = verified && best.index !== 1;
    return {
      mode: 'joint',
      base: baseline,
      alternative: changed ? winningRun : null,
      next: changed ? chosen : null,
      effects: effects(variables, goals, rows),
      rows,
      verified,
      winner: verified ? best.index : null,
      feasible: verified && best.feasible,
      checks: verified ? best.checks : [],
      variables,
      goals,
    };
  }
  return {
    controls,
    value,
    variable,
    goal,
    defaults,
    validate,
    validateGoals,
    sync,
    attach,
    ops,
    phases,
    describe,
    assess,
    compare,
    optimize,
    materialize,
    experiment,
    solve,
    boundedMove,
    preferences,
    isLimit,
    isExtreme,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveSearch;
