'use strict';
const Casebook = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const P = node ? require('./particles.js') : ParticlePhysics,
    H = node ? require('./hydrogen.js') : Hydrogen,
    M = node ? require('./materials.js') : Materials,
    I = node ? require('./inquiry.js') : Inquiry,
    S = node ? require('../design/domain.js') : LabSpec,
    E = node ? require('../design/engine.js') : WorkflowLab;
  const version = 'world-lab/evidence-1',
    fmt = (v, d = 6) => I.pretty(v, d);
  const NA = 6.02214076e23,
    R = NA * 1.380649e-23,
    T = 298.15;
  const sources = {
    codata: P.sources.nist,
    ion: P.sources.hydrogen,
    h2: [
      'NIST · H₂ 光谱常数',
      'https://webbook.nist.gov/cgi/cbook.cgi?ID=C1333740&Mask=1000#Diatomic',
    ],
    heat: ['NIST-JANAF · H₂', 'https://janaf.nist.gov/tables/H-050.html'],
    liquid: [
      'Morrison 与 Billett，1952 · IUPAC 汇编第 25 页',
      'https://srdata.nist.gov/solubility/IUPAC/SDS-5-6/SDS-5-6.pdf#page=25',
    ],
    water: ['NIST · 水的摩尔质量', 'https://webbook.nist.gov/cgi/cbook.cgi?ID=C7732185&Units=SI'],
    henry: [
      'NIST · 氢气的亨利常数',
      'https://webbook.nist.gov/cgi/cbook.cgi?ID=C1333740&Mask=27BF#Solubility',
    ],
    gas: [
      'OpenStax · 理想气体',
      'https://openstax.org/books/chemistry-2e/pages/9-2-relating-pressure-volume-amount-and-temperature-the-ideal-gas-law',
    ],
    density: ['美国标准局 · 表 3', I.refs.gasH2.url],
    rate: [
      'OpenStax · 积分速率方程',
      'https://openstax.org/books/chemistry-2e/pages/12-4-integrated-rate-laws',
    ],
    rx: [
      'OpenStax · 反应分类',
      'https://openstax.org/books/chemistry-2e/pages/4-2-classifying-chemical-reactions',
    ],
    ph: ['OpenStax · pH 与 pOH', 'https://openstax.org/books/chemistry-2e/pages/14-2-ph-and-poh'],
    yield: [
      'OpenStax · 反应产量',
      'https://openstax.org/books/chemistry-2e/pages/4-4-reaction-yields',
    ],
  };
  let baseline;
  function h2() {
    if (!baseline) {
      const report = E.run(S.presets[0]);
      baseline = M.molecule(report, [null, null], {});
    }
    return baseline;
  }
  // Use the existing material transformations for every cell, including the parameter scan.
  function experiment(n = 20, v = 1.36, ratio = 1.25, water = 0.5) {
    const gas = M.transform(h2(), 'gas', n);
    const cell = M.transform(gas, 'cell', v);
    const physics = M.transform(cell, 'physics', ratio);
    const solution = M.transform(physics, 'solution', water);
    return { gas, cell, physics, solution };
  }
  const settings = [
    [1, 5, 20, 33.3, 40],
    [0.5, 0.75, 1.36, 2, 3],
    [0.5, 0.8, 1, 1.25, 2],
    [0.05, 0.2, 0.5, 1, 2],
  ];
  function scan(i) {
    if (!Number.isInteger(i) || i < 1 || i > 625) throw new RangeError('序号应在 1 到 625 之间');
    const [n, v, ratio, water] = settings.map(
      (values, j) => values[Math.floor((i - 1) / 5 ** (3 - j)) % 5],
    );
    const { gas, cell, physics, solution } = experiment(n, v, ratio, water);
    const p1 = cell.state.pressure,
      p2 = physics.state.pressure,
      peq = solution.metrics[3].value;
    const dissolved = solution.state.n * 1000,
      remaining = solution.state.remainingGas * 1000;
    const chemResidual = dissolved + remaining - n,
      physicalResidual = p1 * v - p2 * physics.state.volume;
    const balance = Math.abs(chemResidual) / n,
      constant = Math.abs(physicalResidual) / (p1 * v);
    const gasResidual = Math.abs((remaining * R * T) / (1000 * peq * v * ratio) - 1);
    const lawResidual = Math.abs(
      dissolved / (1000 * water * solution.comparison.reference * (peq / 100)) - 1,
    );
    const residual = Math.max(balance, constant, gasResidual, lawResidual);
    const pass =
      [gas, cell, physics, solution].every((x) => x.checks.every((y) => y.ok)) &&
      residual <= 1e-10 &&
      peq > 0 &&
      peq < p2 &&
      remaining > 0 &&
      dissolved > 0;
    return {
      i,
      n,
      v,
      ratio,
      water,
      p1,
      p2,
      peq,
      dissolved,
      remaining,
      chemResidual,
      physicalResidual,
      gasResidual,
      lawResidual,
      residual,
      pass,
    };
  }
  let rows, thermal;
  function grid() {
    return (rows ??= Array.from({ length: 625 }, (_, i) => scan(i + 1)));
  }
  function holdout() {
    if (thermal) return thermal;
    const spec = I.presets.thermal;
    const temperatures = [...spec.rows.map((r) => r.x), spec.x]
      .filter((t) => spec.lo < t && t < spec.hi)
      .sort((a, b) => a - b);
    thermal = temperatures.map((x) => {
      const r = I.run({ ...spec, x });
      const train = r.train.map((p) => p.x);
      if (train.includes(x) || train.includes(800)) throw new Error('发现目标行泄漏');
      return {
        x,
        train,
        steps: r.trace.map((t) => t.x),
        fields: r.findings.map((f) => ({
          label: f.label,
          prior: f.prior,
          value: f.predicted,
          reference: f.reference.value,
          error: f.percent,
        })),
      };
    });
    return thermal;
  }
  // Convert the compiled experimental mole fraction to micromoles per kilogram of solvent.
  const literatureX = 1.427e-5,
    waterKgPerMol = 0.0180153;
  const litSol = (1e6 * literatureX) / (1 - literatureX) / waterKgPerMol;
  const kH = () => experiment().solution.comparison.reference;
  const list = [];
  const line = (name, unit, min, max, step, initial) => ({ name, unit, min, max, step, initial });
  function add(id, title, kind, question, control, metric, unit, refs, solve) {
    list.push({ id, title, kind, question, control, metric, unit, refs, solve });
  }
  const result = (value, observations, effect, formula, why, test, extras = {}) => ({
    value,
    observations,
    effect,
    formula,
    why,
    test,
    ...extras,
  });
  const peer = (ref, label = '文献值') => ({ ref, refLabel: label });
  const pct = (value, ref) => ((value - ref) / Math.abs(ref)) * 100;
  const signed = (v) => (v > 0 ? '+' : '') + fmt(v, 5);
  const row = (name, value, unit = '', digits = 6) => [
    name,
    typeof value === 'number' ? fmt(value, digits) : value,
    unit,
  ];
  for (const [key, id, name, side] of [
    ['e', 'P01', '电子', '逆电场方向'],
    ['p', 'P02', '质子', '沿电场方向'],
  ]) {
    const q = P.value(key, 'chargeC'),
      m = P.value(key, 'massKg'),
      std = P.value(key, 'chargeMass');
    add(
      id,
      name + '荷质比',
      '常数换算',
      `保持电荷不变，${name}的质量加倍会怎样？`,
      line('静止质量倍率', '×', 0.5, 2, 0.05, 1),
      '荷质比',
      'C/kg',
      ['codata'],
      (x) => {
        const v = q / (m * x),
          a = v * 1;
        return result(
          v,
          [row('电荷', q, 'C', 10), row('静止质量', m * x, 'kg', 11), row('初始加速度', a, 'm/s²')],
          `在 1 V/m 匀强电场中，静止的${name}${x === 1 ? '' : '变体'}开始${side}加速。加速度大小为标准值的 ${fmt(1 / x)} 倍。`,
          'q/m = 电荷 ÷ (基准质量 × 倍率)　·　a = (q/m) E',
          x === 1
            ? '电荷与质量取自同一套推荐常数。微小差值主要反映表格的舍入精度，只能核对换算。'
            : '电荷符号决定方向。惯性越大，相同电场给出的加速度越小。倍率偏离 1 后属于假设粒子。',
          '把倍率调到 2。方向保持不变，加速度应减半。再对照另一个粒子的方向。',
          peer(std, x === 1 ? '同源推荐值' : '标准粒子'),
        );
      },
    );
  }
  add(
    'P03',
    '电荷守恒',
    '守恒检查',
    '电子离开氢原子后，电荷去了哪里？',
    line('移出的电子数', '个', 0, 1, 1, 1),
    '剩余部分电荷',
    'e',
    ['codata'],
    (x) =>
      result(
        x,
        [
          row('移出部分', -x || 0, 'e'),
          row('总电荷', 0, 'e'),
          row('剩余组成', x ? '1 p⁺' : '1 p⁺ + 1 e⁻'),
        ],
        x
          ? '剩余部分带一个正电荷，移出的电子带一个负电荷。两者合计为零。'
          : '质子和电子都在系统内，两项电荷相消。',
        'Q总/e = [1 − (1 − n)] − n = 0',
        '局部带电与整体守恒可以同时成立。这个操作只改变计数边界，没有计算电离所需的能量。',
        '在 0 和 1 之间切换，比较剩余部分的电荷与整个系统的电荷。',
      ),
  );
  const atom = P.hydrogen(),
    me = P.value('e', 'massKg'),
    mp = P.value('p', 'massKg');
  add(
    'P04',
    '氢原子电离能',
    '数值对照',
    '考虑原子核的运动，会怎样改变估算的电离能？',
    line('核质量倍率', '×', 0.5, 3, 0.05, 1),
    '电离能',
    'eV',
    ['ion', 'codata'],
    (x) => {
      const scale = (mp * x) / (mp * x + me),
        value = x === 1 ? atom.ionizationEv : 13.60569312299 * scale;
      return result(
        value,
        [
          row('约化质量 / 电子质量', scale, '', 8),
          row('与氢相差', (value - atom.referenceEv) * 1000, 'meV'),
        ],
        `模型给出的电离阈值为 ${fmt(value, 10)} eV。${x === 1 ? '它略低于孤立氢原子的参考值。' : '当前核质量已改变，普通氢只作比较。'}`,
        'μ = mₑM/(mₑ + M)　·　E = 13.60569312299 × μ/mₑ',
        '有限核质量使约化质量小于电子质量。模型仍略去了精细结构、辐射等修正，单个偏差不足以确定各项贡献。',
        '增大核质量，让估计值趋近无限重核极限。只有倍率 1 对应标准氕。',
        peer(atom.referenceEv, '氢原子参考'),
      );
    },
  );
  add(
    'P05',
    '氢分子谐振波数',
    '数值对照',
    '势阱更陡，分子振动的特征波数会如何变化？',
    line('相互作用强度', '×', 0.4, 1.6, 0.01, 1),
    '谐振波数',
    'cm⁻¹',
    ['h2'],
    (x) => {
      const m = h2().comparison,
        v = m.calculated * Math.sqrt(x);
      return result(
        v,
        [
          row('与参考差', v - m.reference, 'cm⁻¹'),
          row('校准键长', H.EQUILIBRIUM, 'Å'),
          row('周期', 1 / (v * 2.99792458e-5), 'fs'),
        ],
        `势能模型的谐振波数比光谱常数${v > m.reference ? '高' : '低'} ${fmt(Math.abs(pct(v, m.reference)), 4)}%。${x === 1 ? '默认设置下振动偏慢。' : '这是改变相互作用后的对照。'}`,
        '波数 ∝ √(势阱曲率 / 约化质量)　·　当前波数 = 基线波数 × √强度',
        '平衡距离已用参考值设定。即使势阱最低点位置吻合，附近的曲率仍有偏差。谐振常数也不能直接当作实际跃迁的谱峰。',
        '试把强度改为 1.08。用这一项调参后，应另选独立的谱线或能级检验模型。',
        peer(m.reference, 'NIST 光谱常数'),
      );
    },
  );
  add(
    'P06',
    '氢气密度',
    '数值对照',
    '同压下升温，一升氢气的质量如何变化？',
    line('温度', 'K', 243.15, 343.15, 1, 273.15),
    '密度',
    'g/L',
    ['density', 'gas'],
    (x) => {
      const m = experiment().gas.comparison,
        v = (m.calculated * 273.15) / x;
      return result(
        v,
        [row('压强', 101.325, 'kPa'), row('1 L 气体质量', v * 1000, 'mg')],
        `在 ${fmt(x)} K，1 L 氢气的估算质量为 ${fmt(v * 1000)} mg。${x === 273.15 ? '可与标准升的历史数据比较。' : '温度与参考表不同，停止误差评分。'}`,
        'ρ = pM / (RT)　·　p = 101.325 kPa',
        '在相同压强下，温度越高，单位体积内的分子数越少。模型采用纯氕组成及理想气体近似，历史表对应普通氢气。',
        '调回 273.15 K 对照。比较温度变化时同时保持压强和物质组成不变。',
        x === 273.15 ? peer(m.reference, '历史标准升') : {},
      );
    },
  );
  const volume = line('初始容积', 'L', 0.5, 3, 0.01, 1.36);
  add(
    'P07',
    '理想气体状态方程',
    '公式自检',
    '20 mmol 氢气装入不同体积的气室，压力表会怎样读数？',
    volume,
    '绝对压强',
    'kPa',
    ['gas'],
    (v) => {
      const { cell } = experiment(20, v);
      const s = cell.state;
      return result(
        s.pressure,
        [row('温度', T, 'K'), row('反算气体量', ((s.pressure * v) / (R * T)) * 1000, 'mmol')],
        `将气相空间设为 ${fmt(v)} L，计算得到压力表绝对读数 ${fmt(s.pressure)} kPa。`,
        'P = nRT / V　·　n = 0.020 mol',
        '在温度和气体总量不变时，容积越小，压强越大。由结果反算得到原物质的量，说明单位与公式一致。尚无实测压力。',
        '从 1 L 改为 2 L，核对压强与体积的乘积。',
      );
    },
  );
  add(
    'P08',
    '等温变容',
    '公式自检',
    '容积扩大四分之一，压强也下降四分之一吗？',
    line('体积倍率', '×', 0.5, 2, 0.01, 1.25),
    '末态压强',
    'kPa',
    ['gas'],
    (k) => {
      const { cell, physics } = experiment(20, 1.36, k);
      const s = physics.state;
      return result(
        s.pressure,
        [
          row('初始压强', cell.state.pressure, 'kPa'),
          row('末态容积', s.volume, 'L'),
          row('气体做功', physics.metrics.at(-1).value, 'J'),
        ],
        `压强变为原来的 ${fmt(100 / k)}%。${k === 1 ? '容积不变，没有体积功。' : k > 1 ? '气体膨胀，对外做正功。' : '压缩时外界对气体做功。'}`,
        'P₂ = P₁ / 倍率　·　W = nRT ln(V₂/V₁)',
        `在 ${T} K 的可逆等温近似下，初末态 PV 均为 ${fmt(s.pressure * s.volume)} kPa·L。体积和压强成反比。`,
        '依次试 0.8 和 1.25，比较做功的符号与绝对值。',
      );
    },
  );
  add(
    'P09',
    '气体物质的量守恒',
    '守恒检查',
    '把气样复制成宏观数量，再变容，分子数会改变吗？',
    line('样本量', 'mmol', 1, 40, 0.5, 20),
    '分子数',
    '个',
    ['gas', 'codata'],
    (n) => {
      const { gas, physics } = experiment(n);
      const s = physics.state;
      return result(
        gas.metrics[1].value,
        [
          row('质量', gas.metrics[0].value, 'mg'),
          row('变容后反算', ((s.pressure * s.volume) / (R * T)) * 1000, 'mmol'),
        ],
        `气室从 1.36 L 变至 1.70 L，仍有 ${fmt(n)} mmol 氢气。密度随体积改变。`,
        'N = nNₐ　·　n₂ = P₂V₂/(RT)',
        '物质的量决定分子总数。封闭、无反应的气室仅改变体积，分子总数保持不变。放大操作指定了总量，无法由单个分子凭空产生物质。',
        '把初始气量减半，检查压强、分子数和质量是否都减半。',
      );
    },
  );
  add(
    'C01',
    '氢原子组成与电中性',
    '组成检查',
    '只看净电荷，能认出一颗氢原子吗？',
    line('质子与电子对数', '对', 1, 5, 1, 1),
    '粒子总数',
    '个',
    ['ion', 'codata'],
    (n) =>
      result(
        n * 2,
        [
          row('质子数', n),
          row('电子数', n),
          row('净电荷', n * (P.value('p', 'chargeC') + P.value('e', 'chargeC')), 'C'),
        ],
        n === 1
          ? '一颗质子和一颗电子满足中性氕的组成条件。'
          : '系统仍然中性，但这批粒子无法当作单颗氕原子收录。',
        'Q = Nₚe − Nₑe　·　单颗氕另需 Nₚ = Nₑ = 1',
        '计数决定组成和总电荷。是否形成束缚态还需要能量与状态信息，本版氢原子制备采用规则判断。',
        '把对数增至 2，观察净电荷仍为零。再进入双氢实验检查两颗 H 的运动。',
      ),
  );
  add(
    'C02',
    '氢分子持续束缚',
    '轨迹判定',
    '两颗 H 相遇后会留下分子吗？',
    line('第一颗 H 初速', 'Å/fs', 0.05, 0.35, 0.0025, 0.085),
    '末帧核间距',
    'Å',
    ['h2'],
    (speed) => {
      const s = H.preset('B');
      s.a[0].vx = speed;
      const r = H.simulate(s),
        last = r.points.at(-1),
        tail = r.points.slice(-81);
      const verdict = H.titles[r.result];
      return result(
        last.r,
        [
          row('轨迹判定', verdict),
          row('末段最大间距', Math.max(...tail.map((p) => p.r)), 'Å'),
          row('末段最高能量', Math.max(...tail.map((p) => p.energy)), 'eV'),
        ],
        `${verdict}。${r.result === 'bound' ? '最后 8 fs 的 81 个采样点同时满足两项条件，可收录 H₂。' : r.result === 'scattered' ? '两核再次远离，不能收录 H₂。' : '40 fs 内未获得持续束缚证据，保留未定状态。'}`,
        '末段各点同时满足 r < 1.9 Å 且 E相对 < −0.01 eV',
        '第二颗 H 的初速固定为 −0.085 Å/fs。入射能量和耗散共同影响结局。短暂靠近不足以通过束缚检查。双体势只描述简化的相对运动。',
        '比较 0.085、0.2375 和 0.300 Å/fs。逐个查看末段的距离与能量，不能只凭末帧距离判定。',
        { trajectory: r.points.map((p) => [p.t, p.r]), outcome: r.result },
      );
    },
  );
  add(
    'C03',
    '气液两相物质守恒',
    '守恒检查',
    '在同一气室加入更多水，氢气分到哪里？',
    line('水的质量', 'kg', 0.05, 2, 0.01, 0.5),
    '水中氢气量',
    'mmol',
    ['henry', 'gas'],
    (water) => {
      const { physics, solution } = experiment(20, 1.36, 1.25, water);
      const aq = solution.state.n * 1000,
        gas = solution.state.remainingGas * 1000;
      return result(
        aq,
        [
          row('余气量', gas, 'mmol'),
          row('合计', aq + gas, 'mmol'),
          row('平衡分压', solution.metrics[3].value, 'kPa'),
        ],
        `水中占总量的 ${fmt((aq / 20) * 100)}%，氢分压从 ${fmt(physics.state.pressure)} 降至 ${fmt(solution.metrics[3].value)} kPa。`,
        'n总 = pV/(RT) + kH p m水　·　两项使用一致的压强单位',
        '固定气相容积 1.70 L，气液共享有限的 20 mmol 氢。更多水能容纳更多氢，剩余气体分压同时降低。模型忽略水蒸气。',
        '把水量翻倍，核对两相合计和分压。溶解量通常小于原先的两倍。',
      );
    },
  );
  add(
    'C04',
    '亨利定律',
    '公式自检',
    '固定温度，仅改变氢分压，溶解浓度会怎样变化？',
    line('氢分压', 'kPa', 10, 150, 0.5, 100),
    '质量摩尔浓度',
    'μmol/kg',
    ['henry'],
    (p) => {
      const k = kH(),
        b = ((k * p) / 100) * 1e6;
      return result(
        b,
        [row('温度', T, 'K'), row('氢分压', p / 100, 'bar'), row('参考系数', k, 'mol/(kg·bar)')],
        `设外界维持氢分压 ${fmt(p)} kPa，每千克水的平衡溶解量为 ${fmt(b)} μmol。`,
        'b = kH × p　·　1 bar = 100 kPa',
        '在稀溶液近似和给定温度下，氢分压加倍，浓度加倍。系数直接来自参考表，此例检验单位和比例关系。',
        '从 50 kPa 调到 100 kPa，再看下一个案例如何引入实验表值。',
      );
    },
  );
  add(
    'C05',
    '溶解度实测对照',
    '文献对照',
    '相同温度与氢分压下，公式与历史实验相差多少？',
    line('氢分压', 'kPa', 96.325, 106.325, 0.125, 101.325),
    '质量摩尔浓度',
    'μmol/kg',
    ['liquid', 'henry', 'water'],
    (p) => {
      const b = kH() * p * 1e4,
        same = Math.abs(p - 101.325) < 1e-8;
      return result(
        b,
        [
          row('温度', T, 'K'),
          row('文献摩尔分数', same ? literatureX : '条件不同'),
          row('每千克水含氢', (b * 2.01565) / 1000, 'mg'),
        ],
        same
          ? `模型比 Morrison 与 Billett 1952 年数据的换算值低 ${fmt(litSol - b, 4)} μmol/kg，约 ${fmt(Math.abs(pct(b, litSol)), 4)}%。`
          : '该文献对照点的氢分压是 101.325 kPa。当前只展示公式估计，未沿用该点的误差。',
        '文献换算 b = x / [(1 − x) M水]　·　模型 b = kH × p',
        'IUPAC 汇编给出 x = 1.427×10⁻⁵，水的摩尔质量取 0.0180153 kg/mol。对照值由实验资料换算。推荐系数可能采用过同源测量，无法宣称独立盲测。此处氢分压与 C03 的密闭气室不同。',
        '调回 101.325 kPa 恢复对照。下一步应另取未参与系数拟合且附有测量不确定度的实验系列。',
        same ? peer(litSol, '文献换算') : {},
      );
    },
  );
  add(
    'C06',
    '键拉伸与解离近似',
    '有效势示例',
    '拉开两个原子时，势能和作用方向如何变化？',
    line('核间距', 'Å', 0.45, 4.5, 0.01, 1.25),
    '相对势能',
    'eV',
    ['h2'],
    (r) => {
      const u = H.potential(r),
        base = H.potential(H.EQUILIBRIUM);
      return result(
        u,
        [
          row('平衡间距', H.EQUILIBRIUM, 'Å'),
          row('较势阱底升高', u - base, 'eV'),
          row(
            '力的方向',
            Math.abs(r - H.EQUILIBRIUM) < 1e-8
              ? '平衡'
              : r > H.EQUILIBRIUM
                ? '相互吸引'
                : '相互排斥',
          ),
        ],
        r < H.EQUILIBRIUM
          ? '两核靠得过近，排斥使势能上升。'
          : '拉开两核会抬高势能，远距离下势能趋近于零。仅凭距离不能判定断键。',
        'U(r) = D [z² − 2z]　·　z = exp[−a(r − rₑ)]',
        '这里直接采样三维双氢求解器的 Morse 势。势阱深度和宽度来自模型设定。没有计算电子轨道重排、反应路径或真实断键速率。',
        '对照 C02 的轨迹与能量。在相同间距下改变相对速度，结局可能不同。',
      );
    },
  );
  add(
    'C07',
    '一级反应速率',
    '假设示例',
    '给定一级速率常数，反应物随时间如何减少？',
    line('经过时间', 's', 0, 50, 0.5, 10),
    '剩余浓度',
    'mmol/L',
    ['rate'],
    (t) => {
      const k = 0.1,
        a = 10 * Math.exp(-k * t);
      return result(
        a,
        [
          row('剩余比例', a * 10, '%'),
          row('瞬时消耗速率', a * k, 'mmol/(L·s)'),
          row('半衰期', Math.LN2 / k, 's'),
        ],
        `${fmt(t)} 秒后，假设物质 A 剩下 ${fmt(a)} mmol/L。浓度降低后，每秒消耗量随之减少。`,
        '[A] = [A]₀ exp(−kt)　·　v = k[A]',
        '仅演示 A → B 的一阶模型。初值 10 mmol/L、k = 0.10 s⁻¹ 均为人为输入。该速率不属于氢气反应。',
        '比较 0、10、20 秒的结果，检查连续两个十秒内的剩余比例。真实物质需要实测速率序列。',
      );
    },
  );
  add(
    'C08a',
    '氧化还原与电子转移',
    '计量示例',
    '同一反应中失去与得到的电子数如何核对？',
    line('反应进度', 'mmol', 0, 1, 0.01, 0.5),
    '电子转移量',
    'mmol',
    ['rx'],
    (t) =>
      result(
        2 * t,
        [row('Zn²⁺ 增量', t, 'mmol'), row('Cu²⁺ 余量', 1 - t, 'mmol'), row('电子收支', 0, 'mmol')],
        `起初含锌单质和铜离子各 1 mmol。当前 ${fmt(t)} mmol 锌被氧化，${fmt(t)} mmol 铜离子被还原。`,
        'Zn → Zn²⁺ + 2e⁻　·　Cu²⁺ + 2e⁻ → Cu',
        '两条给定半反应转移相同数量的电子。相加后电子抵消，净电荷保持不变。这里没有预测反应能否自发进行。',
        '改变反应进度，核对电子转移量始终为消耗铜离子量的两倍。',
      ),
  );
  add(
    'C08b',
    '酸碱与 pH',
    '理想溶液示例',
    '酸碱接近等量时，为什么 pH 会快速变化？',
    line('净强酸当量浓度', 'mmol/L', -1, 1, 0.01, 0.1),
    'pH',
    '',
    ['ph'],
    (x) => {
      const c = x / 1000,
        kw = 1e-14,
        d = Math.hypot(c, 2e-7);
      const h = c >= 0 ? (d + c) / 2 : (2 * kw) / (d - c),
        ph = -Math.log10(h);
      return result(
        ph,
        [
          row('水合氢离子', h, 'mol/L'),
          row('氢氧根离子', kw / h, 'mol/L'),
          row('判定', x === 0 ? '中性' : x > 0 ? '酸性' : '碱性'),
        ],
        `正值表示强酸过量，负值表示强碱过量。此时理想溶液的 pH 为 ${fmt(ph)}。`,
        '[H⁺] − [OH⁻] = c　·　[H⁺][OH⁻] = 10⁻¹⁴　·　pH ≈ −log₁₀[H⁺]',
        '假设 25 °C、完全解离、理想稀溶液。保留水的自解离，故净当量为零时仍有有限的离子浓度。未处理缓冲剂或活度修正。',
        '比较 −0.1、0、+0.1 mmol/L，观察三者的 pH。',
      );
    },
  );
  add(
    'C09',
    '多元素产物与限量',
    '给定反应示例',
    '已知沉淀反应时，增加一种原料能否一直增加产量？',
    line('碳酸钠投料量', 'mmol', 0, 2, 0.05, 1.5),
    '理论 CaCO₃ 量',
    'mmol',
    ['rx', 'yield'],
    (x) => {
      const a = Math.min(1, x);
      return result(
        a,
        [
          row('Ca²⁺ 余量', 1 - a, 'mmol'),
          row('CO₃²⁻ 余量', x - a, 'mmol'),
          row('NaCl 当量', 2 * a, 'mmol'),
        ],
        `固定 1 mmol 氯化钙，最多形成 ${fmt(a)} mmol 碳酸钙。${x > 1 ? '钙离子已用尽，继续增加碳酸钠不再提高上限。' : x < 1 ? '此时碳酸根限制产量。' : '两者恰好按化学计量配比。'}`,
        'CaCl₂ + Na₂CO₃ → CaCO₃↓ + 2NaCl',
        '由配平后的反应物系数确定上限。反应式和产物已经指定，未以电子结构发现新反应，也没有计算溶度积、收率和杂质。',
        '把碳酸钠从 0.5 调至 1.5 mmol，找出理论产量开始出现平台的点。',
      );
    },
  );
  for (const [j, id] of [
    [0, 'A01'],
    [1, 'A02'],
  ]) {
    const field = I.presets.thermal.fields[j],
      control = line('留出温度', 'K', 300, 1500, 1, 800);
    control.values = I.presets.thermal.rows
      .map((t) => t.x)
      .concat([800])
      .filter((x) => x > 250 && x < 1600)
      .sort((a, b) => a - b);
    add(
      id,
      field.label + '预测',
      '同表留出',
      `不读取目标行，能推测氢气的${field.label}吗？`,
      control,
      field.label,
      field.unit,
      ['heat'],
      (x) => {
        const data = holdout(),
          all = data.map((d) => d.fields[j]),
          t = data.find((t) => t.x === x),
          f = t.fields[j];
        const a = all.map((p) => Math.abs(p.error)),
          mean = a.reduce((p, q) => p + q) / a.length,
          worst = Math.max(...a),
          maxAt = data[a.indexOf(worst)].x;
        return result(
          f.value,
          [
            row('初始预测', f.prior, field.unit),
            row('平均绝对相对误差', mean, '%'),
            row('最大绝对相对误差', worst, '%'),
          ],
          `${x} K 的目标值已留出。模型依次补读 ${t.steps.join('、')} K，预测从 ${fmt(f.prior, 7)} 变为 ${fmt(f.value, 7)} ${field.unit}。`,
          '4 个初始点 + 5 轮主动选点　·　相对差 = (预测 − 参考) / |参考|',
          `采用标准压强 0.1 MPa 的氢气表。原始样本池一直排除 800 K，当前目标也从拟合中排除。15 个点中最大偏差出现在 ${maxAt} K。这里只检验区间内插值。`,
          `切到 ${x === 700 ? 800 : 700} K，对比误差。若要判断能否迁移，需另找物质或独立来源。`,
          { ...peer(f.reference, '留出表值'), training: t.train, mean, worst, maxAt },
        );
      },
    );
  }
  add(
    'X01',
    '625 组参数扫描',
    '组合自检',
    '改变气量、容积、变容倍率和水量，守恒关系还能保持吗？',
    line('组合编号', '', 1, 625, 1, 318),
    '溶解量',
    'mmol',
    ['gas', 'henry'],
    (i) => {
      const data = grid(),
        p = data[i - 1],
        passed = data.filter((t) => t.pass).length;
      return result(
        p.dissolved,
        [
          row('余气量', p.remaining, 'mmol'),
          row('平衡分压', p.peq, 'kPa'),
          row('全部通过数', `${passed} / ${data.length}`),
        ],
        `第 ${i} 组取 ${p.n} mmol、${p.v} L、${p.ratio} 倍、${p.water} kg 水。初压 ${fmt(p.p1)} kPa，变容后 ${fmt(p.p2)} kPa。${p.pass ? '各项自检通过。' : '出现超限或物性检查失败。'}`,
        '5⁴ = 625　·　检查 PV、气液总量、平衡气相状态方程和亨利关系',
        `统一在 ${T} K 计算。当前四项最大相对残差 ${fmt(p.residual, 4)}，容差 10⁻¹⁰。扫描同时检查溶解后分压下降与两相含量为正。最大残差受浮点舍入影响。`,
        '比较相邻水量或筛选不同初始体积。625 行来自程序求解，不能当作 625 次现实测量。',
        { scan: p, passed },
      );
    },
  );
  const choice = (id) => {
    const item = list.find((c) => c.id === id);
    if (!item) throw new RangeError('没有该项案例');
    return item;
  };
  function solve(id, input) {
    const c = choice(id),
      { min, max, values, initial } = c.control,
      x = input ?? initial;
    if (
      !Number.isFinite(x) ||
      x < min ||
      x > max ||
      (values && !values.includes(x)) ||
      (['P03', 'C01', 'X01'].includes(id) && !Number.isInteger(x))
    )
      throw new RangeError('输入超出案例范围');
    const r = c.solve(x);
    if (!Number.isFinite(r.value)) throw new RangeError('没有有限结果');
    return {
      id,
      x,
      ...r,
      ...(r.ref != null
        ? { delta: r.value - r.ref, percent: r.ref === 0 ? null : pct(r.value, r.ref) }
        : {}),
    };
  }
  function describe(id, x) {
    const c = choice(id),
      r = solve(id, x);
    return [
      `## ${id} · ${c.title}`,
      '',
      `**${c.kind}**　${c.question}`,
      '',
      `输入为${c.control.name} ${fmt(r.x, 9)} ${c.control.unit}。${c.metric}为 ${fmt(r.value, 11)} ${c.unit}。`,
      ...(r.ref != null
        ? [`${r.refLabel} ${fmt(r.ref, 12)} ${c.unit}，相对差 ${signed(r.percent)}%。`]
        : []),
      '',
      r.observations.map((a) => a.join(' ').trim()).join('　·　'),
      '',
      `**可观测变化**　${r.effect}`,
      '',
      `**计算依据**　${r.formula}`,
      '',
      `**分析与范围**　${r.why}`,
      '',
      `**下一次验证**　${r.test}`,
      '',
      c.refs.map((k) => `[${sources[k][0]}](${sources[k][1]})`).join('　·　'),
    ].join('\n');
  }
  function csvRows(key) {
    if (key === 'X01')
      return [
        [
          '组号',
          '气体 mmol',
          '起始 L',
          '体积倍率',
          '水 kg',
          '初压 kPa',
          '末压 kPa',
          '氢平衡分压 kPa',
          '溶解 mmol',
          '余气 mmol',
          '总量残差 mmol',
          'PV 残差 kPa L',
          '气相相对残差',
          '亨利相对残差',
          '最大相对残差',
          '内部检查',
        ],
        ...grid().map((p) => [
          p.i,
          p.n,
          p.v,
          p.ratio,
          p.water,
          p.p1,
          p.p2,
          p.peq,
          p.dissolved,
          p.remaining,
          p.chemResidual,
          p.physicalResidual,
          p.gasResidual,
          p.lawResidual,
          p.residual,
          p.pass ? '通过' : '需复查',
        ]),
      ];
    return [
      [
        '温度 K',
        '热容预测 J/(mol·K)',
        '热容参考',
        '热容相对差 %',
        '熵预测 J/(mol·K)',
        '熵参考',
        '熵相对差 %',
        '实际训练温度 K',
        '新增选点 K',
      ],
      ...holdout().map((t) => [
        t.x,
        ...t.fields.flatMap((f) => [f.value, f.reference, f.error]),
        t.train.join(' / '),
        t.steps.join(' / '),
      ]),
    ];
  }
  return {
    list,
    version,
    sources,
    solve,
    choice,
    describe,
    experiment,
    grid,
    holdout,
    settings,
    csvRows,
    scan,
    fmt,
    signed,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Casebook;
