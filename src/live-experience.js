'use strict';
// A bounded library of measured responses. No question text, trajectories,
// goals, credentials or executable plans are written to the library.
const LiveExperience = (() => {
  const node = typeof module === 'object' && module.exports;
  const S = node ? require('./live-search') : LiveSearch;
  const format = 'world-lab/experience-1';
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
        !exact(group, ['id', 'n', 'm', 'data']) ||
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
    return validate(JSON.parse(raw));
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
    return { kit: p.kit, values: p.values, parts: p.parts, bench: p.bench };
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
  function session(book, enabled = true) {
    const active = !!(enabled && book);
    const frozen = active ? structuredClone(validate(book)) : empty(),
      staged = structuredClone(frozen);
    const info = {
      enabled: active,
      before: count(frozen),
      added: 0,
      matched: 0,
      proposals: [],
      after: count(frozen),
    };
    function study(family, input, axes, goals, index) {
      if (!active || !axes.length || !goals.length) return {};
      const spec = descriptor(family, input, axes, goals);
      const prior = frozen.groups.find((g) => g.id === spec.id);
      if (prior) info.matched += prior.data.length;
      return {
        propose: prior ? (base, observed) => fit(prior, spec, base, observed) : null,
        record(rows) {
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
  return { empty, validate, count, read, encode, session, shape, format, maxBytes };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveExperience;
