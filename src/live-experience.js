'use strict';
// A bounded library of measured responses. No question text, trajectories,
// goals, credentials or executable plans are written to the library.
const LiveExperience = (() => {
  const node = typeof module === 'object' && module.exports;
  const S = node ? require('./live-search') : LiveSearch;
  const L = node ? require('./live-similarity') : LiveSimilarity;
  const V = node ? require('./live-vector-flight') : LiveVectorFlight;
  const format = 'world-lab/experience-3';
  const maxGroups = 48,
    maxRows = 72,
    maxBytes = 900000;
  const empty = () => ({ format, groups: [] });
  const exact = (o, keys) =>
    o &&
    typeof o === 'object' &&
    !Array.isArray(o) &&
    Object.keys(o).length === keys.length &&
    keys.every((k) => Object.hasOwn(o, k));
  const finite = (v) => Number.isFinite(v) && Math.abs(v) <= 1e12;
  const round = (x) => Number(x.toPrecision(10));
  const bounded = (x) => Math.max(0, Math.min(1, x));
  const dot = (a, b) => a.reduce((n, x, i) => n + x * b[i], 0);
  const Radial =
    typeof module === 'object' && module.exports
      ? require('./live-radial-response')
      : LiveRadialResponse;
  function validate(book) {
    if (
      !exact(book, ['format', 'groups']) ||
      book.format !== format ||
      !Array.isArray(book.groups) ||
      book.groups.length > maxGroups
    )
      throw Error('学习文件版本或大小无效');
    const seen = new Set();
    for (const group of book.groups) {
      if (
        !exact(group, [
          'id',
          'n',
          'm',
          'data',
          ...(group?.scale !== undefined ? ['scale'] : []),
          ...(group?.basis !== undefined ? ['basis'] : []),
          ...(group?.flight !== undefined ? ['flight'] : []),
          ...(group?.law !== undefined ? ['law'] : []),
        ]) ||
        (group.flight !== undefined &&
          (!V.valid(group.flight, L.validate) ||
            group.n !== group.flight.parts.length ||
            group.n !== group.m ||
            group.basis !== undefined)) ||
        (group.law !== undefined &&
          (!Radial.valid(group.law, 2) || group.scale?.family !== 'length')) ||
        (group.basis !== undefined &&
          (!L.validBasis(group.basis) || group.n !== 2 || group.m !== 2)) ||
        (group.scale !== undefined &&
          (!L.validate(group.scale) || group.n !== 1 || group.m !== 1)) ||
        typeof group.id !== 'string' ||
        !/^[a-z0-9]{16}$/.test(group.id) ||
        seen.has(group.id) ||
        !Number.isInteger(group.n) ||
        !Number.isInteger(group.m) ||
        group.n < 1 ||
        group.n > 5 ||
        group.m < 1 ||
        group.m > 5 ||
        !Array.isArray(group.data) ||
        !group.data.length ||
        group.data.length > maxRows ||
        !group.data.every(
          (row) =>
            Array.isArray(row) &&
            row.length === group.n + group.m &&
            row.every((v, i) => finite(v) && (i >= group.n || (v >= 0 && v <= 1))),
        )
      )
        throw Error('历史样本维数、区间或测量值无效');
      seen.add(group.id);
    }
    return book;
  }
  function read(raw) {
    if (typeof raw !== 'string' || !raw.length || raw.length > maxBytes)
      throw Error('学习文件不可读或过大');
    const input = JSON.parse(raw);
    if (
      ['world-lab/experience-1', 'world-lab/experience-2'].includes(input?.format) &&
      input.groups?.some?.((g) => g?.flight !== undefined)
    )
      throw Error('旧版学习库不能携带多轴描述');
    if (
      input?.format === 'world-lab/experience-2' &&
      Array.isArray(input.groups) &&
      input.groups.every((g) => !g?.law?.surface)
    )
      input.format = format;
    if (
      input?.format === 'world-lab/experience-1' &&
      Array.isArray(input.groups) &&
      input.groups.every(
        (g) => !Object.hasOwn(g ?? {}, 'scale') && !Object.hasOwn(g ?? {}, 'basis'),
      )
    )
      input.format = format;
    return validate(input);
  }
  function encode(book, limit = maxBytes) {
    const out = empty();
    for (const g of validate(book).groups) {
      out.groups.push(g);
      if (JSON.stringify(out).length > limit) {
        out.groups.pop();
        break;
      }
    }
    return JSON.stringify(out);
  }
  const count = (book) => book.groups.reduce((n, g) => n + g.data.length, 0);
  // Stable bucket label for compatible inputs only. It is not a trust token.
  function tag(spec) {
    const s = JSON.stringify(spec);
    let x = 2166136261,
      y = 3735928559;
    for (let i = 0; i < s.length; i++) {
      x = Math.imul(x ^ s.charCodeAt(i), 16777619);
      y = Math.imul(y + s.charCodeAt(i) + i, 2246822519);
      y ^= y >>> 13;
    }
    return [x, y].map((v) => (v >>> 0).toString(16).padStart(8, '0')).join('');
  }
  function shape(p) {
    // The scored target and the question are intentionally absent. A change
    // to a background field, scale, hardware, species, or clock gives a new task.
    const bench = { ...p.bench, values: { ...p.bench.values } };
    if (bench.values.pullF === 0) delete bench.values.pullF;
    return { kit: p.kit, values: p.values, parts: p.parts, bench };
  }
  function descriptor(family, input, axes, goals) {
    const keys = [...new Set(goals.map((g) => g.key))];
    const ranges = axes.map((a) => [a.key, a.min, a.max]);
    const id = tag(['v36.1', family, input, ranges, keys]);
    return { id, keys, goals, axes };
  }
  function append(book, spec, rows) {
    if (!spec.axes.length || !rows.length) return 0;
    const n = spec.axes.length,
      m = spec.keys.length;
    const g = book.groups.find((g) => g.id === spec.id && g.n === n && g.m === m) || {
      id: spec.id,
      n,
      m,
      data: [],
    };
    const data = new Map(g.data.map((row) => [row.slice(0, n).join(','), row]));
    let added = 0,
      changed = false;
    for (const r of rows) {
      if (
        !r.complete ||
        !r.params?.every(finite) ||
        r.params.length !== n ||
        !spec.keys.every((k) => finite(r.measured[k]))
      )
        continue;
      const x = r.params.map((v, i) =>
        round((v - spec.axes[i].min) / (spec.axes[i].max - spec.axes[i].min)),
      );
      if (x.some((v) => v < 0 || v > 1)) continue;
      const key = x.join(','),
        row = x.concat(spec.keys.map((k) => round(r.measured[k])));
      if (data.get(key)?.every((v, i) => v === row[i])) continue;
      if (!data.has(key)) added++;
      data.delete(key);
      data.set(key, row);
      changed = true;
    }
    if (spec.basis && data.size) g.basis = spec.basis;
    if (spec.flight && data.size) g.flight = spec.flight;
    if (spec.law && data.size) g.law = spec.law;
    if (spec.scale && data.size) {
      if (!spec.scale.curve && g.scale?.curve) spec.scale.curve = g.scale.curve.slice();
      g.scale = spec.scale;
    }
    if (!changed) return 0;
    g.data = [...data.values()].slice(-maxRows);
    book.groups = [g, ...book.groups.filter((o) => o.id !== spec.id)].slice(0, maxGroups);
    return added;
  }
  // Fit dy = J dx with the intercept supplied by *this* run. Restrict to
  // locally distinct probes, excluding incomplete readings and rank deficits.
  function fit(group, spec, base, measured) {
    const n = base.length;
    if (
      !group ||
      group.n !== n ||
      group.m !== spec.keys.length ||
      group.data.length < n + 1 ||
      spec.goals.some(S.isExtreme)
    )
      return null;
    if (!spec.keys.every((k) => finite(measured[k]))) return null;
    const points = group.data
      .map((row) => {
        const dx = base.map((v, i) => row[i] - v);
        return { dx, d: Math.sqrt(dot(dx, dx)), y: row.slice(n) };
      })
      .filter((p) => p.d > 1e-7)
      .sort((a, b) => a.d - b.d)
      .slice(0, Math.max(n * 4, 9));
    if (points.length < n) return null;
    const basis = [];
    for (const p of points) {
      let v = p.dx.slice();
      for (const u of basis) {
        const r = dot(v, u);
        v = v.map((x, i) => x - r * u[i]);
      }
      const length = Math.sqrt(dot(v, v));
      if (length > 1e-6) basis.push(v.map((z) => z / length));
    }
    if (basis.length < n) return null;
    const gradients = Object.fromEntries(
      spec.keys.map((k, j) => [
        k,
        S.solve(
          n,
          points.map((p) => [p.dx, p.y[j] - measured[k], 1 / (0.00001 + p.d * p.d)]),
          1e-9,
        ),
      ]),
    );
    const equations = [];
    for (const g of spec.goals) {
      const d = g.value - measured[g.key];
      if ((g.op === 'atLeast' && d <= 0) || (g.op === 'atMost' && d >= 0)) continue;
      equations.push([gradients[g.key].map((x) => x / g.tolerance), d / g.tolerance, g.weight]);
    }
    if (!equations.length) return null;
    const step = S.boundedMove(base, equations, 1);
    const x = base.map((v, i) => bounded(v + step[i]));
    if (!x.every(Number.isFinite) || x.every((v, i) => Math.abs(v - base[i]) < 1e-8)) return null;
    const pred = Object.fromEntries(
      spec.keys.map((k) => [k, { value: round(measured[k] + dot(gradients[k], step)) }]),
    );
    if (!spec.keys.every((k) => finite(pred[k].value))) return null;
    const before = Object.fromEntries(spec.keys.map((k) => [k, { value: measured[k] }]));
    if (S.compare(S.assess(spec.goals, pred), S.assess(spec.goals, before)) >= 0) return null;
    return { x, pred, trained: points.length };
  }
  function merge(book, incoming) {
    const out = structuredClone(validate(book));
    for (const group of structuredClone(validate(incoming)).groups.reverse()) {
      const prev = out.groups.find((g) => g.id === group.id && g.n === group.n && g.m === group.m);
      const rows = new Map();
      for (const row of [...(prev?.data || []), ...group.data]) {
        const k = row.slice(0, group.n).join(',');
        rows.delete(k);
        rows.set(k, row);
      }
      group.data = [...rows.values()].slice(-maxRows);
      if (prev) {
        if (!group.scale && prev.scale) group.scale = prev.scale;
        if (!group.basis && prev.basis) group.basis = prev.basis;
        if (!group.flight && prev.flight) group.flight = prev.flight;
        if (!group.law && prev.law && group.scale?.family === 'length') group.law = prev.law;
      }
      out.groups = [group, ...out.groups.filter((g) => g.id !== group.id)].slice(0, maxGroups);
    }
    return read(encode(out));
  }
  function session(book, enabled = true, transfer = true, forceLearning = true) {
    const active = !!(enabled && book);
    const frozen = active ? structuredClone(validate(book)) : empty(),
      staged = structuredClone(frozen);
    const info = {
      enabled: active,
      before: count(frozen),
      added: 0,
      matched: 0,
      proposals: [],
      transfers: [],
      transferEnabled: !!(active && transfer),
      after: count(frozen),
    };
    function study(family, input, axes, goals, index, records = null, fixedInput = null) {
      if (!active || !axes.length || !goals.length) return {};
      const spec = descriptor(family, input, axes, goals);
      const prior = frozen.groups.find((g) => g.id === spec.id);
      const guarded =
        goals[0].key === 'distance' &&
        goals.length > 1 &&
        goals
          .slice(1)
          .every(
            (g) =>
              (g.key === 'cleaves' && g.op === 'atMost' && g.value === 0) ||
              (g.key === 'bonds' && g.op === 'atLeast' && g.value === 1),
          );
      // A bond constraint is verified separately by the integrator. It is
      // never inferred from distance, and its training columns stay separate.
      const scale = L.profile(records, axes, guarded ? [goals[0]] : goals);
      if (!guarded) spec.scale = scale;
      const mechanics = Radial.describe(records, axes[0], scale, forceLearning);
      const identify = Radial.learner(mechanics);
      const basis = (spec.basis = L.basis(records, axes, goals));
      const flight = (spec.flight = V.describe(records, axes, goals, L.profile, L.validate));
      const groups = transfer && (scale || basis || flight) ? L.expand(frozen.groups) : [];
      const external = transfer ? L.transferable(groups, spec.id, scale) : null;
      const baselines = {};
      const coupled = transfer
        ? flight
          ? V.planner(
              flight,
              axes,
              goals,
              baselines,
              flight.parts.map((d) => L.transferable(groups, spec.id, d)),
              L.describe,
            )
          : L.dual(groups, spec.id, basis, axes, goals, baselines)
        : null;
      let baseline = null,
        proposal = null,
        trace = null,
        max = 0;
      // Freeze the simpler counterfactual at the *same* commanded load,
      // before the measured trajectory is available. Each fit can use the
      // baseline independently, neither gets the other model's residuals.
      function forecast(base, observed) {
        if (!external?.radial || !mechanics) return null;
        const tryModel = (radial, input) => {
          const predict = (law) =>
            Radial.propose(
              mechanics,
              { ...external, radial: law },
              scale,
              goals[0],
              base,
              observed,
              baseline,
              input,
            );
          const adjusted = identify?.condition(radial, S.solve);
          return (adjusted && predict(adjusted)) || predict(radial);
        };
        const current = tryModel(external.radial, fixedInput);
        if (current?.insight.law.order === 4) {
          const { surface, ...plain } = external.radial;
          const ref = tryModel(plain, current.insight.input)?.insight;
          if (ref)
            current.insight.reference = {
              forecast: ref.forecast,
              trace: ref.trace,
              input: ref.input,
              coefficients: ref.law.coefficients,
            };
        }
        return current;
      }
      const propose =
        prior || external || coupled
          ? (base, observed) => {
              if (fixedInput !== null) return forecast(base, observed);
              const local = prior ? fit(prior, spec, base, observed) : null;
              if (!local && coupled) return coupled(base, observed);
              if (local || !external) return local;
              return (
                forecast(base, observed) ||
                L.propose(external, scale, goals[0], base, observed, baseline)
              );
            }
          : null;
      if (propose && external && scale.family === 'rupture') propose.missing = true;
      if (propose && coupled) propose.correct = coupled.correct;
      if (propose && identify && external?.radial)
        propose.correct = (history) => {
          if (
            history.length !== 2 ||
            !proposal?.law ||
            proposal.verified ||
            !history.every((r) => r.complete)
          )
            return null;
          const local = identify.fit(S.solve, 2);
          if (!local) return null;
          const fresh = Radial.propose(
            mechanics,
            { ...external, radial: local },
            scale,
            goals[0],
            history[0].x,
            history[0].measured,
            baseline,
          );
          if (!fresh || Math.abs(fresh.x[0] - history[1].x[0]) < 1e-7) return null;
          proposal.refit = {
            ...local,
            input: fresh.insight.input,
            forecast: fresh.insight.forecast,
          };
          return fresh;
        };
      if (prior) info.matched += prior.data.length;
      return {
        propose,
        observe(row, result, point, history) {
          if (!scale && !basis && !flight) return;
          identify?.record(row, history);
          if (proposal?.refit && row.index === 3) {
            if (row.phase === 'calibrate' && Math.abs(row.params[0] - proposal.refit.input) < 1e-6)
              proposal.refit.observed = row.measured.distance ?? null;
            else delete proposal.refit;
          }
          if ((basis || flight) && row.index === 1 && row.complete)
            for (const g of goals) baselines[g.key] = result?.readings[g.key]?.samples?.slice();
          const obs = scale && result?.readings[scale.metric]?.samples;
          if (row.index === 1 && row.complete && obs) baseline = obs.slice();
          if (row.index > 1 && row.complete && obs && baseline && scale.family !== 'rupture') {
            const width = Math.abs(obs.at(-1) - baseline.at(-1));
            if (width > max) {
              const normalized = L.curve(obs, baseline);
              if (normalized) {
                trace = normalized;
                max = width;
              }
            }
          }
          if (row.phase === 'transfer' && point.insight) {
            proposal = L.examine(point.insight, row, result, index, family);
            info.transfers.push(proposal);
            return structuredClone(proposal);
          }
        },
        record(rows) {
          if (identify && spec.scale) spec.law = identify.fit(S.solve, fixedInput === null ? 3 : 2);
          if (trace && spec.scale) spec.scale.curve = trace;
          if (proposal && !proposal.fixed) L.finish(proposal, rows);
          for (const r of rows.filter((row) => row.phase === 'memory')) {
            info.proposals.push({
              stage: index,
              scope: family,
              samples: r.training,
              forecast: r.forecast,
              measured: r.measured,
              verified: !!r.feasible,
              params: r.params,
            });
          }
          info.added += append(staged, spec, rows);
        },
      };
    }
    function finish() {
      if (active) {
        const checked = read(encode(staged));
        book.groups = checked.groups;
        info.after = count(book);
      }
      return info;
    }
    return { study, finish };
  }
  return { empty, validate, count, read, encode, session, shape, format, maxBytes, merge };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveExperience;
