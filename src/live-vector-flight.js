'use strict';
// Transfer a measured acceleration gain to sequential, possibly rotated
// actuators. Gravity and the launch state are taken from a measured baseline.
// All predictions and permutations are hypothetical until the 3D run confirms them.
const LiveVectorFlight = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics') : LiveDynamics;
  const round = (x) => Number(x.toPrecision(10));
  const coords = 'xyz',
    keyIndex = (k) => coords.indexOf(k.at(-1));
  const sum = (a) => a.reduce((s, x) => s + x, 0);
  const dot = (a, b) => sum(a.map((x, i) => x * b[i]));
  const delta = (a, b) => a.map((v, i) => v - b[i]);
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const mean = (a) => sum(a) / a.length;
  const median = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
  const unique = (a) => new Set(a).size === a.length;
  const zero = () => [0, 0, 0];
  const complete = (a) => a.every(Number.isFinite);
  const order = (a) => a.slice().sort((x, y) => x.stage - y.stage);
  function solve(M, v) {
    const n = M.length;
    if (M.some((row) => !complete(row)) || !complete(v)) return null;
    const size = M.map((_, i) => Math.hypot(...M.map((row) => row[i])));
    if (size.some((x) => x < 1e-12)) return null;
    const aug = M.map((row, j) => row.map((a, i) => a / size[i]).concat(v[j]));
    for (let j = 0; j < n; j++) {
      let pick = j;
      for (let k = j + 1; k < n; k++) if (Math.abs(aug[k][j]) > Math.abs(aug[pick][j])) pick = k;
      [aug[pick], aug[j]] = [aug[j], aug[pick]];
      const p = aug[j][j];
      if (Math.abs(p) < 1e-7) return null;
      for (let k = j; k <= n; k++) aug[j][k] /= p;
      for (let i = 0; i < n; i++)
        if (i !== j) {
          const x = aug[i][j];
          for (let k = j; k <= n; k++) aug[i][k] -= x * aug[j][k];
        }
    }
    const result = aug.map((row, i) => row[n] / size[i]);
    return complete(result) ? result : null;
  }
  // Solve for the best response inside the box, not just a componentwise
  // clamp. In an oblique magnetic field one coil changes several readings.
  // Up to three controls: enumerate the active faces of the box and solve
  // the remaining weighted least-squares problem on each face.
  function bounded(M, target, limits, tolerances) {
    const ideal = solve(M, target);
    if (!ideal) return null;
    const cap = (x, j) => clamp(x, ...limits[j]);
    const score = (x) => sum(M.map((row, i) => ((dot(row, x) - target[i]) / tolerances[i]) ** 2));
    let effect = ideal.map(cap);
    const clipped = score(effect);
    let cost = clipped;
    if (clipped > 1e-18) {
      for (let id = 1; id < 3 ** ideal.length; id++) {
        const candidate = zero().slice(0, ideal.length),
          free = [];
        for (let j = 0; j < candidate.length; j++) {
          const side = Math.floor(id / 3 ** j) % 3;
          if (side) candidate[j] = limits[j][side - 1];
          else free.push(j);
        }
        if (free.length) {
          const columns = free.map((j) => M.map((row, i) => row[j] / tolerances[i]));
          const rest = target.map((y, i) => (y - dot(M[i], candidate)) / tolerances[i]);
          const u = solve(
            columns.map((a) => columns.map((b) => dot(a, b))),
            columns.map((a) => dot(a, rest)),
          );
          if (!u || u.some((x, i) => Math.abs(cap(x, free[i]) - x) > 1e-8)) continue;
          free.forEach((j, i) => {
            candidate[j] = cap(u[i], j);
          });
        }
        const error = score(candidate);
        if (error + 1e-14 < cost) {
          cost = error;
          effect = candidate;
        }
      }
    }
    return { ideal, effect, cost, clipped };
  }
  // Rodrigues rotation with the phase of a split magnetic kick. Operate on
  // a perturbation vector only, never on the actual particle's state.
  function rotation(omega, h) {
    const norm = Math.hypot(...omega);
    if (!norm) return (a) => a;
    const [x, y, z] = omega.map((v) => v / norm),
      axis = [x, y, z];
    const theta = 2 * Math.atan((norm * h) / 4),
      sn = Math.sin(theta),
      cs = Math.cos(theta);
    return (v) => {
      const [a, b, c] = v,
        proj = (1 - cs) * dot(v, axis);
      return [
        cs * a + sn * (b * z - c * y) + proj * x,
        cs * b + sn * (c * x - a * z) + proj * y,
        cs * c + sn * (a * y - b * x) + proj * z,
      ];
    };
  }
  function column(d, omega) {
    const dir = keyIndex(d.metric),
      dt = d.tick;
    const total = Math.round((d.duration + d.delay) / dt),
      steps = Math.round(d.duration / dt);
    const window = Math.round(d.window / dt);
    const sub = d.family === 'electric' ? D.substeps : 1;
    const h = dt / sub,
      turn = rotation(omega, h);
    const factor = (0.5 * h * (d.family === 'electric' ? d.setting : 1)) / d.mass;
    const r = zero(),
      profile = d.rig,
      out = [];
    let v = zero();
    for (let t = 0; t <= total; t++) {
      if (t >= total - window) out.push(r.slice());
      if (t === total) break;
      const kick = factor * D.pulse.weight({ profile, steps }, t);
      for (let j = 0; j < sub; j++) {
        v[dir] += kick;
        v = turn(v);
        for (let k = 0; k < 3; k++) r[k] += h * v[k];
        v = turn(v);
        v[dir] += kick;
      }
    }
    return out;
  }
  const matrix = (flight, cols) => flight.keys.map((k) => cols.map((c) => c.at(-1)[keyIndex(k)]));
  function valid(b, validate) {
    if (
      !b ||
      Object.keys(b).sort().join(',') !== 'keys,omega,parts' ||
      !Array.isArray(b.parts) ||
      ![2, 3].includes(b.parts.length) ||
      !Array.isArray(b.keys) ||
      b.keys.length !== b.parts.length ||
      !unique(b.keys) ||
      !b.keys.every((k) => typeof k === 'string' && /^pos[xyz]$/.test(k)) ||
      !Array.isArray(b.omega) ||
      b.omega.length !== 3 ||
      !b.omega.every((v) => Number.isFinite(v) && Math.abs(v) <= 1e5) ||
      !b.parts.every(
        (d) =>
          validate(d) &&
          ['motion', 'electric'].includes(d.family) &&
          Object.hasOwn(D.pulse.profiles, d.rig) &&
          b.keys.includes(d.metric) &&
          d.delay + 1e-7 >= d.window &&
          d.tick === (d.family === 'motion' ? D.macro.dt : D.DT) &&
          d.duration >= d.tick - 1e-8 &&
          d.duration / d.tick < 600.00001 &&
          (d.duration + d.delay) / d.tick <= 3600.00001 &&
          d.window / d.tick <= 600.00001 &&
          (d.family === 'motion' ? b.omega.every((x) => x === 0) : d.setting !== 0),
      )
    )
      return false;
    const a = b.parts[0];
    return (
      unique(b.parts.map((d) => d.metric)) &&
      b.parts.every((d) =>
        ['window', 'tick', 'kind', 'family', 'mass', 'setting', 'geometry'].every(
          (k) => a[k] === d[k],
        ),
      )
    );
  }
  function describe(records, axes, goals, profile, validate) {
    if (
      !records ||
      axes.length < 2 ||
      axes.length > 3 ||
      axes.length !== goals.length ||
      !axes.every((a) => a.drive) ||
      !unique(axes.map((a) => a.stage)) ||
      !unique(axes.map((a) => a.drive.axis)) ||
      goals.some((g) => g.op !== 'target' || !/^pos[xyz]$/.test(g.key))
    )
      return null;
    const parts = axes.map((a) =>
      profile(records, [a], [{ op: 'target', key: 'pos' + a.drive.axis }], true),
    );
    if (parts.some((v) => !v)) return null;
    const start = records[0].start,
      d = parts[0];
    const field = (w) => ['magX', 'magY', 'magZ'].map((k) => w.rules[k] || 0);
    const B = field(start);
    if (
      records.some(
        (s) =>
          s.start.macro?.fluid || s.start.macro?.air || field(s.start).some((x, j) => x !== B[j]),
      )
    )
      return null;
    const omega = B.map((x) =>
      d.family === 'electric' ? round((1e-5 * x * d.setting) / d.mass) : 0,
    );
    const b = { parts, omega, keys: goals.map((g) => g.key) };
    return valid(b, validate) ? b : null;
  }
  function expanded(group) {
    const f = group.flight,
      n = f.parts.length;
    const M = matrix(
      f,
      f.parts.map((d) => column(d, f.omega)),
    );
    const out = f.parts.map((d) => ({
      id: group.id,
      n: 1,
      m: 1,
      data: [],
      derived: true,
      vector: true,
      scale: d,
    }));
    const origin = group.data[0].slice(n);
    for (const r of group.data) {
      const x = solve(M, delta(r.slice(n), origin));
      if (!x) return [];
      for (let j = 0; j < n; j++) {
        const y = x[j] * f.parts[j].gain;
        if (Number.isFinite(y)) out[j].data.push([r[j], y]);
      }
    }
    return out;
  }
  function calibrate(M, control, readings) {
    const scaled = solve(M, readings);
    if (!scaled) return null;
    return scaled.map((x, i) => {
      const gain = x / control[i];
      return Math.abs(control[i]) > 1e-9 && Number.isFinite(gain) && gain > 1e-4 && gain < 100
        ? gain
        : null;
    });
  }
  function planner(f, axes, goals, baseTraces, fits, describe) {
    if (!f || !fits.every(Boolean)) return null;
    const cols = f.parts.map((d) => column(d, f.omega)),
      M = matrix(f, cols);
    const physical = (x) => x.map((xi, i) => axes[i].min + xi * (axes[i].max - axes[i].min));
    const gains = fits.map((p) => p.slope),
      sources = [];
    for (const p of fits)
      for (const s of p.sources) {
        const prev = sources.find((x) => x.id === s.id && x.source === s.source);
        if (!prev) sources.push({ ...s, deviceChanged: true, weight: s.weight / fits.length });
        else prev.weight += s.weight / fits.length;
      }
    const norm = (x, i) => (x - axes[i].min) / (axes[i].max - axes[i].min);
    const channels = (read) => goals.map((g) => read[g.key]);
    function move(base, measured, weights) {
      const origin = channels(measured);
      const start = physical(base);
      const bounds = axes.map((a, i) => [
        (a.min - start[i]) * weights[i],
        (a.max - start[i]) * weights[i],
      ]);
      const choice = bounded(
        M,
        delta(
          goals.map((g) => g.value),
          origin,
        ),
        bounds,
        goals.map((g) => g.tolerance),
      );
      if (!choice) return null;
      const request = choice.ideal.map((u, i) => start[i] + u / weights[i]);
      const x = choice.effect.map((u, i) => clamp(norm(start[i] + u / weights[i], i), 0, 1));
      const effect = delta(physical(x), start).map((v, i) => v * weights[i]);
      const end = origin.map((y, j) => y + dot(M[j], effect));
      const loss = (y) => sum(goals.map((g, j) => ((y[j] - g.value) / g.tolerance) ** 2));
      if (!complete(end) || loss(end) >= loss(origin) - 1e-12) return null;
      const pred = Object.fromEntries(goals.map((g, j) => [g.key, { value: round(end[j]) }]));
      return { x, pred, effect, request, compensated: choice.cost + 1e-10 < choice.clipped };
    }
    const propose = (base, measured) => {
      const result = move(base, measured, gains);
      if (!result) return null;
      const controls = order(
        axes.map((a, i) => ({
          index: i,
          stage: a.stage + 1,
          name: a.drive.axis.toUpperCase() + ' 向' + D.pulse.profiles[a.drive.profile || 'flat'],
          axis: a.drive.axis,
          from: round(physical(base)[i]),
          input: round(physical(result.x)[i]),
          required: round(result.request[i]),
          gain: round(gains[i]),
          limited: result.request[i] < a.min - 1e-8 || result.request[i] > a.max + 1e-8,
        })),
      );
      const d = f.parts[0];
      const destination =
        describe(d).split(' / ')[0] + ' / ' + controls.map((a) => a.name).join(' → ');
      const signals = goals.map((g, j) => {
        const t = baseTraces[g.key];
        const trace =
          t && t.length === cols[0].length && complete(t)
            ? t.map((z, k) =>
                round(
                  z +
                    dot(
                      result.effect,
                      cols.map((c) => c[k][keyIndex(g.key)]),
                    ),
                ),
              )
            : null;
        return {
          method: f.omega.some(Boolean) ? '磁偏转与分段电场联合求解' : '多轴冲量与到达时限联合求解',
          vector: true,
          compensated: result.compensated,
          family: d.family,
          destination,
          controls,
          sources,
          axisUnit: axes[0].unit,
          timeUnit: d.family === 'electric' ? 'fs' : 's',
          dt: d.tick,
          key: g.key,
          target: g.value,
          tolerance: g.tolerance,
          origin: measured[g.key],
          originInput: controls[0].from,
          input: controls[0].input,
          forecast: result.pred[g.key].value,
          trace,
          constrained: controls.some((c) => c.limited),
          gain: round(mean(gains)),
        };
      });
      for (let j = 1; j < signals.length; j++) signals[j - 1].other = signals[j];
      return {
        x: result.x,
        pred: result.pred,
        insight: signals[0],
        trained: sum([...new Map(sources.map((s) => [s.id, s.rows])).values()]),
      };
    };
    propose.correct = (rows) => {
      if (rows.length !== 2 || rows.some((r) => !r.complete) || rows.at(-1).feasible) return null;
      const [a, b] = rows;
      const local = calibrate(
        M,
        delta(physical(b.x), physical(a.x)),
        delta(channels(b.measured), channels(a.measured)),
      );
      if (!local) return null;
      return move(
        a.x,
        a.measured,
        local.map((x, i) => x ?? gains[i]),
      );
    };
    return propose;
  }
  const permutations = (items) =>
    items.length
      ? items.flatMap((x) => permutations(items.filter((y) => y !== x)).map((p) => [x, ...p]))
      : [[]];
  // Assess alternate placements using changes from real trials only. The
  // desired endpoint, field, maximum force and total time cannot be changed.
  function diagnose(f, axes, goals, rows, spec) {
    if (!f || !spec || !rows[0]?.complete) return null;
    const now = matrix(
      f,
      f.parts.map((d) => column(d, f.omega)),
    );
    const values = (r) => goals.map((g) => r.measured[g.key]);
    const origin = values(rows[0]);
    const good = rows
      .slice(1)
      .filter((r) => r.complete)
      .map((r) => calibrate(now, delta(r.params, rows[0].params), delta(values(r), origin)))
      .filter(Boolean);
    const gains = axes.map((a, i) => median(good.map((g) => g[i]).filter(Boolean)));
    if (!complete(gains)) return null;
    const ordered = order(axes).map((a) => axes.indexOf(a));
    const variants = [];
    const choices = spec.canOrder ? permutations(ordered) : [ordered];
    const measure = delta(
      goals.map((g) => g.value),
      origin,
    );
    for (const seq of choices)
      for (const fill of spec.canWiden ? [false, true] : [false]) {
        if (fill && spec.width === spec.slot) continue;
        const columns = axes.map((a, i) => {
          const slot = f.parts[ordered[seq.indexOf(i)]];
          const width = (fill ? spec.slot : spec.width) * slot.tick;
          return column(
            { ...f.parts[i], duration: width, delay: slot.duration + slot.delay - width },
            f.omega,
          );
        });
        const coeff = solve(matrix(f, columns), measure);
        if (!coeff) continue;
        const settings = coeff.map((v, i) => v / gains[i]);
        const peak = Math.max(...settings.map((x, i) => Math.abs(x) / axes[i].max));
        if (!Number.isFinite(peak)) continue;
        const order = seq.map((i) => axes[i].drive.axis.toUpperCase()).join('');
        variants.push({
          order,
          width: fill ? spec.slot : spec.width,
          peak: round(peak),
          settings: Object.fromEntries(seq.map((i) => [axes[i].drive.axis, round(settings[i])])),
        });
      }
    const current = variants.find((v) => v.order === spec.order && v.width === spec.width);
    if (!current) return null;
    const best = variants.slice().sort((a, b) => a.peak - b.peak)[0];
    return {
      current,
      best,
      variants,
      gains: gains.map(round),
      probes: good.length,
      changed: current.peak > 1 + 1e-6 && best.peak < current.peak - 1e-6,
      bounded: best.peak > 1 + 1e-6,
    };
  }
  return { valid, describe, expanded, planner, diagnose, column, rotation, solve, bounded };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveVectorFlight;
