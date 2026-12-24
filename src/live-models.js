'use strict';
// Match a calculation to the selected physical object, or to explicit laboratory
// inputs. A missing reading must never silently become a preset measurement.
const LiveModels = (() => {
  const node = typeof module === 'object' && module.exports;
  const B = node ? require('./casebook.js') : Casebook;
  const C = node ? require('./live-controls.js') : LiveControls;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const H = node ? require('./hydrogen.js') : Hydrogen;
  const P = node ? require('./physics.js') : WorldPhysics;
  const K = D.scale.mechanics;
  const fmt = B.fmt;
  const units = {
    P01: 'q/m，按现实静止质量与基本电荷计算',
    P02: 'q/m，按现实静止质量与基本电荷计算',
    P03: 'Q/e = Nₚ − Nₑ',
    P04: 'μ = mₑmₚ/(mₑ + mₚ)，E = 13.60569312299 μ/mₑ',
    P05: 'ν̃ = √(2Da²s/μ) / (2πc)，μ = mH/2',
    P06: 'ρ = m气 / V = PM / RT',
    P07: 'P = n气RT/V',
    P08: 'P₂ = P₁V₁/V₂，W = nRT ln(V₂/V₁)',
    P09: 'N = (n气 + n液) Nₐ',
    C01: 'N = Nₚ + Nₑ，Q/e = Nₚ − Nₑ',
    C02: 'E = μ|v₂−v₁|²/2 + sU(r)，按距离、能量与持续时间判定',
    C03: 'n液 = kH (P / 100) m水，n总 = n液 + n气',
    C04: 'b = kH·P/100，P 以 kPa 计',
    C05: 'b = kH·P/100，文献 b = x / [(1 − x)M水]',
    C06: 'U = sD(z² − 2z)，z = exp[−a(r − rₑ)]，F = −∇U',
    C07: 'A(t) = A₀ exp(−kt)，v = kA，B = A₀ − A',
    C08a: 'Zn + Cu²⁺ → Zn²⁺ + Cu，n(e⁻) = 2ξ',
    C08b: 'h − Kw/h = c，pH = −log₁₀h',
    C09: 'CaCl₂ + Na₂CO₃ → CaCO₃↓ + 2NaCl，ξₘₐₓ = min(n₁,n₂)',
    A01: '对留出温度按邻近样本拟合，计算 (预测 − 参考)/|参考|',
    A02: '对留出温度按邻近样本拟合，计算 (预测 − 参考)/|参考|',
    X01: '5⁴ 组合扫描，核对物质守恒、PV、气相方程与亨利关系',
  };
  const groups = {
    e: ['P01'],
    p: ['P02'],
    h: ['P04', 'P05', 'C02', 'C06'],
    m: ['P05', 'C02', 'C06'],
    cell: ['P06', 'P07', 'P08', 'P09', 'C03', 'C04', 'C05', 'X01'],
  };
  const { R, NA, kH } = D.gasConstants;
  const unitRow = (label, v, unit = '') => [label, typeof v === 'number' ? fmt(v, 8) : v, unit];
  const extras = {
    C07: [
      ['initial', '初始浓度', 'mmol/L', 10, 0, 1e4],
      ['rate', '速率常数', 's⁻¹', 0.1, 0, 10],
    ],
    C08a: [
      ['zinc', '锌', 'mmol', 1, 0, 100],
      ['copper', '铜离子', 'mmol', 1, 0, 100],
    ],
    C08b: [['kw', '水的离子积', '(mol/L)²', 1e-14, 1e-18, 1e-10]],
    C09: [['calcium', '氯化钙', 'mmol', 1, 0, 100]],
  };
  const cases = B.list;
  function manual(id, x, params = {}) {
    const input = Number(x);
    if (String(x).trim() === '' || !Number.isFinite(input)) throw Error('请填写有效数值');
    const c = B.choice(id),
      fields = extras[id] || [];
    const values = {};
    for (const [name, label, , initial, min, max] of fields) {
      const raw = params[name] ?? initial,
        n = Number(raw);
      if (!String(raw).trim() || !Number.isFinite(n) || n < min || n > max)
        throw Error(`${label} 范围 ${min} 至 ${max}`);
      values[name] = n;
    }
    let r;
    if (!fields.length) r = B.solve(id, input);
    else {
      if (input < c.control.min || input > c.control.max) throw Error('输入超出本例范围');
      const x = input;
      if (id === 'C07') {
        const n = values.initial * Math.exp(-values.rate * x);
        r = {
          value: n,
          observations: [
            unitRow('产物浓度', values.initial - n, 'mmol/L'),
            unitRow('瞬时消耗速率', n * values.rate, 'mmol/(L·s)'),
            unitRow('半衰期', values.rate ? Math.LN2 / values.rate : '无穷大', 's'),
          ],
          why: '使用输入的一级动力学常数。该模型不能给出未知反应的速率常数。',
        };
      } else if (id === 'C08a') {
        if (x > Math.min(values.zinc, values.copper)) throw Error('反应进度超过限量物质');
        r = {
          value: 2 * x,
          observations: [
            unitRow('Zn 剩余', values.zinc - x, 'mmol'),
            unitRow('Cu²⁺ 剩余', values.copper - x, 'mmol'),
            unitRow('Zn²⁺ 和 Cu 各增加', x, 'mmol'),
          ],
          why: '按给定半反应计算电子收支，未计算电极电势。',
        };
      } else if (id === 'C08b') {
        const c = x / 1000,
          d = Math.hypot(c, 2 * Math.sqrt(values.kw));
        const h = c >= 0 ? (d + c) / 2 : (2 * values.kw) / (d - c);
        r = {
          value: -Math.log10(h),
          observations: [
            unitRow('H₃O⁺', h, 'mol/L'),
            unitRow('OH⁻', values.kw / h, 'mol/L'),
            unitRow('电中性残差', h - values.kw / h - c, 'mol/L'),
          ],
          why: '强酸强碱完全解离的稀溶液近似，未计算活度。',
        };
      } else {
        const formed = Math.min(x, values.calcium);
        r = {
          value: formed,
          observations: [
            unitRow('Ca²⁺ 剩余', values.calcium - formed, 'mmol'),
            unitRow('CO₃²⁻ 剩余', x - formed, 'mmol'),
            unitRow('NaCl 理论量', formed * 2, 'mmol'),
          ],
          why: '按给定反应配平和计量上限计算，不含溶度积、杂质与实际收率。',
        };
      }
    }
    return {
      id,
      title: c.title,
      mode: '独立输入',
      input,
      params: values,
      metric: c.metric,
      unit: c.unit,
      ...r,
      formula: fields.length ? units[id] : r.formula,
    };
  }
  function eligible(w, key) {
    const o = C.resolve(w, key);
    return [...(groups[o?.k] || []), 'P03', 'C01'];
  }
  function scene(w, key, id) {
    if (!eligible(w, key).includes(id)) throw Error('此模型需要其他类型的对象或独立输入');
    const item = C.resolve(w, key),
      o = item?.host,
      kind = item?.k;
    const c = B.choice(id);
    function result(metric, value, unit, observations, why, formula = units[id]) {
      const r = {
        id,
        title: c.title,
        mode: '当前场景',
        frame: w.frame,
        key,
        metric,
        value,
        unit,
        observations,
        why,
        formula,
      };
      // Only take the comparison datum from the case. Compute the prediction above from this scene.
      const matched =
        ['P01', 'P02', 'P04'].includes(id) ||
        (id === 'P05' &&
          w.rules.strength === 1 &&
          !o.custom &&
          !w.bodies.some((b) => b.k === 'h' && b.custom)) ||
        (id === 'C05' && !o.custom && D.pneumatics.temperature(o) === D.gasConstants.T && Math.abs(D.gas(o).pressure - 101.325) < 1e-8);
      if (matched) {
        const ref = B.solve(id, c.control.initial);
        if (ref.ref != null)
          Object.assign(r, {
            ref: ref.ref,
            refLabel: ref.refLabel,
            percent: (100 * (value - ref.ref)) / Math.abs(ref.ref),
          });
      }
      return r;
    }
    if (id === 'P03' || id === 'C01') {
      const members = D.scale.list(w),
        p = members.filter((m) => m.k === 'p').length,
        e = members.length - p;
      return result(
        id === 'P03' ? '本页净电荷' : '粒子总数',
        id === 'P03' ? p - e : p + e,
        id === 'P03' ? 'e' : '个',
        [
          unitRow('质子', p),
          unitRow('电子', e),
          unitRow('总电荷', (p - e) * K.reference.charge, 'C'),
        ],
        '只计真实组分一次。电中性不足以鉴定物质。',
      );
    }
    if (id === 'P01' || id === 'P02') {
      const q = (kind === 'p' ? 1 : -1) * K.reference.charge,
        m = K.reference[kind],
        ratio = q / m;
      return result(
        c.metric,
        ratio,
        c.unit,
        [
          unitRow('静止质量', m, 'kg'),
          unitRow('电荷', q, 'C'),
          ...['field', 'fieldY', 'fieldZ'].map((axis, i) =>
            unitRow('仅外场加速度 ' + 'XYZ'[i], ratio * (w.rules[axis] || 0) * 1e10, 'm/s²'),
          ),
        ],
        '按所选粒子种类取得 CODATA 值。三维积分采用缩放质量。',
        'q/m，a = (q/m)E，1 V/Å = 10¹⁰ V/m',
      );
    }
    if (id === 'P04') {
      if (o.custom || D.scale.sites(o)[0].strength !== 1)
        throw Error('自定义氢不能直接套用标准氢的电离能');
      const m = K.reference.p,
        me = K.reference.e;
      return result(
        c.metric,
        (13.60569312299 * m) / (m + me),
        c.unit,
        [unitRow('μ', (m * me) / (m + me), 'kg')],
        '普通氕的孤立基态近似。三维模型中的瞬时双体能量单列。',
      );
    }
    if (id === 'P05' || id === 'C02' || id === 'C06') {
      const atoms = kind === 'h' ? w.bodies.filter((b) => b.k === 'h' && b !== o) : [];
      const other = atoms
        .filter((b) => !D.blocked(w, o, b))
        .sort((a, b) => P.norm(P.diff(o, a)) - P.norm(P.diff(o, b)))[0];
      if (kind === 'h' && !other)
        throw Error(atoms.length ? '隔离平面阻断了双氢作用' : '需要另一颗氢原子或一个氢分子');
      const contact = other ? D.contact(o, other, w) : D.molecule(o, w.rules.strength);
      const r = other ? contact.r : o.bond,
        s = w.rules.strength;
      const rows = [
        unitRow('间距', r, 'Å'),
        unitRow('相对能量', contact.energy, 'eV'),
        unitRow('势能强度', s, '×'),
      ];
      if (id === 'C02') {
        const mark = other
          ? `候选 H ${o.id} 与 H ${other.id}，累计满足 ${fmt(contact.time)} / 8 fs`
          : `H₂ ${o.id} 已形成。当前读数为组合内测量`;
        return result('当前核间距', r, 'Å', rows, mark + '。成键阈值为 r < 1.9 Å、E < −0.01 eV。');
      }
      if (id === 'C06')
        return result(
          '瞬时势能',
          s * H.potential(r),
          'eV',
          [...rows, unitRow('径向吸引项', s * H.MASS * H.referenceAcceleration(r), 'eV/Å')],
          '正值吸引，负值排斥。势能只描述双氢模型。',
        );
      if (s <= 0) throw Error('当前没有双氢势阱');
      const frequency =
        Math.sqrt((2 * H.DEPTH * H.WIDTH ** 2 * s) / (H.MASS / 2)) / (2 * Math.PI * 2.99792458e-5);
      return result(
        c.metric,
        frequency,
        c.unit,
        rows,
        '由当前势阱的平衡点曲率估算谐振波数，无法代替实测光谱。',
      );
    }
    if (!o.feed) throw Error('气室未取样，请先引入 H₂');
    const T = D.pneumatics.temperature(o), g = D.gas(o),
      p = g.pressure,
      n = g.gas / 1000;
    const rows = [
      unitRow('温度', T, 'K'),
      unitRow('气相量', g.gas, 'mmol'),
      unitRow('液相量', g.liquid, 'mmol'),
      unitRow('容积', o.volume, 'L'),
      unitRow('水', o.water, 'kg'),
      unitRow('氢分压', p, 'kPa'),
    ];
    const note = `按本页气室的瞬时状态计算，温度 ${+T.toFixed(5)} K。采用理想气体近似${o.water ? '和瞬时气液平衡' : ''}。` +
      (id === 'P08' && D.pneumatics.link(w,o.id) ? '此处是等温参照值，活塞的实际功见气缸读数。' : '');
    if (['C04', 'C05'].includes(id) && T !== D.gasConstants.T)
      throw Error('亨利系数只支持 298.15 K');
    if (id === 'P06') return result(c.metric, (n * 2.01565) / o.volume, c.unit, rows, note);
    if (id === 'P07') return result('气相氢分压', (n * R * T) / o.volume, 'kPa', rows, note);
    if (id === 'P08') {
      const dest = D.gas({ ...o, volume: o.target });
      if (o.water === 0)
        rows.push(unitRow('可逆等温功', n * R * T * Math.log(o.target / o.volume), 'J'));
      return result(
        '目标体积下氢分压',
        dest.pressure,
        'kPa',
        [...rows, unitRow('目标容积', o.target, 'L')],
        note,
        o.water ? 'p₂ = n总 / [V₂/(RT) + kH m水/100]' : units[id],
      );
    }
    if (id === 'P09') return result(c.metric, (g.total / 1000) * NA, c.unit, rows, note);
    if (id === 'C03') return result(c.metric, g.liquid, c.unit, rows, note);
    if (id === 'C04' || id === 'C05') {
      if (o.water === 0) throw Error('气室没有水，请先填写用水量');
      const comparable = id === 'C05' && !o.custom && Math.abs(p - 101.325) < 1e-8;
      return result(
        c.metric,
        kH * p * 1e4,
        c.unit,
        rows,
        note + (id === 'C05' && !comparable ? '当前气样或分压与文献条件不同，不计算偏差。' : ''),
      );
    }
    const residual = Math.max(
      Math.abs(g.gas + g.liquid - o.amount),
      Math.abs(g.gas - (p * o.volume * 1000) / (R * T)),
      Math.abs(g.liquid - kH * p * o.water * 10),
    );
    return result(
      '本帧最大守恒残差',
      residual,
      'mmol',
      rows,
      '本项核对实际气室。切换到独立输入可运行 625 组扫描。',
      'max(|n总−n气−n液|, |n气−PV/RT|, |n液−10kH·P(kPa)·m水|)',
    );
  }
  function binding(o, id, x, params, gain) {
    if (o?.k !== 'probe') throw Error('请先选中探针');
    if (!Number.isFinite(gain) || !gain || Math.abs(gain) > 10000)
      throw Error('每次命中增量需非零，绝对值不超过 10000');
    const item = B.choice(id),
      q = item.control;
    if ((q.values || ['P03', 'C01', 'X01'].includes(id)) && !Number.isInteger(gain))
      throw Error('离散模型只允许整数步数');
    const r = manual(id, x, params);
    return { id, x: r.input, params: r.params, gain, start: o.hits };
  }
  function probe(w, key) {
    const o = C.resolve(w, key)?.host,
      m = o?.meter;
    if (o?.k !== 'probe' || !m) throw Error('当前探针还没有关联模型');
    const q = B.choice(m.id).control;
    const n = o.hits - m.start;
    const x = q.values
      ? q.values[q.values.indexOf(m.x) + n * m.gain]
      : Number((m.x + n * m.gain).toPrecision(13));
    if (!Number.isFinite(x) || x < q.min || x > q.max)
      throw Error('命中后输入超出模型范围，请调整增量并重新关联。');
    const r = manual(m.id, x, m.params);
    return {
      ...r,
      mode: '探针输入',
      key,
      frame: w.frame,
      binding: { ...m, hits: o.hits },
      observations: [unitRow('新增命中', n, '次'), unitRow(q.name, x, q.unit), ...r.observations],
      why: '输入按设定的命中增量变化。探针只提供信号，未测量物质成分。' + r.why,
    };
  }

  return { cases, extras, units, scene, manual, eligible, binding, probe };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveModels;
