'use strict';
function createDiscoveryView({
  host,
  now,
  cur,
  page,
  flash,
  downloadable,
  project,
  forecast,
  scene,
  experiment,
  persistPage,
  currentTape,
  continueRun,
  retestFloor,
  material,
  transfer,
}) {
  const D = LiveDynamics,
    A = LiveDiscovery,
    N = LiveNotebook;
  const storage = 'world-lab.discovery.v1',
    flows = 'world-lab.learning-steps.v1';
  const esc = (v) =>
    String(v ?? '').replace(
      /[&<>"']/g,
      (a) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[a],
    );
  const fmt = (x) =>
    Number.isFinite(x)
      ? Math.abs(x) > 0 && Math.abs(x) < 1e-7
        ? x.toExponential(2)
        : String(+x.toPrecision(6))
      : '—';
  const $ = (k) => host.querySelector('[data-ai="' + k + '"]');
  const options = (dict, key) =>
    Object.entries(dict)
      .map(
        ([v, l]) =>
          `<option value="${esc(v)}" ${String(key) === v ? 'selected' : ''}>${esc(l)}</option>`,
      )
      .join('');
  const row = (name, value) =>
    `<div class="ws-row"><span>${esc(name)}</span><b>${esc(value)}</b></div>`;
  const input = (name, label, value = '', type = 'text', more = '') =>
    `<label>${esc(label)}<input data-ai="${name}" type="${type}" value="${esc(value)}" ${more}></label>`;
  const button = (name, label, cls = '') =>
    `<button type="button" class="${cls}" data-ai="${name}">${esc(label)}</button>`;
  const text = (k, v) => {
    const t = $(k);
    if (t && t.textContent !== v) t.textContent = v;
  };
  let history = [],
    removed = null,
    workflow = A.templates.standard.slice(),
    model = null,
    owner = null,
    kind = '',
    lastId = null;
  const drafts = new WeakMap();
  // A successful transfer belongs to one frozen prediction, not to the training form.
  const trialHeights = new WeakMap();
  const fields = [
    'kind',
    'subject',
    'title',
    'source',
    'x',
    'unitX',
    'y',
    'unitY',
    'data',
    'lo',
    'hi',
    'mode',
    'batch',
    'hold',
    'referenceSource',
    'reference',
  ];
  function capture(event) {
    if (visible !== page() || !$('kind') || (event && $('result')?.contains(event.target))) return;
    drafts.set(page(), {
      values: Object.fromEntries(fields.map((k) => [k, $(k).value])),
      steps: workflow.slice(),
    });
  }
  host.addEventListener('input', capture);
  host.addEventListener('change', capture);
  const watching = new WeakMap();
  let seriesKey = '';
  let disabledStorage = false,
    loaded = false,
    visible = null,
    pinned = null;
  const remember = (key, value) => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch {
      return false;
    }
  };
  function load() {
    if (loaded) return;
    loaded = true;
    try {
      const entries = JSON.parse(localStorage.getItem(storage) || '[]');
      if (!Array.isArray(entries)) throw Error();
      for (const entry of entries.slice(0, 24)) {
        try {
          history.push(A.restore(entry));
        } catch {
          disabledStorage = true;
        }
      }
      if (disabledStorage) flash('发现无法重建的档案，已保留原始存储。请导出本次学习 JSON。');
      const flow = JSON.parse(localStorage.getItem(flows) || 'null');
      if (Array.isArray(flow) && flow.length <= 14 && flow.every((k) => Object.hasOwn(A.stages, k)))
        workflow = flow;
    } catch {
      disabledStorage = true;
      flash('本地学习记录无法完整读取，已保留原数据。请导出新报告。');
    }
  }
  const persist = () => !disabledStorage && remember(storage, history);
  function archive(r) {
    watching.delete(page());
    r.saved = new Date().toISOString();
    r.page = page().name;
    history.unshift(r);
    if (history.length > 24) history.pop();
    model = r;
    owner = page();
    pinned = null;
    page().learningId = r.saved;
    drafts.delete(page());
    const ok = persist();
    persistPage();
    text('status', ok ? '已存入本机学习档案' : '当前会话有效，请导出 JSON');
    if (!ok) flash('学习档案未能写入浏览器，请保存 JSON');
    showHistory();
  }
  function showHistory() {
    const el = $('history');
    el.innerHTML =
      '<option value="">学习档案 · ' +
      history.length +
      ' / 24</option>' +
      history
        .map(
          (r, i) =>
            `<option value="${i}">${esc(r.def.title)} · ${r.training.length} 组 · ${esc(r.page)} · ${esc(
              String(r.saved || '')
                .slice(5, 16)
                .replace('T', ' '),
            )}</option>`,
        )
        .join('');
    el.value = model && history.includes(model) ? String(history.indexOf(model)) : '';
    $('forget').disabled = !el.value;
    $('undo').hidden = !removed;
    $('reuse').disabled = !model || !model.training.length;
    $('reuse').checked = false;
  }
  function showWorkflow() {
    $('steps').innerHTML =
      workflow
        .map(
          (k, i) =>
            `<div><em>${i + 1}</em><span>${A.stages[k]}</span><button type="button" data-up="${i}" aria-label="上移第 ${i + 1} 步" ${!i ? 'disabled' : ''}>↑</button><button type="button" data-down="${i}" aria-label="下移第 ${i + 1} 步" ${i === workflow.length - 1 ? 'disabled' : ''}>↓</button><button type="button" data-remove="${i}" aria-label="移除第 ${i + 1} 步">×</button></div>`,
        )
        .join('') || '<p>从下方选择步骤，自行组装实验。先加入规划节点。</p>';
    $('flowLabel').textContent = '工作流 · ' + workflow.length + ' 步';
    $('run').disabled = !workflow.length;
    for (const el of $('steps').querySelectorAll('button'))
      el.onclick = () => {
        const [action, n] = Object.entries(el.dataset)[0],
          i = +n;
        if (action === 'remove') workflow.splice(i, 1);
        else {
          const j = action === 'up' ? i - 1 : i + 1;
          [workflow[i], workflow[j]] = [workflow[j], workflow[i]];
        }
        showWorkflow();
        capture();
      };
  }
  function chart(r) {
    if (!r.fit) return '';
    const [lo, hi] = r.def.range;
    const line = Array.from({ length: 81 }, (_, i) => {
      const x = lo + ((hi - lo) * i) / 80;
      try {
        return { x, y: A.query(r, x).predicted };
      } catch {
        return null;
      }
    });
    const values = [...line.filter(Boolean), ...r.training, ...r.validation, ...r.reference];
    const min = Math.min(...values.map((p) => p.y)),
      max = Math.max(...values.map((p) => p.y));
    const a = Math.min(lo, ...values.map((p) => p.x)),
      b = Math.max(hi, ...values.map((p) => p.x));
    const x = (u) => 10 + ((u - a) * 272) / (b - a || 1),
      y = (v) => (max === min ? 52 : 98 - ((v - min) * 88) / (max - min));
    const path = line
      .map((p, i) =>
        p ? (!i || !line[i - 1] ? 'M' : 'L') + x(p.x).toFixed(2) + ' ' + y(p.y).toFixed(2) : '',
      )
      .join(' ');
    const dots = (rows, color) =>
      rows
        .map(
          (p) =>
            `<circle cx="${x(p.x)}" cy="${y(p.y)}" r="3.5" fill="${color}" stroke="#102334"><title>${fmt(p.x)} → ${fmt(p.y)}</title></circle>`,
        )
        .join('');
    return `<div class="wd-plot"><div>${esc(r.def.y)} · ${esc(r.def.unitY)}</div><svg viewBox="0 0 292 108" role="img" aria-label="拟合曲线与各独立观测点">
      <path d="M10 10H282M10 54H282M10 98H282" stroke="#284255" stroke-width="1"/>
      <path d="${path}" stroke="#b49aff" stroke-width="2" fill="none"/>
      ${dots(r.training, '#79ebce')}${dots(r.validation, '#ffc573')}${dots(r.reference, '#ff839a')}</svg>
      <div><span>${fmt(a)}</span><span>${esc(r.def.x)} · ${esc(r.def.unitX)}</span><span>${fmt(b)}</span></div></div>
      <div class="wd-key"><i>● 训练</i> <i>━ 拟合</i> <i>● 留出</i>${r.reference.length ? ' <i>● 额外对照</i>' : ''}</div>`;
  }
  function table(rows) {
    return `<table><thead><tr><th>输入</th><th>预测</th><th>观测</th><th>差值</th></tr></thead><tbody>${rows.map((p) => '<tr>' + [p.x, p.predicted, p.y, p.residual].map((v) => '<td>' + fmt(v) + '</td>').join('') + '</tr>').join('')}</tbody></table>`;
  }
  function updateSeriesView(r, check) {
    if (!$('futureTable')) return;
    const s = r.series,
      values = check || s;
    const rows = s.future.map((p, i) => values.checked[i] || p);
    const status =
      values.checked.length +
      ' / ' +
      rows.length +
      ' 次核对 · ' +
      (values.metrics ? 'MAE ' + fmt(values.metrics.mae) + ' ' + r.def.unitY : '等待后续读数');
    text(
      'futureState',
      status +
        (values.intervened ? ' · 条件有变动' : '') +
        (values.interrupted ? ' · ' + values.interrupted : ''),
    );
    $('futureTable').innerHTML = table(rows);
    text('futureNote', values.interrupted || A.seriesNote({ ...s, ...values }, r.def.unitY));
    const done = values.checked.length === s.future.length;
    $('observing').hidden = done;
    if ($('floor')) $('floor').hidden = !done;
    if ($('rebound')) {
      $('rebound').hidden = true;
      text('otherImpact', '');
      if (done && !values.intervened && values.hit) {
        try {
          const { parameters } = LiveRebound.prepare(currentTape(), r, $('newZ').valueAsNumber);
          text('inferred', '由速度跃升估计恢复系数 ' + fmt(parameters.e) + '，换一个高度检验。');
          $('rebound').hidden = false;
        } catch (e) {
          text(
            'otherImpact',
            e.message + '。斜面或有水平初速度的球可到「力学 → AI 碰撞」单独辨识。',
          );
          // A history-only import can have a valid chart without its source scene.
          text('inferred', '');
        }
      }
    }
    const projected = rows.map((p) => ({ x: p.x, y: p.predicted })),
      seen = values.checked;
    const series = [...projected, ...seen].map((p) => p.y),
      lo = Math.min(...series),
      hi = Math.max(...series);
    const line = (points, color, dash) =>
      '<polyline stroke="' +
      color +
      '" stroke-width="2" fill="none" stroke-dasharray="' +
      dash +
      '" points="' +
      points
        .map((p, i) =>
          [
            8 + (272 * i) / Math.max(1, rows.length - 1),
            hi === lo ? 43 : 78 - ((p.y - lo) * 70) / (hi - lo),
          ].join(','),
        )
        .join(' ') +
      '"/>';
    $('futurePlot').innerHTML =
      '<svg viewBox="0 0 288 86" role="img" aria-label="后续时刻冻结预测与模拟仪表曲线">' +
      '<path d="M8 8H280M8 43H280M8 78H280" stroke="#284255"/>' +
      line(seen, '#79ebce', 'none') +
      line(projected, '#c8a8ff', '5 4') +
      '</svg>';
  }
  function collectFuture(r, manual = false) {
    try {
      const check = A.meterCheck(currentTape(), r);
      if (!check.checked.length && manual)
        return flash(check.interrupted || '暂无新读数，继续实验后再核对');
      if (check.checked.length > r.series.checked.length || manual || check.interrupted) {
        Object.assign(r.series, check);
        if (history.includes(r) && !persist()) text('status', '无法保存核对数据，请导出档案 JSON');
        if (model === r && owner === page() && panelVisible()) updateSeriesView(r);
      }
      if (check.checked.length === check.future.length || check.interrupted)
        watching.delete(page());
    } catch (e) {
      watching.delete(page());
      if (manual) flash(e.message);
      else text('futureState', e.message);
    }
  }
  const panelVisible = () => !!$('subject') && visible === page();
  function observeStep() {
    let activeSeries = watching.get(page());
    if (!activeSeries && page().learningId) {
      load();
      const r = history.find((a) => a.saved === page().learningId),
        s = r?.series;
      if (
        s?.future.length &&
        s.checked.length < s.future.length &&
        !s.interrupted &&
        now().frame <= s.future.at(-1).frame
      ) {
        activeSeries = { record: r, first: s.future[0].frame };
        watching.set(page(), activeSeries);
      }
    }
    if (activeSeries && now().frame >= activeSeries.first) {
      const r = activeSeries.record;
      if (now().frame > r.series.future.at(-1).frame || !history.includes(r)) {
        watching.delete(page());
        return;
      }
      if ((now().frame - activeSeries.first) % r.series.every === 0) collectFuture(r);
    }
  }
  function loadMeters() {
    const el = $('traceMeter');
    if (!el) return;
    const list = now().bodies.filter((o) => o.k === 'meter' && o.subject);
    const key = list.map((o) => [o.id, o.subject, o.channel].join('/')).join('|');
    if (key !== seriesKey || !el.options.length) {
      const old = el.value;
      el.replaceChildren(
        ...list.map(
          (m) =>
            new Option(
              '仪表 ' + m.id + ' · ' + D.meter.channels[m.channel][0] + ' → ' + m.subject,
              m.id,
            ),
        ),
      );
      if (list.some((m) => String(m.id) === old)) el.value = old;
      else if (list.some((m) => m.id === cur()?.id)) el.value = String(cur().id);
      $('meters').hidden = !list.length;
      seriesKey = key;
    }
    const m = D.byId(now(), Number(el.value));
    if (m)
      text('traceStatus', '已采样 ' + m.samples + ' 次 · 用前段拟合，末段留出，再预测后续 12 次。');
  }
  function seriesMarkup(r) {
    if (!r.series?.future.length) return '';
    const sensor = r.series;
    const isFall = sensor.channel === 'vz' && r.fit?.kind === 'linear' && sensor.every === 1;
    const startZ = currentTape().states[0]?.bodies.find((o) => o.id === sensor.subject)?.z;
    const z = trialHeights.get(r) ?? Number((startZ ?? 2) + 1).toFixed(3);
    return `<div class="wd-observed">
      <div class="wd-out" data-ai="futureState" role="status"></div>
      <div class="wd-pair">
        <div class="wd-plot">
          <small>紫虚线为预测，绿实线为仪表读数</small>
          <div data-ai="futurePlot"></div>
          <div class="wd-ends"><small>${fmt(sensor.future[0].x)} s</small><small>${fmt(sensor.future.at(-1).x)} s</small></div>
        </div>
        <div class="wd-next">
          <div class="wd-actions" data-ai="observing">${button('resumeTrace', '继续测量')}${button('checkTrace', '核对并保存')}</div>
          ${
            isFall
              ? `<div data-ai="rebound" hidden>
            <p data-ai="inferred"></p>
            ${input('newZ', '新球心 Z · m', z, 'number', 'step="any"')}
            ${button('transfer', '学习反弹并换高度复验', 'wd-main')}
            <p data-ai="transferError" role="status"></p>
          </div>`
              : ''
          }
          ${page().macroStarter === 'forecast' ? button('floor', '另页复验 · 切换平面作用') : ''}
          <p data-ai="otherImpact"></p><p data-ai="futureNote"></p>
        </div>
      </div>
      <details><summary>按秒核对后续读数</summary><div data-ai="futureTable"></div></details>
    </div>`;
  }
  function showResult() {
    const r = model,
      el = $('result');
    el.hidden = !r;
    if (!r) {
      el.innerHTML = '';
      return;
    }
    const d = r.def;
    el.innerHTML = `<div class="wm-title">${esc(d.title)}<small>${r.training.length} 组训练 · ${r.validation.length} 组留出</small></div>
      ${seriesMarkup(r)}
      <p>${esc(d.source)}　${esc(r.page)} · 第 ${fmt(r.frame)} 步</p>
      ${
        r.fit
          ? `<div class="wd-facts"><div>模型<strong>${esc(A.names[r.fit.kind])}</strong></div><div>留出 MAE<strong>${fmt(r.metrics?.mae)}</strong></div></div>
        ${Object.entries(r.parameters)
          .map(([k, v]) => row(A.labels[k][0], fmt(v) + ' ' + A.labels[k][1]))
          .join('')}
        ${chart(r)}
        <div class="wd-row">${input('query', d.x + ' ' + d.unitX, r.query?.x ?? r.hold[0], 'number', 'step="any"')}${button('ask', '推测')}</div>
        <div class="wd-out" data-ai="answer"></div>
            ${d.kind === 'table' ? button('toMat', '将推测用于场景材料', 'wd-main') : ''}
        ${
          r.def.id
            ? `<div class="wd-actions">${button('probe', '新页验算', 'wd-main')}${button('check', '冻结模型复验')}${r.parameters.massKg ? button('project', '现场轨迹预测', 'wd-main') : ''}</div>
          <div data-ai="checked"></div><p>新页验算会按上方输入建立独立试样。读数来自模拟仪表，保留本页。</p><p data-ai="live"></p>`
            : ''
        }`
          : '<p>工作流已执行。加入训练节点可建立预测模型。</p>'
      }
      ${r.validation.length ? `<details open><summary>留出误差 · ${esc(d.unitY)}</summary>${table(r.validation)}</details>` : ''}
      ${r.reference.length ? `<details open><summary>额外对照 · ${esc(r.referenceSource)}</summary>${table(r.reference)}${row('平均绝对误差', fmt(r.referenceMetrics.mae))}</details>` : ''}
      <details><summary>选点、拟合与推理记录</summary>
      ${r.training.map((p) => row(fmt(p.x) + ' → ' + fmt(p.y), p.reason)).join('')}
      ${(r.fit?.scores || []).map((s) => row(A.names[s.kind] + ' · 留一 RMSE', fmt(s.rmse))).join('')}
      <p>${r.workflow.map((s) => A.stages[s]).join(' → ')}</p></details>
      ${r.notes?.length ? `<details open><summary>结论与下一步</summary><p>${r.notes.map(esc).join(' ')}</p></details>` : ''}
      <div class="wd-actions">${button('json', '档案 JSON')}${button('csv', '数据 CSV')}${button('md', '报告 MD')}</div>`;
    if ($('futureState')) {
      updateSeriesView(r);
      if ($('floor')) $('floor').onclick = retestFloor;
      if ($('transfer'))
        $('transfer').onclick = () => {
          try {
            const height = $('newZ').valueAsNumber;
            transfer(LiveRebound.trial(currentTape(), r, height));
            trialHeights.set(r, height);
          } catch (e) {
            text('transferError', e.message);
            flash(e.message);
          }
        };
      $('checkTrace').onclick = () => collectFuture(r, true);
      $('resumeTrace').onclick = () => {
        if (now().frame >= r.series.future.at(-1).frame) return collectFuture(r, true);
        watching.set(page(), { record: r, first: r.series.future[0].frame });
        continueRun();
      };
    }
    if ($('ask')) {
      $('ask').onclick = () => {
        try {
          r.query = A.query(r, $('query').valueAsNumber);
          const q = r.query;
          text(
            'answer',
            '预测 ' + fmt(q.predicted) + ' ' + d.unitY + (q.outside ? ' · 超出训练范围' : ''),
          );
          if (history.includes(r)) persist();
        } catch (e) {
          text('answer', e.message);
        }
      };
      $('ask').click();
    }
    if ($('toMat'))
      $('toMat').onclick = () => {
        try {
          r.query = A.query(r, $('query').valueAsNumber);
          if (history.includes(r)) persist();
          material();
        } catch (e) {
          text('answer', e.message);
        }
      };
    if ($('probe'))
      $('probe').onclick = () => {
        try {
          r.query = A.query(r, $('query').valueAsNumber);
          const trial = A.createProbe(now(), r, r.query.x);
          if (history.includes(r)) persist();
          experiment(trial);
        } catch (e) {
          flash(e.message);
        }
      };
    const showCheck = (c) => {
      $('checked').innerHTML =
        row('第 ' + c.frame + ' 步复验 MAE', fmt(c.metrics.mae) + ' ' + d.unitY) +
        table(c.validation);
    };
    if (r.recheck && $('checked')) showCheck(r.recheck);
    if ($('check'))
      $('check').onclick = () => {
        try {
          const checked = A.recheck(now(), r);
          r.recheck = checked;
          if (history.includes(r)) persist();
          showCheck(checked);
        } catch (e) {
          flash(e.message);
        }
      };
    if ($('project'))
      $('project').onclick = () => {
        try {
          const id = D.macro.isBody(cur()) ? cur().id : r.def.id;
          pinned = A.trajectory(now(), id, r);
          project(pinned);
        } catch (e) {
          flash(e.message);
        }
      };
    $('json').onclick = () => downloadable('world-lab-learning.json', r);
    $('csv').onclick = () =>
      downloadable('world-lab-learning.csv', A.csv(r), 'text/csv;charset=utf-8');
    $('md').onclick = () =>
      downloadable('world-lab-learning.md', A.report(r), 'text/markdown;charset=utf-8');
  }
  function loadSubjects(first = true) {
    const w = now(),
      el = $('subject'),
      choices = A.subjects(w, kind);
    const key = el.value || '',
      signature = kind + '|' + choices.map((p) => p.label).join('|');
    if (!first && signature === lastId) return;
    lastId = signature;
    el.replaceChildren();
    for (const p of choices) el.add(new Option(p.label, p.id + '/' + (p.peer ?? '')));
    const match = choices.find((p) => p.id === cur()?.id || p.peer === cur()?.id);
    if (!first && [...el.options].some((o) => o.value === key)) el.value = key;
    else if (match) el.value = match.id + '/' + (match.peer ?? '');
    const built = ['thermal', 'table'].includes(kind);
    if (!choices.length && !built)
      el.add(new Option(kind === 'gas' ? '等待气室取样' : '请先添加目标物体', ''));
    $('target').hidden = built;
    $('examples').hidden = built || !!choices.length;
    if (!choices.length && !built)
      text(
        'example',
        kind === 'gas'
          ? '新页运行氢气活塞'
          : kind === 'spring'
            ? '新页运行弹簧实验'
            : '新页建立力学试样',
      );
    if (first) resetRange();
  }
  const target = () => {
    const [u, v] = $('subject').value.split('/');
    return u ? { id: +u, ...(v ? { peer: +v } : {}) } : {};
  };
  function resetRange() {
    const built = kind === 'thermal' || kind === 'table';
    $('range').hidden = built;
    $('custom').hidden = kind !== 'table';
    $('lo').value = $('hi').value = '';
    if (!built) {
      let range = A.tasks[kind].range;
      try {
        range = A.describe(now(), { kind, ...target() }).def.range;
      } catch {}
      [$('lo').value, $('hi').value] = range;
    }
    text('help', A.tasks[kind].control);
    text('span', A.tasks[kind].x + ' · ' + A.tasks[kind].unitX);
  }
  function formConfig() {
    const params = {
      kind,
      ...target(),
      mode: $('mode').value,
      n: $('batch').valueAsNumber,
      workflow: [...workflow],
    };
    if (kind === 'table')
      for (const k of ['data', 'title', 'x', 'y', 'unitX', 'unitY', 'source'])
        params[k] = $(k).value;
    if (!['thermal', 'table'].includes(kind))
      params.range = [$('lo').valueAsNumber, $('hi').valueAsNumber];
    if ($('reuse').checked && model) params.previous = model;
    if ($('hold').value.trim())
      params.holdout = $('hold')
        .value.trim()
        .split(/[,，\s]+/)
        .map(Number);
    if ($('reference').value.trim()) {
      params.reference = $('reference').value.trim();
      params.referenceSource = $('referenceSource').value;
    }
    return params;
  }
  function setResult(record) {
    watching.delete(page());
    model = record;
    owner = page();
    pinned = null;
    if (record?.saved) page().learningId = record.saved;
    else delete page().learningId;
    if (model) {
      $('kind').value = kind = model.def.kind;
      loadSubjects();
      const value = model.def.id + '/' + (model.def.peer ?? '');
      if ([...$('subject').options].some((p) => p.value === value)) $('subject').value = value;
      if (model.def.range) [$('lo').value, $('hi').value] = model.def.range;
      $('mode').value = model.mode;
      $('batch').value = model.n;
      $('hold').value = model.hold.join(', ');
      $('reference').value = model.reference.map((p) => p.x + ', ' + p.y).join('\n');
      $('referenceSource').value = model.referenceSource || '';
      if (kind === 'table') {
        $('data').value = (model.data || []).map((p) => p.x + ', ' + p.y).join('\n');
        for (const k of ['title', 'x', 'y', 'unitX', 'unitY', 'source'])
          $(k).value = model.def[k] || '';
      }
      workflow = model.workflow.slice();
    }
    showWorkflow();
    showHistory();
    showResult();
    host.scrollTop = 0;
  }
  function mount() {
    load();
    if (owner !== page()) {
      owner = page();
      model = history.find((r) => r.saved && r.saved === page().learningId) || null;
      pinned = null;
      const w = now();
      kind =
        w.pistons?.length || cur()?.k === 'cell'
          ? 'gas'
          : w.springs?.length
            ? 'spring'
            : ['duel', 'glance', 'mass', 'chain'].includes(page().macroStarter)
              ? 'impact'
              : w.bodies.some(D.macro.isBody)
                ? 'flight'
                : 'thermal';
    }
    visible = owner;
    host.innerHTML = `<div class="wd-panel">
    <section><div class="wm-title">AI 观测学习 <small>本机训练</small></div>
      <label>探究问题<select data-ai="kind">${options(Object.fromEntries(Object.entries(A.tasks).map(([k, t]) => [k, t.title])), kind)}</select></label>
      <label data-ai="target">对象<select data-ai="subject"></select></label>
      <div data-ai="examples">${button('example', '新页建立试样')}</div>
      <p data-ai="help"></p>
      <details data-ai="meters" hidden><summary>从本页仪表学习</summary>
        <label>选取序列<select data-ai="traceMeter"></select></label>
        <label>取样窗口<select data-ai="window"><option value="32">最近 32 次</option><option value="64">最近 64 次</option><option value="2400">最近 2400 步</option></select></label>
        <p data-ai="traceStatus"></p>
        ${button('trainMeter', '冻结预测并继续测量', 'wd-main')}
      </details>
      <div data-ai="custom" hidden>
        ${input('title', '性质名称', '自定义性质')}${input('source', '数据来源')}
        <div class="wd-row">${input('x', '输入', '输入量')}${input('unitX', '单位', '1')}</div>
        <div class="wd-row">${input('y', '输出', '观测值')}${input('unitY', '单位', '1')}</div>
        <div class="wd-actions">${button('exampleDensity', '填入假设密度数据')}</div>
        <textarea data-ai="data" aria-label="训练数据" placeholder="两列数字，每行一组。至少六组，输入不能重复。" rows="6"></textarea>
      </div>
      <div data-ai="range"><small data-ai="span"></small><div class="wd-row">
      ${input('lo', '下限', '', 'number', 'step="any"')}${input('hi', '上限', '', 'number', 'step="any"')}</div></div>
      <details><summary data-ai="flowLabel">工作流</summary>
        <div class="wd-actions">${button('standard', '标准')}${button('refine', '两轮采样')}${button('blank', '清空步骤')}</div>
        <div class="wd-steps" data-ai="steps"></div>
        <div class="wd-row"><select aria-label="学习工作流节点" data-ai="step">${options(A.stages)}</select>${button('add', '＋ 加入')}</div>
        ${input('batch', '每批采样上限', '7', 'number', 'min="1" max="20" step="1"')}
        <label>回归形式<select data-ai="mode">${options({ auto: '按留一误差选择', ...A.names })}</select></label>
        ${input('hold', '留出输入', '', 'text', 'placeholder="自动选择，或用逗号隔开"')}
        ${button('saveFlow', '保存当前工作流')}
      </details>
      <details><summary>现实观测对照（选填）</summary>
        <p>保持相同单位和实验条件。只在预测后核对，不参加训练。</p>
        ${input('referenceSource', '来源与条件')}
        <textarea aria-label="实测对照数据" data-ai="reference" placeholder="输入, 实测值&#10;每行一组" rows="3"></textarea>
      </details>
      <label class="wd-reuse"><input type="checkbox" data-ai="reuse">带入当前档案的训练样本</label>
      ${button('run', '运行并存档', 'wd-main')}
      <div class="wd-state" data-ai="status" role="status"></div>
    </section>
    <section data-ai="result" hidden></section>
    <section><div class="wm-title">学习档案 <small>本机最近 24 份</small></div>
      <select aria-label="历史学习档案" data-ai="history"></select>
      <div class="wd-actions">${button('import', '导入学习 JSON')}${button('forget', '移出档案')}${button('undo', '恢复移出')}</div>
      <input type="file" data-ai="file" hidden accept=".json,application/json">
      <p>跨设备请导出档案。载入后重新计算模型与误差，保留训练时的原始观测。</p>
    </section></div>`;
    $('exampleDensity').onclick = () => {
      if ($('data').value.trim() || $('reference').value.trim()) {
        flash('请先保留已有数据。清空训练和对照数据后可填入示例');
        return;
      }
      for (const [key, value] of Object.entries({
        title: '温度与密度',
        source: '自设模拟数据 · 无现实材料对应',
        x: '温度',
        unitX: '°C',
        y: '密度',
        unitY: 'g/cm³',
        hold: '20, 60',
        data: '0, 1.02\n10, 1.016\n20, 1.014\n30, 1.009\n40, 1.006\n50, 1.002\n60, 0.998\n70, 0.995\n80, 0.991',
      }))
        $(key).value = value;
      $('reuse').checked = false;
      capture();
    };
    $('kind').onchange = () => {
      kind = $('kind').value;
      $('hold').value = '';
      $('reuse').checked = false;
      $('reference').value = $('referenceSource').value = '';
      loadSubjects();
    };
    loadMeters();
    $('traceMeter').onchange = loadMeters;
    $('trainMeter').onclick = () => {
      try {
        if (page().frame < page().end) throw Error('请先回到最新一步，或复制一页再从当前时刻分支');
        const result = A.meterStudy(currentTape(), Number($('traceMeter').value), {
          n: $('batch').valueAsNumber,
          workflow: [...workflow],
          mode: $('mode').value,
          window: Number($('window').value),
        });
        archive(result);
        showResult();
        $('result').scrollIntoView({ block: 'start' });
        if (result.series.future.length) {
          watching.set(page(), { record: result, first: result.series.future[0].frame });
          continueRun();
        } else
          flash(
            result.fit
              ? '当前模型无法外推下一次读数，请检查拟合形式'
              : '已保存工作流输出，添加训练节点可预测',
          );
      } catch (e) {
        text('status', e.message);
        flash(e.message);
      }
    };
    $('subject').onchange = resetRange;
    $('example').onclick = () =>
      scene(kind === 'gas' ? 'piston' : kind === 'spring' ? 'spring' : 'mass');
    for (const k of Object.keys(A.templates))
      $(k).onclick = () => {
        workflow = A.templates[k].slice();
        showWorkflow();
        capture();
      };
    $('add').onclick = () => {
      if (workflow.length >= 14) return flash('最多 14 个节点');
      workflow.push($('step').value);
      showWorkflow();
      capture();
    };
    $('saveFlow').onclick = () =>
      flash(remember(flows, workflow) ? '已保存工作流' : '本地空间不足，工作流本次会话有效');
    $('run').onclick = () => {
      try {
        const r = A.run(now(), formConfig());
        archive(r);
        showResult();
        $('result').scrollIntoView({ block: 'start' });
      } catch (e) {
        text('status', e.message);
        flash(e.message);
      }
    };
    $('history').onchange = () => {
      drafts.delete(page());
      setResult($('history').value === '' ? null : history[+$('history').value]);
      persistPage();
    };
    $('forget').onclick = () => {
      const i = history.indexOf(model);
      if (i < 0) return;
      removed = history.splice(i, 1)[0];
      persist();
      setResult(null);
      drafts.delete(page());
      persistPage();
    };
    $('undo').onclick = () => {
      if (removed) {
        history.unshift(removed);
        removed = null;
        if (history.length > 24) history.pop();
        persist();
        setResult(history[0]);
        persistPage();
      }
    };
    $('import').onclick = () => $('file').click();
    $('file').onchange = async (event) => {
      const f = event.target.files[0];
      if (!f) return;
      event.target.value = '';
      try {
        if (f.size > 512 * 1024) throw Error('档案文件过大');
        const imported = A.restore(JSON.parse(await f.text()));
        if (!$('history')) return;
        archive(imported);
        setResult(imported);
      } catch (e) {
        flash('导入失败 · ' + e.message);
      }
    };
    if (model) setResult(model);
    else {
      loadSubjects();
      showWorkflow();
      showHistory();
      showResult();
    }
    const draft = drafts.get(page());
    if (draft) {
      $('kind').value = kind = draft.values.kind;
      loadSubjects();
      workflow = draft.steps.slice();
      for (const k of fields) {
        if (k === 'subject' && ![...$(k).options].some((o) => o.value === draft.values[k]))
          continue;
        $(k).value = draft.values[k];
      }
      showWorkflow();
    }
    host.scrollTop = 0;
    if (!draft) revealPrediction();
  }
  function revealPrediction() {
    if (model?.series?.future.length) $('result')?.scrollIntoView({ block: 'start' });
  }
  function refresh() {
    if (!$('subject') || page() !== visible) return;
    loadSubjects(false);
    loadMeters();
    if ($('live')) {
      const f = forecast(),
        v = f?.target ? N.compare(now(), f) : null;
      text(
        'live',
        v?.mae != null
          ? '物体 ' + f.target + ' · 位置偏差 ' + fmt(v.mae) + ' m'
          : f?.target
            ? '已离开冻结预测区间'
            : '预测使用拟合的重力、质量与当前施力，实际运动保留场景里的接触和连接。',
      );
    }
  }
  function record() {
    load();
    return (
      (owner === page() ? model : history.find((r) => r.saved && r.saved === page().learningId)) ||
      null
    );
  }
  function attach(imported) {
    load();
    // An imported scene may share a timestamp with an unrelated local entry.
    imported.saved = new Date().toISOString();
    history.unshift(imported);
    if (history.length > 24) history.pop();
    page().learningId = imported.saved;
    if (!persist()) flash('已读取随附学习记录，请在离开前导出 JSON');
    persistPage();
  }
  function learnMeter(id) {
    if (!id || !$('traceMeter')) return;
    $('traceMeter').value = String(id);
    $('meters').open = true;
    $('trainMeter').click();
  }
  return { mount, refresh, record, attach, observeStep, learnMeter, revealPrediction };
}
