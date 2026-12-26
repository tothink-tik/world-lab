'use strict';
// All transformations are non-destructive. A sample is a reusable recipe, not a stock balance.
const Materials = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const P = node ? require('./particles.js') : ParticlePhysics;
  const NA = 6.02214076e23,
    R = NA * 1.380649e-23,
    roomTemperature = 298.15,
    evKg = P.value('p', 'chargeC') / 299792458 ** 2;
  const law = [
    '理想气体定律',
    'https://openstax.org/books/chemistry-2e/pages/9-2-relating-pressure-volume-amount-and-temperature-the-ideal-gas-law',
  ];
  const density = [
    '美国标准局 · 表中氢气密度',
    'https://www.govinfo.gov/content/pkg/GOVPUB-C13-c9d934023648513856b130d4004ac597/pdf/GOVPUB-C13-c9d934023648513856b130d4004ac597.pdf#page=48',
  ];
  const solubility = [
    'NIST · 氢气在水中的亨利常数',
    'https://webbook.nist.gov/cgi/cbook.cgi?ID=C1333740&Mask=27BF#Solubility',
  ];
  const diffusion = [
    'OpenStax · 被动运输',
    'https://openstax.org/books/concepts-biology/pages/3-5-passive-transport',
  ];
  const stages = {
    gas: {
      from: ['molecule'],
      name: '批量生成气样',
      parameter: '物质的量',
      unit: 'mmol',
      min: 1,
      max: 40,
      step: 0.1,
      start: 20,
    },
    cell: {
      from: ['gas'],
      name: '制作密闭气室',
      parameter: '气室容积',
      unit: 'L',
      min: 0.5,
      max: 60,
      step: 0.01,
      start: 1,
    },
    physics: {
      from: ['cell'],
      name: '物理 · 等温变容',
      parameter: '体积倍率',
      unit: '×',
      min: 0.5,
      max: 2,
      step: 0.01,
      start: 1.25,
    },
    solution: {
      from: ['cell', 'physics'],
      name: '化学 · 气液平衡',
      parameter: '水的质量',
      unit: 'kg',
      min: 0.05,
      max: 2,
      step: 0.01,
      start: 0.5,
    },
    membrane: {
      from: ['solution'],
      name: '生物物理 · 双室扩散',
      parameter: '每步交换系数',
      unit: '',
      min: 0.01,
      max: 0.45,
      step: 0.001,
      start: 0.12,
    },
  };
  const next = (kind) => Object.keys(stages).filter((k) => stages[k].from.includes(kind));
  const metric = (label, value, unit = '') => ({ label, value, unit });
  const check = (label, ok) => ({ label, ok });
  const same = (a, b) => Math.abs(a - b) <= 1e-10 * Math.max(Math.abs(a), Math.abs(b), 1e-12);
  const reality = (
    type,
    source,
    reason,
    label = '',
    reference = null,
    calculated = null,
    unit = '',
  ) => ({
    type,
    source,
    reason,
    label,
    reference,
    calculated,
    unit,
    delta: reference === null || calculated === null ? null : calculated - reference,
  });
  const pack = (kind, name, state, metrics, checks, comparison, method) => ({
    kind,
    name,
    state,
    metrics,
    checks,
    comparison,
    method,
  });
  function free(initial) {
    const { objects, index, bzTesla } = initial,
      d = P.observe(objects, index, bzTesla),
      k = d.kind;
    const q = P.value(k, 'chargeC'),
      m = P.particleMass(objects[index]),
      heavy = objects[index].nuclide === 2;
    return {
      ...pack(
        k,
        heavy ? '氘核 D⁺' : P.catalog(k).name,
        { massKg: m, chargeC: q },
        [
          metric('动能', d.kineticEv, 'eV'),
          metric('电荷', q, 'C'),
          metric('静止质量', m, 'kg'),
          metric('自旋投影', d.ms, 'ℏ'),
          metric('势能', d.potentialEv, 'eV'),
          metric('场强', bzTesla, 'T'),
        ],
        [check('点电荷位置有效', !d.overlap), check('速度小于光速', d.speedMps < 299792458)],
        reality(
          '常数核对',
          P.sources.nist,
          heavy
            ? '氘核荷质比由 CODATA 质量与元电荷换算，未作独立核对。'
            : '质量和电荷取自同一套推荐值，荷质比仅用于检验换算。',
          '荷质比',
          heavy ? null : P.value(k, 'chargeMass'),
          q / m,
          'C/kg',
        ),
        '由速度、磁矩与附近的电荷求瞬时状态。',
      ),
      initial,
      observation: d,
      particleReference: P.version,
    };
  }
  function atom(parts, parents) {
    const r = P.hydrogen(parts.find((o) => o.k === 'p')?.nuclide),
      charge = parents.reduce((a, b) => a + b.state.chargeC, 0);
    const massKg = parents.reduce((a, b) => a + b.state.massKg, 0) - r.ionizationEv * evKg;
    const chargeOk =
      parents
        .map((p) => p.kind)
        .sort()
        .join('') === 'ep' && charge === 0;
    if (!chargeOk) throw new RangeError('需要一颗电子与一颗质子');
    return pack(
      'atom',
      '氢原子 H',
      { massKg, charge, parts },
      [
        metric('基态电离能', r.ionizationEv, 'eV'),
        metric('玻尔半径', r.bohrAngstrom, 'Å'),
        metric('净电荷', charge, 'C'),
        metric('静止质量', massKg, 'kg'),
      ],
      [
        check('电荷守恒', chargeOk),
        check('约化质量小于电子质量', r.reducedKg < P.value('e', 'massKg')),
      ],
      reality(
        '参考值',
        P.sources.hydrogen,
        '孤立氢原子的非相对论近似。未计精细结构、辐射和核尺寸等修正。',
        '电离能',
        r.referenceEv,
        r.ionizationEv,
        'eV',
      ),
      '按示意规则组成 H。用电子、质子的约化质量修正玻尔模型，并扣除对应的质量亏损。',
    );
  }
  function molecule(r, atoms, prototype) {
    if (r.simulate?.result !== 'bound' || r.reality?.calculated == null)
      throw new RangeError('尚未获得带现实对照的持续束缚样本');
    const base = P.value('p', 'massKg') + P.value('e', 'massKg') - P.hydrogen().ionizationEv * evKg;
    const masses = atoms.map((a) => a?.state?.massKg ?? base),
      ref = r.reality;
    const molar = masses.reduce((a, b) => a + b, 0) * 1000 * NA;
    return pack(
      'molecule',
      '氢分子 H₂',
      { molar, prototype, custom: ref.state === 'custom', inherited: atoms.map((a) => !!a) },
      [
        metric('谐振波数', ref.calculated, ref.unit),
        metric('末帧核间距', r.simulate.endDistance, 'Å'),
        metric('末帧相对能', r.simulate.endEnergy, 'eV'),
        metric('近似摩尔质量', molar, 'g/mol'),
      ],
      [check('持续束缚', true), check('两份氢原子', masses.length === 2)],
      reality(
        ref.state === 'custom' ? '自定义世界' : '参考值',
        [ref.source, ref.url],
        ref.reason,
        '谐振波数',
        ref.reference,
        ref.calculated,
        ref.unit,
      ),
      '双体模拟验证束缚。摩尔质量取两颗氕原子的质量之和，忽略分子结合能引起的微小质量差。' +
        (atoms.every(Boolean) ? '两份原料均可追溯。' : '有原料来自标准模板或缺少历史记录。'),
    );
  }
  // Direct H2 declarations have no recorded bond history. Reuse only the
  // stoichiometric calculation and mark this separate provenance explicitly.
  function declaredGas(amount, custom = false) {
    const atomMass =
      P.value('p', 'massKg') + P.value('e', 'massKg') - P.hydrogen().ionizationEv * evKg;
    const composition = {
      kind: 'molecule',
      state: { molar: 2 * atomMass * 1000 * NA, custom: !!custom },
      checks: [check('H₂ 的两颗氕原子具有正质量', atomMass > 0)],
    };
    const result = transform(composition, 'gas', amount);
    result.declared = 'H2';
    result.method =
      '依据已指定的 H₂ 气样组成，按两颗氕原子计算近似摩尔质量。N = nNₐ，m = nM。没有可复核的上游成键档案。';
    return result;
  }
  function transform(parent, kind, input, temperature) {
    const spec = stages[kind];
    if (!next(parent.kind).includes(kind) || !parent.checks.every((c) => c.ok))
      throw new RangeError('原料不匹配或检验未通过');
    if (!Number.isFinite(input) || input < spec.min || input > spec.max)
      throw new RangeError(`${spec.parameter}应在 ${spec.min} 到 ${spec.max} 之间`);
    // Only a new cell can set a bath. An isothermal continuation inherits it.
    const T = (kind === 'cell' ? temperature : parent.state.temperature) ?? roomTemperature;
    if (!Number.isFinite(T) || T <= 0 || T > 1e7) throw new RangeError('气室温度无效');
    if (kind === 'solution' && T !== roomTemperature)
      throw new RangeError('水相参考系数只适用于 298.15 K，请先把气样调回该温度');
    const { molar, custom, n, volume, pressure } = parent.state,
      base = { molar, custom };
    const build = (name, extra, metrics, checks, comparison, method) => {
      if (!metrics.every((x) => Number.isFinite(x.value))) throw new RangeError('缺少上游物性数据');
      return {
        ...pack(kind, name, { ...base, ...extra }, metrics, checks, comparison, method),
        parameter: metric(spec.parameter, input, spec.unit),
      };
    };
    if (kind === 'gas') {
      const amount = input / 1000,
        mass = amount * molar,
        count = amount * NA;
      const rho = (molar * 101.325) / (R * 273.15);
      return build(
        '氢气样本',
        { n: amount },
        [
          metric('样本质量', mass * 1000, 'mg'),
          metric('分子数', count),
          metric('物质的量', input, 'mmol'),
          metric('标准条件密度', rho, 'g/L'),
        ],
        [check('质量与物质的量相符', same(mass / molar, count / NA))],
        reality(
          '参考值',
          density,
          '0 °C、1 atm 下的普通氢气。模型假设纯氕和理想气体，忽略同位素丰度及非理想性。',
          '标准条件密度',
          0.08988,
          rho,
          'g/L',
        ),
        '按已保存的 H₂ 模板复制分子，N = nNₐ，m = nM。分子数按统计量表示。',
      );
    }
    if (kind === 'cell' || kind === 'physics') {
      const cell = kind === 'cell',
        v = cell ? input : volume * input,
        p = (n * R * T) / v;
      const expected = cell ? n : pressure * volume,
        actual = cell ? (p * v) / (R * T) : p * v;
      const metrics = [
        metric('压强', p, 'kPa'),
        metric('容积', v, 'L'),
        metric('温度', T, 'K'),
        metric('气体密度', (n * molar) / v, 'g/L'),
      ];
      if (!cell) metrics.push(metric('等温可逆膨胀功', n * R * T * Math.log(input), 'J'));
      return build(
        cell ? '密闭气室' : '等温变容后的气室',
        { n, volume: v, pressure: p, ...(T === roomTemperature ? {} : { temperature: T }) },
        metrics,
        [
          check('气体物质的量守恒', same((p * v) / (R * T), n)),
          check('等温状态方程成立', same(expected, actual)),
        ],
        reality(
          '定律自检',
          law,
          '以理想气体近似进行一致性核对，尚无该气室的独立实测压强。',
          cell ? '反算物质的量' : '压强 × 容积',
          expected,
          actual,
          cell ? 'mol' : 'kPa·L',
        ),
        cell
          ? '用整份气样充满指定容积，P = nRT/V。忽略气室形变。'
          : '固定温度和气体总量，仅改变体积。气体对外做功 W = nRT ln(V₂/V₁)。',
      );
    }
    if (kind === 'solution') {
      const k = 0.00078,
        pBar = n / ((100 * volume) / (R * T) + k * input),
        b = k * pBar;
      const aq = b * input,
        gas = (pBar * 100 * volume) / (R * T);
      return build(
        '含氢水相',
        { n: aq, water: input, b, remainingGas: gas },
        [
          metric('溶解浓度', b * 1e6, 'μmol/kg'),
          metric('溶解量', aq * 1000, 'mmol'),
          metric('余气量', gas * 1000, 'mmol'),
          metric('平衡氢分压', pBar * 100, 'kPa'),
          metric('水相中氢质量', molar * aq * 1000, 'mg'),
        ],
        [
          check('两相总量守恒', same(aq + gas, n)),
          check('溶解后氢分压降低', pBar * 100 < pressure),
        ],
        reality(
          '校准输入',
          solubility,
          '298.15 K 水中的参考系数直接参与计算。浓度需要另用实测数据检验。',
          '亨利常数',
          k,
          null,
          'mol/(kg·bar)',
        ),
        '固定气相容积，在 298.15 K 令气液达到平衡。联立 b = kH·p 和气液总量守恒，忽略水蒸气。仅取水相进入下一级。',
      );
    }
    const { b, water } = parent.state,
      series = [];
    let left = b,
      right = 0;
    for (let step = 0; step <= 12; step++) {
      series.push({ step, leftMicroMolKg: left * 1e6, rightMicroMolKg: right * 1e6 });
      if (step === 12) break;
      const transfer = input * (left - right);
      left -= transfer;
      right += transfer;
    }
    const analytic = 0.5 * b * (1 - (1 - 2 * input) ** 12);
    const out = build(
      '双室扩散结果',
      { n, water, left, right },
      [
        metric('接收侧浓度', right * 1e6, 'μmol/kg'),
        metric('供给侧浓度', left * 1e6, 'μmol/kg'),
        metric('平衡极限', b * 5e5, 'μmol/kg'),
        metric('接收侧氢质量', right * water * molar * 1000, 'mg'),
      ],
      [
        check('双室总量守恒', same((left + right) * water, n)),
        check('浓度差减小', left >= right && left - right < b),
        check('数值迭代与解析式相符', same(analytic, right)),
      ],
      reality(
        '趋势核对',
        diffusion,
        '被动扩散趋向平衡。没有该模型膜的实测数据，交换系数与步数不对应任何具体细胞或真实时长。',
      ),
      '将上一步的水相与等质量的纯水置于理想膜两侧。每步按浓度差转移，连续更新 12 步。',
    );
    return { ...out, series };
  }
  function measure(sample, value, source) {
    if (
      !Number.isFinite(value) ||
      typeof source !== 'string' ||
      !source.trim() ||
      source.length > 120
    )
      throw new RangeError('请填入有限的实测数值和来源');
    const target = sample.metrics[0],
      delta = target.value - value;
    if (!Number.isFinite(delta)) throw new RangeError('差值超出范围');
    return {
      kind: 'measurement',
      name: target.label + '实测对照',
      target,
      reference: value,
      source: source.trim(),
      delta,
      percent: value === 0 ? null : (100 * delta) / value,
    };
  }
  function infer(train, x) {
    if (!Number.isFinite(x) || x < train[0].x || x > train.at(-1).x)
      throw new RangeError('输入超出训练范围');
    const i = Math.max(
      1,
      train.findIndex((p) => p.x >= x),
    );
    const a = train[i - 1],
      b = train[i];
    return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  }
  function train(parent, kind) {
    const { min, parameter, unit } = stages[kind];
    // Preserve the observation grid of archived piecewise-linear/1 models.
    const max = kind === 'cell' ? 3 : stages[kind].max;
    const sample = (i) => {
      const x = i === 16 ? max : min + ((max - min) * i) / 16;
      return { x, y: transform(parent, kind, x).metrics[0].value };
    };
    const train = Array.from({ length: 9 }, (_, i) => sample(2 * i));
    const validation = Array.from({ length: 8 }, (_, i) => {
      const { x, y } = sample(2 * i + 1),
        predicted = infer(train, x);
      return { x, y, predicted, absoluteError: Math.abs(y - predicted) };
    });
    const output = transform(parent, kind, min).metrics[0];
    return {
      kind: 'regression',
      name: stages[kind].name + ' · 训练',
      algorithm: 'piecewise-linear/1',
      operation: kind,
      input: parameter,
      inputUnit: unit,
      output: output.label,
      unit: output.unit,
      train,
      validation,
      mae: validation.reduce((a, p) => a + p.absoluteError, 0) / validation.length,
    };
  }

  return { next, stages, free, atom, molecule, declaredGas, transform, train, infer, measure };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Materials;
