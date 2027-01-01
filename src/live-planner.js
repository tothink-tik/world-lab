'use strict';
// Question -> typed constraints -> checked notebook setup. No generated code or arbitrary object paths.
const LivePlanner = (() => {
  const node = typeof module === 'object' && module.exports;
  const B = node ? require('./live-builder.js') : LiveBuilder;
  const Q = node ? require('./live-questions.js') : LiveQuestions;
  const S = node ? require('./live-search.js') : LiveSearch;
  const I = node ? require('./live-intent.js') : LiveIntent;
  const A = node ? require('./live-assembly.js') : LiveAssembly;
  const inventor = node ? require('./live-inventor.js') : LiveInventor;
  const examples = [
    [
      '越障投球',
      '在地球空气中，从 1.2 米高处抛出质量 500 克、半径 5 厘米的小球，逆风 2 m/s。越过 3 米外高 1.6 米的挡板，净空至少 10 厘米。发射速度 5–12 m/s，仰角 15–70°。希望落点 6 米，飞行时间 1.10 秒，最高点不超过 2.8 米。',
    ],
    [
      '月球落球',
      '在月球上释放 500 克小球。释放高度 1 到 4 米，恢复系数 0.2 至 0.9。首次触地时间接近 1.8 秒，反弹高度 0.8 米，误差不超过 1 厘米。',
    ],
    [
      '两球对撞',
      '无重力下两球对撞，质量分别为 1 kg 和 2 kg，B 球初速 -1 m/s。调整 A 球速度 1~5 m/s 和恢复系数 0.2~1，首次碰撞时间 0.8 秒，碰后 B 球速度 1.1 m/s。',
    ],
    [
      '氮分子',
      'N₂ 初始核间距 1.9–2.4 a₀，Z 方向电场 0–0.02 V/Å。在 4.5 fs 后，让横向极化率接近 1.51 Å³，诱导偶极接近 0.006 D。',
    ],
    [
      '振动与阻尼',
      '两个球由弹簧连接，质量分别 1 和 2 kg。劲度系数 1–25 N/m，阻尼 0–2 N·s/m。观察 6 秒，振动周期 1.5 秒，末帧伸长接近 10 厘米。',
    ],
    [
      '水分子',
      '让两对电子和质子与氧原子组成水分子，观察 15 fs。靠近速度 0.005–0.06 Å/fs，伸缩耗散 0–0.25。目标键角 104.5°，平均键长 0.96 Å。',
    ],
    [
      '自由组装',
      '从空白实验台搭建，零重力；小球位置 (0,0,1) m，质量 500 g，速度 X 0.5–5 m/s，速度 Z 0–1 m/s；绝对平面 Z=0，恢复系数 0.74，摩擦系数 0.12；光电门位置 (2,0,1.5) m，探测半径 1 m；速度表绑定 1；观察 2 秒，要求过门时间 0.8 秒，最终高度 2.2 米。',
    ],
  ];
  const own = (o, k) => Object.hasOwn(o, k);
  const lower =
    /不小于|不能低于|不得低于|不低于|至少|最少|下限|大于等于|≥|>=|不少于|多于|超过|高于|大于/;
  const upper =
    /不超过|不得超过|不能超过|不能高于|不高于|不大于|至多|不多于|最多|控制在.*以内|上限|小于等于|≤|<=|低于|小于/;
  const max = /尽量大|最大化|尽可能大|越大越好|最长|最高$|最高[?？]|最远|更远|最大|maximize/;
  const min = /尽量小|最小化|尽可能小|越小越好|最低|最短|最小|minimize/;
  const optimise =
    /调节|调整|优化|可调|改变|调参|只改|可变|自动选择|仅调|搜索|调试|只许改|自由调|变量|只调|也调|允许调|放开/;
  const locked = /保持|固定|锁定|恒定|不变|不许改|不要调|不得改|不改变|不能改/;
  const fieldWords = {
    barX: /障碍位置|挡板位置|横杆位置|障碍距离|板距/,
    barHeight: /障碍高度|挡板高度|横杆高度|板高/,
    height:
      /发射高度|投掷高度|球底离地|释放高度|抛出高度|离地高度|初始高度|起始高度|起点高度|落下高度|起抛高度|落高|高度/,
    radius: /半径/,
    mass: /质量|载荷|负载|球重|车重|mass/,
    rest: /恢复系数|弹性系数|回弹系数|反弹系数|碰撞弹性|弹性因数|restitution/,
    mu: /摩擦(?:系数|因数)?|friction/,
    gravity: /重力(?:加速度)?|gravity/,
    air: /空气密度|气体密度|air density/,
    windX: /风速|逆风|顺风|横风|wind/,
    speed: /初(?:始)?速(?:度)?|发射速(?:度|率)?|抛出速(?:度|率)?|速度|速率|球速|速度大小|speed/,
    pitch: /仰角|发射角|抛出角|抛射角|投射角|速度方向|抛角|发射倾角|角度|pitch/,
    vx: /初?速度x|水平(?:初)?速度|初(?:始)?速(?:度)?|球速|入射速度|速度|vx/,
    vy: /初?速度y|y方向(?:初)?速度|vy/,
    vz: /初?速度z|竖直(?:初)?速度|垂直(?:初)?速度|下落初速|初(?:始)?速(?:度)?|vz/,
    planeZ: /平面中心z|平面高度|平面z|板面高度/,
    azimuth: /方位角|绕z旋转/,
    angle: /坡度|坡角|倾角|斜面角|初始键角|键角|角度|角度/,
    fx: /推力|水平力|外力/,
    motor: /转速|电机速度/,
    limit: /扭矩|转矩/,
    offset: /偏移/,
    stiffness: /劲度(?:系数)?|弹簧刚度|刚度|弹簧常数/,
    damping: /阻尼(?:系数)?|双氢耗散/,
    length: /原长|自然长度/,
    amount: /气量|物质的量/,
    outside: /外压|外界压强/,
    distance: /初始(?:核)?间距|初始距离|原子间距|轨道半径|间距/,
    ratio: /环绕速度(?:倍率)?|速度倍率|环绕倍率/,
    tilt: /轨道倾角|倾角/,
    bohr: /核间距(?:离)?|初始间距|初始键长|核距|原子距离|原子间距|键长/,
    approach: /靠近速(?:度|率)|接近速度|入射速度|相向速度|靠拢速度/,
    drag: /伸缩耗散|键耗散|振动耗散/,
    bend: /弯曲刚度|弯曲强度/,
    cooling: /俘获耗散|冷却系数/,
    depth: /势阱深度/,
    incoming: /入射速(?:度|率)/,
    strength: /双氢势|作用强度/,
    electric: /电荷作用|库仑作用/,
    cycle: /脉冲宽度|脉宽|场周期/,
    r1: /第一条键|第一条碳氢键|键长1|c[-–]h1/,
    r2: /第二条键|第二条碳氢键|键长2|c[-–]h2/,
  };
  const measureWords = {
    range:
      /落点(?:位置|距离)?|落地位置|射程|落地距离|水平距离|水平射程|落在(?:距起点)?|落到|飞到|飞出|投到|扔到|投进|命中|打到|水平飞行|目标位置|水平落距|range/,
    landing:
      /落地时间|触地时(?:间|刻)|着地时间|落地耗时|飞行时(?:间|长)|滞空(?:时间)?|首次落地|首次触地|首次着地|落地用时|在空中停留|飞行用时|飞行|下落时间|flight time/,
    bounce:
      /反弹高(?:度)?|回弹高(?:度)?|反弹到|回弹至|回弹到|反弹至|弹回|弹起(?:到)?|弹到|弹多高|弹起高|首跳|反弹|回弹/,
    impact: /触地(?:法向)?速度|(?:落地|着地)(?:时的?)?速(?:度|率)/,
    height: /顶点高度|最大高度|最高(?:点|离地|高度|处)?|峰值高度|上升到|顶峰|飞行高度|飞行峰值/,
    clearance: /净空|余隙|安全间隙|越障余量|高出板顶|越过余量|留出/,
    transfer:
      /(?:碰后|撞后|碰撞后|相撞后|末态|末帧)(?:的)?(?:b球|第二个球|球b|右球|b)?(?:的)?(?:x向|水平)?速(?:度|率)?|(?:b球|球b|第二个球|右球)(?:的)?(?:碰后|撞后|碰撞后|最终|末|最终的)(?:的)?速(?:度|率)?/,
    hitTime: /碰撞(?:时间|时刻|用时)|相撞(?:时间|时刻|用时)|首撞(?:时刻|时间)?|相遇时间|相碰时间/,
    period: /振动周期|震荡周期|振荡周期|周期/,
    extension: /末帧伸长|伸长(?:量)?|最终形变|剩余伸长/,
    dx: /水平位移|移动距离|行驶距离|滑行距离|位移|前进|走过|跑出|行驶|移动/,
    finalSpeed: /末帧车速|最终速度|末速|车速|末帧速度/,
    deltaV: /速度差|速差/,
    stroke: /行程|活塞位移|上升距离/,
    gap: /最终核间距|末帧核间距|末态距离|最终间距|最终距离/,
    separation: /末帧质子电子间距|末帧间距|最终间距|最终距离/,
    angle: /水分子夹角|键角|夹角|h-o-h/,
    bond: /键长|平均键长|键距/,
    nh: /n[-–]h间距|氮氢间距/,
    dipole: /永久偶极(?:矩)?|本征偶极/,
    induced: /诱导偶极(?:矩)?|感应偶极(?:矩)?|诱发偶极/,
    parallel: /轴向极化率|平行极化率|纵向极化率/,
    transverse: /横向极化率|垂直极化率|横向分量/,
    position: /最终高度|末帧高度|末帧z/,
    gateTime: /过门时间|过门时刻|光电门时间/,
    gateSpeed: /过门速率|过门速度|光电门速率/,
  };
  const compact = (t) => t.toLowerCase().replace(/\s+/g, '');
  function tags(patterns, fields, text) {
    const s = compact(text),
      out = [];
    for (const [key, re] of Object.entries(patterns)) {
      if (!own(fields, key)) continue;
      for (const match of s.matchAll(new RegExp(re.source, 'g'))) {
        out.push({ key, at: match.index, end: match.index + match[0].length });
      }
    }
    return out
      .sort((a, b) => a.at - b.at || b.end - a.end)
      .filter((t, i, arr) => !arr.slice(0, i).some((r) => t.at < r.end));
  }
  function fields(k, t) {
    const s = compact(t),
      list = tags(fieldWords, k.schema, t);
    if (own(k.schema, 'vxB') || own(k.schema, 'massB')) {
      for (const f of list) {
        const pre = s.slice(Math.max(0, f.at - 8), f.at);
        if (
          ['mass', 'vx'].includes(f.key) &&
          /(b球|右球|球b|第二(?:颗|个)?(?:球|原子)|h2|b)(?:的|初始|的初始)?$/.test(pre)
        )
          f.key += 'B';
      }
    }
    for (const m of s.matchAll(
      /(?:[xyz]|轴向|横向|垂直|平行)?(?:方向|向|轴|轴向|方向的|方向上的|向的)?(?:电场(?:强度)?|场强)(?:沿)?(?:[xyz])?/g,
    )) {
      const axis =
        m[0].includes('x') || /轴向|平行/.test(m[0]) ? 'x' : m[0].includes('y') ? 'y' : 'z';
      const key = own(k.schema, 'ex') ? 'e' + axis : { x: 'field', y: 'fieldY', z: 'fieldZ' }[axis];
      if (own(k.schema, key)) list.push({ key, at: m.index, end: m.index + m[0].length });
    }
    return list.sort((a, b) => a.at - b.at);
  }
  function intent(t) {
    const route = I.route(t),
      top = route.top[0]?.key;
    let original;
    try {
      original = Q.parse(t, null, true).plan?.kit;
    } catch {}
    const barrier = /越障|障碍(?:物|板)?|挡板|栏杆|横杆|栅栏|墙|跳栏/.test(t);
    let key = original,
      source = '装置词表';
    if (/绝对平面/.test(t) && /球|抛/.test(t) && /倾斜|倾角|斜面|板面|平面高度/.test(t))
      key = 'ramp';
    else if (/斜板/.test(t) && /撞|反弹|碰/.test(t) && !/空白|自由搭建|小车|车轮/.test(t))
      key = 'incline';
    else if (barrier && /飞|球|抛|投|扔|发射|越|落点|射程|净空/.test(t)) key = 'hurdle';
    else if (/^(空白|自由搭建|自定义实验台)/.test(t)) key = original;
    else if (/n2|氮气|氮分子/.test(t) && /极化率|场强|偶极|电场/.test(t)) key = 'nitrogen';
    else if (
      /发射|仰角|投掷|斜抛|抛出|射程|投球|扔出|抛球/.test(t) &&
      !/(?:弹簧|斜面|小车)/.test(t)
    )
      key = 'launch';
    else if (
      /对撞|迎面|相向碰撞|两球碰|两球相撞|a球.*b球|b球.*a球/.test(t) &&
      !['spring', 'pair', 'mass', 'chain'].includes(key)
    )
      key = 'duel';
    else if (
      /自由落体|跌落|松开|落球|释放|下坠|落下|放下|反弹高度|弹到/.test(t) &&
      ['duel', 'blank', 'drop', undefined].includes(key)
    )
      key = 'drop';
    else if (
      route.confident &&
      (!key || [top, 'blank', 'micro'].includes(key) || (top === 'launch' && key === 'drop'))
    ) {
      key = top;
      source = '本地近邻分类';
    }
    if (key === top && route.confident) source = '本地近邻分类';
    return { key, source, ...route };
  }
  const unitNames = Object.keys(Q.units)
    .sort((a, b) => b.length - a.length)
    .join('|');
  const num = '[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?';
  const pair = new RegExp(
    '(?<![a-zå0-9_.])(' +
      num +
      ')\\s*(' +
      unitNames +
      ')?\\s*(?:变到|变为|调到|到|至|~|–|—|-|\\.\\.)\\s*(' +
      num +
      ')\\s*(' +
      unitNames +
      ')?(?![a-zå0-9./])',
    'gu',
  );
  const meterPattern = '(mm|cm|m)';
  const obstacle = new RegExp(
    '(' +
      num +
      ')\\s*' +
      meterPattern +
      '\\s*(?:以?外|处|远|的?位置|以?后)?[^,;。\\d]{0,15}?(' +
      num +
      ')\\s*' +
      meterPattern,
    'gu',
  );
  const limitNumber = (n) => +n.toPrecision(11);
  function convert(n, unit, f) {
    let [u, scale] = unit ? Q.units[unit] : ['', 1];
    let x = n * scale;
    if (u === 'Å' && f.unit === 'a₀') {
      x /= B.bohr;
      u = 'a₀';
    }
    if (u === 'a₀' && f.unit === 'Å') {
      x *= B.bohr;
      u = 'Å';
    }
    if (u === '%' && !f.unit) u = '';
    if (!Number.isFinite(x) || (u && u !== f.unit))
      throw Error((f.name || '输入') + ' 需要 ' + (f.unit || '无量纲数值') + '，请检查单位');
    return limitNumber(x);
  }
  const notices =
    /温度|湿度|黑洞|相对论|电磁波|磁场|带电小球|雷电|热传导|火星|真空.*(?:逆风|顺风)|随机风|湍流|空气黏度|多普勒|量子隧穿|非均匀|第二道障碍|两道障碍|两个障碍|两块挡板|三重态|引力波|科里奥利|地球自转|海拔|未知材料|弹簧.*气缸|气缸.*弹簧|匀速推|自动停车|指定次数|撞击[一二三四五六\d]次|反弹[一二三四五六\d]次/;
  const stopPhrase = /[,;。?？!\n]/;
  const command = (t) =>
    /[~～–—]|±|不超过|至少|不低于|联合|同时|净空|越过|目标.*目标|限制在|最优|约束|多变量|多目标|调.{0,14}[和与、及]|优化.{0,14}[和与、及]|改变.{0,14}[和与、及]|\d\s*(?:度|米|秒|[A-Za-z/°]+)?\s*(?:到|至|-)\s*\d/.test(
      t,
    ) || new Set(tags(measureWords, measureWords, t).map((t) => t.key)).size >= 2;
  function schedule(p, explicit, goals, assumptions) {
    if (explicit.has('steps')) return;
    const k = B.kinds[p.kit],
      v = p.values;
    let seconds = 0;
    for (const g of goals) {
      if (S.isExtreme(g) || g.op === 'atMost') continue;
      if (g.key === 'period') seconds = Math.max(seconds, 2.2 * g.value);
      if (['landing', 'hitTime'].includes(g.key))
        seconds = Math.max(seconds, g.value * (goals.some((g) => g.key === 'bounce') ? 2.2 : 1.15));
    }
    if (
      ['launch', 'drop', 'hurdle'].includes(p.kit) &&
      v.gravity > 0 &&
      goals.some((g) => ['landing', 'bounce', 'range', 'impact'].includes(g.key))
    ) {
      const u = v.vz ?? v.speed * Math.sin((v.pitch * Math.PI) / 180);
      const speed = Math.sqrt(u * u + 2 * v.gravity * v.height);
      seconds = Math.max(
        seconds,
        (u + speed) / v.gravity + (goals.some((g) => g.key === 'bounce') ? speed / v.gravity : 0),
      );
    }
    if (seconds > v.steps * k.dt) {
      v.steps = Math.min(600, Math.ceil(seconds / k.dt) + 2);
      assumptions.push('按目标时间与初态延长到 ' + v.steps + ' 步');
    }
  }
  function planQuestion(input, previous = null) {
    if (typeof input !== 'string' || !input.trim() || input.length > 1200)
      throw Error('请输入 1–1200 字的问题');
    const text = Q.normalise(input)
      .replace(/(a|b)\s+球/g, '$1球')
      .replace(/(?<=球)\s+(?=[ab])/g, '')
      .replace(/至多只能/g, '至多')
      .replace(/至多能/g, '至多')
      .replace(/米每秒/g, 'm/s')
      .replace(/初始速率/g, '初速')
      .replace(/(?:至|到)少/g, '至少')
      .replace(/(\d)\s*~\s*/g, '$1~')
      .replace(/(?<=\d)\s*-\s*(?=\d)/g, '–')
      .replace(/(\d)\s*度/g, '$1度');
    if (previous) B.validate(previous);
    if (previous?.bench || inventor.active(input)) {
      try {
        return inventor.plan(input, previous);
      } catch (err) {
        return {
          plan: null,
          route: { source: '空白推演' },
          review: true,
          notes: [err.message],
          matches: [],
          alternatives: [],
        };
      }
    }
    if (previous && /(?:换成|改做|改为研究|更换实验|重新搭建)/.test(text)) {
      const next = planQuestion(input, null);
      if (next.plan) next.assumptions.unshift('更换装置，已清空上一组的对象与目标');
      return next;
    }
    const assembly = !previous && A.active(text) ? A.compose(text, convert) : null;
    const route = previous
        ? { key: previous.kit, source: '沿用当前实验' }
        : assembly
          ? { key: 'blank', source: '按器材清单组装' }
          : intent(text),
      key = route.key;
    if (!key)
      return {
        plan: null,
        route,
        notes: ['未找到匹配装置，请补充实验对象与观测目标，或使用下方的模型接口。'],
        matches: [],
        review: true,
        alternatives: [],
      };
    const k = B.kinds[key],
      pre = B.initial(key);
    const notes = [],
      assumptions = [],
      fixed = {},
      ranges = new Map(),
      goalList = [],
      requested = new Set(),
      locks = new Set(),
      added = [];
    let budget = null,
      clean = assembly?.text ?? text;
    if (
      /英里|英尺|英寸|华氏|摄氏|分钟|公里|千米|平方千米|千焦|光年|小时|feet|mph|\d\s*ft\b|℃|°c/i.test(
        input,
      )
    )
      notes.push('存在未支持的单位，请换算为面板中的单位后再运行。');
    if (key === 'ramp') {
      clean = clean
        .replace(/((?:倾斜)?绝对平面[^,;。]{0,12}[, ]\s*)高度/, '$1平面高度')
        .replace(/初速度\s*x\s*和\s*z/g, '速度x和速度z');
    }
    if (
      ['launch', 'hurdle'].includes(key) &&
      /(?:最小|最低|尽量小|尽可能低)(?:的)?(?:发射|初始|初|抛出)?速度|(?:发射|初始|初|抛出)速度(?:尽量小|最小|最低)/.test(
        compact(text),
      )
    ) {
      addGoal('launchSpeed', 'min', 0);
      requested.add('speed');
    }
    if (key === 'duel' || key === 'pair') {
      if (/(?:b球|球b|右球|第二个球)(?:初始|最初)?(?:保持)?静止/.test(compact(text))) set('vxB', 0);
      if (/(?:a球|球a|左球|第一个球)(?:初始|最初)?(?:保持)?静止/.test(compact(text))) set('vx', 0);
      if (
        /(?:两个|两颗|两球)(?:的)?初速|双方初速|两个速度|双方的速度/.test(compact(text)) &&
        optimise.test(text)
      ) {
        requested.add('vx');
        requested.add('vxB');
      }
    }
    if (assembly) {
      notes.push(...assembly.notes);
      assumptions.push('按清单顺序放入 ' + assembly.parts.length + ' 件器材，观测首个运动体');
      for (const v of assembly.variables) {
        if (ranges.has(v.key)) throw Error('同一器材的可调范围重复');
        ranges.set(v.key, v);
        requested.add(v.key);
      }
    }
    function set(key, x) {
      if (own(fixed, key) && fixed[key] !== x)
        throw Error(k.schema[key].name + ' 有不同初值，请保留一个或改用范围');
      fixed[key] = x;
    }
    function addGoal(id, op, v, tol) {
      const g = S.goal(pre, id, op, v);
      if (tol !== undefined) g.tolerance = tol;
      goalList.push(g);
    }
    function addRange(key, min, max) {
      if (ranges.has(key)) throw Error((k.schema[key]?.name || key) + ' 范围重复');
      ranges.set(key, { key, min, max });
      requested.add(key);
    }
    clean = clean.replace(
      /(?:预算|试算|尝试|搜索|最多运行|最多|迭代|运行)\s*(\d+)\s*(?:轮|次|组)/g,
      (_, n) => {
        budget = +n;
        return ' ';
      },
    );
    if (k.macro && /无风|去掉(?:逆|顺)?风|关闭(?:逆|顺)?风|取消(?:逆|顺)?风/.test(text)) {
      set('windX', 0);
      set('windY', 0);
      set('windZ', 0);
    }
    // Parse a physical bar as a pair. Remaining height values still refer to the launch.
    if (key === 'hurdle') {
      clean = clean.replace(obstacle, (all, a, u, b, v, i, s) => {
        const ctx =
          s.slice(Math.max(0, i - 12), i) + all + s.slice(i + all.length, i + all.length + 10);
        if (!/挡板|障碍|栅栏|栏杆|横杆|墙/.test(ctx) || !/高|板|墙/.test(all + ctx.slice(-10)))
          return all;
        const reverse =
          /^(?:\s*高)/.test(all) || /(?:板|墙|栏)(?:高|高度为?)$/.test(s.slice(0, i).trim());
        set(reverse ? 'barHeight' : 'barX', convert(+a, u, k.schema.barX));
        set(reverse ? 'barX' : 'barHeight', convert(+b, v, k.schema.barHeight));
        return ' ';
      });
    }
    if (k.macro) {
      clean = clean.replace(
        /(?:增加|新增|加装|添加|放置)(?:一[个道台])?(光电门|测速门|速度表|高度表|数字仪表)[, ]*(?:放在|在|位于|设在|放置于)\s*(?:x\s*=?|距起点)?\s*([+-]?(?:\d*\.)?\d+)\s*(mm|cm|m)(?:处|外|的位置)?/g,
        (_, kind, x, u) => '在' + x + u + '处设置' + kind,
      );
      const device = new RegExp(
        '(?:在|加装|添加|放入|放置|布置)\\s*(?:x\\s*=?|距起点)?\\s*(' +
          num +
          ')\\s*' +
          meterPattern +
          '(?:处|外|的位置)?\\s*(?:放置|加装|添加|放入|布置|安装|设置|放)?(?:一[个道台])?(光电门|测速门|速度表|高度表|数字仪表|绝对平面)',
        'g',
      );
      clean = clean.replace(device, (all, x, u, kind) => {
        const point = convert(+x, u, { unit: 'm' });
        if (kind === '绝对平面') added.push(['plane', { z: point }]);
        else if (/门/.test(kind)) added.push(['timer', { x: point, z: 1.5, rad: 3 }]);
        else
          added.push([
            'meter',
            { subject: k.focus, x: point, channel: kind === '高度表' ? 'z' : 'speed' },
          ]);
        return ' ';
      });
    }
    const bounds = [];
    if (previous && key === 'blank') {
      const targets = S.controls(previous);
      const slot = new RegExp(
        '(?:器材|物体|对象)\\s*(\\d+)\\s*(?:的)?\\s*(速度\\s*[xyz]|初速(?:度)?\\s*[xyz]|质量|恢复系数|摩擦系数|位置\\s*[xyz]|倾角)\\s*(?:为|在|=|改为|从)?\\s*(' +
          num +
          ')\\s*(' +
          unitNames +
          ')?\\s*(?:到|至|~|–|—|-)\\s*(' +
          num +
          ')\\s*(' +
          unitNames +
          ')?',
        'gu',
      );
      clean = clean.replace(slot, (whole, id, what, a, ua, b, ub) => {
        const w = compact(what);
        const field = /速/.test(w)
          ? 'v' + w.at(-1)
          : w.startsWith('位置')
            ? w.at(-1)
            : { 质量: 'massKg', 恢复系数: 'rest', 摩擦系数: 'mu', 倾角: 'ry' }[w];
        const code = whole.startsWith('器材')
          ? 'part.' + (Number(id) - 1) + '.' + field
          : 'body.' + Number(id) + '.' + field;
        if (!own(targets, code))
          throw Error('当前场景没有可调的 ' + code + '，原物体用物体编号，追加器材用器材次序');
        addRange(code, convert(+a, ua || ub, targets[code]), convert(+b, ub || ua, targets[code]));
        return ' ';
      });
    }
    clean = clean.replace(pair, (all, a, ua, b, ub, i, s) => {
      const prior = s.slice(0, i).split(stopPhrase).at(-1).slice(-28);
      const following = s
        .slice(i + all.length)
        .split(stopPhrase)[0]
        .slice(0, 16);
      const f = fields(k, prior).at(-1) || fields(k, following)[0];
      const met = tags(measureWords, k.read, prior).at(-1);
      if (met && (!f || (met.end >= f.end && met.at <= f.at)) && !/初始|起始|可调/.test(prior)) {
        const m = k.read[met.key];
        addGoal(met.key, 'atLeast', convert(+a, ua || ub, m));
        addGoal(met.key, 'atMost', convert(+b, ub || ua, m));
        return ' ';
      }
      if (!f) {
        notes.push('无法确定 ' + all + ' 对应的可调条件');
        return ' ';
      }
      const unit = k.schema[f.key];
      bounds.push([f.key, convert(+a, ua || ub, unit), convert(+b, ub || ua, unit)]);
      return ' ';
    });
    for (const b of bounds) addRange(...b);
    const leave = [];
    const matches = [...clean.matchAll(Q.scanner)];
    let subject = '';
    for (const [index, m] of matches.entries()) {
      const [raw, n, u] = m,
        at = m.index,
        end = at + raw.length;
      const before = clean.slice(
        index ? matches[index - 1].index + matches[index - 1][0].length : 0,
        at,
      );
      const left = compact(before.split(stopPhrase).at(-1)).slice(-32);
      const right = compact(clean.slice(end, matches[index + 1]?.index))
        .split(stopPhrase)[0]
        .slice(0, 20);
      const mask = () => leave.push([at, end]);
      if (!u && /^(个|次|组|颗|种|号|块|台|对|道|轮|辆|件)/.test(right)) continue;
      if (
        (/±|误差|容差|允许偏差|精度/.test(left) || /误差(?:以内)?$/.test(right)) &&
        goalList.length
      ) {
        const last = goalList.at(-1);
        if (S.isLimit(last)) notes.push('上下限直接核对，未采用额外容差 ' + raw);
        else last.tolerance = convert(+n, u, k.read[last.key]);
        mask();
        continue;
      }
      let metric = tags(measureWords, k.read, left).at(-1);
      let f = fields(k, left).at(-1);
      if (['duel', 'spring', 'pair', 'mass'].includes(key)) {
        if (/a球|球a|左球|第一(?:个|颗)?(?:球|原子)/.test(left)) subject = 'a';
        if (/b球|球b|右球|第二(?:个|颗)?(?:球|原子)/.test(left)) subject = 'b';
        if (f && subject === 'b' && ['vx', 'mass'].includes(f.key)) f.key += 'B';
        if (
          u &&
          Q.units[u][0] === 'kg' &&
          /(?:各|各重|各为|均重|均为|每个|每颗|等质量)$/.test(left) &&
          own(k.schema, 'massB')
        ) {
          set('mass', convert(+n, u, k.schema.mass));
          set('massB', fixed.mass);
          mask();
          continue;
        }
      }
      if (
        key === 'duel' &&
        /b球|球b|第二个球/.test(left) &&
        /速/.test(left) &&
        /目标|希望|达到|最终|撞后|碰后|相撞后|末/.test(left) &&
        !/初速/.test(left)
      )
        metric = { key: 'transfer', end: left.length };
      if (key === 'hurdle' && u && Q.units[u][0] === 'm' && !metric) {
        if (
          /(挡板|障碍|栏杆|墙|板)(?:物)?(?:高度|高|的高度)(?:为|是|=)?$/.test(left) ||
          /^高的?(?:挡板|障碍|墙|横杆)/.test(right)
        ) {
          set('barHeight', convert(+n, u, k.schema.barHeight));
          mask();
          continue;
        }
        if (
          /(?:障碍|板|墙)(?:位置|物位置|距起点|距离)(?:为|是|=)?$/.test(left) ||
          /^(?:处|外)(?:有|的|放置)?(?:一道|一个|一块)?(?:障碍|挡板|墙)/.test(right)
        ) {
          set('barX', convert(+n, u, k.schema.barX));
          mask();
          continue;
        }
      }
      if (
        u &&
        Q.units[u][0] === 's' &&
        !metric &&
        /^(?:之后|后|时|内)?(?:落地|着地|触地|落到|落在)/.test(right) &&
        own(k.read, 'landing')
      )
        metric = { key: 'landing', end: left.length };
      if (
        u &&
        Q.units[u][0] === 's' &&
        !metric &&
        /^(?:后|时|内)?(?:相撞|碰撞)/.test(right) &&
        key === 'duel'
      )
        metric = { key: 'hitTime', end: left.length };
      if (
        u &&
        Q.units[u][0] === 'm' &&
        !metric &&
        /^(?:处|外)(?:落地|着地)/.test(right) &&
        own(k.read, 'range')
      )
        metric = { key: 'range', end: left.length };
      const isTime = u && Q.units[u][0] === k.unit;
      const directive = /不小于|不少于|不低于|不能低于|不得低于/.test(left)
        ? 'atLeast'
        : upper.test(left)
          ? 'atMost'
          : lower.test(left)
            ? 'atLeast'
            : 'target';
      const canGoal =
        metric &&
        !/初始|发射高度|初速|释放高度|原长|风速|半径|固定/.test(left.slice(metric.at || 0)) &&
        !(/初始|初态|起始/.test(left) && !/(?:末帧|最终|目标)/.test(left)) &&
        !(isTime && k.read[metric.key].unit !== k.unit) &&
        (!f || metric.end >= f.end || /碰后|撞后|碰撞后/.test(left));
      if (canGoal) {
        const g = k.read[metric.key];
        if (u && Q.units[u][0] !== g.unit && f && Q.units[u][0] === k.schema[f.key].unit) continue;
        let op = directive;
        if (/^(?:以内|以下|内落地|内着地|内相撞)/.test(right)) op = 'atMost';
        if (/^以上/.test(right)) op = 'atLeast';
        addGoal(metric.key, op, convert(+n, u, g));
        mask();
        continue;
      }
      if (f && directive !== 'target' && B.axes(pre).includes(f.key) && !isTime) {
        const { min, max } = k.schema[f.key],
          x = convert(+n, u, k.schema[f.key]);
        const existing = ranges.get(f.key) || { key: f.key, min, max };
        if (directive === 'atMost') existing.max = Math.min(existing.max, x);
        else existing.min = Math.max(existing.min, x);
        requested.add(f.key);
        ranges.set(f.key, existing);
        mask();
        continue;
      }
      if (
        f?.key === 'vxB' &&
        u &&
        Q.units[u][0] === k.schema.vxB.unit &&
        /向左|负方向/.test(right + left)
      ) {
        set(f.key, -Math.abs(convert(+n, u, k.schema.vxB)));
        mask();
        continue;
      }
      // Unlabelled quantities and coordinated pairs are left to the ordinary SI parser.
      if (
        f &&
        !isTime &&
        (!u ||
          Q.units[u]?.[0] === k.schema[f.key].unit ||
          u === '%' ||
          k.schema[f.key].unit === 'a₀') &&
        !/分别|各自|均为|各为|半径.*直径|质量各|每个|相向|逆风|向下|向左|相同|两个球|等质量/.test(
          left + right,
        ) &&
        !/^(和|以及|与|、|或)$/.test(right) &&
        !['ex', 'ey', 'ez', 'windX', 'field', 'fieldY', 'fieldZ'].includes(f.key) &&
        (!/^(?:vx|mass)$/.test(f.key) || !/分别|均为|相向/.test(before) || /a球|b球/.test(left))
      ) {
        set(f.key, convert(+n, u, k.schema[f.key]));
        mask();
      }
    }
    for (const [a, b] of leave.reverse()) clean = clean.slice(0, a) + ' ' + clean.slice(b);
    const parsed = Q.parse(clean.trim() || k.title, key, true);
    const plan = previous ? structuredClone(previous) : parsed.plan;
    if (!plan) throw Error('请明确实验对象');
    if (previous) {
      delete plan.research;
      for (const { id, value } of parsed.matches) plan.values[id] = value;
      if (
        k.env.wave &&
        parsed.matches.some((m) => ['ex', 'ey', 'ez'].includes(m.id)) &&
        /仅|只沿/.test(text)
      ) {
        for (const id of ['ex', 'ey', 'ez']) plan.values[id] = parsed.plan.values[id];
      }
      if (!['blank', 'micro'].includes(key) || /追加|加装|再加|放入/.test(text))
        plan.parts.push(...parsed.plan.parts);
    }
    if (assembly) plan.parts = assembly.parts;
    Object.assign(plan.values, fixed);
    for (const [kind, init] of added) plan.parts.push(B.part(plan, kind, init));
    const explicit = new Set([...parsed.matches.map((m) => m.id), ...Object.keys(fixed)]);
    notes.push(...parsed.notes);
    const clauses = clean.split(stopPhrase);
    for (const clause of clauses) {
      const t = compact(clause);
      if (!t) continue;
      const ids = fields(k, t);
      const targeted = tags(measureWords, k.read, t);
      for (const id of ids) {
        const ctx = t.slice(Math.max(0, id.at - 10), id.end + 4);
        if (locked.test(ctx) && !targeted.some((m) => m.at <= id.at && m.end >= id.end))
          locks.add(id.key);
        if (
          optimise.test(t) &&
          !locked.test(ctx) &&
          !targeted.some((m) => m.at <= id.at && m.end >= id.end) &&
          !/(?:碰后|撞后|落地时|最终)/.test(ctx) &&
          !/(?:最高|障碍|挡板|横杆|墙)高度/.test(ctx)
        ) {
          if (
            !explicit.has(id.key) ||
            ranges.has(id.key) ||
            /(?:只调|可调|优化|只改|调整|调节|改变)/.test(ctx)
          )
            requested.add(id.key);
        }
      }
      for (const met of targeted) {
        if (goalList.some((g) => g.key === met.key)) continue;
        const around = t.slice(Math.max(0, met.at - 8), met.end + 10);
        if (min.test(around) || max.test(around)) {
          addGoal(met.key, min.test(around) ? 'min' : 'max', k.read[met.key].goal);
        }
      }
    }
    if (previous) {
      const before = previous.research;
      if (/月球|真空|无空气/.test(text) && !explicit.has('windX')) {
        plan.values.windX = plan.values.windY = plan.values.windZ = 0;
      }
      if (
        !goalList.length &&
        !requested.size &&
        !locks.size &&
        !explicit.size &&
        !added.length &&
        !budget &&
        plan.parts.length === previous.parts.length
      )
        throw Error('没有识别到修改项，请写出要修改的名称和数值');
      if (before) {
        const updated = new Set(goalList.map((g) => g.key));
        if (!/清空原目标|舍弃原目标|只看|只要求|只优化目标/.test(text)) {
          for (const g of before.goals) if (!updated.has(g.key)) goalList.push({ ...g });
        }
        if (!/(?:只|仅)(?:允许|能|可)?(?:调|改|优化|搜索)/.test(text)) {
          for (const v of before.variables) {
            if (locks.has(v.key) || (explicit.has(v.key) && !requested.has(v.key))) continue;
            requested.add(v.key);
            if (!ranges.has(v.key)) ranges.set(v.key, { ...v });
          }
        }
        for (const v of before.variables)
          if (requested.has(v.key) && !ranges.has(v.key)) ranges.set(v.key, { ...v });
        const retained = before.variables.map((v) => v.key).filter((key) => requested.has(key));
        const extra = [...requested].filter((key) => !retained.includes(key));
        requested.clear();
        for (const key of [...retained, ...extra]) requested.add(key);
        budget ??= before.budget;
        if (!requested.size && goalList.length)
          throw Error('原有可调条件已固定，请补充还可以调整的参数');
        assumptions.push('未提及的要求沿用上次方案');
      }
    }
    if (/固定|保持|锁定|不变/.test(text)) {
      for (const id of requested)
        if (locks.has(id)) throw Error(k.schema[id].name + ' 同时被指定为固定和可调');
    }
    if (notices.test(text) && !notes.some((n) => /超出/.test(n)))
      notes.push('存在尚未建模的环境、数量或条件，请先核对。');
    if (
      parsed.plan.mode === 'compare' &&
      /分别|对照|比较/.test(text) &&
      /高度分别|分别从|速度分别|质量分别/.test(text) &&
      !['duel', 'spring', 'mass', 'pair'].includes(key)
    )
      notes.push('存在多组初值，联合优化只运行一套起点，请核对或改用单变量对照。');
    if (/地球/.test(text) && /月球|月面/.test(text))
      notes.push('联合优化针对同一环境。地球和月球请分别建页，或用单变量对照。');
    if (key === 'hurdle') {
      if (!explicit.has('barX') || !explicit.has('barHeight'))
        assumptions.push('未指定的障碍尺寸按面板初值搭建');
      if (!goalList.some((g) => g.key === 'clearance')) addGoal('clearance', 'atLeast', 0);
      if (
        /放置|添加|设置/.test(text) &&
        /挡板|障碍|横杆/.test(text) &&
        plan.parts.some((p) => p.kind === 'board')
      )
        notes.push('环境已包含一块障碍板，请核对追加器材。');
    }
    if (
      !previous &&
      own(k.schema, 'ex') &&
      [...requested].some((id) => ['ex', 'ey', 'ez'].includes(id))
    ) {
      for (const id of ['ex', 'ey', 'ez'])
        if (!explicit.has(id) && !requested.has(id)) plan.values[id] = 0;
    }
    const configured = new Map();
    if (B.selected(plan)) {
      if (!goalList.length && plan.mode !== 'compare') addGoal(plan.metric, plan.mode, plan.goal);
      if (
        goalList.length &&
        goalList.every((g) => S.isLimit(g)) &&
        key === 'hurdle' &&
        !/净空|至少|不得|不超过/.test(text)
      )
        notes.push('仅要求成功越障。若还有落点或时间要求，请再添加观测。');
      if (goalList.length) {
        goalList.sort((a, b) => Number(S.isLimit(a)) - Number(S.isLimit(b)));
        const defaults = S.defaults({ ...plan, metric: goalList[0].key }, [...explicit, ...locks]);
        const axes = requested.size ? [...requested] : defaults.variables.map((v) => v.key);
        if (!requested.size && axes.length) assumptions.push('自动选取可调条件，其余参数保持不变');
        if (!axes.length) notes.push('可调条件都已给定。请明确允许改变哪些参数。');
        for (const id of axes) {
          if (!own(S.controls(plan), id)) throw Error('目前不能调节 ' + (k.schema[id]?.name || id));
          const spec = ranges.get(id) || S.variable(plan, id);
          if (spec.min > spec.max) throw Error(S.controls(plan)[id].name + ' 的范围上下限颠倒');
          const x = S.value(plan, id);
          if (x < spec.min || x > spec.max) {
            if (explicit.has(id) || /^(part|body)\./.test(id))
              throw Error(S.controls(plan)[id].name + ' 指定初值不在可调范围内');
            plan.values[id] =
              id === 'cycle'
                ? +((spec.min + spec.max) / 2).toFixed(1)
                : limitNumber((spec.min + spec.max) / 2);
            assumptions.push(k.schema[id].name + ' 从范围中点开始');
          }
          configured.set(id, spec);
        }
        if (configured.size) {
          if (!previous) schedule(plan, explicit, goalList, assumptions);
          plan.research = {
            variables: [...configured.values()],
            goals: goalList,
            budget: budget ?? defaults.budget,
          };
          S.sync(plan);
        }
      } else if (command(text) || requested.size)
        notes.push('没有明确的目标或上下限。请在联合优化面板指定目标。');
    }
    B.build(plan);
    if (
      plan.research?.variables.some((v) =>
        ['depth', 'drag', 'bend', 'electric', 'scale', 'strength', 'cooling', 'damping'].includes(
          v.key,
        ),
      ) &&
      !k.macro
    )
      assumptions.push('含模型参数拟合，读数仅用于本模型内对照');
    const mapping = [...explicit].map((id) => ({
      id,
      label: k.schema[id].name,
      value: plan.values[id],
      unit: k.schema[id].unit,
    }));
    const review = !!notes.length;
    return {
      plan,
      route,
      notes: [...new Set(notes)],
      matches: mapping,
      assumptions,
      review,
      alternatives:
        previous || assembly
          ? []
          : parsed.alternatives.filter((a) => key !== 'hurdle' || a !== 'launch'),
    };
  }
  return { examples, plan: planQuestion, intent, command, inventor };
})();
if (typeof module === 'object' && module.exports) module.exports = LivePlanner;
