'use strict';
// The optimizer, the user-facing preview and the editable lab share the same
// integrator. Closing this view cannot save a partial run over an existing page.
function createProtocolView({ el, safe, downloadable, publish, plot }) {
  const A = LiveProtocol,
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
        <div class="wp-row"><strong>研究问题</strong><span class="wp-grow"></span>
         <button id="wp-blank" class="wp-inline">新建空白</button><button id="wp-import" class="wp-inline">导入</button>
         <input id="wp-file" type="file" accept=".json" hidden>
        </div>
        <textarea id="wp-question" maxlength="3600" aria-label="多阶段研究问题" placeholder="写下目标，或用「先……然后……」指定阶段。每件器材可单独写一行。"></textarea>
        <div class="wp-row wp-launch">
          <button id="wp-plan">拆解问题</button>
          <button class="wb-accent" id="wp-run">▶　AI 运行并优化</button>
        </div>
        <div class="wp-picks" aria-label="可改写的问题">
          ${A.examples.map(([s], i) => '<button data-question="' + i + '">' + s + '</button>').join('')}
        </div>
        <details id="wp-settings"><summary>修正权限与推理设置</summary>
          <div class="wp-line"><label><input type="checkbox" id="wp-auto" checked> 允许失败后调整</label><label><input type="checkbox" id="wp-align" checked> 允许对准与接线</label></div>
          <div class="wp-line"><label><input type="checkbox" id="wp-hardware" checked> 允许加装设备</label>
           <label>每段最多修正 <select id="wp-limit">${[0, 1, 2, 3, 4, 5].map((i) => '<option value="' + i + '" ' + (i === 3 ? 'selected' : '') + '>' + i + '</option>').join('')}</select> 次</label></div>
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
  });
  const set = (key, v) => {
    $(key).textContent = v;
  };
  function notice(label, msg, type = 'normal') {
    set('chip', label);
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
      'hardware',
      'save',
      'input',
    ])
      $(id).disabled = busy;
    for (const el of panel.querySelectorAll('[data-question]')) el.disabled = busy;
    for (const id of ['export', 'report', 'csv']) $(id).disabled = busy || !report;
    $('create').disabled = $('scene').disabled = busy || !report?.verified;
    $('pause').hidden = !busy;
    set('pause', paused ? '继续' : '暂停');
    set('run', busy ? '停止试算' : report ? '重新运行并优化' : '▶　AI 运行并优化');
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
                  (IO.trials(current) || 1) +
                  ' 组 · 已复算'
              : s.why,
          ) +
          '</small></span><em>' +
          IO.status[status] +
          '</em></button>'
        );
      })
      .join('');
    set('strategy', draft?.strategy || '');
  }
  function details(i) {
    if (!draft) return;
    const s = cache[i] || draft.stages[i];
    set('title', String(i + 1).padStart(2, '0') + '　' + s.title);
    const results = IO.rows(s);
    const a = s.selected || s.last || s.original;
    const issues = (s.rounds || []).filter((v) => v.status !== 'accepted');
    let html = '';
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
              safe(IO.label[v.status] || v.status) +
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
        ? report.resolved + ' / ' + draft.stages.length + ' 阶段通过 · ' + report.frames + ' 步试算'
        : '本地规划 · 从空白起步',
    );
  function stop(reason) {
    cancelAnimationFrame(raf);
    runner?.return?.();
    runner = null;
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
    cache = [];
    selected = 0;
    progress = 0;
    chartKey.clear();
    for (const b of panel.querySelectorAll('[data-question]'))
      b.setAttribute('aria-pressed', A.examples[b.dataset.question][1] === $('question').value);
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
      draft = A.plan($('question').value, options());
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
      r.verified ? '复算通过' : '未全部通过',
      r.verified
        ? '从第 0 步连续复算一致 · ' + count + ' 次装置或环境修正。点击阶段核对。'
        : '第 ' + (selected + 1) + ' 阶段 · ' + (r.stages[selected].reason || '请核对实验设置'),
      r.verified ? 'ok' : 'warn',
    );
    $('inspect').scrollTop = 0;
    footer();
    ready();
    paint();
  }
  function receive(event) {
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
              Math.floor((event.kind === 'search' ? 26 : event.kind === 'replay' ? 1 : 2) * rate),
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
      if (event.total) {
        const f = event.frame / event.total,
          i = event.index - 1;
        const within = event.attempt ? (event.attempt - 1 + f) / event.budget : f;
        const pct =
          event.kind === 'replay'
            ? 0.8 + (0.2 * (i + f)) / draft.stages.length
            : (0.8 * (i + within * 0.85)) / draft.stages.length;
        progress = Math.max(progress, Math.min(1, pct));
        $('progress').firstElementChild.style.width = 100 * progress + '%';
      }
      at = time + Math.max(hold / rate, rate < 1 ? 36 : 0);
      raf = requestAnimationFrame(pump);
    } catch (e) {
      stop();
      error(e);
    }
  }
  function run() {
    if (runner) {
      stop('已丢弃未复核的候选，原场景保持不变');
      return;
    }
    if (!prepare()) return;
    runner = A.run(draft.question, options(), (t) => {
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
  $('run').onclick = run;
  $('plan').onclick = prepare;
  $('blank').onclick = () => {
    $('question').value = '';
    invalidate();
    $('question').focus();
  };
  $('question').oninput = () => invalidate();
  for (const id of ['auto', 'align', 'hardware', 'limit'])
    $(id).onchange = () => {
      invalidate();
      if ($('question').value.trim()) prepare();
    };
  panel.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b || runner) return;
    if (b.dataset.question !== undefined) sample(+b.dataset.question);
    if (b.dataset.phase !== undefined) pick(+b.dataset.phase);
    if (b.dataset.chart !== undefined) {
      const scroll = $('inspect').scrollTop;
      chartKey.set(selected, b.dataset.chart);
      details(selected);
      $('inspect').scrollTop = scroll;
      $('inspect').querySelector('[aria-pressed=true]')?.focus({ preventScroll: true });
    }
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
    $('question').value = question;
    $('auto').checked = policy.repair;
    $('align').checked = policy.align;
    $('hardware').checked = policy.hardware;
    $('limit').value = policy.repairLimit;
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
      const input = IO.input($('question').value, options());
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
      downloadable('world-lab.protocol-input.json', IO.input($('question').value, options()));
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
      $('question').value = text;
      if (auto) run();
      else prepare();
    } else if (!$('question').value) sample(0);
    else {
      ready();
      paint();
    }
  }
  return { open, hide, visible: () => active };
}
