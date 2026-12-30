'use strict';
// Local, inspectable vocabulary. A question produces a draft, never a running
// page. Unrecognised units and contradictory statements require review.
const LiveQuestions = (() => {
  const B =
    typeof module === 'object' && module.exports ? require('./live-builder.js') : LiveBuilder;
  const examples = [
    ['月球反弹', '在月球上从 2 米高处释放 500 克的小球，怎样让它第一次反弹到 0.8 米？'],
    [
      '双球对撞',
      '质量分别是 1 kg 和 2 kg 的两球以 3 m/s 和 1 m/s 相向碰撞，恢复系数 0.8，测 B 球速度。',
    ],
    ['合成水', '让两对质子和电子靠近一个氧原子形成水分子，15 fs 后测量键角。'],
    ['氮气极化', 'N₂ 核间距 2.1 a₀，在 Z 方向施加 0.01 V/Å 电场，观察横向极化率。'],
    ['单变量对照', '地球和月球上，把同一个球从 2 米处释放，真空下谁先落地？'],
  ];
  const intents = [
    [
      'cascade',
      /连锁装置|斜坡碰撞与弹簧车|连锁碰撞|斜[坡面].*(?:弹簧|放行)|弹簧.*(?:小车|光电门)|cascade/,
    ],
    ['piston', /气缸|气室|活塞|气压做功|piston/],
    ['drive', /四轮[车驱动]|驱动车|电机|轮胎|车轮|打滑|打滑率|motor|wheel/],
    ['cart', /小车|滑车|推车|坡道.*车|cart/],
    ['spring', /弹簧|劲度|简谐|振子|spring/],
    ['timing', /双门|光电门测速|双光电门|两道光电门|photogate/],
    ['spin', /偏心撞|偏心碰|自转|偏心冲击/],
    ['chain', /牛顿摆|传撞|传递动量|接力碰撞/],
    [
      'mass',
      /轻重球|同力|(?:不同质量|质量分别).*(?:同一|相同).*力|相同.*力.*(?:不同质量|质量分别)|同样的力.*球/,
    ],
    ['exchange', /三体换键|三体反应|换键|氮原子.*羟基/],
    ['water', /水分子|h2o|合成水|生成水|形成水|氧原子.*(?:氢|质子)|氢原子.*氧原子|water/],
    ['formaldehyde', /甲醛|ch2o|h2co/],
    ['carbon', /二氧化碳|co2/],
    ['formyl', /甲酰|hco/],
    ['methylene', /亚甲基|ch2|单重态.*偶极|methylene/],
    ['methane', /甲烷|ch4|methane/],
    ['methyl', /(?<!次)甲基|ch3/],
    ['methylidyne', /次甲基|甲炔|\bch\b/],
    ['ammonia', /氨气|氨分子|nh3/],
    ['amino', /氨基|nh2/],
    ['nitro', /二氧化氮|no2/],
    ['nitric', /一氧化氮|\bno\b/],
    ['monoxide', /一氧化碳|\bco\b/],
    ['nitrogen', /氮分子|氮气|n2|nitrogen/],
    ['oxygen', /氧气|氧分子|o2/],
    [
      'pair',
      /双氢(?!分子)|(?:2|两|二)个?颗?氢原子|氢原子.*(?:碰撞|分离|相遇|相向|靠近|束缚)|h[-–+]h/,
    ],
    ['dihydrogen', /氢分子|氢气|h2|(?:两|2)对.*质子/],
    ['atom', /氢原子|质子.*电子|电子.*质子|氢核|绕核|电子轨道|hydrogen atom/],
    ['launch', /平抛|斜抛|抛体|抛物线|射程|抛出|投掷|水平抛|落点|发射|projectile|throw/],
    ['duel', /对撞|相向|相撞|迎面|两球碰|碰撞|撞击|collision|collide/],
    [
      'drop',
      /自由落体|下落|跌落|落下|落地|触地|反弹|回弹|掉落|高处.*释放|释放.*球|从.+松手|坠落|drop|bounce|free fall/,
    ],
    ['incline', /斜面|斜坡|坡道|incline/],
  ];
  const words = {
    ball: '(?:小球|钢球|球体|碰撞球|(?<![月地星火气])球)',
    box: '(?:立方体|方块|木块)',
    wheel: '圆柱轮',
    board: '(?:有限板|斜板)',
    timer: '光电门',
    meter: '(?:数字仪表|测速表|仪表)',
    cell: '气室',
    plane: '(?:绝对平面|平面|地板)',
    beam: '光源',
    screen: '光屏',
    gate: '小孔板',
    probe: '探针',
    p: '质子',
    e: '电子(?!态|结构|轨道|云)',
    h: '氢原子',
    o: '氧原子',
    n: '氮原子',
    c: '碳原子',
    m: '氢分子',
  };
  function normalise(q) {
    const digits = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    return q
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[−－]/g, '-')
      .replace(/μ/g, 'µ')
      .replace(
        /([零一二两三四五六七八九]?十[一二三四五六七八九]?|[零一二两三四五六七八九])(?=(?:点[零一二两三四五六七八九]+)?(?:千克|米|公斤|厘米|克|秒|度|牛|步|倍))/g,
        (s) =>
          s.includes('十')
            ? String((digits[s[0]] || 1) * 10 + (digits[s.at(-1)] || 0))
            : String(digits[s]),
      )
      .replace(
        /(\d)点([零一二两三四五六七八九]+)/g,
        (_, a, b) => a + '.' + [...b].map((x) => digits[x]).join(''),
      )
      .replace(/a[_\s]?0\b/g, 'a₀')
      .replace(/(?:毫秒)/g, 'ms')
      .replace(/飞秒/g, 'fs')
      .replace(/(?:米每二次方秒|米每平方秒|米\/秒\^?2|m\/s\^2|m·s-2)/g, 'm/s2')
      .replace(/(?:米每秒|米\/秒)/g, 'm/s')
      .replace(/(?:毫米)/g, 'mm')
      .replace(/(?:厘米|公分)/g, 'cm')
      .replace(/纳米/g, 'nm')
      .replace(/千克|公斤/g, 'kg')
      .replace(/毫克/g, 'mg')
      .replace(/克/g, 'g')
      .replace(/(?:千帕)/g, 'kpa')
      .replace(/(?:牛顿每米|牛每米|牛顿\/米)/g, 'n/m')
      .replace(/毫摩尔/g, 'mmol')
      .replace(/伏特?\/埃/g, 'v/å')
      .replace(/埃/g, 'å')
      .replace(/米/g, 'm')
      .replace(/秒/g, 's')
      .replace(/立方å/g, 'å3')
      .replace(/°/g, '度')
      .replace(/每立方m/g, '/m3')
      .replace(/(\d)\s*牛(?:顿)?/g, '$1n')
      .replace(/(\d)\s*度/g, '$1度')
      .replace(/\s+/g, ' ')
      .trim();
  }
  const units = {
    'm/s2': ['m/s²', 1],
    'm/s': ['m/s', 1],
    'cm/s': ['m/s', 0.01],
    'km/h': ['m/s', 1 / 3.6],
    'kg/m3': ['kg/m³', 1],
    'å/fs': ['Å/fs', 1],
    'å/fs2': ['Å/fs²', 1],
    'v/å': ['V/Å', 1],
    'v/nm': ['V/Å', 0.1],
    'n/m': ['N/m', 1],
    'n·s/m': ['N·s/m', 1],
    'n·m': ['N·m', 1],
    'rad/s': ['rad/s', 1],
    rpm: ['rad/s', Math.PI / 30],
    'a₀': ['a₀', 1],
    bohr: ['a₀', 1],
    å3: ['Å³', 1],
    å: ['Å', 1],
    pm: ['Å', 0.01],
    nm: ['Å', 10],
    m: ['m', 1],
    cm: ['m', 0.01],
    mm: ['m', 0.001],
    kg: ['kg', 1],
    g: ['kg', 0.001],
    mg: ['kg', 1e-6],
    kpa: ['kPa', 1],
    pa: ['kPa', 0.001],
    n: ['N', 1],
    fs: ['fs', 1],
    ms: ['s', 0.001],
    s: ['s', 1],
    mmol: ['mmol', 1],
    mol: ['mmol', 1000],
    d: ['D', 1],
    度: ['°', 1],
    步: ['步', 1],
    倍: ['×', 1],
    '%': ['%', 0.01],
    k: ['K', 1],
    l: ['L', 1],
    ev: ['eV', 1],
    '°c': ['℃', 1],
  };
  const scanner = new RegExp(
    '(?<![a-zå0-9_.])([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?)\\s*(' +
      Object.keys(units)
        .sort((a, b) => b.length - a.length)
        .join('|') +
      ')?(?![a-zå0-9./])',
    'gu',
  );
  const qualitative =
    /月球|月面|重力|地球|真空|无空气|空气密度|无摩擦|光滑|无重力|失重|电场|(?:空白|自定义|自由搭建|实验环境)|无风/;
  const isComparison = /比较|对比|对照|分别|相比|两组|各自|差异|区别/;
  const wantsTarget =
    /希望|优化到|达到|目标|接近|控制在|等于|调至|调到|调整到|反弹到|回弹到|弹起到|尽量靠近|target/;
  function parse(input, kitHint = null, extended = false) {
    const max = extended ? 1600 : 400;
    if (typeof input !== 'string' || input.trim().length === 0 || input.length > max)
      throw Error('请用 1 至 ' + max + ' 字描述想验证的问题');
    const text = normalise(input);
    const notes = [],
      matches = [],
      explicit = new Set(),
      unexpected = [];
    let pairedAxis = null;
    const options = intents.filter(([, re]) => re.test(text)).map(([k]) => k);
    const custom = /^(?:空白|自定义|自由搭建)|空白(?:微观|场景|实验台|环境)/.test(text);
    let key = custom ? null : options[0];
    if (!custom) {
      if (/水分子|h2o/.test(text)) key = 'water';
      if (/次甲基/.test(text)) key = 'methylidyne';
      if (/(?:斜面|斜坡).*(?:撞|球)/.test(text) && !['cart', 'cascade', 'drive'].includes(key))
        key = 'incline';
      if (
        !key &&
        /(?:高|重力|释放|真空|月球|地球)/.test(text) &&
        /小球|钢球|物体|石头|球体|[个颗]球/.test(text)
      )
        key = 'drop';
      if (!key && /速度.*球|球.*速度/.test(text)) key = 'duel';
    }
    const hasPart = Object.values(words).some((s) => new RegExp(s).test(text));
    if (!key && (custom || qualitative.test(text) || hasPart))
      key =
        /微观|质子|电子|[氢氧碳氮]原子|电场|光源/.test(text) &&
        !/小球|碰撞球|方块|气室|光电门|仪表/.test(text)
          ? 'micro'
          : 'blank';
    if (typeof kitHint === 'string' && Object.hasOwn(B.kinds, kitHint)) key = kitHint;
    if (!key)
      return {
        plan: null,
        matches,
        notes: ['未能匹配现有实验。请写出对象和动作，例如“小球从 2 米处落下”，或手动选一种装置。'],
        alternatives: [],
      };
    let plan = B.initial(key);
    const k = B.kinds[key],
      v = plan.values,
      schema = k.schema;
    const alternatives = options.filter((o) => o !== key).slice(0, 3);
    function assign(id, value, label) {
      if (!Object.hasOwn(schema, id)) return false;
      const f = schema[id];
      if (
        f.options
          ? !Object.hasOwn(f.options, value)
          : !Number.isFinite(value) ||
            value < f.min ||
            value > f.max ||
            (f.unit === '步' && !Number.isInteger(value))
      ) {
        notes.push(
          (label || f.name) +
            ' 超出可用范围' +
            (f.options ? '' : '（' + f.min + ' 至 ' + f.max + ' ' + f.unit + '）') +
            '，保留原值',
        );
        return true;
      }
      if (explicit.has(id) && v[id] !== value) {
        if (
          !pairedAxis &&
          plan.metric &&
          plan.mode === 'compare' &&
          isComparison.test(text) &&
          !f.options &&
          B.axes(plan).includes(id)
        ) {
          plan.axis = id;
          plan.other = value;
          pairedAxis = id;
          return true;
        }
        notes.push(f.name + ' 出现多个值，采用后一个');
      }
      v[id] = value;
      explicit.add(id);
      return true;
    }
    const has = (id) => Object.hasOwn(schema, id);
    const metric = (id) => {
      if (Object.hasOwn(k.read, id)) plan = B.choice(plan, id);
    };
    if (key === 'drop' || key === 'launch' || key === 'hurdle') {
      if (/用时|多久|时间|谁先|先落|几秒|几时|何时|多长/.test(text) && !/反弹|回弹/.test(text))
        metric('landing');
      if (/落地速|触地速|着地速/.test(text)) metric('impact');
      if (/最高|顶点/.test(text)) metric('height');
    }
    if (key === 'water' && /键长/.test(text) && !/键角/.test(text)) metric('bond');
    if (/横向极化|垂直极化|垂直分量/.test(text)) metric('transverse');
    if (/诱导偶极/.test(text)) metric('induced');
    if (/末速|车速/.test(text)) metric('finalSpeed');
    if (/碰撞时间|何时相撞|多久.*撞/.test(text)) metric('hitTime');
    if (/伸长/.test(text) && !/周期/.test(text)) metric('extension');
    const pair = (axis, other) => {
      if (!plan.metric || !B.axes(plan).includes(axis)) return false;
      plan.axis = axis;
      plan.other = other;
      plan.mode = 'compare';
      pairedAxis = axis;
      return true;
    };
    if (k.macro) {
      const earth = /地球|地面重力/.test(text),
        moon = /月球|月面/.test(text);
      const both = earth && moon;
      if (both) {
        const earthFirst = text.search(/地球|地面重力/) < text.search(/月球|月面/);
        assign('gravity', earthFirst ? 9.81 : 1.62);
        assign('air', 0);
        if (pair('gravity', earthFirst ? 1.62 : 9.81)) notes.push('两组都按真空计算，只改变重力');
      } else {
        if (moon) {
          assign('gravity', 1.62);
          assign('air', 0);
        }
        if (earth) assign('gravity', 9.81);
        if (/无重力|失重|零重力|无引力|忽略重力/.test(text)) assign('gravity', 0);
      }
      const vacuum = /真空|无空气|没有空气|忽略空气|不计空气|无阻力/.test(text);
      const withAir = /有空气|空气中|空气环境|考虑空气|和空气|与空气|空气和真空|空气与真空/.test(
        text,
      );
      if (vacuum) assign('air', 0);
      else if (withAir) assign('air', 1.225);
      if (vacuum && withAir && !both && isComparison.test(text)) pair('air', 1.225);
      if (/无摩擦|光滑|忽略摩擦/.test(text)) assign('mu', 0);
      if (/完全弹性/.test(text)) assign('rest', 1);
      if (/完全非弹性|不反弹/.test(text)) assign('rest', 0);
      if (/静止释放|从静止/.test(text)) assign('vz', 0);
      if (/水平抛|平抛/.test(text)) assign('pitch', 0);
    }
    if (has('wave')) {
      if (/脉冲/.test(text)) assign('wave', 'pulse');
      else if (/交变|余弦|周期场/.test(text)) assign('wave', 'cosine');
      if (/无场|无电场|关闭电场/.test(text)) {
        for (const a of ['ex', 'ey', 'ez']) assign(a, 0);
      }
    }
    if (/(?:无|关闭|取消)耗散/.test(text)) {
      if (has('cooling')) assign('cooling', 0);
      if (has('damping')) assign('damping', 0);
    }
    const items = [...text.matchAll(scanner)].map((m) => ({
      raw: m[0].trim(),
      unit: m[2] ? units[m[2]][0] : '',
      n: Number(m[1]) * (m[2] ? units[m[2]][1] : 1),
      at: m.index,
      end: m.index + m[0].length,
      sign: /^[-+]/.test(m[1]),
      factor: m[2] ? units[m[2]][1] : 1,
    }));
    const massCount = items.filter((x) => x.unit === 'kg').length;
    const speedCount = items.filter((x) => x.unit === 'm/s' || x.unit === 'Å/fs').length;
    let fieldSet = false;
    for (const [i, item] of items.entries()) {
      const { raw, at, end } = item;
      let unit = item.unit;
      let n = +item.n.toPrecision(12);
      const left = text.slice(Math.max(items[i - 1]?.end || 0, at - 21), at).trim();
      const right = text
        .slice(end, items[i + 1]?.at || text.length)
        .trim()
        .slice(0, 13);
      const ctx = left
        .split(/[，,。；;？?]/)
        .at(-1)
        .trim();
      const hint = ctx + '#' + right.split(/[，,。；;？?]/)[0];
      if (!unit && /^(?:和|与|、|以及|分别|或|到|至|vs)$/i.test(right) && items[i + 1]?.unit) {
        unit = items[i + 1].unit;
        n = +(Number(raw) * items[i + 1].factor).toPrecision(12);
      }
      const put = (id, x = n) => assign(id, x, raw);
      const target = B.selected(plan);
      if (!unit && /^(个|颗|对|块|件|道|台|次|组|只|辆|种|份|枚|号)/.test(right)) continue;
      if (!unit && /^[个二三]?[质电氢氧氮碳]/.test(right)) continue;
      if (
        !unit &&
        /(?:第|物体|编号|球|原子|电子|质子)$/.test(ctx) &&
        !/^(?:米|克|秒|度)/.test(right)
      )
        continue;
      if (
        target &&
        (wantsTarget.test(ctx) || /(?:反弹|回弹|弹起|射程)(?:高度)?(?:达到|为)?$/.test(ctx)) &&
        (!unit || target.unit === unit) &&
        !/(恢复|摩擦)系数|重力加速度|质量|空气密度/.test(ctx) &&
        !/从|初始/.test(ctx.slice(-2))
      ) {
        if (Number.isFinite(n) && Math.abs(n) <= 1e6) {
          plan.mode = 'target';
          plan.goal = n;
          continue;
        }
      }
      if (unit === '步' && put('steps')) continue;
      if (unit === 'fs' && has('cycle') && /周期|脉宽|脉冲宽度/.test(ctx) && put('cycle')) continue;
      if ((unit === 's' || unit === 'fs') && unit === k.unit) {
        const steps = Math.round(n / k.dt);
        if (Math.abs(steps * k.dt - n) > 1e-7)
          notes.push('观察时长按固定步长换算为 ' + steps + ' 步');
        put('steps', steps);
        continue;
      }
      if (
        unit === 'm/s²' &&
        k.macro &&
        put(/x方向|重力x/.test(ctx) ? 'gx' : /y方向|重力y/.test(ctx) ? 'gy' : 'gravity')
      )
        continue;
      if (unit === 'kg/m³' && put('air')) continue;
      if (unit === 'kg') {
        if (key === 'duel' || key === 'spring' || key === 'mass') {
          if (
            put(/(?:b球|球b|第二|右球|另一)/.test(ctx) || explicit.has('mass') ? 'massB' : 'mass')
          )
            continue;
        } else if (put('mass')) continue;
      }
      if (unit === 'm/s' || unit === 'Å/fs') {
        if ((unit === 'm/s' && !k.macro) || (unit === 'Å/fs' && k.macro)) {
          unexpected.push(raw);
          continue;
        }
        if (/风速|风力|横风|逆风/.test(ctx) || /^的?(?:风速|横风)/.test(right)) {
          if (put('windX', /逆风|向左|负/.test(ctx) ? -Math.abs(n) : n)) {
            if (!explicit.has('air') && v.air === 0) assign('air', 1.225);
            continue;
          }
        }
        if (putVelocity()) continue;
        function putVelocity() {
          if (has('vxB')) {
            const second = explicit.has('vx') || /第二|b球|球b|右球|另一/.test(ctx);
            const towards = /相向|迎面|对撞|靠近/.test(text);
            if (/向左/.test(ctx) || (second && !item.sign && towards)) n = -Math.abs(n);
            if (!second && speedCount === 1 && towards) put('vxB', -Math.abs(n));
            return put(second ? 'vxB' : 'vx');
          }
          if (has('vz')) return put('vz', /向下|下抛/.test(ctx) ? -Math.abs(n) : n);
          return put('speed') || put('incoming') || put('approach');
        }
      }

      if (unit === 'm') {
        if (/半径/.test(ctx) || /^的?半径/.test(right)) {
          if (put('radius')) continue;
        }
        if (/直径/.test(ctx) || /^的?直径/.test(right)) {
          if (put('radius', n / 2)) continue;
        }
        if (put('height') || put('length') || put('offset')) continue;
      }
      if (unit === '°' && (put('angle') || put('tilt') || put('pitch'))) continue;
      if (
        (unit === 'N/m' && put('stiffness')) ||
        (unit === 'N·s/m' && put('damping')) ||
        (unit === 'mmol' && put('amount')) ||
        (unit === 'kPa' && put('outside')) ||
        (unit === 'N' && put('fx')) ||
        (unit === 'rad/s' && put('motor')) ||
        (unit === 'N·m' && put('limit'))
      )
        continue;
      if (unit === 'V/Å') {
        const axis = /(?:x|轴向|沿键|平行)/.test(hint) ? 'x' : /y/.test(hint) ? 'y' : 'z';
        if (has('ex') && !fieldSet) {
          v.ex = v.ey = v.ez = 0;
          fieldSet = true;
        }
        if (put(has('ex') ? 'e' + axis : { x: 'field', y: 'fieldY', z: 'fieldZ' }[axis])) continue;
      }
      if (unit === 'a₀' && put('bohr')) continue;
      if (unit === 'Å') {
        if (has('bohr') && put('bohr', +(n / B.bohr).toFixed(8))) continue;
        if (has('r1')) {
          if (explicit.has('r1')) put('r2');
          else {
            put('r1');
            if (items.filter((x) => x.unit === 'Å').length === 1) put('r2');
          }
          continue;
        }
        if (put('distance') || put('offset')) continue;
      }
      if (!unit || unit === '%' || unit === '×') {
        const lookup = [
          [/恢复系数|回弹系数|反弹系数|弹性系数|弹性碰撞系数|restitution/, 'rest'],
          [/摩擦|摩擦系数|摩擦因数|friction/, 'mu'],
          [/空气密度/, 'air'],
          [/重力|\bg\s*=/, 'gravity'],
          [/阻尼/, 'damping'],
          [/伸缩耗散/, 'drag'],
          [/耗散/, 'cooling'],
          [/初速度|初速/, 'vx'],
          [/劲度|刚度/, 'stiffness'],
          [/电荷作用|库仑/, 'electric'],
          [/速度倍率|环绕速度/, 'ratio'],
          [/作用强度|双氢势/, 'strength'],
          [/跨组/, 'cross'],
          [/倍率|倍速/, 'rate'],
        ];
        const id = lookup.find(([re, id]) => has(id) && re.test(ctx))?.[1];
        if (id && put(id, id === 'rate' ? String(n) : n)) continue;
      }
      unexpected.push(raw);
    }
    if (
      massCount === 1 &&
      has('massB') &&
      /均为|各(?:为|重)|每个|同样重|等质量/.test(text) &&
      explicit.has('mass')
    )
      assign('massB', v.mass);
    if (plan.metric && plan.mode === 'compare' && !pairedAxis) {
      if (/最大化|尽可能大|越大越好|最高|更高|最远|更远|最长|最大|最高点|最慢落地/.test(text))
        plan.mode = 'max';
      else if (/最小化|尽可能小|越小越好|最低|最短|最小|最快落地/.test(text)) plan.mode = 'min';
    }
    if (plan.metric && plan.mode !== 'compare' && explicit.has(plan.axis)) {
      const candidates = {
        bounce: 'height',
        range: 'pitch',
        landing: 'gravity',
        period: 'massB',
        transfer: 'massB',
        angle: 'cooling',
        gap: 'vxB',
      };
      const id = candidates[plan.metric];
      if (id && has(id) && !explicit.has(id)) {
        plan.axis = id;
        const f = schema[id];
        plan.other = f.value !== v[id] ? f.value : Math.min(f.max, v[id] + 5 * f.step);
      } else
        notes.push(
          '目标搜索会尝试改变已给出的「' + schema[plan.axis].name + '」，可手动换一个参数',
        );
    }
    if (plan.metric && plan.mode === 'compare' && plan.other === v[plan.axis]) {
      const f = schema[plan.axis];
      plan.other =
        f.value !== v[plan.axis]
          ? f.value
          : Math.max(f.min, Math.min(f.max, v[plan.axis] + f.step * 2));
    }
    if (key === 'micro' || key === 'blank' || /加入|再加|放入|放置|添加|加装|另加/.test(text)) {
      const customAll = key === 'micro' || key === 'blank';
      const placements = [];
      const ordinary = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6 };
      const query = (
        customAll ? text : text.slice(text.search(/加入|再加|放入|放置|添加|加装|另加/))
      ).replace(/\s+/g, '');
      for (const [kind, term] of Object.entries(words)) {
        for (const m of query.matchAll(
          new RegExp('(\\d+|一|二|两|三|四|五|六)?(?:个|块|台|件|颗|道|只|束|枚)?' + term, 'g'),
        )) {
          if (!B.allowed(plan).includes(kind)) {
            notes.push(m[0] + ' 需要宏观环境，未添加');
            continue;
          }
          if (
            !customAll &&
            !m[1] &&
            kind !== 'plane' &&
            kind !== 'timer' &&
            kind !== 'meter' &&
            kind !== 'beam'
          )
            continue;
          const count = m[1] ? (ordinary[m[1]] ?? Number(m[1])) : 1;
          if (
            !Number.isSafeInteger(count) ||
            count < 1 ||
            count > 12 ||
            count + placements.length > 24
          ) {
            notes.push('一次最多为同类器材添加 12 件，合计 24 件');
            continue;
          }
          for (let i = 0; i < count; i++) placements.push({ kind, at: m.index });
        }
      }
      placements.sort((a, b) => a.at - b.at);
      const physical = placements.filter((o) => !['plane', 'meter'].includes(o.kind));
      let index = 0;
      const baseline = B.build(plan).edits[0].state.bodies;
      for (const { kind } of placements) {
        const p = B.part(plan, kind);
        if (kind === 'plane') {
          if (/穿透|放行|穿过/.test(text)) p.values.solid = 'pass';
          if (/吸附/.test(text)) p.values.solid = 'stick';
          if (/隔离/.test(text)) p.values.separate = 'block';
          if (/透光|透射/.test(text)) p.values.light = 'transmit';
          if (/光吸收|吸收光/.test(text)) p.values.light = 'absorb';
          if (/无摩擦|光滑/.test(text)) p.values.mu = 0;
        } else if (kind === 'meter') {
          const all = [...baseline.map((o) => o.k), ...plan.parts.map((o) => o.kind)],
            subject = all.findIndex((o) => ['ball', 'box', 'wheel', 'cell'].includes(o));
          if (subject < 0) {
            notes.push('仪表缺少在前的运动物体或气室，请先添加被测对象');
            continue;
          }
          p.values.subject = subject + 1;
          p.values.x = 1.5;
          if (all[subject] === 'cell') p.values.channel = 'pressure';
          else if (/高度/.test(text)) p.values.channel = 'z';
        } else p.values.x = +(1.5 * (index++ - (physical.length - 1) / 2)).toFixed(2);
        plan.parts.push(p);
      }
    }
    if (unexpected.length)
      notes.push('未采用或单位不匹配：' + unexpected.slice(0, 6).join('、') + '。请核对后手动设置');
    if (/磁场|温度|湿度|相对论|磁力|公转|火星|黑洞|电路|磁铁|空气温|水温|绝热/.test(text))
      notes.push('部分环境条件超出当前搭建器的可映射范围，请检查装置和默认参数');
    if (/三重态/.test(text) && key === 'methylene')
      notes.push('此处仅支持 CH₂ 单重态动态响应。三重态请使用电子态研究工具');
    if (k.macro && v.air === 0 && (v.windX || v.windY || v.windZ))
      notes.push('真空下风速不产生阻力');
    for (const id of explicit)
      matches.push({ id, label: schema[id].name, value: v[id], unit: schema[id].unit });
    B.validate(plan);
    const review = notes.some((n) => !n.startsWith('两组都按') && !n.startsWith('观察时长'));
    return { plan, notes: [...new Set(notes)], matches, alternatives, review };
  }
  return { parse, examples, normalise, units, scanner };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveQuestions;
