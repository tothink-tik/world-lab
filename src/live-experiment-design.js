'use strict';
// Goal-first compiler. Parse constraints independently of their order and
// schedule interventions, handoffs and readouts backwards from a deadline.
const LiveExperimentDesign = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics') : LiveDynamics;
  const I = node ? require('./live-inventor') : LiveInventor;
  const value = '([+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+))';
  const time = value + '(fs|ps|ms|s)';
  const decimal = (n) => Number(n.toPrecision(10));
  const fail = (s) => {
    throw Error(s);
  };
  const request = (raw) =>
    /(?:自主|自动|帮我|请|AI)?(?:设计|规划|安排|搭建)(?:一套|一个|一项|一次)?(?:三维|3D)?(?:多阶段|连续)?实验|自主(?:制备|设计|规划)|自动选装置|从目标反推/i.test(
      raw,
    );
  // Track the quantities actually consumed by the compiler. A quantity
  // without an interpretation is an error, never an implicit default.
  function quantities() {
    const used = [];
    function one(s, pattern, required) {
      const hits = [...s.matchAll(new RegExp(pattern, 'gi'))];
      if (hits.length > 1) fail('条件重复，请只写一个数值或明确分阶段操作');
      if (!hits.length && required) fail(required);
      const hit = hits[0];
      if (hit) {
        const end = hit.index + hit[0].length;
        if (/\d/.test(hit[0]) && /^[a-zA-ZÅ/]/.test(s.slice(end)))
          fail('请核对单位或补充分隔符，无法完整识别 ' + hit[0]);
        used.push([hit.index, end]);
      }
      return hits[0];
    }
    function interval(s, pattern, dt, required) {
      const m = one(s, pattern + time, required);
      if (!m) return null;
      const n = I.convert(+m[1], m[2], dt === D.DT ? 'fs' : 's') / dt;
      if (!(n > 0 && Math.abs(n - Math.round(n)) < 1e-6)) fail('时间需要与实验步长相容');
      return Math.round(n);
    }
    function checkAll(s) {
      const rest = s
        .split('')
        .map((c, i) => (used.some(([a, b]) => i >= a && i < b) ? ' ' : c))
        .join('')
        .replace(/重力0(?![.\d])|电场X0V\/Å|(?<![\d.])1[个颗粒]?(?=小球|电子|质子)/g, '');
      const at = rest.search(/\d/);
      if (at !== -1)
        fail(
          '有未识别的数值条件“' +
            rest.slice(Math.max(0, at - 6), at + 12).trim() +
            '”，请拆成明确的阶段或补全单位',
        );
    }
    return { one, interval, checkAll };
  }
  function check(steps) {
    if (!steps.every((t) => Number.isInteger(t) && t > 0 && t <= 600))
      fail('各阶段的有效时长须为 1 到 600 步，请核对总时长与停机时间');
  }
  function segment(title, text, why) {
    return { title, text, why };
  }
  function molecule(s, policy, { one, interval }) {
    const name = one(
      s,
      '(?:制备|合成|制取|研究|生成)(?:一个|1个)?((?:[CHNO]\\d*)+|一氧化碳|氢分子|氮分子|氮气|氧分子|氧气)(?![a-zA-Z\\d])',
      '请说明要制备的双原子分子',
    );
    const formula = name[1].replace(/[a-z]/g, (m) => m.toUpperCase());
    const atoms = I.formula(formula);
    if (atoms.length !== 2 || !D.chemistry.channels[atoms.slice().sort().join('')])
      fail('自动加载目前需要受支持的双原子分子');
    if (
      !policy.hardware ||
      (/不允许|禁止|不得|不许|不要|不能/.test(s) &&
        /(安装|加装|拉伸器|夹具)/.test(s.replace(/禁止迁移|禁止回溯/g, '')) &&
        /(?:不允许|禁止|不得|不许|不要|不能)(?:自动)?(?:换用|更换|安装|加装|使用|增加)/.test(s))
    )
      fail('已禁止安装或更换装置，请明确指定可用的加载条件');
    if (!/(?:允许|可以|使用|采用|安装|用|自动选|装置自选|选用)/.test(s))
      fail('请明确允许使用拉伸器或恒力夹具');
    const hasSpring = /拉伸器/.test(s),
      hasClamp = /恒力夹具/.test(s);
    const choice =
      /(?:允许|可以)(?:自动)?(?:切换|换用|改用|更换)|装置自选|自动选装置/.test(s) &&
      !/(?:不允许|不可以|禁止|不可|不得|不许|不要|不能)(?:自动)?(?:切换|换用|改用|更换|换装)/.test(
        s,
      );
    if (!choice && hasSpring === hasClamp) fail('请指定一种加载器，或明确允许自动换用装置');
    if (/加热|温度|电场|磁场|电荷|原料|原子数|禁止补料|仅用|只用|同时|指定初速|位置\(/.test(s))
      fail('请用分阶段指令指定额外的场、原料和装置条件');
    const distance = one(
      s,
      '(?:核间距|末间距|原子间距|最终间距)(?:目标|为|=|达到|调到|达到约|达到目标|至|到|约为)?' +
        value +
        '(Å|pm|nm)',
    );
    const when =
      one(
        s,
        '(?:第|在|卸载后|卸载后第|经|经过|后)?' + time + '(?:时|后)?(?:发生|首次|首次发生)?断键',
      ) || one(s, '(?:首次)?断键(?:时间|时刻)(?:为|=|达到)?' + time);
    const driven = hasSpring && !hasClamp ? '刚度' : '拉力';
    const unit = driven === '刚度' ? 'eV/Å²' : 'eV/Å';
    const dimension = driven === '刚度' ? '(eV/Å(?:2|²))' : '(eV/Å)(?!2|²)';
    const given = one(s, '(?:固定|试验|测试)' + driven + '(?:为|=)?' + value + dimension);
    const base = one(s, '(?:基线|对照)' + driven + '(?:为|=)?' + value + dimension);
    const threshold = one(s, '(?:预测容差|允许偏差|测量容差)(?:为|=)?' + value + '(Å|pm|nm)');
    const probe = !!given && !!base;
    if (!!given !== !!base) fail('正向预测需要分别给出基线' + driven + '和固定' + driven);
    if (threshold && !probe) fail('预测容差仅用于给定载荷的正向检验');
    if ([distance, when, probe].filter(Boolean).length !== 1)
      fail('请指定一个末间距目标、卸载后断键时刻，或用基线与固定拉力预测间距');
    const t = probe
      ? +given[1]
      : distance
        ? I.convert(+distance[1], distance[2], 'Å')
        : I.convert(+when[1], when[2], 'fs');
    if (!(t > 0)) fail('间距或断键时刻应为正值');
    const release = /卸载|拆下|移除|撤去/.test(s);
    const keep =
      /(?:全程|持续|始终|保持)(?:保持)?(?:成键|不断键|分子完整|连接)|(?:不能|不许|不得|禁止|不要|不允许|不可)(?:发生)?断键|不发生断键/.test(
        s,
      );
    if (keep && /允许断键|要求断键/.test(s.replace(/不允许断键/g, '')))
      fail('断键许可与持续连接要求冲突');
    if (keep && (when || probe)) fail('请将不得断键与断键目标或固定载荷测量分开验证');
    if (/不卸载|禁止卸载|不拆下|无需卸载/.test(s)) fail('请用“持续加载”表达保留装置');
    const dt = D.DT,
      fs = (n) => decimal(n * dt) + ' fs';
    const total =
      distance || probe
        ? interval(s, '(?:成键后第?|总时长|总用时|需要在|用时|在)(?:为|=)?', dt) ||
          interval(
            s,
            '(?<![\\d.])(?=\\d+(?:\\.\\d+)?(?:fs|ps)(?:后|时)(?:要求|的)?(?:核间距|原子间距|末间距))',
            dt,
            '请注明成键后多久测量间距',
          )
        : null;
    const explicit = interval(s, '(?:预加载|加载时长|加载时间|施力时长|加载)(?:为|=)?', dt);
    const on =
      explicit ?? (total ? Math.round(0.4 * total) : Math.round((0.6 / dt) * Math.max(4, t)));
    const off = total ? total - on : Math.max(20, Math.ceil((t * 1.8) / dt));
    if (!total && !release) fail('断键目标请注明“卸载后”或分别写出加载与测量阶段');
    check([on, off]);
    const attachment = interval(s, '(?:成键观察|先观察|制备时长)(?:为|=)?', dt);
    if (attachment) check([attachment]);
    const maxK = one(s, '(?:刚度上限|最大刚度|刚度不超过)(?:为|=)?' + value + '(eV/Å(?:²|2))');
    const maxF = one(s, '(?:拉力上限|最大拉力|拉力不超过)(?:为|=)?' + value + '(eV/Å)(?!2|²)');
    const length = one(s, '(?:静长|原长)(?:为|=)?' + value + '(Å|pm|nm)');
    if (!choice && ((!hasSpring && (length || maxK)) || (!hasClamp && maxF)))
      fail('加载条件与选用的装置不一致');
    if (/(?:上限|不超过|最大)拉力|拉力(?:上限|不超过)/.test(s) && !maxF)
      fail('夹具拉力上限需要使用 eV/Å');
    if (/(?:上限|最大)刚度|刚度(?:上限|不超过)/.test(s) && !maxK)
      fail('拉伸刚度上限需要使用 eV/Å²');
    const L = length ? I.convert(+length[1], length[2], 'Å') : 3.6;
    const k = maxK ? +maxK[1] : 24,
      force = maxF ? +maxF[1] : 60;
    if (!(L >= 0.25 && L <= 12 && k > 0 && k <= 80 && force > 0 && force <= 160))
      fail('夹具载荷、静长或刚度超出允许范围');
    if (probe) {
      const origin = +base[1],
        cap = hasSpring ? (maxK ? k : 80) : maxF ? force : 160;
      const tolerance = threshold ? I.convert(+threshold[1], threshold[2], 'Å') : 0.01;
      if (!(tolerance >= 1e-7 && tolerance <= 1)) fail('预测容差范围为 0.0000001 至 1 Å');
      if (release && !explicit) fail('卸载实验请给出预加载时间');
      if (choice || !/(?:核间距|末间距|原子间距)/.test(s))
        fail('正向预测需要指定一种加载器和间距读数');
      if (origin <= 0 || origin > cap || t > cap || Math.abs(origin - t) < 1e-6)
        fail('请用两个不同的正' + driven + '，且都不超过装置上限');
      const loading = (x) =>
        (hasSpring
          ? '安装拉伸器，拉伸器静长' + L + ' Å，拉伸器刚度'
          : '安装恒力夹具，恒力夹具拉力') +
        x +
        ' ' +
        unit +
        '，观察' +
        fs(on) +
        '，记录末间距、径向速度、拉伸器做功、峰值拉力';
      return {
        domain: 'molecule',
        tool: hasSpring ? '弹性拉伸器' : '恒力夹具',
        goal: '给定载荷预测核间距',
        conditions: [
          formula,
          origin + ' → ' + t + ' ' + unit,
          fs(total),
          ...(hasSpring ? ['静长 ' + L + ' Å'] : []),
          ...(release ? ['加载 ' + fs(on) + ' 后卸载'] : []),
        ],
        probe: {
          origin,
          input: t,
          baseline: loading(origin),
          unit,
          driven,
          tolerance,
          release,
          total,
          on,
          attachment: attachment ?? null,
          cap,
          ...(hasSpring && { length: L }),
        },
        steps: [
          segment(
            '制备与成键',
            '从空白制备 ' + formula + (attachment ? '，观察' + fs(attachment) : ''),
            '两次实验都独立制备，核对加载前的状态。',
          ),
          segment(
            '固定载荷',
            loading(t),
            '先单独实算 ' +
              origin +
              ' ' +
              unit +
              ' 的基线。若历史支持预测，冻结预测后再施加 ' +
              t +
              ' ' +
              unit +
              '。',
          ),
          segment(
            '预测复核',
            (release ? '拆下' + (hasSpring ? '拉伸器' : '恒力夹具') + '，' : '') +
              '只观察' +
              fs(off) +
              '，记录末间距、径向速度、相对机械能',
            '只记录真实读数。固定载荷不参与优化。',
          ),
        ],
      };
    }
    const goal = distance ? '末间距 ' + decimal(t) + ' Å' : '首次断键时刻 ' + decimal(t) + ' fs';
    const make = (clamp) => {
      const tool = clamp ? '恒力夹具' : '弹性拉伸器';
      const drive = clamp
        ? '安装恒力夹具，调节恒力夹具拉力0到' + force + ' eV/Å'
        : '安装拉伸器，拉伸器静长' + L + ' Å，调节拉伸器刚度0到' + k + ' eV/Å²';
      const finish =
        (release ? '拆下' + (clamp ? '恒力夹具' : '拉伸器') + '，' : '') +
        '只观察' +
        fs(off) +
        '，要求' +
        goal +
        (keep ? '、断键次数不超过0、成键数至少1' : '') +
        '，记录径向速度、相对机械能';
      return {
        tool,
        steps: [
          segment(
            '制备与成键',
            '从空白制备 ' + formula + (attachment ? '，观察' + fs(attachment) : ''),
            '按分子式拆出原子，真实连通后才进入加载段。',
          ),
          segment(
            '加载与测功',
            drive +
              '，观察' +
              fs(on) +
              (keep ? '，要求断键次数不超过0' : '') +
              '，记录末间距、径向速度、拉伸器做功、峰值拉力',
            '在同一对原子上使用' +
              tool +
              '。' +
              (explicit ? '沿用指定加载时长。' : '按观测时限安排首段加载，时长可改。'),
          ),
          segment(
            release ? '卸载与观测' : '继续加载与观测',
            finish,
            (release ? '先移除装置。' : '保持装置及加载参数。') + '核对' + goal + '和双体能量。',
          ),
        ],
      };
    };
    const clamp =
      (hasClamp && (!hasSpring || s.indexOf('恒力夹具') < s.indexOf('拉伸器'))) ||
      (!hasSpring && !hasClamp && !!maxF);
    return {
      domain: 'molecule',
      goal,
      keep,
      conditions: [
        formula,
        release ? '卸载' : '持续加载',
        fs(on) + ' + ' + fs(off),
        ...(keep ? ['全程不得断键'] : []),
      ],
      ...make(clamp),
      ...(choice && { alternative: make(!clamp) }),
    };
  }
  function travel(s, policy, { one, interval }) {
    const micro = /电子|质子/.test(s);
    const particle = s.includes('质子') ? '质子' : '电子';
    const dt = micro ? D.DT : D.macro.dt,
      tUnit = micro ? 'fs' : 's',
      pos = micro ? 'Å' : 'm';
    if (
      (micro && /小球|质量|重力|推力器/.test(s)) ||
      (!micro && /电场|偏转器/.test(s)) ||
      /电子.*质子|质子.*电子|[2-9]个|多粒子|相撞|碰撞|磁场|摩擦|平面|阻力|绝对|探针|弹簧|初始位置|坐标|初始高度|温度|热浴/.test(
        s,
      )
    )
      fail('此类多体或附加装置请按阶段写明');
    if (
      !policy.hardware ||
      !/(?:允许|可以|选用|使用|安装|自动选装置|装置自选)/.test(s) ||
      /(?:禁止|不允许|不可以|不能|不得|不要)(?:自动)?(?:使用|安装|加装|增加|选择)/.test(s)
    )
      fail('请明确允许安装推力器或电偏转器');
    const total =
      interval(s, '(?:总时长|总时间|总用时|用时|经过|需要在|要求在|到第|在|第)(?:为|=)?', dt) ||
      interval(
        s,
        '(?<![\\d.])(?=\\d+(?:\\.\\d+)?(?:fs|ps|ms|s)(?:后|时|内))',
        dt,
        '请给出总飞行时间',
      );
    const coast = interval(
      s,
      '(?:最后|末段|末尾|滑行时间|漂移时间|自由滑行|无场漂移)(?:的|为|=)?',
      dt,
    );
    const width = interval(s, '(?:脉冲时长|通电时长|推力时长|脉冲宽度|驱动时长)(?:为|=)?', dt);
    const drive = coast ? total - coast : width || Math.max(1, Math.round(total * 0.4));
    const off = total - drive;
    check([drive, off]);
    if (width && width > drive) fail('脉冲时长超过允许的驱动时间');
    const dtText = (n) => decimal(n * dt) + ' ' + tUnit;
    const secondMode = one(
      s,
      '(?:第二次|第二段|修正段)(?:使用|采用|用|改用)?(渐强|三角|渐弱|矩形)(?:脉冲|波)?',
    );
    const mode = one(
      secondMode ? s.replace(secondMode[0], ' '.repeat(secondMode[0].length)) : s,
      '(?:波形为?)?(渐强|三角|渐弱|矩形)(?:脉冲|波)?',
    );
    const axis = one(
      s,
      '(?:到达|末位置|沿|到|坐标)([XYZ])(?:轴)?(?:方向|方向上|向)?(?:偏转|移动|到达|位移|为|=|到|达到)?' +
        value +
        '(Å|nm|pm|cm|mm|m)(?!/)',
      '请注明轴向和位置，例如到达 X 5.2 米或沿 Y 偏转 0.15 Å',
    );
    const dir = axis[1].toUpperCase();
    const y = I.convert(+axis[2], axis[3], pos);
    if (dir === 'Z' && /偏转|移动|位移/.test(axis[0])) fail('请使用 Z 轴末位置，明确绝对高度');
    const masses = one(s, '(?:小球)?质量(?:为|=)?' + value + '(kg|g)');
    const kg = masses ? I.convert(+masses[1], masses[2], 'kg') : 1;
    if (!(kg > 0) || (!masses && /质量/.test(s))) fail('质量需要使用正值和 kg 或 g 单位');
    const v = one(s, '(?:初始速度|初速度|初速)([XYZ])(?:为|=)?' + value + '(Å/fs|nm/fs|cm/s|m/s)');
    if (!v && /初速|初始速度/.test(s)) fail('请用轴向和单位指定初速');
    const endpoint = one(
      s,
      '(?:末速度|末速|终点速度|最终速度|到达速度)([XYZ])(?:为|=|达到)?' +
        value +
        '(Å/fs|nm/fs|cm/s|m/s)',
    );
    if (endpoint && endpoint[1].toUpperCase() !== dir) fail('联合目标需要同轴位置和速度');
    if (!endpoint && secondMode) fail('第二次驱动需要给出末速度目标');
    if (endpoint && /(?:只|仅)(?:允许)?(?:一次|1次|单次)|不得二次|禁止二次/.test(s))
      fail('单次驱动无法独立控制两个目标，请逐段说明约束');
    const initial = v
      ? '初速' + v[1] + ' ' + I.convert(+v[2], v[3], pos + '/' + tUnit) + ' ' + pos + '/' + tUnit
      : '初速度(0,0,0) ' + pos + '/' + tUnit;
    const cap = one(
      s,
      '(?:推力上限|最大推力|推力不超过|最大场强|场强上限|电场上限|场强不超过)(?:为|=)?' +
        value +
        '(V/Å|N)',
    );
    if (/上限|最大|不超过/.test(s) && !cap) fail('请给出推力或场强的上限与单位');
    if (cap && (micro ? /^n$/i.test(cap[2]) : !/^n$/i.test(cap[2]))) fail('驱动上限量纲错误');
    const limit = cap ? +cap[1] : micro ? 0.3 : 10;
    if (!(limit > 0 && limit <= (micro ? 1 : 10000))) fail('驱动上限超出范围');
    if (!micro && /重力/.test(s) && !/重力0(?![.\\d])/.test(s))
      fail('本规划器只为零重力飞行拆解，其他环境请逐段输入');
    const start = micro ? '放1个' + particle : '零重力，小球质量' + kg + ' kg';
    const tool = (mode?.[1] || '矩形') + (micro ? '电偏转器' : '推力器');
    const correction = (secondMode?.[1] || mode?.[1] || '矩形') + (micro ? '电偏转器' : '推力器');
    const setting = (micro ? '场强上限' : '推力上限') + limit + (micro ? ' V/Å' : ' N');
    const speed = pos + '/' + tUnit;
    const goal =
      '末位置 ' +
      dir +
      ' ' +
      decimal(y) +
      ' ' +
      pos +
      (endpoint
        ? '、末速度' +
          dir +
          ' ' +
          decimal(I.convert(+endpoint[2], endpoint[3], speed)) +
          ' ' +
          speed
        : '');
    const first = endpoint ? Math.floor(drive / 2) : drive,
      second = drive - first;
    const widthTicks = width || first;
    if (!first || widthTicks > first)
      fail('双目标需要两个完整驱动窗口，请缩短每次脉冲或增加驱动时间');
    const powered = (rig, ticks) =>
      '允许加装' +
      dir +
      '向' +
      rig +
      '，' +
      setting +
      '，脉冲时长' +
      dtText(width || ticks) +
      '，观察' +
      dtText(ticks) +
      '，记录末位置' +
      dir +
      '、末速度' +
      dir;
    const sets = [
      segment(
        '发射与控制',
        start + '，' + initial + '，' + powered(tool, first),
        '从总时长扣除滑行窗口，先在无驱动下测量，偏差出现后再按上限安装。',
      ),
    ];
    if (endpoint)
      sets.push(
        segment(
          '二次调速',
          powered(correction, second),
          '将可用的驱动时间分两段。分别调整两个脉冲，用它们不同的作用时刻控制终点和速度。',
        ),
      );
    sets.push(
      segment(
        '关断与漂移',
        (micro ? '关闭电场，' : '') +
          '只观察' +
          dtText(off) +
          '，要求' +
          goal +
          (endpoint ? '' : '，记录末速度' + dir),
        '关断驱动，保留交接时的状态。若目标未达，回到发射段。',
      ),
    );
    const hold = interval(s, '(?:随后|后)?(?:保持速度|速度保持|保持末速)(?:为|=)?', dt);
    if (hold) {
      check([hold]);
      sets.push(
        segment(
          '惯性复核',
          '只观察' + dtText(hold) + '，要求末速度' + dir + '等于上一阶段水平，逐步核对',
          '逐步用上段的实测速度核对关断后的惯性运动。',
        ),
      );
    }
    return {
      domain: micro ? 'particle' : 'mechanics',
      goal,
      tool: endpoint ? tool + ' → ' + correction : tool,
      conditions: [
        start,
        initial,
        setting,
        dtText(widthTicks) + (endpoint ? ' + ' + dtText(width || second) : '') + ' 驱动',
        dtText(off) + ' 滑行',
      ],
      steps: sets,
    };
  }
  function flightStages(f, order, width) {
    const time = (t) => decimal(t * f.tick) + ' ' + f.timeUnit;
    const directions = order.split('');
    const steps = directions.map((axis, i) => {
      const descriptor =
        '允许加装' +
        axis +
        '向' +
        f.device +
        '，' +
        f.limitName +
        f.limit +
        ' ' +
        f.unit +
        '，脉冲时长' +
        time(width) +
        '，观察' +
        time(f.slots[i]) +
        '，记录末位置' +
        axis +
        '、末速度' +
        axis;
      return segment(
        axis + ' 向驱动',
        (i === 0 ? f.initial + '，' : '') + descriptor,
        (i === 0 ? '先测量未安装驱动的基线。' : '沿用上段位置和速度。') +
          axis +
          ' 向驱动 ' +
          time(width) +
          '，核对实际作用方向和通电时间。',
      );
    });
    steps.push(
      segment(
        '关断与三轴核对',
        (f.micro ? '关闭电场，' : '') + '只观察' + time(f.coast) + '，要求' + f.goal,
        '关断各轴驱动，继续保留' +
          (f.micro ? '磁场' : '重力') +
          '。三项读数分别判定，超差时检查驱动顺序和载荷上限。',
      ),
    );
    return { steps, tool: order + ' · ' + f.device + ' ' + time(width) };
  }
  function reorder(draft, choice) {
    const next = structuredClone(draft),
      f = next.design.flight;
    if (
      (choice.order !== f.order && !f.canOrder) ||
      (choice.width !== f.width && !f.canWiden) ||
      !Number.isInteger(choice.width) ||
      choice.width < f.width ||
      choice.width > f.slot ||
      !/^(?:XYZ|XZY|YXZ|YZX|ZXY|ZYX)$/.test(choice.order)
    )
      fail('备选驱动违反实验权限或时间限制');
    Object.assign(f, { order: choice.order, width: choice.width });
    const spec = flightStages(f, f.order, f.width);
    Object.assign(next.design, spec);
    next.design.conditions = [f.initial, spec.tool, f.limitName + f.limit + ' ' + f.unit];
    next.stages = next.stages.map((s, i) => ({ ...s, ...spec.steps[i] }));
    return next;
  }
  function flight(s, policy, { one, interval }) {
    const micro = /电子|质子/.test(s),
      obj = s.includes('电子') ? '电子' : micro ? '质子' : '小球';
    if (
      (micro && /小球|质量|重力|推力器/.test(s)) ||
      (!micro && /磁场|电场|偏转器/.test(s)) ||
      /质子.*电子|电子.*质子|[2-9][个颗粒]|碰撞|相撞|初始位置|起点|反弹|平面|弹簧|空气|阻力|加热|温度|探针|末速度|末速率|保持速度|末动量|失效/.test(
        s,
      )
    )
      fail('三维终点规划只支持单个小球、电子或质子。额外设备或速度目标请分阶段输入');
    if (
      !policy.hardware ||
      !/(?:允许|可以|使用|安装|加装|装置自选)/.test(s) ||
      /(?:不许|不可|禁止|不允许|不可以|不能|不得|不要)(?:自动)?(?:使用|安装|加装|增加|选择)/.test(s)
    )
      fail('请明确允许安装分轴驱动装置');
    const vector = '\\(' + value + ',' + value + ',' + value + '\\)';
    const position = one(
      s,
      '(?:到达|抵达|终点|末位置|到达位置|目标位置)(?:为|是|=)?' + vector + '(Å|nm|pm|cm|mm|m)(?!/)',
      '请给出三维终点与长度单位',
    );
    const velocity = one(
      s,
      '(?:初始速度|初速度|初速)(?:为|是|=)?' + vector + '(Å/fs|nm/fs|cm/s|m/s)',
    );
    if (!velocity && /初速|初始速度/.test(s)) fail('请用三个分量和单位给出完整初速');
    const tUnit = micro ? 'fs' : 's',
      pUnit = micro ? 'Å' : 'm',
      vUnit = pUnit + '/' + tUnit;
    const radius = one(
      s,
      '(?:三轴位置容差|三轴容差|位置容差|终点容差|到达容差)(?:为|=)?' +
        value +
        '(Å|nm|pm|cm|mm|m)(?!/)',
    );
    if (!radius && /容差|精度|偏差|误差/.test(s)) fail('三维终点请注明位置容差与长度单位');
    const tolerance = radius ? decimal(I.convert(+radius[1], radius[2], pUnit)) : null;
    if (radius && !(tolerance >= 1e-6 && tolerance <= 1))
      fail('每轴位置容差应在 0.000001 与 1 ' + pUnit + ' 之间');
    const v = velocity
      ? velocity.slice(1, 4).map((t) => decimal(I.convert(+t, velocity[4], vUnit)))
      : [0, 0, 0];
    const y = position.slice(1, 4).map((t) => decimal(I.convert(+t, position[4], pUnit)));
    const tick = micro ? D.DT : D.macro.dt;
    const total =
      interval(s, '(?:总时长|总用时|经过|需要在|要求在|到第|在|第)(?:为|=)?', tick) ||
      interval(
        s,
        '(?<![\\d.])(?=\\d+(?:\\.\\d+)?(?:fs|ps|ms|s)(?:后|时|内))',
        tick,
        '请注明抵达终点的总时长',
      );
    const coast =
      interval(s, '(?:最后|末段|末尾|滑行时间|漂移时间|自由滑行|无场漂移)(?:的|为|=)?', tick) ??
      Math.max(1, Math.floor(total / 4));
    const drive = total - coast,
      slot = Math.floor(drive / 3);
    const slots = [slot, slot, slot].map((t, i) => t + Number(i < drive - 3 * slot));
    check([...slots, coast]);
    const width =
      interval(s, '(?:脉冲时长|通电时长|每次驱动|单次脉宽|脉冲宽度|驱动时长)(?:为|=)?', tick) ??
      slot;
    if (width > slot) fail('三段脉冲无法装入驱动时间，请缩短每段脉冲或更改总时长');
    const profile = one(s, '(矩形|三角|渐强|渐弱)(?:脉冲|波)?')?.[1] || '矩形';
    const cap = one(
      s,
      '(?:推力上限|最大推力|推力不超过|最大场强|场强上限|电场上限|场强不超过)(?:为|=)?' +
        value +
        '(V/Å|N)',
      '请明确给出推力上限或场强上限',
    );
    const limit = +cap[1],
      unit = micro ? 'V/Å' : 'N';
    if (cap[2].toLowerCase() !== unit.toLowerCase() || limit <= 0 || limit > (micro ? 1 : 10000))
      fail('三维驱动上限或单位无效');
    const axes = one(s, '(?:先按|依次按|优先|顺序(?:为|是|=)?|按)([XYZ]{3})(?:顺序)?');
    const order = axes?.[1].toUpperCase() || 'XYZ';
    if (new Set(order).size !== 3) fail('三轴驱动顺序需各包含一次 X、Y、Z');
    if (!axes && /[XYZ]{3}|先沿|先用[XYZ]|先[XYZ]后/i.test(s))
      fail('请用“先按 XYZ 顺序”明确各轴顺序');
    const canOrder =
      /(?:允许|可以)(?:自动)?(?:调整|改动|调换|改变|重排|优化)(?:三轴)?(?:驱动|脉冲|推力器)?顺序/.test(
        s,
      ) &&
      !/(?:禁止|不许|不可|不允许|不得|不能|不要)(?:自动)?(?:调换|重排|调整|改变|改动|优化)|锁定顺序|顺序固定/.test(
        s,
      );
    const canWiden =
      /(?:允许|可以)(?:自动)?(?:延长脉冲|增加脉宽|调整脉宽|延长通电)/.test(s) &&
      !/(?:禁止|不许|不可|不允许|不得|不能|不要)(?:自动)?(?:延长|增加|调整脉宽)|脉宽固定|锁定脉宽/.test(
        s,
      );
    let initial;
    if (micro) {
      const field = one(s, '磁场([XYZ])(?:为|=)?' + value + '(T)');
      const mag = one(s, '磁场(?:为|=)?' + vector + '(T)');
      if ((field && mag) || (!field && !mag && /磁场/.test(s)))
        fail('请给出磁场方向或三维分量以及 T 单位');
      const B = mag
        ? mag.slice(1, 4).map(Number)
        : [...'XYZ'].map((k) => (field?.[1].toUpperCase() === k ? +field[2] : 0));
      if (B.some((z) => Math.abs(z) > 120000)) fail('磁场分量超出范围');
      initial =
        '放1个' +
        obj +
        '，初速度(' +
        v.join(',') +
        ') ' +
        vUnit +
        B.map((b, i) => (b ? '，磁场' + 'XYZ'[i] + ' ' + b + ' T' : '')).join('');
    } else {
      const mass = one(s, '质量(?:为|=)?' + value + '(kg|g)');
      const g = one(s, '重力(?:加速度)?(?:为|=)?' + value + '(m/s2|m/s²)?');
      if ((!g && /重力/.test(s)) || (!mass && /质量/.test(s))) fail('请给出重力加速度和质量单位');
      const kg = mass ? I.convert(+mass[1], mass[2], 'kg') : 1;
      if (!(kg > 0) || (g && +g[1] !== 0 && !g[2])) fail('质量须为正，重力需给出 m/s² 单位');
      initial =
        (g && +g[1] !== 0 ? '重力 ' + Number(g[1]) + ' m/s²' : '零重力') +
        '，小球质量' +
        kg +
        ' kg，初速度(' +
        v.join(',') +
        ') ' +
        vUnit;
    }
    const goal = y
      .map(
        (t, i) => '末位置' + 'XYZ'[i] + ' ' + t + ' ' + pUnit + (radius ? ' 容差' + tolerance : ''),
      )
      .join('、');
    const f = {
      initial,
      goal,
      tick,
      slots,
      slot,
      width,
      coast,
      timeUnit: tUnit,
      micro,
      device: profile + (micro ? '电偏转器' : '推力器'),
      limitName: micro ? '场强上限' : '推力上限',
      limit,
      unit,
      order,
      canOrder,
      canWiden,
    };
    const plan = flightStages(f, order, width);
    return {
      domain: micro ? 'particle' : 'mechanics',
      flight: f,
      goal,
      ...plan,
      conditions: [initial, plan.tool, f.limitName + limit + ' ' + unit],
    };
  }
  function design(raw, policy) {
    if (!request(raw)) return null;
    const s = I.normal(raw).replace(/₂/g, '2').replace(/3D/gi, '三维');
    if (/(?:然后|接着|第[一二三四五六1-6]阶段)/.test(raw)) return null;
    const read = quantities();
    let result;
    if (/核间距|末间距|原子间距|夹具|断键|成键后/.test(s)) result = molecule(s, policy, read);
    else if (
      /小球|电子|质子/.test(s) &&
      /(?:到达|抵达|终点|末位置|到达位置|目标位置)(?:为|是|=)?\(/.test(s)
    )
      result = flight(s, policy, read);
    else if (/小球|电子|质子/.test(s) && /到达|偏转|末位置|滑行|漂移/.test(s))
      result = travel(s, policy, read);
    else return null;
    read.checkAll(s);
    return result;
  }
  return { request, design, reorder };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveExperimentDesign;
