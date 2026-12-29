'use strict';
// An isolated, frozen-nuclei field probe. Never install the probe as a force.
// αV in Å³ is the SI polarizability divided by 4πε0. Dipoles in debye.
const LiveElectric = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const L = node ? require('./live-chemistry-lab.js') : LiveChemistryLab;
  const M = node ? require('./live-modes.js') : LiveModes;
  const X = node ? require('./live-field-transfer.js') : LiveFieldTransfer;
  const Q = D.chemistry,
    Nu = Q.Nu;
  const axes = ['x', 'y', 'z'],
    kinds = ['h', 'c', 'n', 'o'];
  const debye = 4.8032047,
    volume = (1.602176634e-19 * 1e10) / (4 * Math.PI * 8.8541878188e-12);
  const zero = [0, 0, 0];
  const sum = (xs, fn) => xs.reduce((s, x, i) => s + fn(x, i), 0);
  const dot = (a, b) => sum(a, (v, i) => v * b[i]);
  const atomCounts = (m) => kinds.map((k) => m.kinds.filter((x) => x === k).length);
  const alphaUrl = 'https://cccbdb.nist.gov/pollistx.asp',
    dipoleUrl = 'https://cccbdb.nist.gov/diplistx.asp';
  // CCCBDB, ground electronic states. No values for isomers or ions are copied
  // to neutral radicals. CO is a challenge target and never a default donor.
  const alphaTable = Object.freeze({
    H2: 0.787,
    N2: 1.71,
    O2: 1.562,
    H2O: 1.501,
    CO2: 2.507,
    NH3: 2.103,
    CH2O: 2.77,
    CH4: 2.448,
    CO: 1.953,
    NO: 1.698,
    NO2: 2.91,
  });
  const dipoleTable = Object.freeze({
    H2: 0,
    N2: 0,
    O2: 0,
    CO2: 0,
    CH4: 0,
    CH3: 0,
    H2O: 1.857,
    NH3: 1.476,
    CH2O: 2.332,
    HO: 1.668,
    CH: 1.46,
    CO: 0.112,
    NO: 0.159,
    NO2: 0.316,
  });
  const read = (table, f) => (Object.hasOwn(table, f) ? table[f] : null);
  function reference(m) {
    if (!m.parentGas || !m.nuclides?.every((v, i) => v === Nu.light(m.kinds[i]))) return null;
    const alpha = read(alphaTable, m.formula),
      dipole = read(dipoleTable, m.formula);
    if (alpha === null && dipole === null) return null;
    return {
      alpha,
      dipole,
      alphaUrl: alpha === null ? null : alphaUrl,
      dipoleUrl: dipole === null ? null : dipoleUrl,
    };
  }
  const defaults = () => ({ field: [0.005, 0, 0], data: [] });
  const momentDonors = (allowed) => allowed.filter((f) => read(dipoleTable, f) !== 0);
  function samples(data, allowed, moment) {
    const label = moment ? '永久偶极' : '极化率';
    const key = moment ? 'dipole' : 'alpha';
    if (!Array.isArray(data) || data.length > allowed.length) throw Error(label + '训练行超出范围');
    const seen = new Set();
    return Array.from(data, (d) => {
      if (
        !d ||
        typeof d !== 'object' ||
        Array.isArray(d) ||
        Object.keys(d).length !== 2 ||
        !Object.hasOwn(d, key) ||
        !Object.hasOwn(d, 'formula') ||
        !allowed.includes(d.formula) ||
        seen.has(d.formula)
      )
        throw Error(label + '训练行只能用库内其他物质，不能包含目标、移除项或重复项');
      if (moment && read(dipoleTable, d.formula) === 0)
        throw Error('对称性强制零偶极的物质不能用于偶极比例校正');
      if (moment && (!Number.isFinite(d.dipole) || d.dipole < 0 || d.dipole > 100))
        throw Error('永久偶极大小须为 0 至 100 D');
      if (!moment && (!Number.isFinite(d.alpha) || d.alpha <= 0 || d.alpha > 100))
        throw Error('极化率体积必须大于零，且不超过 100 Å³');
      seen.add(d.formula);
      return { formula: d.formula, [key]: d[key] };
    });
  }
  function controls(input, allowed, electronic = false) {
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some(
        (k) =>
          !['field', 'data'].includes(k) &&
          !(electronic && ['moments', 'singlet', 'refine', 'adaptive', 'curve'].includes(k)),
      )
    )
      throw Error('电学探针只接受三轴电场、训练数据和已启用的电子态选项');
    const { field, data } = { ...defaults(), ...input };
    if (
      !Array.isArray(field) ||
      field.length !== 3 ||
      Array.from(field).some((x) => !Number.isFinite(x) || Math.abs(x) > 0.02)
    )
      throw Error('各方向探针电场需在 ±0.02 V/Å 内');
    const request = { field: field.slice(), data: samples(data, allowed, false) };
    if (electronic && Object.hasOwn(input, 'moments'))
      request.moments = samples(input.moments, allowed, true);
    if (electronic && Object.hasOwn(input, 'singlet')) {
      if (!['pair', 'mixed', 'cluster'].includes(input.singlet))
        throw Error('未知的单重态偶极算法');
      request.singlet = input.singlet;
    }
    if (electronic && Object.hasOwn(input, 'refine')) {
      if (typeof input.refine !== 'boolean') throw Error('精算开关必须为布尔值');
      request.refine = input.refine;
    }
    if (electronic && Object.hasOwn(input, 'adaptive')) {
      if (typeof input.adaptive !== 'boolean') throw Error('实时响应开关必须为布尔值');
      request.adaptive = input.adaptive;
    }
    if (request.singlet === 'cluster' && request.refine === false)
      throw Error('扩展耦合簇需要启用精算');
    if (Object.hasOwn(input, 'curve')) {
      const law = Q.Motion.Response.law;
      if (!request.adaptive || (!law.valid('ch2', input.curve) && !law.valid('n2', input.curve)))
        throw Error('参考方法需要实时电子响应及有效的曲线名');
      request.curve = input.curve;
    }
    return request;
  }
  function parse(text, moment = false) {
    const label = moment ? '永久偶极' : '极化率';
    if (typeof text !== 'string' || text.length > 1024) throw Error('请逐行填写分子式和' + label);
    if (!text.trim()) return [];
    return text
      .trim()
      .split(/\r?\n/)
      .filter((x) => x.trim())
      .map((s, i) => {
        const m = /^([A-Za-z0-9]+)\s*[,，\t]\s*(\d+(?:\.\d*)?|\.\d+)(?:\s*)$/.exec(s.trim());
        if (!m) throw Error('第 ' + (i + 1) + ' 行应为分子式、逗号和' + label + '数值');
        return { formula: m[1], [moment ? 'dipole' : 'alpha']: Number(m[2]) };
      });
  }
  // Reconstruct only the relaxed coordinates. No reference value, mass or
  // target feature accesses a database when computing the response.
  function geometry(model, points = model.minimum.x) {
    const w = D.blank();
    Q.configure(w, model.settings);
    if (model.reaction) Q.react(w, model.reaction);
    w.bodies = model.ids.map((id, i) => ({
      id,
      k: model.kinds[i],
      x: points[i * 3],
      y: points[i * 3 + 1],
      z: points[i * 3 + 2],
      vx: 0,
      vy: 0,
      vz: 0,
    }));
    const { atoms, candidates } = D.inspectChem(w);
    const hopping = model.reaction?.hopping ?? 1;
    if (!hopping || !atoms.length || !candidates.length) return null;
    const connected = new Set([atoms[0]]);
    for (const atom of connected)
      for (const p of candidates) {
        if (p.a === atom) connected.add(p.b);
        if (p.b === atom) connected.add(p.a);
      }
    if (connected.size !== atoms.length) return null;
    const evaluate = (field) => Q.TB.probe(atoms, candidates, hopping, field);
    const initial = evaluate(zero);
    return initial ? { evaluate, initial } : null;
  }
  function response(probe, field) {
    if (!probe) return null;
    const a = probe.initial,
      b = probe.evaluate(field);
    const induced = b.dipole.map((v, i) => debye * (v - a.dipole[i]));
    return {
      permanent: a.dipole.map((v) => v * debye),
      dipole: Math.hypot(...a.dipole) * debye,
      induced,
      magnitude: Math.hypot(...induced),
      open: a.open,
      net: b.net,
      charges: b.populations.map((p, i) => ({
        id: p.id,
        k: p.k,
        charge: p.charge,
        delta: p.charge - a.populations[i].charge,
      })),
    };
  }
  const maxAbs = (xs) => Math.max(0, ...xs.map(Math.abs));
  function measure(probe) {
    if (!probe) return null;
    function jacobian(h) {
      const col = axes.map((_, j) => {
        const field = zero.slice();
        field[j] = h;
        const plus = probe.evaluate(field).dipole;
        field[j] = -h;
        const minus = probe.evaluate(field).dipole;
        return plus.map((v, i) => (volume * (v - minus[i])) / (2 * h));
      });
      return axes.map((_, i) => col.map((row) => row[i]));
    }
    const h = 0.001,
      a = jacobian(h),
      b = jacobian(h / 2);
    const diff = maxAbs(b.flatMap((r, i) => r.map((x, j) => x - a[i][j])));
    const skew = maxAbs(b.flatMap((r, i) => r.map((x, j) => x - b[j][i])));
    const tol = 1e-5 * (1 + maxAbs(b.flat()));
    const stable = diff <= tol && skew <= tol && b.every((r, i) => r[i] >= -tol);
    const tensor = stable ? b.map((r, i) => r.map((v, j) => 0.5 * (v + b[j][i]))) : null;
    const alpha = tensor ? Math.max(0, sum(tensor, (r, i) => r[i]) / 3) : null;
    return { step: h / 2, diff, skew, stable, tensor, alpha };
  }
  // At the current step read the connected B molecule only. On editing,
  // splitting, or merging it, stop sampling the original group.
  function live(w, model, field) {
    const g = L.analyze(w).find((g) => g.ids.includes(model.ids[0]));
    if (
      !g ||
      g.ids.length !== model.ids.length ||
      model.ids.some((id, i) => !g.ids.includes(id) || D.byId(w, id)?.k !== model.kinds[i])
    )
      return null;
    const p = model.ids.flatMap((id) => axes.map((k) => D.byId(w, id)[k]));
    let settings;
    try {
      settings = Q.settingsFor(w, g.ids, true);
    } catch {
      return null;
    }
    return response(geometry({ ...model, settings, reaction: w.chem?.reaction }, p), field);
  }
  const cache = new Map();
  function* prepareTask(setup) {
    const material = setup.arms[1].model,
      request = setup.calibration.fit.request;
    const allowed = X.names(request.pool).filter(
      (f) => f !== material.formula && !request.omit.includes(f),
    );
    const basis = [];
    for (const formula of allowed) {
      if (!cache.has(formula)) {
        const raw = yield* X.specimenTask(formula);
        const { group } = L.read(raw);
        const copy = M.isolated({ bodies: raw.atoms, frame: raw.frame, chem: raw }, group);
        const minimum = M.relax(copy);
        const m = {
          ids: copy.bodies.map((x) => x.id),
          kinds: copy.bodies.map((x) => x.k),
          minimum,
          settings: copy.chem.settings,
          reaction: copy.chem.reaction,
        };
        const rawAlpha = measure(geometry(m))?.alpha;
        if (rawAlpha != null) cache.set(formula, { formula, counts: atomCounts(m), raw: rawAlpha });
        yield { stage: 'electric', formula };
      }
      if (cache.has(formula)) basis.push(structuredClone(cache.get(formula)));
    }
    const probe = geometry(material);
    const links = setup.w.chem.edges
      .filter((e) => material.ids.includes(e.a) && material.ids.includes(e.b))
      .map((e) => e.a + '/' + e.b)
      .sort();
    return { material, probe, measurement: measure(probe), basis, links };
  }
  // Non-negative additive atom coefficients and a bounded contribution from
  // the finite-field calculation. Unit ridge penalty, common per-atom prior
  // computed only from the current partition. Convex cyclic coordinate descent.
  const features = (m) => [...m.counts, m.raw];
  function fit(rows, query) {
    if (
      rows.length < 3 ||
      query.raw == null ||
      query.counts.some((v, i) => v && !rows.some((d) => d.counts[i]))
    )
      return null;
    if (rows.some((r) => r.formula === query.formula)) throw Error('极化率训练集包含目标物质');
    const count = (r) => sum(r.counts, (x) => x);
    const avg = sum(rows, (r) => r.alpha) / sum(rows, count);
    const prior = [avg, avg, avg, avg, 0];
    const beta = prior.slice(),
      a = rows.map(features);
    let iterations = 0;
    for (; iterations < 2000; iterations++) {
      let change = 0;
      for (let j = 0; j < beta.length; j++) {
        const den = 1 + sum(a, (x) => x[j] * x[j]);
        const num =
          prior[j] + sum(a, (x, i) => x[j] * (rows[i].alpha - dot(x, beta) + x[j] * beta[j]));
        const next = Math.max(0, Math.min(j === 4 ? 1 : Infinity, num / den));
        change = Math.max(change, Math.abs(beta[j] - next));
        beta[j] = next;
      }
      if (change < 1e-10) break;
    }
    if (iterations === 2000) throw Error('极化率回归没有收敛');
    return {
      beta,
      iterations: iterations + 1,
      perAtom: avg * count(query),
      predicted: dot(features(query), beta),
    };
  }
  function learn(basis, material, measurement, data) {
    const target = {
      formula: material.formula,
      counts: atomCounts(material),
      raw: measurement?.alpha ?? null,
    };
    const rows = basis.flatMap((d) => {
      if (d.formula === material.formula) throw Error('电学样本未隔离');
      const override = data.find((x) => x.formula === d.formula);
      const alpha = override?.alpha ?? read(alphaTable, d.formula);
      return alpha == null ? [] : [{ ...d, alpha, custom: !!override }];
    });
    const trained = fit(rows, target);
    const drops = rows.map((d) => {
      const other = rows.filter((x) => x !== d);
      const inner = fit(other, d);
      return {
        ...d,
        without: fit(other, target)?.predicted ?? null,
        inner: inner?.predicted ?? null,
      };
    });
    const scored = drops.filter((d) => d.inner != null);
    return {
      target,
      method: 'positive-atom-ridge-1',
      trained,
      rows: drops,
      source: alphaUrl,
      inner: {
        count: scored.length,
        mae: scored.length ? sum(scored, (d) => Math.abs(d.inner - d.alpha)) / scored.length : null,
      },
    };
  }

  // Induced electronic contribution only; no permanent-dipole orientation,
  // correlations or phase change. Suppress a singular dense-gas extrapolation.
  function dielectric(pressure, T, alpha) {
    if (alpha == null) return null;
    const density = (pressure * 1000) / (1.380649e-23 * T);
    const x = ((4 * Math.PI) / 3) * density * alpha * 1e-30;
    return x >= 0 && x < 1 ? (1 + 2 * x) / (1 - x) : null;
  }
  const models = new WeakMap();
  function predict(context, input, heat, reveal = false, electronic = false) {
    if (!context) throw Error('电场探针仅适用于结构迁移实验');
    const request = controls(
      input,
      context.basis.map((d) => d.formula),
      electronic,
    );
    const { material, probe, measurement, basis } = context;
    const key = JSON.stringify(request.data);
    let entry = models.get(context);
    if (!entry || entry.key !== key) {
      entry = { key, learning: learn(basis, material, measurement, request.data) };
      models.set(context, entry);
    }
    const learning = entry.learning;
    const field = response(probe, request.field);
    const alpha = learning.trained?.predicted ?? measurement?.alpha ?? null;
    const start = heat.request.initial,
      pressure = heat.request.pressure;
    const route = heat.meta.recommended,
      end = heat.end[route].endT;
    const ref = reveal ? reference(material) : null;
    return {
      request,
      measurement,
      field,
      learning,
      gas: {
        alpha,
        source: learning.trained ? 'learned' : alpha == null ? 'none' : 'raw',
        route,
        pressure,
        start,
        end,
        initial: dielectric(pressure, start, alpha),
        final: dielectric(pressure, end, alpha),
      },
      reference: ref,
    };
  }
  function csv(r) {
    const head = [
      'formula',
      'H',
      'C',
      'N',
      'O',
      'field_A3',
      'training_A3',
      'custom',
      'inner_A3',
      'without_A3',
    ];
    const rows = r.learning.rows.map((d) => [
      d.formula,
      ...d.counts,
      d.raw,
      d.alpha,
      +d.custom,
      d.inner,
      d.without,
    ]);
    return (
      [head, ...rows]
        .map((row) =>
          row.map((x) => (x == null ? '' : typeof x === 'number' ? +x.toFixed(8) : x)).join(','),
        )
        .join('\n') + '\n'
    );
  }
  return {
    defaults,
    controls,
    momentDonors,
    parse,
    geometry,
    response,
    measure,
    live,
    prepareTask,
    fit,
    dielectric,
    reference,
    donor: (f) => ({ alpha: read(alphaTable, f), dipole: read(dipoleTable, f) }),
    predict,
    csv,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveElectric;
