'use strict';
const ParticlePhysics = (() => {
  const common = typeof module !== 'undefined' && module.exports;
  const constants = common ? require('./particle-data.js') : ParticleConstants;
  const { signed, diff, offset, times, norm, V, xyz } = common
    ? require('./physics.js')
    : WorldPhysics;
  const version = 'world-lab/particles-1';
  const charge = 1.602176634e-19,
    c = 299792458,
    h = 6.62607015e-34;
  const epsilon0 = 8.8541878188e-12;
  const sources = {
    nist: ['CODATA 2022', 'https://physics.nist.gov/cuu/Constants/Table/allascii.txt'],
    pdgE: ['PDG 2026 · 轻子', 'https://pdg.lbl.gov/2026/tables/rpp2026-sum-leptons.pdf'],
    pdgP: ['PDG 2026 · 重子', 'https://pdg.lbl.gov/2026/tables/rpp2026-sum-baryons.pdf'],
    detailP: ['PDG · 质子实验', 'https://pdg.lbl.gov/2026/listings/rpp2026-list-p.pdf'],
    detailE: ['PDG · 电子实验', 'https://pdg.lbl.gov/2026/listings/rpp2026-list-electron.pdf'],
    sm: ['PDG · 电弱理论', 'https://pdg.lbl.gov/2026/reviews/rpp2026-rev-standard-model.pdf'],
    ids: ['PDG · 编号', 'https://pdg.lbl.gov/2026/reviews/rpp2026-rev-monte-carlo-numbering.pdf'],
    quark: ['PDG · 夸克模型', 'https://pdg.lbl.gov/2026/reviews/rpp2026-rev-quark-model.pdf'],
    doe: ['DOE · 质子', 'https://www.energy.gov/science/doe-explainsprotons'],
    shield: ['NIST · 屏蔽', 'https://physics.nist.gov/cuu/pdf/RevModPhys.97.025002.pdf#page=26'],
    qweak: ['Qweak · 2018', 'https://www.nature.com/articles/s41586-018-0096-0'],
    e158: [
      'SLAC E158 · PDG 2011',
      'https://pdg.lbl.gov/2011/reviews/rpp2011-rev-standard-model.pdf#page=14',
    ],
    hydrogen: ['NIST · H I', 'https://physics.nist.gov/cgi-bin/Elements/elInfo.pl?element=1'],
  };
  function freeze(x) {
    if (x && typeof x === 'object') {
      for (const value of Object.values(x)) freeze(value);
      Object.freeze(x);
    }
    return x;
  }
  freeze(sources);
  function create(kind) {
    const e = kind === 'e',
      pdg = e ? 'pdgE' : 'pdgP',
      properties = [];
    let group = '质量与电荷';
    function add(
      code,
      label,
      value,
      unit = '',
      uncertainty = null,
      source = pdg,
      note = '',
      relation = '=',
      confidence = null,
    ) {
      properties.push({
        code,
        label,
        group,
        value,
        unit,
        uncertainty,
        relation,
        confidence,
        source,
        note,
      });
    }
    add(
      'chargeC',
      '电荷 q',
      e ? -charge : charge,
      'C',
      0,
      'nist',
      '本模型采用整数倍基本电荷。SI 基本电荷为精确定义值。',
    );
    add('chargeE', '电荷数 Q', e ? -1 : 1, '', null, 'sm', '以正的基本电荷 e 为单位。');
    for (const [category, rows] of Object.entries(constants)) {
      group = category;
      for (const [code, label, el, pr, unit, note] of rows) {
        const pair = e ? el : pr;
        if (!pair) continue;
        const water = group === '介质中的测量';
        add(
          code,
          label,
          pair[0],
          unit,
          pair[1],
          water ? 'shield' : 'nist',
          water ? '25 °C 球形纯水样品中的屏蔽质子。' : note,
        );
      }
    }
    group = '身份与量子数';
    add('family', '粒子分类', e ? '第一代带电轻子 · 基本粒子' : '强子 · 重子 · 核子');
    add('pdg', 'PDG 编号', e ? 11 : 2212, '', null, 'ids');
    add('anti', '反粒子', e ? '正电子 e⁺' : '反质子 p̄', '', null, 'ids');
    add('antiPdg', '反粒子编号', e ? -11 : -2212, '', null, 'ids');
    add('spin', '自旋量子数 s', 0.5);
    add('spinNorm', '自旋角动量大小', '√3 / 2', 'ℏ', null, pdg, '由 √[s(s+1)] ℏ 得到。');
    add(
      'projection',
      '任意给定轴上的投影',
      '−½ 或 +½',
      'ℏ',
      null,
      pdg,
      '取值由量子态和测量轴决定。',
    );
    add(
      'statistics',
      '统计规律',
      '费米子 · 费米–狄拉克统计',
      '',
      null,
      pdg,
      '相同费米子遵守泡利不相容原理。',
    );
    add('baryon', '重子数 B', e ? 0 : 1, '', null, 'quark');
    add('lepton', '轻子数 L', e ? 1 : 0, '', null, 'sm');
    add('electronLepton', '电子轻子数 Lₑ', e ? 1 : 0, '', null, 'sm');
    add('color', '色荷', e ? '无色荷' : '整体为色单态', '', null, e ? 'sm' : 'quark');
    if (e) {
      add('weakThirdLeft', '左手分量 T₃', -0.5, '', null, 'sm');
      add('weakThirdRight', '右手分量 T₃', 0, '', null, 'sm');
      add('hyperchargeLeft', '左手分量弱超荷 Y', -1, '', null, 'sm', '约定 Q = T₃ + Y/2。');
      add('hyperchargeRight', '右手分量弱超荷 Y', -2, '', null, 'sm', '约定 Q = T₃ + Y/2。');
    } else {
      add('parity', '自旋与宇称 Jᴾ', '½⁺');
      add('isospin', '强同位旋 I', 0.5, '', null, 'quark');
      add('thirdIsospin', '强同位旋 I₃', 0.5, '', null, 'quark');
      add(
        'flavor',
        '净奇异、粲、底、顶味数',
        '均为 0',
        '',
        null,
        'quark',
        '净味数不反映虚夸克对的丰度。',
      );
    }
    group = '长度与结构';
    add(
      'structure',
      '内部结构',
      e ? '未发现内部结构' : '价夸克 uud、海夸克和胶子',
      '',
      null,
      e ? 'sm' : 'doe',
      e ? '标准模型按点状基本粒子处理。' : 'uud 表示净价夸克组分。',
    );
    if (!e) {
      add(
        'pdgRadius',
        '电荷半径 · PDG 汇总',
        0.8407,
        'fm',
        0.0006,
        pdg,
        '与 CODATA 的数据选择和有效位数有差别。',
      );
      add('magneticRadius', '均方根磁半径', 0.851, 'fm', 0.026);
      add(
        'formFactors',
        '电与磁形状因子',
        'Gᴱ(Q²)、Gᴹ(Q²)',
        '',
        null,
        'detailP',
        '随动量转移改变。当前仅收录静态量与半径，尚无完整曲线。',
      );
    }
    group = '相互作用与响应';
    add(
      'interactions',
      '相互作用',
      e ? '电磁、弱、引力' : '强、电磁、弱、引力',
      '',
      null,
      e ? 'sm' : 'doe',
      '引力在标准模型之外。此项描述参与范围。',
    );
    if (e) {
      add(
        'weakCharge',
        '弱荷 Qᵂ · E158',
        -0.0403,
        '',
        0.0053,
        'e158',
        '低能电子散射实验提取，Q² = 0.026 GeV²，依赖定义及尺度。',
      );
      add(
        'pdgAnomaly',
        '反常磁矩 · PDG 汇总',
        1.15965218062e-3,
        '',
        1.2e-13,
        pdg,
        '实验汇总值，单列于 CODATA 推荐值之外。',
      );
    } else {
      add(
        'weakCharge',
        '弱荷 Qᵂ · Qweak',
        0.0719,
        '',
        0.0045,
        'qweak',
        'Qweak 低能实验提取，不能直接外推到其他尺度。',
      );
      add('electricPolarizability', '电极化率 α', 11.5e-4, 'fm³', 0.4e-4);
      add('magneticPolarizability', '磁极化率 β', 2.31e-4, 'fm³', 0.29e-4);
      add('gammaE1E1', '自旋极化率 γE1E1', -3e-4, 'fm⁴', 0.7e-4);
      add('gammaM1M1', '自旋极化率 γM1M1', 3.7e-4, 'fm⁴', 0.5e-4);
      add('gammaE1M2', '自旋极化率 γE1M2', -1.2e-4, 'fm⁴', 1e-4);
      add('gammaM1E2', '自旋极化率 γM1E2', 2e-4, 'fm⁴', 0.8e-4);
    }
    group = '稳定性与实验界限';
    add(
      'stability',
      '自由粒子稳定性',
      '尚未观测到衰变',
      '',
      null,
      pdg,
      '以下寿命下限仅针对指定通道。',
    );
    add('neutrality', '电中性检验 |qₚ + qₑ|/e', 1e-21, '', null, 'pdgP', '实验上界。', '<');
    if (e) {
      add('edm', '永久电偶极矩 |d|', 4.1e-30, 'e·cm', null, pdg, '', '<', 0.9);
      add(
        'lifeNuGamma',
        '寿命下限 · e⁻ → νγ',
        6.6e28,
        '年',
        null,
        'detailE',
        '辐射衰变通道。',
        '>',
        0.9,
      );
    } else {
      add(
        'edm',
        '永久电偶极矩 |d|',
        2.1e-25,
        'e·cm',
        null,
        'detailP',
        '由汞-199 原子电偶极矩和理论模型间接约束。',
        '<',
      );
      add('lifeInvisible', '寿命下限 · 不可见衰变', 9e29, '年', null, pdg, '', '>', 0.9);
      add(
        'lifeElectronPion',
        '部分寿命 · p → e⁺π⁰',
        2.4e34,
        '年',
        null,
        pdg,
        'τ / 分支比',
        '>',
        0.9,
      );
      add('lifeMuonPion', '部分寿命 · p → μ⁺π⁰', 1.6e34, '年', null, pdg, 'τ / 分支比', '>', 0.9);
    }
    group = '粒子与反粒子';
    const assumption = e ? '' : '分别约束质量差或电荷差时需对另一量作假设。';
    add('massCPT', '相对质量差的绝对值', e ? 8e-9 : 7e-10, '', null, pdg, assumption, '<', 0.9);
    add(
      'chargeCPT',
      '电荷和的绝对值 / e',
      e ? 4e-8 : 7e-10,
      '',
      null,
      pdg,
      assumption,
      '<',
      e ? null : 0.9,
    );
    if (e)
      add('gCPT', 'g 因子相对差', -0.5e-12, '', 2.1e-12, pdg, '按 PDG 比较正电子和电子的 g 因子。');
    else {
      add('qmCPT', '反质子与质子荷质比之比的绝对值', 1.000000000003, '', 1.6e-11);
      add('momentCPT', '磁矩和 / 质子磁矩', 2e-9, '', 4e-9);
    }
    const citations = [...new Set(properties.map((r) => r.source))].map((id) => ({
      id,
      label: sources[id][0],
      url: sources[id][1],
    }));
    return freeze({
      version,
      kind,
      name: e ? '电子' : '质子',
      symbol: e ? 'e⁻' : 'p⁺',
      properties,
      sources: citations,
    });
  }
  const records = { e: create('e'), p: create('p') };
  function catalog(kind) {
    if (kind !== 'p' && kind !== 'e') throw new RangeError('仅支持电子 e 与质子 p');
    return records[kind];
  }
  const values = Object.fromEntries(
    Object.entries(records).map(([kind, record]) => [
      kind,
      Object.fromEntries(record.properties.map((row) => [row.code, row.value])),
    ]),
  );
  function value(kind, code) {
    catalog(kind);
    if (!Object.hasOwn(values[kind], code)) throw new RangeError('没有该项数据');
    return values[kind][code];
  }
  function blocked(plane, a, b) {
    return (
      plane.k === 'plane' &&
      plane.separate === 'block' &&
      signed(plane, a) * signed(plane, b) < -1e-8
    );
  }
  // Free point particles only. The experiment's blocking plane suppresses cross-plane pairs.
  // All vector calculations use SI. Scene positions and velocities are in Å and Å/fs.
  function initial(objects, index, bzTesla = 0) {
    const free = objects.filter((o) => ['e', 'p', 'plane'].includes(o.k));
    return {
      index: free.indexOf(objects[index]),
      bzTesla,
      objects: free.map((o) =>
        o.k === 'plane'
          ? { k: o.k, x: o.x, y: o.y, z: o.z, a: o.a, rx: o.rx, ry: o.ry, separate: o.separate }
          : {
              k: o.k,
              ...(o.nuclide !== undefined ? { nuclide: o.nuclide } : {}),
              x: o.x,
              y: o.y,
              z: o.z,
              vx: o.vx ?? 0,
              vy: o.vy ?? 0,
              vz: o.vz ?? 0,
              ms: o.ms ?? null,
            },
      ),
    };
  }
  // Nuclear mass and magnetic moment from CODATA 2022. A charge tagged
  // 2 is a deuteron. Free neutrons and nuclear processes are not modelled.
  const deuteron = Object.freeze({ massKg: 3.3435837768e-27, moment: 4.330735087e-27 });
  const particleMass = (o) =>
    o.k === 'p' && o.nuclide === 2 ? deuteron.massKg : value(o.k, 'massKg');
  function observe(objects, index, bz = 0) {
    const o = objects[index];
    if (!o || !['p', 'e'].includes(o.k)) throw new RangeError('请选择自由粒子');
    if (o.nuclide !== undefined && (o.k !== 'p' || ![1, 2].includes(o.nuclide)))
      throw Error('无效的氢核质量数');
    const heavy = o.nuclide === 2;
    const m = particleMass(o),
      q = value(o.k, 'chargeC');
    const v = times(V(o.vx ?? 0, o.vy ?? 0, o.vz ?? 0), 1e5);
    const speed = norm(v),
      ms = o.ms ?? null;
    if (
      !(speed < c) ||
      !(heavy ? [-1, 0, 1, null] : [-0.5, 0.5, null]).includes(ms) ||
      !Number.isFinite(bz)
    )
      throw new RangeError('无效的粒子状态');
    const gamma = 1 / Math.sqrt(1 - (speed / c) ** 2);
    const momentum = times(v, gamma * m);
    // gamma - 1 suffers cancellation for low velocities.
    const kineticEv = ((gamma ** 2 / (gamma + 1)) * m * speed ** 2) / charge;
    const mu = heavy ? deuteron.moment : value(o.k, 'moment');
    const momentZ = ms === null ? null : (heavy ? 1 : 2) * ms * mu;
    const magneticN = V(q * v.y * bz, -q * v.x * bz, 0);
    let coulomb = V(0, 0, 0),
      potential = 0,
      coupled = 0,
      isolated = 0,
      overlap = false;
    for (const a of objects) {
      if (a === o || !['p', 'e'].includes(a.k)) continue;
      if (objects.some((p) => blocked(p, o, a))) {
        isolated++;
        continue;
      }
      const r = times(diff(o, a), 1e-10),
        d = norm(r);
      if (!(d > 0)) {
        overlap = true;
        continue;
      }
      const u = (q * value(a.k, 'chargeC')) / (4 * Math.PI * epsilon0 * d);
      coulomb = offset(coulomb, r, u / (d * d));
      potential += u;
      coupled++;
    }
    const force = overlap ? null : offset(coulomb, magneticN);
    return {
      kind: o.k,
      positionAngstrom: xyz(o),
      velocityMps: v,
      speedMps: speed,
      ms,
      bzTesla: bz,
      gamma,
      momentumKgMps: momentum,
      momentumNorm: norm(momentum),
      kineticEv,
      wavelengthM: speed ? h / norm(momentum) : null,
      momentZJPerT: momentZ,
      zeemanEv: momentZ === null ? null : (-momentZ * bz) / charge,
      splittingEv: (2 * Math.abs(mu * bz)) / charge,
      larmorMHz: (heavy ? mu / h / 1e6 : value(o.k, 'gyroMHz')) * Math.abs(bz),
      coupled,
      isolated,
      overlap,
      potentialEv: overlap ? null : potential / charge,
      electricForceN: overlap ? null : coulomb,
      magneticForceN: magneticN,
      totalForceN: force,
      forceNormN: force ? norm(force) : null,
    };
  }
  function hydrogen(nuclide) {
    const me = value('e', 'massKg'),
      mp = particleMass({ k: 'p', nuclide });
    const reducedKg = (me * mp) / (me + mp),
      scale = me / reducedKg;
    const ionizationEv = 13.60569312299 / scale,
      referenceEv = nuclide === 2 ? null : 13.598434599702;
    return {
      reducedKg,
      bohrAngstrom: 5.29177210544e-1 * scale,
      ionizationEv,
      referenceEv,
      deltaEv: referenceEv == null ? null : ionizationEv - referenceEv,
    };
  }

  return {
    version,
    sources,
    epsilon0,
    particleMass,
    deuteron,
    catalog,
    value,
    initial,
    observe,
    hydrogen,
    blocked,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = ParticlePhysics;
