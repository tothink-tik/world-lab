'use strict';
// Constant-pressure ideal gas experiment. Track changes, never a formation
// enthalpy or absolute entropy. All energies in this file use joules.
const LiveCalorimetry = (() => {
  const node = typeof module === 'object' && module.exports;
  const T = node ? require('./live-transfer.js') : LiveTransfer;
  const Law = node ? require('./live-gas-law.js') : LiveGasLaw;
  const Nu = node ? require('./live-nuclides.js') : LiveNuclides;
  const { R } = Law;
  const inRange = (x) => Number.isFinite(x) && x >= 500 && x <= 1000;
  const gasTables = {
    HDO: [14940637, 28.02025, 13.79716, 3.742058, -2.416101, 0.123292],
    'D₂O': [7789200, 28.2551, 15.31189, 5.482086, -3.744321, 0.093623],
    'D₂': [7782390, 32.684534, -14.841301, 21.064857, -7.204633, -0.066534],
    HD: [13983205, 31.24992, -7.58919, 9.011375, -1.914415, -0.047793],
  };

  function table(m) {
    if (!m.parentGas || !m.nuclides) return null;
    const record = gasTables[Nu.sampleName(m)];
    if (record)
      return {
        coefficients: () => record.slice(1),
        naturalProxy: false,
        url:
          'https://webbook.nist.gov/cgi/cbook.cgi?ID=C' +
          record[0] +
          '&Mask=1&Type=JANAFG&Table=on',
      };
    if (!m.nuclides.every((n, i) => n === Nu.light(m.kinds[i])) || !T.url(m.formula)) return null;
    return {
      coefficients: (t) => T.shomate(m.formula, t),
      url: T.url(m.formula),
      naturalProxy: true,
    };
  }
  function heatCapacity(tab, temp) {
    const [a, b, c, d, e] = tab.coefficients(temp),
      t = temp / 1000;
    return a + b * t + c * t * t + d * t ** 3 + e / (t * t);
  }
  function reference(m, temp) {
    if (!inRange(temp)) return null;
    const tab = table(m);
    return tab
      ? { value: heatCapacity(tab, temp), url: tab.url, naturalProxy: tab.naturalProxy }
      : null;
  }
  function segments(from, to, knots, compute) {
    const sign = to < from ? -1 : 1,
      lo = Math.min(from, to),
      hi = Math.max(from, to);
    let h = 0,
      s = 0,
      x = lo;
    if (hi > lo)
      for (const y of [...knots.filter((v) => v > lo && v < hi), hi]) {
        const q = compute(x, y);
        h += q.h;
        s += q.s;
        x = y;
      }
    return { h: sign * h, s: sign * s };
  }
  // Integrate Cp and Cp/T piece by piece. Oxygen and NH have a branch
  // boundary inside the common interval. A polynomial offset is not heat.
  function referencePath(tab, from, to) {
    if (!tab || !inRange(from) || !inRange(to)) return null;
    const inc = segments(from, to, [700, 800], (lo, hi) => {
      const [a, b, c, d, e] = tab.coefficients((lo + hi) / 2);
      const x = lo / 1000,
        y = hi / 1000;
      const diff = (n) => y ** n - x ** n;
      return {
        h:
          1000 *
          (a * diff(1) + (b / 2) * diff(2) + (c / 3) * diff(3) + (d / 4) * diff(4) - e * diff(-1)),
        s:
          a * Math.log(y / x) +
          b * diff(1) +
          (c / 2) * diff(2) +
          (d / 3) * diff(3) -
          (e / 2) * diff(-2),
      };
    });
    return { ...inc, cp: heatCapacity(tab, to) };
  }
  function ideal(m, from, to) {
    const a = Law.state(m, from),
      b = Law.state(m, to);
    return {
      cp: b.cp,
      h: b.internal - a.internal + R * (to - from),
      s: b.entropy - a.entropy + R * Math.log(to / from),
    };
  }
  // The residual learner observes only each donor's own post-inversion
  // thermal error. It never observes a Cp, spectrum or error of the query.
  // Do not project a single donor or a different rotor class as a trend.
  function residual(fit, model, thermalWeight) {
    const h = fit.transfer;
    const rows = h.donors
      .filter((d) => !d.custom && (d.shape.atoms === 2) === (model.kinds.length === 2))
      .map((d) => {
        const i = fit.training.find((r) => r.formula === d.formula);
        if (!i || d.formula === model.formula) throw Error('性质推演出现目标物质或缺失训练记录');
        const weight =
          d.shape.atoms === 2 ? d.stretchWeight : 0.5 * (d.stretchWeight + d.angleWeight);
        return {
          formula: d.formula,
          weight,
          values: T.grid.map(
            (t) =>
              T.reference(d.formula, t) -
              Law.state(
                {
                  spectrum: i.after,
                  linear: d.shape.atoms === 2 || i.after.length === 3 * d.shape.atoms - 5,
                },
                t,
              ).cp,
          ),
        };
      })
      .filter((r) => r.weight > 0);
    const valid = rows.length >= 2 && fit.request.vary === 'joint' && thermalWeight < 1;
    const values = T.grid.map((_, i) => {
      const q = valid ? rows.reduce((s, d) => s + d.weight * d.values[i], 0) : 0;
      return (1 - thermalWeight) * Math.max(-R / 2, Math.min(R / 2, q));
    });
    return { sources: valid ? rows : [], values };
  }
  // Piecewise-linear Cp residual. Taper to zero one grid step beyond
  // each edge; all off-grid results are flagged as extrapolations.
  const knots = [400, ...T.grid, 1100];
  function residualPath(values, from, to) {
    const samples = [0, ...values, 0];
    const line = (t) => {
      if (t < 400 || t >= 1100) return { a: 0, b: 0 };
      const j = Math.floor((t - 400) / 100);
      const b = (samples[j + 1] - samples[j]) / 100;
      return { a: samples[j] - b * knots[j], b };
    };
    const { a, b } = line(to);
    return {
      cp: a + b * to,
      ...segments(from, to, knots, (x, y) => {
        const v = line((x + y) / 2);
        return {
          h: (y - x) * (v.a + (v.b * (x + y)) / 2),
          s: v.a * Math.log(y / x) + v.b * (y - x),
        };
      }),
    };
  }
  // Two parallel paths. Blend the thermodynamic functions with a single
  // temperature-independent weight, so dH/dT = Cp and dS/dT = Cp/T.
  function prepare(setup) {
    const fit = setup.calibration?.fit;
    if (!fit?.transfer) throw Error('请先选择结构迁移训练');
    const base = setup.calibration.base.arms[1].model;
    const material = setup.arms[1].model;
    const learned = setup.fit;
    const excluded = fit.request.omit;
    if (
      learned &&
      (learned.heldOut !== material.formula ||
        learned.trainedOn.some((f) => f === material.formula || excluded.includes(f)))
    )
      throw Error('热容训练集包含需要隔离的物质');
    const selection = learned ? T.guard(base, learned) : null;
    const weight = selection?.weight ?? 0;
    const thermal = learned ? { ...base, spectrum: T.correct(base, learned.beta) } : null;
    const correction = residual(fit, material, weight);
    function blend(from, to) {
      const x = ideal(material, from, to),
        y = thermal ? ideal(thermal, from, to) : x;
      const z = residualPath(correction.values, from, to);
      const combine = (k) => x[k] * (1 - weight) + y[k] * weight + z[k];
      return { cp: combine('cp'), h: combine('h'), s: combine('s') };
    }
    // A one-sided small-system guard. When all validation molecules
    // have at least as many modes, avoid exporting a correction driven by
    // larger systems unless two independent peers anchor this lower edge.
    // It recommends a path, preserving all predictions for a fair comparison.
    const modes = material.spectrum.length;
    const coverage = (selection?.donors || []).map((formula) => ({
      formula,
      modes: learned.training.find((x) => x.formula === formula).spectrum.length,
    }));
    const lowerEdge =
      !coverage.some((d) => d.modes < modes) &&
      coverage.filter((d) => d.modes === modes).length < 2;
    const meta = {
      method: 'isobaric-transfer-1',
      formula: material.formula,
      label: material.label,
      thermalWeight: weight,
      recommended: lowerEdge ? 'field' : 'learned',
      support: { modes, coverage },
      thermalSources: learned?.trainedOn.slice() ?? [],
      inner: selection?.donors.slice() ?? [],
      correction,
      outside:
        !Object.hasOwn(T.standards, material.formula) ||
        !!material.reaction ||
        !material.nuclides.every((v, i) => v === Nu.light(material.kinds[i])) ||
        fit.original.depth !== 1 ||
        fit.original.bend !== 1 ||
        base.settings.scale !== 1 ||
        base.settings.waterAngle !== 104.5 ||
        fit.request.data.length > 0,
    };
    return {
      material,
      meta,
      heldBack: setup.heldBack || [],
      paths: {
        raw: (a, b) => ideal(base, a, b),
        field: (a, b) => ideal(material, a, b),
        learned: blend,
      },
    };
  }
  const defaults = (options) => ({
    initial: options.T,
    pressure: options.pressure,
    mmol: 20,
    ...(options.T <= 2700 ? { heat: 150 } : { heat: -150 }),
  });
  function controls(input) {
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some(
        (k) => !['initial', 'pressure', 'mmol', 'heat', 'endT'].includes(k),
      ) ||
      Object.hasOwn(input, 'heat') === Object.hasOwn(input, 'endT')
    )
      throw Error('应在输入热量和指定终温中选择一项');
    const keep = {};
    function check(k, min, max, title) {
      const x = input[k];
      if (!Number.isFinite(x) || x < min || x > max)
        throw Error(title + ' 需在 ' + min + ' 至 ' + max + ' 之间');
      keep[k] = x;
    }
    check('initial', 100, 3000, '初温 K');
    check('pressure', 0.01, 10000, '压强 kPa');
    check('mmol', 1, 100, '气量 mmol');
    if (Object.hasOwn(input, 'heat')) check('heat', -5000, 5000, '热量 J');
    else check('endT', 100, 3000, '终温 K');
    return keep;
  }
  // Safeguarded Newton on molar enthalpy. Never clamp an infeasible
  // heat to a temperature boundary or extrapolate a reference polynomial.
  function solve(path, request, isTable = false) {
    const { initial, mmol, pressure, heat, endT } = request;
    let lo = isTable ? 500 : 100,
      hi = isTable ? 1000 : 3000;
    if (initial < lo || initial > hi) return null;
    const n = mmol / 1000;
    let temp = endT;
    if (heat !== undefined) {
      const target = heat / n;
      if (target < path(initial, lo).h - 1e-8 || target > path(initial, hi).h + 1e-8) return null;
      temp = initial;
      for (let i = 0; i < 48; i++) {
        const { h, cp } = path(initial, temp);
        if (!(cp > R)) throw Error('推算热容无效');
        const diff = h - target;
        if (Math.abs(diff) < 1e-8) break;
        if (diff < 0) lo = temp;
        else hi = temp;
        const next = temp - diff / cp;
        temp = next >= lo && next <= hi ? next : (lo + hi) / 2;
      }
    }
    if (temp < lo || temp > hi) return null;
    const { h, s, cp } = path(initial, temp);
    const initialL = (n * R * initial) / pressure,
      finalL = (n * R * temp) / pressure;
    const work = pressure * (finalL - initialL);
    const heatJ = n * h,
      deltaU = n * (h - R * (temp - initial));
    const closure = (heat ?? heatJ) - work - deltaU;
    if (!Number.isFinite(closure) || Math.abs(closure) > 1e-7) throw Error('能量复核未收敛');
    return {
      endT: temp,
      initialL,
      finalL,
      deltaL: finalL - initialL,
      cp,
      cv: cp - R,
      gamma: cp / (cp - R),
      deltaH: h,
      deltaS: s,
      heat: heatJ,
      work,
      deltaU,
      closure,
    };
  }
  const keys = ['raw', 'field', 'learned'];
  function predict(model, query, reveal = false) {
    const request = controls(query);
    const { material, meta, paths } = model;
    const end = {};
    for (const k of keys) {
      end[k] = solve(paths[k], request);
      if (!end[k]) throw Error('热量使终温超出 100–3000 K，请减小热量或增加气量');
    }
    const sensitivity = model.heldBack.map((m) => {
      const q = solve((a, b) => ideal(m, a, b), request);
      return {
        formula: m.formula,
        endT: q?.endT ?? null,
        heat: q?.heat ?? null,
        cp: q?.cp ?? null,
      };
    });
    const tab = reveal ? table(material) : null;
    const path = (a, b) => referencePath(tab, a, b);
    const actual = tab ? solve(path, request, true) : null;
    const rows = T.grid.map((t) => ({
      T: t,
      ...Object.fromEntries(keys.map((k) => [k, paths[k](500, t)])),
      reference: tab ? path(500, t) : null,
    }));
    const summary = tab
      ? Object.fromEntries(
          ['cp', 'h', 's'].map((metric) => {
            const points = metric === 'cp' ? rows : rows.slice(1);
            const score = Object.fromEntries(
              keys.map((k) => [
                k,
                points.reduce((s, r) => s + Math.abs(r[k][metric] - r.reference[metric]), 0) /
                  points.length,
              ]),
            );
            return [metric, { count: points.length, ...score }];
          }),
        )
      : null;
    const outside = !inRange(request.initial) || keys.some((k) => !inRange(end[k].endT));
    return {
      meta,
      request,
      end: { ...end, reference: actual },
      sensitivity,
      outside,
      url: tab?.url ?? null,
      naturalProxy: tab?.naturalProxy ?? null,
      rows,
      summary,
    };
  }
  function csv(report, digits = 10) {
    const metrics = ['cp', 'h', 's'];
    const all = [...keys, 'reference'];
    const fields = [
      'T_K',
      ...all.flatMap((k) =>
        ['Cp_J_molK', 'deltaH_from500_J_mol', 'deltaS_from500_J_molK'].map(
          (label) => k + '_' + label,
        ),
      ),
    ];
    const data = report.rows.map((r) => [
      r.T,
      ...all.flatMap((k) => metrics.map((m) => r[k]?.[m] ?? null)),
    ]);
    return (
      [
        fields.join(','),
        ...data.map((r) => r.map((x) => (x == null ? '' : +x.toFixed(digits))).join(',')),
      ].join('\n') + '\n'
    );
  }
  function processCSV(report, digits = 10) {
    const { request: r, end } = report;
    const head = [
      'path',
      'initial_K',
      'pressure_kPa',
      'mmol',
      'input_heat_J',
      'input_endT_K',
      'endT_K',
      'initial_L',
      'final_L',
      'delta_L',
      'Cp_J_molK',
      'Cv_J_molK',
      'gamma',
      'deltaH_J_mol',
      'deltaS_J_molK',
      'heat_J',
      'work_by_gas_J',
      'deltaU_J',
      'closure_J',
    ];
    const lines = Object.entries(end)
      .filter(([, x]) => x)
      .map(([k, x]) =>
        [
          k,
          ...[
            r.initial,
            r.pressure,
            r.mmol,
            r.heat,
            r.endT,
            x.endT,
            x.initialL,
            x.finalL,
            x.deltaL,
            x.cp,
            x.cv,
            x.gamma,
            x.deltaH,
            x.deltaS,
            x.heat,
            x.work,
            x.deltaU,
            x.closure,
          ].map((z) => (z == null ? '' : +z.toFixed(digits))),
        ].join(','),
      );
    return [head.join(','), ...lines].join('\n') + '\n';
  }
  return {
    defaults,
    controls,
    table,
    reference,
    referencePath,
    ideal,
    residualPath,
    prepare,
    predict,
    solve,
    csv,
    processCSV,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveCalorimetry;
