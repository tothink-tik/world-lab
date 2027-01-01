'use strict';
// Compile user intent into dependencies. No simulator frames, hit times or
// solutions are imported. Later assembly is deferred until a real checkpoint.
const LiveProtocolPlan = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics') : LiveDynamics;
  const P = node ? require('./physics') : WorldPhysics;
  const B = node ? require('./live-builder') : LiveBuilder;
  const I = node ? require('./live-inventor') : LiveInventor;
  const A = node ? require('./live-assembly') : LiveAssembly;
  const S = node ? require('./live-search') : LiveSearch;
  const T = node ? require('./live-interventions') : LiveInterventions;
  const Designer = node ? require('./live-experiment-design') : LiveExperimentDesign;
  // Editable questions only. All hardware and traces come from the planning and dynamics modules.
  const pairs = [
    [
      '分子与夹具',
      '自主制备 CO，成键后第13 fs 核间距达到 2.1 Å。允许安装弹性拉伸器，刚度上限24 eV/Å²，静长3.6 Å。',
      '自主制备 N2，成键后第13 fs 核间距达到 2.1 Å。允许安装恒力夹具，拉力上限60 eV/Å。',
    ],
    [
      '电子到质子',
      '请设计实验，让一个电子在6 fs后沿Y方向偏转0.25 Å，最后4 fs无电场。允许安装矩形脉冲电偏转器，场强上限0.3 V/Å，脉冲时长1 fs。',
      '请设计实验，让一个质子在18 fs时沿Y方向偏转0.15 Å，最后12 fs无电场。允许安装三角脉冲电偏转器，场强上限0.5 V/Å，脉冲时长5 fs。',
    ],
    [
      '小球与推力',
      '设计实验，零重力下质量2 kg的小球在3秒后到达X 5.75米，初速X 1 m/s，最后2秒滑行，允许加装矩形推力器，推力上限8 N，脉冲时长0.5秒。',
      '请设计实验，让零重力下质量3 kg的小球在4秒后到达X 5.2米，初速X 0.6 m/s，最后3秒自由滑行。允许加装渐强推力器，推力上限12 N，脉冲时长0.8秒，保持速度1秒。',
    ],
    [
      '热浴与余热',
      '先在零重力中放一个小球，质量1 kg，半径0.1 m，球温290 K，比热容500，热浴温度310 K，热浴热容500 J/K，换热系数1500，允许加装加热器，功率上限2500 W，观察5秒，记录末温度。随后关闭加热器，只观察2秒，要求末温度306 K。',
      '先在零重力中放一个小球，质量0.8 kg，半径0.12 m，球温290 K，比热容800，热浴温度308 K，热浴热容500 J/K，换热系数950，允许加装加热器，功率上限2500 W，观察4秒，记录末温度。随后关闭加热器，只观察3秒，要求末温度303 K。',
    ],
    [
      '断键时刻',
      '自主制备 CO，预加载6 fs，要求卸载后3 fs断键。允许安装弹性拉伸器，刚度上限24 eV/Å²。',
      '自主制备 N2，预加载6 fs，要求卸载后3 fs断键。允许安装恒力夹具，拉力上限60 eV/Å。',
    ],
    [
      '失败后换装',
      '自主制备 CO，成键后第13 fs 核间距达到 2.1 Å。允许安装弹性拉伸器，刚度上限24 eV/Å²，静长3.6 Å。',
      '自主制备 N2，成键后第13 fs 核间距达到 2.1 Å。使用弹性拉伸器，刚度上限2 eV/Å²，允许改用恒力夹具，拉力上限60 eV/Å。',
    ],
  ];
  pairs.push(
    [
      '双脉冲调速',
      '设计实验，零重力下质量2 kg的小球在3秒后到达X 5.75米，初速X 1 m/s，最后2秒滑行，允许加装矩形推力器，推力上限8 N，脉冲时长0.5秒。',
      '请设计实验，让零重力下质量3 kg的小球在4秒后到达X 5.2米，初速X 0.6 m/s，最后2秒自由滑行。允许加装渐强推力器，推力上限12 N，脉冲时长0.8秒，第二次用三角波，末速度X 1.2 m/s，保持速度1秒。',
    ],
    [
      '双电场定位',
      '请设计实验，让一个电子在6 fs后沿Y方向偏转0.25 Å，最后4 fs无电场。允许安装矩形脉冲电偏转器，场强上限0.3 V/Å，脉冲时长1 fs。',
      '请设计实验，让一个质子在18 fs时沿Y方向偏转0.09 Å，末速度Y 0.0056 Å/fs，最后12 fs无电场。允许安装三角脉冲电偏转器，场强上限0.5 V/Å，脉冲时长2 fs，第二次用渐弱波。',
    ],
  );
  pairs.push([
    '轻分子纠偏',
    pairs[0][1],
    '自主制备 H2，成键后第13 fs 核间距达到 2.1 Å。允许安装恒力夹具，拉力上限60 eV/Å。',
  ]);
  pairs.push([
    '定载盲测',
    pairs[0][1],
    '自主制备 N2，使用恒力夹具，基线拉力30 eV/Å，固定拉力24 eV/Å，成键后第13 fs 预测核间距。',
  ]);
  for (const [kind, load] of [
    ['NH', 4],
    ['CH', 5],
    ['H2', 7],
    ['H2', 8],
  ]) {
    pairs.push([
      kind.replace('2', '₂') + ' · 定载 ' + load,
      pairs[0][1],
      '自主制备 ' +
        kind +
        '，使用恒力夹具，基线拉力30 eV/Å，固定拉力' +
        load +
        ' eV/Å，成键后第9.5 fs 预测核间距。',
    ]);
  }
  pairs.push(
    [
      '质子 · 磁场导航',
      pairs[1][1],
      '请设计三维实验，一个质子初速度(0.01,0,0) Å/fs，磁场Z 45000 T，18 fs后到达(0.24,-0.05,1.3) Å，最后9 fs关断电场。允许安装三角电偏转器，场强上限0.5 V/Å。',
    ],
    [
      '月球 · 驱动重排',
      pairs[2][1],
      '请设计三维实验，月球重力下质量2 kg的小球，初速度(0.2,0,2) m/s，4秒后到达(4,-2,0.8) m，最后1秒滑行。允许安装三角推力器，推力上限12 N，先按XYZ顺序，允许调整驱动顺序。',
    ],
    [
      '小球 · 脉冲展宽',
      pairs[2][1],
      '自主设计实验，质量2 kg的小球在零重力中，初速度(0,0,0) m/s，4秒后到达(3,2,1) m，最后1秒滑行，允许安装矩形推力器，推力上限3 N，脉冲时长0.3秒，允许延长脉冲。',
    ],
  );
  const recovery = [
    [
      '发射初速',
      '先放一个电子，初速 X 0.4 Å/fs，调节初速 X 0.1 到 0.9 Å/fs，观察2 fs，记录末位置 X。然后关闭电场，观察3 fs，记录末速度 X。最后只观察2 fs，要求末位置 X 4.2 Å。',
    ],
    [
      '电场偏转',
      '先放1个电子，初速度(0.6,0,0) Å/fs，允许加装Y向电偏转器，场强上限0.3 V/Å，脉冲时长1 fs，观察2 fs，记录末速度 X。然后关闭电场，只观察4 fs，要求末位置 Y 0.25 Å。',
    ],
    [
      '脉冲推进',
      '先零重力，小球质量2kg，初速X 1m/s，允许加装 X 向推力器，推力上限8N，脉冲时长0.5秒，观察1秒，记录末位置 X、末速度 X。然后只观察2秒，要求末位置 X 5.75米。',
    ],
    [
      '原子补料',
      '先放一个氧原子，允许补料，观察1fs，记录末速率。然后加入一个氢原子制成水分子，观察8fs。最后调节电场X 0到0.2 V/Å，观察3fs，要求诱导偶极0.01 e·Å，追踪产物H2O，产物数至少1。',
    ],
    [
      '提前供热',
      '先在零重力中放一个小球，质量1 kg，半径0.1 m，球温290 K，比热容500，热浴温度310 K，热浴热容500 J/K，换热系数1500，允许加装加热器，功率上限2500 W，观察5秒，记录末温度。随后关闭加热器，只观察2秒，要求末温度306 K。',
    ],
    [
      'CO 断键',
      '先从空白搭建 CO，观察7 fs，要求成键数至少1。然后安装拉伸器，拉伸器静长3.6 Å，调节拉伸器刚度3到24 eV/Å²，观察6fs，记录末间距。最后只观察12fs，要求首次断键时刻6fs。',
    ],
    [
      '推力做功',
      '零重力，1个小球，质量2kg，初速X 1m/s，脉冲推力X 4N，脉冲时长0.5秒，观察1秒，记录末速度X、末位置X、脉冲做功、脉冲冲量。',
    ],
    [
      '电场做功',
      '放1个电子，初速X 0.2 Å/fs，脉冲电场X -0.2 V/Å，脉冲时长1fs，观察2fs，记录末速度X、末位置X、脉冲做功、脉冲冲量、电场功。',
    ],
    ['双体能量', '从空白搭建 CO，观察5fs，记录相对机械能、势阱余量、径向速度。'],
    [
      '双轴发射',
      '先放1个电子，调节初速 X 0.1到0.9 Å/fs，调节初速 Y -0.2 到 0.4 Å/fs，观察2fs，记录末速度 X。然后关闭电场，只观察4fs，要求末位置 X 4.2 Å，末位置 Y 1.2 Å。',
    ],
    [
      '两段协同',
      '先在零重力放一个小球，调节初速 X 1 到 5 m/s，观察1秒，记录最终高度。然后调节重力0到6 m/s²，观察1秒，记录末速度X。最后关闭重力，只观察1秒，要求末位置 X 12米，最终高度 -2 米。',
    ],
    [
      '约束冲突',
      '先放一个电子，调节初速 X 0.1 到 0.9 Å/fs，观察2 fs，要求末位置 X 1.0 Å。然后关闭电场，只观察2 fs，要求末位置 X 3.0 Å。',
    ],
    ['推断初速', '先放一个小球，零重力，观察1秒，记录最终高度。然后只观察2秒，要求末位置 X 12米。'],
    [
      '中段推进',
      '先零重力放一个小球，质量2kg，初速X 1m/s，观察1秒，记录末位置X。然后允许加装X向推力器，推力上限10N，脉冲时长0.5秒，观察1秒，记录最终高度。最后只观察1秒，要求末位置 X 4.75米。',
    ],
    [
      '连续回溯',
      '先放1个电子，调节初速 X 0.1 到 0.9 Å/fs，调节初速Y -0.4 到 0.4 Å/fs，观察1fs，记录末速度Y。然后关闭电场，只观察1fs，要求末位置 X 1.2 Å。最后只观察2fs，要求末位置 Y 0.8 Å。',
    ],
  ];
  recovery.push(
    [
      '固定光电门',
      '先在零重力中放一个小球，初速 X 3 m/s，调节初速 X 0.5 到 4 m/s，观察1秒，记录末位置 X。然后加入光电门位置(2,0,1) m，半径0.3 m，锁定装置，观察2秒，记录过门时间。',
    ],
    [
      '固定探针',
      '先放一个电子，初速X 0.6 Å/fs，调节初速X 0.1到0.9 Å/fs，观察4fs，记录末位置X。然后加入探针位置(1.2,0,1.25) Å，半径0.1 Å，固定探针，观察4fs，记录探针时间。',
    ],
    [
      '观察断键',
      '先从空白搭建 CO，观察7 fs，要求成键数至少1。然后安装拉伸器，拉伸器静长3.6 Å，调节拉伸器刚度3到24 eV/Å²，观察6fs，记录末间距。最后只观察2fs，记录首次断键时刻。',
    ],
    [
      '速度与位置',
      '先放一个电子，初速 X 0.2 Å/fs，调节初速 X 0.1 到 0.9 Å/fs，观察2 fs，记录末位置 X。然后调节电场X -0.3到0.3 V/Å，观察4fs，要求末速度 X 0.7 Å/fs，末位置 X 3.4 Å。',
    ],
  );
  recovery.push([
    '保持速度',
    '先放一个电子，初速X 0.2 Å/fs，调节初速 X 0.1 到 0.9 Å/fs，调节电场X -0.3到0.3 V/Å，观察2fs，要求末速度X 0.3 Å/fs。达标后保持4fs。',
  ]);
  recovery.push(
    [
      '关机滑行',
      '零重力下质量3kg的小球，初速X 0.8m/s，前1.5秒允许加装X向推力器，推力上限6N，脉冲时长0.4秒，关机后滑行2.5秒，目标末位置X 5.6米。',
    ],
    [
      '断电漂移',
      '1个电子，初速X 0.3 Å/fs，前2fs允许安装Y向电偏转器，场强上限0.4 V/Å，脉冲时长1fs，断电后漂移4fs，要求末位置 Y 0.25 Å。',
    ],
    [
      '卸载断键',
      '从空白制备 CO，成键后安装拉伸器，拉伸器静长3.6 Å，调节拉伸器刚度 3 到 24 eV/Å²，加载6 fs，卸载后观察12 fs，要求首次断键时刻3 fs。',
    ],
  );
  const examples = [
    [
      '从离子到响应',
      '用一个氧正离子、一个电子和一个氢原子制备 OH，初始俘获耗散为0，允许恢复耗散。希望诱导偶极达到 0.009 e·Å，调节电场 X 0 到 0.24 V/Å。',
    ],
    [
      '有限热浴',
      '先在零重力中放一个小球，质量1kg，半径0.1米，球温290K，比热容500，热浴温度310K，热浴热容500 J/K。调节换热系数100到5000，观察5秒，要求末温度305K，热浴末温度309K。允许加装加热器，功率上限2500W。随后关闭加热器，继续换热2秒，记录末温度。',
    ],
    [
      '修复光电门',
      '先在零重力下搭建；小球位置(-1,0,1) m；小球位置(0,0,1) m，速度 X 1 到 5 m/s，速度 Z 0 到 1 m/s；光电门位置(2.4,0,3.6) m，探测半径0.65 m；速度表绑定 1；跟踪对象2，观察2秒，要求过门时间0.75秒，最终高度2米。然后在原场景调节重力 0 到 6 m/s²，观察1秒，要求最终高度1.2米。',
    ],
    [
      '断键时刻',
      '先从空白搭建 CO，追踪产物 CO，观察 7 fs，要求产物数至少1。然后安装拉伸器，拉伸器静长3.6 Å，调节拉伸器刚度 3 到 24 eV/Å²，观察 18 fs，要求首次断键时刻12 fs。',
    ],
    [
      '热浴与保温',
      '先在零重力中放一个小球，质量1 kg，半径0.1 m，球温270 K，比热容500，热浴温度370 K，热浴热容500 J/K。调节换热系数 10 到 3500，观察3秒，要求末温度315 K，热浴末温度325 K。随后关闭换热，观察2秒，核对末温度315 K，热浴末温度325 K。',
    ],
    [
      '粒子探针',
      '先从空白开始；电子位置(0,0,0) Å，速度(0.5,0,0) Å/fs；探针位置(1.6,0.85,0) Å，半径0.1 Å；观察4 fs，测量探针时间。接着施加磁场 Z 45000 T，调节电场 Y -0.25 到 0.25 V/Å，观察6 fs，要求末位置 Y 1 Å。',
    ],
    [
      '读数反馈',
      '先放一个电子，初速度(0.5,0.08,0) Å/fs，观察2 fs，记录末速度 X。然后观察4 fs，要求末速度 X 比上一阶段提高20%。最后调节电场 X -0.2 到 0.2 V/Å，观察4 fs，要求末速度 X 恢复到第1阶段水平。',
    ],
    [
      '不可达对照',
      '先让两球对撞，A球质量0.5 kg，B球质量1 kg，调整速度 X 1 到 5 m/s，恢复系数0.2到1，观察2秒，要求相撞时间0.7秒，碰后 B 球速度1.6 m/s。然后观察1秒，测量末速率。',
    ],
    [
      '调场再规划',
      '先放1个电子，初速度(0.5,0,0) Å/fs，调节电场 X -0.05 到 0.05 V/Å，观察 1 fs，要求末速度 X 0.535 Å/fs，允许延长观察至4fs，预算32组。达标后保持1fs，允许关闭电场。',
    ],
    [
      '漂移与隔热',
      '在零重力中放小球，质量1 kg，半径0.1 m，球温290 K，比热容500，热浴温度350 K，热浴热容500 J/K。调节换热系数10到3500，观察3秒，要求末温度310 K。达标后保持2秒，允许自动隔热。',
    ],
    [
      '错位投料',
      '先从空白放入一个碳原子，观察1fs，记录末速率。然后加入氧原子位置(6,0,1.25) Å，速度(-0.02,0,0) Å/fs；追踪产物CO，观察8fs，要求产物数至少1，允许调整投料位置。最后调节拉伸器刚度 3 到 24 eV/Å²，拉伸器静长3.6 Å，观察18 fs，要求首次断键时刻12 fs。',
    ],
  ];
  const names = {
    p: '质子',
    e: '电子',
    neutron: '中子',
    h: '氢原子',
    o: '氧原子',
    c: '碳原子',
    n: '氮原子',
  };
  const reject = (s) => {
    throw Error(s);
  };
  const extensionPattern =
    /(?:不允许|不可以|禁止|允许|可以)(?:自动)?延长(?:观察|时间)(?:时间)?(?:(?:至|到|最多|上限)(\d+(?:\.\d+)?)(fs|ps|ms|s|步))?/;
  function extension(text, p) {
    const normalized = I.normal(text),
      match = normalized.match(extensionPattern);
    if (
      !match ||
      /禁止|不允许|不可以/.test(match[0]) ||
      /锁定(?:观察|时间)|不(?:得|可|要)延长/.test(normalized)
    )
      return 0;
    if (
      /(?:至|到|最多|上限)/.test(normalized.slice(match.index + match[0].length).slice(0, 2)) &&
      !match[1]
    )
      reject('延长上限请注明时间单位，例如允许延长观察至4fs');
    if (!match[1]) return 600;
    const kit = B.kinds[p.kit];
    const steps =
      match[2] === '步'
        ? Number(match[1])
        : I.convert(Number(match[1]), match[2], kit.unit) / kit.dt;
    if (
      steps > 600 + 1e-8 ||
      steps < p.values.steps - 1e-8 ||
      Math.abs(steps - Math.round(steps)) > 1e-8
    )
      reject('延长上限须为初始观察时长至600步之间的整步数');
    return Math.round(steps);
  }
  const clean = (s) => s.replace(/^[\s,，。；;:：、]+|[\s,，。；;:：、]+$/g, '').trim();
  function split(raw) {
    return raw
      .replace(/(比|恢复到|回到|等于|达到|为|保持)\s+(?=第[一二三四五六1-6](?:步|阶段|轮))/g, '$1')
      .replace(
        /(?:^|[\s,，。;；])(?:第[一二三四五六1-6](?:阶段|步)|阶段[一二三四五六1-6])\s*[：:]?/g,
        '\n§',
      )
      .replace(/^[ \t]*[1-6][.、）)](?!\d)[ \t]*/gm, '\n§')
      .replace(/(?:达标后|达到目标后|并在达标后|并)(?=\s*(?:稳定)?(?:保持|维持)\s*\d)/g, '\n§')
      .replace(
        /(?:接下来|接着|然后|随后|下一阶段|最后|继而|之后|再(?=对|测|调|向|让|把|将|加|关|开|放|做|在|装|给|施|用|保持|观察|运行|验证|引入|测量))\s*[，,：:]?/g,
        '\n§',
      )
      .split(/§|=>|→(?=[^\d])/)
      .map((s) => clean(s).replace(/^(?:首先|第一步|先|继续|在原场景中?)[,， ]*/, ''))
      .filter(Boolean);
  }
  function policyFor(raw, policy) {
    raw = I.normal(raw);
    const cap = I.normal(raw).match(
      /(?:功率上限|功率不超过|最大功率)(?:为)?(\d+(?:\.\d+)?)(kW|W|瓦)/i,
    );
    if (cap && (!(+cap[1] > 0) || +cap[1] * (/^k/i.test(cap[2]) ? 1000 : 1) > 1e6))
      reject('加热器功率上限需要大于0且不超过1000000 W');
    const fixed =
      /固定(?:光电门|探针|仪表|接线|传感器|装置)|(?:光电门|探针|仪表|接线|传感器|装置)(?:位置)?(?:固定|不可|不许|不能|锁定)|(?:不许|禁止|不得|不能|不要)(?:自动)?(?:移动|调整|修改|修复)(?:装置|光电门|探针|传感器|仪表|接线)/.test(
        raw,
      );
    return {
      repair:
        policy.repair !== false &&
        !/不要自动修复|禁止自动修复|不允许自动修复|仅诊断|只诊断/.test(raw),
      align: policy.align !== false && !fixed,
      hardware:
        policy.hardware !== false &&
        !/锁定装置|装置固定|不增添|不增加|(?:禁止|不允许|不可以|不得|不要)(?:自动)?(?:添加|加装|安装|增加|加上)/.test(
          raw,
        ),
      heaterLimit:
        /(?:允许|可以|必要时)(?:自动)?(?:加装|安装|加上|使用|增加)加热器/.test(raw) &&
        !/禁止加热|仅被动|(?:禁止|不允许|不可以|不得|不要)(?:自动)?(?:加装|安装|加上|使用|增加)加热器/.test(
          raw,
        )
          ? cap
            ? +cap[1] * (/^k/i.test(cap[2]) ? 1000 : 1)
            : 5000
          : 0,
      restoreCooling:
        /允许(?:自动)?(?:恢复|打开|调整|开启)(?:俘获)?耗散/.test(raw) &&
        !/锁定(?:俘获)?耗散|(?:禁止|不允许|不许|不可|不要)(?:自动)?(?:恢复|打开|调整|开启)(?:俘获)?耗散/.test(
          raw,
        ),
      repairLimit: policy.repairLimit ?? 3,
      backtrack:
        policy.backtrack !== false &&
        !/禁止回溯|不要回溯|不允许回溯|锁定前(?:序|段)|不改(?:变)?前(?:段|序)|仅当前阶段/.test(raw),
      branchBudget: policy.branchBudget ?? 20,
      learn: policy.learn !== false && !/禁用历史|不使用历史|关闭学习|不从历史/.test(raw),
      transfer:
        policy.transfer !== false && !/关闭迁移|禁止迁移|不允许迁移|不迁移|仅同装置/.test(raw),
      forceLearning: policy.forceLearning !== false && !/关闭电子响应学习|仅三项受力模型/.test(raw),
    };
  }
  function title(s) {
    if (/^(?:稳定)?(?:保持|维持)\s*\d/.test(s)) return '逐步检查目标是否稳定';
    if (/断键|拉伸器|恒力夹具/.test(s)) return '拉伸与断键';
    if (/诱导偶极|部分电荷|极化能/.test(s)) return '测量电场响应';
    if (/关闭换热|保温|绝热/.test(s)) return '隔热复测';
    if (/关闭加热器|停止供电/.test(s)) return '断电后的余热传递';
    if (/热浴|换热|温度/.test(s)) return '测量热交换';
    if (/光电门|过门/.test(s)) return '过门与计时';
    if (/探针/.test(s)) return '探针测量';
    if (/磁场|偏转|电场/.test(s)) return '带电粒子运动';
    if (/碰撞|对撞|碰后/.test(s)) return '碰撞与传递';
    if (/产物|成键|分子|键长|键角/.test(s)) return '成键与产物核对';
    if (/俘获|电子|离子/.test(s)) return '俘获与占据';
    if (/最高|高度|落点|重力|速度/.test(s)) return '运动与位置';
    return '测量与核对';
  }
  // Work backwards from an observable. A charged centre must be neutralised
  // before it can enter the atom force field. Bond observables require intact
  // connected components. The field/traction stage reuses that exact product.
  const forbidSupply =
    /(?:不允许|不可以|禁止|不要|不可|不得)(?:自动)?(?:补料|补充原子|补齐原料|添加)|仅用|只用|只能|不补充/;
  const canSupply = (s) =>
    /(?:允许|可以)(?:自动)?(?:补料|补充原子|补齐原料)/.test(s) && !forbidSupply.test(s);
  function decompose(raw) {
    const s = I.normal(raw),
      stages = [];
    const match =
      /(?:制备|合成|形成|得到|制成|构建|制取)(?:一个|1个)?([CHNO][CHNO\d]*|水分子|甲烷|氨分子|一氧化碳|二氧化碳|氢分子|氧分子|氮分子|过氧化氢)/.exec(
        s,
      );
    if (!match || /位置\(|坐标\(|初速\(|速度\(/.test(s)) return null;
    const requested = I.formula(match[1]);
    if (requested.length < 2) return null;
    const tally = {};
    for (const k of requested) tally[k] = (tally[k] || 0) + 1;
    const species = D.matter.composition(tally);
    const supplied = s.slice(0, match.index);
    const { ion, list } = I.inventory(supplied);
    let rest = clean(s.slice(match.index + match[0].length));
    const cooling = s.match(/(?:初始)?俘获耗散(?:初值)?(?:为|=)?(\d+(?:\.\d+)?)/);
    rest = clean(
      rest
        .replace(/(?:初始)?俘获耗散(?:初值)?(?:为|=)?\d+(?:\.\d+)?/g, '')
        .replace(/允许(?:自动)?(?:恢复|调整|开启|打开)(?:俘获)?耗散/g, ''),
    );
    if (
      /(?:观察|距离|间距|质量|速度|温度|电场|磁场|最多|中子数|电子数|质子数|角度|时长|时间|耗散|倍率)/.test(
        supplied,
      )
    )
      return null;
    if (ion) {
      const z = ion.protons,
        center = D.matter.symbols[z].toLowerCase(),
        required = z - ion.electrons;
      if (
        !['c', 'n', 'o'].includes(center) ||
        !tally[center] ||
        required !== 1 ||
        list.filter((k) => k === 'ion').length !== 1
      )
        reject('这套自动合成支持单个可中和的碳、氮或氧一价正离子。其他投料请分阶段写明坐标。');
      const extra = list.filter((k) => k !== 'ion' && k !== 'e');
      const add = requested.slice();
      add.splice(add.indexOf(center), 1);
      if (
        list.filter((k) => k === 'e').length > 1 ||
        extra.some((k) => !add.includes(k)) ||
        extra.some((k) => extra.filter((x) => x === k).length > add.filter((x) => x === k).length)
      )
        reject('给定的物料与目标组成不一致，未自动丢弃多余物质');
      if (!list.includes('e') || extra.length < add.length) {
        if (forbidSupply.test(s)) reject('现有物料不足以满足目标，禁止补料');
      }
      const element = '__氦锂铍硼碳氮氧氟氖'[z];
      const feed = extra.length ? extra : add;
      stages.push({
        text:
          '从空白放1个' +
          element +
          '正离子和1个电子，观察2fs，要求束缚电子数' +
          z +
          '，自由电子数0' +
          (cooling ? '，俘获耗散' + cooling[1] : ''),
        until: 'capture',
        why:
          (list.includes('e') ? '' : '按离子的初始电荷配置一个自由电子。') +
          '实际记录到俘获且中心中和后立即进入下一段。',
      });
      stages.push({
        text:
          '加入' +
          feed.map((k) => names[k]).join('和') +
          '，追踪产物' +
          species +
          '，观察8fs，要求产物数至少1，产物持续时长至少2fs' +
          (canSupply(s) ? '，允许自动补料' : ''),
        until: 'pass',
        why:
          (extra.length ? '按给定原料投放。' : '从目标分子式推定需加入的原子。') +
          '同一组原子持续连通 2 fs 后进入下一步。',
      });
    } else if (list.includes('p') || list.includes('e')) {
      const protons = list.filter((k) => k === 'p').length,
        free = list.filter((k) => k === 'e').length;
      const atoms = list.filter((k) => k !== 'e').map((k) => (k === 'p' ? 'h' : k));
      if (
        !protons ||
        protons !== free ||
        atoms.sort().join('') !== requested.slice().sort().join('')
      )
        return null;
      stages.push({
        text:
          '从空白放入' +
          protons +
          '对质子和电子' +
          list
            .filter((k) => k !== 'e' && k !== 'p')
            .map((k) => '和' + names[k])
            .join('') +
          '，观察3fs，要求自由电子数0，氢原子数至少' +
          atoms.filter((k) => k === 'h').length +
          (cooling ? '，俘获耗散' + cooling[1] : ''),
        until: 'capture',
        why: '从原料反推需要完成的电子俘获。核对自由电子与氢原子数量后继续。',
      });
      stages.push({
        text: '追踪产物' + species + '，观察10fs，要求产物数至少1，产物持续时长至少2fs',
        until: 'pass',
        why: '沿用刚形成的氢原子，等待同一组原子持续成键并核对组成。',
      });
    } else {
      if (cooling || list.includes('neutron') || list.includes('p') || list.includes('e'))
        return null;
      if (list.length && list.slice().sort().join('') !== requested.slice().sort().join('')) {
        if (list.some((k) => list.filter((t) => t === k).length > (tally[k] || 0)))
          reject('给定原子数与目标组成不符');
        return null;
      }
      stages.push({
        text:
          '从空白搭建' +
          species +
          '，追踪产物' +
          species +
          '，观察8fs，要求产物数至少1，产物持续时长至少2fs',
        until: 'pass',
        why: '由分子式得到原子清单。从零条键开始，检验同一产物是否持续存在。',
      });
    }
    if (/诱导偶极|部分电荷|总偶极|拉伸|断键/.test(rest)) {
      const cleavage = /断键/.test(rest);
      const phase =
        rest +
        (!/观察|运行|持续模拟|经过/.test(rest) ? (cleavage ? '，观察18fs' : '，观察4fs') : '');
      stages.push({
        text: phase + (cleavage ? '' : '，追踪产物' + species + '，产物数至少1'),
        why: cleavage
          ? '保持成键后的核坐标和速度，再接入拉伸器。'
          : '在已生成的产物上测试外场，复查测量结束时的连接。',
      });
    } else if (rest && /\d|要求|目标/.test(rest)) return null;
    return stages.length > 1 ? stages : null;
  }
  // An action such as "让它们形成氢分子" is a request for an actual
  // connected component. Do not count the product words as input atoms.
  const formation =
    /(?:制备|合成|形成|得到|制成|制取|生成|构成|组成|转化为)(?:(\d+)个)?((?:[CHNO]\d*)+(?![a-zA-Z\d])|水分子|甲烷|氨分子|氨气|一氧化碳|二氧化碳|氢分子|氧分子|氮分子|过氧化氢|甲醛|甲醇|乙烷|氢气|氧气|氮气)/;
  const measureRef =
    /(比|恢复到|回到|等于|达到|为|保持)(?:上(?:一)?|第([1-6一二三四五六]))(?:阶段|步|轮)(?:的)?(?:水平|读数)?(?:(提高|降低|增加|减少|升高|下降|上升|提升|加|减)?(\d+(?:\.\d+)?)(%|倍|.*))?$/;
  const refIndex = (m, i) => (m[2] ? Number(m[2]) || ' 一二三四五六'.indexOf(m[2]) : i);
  function requireProduct(raw) {
    const s = I.normal(raw),
      match = formation.exec(s);
    if (
      !match ||
      /不要|禁止|避免|不能|不得|不允许|阻止/.test(
        s.slice(Math.max(0, match.index - 4), match.index),
      )
    )
      return null;
    const atoms = I.formula(match[2]);
    if (atoms.length < 2) return null;
    const tally = {};
    for (const k of atoms) tally[k] = (tally[k] || 0) + 1;
    const formula = D.matter.composition(tally),
      count = Number(match[1] || 1);
    if (count < 1 || count * atoms.length > 24) reject('所需产物数量超过当前物体范围');
    const explicit = /(?:追踪产物|跟踪产物|目标产物|监测产物)(?:为|=|:)?([A-Z0-9]+)/.exec(s);
    if (explicit) {
      const tracked = I.formula(explicit[1]);
      if (tracked.sort().join('') !== atoms.sort().join(''))
        reject('制备目标和指定跟踪的产物不一致');
    }
    const hasCount =
      /产物数(?:量)?(?:为|=|目标|目标为|至少|不低于|不超过|达到|大于等于|约为|≥|≤)?\d/.test(s);
    const text =
      raw + (explicit ? '' : '，追踪产物' + formula) + (hasCount ? '' : '，要求产物数至少' + count);
    return {
      text,
      formula,
      until: !/观察|运行|时间|时长|测量|记录|键长|键角|偶极|(?:\d)(?:fs|ps)/.test(s),
    };
  }
  // Turn physical time windows into explicit operations. The user's numbers
  // and goal clauses survive verbatim apart from the usual unit normalization.
  // A change in apparatus defines a boundary even without numbered stages.
  function windows(question) {
    const raw = I.normal(question);
    if (/然后|接着|第[一二三四五六1-6]阶段|=>|→/.test(raw)) return;
    const flight =
      /^(.*?)(?:在)?前(\d+(?:\.\d+)?(?:fs|ps|ms|s|步))[,内]*(.+?)[,;](?:再)?(关机|断电|关断|停止推进|关闭电场|撤去电场)后(?:继续)?(?:自由)?(?:滑行|漂移|飞行|运动|观察)(\d+(?:\.\d+)?(?:fs|ps|ms|s|步))(.+)$/.exec(
        raw,
      );
    if (flight) {
      const [, setup, on, hardware, off, coast, objective] = flight;
      if (
        !/推力器|偏转器|脉冲推力|脉冲电场/.test(hardware) ||
        /观察|运行|测量|记录|要求/.test(setup + hardware) ||
        !clean(objective)
      )
        return;
      const shut = /偏转器|脉冲电场/.test(hardware) && off !== '停止推进' ? '关闭电场，' : '';
      return {
        parts: [
          clean(setup) + '，' + clean(hardware) + '，观察' + on + '，记录末速率',
          shut + '只观察' + coast + '，' + clean(objective),
        ],
        notes: [
          '由发射窗口确定驱动与首段观测时长，记录交接速率。',
          '沿用关断时的位置与速度，按给定滑行时间测量目标。',
        ],
      };
    }
    const pull =
      /^(.+?)[,;]?(?:成键|形成分子|制备完成)后[,;]?(.+?)[,;](?:持续)?加载(\d+(?:\.\d+)?(?:fs|ps|步))[,;](?:卸载|撤去拉伸器|移除拉伸器|拆下拉伸器)后(?:继续)?(?:自由)?(?:观察|演化|运行)(\d+(?:\.\d+)?(?:fs|ps|步))(.+)$/.exec(
        raw,
      );
    if (pull) {
      const [, setup, load, on, free, objective] = pull;
      if (
        !formation.test(setup) ||
        !/拉伸器/.test(load) ||
        !clean(objective) ||
        /观察|运行|记录|要求/.test(load)
      )
        return;
      return {
        parts: [
          clean(setup),
          clean(load) + '，观察' + on + '，记录末间距、拉伸器做功、峰值拉力',
          '拆下拉伸器，只观察' + free + '，' + clean(objective),
        ],
        notes: [
          '先核对产物连通性，达到成键要求后再安装装置。',
          '对同一对原子加载，测量实际间距和装置做功。',
          '移除拉伸器，在无拉伸外力的时间窗中检查目标。',
        ],
      };
    }
  }
  function plan(question, policy = {}) {
    if (typeof question !== 'string' || !question.trim() || question.length > 3600)
      reject('问题长度需要在1到3600字之间');
    if (
      !policy ||
      Array.isArray(policy) ||
      typeof policy !== 'object' ||
      Object.keys(policy).some(
        (k) =>
          ![
            'repair',
            'align',
            'hardware',
            'repairLimit',
            'backtrack',
            'transfer',
            'forceLearning',
            'branchBudget',
            'learn',
          ].includes(k) ||
          (k === 'branchBudget'
            ? !Number.isInteger(policy[k]) || policy[k] < 1 || policy[k] > 48
            : k === 'repairLimit'
              ? !Number.isInteger(policy[k]) || policy[k] < 0 || policy[k] > 5
              : typeof policy[k] !== 'boolean'),
      )
    )
      reject('修正设置无效');
    if (/酸碱|核反应|核聚变|核裂变|氧化还原|电解|反应速率|溶解度|pH值|加入脚本/.test(question))
      reject('该过程不在当前阶段求解器范围内');
    const grouping =
      /再加(?:入)?[^；。]{1,32}(?:制备|合成|制取)/.test(question) &&
      !/观察|运行|测量|记录|达到/.test(question.split('再加')[0]);
    const design = Designer.design(question, policyFor(question, policy));
    const timed = design
      ? { parts: design.steps.map((v) => v.text), notes: design.steps.map((v) => v.why) }
      : windows(question);
    const parts =
      timed?.parts || split(grouping ? question.replace(/再加(?:入)?/g, '和') : question);
    const auto = !timed && parts.length ? decompose(parts[0]) : null;
    const items = parts.map((text, i) => {
      if (i && /^(?:稳定)?(?:保持|维持)\d/.test(I.normal(text)))
        return {
          text,
          hold: true,
          why: '沿用上一阶段的目标和容差。逐步检查整个保持区间，任何一次偏离或缺测都要重新诊断。',
        };
      let until = /达标即停|达标就停|满足即停|达标后切换/.test(text) ? 'pass' : null;
      const product = i || !auto ? requireProduct(text) : null;
      if (product) {
        text = product.text;
        if (product.until) until = 'pass';
      }
      if (
        !i &&
        /电子/.test(text) &&
        /质子/.test(text) &&
        /(?:合成|形成|生成)(?:一个|1个)?氢(?:原子|$)/.test(text) &&
        !/目标|要求|测量|氢原子数/.test(text)
      ) {
        const list = I.inventory(I.normal(text)).list;
        const pairs = Math.min(
          list.filter((k) => k === 'e').length,
          list.filter((k) => k === 'p').length,
        );
        text += '，要求氢原子数至少' + (pairs || 1);
        if (!/观察|运行/.test(text)) until = 'capture';
      }
      return {
        text,
        until,
        why: product
          ? '按实际连接和原子身份核对产物 ' + product.formula + '，保留原料的实际运动状态。'
          : i
            ? '沿用上一阶段通过复算的物体、坐标、速度和连接。'
            : '从空白场景解析物料、传感器和观测量。',
      };
    });
    if (auto) items.splice(0, 1, ...auto);
    if (timed)
      items.forEach((s, i) => {
        s.why = timed.notes[i];
      });
    if (!items.length || items.length > 6 || items.some((x) => x.text.length > 1200))
      reject('支持 1–6 个阶段，每阶段最多1200字');
    // Plan instruments backwards. Measurement values are still resolved
    // forward from a successful integrated stage, never from a future goal.
    for (const [index, item] of items.entries()) {
      for (const clause of I.normal(item.text).split(/[,;]/)) {
        const m = measureRef.exec(clause);
        if (!m) continue;
        const key = I.observedKey(clause.slice(0, m.index)),
          from = refIndex(m, index);
        if (!key || from <= 0 || from > index) continue;
        const earlier = items[from - 1];
        if (/只记录|仅记录|只测|仅测|不得记录|禁止记录|不采集/.test(earlier.text)) continue;
        const requests = (earlier.requestedBy ??= []);
        if (!requests.some((x) => x.key === key)) requests.push({ key, stage: index + 1 });
      }
    }
    return {
      format: 'world-lab/protocol-1',
      question,
      policy: policyFor(question, policy),
      ...(design && { design }),
      strategy: design
        ? '由目标和约束安排阶段'
        : timed
          ? '由装置时序拆分'
          : auto
            ? '由目标反推前序条件'
            : items.some((i) => i.hold)
              ? '达标后连续检验'
              : '按问题中的时间顺序',
      stages: items.map((item, i) => ({
        index: i + 1,
        title: design?.steps[i].title || title(item.text),
        ...item,
        ...(i < items.length - 1 ? { upstream: true } : {}),
      })),
    };
  }
  const topology = (o) =>
    [o.id, o.k, o.x, o.y, o.z, o.vx, o.vy, o.vz].map((x) =>
      typeof x === 'number' ? +x.toPrecision(10) : x,
    );
  function snapshot(w) {
    return {
      frame: w.frame,
      unit: w.macro ? 's' : 'fs',
      objects: w.bodies.map(topology),
      ...(w.macro
        ? {
            thermal: w.bodies
              .filter((M) => D.macro.isBall(M))
              .map((o) => [o.id, o.tempK, o.bathHeat || 0]),
            reservoir: w.macro.bathK,
          }
        : {
            counts: D.matter.ledger(w),
            products: D.matter.compounds(w),
            bonds: (w.chem?.edges || []).map((x) => [x.a, x.b, x.order || 1]),
          }),
    };
  }
  function compact(s) {
    return I.normal(s)
      .replace(/(?:允许|可以)(?:自动)?(?:恢复|打开|开启|调整)(?:俘获)?耗散/g, '')
      .replace(/^加(?=\d*(?:个|颗)?(?:氢原子|氧原子|氮原子|碳原子|电子|质子|中子))/, '加入')
      .replace(/(?:允许|可以|必要时)(?:自动)?(?:加装|安装|加上|使用|增加)加热器/g, '')
      .replace(/(?:功率上限|功率不超过|最大功率)(?:为)?\d+(?:\.\d+)?(?:kW|W|瓦)/gi, '')
      .replace(/关闭加热器|拆除加热器|停止供电/g, '加热器功率0W')
      .replace(/(?:继续)?换热(?=\d+(?:\.\d+)?s)/g, '观察')
      .replace(extensionPattern, '')
      .replace(/(?:只诊断|仅诊断|不允许自动修复|禁止自动修复|锁定装置|锁定俘获耗散)/g, '')
      .replace(/(?:关闭换热|停止加热|隔热保温)/g, '换热系数0')
      .replace(/关闭(?:全部)?磁场/g, '磁场X0T,磁场Y0T,磁场Z0T')
      .replace(/关闭(?:全部)?电场/g, '电场X0V/Å,电场Y0V/Å,电场Z0V/Å')
      .replace(/关闭俘获耗散/g, '俘获耗散0')
      .replace(/(?:拆下|关闭|移除)拉伸器/g, '拉伸器刚度0')
      .replace(/(?:拆下|关闭|移除)恒力夹具/g, '恒力夹具拉力0')
      .replace(/(?:关闭|停止)重力/g, '重力0m/s2')
      .replace(/(?:初始)?俘获耗散初值/g, '俘获耗散')
      .replace(/核对(?=末温度|最终|末位置|过门|产物|末速率)/g, '要求')
      .replace(/(?:用时|持续运行|运行时间)(?=\d)/g, '观察');
  }
  function appendAtoms(ck, p, items, notes, branch = false) {
    const mobile = ck.bodies.filter((o) => D.chemistry.isAtom(o) || o.k === 'ion' || o.k === 'p');
    let a = mobile.find((x) => x.id === ck.bodies[p.bench.a - 1]?.id) || mobile[0];
    if (!a) reject('没有可用于定位新增原子的中心，请指定新粒子坐标');
    const capacity = (k) => D.chemistry.elements[k]?.capacity || 0;
    if (branch) {
      items = items.slice().sort((x, y) => capacity(y) - capacity(x));
      for (const o of mobile) if (capacity(o.k) > capacity(a.k)) a = o;
    }
    let anchor = ck.bodies.indexOf(a);
    for (const k of items) {
      if (!names[k]) reject('请明确追加的粒子和坐标');
      const q = D.chemistry.channels[[k, a.k].sort().join('')];
      const r = k === 'e' ? 0.53 : (q?.r0 ?? 1.3) * 1.25;
      let best = null;
      for (let i = 0; i < 96; i++) {
        const z = i ? (i - 0.5) / 47.5 - 1 : 0,
          rad = Math.sqrt(1 - z * z),
          theta = 2.3999632297 * i;
        const u = P.V(rad * Math.cos(theta), rad * Math.sin(theta), z);
        const point = P.offset(a, u, r);
        const gaps = p.parts
          .filter((o, j) => j !== anchor && B.bench.eligible(p, o.kind))
          .map((o) => P.norm(P.diff(point, o.values)));
        const score = gaps.length ? Math.min(...gaps) : 0;
        if (!best || score > best.score + 1e-8) best = { u, point, score };
      }
      const v =
        k === 'e' ? P.offset(D.vel(a), P.V(0, 0.65, 0)) : P.offset(D.vel(a), best.u, -0.025);
      p.parts.push(B.part(p, k, { ...P.xyz(best.point), vx: v.x, vy: v.y, vz: v.z }));
      notes.push(
        names[k] + ' 自中心 #' + a.id + ' 外 ' + Number(r.toFixed(4)) + ' Å 放入，沿空余方向入射',
      );
      if (branch && capacity(k) > capacity(a.k)) {
        anchor = p.parts.length - 1;
        a = { k, id: ck.next + anchor - ck.bodies.length, ...p.parts[anchor].values };
      }
    }
  }
  function extend(start, text, notes, prior) {
    const projection = T.project(start, prior),
      p = structuredClone(projection.p),
      newItems = [];
    const segments = text.split(';');
    let s = segments
      .map((piece) => {
        const coordinate =
          /^(?:追加|加入|放入|放置|添加|新增|加装|引入)?(电子|质子|中子|氢原子|氧原子|氮原子|碳原子|探针|光电门|小球|绝对平面)(位置|坐标)/.exec(
            piece,
          );
        if (coordinate) {
          // A device and a measurement may share a line. Keep the trailing
          // experiment directives out of the coordinate/equipment parser.
          const split = piece.search(
            /,(?=(?:只|仅)?(?:观察|测量|记录|核对|探测时间|要求|目标|运行|跟踪|追踪|调节|固定|锁定|允许|禁止|设置|打开|关闭|保持|(?:装置|光电门|探针)(?:固定|锁定)))/,
          );
          const clause = piece.slice(
            coordinate[0].indexOf(coordinate[1]),
            split < 0 ? undefined : split,
          );
          let extra;
          if (p.kit === 'micro') {
            const fragment = B.initial('micro');
            I.explicitMicro(fragment, clause, notes);
            extra = fragment.parts[0];
          } else {
            const inserted = A.compose(
              clause
                .toLowerCase()
                .replace(/°/g, '度')
                .replace(/^(光电门.*?,)半径/, '$1探测半径'),
              (x, u, f) => I.convert(x, u === '度' ? '°' : u, f.unit),
              true,
            );
            if (inserted.notes.length || inserted.variables.length)
              reject('请将追加器材的可调条件另起一句');
            extra = inserted.parts[0];
            if (extra?.kind === 'ball')
              Object.assign(extra.values, { tempK: 293.15, heatCapacity: 900 });
          }
          if (!extra) reject('新增器材坐标不完整');
          newItems.push(extra);
          return split < 0 ? '' : piece.slice(split + 1);
        }
        return piece;
      })
      .join(';');
    if (p.kit === 'micro') {
      s = s.replace(
        /(?:追加|加入|放入|放置|添加|新增|引入)((?:(?:\d+)?(?:个|颗)?(?:电子|质子|中子|氢原子|氧原子|氮原子|碳原子)(?:和|与|\+)?)*)/g,
        (all, list) => {
          if (!list) return all;
          const incoming = I.inventory(list).list;
          appendAtoms(start, p, incoming, notes);
          return '';
        },
      );
    }
    for (const x of newItems) {
      if (!T.types[p.kit].includes(x.kind)) reject('所加器材与本阶段量纲不符');
      p.parts.push(x);
      if (x.kind === 'timer') p.bench.gate = p.parts.length;
      notes.push(
        '追加 ' +
          D.labels[x.kind] +
          ' #' +
          (start.next + p.parts.length - projection.ids.length - 1),
      );
    }
    if (p.parts.length > 24) reject('多阶段实验最多24件器材');
    const map = [
      ...projection.ids,
      ...p.parts.slice(projection.ids.length).map((o, i) => start.next + i),
    ];
    const slots = [p.bench.a, p.bench.b, p.bench.c].filter(Boolean);
    for (const [i, o] of p.parts.entries())
      if (!slots.includes(i + 1) && B.bench.eligible(p, o.kind)) slots.push(i + 1);
    [p.bench.a, p.bench.b, p.bench.c] = [slots[0] || 0, slots[1] || 0, slots[2] || 0];
    s = s.replace(
      /(主对象|配对对象|第三对象|跟踪对象|对象|器材|粒子|门编号|表编号)(?:为|=|#)?(\d+)/g,
      (_, role, i) => {
        const place = map.indexOf(+i) + 1;
        if (!place) reject('上阶段没有保留对象 #' + i + '，请核对反应后的编号');
        return role + place;
      },
    );
    if (p.kit === 'blank' && /光电门|过门/.test(s) && !p.bench.gate)
      notes.push('光电门将在装置校验时检查');
    if (
      (p.kit === 'micro' && /球体|小球|光电门|热浴/.test(s)) ||
      (p.kit === 'blank' && /原子|电场|磁场|离子|电子|质子|成键|探针/.test(s))
    )
      reject('相邻阶段不能混用米制与微观时钟，请按量纲分别建实验');
    return { s, p, projection };
  }
  // Resolve measured references only after the source stage has passed.
  // A reading carries units and an exact phase ID; no fallback to its goal.
  function resolve(text, records, notes) {
    return text
      .split(/([,;])/)
      .map((s) => {
        const m = measureRef.exec(s);
        if (!m) {
          if (
            /(?:上(?:一)?|第[1-6一二三四五六])(?:阶段|步|轮)(?:的)?(?:提高|降低|增加|减少|升高|下降|上升|提升|加|减|基准|读数|水平)/.test(
              s,
            )
          )
            reject('请写明要沿用的测量通道，例如末温度比上一阶段升高5K');
          return s;
        }
        const index = refIndex(m, records.length);
        const key = I.observedKey(s.slice(0, m.index)),
          reading = records[index - 1]?.result.readings[key];
        if (!Number.isFinite(reading?.value)) reject('第 ' + index + ' 阶段缺少对应的已验证读数');
        let value = reading.value;
        const sign = /降低|减少|下降|减/.test(m[3]) ? -1 : 1;
        if (m[4]) {
          const unit = m[5],
            x = +m[4];
          if (unit === '倍' && !m[3]) value *= x;
          else if (unit === '%')
            value = m[3] ? value + (sign * Math.abs(value) * x) / 100 : (value * x) / 100;
          else if (m[3]) value += sign * I.convert(x, unit, reading.unit);
          else reject('请明确增减方向，或使用倍数与百分比');
        }
        if (!Number.isFinite(value)) reject('阶段反馈量必须是有限数');
        value = +value.toPrecision(10);
        notes.push(
          '沿用第 ' +
            index +
            ' 阶段的实测 ' +
            reading.value +
            ' ' +
            reading.unit +
            '，本段目标 ' +
            value +
            ' ' +
            reading.unit,
        );
        return s.slice(0, m.index) + '目标为' + value;
      })
      .join('');
  }
  function inferControls(p, parsed, start, notes, s) {
    if (
      p.research ||
      !start ||
      !parsed.goals.length ||
      /仅测|只观察|固定条件|核对|不调节|保持不变/.test(s)
    )
      return;
    const candidates = [];
    const use = (key, lo, hi) => {
      if (
        !Object.hasOwn(S.controls(p), key) ||
        parsed.fixed.includes(key) ||
        candidates.some((x) => x.key === key) ||
        candidates.length >= 5
      )
        return;
      const current = S.value(p, key);
      candidates.push({ key, min: Math.min(current, lo), max: Math.max(current, hi) });
    };
    const target = start.bodies[p.bench.a - 1];
    for (const g of parsed.goals) {
      if (start.macro) {
        if (['sphereK', 'reservoirK'].includes(g.key) && !/关闭换热/.test(s))
          use('bench.film', 0, 5000);
        if (['posz', 'velz', 'landing'].includes(g.key) && /重力/.test(s)) use('gravity', 0, 20);
      } else {
        if (['induced', 'partial', 'dipole', 'polarEnergy'].includes(g.key))
          use('field', -0.25, 0.25);
        if (
          ['cleaveTime', 'cleaves', 'pullForce', 'pullEnergy', 'pullWork', 'pullPeak'].includes(
            g.key,
          ) &&
          /拉伸/.test(s)
        )
          use('bench.pullK', 0, 36);
        if (target && D.charge(target) && /^(pos|vel)[xyz]$/.test(g.key)) {
          const a = g.key.at(-1);
          use(a === 'x' ? 'field' : 'field' + a.toUpperCase(), -0.25, 0.25);
        }
      }
    }
    if (candidates.length) {
      parsed.plan = S.attach(p, {
        goals: parsed.goals,
        variables: candidates,
        budget: parsed.budget,
      });
      const f = S.controls(parsed.plan);
      notes.push(
        '根据可干预量选择 ' +
          candidates.map((x) => f[x.key].name).join('、') +
          '，保留前一阶段的物体状态',
      );
    }
  }
  function hold(stage, start, mode) {
    const prev = mode.records?.at(-1);
    if (!prev?.g.goals.length || !start) reject('保持阶段需要上一段有明确目标');
    const goals = structuredClone(prev.g.goals);
    if (
      goals.some(
        (g) =>
          S.isExtreme(g) ||
          !/^(?:pos[xyz]|vel[xyz]|speed|sphereK|reservoirK|products|hydrogen|electrons|bound|bonds|pairBond|distance|induced|dipole|partial|angle|coordination)$/.test(
            g.key,
          ),
      )
    )
      reject('保持阶段只适用于有明确目标的瞬时观测量');
    const s = I.normal(stage.text);
    const match = /^(?:稳定)?(?:保持|维持)(\d+(?:\.\d+)?)(fs|ps|ms|s|步)(.*)$/.exec(s);
    if (!match) reject('请说明保持时长和单位');
    const projection = T.project(start, mode.prior);
    const p = structuredClone(projection.p),
      kit = B.kinds[p.kit];
    const n = match[2] === '步' ? +match[1] : I.convert(+match[1], match[2], kit.unit) / kit.dt;
    if (n < 1 - 1e-8 || n > 600 + 1e-8 || Math.abs(n - Math.round(n)) > 1e-8)
      reject('保持时间需要为1–600个完整步长');
    const actions = [];
    for (const instruction of match[3].split(/[,;和、]/).filter(Boolean)) {
      const m = /^(?:允许|可以)(?:自动)?(隔热|关闭电场|关闭磁场|关闭加热器)$/.exec(instruction);
      if (!m || kit.macro !== ['隔热', '关闭加热器'].includes(m[1]))
        reject('保持阶段请写明允许的装置操作，例如允许自动隔热，或允许关闭电场');
      actions.push(m[1]);
    }
    if (mode.prior.species) p.bench.species = mode.prior.species;
    p.values.steps = Math.round(n);
    const plan = B.choice(p, goals[0].key);
    S.validateGoals(plan, goals);
    const notes = [
      '沿用第 ' +
        (stage.index - 1) +
        ' 阶段的 ' +
        goals.length +
        ' 项目标，包括交接时刻共检查 ' +
        (p.values.steps + 1) +
        ' 个采样点',
    ];
    const watch = observations(stage, plan, goals, [], notes);
    return {
      p: plan,
      goals,
      projection,
      watch,
      hold: true,
      actions,
      notes,
      declared: [],
      fixed: [],
    };
  }
  function observations(stage, p, goals, watch, notes) {
    const available = B.readouts(p);
    for (const { key, stage: later } of stage.requestedBy || []) {
      if (goals.some((g) => g.key === key) || watch.includes(key)) continue;
      if (!Object.hasOwn(available, key)) {
        notes.push('第 ' + later + ' 阶段请求的观测不属于当前量纲，无法提前采集');
        continue;
      }
      watch.push(key);
      notes.push('为第 ' + later + ' 阶段提前采集 ' + available[key].name + '，只使用模拟读数');
    }
    if (new Set([p.metric, ...watch, ...goals.map((g) => g.key)]).size > 6)
      reject('每段最多同时采集6个观测通道');
    return watch;
  }
  // Optional hardware stays outside the initial trial. Explicit signed pulses
  // do run in the initial trial and cannot be retuned by backtracking.
  function actuator(raw) {
    let s = I.normal(raw);
    const modes = {
      渐强: 'rise',
      线性上升: 'rise',
      渐弱: 'fall',
      线性下降: 'fall',
      三角: 'triangle',
      矩形: 'flat',
    };
    const form =
      /(?:波形为?|形状为?)?(渐强|渐弱|线性上升|线性下降|三角|矩形)(?:波形|波)?(?=脉冲|推力器|电偏转器|偏转器|[,;]|$)/g;
    const profiles = [...s.matchAll(form)].map((v) => modes[v[1]]);
    if (profiles.length > 1) reject('同一驱动只允许一种脉冲波形');
    if (profiles.length) s = s.replace(form, '').replace(/脉冲(?=[,;]|$)/g, '');
    const offer =
      /(?:允许|可以)(?:自动)?(?:加装|安装|使用|添加)(?:一个|1个)?([XYZ])?向?(?:脉冲)?(推力器|电偏转器|偏转器)([XYZ])?/i;
    const direct = /脉冲(推力|电场)([XYZ])(?:为|=)?([+-]?(?:\d+(?:\.\d+)?|\.\d+))(N|V\/Å)/i;
    const cap = /(?:推力上限|场强上限|脉冲上限|最大推力|最大场强)(?:为|=)?(\d*\.?\d+)(N|V\/Å)/i;
    const width = /(?:脉冲时长|脉冲宽度|通电时长)(?:为|=)?(\d*\.?\d+)(fs|ps|ms|s|步)/i;
    const maybe = offer.exec(s),
      fixed = direct.exec(s),
      bound = cap.exec(s),
      t = width.exec(s);
    if (!maybe && !fixed) {
      if (profiles.length) reject('请为脉冲波形指定推力器或电偏转器');
      if (bound || t || /脉冲(?:电场|推力)[XYZ]/i.test(s))
        reject('请说明脉冲类型、方向和单位，例如允许加装X向推力器，推力上限6N');
      return { text: raw };
    }
    const denied = /(?:禁止|不得|不允许|不可以|不许|不要)(?:自动)?(?:加装|安装|使用|添加)/.test(s);
    if ((maybe && fixed) || (fixed && bound)) reject('同一阶段只能指定一个固定脉冲或一个候选装置');
    const macro = fixed ? fixed[1] === '推力' : maybe[2] === '推力器';
    const axis = (fixed ? fixed[2] : maybe[1] || maybe[3])?.toLowerCase() || null;
    const val = fixed ? Number(fixed[3]) : bound ? Number(bound[1]) : macro ? 10 : 0.25;
    const unit = fixed ? fixed[4] : bound?.[2];
    if (
      (unit && unit.toLowerCase() !== (macro ? 'n' : 'v/å')) ||
      !Number.isFinite(val) ||
      !val ||
      Math.abs(val) > (macro ? 10000 : 1)
    )
      reject('脉冲上限或单位无效，推力使用 N，场强使用 V/Å');
    s = s.replace(offer, '').replace(direct, '').replace(cap, '').replace(width, '');
    if (offer.test(s) || direct.test(s) || cap.test(s) || width.test(s)) reject('重复的脉冲定义');
    return {
      text: s,
      build(p) {
        if (macro !== (p.kit === 'blank')) reject('脉冲量纲与本段实验不符');
        const clock = B.kinds[p.kit];
        const ticks = t
          ? t[2] === '步'
            ? +t[1]
            : I.convert(+t[1], t[2], clock.unit) / clock.dt
          : Math.max(1, Math.floor(p.values.steps / 2));
        if (
          Math.abs(ticks - Math.round(ticks)) > 1e-7 ||
          ticks < 1 - 1e-7 ||
          ticks > p.values.steps + 1e-7
        )
          reject('脉冲时长应为本段内的正整数步');
        if (maybe && denied) return null;
        const drive = {
          kind: macro ? 'thrust' : 'electric',
          ...(profiles.length && { profile: profiles[0] }),
          steps: Math.round(ticks),
          axis,
          value: val,
        };
        if (fixed) {
          p.bench.pulse = drive;
          return null;
        }
        return drive;
      },
    };
  }
  function compile(stage, start, mode = {}) {
    if (stage.hold) return hold(stage, start, mode);
    const notes = [];
    const act = actuator(stage.text);
    let s = resolve(compact(act.text), mode.records || [], notes),
      previous = null,
      projection = null;
    if (start) {
      const r = extend(start, s, notes, mode.prior);
      s = r.s;
      previous = r.p;
      projection = r.projection;
    }
    const parsed = I.plan(s || '记录末速率', previous, {
      details: true,
      continue: !!start,
      stationary: !!start || /只观察|核对|仅测量/.test(stage.text),
      allowFixed: true,
      defer: !!stage.upstream,
    });
    if (parsed.review) reject(parsed.notes.join(' '));
    inferControls(parsed.plan, parsed, start, notes, stage.text);
    const p = parsed.plan;
    if (!p.bench || p.source) reject('连续实验必须从空白环境组装');
    // A force/work readout needs an installed actuator on its first pass.
    // Keep zero in the allowed range for later trials and withdrawal checks.
    if (
      p.kit === 'micro' &&
      /做功|峰值拉力|拉伸力|拉伸势能/.test(stage.text) &&
      !p.bench.values.pullK &&
      !p.bench.values.pullF
    ) {
      const drives = parsed.ranges.filter(
        (a) => ['bench.pullK', 'bench.pullF'].includes(a.key) && parsed.requested.includes(a.key),
      );
      if (drives.length === 1 && drives[0].max > 0) {
        const a = drives[0];
        p.bench.values[a.key.split('.')[1]] = (a.min + a.max) / 2;
        notes.push('测量载荷需要接通装置，初试取允许区间中点。');
      }
    }
    const pulse = act.build?.(p);
    if ((pulse || p.bench.pulse) && stage.until) reject('脉冲段需要明确的观察时长，不能达标即停');
    if (pulse)
      notes.push(
        '后段受阻时可在本段安装' +
          (pulse.kind === 'thrust' ? '推力器' : '电偏转器') +
          '，持续 ' +
          pulse.steps +
          ' 步，初试不通电',
      );
    if (p.bench.pulse)
      notes.push(D.pulse.describe(p.bench.pulse) + '，持续 ' + p.bench.pulse.steps + ' 步');
    const rewritable = !/锁定本段|本段锁定|本段不可改|不回调|禁止回调/.test(stage.text);
    if (start && p.kit !== projection.p.kit) reject('连续实验不能切换长度和时间单位');
    if (
      start &&
      !parsed.goals.length &&
      !parsed.observed &&
      !parsed.fixed.length &&
      p.parts.length === projection.p.parts.length &&
      !/观察|运行|测量|记录/.test(s)
    )
      reject('没有识别到下一步的装置、条件或观测量');
    const goals = parsed.goals,
      userVars = parsed.requested;
    if (goals.length) S.validateGoals(p, goals);
    if (start && p.research) {
      for (const { key } of p.research.variables) {
        const match = /^part\.(\d+)\.(.*)$/.exec(key);
        if (match && +match[1] < projection.ids.length && !userVars.includes(key))
          reject('连续实验不会自动改写已有物体的初态，请指定可干预的场或装置');
      }
    }
    if (!start && p.research && !userVars.length && /俘获耗散(?:为|=)?0(?:[^\d.]|$)/.test(s)) {
      const v = p.research.variables.filter((v) => v.key !== 'cooling');
      if (v.length) p.research.variables = v;
    }
    if (p.values.steps + (start?.frame || 0) > 3600) reject('总观察步数超过3600步');
    if (stage.until && !goals.length) reject('按读数切换需要可检查的目标');
    const extendMax = extension(stage.text, p);
    if (extendMax)
      notes.push('仅此阶段允许按实测结果延长至最多 ' + extendMax + ' 步，试算预算由各轮共用');
    const watch = observations(
      stage,
      p,
      goals,
      parsed.watch.filter((key) => !goals.some((g) => g.key === key)),
      notes,
    );
    const moveFeed =
      /(?:允许|可以)(?:自动)?(?:调整|移动|改变|校准)(?:投料位置|进料口|入射点|投料口)/.test(s) &&
      !/不允许|不可以|禁止|锁定(?:投料|进料|入射)|固定(?:投料|进料|入射)/.test(s);
    return {
      p,
      goals,
      projection,
      watch,
      moveFeed,
      reserve: rewritable ? parsed.ranges.filter((v) => parsed.requested.includes(v.key)) : [],
      ...(/逐步核对/.test(stage.text) && goals.length ? { hold: true, actions: [] } : {}),
      rewritable,
      pulse,
      heaterLimit: policyFor(stage.text, {}).heaterLimit,
      supplement: canSupply(s),
      until: stage.until,
      extendMax,
      budget: parsed.budget,
      notes: [...notes, ...parsed.assumptions],
      fixed: parsed.fixed,
      declared: userVars,
    };
  }
  // Only count possible nuclei, not products. A positive balance does not
  // imply capture, binding, or the presence of any chemical bond.
  function deficit(world, formula, minimum) {
    const available = { h: 0, c: 0, n: 0, o: 0 },
      required = { ...available };
    for (const o of world.bodies) {
      if (o.k === 'm') available.h += 2;
      else if (o.k === 'p') available.h++;
      else if (o.k === 'ion') {
        const k = D.matter.symbols[o.protons]?.toLowerCase();
        if (Object.hasOwn(available, k)) available[k]++;
      } else if (Object.hasOwn(available, o.k)) available[o.k]++;
    }
    for (const k of I.formula(formula)) required[k] += minimum;
    return Object.keys(available)
      .filter((k) => required[k] > available[k])
      .map((k) => ({
        k,
        need: required[k],
        have: available[k],
        missing: required[k] - available[k],
      }));
  }
  function supplement(world, p, shortages) {
    if (shortages.reduce((n, s) => n + s.missing, p.parts.length) > 24)
      reject('补料会超过24件的装置上限');
    const added = shortages.flatMap((s) => Array(s.missing).fill(s.k));
    const notes = [],
      before = p.parts.length;
    appendAtoms(world, p, added, notes, true);
    for (let i = before; i < p.parts.length; i++) {
      const slot = ['b', 'c'].find((key) => !p.bench[key]);
      if (slot) p.bench[slot] = i + 1;
    }
    return notes;
  }
  return {
    examples,
    pairs,
    recovery,
    plan,
    reorder: Designer.reorder,
    compile,
    snapshot,
    split,
    windows,
    title,
    compact,
    deficit,
    supplement,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveProtocolPlan;
