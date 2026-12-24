(() => {
  'use strict';
  const S = LabSpec,
    E = WorkflowLab;
  const $ = (id) => document.getElementById(id);
  const safe = (t) =>
    String(t ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const copy = structuredClone;
  const format = (x, n = 3) => Number(x).toFixed(n);
  const symbols = {
    search: 'M16 16l5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0M7 10h7M10.5 6.5v7',
    stack: 'M4 4h16v4H4zM4 16h16v4H4zM12 8v8',
    graph: 'M4 3v17h17M7 14l4-5 4 3 6-8',
    network: 'M9 3h6v5H9zM3 16h6v5H3zM15 16h6v5h-6zM12 8v4M6 16v-4h12v4',
    plus: 'M4 12h16M12 4v16',
    x: 'M6 6l12 12M6 18 18 6',
    pencil: 'M5 15 16 4l4 4L9 19l-5 1zM14 6l4 4',
    upload: 'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
    download: 'M12 3v13m-5-5 5 5 5-5M4 15v5h16v-5',
    copy: 'M8 8h12v13H8zM15 5V3H4v13h1',
    play: 'M6 4l13 8-13 8z',
    up: 'M6 15l6-6 6 6',
    down: 'M6 9l6 6 6-6',
    predict: 'M3 16c4 0 5-10 9-10s5 10 9 10M3 20h18M17 4v5M14.5 6.5h5',
    simulate: 'M12 2 21 7v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10',
    verify: 'M6 12l4 4 8-9M21 12a9 9 0 1 1-9-9',
    reality:
      'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M2.5 12h19M12 2.5c-5 4.5-5 14.5 0 19 5-4.5 5-14.5 0-19',
    analyze: 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6M7 10h6M10 7v6',
    change: 'M5 4v16M5 9q0 5 6 5h8M15 10l4 4-4 4M2 7l3-3 3 3',
    summary: 'M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h6',
    save: 'M4 3h13l3 3v15H4zM8 3v6h8V3M8 20v-7h8v7',
    back: 'M11 5l-7 7 7 7M4 12h16',
  };
  const icon = (name, cls = '') =>
    `<i class="${cls}" aria-hidden="true"><svg viewBox="0 0 24 24" fill="${name === 'play' ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${symbols[name]}"/></svg></i>`;
  document.querySelectorAll('[data-icon]').forEach((el) => (el.outerHTML = icon(el.dataset.icon)));
  const templateIcons = ['predict', 'change', 'analyze', 'reality'];
  const DETAILS = {
    predict: '用 48 条合成轨迹拟合的 RBF 模型预测径向加速度。先封存 401 个采样点，再运行独立模拟。',
    simulate:
      '以 0.02 fs 的步长推进双体模拟，按 0.1 fs 采样。最后 8 fs 的间距与相对能量共同决定是否持续束缚。',
    verify: '两颗原子的位置误差逐帧取平均，报告首次达到阈值的时刻。阈值不影响束缚判定。',
    reality: '只对持续束缚的 H₂ 比较谐振常数。平衡核间距已参与建模，仅标记为校准值。',
    change: '复制同一初态，只改下方一个变量。原世界不会被改写。',
    analyze:
      '本机按证据生成假设和下一步建议。推理问题用于标记目标，执行内容由步骤与参数决定。外部 AI 默认为关闭。',
    summary: '只引用位于这一步之前的结果。摘要包含证据、适用范围和已运行的分析，可在报告中导出。',
  };
  const storageName = 'worldlab.design.flows.v1';
  let library = [],
    memoryOnly = false,
    timer = 0;
  try {
    const data = JSON.parse(localStorage.getItem(storageName) || '[]');
    if (!Array.isArray(data) || data.some((x) => S.check(S.draft, x))) throw new Error();
    library = data;
  } catch {
    memoryOnly = true;
  }
  let flow = copy(S.presets[0]),
    origin = 't0',
    selected = 0,
    dirty = false,
    reports = [],
    activeRun = -1;
  function toast(text) {
    $('toast').textContent = text;
    $('toast').hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => ($('toast').hidden = true), 3200);
  }
  function downloadable(filename, obj, type = 'application/json') {
    const a = document.createElement('a');
    const bytes = type === 'application/json' ? JSON.stringify(obj, null, 2) : obj;
    a.href = URL.createObjectURL(new Blob([bytes], { type }));
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1200);
  }
  const viewport = window.WorldViewport;
  const archiveKey = 'world-lab.runs.' + E.engine;
  let archiveAvailable = true,
    sessionClock = [];
  function restoreReports() {
    if (!viewport) return;
    try {
      const entries = JSON.parse(localStorage.getItem(archiveKey) || '[]');
      if (!Array.isArray(entries)) throw new Error();
      for (const item of entries.slice(0, 20)) {
        if (
          !Number.isSafeInteger(item?.time) ||
          !Number.isFinite(new Date(item.time).valueOf()) ||
          S.problems(item.workflow).length
        )
          continue;
        // Rebuild from validated inputs with this exact engine, never render imported output as fact.
        reports.push(E.run(item.workflow));
        sessionClock.push(item.time);
      }
      if (reports.length) activeRun = 0;
    } catch {
      archiveAvailable = false;
    }
  }
  function remember(r, extra = null) {
    if (viewport) ResearchLog.logRun(r, extra);
    reports.unshift(r);
    sessionClock.unshift(Date.now());
    if (reports.length > 20) {
      reports.pop();
      sessionClock.pop();
    }
    activeRun = 0;
    if (viewport && archiveAvailable) {
      try {
        localStorage.setItem(
          archiveKey,
          JSON.stringify(
            reports.map((entry, i) => ({ workflow: entry.workflow, time: sessionClock[i] })),
          ),
        );
      } catch {
        archiveAvailable = false;
        toast('存储不可用，请导出报告以保留本次实验');
      }
    }
  }
  const runLabel = (i) =>
    new Date(sessionClock[i]).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  function runFlow(draft) {
    try {
      const r = E.run(draft);
      remember(r);
      tab('report');
    } catch (e) {
      toast(e.message);
    }
  }
  function takeWorld() {
    try {
      const scene = viewport.capture();
      flow.scene = scene;
      editView();
      tab('edit');
      toast('已复制两颗原子与 ' + scene.planes.length + ' 块平面，保留当前工作流步骤');
    } catch (e) {
      toast(e.message);
    }
  }
  function loadWorld(data, options) {
    try {
      S.snapshot(data);
      tab('world');
      viewport.load(data, options);
      toast(options?.at ? '已载入末帧，可拖动时间轴回放' : '已载入初态，原场景保留在实验记录中');
    } catch (e) {
      toast(e.message);
    }
  }
  function sceneDetails(scene) {
    if (!scene.layout) return '';
    const h = scene.atoms;
    const details = h
      .map(
        (o, i) =>
          `<div class="coords"><b>H${i ? '₂' : '₁'}${o.parts.length ? ' · 自制' : ''}</b><span>(${[o.x, o.y, o.z].map((x) => format(x, 2)).join(', ')})</span></div>`,
      )
      .join('');
    const d = Math.hypot(...['x', 'y', 'z'].map((k) => h[0][k] - h[1][k]));
    return `<div class="spatial-summary"><div class="row"><b>三维快照</b><small>坐标 / Å</small></div>${details}<div class="row"><span>初距 ${format(d)} Å</span><span>${scene.planes.length} 块平面</span></div></div>`;
  }
  function actionsForRun(r) {
    if (!viewport) return '';
    return `<div class="run-bridge"><div><strong>${r.workflow.scene.layout ? '三维场景快照' : '模板场景'}</strong><p>${safe(E.location(r.workflow.scene).description)}</p></div>
      <div class="actions"><button class="btn primary" id="show-original">${icon('simulate')}${r.simulate ? '三维查看结果' : '三维查看初态'}</button>
      ${r.change ? '<button class="btn" id="show-changed">载入对照并叠图</button>' : ''}
      ${r.simulate ? '<button class="btn" id="episode">导出学习轨迹</button>' : ''}
      <button class="btn" id="explore">AI 学习此场景</button></div></div>`;
  }
  function bindReport(r) {
    if (!viewport) return;
    const scene = r.workflow.scene,
      at = r.simulate ? Hydrogen.FRAMES : 0;
    $('show-original').onclick = () =>
      loadWorld(scene, {
        at,
        label: '档案 · 原实验',
        reference: r.change ? WorldStudy.branch(r) : null,
      });
    if (r.change)
      $('show-changed').onclick = () =>
        loadWorld(WorldStudy.branch(r), { at, label: '档案 · 对照', reference: scene });
    if (r.simulate)
      $('episode').onclick = () => {
        try {
          downloadable('world-lab.episode.json', WorldStudy.episode(r));
        } catch (e) {
          toast(e.message);
        }
      };
    $('explore').onclick = () => {
      learning.setScene(scene, '实验档案');
      tab('learn');
    };
  }
  function showRecord(r) {
    const index = reports.indexOf(r);
    if (index < 0) remember(r);
    else activeRun = index;
    tab('report');
  }
  const learning = viewport
    ? createLearningView({
        toast,
        downloadable,
        icon,
        safe,
        loadWorld,
        remember,
        showRecord,
        tab,
        reports,
        viewport,
      })
    : null;
  const caseView = viewport ? createCaseView({ safe, icon, downloadable, toast }) : null;
  const inquiryView = viewport
    ? createInquiryView({
        safe,
        icon,
        toast,
        downloadable,
        tab,
        viewRecord: (id) => {
          materialView.select(id);
          tab('materials');
        },
      })
    : null;
  const materialView = viewport
    ? createMaterialView({
        icon,
        safe,
        downloadable,
        toast,
        viewport,
        tab,
        learning,
        showRecord,
        loadWorld,
      })
    : null;
  if (viewport) {
    restoreReports();
    document.addEventListener('investigate', (e) => {
      if (e.detail.particle) inquiryView.preset(e.detail.particle);
      else inquiryView.open(e.detail.record);
      tab('inquiry');
    });
    $('wm-plane-lab').addEventListener('open-product', (e) => {
      materialView.select(e.detail);
      tab('materials');
    });
    $('wm-plane-lab').addEventListener('pair-complete', () => {
      try {
        const scene = viewport.capture();
        remember(E.run({ ...copy(S.presets[0]), scene }));
        if (archiveAvailable) toast('实验已存入档案');
      } catch (e) {
        toast('实验未归档 · ' + e.message);
      }
    });
    $('to-flow').onclick = $('bind').onclick = takeWorld;
    $('apply').onclick = () => loadWorld(flow.scene);
    $('world-report').onclick = () => {
      try {
        runFlow({ ...copy(S.presets[0]), scene: viewport.capture() });
      } catch (e) {
        toast(e.message);
      }
    };
  }

  const live = viewport
    ? createLiveStudio({
        safe,
        icon,
        tab,
        downloadable,
        goRecord(id) {
          materialView.select(id);
          tab('materials');
        },
      })
    : null;
  const showComparison = $('compare') ? createPairReview($('compare'), { tab, downloadable }) : null;
  const directViews = ['compare', 'inquiry', 'materials'];
  function tab(view) {
    $('toast').hidden = true;
    if (live && view !== 'bench' && !$('bench').hidden) live.leave();
    if (viewport && view !== 'world' && !$('world').hidden) viewport.leave();
    document.querySelectorAll('main').forEach((el) => (el.hidden = el.id !== view));
    document.querySelectorAll('[data-tab]').forEach((el) => {
      if (el.dataset.tab === view) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    });
    if (view === 'bench') live.enter();
    if (view === 'compare') showComparison();
    if (view === 'world') viewport.enter();
    if (view === 'inquiry') inquiryView.show();
    if (view === 'evidence') caseView.show();
    if (view === 'learn') learning.show();
    if (view === 'materials') materialView.show();
    if (view === 'report') reportView();
    if (view === 'system') systemView();
    if (live && /^https?:$/.test(location.protocol)) {
      const url = new URL(location.href);
      if (directViews.includes(view)) url.searchParams.set('view', view);
      else url.searchParams.delete('view');
      if (view !== 'evidence' && /^#evidence\b/.test(url.hash)) url.hash = '';
      if (url.href !== location.href) history.replaceState(history.state, '', url);
    }
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('[data-tab]').forEach(
    (b) =>
      (b.onclick = () => {
        if (
          viewport &&
          !$('world').hidden &&
          b.dataset.tab === 'edit' &&
          viewport.isPair() &&
          !dirty &&
          origin === 't0'
        )
          return takeWorld();
        tab(b.dataset.tab);
      }),
  );
  const canLeave = () => !dirty || confirm('当前还有未保存的编辑，确定放弃这份草稿吗？');
  function loadFlow(f, id) {
    if (!canLeave()) return;
    const retained =
      viewport && flow.scene.layout && (id.startsWith('t') || id === 'new')
        ? copy(flow.scene)
        : null;
    flow = copy(f);
    if (retained) flow.scene = retained;
    origin = id;
    dirty = id === 'import';
    selected = flow.steps.length ? 0 : -1;
    editView();
    tab('edit');
    if (retained) toast('已保留三维快照，可在「世界初态」恢复模板布局');
  }
  function libraryView() {
    const item = (id, x, ic, label = '') =>
      `<button type="button" class="entry" data-source="${id}" title="${safe(x.name)}" aria-pressed="${id === origin}">${icon(ic)}<span>${safe(x.name)}</span><b>${label}</b></button>`;
    $('templates').innerHTML = S.presets.map((x, i) => item('t' + i, x, templateIcons[i])).join('');
    $('saved').innerHTML = library.length
      ? library
          .map((x, i) => item('u' + i, x, 'stack', 'v' + x.revision))
          .reverse()
          .join('')
      : '<p class="subtle">保存后可在这里重新打开。</p>';
    $('saved-count').textContent = library.length;
    if (memoryOnly) {
      $('local').textContent = '存储不可用或格式异常，当前仅在内存中保存。请导出备份。';
      $('local').style.display = 'block';
    }
    document.querySelectorAll('[data-source]').forEach(
      (b) =>
        (b.onclick = () => {
          const [tag, ...num] = b.dataset.source;
          loadFlow((tag === 't' ? S.presets : library)[Number(num.join(''))], b.dataset.source);
        }),
    );
  }
  function resizeName() {
    $('flow-name').style.width =
      Math.max(
        70,
        [...flow.name].reduce((sum, x) => sum + (/[\u2e80-\uffff]/.test(x) ? 22 : 13), 10),
      ) + 'px';
  }
  function editView() {
    libraryView();
    $('flow-name').value = flow.name;
    $('question').value = flow.question;
    resizeName();
    $('origin').textContent = origin.startsWith('t')
      ? '内置模板'
      : origin.startsWith('u')
        ? '我的版本 v' + flow.revision
        : origin === 'import'
          ? '导入副本'
          : '空白草稿';
    $('save').innerHTML = icon('save') + (origin.startsWith('u') ? '保存新版本' : '保存副本');
    settingsView();
    stepView();
    selectedView();
    validate();
  }
  function validate() {
    const problems = S.problems(flow);
    $('dirty').textContent = dirty
      ? '草稿未保存'
      : origin.startsWith('t')
        ? '编辑不会覆盖模板'
        : '';
    $('problems').hidden = !problems.length || !flow.steps.length;
    $('problems').textContent = problems.join(' · ');
    $('status').textContent = problems.length ? '待完善' : '校验通过';
    $('status').classList.toggle('off', Boolean(problems.length));
    $('run').disabled = Boolean(problems.length);
    $('run').title = problems[0] || '在独立的初态副本上运行';
  }
  function changed() {
    dirty = true;
    validate();
  }
  $('new').onclick = () => {
    loadFlow(S.blank(), 'new');
    if (origin === 'new') $('flow-name').select();
  };
  $('flow-name').oninput = (e) => {
    flow.name = e.target.value;
    resizeName();
    changed();
  };
  $('question').oninput = (e) => {
    flow.question = e.target.value;
    changed();
  };
  $('save').onclick = () => {
    const issue = S.check(S.draft, flow);
    if (issue) return toast(issue);
    const draft = copy(flow);
    draft.revision =
      Math.max(0, ...library.filter((x) => x.name === draft.name).map((x) => x.revision)) + 1;
    if (draft.revision > 1000000) return toast('请换一个名称后保存');
    library.push(draft);
    if (!memoryOnly)
      try {
        localStorage.setItem(storageName, JSON.stringify(library));
      } catch {
        memoryOnly = true;
      }
    flow = copy(draft);
    origin = 'u' + (library.length - 1);
    dirty = false;
    editView();
    toast(
      memoryOnly
        ? '只保存在本次会话，请导出文件'
        : '已保存为「' + flow.name + '」v' + flow.revision,
    );
  };
  $('export-flow').onclick = () => {
    const issue = S.check(S.draft, flow);
    if (issue) return toast(issue);
    downloadable('world-lab-v' + flow.revision + '.flow.json', flow);
  };
  $('import').onclick = () => $('upload').click();
  $('upload').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 262144) return toast('导入文件不能超过 256 KiB');
    try {
      const parsed = JSON.parse(await file.text());
      const value = parsed?.format === 'world-lab/report-1' ? parsed.workflow : parsed;
      const issue = S.check(S.draft, value);
      if (issue) return toast('无法导入 · ' + issue);
      loadFlow(value, 'import');
    } catch {
      toast('无法读取工作流，请检查 JSON 格式');
    }
  };
  $('run').onclick = () => runFlow(flow);
  window.addEventListener('beforeunload', (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  function summaryText(s) {
    if (s.kind === 'verify') return '平均位置误差 · 阈值 ' + s.threshold + ' Å';
    if (s.kind === 'change') return E.fields[s.field] + '  →  ' + E.display(s.field, s.value);
    if (s.kind === 'summary')
      return (s.style === 'audit' ? '完整' : '精简') + '报告 · 可导出 Markdown';
    if (s.kind === 'analyze')
      return (
        { always: '每次运行', bound: '仅持续束缚时', unbound: '明确未束缚时' }[s.when] +
        ' · ' +
        focusNames[s.focus]
      );
    return S.kinds[s.kind].note;
  }
  const focusNames = {
    outcome: '解释模拟结局',
    accuracy: '分析预测误差',
    change: '解释变量影响',
    reality: '分析现实偏差',
  };
  function stepView() {
    const a = flow.steps;
    $('count').textContent = a.length + ' 步';
    $('steps').innerHTML = a.length
      ? a
          .map((s, i) => {
            const d = S.kinds[s.kind];
            const control = (op, ic, label, disabled = false) =>
              `<button class="ico ${op}" data-op="${op}" title="${label}" aria-label="${label}${d.title}" ${disabled ? 'disabled' : ''}>${icon(ic)}</button>`;
            return `<li data-index="${i}" class="step ${selected === i ? 'active' : ''}"><button class="pick" data-op="select" aria-pressed="${selected === i}"><span class="pos">${String(i + 1).padStart(2, '0')}</span>${icon(s.kind, 'glyph ' + s.kind)}<span><strong>${d.title}</strong><small>${safe(summaryText(s))}</small></span></button>
    <div class="controls">${control('up', 'up', '上移', i === 0)}${control('down', 'down', '下移', i === a.length - 1)}${control('remove', 'x', '移除')}</div></li>`;
          })
          .join('')
      : '<li class="empty">' +
        icon('stack') +
        '<h2>从一个问题开始</h2><p class="muted">选择初态，添加预测或模拟步骤。<br>只保存草稿时，可以保持空白。</p></li>';
    $('add').disabled = a.length === S.kindIds.length;
  }
  $('steps').onclick = (e) => {
    const b = e.target.closest('[data-op]');
    if (!b) return;
    const i = Number(b.closest('li').dataset.index),
      op = b.dataset.op;
    const a = flow.steps;
    if (op === 'select') selected = i;
    else {
      if (op === 'remove') {
        a.splice(i, 1);
        selected = Math.min(i, a.length - 1);
      } else {
        selected = i + (op === 'up' ? -1 : 1);
        [a[selected], a[i]] = [a[i], a[selected]];
      }
      changed();
    }
    stepView();
    selectedView();
    if (op === 'select' && innerWidth <= 740) $('selected').scrollIntoView({ block: 'nearest' });
  };
  $('close').onclick = () => $('choose').close();
  $('add').onclick = () => {
    $('choices').innerHTML = S.kindIds
      .map((k) => {
        const exists = flow.steps.some((s) => s.kind === k);
        return `<button class="choice" data-kind="${k}" ${exists ? 'disabled' : ''}>${icon(k, 'glyph ' + k)}<span><strong>${S.kinds[k].title}</strong><small>${S.kinds[k].note}</small></span>${exists ? '已添加' : icon('plus')}</button>`;
      })
      .join('');
    $('choose').showModal();
  };
  $('choices').onclick = (e) => {
    const k = e.target.closest('[data-kind]')?.dataset.kind;
    if (!k || flow.steps.some((s) => s.kind === k)) return;
    const a = flow.steps;
    const priorities = {
      predict: 1,
      simulate: 2,
      verify: 3,
      change: 4,
      reality: 5,
      analyze: 6,
      summary: 7,
    };
    selected = a.findIndex((s) => priorities[s.kind] > priorities[k]);
    if (selected < 0) selected = a.length;
    const step = S.stepOf(k);
    if (k === 'change' && S.controls(flow.scene).speed === step.value) step.value = 0.085;
    a.splice(selected, 0, step);
    $('choose').close();
    changed();
    stepView();
    selectedView();
    document.querySelector('.step.active')?.scrollIntoView({ block: 'nearest' });
  };
  const picker = (id, title, map, key) =>
    `<label class="field">${title}<select id="${id}">${Object.entries(map)
      .map(([k, t]) => `<option value="${k}" ${k === String(key) ? 'selected' : ''}>${t}</option>`)
      .join('')}</select></label>`;
  function numberInput(id, value, min, max, step, desc) {
    return `<input aria-label="${desc}" type="number" min="${min}" max="${max}" step="${step}" id="${id}" value="${value}">`;
  }
  function readNumber(e, prev) {
    const x = e.target,
      v = x.valueAsNumber;
    if (!Number.isFinite(v) || v < Number(x.min) || v > Number(x.max)) {
      x.value = prev;
      toast('有效范围为 ' + x.min + ' 至 ' + x.max);
      return prev;
    }
    return v;
  }
  function selectedView() {
    const s = flow.steps[selected],
      box = $('selected');
    if (!s) {
      box.innerHTML = '<h2>步骤设置</h2><p class="muted">添加步骤后，再设置参数和执行条件。</p>';
      return;
    }
    const k = s.kind;
    let options = '';
    if (k === 'verify')
      options = `<label class="row field">误差阈值 / Å ${numberInput('threshold', s.threshold, 0.0001, 1, 0.001, '误差阈值')}</label>`;
    if (k === 'summary')
      options = picker(
        'style',
        '报告详略',
        { audit: '完整 · 含预测与模拟记录', short: '精简 · 保留核验结论' },
        s.style,
      );
    if (k === 'analyze')
      options =
        picker('focus', '推理任务', focusNames, s.focus) +
        picker(
          'when',
          '执行条件',
          { always: '每次运行', bound: '仅持续束缚时', unbound: '明确未束缚时（不含暂未判定）' },
          s.when,
        );
    if (k === 'change') {
      const field = s.field,
        prop = S.controlsSchema.properties[field];
      options =
        picker('field', '改变哪个变量', E.fields, field) +
        (field === 'barrier'
          ? picker('alt', '对照世界的平面', { true: '隔离', false: '穿透' }, s.value)
          : `<label class="row field">对照值 / ${E.units[field]} ${numberInput('alt', s.value, prop.minimum, prop.maximum, 0.001, '对照值')}</label>`);
    }
    box.innerHTML = `<h2>${icon(k, 'glyph ' + k)}${S.kinds[k].title}</h2>${options}<p class="muted">${DETAILS[k]}</p>`;
    box.querySelectorAll('input,select').forEach(
      (inp) =>
        (inp.onchange = (e) => {
          const key = inp.id;
          if (key === 'threshold') s.threshold = readNumber(e, s.threshold);
          else if (key === 'field') {
            s.field = inp.value;
            s.value = {
              speed: S.controls(flow.scene).speed === 0.3 ? 0.085 : 0.3,
              strength: S.controls(flow.scene).strength === 1 ? 1.2 : 1,
              damping: S.controls(flow.scene).damping === 0 ? 0.055 : 0,
              barrier: !S.controls(flow.scene).barrier,
            }[s.field];
            selectedView();
          } else if (key === 'alt')
            s.value = s.field === 'barrier' ? inp.value === 'true' : readNumber(e, s.value);
          else s[key] = inp.value;
          changed();
          stepView();
        }),
    );
  }
  function atomView() {
    const z = S.controls(flow.scene),
      length = 14 + Math.abs(z.speed) * 42,
      sign = z.speed >= 0 ? 1 : -1;
    const orb = (x, id) =>
      `<g transform="translate(${x} 54)"><circle r="36" fill="url(#haze${id})"/><circle r="13" fill="url(#ball${id})"/><ellipse rx="24" ry="9" transform="rotate(-39)" stroke="#e3fafc" opacity=".32" fill="none"/><circle cx="-17" cy="16" r="2" fill="#c7f3fa"/></g>`;
    const gradients = [
      ['a', '#74ead3', '#168885'],
      ['b', '#c1c1ff', '#606cd9'],
    ]
      .map(
        ([k, a, b]) =>
          `<radialGradient id="ball${k}" cx=".36" cy=".28" r=".73"><stop stop-color="#fff"/><stop offset=".24" stop-color="${a}"/><stop offset=".78" stop-color="${b}"/><stop offset="1" stop-color="#1b3658"/></radialGradient><radialGradient id="haze${k}"><stop stop-color="${a}" stop-opacity=".46"/><stop offset="1" stop-color="${a}" stop-opacity="0"/></radialGradient>`,
      )
      .join('');
    $('atoms').innerHTML =
      `<svg viewBox="0 0 288 107" role="img" aria-label="双氢相向或背向运动及平面作用的示意图"><defs>${gradients}
    <pattern id="net" width="21" height="12" patternUnits="userSpaceOnUse"><path d="M0 6 10.5 0 21 6 10.5 12Z" stroke="#44657c" fill="none" stroke-width=".6"/></pattern></defs>
    <path d="M0 54H288M144 0V107" stroke="#284059" stroke-dasharray="3 4"/>
    <path d="M0 87 145 17 288 87V107H0Z" fill="url(#net)" opacity=".64"/>
    <g stroke="${z.barrier ? '#ffcc7d' : '#92d9d2'}" stroke-dasharray="${z.barrier ? '0' : '4 3'}" fill="${z.barrier ? '#e9b361' : '#9ed8e6'}" fill-opacity="${z.barrier ? '.32' : '.09'}"><path d="M106 10 143 29 143 95 106 76Z"/></g>
    ${orb(58, 'a')}${orb(230, 'b')}
    <g stroke-width="1.6" stroke-linecap="round" fill="none" stroke-linejoin="round">
      ${z.speed ? `<path d="M${58 + 17 * sign} 54h${sign * length}l${-sign * 5} -4m0 8 ${5 * sign} -4" stroke="#7de9d5"/>` : ''}
      <path d="M210 54h-24l5 -4m0 8-5-4" stroke="#b6b5ff"/>
    </g>
    <g font-family="Segoe UI,sans-serif" font-size="10" fill="#e3fbfa"><text x="50" y="21">H ₁</text><text x="222" y="21">H ₂</text><text x="12" y="97" opacity=".72">初态示意</text><text x="274" y="97" text-anchor="end" opacity=".72">3.8 Å</text></g></svg>`;
  }
  function settingsView() {
    const s = S.controls(flow.scene);
    $('atoms').hidden = !!flow.scene.layout;
    if ($('bound-scene')) $('bound-scene').innerHTML = sceneDetails(flow.scene);
    $('reset').textContent = flow.scene.layout ? '恢复模板初态' : '恢复默认';
    atomView();
    const specs = [
      ['speed', 0.001, 'H₁ 的 X 初速度', 'Å/fs'],
      ['strength', 0.01, '相互作用强度', '×'],
      ['damping', 0.001, '环境耗散', 'fs⁻¹'],
    ];
    $('settings').innerHTML =
      `<div class="seg"><button id="allow" aria-pressed="${!s.barrier}">平面穿透</button><button id="block" aria-pressed="${s.barrier}">平面隔离</button></div>` +
      specs
        .map(([k, step, label, unit]) => {
          const { minimum: min, maximum: max } = S.controlsSchema.properties[k];
          return `<div class="field"><label class="row"><span>${label} <small>/ ${unit}</small></span>${numberInput(k, s[k], min, max, step, label)}</label>
      <input type="range" min="${min}" max="${max}" step="${step}" id="${k}-range" aria-label="调节${label}" value="${s[k]}"></div>`;
        })
        .join('');
    if (flow.scene.layout) {
      const buttons = $('settings').querySelector('.seg');
      buttons.insertAdjacentHTML(
        'beforebegin',
        '<p class="field plane-title">' +
          (flow.scene.planes.length ? '第一块平面' : '当前场景无平面') +
          '</p>',
      );
      buttons.hidden = !flow.scene.planes.length;
    }
    for (const id of ['block', 'allow'])
      $(id).onclick = () => {
        flow.scene = S.change(flow.scene, 'barrier', id === 'block');
        settingsView();
        changed();
      };
    for (const [k] of specs) {
      $(k).onchange = (e) => {
        s[k] = readNumber(e, s[k]);
        flow.scene = S.change(flow.scene, k, s[k]);
        $(k + '-range').value = s[k];
        atomView();
        changed();
      };
      $(k + '-range').oninput = (e) => {
        s[k] = e.target.valueAsNumber;
        flow.scene = S.change(flow.scene, k, s[k]);
        $(k).value = s[k];
        atomView();
        changed();
      };
    }
  }
  $('reset').onclick = () => {
    flow.scene = origin.startsWith('t')
      ? copy(S.presets[Number(origin.slice(1))].scene)
      : { ...S.base };
    settingsView();
    changed();
  };

  function chart(r) {
    const lines = [
      [r.simulate?.distanceA, '#008375', '模拟', ''],
      [r.predict?.distanceA, '#5864cf', '预测', '5 4'],
      [r.change?.distanceA, '#d98524', '单变量对照', ''],
    ].filter((l) => l[0]);
    const ceiling = Math.max(1, Math.ceil(Math.max(...lines.flatMap((l) => l[0])) / 4)) * 4;
    const key = lines
      .map(
        ([, color, label, dash]) =>
          `<label><span style="border-color:${color};${dash ? 'border-top-style:dashed' : ''}"></span>${label}</label>`,
      )
      .join('');
    const points = (arr) =>
      arr
        .map((y, i) => `${format(36 + (i * 560) / 400, 1)},${format(202 - (y * 184) / ceiling, 2)}`)
        .join(' ');
    const trace = lines
      .map(
        ([arr, color, , dash]) =>
          `<polyline points="${points(arr)}" stroke="${color}" fill="none" stroke-width="2.3" stroke-linejoin="round" stroke-dasharray="${dash}"/>`,
      )
      .join('');
    const grid = Array.from(
      { length: 5 },
      (_, i) =>
        `<text x="24" y="${206 - i * 46}" text-anchor="end">${(ceiling * i) / 4}</text><path d="M36 ${202 - i * 46}H596" stroke="#dfe6ef"/><text x="${36 + i * 140}" y="223" text-anchor="middle">${10 * i}</text>`,
    ).join('');
    return `<div class="row"><h2>核间距 / Å</h2><div class="figure-key">${key}</div></div>
    <svg viewBox="0 0 620 240" class="chart" aria-label="核间距随时间变化的曲线"><g font-size="12" fill="#62758c">${grid}<text x="315" y="237" text-anchor="middle">时间 / fs</text></g>${trace}</svg>
    ${r.verify ? `<p class="hint">误差阈值 ${r.verify.threshold} Å　${r.verify.firstFs === null ? '本次未达到' : '首次达到于 ' + format(r.verify.firstFs, 1) + ' fs'}。曲线表示核间距，误差按两个原子的三维位置分别计算。</p>` : ''}`;
  }
  const signed = (x) => (x > 0 ? '+' : '') + format(x, 2);
  function realView(x) {
    return `<div class="box"><div class="row"><h2>与现实对比</h2><span class="tag">${{ unavailable: '不适用', estimate: '近似比较', custom: '自定义世界' }[x.state]}</span></div>
    ${
      x.calculated !== null
        ? `<h3>H₂ 基态谐振常数 ωₑ / cm⁻¹</h3><div class="pair">
      <div><span class="muted">模型估计</span><b>${format(x.calculated, 2)}</b></div>
      <div><span class="muted">NIST 参考</span><b>${x.reference}</b></div>
      <div><span class="muted">相对差</span><b>${signed(x.percent)}%</b></div></div>
      <p>模型减参考为 ${signed(x.delta)} cm⁻¹。${x.state === 'custom' ? '相对默认世界的变化为 ' + signed(x.worldShift) + ' cm⁻¹。' : ''}</p>`
        : ''
    }
    <p class="muted">${x.reason}</p>
    <div class="line"></div><p>平衡核间距 ${x.equilibrium.parameter} Å　<span class="tag">校准输入</span></p>
    <p class="muted">模型已写入这个数值，不能再次用作独立验证，也不能与单个时刻的核间距直接比较。</p>
    <p><a href="${x.url}" rel="noreferrer" target="_blank">${x.source} ↗</a></p></div>`;
  }
  function markdown(r) {
    const x = r.summary;
    const sanitize = (s) =>
      String(s)
        .replace(/[\r\n]+/g, ' ')
        .replace(/([\\#`*<>\[\]_!|])/g, '\\$1');
    const text = [
      '# ' + sanitize(r.workflow.name),
      '## ' + sanitize(x.title),
      x.conditions,
      x.conclusion,
      '## 证据',
      x.evidence.map((t) => '- ' + t).join('\n'),
    ];
    if (x.hypothesis) text.push('## 原因假设', x.hypothesis, '## 下一次复验', x.nextTest);
    if (r.reality)
      text.push(
        '## 现实对比',
        '[NIST Chemistry WebBook · H₂](' + r.reality.url + ')',
        '平衡核间距 0.74144 Å 是模型输入，不能用于独立验证。',
      );
    text.push('## 限制', x.limits.join(''), '工作流版本 ' + r.workflow.revision + ' · ' + r.engine);
    return text.join('\n\n') + '\n';
  }
  function reportView() {
    const r = reports[activeRun],
      el = $('report');
    if (!r) {
      el.innerHTML = `<div class="empty">${icon('graph')}<h1>还没有实验报告</h1><p class="muted">运行任意工作流后，可在这里核对证据并导出记录。</p><button class="btn primary" id="back" style="margin:20px auto">返回工作流</button></div>`;
      $('back').onclick = () => tab('edit');
      return;
    }
    const w = r.workflow,
      x = r.summary,
      a = r.simulate || r.predict;
    const tile = (label, value, note) =>
      `<div class="tile"><span class="muted">${label}</span><strong>${value}</strong><small>${note}</small></div>`;
    el.innerHTML = `<div class="report-tools"><div><h1>${safe(w.name)}</h1><p class="muted">${safe(w.question)}</p></div>
    <div class="actions"><button id="back" class="btn">${icon('back')}回到编辑</button><button class="btn" id="reopen">载入这次初态与流程</button>
      <button class="btn" id="json">${icon('download')}记录 JSON</button>${x ? `<button class="btn primary" id="md">${icon('download')}总结 MD</button>` : ''}</div></div>
    <div class="report-tools"><select id="history" aria-label="切换报告">${reports.map((v, i) => `<option value="${i}" ${i === activeRun ? 'selected' : ''}>${runLabel(i)} · ${safe(v.workflow.name)} · ${E.titles[(v.simulate || v.predict).result]}</option>`).join('')}</select>
      <span class="muted">${viewport && archiveAvailable ? '本机自动保留最近 20 次初态，重开时按版本复算。' : '仅本次打开有效，请在刷新前导出。'}</span></div>
    ${actionsForRun(r)}
    <div class="tiles">${tile(r.simulate ? '模拟结局' : '仅模型预测', E.titles[a.result], r.simulate && r.predict ? '预测为「' + E.titles[r.predict.result] + '」' : '观察窗口 40 fs')}
      ${tile('最近核间距', format(a.closest) + ' Å', '发生在 ' + format(a.closestTime, 1) + ' fs')}
      ${tile('平均位置误差', r.verify ? format(r.verify.mae, 5) + ' Å' : '未核验', r.verify ? '峰值 ' + format(r.verify.peak, 5) + ' Å' : '可添加核验预测步骤')}
      ${r.change ? tile('对照结局', E.titles[r.change.result], E.fields[r.change.field] + '已改变') : tile('末帧相对能量', format(a.endEnergy) + ' eV', '采样间隔 0.1 fs')}</div>
    <div class="report-grid"><div class="stack"><div class="box">${chart(r)}</div>
      ${r.change ? `<div class="box"><h2>单变量对照</h2><p>只改变${E.fields[r.change.field]}，从 ${E.display(r.change.field, r.change.from)} 调到 ${E.display(r.change.field, r.change.to)}。模拟结局从「${E.titles[a.result]}」变为「${E.titles[r.change.result]}」。</p></div>` : ''}
      ${r.reality ? realView(r.reality) : ''}
      <div class="box"><h2>执行记录</h2><div class="trace">${r.trace.map((t) => `<span class="${t.state === 'skipped' ? 'skip' : ''}">${S.kinds[t.step].title} · ${t.state === 'skipped' ? '条件未满足，跳过' : '完成'}</span>`).join('')}</div></div>
    </div><div class="stack">
    <div class="box"><div class="row"><h2>${x ? '实验总结' : '运行证据'}</h2><span class="tag">${x ? '本机生成' : '未添加总结'}</span></div>
      ${x ? `<p class="headline">${x.conclusion}</p><p class="muted">${x.conditions}</p>` : ''}
      <ul>${(x ? x.evidence : r.observations.map((o) => o.text)).map((text) => `<li>${safe(text)}</li>`).join('')}</ul>
      ${
        r.analyze
          ? `<div class="line"></div><h3>原因假设 · 本机规则分析</h3><p>${safe(r.analyze.hypothesis)}</p>
        <p class="muted">依据　${r.analyze.evidence.map((k) => S.kinds[k].title).join('、')}</p>
        <div class="result-band"><b>下一次复验</b><p>${safe(r.analyze.nextTest)}</p></div>
        <button class="btn" id="advice">${icon('download')}导出 AI 分析输入</button>`
          : ''
      }
      ${x ? `<h3>适用范围</h3><p class="muted">${safe(x.limits.join(''))}</p>` : ''}
    </div>
    <p class="subtle">运行使用独立快照。这里的分析由证据规则生成，没有调用外部语言模型。</p>
    </div></div>`;
    bindReport(r);
    $('history').onchange = (e) => {
      activeRun = Number(e.target.value);
      reportView();
    };
    $('back').onclick = () => tab('edit');
    $('reopen').onclick = () => loadFlow(w, 'import');
    $('json').onclick = () => downloadable('world-lab.report.json', r);
    if ($('advice'))
      $('advice').onclick = () => downloadable('world-lab.advice.json', r.adviceRequest);
    if (x)
      $('md').onclick = () =>
        downloadable('world-lab.summary.md', markdown(r), 'text/markdown;charset=utf-8');
  }

  const layers = {
    screen: [
      '工作台',
      '浏览器',
      '只处理编辑、保存和呈现。每次运行都冻结一份工作流和初态，后续修改不影响已生成的报告。',
    ],
    http: [
      'AI API',
      '本机 HTTP',
      '外部程序可向本机接口提交预测与工作流。需要单独启动 Node.js 进程，使用临时令牌。页面本身不会启动服务。',
    ],
    mcp: [
      'MCP',
      '标准输入输出',
      'AI 客户端启动本地子进程。握手后可调用十五个工具，包含分子成键与断键探测、连续推演与干预对照、斜面碰撞辨识、仪表学习、气缸、宏观碰撞、三维积分、22 个案例计算、性质探究、瞬时观测、扫描与学习。接口只操作请求副本，不能改写玩家场景或读取实验档案。',
    ],
    service: [
      '工作流执行器',
      '格式校验 → 顺序检查 → 快照 → 运行记录',
      '先检查参数、步骤顺序与依赖。模拟与预测使用相同初态。只有条件明确不成立时才跳步，非法输入会阻止执行。',
    ],
    model: [
      '预测模型',
      '本地 RBF',
      '根据模拟轨迹学习径向加速度。平面和耗散使用共享规则。模型推演在模拟前完成。',
    ],
    physics: [
      '模拟内核',
      '固定步长',
      '使用独立的 Morse 势推进。对照步骤复制初态，只改变一个指定变量，再由内核运行。',
    ],
    data: [
      '现实参考',
      '固定数据版本',
      '只在物质和物理量可比时计算差值。区分校准输入、自定义规则和不可比较的物质状态。',
    ],
    ledger: [
      '证据与报告',
      '预测 · 模拟 · 差异 · 限制',
      '把各步骤的记录与来源保留在报告中。总结由已有证据构造。每项外部建议都必须引用已执行步骤，不能覆盖数值结果。',
    ],
    adviser: [
      '外部 AI 接口',
      '可选 · 默认关闭',
      '由受信任的宿主注入语言模型。输入为问题、世界参数和必要测量摘要。返回假设、引用和复验方法，不接受可执行命令。',
    ],
  };
  let selectedLayer = 'service',
    channel = 'api',
    action = 'run';
  function systemView() {
    const node = (k) =>
      `<button data-layer="${k}" aria-pressed="${selectedLayer === k}">${layers[k][0]}<small>${layers[k][1]}</small></button>`;
    const arr = (s) => `<div class="arr">↓　${s}</div>`;
    $('system').innerHTML = `<div class="report-tools"><div><h1>架构与接口</h1>
    <p class="muted">一个运行内核，三个入口。工作流请求使用当前草稿，三维积分和案例计算提供可复制的初态。</p></div><button class="btn" id="return">${icon('back')}回到编辑</button></div>
    <div class="half"><div class="box"><h2>数据流</h2><p class="muted">点击模块查看边界。所有入口共用场景格式和验证规则。</p>
    <div class="layers">
      <div class="plane">${node('screen') + node('http') + node('mcp')}</div>
      ${arr('工作流与世界初态')}<div class="plane">${node('service')}</div>
      ${arr('按步骤调用')}<div class="plane">${node('model') + node('physics') + node('data')}</div>
      ${arr('测量与来源')}<div class="plane">${node('ledger')}</div>
      ${arr('宿主主动提交摘要')}<div class="plane">${node('adviser')}</div>
    </div>
    <div id="description"></div></div>
    <div class="box"><div class="row"><h2>调用示例</h2><span class="tag">仅预览 · 不发送</span></div>
      <div class="seg">${[
        ['api', 'HTTP'],
        ['mcp', 'MCP'],
        ['ai', '外部 AI'],
      ]
        .map(
          ([k, n]) => `<button data-channel="${k}" aria-pressed="${channel === k}">${n}</button>`,
        )
        .join('')}</div>
      <div id="request"></div>
      <h3>本机启动</h3><p class="muted">需要完整设计包和 Node.js。单文件工作台在离线浏览器内运行，不监听端口。</p>
      <pre id="cmd"></pre><p id="bridge-help" class="muted"></p>
    </div></div>`;
    $('return').onclick = () => tab('edit');
    function show(k) {
      selectedLayer = k;
      document
        .querySelectorAll('[data-layer]')
        .forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.layer === k)));
      $('description').innerHTML = `<h2>${layers[k][0]}</h2><p>${layers[k][2]}</p>`;
    }
    show(selectedLayer);
    document
      .querySelectorAll('[data-layer]')
      .forEach((b) => (b.onclick = () => show(b.dataset.layer)));
    document.querySelectorAll('[data-channel]').forEach(
      (b) =>
        (b.onclick = () => {
          channel = b.dataset.channel;
          systemView();
        }),
    );
    const args =
      action === 'model'
        ? { id: 'C07', x: 10, params: { initial: 16, rate: 0.15 } }
        : action === 'integrate'
          ? {
              rows: 'p,0,0,1.25\ne,.529,0,1.25',
              follow: '2',
              steps: 10,
              rules: { fieldY: 0.01 },
              orbit: {
                radius: 0.529,
                factor: 1,
                inclination: 58,
                node: 28,
                phase: 120,
                radial: 0,
                reverse: false,
              },
            }
          : action === 'templates'
            ? {}
            : action === 'inquire'
              ? Inquiry.presets.atom
              : action === 'particle'
                ? { kind: 'e' }
                : action === 'observe'
                  ? {
                      objects: [
                        { k: 'p', x: 0, y: 0, z: 1 },
                        { k: 'e', x: 1, y: 0, z: 1, ms: 0.5, vy: 0.1 },
                      ],
                      index: 1,
                      bzTesla: 1,
                    }
                  : action === 'study'
                    ? { scene: flow.scene, lo: 0, hi: 0.4 }
                    : action === 'predict'
                      ? { scene: flow.scene }
                      : { workflow: flow };
    const ai = channel === 'ai',
      http = channel === 'api';
    const body = ai
      ? reports[activeRun]?.adviceRequest
      : http
        ? args
        : {
            jsonrpc: '2.0',
            id: 2,
            method: 'tools/call',
            params: { name: 'world_' + action, arguments: args },
          };
    const line = http
      ? (action === 'templates' ? 'GET' : 'POST') + ' /v1/' + action
      : ai
        ? 'requestAdvice(report, provider, signal)'
        : 'tools/call · world_' + action;
    const bad = S.problems(flow);
    const warning = ai
      ? '使用当前档案的最小摘要，不包含三维坐标和原始轨迹。'
      : bad.length && action === 'run'
        ? '当前流程未通过检查，运行请求会被拒绝。'
        : http
          ? '鉴权头为 Authorization: Bearer <WL_TOKEN>。'
          : '已完成初始化后使用，在线路上每条 JSON 消息占一行。';
    $('request').innerHTML =
      `${ai ? '' : picker('action', '操作', { templates: '列出内置流程', validate: '校验草稿', predict: '预测双氢轨迹', run: '执行工作流', study: '扫描与学习', particle: '查询粒子性质', observe: '观测粒子状态', inquire: '自主探究性质', model: '调用案例公式', integrate: '三维逐步积分' }, action)}
    <div class="codehead"><h3>${line}</h3><button class="mini" id="copyreq">复制示例</button></div>
    <pre id="body"></pre><p class="muted">${safe(warning)}</p>`;
    const example =
      ai && !body
        ? '请先运行包含「分析与建议」的工作流。'
        : http && action === 'templates'
          ? '无请求体'
          : JSON.stringify(body, null, 2);
    $('body').textContent = example;
    $('copyreq').disabled = ai && !body;
    $('copyreq').onclick = async () => {
      try {
        await navigator.clipboard.writeText(
          http
            ? line +
                '\nAuthorization: Bearer <WL_TOKEN>\n' +
                (action === 'templates' ? '' : 'Content-Type: application/json\n\n' + example)
            : JSON.stringify(body),
        );
        toast('示例已复制');
      } catch {
        const range = document.createRange();
        range.selectNodeContents($('body'));
        window.getSelection().removeAllRanges();
        window.getSelection().addRange(range);
        toast('请按 Ctrl+C 复制所选示例');
      }
    };
    if (!ai)
      $('action').onchange = (e) => {
        action = e.target.value;
        systemView();
      };
    $('cmd').textContent = ai
      ? 'const lab = require("./design/engine.js")\nawait lab.requestAdvice(report, provider, signal)'
      : http
        ? 'node design/bridge.cjs --http'
        : 'node design/bridge.cjs --stdio';
    $('bridge-help').textContent = ai
      ? 'provider 由宿主注入。只接受包含 hypothesis、evidence、nextTest 的结构化建议。'
      : http
        ? '先设置 WL_TOKEN，再启动 127.0.0.1:8787。本机接口只处理临时副本，不读取玩家存档。'
        : '客户端以子进程启动后，按 MCP 2025-11-25 进行初始化。诊断信息不得写入标准输出。';
  }
  editView();
  if (live) {
    const view = new URLSearchParams(location.search).get('view');
    if (directViews.includes(view)) {
      $('bench').hidden = true;
      tab(view);
    } else tab('bench');
  }
  if (caseView) {
    document.addEventListener('open-case', (e) => {
      caseView.choose(e.detail);
      tab('evidence');
    });
    const openCase = () => {
      const hash = location.hash.match(/^#evidence(?:-([A-Za-z0-9]+))?$/);
      if (hash) {
        caseView.choose(hash[1]);
        tab('evidence');
      }
    };
    window.addEventListener('hashchange', openCase);
    if (document.body.hasAttribute('data-open-cases') && !location.hash) tab('evidence');
    openCase();
  }
})();
