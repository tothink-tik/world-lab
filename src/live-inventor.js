'use strict';
// Compositional planner. The only constructors used here are empty SI and
// empty microscopic worlds. Examples are ordinary text inputs to this parser.
const LiveInventor = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const P = node ? require('./physics.js') : WorldPhysics;
  const B = node ? require('./live-builder.js') : LiveBuilder;
  const S = node ? require('./live-search.js') : LiveSearch;
  const Lab = B.bench;
  const { V, offset, times, diff, norm, unit, cross } = P;
  const own = (o, k) => Object.hasOwn(o, k);
  const examples = [
    [
      '粒子成键',
      '从空白开始，让两对质子和电子靠近一个氧原子。观察 13 fs，要求成键数至少 2，键角 107°，平均键长 0.99 Å。调节靠近速度 0.005 到 0.06 Å/fs，初始夹角 80 到 130°，最多 24 组。',
    ],
    [
      '三维偏转',
      '从空白放一个电子，初速 (0.6,0,0.08) Å/fs，磁场 Z 10000 到 120000 T，观察 8 fs，目标末位置 Y 2.5 Å，最多 16 组。',
    ],
    [
      '浮力与换热',
      '从空白搭建，液面 1 m，液体密度 1000 kg/m³，环境温度 350 K。小球半径 0.1 m，球心高度 0.6 m，球温 290 K，比热容 900。调节质量 2 到 6 kg，换热系数 100 到 6000。观察 3 秒，要求浸没比例 70%，末温度 302 K，最多 32 组。',
    ],
    [
      '双球测量',
      '从空白开始，零重力；小球位置(-2,0,1) m，质量 1 kg；小球位置(0,0,1) m，质量 2 kg，速度 X 1 到 5 m/s，速度 Z 0 到 1 m/s；光电门位置(2,0,1.4) m，探测半径 1 m；速度表绑定 2；跟踪对象 2，观察 2 秒，要求过门时间 0.8 秒，最终高度 2.2 米。',
    ],
    [
      '离子俘获',
      '从空白放一个氦离子与一个电子，观察 5 fs，调节电子速度 Y 0.2 到 2.2 Å/fs，要求束缚电子数 2，自由电子数 0，俘获时间 0.5 fs。',
    ],
    [
      '键场响应',
      '从空白搭建 CO，初始间距 1.2 Å，调节电场 X 0 到 0.25 V/Å，观察 4 fs，要求诱导偶极 0.02 e·Å，最多 16 组。',
    ],
    [
      '对撞边界',
      '从空白搭建两球对撞，A球质量 0.5 kg，B球质量 1 kg，调整速度 X 1 到 5 m/s，恢复系数 0.2 到 1，观察 2 秒，要求相撞时间 0.7 秒，碰后 B 球速度 1.6 m/s。',
    ],
    [
      '俘获后成键',
      '从空白开始；氧正离子位置(0,0,0) Å；电子位置(0.53,0,0) Å，速度(0,0.65,0) Å/fs；氢原子位置(0,1.25,0) Å；调节对象3速度Y 0到0.14 Å/fs，调节对象2速度Y 0.1到1.8 Å/fs，观察8 fs，要求成键数至少1，束缚电子数8，俘获时间0.5 fs，俘获后成键延迟3.2 fs。',
    ],
  ];
  const number = String.raw`[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?`;
  const suffix = String.raw`(?:ev\/[åÅ]2?|j\/k|e[·*]?[åÅ]|e(?![a-z])|kg\/m3|g\/cm3|w\/\(?m2[·*]?k\)?|j\/\(?kg[·*]?k\)?|m\/s2|[åÅ]\/fs|nm\/fs|pm\/fs|cm\/s|m\/s|n\/m|v\/[åÅ]|fs-1|fs|ps|ms|ev|kg|mm|cm|nm|pm|kw|[åÅ]|[wgskmtnj]|%|°|条|个|次|步)`;
  const quantity = new RegExp(
    '(' + number + ')(' + suffix + ')?(?:[~至到–—-](' + number + ')(' + suffix + ')?)?',
    'i',
  );
  const digits = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  function normal(raw) {
    return raw
      .normalize('NFKC')
      .replace(/−/g, '-')
      .replace(/上一步/g, '上步')
      .replace(/[。；\n]/g, ';')
      .replace(/\s+/g, '')
      .replace(/[，、]/g, ',')
      .replace(/毫秒/g, 'ms')
      .replace(/飞秒/g, 'fs')
      .replace(/皮秒/g, 'ps')
      .replace(/厘米/g, 'cm')
      .replace(/毫米/g, 'mm')
      .replace(/千克|公斤/g, 'kg')
      .replace(/克/g, 'g')
      .replace(/纳米/g, 'nm')
      .replace(/埃/g, 'Å')
      .replace(/米/g, 'm')
      .replace(/秒/g, 's')
      .replace(/每/g, '/')
      .replace(/特斯拉/g, 'T')
      .replace(/千瓦/g, 'kW')
      .replace(/瓦/g, 'W')
      .replace(/(\d)度/g, '$1°')
      .replace(
        /[一二两三四五六七八九十](?!氧化碳)(?=[个组对颗块只台球条道粒步质中电氢氮碳氧])/g,
        (x) => digits[x],
      )
      .replace(/(?:零重力|失重|无重力)/g, '重力0')
      .replace(/(?:1个)?(\([+\-\d.,eE]+\)(?:Å\/fs|m\/s))的(?:初始|初)?速度/g, '初速度$1')
      .replace(/(?:月球重力|月球上?)/g, '重力1.62m/s2')
      .replace(/(?:零电场|无电场)/g, '电场X0V/Å')
      .replace(/关闭电荷(?:相互)?作用/g, '电荷作用0')
      .replace(/(?:起始|初始|初态)(?:的)?(?:核外|束缚)?电子数/g, '初始电子数')
      .replace(/(?:首次)?电子(?:俘获|捕获)(?:时间|时刻)/g, '俘获时间')
      .replace(/(?:不要|无需|不使用|不依赖)预设/g, '从空白')
      .replace(/(?:摄氏度|℃|°C)/gi, '℃');
  }
  const normalized = (u) =>
    (u || '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[·*()]/g, '');
  function convert(x, from, to) {
    if (!Number.isFinite(x)) throw Error('请输入有限数值');
    const a = normalized(from),
      b = normalized(to);
    if (!a || a === b || (!b && ['条', '个', '次'].includes(a))) return x;
    const factors = {
      cm: { m: 0.01 },
      mm: { m: 0.001 },
      g: { kg: 0.001 },
      kw: { w: 1000 },
      nm: { å: 10 },
      pm: { å: 0.01 },
      'cm/s': { 'm/s': 0.01 },
      'nm/fs': { 'å/fs': 10 },
      'pm/fs': { 'å/fs': 0.01 },
      ms: { s: 0.001 },
      ps: { fs: 1000 },
      'g/cm3': { 'kg/m3': 1000 },
    };
    if (factors[a]?.[b]) return x * factors[a][b];
    throw Error('单位 ' + from + ' 与 ' + (to || '无量纲') + ' 不匹配');
  }
  function formula(s) {
    // Parse counts only. No product geometry, bonds or trajectories are stored.
    const words = {
      过氧化氢: 'H2O2',
      二氧化碳: 'CO2',
      一氧化碳: 'CO',
      氢分子: 'H2',
      氮分子: 'N2',
      氧分子: 'O2',
      水分子: 'H2O',
      甲烷: 'CH4',
      甲醛: 'CH2O',
      氨分子: 'NH3',
      氨气: 'NH3',
      甲醇: 'CH4O',
      乙烷: 'C2H6',
      氢气: 'H2',
      氮气: 'N2',
      氧气: 'O2',
    };
    const re = /(?<![a-zA-Z\d])(\d+)?((?:[CHNO]\d*){2,}|[CHNO]\d+)(?![a-zA-Z\d])/gi;
    // Consume the reagent side only. Products and measurement labels never
    // contribute additional nuclei. A multiplier counts copies, not bonds.
    const feed = s.split(/(?:->|→|=>)/)[0];
    const components = [...feed.matchAll(re)].map((m) => [+(m[1] || 1), m[2].toUpperCase()]);
    if (!components.length) {
      const names = new RegExp('(\\d+)?(?:个|份)?(' + Object.keys(words).join('|') + ')', 'g');
      for (const [, n, word] of feed.matchAll(names)) components.push([+(n || 1), words[word]]);
      if (!components.length && /(?:制[取作备]|研究|合成|形成)水(?:$|[,;的])/.test(feed))
        components.push([1, 'H2O']);
    }
    const out = [];
    for (const [multiplier, composition] of components) {
      for (const [, k, n] of composition.matchAll(/([CHNO])(\d*)/g)) {
        const count = multiplier * (n ? Number(n) : 1);
        if (count < 1 || out.length + count > 24) throw Error('化学式需在 1–24 个原子内');
        for (let i = 0; i < count; i++) out.push(k.toLowerCase());
      }
    }
    return out;
  }
  const particles = {
    质子: 'p',
    电子: 'e',
    中子: 'neutron',
    氢原子: 'h',
    氧原子: 'o',
    氮原子: 'n',
    碳原子: 'c',
  };
  const ionTerm =
    /(氦|锂|铍|硼|碳|氮|氧|氟|氖)(?:正|负)?离子|\b(He|Li|Be|B|C|N|O|F|Ne)(\d?)[+−-](?![A-Za-z0-9])|多电子离子|离子核/;
  // A bare count in a composition declaration is an input. Counts with
  // observation labels (束缚、核外、自由) are exclusively measurements.
  function ionState(match, text) {
    const counts = {};
    for (const clause of text.split(/[;,]/)) {
      const declaration =
        /(?:^|初始|初态|起始|离子核|离子|设置|设定|其中|的)(质子数|中子数|电子数)(?:设为|为|=|:)?(\d+)(?![.\d])/.exec(
          clause,
        );
      if (!declaration) continue;
      const [, name, value] = declaration;
      if (own(counts, name) && counts[name] !== +value) throw Error(name + ' 初态重复且不一致');
      counts[name] = +value;
    }
    const z = match[1]
      ? '__氦锂铍硼碳氮氧氟氖'.indexOf(match[1])
      : match[2]
        ? D.matter.symbols.indexOf(match[2])
        : (counts.质子数 ?? 2);
    if (own(counts, '质子数') && counts.质子数 !== z) throw Error('元素与指定质子数不一致');
    const q = (/负|[−-]/.test(match[0]) ? -1 : 1) * Number(match[3] || 1);
    const ion = {
      protons: z,
      neutrons: counts.中子数 ?? D.matter.defaults[z],
      electrons: counts.电子数 ?? z - q,
    };
    if ((match[2] || /负|正/.test(match[0])) && ion.electrons !== z - q)
      throw Error('离子电荷与初始电子数不一致');
    if (!D.matter.valid({ ...ion, k: 'ion' })) throw Error('离子组成超出有效核模型范围');
    return ion;
  }
  function feedText(s) {
    const product =
      /(?:组成|形成|合成|制成|制取|制备|生成|构成|得到|转化为|生成物|搭建(?=[\d个]*[氢氮碳氧]原子)|->|→|=>)/g;
    for (const match of s.matchAll(product)) {
      const before = s.slice(0, match.index);
      if (/(?:质子|电子|中子|原子|离子)/.test(before) || formula(before).length) return before;
    }
    return s;
  }
  function inventory(s) {
    const list = [],
      skip = feedText(s)
        .replace(
          /(?:束缚|自由|俘获|价|核外|已捕获|剩余)电子数|电子力|中子数|质子数|电子数|电子层|中子散射时间|氢原子数/g,
          '',
        )
        .replace(
          /(?:调节|调整|改变|设置|控制|指定|^|[,;])(?:电子|质子|中子)(?=(?:的)?(?:初始|初)?速)/g,
          '',
        );
    const pair = skip.match(/(\d+)?对(?:质子(?:和|与|加|\+)?电子|电子(?:和|与|加|\+)?质子)/);
    let text = skip;
    const push = (k, n) => {
      if (n < 1 || n + list.length > 24) throw Error('请使用 1–24 个器材或粒子');
      for (let i = 0; i < n; i++) list.push(k);
    };
    if (pair) {
      push('p', +(pair[1] || 1));
      push('e', +(pair[1] || 1));
      text = text.replace(pair[0], '');
    }
    for (const [, n, k] of text
      .replace(/多电子离子/g, '离子核')
      .matchAll(/(\d+)?(?:个|颗|粒)?(氧原子|氮原子|碳原子|氢原子|质子|中子|电子)/g))
      push(particles[k], +(n || 1));
    const match = ionTerm.exec(text);
    let ion = null;
    if (match) {
      ion = ionState(match, s);
      if (ionTerm.test(text.slice(match.index + match[0].length)))
        throw Error('多离子环境请逐行给出各离子的位置');
      push('ion', +(text.slice(0, match.index).match(/(\d+)(?:个|颗)?$/)?.[1] || 1));
      list.sort((a, b) => Number(b === 'ion') - Number(a === 'ion'));
    }
    const form = formula(match ? skip.replace(ionTerm, '') : skip);
    // A leading velocity declaration alone introduces its subject. Repeated
    // labels in a composition or later intervention never create duplicates.
    if (!list.length && !form.length) {
      const subject = /^(电子|质子|中子)(?:的)?(?:初始|初)?速/.exec(s);
      if (subject) push(particles[subject[1]], 1);
    }
    if (!list.length) list.push(...form);
    else if (
      form.length &&
      /(?:\+|加入|混合|同时|和|与|,)[\d个份]*(?:[CHNO]|氢气|氧气|甲烷|氮气)/i.test(skip)
    )
      for (const k of form) push(k, 1);
    if (list.length > 24) throw Error('请使用 1–24 个器材或粒子');
    return { list, ion };
  }
  function groupPositions(centres) {
    // Build launch directions by filling available valence slots, heaviest
    // connected centres first. No edge is passed to the integrator.
    const C = D.chemistry,
      cap = (k) => C.elements[k]?.capacity || 0;
    const left = centres.map((o) => cap(o.k)),
      nodes = [V(0, 0, 1.25)],
      neighbors = centres.map(() => []);
    const dirs = [
      V(1, 0, 0),
      V(-0.25, 0.9682458, 0),
      V(-0.38, -0.55, 0.74),
      V(-0.38, -0.55, -0.74),
    ];
    for (let i = 1; i < centres.length; i++) {
      const k = centres[i].k,
        options = [];
      for (let j = 0; j < i; j++) {
        const c = C.channels[[k, centres[j].k].sort().join('')];
        if (c && left[j] >= 1 && left[i] >= 1) options.push({ j, c });
      }
      options.sort((a, b) => left[b.j] - left[a.j] || a.j - b.j);
      const { j, c } = options[0] || { j: 0, c: { order: 0, r0: 1.7 } };
      left[j] -= Number(!!c.order);
      left[i] -= Number(!!c.order);
      let dir;
      if (!j && neighbors[j].length < dirs.length) dir = unit(dirs[neighbors[j].length]);
      else {
        // Maximise separation from existing occupied directions.
        let max = -Infinity;
        for (let s = 0; s < 72; s++) {
          const z = (s + 0.5) / 36 - 1,
            r = Math.sqrt(1 - z * z),
            a = s * 2.39996323,
            cand = V(Math.cos(a) * r, Math.sin(a) * r, z);
          const point = offset(nodes[j], cand, 1.35 * c.r0);
          const quality = Math.min(
            ...nodes.filter((_, index) => index !== j).map((p) => norm(diff(point, p))),
          );
          if (quality > max) {
            dir = cand;
            max = quality;
          }
        }
      }
      nodes.push(offset(nodes[j], dir, 1.35 * c.r0));
      neighbors[j].push(i);
      neighbors[i].push(j);
    }
    return nodes;
  }
  function buildParticles(p, s, notes) {
    const { list, ion } = inventory(s);
    if (!list.length) throw Error('请说明要放入的粒子、原子或化学式。当前反应元素为 H、C、N、O。');
    const count = (k) => list.filter((x) => x === k).length;
    const pairCount = Math.min(count('p'), count('e'));
    const chemistry =
      list.length - pairCount > 1 &&
      (list.some((k) => D.chemistry.elements[k]) || pairCount > 1) &&
      !list.includes('ion') &&
      !list.includes('neutron');
    const push = (k, v) => {
      p.parts.push(B.part(p, k, v));
      return p.parts.length;
    };
    const groups = [];
    if (chemistry) {
      const centres = [];
      for (let i = 0; i < pairCount; i++) centres.push({ k: 'h', pair: true });
      for (const k of ['c', 'n', 'o', 'h']) for (let i = 0; i < count(k); i++) centres.push({ k });
      centres.sort(
        (x, y) => D.chemistry.elements[y.k].capacity - D.chemistry.elements[x.k].capacity,
      );
      const positions = groupPositions(centres);
      for (const [i, item] of centres.entries()) {
        const o = positions[i];
        if (!item.pair) {
          groups.push([push(item.k, o)]);
          continue;
        }
        const { axis, tangent } = D.scale.mechanics.orientation(
          45 + i * 15,
          25 + i * 37,
          35 + i * 113,
        );
        const speed = D.scale.circularSpeed(0.53, 1),
          m = D.scale.masses;
        groups.push(
          [
            ['p', -m.e],
            ['e', m.p],
          ].map(([k, co]) => {
            const frac = co / (m.p + m.e),
              v = times(tangent, frac * speed);
            return push(k, { ...offset(o, axis, 0.53 * frac), vx: v.x, vy: v.y, vz: v.z });
          }),
        );
      }
      for (const k of ['p', 'e'])
        for (let j = pairCount; j < count(k); j++) push(k, { x: 2 + j, z: 2 });
      notes.push('按元素数和可用价位分配入射方向，初始化学键为 0');
    } else {
      if (list.includes('e') && list.includes('p'))
        list.sort((a, b) => (a === 'p' ? -1 : 0) - (b === 'p' ? -1 : 0));
      const capture = list.includes('e') && (list.includes('p') || ion);
      for (const [i, k] of list.entries()) {
        const r = capture ? 0.53 : 1.6;
        const v = { x: i * r, y: 0, z: 1.25 };
        if (k === 'ion') Object.assign(v, ion);
        if (capture && k === 'e') v.vy = 0.65;
        if (!capture && list.length > 1) v.vx = i === 0 ? 0.18 : -0.14;
        if (list.length === 1 && /磁场|偏转|回旋/.test(s)) v.vx = 0.6;
        groups.push([push(k, v)]);
      }
    }
    p.values.steps = chemistry ? 150 : 80;
    const b = Lab.prepare(p).bench;
    if (chemistry && groups.length >= 2) {
      b.groups = groups;
      [b.a, b.b, b.c] = [groups[0][0], groups[1][0], groups[2]?.[0] || 0];
      b.values.inward = 0.024;
      const a = p.parts[b.a - 1].values,
        d = p.parts[b.b - 1].values;
      b.values.span = +norm(diff(a, d)).toPrecision(7);
      b.values.opening = groups.length === 3 ? 98 : 109;
    }
    if (
      !chemistry &&
      groups.length === 2 &&
      /初始间距|初始距离|靠近速度|入射速率|入射间距/.test(s)
    ) {
      b.groups = groups;
      b.values.span = norm(diff(p.parts[0].values, p.parts[1].values));
    }
    if (!chemistry && /散射|中子/.test(s)) b.reactive = false;
    if (b.groups.length) notes.push('组间参数仅用于发射，开始后逐步积分');
    return chemistry;
  }
  const A = node ? require('./live-assembly.js') : LiveAssembly;
  const macroText =
    /小球|钢球|球体|木块|方块|落球|光电门|球撞|碰撞球|两球|\d(?:个|颗)?球|弹簧|浮力|浸没|液面|球温|热浴|换热|液体密度|抛射|平抛|投球|落地时间/;
  const microText =
    /质子|电子|中子|离子|电场|磁场|成键|原子|分子|键角|键长|化学式|氢气|甲烷|拉伸器|断键/;
  const active = (raw) =>
    /从零|不依赖预设|不使用预设|无预设|白纸|空白微观|自由推演|从空白开始|空白场景|空白搭建|空白放|空白生成|中子|氦离子|氧离子|磁场|浸没|浮力|换热系数/.test(
      raw,
    ) ||
    (/空白/.test(raw) && microText.test(raw));
  function inputList(p, s, notes, vars) {
    const idx = /跟踪(?:对象)?#?(\d+)|主对象(?:为)?#?(\d+)/.exec(s);
    const subject = idx ? +(idx[1] || idx[2]) : null;
    if (/(?:小球|球体|钢球|木块|方块|圆柱轮)(?:[AB])?(?:位置|坐标)/i.test(s) && s.includes(';')) {
      const pieces = s.split(';'),
        chosen = pieces.filter((x) =>
          /^(?:(?:添加|放入|放置|布置))?(?:小球|球体|钢球|木块|方块|圆柱轮|绝对平面|有限板|光电门|速度表|仪表|高度表|探针)/.test(
            x,
          ),
        );
      if (chosen.length) {
        const sheet = A.compose(chosen.join(';').toLowerCase().replace(/°/g, '度'), (x, u, f) =>
          convert(x, u === '度' ? '°' : u, f.unit),
        );
        if (sheet.notes.length) throw Error(sheet.notes.join('，'));
        p.parts = sheet.parts;
        vars.push(...sheet.variables);
        s = pieces.filter((x) => !chosen.includes(x)).join(';');
      }
    }
    if (!p.parts.length) {
      const spring = /弹簧|劲度|振子/.test(s),
        duel = /相撞|对撞|碰后|碰撞时间|动量传递|两球|2球/.test(s);
      const liquid = /液体|液面|浮力|浸没|换热|球温|水中/.test(s);
      const gate = /过门|光电门|通过时间|测速门/.test(s);
      const floor = /落地|落下|落体|反弹|地面|落球|下落|抛射|平抛|撞面|绝对平面|地板|落点/.test(s);
      const size = +(
        s.match(/(\d+)(?:个|颗)?(?:小球|球体|钢球|球)/)?.[1] || (duel || spring ? 2 : 1)
      );
      if (size < 1 || size > 20) throw Error('自由搭建支持 1–20 个运动体，其余位置留给仪器');
      const k = /木块|方块/.test(s) ? 'box' : 'ball';
      if (spring || duel || (gate && !floor) || (/换热|热浴/.test(s) && !/液面|浮力|浸没/.test(s)))
        p.values.gravity = 0;
      if (/匀速直线/.test(s)) p.values.gravity = 0;
      p.values.steps = spring ? 160 : 60;
      for (let i = 0; i < size; i++) {
        const values = {
          x: i * 2,
          z: liquid ? 0.5 : floor ? 2 : 1,
          vx: !i && (duel || gate || /抛/.test(s)) ? 2 : 0,
        };
        if (/匀速直线/.test(s)) values.vx = 1;
        if (k === 'ball' && liquid) {
          values.radius = 0.1;
          values.massKg = 3;
        }
        if (duel) {
          values.rest = 1;
          values.mu = 0;
        }
        p.parts.push(B.part(p, k, values));
      }
      if (floor) p.parts.push(B.part(p, 'plane', { z: 0, ry: 0 }));
      if (gate) p.parts.push(B.part(p, 'timer', { x: 2, z: 1, ry: 90, rad: 1.2 }));
      if (spring && size === 1) {
        p.parts.push(B.part(p, 'ball', { x: 2, z: 1, radius: 0.08 }));
        notes.push('单球弹簧需要支点，已加入固定端 B');
      }
      Lab.prepare(p);
      p.bench.spring = spring;
      if (spring && (size === 1 || /固定端|一端固定|固定支点/.test(s))) p.bench.anchor = true;
      if (liquid && /液体|浮力|浸没|液面|水中/.test(s))
        Object.assign(p.bench.values, { fluid: 1000, surface: 1 });
      if (/换热|热浴|球温|末温度/.test(s)) p.bench.values.film = 350;
    } else Lab.prepare(p);
    if (subject) {
      p.bench.a = subject;
      if (p.bench.b === subject)
        p.bench.b = Lab.objects(p).find((o) => o.id !== subject && Lab.eligible(p, o.k))?.id || 0;
    }
    for (const item of p.parts)
      if (item.kind === 'ball')
        Object.assign(item.values, {
          tempK: item.values.tempK ?? 293.15,
          heatCapacity: item.values.heatCapacity ?? 900,
        });
    return s;
  }
  const vectors = new RegExp(
    '(位置|坐标|初始速度|初速度|初速|速度|旋转)[:=为]?\\((' +
      number +
      '),(' +
      number +
      '),(' +
      number +
      ')\\)(' +
      suffix +
      ')?',
    'gi',
  );
  function vectorsInto(p, clause, id) {
    return clause.replace(vectors, (full, field, x, y, z, u) => {
      const item = p.parts[id - 1];
      if (!item) throw Error('找不到三维初态对应的器材 #' + id);
      const schema = B.partSchema(p, item.kind);
      const keys = /速/.test(field)
        ? ['vx', 'vy', 'vz']
        : field === '旋转'
          ? ['rx', 'ry', 'a']
          : ['x', 'y', 'z'];
      for (const [i, k] of keys.entries()) {
        if (!schema[k]) throw Error('器材 #' + id + ' 不支持 ' + field);
        item.values[k] = convert(+[x, y, z][i], u, schema[k].unit);
      }
      return '';
    });
  }
  function explicitMicro(p, s, notes) {
    const kinds = {
      ...particles,
      绝对平面: 'plane',
      光源: 'beam',
      光屏: 'screen',
      探针: 'probe',
    };
    const pieces = s.split(
        /;|,(?=观察|观测|要求|希望|测量|记录|调节|跟踪|目标|运行|模拟|(?:[^,;()]{1,12})(?:位置|坐标)[:=为]?\()/,
      ),
      remaining = [];
    for (const x of pieces) {
      const m =
        /^(?:从空白(?:开始)?[,]?)?(?:放置|添加|放入)?([^,;]+?)(?:的)?(?:位置|坐标)[:=为]?\(/.exec(
          x,
        );
      const k = m?.[1],
        spec = k && ionTerm.exec(k);
      const ion = spec && spec[0] === k;
      if (!ion && !own(kinds, k)) {
        remaining.push(x);
        continue;
      }
      const item = ion ? B.part(p, 'ion', ionState(spec, x)) : B.part(p, kinds[k]);
      p.parts.push(item);
      let rest = vectorsInto(p, x, p.parts.length);
      if (item.kind === 'probe')
        rest = rest.replace(
          new RegExp('(?:探测)?半径(?:为|=)?(' + number + ')([åÅ]|nm|pm)?', 'i'),
          (_, v, u) => {
            item.values.rad = convert(+v, u, 'Å');
            return '';
          },
        );
      if (ion)
        rest = rest
          .replace(spec[0], '')
          .replace(/(?:初始)?(?:质子数|中子数|电子数)(?:设为|为|=|:)?\d+/g, '');
      if (item.kind === 'plane') {
        if (/隔离/.test(x)) item.values.separate = 'block';
        if (/穿过|穿透/.test(x)) item.values.solid = 'pass';
        if (/吸附/.test(x)) item.values.solid = 'stick';
      }
      if (/\d/.test(rest))
        throw Error('器材 #' + p.parts.length + ' 的数字条件未识别，请将可调参数另起一句');
    }
    if (!p.parts.length) return null;
    const other = remaining.join(';');
    const extra = inventory(other).list;
    if (extra.length)
      throw Error('坐标清单中还有未指定位置的粒子。请每件器材单独一行，给出位置及可选速度');
    Lab.prepare(p);
    notes.push('从坐标清单逐件放置，保留给定速度');
    return other;
  }
  const targets = [
    ['gateTime', /过门时间|过门时刻|通过时间|过门用时/],
    ['gateSpeed', /过门速[度率]/],
    ['transfer', /碰后B球?速度|B球碰后速度|传递速度/i],
    ['hitTime', /相撞时间|碰撞时间|对撞时刻/],
    ['landing', /落地时间|触地时间|撞面时间/],
    ['range', /落点|射程/],
    ['height', /最高点|最高高度/],
    ['period', /振动周期|振荡周期|周期/],
    ['extension', /伸长量|末伸长/],
    ['immersion', /浸没比例|浸没率|浸没体积比/],
    ['buoyancy', /浮力/],
    ['sphereK', /最终温度|末温度|末温|终温/],
    ['bathHeat', /吸热量|累计吸热/],
    ['reservoirK', /热浴末温度|热浴终温|热浴末温|水浴终温/],
    ['heatError', /热收支残差/],
    ['heaterWork', /加热器输入能量|加热器做功/],
    ['probeTime', /到达探针时间|首次入探针|探针时间|探针到达时间/],
    ['probeSpeed', /过探针速度|探针速率|探针速度/],
    ['fieldWork', /外电场功|电场做功|电场功/],
    ['pulseWork', /脉冲做功|脉冲功/],
    ['pulseImpulse', /脉冲冲量|脉冲轴向冲量/],
    ['pairEnergy', /相对机械能|原子对总能|双体相对能/],
    ['radialSpeed', /径向相对速度|径向速度/],
    ['pairDepth', /势阱余量|双体束缚余量/],
    ['products', /产物数量|产物数/],
    ['productAge', /产物连续存在时长|产物保持时间|产物寿命|产物持续时长/],
    ['pullForce', /拉伸力大小|拉伸力/],
    ['pullEnergy', /拉伸势能/],
    ['pullWork', /拉伸器?做功|拉伸器?功|恒力夹具做功|夹具做功/],
    ['pullPeak', /峰值拉力|峰值拉伸力|拉伸峰值力/],
    ['cleaveTime', /首次断键时刻|断键时间|断键时刻/],
    ['meter', /仪表读数|表读数/],
    ['linkDelay', /(?:俘获|捕获)后成键延迟|(?:俘获|捕获)(?:到|至)成键(?:间隔|时间|时差|延迟)/],
    ['bondTime', /成键时间|成键时刻/],
    ['bonds', /化学键数|成键数|键数|形成几条键/],
    ['cleaves', /断键次数/],
    ['bondAge', /连续成键时长|成键时长/],
    ['bondMean', /窗口平均键长/],
    ['bondSwing', /键长极差/],
    ['pairBond', /指定键长|配对键长/],
    ['bond', /平均键长|键长/],
    ['angle', /键角/],
    ['coordination', /配位数/],
    ['bound', /束缚电子数|核外电子数/],
    ['charge', /净电荷/],
    ['electrons', /自由电子数/],
    ['capture', /俘获时间|捕获时间|俘获时刻/],
    ['scatter', /散射时间/],
    ['hydrogen', /氢原子数/],
    ['thermal', /平动温度/],
    ['potential', /成键对势能|键势能/],
    ['induced', /诱导偶极矩?/],
    ['dipole', /总偶极矩?|偶极矩/],
    ['partial', /部分电荷/],
    ['polarEnergy', /键场耦合能/],
    ['kinetic', /平动动能|动能/],
    ['momentum', /总动量/],
    ['closest', /最小间距|最近距离/],
    ['distance', /核间距|最终间距|末间距|间距|距离/],
    ['dx', /水平位移|X位移/i],
    ['posx', /末位置X|最终位置X|末X|X坐标/i],
    ['posy', /末位置Y|最终位置Y|末Y|Y坐标|偏转量|偏转(?=达到|为|约为)/i],
    ['posz', /末位置Z|最终位置Z|末Z|最终高度|末高度|Z坐标/i],
    ['velx', /末速度X|末速X|末X速度/i],
    ['vely', /末速度Y|末速Y|末Y速度/i],
    ['velz', /末速度Z|末速Z|末Z速度/i],
    ['speed', /末速率|末速度|末速|最终速率|最终速度/],
  ];
  const settings = [
    ['bench.fluid', /液体密度|流体密度|介质密度/],
    ['bench.surface', /液面(?:高度|位置)?/],
    ['bench.bathK', /浴温|环境温度|液体温度|水温|热浴温度/],
    ['bench.film', /换热系数/],
    ['bench.bathCapacity', /热浴热容|水浴热容/],
    ['bench.bathPower', /加热器功率|热浴功率|加热功率/],
    ['bench.pullK', /拉伸器刚度|拉伸刚度|拉伸器劲度/],
    ['bench.pullF', /恒力夹具拉力|夹具拉力|恒定拉力/],
    ['bench.pullL', /拉伸器静长|拉伸器原长|拉伸静长/],
    ['bench.stiffness', /劲度(?:系数)?|刚度系数/],
    ['bench.damping', /弹簧阻尼|阻尼系数/],
    ['bench.length', /原长/],
    ['bench.span', /初始间距|入射间距|初始距离/],
    ['bench.inward', /靠近速度|入射速率|靠近速率/],
    ['bench.opening', /初始夹角|初始键角|入射夹角/],
    ['bench.drag', /伸缩耗散|成键阻尼/],
    ['bench.polarize', /通用键场响应/],
    ['bench.bend', /弯曲刚度/],
    ['bench.depth', /势阱深度/],
    ['bench.dwell', /持续束缚时间/],
    ['bench.competition', /配位竞争/],
    ['bench.hopping', /跃迁倍率/],
    ['bench.coupling', /电子力权重/],
    ...['X', 'Y', 'Z'].flatMap((axis) => [
      ['bench.mag' + axis, new RegExp('磁场' + axis + '|' + axis + '向?磁场', 'i')],
      [
        'field' + (axis === 'X' ? '' : axis),
        new RegExp('电场' + axis + '|' + axis + '向?电场', 'i'),
      ],
      [
        '@v' + axis.toLowerCase(),
        new RegExp(
          '(?:初始|初)?速度' + axis + '|初速' + axis + '|' + axis + '向?初?速(?:度)?',
          'i',
        ),
      ],
    ]),
    ['bench.magZ', /磁场(?:强度)?/],
    ['field', /电场(?:强度)?/],
    ['gravity', /重力(?:加速度)?/],
    ['air', /空气密度/],
    ['windX', /风速X?|顺风/i],
    ['electric', /电荷作用|库仑倍率/],
    ['cross', /跨组作用/],
    ['cooling', /俘获耗散/],
    ['damping', /双氢耗散/],
    ['@tempK', /初始温度|初温|球温/],
    ['@heatCapacity', /质量比热容|比热容/],
    ['@massKg', /质量/],
    ['@radius', /半径/],
    ['@rest', /恢复系数|弹性系数/],
    ['@mu', /摩擦系数/],
    ['@z', /球心高度|初始高度|起始高度|释放高度/],
    ['@x', /初始X|起点X/i],
    ['@y', /初始Y|起点Y/i],
    ['@vx', /初速度|初速/],
  ];
  function matching(text, list) {
    let best = null;
    for (const [key, re] of list) {
      const m = re.exec(text);
      if (
        m &&
        (!best ||
          m.index < best.index ||
          (m.index === best.index && m[0].length > best.token.length))
      )
        best = { key, token: m[0], index: m.index };
    }
    return best;
  }
  function idFor(p, t) {
    const explicit = t.match(/(?:物体|对象|器材|粒子)#?(\d+)/);
    if (explicit) return +explicit[1];
    if (/B球|第二颗球/i.test(t)) return p.bench.b;
    if (/A球|第一颗球/i.test(t)) return p.bench.a;
    const k = Object.keys(particles).find((k) => t.includes(k));
    return (k && Lab.objects(p).find((o) => o.k === particles[k])?.id) || p.bench.a;
  }
  function assign(p, key, v) {
    if (key.startsWith('part.')) {
      const [, i, k] = key.split('.');
      p.parts[i].values[k] = v;
    } else if (key.startsWith('body.')) {
      const [, id, k] = key.split('.');
      p.source.world.bodies.find((o) => o.id === +id)[k] = v;
    } else if (key.startsWith('bench.')) p.bench.values[key.slice(6)] = v;
    else p.values[key] = v;
  }
  function address(p, id, field) {
    const i = id - (p.source?.world.next || 1);
    return i < 0 ? 'body.' + id + '.' + field : 'part.' + i + '.' + field;
  }
  function preferred(p, goals) {
    const b = p.bench,
      keys = goals.map((g) => g.key),
      out = [];
    const add = (k, min, max) =>
      out.push({ key: k.startsWith('@') ? address(p, b.a, k.slice(1)) : k, min, max });
    for (const k of keys) {
      if (p.kit === 'micro') {
        if (['dipole', 'induced', 'partial', 'polarEnergy', 'fieldWork'].includes(k))
          add('field', -0.25, 0.25);
        else if (
          ['cleaves', 'cleaveTime', 'pullForce', 'pullEnergy', 'pullWork', 'pullPeak'].includes(k)
        ) {
          add('bench.pullK', 0, 32);
          add('bench.pullL', 1, 5);
        } else if (b.groups.length && !['hydrogen', 'electrons', 'capture', 'bound'].includes(k)) {
          if (k === 'angle' && b.groups.length > 2) add('bench.opening', 72, 145);
          add('bench.inward', 0.003, 0.065);
          if (k === 'bond' || k === 'pairBond')
            add('bench.span', Math.max(0.35, b.values.span * 0.8), b.values.span * 1.3);
        } else if (['capture', 'bound', 'hydrogen', 'electrons'].includes(k)) {
          const e = Lab.objects(p).find((o) => o.k === 'e');
          if (e) add(address(p, e.id, 'vy'), 0.05, 2.3);
          add('cooling', 0.01, 0.25);
        } else if (k === 'scatter' || k === 'closest') add('@vx', 0.05, 0.8);
        else if (Math.abs(b.values.magZ) > 0) add('bench.magZ', -1e5, 1e5);
        else
          add(
            k === 'posy' || k === 'vely'
              ? 'fieldY'
              : k === 'posz' || k === 'velz'
                ? 'fieldZ'
                : 'field',
            -0.25,
            0.25,
          );
      } else if (['immersion', 'buoyancy'].includes(k)) {
        const a = Lab.objects(p).find((o) => o.id === b.a);
        const scale = ((4 * Math.PI) / 3) * (a?.radius ?? 0.1) ** 3 * (b.values.fluid || 1000);
        add('@massKg', Math.max(0.001, scale * 0.2), Math.min(10000, 2 * scale));
      } else if (['sphereK', 'bathHeat', 'reservoirK'].includes(k)) add('bench.film', 1, 4000);
      else if (['period', 'extension'].includes(k)) add('bench.stiffness', 1, 50);
      else if (['posz', 'height', 'landing', 'velz'].includes(k)) add('@vz', -2, 8);
      else if (['posy', 'vely'].includes(k)) add('@vy', -3, 3);
      else if (k === 'transfer') {
        add('@rest', 0, 1);
        add('@vx', 0.1, 6);
      } else add('@vx', 0.1, 6);
    }
    return out;
  }
  const intent = node ? require('./live-intent.js') : LiveIntent;
  // Learn the observation, never an apparatus. These samples have no object
  // coordinates, desired numbers, solver output or scene names.
  const language = {
    gateTime: ['它什么时候穿过门', '多快经过光电门', '穿过计时门要多久', '过门耗时'],
    gateSpeed: ['经过门时多快', '通过时速度有多大', '过门时的快慢'],
    landing: ['多久能落地', '自由落下用多久', '何时碰到地板', '落下要多长时间'],
    range: ['扔出去多远', '落地前飞多远', '能投多远', '着地位置'],
    speed: ['最后跑多快', '末尾的速度有多大', '最后有多快'],
    posy: ['向侧面偏转多少', '偏转达到', '侧向偏移多少', '横向偏移量'],
    posz: ['最后有多高', '末尾离地有多高', '到达的高度'],
    period: ['来回一次多久', '往返需要多久', '振荡一回用时', '振动一次需要多长时间'],
    hydrogen: ['如何抓住电子', '能否俘获电子', '质子抓到电子', '保持电子束缚'],
    bonds: ['会连在一起吗', '能形成几条化学键', '会不会成键', '组成分子', '能否结合起来'],
    bondSwing: [
      '尽量保持稳定',
      '键长波动最小',
      '怎么保持稳定',
      '使分子更加稳定',
      '怎样保持稳定',
      '能稳定些吗',
    ],
    closest: ['最近能靠多近', '相距最近时多远', '离得最近'],
    sphereK: ['最后加热到多少', '球能升温到', '末尾多少开尔文'],
    immersion: ['浮在水里', '浸入水中多少', '球能沉下去多少', '浸入水中比例'],
    hitTime: ['多久发生碰撞', '什么时候撞上', '两球何时碰到', '两个球多久碰一次'],
  };
  let learner;
  function infer(words, ds) {
    learner ??= intent.train(language);
    const [a, b] = learner.rank(words).filter((e) => own(ds, e.key));
    if (!a || a.score < 0.33 || a.score - (b?.score ?? 0) < 0.075) return null;
    return a;
  }
  function interpret(p, s, defs, observed, goals, notes) {
    const words = s.split(/[;,]/).filter(Boolean);
    let pick = null;
    for (const chunk of words) {
      if (/调节|范围|初速|初始|质量|位置\(|速度\(/.test(chunk)) continue;
      const guess = infer(chunk, defs);
      if (guess && (!pick || guess.score > pick.score)) pick = { ...guess, chunk };
    }
    const stable = /稳定|波动最小|减少波动/.test(s) && p.kit === 'micro';
    if (
      stable &&
      p.bench.groups.length >= 2 &&
      p.parts.reduce((n, q) => n + (D.chemistry.elements[q.kind] || q.kind === 'p' ? 1 : 0), 0) >=
        2 &&
      !goals.length
    ) {
      goals.push(S.goal(p, 'bondAge', 'atLeast', 2), S.goal(p, 'bondSwing', 'min', 0));
      notes.push('将稳定定义为 A–B 持续成键至少 2 fs，并最小化最近 2 fs 键长极差');
      return 'bondAge';
    }
    if (
      stable &&
      p.parts.some((q) => q.kind === 'p') &&
      p.parts.some((q) => q.kind === 'e') &&
      !goals.length
    ) {
      goals.push(S.goal(p, 'hydrogen', 'atLeast', 1));
      notes.push('以末帧仍有氢原子检验俘获');
      return 'hydrogen';
    }
    if (!pick || observed || goals.length) return observed;
    const key = pick.key,
      def = defs[key];
    notes.push('本地语义匹配「' + def.name + '」');
    const value = pick.chunk.match(
      new RegExp(
        '(?:达到|变为|控制在|等于|约为|希望|要有|目标为?)(' + number + ')(' + suffix + ')?',
        'i',
      ),
    );
    if (value) goals.push(S.goal(p, key, 'target', convert(+value[1], value[2], def.unit)));
    else if (/尽量|尽可能|越.+越好|最小化|最大化/.test(pick.chunk)) {
      const lower = /小|低|短|少|近/.test(pick.chunk);
      goals.push(S.goal(p, key, lower ? 'min' : 'max', 0));
    }
    return key;
  }
  function plan(raw, previous = null, options = {}) {
    if (typeof raw !== 'string' || !raw.trim() || raw.length > 1200)
      throw Error('请输入 1–1200 字的问题');
    let s = normal(raw);
    // Separate the requested component from the ingredients before building.
    let species = null;
    s = s.replace(
      /(?:追踪产物|跟踪产物|目标产物|监测产物)(?:为|=|:)?([a-zA-Z0-9]+)/g,
      (_, formulaText) => {
        const keys = formula(formulaText);
        if (!keys.length || !/^(?:[CHNO]\d*)+$/.test(formulaText))
          throw Error('请输入 H、C、N、O 组成的分子式');
        if (species) throw Error('每阶段只跟踪一种指定产物');
        const counts = {};
        for (const k of keys) counts[k] = (counts[k] || 0) + 1;
        species = D.matter.composition(counts);
        return '';
      },
    );
    s = s.replace(/从(\d*\.?\d+)(m|cm|mm)(?:的)?高(?:处|度)?/g, ',球心高度$1$2,');
    if (
      /(?:酸碱|核聚变|核裂变|核反应|电解|导电率|相变|蒸发|pH值|焓变|溶剂|氧化还原|光谱线|折射率|盐酸|氯化|钠离子|硫酸|NaCl|H2SO4|极化率|垂直磁场梯度|非均匀磁场|光速|℃|英尺|英寸|(?:毫|微)克|km\/h)/i.test(
        s,
      )
    )
      throw Error(
        '该过程、性质或单位尚无空白场景求解器。请改用已支持的单位和观测通道，原方案已保留',
      );
    const newMacro = macroText.test(s),
      newMicro = microText.test(s) || formula(s).length > 0;
    if (newMacro && newMicro)
      throw Error('问题同时需要秒和飞秒。请拆成两次实验并说明传递量，不能直接混用长度与时钟');
    const switched =
      !options.continue &&
      previous &&
      ((newMacro && previous.kit !== 'blank') ||
        (newMicro && previous.kit !== 'micro') ||
        (/新场景|重新搭|换成|改成|改做|重新开始|从空白|改为研究/.test(s) &&
          (newMacro || newMicro)));
    const keep = previous?.bench && !switched;
    if (!keep && !newMacro && !newMicro)
      throw Error('没有识别可计算的物体。请说明粒子、化学式或运动体');
    const p = keep
      ? structuredClone(B.validate(previous))
      : B.initial(newMacro ? 'blank' : 'micro');
    const isSI = p.kit === 'blank',
      notes = [],
      assumptions = [],
      vars = [],
      fixed = new Set(),
      goals = [],
      explicit = new Set();
    const old = keep && p.research;
    delete p.research;
    if (!keep) {
      if (isSI) s = inputList(p, s, assumptions, vars);
      else {
        const remaining = explicitMicro(p, s, assumptions);
        if (remaining == null) buildParticles(p, s, assumptions);
        else s = remaining;
      }
      assumptions.unshift('从 0 件对象开始，逐件放入 ' + p.parts.length + ' 件');
    } else assumptions.push('沿用对象编号和未修改的条件');
    if (switched) assumptions.push('已切换场景，清除旧仪器与目标');
    const b = p.bench;
    if (species) {
      if (isSI) throw Error('产物跟踪仅支持微观阶段');
      b.species = species;
      assumptions.push('从实际连通分量核对 ' + species);
    }
    for (const m of s.matchAll(
      /(主对象|配对对象|第三对象|跟踪(?:对象)?|键角中心|门编号|表编号)(?:为|=|#)?(\d+)/g,
    )) {
      const id = +m[2],
        key = { 配对对象: 'b', 第三对象: 'c', 门编号: 'gate', 表编号: 'meter' }[m[1]] || 'a';
      for (const k of ['a', 'b', 'c'])
        if (k !== key && b[k] === id && ['a', 'b', 'c'].includes(key)) b[k] = b[key];
      b[key] = id;
    }
    if (
      !isSI &&
      /隔离平面|加隔板|加入绝对平面/.test(s) &&
      !p.parts.some((o) => o.kind === 'plane')
    ) {
      const a = p.parts[b.a - 1]?.values,
        c = p.parts[b.b - 1]?.values;
      if (!a || !c) throw Error('自动隔离需要两个可定位对象');
      p.parts.push(
        B.part(p, 'plane', { x: (a.x + c.x) / 2, ry: 90, separate: 'block', solid: 'pass' }),
      );
    }
    // Resolve each vector against its own subject before the commas inside it
    // are split into separate conditions. A velocity label never adds a body.
    s = s.replace(
      /(?:电子|质子|中子|主对象|对象#?\d+|器材#?\d+|粒子#?\d+)(?:的)?(?:初始速度|初速度|初速|速度|位置|坐标)[:=为]?\([^)]+\)(?:[åÅ]\/fs|nm\/fs|pm\/fs|cm\/s|m\/s|[åÅ]|mm|cm|nm|pm|m)?/gi,
      (clause) => {
        const id = idFor(p, clause);
        const body = Lab.objects(p).find((o) => o.id === id);
        const name = Object.keys(particles).find((k) => clause.startsWith(k));
        if (!body || (name && body.k !== particles[name]))
          throw Error('三维初态找不到对应粒子，请指定对象编号');
        if (id < (p.source?.world.next || 1)) throw Error('请在原场景中修改已导入物体的三维向量');
        const rest = vectorsInto(p, clause, id - (p.source?.world.next || 1) + 1);
        if (rest.includes('(')) throw Error('三维向量需包含三个数值与对应单位');
        return '';
      },
    );
    s = vectorsInto(p, s, b.a - (p.source?.world.next || 1) + 1);
    if (/(?:初始速度|初速度|初速|速度|位置|坐标)[:=为]?\(/.test(s))
      throw Error('三维向量需包含三个数值与对应单位');
    const dt = B.kinds[p.kit].dt;
    const duration =
      /(?:观察|观测|运行|(?<!成键)时长|持续模拟|模拟|经过|持续时间)(?:到|为)?(\d*\.?\d+)(fs|ps|ms|s|步)|(\d*\.?\d+)(fs|ps|ms|s)后/i.exec(
        s,
      );
    if (duration) {
      const t = +(duration[1] || duration[3]),
        u = duration[2] || duration[4];
      const n = u === '步' ? t : convert(t, u, isSI ? 's' : 'fs') / dt;
      if (Math.abs(n - Math.round(n)) > 1e-7)
        throw Error('观察时长必须为 ' + dt + ' ' + (isSI ? 's' : 'fs') + ' 的整数倍');
      p.values.steps = Math.round(n);
      s = s.replace(duration[0], '');
    }
    let budget = +(
      s.match(/(?:最多|预算|试算|尝试|迭代)(\d+)(?:组|轮|次)/)?.[1] ||
      old?.budget ||
      24
    );
    s = s.replace(/(?:最多|预算|试算|尝试|迭代)\d+(?:组|轮|次)/g, '');
    const defs = B.readouts(p);
    const controls = S.controls(p);
    let observed = null;
    const watch = new Set();
    function putVariable(k, min, max) {
      const f = controls[k];
      if (!f) throw Error('该器材没有可调量 ' + k);
      if (!(min < max) || min < f.min || max > f.max)
        throw Error(f.name + ' 搜索范围不在 ' + f.min + ' 至 ' + f.max + ' ' + f.unit + ' 内');
      if (vars.some((v) => v.key === k)) throw Error(f.name + ' 搜索范围重复');
      const initial = S.value(p, k);
      if (initial < min || initial > max) {
        if (fixed.has(k)) throw Error(f.name + ' 的指定初值不在搜索区间内');
        assign(p, k, (min + max) / 2);
      }
      vars.push({ key: k, min, max });
    }
    function consume(text) {
      if (!text) return;
      const setting = matching(text, settings),
        target = matching(text, targets);
      const asControl =
        !!setting &&
        (!target ||
          (setting.index < target.index &&
            (setting.index + setting.token.length > target.index ||
              /\d/.test(text.slice(setting.index + setting.token.length, target.index)))) ||
          (setting.index === target.index && setting.token.length >= target.token.length));
      const item = asControl ? setting : target;
      if (!item) return;
      const after = text.slice(item.index + item.token.length);
      const amount = quantity.exec(after);
      const request = /要求|希望|目标|尽量|至少|不超过|达到|测量|观察|记录|测出/.test(text);
      if (!asControl) {
        const key = target.key,
          def = defs[key];
        if (!def) {
          if (request || amount) throw Error('此场景没有 ' + target.token + ' 的有效观测通道');
          return;
        }
        observed ??= key;
        watch.add(key);
        const op = /尽量小|最小化|尽可能小|降至最低/.test(text)
          ? 'min'
          : /尽量大|最大化|尽可能大|越大越好/.test(text)
            ? 'max'
            : /不超过|不高于|最多|小于等于|至多|≤/.test(text)
              ? 'atMost'
              : /至少|不低于|不少于|≥/.test(text)
                ? 'atLeast'
                : 'target';
        if (!amount && op !== 'min' && op !== 'max') return;
        if (amount && amount[3]) throw Error('目标区间请写成至少和不超过两项要求');
        const g = S.goal(p, key, op, amount ? convert(+amount[1], amount[2], def.unit) : def.goal);
        const tol = after.match(/(?:±|容差)(\d*\.?\d+)/);
        if (tol) g.tolerance = +tol[1];
        goals.push(g);
      } else {
        if (!amount) return;
        const key = setting.key.startsWith('@')
          ? address(p, idFor(p, text), setting.key.slice(1))
          : setting.key;
        const f = controls[key];
        if (!f) throw Error('当前对象不支持 ' + setting.token + '，请检查所选物体或实验量纲');
        const v = convert(+amount[1], amount[2] || amount[4], f.unit);
        if (amount[3] !== undefined)
          putVariable(key, v, convert(+amount[3], amount[4] || amount[2], f.unit));
        else {
          if (fixed.has(key) && S.value(p, key) !== v)
            throw Error(f.name + ' 重复赋值，需注明对象编号');
          fixed.add(key);
          assign(p, key, v);
          if (own(p.values, key)) explicit.add(key);
        }
      }
      if (amount) {
        const rest = after.slice(amount.index + amount[0].length);
        if (rest.length >= 2 && /\d/.test(rest) && !/±|容差/.test(rest)) consume(rest);
      }
    }
    for (const clause of s.split(/[;,]/)) {
      if (!clause) continue;
      if (
        options.details &&
        /(?:测量|记录|观测|读取|测出|测定)(?!仪表|结果|数据)/.test(clause) &&
        !matching(clause, targets) &&
        !matching(clause, settings) &&
        !/^(?:观测|记录)\d+(?:fs|s|步)$/.test(clause)
      )
        notes.push('未识别观测「' + clause + '」');
      if (/(?:质子数|中子数|电子数)/.test(clause) && !/束缚|自由|核外/.test(clause)) continue;
      if (
        !matching(clause, settings) &&
        !matching(clause, targets) &&
        /\d/.test(clause) &&
        !(
          /\d(?:颗|个)(?:小球|钢球|木块|球|方块)/.test(clause) && !/\d(?:kg|cm|m|s)/.test(clause)
        ) &&
        !/质子|电子|氢原子|氮原子|碳原子|氧原子|中子|离子|[HOCN]\d|He\+|对象|门编号|表编号|主对象|配对对象|第三对象|\d球|\d个小球|跟踪/i.test(
          clause,
        )
      )
        notes.push('未识别条件「' + clause + '」');
      consume(clause);
    }
    if (!old) observed = interpret(p, s, defs, observed, goals, assumptions);
    if (old) {
      for (const v of old.variables)
        if (!vars.some((x) => x.key === v.key) && !fixed.has(v.key)) vars.push(v);
      if (!/只看|只测|清除目标/.test(s))
        for (const g of old.goals) if (!goals.some((x) => x.key === g.key)) goals.push(g);
    }
    const keys = goals.map((g) => g.key);
    if (isSI && !keep && !b.meter && p.parts.length < 24) {
      // Install a real independent sampling channel. No values are written to it.
      const channel = {
        posz: 'z',
        velx: 'vx',
        vely: 'vy',
        velz: 'vz',
        speed: 'speed',
        kinetic: 'kinetic',
        extension: 'extension',
        sphereK: 'sphereK',
        bathHeat: 'bathHeat',
        buoyancy: 'buoyancy',
      };
      const ch = [...keys, observed].map((k) => channel[k]).find(Boolean) || 'speed';
      const a = Lab.objects(p).find((o) => o.id === b.a);
      if (a) {
        p.parts.push(
          B.part(p, 'meter', {
            subject: b.a,
            channel: ch,
            every: 1,
            x: a.x - 1.65,
            y: a.y + 0.25,
            z: a.z + 0.6,
          }),
        );
        b.meter = p.parts.length;
        assumptions.push('自动连接 ' + D.meter.channels[ch][0] + '表到 #' + b.a);
      }
    }
    if (!keep) assumptions[0] = '由空白逐件放入 ' + p.parts.length + ' 件';
    const fallback = isSI
      ? b.gate
        ? 'gateTime'
        : b.spring
          ? 'period'
          : 'posz'
      : b.groups.length
        ? 'bond'
        : b.b
          ? 'distance'
          : 'speed';
    const metric = keys[0] || observed || fallback;
    if (!own(B.readouts(p), metric)) throw Error('该观测缺少装置');
    p.name = (isSI ? '自由力学' : '粒子与物质') + ' · ' + B.readouts(p)[metric].name;
    const next = B.choice(p, metric);
    next.mode = 'compare';
    if (
      !goals.length &&
      /优化|调节|达到目标|目标为/.test(s) &&
      !/只观察/.test(s) &&
      !(options.defer && vars.length)
    )
      notes.push('需要明确目标数值或最大化、最小化方向，当前仅可试跑');
    if (
      goals.length &&
      !vars.length &&
      /磁场/.test(s) &&
      p.kit === 'micro' &&
      !fixed.has('bench.magZ') &&
      !/磁场[XY]|[XY]磁场/i.test(s)
    ) {
      putVariable('bench.magZ', -120000, 120000);
      assumptions.push('沿 Z 轴搜索磁场，保留初速度');
    }
    const declared = vars.map((x) => x.key);
    if (goals.length && !vars.length && !options.stationary) {
      for (const v of preferred(p, goals)) {
        if (
          vars.length >= Math.min(3, goals.length + 1) ||
          vars.some((x) => x.key === v.key) ||
          !controls[v.key] ||
          fixed.has(v.key)
        )
          continue;
        const g = controls[v.key],
          x = S.value(p, v.key);
        putVariable(
          v.key,
          Math.max(g.min, Math.min(x, v.min)),
          Math.min(g.max, Math.max(x, v.max)),
        );
      }
      if (vars.length)
        assumptions.push('推荐调节 ' + vars.map((v) => controls[v.key].name).join('、'));
    }
    if (goals.length && !vars.length && !options.allowFixed)
      throw Error('没有剩余的可调条件，请声明允许调整的参数及上下限');
    if (
      vars.some((v) => /^bench\.(bend|depth|drag|dwell|competition|coupling|hopping)$/.test(v.key))
    )
      assumptions.push('包含力场拟合，不能作为独立的现实预测');
    if (!goals.length && vars.length) {
      if (options.defer) {
        if (vars.length > 5 || new Set(vars.map((v) => v.key)).size !== vars.length)
          throw Error('前段只允许 1–5 个不重复的回溯变量');
        assumptions.push(
          '本段先按初值测量，后段受阻时可回调 ' + vars.map((v) => controls[v.key].name).join('、'),
        );
      } else notes.push('已取区间内初值，需补充目标才能执行优化');
    }
    const plan =
      goals.length && vars.length
        ? S.attach(next, { goals, variables: vars, budget })
        : B.validate(next);
    const matches = [...explicit].map((id) => ({
      id,
      label: controls[id].name,
      unit: controls[id].unit,
      value: plan.values[id],
    }));
    return {
      plan,
      matches,
      assumptions,
      route: { source: keep ? '沿用当前实验' : '空白推演', key: plan.kit },
      notes,
      review: !!notes.length,
      ...(options.details && {
        fixed: [...fixed],
        requested: declared,
        ranges: structuredClone(vars),
        goals,
        budget,
        observed,
        watch: [...watch],
      }),
      alternatives: [],
    };
  }
  const observedKey = (s) => matching(s, targets)?.key;
  return {
    plan,
    active,
    examples,
    normal,
    formula,
    infer,
    inventory,
    convert,
    explicitMicro,
    observedKey,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveInventor;
