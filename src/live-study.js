'use strict';
// Decide on a calibration experiment using declared apparatus and material
// descriptors only. A grid must be registered before any simulation starts.
const LiveStudy = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics') : LiveDynamics;
  const I = node ? require('./live-inventor') : LiveInventor;
  const P = node ? require('./live-protocol-plan') : LiveProtocolPlan;
  const num = (x) => +x.toFixed(8),
    time = (t) => num(t * D.DT) + ' fs';
  const format = (kind) =>
    ({ hn: 'NH', ho: 'OH' })[kind] || (kind[0] === kind[1] ? kind[0] + '2' : kind).toUpperCase();
  function key(name) {
    const atoms = I.formula(name);
    const kind = atoms.sort().join('');
    if (atoms.length !== 2 || !Object.hasOwn(D.chemistry.channels, kind))
      throw Error('请选择实验室支持的双原子分子');
    return kind;
  }
  function normalize(target, request) {
    const b = target.design?.probe;
    if (!b) throw Error('批量预测需要一条已指定基线与固定载荷的目标实验');
    if (
      !request ||
      Object.keys(request).sort().join(',') !== 'loads,materials' ||
      !Array.isArray(request.materials) ||
      !Array.isArray(request.loads) ||
      !request.materials.length ||
      !request.loads.length ||
      request.materials.length > 10 ||
      request.loads.length > 16
    )
      throw Error('请提供物质和载荷列表，每轮最多 16 组');
    const materials = request.materials.map((x) => {
      if (typeof x !== 'string' || !/^([CHNO]{2}|[CHNO][2₂])$/i.test(x))
        throw Error('请用双原子分子式，例如 NH、CH、H₂');
      return x.replace('₂', '2').toUpperCase();
    });
    const ids = materials.map(key),
      loads = request.loads.slice();
    if (new Set(ids).size !== ids.length || new Set(loads).size !== loads.length)
      throw Error('列表中存在重复物质或载荷');
    if (
      loads.some(
        (x) =>
          !Number.isFinite(x) ||
          x < 1e-6 ||
          x > b.cap ||
          Math.abs(x - b.origin) < 1e-6 ||
          num(x) !== x,
      )
    )
      throw Error('载荷应为不超过上限的正数，最多 8 位小数，并与基线不同');
    if (!ids.includes(key(target.design.conditions[0])) || !loads.includes(b.input))
      throw Error('请将 B 中的物质和固定载荷也列入矩阵，作为主实验');
    if (materials.length * loads.length > 16) throw Error('物质数乘以载荷数不能超过 16');
    return { materials, loads };
  }
  function matrix(training, target, request, policy = {}) {
    const config = normalize(target, request);
    const b = target.design.probe,
      primary = key(target.design.conditions[0]);
    const spring = b.length !== undefined;
    if (training.design?.domain !== 'molecule' || !training.design.conditions?.[0])
      throw Error('跨物质盲测需要用另一种双原子分子作来源');
    const exclude = key(training.design.conditions[0]);
    const tasks = [];
    for (const name of config.materials) {
      const id = key(name);
      if (id === exclude) throw Error('来源物质不得出现在盲测矩阵中');
      for (const load of config.loads) {
        if (id === primary && load === b.input) continue;
        const q =
          '自主制备 ' +
          name +
          '，使用' +
          (spring ? '弹性拉伸器，静长' + b.length + ' Å' : '恒力夹具') +
          '，' +
          (b.attachment ? '制备时长' + time(b.attachment) + '，' : '') +
          '基线' +
          b.driven +
          b.origin +
          ' ' +
          b.unit +
          '，固定' +
          b.driven +
          load +
          ' ' +
          b.unit +
          '，' +
          b.driven +
          '上限' +
          b.cap +
          ' ' +
          b.unit +
          '，预加载' +
          time(b.on) +
          (b.release ? '后卸载' : '') +
          '，成键后第' +
          time(b.total) +
          ' 预测核间距，预测容差' +
          b.tolerance.toFixed(9) +
          ' Å。';
        const next = P.plan(q, policy),
          p = next.design?.probe;
        if (
          !p ||
          p.input !== load ||
          [
            'origin',
            'length',
            'cap',
            'total',
            'on',
            'attachment',
            'release',
            'unit',
            'tolerance',
          ].some((k) => b[k] !== p[k])
        )
          throw Error('批量条件无法无损转换，请检查单位与精度');
        tasks.push(next);
      }
    }
    tasks.push(target);
    return { config, tasks };
  }
  function mechanics(kind) {
    const { mass, channels } = D.chemistry;
    const [a, b] = kind.split('').map((c) => mass[c]),
      mu = (a * b) / (a + b);
    const ch = channels[kind];
    return {
      kind,
      r0: ch.r0,
      mu,
      scale: ch.depth * ch.alpha,
      tau: Math.sqrt(mu / (2 * ch.depth * ch.alpha ** 2)),
    };
  }
  // Normalise the strain and measurement time. The score uses only known
  // mass, screening length and well depth, never target response measurements.
  function molecule(target, exclude) {
    const d = target.design,
      targets = exclude.map(mechanics);
    if (d.goal.includes('断键'))
      throw Error('断键时刻请提供同类断键来源。标定间距不能确认键已断裂');
    const candidates = Object.keys(D.chemistry.channels)
      .filter((k) => !exclude.includes(k))
      .map(mechanics);
    if (!candidates.length) throw Error('请留出至少一种不同物质用于标定');
    const distance = (c, b) =>
      Math.abs(Math.log(c.tau / b.tau)) +
      0.4 * Math.abs(Math.log(c.scale / b.scale)) +
      0.25 * Math.abs(Math.log(c.r0 / b.r0));
    const sorted = candidates
      .map((c) => ({ ...c, score: Math.max(...targets.map((t) => distance(c, t))) }))
      .sort((a, b) => a.score - b.score || a.kind.localeCompare(b.kind));
    const choice = sorted[0],
      name = format(choice.kind);
    const spring = d.tool === '恒力夹具',
      rig = spring ? '弹性拉伸器' : '恒力夹具';
    const L = num(3.1 * choice.r0),
      scale = choice.scale / (spring ? L - choice.r0 : 1);
    const driven = spring ? '刚度' : '拉力',
      unit = spring ? ' eV/Å²' : ' eV/Å';
    const duration = Math.min(400, Math.max(60, Math.round((3.7 * choice.tau) / D.DT)));
    const question =
      '自主制备 ' +
      name +
      '，使用' +
      rig +
      (spring ? '，静长' + L + ' Å' : '') +
      '，基线' +
      driven +
      num(0.18 * scale) +
      unit +
      '，固定' +
      driven +
      num(1.35 * scale) +
      unit +
      '，成键后第' +
      time(duration) +
      ' 预测核间距。';
    return {
      question,
      why:
        '排除 ' +
        exclude.length +
        ' 种目标物质后，按振动时间、特征力和键长比较 ' +
        sorted.length +
        ' 个候选。选择 ' +
        name +
        ' 与' +
        rig +
        '，用两档独立载荷标定短程和拉伸响应。',
      candidates: sorted.map((c) => ({ name: format(c.kind), distance: num(c.score) })),
    };
  }
  function launch(d) {
    const field = d.domain === 'particle',
      initial = d.conditions[0];
    const wave = d.tool.includes('矩形') ? '三角' : '矩形';
    // Resolve a change substantially larger than the position tolerance
    // before switching from a heavy charge to a light one.
    const heavySource = field && initial.includes('电子');
    const duration = field ? (heavySource ? 5 : 2) : 0.8,
      coast = field ? (heavySource ? 15 : 5) : 2;
    const strength = field ? 0.4 : 10;
    let question;
    if (field) {
      const k = initial.includes('电子') ? 'p' : 'e',
        name = k === 'p' ? '质子' : '电子';
      const y = num(
        (0.47 * strength * duration * (coast + duration / 2) * (wave === '矩形' ? 1 : 0.5)) /
          D.mass({ k }),
      );
      question =
        '请设计实验，让一个' +
        name +
        '在' +
        (duration + coast) +
        ' fs后沿X方向偏转' +
        y +
        ' Å，最后' +
        coast +
        ' fs无电场。允许安装' +
        wave +
        '脉冲电偏转器，场强上限' +
        strength +
        ' V/Å，脉冲时长' +
        duration +
        ' fs。';
    } else {
      const kg = +(initial.match(/质量([\d.]+)\s*kg/i)?.[1] || 1);
      const m = num(Math.min(10, Math.max(0.5, kg > 1 ? kg / 2 : kg * 2)));
      const x = num(
        (0.47 * strength * duration * (coast + duration / 2) * (wave === '矩形' ? 1 : 0.5)) / m,
      );
      question =
        '请设计实验，让零重力下质量' +
        m +
        ' kg的小球在' +
        (duration + coast) +
        '秒后到达X ' +
        x +
        '米，初速X 0 m/s，最后' +
        coast +
        '秒自由滑行。允许安装' +
        wave +
        '推力器，推力上限' +
        strength +
        ' N，脉冲时长' +
        duration +
        '秒。';
    }
    return {
      question,
      why:
        '先改变' +
        (field ? '粒子种类' : '小球质量') +
        '，用' +
        wave +
        '单轴驱动测量响应，再按目标装置的脉冲、质量和作用时间分配控制量。',
      candidates: [],
    };
  }
  function suggest(question, policy = {}, request) {
    const target = P.plan(question, policy),
      d = target.design;
    const names = request ? normalize(target, request).materials : null;
    let design;
    if (d?.domain === 'molecule') design = molecule(target, (names || [d.conditions[0]]).map(key));
    else if (['particle', 'mechanics'].includes(d?.domain)) design = launch(d);
    else throw Error('请先写一条自主制备并测量间距，或设计粒子、小球到达终点的目标问题');
    const training = P.plan(design.question, policy);
    if (request) matrix(training, target, request, policy);
    return design;
  }
  function summarize(r) {
    const p = r.design.probe,
      v = r.learning.transfers[0];
    return {
      material: r.design.conditions[0],
      load: p.input,
      unit: p.unit,
      question: r.question,
      frames: r.frames,
      verified: r.verified,
      matched: !!(r.verified && v && !v.mismatch),
      signal: v || null,
      observed: r.stages.at(-1)?.selected?.readings?.distance?.value ?? null,
      reason: !r.verified
        ? r.stages.find((s) => !s.verified)?.reason || '装置未通过'
        : !v
          ? '来源样本不支持此条件，未预测'
          : v.reason,
    };
  }
  function score(rows, config) {
    const eligible = rows.filter((r) => r.verified && Number.isFinite(r.signal?.error));
    return {
      config,
      total: rows.length,
      predicted: eligible.length,
      within: eligible.filter((x) => x.matched).length,
      mae: eligible.length
        ? eligible.reduce((s, x) => s + Math.abs(x.signal.error), 0) / eligible.length
        : null,
      maximum: eligible.length ? Math.max(...eligible.map((x) => Math.abs(x.signal.error))) : null,
      frames: rows.reduce((s, x) => s + x.frames, 0),
      rows,
    };
  }
  return { matrix, suggest, summarize, score };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveStudy;
