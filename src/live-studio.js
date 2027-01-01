'use strict';
function createLiveStudio({ safe, icon, tab, downloadable, goRecord }) {
  const E = LiveSceneEdit;
  const D = LiveDynamics,
    N = LiveNotebook,
    L = ResearchLog,
    P = WorldPhysics;
  const $ = (id) => document.getElementById('ws-' + id),
    root = document.getElementById('bench');
  const fmt = (v, d = 3) => (Number.isFinite(v) ? String(+v.toFixed(d)) : '—');
  const symbols = {
    box: 'M12 2 22 7V17L12 22 2 17V7ZM2 7l10 5 10-5M12 12v10',
    wheel:
      'M11 3h3a8 9 0 0 1 0 18h-3a8 9 0 0 1 0-18m0 0a8 9 0 0 1 0 18M11 7a4 5 0 1 1 0 10 4 5 0 1 1 0-10M11 3v4m0 10v4',
    vehicle: 'M3 10h18v6h-2m-4 0H9m-4 0H3zm3 0a2 2 0 1 0 .01 0m10 0a2 2 0 1 0 .01 0M7 10l2-4h6l2 4',
    hinge: 'M3 8h7v8H3zm11 0h7v8h-7zM10 12h4M7 5q4-4 10 0m-3 0h3V2',
    meter: 'M2 4h20v16H2zM5 12h3l2-4 3 8 2-4h4',
    piston: 'M2 4h13v16H2zm8 1v14m0-7h12m0-4v8',
    move: 'M3 12h18M12 3v18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3',
    rotate: 'M20 11a8 8 0 1 0-2 6M20 4v7h-7',
    orbit: 'M12 3a9 9 0 1 0 .01 0M3 12h18M12 3c-5 4-5 14 0 18M12 3c5 4 5 14 0 18',
    cursor: 'M12 2v6m0 8v6M2 12h6m8 0h6M12 5a7 7 0 1 0 .01 0',
    left: 'M4 5v14M20 5 8 12l12 7z',
    step: 'M20 5v14M4 5l12 7-12 7z',
    pause: 'M8 5v14M16 5v14',
    home: 'M8 3H3v5M16 3h5v5M16 21h5v-5M8 21H3v-5M12 8a4 4 0 1 0 .01 0',
    rect: 'M9 3H3V9M3 15V21H9M15 21H21V15M21 9V3H15M8 8H16V16H8Z',
    redo: 'M15 5L21 11L15 17M21 11H9a6 6 0 0 0-6 6v1',
    undo: 'M9 5 3 11l6 6M3 11h11a6 6 0 0 1 6 6v1',
    trash: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7M14 10v7',
    settings:
      'M3 6h5m4 0h9M3 12h10m4 0h4M3 18h3m4 0h11M10 4a2 2 0 1 0 .01 0M15 10a2 2 0 1 0 .01 0M8 16a2 2 0 1 0 .01 0',
    plane: 'M2 13 10 5l12 5-8 9-12-6M6 9l12 6M8 16l8-8',
    board: 'M2 12 9 5l13 5-7 7L2 12v4l13 5 7-7v-4M15 17v4M7 8l12 5',
    cart: 'M2 14h20M4 14l8-9 8 9M7 11h10M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M21 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    rod: 'M8 16 16 8M8 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M22 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    gate: 'M3 3h18v18H3zM12 8a4 4 0 1 0 .01 0',
    probe: 'M12 9a3 3 0 1 0 .1 0M7 5a9 9 0 0 0 0 14M17 5a9 9 0 0 1 0 14',
    timer: 'M7 4H4v16h3M17 4h3v16h-3M4 12h4m3 0h2m3 0h4M9 3h6',
    screen: 'M4 4h16v12H4zM12 16v5M7 21h10',
    cell: 'M6 4v16m-3-12h3m-3 8h3M6 6h14v12H6M13 6v12m0-6h10',
    beam: 'M4 18 14 8l3 3L7 21zM18 7l4-4m-7 1V1m5 9h3',
    grid: 'M4 4h16v16H4zM9 4v16m6-16v16M4 9h16M4 15h16',
    more: 'M5 12h.1M12 12h.1M19 12h.1',
  };
  const ic = (k) =>
    Object.hasOwn(symbols, k)
      ? `<i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="${['pause', 'more'].includes(k) ? 3 : 1.6}"><path d="${symbols[k]}"/></svg></i>`
      : icon(k);
  const btn = (id, sym, title, name = '') =>
    `<button type="button" id="ws-${id}" title="${title}" aria-label="${title}">${ic(sym)}${name}</button>`;
  const tag = (k) => `<i class="ws-glyph g-${k}">${symbols[k] ? ic(k) : D.symbols[k]}</i>`;
  const tools = {
    compare: '双氢对照',
    inquiry: 'AI 探究',
    materials: '物质与数据',
    edit: '双氢推理工作流',
    report: '双氢实验档案',
    learn: '训练与预测',
    evidence: '校验数据',
    system: '架构与接口',
    world: '旧版档案回放',
  };
  root.classList.add('wc-split');
  root.innerHTML = `<div class="ws-top"><strong>${document.querySelector('.brand svg').outerHTML}World Lab</strong>
 <div id="ws-pages"></div><select id="ws-scene-picker" aria-label="切换场景页"></select>${btn('new', 'plus', '新建空白页', '新建页')}${btn('fork', 'copy', '复制当前页与时间轴', '复制页')}
 <span class="ws-spacer"></span><span id="ws-status"></span>
 <button id="ws-dock" aria-pressed="true" title="切换控制面板与完整视口">展开视口</button>
 ${btn('import', 'upload', '导入场景 JSON', '导入')}${btn('save', 'download', '导出场景、操作和逐帧数据', '导出')}
 <button id="ws-build" aria-haspopup="dialog" title="从问题、预设或空白环境搭建并试算">搭建实验</button>
 <button id="ws-intelligence" aria-pressed="false" title="从当前对象学习未知性质，进行独立验证">AI 学习</button>
 <button id="ws-recommend" aria-expanded="false" aria-controls="ws-trials">实验推荐</button>
 <div id="ws-trials" hidden></div>
 <button id="ws-menu-btn" aria-label="研究工具" title="研究工具">${ic('stack')}研究工具 <small>⌄</small></button>
 <div id="ws-menu" hidden><button id="ws-restore-page" hidden>${ic('undo')}恢复上次删除的页</button><button id="ws-electron-ch2">＋ CH₂ 单重态响应 · 新页</button><button id="ws-electron-n2">＋ N₂ 核间距与极化 · 新页</button><button id="ws-cascade">连续推演 · 当前页</button><button id="ws-timing">＋ 双门测速 · 新页</button><button id="ws-macro">＋ 抛体与碰撞 · 新页</button><button id="ws-mass">＋ 轻重球对照 · 新页</button><button id="ws-spatial">＋ 三维双氢 · 新页</button><button id="ws-exchange">＋ 竞争重配 · 新页</button>${Object.entries(
   tools,
 )
   .map(([k, v]) => `<button data-research="${k}">${v}</button>`)
   .join('')}</div>
 <input id="ws-file" type="file" accept=".json" hidden></div>
 <div class="ws-layout">
 <aside class="ws-left">
 <div class="ws-tabs"><button data-left="objects" aria-pressed="true">添加对象</button><button data-left="library">样本库</button></div>
 <div id="ws-palette">${[
   'p',
   'e',
   'neutron',
   'ion',
   'h',
   'o',
   'c',
   'n',
   'ball',
   'box',
   'wheel',
   'plane',
   'board',
   'vehicle',
   'rod',
   'hinge',
   'cart',
   'timer',
   'probe',
   'meter',
   'cell',
   'piston',
   'beam',
   'screen',
   'gate',
   'm',
 ]
   .map((k) => {
     const name =
       {
         cart: '球架车',
         rod: '杆与簧',
         box: '方块',
         wheel: '圆柱轮',
         vehicle: '四轮车',
         meter: '仪表',
         hinge: '转轴',
         piston: '气缸',
         cell: '气室',
         plane: '平面',
         ion: '离子',
       }[k] || D.labels[k];
     const title = {
       ball: '宏观力学 · 质量、重力、初速度',
       timer: '放入圆形光电门，记录质心通过时刻',
       vehicle: '四轮驱动底盘 · 选中板或平面可贴面放置',
       hinge: '在联动中连接转轴与电机',
       piston: '在联动中连接气室与负载',
       meter: '测量所选物体或气室 · 可设置越阈动作',
       cart: '选中有限板再点击可直接放车。拖入可自由摆放。',
       board: '有边缘和厚度的宏观板，可调整坡角',
       rod: '连接两个物体或拆除杆、弹簧',
     }[k];
     return `<button draggable="${!['rod', 'hinge', 'piston'].includes(k)}" data-add="${k}" title="${title || '点击放入或拖到视口 · ' + name}">${tag(k)}<span>${name}</span></button>`;
   })
   .join('')}</div>
 <div id="ws-samples" hidden></div>
 <div class="ws-section">场景对象 <small id="ws-count"></small>${btn('undo', 'undo', '撤销上一次编辑 Ctrl + Z')}${btn('redo', 'redo', '重做上一次编辑 Ctrl + Shift + Z')}</div>
 <div id="ws-tree"></div>
 <div id="ws-page-actions">${btn('rename', 'pencil', '重命名当前页', '改名')}${btn('close', 'trash', '删除当前页', '删除页')}</div>
 </aside>
 <section class="ws-middle">
 <div class="ws-tools">
 ${Object.entries({
   move: '移动 G',
   rect: '框选对象 B',
   rotate: '旋转 R',
   orbit: '环绕视角',
   cursor: '设置放置点',
 })
   .map(([k, v]) => `<button data-pointer="${k}" title="${v}" aria-label="${v}">${ic(k)}</button>`)
   .join('')}
 <u></u>${btn('fit', 'home', '视角复位 F')}
 <select id="ws-view" aria-label="切换视角"><option value="reset">自由视角</option><option value="top">顶视</option><option value="front">正视</option><option value="side">侧视</option></select>
 ${btn('grid', 'grid', '切换参考网格')}${btn('labels', 'stack', '切换名称', '名称')}${btn('trails', 'graph', '切换运动轨迹', '轨迹')}
 <span class="ws-spacer"></span>${btn('predict', 'predict', '预测未来 40 fs · H–H 使用本机训练模型', '推演未来')}
 </div>
 <div id="ws-space"><div id="ws-nav"><button type="button" id="ws-nav-toggle" aria-expanded="false">镜头 · WASD</button><div id="ws-nav-keys" hidden><p>W/S 前后　A/D 左右　Q/E 降升</p><p>方向键全周环绕　Shift 加速　F 聚焦</p><p>B 框选　Ctrl 点击多选　G 移动　X/Y/Z 锁轴　方向键微调</p><p>回车确认　Esc 取消　Shift + ←/→ 逐帧</p><div id="ws-steps"></div></div></div><div id="ws-motion" hidden></div><canvas id="ws-canvas" tabindex="0" aria-label="三维编辑视口。左键拖动对象或环绕，右键平移，滚轮缩放"></canvas>
 <div id="ws-scale" role="group" aria-label="观察层级"><button data-scale="micro" title="跟踪质子和电子 · L" aria-pressed="true"><span class="ws-pair"><b>p⁺</b> <b>e⁻</b></span>微观</button><button data-scale="atom" title="把束缚对显示为氢原子 · L" aria-pressed="false"><b>H</b>原子</button></div>
 <div id="ws-motion-info" hidden><button id="ws-follow" type="button" aria-pressed="false" title="让镜头跟随选中的物体，手动平移可退出">跟随物体</button><button id="ws-forces" type="button" aria-pressed="false" title="切换重力、外力、阻力与整步平均接触力箭头">受力</button><span id="ws-height"></span></div>
 <div class="ws-read"><span id="ws-runstate"></span><strong id="ws-time"></strong><small id="ws-pop"></small></div>
 <div id="ws-pause-summary" hidden><button id="ws-see-summary">实验总结 ›</button><span id="ws-pause-text"></span></div><div id="ws-hint"></div><div id="ws-ahead" hidden></div>
 <div id="ws-empty" hidden>从左侧拖入对象，搭建你的实验</div><div id="ws-flash" hidden></div></div>
 <div id="ws-transport">${btn('play', 'pause', '继续计算或暂停 空格', '继续计算')}
 <select id="ws-speed" aria-label="实时推演倍率"><option value="0.25">¼×</option><option value="0.5">½×</option><option value="1" selected>1×</option><option value="2">2×</option><option value="4">4×</option><option value="8">8×</option></select>
 <span id="ws-live-status"></span>
 <div id="ws-history-range" hidden>${btn('rewind', 'left', '查看初态')}${btn('step', 'step', '计算下一步 0.1 fs')}<div class="ws-timeline"><div id="ws-ticks"></div><input type="range" min="0" max="400" step="1" value="0" id="ws-scrub" aria-label="回看已推演的帧"></div><span id="ws-end"></span></div><button id="ws-history" aria-pressed="false">时间轴</button><button id="ws-summary-open">实验总结</button></div>
 <div class="ws-monitor"><div class="ws-chart"><div class="ws-section"><strong id="ws-trace-title">实时测量</strong><b id="ws-meter"></b></div><canvas id="ws-scope"></canvas></div>
 <div class="ws-events"><div class="ws-section">事件记录 <small id="ws-log-clock">点击回看</small>${btn('report', 'summary', '导出当前实验分析报告', '报告')}</div><div id="ws-log"></div></div></div>
 </section>
 <aside class="ws-right">
 <div class="ws-tabs"><button data-prop="controls" aria-pressed="true">控制面板</button><button data-prop="chemistry">分子</button><button data-prop="edit">编辑</button><button data-prop="object">属性</button><button data-prop="balance">力学</button><button data-prop="measure">测量</button><button data-prop="rules">世界规则</button><button data-prop="link">联动</button><button data-prop="summary">总结</button></div>
 <section id="ws-console" aria-label="实时控制面板" hidden></section>
 <div id="ws-detail"></div></aside>
 </div><dialog id="ws-dialog" aria-labelledby="ws-dialog-title" aria-describedby="ws-dialog-info">
 <form method="dialog"><strong id="ws-dialog-title"></strong><p id="ws-dialog-info" hidden></p>
 <input maxlength="28" aria-label="页名称" required/>
 <div><button type="button" id="ws-dialog-cancel">取消</button><button type="submit" value="ok">确认</button></div></form></dialog>
 <dialog id="ws-recovery" aria-labelledby="ws-recovery-title" aria-describedby="ws-recovery-status">
 <strong id="ws-recovery-title">复算已保存的电子态</strong>
 <p id="ws-recovery-name"></p><p id="ws-recovery-status" role="status"></p>
 <button id="ws-cancel-recovery" type="button">取消复算</button></dialog>`;
  const key = 'world-lab.live.v1';
  const structureKey = 'world-lab.structures.v1';
  let structures = [],
    removedStructure,
    shelfReady = true;
  try {
    const list = JSON.parse(localStorage.getItem(structureKey) || '[]');
    if (
      !Array.isArray(list) ||
      !list.every(
        (s) =>
          s &&
          typeof s.name === 'string' &&
          Array.isArray(s.balls) &&
          Array.isArray(s.rods) &&
          Array.isArray(s.springs),
      )
    )
      throw Error();
    structures = list;
  } catch {
    shelfReady = false;
  }
  let pages = [],
    index = 0,
    playing = false,
    forecast = null,
    frameAt = 0,
    elapsed = 0,
    panel = 'controls',
    left = 'objects',
    serial = 1;
  const histories = new WeakMap();
  let changes = new E.History(),
    dragStart = null,
    movingSet = null,
    panelUpdate = null,
    removedPage = null,
    traces = '',
    previous = '',
    moved = null,
    loading = true,
    tape,
    hidden = true,
    flashTimer,
    failed = false;
  const opt = {
    level: 'micro',
    tool: 'move',
    grid: true,
    labels: true,
    trails: true,
    forces: false,
    cursor: null,
    playing: false,
  };
  const pg = () => pages[index],
    now = () => tape.now,
    cur = () => D.byId(now(), pg().selected);
  const record = (o) => L.get(N.lookup(pg(), o));
  const flash = (t) => {
    $('flash').textContent = t;
    $('flash').hidden = false;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => ($('flash').hidden = true), 3100);
  };
  const set = (el, s) => {
    if (el.textContent !== s) el.textContent = s;
  };
  function persist() {
    if (loading || moved || !tape) return;
    if (loaded.protected) {
      failed = true;
      $('status').textContent = '旧存档受保护 · 请导出';
      return;
    }
    if (!hidden) pg().running = playing;
    try {
      localStorage.setItem(key, JSON.stringify({ pages, index, serial }));
      failed = false;
    } catch {
      failed = true;
    }
    $('status').textContent = failed
      ? '存储不足 · 请导出'
      : L.status().includes('当前会话')
        ? '档案仅本次有效'
        : '本机保存';
  }
  const loaded = N.loadWorkspace(
    {
      getItem: (k) => localStorage.getItem(k),
      setItem: (k, v) => localStorage.setItem(k, v),
    },
    key,
    { deferElectronic: true },
  );
  ({ pages, index, serial } = loaded);
  let fresh = !pages.length;
  const isChemScene = (k) => Object.hasOwn(LiveChemistryLab.starts, k);
  const starters = {
    ...Object.fromEntries(
      Object.entries(LiveChemistryLab.starts).map(([k, label]) => [
        k,
        [label, (pauseAt = 0) => LiveChemistryLab.scene(k, pauseAt)],
      ]),
    ),
    cascade: ['斜坡与连锁装置', LiveChain.scene],
    fall: ['钢球落体与外部测量', LiveFreeFall.scene],
    transducer: ['从成键到活塞', LiveControls.pistonScene],
    incline: ['斜面碰撞与 AI 辨识', LiveImpact.scene],
    drive: ['四轮驱动与打滑', LiveControls.driveScene],
    piston: ['氢气推动活塞', LiveControls.pistonScene],
    spin: ['偏心撞击与自转', LiveControls.spinScene],
    forecast: ['落体预测与反弹', LiveControls.forecastScene],
    cart: ['小车下坡', LiveControls.cartScene],
    duel: ['迎面对撞', () => LiveControls.interactionScene('duel')],
    glance: ['偏心碰撞', () => LiveControls.interactionScene('glance')],
    chain: ['连续传撞', () => LiveControls.interactionScene('chain')],
    spring: ['弹簧双球', () => LiveControls.interactionScene('spring')],
    timing: ['双门测速', LiveControls.timingScene],
    macro: ['抛体与碰撞', LiveControls.macroScene],
    mass: ['轻重球对照', LiveControls.massScene],
  };
  const tips = {
    amino:
      '选「同位素」中的结构迁移。排除目标分子，推演 NH₂ 的弯曲、热容与定压吸热。自由基按固定组成近似。',
    formyl:
      '甲酰自由基含两种键。比较它从其他分子借用受力参数前后的每条谱线，化学式按元素顺序记作 CHO。',
    monoxide: '当前模型用通用的 C–O 通道近似 CO。观察价态简化时的谱线偏差和热容误差。',
    methylene: '从两个 C–H 键推演亚甲基。请检查碳的默认角度与真实分子几何的差异。',
    methyl: '把氢原子增至三个，检验同一模型对甲基自由基的平面外振动和热容推演。',
    methylidyne: '选择 CH 的振动，观察从其他含氢分子学到的修正。模型没有区分自由基的电子态。',
    formaldehyde: '重新计算振动，再让模型只用六种其他气体学习。对照该分子在 500 到 1000 K 的热容。',
    dihydrogen: '先让两对质子与电子俘获成 H，再观察两个 H 的连续配位和三维分子轨道。',
    exchange: '让 N 撞向 O–H。调整初速度或偏移，查看两个竞争伙伴的有效键级和电子占据。',
    water: '从两对质子和电子开始。跟踪 O–H 成键，改变拉伸能量，对照 AI 预测与断开时刻。',
    fall: '用两颗钢球对照公开实验的二十个高度与计时读数。试试修改重力或空气密度。',
    cascade: '预测七个运动体的轨迹。球推方块、弹簧带动车架，移开光电门再对照。',
    transducer: '预测何时形成氢分子、气室何时取样，核对压强和活塞行程的变化。',
    incline: '用自己的球和斜面探测摩擦与回弹，先预测再逐步核对。换成放行检查模型何时失效。',
    drive: '调电机转速或制动。另页将地面摩擦设为 0，比较车架速度与轮速。',
    piston: '由质子与电子形成 H₂，取样后推动负载。另页只改气量，观察行程。',
    forecast: '先测 10 次竖直速度，冻结后 12 次预测。把平面改为放行，比较误差。',
    spin: '球撞向方块，观察平动能转为自转。复验把球移到正中，核对角动量。',
    cart: '四个滚动球共同承载重物，观察冲出板端与落地。复验可加推力。',
    duel: '两球迎面运动，观察接触前后的速度和冲量。',
    glance: '将第二颗球侧移，观察动量怎样转向。',
    chain: '一颗球撞向三颗静止球，追踪动量传到哪一颗。',
    spring: '拖动一端，观察另一端的加速度和弹性势能。',
    timing: '同一颗球反复过门，测量方向、时间差和平均速度。',
    mass: '在相同的力和重力下，比较两球的水平速度。',
  };
  const params = new URLSearchParams(location.search);
  const openStudy = params.get('study');
  // Links preselect a supported multiplicity. They never start an
  // electronic calculation or rewrite the input of an existing study.
  const spinEntry =
    openStudy === 'electronic'
      ? params.get('spin')
      : !openStudy && fresh
        ? document.body.dataset.openSpin
        : null;
  const openSpin = ['1', '2', '3', '4'].includes(spinEntry) ? spinEntry : '0';
  const starter =
    new URLSearchParams(location.search).get('scene') ||
    (fresh ? document.body.dataset.openScene : null);
  const openResponse =
    (openStudy === 'live' || (!openStudy && fresh && document.body.dataset.openStudy === 'live')) &&
    ['methylene', 'nitrogen'].includes(starter);
  const waveEntry =
    openResponse && ['cosine', 'pulse'].includes(params.get('wave')) ? params.get('wave') : null;
  const requestedCurve = params.get('curve');
  const requestedPoint = openResponse
    ? LiveResponseLab.point(starter === 'nitrogen' ? 'n2' : 'ch2', params.get('point'))
    : null;
  const entryCurve =
    LiveReference.valid(starter === 'nitrogen' ? 'n2' : 'ch2', requestedCurve) ||
    requestedCurve === 'legacy'
      ? requestedCurve
      : 'current';
  function responsePage(key, waveform = null, curve = 'current') {
    const p = LiveResponseLab.page(key, nextName(), curve);
    if (waveform) LiveFieldMotion.program(p.edits[0].state, waveform, 12);
    p.running = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return p;
  }
  if (Object.hasOwn(starters, starter)) {
    const requested = Number(
      new URLSearchParams(location.search).get('pauseAt') ??
        (fresh ? document.body.dataset.openPause : 0),
    );
    const pauseAt = isChemScene(starter) && LiveChemistryLab.validPause(requested) ? requested : 0;
    const at =
      requestedPoint || new URLSearchParams(location.search).get('fresh') === '1'
        ? -1
        : pages.findIndex(
            (p) =>
              p.macroStarter === starter &&
              (!!p.edits[0].state.chem?.drive?.response && !p.isotopeStudy) === openResponse &&
              (!openResponse || (p.edits[0].state.chem.drive.wave?.kind ?? null) === waveEntry) &&
              (!openResponse ||
                entryCurve === 'current' ||
                (p.edits[0].state.chem.drive.curve ?? 'legacy') === entryCurve) &&
              (!isChemScene(starter) ||
                LiveChemistryLab.timedPause(p.edits[0].state) === pauseAt) &&
              (isChemScene(starter)
                ? p.edits.at(-1).state.bodies.some(D.chemistry.isAtom)
                : p.edits.at(-1).state.bodies.some(D.macro.isBody)),
          );
    if (at >= 0) index = at;
    else if (openResponse) {
      const page = responsePage(starter, waveEntry, entryCurve);
      if (requestedPoint) LiveResponseLab.openPoint(page, requestedPoint.key);
      index = pages.push(page) - 1;
    } else {
      const name = (pages.length ? nextName() : '场景 01') + ' · ' + starters[starter][0];
      const p = N.page(
        name,
        isChemScene(starter) ? starters[starter][1](pauseAt) : starters[starter][1](),
      );
      p.macroStarter = starter;
      if (isChemScene(starter)) {
        p.level = 'atom';
        p.rate = 1;
        p.running = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      }
      if (starter === 'exchange') p.selected = 2;
      if (starter === 'fall') {
        p.running = false;
        p.rate = 0.25;
        p.selected = 1;
      }
      if (starter === 'transducer') {
        p.running = false;
        p.rate = 2;
        p.selected = 6;
      }
      if (starter === 'cascade') {
        p.running = false;
        p.rate = 0.5;
        p.selected = 5;
      }
      if (['drive', 'forecast', 'spin', 'piston', 'incline'].includes(starter))
        p.running = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (starter === 'piston') p.selected = p.edits[0].state.bodies.find((o) => o.k === 'cell').id;
      index = pages.push(p) - 1;
    }
    fresh = false;
    if (location.protocol !== 'file:') {
      const url = new URL(location.href);
      url.searchParams.delete('scene');
      url.searchParams.delete('study');
      url.searchParams.delete('spin');
      url.searchParams.delete('wave');
      url.searchParams.delete('curve');
      url.searchParams.delete('point');
      url.searchParams.delete('fresh');
      history.replaceState(history.state, '', url);
    }
  }
  if (!pages.length) pages = [N.page('场景 01', LiveControls.defaultScene())];
  function pause() {
    playing = false;
    elapsed = 0;
    opt.playing = false;
    stateButton();
  }
  function stateButton() {
    $('play').innerHTML = playing ? ic('pause') + '暂停' : ic('simulate') + '继续计算';
    $('play').dataset.live = playing;
    $('play').setAttribute('aria-pressed', String(playing));
  }
  function updateHistory() {
    $('undo').disabled = !changes.back.length || !!moved;
    $('redo').disabled = !changes.forward.length || !!moved;
  }
  function pushUndo() {
    changes.accept(structuredClone(pg()));
    updateHistory();
  }
  function restoreEdit(snapshot) {
    if (!snapshot) return;
    const previousPanel = panel;
    histories.set(snapshot, changes);
    pages[index] = snapshot;
    open(index, true);
    if (['balance', 'edit', 'materials', 'measure', 'controls'].includes(previousPanel)) {
      panel = previousPanel;
      refresh();
    }
  }
  function changeLayout(apply) {
    if (moved) return;
    const p = pg(),
      staged = { ...p, layout: structuredClone(p.layout || E.blank()) };
    try {
      E.prune(staged, now());
      apply(staged);
      if (!E.validLayout(staged.layout)) throw Error('布局参数无效');
      pushUndo();
      p.layout = staged.layout;
      previous = '';
      refresh();
      persist();
    } catch (err) {
      flash(err.message);
    }
  }
  function changed(action, apply, skip = false, metadata = false, keepPanel = false) {
    const saved = !skip && structuredClone(pg());
    try {
      tape.change(action, apply);
    } catch (e) {
      flash(e.message);
      return false;
    }
    if (saved) changes.accept(saved);
    if (pg().layout) E.prune(pg(), now());
    if (!metadata && !pg().impact?.run && !pg().chain) forecast = null;
    previous = '';
    refresh(keepPanel);
    persist();
    return true;
  }

  let motionTimer;
  const navButton = $('nav-toggle');
  navButton.onclick = () => {
    $('nav-keys').hidden = !$('nav-keys').hidden;
    navButton.setAttribute('aria-expanded', String(!$('nav-keys').hidden));
  };
  for (const [key, label] of [
    ['a', '左'],
    ['w', '前'],
    ['d', '右'],
    ['q', '降'],
    ['s', '后'],
    ['e', '升'],
  ]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.title = '镜头' + label + ' ' + key.toUpperCase();
    b.onpointerdown = (e) => {
      b.setPointerCapture(e.pointerId);
      view.keydown({ key });
    };
    b.onpointerup = b.onpointercancel = b.onlostpointercapture = () => view.finishInput();
    b.onclick = (e) => {
      if (!e.detail) {
        view.keydown({ key });
        view.finishInput();
      }
    };
    $('steps').append(b);
  }
  const view = createSpaceCanvas($('canvas'), {
    select,
    pairWith(id, part) {
      const host = D.byId(now(), id);
      if (!host) return false;
      const peer = part
        ? A.members(host).find((p) => p.index === part.index && p.k === part.k)
        : A.composite(host)
          ? null
          : A.members(host)[0];
      return peer ? previewPeer(peer.uid) : false;
    },
    drop: (k, p) => {
      if (/^specimen:\d+$/.test(k)) chemView.place(+k.slice(9), p);
      else if (k.startsWith('sample:')) insertSample(k.slice(7), p);
      else if (/^structure:\d+$/.test(k)) insertStructure(+k.slice(10), p);
      else if (['cart', 'vehicle'].includes(k) || Object.hasOwn(D.labels, k)) insert(k, p);
    },
    cursor: (p) => {
      opt.cursor = p;
      opt.tool = 'move';
      toolMode();
      flash('放置点已设置，下一件对象将放在这里');
    },
    motion(message) {
      $('motion').hidden = false;
      $('motion').textContent = message;
      clearTimeout(motionTimer);
      if (!view.grabbing()) motionTimer = setTimeout(() => ($('motion').hidden = true), 1450);
    },
    cancel() {
      if (!moved) return;
      moved = movingSet = null;
      const saved = dragStart;
      dragStart = null;
      restoreEdit(saved);
    },
    freeCamera: () => {
      opt.follow = false;
      $('follow').setAttribute('aria-pressed', 'false');
      set($('follow'), '跟随物体');
      if (panel === 'chemistry') panelUpdate?.();
    },
    camera: (camera) => {
      pg().camera = structuredClone(camera);
      persist();
    },
    multi: toggleSelection,
    box(ids, add) {
      opt.tool = 'move';
      toolMode();
      selectSet(add ? [...new Set([...E.picked(now(), pg()), ...ids])] : ids);
    },
    begin: (id, part) => {
      if (moved) return null;
      const saved = structuredClone(pg());
      try {
        const list = E.picked(now(), pg());
        const group = !part && list.length > 1 && list.includes(id);
        const affected = E.closure(now(), group ? list : [id]);
        E.editable(pg(), affected);
        if (group) {
          const base = affected.map((i) => structuredClone(D.byId(now(), i)));
          const active = base.find((o) => o.id === id);
          tape.change('整组抓取', (w) => {
            for (const i of affected) D.take(w, i);
          });
          movingSet = { base, ids: affected };
          moved = active;
        } else {
          moved = tape.beginDrag(id, part);
        }
        dragStart = saved;
        track(!group && ['p', 'e'].includes(moved.k) ? D.scale.identity(moved) : null);
      } catch (e) {
        flash(e.message);
        return null;
      }
      previous = '';
      if (!pg().impact?.run && !pg().chain) forecast = null;
      if (part) flash('已取出' + D.labels[moved.k] + ' · 松手后重新计算相互作用');
      refresh();
      return moved;
    },
    drag: (id, values) => {
      if (!moved || id !== moved.id) return;
      try {
        if ('x' in values && pg().layout?.snap) {
          const step = pg().layout.snap;
          const next = E.snap(values, step);
          values = Object.fromEntries(
            ['x', 'y', 'z'].map((k) => [k, values[k] === moved[k] ? moved[k] : next[k]]),
          );
        }
        if (movingSet) {
          const { ids, base } = movingSet;
          const motion =
            'x' in values
              ? { translate: P.diff(values, moved) }
              : { rotate: P.V(0, values.ry - moved.ry, values.a - moved.a) };
          tape.change('整组变换', (w) => E.transform(w, ids, { base, active: id, ...motion }));
        } else tape.drag(id, values);
        readings();
        view.draw(tape, forecast, pg().selected, opt);
      } catch (e) {
        flash(e.message);
      }
    },
    commit: () => {
      if (!moved) return;
      if (movingSet) {
        const { base } = movingSet;
        tape.change('整组放置', (w) => {
          for (const start of base) D.drop(w, start.id, start);
        });
      } else tape.endDrag(moved);
      changes.accept(dragStart);
      dragStart = movingSet = moved = null;
      traces = '';
      refresh();
      persist();
    },
  });
  function clearPairs(w, id) {
    for (const k of Object.keys(w.pairs)) if (k.split('/').includes(String(id))) delete w.pairs[k];
  }
  // Stored electronic tabs are validated on first use. Never start a
  // timeline before its regenerated initial conditions have been checked.
  let recovering = null,
    pendingEnter = false;
  function readyIndex(list) {
    const i = list.findIndex((p) => !N.pending(p));
    if (i >= 0) return i;
    return list.push(N.page(nextName())) - 1;
  }
  function verifyStudy(page) {
    if (recovering) return Promise.resolve('另一页正在复算');
    const box = $('recovery'),
      status = $('recovery-status');
    $('recovery-name').textContent = page.name;
    status.textContent = '正在核对存档和初始条件…';
    const job = N.resumeTask(page);
    return new Promise((resolve) => {
      let stop, frame;
      const tell = (s) => {
        status.textContent = s;
      };
      const fail = (e) => finish('复算失败，原存档已保留 · ' + e.message);
      function finish(message = '') {
        if (recovering !== cancel) return;
        recovering = null;
        cancelAnimationFrame(frame);
        stop?.();
        job.return();
        box.oncancel = null;
        $('cancel-recovery').onclick = null;
        if (box.open) box.close();
        resolve(message);
      }
      function cancel(e) {
        e?.preventDefault();
        finish('已取消复算，原存档已保留');
      }
      function next() {
        if (recovering !== cancel) return;
        try {
          const until = performance.now() + 9;
          do {
            const part = job.next();
            if (part.done) return finish();
            const step = part.value;
            if (step.stage === 'electronic') {
              stop = step.run(
                tell,
                () => {
                  stop = null;
                  if (recovering === cancel) frame = requestAnimationFrame(next);
                },
                fail,
              );
              return;
            }
            tell(
              '重建训练与受力参数' +
                (step.formula ? ' · ' + step.formula : '') +
                (step.step ? ' · 第 ' + step.step + ' 步' : ''),
            );
          } while (performance.now() < until);
          frame = requestAnimationFrame(next);
        } catch (e) {
          fail(e);
        }
      }
      recovering = cancel;
      box.oncancel = cancel;
      $('cancel-recovery').onclick = cancel;
      box.showModal();
      frame = requestAnimationFrame(next);
    });
  }
  async function selectPage(i) {
    const target = pages[i];
    if (!target || recovering) return;
    if (N.pending(target)) {
      const wasPlaying = playing;
      pause();
      desk.holdAuto(true);
      const message = await verifyStudy(target);
      desk.holdAuto(false);
      if (message || !pages.includes(target) || hidden) {
        pageHeader();
        if (message) flash(message);
        if (wasPlaying && !playing && !hidden) control();
        return;
      }
    }
    open(pages.indexOf(target));
  }
  function pageHeader() {
    const picker = $('scene-picker');
    picker.replaceChildren(
      ...pages.map((p, i) => new Option(p.name, String(i), false, i === index)),
    );
    picker.onchange = () => {
      const i = picker.selectedIndex;
      if (i >= 0 && i !== index) selectPage(i);
    };
    $('pages').innerHTML = pages
      .map(
        (p, i) =>
          `<div class="ws-sheet">
            <button data-sheet="${i}" aria-pressed="${i === index}" title="双击改名">${ic('simulate')}<span>${safe(p.name)}</span></button>
            <button type="button" data-delete-sheet="${i}" aria-label="删除「${safe(p.name)}」" title="删除「${safe(p.name)}」">${ic('x')}</button>
          </div>`,
      )
      .join('');
    $('pages')
      .querySelectorAll('[data-sheet]')
      .forEach((b) => {
        b.onclick = () => {
          if (+b.dataset.sheet !== index) selectPage(+b.dataset.sheet);
        };
        b.ondblclick = () => rename();
      });
    $('pages')
      .querySelectorAll('[data-delete-sheet]')
      .forEach((b) => {
        b.onclick = () => pageDialog(pages[+b.dataset.deleteSheet]);
      });
    $('pages')
      .querySelector('[aria-pressed="true"]')
      ?.parentElement.scrollIntoView({ inline: 'nearest', block: 'nearest' });
    $('restore-page').hidden = !removedPage;
    $('restore-page').title = removedPage ? '恢复「' + removedPage.page.name + '」' : '';
  }
  function showLevel(level) {
    opt.level = level === 'atom' ? 'atom' : 'micro';
    for (const b of $('scale').querySelectorAll('button'))
      b.setAttribute('aria-pressed', String(b.dataset.scale === opt.level));
  }
  function changeLevel(level) {
    if (level === opt.level) return;
    pg().level = level;
    showLevel(level);
    $('flash').hidden = true;
    previous = '';
    if (panel === 'object') detail();
    display();
    view.draw(tape, forecast, pg().selected, opt);
    persist();
  }
  for (const b of $('scale').querySelectorAll('button'))
    b.onclick = () => changeLevel(b.dataset.scale);
  function fitStudy(r, prediction, source = tape, angles = pg().camera) {
    const samples = prediction.states.map((q) => q.bodies[0]);
    if (r.run.condition === 'pass' || r.fit.mode === 'pass')
      for (const state of prediction.states) samples.push(state.baseline.point);
    if (source) {
      const m = LiveImpact.measure(source, r, prediction);
      for (const row of m.rows) samples.push(row.actual);
    }
    return E.framePaths(samples, Math.min(50, r.run.radius + 0.12), angles);
  }
  function open(i, keepUndo = false) {
    $('flash').hidden = true;
    pause();
    index = i;
    forecast = null;
    previous = '';
    traces = '';
    moved = null;
    changes = histories.get(pg()) || new E.History();
    histories.set(pg(), changes);
    movingSet = dragStart = null;
    const resume = pg().running === true;
    $('speed').value = String(
      [0.25, 0.5, 1, 2, 4, 8].includes(pg().rate)
        ? pg().rate
        : pg().macroStarter === 'incline' || pg().impact?.run?.condition === 'trial'
          ? 0.25
          : 1,
    );
    tape = new N.Tape(pg());
    opt.forces = !!now().springs?.length;
    $('forces').setAttribute('aria-pressed', String(opt.forces));
    editor.reset();
    track(pg().particle);
    syncTracked();
    showLevel(pg().level);
    panel = 'controls';
    opt.cursor = null;
    opt.follow = false;
    const defaultCamera = view.init();
    if (!keepUndo) labEditor.show('forces');
    if (
      isChemScene(pg().macroStarter) ||
      (!pg().chain &&
        D.chemistry.active(now()) &&
        now().bodies.some((o) => ['c', 'n', 'o'].includes(o.k)))
    ) {
      panel = 'chemistry';
      Object.assign(defaultCamera, {
        yaw: 0.23,
        pitch: 0.32,
        zoom: pg().macroStarter === 'exchange' ? 1.6 : 1.98,
        center: P.V(0, 0, 1.65),
      });
    } else if (pg().chain || ['cascade', 'transducer', 'fall'].includes(pg().macroStarter)) {
      panel = 'balance';
      if (!keepUndo) labEditor.show('cascade');
      Object.assign(
        defaultCamera,
        pg().macroStarter === 'fall'
          ? { yaw: 0.04, pitch: 0.15, zoom: 3.1, center: P.V(0, 0, 0.63) }
          : pg().macroStarter === 'transducer'
            ? { yaw: 0.16, pitch: 0.52, zoom: 1.28, center: P.V(0.12, 0, 1.03) }
            : { yaw: -0.2, pitch: 0.32, zoom: 1.02, center: P.V(0, 0, 0.82) },
      );
    } else if (pg().impact || pg().macroStarter === 'incline') {
      const r = pg().impact;
      panel = 'balance';
      if (!keepUndo) labEditor.show('impact');
      forecast = LiveImpact.trajectory(r);
      if (r?.run) Object.assign(defaultCamera, fitStudy(r, forecast));
      else
        Object.assign(defaultCamera, {
          yaw: 0.28,
          pitch: 0.34,
          zoom: 1.12,
          center: P.V(0.12, 0.12, 1.14),
        });
    } else if (pg().rebound) {
      panel = 'measure';
      const r = pg().rebound;
      forecast = LiveRebound.trajectory(r);
      Object.assign(defaultCamera, {
        yaw: 0.28,
        pitch: 0.26,
        zoom: Math.max(0.15, Math.min(1.3, 2.8 / (r.z - r.floor))),
        center: P.V(r.x, r.y, (r.z + r.floor) / 2),
      });
    } else if (pg().probe) {
      panel = 'measure';
      Object.assign(defaultCamera, { yaw: 0.32, pitch: 0.36, zoom: 1.45, center: P.V(0, 0, 1.15) });
      opt.follow = ['flight', 'impact'].includes(pg().probe.record.def.kind);
    } else if (pg().macroStarter === 'forecast') {
      panel = 'measure';
      Object.assign(defaultCamera, { yaw: 0.28, pitch: 0.26, zoom: 1.28, center: P.V(0, 0, 1) });
      opt.follow = D.macro.isBody(cur());
    } else if (pg().macroStarter === 'spin') {
      panel = 'measure';
      Object.assign(defaultCamera, { yaw: 0.16, pitch: 0.9, zoom: 1.4, center: P.V(0, 0, 1.15) });
    } else if (pg().macroStarter === 'drive') {
      panel = 'measure';
      Object.assign(defaultCamera, {
        yaw: 0.39,
        pitch: 0.32,
        zoom: 1.68,
        center: P.V(-0.62, 0, 0.47),
      });
      opt.follow = D.macro.isBody(cur());
    } else if (pg().macroStarter === 'piston') {
      panel = 'measure';
      Object.assign(defaultCamera, {
        yaw: 0.16,
        pitch: 0.52,
        zoom: 1.28,
        center: P.V(0.12, 0, 1.03),
      });
    } else if (pg().macroStarter === 'cart') {
      panel = 'measure';
      defaultCamera.yaw = 0.38;
      defaultCamera.pitch = 0.46;
      defaultCamera.zoom = 1.55;
      defaultCamera.center = P.V(-0.2, 0, 1.36);
      opt.follow = cur()?.cartPart === 'load';
    } else if (
      now().bodies.some((o) => o.k === 'timer') ||
      now().springs?.length ||
      ['duel', 'glance', 'chain'].includes(pg().macroStarter)
    ) {
      defaultCamera.yaw = 0.25;
      defaultCamera.pitch = 0.48;
      defaultCamera.zoom = 1.32;
    } else if (now().bodies.filter(D.macro.isBody).length > 1) {
      defaultCamera.yaw = -1.04;
      defaultCamera.pitch = 0.42;
    }
    if (pg().setup && panel === 'controls' && now().macro && now().bodies.some(D.macro.isBody))
      panel = 'measure';
    view.setCamera(structuredClone(pg().camera || defaultCamera));
    $('view').value = 'reset';
    pageHeader();
    cascade.activate();
    refresh();
    if (!loading && resume && pg().end === pg().frame && now().bodies.length && !playing) control();
    if (loading && (loaded.skipped || loaded.protected))
      flash(
        loaded.protected
          ? '保留旧存档，本次修改请用右上角导出。'
          : '已备份旧存档，跳过 ' + loaded.skipped + ' 个无法读取的场景。',
      );
    persist();
  }
  function newPage(p) {
    pages.push(p);
    open(pages.length - 1);
  }
  function nextName() {
    return '场景 ' + String(++serial).padStart(2, '0');
  }
  const A = D.scale;
  function track(uid) {
    if (opt.particle !== uid) opt.peer = null;
    pg().particle = opt.particle = uid || null;
  }
  function toggleSelection(id) {
    const ids = E.picked(now(), pg());
    selectSet(ids.includes(id) ? ids.filter((i) => i !== id) : ids.concat(id));
  }
  function selectSet(ids, active) {
    if (moved) return;
    E.choose(pg(), ids, active);
    track(null);
    panel = 'edit';
    refresh();
    persist();
  }
  function select(id, part = null, preserve = false) {
    const list = E.picked(now(), pg());
    if (preserve && !part && list.includes(id) && list.length > 1) {
      selectSet(list, id);
      return;
    }
    if (pg().layout) pg().layout.selection = id ? [id] : [];

    const o = D.byId(now(), id);
    const uid =
      part && ['e', 'p'].includes(part.k)
        ? A.sites(o)[part.index]?.[part.k]
        : o && (o.k === 'p' || o.k === 'e')
          ? A.identity(o)
          : null;
    track(uid);
    pg().selected = id;
    if (
      !['controls', 'measure', 'edit', 'balance', 'chemistry'].includes(panel) &&
      (uid || panel !== 'summary')
    )
      panel = 'object';
    refresh();
    persist();
  }
  const editor = createLiveParticleEditor({
    D,
    now,
    $,
    safe,
    fmt,
    tag,
    track,
    preview(uid) {
      opt.peer = uid;
    },
    section: (name, content) => section(name, content),
    flash,
    choose(uid) {
      const host = uid ? A.find(now(), uid)?.host : cur();
      if (!host) return;
      pg().selected = host.id;
      track(uid);
      if (panel !== 'controls') panel = 'object';
      refresh();
      persist();
    },
    apply(action, uid, fn, metadata = false) {
      changed(
        action + ' ' + uid,
        (w) => {
          const host = fn(w);
          pg().selected = host.id;
          track(uid);
        },
        false,
        metadata,
      );
    },
  });
  const desk = createLiveConsole({
    root: $('console'),
    single: () => $('step').click(),
    bindProbe(id, meter) {
      if (moved || pg().frame < pg().end) {
        flash('请先返回当前帧并结束移动');
        return;
      }
      changed('设置探针模型', (w) => {
        const o = D.byId(w, id);
        if (o?.k !== 'probe') throw Error('请选择探针');
        if (meter) o.meter = meter;
        else delete o.meter;
        D.metric(
          w,
          'instrument',
          meter ? '探针 ' + id + ' 关联 ' + meter.id : '探针 ' + id + ' 解除模型',
          o,
          { meter },
        );
      });
    },
    saveModel: (result) => downloadable('world-lab.' + result.id + '.json', result),
    register(result) {
      if (moved || pg().frame < pg().end) return;
      const label =
        result.id +
        ' · ' +
        result.mode +
        ' · ' +
        result.metric +
        ' ' +
        Number(result.value.toPrecision(8)) +
        ' ' +
        result.unit;
      changed(
        '记录模型 ' + result.id,
        (w) => D.metric(w, 'model', label, null, { result }),
        false,
        true,
      );
      flash('已记入本页 · ' + result.id);
    },
    vectors: (pair) => (opt.rotation = pair),
    saveAudit: (log) =>
      downloadable('world-lab.frame-' + log.frame + '.json', {
        ...log,
        constants: A.mechanics.constants,
        reference: A.mechanics.reference,
      }),
    safe,
    tag,
    now,
    page: pg,
    track,
    undo: () => $('undo').click(),
    canUndo: () => changes.back.length > 0,
    current: () => LiveControls.keyOf(cur(), opt.particle),
    choose(key) {
      const item = LiveControls.resolve(now(), key);
      if (!item) return;
      pg().selected = item.host.id;
      track(item.p?.uid);
      refresh();
      persist();
    },
    details() {
      panel = 'object';
      detail();
      readings();
    },
    overlay(paths) {
      opt.trial = paths;
      $('empty').hidden = !!paths?.length || !!now().bodies.length;
    },
    initial() {
      if (moved) return flash('请先松开对象');
      const copy = N.initialPage(tape, nextName() + ' · 初态');
      newPage(copy);
      flash('已复制初态，原页的轨迹保留');
    },
    commit(plan, run = true) {
      if (moved) {
        flash('请先松开抓取的对象');
        return false;
      }
      if (!run) pause();
      const n = plan.changes.length + plan.added.length;
      const at = now().frame;
      changed('控制面板写入 ' + n + ' 项', (w) => {
        Object.assign(w, plan.w);
        if (plan.added.length) {
          const item = LiveControls.resolve(w, plan.added[0]);
          pg().selected = item.host.id;
          track(item.p?.uid);
        } else if (opt.particle) {
          const current = A.find(w, opt.particle);
          if (current) pg().selected = current.host.id;
        }
      });
      if (plan.orbits.length) {
        opt.trails = true;
        toolMode();
        changeLevel('micro');
      }
      if (run && !playing && now().bodies.length) control();
      flash(D.timeLabel(now(), at) + ' · 已应用 ' + n + ' 项' + (run ? '' : ' · 已暂停'));
      persist();
      return true;
    },
  });
  const previewPeer = (uid) => (panel === 'controls' ? desk.pick(uid) : editor.previewPartner(uid));
  function insertSample(id, p) {
    const r = L.get(id);
    if (!r) return flash('样本未找到，请检查本机物质档案');
    try {
      const { k, props } = LiveSamples.placement(r, L.get);
      insert(k, p, props);
      if (k === 'cell')
        flash('已从配方放入独立气室 · ' + LiveSamples.detail(r) + ' · 可在联动中连接负载');
    } catch (e) {
      flash(e.message);
    }
  }
  function insert(k, p, extra = {}) {
    if (['rod', 'hinge', 'piston'].includes(k)) {
      if (!root.classList.contains('wc-split')) $('dock').click();
      root.querySelector('[data-prop="link"]').click();
      $('detail').scrollTop = 0;
      document
        .getElementById(k === 'rod' ? 'ws-spring' : 'we-' + k)
        ?.scrollIntoView({ block: 'nearest' });
      return;
    }
    const chosen = cur();
    const subject = D.meter.eligible(chosen) ? chosen : now().bodies.find(D.meter.eligible);
    const defaults = {
      e: { x: 1.23 },
      p: { x: -1.23 },
      h: { x: -1.45, vx: 0.085 },
      m: {},
      plane: now().macro ? { z: 0, ry: 0, mu: 0.42 } : {},
      cell: {},
      meter: {
        subject: subject?.id || 0,
        channel: subject?.k === 'cell' ? 'pressure' : 'speed',
        x: (subject?.x || 0) + 0.65,
        y: (subject?.y || 0) - 0.4,
        z: (subject?.z || 0) + 0.9,
      },
      screen: {},
      ball: {},
      beam: {},
    };
    if (k === 'h' && now().bodies.filter((o) => o.k === 'h').length % 2)
      defaults.h = { x: 1.45, vx: -0.085 };
    if (['o', 'c', 'n'].includes(k) || (k === 'h' && D.chemistry.active(now()))) {
      const hub =
        chosen && ['c', 'n', 'o'].includes(chosen.k)
          ? chosen
          : now().bodies.find((o) => ['c', 'n', 'o'].includes(o.k));
      if (k === 'h' && hub) {
        const count = now().bodies.filter(
          (o) => o.k === 'h' && P.norm(P.diff(o, hub)) < 2.3,
        ).length;
        const dir =
          hub.k === 'c'
            ? [
                [1, 1, 1],
                [-1, -1, 1],
                [-1, 1, -1],
                [1, -1, -1],
              ][count % 4]
            : hub.k === 'n'
              ? [Math.cos((count * 2 * Math.PI) / 3), Math.sin((count * 2 * Math.PI) / 3), -0.38]
              : [count % 2 ? -1 : 1, 0, 0.76];
        defaults.h = P.offset(hub, P.unit(P.V(...dir)), 1.45);
      } else if (hub) defaults[k] = P.offset(hub, P.V(1.7, 0, 0));
      panel = 'chemistry';
      showLevel((pg().level = 'atom'));
    } else if (panel !== 'controls') panel = 'object';
    const mechanical = [
      'ball',
      'timer',
      'board',
      'cart',
      'vehicle',
      'wheel',
      'box',
      'meter',
    ].includes(k);
    if (mechanical) {
      if (k !== 'ball' && now().bodies.some((b) => b.k === 'ball' && !D.macro.isBody(b)))
        return flash('旧版碰撞球使用微观单位，请新建空白页布置宏观器材');
      panel = 'controls';
      if (!root.classList.contains('wc-split')) $('dock').click();
      if (!now().bodies.some((o) => o.k === 'ball' && !D.macro.isBody(o))) pause();
    }
    const auto =
      !mechanical &&
      k !== 'plane' &&
      !now().bodies.length &&
      !playing &&
      pg().frame === 0 &&
      !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    changed('放入' + (k === 'cart' ? '球架车' : k === 'vehicle' ? '四轮车' : D.labels[k]), (w) => {
      if (mechanical) D.macro.enable(w);
      const pt = p || opt.cursor;
      if (k === 'vehicle') {
        const surface = !pt && ['plane', 'board'].includes(chosen?.k) ? chosen : null;
        const load = LiveControls.addVehicle(w, surface, pt || undefined);
        pg().selected = load.id;
        track(null);
        opt.cursor = null;
        panel = 'measure';
        flash('已组装底盘、四个车轮与转轴 · 测量页可调电机，联动页可拆装');
        return;
      }
      if (k === 'cart') {
        const ramp = !pt && cur()?.k === 'board' ? cur() : null;
        const load = LiveControls.addCart(w, ramp, pt || undefined);
        pg().selected = load.id;
        track(null);
        opt.cursor = null;
        flash('已组装 5 颗球与 10 根杆 · 选载荷调质量或外力，点定长杆拆装');
        return;
      }
      const o = D.add(w, k, { ...defaults[k], ...extra, ...(pt ? P.xyz(pt) : {}) });
      if (k === 'cell' && o.recipe) LiveSamples.attach(w, o);
      if (!pt && D.macro.isBody(o) && ['board', 'plane'].includes(chosen?.k) && !extra.k) {
        const n = P.basis(chosen).n;
        Object.assign(o, { a: chosen.a, rx: chosen.rx, ry: chosen.ry });
        Object.assign(
          o,
          P.offset(
            chosen,
            n,
            (chosen.thickness || 0) / 2 + D.macro.geometry.extent(D.macro.geometry.shape(o), n),
          ),
        );
      }
      if (!pt) {
        const occupied = () =>
          w.bodies.some(
            (b) =>
              b.id !== o.id &&
              (b.k === k || (D.mobile(b) && D.mobile(o))) &&
              P.norm(P.diff(o, b)) < 0.34,
          );
        for (let i = 0; i < 20 && occupied(); i++) o.y += 0.55;
      }
      pg().selected = o.id;
      track(['p', 'e'].includes(k) ? A.identity(o) : null);
      opt.cursor = null;
    });
    if (k === 'ball')
      flash(
        now().macro
          ? '已暂停 · 填入质量、重力与初速度，添加绝对平面可接住小球'
          : '旧版碰撞球使用微观单位，请从研究工具新建抛体与碰撞页',
      );
    if (k === 'timer') flash('质心穿过圆盘时计时 · 放置第二道门可测平均速度');
    if (k === 'board' && cur()?.k === k)
      flash('旋转 Y 调坡角 · 选中板，点「四轮车」或「球架车」贴面放置');
    if (now().bodies.length === 1 && D.chemistry.isAtom(cur()) && cur().k !== 'h' && !pg().camera)
      view.setCamera({
        ...view.init(),
        yaw: 0.23,
        pitch: 0.32,
        zoom: 1.98,
        center: P.offset(cur(), P.V(0, 0, 0.3)),
      });
    if (auto && now().bodies.length) control();
  }
  function duplicate(delta) {
    const ids = E.picked(now(), pg());
    if (ids.length > 1 || delta || D.macro.isBody(cur())) {
      return changed('复制所选对象', (w) => {
        const map = E.duplicate(w, ids, delta, (o) => record(o)?.id);
        E.choose(pg(), [...map.values()], map.get(pg().selected));
        pg().layout.solo = [];
        track(null);
        panel = 'edit';
      });
    }
    const o = cur();
    if (!o) return;
    if (opt.particle && A.composite(o)) {
      const p = A.find(now(), opt.particle)?.state;
      if (p) insert(p.k, null, { ...p, y: p.y + 0.85 });
      return;
    }
    const { id, born, createdFrame, held, uid, cartPart, ...clone } = o;
    for (const k of ['lastGate', 'stepReading', 'impacts', 'latest']) delete clone[k];
    if (['timer', 'probe'].includes(o.k)) Object.assign(clone, { hits: 0, lastSpeed: 0 });
    if (o.k === 'probe') clone.inside = [];
    if (o.k === 'meter') D.meter.reset(clone);
    if (clone.spectralGas) clone.spectralGas = { ...structuredClone(clone.spectralGas), peer: 0 };
    clone.origin = record(o)?.id || o.origin || null;
    insert(o.k, null, { ...clone, y: o.y + 0.85 });
  }
  function erase() {
    const ids = E.picked(now(), pg());
    if (!ids.length) return;
    try {
      E.editable(pg(), ids);
    } catch (e) {
      return flash(e.message);
    }
    if (ids.length > 1) {
      return changed('移除 ' + ids.length + ' 件对象', (w) => {
        for (const id of ids) D.remove(w, id);
        w.triggers = w.triggers.filter((t) => !ids.includes(t.source) && !ids.includes(t.target));
        E.prune(pg(), w, ids);
        E.choose(pg(), []);
        track(null);
      });
    }
    const o = cur();
    if (opt.particle && A.composite(o))
      return flash('已选中组分。请先取出组分，或返回整体再删除。');
    if (o)
      changed('移除' + D.labels[o.k], (w) => {
        D.remove(w, o.id);
        w.triggers = w.triggers.filter((t) => t.source !== o.id && t.target !== o.id);
        E.prune(pg(), w, [o.id]);
        track(null);
        pg().selected = w.bodies[0]?.id || 0;
      });
  }
  function insertStructure(index, point) {
    const sample = structures[index];
    if (!sample) return;
    pause();
    const pt = point || opt.cursor;
    const surface = !pt && ['board', 'plane'].includes(cur()?.k) ? cur() : null;
    const ramp = surface?.k === 'plane' ? { ...surface, length: 0, thickness: 0 } : surface;
    changed('放入结构 · ' + sample.name, (w) => {
      const ball = LiveControls.placeStructure(w, sample, ramp, pt);
      pg().selected = ball.id;
      track(null);
      opt.cursor = null;
      flash('已放入「' + sample.name + '」 · 从静止开始，可独立修改');
    });
  }
  function updateShelf(list, removed, note) {
    structures = list;
    removedStructure = removed;
    let saved = false;
    try {
      if (shelfReady) {
        localStorage.setItem(structureKey, JSON.stringify(list));
        saved = true;
      }
    } catch {
      /* Keep the working copy for this session. */
    }
    library();
    flash(note + (saved ? '' : ' · 本机存储不可用，结构仅保留在本次会话'));
  }
  const chemView = createChemistryView({
    openStudy,
    openSpin,
    now,
    pg,
    tape: () => tape,
    opt,
    redraw: () => view.draw(tape, forecast, pg().selected, opt),
    focusCylinders(ids) {
      const cells = ids.map((i) => D.byId(now(), i));
      const center = cells.reduce((s, c) => P.offset(s, c, 1 / cells.length), P.V(1, 0, 0));
      const span = Math.abs(cells.at(-1).y - cells[0].y);
      const camera = {
        ...view.init(),
        yaw: 0.08,
        pitch: 0.94,
        zoom: Math.min(1.69, 3.92 / Math.max(0.1, span)),
        center,
      };
      opt.follow = false;
      pg().camera = structuredClone(camera);
      view.setCamera(camera);
      display();
      persist();
    },
    pause,
    play: () => {
      if (!playing) control();
    },
    changed,
    flash,
    persist,
    refresh,
    library,
    select,
    group: (ids) => selectSet(ids, ids[0]),
    fork(before) {
      const p = LiveChemistryStudy.fork(
        tape,
        nextName() + ' · ' + (before ? '拉伸前' : pg().bondStudy.control + ' eV 对照'),
        !!before,
      );
      if (before) before(p);
      p.running = !before && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      newPage(p);
    },
    trackLoads(enabled) {
      opt.follow = enabled ? 'loads' : false;
      if (enabled) {
        const camera = { ...view.init(), yaw: 0, pitch: 0.91, zoom: 1.65, center: P.xyz(cur()) };
        pg().camera = structuredClone(camera);
        view.setCamera(camera);
      }
      display();
      persist();
    },
    focusSample(id) {
      const a = D.byId(now(), id);
      showLevel((pg().level = 'atom'));
      if (!pg().camera)
        view.setCamera({ ...view.init(), yaw: 0.23, pitch: 0.32, zoom: 1.98, center: P.xyz(a) });
    },
    download: downloadable,
    fieldTrial(target, label) {
      const p = LiveIsotope.fieldTrial(pg(), target, nextName() + ' · ' + label + ' 65 fs');
      p.running = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      newPage(p);
    },
    responsePage(key) {
      newPage(responsePage(key));
    },
    adjustResponse(label, apply, coalesce = false) {
      return changed(label, apply, coalesce, false, true);
    },
    begin: (key, pauseAt, variant) => startExperiment(key, true, variant || null, pauseAt),
    choosePanel: setPanel,
    seek,
    openShelf: () => root.querySelector('[data-left="library"]').click(),
  });
  function library() {
    const rows = L.all()
      .filter((r) => Object.hasOwn(LiveSamples.kinds, r.kind))
      .slice(0, 60);
    $('samples').innerHTML =
      `<div id="ws-q-samples"></div><div class="ws-shelf">
      <form id="ws-collect">
        <input aria-label="结构名称" placeholder="结构名称（可选）" maxlength="30">
        <button type="submit">${ic('cart')}保存选中结构</button>
      </form>
      <button id="ws-preserve" class="ws-wide">保存所选粒子或气室</button>
      <p>结构保留部件和连接，放入时静止。粒子保留瞬时速度，气样还原为独立气室。完整装置随整页导出。</p>
      ${removedStructure ? '<button id="ws-put-back">撤销移除结构</button>' : ''}
      ${structures
        .map(
          (s, i) => `<div class="ws-stored">
        <button data-structure="${i}" draggable="true" title="放入或拖动 · ${safe(s.name)}"><span>${safe(s.name)}<small>${s.balls.length} 件 · ${s.hinges?.length || 0} 轴 · ${s.rods.length} 杆 · ${s.springs.length} 簧</small></span></button>
        <button data-unlist="${i}" title="移出样本库 · ${safe(s.name)}">×</button></div>`,
        )
        .join('')}
      </div>` +
      (rows
        .map(
          (r) =>
            `<button title="${safe(r.name)} · ${safe(LiveSamples.detail(r))} · ${safe(r.id.slice(0, 6))}" data-sample="${safe(r.id)}" draggable="true">${tag(LiveSamples.kinds[r.kind])}<span>${safe(r.name)}<small>${safe(LiveSamples.detail(r))} · ${safe(r.id.slice(0, 6))}</small></span></button>`,
        )
        .join('') || '<p>形成的 H 和 H₂ 会自动收进这里，可跨页再放入。</p>');
    chemView.shelf($('q-samples'));
    $('preserve').onclick = () => {
      const o = cur();
      if (o?.k === 'cell') return saveGas(o);
      const uid = opt.particle || (['p', 'e'].includes(o?.k) ? A.identity(o) : null);
      if (!uid) return flash('请在场景树选中单颗粒子或气室。合成的 H 与 H₂ 已自动收录');
      try {
        const data = LiveSamples.particle(now(), uid);
        const source = record(o);
        L.save(data, source ? [source.id] : []);
        library();
        flash('已保存粒子 ' + uid + ' 的独立副本，原场景未改变');
      } catch (e) {
        flash(e.message);
      }
    };
    $('collect').onsubmit = (e) => {
      e.preventDefault();
      try {
        const name =
          e.currentTarget.querySelector('input').value.trim() || '结构 ' + (structures.length + 1);
        const sample = LiveControls.collectStructure(now(), pg().selected, name);
        updateShelf([sample, ...structures], removedStructure, '已保存「' + sample.name + '」');
      } catch (err) {
        flash(err.message);
      }
    };
    if ($('put-back'))
      $('put-back').onclick = () =>
        updateShelf([removedStructure, ...structures], null, '已恢复结构');
    for (const b of $('samples').querySelectorAll('[data-structure]')) {
      b.onclick = () => insertStructure(+b.dataset.structure);
      b.ondragstart = (e) =>
        e.dataTransfer.setData('text/plain', 'structure:' + b.dataset.structure);
    }
    for (const b of $('samples').querySelectorAll('[data-unlist]'))
      b.onclick = () => {
        const i = +b.dataset.unlist;
        updateShelf(
          structures.filter((_, j) => j !== i),
          structures[i],
          '已移出样本库，可撤销',
        );
      };
    $('samples')
      .querySelectorAll('[data-sample]')
      .forEach((b) => {
        b.onclick = () => insertSample(b.dataset.sample);
        b.ondragstart = (e) => e.dataTransfer.setData('text/plain', 'sample:' + b.dataset.sample);
      });
  }
  function archive(e, before) {
    try {
      const parents = e.inputs
        .map((o) => {
          if (e.type === 'h' && ['p', 'e'].includes(o.k)) {
            const uid = A.identity(o);
            if (A.find(before, uid)) {
              const prev = record(o);
              try {
                return L.save(LiveSamples.particle(before, uid), prev ? [prev.id] : []).id;
              } catch {
                /* The full pre-capture frame remains in the atomic record. */
              }
            }
          }
          return record(o)?.id;
        })
        .filter(Boolean);
      const r = L.save(N.product(before, e.id), parents);
      pg().refs[N.stamp(e.frame, e.id)] = r.id;
    } catch (error) {
      flash('本地样本未写入 · ' + error.message);
    }
  }
  function caption(o) {
    if (o.nuclide && (o.k === 'p' || opt.level !== 'micro' || !A.composite(o))) {
      const s = D.chemistry.Nu.symbol(o);
      return (
        '<i class="ws-glyph g-' + o.k + '">' + s + '</i>' + (o.k === 'p' ? s + '⁺ 核' : s + ' 原子')
      );
    }
    if (o.k === 'probe' && o.meter) return tag(o.k) + '探针 · ' + safe(o.meter.id);
    if (opt.level === 'micro' && D.scale.composite(o)) {
      const name = o.k === 'h' ? '束缚对' : '氢分子';
      return `<span class="ws-pair">${o.k === 'm' ? '2' : ''}<b>p⁺</b> ${o.k === 'm' ? '2' : ''}<b>e⁻</b></span> ${name}`;
    }
    if (o.batch)
      return tag(o.k) + LiveChemistryLab.sub(D.chemistry.Nu.sampleName(o.batch)) + ' 载荷';
    if (o.cartPart === 'roller') return '<i class="ws-glyph g-ball g-roller"></i>滚动球';
    return tag(o.k) + (o.cartPart === 'load' ? '载荷球' : D.labels[o.k]);
  }
  function tree() {
    const w = now();
    const selected = E.picked(w, pg()),
      invisible = E.visibility(w, pg());
    const key =
      selected.join(',') +
      ';' +
      w.bodies.map((o) => o.k + o.id + o.pin + (o.nuclide ?? '')).join('') +
      '/' +
      pg().selected +
      '/' +
      opt.particle;
    if (previous === key) return;
    previous = key;
    const count = A.list(w).length;
    set($('count'), w.bodies.length + (count ? ' · ' + count + ' 粒子' : ''));
    $('tree').innerHTML =
      w.bodies
        .map(
          (o) =>
            `<div class="ws-entity"><button data-object="${o.id}" data-hidden="${invisible.has(o.id)}" aria-pressed="${selected.includes(o.id) && (!A.composite(o) || !opt.particle)}">${caption(o)}${o.owner ? `<span class="ws-owner-tag">${safe(o.owner)}</span>` : ''}<small>${invisible.has(o.id) ? '隐 ' : ''}${pg().layout?.locked.includes(o.id) ? '锁 ' : ''}${o.pin ? '固定 ' : ''}${safe(A.identity(o).padStart(2, '0'))}</small></button>${editor.chips(o, opt.particle)}</div>`,
        )
        .join('') || '<p>空白场景</p>';
    for (const b of $('tree').querySelectorAll('[data-object]'))
      b.onclick = (event) => {
        const host = D.byId(now(), +b.dataset.object);
        if (event.ctrlKey || event.metaKey) return toggleSelection(host.id);
        if (event.shiftKey && host && D.matter.free(host) && previewPeer(A.identity(host))) return;
        select(+b.dataset.object);
      };
    editor.bindChips($('tree'), previewPeer);
  }
  const fields = (o, keys, settings = {}) =>
    `<div class="ws-vectors">${keys.map((k) => `<label><span class="a-${k.slice(-1)}">${k === 'a' ? 'Z' : k.slice(-1).toUpperCase()}</span><input aria-label="${settings.name} ${k}" type="number" step="${settings.step || 0.05}" min="${settings.min ?? -D.positionLimit}" max="${settings.max ?? D.positionLimit}" data-attr="${k}" value="${fmt(o[k], 4)}"></label>`).join('')}</div>`;
  const range = (o, k, label, unit, min, max, step, scope = 'attr') =>
    `<label class="ws-range">${safe(label)} <small>${unit}</small><input type="number" min="${min}" max="${max}" step="${step}" value="${o[k]}" data-${scope}="${k}" aria-label="${safe(label)}"><input type="range" min="${min}" max="${max}" step="${step}" value="${o[k]}" data-${scope}="${k}" aria-label="${safe(label)}滑块"></label>`;
  const dropdown = (o, k, name, choices) =>
    `<label class="ws-choice">${name}<select data-attr="${k}">${Object.entries(choices)
      .map(([v, t]) => `<option value="${v}" ${o[k] === v ? 'selected' : ''}>${t}</option>`)
      .join('')}</select></label>`;
  const toggle = (o, k, label) =>
    `<label class="ws-check"><input type="checkbox" data-attr="${k}" ${o[k] ? 'checked' : ''}>${label}</label>`;
  const section = (label, content) => `<div class="ws-block"><h3>${label}</h3>${content}</div>`;
  function inspector(o) {
    if (!o)
      return section(
        '编辑场景',
        '<p>点击或拖入任意对象。它们共享空间、规则和时间轴。</p><p>拖空白处旋转，右键平移，滚轮缩放。按住 Alt 拖动调整高度。</p>',
      );
    const particle = editor.member(o, opt.particle);
    if (particle && particle.index >= 0) return editor.markup(particle);
    const row = record(o);
    let html = `<div class="ws-section">${tag(o.k)}<b>${o.nuclide ? D.chemistry.Nu.symbol(o) + (o.k === 'p' ? '⁺ 核' : ' 原子') : D.labels[o.k]} ${safe(A.identity(o))}</b><span class="ws-spacer"></span>${btn('dup', 'copy', '复制对象 Ctrl + D')}${btn('remove', 'trash', '删除对象 Delete')}</div>`;
    if (particle) html += editor.markup(particle);
    if (o.batch)
      html += section(
        '分子取样',
        '<p>' +
          LiveChemistryLab.sub(D.chemistry.Nu.sampleName(o.batch)) +
          ' · ' +
          o.batch.moles +
          ' mol × ' +
          o.batch.molar +
          ' g/mol，取样时 ' +
          fmt(o.batch.kg * 1000, 5) +
          ' g。来自第 ' +
          o.batch.sourceFrame +
          ' 步，原子 ' +
          o.batch.ids.join('、') +
          '。</p>',
      );
    if (D.scale.composite(o)) {
      const atom = opt.level === 'atom';
      html += section(
        atom ? '原子层级 · 净电荷 0' : '微观层级 · 束缚组分',
        editor.chips(o, opt.particle) +
          (atom
            ? `<p>${o.k === 'h' ? 'H · 一颗氢原子。切回微观层级可追踪组成粒子。' : '拖动任一颗 H 可取出它。按住 Ctrl 拖动整个 H₂。'}</p>`
            : `<div id="ws-components"></div><p>拖动单个粒子可取出，拖标签可移动整体。内部运动为简化模型示意。</p>`),
      );
    }
    if (o.k === 'm')
      html += section(
        'H₂ · 实时动力学',
        `
      <div id="ws-motion"></div>
      <label class="ws-delta">相对速度增量<input id="ws-dv" type="number" min="-1" max="1" step="0.01" value="0.08" aria-label="相对速度增量">Å/fs</label>
      <div class="ws-nudge"><button data-impulse="radial" ${o.pin ? 'disabled' : ''}>径向推开</button><button data-impulse="tangent" ${o.pin ? 'disabled' : ''}>切向推动</button></div>
      <p>${o.pin ? '先解除固定。' : '两端反向受推，质心速度不变。施力后继续运行。'}</p>`,
      );
    html += section(
      D.scale.composite(o) ? '质心位置 · Å' : D.isSI(now(), o) ? '位置 · m' : '位置 · Å',
      fields(o, ['x', 'y', 'z'], { name: '位置' }) +
        (D.mobile(o) ? toggle(o, 'pin', '固定在当前位置') : ''),
    );
    if (D.mobile(o))
      html += section(
        (now().frame === (o.createdFrame ?? o.born ?? 0) ? '初速度' : '当前速度') +
          (D.macro.isBody(o) ? ' · m/s' : ' · Å/fs'),
        fields(o, ['vx', 'vy', 'vz'], {
          name: '速度',
          min: D.macro.isBody(o) ? -1000 : -6,
          max: D.macro.isBody(o) ? 1000 : 6,
          step: 0.01,
        }),
      );
    if (!['e', 'p', 'h', 'ball'].includes(o.k))
      html += section(
        '旋转 · °',
        fields(o, ['rx', 'ry', 'a'], { name: '旋转', min: -360, max: 360, step: 5 }),
      );
    if (o.k === 'plane')
      html += section(
        '无限平面',
        dropdown(o, 'solid', '运动接触', {
          bounce: '碰撞反弹',
          stick: '吸附固定',
          pass: '允许穿过',
        }) +
          dropdown(o, 'separate', '跨面作用', { block: '隔离', allow: '允许相互作用' }) +
          dropdown(o, 'light', '光路', { mirror: '反射', absorb: '吸收', transmit: '透射' }) +
          range(o, 'rest', '恢复系数', '', 0, 1, 0.01) +
          range(o, 'mu', '切向损失', '', 0, 1, 0.01),
      );
    if (o.k === 'board')
      html += section(
        '有限板 · 宏观支撑',
        dropdown(o, 'solid', '表面', { bounce: '碰撞反弹', stick: '吸附固定', pass: '允许穿过' }) +
          range(o, 'length', '板长', 'm', 0.01, 100, 0.01) +
          range(o, 'width', '板宽', 'm', 0.01, 100, 0.01) +
          range(o, 'thickness', '板厚', 'm', 0.01, 100, 0.01) +
          range(o, 'rest', '恢复系数', '', 0, 1, 0.01) +
          range(o, 'mu', '摩擦系数', '', 0, 2, 0.01) +
          '<p>旋转 Y 调坡角。沿面放置小车时，请先调角度，再点击小车。板在模拟中固定，可随时拖动。</p>',
      );
    if (o.k === 'gate')
      html += section(
        '小孔板',
        range(o, 'aperture', '通光半径', 'Å', 0.04, 0.8, 0.01) +
          '<p>只有穿过圆孔或板外的光束能够继续传播。此板不限制物体运动。</p>',
      );
    if (o.k === 'timer')
      html += section(
        '光电门 · 质心计时',
        range(o, 'rad', '门半径', 'm', 0.01, 100, 0.05) +
          dropdown(o, 'direction', '计数方向', {
            both: '双向',
            positive: '沿法向',
            negative: '逆法向',
          }) +
          '<p>测量宏观运动体质心过门时刻。旋转圆盘可以改变法向。两道门按同一物体相邻两次过门配对。</p>',
      );
    if (o.k === 'probe')
      html += section(
        '空间探测',
        range(
          o,
          'rad',
          '探测半径',
          now().macro ? 'm' : 'Å',
          now().macro ? 0.01 : 0.1,
          now().macro ? 100 : 4,
          0.05,
        ) + '<p>每次有物体进入探测范围时，记录速度并发送一次事件。可以在联动中设置后续操作。</p>',
      );
    if (D.macro.isBody(o))
      html += section(
        '宏观力学',
        Object.entries(LiveControls.bodySchema(o))
          .map(([k, s]) =>
            s.type === 'select'
              ? dropdown({ massMode: 'manual', material: 'custom', ...o }, k, s.name, s.choices)
              : range(
                  { rho: o.massKg / D.macro.body.volume(o), ...o },
                  k,
                  s.name,
                  s.unit,
                  s.min,
                  s.max,
                  s.step,
                ),
          )
          .join(''),
      );
    else if (o.k === 'ball')
      html += section(
        '旧版碰撞体',
        range(
          { ...o, massScale: D.mass(o) },
          'massScale',
          '模拟质量',
          'eV·fs²/Å²',
          0.1,
          100000,
          0.1,
        ) + range(o, 'radius', '半径', 'Å', 0.1, 0.8, 0.01),
      );
    if (o.k === 'beam')
      html += section(
        '定向脉冲',
        toggle(o, 'on', '光源开启') +
          range(o, 'energy', '光子能量', 'eV', 0.1, 25, 0.1) +
          range(o, 'period', '脉冲间隔', 'fs', 0.5, 12, 0.1) +
          '<p>沿局部 X 轴发射。默认世界中，H₂ 解离用 4.6 eV 阈值，H 电离用约 13.60 eV 阈值。忽略跃迁概率。</p>',
      );
    if (o.k === 'cell')
      html += section(
        '气样与温度',
        (o.spectralGas ? '' : toggle(o, 'intake', '自动引用附近的 H₂')) +
          `<div id="ws-fill"></div>` +
          range(o, 'amount', '指定气量', 'mmol', 1, 40, 0.1) +
          (D.pneumatics.link(now(), o.id)
            ? '<p>容积由导轨位移控制。在联动中调整行程和外压。</p>'
            : range(o, 'target', '目标容积', 'L', 0.5, 60, 0.01)) +
          range({ temperature: D.gasConstants.T, ...o }, 'temperature', '温度', 'K', 1, 1000, 0.1) +
          (o.spectralGas
            ? '<p>干气体样本，依据固定的分子频谱在当前温度计算热容。请在分子面板查看两缸差异。</p>'
            : range(o, 'water', '平衡用水', 'kg', 0, 2, 0.05) +
              '<p>微观取样半径 1.15 Å。仪器按示意尺寸显示，引用配方指定宏观总量。含水时仅支持 298.15 K 等温，逐步重算气液平衡。</p>'),
      );
    if (o.k === 'meter')
      html += section(
        '仪表设置',
        '<p>在控制面板选择测量对象、参考物体和阈值，在联动中设置越阈动作。</p>',
      );
    html += section('当前观测', '<div id="ws-reading"></div>');
    if (row)
      html += `<button id="ws-source" class="ws-wide">${ic('stack')}物质档案与现实用途</button>`;
    if (o.k === 'cell') html += `<button id="ws-keep" class="ws-wide">保存气室与平衡数据</button>`;
    return html;
  }

  function ruleView() {
    const f = (...params) =>
      range({ cross: 0, fieldY: 0, fieldZ: 0, ...now().rules }, ...params, 'rule');
    return (
      (now().macro
        ? section(
            '宏观环境 · 所有运动体',
            Object.entries(LiveControls.macroRules)
              .map(([k, s]) => range(now().macro, k, s.name, s.unit, s.min, s.max, s.step, 'macro'))
              .join(''),
          )
        : '') +
      section(
        '微观作用强度',
        f('electric', '电荷相互作用', '×', 0, 2, 0.01) +
          f('cross', '跨组电荷作用', '×', 0, 1, 0.01) +
          `<label class="ws-check"><input type="checkbox" data-rule="exchange" ${now().rules.exchange ? 'checked' : ''}>允许竞争重配</label>` +
          f('strength', '双氢势强度', '×', 0, 1.6, 0.01) +
          f('field', '外电场 X', 'V/Å', -1, 1, 0.01) +
          f('fieldY', '外电场 Y', 'V/Å', -1, 1, 0.01) +
          f('fieldZ', '外电场 Z', 'V/Å', -1, 1, 0.01) +
          f('gravity', '微观重力 −Z', 'Å/fs²', -10, 10, 0.001),
      ) +
      section(
        '环境耗散',
        f('cooling', '电荷俘获耗散', 'fs⁻¹', 0, 1, 0.01) +
          f('damping', '双氢耗散', 'fs⁻¹', 0, 0.15, 0.005),
      ) +
      '<button class="ws-wide" id="ws-reset">恢复默认规则</button><p>跨组电荷作用会改变已束缚粒子的相对运动，调为 0 可关闭。自由电荷之间仍按电荷相互作用计算。以 0.02 fs 步长推进。电子与质子使用缩放惯性和软化库仑势，双氢使用 Morse 势。俘获阈值和光致分解是简化规则，不能推算真实反应率。</p>'
    );
  }
  const options = (data, first) =>
    Object.entries(data)
      .map(
        ([k, s]) =>
          `<option value="${safe(k)}" ${k === String(first) ? 'selected' : ''}>${safe(s)}</option>`,
      )
      .join('');
  function links() {
    const w = now();
    const pick = (k, items) => `<select id="ws-${k}">${items}</select>`;
    const present = Object.fromEntries(w.bodies.map((o) => [o.id, D.labels[o.k] + ' ' + o.id]));
    const balls = w.bodies.filter(D.macro.isBody);
    const a = balls.find((o) => o === cur()) || balls[0];
    const choices = Object.fromEntries(
      balls.map((b) => [b.id, D.macro.body.name(b) + ' · ' + fmt(b.massKg, 5) + ' kg']),
    );
    const springs = section(
      '定长杆与弹簧',
      balls.length < 2
        ? '<p>在同一页放入两个宏观运动体，即可连接定长杆或弹簧。</p>'
        : `<form id="ws-spring">
        <label>端点 A ${pick('sa', options(choices, a.id))}</label>
        <label>端点 B ${pick('sb', options(choices, balls.find((b) => b !== a).id))}</label>
        <button type="button" class="ws-wide" id="ws-rod">按当前间距连杆</button>
        <p>锁定质心距离，允许自转。杆本身无质量和碰撞体。点下方任一杆可选中两端再拆除。</p>
        <h3>弹簧设置</h3>
        ${Object.entries(D.macro.coupling.bounds)
          .map(
            ([key, [min, max]]) =>
              `<label>${{ length: '原长 m', stiffness: '刚度 N/m', damping: '阻尼 N·s/m' }[key]}
          <input id="ws-s-${key}" type="number" required min="${min}" max="${max}" step="any"></label>`,
          )
          .join('')}
        <div class="wm-files"><button id="ws-connect">连接</button>
          <button type="button" id="ws-disconnect">拆除</button></div>
        <p>质心间弹簧。原长短于间距时产生拉力。固定任一端可作锚点。</p>
        <div id="ws-springs"></div></form>`,
    );
    return (
      LiveEquipment.links(w, cur()) +
      springs +
      (section(
        '添加联动',
        `<form id="ws-link"><label>当${pick('when', options(D.conditions))}</label>
  <label id="ws-at-row">时间 / ${w.macro ? 's' : 'fs'}<input type="number" id="ws-at" min="0" step="${w.macro ? 0.05 : 0.1}" value="${((w.frame + 50) * (w.macro ? D.macro.dt : D.DT)).toFixed(2)}"></label>
  <label hidden id="ws-src-row">事件来源${pick('src', options({ 0: '任意对象', ...present }))}</label>
  <label>执行${pick('action', options(D.actions))}</label>
  <label id="ws-target-row">作用对象${pick('target', '')}</label>
  <label id="ws-num-row"><span></span><input id="ws-num" type="number" step="any"></label>
  <label id="ws-repeat-row" hidden>执行频率${pick('repeat', options({ once: '仅一次', repeat: '重复 · 每帧至多执行一次' }))}</label>
  <button class="ws-wide">添加联动</button></form>`,
      ) +
        section(
          '本页联动',
          `<div id="ws-links"></div><p>同一帧内的命中逐次记录，联动按列表顺序在帧末执行。</p>`,
        ))
    );
  }
  function bindSpring() {
    const form = $('spring');
    if (!form) return;
    const { coupling } = D.macro;
    const ids = () => [+$('sa').value, +$('sb').value];
    const sync = () => {
      const [a, b] = ids();
      const s = now().springs?.find((s) => coupling.between(s, a, b));
      const rod = now().rods?.find((s) => coupling.between(s, a, b));
      const gap = P.norm(P.diff(D.byId(now(), a), D.byId(now(), b)));
      const settings = s || {
        length: D.clamp(+gap.toFixed(4), 0.02, 100),
        stiffness: 6,
        damping: 0.08,
      };
      for (const k of Object.keys(coupling.bounds)) $('s-' + k).value = settings[k];
      $('rod').textContent = rod ? '拆除定长杆 · ' + fmt(rod.length, 4) + ' m' : '按当前间距连杆';
      $('rod').disabled = a === b || !!s;
      $('connect').disabled = a === b || !!rod;
      $('connect').textContent = s ? '更新弹簧' : '连接弹簧';
      $('disconnect').disabled = !s;
    };
    $('sa').onchange = $('sb').onchange = sync;
    for (const s of [...(now().rods || []), ...(now().springs || [])]) {
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.textContent =
        (s.stiffness ? '弹簧 ' : '杆 ') +
        s.a +
        ' ↔ ' +
        s.b +
        (s.stiffness ? '　' + s.stiffness + ' N/m' : '　' + fmt(s.length, 4) + ' m');
      pick.onclick = () => {
        $('sa').value = s.a;
        $('sb').value = s.b;
        sync();
        $('detail').scrollTop = 0;
      };
      $('springs').append(pick);
    }
    sync();
    $('rod').onclick = () => {
      const [a, b] = ids();
      const on = !now().rods?.some((s) => coupling.between(s, a, b));
      changed((on ? '连接' : '拆除') + '定长杆 ' + a + ' ↔ ' + b, (w) =>
        D.macro.structure.connect(w, a, b, on),
      );
      if ($('sa')) {
        $('sa').value = a;
        $('sb').value = b;
        $('sa').onchange();
      }
    };
    const edit = (values) => {
      const [a, b] = ids();
      changed((values ? '连接或调整' : '移除') + '弹簧 ' + a + ' ↔ ' + b, (w) =>
        coupling.connect(w, a, b, values),
      );
      if ($('sa')) {
        $('sa').value = a;
        $('sb').value = b;
        $('sa').onchange();
      }
    };
    $('disconnect').onclick = () => edit(null);
    form.onsubmit = (e) => {
      e.preventDefault();
      edit(
        Object.fromEntries(Object.keys(coupling.bounds).map((k) => [k, $('s-' + k).valueAsNumber])),
      );
    };
  }
  function rulesList() {
    if (!$('links')) return;
    const w = now(),
      key = w.triggers.map((t) => t.runs ?? +t.done).join(',');
    if ($('links').dataset.key === key) return;
    $('links').dataset.key = key;
    $('links').innerHTML =
      w.triggers
        .map(
          (t, i) =>
            `<div class="ws-trigger"><span>${t.repeat ? '重复 · ' + (t.runs || 0) + ' 次' : t.done ? '已执行' : '待触发'}　${t.when === 'clock' ? D.timeLabel(now(), t.at) : D.conditions[t.when] + (t.source ? ' #' + t.source : '')}<br>→ ${D.actions[t.action]}${t.target ? ' #' + t.target : ''}${['push', 'volume', 'field'].includes(t.action) ? ' · ' + fmt(t.value) : ''}</span><button data-tremove="${i}">×</button></div>`,
        )
        .join('') || '<p>暂无联动</p>';
    $('links')
      .querySelectorAll('button')
      .forEach(
        (b) =>
          (b.onclick = () => changed('移除联动', (w) => w.triggers.splice(+b.dataset.tremove, 1))),
      );
  }
  function bindLink() {
    const form = $('link');
    const show = (event) => {
      const a = $('action').value,
        c = $('when').value;
      $('at-row').hidden = c !== 'clock';
      $('src-row').hidden = c === 'clock';
      $('repeat-row').hidden = c === 'clock';
      const kind = {
        open: 'plane',
        shut: 'plane',
        on: 'beam',
        off: 'beam',
        volume: 'cell',
        bath: 'cell',
        force: 'macro',
        motor: 'motor',
        push: 'mobile',
      }[a];
      const list = now().bodies.filter((o) =>
        kind === 'mobile'
          ? D.mobile(o)
          : kind === 'macro'
            ? D.macro.isBody(o)
            : kind === 'motor'
              ? now().hinges?.some((s) => s.a === o.id || s.b === o.id)
              : a === 'volume'
                ? o.k === 'cell' && !D.pneumatics.link(now(), o.id)
                : a === 'bath'
                  ? o.k === 'cell' &&
                    !o.water &&
                    D.pneumatics.link(now(), o.id)?.mode !== 'adiabatic'
                  : o.k === kind,
      );
      $('target-row').hidden = !kind;
      $('target').innerHTML =
        options(
          Object.fromEntries(list.map((o) => [o.id, D.labels[o.k] + ' ' + o.id])),
          event?.target === $('target') ? +$('target').value : pg().selected,
        ) || '<option value="">先添加对应对象</option>';
      const input = $('num'),
        range = {
          field: [-1, 1, 0.12, '场强'],
          push: D.macro.isBody(D.byId(now(), +$('target').value))
            ? [-1000, 1000, 1, '速度 / m/s']
            : [-6, 6, 0.15, '速度 / Å/fs'],
          volume: [0.5, 20, 2, '目标容积 / L'],
          motor: [-1000, 1000, 0, '转速 / rad/s'],
          force: [-1e5, 1e5, 2, '外力 / N'],
          bath: [1, 1000, 320, '温度 / K'],
        }[a];
      $('num-row').hidden = !range;
      if (range) {
        const [min, max, value, label] = range;
        Object.assign(input, { min, max, value });
        $('num-row').querySelector('span').textContent = label;
      } else {
        input.value = '';
        input.removeAttribute('min');
        input.removeAttribute('max');
      }
      input.required = !!range;
      form.querySelector('button').disabled = !!kind && !list.length;
    };
    $('target').onchange = $('when').onchange = $('action').onchange = show;
    show();
    rulesList();
    form.onsubmit = (e) => {
      e.preventDefault();
      const when = $('when').value,
        at = Math.round(+$('at').value / (now().macro ? D.macro.dt : D.DT));
      if (when === 'clock' && at <= now().frame)
        return flash('时间须晚于当前帧，请先回看或设定更晚的时刻');
      if (now().triggers.length >= 64) return flash('每页最多 64 条联动');
      const t = {
        when,
        at,
        action: $('action').value,
        target: +$('target').value,
        source: when === 'clock' ? 0 : +$('src').value,
        repeat: when !== 'clock' && $('repeat').value === 'repeat',
        value: +$('num').value,
        done: false,
      };
      changed('设置联动', (w) => w.triggers.push(t));
    };
  }
  function saveGas(o) {
    const target = D.byId(now(), o.feed);
    const r =
      L.get(o.origin) ||
      record(target) ||
      L.get(pg().refs[Object.keys(pg().refs).find((k) => k.endsWith('-' + o.feed))]);
    try {
      const batch = LiveSamples.gasRecords(o, r, L.get);
      let id = batch.parent;
      for (const item of batch.entries) id = L.save(item, id ? [id] : []).id;
      library();
      flash('已保存 ' + batch.entries.length + ' 级记录，样本库可再次放入气室');
    } catch (e) {
      flash(e.message);
    }
  }
  const discovery = createDiscoveryView({
    host: $('detail'),
    now,
    cur,
    page: pg,
    flash,
    downloadable,
    forecast: () => forecast,
    material() {
      const target = LiveProfiles.supported(cur())
        ? cur()
        : now().bodies.find((o) => D.macro.isBody(o)) ||
          now().bodies.find((o) => LiveBalance.eligible(now(), o));
      if (!target) {
        flash('请先在本页添加一个碰撞球、方块或车轮，再到力学的材料库应用推测。');
        return;
      }
      if (target !== cur()) select(target.id);
      labEditor.section('profiles');
    },
    transfer({ record, w }) {
      if (moved) throw Error('请先结束拖动');
      const p = N.page(nextName() + ' · 换高度复验', w);
      p.edits[0].action = '冻结两种预测';
      p.rebound = record;
      p.selected = record.subject;
      N.validate(p);
      pause();
      persist();
      opt.trails = true;
      toolMode();
      newPage(p);
      root.querySelector('[data-prop="measure"]').click();
      control();
    },
    retestFloor() {
      const change = LiveControls.variation('forecast', pg().edits[0].state);
      if (change) retest(change);
    },
    persistPage: persist,
    currentTape: () => tape,
    continueRun() {
      if (!playing && !moved) control();
    },
    experiment({ z, probe }) {
      if (moved) throw Error('请先结束拖动');
      pause();
      persist();
      if (probe.record.def.kind === 'gas') {
        const sample = D.byId(now(), probe.record.def.id);
        const source = record(D.byId(now(), sample?.feed));
        if (source) D.byId(z, probe.subject).origin = source.id;
      }
      const p = N.page(nextName() + ' · ' + probe.record.def.title + '验算', z);
      p.edits[0].action = '冻结预测';
      p.probe = probe;
      p.selected = probe.subject;
      opt.trails = true;
      toolMode();
      newPage(N.validate(p));
      root.querySelector('[data-prop="measure"]').click();
      control();
    },
    project(next) {
      if (moved || pg().frame < pg().end) return flash('请先返回当前帧并结束拖动');
      forecast = next;
      pg().selected = next.target;
      track(null);
      if (!playing) control();
      else display();
      flash('虚线为冻结的自由运动预测，实线来自当前场景');
    },
    scene: (key) => startExperiment(key, true),
  });
  $('intelligence').onclick = () => {
    if (!root.classList.contains('wc-split')) $('dock').click();
    panel = panel === 'discovery' ? 'controls' : 'discovery';
    detail();
    readings();
  };
  function setPanel(value) {
    panel = value;
    if (panel === 'balance' && D.macro.isBody(cur())) {
      opt.forces = true;
      $('forces').setAttribute('aria-pressed', 'true');
    }
    detail();
    readings();
    view.draw(tape, forecast, pg().selected, opt);
  }
  const cascade = createChainView({
    persist,
    now,
    page: pg,
    currentTape: () => tape,
    cur,
    pause,
    flash,
    nextName,
    seek,
    output: downloadable,
    isMoving: () => !!moved,
    setPreview(a) {
      forecast = a;
    },
    repaint() {
      display();
      view.draw(tape, forecast, pg().selected, opt);
    },
    save: () => $('save').click(),
    report: () => $('report').click(),
    sample: () => startExperiment('cascade', false),
    edit: () => setPanel('controls'),
    followPaths(active, base) {
      if (!active) return;
      const points = [];
      for (const prediction of [active, base])
        if (prediction) for (const s of prediction.states) points.push(...s.bodies);
      for (const row of cascade.calc().rows) if (row.actual) points.push(row.actual);
      opt.follow = false;
      pg().camera = E.framePaths(points, 0.62, pg().camera);
      view.setCamera(structuredClone(pg().camera));
      display();
      persist();
    },
    commit(c, run, branch) {
      pause();
      if (c) {
        opt.trails = true;
        toolMode();
      }
      if (!branch && c && (pg().rebound || pg().probe || pg().impact)) {
        branch = tape.fork(nextName() + ' · 多体推演');
        delete branch.impact;
        delete branch.rebound;
        delete branch.probe;
        delete branch.macroStarter;
        branch.chain = c;
        branch.running = false;
        N.validate(branch);
      }
      if (branch) {
        persist();
        newPage(branch);
      } else {
        pushUndo();
        if (c) pg().chain = c;
        else delete pg().chain;
        forecast = null;
        cascade.activate();
        refresh();
        persist();
      }
      $('detail').scrollTop = 0;
      if (run && !playing) control();
    },
  });
  const labEditor = createLabEditor({
    cascade,
    host: $('detail'),
    now,
    page: pg,
    currentTape: () => tape,
    cur,
    pick: selectSet,
    layout: changeLayout,
    apply: changed,
    duplicate,
    erase,
    flash,
    tool(value) {
      opt.tool = value;
      toolMode();
      refresh();
      $('canvas').focus({ preventScroll: true });
    },
    focus(o) {
      view.orient('focus', o);
    },
    options: opt,
    setPanel,
    seek,
    step: () => $('step').click(),
    output: downloadable,
    history: (forward) => $(forward ? 'redo' : 'undo').click(),
    record: () => discovery.record(),
    fitImpact() {
      if (!pg().impact?.run) return;
      forecast = LiveImpact.trajectory(pg().impact);
      opt.follow = false;
      $('follow').setAttribute('aria-pressed', 'false');
      pg().camera = fitStudy(pg().impact, forecast);
      view.setCamera(structuredClone(pg().camera));
      display();
      persist();
    },
    branchImpact(mode) {
      if (moved) throw Error('请先结束拖动');
      const p = N.contactFork(
        tape,
        nextName() + ' · 同初态' + { pass: '放行', bounce: '反弹', stick: '吸附' }[mode],
        mode,
      );
      // Preserve the player's direction, but fit both paths even after a close zoom.
      // A new branch has no observations yet. Do not use the source page's future.
      p.camera = fitStudy(p.impact, LiveImpact.trajectory(p.impact), null, p.camera);
      pause();
      persist();
      opt.trails = true;
      toolMode();
      newPage(p);
      $('detail').scrollTop = 0;
      control();
    },
    startImpact(record, w = null, run = false) {
      if (moved) throw Error('请先结束拖动');
      if (!w && run && pg().frame < pg().end)
        throw Error('此处有后续记录。请回到最新一步，或复制一页后再分支。');
      const data = LiveImpact.restore(record);
      pause();
      if (w) {
        const p = N.page(
          nextName() + ' · ' + (data.run.condition === 'trial' ? '换入射角核对' : '改接触规则核对'),
          w,
        );
        p.impact = data;
        p.rate = 0.25;
        p.selected = data.run.target;
        p.edits[0].action = '冻结三维碰撞预测';
        N.validate(p);
        persist();
        opt.trails = true;
        toolMode();
        newPage(p);
      } else {
        pushUndo();
        delete pg().chain;
        cascade.activate();
        pg().impact = data;
        forecast = LiveImpact.trajectory(data);
        if (run && pg().selected !== data.run.target) {
          E.choose(pg(), [data.run.target]);
          track(null);
        }
        refresh();
        persist();
      }
      if (run) {
        $('detail').scrollTop = 0;
        control();
      }
    },
  });
  let refreshMeasure = null;
  function detail() {
    const o = cur();
    opt.peer = null;
    const controls = panel === 'controls';
    $('detail').hidden = controls;
    desk.activate(controls);
    for (const b of root.querySelectorAll('[data-prop]'))
      b.setAttribute('aria-pressed', b.dataset.prop === panel);
    refreshMeasure = panelUpdate = null;
    opt.bondId = null;
    opt.labOrbital = null;
    opt.twinMotion = null;
    $('intelligence').setAttribute('aria-pressed', String(panel === 'discovery'));
    if (panel === 'edit' || panel === 'balance') {
      const host = $('detail'),
        key = panel + '-' + index + '-' + pg().selected,
        top = host.dataset.scene === key ? host.scrollTop : 0;
      host.dataset.scene = key;
      panelUpdate = panel === 'edit' ? labEditor.mountEdit() : labEditor.mountBalance();
      host.scrollTop = top;
      return;
    }
    delete $('detail').dataset.scene;
    if (panel === 'chemistry') {
      panelUpdate = chemView.mount($('detail'));
      return;
    }
    if (panel === 'discovery') {
      discovery.mount();
      return;
    }
    if (panel === 'measure') {
      $('detail').scrollTop = 0;
      refreshMeasure = LiveMeasure.panel({
        host: $('detail'),
        tape,
        pages,
        selected: o,
        fmt,
        downloadable,
        retest,
        hasPrediction: () => !!discovery.record()?.series?.future.length,
        learn: (id) => {
          panel = 'discovery';
          detail();
          if (id) discovery.learnMeter(id);
          else discovery.revealPrediction();
        },
        adjust: changed,
        openLink: () => root.querySelector('[data-prop="link"]').click(),
        tune: (load, board, settings, restart) => {
          if (restart) {
            try {
              const w = N.snapshot(tape.page.edits[0].state);
              const name = LiveControls.tuneCart(w, load, board, settings);
              startExperiment('cart', true, { w, name, custom: true });
            } catch (e) {
              flash(e.message);
            }
          } else
            changed('调整斜坡与小车', (w) => {
              const note = LiveControls.tuneCart(w, load, board, settings);
              D.metric(w, 'controls', note);
            });
        },
      });
      return;
    }
    if (controls) {
      $('detail').replaceChildren();
      return;
    }
    $('detail').innerHTML =
      panel === 'summary'
        ? '<div id="ws-summary"></div><button id="ws-export-summary" class="ws-wide">导出本次实验报告</button>'
        : panel === 'object'
          ? inspector(o)
          : panel === 'rules'
            ? ruleView()
            : links();
    if (panel === 'summary') $('export-summary').onclick = () => $('report').click();
    if (panel === 'object') editor.bind(o, opt.particle);
    if (panel === 'link') {
      bindLink();
      bindSpring();
      LiveEquipment.bind({ now, changed });
    }
    if ($('dup')) {
      $('dup').onclick = () => duplicate();
      $('remove').onclick = erase;
    }
    for (const b of $('detail').querySelectorAll('[data-impulse]'))
      b.onclick = () => {
        const dv = $('dv').valueAsNumber;
        if (!Number.isFinite(dv) || Math.abs(dv) > 1 || !dv)
          return flash('请填入 −1 至 1 之间的非零速度增量');
        const mode = b.dataset.impulse;
        changed('推动 H₂', (w) => D.impulse(w, o.id, mode, dv));
        if ($('dv')) $('dv').value = dv;
        if (!playing) control();
      };
    if ($('source')) $('source').onclick = () => goRecord(record(o).id);
    if ($('keep')) $('keep').onclick = () => saveGas(cur());
    if ($('reset'))
      $('reset').onclick = () =>
        changed('恢复规则', (w) => {
          w.rules = { ...D.rules };
          if (w.macro) w.macro = { ...D.macro.environment };
          w.pairs = {};
        });
    for (const el of $('detail').querySelectorAll('[data-attr],[data-rule],[data-macro]')) {
      const k = el.dataset.attr || el.dataset.rule || el.dataset.macro;
      el.oninput = () => {
        if (el.type === 'range') {
          el.parentElement.querySelector('input[type=number]').value = el.value;
        }
      };
      el.onchange = () => {
        const value =
          el.type === 'checkbox'
            ? el.checked
            : el.tagName === 'SELECT'
              ? el.value
              : el.value === ''
                ? null
                : D.clamp(+el.value, +el.min, +el.max);
        if (value === null) {
          detail();
          return;
        }
        const applied = changed(
          el.dataset.rule || el.dataset.macro
            ? '调整世界规则'
            : '编辑 ' + D.labels[o.k] + ' ' + o.id,
          (w) => {
            if (el.dataset.macro) {
              w.macro[k] = value;
            } else if (el.dataset.rule) {
              w.rules[k] = value;
              w.pairs = {};
            } else {
              const t = D.byId(w, o.id);
              if (D.macro.isBody(t) || ['board', 'plane', 'cell', 'meter'].includes(t.k)) {
                Object.assign(
                  w,
                  LiveControls.prepare(w, { [LiveControls.keyOf(t)]: { [k]: value } }).w,
                );
                return;
              }
              if (
                D.macro.isBody(t) &&
                t.pin &&
                ['vx', 'vy', 'vz', 'wx', 'wy', 'wz'].includes(k) &&
                value
              )
                throw Error('请先解除固定');
              if (D.macro.isBody(t) && k === 'pin' && value)
                Object.assign(t, { wx: 0, wy: 0, wz: 0 });
              t[k] = value;
              if (k === 'radius' && !D.macro.structure.valid(w))
                throw Error('球的半径之和不能超过杆长');
              if (D.macro.isBody(t) && ['x', 'y', 'z'].includes(k)) delete t.lastGate;
              if (['a', 'ry'].includes(k)) D.steer(t);
              if (D.mobile(t)) clearPairs(w, t.id);
              if (t.k === 'plane') w.pairs = {};
              if (k === 'on' && value) t.last = -1000;
              if (k === 'pin' && value) D.putV(t, P.V(0, 0, 0));
            }
          },
        );
        if (!applied) detail();
      };
    }
  }
  function updateSummary() {
    const info = N.summarize(tape, cascade.active || forecast, cascade.calc());
    const schedule = now().program;
    if (schedule)
      info.rows.unshift(
        '连续实验 · 第 ' +
          (1 + schedule.commands.filter((c) => c.at < now().frame).length) +
          ' / ' +
          (1 + schedule.commands.length) +
          ' 阶段 · ' +
          now().frame +
          ' / ' +
          schedule.end +
          ' 步',
      );
    const reading = LiveBuilder.describe(tape);
    if (reading) info.rows.unshift(reading);
    const status = playing ? '实时实验总结' : '实验总结';
    const box = $('summary');
    if (box) {
      box.innerHTML =
        section(
          `${status} · ${D.timeLabel(now())}`,
          `<p>初态　${safe(info.initial)}</p><p>当前　${safe(info.current)}</p>`,
        ) +
        section('干预与观察', info.rows.map((row) => `<p>${safe(row)}</p>`).join('')) +
        '<p>基于本次模拟数据自动汇总。拖出组分属于手动干预，内部运动采用简化模型。</p>';
    }
    if (!playing && now().frame > 0) {
      set($('pause-text'), info.rows[0]);
      $('pause-summary').hidden = false;
    } else $('pause-summary').hidden = true;
  }
  $('see-summary').onclick = () => {
    panel = 'summary';
    detail();
    readings();
  };
  function readings() {
    if (panel === 'summary' || !playing) updateSummary();
    else $('pause-summary').hidden = true;
    if (panel === 'summary') return;
    if (panel === 'discovery') return discovery.refresh();
    if (panelUpdate) return panelUpdate();
    if (panel === 'measure') return refreshMeasure?.();
    if (panel === 'controls') {
      desk.refresh();
      opt.peer = desk.optPeer();
      return;
    }
    const w = now(),
      o = cur(),
      target = $('reading');
    if (panel === 'link') {
      rulesList();
      return;
    }
    if (panel === 'object') editor.read(o, opt.particle);
    if (!target || !o) return;
    const parts = $('components');
    if (parts && D.scale.composite(o)) {
      parts.innerHTML = D.scale
        .components(o)
        .map(
          ({ p, e, distance }) =>
            `<div class="ws-row"><span class="ws-pair"><b>p⁺ ${safe(p.uid)}</b> · <b>e⁻ ${safe(e.uid)}</b></span><b>${fmt(distance, 4)} Å</b></div>`,
        )
        .join('');
    }

    for (const el of $('detail').querySelectorAll('[data-attr]')) {
      if (document.activeElement === el || document.activeElement?.type === 'range') continue;
      const value = el.dataset.attr === 'massScale' ? D.mass(o) : o[el.dataset.attr];
      if (el.type === 'checkbox') el.checked = value;
      else if (typeof value === 'number' && el.value !== fmt(value, 4)) el.value = fmt(value, 4);
      else if (el.tagName === 'SELECT') el.value = value;
    }
    if ($('motion') && o.k === 'm') {
      const info = D.molecule(o, w.rules.strength);
      $('motion').innerHTML = [
        ['键长', fmt(o.bond, 4) + ' Å'],
        ['伸缩速度', fmt(o.rv, 4) + ' Å/fs'],
        ['角速度', fmt(info.omega, 4) + ' rad/fs'],
        [info.force >= 0 ? '吸引力' : '排斥力', fmt(Math.abs(info.force), 4) + ' eV/Å'],
        ['相对能量', fmt(info.energy, 4) + ' eV'],
      ]
        .map(([name, v]) => `<div class="ws-row"><span>${name}</span><b>${v}</b></div>`)
        .join('');
    }

    const g = D.gauge(w, o.id),
      rows = [];
    let note = '';
    if (o.k === 'meter') {
      const [name, unit] = D.meter.channels[o.channel];
      rows.push(
        [
          name,
          o.samples && D.meter.read(w, o) != null ? fmt(o.reading, 5) + ' ' + unit : '等待有效读数',
        ],
        ['已采样', o.samples + ' 次'],
        ['越过阈值', o.crossings + ' 次'],
      );
    }
    if (D.mobile(o)) {
      rows.push(['速率', fmt(P.norm(D.vel(o))) + (D.macro.isBody(o) ? ' m/s' : ' Å/fs')]);
      if (D.macro.isBody(o)) {
        const r = D.macro.read(w.macro, o, w);
        rows.push(
          ['质量', fmt(o.massKg) + ' kg'],
          ['重力大小', fmt(P.norm(r.weight)) + ' N'],
          ['自由加速度', fmt(P.norm(r.acceleration)) + ' m/s²'],
          ['动量大小', fmt(P.norm(r.momentum)) + ' kg·m/s'],
          ['机械能', fmt(r.energy) + ' J'],
        );
        if (o.stepReading) {
          const s = o.stepReading;
          rows.push(
            ['平均法向力大小', fmt(P.norm(s.meanNormal)) + ' N'],
            ['平均切向力大小', fmt(P.norm(s.meanTangent)) + ' N'],
            ['实算加速度大小', fmt(P.norm(s.actualAcceleration)) + ' m/s²'],
          );
          note = '接触力与加速度按最近 0.05 s 的运动计算。';
        }
      }
      if (o.k === 'p' || o.k === 'e')
        rows.push(['粒子编号', D.scale.identity(o)], ['电荷', D.charge(o) + ' e']);
      if (D.macro.isBall(o) && w.macro?.fluid) {
        rows.push(
          ['浸没体积', fmt(D.macro.immersion(w.macro, o) * 100) + ' %'],
          ['浮力', fmt(P.norm(D.macro.buoyancy(w.macro, o))) + ' N'],
        );
      }
      if (D.macro.isBall(o) && o.tempK != null)
        rows.push(['球温', fmt(o.tempK) + ' K'], ['累计吸热', fmt(o.bathHeat || 0) + ' J']);
      if (o.k === 'ion' || o.k === 'neutron' || D.chemistry.isAtom(o)) {
        const inv = D.matter.inventory(o),
          shells = D.matter.levels(inv.electrons);
        rows.push(
          ['质子 / 中子 / 电子', [inv.protons, inv.neutrons, inv.electrons].join(' / ')],
          ['净电荷', D.charge(o) + ' e'],
        );
        if (o.k !== 'neutron')
          rows.push(['孤立态占据近似', shells.orbitals], ['K / L 层', shells.K + ' / ' + shells.L]);
        if (o.k === 'neutron') note = '中子参与运动和有效硬球散射。未模拟核反应。';
        if (o.k === 'ion') note = '核组成由输入确定。正离子可俘获电子，按有效质量与净电荷受力。';
        if (w.rules.polarize && D.chemistry.isAtom(o)) {
          const f = D.inspectChem(w).polarization;
          if (f?.charge.has(o.id))
            rows.push(
              ['键场部分电荷', fmt(f.charge.get(o.id)) + ' e'],
              ['体系诱导偶极', fmt(P.norm(f.induced)) + ' e·Å'],
            );
        }
      }
      if (g?.b) {
        rows.push([
          '至 ' + D.symbols[g.b.k] + ' ' + A.identity(g.b),
          fmt(g.r) + (D.macro.isBody(o) ? ' m' : ' Å'),
        ]);
        if (g.blocked) note = '两者之间有隔离平面。';
        else if (g.atomic && !D.permitted(w, o, g.b)) note = '当前配对设置不允许这两颗粒子束缚。';
        else if (g.chemical) {
          rows.push(
            ['相对能量', fmt(g.energy) + ' eV'],
            [g.linked ? '已成键' : '束缚计时', fmt(g.time) + ' fs'],
          );
          note = '在分子面板查看价态、伸缩速度、键角和参考偏差。';
        } else if (g.atomic || g.pair) {
          rows.push(
            ['相对能量', fmt(g.energy) + ' eV'],
            ['满足条件', fmt(g.time) + ' / ' + (g.atomic ? 0.5 : 8) + ' fs'],
          );
          note = g.atomic
            ? '俘获要求 r < 0.76 Å，E < −0.4 eV，开启耗散。'
            : '束缚要求 r < 1.9 Å 且 E < −0.01 eV。';
        }
      }
      if (o.k === 'm') {
        rows.push(['当前键长', fmt(o.bond, 4) + ' Å']);
        note = '可添加光源照射，或把气室移到分子附近取样。';
      } else if (o.k === 'h' && !g?.pair && !g?.chemical)
        note = '再放入一颗 H，调节两者的速度和间距。';
      if (o.custom) note += ' 自定义样本，现实身份待核对。';
    } else if (o.k === 'timer') {
      rows.push(['过门次数', o.hits + ' 次']);
      const p = o.latest;
      if (p) {
        rows.push(
          ['最近过门', '球 ' + p.id + ' · ' + fmt(p.seconds, 6) + ' s'],
          ['过门速率', fmt(p.speed, 5) + ' m/s'],
        );
        if (p.interval)
          rows.push(
            ['双门用时', fmt(p.interval, 6) + ' s'],
            ['平均速度大小', fmt(p.displacementRate, 5) + ' m/s'],
          );
      }
    } else if (o.k === 'probe') {
      rows.push(
        ['进入次数', o.hits + ' 次'],
        ['范围内', o.inside.length + ' 件'],
        ['最近入射速率', fmt(o.lastSpeed) + (o.siSpeed ? ' m/s' : ' Å/fs')],
      );
    } else if (o.k === 'gate') {
      const blocked = w.bodies.filter(
        (b) => b.k === 'beam' && D.ray(w, b).at(-1)?.target === o,
      ).length;
      rows.push(['遮挡光束', blocked + ' 束']);
    } else if (o.k === 'beam') {
      const beam = D.ray(w, o),
        hit = beam.at(-1)?.target;
      rows.push(
        ['当前命中', hit ? D.labels[hit.k] + ' ' + hit.id : o.on ? '未命中' : '已关闭'],
        ['反射次数', Math.max(0, beam.length - 1)],
      );
    } else if (o.k === 'screen') rows.push(['收到脉冲', o.hits + ' 次']);
    else if (o.k === 'board') {
      rows.push(
        ['长 × 宽 × 厚', [o.length, o.width, o.thickness].map((x) => fmt(x, 3)).join(' × ') + ' m'],
        ['撞击次数', o.impacts || 0],
      );
      note = '有限范围支撑宏观运动体，板端外可以自由下落。';
    } else if (o.k === 'plane') {
      const n = P.basis(o).n;
      rows.push(['法向量', [n.x, n.y, n.z].map((x) => fmt(x, 2)).join(' / ')]);
      note = '网格标记所在平面，作用范围无限。';
    } else if (o.k === 'cell') {
      const a = D.gas(o);
      rows.push(
        ['气相容积', fmt(o.volume) + ' L'],
        [o.spectralGas ? '气体压强' : '氢分压', fmt(a.pressure) + ' kPa'],
        ['余气量', fmt(a.gas, 5) + ' mmol'],
        ['溶解量', fmt(a.liquid, 5) + ' mmol'],
      );
      const available = w.bodies.filter((b) => b.k === 'm'),
        key = o.feed + '|' + available.map((m) => m.id).join(',');
      const box = $('fill');
      if (box.dataset.key !== key) {
        box.dataset.key = key;
        box.innerHTML = o.feed
          ? `<p>${o.spectralGas ? LiveChemistryLab.sub(D.chemistry.Nu.sampleName(o.spectralGas)) + ' · ' + LiveThermalBridge.sourceName(o.spectralGas) + '频谱' : o.recipe ? '已放入气样配方' : '已引用 H₂ ' + o.feed}${o.custom ? ' · 自定义' : ''}</p><button class="ws-wide" id="ws-emptycell">移除气样</button>`
          : available
              .map(
                (m) =>
                  `<button class="ws-wide" data-feed="${m.id}">引用 H₂ ${m.id} 的配方</button>`,
              )
              .join('') || '<p>尚无氢分子</p>';
        if ($('emptycell'))
          $('emptycell').onclick = () =>
            changed('移除气样', (w) => D.emptyCell(w, D.byId(w, o.id)));
        box
          .querySelectorAll('[data-feed]')
          .forEach(
            (b) =>
              (b.onclick = () =>
                changed('指定气样', (w) => D.fill(w, D.byId(w, o.id), D.byId(w, +b.dataset.feed)))),
          );
      }
      $('keep').disabled = !o.feed || !!o.spectralGas;
    }
    const html =
      rows
        .map(
          ([label, v]) => `<div class="ws-row"><span>${safe(label)}</span><b>${safe(v)}</b></div>`,
        )
        .join('') + (note ? `<p>${note}</p>` : '');
    if (target.innerHTML !== html) target.innerHTML = html;
  }

  function monitor() {
    const w = now(),
      sel = cur(),
      g = sel && D.gauge(w, sel.id);
    const connected =
      sel &&
      (w.rods?.some((s) => s.a === sel.id || s.b === sel.id) ||
        w.hinges?.some((s) => s.a === sel.id || s.b === sel.id) ||
        forecast?.target === sel.id);
    const selectedPair = opt.bondId?.split('/').map(Number);
    const partner =
      sel?.k === 'm' || connected
        ? undefined
        : selectedPair?.includes(sel?.id)
          ? selectedPair.find((id) => id !== sel.id)
          : g?.b?.id;
    const active = A.find(w, opt.particle);
    const internal = (opt.level === 'micro' || active?.partner) && D.scale.composite(sel);
    const siteIndex = internal && active?.index >= 0 ? active.index : 0;
    const label =
      sel?.k === 'meter'
        ? D.meter.channels[sel.channel][0]
        : internal
          ? sel.k === 'm'
            ? siteIndex === 1
              ? '第二对 p⁺–e⁻ 间距'
              : '第一对 p⁺–e⁻ 间距'
            : 'p⁺–e⁻ 间距'
          : sel?.k === 'cell'
            ? sel.spectralGas
              ? '气体压强'
              : '氢分压'
            : partner
              ? '两物体间距'
              : sel?.k === 'm'
                ? '键长'
                : sel?.k === 'timer'
                  ? '过门次数'
                  : sel?.k === 'probe'
                    ? '进入次数'
                    : sel?.k === 'screen'
                      ? '脉冲计数'
                      : sel && D.mobile(sel)
                        ? '速率'
                        : '活动物体';
    const unit =
      sel?.k === 'meter'
        ? ' ' + D.meter.channels[sel.channel][1]
        : D.macro.isBody(sel)
          ? partner
            ? ' m'
            : ' m/s'
          : internal
            ? ' Å'
            : sel?.k === 'cell'
              ? ' kPa'
              : partner || sel?.k === 'm'
                ? ' Å'
                : ['timer', 'probe', 'screen'].includes(sel?.k)
                  ? ' 次'
                  : sel && D.mobile(sel)
                    ? ' Å/fs'
                    : ' 件';
    function series(s) {
      if (!sel) return s.bodies.filter(D.mobile).length;
      const a = D.byId(s, sel.id),
        b = D.byId(s, partner);
      if (!a) return null;
      if (internal) return P.norm(D.scale.sites(a)[siteIndex].r);
      if (a.k === 'cell') return D.gas(a).pressure;
      if (a.k === 'meter')
        return a.channel === sel.channel && a.subject === sel.subject ? (a.reading ?? null) : null;
      if (partner) return b ? P.norm(P.diff(a, b)) : null;
      if (a.k === 'm') return a.bond;
      if (['screen', 'timer', 'probe'].includes(a.k)) return a.hits;
      if (D.mobile(a)) return P.norm(D.vel(a));
      return s.bodies.filter(D.mobile).length;
    }
    const chartTime = D.observationClock(w, sel);
    set($('trace-title'), label + (chartTime.relative ? ' · 装缸后' : ''));
    set($('meter'), fmt(series(w), 4) + unit);
    const end = w.frame,
      start = Math.max(chartTime.origin, end - 180),
      future = forecast && end >= forecast.first && end <= forecast.last;
    const a = tape.states.slice(start, end + 1).map(series);
    const b = future
      ? forecast.states
          .slice(Math.max(0, start - forecast.first), end - forecast.first + 1)
          .map(series)
      : [];
    const vals = [...a, ...b].filter(Number.isFinite);
    const max = vals.length ? Math.max(...vals) : 1,
      min = vals.length ? Math.min(...vals) : 0;
    const span = Math.max(max - min, unit === ' Å' ? 0.01 : 0.0001);
    const hi = (max + min + span) / 2;
    const c = $('scope'),
      W = c.clientWidth,
      H = c.clientHeight,
      ctx = c.getContext('2d');
    if (!W || !H) return;
    if (c.width !== W * 2 || c.height !== H * 2) {
      c.width = W * 2;
      c.height = H * 2;
    }
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#253746';
    for (let i = 0; i <= 3; i++) ctx.fillRect(0, 6 + ((H - 25) * i) / 3, W, 1);
    const x = (i) => 3 + ((W - 12) * i) / Math.max(chartTime.relative ? 1 : 60, a.length - 1),
      y = (v) => 7 + ((hi - v) / span) * (H - 27);
    for (const [arr, color] of [
      [a, '#65e4c1'],
      [b, '#d6acff'],
    ]) {
      ctx.beginPath();
      ctx.lineWidth = arr === a ? 1.8 : 1.25;
      ctx.strokeStyle = color;
      ctx.setLineDash(arr === a ? [] : [4, 5]);
      let ok = false;
      arr.forEach((v, j) => {
        if (v === null) {
          ok = false;
          return;
        }
        ctx[ok ? 'lineTo' : 'moveTo'](x(j + a.length - arr.length), y(v));
        ok = true;
      });
      ctx.stroke();
    }
    ctx.fillStyle = '#91f5d7';
    ctx.beginPath();
    ctx.arc(x(a.length - 1), y(a.at(-1)), 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#8397aa';
    ctx.font = '10px Consolas';
    ctx.fillText(chartTime.label(start), 1, H - 3);
    ctx.textAlign = 'right';
    ctx.fillText(chartTime.label(end), W - 3, H - 3);
    ctx.textAlign = 'left';
  }
  function display() {
    cascade.sync();
    opt.observations =
      forecast?.type === 'chain' && pg().chain?.external ? cascade.calc()?.external : null;
    const p = pg(),
      w = now();
    const selectedClock = D.observationClock(w, cur());
    const latestCell = w.bodies.findLast((o) => o.spectralGas);
    const runClock = selectedClock.relative
      ? selectedClock
      : latestCell && D.observationClock(w, latestCell);
    set(
      $('time'),
      (runClock ? '装缸后 ' + runClock.label(w.frame) : D.timeLabel(w)) +
        (w.macro && w.bodies.some((o) => D.mobile(o) && !D.macro.isBody(o))
          ? ' · ' + D.timeLabel({}, w.frame)
          : ''),
    );
    const logTime = D.eventClock(p, w);
    set(
      $('log-clock'),
      logTime.origin != null ? '秒从首次装缸起算' : runClock ? '页时钟 · 点击回看' : '点击回看',
    );
    $('time').title = runClock
      ? (selectedClock.relative ? '所选气缸' : '最近一次装缸') +
        '起算。当前世界宏观时刻 ' +
        D.timeLabel(w)
      : '';
    const ball = D.macro.isBody(cur()) ? cur() : null;
    if (!ball || (opt.follow === 'loads' && !ball.batch)) opt.follow = false;
    set($('follow'), opt.follow === 'loads' ? '载荷同框' : '跟随物体');
    $('scale').hidden =
      !!ball || (!!w.macro && !w.bodies.some((o) => D.mobile(o) && !D.macro.isBody(o)));
    $('motion-info').hidden = !ball;
    $('follow').setAttribute('aria-pressed', String(!!opt.follow));
    if (ball) set($('height'), 'Z ' + fmt(ball.z, 2) + ' m');
    $('step').title = '计算下一步 ' + D.timeLabel(w, 1);
    $('predict').title = pg().chain
      ? '切换多体预测轨迹'
      : ['transducer', 'cascade', 'fall'].includes(pg().macroStarter)
        ? '按面板设置冻结轨迹'
        : '推演未来 ' + D.timeLabel(w, 400);
    for (const id of ['step', 'predict'])
      if ($(id).getAttribute('aria-label') !== $(id).title)
        $(id).setAttribute('aria-label', $(id).title);
    set(
      $('live-status'),
      (playing ? '实时计算' : w.frame < p.end ? '历史状态' : '暂停计算') +
        '　' +
        w.frame.toLocaleString('zh-CN') +
        ' 步　·　' +
        w.bodies.length +
        ' 个对象',
    );
    set($('runstate'), playing ? '实时推演' : w.frame < p.end ? '历史帧' : '已暂停');
    $('runstate').dataset.playing = playing;
    const counts = {};
    for (const b of w.bodies) {
      if (opt.level === 'micro' && D.scale.composite(b)) {
        const n = D.scale.sites(b).length;
        for (const k of ['p', 'e']) counts[k] = (counts[k] || 0) + n;
      } else {
        const name = b.nuclide ? D.chemistry.Nu.symbol(b) + (b.k === 'p' ? '⁺' : '') : b.k;
        counts[name] = (counts[name] || 0) + 1;
      }
    }
    set(
      $('pop'),
      Object.entries(counts)
        .map(([k, n]) => (D.symbols[k] ?? k) + ' × ' + n)
        .join('   '),
    );
    $('end').textContent = D.timeLabel(w, p.end);
    $('scrub').max = p.end || 1;
    $('scrub').value = w.frame;
    $('scrub').disabled = !p.end;
    $('scrub').style.setProperty('--frac', (w.frame / (p.end || 1)) * 100 + '%');
    $('empty').hidden = !!w.bodies.length || !!opt.trial?.length;
    set(
      $('hint'),
      opt.tool === 'cursor'
        ? '点击视口设置放置点'
        : w.frame < p.end
          ? '从此帧继续会重新计算 · 可先复制页'
          : opt.cursor
            ? '放置点已设置 · Esc 取消'
            : moved
              ? playing
                ? '正在拖动 · 其他对象继续推演'
                : '正在编辑暂停帧'
              : opt.trial
                ? '琥珀虚线 · 输入预演'
                : opt.particle && (panel === 'object' || panel === 'controls')
                  ? 'Shift 点异号粒子选目标 · 右侧应用'
                  : D.scale.composite(cur())
                    ? opt.level === 'atom' && cur().k === 'h'
                      ? '拖动 H · Alt 升降'
                      : '拖组分取出 · Ctrl 拖整体 · Alt 升降'
                    : playing
                      ? '拖动物体 · Alt 升降 · 空格暂停'
                      : '拖动物体 · Alt 升降 · 空格继续',
    );
    const events = w.events.slice(-50),
      latest = events.at(-1);
    const key = [
      p.edits.length,
      w.frame === 0,
      latest?.frame,
      latest?.type,
      logTime.origin,
      latest?.text,
      events.length,
    ].join('|');
    if (traces !== key) {
      traces = key;
      const rows = events
        .map((e) => [e.frame, e.text, e.type, e.seconds])
        .concat(
          p.edits
            .filter((e) => e.state.frame > 0 && e.state.frame <= w.frame)
            .map((e) => [e.state.frame, e.action, 'edit']),
        )
        .sort((a, b) => b[0] - a[0] || (b[3] ?? Infinity) - (a[3] ?? Infinity));
      $('log').innerHTML =
        rows
          .slice(0, 32)
          .map(
            ([n, text, kind, seconds]) =>
              `<button data-moment="${n}" data-kind="${safe(kind)}"><b>${logTime.stamp(kind, n, seconds)}</b>${safe(text)}</button>`,
          )
          .join('') || '<p>碰撞、生成物与干预会记录在这里。</p>';
      $('log')
        .querySelectorAll('button')
        .forEach((b) => (b.onclick = () => seek(+b.dataset.moment)));
      $('ticks').innerHTML = rows
        .slice(0, 48)
        .map(
          ([n, text]) => `<i title="${safe(text)}" style="left:${(100 * n) / (p.end || 1)}%"></i>`,
        )
        .join('');
    }
    for (const i of $('ticks').children)
      if (!i.dataset.frame && p.end)
        i.dataset.frame = String(Math.round((parseFloat(i.style.left) / 100) * p.end));
    for (const i of $('ticks').children)
      i.style.left = (+i.dataset.frame * 100) / (p.end || 1) + '%';
    const probe = N.verification(tape);
    $('ahead').hidden = !forecast && !probe;
    $('ahead').classList.toggle('lc-preview', forecast?.type === 'chain');
    if (probe && !forecast) set($('ahead'), N.probeText(probe));
    $('predict').setAttribute('aria-pressed', String(!!forecast));
    if (forecast) {
      const cmp = N.compare(w, forecast),
        last = forecast.states.at(-1),
        out = {};
      for (const b of last.bodies.filter(D.mobile)) out[b.k] = (out[b.k] || 0) + 1;
      const err = !cmp
        ? '预测区间以外'
        : cmp.diverged
          ? '预测与当前组成不同'
          : cmp.mae == null
            ? '仅环境推演'
            : (cmp.unit ? '位置偏差 ' : '位置平均差 ') + fmt(cmp.mae, 5) + (cmp.unit || ' Å');
      set(
        $('ahead'),
        forecast.type === 'chain'
          ? '预测 ' +
              forecast.target +
              ' · ' +
              (cmp?.mae != null ? '偏差 ' + LiveChainEvidence.distance(cmp.mae) : err)
          : forecast.target
            ? `学习预测 · 物体 ${forecast.target} · ${forecast.model}\n${err}`
            : `虚线 · ${D.timeLabel(w, forecast.last)} 预测　${Object.entries(out)
                .map(([k, v]) => D.symbols[k] + ' × ' + v)
                .join('  ')}\n${err}　·　H–H 用 RBF，其余沿用规则`,
      );
    }
    tree();
    readings();
    monitor();
  }
  function refresh(keepPanel = false) {
    updateHistory();
    if (keepPanel !== true) detail();
    display();
    view.draw(tape, forecast, pg().selected, opt);
  }
  function syncTracked() {
    if (!opt.particle) return;
    const item = A.find(now(), opt.particle);
    if (!item) {
      track(null);
      return;
    }
    pg().selected = item.host.id;
  }
  function followSelection(id) {
    const w = now();
    if (D.byId(w, id) || !id) return;
    const ev = D.frameEvents(w);
    const event = ev.find((e) => e.parents?.includes(id) || (e.type === 'break' && e.id === id));
    pg().selected = event?.children?.[0] || event?.id || w.bodies[0]?.id || 0;
    syncTracked();
    if (['object', 'edit', 'balance'].includes(panel)) detail();
  }
  function advance() {
    if (pg().frame < pg().end) {
      pushUndo();
      tape.branch();
      updateHistory();
      traces = '';
    }
    const frameAudit = desk.observeStart();
    tape.advance(archive, frameAudit?.trace);
    desk.observeEnd(frameAudit);
    discovery.observeStep();
    const w = now(),
      ev = D.frameEvents(w);
    followSelection(pg().selected);
    if (ev.length) {
      if (ev.some((e) => e.type === 'bond')) chemView.capture(ev);
      if (ev.some((e) => e.product)) {
        library();
        const made = ev.filter((e) => e.product);
        if (made.every((e) => record(e.product)))
          flash(
            opt.level === 'micro' && made.every((e) => e.type === 'h')
              ? '质子与电子已束缚 · 已存样本库 · 按 L 看原子'
              : made.map((e) => e.text).join('　') + ' · 已存样本库',
          );
      }
      if (ev.some((e) => e.product || e.type === 'break')) {
        if (['link', 'edit', 'balance'].includes(panel)) detail();
        else if (panel === 'object') $('partner')?.dispatchEvent(new Event('partners-changed'));
      }
      if (ev.length) persist();
    }
    const stepNotice = D.frameEvents(w).find((x) => x.type === 'stage');
    if (stepNotice) flash(stepNotice.text);
    if (w.stop && w.program && w.frame === w.program.end)
      flash('已完成 ' + (w.program.commands.length + 1) + ' 阶段连续积分。可回溯、干预或继续演算');
    else if (w.stop && pg().setup && w.frame === pg().setup.values.steps) {
      flash(
        LiveBuilder.describe(tape) || '已在第 ' + w.frame + ' 步暂停，可查看实验总结或继续计算',
      );
    } else if (
      w.stop &&
      panel === 'chemistry' &&
      w.triggers.some((t) => t.action === 'pause' && t.when === 'clock' && t.at === w.frame)
    )
      flash(
        '已在第 ' +
          w.frame +
          ' 步暂停 · ' +
          (w.chem?.drive
            ? '可以导出受力轨迹 CSV，或调整外场继续计算'
            : pg().isotopeStudy
              ? w.bodies.some((o) => o.spectralGas?.isotopeArm)
                ? '可查看双缸差值与峰值'
                : pg().isotopeStudy.calibration
                  ? pg().isotopeStudy.revealed
                    ? '可查看热容贡献或装双缸'
                    : '点「揭示参考值」核对校准效果'
                  : '可检验双样本波数和热容'
              : pg().structureTab === 'isotope'
                ? document.querySelector('[data-x="fitSource"]')?.value === 'transfer'
                  ? document.querySelector('[data-x="txSpin"]')?.value
                    ? '点「计算电子态并运行」看自旋、键角和电响应'
                    : '点「新页学习并推演」比较原参数与跨物质预测'
                  : '可逐个换质量或点「新页校准并运行」'
                : w.chem?.gauge
                  ? '可对比瞬时应力与线性估计'
                  : w.bodies.some((o) => o.spectralGas)
                    ? '可查看气缸温度与做功'
                    : pg().macroStarter === 'dihydrogen'
                      ? '可切换价电子轨道或测算振动'
                      : w.chem?.reaction
                        ? '可核对换键记录或修改速度'
                        : '可先预测，再施加拉伸'),
      );
    if (w.stop || w.frame === pg().impact?.run?.last || w.frame === LiveChain.end(pg().chain)) {
      pause();
      persist();
    }
  }
  function control() {
    if (playing) {
      pause();
      persist();
    } else if (!now().bodies.length) {
      flash('先放入对象');
      return;
    } else {
      playing = true;
      opt.playing = true;
      elapsed = 0;
      frameAt = performance.now();
      stateButton();
    }
    display();
  }
  function seek(n) {
    pause();
    tape.seek(n);
    syncTracked();
    followSelection(pg().selected);
    traces = '';
    refresh();
    persist();
  }
  function tick(time) {
    if (hidden) return;
    if (playing) {
      elapsed += Math.min(100, time - frameAt) * 0.02 * Number($('speed').value);
      const n = Math.floor(elapsed);
      for (let i = 0; i < n && playing; i++) {
        advance();
        elapsed = Math.max(0, elapsed - 1);
      }
      if (n) {
        display();
        if (now().frame % 30 < n || !playing) persist();
      }
    }
    frameAt = time;
    view.navigate(time);
    opt.fraction = elapsed;
    desk.step();
    if (panel === 'controls') opt.peer = desk.optPeer();
    view.draw(tape, forecast, pg().selected, opt, time);
    loop = requestAnimationFrame(tick);
  }
  function toolMode() {
    for (const b of root.querySelectorAll('[data-pointer]'))
      b.setAttribute('aria-pressed', b.dataset.pointer === opt.tool);
    for (const k of ['labels', 'grid', 'trails']) $(k).setAttribute('aria-pressed', opt[k]);
    if (!loading) display();
  }

  function pageDialog(deleteTarget = null) {
    const box = $('dialog');
    if (box.open || moved) return;
    const current = pg(),
      wasPlaying = playing;
    const target = deleteTarget || current;
    const deleting = !!deleteTarget;
    const field = box.querySelector('input');
    const info = $('dialog-info');
    pause();
    desk.holdAuto(true);
    box.classList.toggle('ws-delete', deleting);
    $('dialog-title').textContent = deleting ? '删除「' + target.name + '」？' : '重命名场景';
    info.hidden = !deleting;
    info.textContent = deleting
      ? [
          '将移除第 ' +
            (pages.indexOf(target) + 1) +
            ' 页的场景和时间轴（' +
            D.timeLabel(target.edits.at(-1).state, target.end) +
            '）。样本库和其他页面不受影响。',
          pages.length === 1 ? '删除后将新建一个空白页。' : '',
          '刷新或再次删除前，可在「研究工具」恢复此页。',
        ].join('')
      : '';
    field.hidden = deleting;
    field.required = !deleting;
    field.value = target.name;
    box.querySelector('[value="ok"]').textContent = deleting ? '删除此页' : '保存名称';
    box.returnValue = '';
    box.onclose = async () => {
      box.onclose = null;
      let deleted = false;
      if (box.returnValue === 'ok' && pages.includes(target)) {
        if (deleting) {
          const result = N.removePage(pages, index, target, nextName);
          if (current === target && N.pending(result.pages[result.index])) {
            const problem = await verifyStudy(result.pages[result.index]);
            if (problem) result.index = readyIndex(result.pages);
          }
          pages = result.pages;
          index = result.index;
          removedPage = result.removed;
          deleted = true;
        } else if (field.value.trim()) {
          target.name = field.value.trim();
        }
      }
      if (pg() !== current) open(index);
      else {
        if (wasPlaying && !playing && !hidden) control();
        if (box.returnValue === 'ok') pageHeader();
        persist();
      }
      desk.holdAuto(false);
      if (deleted)
        flash(
          failed
            ? '本次删除未保存，请检查浏览器存储'
            : '已删除「' + target.name + '」 · 可在研究工具中恢复',
        );
    };
    box.showModal();
    if (deleting) $('dialog-cancel').focus();
    else field.select();
  }
  const rename = () => pageDialog();
  $('dialog-cancel').onclick = () => $('dialog').close('cancel');
  $('rename').onclick = rename;
  $('close').onclick = () => pageDialog(pg());
  $('restore-page').onclick = () => {
    if (!removedPage || moved) return;
    $('menu').hidden = true;
    const restored = N.restorePage(pages, removedPage);
    pages = restored.pages;
    index = pages.indexOf(tape.page);
    removedPage = null;
    // Show the recovered frame before resuming any simulation.
    pages[restored.index].running = false;
    const title = pages[restored.index].name;
    pageHeader();
    persist();
    selectPage(restored.index);
    flash(failed ? '已恢复到当前会话，请导出备份' : '已恢复「' + title + '」及时间轴');
  };
  function showSuggestions(show) {
    $('trials').hidden = !show;
    $('recommend').setAttribute('aria-expanded', String(show));
  }
  function startExperiment(key, run, variant = null, pauseAt = 0) {
    const [label, make] = starters[key];
    $('menu').hidden = true;
    showSuggestions(false);
    if (!root.classList.contains('wc-split')) $('dock').click();
    pause();
    persist();
    const p = N.page(
      nextName() + ' · ' + label + (variant ? '复验' : ''),
      variant?.w || (isChemScene(key) ? make(pauseAt) : make()),
    );
    p.macroStarter = key;
    if (isChemScene(key)) {
      p.level = 'atom';
      p.running = run && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      p.rate = 1;
    }
    if (key === 'exchange') p.selected = 2;
    if (key === 'fall') {
      p.running = false;
      p.rate = 0.25;
      p.selected = 1;
    }
    if (key === 'transducer') {
      p.running = false;
      p.rate = 2;
      p.selected = 6;
    }
    if (key === 'cascade') {
      p.running = false;
      p.rate = 0.5;
      p.selected = 5;
    }
    if (key === 'piston') p.selected = p.edits[0].state.bodies.find((o) => o.k === 'cell').id;
    if (key === 'cart') {
      const load = p.edits[0].state.bodies.find((o) => o.cartPart === 'load');
      if (load) p.selected = load.id;
    }
    if (variant?.study?.format === LiveIsotope.format) {
      p.isotopeStudy = variant.study;
      if (variant.prepared?.electronic && variant.prepared.study === variant.study)
        LiveIsotope.bindPage(p, variant.prepared);
      p.rate = 2;
      p.structureTab = 'isotope';
      p.selected = variant.selected;
      p.name = p.name.split(' · ')[0] + ' · ' + variant.name;
      const dx = Math.max(...variant.w.bodies.map((o) => Math.abs(o.x)));
      const dz = Math.max(...variant.w.bodies.map((o) => Math.abs(o.z - 1.4)));
      p.camera = {
        ...view.init(),
        yaw: 0.05,
        pitch: 0.34,
        zoom: Math.min(1.6, 4.35 / (dx + 0.4), 2.3 / (dz + 0.8)),
        center: P.V(0, 0, 1.4),
      };
    }
    if (variant) {
      p.edits[0].action = (variant.custom ? '条件复验 · ' : '单变量复验 · ') + variant.name;
      p.compareName = pg().name;
    }
    opt.trails = true;
    toolMode();
    newPage(p);
    if (isChemScene(key) || ['cascade', 'transducer', 'fall'].includes(key)) return;
    if ((run || key === 'timing') && key !== 'incline')
      root.querySelector('[data-prop="measure"]').click();
    if (run) control();
  }
  function retest(change) {
    startExperiment(pg().macroStarter, true, change);
  }
  for (const key of ['timing', 'macro', 'mass']) $(key).onclick = () => startExperiment(key, false);
  $('trials').innerHTML =
    '<div class="wm-title">在新页实时运行 <small>每件对象都能改动</small></div>' +
    Object.entries(tips)
      .map(
        ([key, note]) =>
          `<button data-trial="${key}">${ic('simulate')}<span>${starters[key][0]}<small>${note}</small></span></button>`,
      )
      .join('');
  $('recommend').onclick = () => showSuggestions($('trials').hidden);
  const builder = createLiveBuilder({
    host: root,
    safe,
    icon,
    downloadable,
    context: () => ({ world: now(), page: pg(), setup: pg().setup }),
    resume(state) {
      desk.holdAuto(false);
      if (state.playing && !hidden && !playing && pg() === state.page) control();
    },
    publish(added, run) {
      if (hidden || moved || recovering) throw Error('当前场景正忙，请稍后再试');
      if (!root.classList.contains('wc-split')) $('dock').click();
      const initial = pages.length;
      for (const p of added) {
        p.name = nextName() + ' · ' + p.name;
        p.running = run && !!p.edits[0].state.bodies.length;
      }
      if (added.length === 2) added[1].compareName = added[0].name;
      pause();
      persist();
      opt.trails = true;
      desk.holdAuto(false);
      pages.push(...added);
      open(initial);
      toolMode();
      if (failed) flash('本地存储不足，本次只保留在当前窗口，请导出');
      else if (added.length === 2) flash('已建 A、B 两页，可分别运行并核对读数');
    },
  });
  function openBuilder(entry) {
    if (!tape || moved || recovering || hidden || builder.active() || $('dialog').open) return;
    $('menu').hidden = true;
    showSuggestions(false);
    const state = { page: pg(), playing };
    view.finishInput();
    pause();
    desk.holdAuto(true);
    builder.open(state, entry);
  }
  $('build').onclick = () => openBuilder();
  for (const item of $('trials').querySelectorAll('[data-trial]'))
    item.onclick = () => startExperiment(item.dataset.trial, true);
  $('speed').onchange = () => {
    pg().rate = Number($('speed').value);
    persist();
  };
  $('new').onclick = () => newPage(N.page(nextName()));
  for (const [key, name, make, uid] of [
    ['spatial', '三维双氢', LiveControls.defaultScene, '2'],
    ['exchange', '竞争重配', LiveControls.exchangeScene, 'H1.1e'],
  ]) {
    $(key).onclick = () => {
      $('menu').hidden = true;
      const w = make(),
        p = N.page(nextName() + ' · ' + name, w);
      p.particle = uid;
      p.selected = A.find(w, uid).host.id;
      newPage(p);
    };
  }
  $('dock').onclick = () => {
    const split = root.classList.toggle('wc-split');
    $('dock').setAttribute('aria-pressed', String(split));
    $('dock').textContent = split ? '展开视口' : '控制面板';
    if (split) {
      panel = 'controls';
      detail();
      readings();
    }
    root.scrollIntoView({ block: 'start' });
  };
  $('fork').onclick = () => newPage(tape.fork(nextName() + ' · 副本'));
  $('undo').onclick = () => {
    if (!moved) restoreEdit(changes.go(pg()));
  };
  $('redo').onclick = () => {
    if (!moved) restoreEdit(changes.go(pg(), true));
  };
  $('import').onclick = () => {
    $('file').click();
  };
  $('file').onchange = async () => {
    const f = $('file').files[0];
    if (!f) return;
    try {
      if (f.size > 48000000) throw Error('场景文件超过 48 MB');
      const data = JSON.parse(await f.text());
      const p = N.restore(data, { deferElectronic: true });
      if (N.pending(p)) {
        const wasPlaying = playing;
        pause();
        desk.holdAuto(true);
        const message = await verifyStudy(p);
        desk.holdAuto(false);
        if (message) {
          if (wasPlaying && !playing && !hidden) control();
          flash(message);
          $('file').value = '';
          return;
        }
      }
      delete p.learningId;
      let imported = null,
        warning = '';
      if (data.learning)
        try {
          imported = LiveDiscovery.restore(data.learning);
        } catch {
          warning = '已导入场景，附带的学习数据未通过校验';
        }
      p.name = p.name.slice(0, 23) + ' · 导入';
      p.camera = null;
      newPage(p);
      if (imported) discovery.attach(imported);
      if (warning) flash(warning);
    } catch (e) {
      flash('导入失败 · ' + e.message);
    }
    $('file').value = '';
  };
  $('save').onclick = () => {
    persist();
    const packet = N.packet(tape, cascade.active || forecast);

    if (discovery.record()) packet.learning = discovery.record();
    downloadable('world-lab.scene.json', packet);
  };
  $('report').onclick = () => {
    const summary = N.summarize(tape, cascade.active || forecast, cascade.calc());
    const reading = LiveBuilder.describe(tape);
    if (reading) summary.rows.unshift(reading);
    const w = now(),
      n = w.frame,
      all = [];
    for (const s of tape.history(n)) all.push(...D.frameEvents(s));
    const logTime = D.eventClock(pg(), w);
    const report = [
      '# 世界实验室 · ' + pg().name.replace(/[<>[\]`!]/g, ''),
      '',
      `截至 ${logTime.origin != null ? D.timeLabel({}, n) + '，首次装缸后 ' + logTime.stamp('edit', n) : D.timeLabel(w, n)}，当前有 ${w.bodies.length} 件对象。${w.macro ? `宏观运动体每帧 0.05 s，至少 12 个子步，弹簧连接可细分步长。重力向量 (${w.macro.gx}, ${w.macro.gy}, ${-w.macro.gravity}) m/s²，空气密度 ${w.macro.air} kg/m³。微观模型独立计时。` : ''}微观每帧 0.1 fs，内部步长 0.02 fs。`,
      '',
      '## 本次实验总结',
      '',
      '初态　' + summary.initial,
      '',
      '当前　' + summary.current,
      '',
      ...summary.rows.map((row) => '- ' + row),
      ...(w.springs || []).map(
        (s) =>
          `- 弹簧 ${s.a} ↔ ${s.b}，原长 ${s.length} m，刚度 ${s.stiffness} N/m，阻尼 ${s.damping} N·s/m`,
      ),
      ...D.macro.structure
        .inspect(w)
        .rows.map((s) => `- 定长杆 ${s.a} ↔ ${s.b}，杆长 ${s.length} m，偏差 ${s.error} m`),
      ...all
        .filter((e) => e.type === 'controls' && Array.isArray(e.changes))
        .flatMap((e) => [
          '',
          '### 控制面板 · ' + D.timeLabel(w, e.frame),
          '',
          ...e.changes
            .filter((c) => c && typeof c.label === 'string')
            .map((c) => '- ' + c.label + '　' + c.from + ' → ' + c.to + ' ' + (c.unit || '')),
          ...(Array.isArray(e.rows)
            ? e.rows
                .filter((r) => r?.data)
                .map((r) => '- 新增 ' + D.labels[r.k] + '　' + JSON.stringify(r.data))
            : []),
        ]),
      '',
      '## 现场记录',
      '',
      ...w.bodies.map(
        (o) =>
          `- ${D.labels[o.k]} ${A.identity(o)}　位置 (${[o.x, o.y, o.z].map((v) => fmt(v)).join(', ')}) ${D.isSI(w, o) ? 'm' : 'Å'}　${D.mobile(o) ? '速率 ' + fmt(P.norm(D.vel(o))) + (D.macro.isBody(o) ? ' m/s' : ' Å/fs') : ''}${D.macro.isBody(o) ? '　质量 ' + o.massKg + ' kg，' + (o.k === 'box' ? '长宽高 ' + [o.length, o.width, o.height].join(' × ') : '半径 ' + o.radius + (o.k === 'wheel' ? '，轮宽 ' + o.width : '')) + ' m，外力 (' + [o.fx, o.fy, o.fz].join(', ') + ') N，机械能 ' + fmt(D.macro.read(w.macro, o).energy) + ' J' : ''}${o.k === 'cell' ? '温度 ' + fmt(D.pneumatics.temperature(o)) + ' K，气体压强 ' + fmt(D.gas(o).pressure) + ' kPa，溶解量 ' + fmt(D.gas(o).liquid) + ' mmol' : ''}`,
      ),
      '',
      ...w.bodies
        .filter((o) => o.k === 'm')
        .map((o) => {
          const info = D.molecule(o, w.rules.strength);
          return `- H₂ ${o.id}　键长 ${fmt(o.bond, 5)} Å，伸缩速度 ${fmt(o.rv, 5)} Å/fs，角速度 ${fmt(info.omega, 5)} rad/fs，相对能量 ${fmt(info.energy, 5)} eV`;
        }),
      '## 逐粒子归属',
      '',
      `跨组电荷作用系数 ${w.rules.cross || 0}。吸引项按简化模型计算，不代表形成化学键。`,
      ...(pg().particle
        ? D.connections(w, pg().particle).map(
            (row) =>
              `- 粒子 ${pg().particle} 与 ${D.symbols[row.peer.k]} ${row.peer.uid}　间距 ${fmt(row.r, 4)} Å，吸引项 ${fmt(row.force, 6)} eV/Å。${row.reason}。`,
          )
        : []),
      '',
      ...A.list(w).map((p) => '- ' + N.describeParticle(w, p)),
      '',
      '## 编辑与事件',
      ...(logTime.origin != null
        ? ['微观事件用飞秒计时，宏观事件用秒计时，零点为第 ' + logTime.origin + ' 步首次装缸。']
        : []),
      '',
      ...pg()
        .edits.filter((e) => e.state.frame <= n)
        .map(
          (e) =>
            `- ${logTime.origin != null ? logTime.stamp('edit', e.state.frame) : D.timeLabel(e.state)}　${e.action}`,
        ),
      '',
      ...all.map(
        (e) =>
          `- ${logTime.stamp(e.type, e.frame, e.seconds)}　${e.text}${e.product ? '　连续 ' + fmt(e.time) + ' fs 达标，间距 ' + fmt(e.r, 5) + ' Å，相对能量 ' + fmt(e.energy, 5) + ' eV。' : ''}`,
      ),
      '',
      '## 分析',
      '',
      ...all
        .map(D.macro.coupling.impact)
        .filter(Boolean)
        .map(
          (e) =>
            `- ${fmt(e.seconds, 6)} s　${e.rows.map((p) => '球 ' + p.id).join(' ↔ ')}　${D.macro.coupling.explain(e)}`,
        ),
      ...all
        .filter((e) => e.product)
        .map((e) =>
          e.type === 'h'
            ? `- 在第 ${fmt(e.frame / 10)} fs，带相反电荷的两个粒子靠近并通过连续俘获判定。关闭俘获耗散后，可以从同一初态复验。`
            : `- 在第 ${fmt(e.frame / 10)} fs，两颗 H 连续 8 fs 满足间距及相对能量判据。检查隔离平面和耗散系数对结果的影响。`,
        ),
      ...w.bodies
        .filter((o) => o.k === 'cell' && o.feed)
        .map(
          (o) =>
            `- 气室 ${o.id} 指定 ${o.amount} mmol 气样，按当前有效容积 ${fmt(o.volume, 6)} L、${fmt(D.pneumatics.temperature(o), 5)} K 计算。${o.water ? '气液分配按亨利关系计算。' : '气体按理想气体方程计算。'}`,
        ),
      ...w.bodies
        .filter((o) => D.mobile(o))
        .map((o) => {
          const g = D.gauge(w, o.id);
          return g?.b && g.blocked
            ? `- ${D.labels[o.k]} ${A.identity(o)} 与 ${A.identity(g.b)} 被绝对平面隔开，跨面作用关闭。`
            : ' ';
        }),
      '',
      '## 适用范围',
      '',
      '电子俘获采用缩放质量和软化势，光致分解为能量阈值模型，气室引用宏观样品量。以上现象来自模拟，未经实物测量。',
    ];
    if (cascade.active) report.push('', LiveChainEvidence.markdown(cascade.calc(), cascade.active));
    else if (forecast) {
      const cmp = N.compare(w, forecast);
      report.push(
        '',
        (forecast.target
          ? `自由运动预测来自观测回归，目标 ${forecast.target}。`
          : `双氢预测使用离线训练的 RBF 力模型。其余项共享规则。`) +
          `${cmp?.mae != null ? '当前同身份物体的位置平均差 ' + fmt(cmp.mae, 6) + (cmp.unit || ' Å') + '。' : cmp?.diverged ? '预测与推演组成不同。' : '当前无可配对坐标。'}`,
      );
    }
    for (const o of w.bodies) {
      const r = record(o);
      if (r) report.push('', RealityScale.markdown(RealityScale.material(r, L.get)));
    }
    if (LiveBalance.eligible(w, cur()))
      report.push('', LiveBalance.markdown(tape, cur(), labEditor.localPeer()));
    if (pg().impact) report.push('', LiveImpact.markdown(tape));
    if (pg().probe)
      report.push('', '## 试样对应的冻结模型', '', LiveDiscovery.report(pg().probe.record));
    if (discovery.record()) report.push('', LiveDiscovery.report(discovery.record()));
    downloadable('world-lab.scene.md', report.join('\n'), 'text/markdown;charset=utf-8');
  };
  for (const [id, key] of [
    ['electron-ch2', 'methylene'],
    ['electron-n2', 'nitrogen'],
  ])
    $(id).onclick = () => {
      $('menu').hidden = true;
      newPage(responsePage(key));
    };
  $('cascade').onclick = () => {
    $('menu').hidden = true;
    if (!root.classList.contains('wc-split')) $('dock').click();
    labEditor.section('cascade');
  };
  $('menu-btn').onclick = () => {
    $('menu').hidden = !$('menu').hidden;
  };
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('#ws-menu,#ws-menu-btn')) $('menu').hidden = true;
    if (!e.target.closest('#ws-trials,#ws-recommend')) showSuggestions(false);
  });
  for (const b of root.querySelectorAll('[data-research]'))
    b.onclick = () => {
      $('menu').hidden = true;
      tab(b.dataset.research);
    };
  for (const b of root.querySelectorAll('[data-add]')) {
    b.onclick = () => insert(b.dataset.add);
    b.ondragstart = (e) => e.dataTransfer.setData('text/plain', b.dataset.add);
  }
  for (const b of root.querySelectorAll('[data-left]'))
    b.onclick = () => {
      left = b.dataset.left;
      for (const a of root.querySelectorAll('[data-left]')) a.setAttribute('aria-pressed', a === b);
      $('palette').hidden = left !== 'objects';
      $('samples').hidden = left === 'objects';
      library();
    };
  for (const b of root.querySelectorAll('[data-prop]'))
    b.onclick = () => {
      setPanel(b.dataset.prop);
    };
  for (const b of root.querySelectorAll('[data-pointer]'))
    b.onclick = () => {
      opt.tool = b.dataset.pointer;
      toolMode();
      if (opt.tool === 'rect') setPanel('edit');
      else if (panel === 'edit') refresh();
    };
  for (const k of ['labels', 'grid', 'trails'])
    $(k).onclick = () => {
      opt[k] = !opt[k];
      toolMode();
    };
  $('forces').onclick = () => {
    opt.forces = !opt.forces;
    $('forces').setAttribute('aria-pressed', String(opt.forces));
    if (opt.forces) {
      panel = 'balance';
      labEditor.show('forces');
      detail();
      readings();
    }
    view.draw(tape, forecast, pg().selected, opt);
  };
  $('follow').onclick = () => {
    opt.follow = !opt.follow;
    set($('follow'), '跟随物体');
    $('follow').setAttribute('aria-pressed', String(opt.follow));
    if (opt.follow) view.orient('track', cur());
    $('canvas').focus({ preventScroll: true });
  };
  $('history').onclick = () => {
    const show = $('history-range').hidden;
    $('history-range').hidden = !show;
    $('live-status').hidden = show;
    $('history').setAttribute('aria-pressed', String(show));
  };
  $('summary-open').onclick = () => $('see-summary').click();
  $('play').onclick = control;
  $('rewind').onclick = () => seek(0);
  $('step').onclick = () => {
    pause();
    advance();
    display();
    persist();
  };
  $('scrub').oninput = (e) => seek(e.target.valueAsNumber);
  $('view').onchange = (e) => {
    view.orient(e.target.value);
    $('canvas').focus({ preventScroll: true });
  };
  $('fit').onclick = () => {
    opt.follow = false;
    $('follow').setAttribute('aria-pressed', 'false');
    view.orient('reset');
    $('view').value = 'reset';
  };
  $('predict').onclick = () => {
    if (pg().chain) {
      cascade.toggle();
      return;
    }
    if (['cascade', 'transducer', 'fall'].includes(pg().macroStarter)) {
      labEditor.section('cascade');
      $('detail').querySelector('[data-lc="freeze"]')?.click();
      return;
    }
    const progressive =
      !!(now().rods?.length || now().pistons?.length || now().bodies.some(D.macro.body.rigid)) &&
      !forecast;
    if (pg().impact?.run && now().frame <= pg().impact.run.last) {
      forecast = forecast ? null : LiveImpact.trajectory(pg().impact);
      display();
      if (forecast) flash('已恢复冻结的三维接触预测');
      return;
    }
    forecast = forecast ? null : N.predict(now(), progressive ? 0 : 400);
    display();
    if (progressive) {
      const task = forecast;
      const next = () => {
        if (task !== forecast || hidden) return;
        const start = performance.now();
        let more;
        do {
          more = N.extendPrediction(task) && task.last - task.first < 400;
        } while (more && performance.now() - start < 7);
        if (more) requestAnimationFrame(next);
        if (!more || (task.last - task.first) % 5 === 0) display();
      };
      requestAnimationFrame(next);
    }
    if (forecast)
      flash(
        now().macro
          ? '宏观虚线为同一求解器的预演，实线为实际运行'
          : '紫色虚线为预测，实线为实际推演',
      );
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') showSuggestions(false);
    if (
      hidden ||
      e.isComposing ||
      e.target.closest('input,textarea,select,dialog,[contenteditable]') ||
      $('dialog').open ||
      builder.active()
    )
      return;
    if (view.keydown(e)) {
      e.preventDefault();
      return;
    }
    if (moved) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey) {
      if (k === 'a' && root.contains(e.target)) {
        e.preventDefault();
        selectSet(
          now().bodies.map((o) => o.id),
          pg().selected,
        );
        return;
      }
      if (k === 'g' && root.contains(e.target)) {
        e.preventDefault();
        setPanel('edit');
        const name = $('detail').querySelector('[data-ek="name"]');
        name?.focus();
        name?.select();
        return;
      }
      if (k === 'd') {
        e.preventDefault();
        duplicate();
      }
      if (k === 'z' || k === 'y') {
        e.preventDefault();
        $(e.shiftKey || k === 'y' ? 'redo' : 'undo').click();
      }
      return;
    }
    if (k === ' ') {
      e.preventDefault();
      if (!e.repeat) control();
    }
    if (k === 'b' && !e.repeat) {
      opt.tool = opt.tool === 'rect' ? 'move' : 'rect';
      toolMode();
      if (opt.tool === 'rect') setPanel('edit');
      else if (panel === 'edit') refresh();
      flash(opt.tool === 'rect' ? '拖出矩形选中对象 · Ctrl 追加' : '已回到移动工具');
    }
    if (k === 'delete' || k === 'backspace') {
      e.preventDefault();
      erase();
    }
    if (k === 'l' && !e.repeat) changeLevel(opt.level === 'micro' ? 'atom' : 'micro');
    if (k === 'f') view.orient(cur() ? 'focus' : 'reset', cur());
    if (k === 'escape') {
      $('menu').hidden = true;
      opt.cursor = null;
      opt.tool = 'move';
      toolMode();
    }
    if (k === 'g' || k === 'r') {
      opt.tool = k === 'g' ? 'move' : 'rotate';
      toolMode();
    }
    if (k === 'arrowleft' || k === 'arrowright') {
      e.preventDefault();
      if (k === 'arrowleft') seek(now().frame - 1);
      else $('step').click();
    }
  });
  let loop;
  let buildEntry = params.get('build') || document.body.dataset.openBuilder;
  new ResizeObserver(() => {
    if (tape && !hidden) monitor();
  }).observe($('scope'));
  function enter() {
    if (!hidden || recovering) return;
    if (!tape && N.pending(pg())) {
      pendingEnter = true;
      verifyStudy(pg()).then((message) => {
        if (!pendingEnter) return;
        pendingEnter = false;
        if (message) index = readyIndex(pages);
        enter();
        if (message) flash(message);
      });
      return;
    }
    hidden = false;
    if (!tape) {
      open(index);
      toolMode();
      if (
        starter &&
        Object.hasOwn(tips, starter) &&
        !isChemScene(starter) &&
        !['incline', 'cascade', 'transducer', 'fall'].includes(starter) &&
        !pg().impact &&
        !pg().chain
      )
        panel = 'measure';
    } else if (pg().running && !playing && pg().frame === pg().end && now().bodies.length)
      control();
    library();
    refresh();
    loop = requestAnimationFrame(tick);
    if (buildEntry) {
      const entry = buildEntry;
      buildEntry = null;
      L.ready.then(() => {
        if (!hidden) openBuilder(entry);
      });
    }
  }
  function leave() {
    builder.close();
    pendingEnter = false;
    recovering?.();
    if (!tape) return;
    view.finishInput();
    desk.activate(false);
    pg().running = playing;
    cascade.cancel();
    pause();
    hidden = true;
    cancelAnimationFrame(loop);
    persist();
  }
  window.addEventListener('pagehide', persist);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && !hidden) {
      view.finishInput();
      persist();
    }
    frameAt = performance.now();
  });
  L.ready.then(() => {
    loading = false;
    library();
    if (!hidden) {
      detail();
      readings();
      if (
        !playing &&
        !builder.active() &&
        pg().frame === pg().end &&
        now().bodies.length &&
        (fresh || pg().running === true) &&
        !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      )
        control();
      persist();
    }
    fresh = false;
  });
  document.addEventListener('live-sample', (e) => {
    tab('bench');
    insertSample(e.detail);
  });
  document.addEventListener('live-legacy', (e) => {
    const w = D.blank();
    for (const old of e.detail) {
      if (!Object.hasOwn(D.labels, old.k)) continue;
      const { x, y, z, k, vx = 0, vy = 0, vz = 0, rx = 0, ry = 0, a = 0 } = old;
      D.add(w, k, {
        x,
        y,
        z,
        vx,
        vy,
        vz,
        rx,
        ry,
        a,
        origin: old.originId || null,
        ...(k === 'plane' ? { solid: old.solid, light: old.light, separate: old.separate } : {}),
      });
    }
    tab('bench');
    newPage(N.page(nextName(), w));
  });
  return { enter, leave };
}
