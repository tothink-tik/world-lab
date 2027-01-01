'use strict';
// The optimizer, the user-facing preview and the editable lab share the same
// integrator. Closing this view cannot save a partial run over an existing page.
function createProtocolView({ el, safe, downloadable, publish, plot }) {
  const A = LiveProtocol,
    E = A.experience,
    B = LiveBuilder,
    D = LiveDynamics,
    N = LiveNotebook,
    IO = LiveProtocolIO,
    S = LiveSearch;
  const panel = document.createElement('section');
  panel.className = 'wp-panel';
  panel.setAttribute('aria-label', '连续实验规划与实时验证');
  panel.hidden = true;
  el.querySelector('.wb-frame').append(panel);
  panel.innerHTML = `
    <div class="wp-body">
      <div class="wp-controls">
        <div class="wt-tabs" aria-label="实验模式"><button id="wp-single" aria-pressed="true">多阶段实验</button><button id="wp-paired" aria-pressed="false">跨实验迁移</button></div>
        <section id="wp-pair-fields" hidden>
          <div class="wp-row"><strong class="wt-heading">A　来源实验</strong><span class="wp-grow"></span>
           <select id="wp-pair" aria-label="选择迁移实验">${A.pairs.map(([label], i) => '<option value="' + i + '">' + label + '</option>').join('')}<option value="custom">自定义</option></select>
           <button class="wp-inline" id="wp-swap">交换</button></div>
          <textarea id="wp-source" maxlength="3600" aria-label="来源实验问题" placeholder="给出允许调整条件的来源实验"></textarea>
          <div class="wp-row"><button id="wp-auto-source" class="wp-inline" title="按目标实验重新设计并替换上面的来源问题">AI 设计来源</button><button id="wp-load-source" class="wp-inline">导入来源条件</button>
           <input id="wp-source-file" type="file" accept=".json" hidden>
           <span class="wt-note">只学 A，隔离本机历史</span></div>
           <div class="wt-note" id="wp-picked" hidden></div>
        </section>
        <div class="wp-row"><strong id="wp-question-title">研究问题</strong><span class="wp-grow"></span>
         <button id="wp-blank" class="wp-inline">新建空白</button><button id="wp-import" class="wp-inline">导入</button>
         <input id="wp-file" type="file" accept=".json" hidden>
        </div>
        <textarea id="wp-question" maxlength="3600" aria-label="多阶段研究问题" placeholder="写下目标，或用「先……然后……」指定阶段。每件器材可单独写一行。"></textarea>
        <details id="wp-sweep" hidden><summary>定载批量盲测　<span id="wp-batch-count">可选</span></summary>
          <label><input id="wp-grid" type="checkbox"> 用同一份 A，独立复验每一组</label>
          <div class="wt-grid">
            <label>物质<input id="wp-materials" value="NH, CH, H₂" maxlength="70"></label>
            <label>载荷 <span id="wp-grid-unit">eV/Å</span><input id="wp-loads" value="4, 5, 7, 8" maxlength="180"></label>
          </div>
          <p>按 B 的时间、基线与装置组合，最多 16 组。请包含 B 的物质和载荷，排除 A 的物质。主场景保留 B。</p>
        </details>
        <div class="wp-row wp-launch">
          <button id="wp-plan">拆解问题</button>
          <button class="wb-accent" id="wp-run">▶　AI 运行并优化</button>
        </div>
        <div class="wp-line wp-switches">
          <label><input type="checkbox" id="wp-backtrack" checked> 允许回溯</label>
          <label><input type="checkbox" id="wp-learn" checked> 历史学习</label>
          <label><input type="checkbox" id="wp-transfer" checked> 跨实验迁移</label>
          <button class="wp-inline" id="wp-compare" title="分别关闭与开启历史学习，用同一问题独立执行两遍">同题对照</button>
        </div>
        <details id="wp-memory"><summary>本机学习库　<span id="wp-count"></span></summary>
          <label><input type="checkbox" id="wp-force-learning" checked> 单独学习电子响应，关闭可复验 v0.37 三项受力模型</label>
          <p>保存实算样本、装置类别和归一化参数。普通模式可用已有历史。迁移对照只用本次 A 的数据，独立组不参与训练。关闭历史学习可暂停读写。</p>
          <div class="wp-line">
            <button class="wp-inline" id="wp-memory-out">导出样本</button><button class="wp-inline" id="wp-memory-in">导入样本</button>
            <button class="wp-inline" id="wp-memory-clear">清空学习库</button>
            <input id="wp-memory-file" type="file" accept=".json" hidden>
          </div>
        </details>
        <div class="wp-picks" aria-label="回溯问题">
          ${A.recovery
            .slice(0, 6)
            .map(([s], i) => '<button data-recovery="' + i + '">' + s + '</button>')
            .join('')}
        </div>
        <details id="wp-more"><summary>更多问题 · 联合调节、卸载与约束冲突</summary>
        <div class="wp-picks" aria-label="可改写的问题">
          ${A.recovery
            .slice(6)
            .map(([s], i) => '<button data-recovery="' + (i + 6) + '">' + s + '</button>')
            .join('')}
          ${A.examples.map(([s], i) => '<button data-question="' + i + '">' + s + '</button>').join('')}
        </div>
        </details>
        <details id="wp-settings"><summary>修正权限与推理设置</summary>
          <div class="wp-line"><label><input type="checkbox" id="wp-auto" checked> 允许失败后调整</label><label><input type="checkbox" id="wp-align" checked> 允许对准与接线</label></div>
          <div class="wp-line"><label><input type="checkbox" id="wp-hardware" checked> 允许加装设备</label>
           <label>每段最多修正 <select id="wp-limit">${[0, 1, 2, 3, 4, 5].map((i) => '<option value="' + i + '" ' + (i === 3 ? 'selected' : '') + '>' + i + '</option>').join('')}</select> 次</label></div>
          <div class="wp-line"><label>全程回溯预算 <select id="wp-budget">${Array.from({ length: 48 }, (_, i) => '<option ' + (i === 19 ? 'selected' : '') + '>' + (i + 1) + '</option>').join('')}</select> 组</label></div>
          <p>可在前段指定调节范围或允许加装设备，在后段写“只观察”。回溯需保持之前的目标，写“锁定前序”可禁止回溯。</p>
          <p>每件器材可另起一行。用“然后”分隔阶段，用“末速度 X 比上一阶段提高 20%”引用上次读数。写“达标后保持 2 秒”会逐步检查稳定性。</p>
          <p>物料不足时，写“允许补料”才可在重试时补入中性原子。后段引用前段的量时会提前测量。写“只记录末位置 X”可限制额外采集。</p>
          <p>保留目标和容差，优先遵守锁定条件。加热、恢复耗散、调整投料位置和延长时间需明确允许。可写“允许延长观察至 4 fs”或“允许自动隔热”。</p>
          <details><summary>选接语言模型</summary>
           <p>默认在本机规划。点击发送后，仅向所填接口提供当前问题和编排说明，返回的草案可修改。</p>
           <label>聊天接口<input id="wp-url" type="url" autocomplete="off" placeholder="https://…/chat/completions"></label>
           <div class="wp-line"><label>模型<input id="wp-model" autocomplete="off"></label><label>密钥<input id="wp-key" type="password" autocomplete="off"></label></div>
           <button id="wp-request">发送问题并提议阶段</button>
           <div id="wp-proposal" hidden><pre></pre><button id="wp-accept">转成可编辑草案</button></div>
          </details>
        </details>
        <div class="wp-row wp-plan-head"><strong>阶段计划</strong><span id="wp-strategy"></span><span class="wp-grow"></span><button id="wp-edit" class="wp-inline">编辑步骤</button></div>
        <section id="wp-stages" aria-label="实验阶段"></section>
        <div class="wp-row wp-keep">
          <button id="wp-save" class="wp-inline">保存问题</button><button id="wp-input" class="wp-inline">导出条件</button>
          <select id="wp-load" aria-label="打开本机保存的问题"><option value="">已保存</option></select>
        </div>
      </div>
      <div class="wp-output">
        <div id="wp-arms" hidden><span data-arm="source">01　实算来源</span><span data-arm="cold">02　独立求解</span><span data-arm="warm">03　迁移复验</span></div>
        <div class="wp-row wp-viewbar"><strong id="wp-title">三维实验</strong><span id="wp-clock"></span>
          <span class="wp-grow"></span>
          <button class="wp-inline" id="wp-fit">取景</button>
          <select id="wp-rate" aria-label="试算速度"><option value="0.5">0.5 倍</option><option selected value="1">1 倍</option><option value="2">2 倍</option><option value="5">5 倍</option></select>
          <button id="wp-pause" hidden>暂停</button>
        </div>
        <div class="wp-view">
          <canvas id="wp-canvas" tabindex="0" aria-label="连续实验三维视窗，拖动旋转，滚轮缩放"></canvas>
          <div id="wp-empty">输入研究问题，查看生成的实验装置</div>
          <div id="wp-strip"></div>
          <div id="wp-progress"><b></b></div>
        </div>
        <div class="wp-row wp-result-header"><b id="wp-chip">待运行</b><span id="wp-notice" role="status" aria-live="polite"></span></div>
        <div id="wp-inspect" aria-label="阶段读数与失败分析"></div>
      </div>
    </div>
    <div class="wp-footer">
       <div id="wp-footer-text">本地规划 · 逐步积分</div>
       <div class="wp-row">
        <button id="wp-export">数据</button><button id="wp-csv">CSV</button><button id="wp-report">报告</button>
        <button id="wp-scene">场景</button><button id="wp-create" class="wb-accent">新建并运行</button>
       </div>
    </div>`;
  const $ = (k) => panel.querySelector('#wp-' + k);
  const toggle = el.querySelector('#wb-sequence');
  const num = IO.fmt;
  const comparisonPanel = createTransferPanel(panel, safe);
  const entries = (id) =>
    $(id)
      .value.trim()
      .split(/[、，,\s]+/)
      .filter(Boolean);
  function grid() {
    if (!pairMode || !$('grid').checked) return;
    const loads = entries('loads');
    if (loads.some((x) => !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(x)))
      throw Error('请在载荷列表中输入用逗号分隔的数字');
    return { materials: entries('materials'), loads: loads.map(Number) };
  }
  function readGrid(config) {
    $('grid').checked = !!config;
    $('sweep').open = !!config;
    if (config) {
      $('materials').value = config.materials.join(', ');
      $('loads').value = config.loads.join(', ');
    }
  }
  let batch = null;
  let pairMode = false,
    arm = '',
    inFlight = null;
  const historyKey = 'world-lab.protocol.responses.1';
  let library = E.empty(),
    historyMode = 'local',
    historyLoaded = false,
    priorRaw = null,
    coldRun = false,
    checkpoint = null;
  let draft = null,
    report = null,
    selected = 0,
    runner = null,
    raf = 0,
    paused = false,
    latest = null,
    cache = [],
    focusStage = 0;
  let request = null,
    proposal = null,
    manual = false,
    at = 0,
    active = false,
    progress = 0;
  let repaint = 0,
    initial = null,
    failedView = null;
  const chartKey = new Map();
  const quiet = () => {};
  const viewport = createSpaceCanvas($('canvas'), {
    camera: () => {
      manual = true;
    },
    select: quiet,
    motion: quiet,
    freeCamera: quiet,
    pairWith: () => false,
    cursor: quiet,
    multi: quiet,
    drop: quiet,
  });
  const options = () => ({
    repair: $('auto').checked,
    align: $('align').checked,
    hardware: $('hardware').checked,
    repairLimit: +$('limit').value,
    backtrack: $('backtrack').checked,
    learn: $('learn').checked,
    transfer: $('transfer').checked,
    forceLearning: $('force-learning').checked,
    branchBudget: +$('budget').value,
  });
  const set = (key, v) => {
    $(key).textContent = v;
  };
  function notice(label, msg, type = 'normal') {
    set(
      'chip',
      (arm === 'source' ? '来源 · ' : coldRun ? '独立 · ' : arm === 'warm' ? '迁移 · ' : '') +
        (batch ? batch.number + '/' + batch.total + ' ' + batch.material + ' · ' : '') +
        label,
    );
    $('chip').dataset.type = type;
    set('notice', msg);
  }
  function error(e) {
    notice('待核对', e.message || String(e), 'warn');
  }
  function fit() {
    if (!latest) return;
    const w = latest.now,
      items = w.bodies.filter((o) => !['plane', 'meter'].includes(o.k));
    const frame = N.page('测量', w);
    delete frame.camera;
    if (items.length > 0) frame.edits[0].state.bodies = items;
    const c = B.frame(frame);
    if (w.macro) c.zoom = Math.min(items.length === 1 ? 3.1 : 1.85, c.zoom);
    if (!w.macro && items.length <= 3) c.zoom = Math.min(3.25, c.zoom * 1.25);
    if ($('canvas').clientWidth < 480) c.zoom *= 0.8;
    viewport.setCamera(c);
  }
  function paint() {
    if (!active || !el.open) return;
    const ready = latest?.now?.bodies?.length;
    $('canvas').hidden = !ready;
    $('empty').hidden = !!ready;
    if (!ready) {
      set('clock', '');
      $('strip').replaceChildren();
      return;
    }
    const w = latest.now;
    viewport.draw(latest, null, latest.page.selected || w.bodies[0]?.id || 0, {
      level: 'micro',
      tool: 'orbit',
      grid: true,
      labels: true,
      trails: true,
      forces: true,
      playing: false,
      cursor: null,
    });
    set('clock', w.frame + ' 步 · ' + D.timeLabel(w));
    const reads = Object.values(latest.measured || {}).slice(0, 3);
    $('strip').innerHTML = reads.length
      ? reads
          .map(
            (x) =>
              '<span>' + safe(x.name) + ' <b>' + num(x.value) + ' ' + safe(x.unit) + '</b></span>',
          )
          .join('')
      : B.inventory(w)
          .slice(0, 5)
          .map((x) => '<span>' + safe(x.title) + ' <b>×' + x.count + '</b></span>')
          .join('');
  }
  new ResizeObserver(() => {
    if (active) {
      cancelAnimationFrame(repaint);
      repaint = requestAnimationFrame(paint);
    }
  }).observe($('canvas'));
  $('fit').onclick = () => {
    manual = false;
    fit();
    paint();
  };
  function ready() {
    const busy = !!runner;
    for (const id of [
      'question',
      'plan',
      'blank',
      'edit',
      'import',
      'load',
      'request',
      'accept',
      'auto',
      'align',
      'limit',
      'budget',
      'backtrack',
      'learn',
      'transfer',
      'force-learning',
      'single',
      'paired',
      'source',
      'pair',
      'swap',
      'load-source',
      'auto-source',
      'grid',
      'materials',
      'loads',
      'source-file',
      'memory-in',
      'memory-file',
      'hardware',
      'save',
      'input',
    ])
      $(id).disabled = busy;
    for (const el of panel.querySelectorAll('[data-question],[data-recovery]')) el.disabled = busy;
    const n = E.count(library);
    $('compare').disabled = busy || !n || !$('learn').checked || draft?.policy.learn === false;
    $('compare').hidden = pairMode;
    $('pair-fields').hidden = $('arms').hidden = !pairMode;
    $('sweep').hidden =
      !pairMode || (!draft?.design?.probe && !$('grid').checked && !$('sweep').open);
    set('grid-unit', draft?.design?.probe?.unit || '');
    set(
      'batch-count',
      $('grid').checked ? entries('materials').length * entries('loads').length + ' 组' : '可选',
    );
    $('single').setAttribute('aria-pressed', !pairMode);
    $('paired').setAttribute('aria-pressed', pairMode);
    $('transfer').disabled = busy || !$('learn').checked;
    set('question-title', pairMode ? 'B　目标实验' : '研究问题');
    panel.classList.toggle('wt-pairing', pairMode);
    $('memory-out').disabled = busy || !n;
    $('memory-clear').disabled = busy || (!n && historyMode !== 'invalid');
    set(
      'count',
      n +
        ' 组' +
        (historyMode === 'local'
          ? ''
          : historyMode === 'invalid'
            ? ' · 旧库受保护'
            : ' · 仅本次会话'),
    );
    for (const id of ['export', 'report', 'csv']) $(id).disabled = busy || !report;
    $('create').disabled = $('scene').disabled = busy || !report?.verified;
    $('pause').hidden = !busy;
    set('pause', paused ? '继续' : '暂停');
    set(
      'run',
      busy
        ? '停止试算'
        : pairMode
          ? $('grid').checked
            ? '▶　运行批量盲测'
            : '▶　学习并迁移'
          : report
            ? '重新运行并优化'
            : '▶　AI 运行并优化',
    );
    $('run').classList.toggle('wp-stop', busy);
    $('edit').disabled = busy || !draft;
    $('save').disabled = busy || !writable;
    $('progress').hidden = !busy;
    $('progress').firstElementChild.style.width = 100 * progress + '%';
  }
  function stages() {
    $('stages').innerHTML = (draft?.stages || [])
      .map((s, i) => {
        const current = cache[i] || s,
          status = current.status || 'pending',
          n = String(i + 1).padStart(2, '0');
        return (
          '<button data-phase="' +
          i +
          '" data-state="' +
          status +
          '" aria-pressed="' +
          (i === selected) +
          '"><i>' +
          n +
          '</i><span><b>' +
          safe(s.title) +
          '</b><small>' +
          safe(
            current.verified
              ? '第 ' +
                  current.from +
                  '–' +
                  current.terminal.frame +
                  ' 步 · ' +
                  (current.backtrack
                    ? report
                      ? '回溯 ' + report.backtracks[current.backtrack - 1].rows.length + ' 组'
                      : '回溯完成'
                    : (IO.trials(current) || 1) + ' 组') +
                  ' · 已复算'
              : s.why,
          ) +
          '</small></span><em>' +
          (current.backtrack ? '↶ ' : '') +
          IO.status[status] +
          '</em></button>'
        );
      })
      .join('');
    set('strategy', draft?.strategy || '');
  }
  function feedback(i) {
    let html = comparisonPanel.output(report, i);
    const m = report.learning;
    const histories = m.proposals.filter((t) => t.stage === i + 1);
    if (report.comparison || histories.length) {
      html +=
        '<div class="wp-learning">' +
        [
          ...(report.comparison ? [IO.describeComparison(report.comparison)] : []),
          ...histories.map(IO.describeTransfer),
        ]
          .map((l) => '<p>' + safe(l) + '</p>')
          .join('') +
        '</div>';
    }
    for (const b of report.backtracks) {
      if (i + 1 < b.from) continue;
      if (i + 1 > b.failed) {
        html +=
          '<div class="wp-rewind wp-recovered"><strong>前段已修正　↶　第 ' +
          b.failed +
          ' 段</strong><p>' +
          safe(b.edits.join('，')) +
          '</p><button class="wp-inline" data-return-stage="' +
          (b.failed - 1) +
          '">查看当时的读数与撤回复验</button></div>';
        continue;
      }
      const labels = IO.rows(report.stages[b.failed - 1]);
      const readings = (row) =>
        labels
          .filter((k) => Object.hasOwn(row, k.key))
          .map((k) => k.name + ' ' + num(row[k.key]) + ' ' + k.unit)
          .join('，');
      const rows = b.rows.map((r) => {
        const x = r.params
          .map((v, j) => b.axes[j].name + ' ' + num(v) + ' ' + b.axes[j].unit)
          .join('，');
        return (
          '<li class="' +
          (r.feasible ? 'wp-ok' : '') +
          '">' +
          safe(
            (S.phases[r.phase] || '装置调整') +
              ' · ' +
              (x || '按许可补料') +
              ' → ' +
              (readings(r.measured) || '第 ' + r.where + ' 段中止') +
              (r.feasible ? ' · 达标' : ' · ' + r.reason),
          ) +
          '</li>'
        );
      });
      const caption =
        '第 ' +
        b.failed +
        ' 段受阻　↶　第 ' +
        b.from +
        ' 段' +
        (b.verified ? '重算成功' : '保留原方案');
      html +=
        '<div class="wp-rewind ' +
        (b.verified ? 'wp-recovered' : '') +
        '"><strong>' +
        safe(caption) +
        '</strong>' +
        '<p>' +
        safe(b.verified ? b.edits.join('，') : b.reason) +
        '</p>' +
        (b.after
          ? '<p>' + safe('原读数 ' + readings(b.baseline) + ' → ' + readings(b.after)) + '</p>'
          : '') +
        '<details><summary>原因与交接状态 · ' +
        b.rows.length +
        ' 组试算 · ' +
        (b.controls.length + (b.discarded?.length || 0)) +
        ' 项撤回</summary>' +
        IO.rewindLines(b)
          .map((t) => '<p>' + safe(t) + '</p>')
          .join('') +
        (rows.length ? '<ol>' + rows.join('') + '</ol>' : '') +
        '</details></div>';
    }
    return html;
  }
  function details(i) {
    if (!draft) return;
    const s = cache[i] || draft.stages[i];
    set('title', String(i + 1).padStart(2, '0') + '　' + s.title);
    const results = IO.rows(s);
    const a = s.selected || s.last || s.original;
    const issues = (s.rounds || []).filter((v) => !['accepted', 'backtrack'].includes(v.status));
    let html = report ? feedback(i) : '';
    if (!s.status && i === 0 && initial) {
      const p = initial.p,
        defs = B.readouts(p);
      const values = initial.goals.map((g) => [
        defs[g.key].name,
        (S.isExtreme(g) ? S.ops[g.op] : S.ops[g.op] + ' ' + num(g.value)) + ' ' + defs[g.key].unit,
      ]);
      for (const key of initial.watch || [])
        values.push([defs[key].name, '记录 ' + defs[key].unit]);
      if (!values.length) values.push([defs[p.metric].name, '记录 ' + defs[p.metric].unit]);
      html +=
        '<div class="wp-start">' +
        values
          .map(([key, val]) => '<div><span>' + safe(key) + '</span><b>' + safe(val) + '</b></div>')
          .join('') +
        '</div>';
      html +=
        '<div class="wp-legend">' +
        safe(
          (s.until ? '观察上限 ' : '观察时间 ') +
            num(p.values.steps * B.kinds[p.kit].dt) +
            ' ' +
            B.kinds[p.kit].unit +
            '　·　' +
            (draft.policy.repair ? '失败后最多修正 ' + draft.policy.repairLimit + ' 次' : '只诊断'),
        ) +
        '</div>';
    } else if (!s.status && i > 0) {
      html += '<div class="wp-legend">等待上一阶段的实测状态。装置和初始速度将在交接时确定。</div>';
    }
    if (s.reason) html += '<div class="wp-warning">' + safe(s.reason) + '</div>';
    if (issues.length)
      html +=
        '<div class="wp-diagnoses">' +
        issues
          .map(
            (v) =>
              '<article class="' +
              (v.status === 'optimized' ? 'wp-success' : '') +
              '"><b>' +
              safe(
                (s.backtrack && v.status === 'blocked' ? '原方案 · ' : '') +
                  (IO.label[v.status] || v.status),
              ) +
              '</b><div><strong>' +
              safe(v.cause) +
              '</strong>' +
              (v.evidence.length ? '<p>' + safe(v.evidence.join(' · ')) + '</p>' : '') +
              (v.edits.length ? '<p class="wp-change">' + safe(v.edits.join(' · ')) + '</p>' : '') +
              (!v.edits.length && v.reason ? '<p>' + safe(v.reason) + '</p>' : '') +
              '</div></article>',
          )
          .join('') +
        '</div>';
    if (results.length) {
      html +=
        '<div class="wp-table"><div class="wp-data wp-muted"><span>观测量</span><span>目标</span><span>原始</span><span>所选</span></div>' +
        results
          .map(
            (v) =>
              '<div class="wp-data"><span>' +
              safe(v.name) +
              ' ' +
              safe(v.unit) +
              '</span><span>' +
              safe(v.target) +
              '</span><span>' +
              num(v.initial) +
              '</span><b class="' +
              (v.pass ? 'wp-ok' : 'wp-miss') +
              '">' +
              num(v.final) +
              '</b></div>',
          )
          .join('') +
        '</div>';
      const obs =
        results.find((v) => v.key === chartKey.get(i)) ||
        results.find((v) => v.final !== v.initial) ||
        results[0];
      if (results.length > 1)
        html +=
          '<div class="wp-picks wp-charts" aria-label="切换观测曲线">' +
          results
            .map(
              (r) =>
                '<button data-chart="' +
                safe(r.key) +
                '" aria-pressed="' +
                (r.key === obs.key) +
                '" ' +
                (runner ? 'disabled' : '') +
                '>' +
                safe(r.name) +
                '</button>',
            )
            .join('') +
          '</div>';
      const first = s.original?.readings[obs.key],
        last = a.readings[obs.key];
      html +=
        '<div class="wp-row wp-caption"><b>' +
        safe(obs.name) +
        '</b><span class="wp-grow"></span><span class="wp-ok">━ 首次</span><span class="wp-miss">┄ 所选</span></div>' +
        '<div class="wp-graph">' +
        plot(
          {
            ...(first || last),
            dt: a.dt,
            steps: Math.max(first?.samples.length || 0, last.samples.length) - 1,
          },
          last,
          a.dt === D.DT ? 'fs' : 's',
        ) +
        '</div>';
    }
    const block = (title, lines, open = false) =>
      lines?.length
        ? '<details ' +
          (open ? 'open' : '') +
          '><summary>' +
          safe(title) +
          '</summary>' +
          lines.map((t) => '<p>' + safe(String(t)) + '</p>').join('') +
          '</details>'
        : '';
    html += block('逐步稳定性核对', IO.stability(s), true);
    html += block('逐项撤回复验 · 其他条件保持不变', IO.withdrawals(s), true);
    html += block('阶段条件与假设', [s.text, ...(s.notes || [])], !s.status);
    if (a) {
      html += block('装置核对与事件记录', [
        ...a.audit.checks,
        ...a.audit.warnings,
        ...B.bench.eventNotes(a.audit),
        ...a.audit.analytic.map((k) => k.method + ' · 绝对误差 ' + num(k.error)),
        ...(a.audit.peakHeatError != null
          ? ['热量收支最大残差 ' + num(a.audit.peakHeatError) + ' J']
          : []),
        ...a.events.slice(0, 16).map((e) => '第 ' + e.frame + ' 步 · ' + e.text),
      ]);
      for (const batch of IO.searches(s))
        html += block(
          '逐轮预估与实算 · ' + batch.steps + ' 步 · ' + batch.rows.length + ' 组',
          batch.rows.map(
            (r) =>
              '#' +
              r.index +
              ' ' +
              S.phases[r.phase] +
              ' · ' +
              results
                .map(
                  (k) => k.name + ' ' + num(r.forecast?.[k.key]) + ' / ' + num(r.measured[k.key]),
                )
                .join('，') +
              (r.reason ? ' · ' + r.reason : ''),
          ),
        );
    }
    $('inspect').innerHTML = html;
  }
  function pick(i) {
    if (runner || !draft) return;
    selected = i;
    stages();
    details(i);
    $('inspect').scrollTop = 0;
    if (!matchMedia('(max-width:830px)').matches) panel.querySelector('.wp-output').scrollTop = 0;
    if (report?.page && cache[i]?.terminal) {
      const t = new N.Tape(structuredClone(report.page));
      while (t.now.frame < cache[i].terminal.frame) t.advance();
      t.measured = Object.fromEntries(
        Object.entries(cache[i].selected.readings).map(([k, d]) => [
          k,
          { name: d.trace[0], unit: d.unit, value: d.value },
        ]),
      );
      latest = t;
      manual = false;
      fit();
      paint();
    } else if (report) {
      latest = cache[i]?.status === 'blocked' ? failedView : null;
      manual = false;
      fit();
      paint();
    }
  }
  const footer = () =>
    set(
      'footer-text',
      report
        ? report.sweep
          ? '定载 ' +
            report.sweep.total +
            ' 组 · ' +
            report.sweep.frames +
            ' 步 · 本机共 ' +
            E.count(library) +
            ' 组样本'
          : report.resolved +
            ' / ' +
            draft.stages.length +
            ' 阶段通过 · ' +
            report.frames +
            ' 步试算' +
            (report.learning.enabled ? ' · 新增 ' + report.learning.added + ' 组样本' : '')
        : '本地规划 · 从空白起步',
    );
  function stop(reason) {
    cancelAnimationFrame(raf);
    runner?.return?.();
    runner = null;
    coldRun = false;
    checkpoint = null;
    arm = '';
    inFlight = null;
    for (const tab of panel.querySelectorAll('[data-arm]')) delete tab.dataset.state;
    paused = false;
    if (reason) notice('已停止', reason, 'warn');
    ready();
  }
  function invalidate() {
    if (request) {
      request.abort();
      request = null;
    }
    stop();
    draft = report = latest = proposal = initial = failedView = null;
    batch = null;
    cache = [];
    selected = 0;
    progress = 0;
    chartKey.clear();
    for (const b of panel.querySelectorAll('[data-question]'))
      b.setAttribute('aria-pressed', A.examples[b.dataset.question][1] === $('question').value);
    for (const b of panel.querySelectorAll('[data-recovery]'))
      b.setAttribute('aria-pressed', A.recovery[b.dataset.recovery][1] === $('question').value);
    $('proposal').hidden = true;
    set('inspect', '');
    set('title', '三维实验');
    stages();
    paint();
    footer();
    ready();
    notice('待规划', '修改后重新拆解，或直接运行');
  }
  function prepare() {
    invalidate();
    try {
      if (pairMode) A.plan($('source').value, options());
      draft = A.plan($('question').value, options());
      if (pairMode && $('grid').checked)
        A.matrix(A.plan($('source').value, options()), draft, grid(), options());
      const first = LiveProtocolPlan.compile(draft.stages[0]);
      initial = first;
      stages();
      details(0);
      manual = false;
      let warning = '';
      try {
        latest = new N.Tape(B.build(first.p));
        fit();
        paint();
      } catch (e) {
        warning = e.message;
      }
      notice(
        warning ? '待修正' : '已规划',
        warning ||
          draft.stages.length +
            ' 个阶段 · ' +
            first.p.parts.length +
            ' 件初始对象 · ' +
            (draft.policy.repair ? '自动诊断与修正' : '只诊断'),
        warning ? 'warn' : 'ok',
      );
      ready();
      return true;
    } catch (e) {
      stages();
      ready();
      error(e);
      return false;
    }
  }
  function sample(i) {
    $('question').value = A.examples[i][1];
    $('question').scrollTop = 0;
    prepare();
    for (const b of panel.querySelectorAll('[data-question]'))
      b.setAttribute('aria-pressed', +b.dataset.question === i);
  }
  function finish(r) {
    runner = null;
    batch = null;
    inFlight = null;
    if (pairMode)
      for (const tab of panel.querySelectorAll('[data-arm]')) tab.dataset.state = 'done';
    arm = '';
    coldRun = false;
    if (r.learning.enabled && E.count(library)) persist();
    paused = false;
    report = r;
    cache = r.stages;
    progress = 1;
    selected = r.verified ? r.stages.length - 1 : r.resolved;
    if (!r.verified) {
      latest = failedView;
      manual = false;
      fit();
    }
    stages();
    details(selected);
    const count = r.stages.reduce(
      (n, s) =>
        n +
        s.rounds.filter(
          (q) => q.edits.length && q.status !== 'optimized' && q.status !== 'exhausted',
        ).length,
      0,
    );
    notice(
      r.verified
        ? r.probe && r.learning.transfers[0]?.mismatch
          ? '复算通过 · 预测超差'
          : '复算通过'
        : '未全部通过',
      r.verified
        ? r.sweep
          ? '批量盲测 ' + r.sweep.within + ' / ' + r.sweep.total + ' 组在容差内，主实验已复算。'
          : '从第 0 步连续复算一致 · ' +
            (r.backtracks.length ? r.backtracks.length + ' 次回溯' : count + ' 次装置或环境修正') +
            '。' +
            (IO.connectivity(r) || '点击阶段核对。')
        : '第 ' +
            (selected + 1) +
            ' 阶段 · ' +
            (r.backtracks.findLast((b) => !b.verified && b.failed === selected + 1)?.reason ||
              r.stages[selected].reason ||
              '请核对实验设置'),
      r.verified &&
        !(r.probe && r.learning.transfers[0]?.mismatch) &&
        (!r.sweep || r.sweep.within === r.sweep.total)
        ? 'ok'
        : 'warn',
    );
    $('inspect').scrollTop = 0;
    if (!matchMedia('(max-width:830px)').matches) panel.querySelector('.wp-output').scrollTop = 0;
    footer();
    ready();
    paint();
  }
  function receive(event) {
    if (event.kind === 'score') {
      notice(
        event.matched ? '容差内' : '待核对',
        '末值偏差 ' + num(event.error) + ' Å',
        event.matched ? 'ok' : 'warn',
      );
      return 350;
    }
    if (event.kind === 'arm' || event.kind === 'redesign' || event.kind === 'probe') {
      draft = event.draft;
      inFlight = latest = failedView = checkpoint = null;
      manual = false;
      selected = 0;
      cache = [];
      chartKey.clear();
      if (event.kind === 'probe') {
        notice(
          event.label,
          event.label +
            draft.design.probe.driven +
            ' ' +
            event.load +
            ' ' +
            draft.design.probe.unit +
            '，从制备阶段独立计算。',
        );
      } else if (event.kind === 'arm') {
        arm = event.name;
        batch = event.batch || null;
        coldRun = arm === 'cold';
        const active = ['source', 'cold', 'warm'].indexOf(arm);
        progress = (active + (batch ? (batch.number - 1) / batch.total : 0)) / 3;
        [...panel.querySelectorAll('[data-arm]')].forEach((el, i) => {
          el.dataset.state = i < active ? 'done' : i === active ? 'active' : 'waiting';
        });
        notice(
          '启动',
          arm === 'source'
            ? '从空场景实算来源题'
            : arm === 'cold'
              ? '隔离历史，独立求解目标题'
              : '仅参考来源样本，重新计算目标实验',
        );
      } else {
        notice(
          event.replan.schedule ? '调整驱动时序' : '更换装置',
          event.replan.previous +
            ' 未达标，回到第 ' +
            event.replan.from +
            ' 段改用 ' +
            event.replan.replacement,
          'warn',
        );
        $('inspect').innerHTML =
          '<div class="wp-warning">' +
          safe(
            event.replan.reason +
              ' 原目标 ' +
              event.replan.goal +
              '，剩余 ' +
              event.replan.remaining +
              ' 组。',
          ) +
          '</div>';
      }
      stages();
      paint();
      return event.kind === 'arm' ? 260 : 950;
    }
    if (event.kind === 'transfer') {
      const v = event.insight;
      if (event.event === 'forecast') {
        inFlight = {
          ...v,
          stage: event.index,
          attempt: event.attempt,
          actual: [],
          other: v.other ? structuredClone(v.other) : null,
        };
        for (const ch of IO.channels(inFlight)) ch.actual = [];
        $('inspect').innerHTML = transferCards(inFlight, true);
        notice('预测已登记', v.destination + ' · ' + IO.inputs(v) + '，开始实算');
        return 650;
      }
      inFlight = null;
      $('inspect').innerHTML = transferCards(v);
      notice(v.verified ? '提议达标' : '偏差诊断', v.reason, v.verified ? 'ok' : 'warn');
      return v.verified ? 520 : 1100;
    }
    if (
      inFlight &&
      event.frame &&
      (event.segment ?? event.index) === inFlight.stage &&
      event.attempt === inFlight.attempt
    ) {
      for (const channel of IO.channels(inFlight)) {
        const v = latest?.measured?.[channel.key];
        if (v) {
          channel.channel = v.name;
          channel.unit = v.unit;
          while (channel.actual.length < event.frame) channel.actual.push(null);
          channel.actual[event.frame] = v.value;
        }
      }
    }
    if (event.kind === 'comparison') {
      coldRun = false;
      progress = 0.5;
      cache = [];
      failedView = null;
      selected = 0;
      stages();
      notice('参考历史', '独立组已完成，用试验前的学习库重新计算');
      return 380;
    }
    if (event.kind === 'branch') {
      const b = event.summary;
      if (event.event === 'start') {
        checkpoint = latest;
        notice('回溯', '第 ' + b.failed + ' 段未达标，回到第 ' + b.from + ' 段重新设计', 'warn');
        $('inspect').innerHTML =
          '<div class="wp-rewind"><strong>' +
          safe(b.reason) +
          '</strong>' +
          b.evidence.map((line) => '<p>' + safe(line) + '</p>').join('') +
          '</div>';
        return 500;
      }
      if (event.event === 'trial' && event.frame === 1) {
        selected = event.segment - 1;
        stages();
        set('title', String(event.segment).padStart(2, '0') + '　' + draft.stages[selected].title);
        notice(
          event.attempt > 0
            ? '回溯 · ' + event.attempt
            : event.attempt === 0
              ? '撤回复验'
              : '方案复算',
          '重建第 ' + event.segment + ' 段 · 检查原约束和交接状态',
        );
        return 25;
      }
      if (event.event === 'result') {
        const row = event.row;
        notice(
          '回溯 · ' + row.index + ' / ' + event.budget,
          (S.phases[row.phase] || '调整装置') +
            ' · ' +
            (row.feasible ? '通过各段，开始撤回复验' : row.reason),
          row.feasible ? 'ok' : 'warn',
        );
        return 140;
      }
      if (event.event === 'contrast') {
        notice(
          '撤回复验',
          event.control.title + (event.control.passed ? '撤回后仍通过' : '撤回后未达标'),
        );
        return 160;
      }
      if (event.event === 'adopt' || event.event === 'reject') {
        if (b.verified) for (const s of event.stages) cache[s.index - 1] = s;
        else latest = checkpoint;
        checkpoint = null;
        selected = b.failed - 1;
        stages();
        notice(
          b.verified ? '采用新方案' : '保留原方案',
          b.edits.join('，') || b.reason,
          b.verified ? 'ok' : 'warn',
        );
        return 400;
      }
      return 0;
    }
    const i = event.index - 1,
      item = cache[i];
    if (event.kind === 'stage') {
      selected = i;
      focusStage = i;
      manual = false;
      cache[i] = { ...event.spec, status: 'running', rounds: [] };
      stages();
      details(i);
      notice('执行中', event.spec.why);
      return 130;
    }
    if (event.kind === 'begin') {
      notice('第 ' + event.round + ' 轮', event.inventory.join(' · '));
      return 0;
    }
    if (event.kind === 'diagnosis' || event.kind === 'choice') {
      item.rounds.push(event.log);
      details(i);
      const fixes = event.log.edits;
      notice(
        IO.label[event.log.status] || '诊断',
        fixes.length ? fixes.join(' · ') : event.log.cause,
        'warn',
      );
      return 470;
    }
    if (event.kind === 'finished') {
      selected = i;
      if (!event.stage.verified && checkpoint) latest = checkpoint;
      checkpoint = null;
      if (!event.stage.verified)
        failedView = event.stage.last && latest?.now?.frame > event.stage.from ? latest : null;
      cache[i] = event.stage;
      stages();
      details(i);
      notice(
        event.stage.verified ? '阶段通过' : '阶段受阻',
        event.stage.verified ? '已从本段起点重新计算' : '后续阶段暂停',
        event.stage.verified ? 'ok' : 'warn',
      );
      return 280;
    }
    if (event.kind === 'withdraw') {
      notice('撤回复验', event.title + '，其他条件不变');
      return 100;
    }
    if (event.kind === 'verify') {
      notice('复核', '采用候选条件，从当前阶段起点重新积分');
      return 90;
    }
    if (event.kind === 'row') {
      const r = event.record;
      notice(
        '优化中',
        '第 ' +
          r.index +
          ' / ' +
          event.budget +
          ' 组 · ' +
          S.phases[r.phase] +
          ' · ' +
          (r.complete ? '偏差评分 ' + num(r.loss) : r.reason),
      );
      const pair = Object.keys(r.measured)
        .map(
          (k) =>
            '<div class="wp-data"><span>' +
            safe(k) +
            '</span><span>' +
            num(r.forecast?.[k]) +
            '</span><span>' +
            num(r.measured[k]) +
            '</span><span>' +
            r.training +
            '</span></div>',
        )
        .join('');
      $('inspect').innerHTML =
        '<div class="wp-table"><div class="wp-data wp-muted"><span>观测</span><span>预估</span><span>实算</span><span>训练组</span></div>' +
        pair +
        '</div>';
      return 48;
    }
    if (event.kind === 'replay' && (focusStage !== i || event.frame === 1)) {
      focusStage = i;
      selected = i;
      stages();
      details(i);
      notice('全程复验', '按真实时间顺序核对第 ' + event.index + ' 段的状态和读数');
    }
    return 0;
  }
  function pump(time) {
    if (!runner || paused || !active) return;
    if (time < at) {
      raf = requestAnimationFrame(pump);
      return;
    }
    try {
      const start = performance.now(),
        rate = +$('rate').value;
      let event,
        count = 0,
        hold = 0;
      do {
        const it = runner.next();
        if (it.done) {
          finish(it.value);
          return;
        }
        event = it.value;
        hold = receive(event);
        count++;
        if (
          hold ||
          count >=
            Math.max(
              1,
              Math.floor(
                (inFlight
                  ? 2
                  : event.kind === 'search' || event.kind === 'branch'
                    ? 26
                    : event.kind === 'replay'
                      ? 1
                      : 2) * rate,
              ),
            )
        )
          break;
      } while (performance.now() - start < 11);
      if (latest) {
        if (
          !manual &&
          (event.frame < 4 || event.kind === 'finished' || latest.now.frame % 18 === 0)
        )
          fit();
        paint();
      }
      if (inFlight && inFlight.actual.length)
        $('inspect').innerHTML = transferCards(inFlight, true);
      if (event.total && event.kind !== 'branch') {
        const f = event.frame / event.total,
          i = event.index - 1;
        const within = event.attempt ? (event.attempt - 1 + f) / event.budget : f;
        const pct =
          event.kind === 'replay'
            ? 0.8 + (0.2 * (i + f)) / draft.stages.length
            : (0.8 * (i + within * 0.85)) / draft.stages.length;
        const cur = pairMode
          ? (['source', 'cold', 'warm'].indexOf(arm) +
              (batch ? (batch.number - 1 + pct) / batch.total : pct)) /
            3
          : comparing
            ? (coldRun ? 0 : 0.5) + pct / 2
            : pct;
        progress = Math.max(progress, Math.min(1, cur));
        $('progress').firstElementChild.style.width = 100 * progress + '%';
      }
      at = time + Math.max(hold / rate, rate < 1 ? 36 : 0);
      raf = requestAnimationFrame(pump);
    } catch (e) {
      stop();
      error(e);
    }
  }
  let comparing = false;
  function* experiment(question, policy, view) {
    if (pairMode)
      return yield* A.paired($('source').value, question, policy, view, library, grid());
    let cold;
    if (comparing) {
      cold = yield* A.run(question, { ...policy, learn: false }, view);
      yield { kind: 'comparison' };
    }
    const result = yield* A.run(question, policy, view, library);
    if (cold) result.comparison = IO.comparison(cold, result);
    return result;
  }
  function transferCards(v, live = false) {
    return IO.channels(v)
      .filter(Boolean)
      .map((item) => comparisonPanel.card(item, live))
      .join('');
  }
  function run(compare = false) {
    if (runner) {
      stop();
      prepare();
      notice('已停止', '已丢弃未复核的候选，原场景保持不变', 'warn');
      return;
    }
    if (!prepare()) return;
    if (pairMode && (!draft.policy.learn || !draft.policy.transfer)) {
      notice('迁移已关闭', '启用历史学习和跨实验迁移，或切至多阶段实验进行独立实算。', 'warn');
      return;
    }
    if (compare && (!draft.policy.learn || !E.count(library))) {
      notice('暂不可对照', '请先开启历史学习，完成一组有调节变量的实验。', 'warn');
      return;
    }
    comparing = coldRun = !pairMode && compare;
    runner = experiment(draft.question, options(), (t) => {
      latest = t;
    });
    progress = 0;
    at = 0;
    ready();
    if (matchMedia('(max-width:830px)').matches)
      panel.querySelector('.wp-output').scrollIntoView({ block: 'start' });
    else panel.querySelector('.wp-output').scrollTop = 0;
    raf = requestAnimationFrame(pump);
  }
  $('pause').onclick = () => {
    if (!runner) return;
    paused = !paused;
    ready();
    if (paused) {
      cancelAnimationFrame(raf);
      notice('已暂停', '当前试算保留，继续后从当前步推进');
    } else {
      at = 0;
      notice('执行中', '继续积分');
      raf = requestAnimationFrame(pump);
    }
  };
  $('run').onclick = () => run();
  $('compare').onclick = () => run(true);
  $('plan').onclick = prepare;
  $('blank').onclick = () => {
    $('question').value = '';
    invalidate();
    $('question').focus();
  };
  function pair(i) {
    readGrid(null);
    $('picked').hidden = true;
    pairMode = true;
    $('pair').value = String(i);
    $('source').value = A.pairs[i][1];
    $('question').value = A.pairs[i][2];
    $('source').scrollTop = $('question').scrollTop = 0;
    $('more').open = false;
    prepare();
  }
  $('single').onclick = () => {
    pairMode = false;
    prepare();
  };
  $('paired').onclick = () => {
    if (pairMode) return;
    if (!$('source').value) pair(0);
    else {
      pairMode = true;
      prepare();
    }
  };
  $('pair').onchange = () => {
    if ($('pair').value !== 'custom') pair(+$('pair').value);
  };
  $('swap').onclick = () => {
    readGrid(null);
    $('picked').hidden = true;
    const q = $('question').value;
    $('question').value = $('source').value;
    $('source').value = q;
    $('pair').value = 'custom';
    prepare();
  };
  $('auto-source').onclick = () => {
    try {
      const s = A.suggest($('question').value, options(), grid());
      $('source').value = s.question;
      $('pair').value = 'custom';
      set('picked', s.why);
      $('picked').hidden = false;
      prepare();
    } catch (e) {
      error(e);
    }
  };
  for (const id of ['materials', 'loads', 'grid'])
    $(id).oninput = () => {
      $('picked').hidden = true;
      invalidate();
      if (id === 'grid') prepare();
    };
  $('question').oninput = $('source').oninput = () => {
    $('picked').hidden = true;
    if (pairMode) $('pair').value = 'custom';
    invalidate();
  };
  for (const id of [
    'auto',
    'align',
    'hardware',
    'limit',
    'backtrack',
    'learn',
    'transfer',
    'force-learning',
    'budget',
  ])
    $(id).onchange = () => {
      invalidate();
      if ($('question').value.trim()) prepare();
    };
  panel.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || runner) return;
    if (b.dataset.question !== undefined || b.dataset.recovery !== undefined) pairMode = false;
    if (b.dataset.question !== undefined) sample(+b.dataset.question);
    if (b.dataset.recovery !== undefined) {
      $('question').value = A.recovery[b.dataset.recovery][1];
      $('question').scrollTop = 0;
      prepare();
    }
    if (b.dataset.phase !== undefined) pick(+b.dataset.phase);
    if (b.dataset.returnStage !== undefined) pick(+b.dataset.returnStage);
    if (b.dataset.chart !== undefined) {
      const scroll = $('inspect').scrollTop;
      chartKey.set(selected, b.dataset.chart);
      details(selected);
      $('inspect').scrollTop = scroll;
      $('inspect').querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
    }
  };
  function readHistory() {
    historyLoaded = true;
    try {
      priorRaw = localStorage.getItem(historyKey);
    } catch {
      historyMode = 'session';
      return;
    }
    if (priorRaw !== null) {
      try {
        library = E.read(priorRaw);
      } catch {
        historyMode = 'invalid';
      }
    }
  }
  function persist(replace = false) {
    if (historyMode !== 'local' && !replace) return;
    try {
      // Another tab may have finished an experiment in the meantime.
      // Never overwrite a newer or unreadable library in the background.
      if (!replace && localStorage.getItem(historyKey) !== priorRaw) {
        historyMode = 'session';
        return;
      }
      const next = library.groups.length ? E.encode(library) : null;
      if (next === null) localStorage.removeItem(historyKey);
      else localStorage.setItem(historyKey, next);
      historyMode = 'local';
      priorRaw = next;
    } catch {
      historyMode = 'session';
    }
  }
  $('memory-out').onclick = () =>
    downloadable('world-lab.experience.json', E.encode(library), 'application/json;charset=utf-8');
  $('memory-in').onclick = () => $('memory-file').click();
  $('memory-file').onchange = async () => {
    const f = $('memory-file').files?.[0];
    $('memory-file').value = '';
    if (!f || runner) return;
    try {
      if (f.size > E.maxBytes) throw Error('学习文件超过大小上限');
      const incoming = E.read(await f.text());
      if (!E.count(incoming)) throw Error('文件中没有有效样本');
      if (
        !active ||
        runner ||
        !confirm(
          '用 ' + E.count(incoming) + ' 条数值样本替换本机学习库？已保存的问题与场景保持不变。',
        )
      )
        return;
      library = incoming;
      persist(true);
      ready();
      notice('已导入', E.count(incoming) + ' 条历史样本。每个提议都要独立实算。', 'ok');
    } catch (e) {
      error(e);
    }
  };
  $('memory-clear').onclick = () => {
    if (runner || !confirm('清空本机数值学习库？已保存的问题、实验文件和场景保持不变。')) return;
    library = E.empty();
    persist(true);
    ready();
    notice(
      '已清空',
      historyMode === 'local' ? '已移除本机数值样本。' : '仅清空当前会话，本机存储不可写。',
    );
  };
  const book = 'world-lab.protocols.1';
  let saved = [],
    writable = true;
  function optionsList() {
    $('load').innerHTML =
      '<option value="">已保存 · ' +
      saved.length +
      '</option>' +
      saved
        .map(
          (p, i) =>
            '<option value="' +
            i +
            '">' +
            (i + 1) +
            ' ' +
            safe(p.question.slice(0, 22)) +
            '</option>',
        )
        .join('');
  }
  function load(p) {
    const { question, policy } = p;
    pairMode = !!p.source;
    readGrid(p.grid);
    $('picked').hidden = true;
    if (pairMode) {
      $('source').value = p.source;
      $('pair').value = 'custom';
    }
    $('question').value = question;
    $('auto').checked = policy.repair;
    $('align').checked = policy.align;
    $('hardware').checked = policy.hardware;
    $('limit').value = policy.repairLimit;
    $('backtrack').checked = policy.backtrack ?? true;
    $('learn').checked = policy.learn ?? true;
    $('transfer').checked = policy.transfer ?? true;
    $('force-learning').checked = policy.forceLearning ?? true;
    $('budget').value = policy.branchBudget ?? 20;
    prepare();
  }
  $('edit').onclick = () => {
    if (!draft) return;
    const expanded = draft.stages
      .map(
        (s, i) =>
          '第' +
          (i + 1) +
          '阶段 ' +
          s.text +
          (s.until && !/达标即停/.test(s.text) ? '，达标即停' : '') +
          (i === 0 && draft.policy.restoreCooling && !/允许.*耗散/.test(s.text)
            ? '，允许恢复耗散'
            : ''),
      )
      .join('\n');
    if (expanded.length > 3600) {
      error(Error('展开后内容超过 3600 字，请先精简问题'));
      return;
    }
    $('question').value = expanded;
    invalidate();
    $('question').focus();
    $('question').setSelectionRange(0, 0);
    $('question').scrollTop = 0;
    notice('可编辑', '可修改、添加或删除阶段，再点拆解问题');
  };
  $('save').onclick = () => {
    try {
      const input = IO.input(
        $('question').value,
        options(),
        pairMode ? $('source').value : undefined,
        grid(),
      );
      if (!saved.some((p) => JSON.stringify(p) === JSON.stringify(input))) {
        if (saved.length >= 20) throw Error('已保存20个问题，请使用导出条件');
        localStorage.setItem(book, JSON.stringify([input, ...saved]));
        saved.unshift(input);
      }
      optionsList();
      notice('已保存', '问题和修正权限已保存到此浏览器', 'ok');
    } catch (e) {
      error(e);
    }
  };
  $('load').onchange = () => {
    const p = saved[$('load').value];
    if (p) load(p);
    $('load').value = '';
  };
  $('input').onclick = () => {
    try {
      downloadable(
        'world-lab.protocol-input.json',
        IO.input($('question').value, options(), pairMode ? $('source').value : undefined, grid()),
      );
    } catch (e) {
      error(e);
    }
  };
  $('load-source').onclick = () => $('source-file').click();
  $('source-file').onchange = async () => {
    const file = $('source-file').files?.[0];
    $('source-file').value = '';
    if (!file) return;
    try {
      if (file.size > 12000000) throw Error('文件超过12 MB');
      const saved = IO.read(await file.text());
      if (!active || runner || !pairMode) return;
      A.plan(saved.question, options());
      $('source').value = saved.question;
      $('pair').value = 'custom';
      invalidate();
      notice('来源已载入', '只取存档的研究问题作为 A，按当前权限重新运行。B 仍是你填写的目标。');
    } catch (e) {
      error(e);
    }
  };
  $('import').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const f = $('file').files?.[0];
    $('file').value = '';
    if (!f) return;
    try {
      if (f.size > 12000000) throw Error('文件超过12 MB');
      const q = IO.read(await f.text());
      if (active && !runner) load(q);
    } catch (e) {
      error(e);
    }
  };
  $('report').onclick = () =>
    downloadable('world-lab.protocol.md', IO.report(report), 'text/markdown;charset=utf-8');
  $('csv').onclick = () =>
    downloadable('world-lab.protocol.csv', IO.csv(report), 'text/csv;charset=utf-8');
  $('export').onclick = () => downloadable('world-lab.protocol.json', IO.packet(report));
  $('scene').onclick = () => downloadable('world-lab.protocol-scene.json', IO.scene(report));
  $('create').onclick = () => {
    try {
      publish(IO.scene(report).page);
    } catch (e) {
      error(e);
    }
  };
  $('request').onclick = async () => {
    if (request) {
      request.abort();
      return;
    }
    const controller = new AbortController();
    request = controller;
    set('request', '停止请求');
    proposal = null;
    $('proposal').hidden = true;
    const timeout = setTimeout(() => controller.abort(), 45000);
    try {
      const result = await LivePlanProvider.request(
        {
          endpoint: $('url').value,
          model: $('model').value,
          key: $('key').value,
          question: $('question').value,
          protocol: true,
        },
        controller.signal,
      );
      if (request !== controller || controller.signal.aborted) return;
      A.plan(result.text, options());
      proposal = result;
      $('proposal').hidden = false;
      $('proposal').querySelector('pre').textContent = [result.text, ...result.notes].join('\n');
      notice('已提议', '核对目标、约束及单位后，可转成可编辑草案');
    } catch (e) {
      if (request === controller) error(e);
    } finally {
      clearTimeout(timeout);
      if (request === controller) request = null;
      set('request', '发送问题并提议阶段');
      $('key').value = '';
    }
  };
  $('accept').onclick = () => {
    if (!proposal) return;
    $('question').value = proposal.text;
    prepare();
  };
  function hide() {
    active = false;
    stop();
    request?.abort();
    request = null;
    $('key').value = '';
    viewport.finishInput();
    el.classList.remove('wp-open');
    panel.hidden = true;
    toggle.textContent = '多阶段实验';
    el.querySelector('#wb-title').textContent = '搭建实验';
    toggle.setAttribute('aria-pressed', 'false');
  }
  function open(text, auto = false) {
    if (!active) {
      panel.hidden = false;
      active = true;
      el.classList.add('wp-open');
    }
    toggle.textContent = '单次搭建';
    toggle.setAttribute('aria-pressed', 'true');
    el.querySelector('#wb-title').textContent = '多阶段实验';
    if (!historyLoaded) readHistory();
    $('more').open =
      !(text || $('question').value) ||
      A.examples.some((q) => q[1] === (text || $('question').value));
    try {
      const rows = JSON.parse(localStorage.getItem(book) || '[]');
      if (!Array.isArray(rows) || rows.length > 20) throw Error();
      saved = rows.slice(0, 20).map((q) => IO.read(JSON.stringify(q)));
      writable = true;
    } catch {
      saved = [];
      writable = false;
    }
    $('save').title = writable ? '' : '本机存档不可读，已停止写入。可导出条件。';
    $('save').textContent = writable ? '保存问题' : '存档只读';
    optionsList();
    if (text) {
      pairMode = false;
      $('question').value = text;
      if (auto) run();
      else prepare();
    } else if (!$('question').value) sample(0);
    else {
      ready();
      paint();
    }
  }
  return { open, hide, pair, visible: () => active };
}
