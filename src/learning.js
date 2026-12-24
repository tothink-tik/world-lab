'use strict';
// Pure numerical learner. This module has no world, solver or reference-table imports.
// All model selection, including leave-one-out fitting, sees training rows only.
const ObservationLearning = (() => {
  const names = {
    constant: '常量',
    linear: '线性',
    quadratic: '二次曲线',
    reciprocal: '倒数关系',
    local: '局部插值',
  };
  const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  const clean = (v) => Number.isFinite(v) && Math.abs(v) <= 1e15;
  function samples(data, minimum = 2) {
    if (
      !Array.isArray(data) ||
      data.length > 64 ||
      data.length < minimum ||
      data.some((r) => !r || !clean(r.x) || !clean(r.y))
    )
      throw Error('请提供 ' + minimum + ' 至 64 组有限数值');
    const rows = data.map(({ x, y }) => ({ x, y })).sort((a, b) => a.x - b.x);
    if (
      rows.some((r, i) => i && Math.abs(r.x - rows[i - 1].x) <= 1e-12 * Math.max(1, Math.abs(r.x)))
    )
      throw Error('输入值重复或太接近，请先合并同一条件的观测');
    return rows;
  }
  function regression(rows, kind) {
    if (!Object.hasOwn(names, kind)) throw Error('未知回归形式');
    if (kind === 'local') return { kind, points: rows };
    if (kind === 'constant') return { kind, b: mean(rows.map((r) => r.y)) };
    if (kind === 'quadratic' && rows.length < 3) return null;
    if (kind === 'reciprocal' && rows.some((p) => p.y <= 0)) return null;
    const center = mean(rows.map((r) => r.x)),
      scale = Math.max(...rows.map((r) => Math.abs(r.x - center)));
    if (!(scale > 0)) return null;
    const x = rows.map((r) => (r.x - center) / scale);
    const y = rows.map((r) => (kind === 'reciprocal' ? 1 / r.y : r.y));
    const u = mean(y),
      v = mean(x.map((x) => x * x));
    const slope = mean(x.map((xi, i) => xi * (y[i] - u))) / v;
    let a = slope,
      b = u,
      c = 0;
    if (kind === 'quadratic') {
      // Gram-Schmidt on 1, z, z² after centring and scaling.
      const alpha = mean(x.map((xi) => xi ** 3)) / v;
      const h = x.map((xi) => xi * xi - v - alpha * xi);
      const n = mean(h.map((hi) => hi * hi));
      if (n < 1e-18) return null;
      c = mean(h.map((hi, i) => hi * (y[i] - u - slope * x[i]))) / n;
      a -= alpha * c;
      b -= v * c;
    }
    if (![a, b, c].every(Number.isFinite)) return null;
    return { kind, center, scale, a, b, c };
  }
  function predict(model, x) {
    if (!Number.isFinite(x) || !model) throw Error('预测输入或模型无效');
    const { kind, points } = model;
    if (kind === 'constant') return model.b;
    if (kind === 'local') {
      const pos = points.findIndex((r) => r.x >= x);
      const j = pos < 0 ? points.length - 1 : Math.max(1, pos);
      const a = points[j - 1],
        b = points[j];
      return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
    }
    const z = (x - model.center) / model.scale;
    const y = model.b + z * (model.a + model.c * z);
    return kind === 'reciprocal' ? (y > 0 ? 1 / y : NaN) : y;
  }
  function coefficients(model) {
    if (!model || model.kind === 'local') return null;
    if (model.kind === 'constant') return { slope: 0, intercept: model.b, curve: 0 };
    const curve = model.c / model.scale ** 2;
    const slope = model.a / model.scale - 2 * model.center * curve;
    return { slope, intercept: model.b - model.center * (slope + curve * model.center), curve };
  }
  function error(rows) {
    if (!rows.length) return null;
    const d = rows.map((r) => r.predicted - r.y);
    const relative = rows.filter((r) => Math.abs(r.y) > 1e-12);
    return {
      n: d.length,
      mae: mean(d.map(Math.abs)),
      rmse: Math.sqrt(mean(d.map((e) => e * e))),
      max: Math.max(...d.map(Math.abs)),
      relativeCount: relative.length,
      mape: relative.length
        ? 100 * mean(relative.map((r) => Math.abs((r.predicted - r.y) / r.y)))
        : null,
    };
  }
  function train(data, mode = 'auto') {
    const rows = samples(data);
    if (rows.length < 4) throw Error('自动校验需要至少 4 个不同输入');
    const scores = [];
    for (const kind of Object.keys(names)) {
      const model = regression(rows, kind);
      if (!model) continue;
      const predictions = rows.map((row, i) => {
        const fit = regression(
          rows.filter((r, j) => j !== i),
          kind,
        );
        return { ...row, predicted: fit ? predict(fit, row.x) : NaN };
      });
      if (predictions.some((p) => !clean(p.predicted))) continue;
      scores.push({ kind, model, ...error(predictions) });
    }
    const tol = 1e-11 * Math.max(1, ...rows.map((r) => Math.abs(r.y)));
    const chosen =
      mode === 'auto'
        ? scores.reduce((a, b) => (b.rmse < a.rmse - tol ? b : a))
        : scores.find((s) => s.kind === mode);
    if (!chosen) throw Error('该拟合形式无法通过训练集留一检查，可试自动选择');
    const { kind, model } = chosen;
    return {
      kind,
      model,
      coefficients: coefficients(model),
      cv: chosen.rmse,
      n: rows.length,
      span: [rows[0].x, rows.at(-1).x],
      scores: scores.map(({ kind, mae, rmse }) => ({ kind, mae, rmse })),
    };
  }
  function next(data, inputs) {
    const pool = inputs.filter(
      (x) => clean(x) && !data.some((r) => Math.abs(r.x - x) <= 1e-10 * Math.max(1, Math.abs(x))),
    );
    if (!pool.length) return null;
    const xs = inputs.concat(data.map((r) => r.x));
    const span = Math.max(...xs) - Math.min(...xs) || 1;
    if (data.length < 2)
      return { x: data.length ? pool.at(-1) : pool[0], reason: '覆盖可测区间端点' };
    const rows = samples(data);
    const candidates = (rows.length < 3 ? [] : ['linear', 'quadratic', 'reciprocal', 'local'])
      .map((k) => regression(rows, k))
      .filter(Boolean);
    const ys = rows.map((r) => r.y),
      range = Math.max(...ys) - Math.min(...ys) || 1;
    let best;
    for (const x of pool) {
      const values = candidates.map((model) => predict(model, x)).filter(clean);
      const spread = values.length > 1 ? (Math.max(...values) - Math.min(...values)) / range : 0;
      const gap = Math.min(...rows.map((r) => Math.abs(r.x - x))) / span;
      const score = gap + Math.min(1, spread) * 0.7;
      if (!best || score > best.score + 1e-14)
        best = {
          x,
          score,
          spread,
          gap,
          reason: 0.7 * Math.min(1, spread) > gap ? '候选模型分歧较大' : '补足未测区间',
        };
    }
    return best;
  }
  return { names, samples, regression, predict, coefficients, error, train, next };
})();
if (typeof module === 'object' && module.exports) module.exports = ObservationLearning;
