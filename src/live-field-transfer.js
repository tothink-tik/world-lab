'use strict';
// Local transfer of stiffness. All donor inversions use normal modes from
// their own simulated light specimens. The query is a graph with no labels.
const LiveFieldTransfer = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const L = node ? require('./live-chemistry-lab.js') : LiveChemistryLab;
  const T = node ? require('./live-transfer.js') : LiveTransfer;
  const M = node ? require('./live-modes.js') : LiveModes;
  const Q = D.chemistry;
  const core = Object.keys(T.standards);
  const collection = {
    ...Object.fromEntries(core.map((f) => [f, [T.standards[f], 180, 1]])),
    CH2O: ['formaldehyde', 150, 1],
    HO: ['exchange', 20, 2],
    NH: ['exchange', 280, 2],
    H2: ['dihydrogen', 150, 5],
  };
  const library = Object.freeze(Object.keys(collection));
  const mean = (a, fn) => a.reduce((s, x, i) => s + fn(x, i), 0) / a.length;
  const sum = (a) => a.reduce((s, x) => s + x, 0);
  const unit = (x) => Math.min(1, Math.max(0, x));
  // Light and heavy variants always share an elemental formula as the split key.
  function controls(options, formula, measure) {
    const { pool = 'extended', omit = [], data = [] } = options;
    if (!['core', 'extended'].includes(pool)) throw Error('训练库应选择基础六种或扩展十种');
    const allowed = pool === 'core' ? core : library;
    if (
      !Array.isArray(omit) ||
      omit.length > allowed.length ||
      new Set(omit).size !== omit.length ||
      Array.from(omit).some((f) => f === formula || !allowed.includes(f))
    )
      throw Error('移除名单须来自当前训练库，不能重复或包含目标物质');
    if (!Array.isArray(data) || data.length > allowed.length) throw Error('自填训练数据超出范围');
    const seen = new Set();
    const rows = Array.from(data, (r) => {
      if (
        !r ||
        typeof r !== 'object' ||
        Array.isArray(r) ||
        Object.keys(r).length !== 2 ||
        !Object.hasOwn(r, 'bands') ||
        !Object.hasOwn(r, 'formula') ||
        !allowed.includes(r.formula)
      )
        throw Error('训练行只接受库内分子式和完整谱线');
      const f = r.formula;
      if (f === formula) throw Error('训练数据不得包含目标物质及其同位素');
      if (seen.has(f) || omit.includes(f)) throw Error('训练行重复或物质已移除');
      seen.add(f);
      return { formula: f, bands: measure(r.bands) };
    });
    return { pool, omit: omit.slice(), data: rows };
  }
  function parse(text, parseBands) {
    if (typeof text !== 'string' || text.length > 3600) throw Error('自填训练表过长');
    if (!text.trim()) return [];
    return text
      .trim()
      .split(/\r?\n/)
      .filter((s) => s.trim())
      .map((line, i) => {
        const m = /^([A-Za-z0-9]+)\s*[,，\t]\s*(.+)$/.exec(line.trim());
        if (!m) throw Error('第 ' + (i + 1) + ' 行需要分子式、逗号和按升序排列的完整谱线');
        return { formula: m[1], bands: parseBands(m[2]) };
      });
  }
  // Recompute hydrogen partial charges on the relaxed structure. Nuclear
  // mass and the orientation of the source page cannot identify a target.
  function hydrogenCharge(group, raw) {
    if (!group.counts.H) return 0;
    const copy = M.isolated({ bodies: raw.atoms, frame: raw.frame, chem: raw }, group);
    M.relax(copy);
    const q = Q.valence(copy, D.inspectChem(copy), group.ids[0]);
    const hydrogens = q?.populations?.filter((x) => x.k === 'h');
    return hydrogens?.length ? mean(hydrogens, (x) => x.charge) : null;
  }
  function descriptor(group, raw) {
    const bonds = group.bonds.map((b) => b.type).sort(),
      families = [...new Set(bonds)];
    return {
      families,
      atoms: group.ids.length,
      chargeH: hydrogenCharge(group, raw),
      orders: [1, 2, 3].map((order) => mean(bonds, (b) => +(Q.channels[b].order === order))),
      hydrogen: mean(bonds, (b) => +b.includes('h')),
    };
  }
  // A common depth multiplies all radial terms. An angular energy scales
  // as depth * bend, so learn that product independently in log space.
  // The two similarities reflect different support requirements.
  function similarity(t, d, angular) {
    if ((t.families.length === 1) !== (d.families.length === 1)) return 0;
    const shared =
      t.families.filter((x) => d.families.includes(x)).length /
      Math.sqrt(t.families.length * d.families.length);
    const distance = Math.abs(t.atoms - d.atoms);
    if (angular)
      return Math.min(t.atoms, d.atoms) === 2 ? 0 : (1 + shared) * Math.exp(-distance / 2);
    const alike = (t.atoms === 2) === (d.atoms === 2);
    if (!alike && t.hydrogen + d.hydrogen > 0) return 0;
    const common = sum(t.orders.map((x, i) => Math.min(x, d.orders[i])));
    // 0.2 e is a kernel scale in the sandbox's effective charge model.
    const affinity =
      t.chargeH == null || d.chargeH == null ? 1 : 1 / (1 + ((t.chargeH - d.chargeH) / 0.2) ** 2);
    return (
      affinity *
      common *
      (1 - Math.abs(t.hydrogen - d.hydrogen)) *
      (alike ? 1 : 0.2) *
      (1 + 2 * shared) *
      Math.exp(-Math.max(0, distance - 1) / 3)
    );
  }
  function local(shape, set, angular) {
    const scores = set.map((d) => similarity(shape, d.shape, angular));
    const z = sum(scores);
    // A zero-shift prior remains in the denominator. Sparse matches
    // therefore do not acquire the weight of a dense training set.
    const prior = angular ? 0.12 : 0.25;
    const weights = scores.map((x) => x / (z + prior));
    const shift = sum(weights.map((w, i) => w * (angular ? set[i].angle : set[i].stretch)));
    return { weights, shift };
  }
  function regress(shape, set, angular) {
    const { weights, shift } = local(shape, set, angular);
    // Learn a single bounded slope from out-of-fold predictions, with a
    // ridge prior towards one, scaled to the mean squared shift among
    // compatible donors. There are no target frequencies here.
    const folds = [];
    const matched = set.filter((_, i) => weights[i] > 0);
    let num = matched.length
        ? Math.max(
            1e-10,
            mean(matched, (d) => (angular ? d.angle : d.stretch) ** 2),
          )
        : 1,
      den = num;
    for (const [i, d] of set.entries()) {
      if (!weights[i]) continue;
      const other = set.filter((x) => x !== d);
      const validation = local(d.shape, other, angular);
      if (!validation.weights.some((x) => x > 0)) continue;
      const estimated = validation.shift,
        actual = angular ? d.angle : d.stretch;
      num += weights[i] * estimated * actual;
      den += weights[i] * estimated * estimated;
      folds.push({ formula: d.formula, estimated, actual });
    }
    const slope = weights.some((x) => x > 0) ? unit(num / den) : 0;
    return { weight: weights.map((x) => x * slope), slope, shift: shift * slope, folds };
  }
  function predict(shape, set, original, vary) {
    // Expose only the weights actually applied to the force calculation.
    const off = () => ({ weight: set.map(() => 0), slope: 0, shift: 0, folds: [] });
    const stretch = vary === 'bend' ? off() : regress(shape, set, false),
      angular = vary === 'depth' || shape.atoms === 2 ? off() : regress(shape, set, true);
    const radial = stretch.shift;
    // Preserve a user intervention as a multiplier on the learned field.
    const depth = Math.min(3, original.depth * Math.exp(radial));
    const bend =
      shape.atoms === 2 || vary === 'depth'
        ? original.bend
        : Math.min(4, original.bend * Math.exp(angular.shift) * (original.depth / depth));
    const params = { depth, bend };
    return { params, stretch, angular };
  }
  const fixtures = new Map(),
    fitted = new Map();
  function* build(formula) {
    if (!fixtures.has(formula)) {
      const [name, n, id] = collection[formula];
      const w = L.scene(name);
      for (let i = 1; i <= n; i++) {
        D.step(w);
        if (i % 30 === 0) yield { stage: 'build', formula, step: i, total: n };
      }
      const raw = L.specimen(w, id),
        { group } = L.read(raw);
      if (
        !L.gasMatch(group) ||
        group.formula !== formula ||
        raw.settings.depth !== 1 ||
        raw.settings.bend !== 1
      )
        throw Error('训练分子未形成预期的独立结构');
      fixtures.set(formula, { raw, shape: descriptor(group, raw) });
    }
    return fixtures.get(formula);
  }
  function* train(formula, kind, custom, fitSingle) {
    const key = formula + '-' + kind;
    if (!custom && fitted.has(key)) return structuredClone(fitted.get(key));
    const { raw, shape } = yield* build(formula);
    const job = fitSingle(
      raw,
      custom ? { source: 'custom', bands: custom.bands, kind } : { source: 'light', kind },
    );
    let fit;
    while (true) {
      const r = job.next();
      if (r.done) {
        fit = r.value;
        break;
      }
      yield { ...r.value, formula };
    }
    const { depth, bend } = fit.params;
    const record = {
      formula,
      shape: structuredClone(shape),
      stretch: Math.log(depth),
      angle: Math.log(depth * bend),
      history: fit.history,
      params: fit.params,
      training: fit.training[0],
    };
    if (!custom) fitted.set(key, structuredClone(record));
    return record;
  }
  function* fitTask(group, cfg, original, fitSingle, raw) {
    const { formula } = group,
      shape = descriptor(group, raw);
    const { pool, omit, data, kind, vary } = cfg;
    if (shape.atoms === 2 && vary === 'bend') throw Error('双原子没有弯曲自由度');
    if (shape.atoms > 2 && !(original.bend > 0)) throw Error('请先设置正的弯曲刚度');
    const set = [];
    for (const f of pool === 'core' ? core : library) {
      if (f === formula || omit.includes(f)) continue;
      const custom = data.find((r) => r.formula === f);
      if (!custom && !T.bands(f, kind)) continue;
      yield { stage: 'donor', formula: f };
      set.push(yield* train(f, kind, custom, fitSingle));
    }
    if (!set.length) throw Error('没有可用的同口径训练分子，请检查训练库与移除名单');
    const { params, stretch, angular } = predict(shape, set, original, vary);
    const donors = set.map((d, i) => {
      const other = set.filter((x) => x !== d);
      const omitted = predict(shape, other, original, vary).params;
      return {
        formula: d.formula,
        custom: !d.training.url,
        shape: d.shape,
        stretchWeight: stretch.weight[i],
        angleWeight: angular.weight[i],
        fit: d.params,
        history: d.history,
        omitted,
      };
    });
    const axis = ({ slope, shift, folds }) => ({ slope, shift, folds });
    const transfer = {
      method: 'local-stiffness-1',
      shape,
      stretch: axis(stretch),
      angular: axis(angular),
      donors,
    };
    const loss = (i) => Math.sqrt(mean(set, (d) => d.history.at(i).loss ** 2));
    return {
      request: cfg,
      formula,
      keys: vary === 'joint' ? (shape.atoms === 2 ? ['depth'] : ['depth', 'bend']) : [vary],
      original,
      params,
      reason: 'transfer',
      history: [
        { ...original, loss: loss(0) },
        { ...params, loss: loss(-1) },
      ],
      training: set.map((d) => d.training),
      transfer,
    };
  }
  // Independent diagnostic on the relaxed coordinates. Each descriptor
  // averages equivalent element pairs / triples. No angle is fed back into
  // the force fit. Reference values are in Å and degrees (NIST CCCBDB).
  function structureTargets(model) {
    if (!model.parentGas || !model.nuclides?.every((v, i) => v === Q.Nu.light(model.kinds[i])))
      return null;
    const legacy = L.references[model.formula];
    const base = legacy && {
      cas: legacy[1],
      shared: true,
      lengths: { [legacy[2].toUpperCase()]: legacy[4] },
      angles:
        legacy[5] == null
          ? {}
          : { [{ H2O: 'HOH', NH3: 'HNH', CO2: 'OCO', CH4: 'HCH' }[model.formula]]: legacy[5] },
    };
    if (base) return base;
    const row = {
      CH2O: [50000, { CH: 1.111, CO: 1.205 }, { HCH: 116.133, HCO: 121.9 }],
      NH2: [13770406, { HN: 1.024 }, { HNH: 103.4 }],
      CHO: [2597446, { CH: 1.08, CO: 1.198 }, { HCO: 119.5 }],
      NO: [10102439, { NO: 1.154 }],
      NO2: [10102440, { NO: 1.1934 }, { ONO: 134.1 }],
      CH2: [2465567, { CH: 1.085 }, { HCH: 135.5 }],
      CH3: [2229074, { CH: 1.079 }, { HCH: 120 }],
      CO: [630080, { CO: 1.128 }],
      CH: [3315375, { CH: 1.12 }],
      NH: [13774920, { HN: 1.036 }],
      HO: [3352576, { HO: 0.97 }],
      H2: [1333740, { HH: 0.741 }],
    }[model.formula];
    return row ? { cas: row[0], shared: false, lengths: row[1], angles: row[2] || {} } : null;
  }
  function geometry(sample, model, reveal) {
    const coord = model.minimum.x,
      refs = reveal ? structureTargets(model) : null;
    const vectors = (i, j) => [0, 1, 2].map((k) => coord[3 * i + k] - coord[3 * j + k]);
    const indices = new Map(sample.atoms.map((a, i) => [a.id, i]));
    const neighbors = sample.atoms.map(() => []);
    const sym = (i) => model.kinds[i].toUpperCase();
    const groups = new Map();
    const record = (key, x) => {
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(x);
    };
    for (const { a, b } of sample.edges) {
      const i = indices.get(a),
        j = indices.get(b);
      neighbors[i].push(j);
      neighbors[j].push(i);
      record([sym(i), sym(j)].sort().join(''), Math.hypot(...vectors(i, j)));
    }
    for (const [center, ids] of neighbors.entries()) {
      for (let i = 0; i < ids.length; i++)
        for (const j of ids.slice(i + 1)) {
          const [l, r] = [sym(ids[i]), sym(j)].sort();
          const u = vectors(ids[i], center),
            v = vectors(j, center);
          const cosine =
            u.reduce((s, x, k) => s + x * v[k], 0) / (Math.hypot(...u) * Math.hypot(...v));
          record(
            l + sym(center) + r,
            (Math.acos(Math.max(-1, Math.min(1, cosine))) * 180) / Math.PI,
          );
        }
    }
    const rows = Array.from(groups, ([key, values]) => {
      const angular = key.length === 3;
      const value = mean(values, (x) => x),
        reference = (angular ? refs?.angles : refs?.lengths)?.[key] ?? null;
      return {
        key,
        count: values.length,
        unit: angular ? '°' : 'Å',
        value,
        reference,
        delta: reference == null ? null : value - reference,
      };
    });
    const ranked = rows
      .filter((x) => x.delta != null)
      .sort((a, b) => Math.abs(b.delta / b.reference) - Math.abs(a.delta / a.reference));
    const largest = ranked[0];
    const note = !largest
      ? null
      : largest.key.split('').join('–') +
        ' 与表值相差 ' +
        Math.abs(largest.delta).toFixed(largest.unit === '°' ? 2 : 4) +
        largest.unit +
        '。' +
        (largest.unit === '°'
          ? '弯曲刚度决定偏离平衡角后的回复力。若要解释弯曲频率偏差，还要检查平衡角和电子态。'
          : '相同的平衡键长也可能有不同的势能曲率。请同时核对键型、振动幅度和光谱口径。');
    return {
      rows,
      note,
      shared: refs?.shared ?? false,
      url: refs ? 'https://cccbdb.nist.gov/exp2x.asp?casno=' + refs.cas + '&charge=0' : null,
    };
  }
  function* specimenTask(formula) {
    if (!library.includes(formula)) throw Error('训练物质未知');
    return structuredClone((yield* build(formula)).raw);
  }
  const names = (pool) => (pool === 'core' ? core.slice() : library.slice());
  return {
    library,
    geometry,
    names,
    specimenTask,
    controls,
    parse,
    descriptor,
    similarity,
    predict,
    fitTask,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveFieldTransfer;
