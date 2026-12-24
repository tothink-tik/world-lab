'use strict';
const RealityScale = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const C = node ? require('./casebook.js') : Casebook,
    I = node ? require('./inquiry.js') : Inquiry,
    P = node ? require('./particles.js') : ParticlePhysics;
  const { fmt } = C;
  const sources = {
    ...C.sources,
    work: ['NIST-JANAF · 液态水标准生成自由能', 'https://janaf.nist.gov/tables/H-063.html'],
    meter: ['USGS · pH 测量', 'https://pubs.usgs.gov/publication/tm9A6.4'],
    filler: ['USGS · 碳酸盐材料', 'https://pubs.usgs.gov/fs/2008/3089/'],
    ions: [
      'OpenStax · 磁场与质谱',
      'https://openstax.org/books/university-physics-volume-2/pages/11-7-applications-of-magnetic-forces-and-fields',
    ],
    beam: [
      'OpenStax · 电子束偏转',
      'https://openstax.org/books/college-physics/pages/30-2-discovery-of-the-parts-of-the-atom-electrons-and-nuclei',
    ],
    proton: ['CERN · 质子与反质子测量', 'https://home.cern/science/experiments/base/'],
    fuel: ['美国能源部 · 氢能应用', 'https://www.energy.gov/cmei/fuels/hydrogen-fuel-basics'],
    sensor: ['溶解氢监测的实验研究', 'https://pmc.ncbi.nlm.nih.gov/articles/PMC8866747/'],
  };
  // Levels describe a scale of observability, not confidence or permission to use a real device.
  function electricalWork(n) {
    return (n * 237141) / 3600;
  }
  function steps(p) {
    if (p.level === 0) return [];
    if (p.userClaim)
      return levels
        .slice(1)
        .map((name, i) =>
          i + 1 === p.level
            ? '玩家提出的观察尺度，尚未独立核实。'
            : '本条记录没有提供这一尺度的验证资料。',
        );
    const context = {
      P01: [
        '电子的电荷符号决定受力方向。',
        '形成电子束后，可观察整束偏转或电流。',
        '探测器把电子到达位置转成可见的亮点或电信号。',
        '电子束成像需要聚焦、扫描和探测系统。单颗电子不构成成像设备。',
      ],
      P02: [
        '通过回旋运动的频率比对质子荷质比。',
        '累积为离子束后，可测总电流和能量分布。',
        '需要已知磁场和离子探测器，才能从轨迹推回荷质比。',
        '质谱分析按质荷比分辨离子。还需仪器校准和样品信息。',
      ],
      P04: [
        '能级间隔与电离阈值可以通过光谱间接核对。',
        '聚集为原子样本后，可比较谱线。原子氢和分子氢的光谱不同。',
        '光谱仪给出强度随波长的变化。模型尚未计算谱线强度。',
        '可用于光谱识别和仪器核对。需要多条谱线佐证。',
      ],
      C03: [
        '水中的氢以溶解分子为研究对象。',
        '测定每千克水含有多少溶解氢，并记录温度和分压。',
        '通过标定的传感器可跟踪浓度读数和变化。',
        '可用于监测气液传质过程，还需温度补偿和传感器标定。',
      ],
      C08a: [
        '半反应显示电子转移的方向和数目。',
        '理论金属量需要称量及成分核对。',
        '电流随时间的积分可用于核对转移电量。',
        '电化学过程中的物料衡算还需要实测电流效率。',
      ],
      C08b: [
        '酸碱性与水合氢离子活度有关。',
        '在给定温度下比较酸碱度。',
        '经过校准的 pH 计能将电极响应转换为读数。',
        '水质监测还要记录温度、校准条件和其他指标。单个 pH 值不能证明水质合格。',
      ],
      C09: [
        '反应式假定钙离子与碳酸根形成沉淀。',
        '可观察浑浊并检验固体组成，是否析出取决于实际条件。',
        '称量和结构分析有助于区分回收量与纯度。',
        '碳酸钙可用于材料填料。用途取决于纯度、粒径和晶型。',
      ],
    };
    const key = p.caseId === 'C04' || p.caseId === 'C05' ? 'C03' : p.caseId;
    if (context[key]) return context[key];
    const n = p.gasMol;
    return [
      '氢分子的振动能级可用分子光谱间接核对。',
      n
        ? `现有约 ${fmt(n * 6.02214076e23)} 个分子。可测质量、密度或热性质。`
        : '需要给出气体总量和温压条件，才能由单分子性质推算整体质量和体积。',
      p.level === 3 ? p.instrument : '指定气体总量、温度和有效容积，才可估算气室的压力读数。',
      n
        ? `燃料电池示例。假设 ${fmt(n * 1000)} mmol H₂ 全部参与生成液态水的可逆反应，氧充足。按 298.15 K、标准态的自由能折算，理论电功约 ${fmt(electricalWork(n), 5)} Wh。标准态估算不代表这只气室的实测输出。`
        : '氢气可用于燃料电池。需有可量化的气源、反应物和配套设备，单凭分子身份无法估计输出。',
    ];
  }
  const levels = ['待辨认', '微观信号', '样品物性', '装置读数', '工程应用'];
  function profile(name, level, identity, direct, instrument, use, limit, next, refs, caseId) {
    const more = {
      P02: ['ions'],
      C08b: ['meter'],
      C09: ['filler'],
      C02: ['fuel'],
      P05: ['fuel'],
      A01: ['fuel'],
      A02: ['fuel'],
    };
    return {
      name,
      level,
      scale: levels[level],
      identity,
      direct,
      instrument,
      use,
      limit,
      next,
      refs: [...new Set([...refs, ...(more[caseId] || [])])],
      caseId,
    };
  }
  function unknown(why = '物质名称、单项数值或与参考物相近，都不足以确定真实身份。') {
    return profile(
      '身份待核对',
      0,
      why,
      '当前只可查看模拟输出。',
      '缺少可核对的组成或条件，暂不指定仪器。',
      '可继续做模拟和参数对照。',
      '需要组成、结构与同条件参考。',
      '补充来源和多项独立证据，再核对物质身份。',
      [],
      null,
    );
  }
  const hydrogenUse =
    '氢气可用于燃料电池发电。实际功率还取决于气体纯度、供给条件、设备和效率。当前样本不能给出可用功率。';
  const known = '依据实验台的组成和制备路径对应现实对象，尚未取得实物测量。';
  const declaration = {
    name: '现实对应物',
    basis: '组成或结构依据',
    direct: '直接能观察到什么',
    instrument: '可测量与仪器',
    use: '可用场景',
    limit: '适用条件和限制',
    source: '来源或记录编号',
  };
  function annotate(parent, values) {
    if (parent?.kind !== 'specimen' || !Array.isArray(parent.properties))
      throw new RangeError('请先保存粒子样本');
    if (!values || !Number.isInteger(values.level) || values.level < 1 || values.level > 4)
      throw new RangeError('请指定观察尺度');
    const claim = { level: values.level };
    for (const [k, label] of Object.entries(declaration)) {
      const text = values[k];
      if (
        typeof text !== 'string' ||
        !text.trim() ||
        text.length > (k === 'name' ? 56 : 240) ||
        /[\r\n]/.test(text)
      )
        throw new RangeError('请检查' + label);
      claim[k] = text.trim();
    }
    return {
      kind: 'counterpart',
      name: claim.name + ' · 玩家对应记录',
      claim,
      classification: 'user-hypothesis',
      propertiesUsed: parent.properties.map((p) => ({
        label: p.label,
        unit: p.unit,
        value: p.value,
      })),
    };
  }
  function custom(r) {
    const t = r.claim;
    const p = profile(
      t.name,
      t.level,
      '玩家指定，待复核。' + t.basis + '。来源　' + t.source,
      t.direct,
      t.instrument,
      t.use,
      t.limit,
      '核对组成、条件与多项独立测量。原样本的身份判定保持不变。',
      [],
      null,
    );
    p.userClaim = true;
    return p;
  }

  function material(r, lookup = () => null) {
    if (!r) return null;
    if (r.kind === 'counterpart') return custom(r);
    if (r.kind === 'specimen') {
      const entry = lookup(r.parents?.[0]);
      return entry?.kind === 'inquiry' ? inquiry(entry.result) : unknown('缺少原始探究报告。');
    }
    if (r.kind === 'inquiry') return inquiry(r.result);
    if (
      !['e', 'p', 'atom', 'molecule', 'gas', 'cell', 'physics', 'solution', 'membrane'].includes(
        r.kind,
      )
    )
      return null;
    const s = r.state || {};
    if (r.checks?.some((t) => !t.ok)) return unknown('该条制备或物性检查出现异常，需先修正。');
    if (s.custom)
      return unknown('该样本继承了修改后的相互作用。现实氢气只可作参照，不能继承其用途。');
    if (r.kind === 'e' || r.kind === 'p') {
      const e = r.kind === 'e';
      if (s.massKg !== P.value(r.kind, 'massKg') || s.chargeC !== P.value(r.kind, 'chargeC'))
        return unknown('质量或电荷偏离标准粒子设定。');
      return profile(
        e ? '电子 e⁻' : '质子 p⁺',
        1,
        '依据标准粒子类型、静止质量与带符号电荷。',
        '肉眼看不到单颗粒子。画面中的球体是位置标记。',
        `可测电磁场中的偏转或回旋频率。以 1 T 磁场为例，非相对论回旋频率约 ${fmt(Math.abs(s.chargeC / s.massKg) / (2 * Math.PI * 1e6))} MHz。`,
        e
          ? '由电子束偏转核对荷质比，比较场方向与轨迹方向。'
          : '可将受限运动的频率用于比对粒子荷质比。',
        '测量需要受控场与探测器，不能从球体大小读出真实粒径。',
        '与另一种带电粒子比较方向与频率，或制备中性氢。',
        ['codata', e ? 'beam' : 'proton'],
        e ? 'P01' : 'P02',
      );
    }
    if (r.kind === 'atom') {
      if (
        s.charge !== 0 ||
        !Array.isArray(s.parts) ||
        s.parts
          .map((p) => p.k)
          .sort()
          .join('') !== 'ep'
      )
        return unknown('缺少一颗质子和一颗电子的中性组成。');
      return atom();
    }
    if (r.kind === 'molecule') {
      if (!r.checks?.some((c) => c.label === '持续束缚' && c.ok))
        return unknown('尚未记录双氢持续束缚。');
      return molecule(r.comparison?.calculated);
    }
    if (!Number.isFinite(s.n) || s.n <= 0) return unknown('无法确认当前样本量。');
    const amount = `${fmt(s.n * 1000)} mmol`;
    const gasProfile = (...args) => ({ ...profile(...args), gasMol: s.n });
    if (r.kind === 'gas')
      return gasProfile(
        '氢气 H₂',
        2,
        known,
        `氢气无色。${amount} 的气样在 0 °C、1 atm 下按理想气体估算占 ${fmt(((s.n * 8.31446261815324 * 273.15) / 101.325) * 1000)} mL，肉眼只能观察容器或指示器。`,
        `由质量、温度、压力和体积核对密度。当前气样约 ${fmt(s.n * s.molar * 1000)} mg。`,
        '用于比较质量、物质的量与体积，估算气室需要的空间。',
        hydrogenUse,
        '指定气室容积和温度后，才能给出对应的压强。',
        ['gas', 'density', 'fuel', 'work'],
        'P06',
      );
    if (r.kind === 'cell' || r.kind === 'physics') {
      const change = r.kind === 'physics';
      return gasProfile(
        '密闭氢气室',
        3,
        known,
        `可观察压力表读数${change ? '和容积变化' : ''}。容器内的氢气本身无色。`,
        `${amount}，${fmt(s.temperature??298.15)} K，容积 ${fmt(s.volume)} L，预测绝对压强 ${fmt(s.pressure)} kPa。${change && r.parameter ? '变容前约 ' + fmt(s.pressure * r.parameter.value) + ' kPa。' : ''}`,
        '用于比较等温压缩和膨胀，在气体总量固定时核对 PV。',
        hydrogenUse,
        '若用于设备判断，还需独立的压力测量和设备规格。',
        ['gas', 'fuel', 'work'],
        change ? 'P08' : 'P07',
      );
    }
    if (r.kind === 'solution')
      return profile(
        '含溶解氢的水',
        2,
        known,
        '水样可见，溶解的氢无法靠外观定量。气泡也不能代表溶解浓度。',
        `可用溶解氢传感器核对。${fmt(s.water)} kg 水中含氢 ${amount}，预测 ${fmt(s.b * 1e6)} μmol/kg。`,
        '比较气液平衡和分压变化对溶解量的影响。',
        '需要同温度、同氢分压下的独立读数。当前计算不说明水样纯度或其他用途。',
        '记录平衡时的温度、氢分压和仪器读数。',
        ['henry', 'sensor'],
        'C03',
      );
    return profile(
      '理想双室扩散装置',
      3,
      known,
      '可看见两侧液面。氢浓度差需要传感器或取样测定。',
      `模型第 12 步，供给侧 ${fmt(s.left * 1e6)}、接收侧 ${fmt(s.right * 1e6)} μmol/kg。`,
      '比较两侧浓度随交换步骤的变化，检查溶质量是否守恒。',
      '未指定实际膜、面积和时间尺度。不能据此估计实际通量或生物效果。',
      '取得膜参数、实测浓度和时间序列后再做定量验证。',
      ['sensor'],
      'C03',
    );
  }
  function atom() {
    return profile(
      '中性氢原子 H',
      1,
      '按一颗质子和一颗电子的中性组成对应氕。',
      '单颗原子肉眼不可见。电子云图是示意。',
      '用光谱或电离阈值核对原子能级。模型估计 ' + fmt(P.hydrogen().ionizationEv, 8) + ' eV。',
      '可比较核质量假设，解释原子光谱的能量尺度。',
      '组成满足条件并不能证明实际完成辐射俘获。',
      '两颗 H 还需通过分子束缚判定，才能作为氢气的组成单元。',
      ['ion'],
      'P04',
    );
  }
  function molecule(wavenumber) {
    return profile(
      '氢分子 H₂',
      1,
      known,
      '单颗分子肉眼不可见。两球之间的连线是结构示意。',
      `可用分子光谱研究振动能级。模型谐振波数 ${fmt(wavenumber)} cm⁻¹，需区分谐振常数和跃迁谱线。`,
      '用于研究振动与束缚，并作为气体样本的组成单元。',
      '单个分子无法给出宏观气体压强、温度或发电能力。',
      '先指定分子总量构成气样，再选择体积与温度。',
      ['h2'],
      'P05',
    );
  }
  function thermal(t) {
    return profile(
      '氢气 H₂ · 热性质',
      2,
      '对应已知氢气数据表。当前只给出物性，没有指定实际库存量。',
      '热容和熵都不能直接看见。',
      '可通过量热实验测定热容。标准摩尔熵需由熵变积分等热力学资料推算。',
      `用于比较 0.1 MPa 下 ${fmt(t)} K 附近的温度响应。给出物质的量和很小的温差后，可用 nCₚΔT 估算定压热量。`,
      '单个温度点无法给出大温区热负荷或设备效率。',
      '补充物质的量和温度区间，按温度积分。',
      ['heat'],
      'A01',
    );
  }
  function inquiry(result) {
    const s = result?.spec;
    if (!s) return unknown();
    const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
    const sameModel = (p) =>
      s.mode === p.mode &&
      s.variable === p.variable &&
      s.source === p.source &&
      s.unit === p.unit &&
      same(s.parameters, p.parameters) &&
      same(s.fields, p.fields) &&
      same(s.rows, p.rows);
    for (const k of ['e', 'p', 'atom', 'thermal']) {
      const p = I.presets[k];
      if (!sameModel(p)) continue;
      if (k === 'thermal') return thermal(s.x);
      if (s.x !== 1) return unknown('该方案主动改变了质量或有效核电荷。参考对象仅用于计算偏差。');
      if (k === 'atom') return atom();
      return material({
        kind: k,
        state: { massKg: s.parameters[0].value, chargeC: s.parameters[1].value },
      });
    }
    return unknown(
      '当前是自设规则、用户样本或单项物性。不能只根据名称、密度或相近的参考值判定物质。',
    );
  }
  function example(id, x) {
    const r = C.solve(id, x),
      a = r.x;
    if (id === 'P01' || id === 'P02' || id === 'P04') {
      const k = { P01: 'e', P02: 'p', P04: 'atom' }[id];
      return inquiry({ spec: { ...I.presets[k], x: a } });
    }
    if (id === 'C01')
      return a === 1 ? atom() : unknown('多个中性组合不能直接认作一个氢原子，尚缺束缚和结构信息。');
    if (id === 'P03') return a === 0 ? atom() : inquiry({ spec: { ...I.presets.p, x: 1 } });
    if (id === 'C02')
      return r.outcome === 'bound'
        ? molecule(C.solve('P05').value)
        : unknown('这条轨迹没有通过持续束缚判据。');
    if (id === 'P05')
      return a === 1
        ? molecule(r.value)
        : unknown('相互作用强度已改变。不能直接套用普通氢气的工程用途。');
    if (id[0] === 'A') return thermal(a);
    if (id === 'P06')
      return profile(
        '氢气 H₂',
        2,
        '物质由氢气模板指定。',
        '氢气无色，不能直接看出密度。',
        `${fmt(a)} K、101.325 kPa 下，1 L 气体约 ${fmt(r.value * 1000)} mg。`,
        '可以由体积和密度估算质量。',
        hydrogenUse,
        '取得实际样本量、容积和温度，再比较压力。',
        ['density', 'fuel'],
        'P06',
      );
    if (id === 'P07') return material(C.experiment(20, a).cell);
    if (id === 'P08') return material(C.experiment(20, 1.36, a).physics);
    if (id === 'P09') return material(C.experiment(a).physics);
    if (id === 'C03') return material(C.experiment(20, 1.36, 1.25, a).solution);
    if (id === 'X01') {
      const p = r.scan;
      return material(C.experiment(p.n, p.v, p.ratio, p.water).solution);
    }
    if (id === 'C04' || id === 'C05')
      return profile(
        '含溶解氢的水',
        2,
        '假设水相达到平衡。',
        '肉眼无法从水的透明度判断含氢量。',
        `298.15 K、氢分压 ${fmt(a)} kPa，溶解氢传感器可核对 ${fmt(r.value)} μmol/kg 的估计值。`,
        '用于核对亨利关系和比较不同分压下的浓度。',
        '尚未取得当前样本的实测读数。',
        '保留同条件的读数、来源和不确定度。',
        ['sensor', 'liquid'],
        id,
      );
    if (id === 'C09' && a > 0)
      return profile(
        '碳酸钙 CaCO₃ · 理论产物',
        2,
        '身份来自给定的反应式。',
        '若有足量固体析出，可能观察到白色浑浊。外观无法确认身份。',
        '实际产物可用质量及结构分析核对。',
        `用于估计理论上限 ${fmt(r.value)} mmol，比较限量与过量。`,
        '未知溶液体积、溶解平衡与实际收率。',
        '需要实测干燥产物质量及组成证据。',
        ['rx', 'yield'],
        id,
      );
    if (id === 'C08b')
      return profile(
        '理想酸碱水样',
        2,
        '描述溶液酸碱性，不能确认具体溶质。',
        '仅凭外观无法判断 pH。',
        `25 °C 下可用 pH 计对照估计值 ${fmt(r.value)}。`,
        '比较酸、碱过量与接近中性时的响应。',
        '离子活度、缓冲体系和仪器校准均会影响实际读数。',
        '用同条件测值检查理想近似。',
        ['ph'],
        id,
      );
    if (id === 'C08a' && a > 0)
      return profile(
        '铜 Cu · 计量产物',
        2,
        '铜来自指定半反应。',
        '若有足量铜沉积，可见固体表面变化。',
        '可用质量变化及成分分析验证金属沉积。',
        `核对 ${fmt(a)} mmol 铜对应的电子收支。`,
        '未计算实际反应速率与收率。',
        '记录真实质量变化和反应条件。',
        ['rx'],
        id,
      );
    return unknown('当前展示单项规律或假定的反应进度，不能确认已制得实物。');
  }
  function markdown(p) {
    if (p?.userClaim) {
      p = { ...p };
      for (const k of ['name', 'identity', 'direct', 'instrument', 'use', 'limit'])
        p[k] = p[k].replace(/[\\`*_[\]<>|]/g, '\\$&');
    }
    if (!p) return '';
    return [
      `### 现实对应 · ${p.name}`,
      '',
      `**${p.scale}**　${p.identity}`,
      '',
      ...[
        ['直接观察', p.direct],
        ['仪器与读数', p.instrument],
        ['当前可用', p.use],
        ['适用边界', p.limit],
        ['继续验证', p.next],
      ].map(([k, v]) => `- **${k}**　${v}`),
      '',
      ...steps(p).map((text, i) => `- **${i + 1} · ${levels[i + 1]}**　${text}`),
      '',
      p.refs.map((k) => `[${sources[k][0]}](${sources[k][1]})`).join(' · '),
    ].join('\n');
  }
  function page(id, x) {
    return C.describe(id, x) + '\n\n' + markdown(example(id, x)) + '\n';
  }
  function fullReport(values = {}) {
    const snapshot = C.list.map((c) => ({ c, r: C.solve(c.id, values[c.id]) }));
    const headline = [
      '# World Lab · 逐例验证与现实观察',
      '',
      '9 个物理案例，9 个化学主题（氧化还原和酸碱分开显示），2 组热性质留出验证，1 组组合扫描。每个案例采用独立条件，各行并非同一次连续实验。',
      '',
      '## 如何解读',
      '',
      '先看观测量和计算条件，再读推导关系、解释及可复验的问题。相对差按（模型值 − 参考值）/ |参考值| 计算。横线表示当前没有同条件数值对照。公式自洽、轨迹判据与现实精度分别报告，未设统一的科学合格线。',
      '',
      '现实层级描述在什么条件下可以观察和使用物品。层级从微观信号到样品物性、装置读数和工程应用。高于当前尺度的用途属于条件估算。工程应用需要另行核实实物和设备条件。',
      '',
      '## 逐例结果',
      '',
      '| 案例 | 证据类型 | 输入 | 观察量 | 参考相对差 |',
      '| --- | --- | --- | --- | ---: |',
      ...snapshot.map(
        ({ c, r }) =>
          `| ${c.id} ${c.title} | ${c.kind} | ${c.control.name} ${fmt(r.x, 8)} ${c.control.unit} | ${c.metric} ${fmt(r.value, 8)} ${c.unit} | ${r.percent == null ? '—' : C.signed(r.percent) + '%'} |`,
      ),
      '',
    ];
    return headline.concat(snapshot.map(({ c, r }) => page(c.id, r.x))).join('\n');
  }

  return {
    material,
    inquiry,
    example,
    levels,
    markdown,
    sources,
    steps,
    electricalWork,
    annotate,
    declaration,
    page,
    fullReport,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = RealityScale;
