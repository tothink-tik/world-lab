'use strict';
// Observation, reusable specimens and interventions. Integration never reads references.
const LiveChemistryLab = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const P = node ? require('./physics.js') : WorldPhysics;
  const Q = D.chemistry,
    A = D.scale;
  const Nu = Q.Nu;
  const { V, xyz, diff, norm, times, inner, cross, offset } = P;
  const zero = () => V(0, 0, 0);
  const labels = {
    water: '水 · 从质子和电子开始',
    methane: '甲烷',
    ammonia: '氨',
    carbon: '二氧化碳',
    oxygen: '氧气',
    nitrogen: '氮气',
  };
  const starts = {
    ...labels,
    dihydrogen: '氢气 · 从质子与电子开始',
    exchange: '三体碰撞 · O–H 与 N',
    formaldehyde: '甲醛 · 混合键',
    amino: '氨基自由基 NH₂ · 留出',
    formyl: '甲酰自由基 HCO · 留出',
    monoxide: '一氧化碳 CO · 留出',
    methylidyne: '次甲基自由基 CH · 留出',
    methylene: '亚甲基 CH₂ · 新样本',
    methyl: '甲基自由基 CH₃ · 新样本',
    nitric: '一氧化氮 NO · 库外自由基',
    nitro: '二氧化氮 NO₂ · 库外自由基',
  };
  const references = {
    H2O: ['水', 7732185, 'ho', 2, 0.958, 104.4776],
    CH4: ['甲烷', 74828, 'ch', 4, 1.087, 109.471],
    NH3: ['氨', 7664417, 'hn', 3, 1.012, 106.67],
    CO2: ['二氧化碳', 124389, 'co', 2, 1.162, 180],
    O2: ['氧气', 7782447, 'oo', 1, 1.208, null],
    N2: ['氮气', 7727379, 'nn', 1, 1.098, null],
  };
  const sub = (s) => s.replace(/[0-9]/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[d]);
  function composition(atoms) {
    const counts = {};
    let molar = 0;
    for (const a of atoms) {
      const { symbol } = Q.elements[a.k];
      counts[symbol] = (counts[symbol] || 0) + 1;
      molar += Nu.weight(a);
    }
    const order = counts.C ? ['C', 'H', 'N', 'O'] : counts.N ? ['N', 'H', 'O'] : ['H', 'O'];
    const formula = order
      .filter((k) => counts[k])
      .map((k) => k + (counts[k] > 1 ? counts[k] : ''))
      .join('');
    const tagged = atoms.some((a) => a.nuclide);
    return {
      counts,
      formula,
      label: tagged ? Nu.label(atoms) : sub(formula),
      molar: +molar.toFixed(6),
      ...(tagged ? { nuclides: Nu.signature(atoms) } : {}),
    };
  }
  function gasMatch(g) {
    return !g.nuclides && parentGasMatch(g);
  }
  function parentGasMatch(g) {
    const row = references[g.formula];
    return (
      (!!row && g.bonds.length === row[3] && g.bonds.every((p) => p.type === row[2])) ||
      {
        H2: 'hh',
        HO: 'ho',
        NH: 'hn',
        CH2O: 'ch,ch,co',
        NH2: 'hn,hn',
        CHO: 'ch,co',
        CO: 'co',
        CH: 'ch',
        CH2: 'ch,ch',
        CH3: 'ch,ch,ch',
        NO: 'no',
        NO2: 'no,no',
      }[g.formula] ===
        g.bonds
          .map((p) => p.type)
          .sort()
          .join(',')
    );
  }
  function reference(g) {
    if (g.nuclides) return null;
    const row = references[g.formula];
    if (!row || g.bonds.length !== row[3] || !g.bonds.every((p) => p.type === row[2])) return null;
    const [name, cas, , count, r, theta] = row;
    const lengthError = g.bonds.map((p) => p.r - r);
    const angleError = g.angles.map((t) => t.theta - theta);
    return {
      name,
      cas,
      url: 'https://cccbdb.nist.gov/exp2x.asp?casno=' + cas,
      r,
      theta,
      count,
      lengthError,
      angleError,
      calibrated: true,
    };
  }
  // Isolated rigid-rotor diagnostic. The simulation and the learner never
  // read these spectral constants. The geometry was calibrated separately.
  const spectroscopic = {
    H2O: [27.877, 14.512, 9.285],
    CH4: [5.2412, 5.2412, 5.2412],
    NH3: [9.4443, 9.4443, 6.196],
    CO2: [null, 0.39021, null],
    O2: [null, 1.43768, null],
    N2: [null, 1.99824, null],
  };
  const isotope = Object.fromEntries(Object.keys(Nu.table).map((k) => [k, Nu.rotorWeight({ k })]));
  const rotorConversion =
    6.62607015e-34 / (8 * Math.PI ** 2 * 29979245800 * 1.66053906892e-27 * 1e-20);
  // Orthogonal Jacobi rotations preserve the trace even near a linear geometry.
  function eigenvalues(matrix) {
    const m = matrix.map((r) => r.slice());
    for (let n = 0; n < 32; n++) {
      let i = 0,
        j = 1;
      for (const [a, b] of [
        [0, 2],
        [1, 2],
      ])
        if (Math.abs(m[a][b]) > Math.abs(m[i][j])) {
          i = a;
          j = b;
        }
      if (Math.abs(m[i][j]) < 1e-14) break;
      const a = m[i][i],
        b = m[j][j],
        off = m[i][j];
      const angle = 0.5 * Math.atan2(2 * off, b - a),
        s = Math.sin(angle),
        c = Math.cos(angle);
      m[i][i] = c * c * a + s * s * b - 2 * s * c * off;
      m[j][j] = s * s * a + c * c * b + 2 * s * c * off;
      m[i][j] = m[j][i] = 0;
      const k = 3 - i - j,
        x = m[i][k],
        y = m[j][k];
      m[i][k] = m[k][i] = c * x - s * y;
      m[j][k] = m[k][j] = s * x + c * y;
    }
    return m.map((r, i) => Math.max(0, r[i])).sort((a, b) => a - b);
  }
  function rotor(atoms, formula = null) {
    if (atoms.length < 2) return null;
    const sum = atoms.reduce((n, o) => n + Nu.rotorWeight(o), 0);
    const origin = atoms[0],
      center = atoms.reduce((v, o) => offset(v, diff(o, origin), Nu.rotorWeight(o) / sum), zero());
    const tensor = Array.from({ length: 3 }, () => [0, 0, 0]);
    for (const o of atoms) {
      const r = diff(diff(o, origin), center),
        coords = [r.x, r.y, r.z];
      for (let i = 0; i < 3; i++)
        for (let j = 0; j < 3; j++) {
          tensor[i][j] += Nu.rotorWeight(o) * ((i === j ? inner(r, r) : 0) - coords[i] * coords[j]);
        }
    }
    const moments = eigenvalues(tensor);
    const values = moments.map((v) => (v > 1e-9 ? rotorConversion / v : null));
    const ref = atoms.some((a) => a.nuclide) ? null : spectroscopic[formula];
    const axes = values.map((value, i) => {
      const reference = ref?.[i] ?? null;
      const errorPct =
        value != null && reference != null ? (100 * (value - reference)) / reference : null;
      return { axis: 'ABC'[i], moment: moments[i], value, reference, errorPct };
    });
    return { axes, unit: 'cm⁻¹' };
  }
  const mean = (values) =>
    values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
  function analyze(w, out = D.inspectChem(w)) {
    const neighbours = new Map(out.atoms.map((a) => [a, []]));
    for (const p of out.links)
      if (p.edge) {
        neighbours.get(p.a).push(p.b);
        neighbours.get(p.b).push(p.a);
      }
    const seen = new Set(),
      groups = [];
    for (const atom of out.atoms) {
      if (seen.has(atom)) continue;
      const nodes = new Set([atom]);
      for (const a of nodes) {
        seen.add(a);
        for (const b of neighbours.get(a)) nodes.add(b);
      }
      const atoms = [...nodes].sort((a, b) => a.id - b.id);
      const ids = atoms.map((x) => x.id);
      const bonds = out.links
        .filter((p) => p.edge && nodes.has(p.a))
        .map((p) => ({
          id: p.id,
          a: p.a.id,
          b: p.b.id,
          type: p.type,
          order: p.order,
          since: p.edge.since,
          label: Q.linkName(p.a, p.b, p.order),
          r: p.r,
          dr: p.dr,
          energy: p.E,
          potential: p.V,
          r0: p.r0,
          cutoff: p.cutoff,
        }))
        .sort((a, b) => a.a - b.a || a.b - b.b);
      const angles = out.angles
        .filter((t) => nodes.has(t.center))
        .map((t) => ({
          a: t.a.id,
          b: t.b.id,
          center: t.center.id,
          theta: t.theta,
          target: t.target,
          potential: t.V,
        }));
      const mass = atoms.reduce((v, o) => v + D.mass(o), 0);
      const weighted = (fn) => atoms.reduce((v, o) => offset(v, fn(o), D.mass(o) / mass), zero());
      const center = weighted(xyz),
        velocity = weighted(D.vel);
      const internal = atoms.reduce(
        (k, o) => k + 0.5 * D.mass(o) * norm(diff(D.vel(o), velocity)) ** 2,
        0,
      );
      const potential = bonds.concat(angles).reduce((v, p) => v + p.potential, 0);
      const g = {
        ...composition(atoms),
        ids,
        bonds,
        angles,
        center,
        velocity,
        internal,
        potential,
        meanLength: mean(bonds.map((b) => b.r)),
        meanAngle: mean(angles.map((t) => t.theta)),
        valence: atoms.map((o) => ({
          id: o.id,
          k: o.k,
          total: Q.elements[o.k].capacity,
          used: bonds.reduce((n, b) => n + (b.a === o.id || b.b === o.id ? b.order : 0), 0),
        })),
      };
      g.reference = reference(g);
      g.rotor = rotor(atoms, g.reference ? g.formula : null);
      groups.push(g);
    }
    return groups;
  }
  const focus = (groups, id) =>
    groups.find((g) => g.ids.includes(id)) || groups.find((g) => g.bonds.length) || groups[0];
  function frame(w) {
    const out = D.inspectChem(w);
    return {
      settings: { ...Q.params(w) },
      groups: analyze(w, out),
      loads: w.bodies.filter((o) => o.batch).map((o) => loadReading(w, o)),
      contacts: out.links
        .filter((l) => !l.edge)
        .map((l) => ({
          a: l.a.id,
          b: l.b.id,
          r: l.r,
          energy: l.E,
          since: w.chem?.pending.find((e) => e.a === l.a.id && e.b === l.b.id)?.since ?? null,
        })),
      ...(w.chem?.gauge
        ? { fixture: { ...Q.Fiber.read(w), prediction: Q.Fiber.predict(w.chem.gauge) } }
        : {}),
      forces: out.atoms.map((o) => ({ id: o.id, ...out.forces.get(o) })),
    };
  }
  function summary(w) {
    const rows = [];
    for (const g of analyze(w).filter((g) => g.bonds.length)) {
      const ref = g.reference;
      rows.push(
        g.label +
          ' · ' +
          (ref
            ? ref.name + '结构匹配'
            : g.nuclides
              ? parentGasMatch(g)
                ? '同位素标记，母体连接匹配，几何待核对'
                : '同位素标记，结构待核对'
              : gasMatch(g)
                ? '有气相热容参考，未校验几何'
                : '未收录的结构') +
          '，原子 ' +
          g.ids.join('、') +
          '，' +
          g.molar +
          ' g/mol。' +
          g.bonds.map((b) => b.label + ' ' + b.r.toFixed(4) + ' Å').join('，') +
          '。' +
          (g.meanAngle == null ? '' : '平均键角 ' + g.meanAngle.toFixed(3) + '°。') +
          (ref
            ? 'NIST 参考 ' +
              ref.r +
              ' Å' +
              (ref.theta == null ? '' : '、' + ref.theta + '°') +
              '。模型已参照这些几何量设定。'
            : ''),
      );
      const spectral = g.rotor.axes.filter(
        (x) => x.value != null && (ref ? x.reference != null : x.axis === 'B'),
      );
      if (spectral.length)
        rows.push(
          g.label +
            ' 瞬时刚性转子估计（cm⁻¹） ' +
            spectral
              .map(
                (x) =>
                  x.axis +
                  ' ' +
                  x.value.toFixed(5) +
                  (x.reference == null
                    ? ''
                    : '（参考 ' + x.reference + '，偏差 ' + x.errorPct.toFixed(2) + '%）'),
              )
              .join('、') +
            '。由主惯量计算，忽略振动平均。' +
            (ref ? ' [NIST CCCBDB](' + ref.url + ')' : ''),
        );
    }
    if (Q.active(w) && !rows.length) rows.push('当前没有已确认的多元素或重原子键。');
    if (w.chem?.gauge) {
      const g = w.chem.gauge,
        p = Q.Fiber.predict(g),
        r = Q.Fiber.read(w);
      rows.push(
        '理想定向链 · ' +
          g.formula +
          '，夹持原子 ' +
          g.a +
          ' / ' +
          g.b +
          '。应变 ' +
          g.strain +
          '%，等效模量 ' +
          p.modulus.toFixed(5) +
          ' GPa，线性应力 ' +
          p.stress.toFixed(3) +
          ' MPa，瞬时应力 ' +
          r.stress.toFixed(3) +
          ' MPa。连接刚度 ' +
          g.joint +
          ' N/m，单链截面 ' +
          g.site +
          ' Å²，排布占比 ' +
          g.fill +
          '。',
      );
    }
    if (w.chem?.reaction) {
      const out = D.inspectChem(w),
        last = w.events.findLast((e) => e.type === 'swap');
      if (last)
        rows.push(
          '第 ' + last.frame + ' 步，' + last.text + '，间隔 ' + last.interval.toFixed(2) + ' fs。',
        );
      rows.push(
        '当前化学势能 ' +
          out.energy.total.toFixed(6) +
          ' eV。' +
          (out.correction.limited
            ? '已超过 12 个原子，电子力修正暂停。'
            : '局域电子修正 ' +
              out.correction.total.toFixed(6) +
              ' eV，含竞争三体项 ' +
              out.correction.three.toFixed(6) +
              ' eV。'),
      );
    }
    for (const o of w.bodies)
      if (o.batch) {
        const b = o.batch,
          measurement = loadReading(w, o);
        rows.push(
          '载荷 ' +
            o.id +
            ' 取自 ' +
            sub(b.formula) +
            '，' +
            b.moles +
            ' mol 对应 ' +
            (b.kg * 1000).toFixed(3) +
            ' g。当前质量 ' +
            (1000 * o.massKg).toFixed(3) +
            ' g' +
            (o.massKg !== b.kg ? '（已改动）' : '') +
            '，当前推力单独贡献 ' +
            measurement.forceOnlyAx.toFixed(5) +
            ' m/s²' +
            (measurement.actualAx == null
              ? '。'
              : '，上一步速度变化得到的平均加速度为 ' +
                measurement.actualAx.toFixed(5) +
                ' m/s²。'),
        );
      }
    return rows;
  }
  // Positions and velocities only. Even the water initial state has no H atoms or bonds.
  const timedPause = (w) =>
    w.triggers.find((t) => t.when === 'clock' && t.action === 'pause')?.at ?? 0;
  const validPause = (n) => Number.isSafeInteger(n) && n >= 0 && n <= 10000;
  function scene(name = 'water', pauseAt = 0, variation = {}) {
    if (!validPause(pauseAt)) throw new RangeError('暂停步数可留空或填写 1 至 10000 的整数');
    if (typeof name !== 'string' || !Object.hasOwn(starts, name))
      throw new RangeError('未知分子初态');
    const w = D.blank();
    Q.configure(w);
    if (pauseAt)
      w.triggers.push({
        when: 'clock',
        at: pauseAt,
        action: 'pause',
        target: 0,
        source: 0,
        repeat: false,
        value: 0,
        done: false,
      });
    const seed = (k, x, y, z, vx = 0, vy = 0, vz = 0) =>
      D.add(w, k, { x, y, z: z + 1.65, vx, vy, vz });
    if (name === 'exchange') {
      const { speed = 0.09, offset = 0.05 } = variation;
      if (
        !Number.isFinite(speed) ||
        speed < 0 ||
        speed > 0.4 ||
        !Number.isFinite(offset) ||
        Math.abs(offset) > 3
      )
        throw RangeError('速度范围为 0 至 0.4 Å/fs，偏移范围为 ±3 Å');
      // Leave the laboratory frame unchanged. Only N3's Vx depends on speed.
      seed('o', -1.56, 0, -0.15);
      seed('h', -0.6, 0, -0.15);
      seed('n', 2.1, offset / 3, offset - 0.15, -speed);
      Q.react(w, variation.reaction);
      return w;
    }
    if (name === 'water' || name === 'dihydrogen') {
      const hh = name === 'dihydrogen';
      if (hh) Q.react(w, variation.reaction);
      else seed('o', 0, 0, -0.28);
      w.rules.cooling = 0.02;
      for (const side of [-1, 1]) {
        const center = hh ? V(side * 1.12, side * 0.06, 0) : V(side * 1.45, side * 0.21, 0.62);
        const normal = A.mechanics.orientation(56 + side * 18, side * 36, side * 60);
        const r = times(normal.axis, 0.529),
          v = times(cross(normal.normal, normal.axis), A.circularSpeed(0.529, 1));
        const bulk = hh
          ? V(-side * 0.04, -side * 0.002, 0)
          : V(-side * 0.024, side * 0.014, -0.012);
        for (const [k, f] of [
          ['p', -A.masses.e / D.mass({ k: 'h' })],
          ['e', A.masses.p / D.mass({ k: 'h' })],
        ]) {
          const a = offset(center, r, f),
            b = offset(bulk, v, f);
          seed(k, a.x, a.y, a.z, b.x, b.y, b.z);
        }
      }
    } else if (name === 'nitric' || name === 'nitro') {
      Q.configure(w, { nitrogenOxygen: true });
      seed('n', 0, 0, 0);
      if (name === 'nitric') seed('o', 1.28, 0, 0, -0.012);
      else for (const side of [-1, 1]) seed('o', 0.68, side * 1.02, 0, -0.006, -side * 0.01);
    } else if (name === 'amino') {
      seed('n', 0, 0, 0);
      for (const side of [-1, 1]) seed('h', 0.64, side * 0.86, 0, -0.006, -side * 0.012);
    } else if (name === 'formyl') {
      seed('c', 0, 0, 0);
      seed('o', 1.24, 0, 0, -0.012);
      seed('h', -0.57, 1.03, 0, 0.006, -0.012);
    } else if (name === 'monoxide') {
      // Keep the existing generic C–O potential. Its order is an approximation for CO.
      seed('c', -0.73, 0, 0, 0.009);
      seed('o', 0.73, 0, 0, -0.009);
    } else if (name === 'methylidyne') {
      seed('c', -0.72, 0, 0, 0.001);
      seed('h', 0.72, 0, 0, -0.016);
    } else if (name === 'methylene' || name === 'methyl') {
      // Freeze model choices before attaching external evaluation data.
      // A small out-of-plane tilt avoids an unstable exact planar saddle
      // in the generic four-coordinate carbon potential.
      seed('c', 0, 0, 0);
      const count = name === 'methyl' ? 3 : 2;
      for (let j = 0; j < count; j++) {
        const phi = (j * 2 * Math.PI) / count;
        const x = 1.05 * Math.cos(phi),
          y = 1.05 * Math.sin(phi),
          z = count === 2 ? 0.65 : 0.3;
        seed('h', x, y, z, -0.013 * x, -0.013 * y, -0.013 * z);
      }
    } else if (name === 'formaldehyde') {
      seed('c', 0, 0, 0);
      seed('o', 1.4, 0, 0, -0.016);
      for (const side of [-1, 1])
        seed('h', -0.62, side * 1.06, 0.08, 0.01, -side * 0.012, -side * 0.003);
    } else if (name === 'methane') {
      seed('c', 0, 0, 0);
      for (const x of [-1, 1])
        for (const y of [-1, 1])
          seed(
            'h',
            1.04 * x,
            0.99 * y,
            0.9 * x * y,
            -0.015 * x - 0.011 * y,
            -0.015 * y + 0.011 * x,
            -0.015 * x * y,
          );
    } else if (name === 'ammonia') {
      seed('n', 0, 0, 0.28);
      for (let i = 0; i < 3; i++) {
        const x = Math.cos((i * 2 * Math.PI) / 3),
          y = Math.sin((i * 2 * Math.PI) / 3);
        seed('h', 1.48 * x, 1.48 * y, -0.41, -0.018 * x - 0.012 * y, -0.018 * y + 0.012 * x, 0.006);
      }
    } else if (name === 'carbon') {
      seed('c', 0, 0, 0);
      for (const side of [-1, 1]) seed('o', side * 1.84, 0.13, 0.09, -side * 0.012, side * 0.002);
    } else {
      for (const side of [-1, 1])
        seed(
          name === 'oxygen' ? 'o' : 'n',
          side * 0.99,
          side * 0.08,
          side * 0.05,
          -side * 0.012,
          side * 0.003,
        );
    }
    // Remove bulk drift without suppressing rotation or internal motion.
    const total = w.bodies.reduce((n, o) => n + D.mass(o), 0);
    const cm = w.bodies.reduce((v, o) => offset(v, D.vel(o), D.mass(o) / total), zero());
    for (const o of w.bodies) D.putV(o, diff(D.vel(o), cm));
    return w;
  }
  function pulse(w, id, work) {
    const p = D.inspectChem(w).links.find((l) => l.edge && l.id === id);
    if (!p || p.a.held || p.b.held || p.a.pin || p.b.pin || p.r < 1e-8)
      throw new RangeError('请选一条两端可自由运动的键');
    if (!Number.isFinite(work) || work <= 0 || work > 50)
      throw new RangeError('输入能量应大于 0 且不超过 50 eV');
    // Solve ΔK=J·dr/dt+J²/(2μ). Opposing impulses conserve P and angular momentum.
    const j = p.reduced * (Math.sqrt(p.dr ** 2 + (2 * work) / p.reduced) - p.dr);
    D.putV(p.a, offset(D.vel(p.a), p.u, -j / D.mass(p.a)));
    D.putV(p.b, offset(D.vel(p.b), p.u, j / D.mass(p.b)));
    D.metric(
      w,
      'stretch',
      '拉伸 ' + Q.linkName(p.a, p.b, p.order) + ' · 输入 ' + work + ' eV',
      p.a,
      {
        a: p.a.id,
        b: p.b.id,
        work,
        impulse: j,
      },
    );
    return j;
  }
  // Immutable, portable captures. Centre-relative positions, absolute velocities,
  // orbital phase and source IDs survive copies. No executable rules are imported.
  const format = 'world-lab/specimen-1';
  function specimen(w, id) {
    const group = analyze(w).find((g) => g.ids.includes(id));
    if (!group?.bonds.length) throw new RangeError('请先选中已经成键的原子');
    const atoms = group.ids.map((id) => {
      const o = D.byId(w, id);
      return {
        k: o.k,
        ...Nu.fields(o),
        id,
        ...diff(o, group.center),
        vx: o.vx,
        vy: o.vy,
        vz: o.vz,
        ...(o.k === 'h' ? { sites: structuredClone(A.sites(o)) } : {}),
        ...(o.owner ? { owner: o.owner } : {}),
      };
    });
    const edges = w.chem.edges.filter((e) => group.ids.includes(e.a)).map((e) => ({ ...e }));
    return {
      format,
      frame: w.frame,
      atoms,
      edges,
      settings: { ...Q.settingsFor(w, group.ids, true) },
      ...(w.chem?.reaction ? { reaction: { ...w.chem.reaction } } : {}),
    };
  }
  function read(sample) {
    const fail = () => {
      throw new RangeError('分子样本格式、轨道、连接或价态无效');
    };
    if (
      sample?.format !== format ||
      !Number.isSafeInteger(sample.frame) ||
      sample.frame < 0 ||
      sample.frame > 1000000 ||
      !Array.isArray(sample.atoms) ||
      sample.atoms.length < 2 ||
      sample.atoms.length > 48 ||
      !Array.isArray(sample.edges) ||
      !Q.validSettings(sample.settings) ||
      (sample.reaction !== undefined && !Q.validReaction(sample.reaction))
    )
      fail();
    const ids = new Set(),
      uids = new Set();
    const atoms = sample.atoms.map((o) => {
      if (
        !Q.isAtom(o) ||
        !Number.isSafeInteger(o.id) ||
        o.id < 1 ||
        ids.has(o.id) ||
        !A.valid(o) ||
        !['x', 'y', 'z', 'vx', 'vy', 'vz'].every(
          (k) => Number.isFinite(o[k]) && Math.abs(o[k]) <= 1e5,
        )
      )
        fail();
      ids.add(o.id);
      if (o.k === 'h') {
        if (!o.sites) fail();
        for (const { p, e } of o.sites) {
          if (uids.has(p) || uids.has(e)) fail();
          uids.add(p);
          uids.add(e);
        }
      }
      const a = { k: o.k, ...Nu.fields(o), id: o.id, ...xyz(o), vx: o.vx, vy: o.vy, vz: o.vz };
      if (o.owner) a.owner = o.owner;
      if (o.sites)
        a.sites = o.sites.map((s) => ({
          p: s.p,
          e: s.e,
          r: xyz(s.r),
          v: xyz(s.v),
          strength: s.strength,
          ...(s.pOwner ? { pOwner: s.pOwner } : {}),
          ...(s.eOwner ? { eOwner: s.eOwner } : {}),
        }));
      return a;
    });
    const w = {
      ...D.blank(),
      frame: sample.frame,
      bodies: atoms,
      chem: {
        settings: { ...sample.settings },
        edges: sample.edges,
        pending: [],
        ...(sample.reaction ? { reaction: { ...sample.reaction } } : {}),
      },
    };
    if (!Q.valid(w)) fail();
    const groups = analyze(w);
    if (groups.length !== 1 || groups[0].bonds.length !== sample.edges.length) fail();
    return { group: groups[0], sample: specimen(w, atoms[0].id) };
  }
  function unfold(w, id) {
    const host = D.byId(w, id);
    if (host?.k !== 'm' || host.pin || host.held) throw Error('请先选中未固定的 H₂');
    const copy = structuredClone(w);
    const first = D.take(copy, id, { k: 'h', index: 0 }, 'structure');
    delete first.held;
    Q.react(copy);
    D.metric(copy, 'reaction', '已展开 H₂，按原位置与速度重新判定配位', first, { source: id });
    Object.assign(w, copy);
    return first.id;
  }
  function place(w, raw, origin = null) {
    const { sample } = read(raw);
    if (w.bodies.length + sample.atoms.length > 48)
      throw new RangeError('当前页剩余空间不足，最多容纳 48 件对象');
    const spot =
      origin ||
      V(
        w.bodies.filter(Q.isAtom).reduce((x, a) => Math.max(x, a.x), -1.8) +
          1.8 -
          Math.min(...sample.atoms.map((a) => a.x)),
        0,
        1.65,
      );
    if (
      !['x', 'y', 'z'].every(
        (k) => Number.isFinite(spot[k]) && Math.abs(spot[k]) <= D.positionLimit - 100,
      )
    )
      throw new RangeError('请检查放置坐标');
    const copy = { ...w, bodies: w.bodies.slice() };
    const map = new Map();
    for (const a of sample.atoms) {
      const o = D.add(copy, a.k, { ...a, ...offset(a, spot) });
      map.set(a.id, o.id);
    }
    if (
      copy.chem &&
      !copy.chem.reaction &&
      sample.edges.some((e) =>
        sample.atoms
          .filter((a) => [e.a, e.b].includes(a.id))
          .every((a) => a.k === 'h' && !a.nuclide),
      )
    )
      throw Error('放入逐原子 H₂ 前，请在「多体换键」中应用多体规则');
    if (!copy.chem && sample.reaction) Q.react(copy, sample.reaction);
    else Q.configure(copy);
    if (sample.settings.nitrogenOxygen && !copy.chem.settings.nitrogenOxygen)
      Q.configure(copy, { nitrogenOxygen: true });
    if (sample.settings.domains && !w.bodies.some(Q.isAtom)) Q.configure(copy, { domains: true });
    if (!w.bodies.some(Q.isAtom) && sample.settings.site && !copy.chem.settings.site) {
      const { site, stateAngle, stateK, umbrella } = sample.settings;
      const joint = Object.fromEntries(
        Q.jointTerms
          .filter((k) => Object.hasOwn(sample.settings, k))
          .map((k) => [k, sample.settings[k]]),
      );
      Q.configure(copy, { site, stateAngle, stateK, umbrella, ...joint });
    }
    const added = sample.edges.map((e) => ({
      a: Math.min(map.get(e.a), map.get(e.b)),
      b: Math.max(map.get(e.a), map.get(e.b)),
      since: w.frame,
    }));
    copy.chem.edges = copy.chem.edges.concat(added);
    if (D.inspectChem(copy).links.filter((p) => added.includes(p.edge)).length !== added.length)
      throw new RangeError('当前隔离平面或势阱设置会立即拆开样本，请换位置或调整世界规则');
    w.next = copy.next;
    w.bodies = copy.bodies;
    w.chem = copy.chem;
    const first = D.byId(w, map.get(sample.atoms[0].id));
    D.metric(w, 'place', '放入独立分子 · ' + composition(sample.atoms).label, first, {
      sourceFrame: sample.frame,
      sourceSettings: sample.settings,
      ...(sample.reaction ? { sourceReaction: sample.reaction } : {}),
      ids: Object.fromEntries(map),
    });
    return first.id;
  }
  function dose(group, moles) {
    if (!group?.bonds.length) throw new RangeError('请先选中已成键的组分');
    if (!Number.isFinite(moles) || moles <= 0 || moles > 10000)
      throw new RangeError('取样量应大于 0 且不超过 10000 mol');
    const kg = (group.molar * moles) / 1000;
    return { formula: group.formula, molar: group.molar, moles, kg };
  }
  function loadReading(w, o) {
    const measured = o.stepReading?.frame === w.frame ? o.stepReading.actualAcceleration?.x : null;
    return {
      id: o.id,
      moles: o.batch.moles,
      kg: o.massKg,
      x: o.x,
      y: o.y,
      z: o.z,
      vx: o.vx,
      fx: o.fx,
      forceOnlyAx: o.fx / o.massKg,
      actualAx: measured ?? null,
    };
  }
  // Reserve parallel lanes before mutating the world. Repeated samples and
  // a paired mass control should never start by colliding with each other.
  function loadSlots(w, n) {
    const G = D.macro.geometry;
    const obstacles = w.bodies
      .filter((o) => D.macro.isBody(o) || (['board', 'plane'].includes(o.k) && o.solid !== 'pass'))
      .map((o) => G.shape(o));
    for (const z of [0.56, 1.36, 2.16, 2.96]) {
      for (const x of [-1.8, -1, -0.2, 0.6, 1.4, 2.2]) {
        const spots = [];
        for (const y of [-0.4, 0.4, -1.2, 1.2, -2, 2, -2.8, 2.8]) {
          const ball = { ...V(x, y, z), radius: 0.25, k: 'ball', rx: 0, ry: 0, a: 0 };
          const geometry = G.shape(ball);
          if (obstacles.some((o) => G.contacts(geometry, o).length)) continue;
          spots.push(V(x, y, z));
          if (spots.length === n) return spots;
        }
      }
    }
    throw new RangeError('附近没有足够的载荷空间，请先移开障碍物');
  }
  const load = (w, id, moles, force = 1) => loads(w, id, moles, force)[0];
  function loads(w, id, moles, force = 1, pair = false) {
    const g = analyze(w).find((g) => g.ids.includes(id));
    const amounts = (pair ? [moles, 2 * moles] : [moles]).map((n) => dose(g, n));
    if (amounts.some((d) => d.kg < 0.001 || d.kg > 1e6))
      throw new RangeError('每个载荷的质量须为 1 g 至 1000 t');
    if (!Number.isFinite(force) || Math.abs(force) > 1000)
      throw new RangeError('水平推力范围为 −1000 到 1000 N');
    if (w.bodies.length + amounts.length > 48) throw new RangeError('本页可用的对象数量不足');
    const positions = loadSlots(w, amounts.length);
    const fresh = !w.macro;
    if (!D.macro.enable(w)) throw new RangeError('本页存在旧版微观球，请在空白页放入分子后取样');
    if (fresh) w.macro.gravity = 0;
    return amounts.map((data, i) => {
      const batch = {
        ...data,
        sourceFrame: w.frame,
        ids: g.ids.slice(),
        kinds: g.valence.map((o) => o.k),
        ...(g.nuclides ? { nuclides: g.nuclides.slice() } : {}),
      };
      const ball = D.add(w, 'ball', {
        massKg: data.kg,
        radius: 0.25,
        ...positions[i],
        fx: force,
        batch,
      });
      D.metric(w, 'dose', g.label + ' · ' + data.moles + ' mol → 等质量载荷 ' + ball.id, ball, {
        batch,
        force,
      });
      return ball;
    });
  }
  function validBatch(o, frame) {
    const b = o.batch;
    if (b === undefined) return true;
    if (
      o.k !== 'ball' ||
      !D.macro.isBody(o) ||
      !Array.isArray(b?.ids) ||
      b.ids.length < 2 ||
      b.ids.length > 48 ||
      new Set(b.ids).size !== b.ids.length ||
      !b.ids.every((n) => Number.isSafeInteger(n) && n > 0) ||
      !Number.isSafeInteger(b.sourceFrame) ||
      b.sourceFrame < 0 ||
      b.sourceFrame > frame ||
      !Array.isArray(b.kinds) ||
      b.kinds.length !== b.ids.length ||
      !b.kinds.every((k) => typeof k === 'string' && Object.hasOwn(Q.elements, k)) ||
      !Number.isFinite(b.moles) ||
      b.moles <= 0 ||
      b.moles > 10000
    )
      return false;
    if (b.nuclides !== undefined && !Nu.validSignature(b.kinds, b.nuclides)) return false;
    const c = composition(b.kinds.map((k, i) => Nu.fromSignature(k, b.nuclides?.[i] ?? 0)));
    return (
      b.formula === c.formula &&
      b.molar === c.molar &&
      b.kg === (b.moles * c.molar) / 1000 &&
      b.kg >= 0.001 &&
      b.kg <= 1e6
    );
  }
  return {
    rotor,
    isotope,
    rotorConversion,
    spectroscopic,
    format,
    specimen,
    unfold,
    read,
    place,
    dose,
    loadReading,
    loads,
    load,
    validBatch,
    labels,
    starts,
    references,
    gasMatch,
    parentGasMatch,
    sub,
    composition,
    reference,
    analyze,
    focus,
    frame,
    summary,
    timedPause,
    validPause,
    scene,
    pulse,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveChemistryLab;
