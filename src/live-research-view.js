'use strict';
// Shared controls for automatic and hand-authored research tasks.
function createLiveResearch({
  rerun,
  el,
  $,
  get,
  number,
  option,
  safe,
  downloadable,
  edit,
  load,
  plot,
  message,
  start,
  reset,
  generate,
  auto,
}) {
  const S = LiveSearch,
    B = LiveBuilder,
    P = LivePlanner,
    L = LivePlanProvider;
  const config = $('joint'),
    live = $('learning');
  let pending = null;
  const n = (v) => (Number.isFinite(v) ? number(v) : '—');
  const input = (name, v, id, attr = '') =>
    `<input type="number" inputmode="decimal" step="any" id="wb-${id}" value="${Number.isFinite(v) ? v : ''}" aria-label="${safe(name)}" title="${safe(name)}" ${attr}>`;
  const select = (id, label, items, selected) =>
    `<select id="wb-${id}" aria-label="${label}">${Object.entries(items)
      .map(([key, m]) => option(key, m.name || m))
      .join('')}</select>`;
  function render() {
    const plan = get(),
      spec = plan.research;
    config.hidden = !spec;
    if (!spec) {
      config.replaceChildren();
      return;
    }
    const controls = S.controls(plan),
      metrics = B.readouts(plan);
    const { variables, goals, budget } = spec;
    const rows = variables
      .map(({ key, min, max }, i) => {
        const field = controls[key];
        return `<div class="wj-row wj-var" data-var="${i}">
       ${select('var-' + i, '变量 ' + (i + 1), controls, key)}
       <span class="wj-unit" id="wb-var-unit-${i}">${safe(field?.unit || '—')}</span>
       ${input('变量 ' + (i + 1) + ' 下限', min, 'lo-' + i)}
       ${input('变量 ' + (i + 1) + ' 上限', max, 'hi-' + i)}
       <button type="button" data-unset="var" title="固定在当前初值" aria-label="固定变量 ${i + 1}" ${variables.length === 1 ? 'disabled' : ''}>×</button></div>`;
      })
      .join('');
    const targets = goals
      .map((g, i) => {
        const f = metrics[g.key];
        return `<div class="wj-row wj-goal" data-goal="${i}">
       ${select('measure-' + i, '观测 ' + (i + 1), metrics, g.key)}
       ${select('op-' + i, '目标类型 ' + (i + 1), S.ops, g.op)}
       ${input('目标 ' + (i + 1) + ' ' + f.unit, g.value, 'target-' + i, S.isExtreme(g) ? 'disabled' : '')}
       <span class="wj-unit">${safe(f.unit)}</span>
       ${input((S.isExtreme(g) || S.isLimit(g) ? '归一尺度 ' : '容差 ') + (i + 1), g.tolerance, 'tol-' + i, 'min="1e-9"')}
       ${input('权重 ' + (i + 1), g.weight, 'weight-' + i, 'min="0.01" max="100"')}
       <button type="button" data-unset="goal" title="移除这项要求" aria-label="移除目标 ${i + 1}" ${goals.length === 1 ? 'disabled' : ''}>×</button></div>`;
      })
      .join('');
    config.innerHTML = `<div class="wj-tools"><b>可调条件 · ${variables.length}</b><span>其余初值固定</span><button id="wb-add-var" class="wb-link" ${variables.length >= 5 || variables.length >= Object.keys(controls).length ? 'disabled' : ''}>＋ 条件</button></div>
     <div class="wj-row wj-var wj-key"><span>变量</span><span>单位</span><span>下限</span><span>上限</span></div>${rows}
     <div class="wj-tools"><b>观测要求 · ${goals.length}</b><button id="wb-add-goal" class="wb-link" ${goals.length >= 5 ? 'disabled' : ''}>＋ 目标</button></div>
     <div class="wj-row wj-goal wj-key"><span>观测量</span><span>目标类型</span><span>数值</span><span>单位</span><span title="目标使用绝对容差，上下限严格核对，极值与上下限用此数归一">容差 / 尺度</span><span>权重</span></div>${targets}
     <div class="wj-foot"><label for="wb-budget">最多试算</label>${input('最多试算组数', budget, 'budget', 'min="8" max="96"')}<span>组</span>
       <details><summary>怎样打分</summary><div>每组从第 0 步积分，缺失读数不作成功。优先满足上下限，再按容差和权重平衡误差，在达标解中优化极值。上下限严格核对，极值与上下限用尺度归一。最后单独复算一次，预算不含复算。</div></details>
     </div>`;
    variables.forEach((v, i) => ($('var-' + i).value = v.key));
    goals.forEach((g, i) => {
      $('measure-' + i).value = g.key;
      $('op-' + i).value = g.op;
    });
  }
  function update(refresh = true) {
    const plan = get();
    S.sync(plan);
    if (refresh) render();
    edit();
  }
  config.addEventListener('input', (e) => {
    const input = e.target;
    if (input.tagName !== 'INPUT') return;
    const s = get().research;
    const [id, key] = input.id.slice(3).split('-'),
      i = +key,
      x = input.valueAsNumber;
    if (id === 'budget') s.budget = x;
    if (id === 'lo' || id === 'hi') s.variables[i][id === 'lo' ? 'min' : 'max'] = x;
    if (['target', 'tol', 'weight'].includes(id))
      s.goals[i][{ target: 'value', tol: 'tolerance', weight: 'weight' }[id]] = x;
    update(false);
  });
  config.addEventListener('change', (e) => {
    if (e.target.tagName !== 'SELECT') return;
    const [id, key] = e.target.id.slice(3).split('-'),
      i = +key,
      v = e.target.value;
    const plan = get(),
      s = plan.research;
    if (id === 'var') s.variables[i] = S.variable(plan, v);
    if (id === 'measure') s.goals[i] = S.goal(plan, v, s.goals[i].op);
    if (id === 'op') s.goals[i].op = v;
    update();
  });
  config.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const p = get(),
      s = p.research;
    if (b.id === 'wb-add-var') {
      const opts = [...(S.preferences[p.kit] || []), ...Object.keys(S.controls(p))];
      const key = opts.find((k) => !s.variables.some((v) => v.key === k));
      if (key) s.variables.push(S.variable(p, key));
    } else if (b.id === 'wb-add-goal') {
      const keys = Object.keys(B.readouts(p));
      let id = keys.find((key) => !s.goals.some((g) => g.key === key));
      if (id) s.goals.push(S.goal(p, id));
      else {
        for (const op of ['atMost', 'atLeast', 'target']) {
          id = keys.find(
            (k) =>
              !s.goals.some(
                (g) => g.key === k && (g.op === op || (op === 'target' && S.isExtreme(g))),
              ),
          );
          if (id) {
            s.goals.push(S.goal(p, id, op, s.goals.find((g) => g.key === id).value));
            break;
          }
        }
        if (!id) return message('装置没有更多可添加的独立观测', true);
      }
    } else if (b.dataset.unset === 'var')
      s.variables.splice(+b.closest('[data-var]').dataset.var, 1);
    else if (b.dataset.unset === 'goal') s.goals.splice(+b.closest('[data-goal]').dataset.goal, 1);
    update();
  });
  function goalLabel(g) {
    return (
      S.ops[g.op] +
      (S.isExtreme(g) ? '' : ' ' + n(g.value) + (S.isLimit(g) ? '' : ' ± ' + n(g.tolerance)))
    );
  }
  function matrix(p, data) {
    const spec = p.research,
      m = B.readouts(p);
    const a = data.base,
      b = data.alternative;
    const scored = S.assess(spec.goals, (b || a).readings);
    const row = (r, i) =>
      `<span class="wj-${i}" title="${safe(r?.reason || '')}">${n(r?.value)}</span>`;
    return `<div class="wj-table ${b ? '' : 'wj-single'}"><div><span>观测量</span><span>要求</span><span>${b ? 'A · 原值' : '当前'}</span>${b ? '<span>B · 候选</span>' : ''}<span>核对</span></div>${spec.goals
      .map((g, i) => {
        const v = scored.checks[i];
        return `<div><span>${safe(m[g.key].name)} <small>${safe(m[g.key].unit)}</small></span><span>${goalLabel(g)}</span>${row(a.readings[g.key], 'a')}${b ? row(b.readings[g.key], 'b') : ''}<strong class="${v.pass ? 'wj-ok' : 'wb-alert'}">${v.value === null ? '缺测' : S.isExtreme(g) ? '试算值' : v.pass ? '符合' : '未达'}</strong></div>`;
      })
      .join('')}</div>`;
  }
  function contrasts(p, data) {
    const f = S.controls(p),
      m = B.readouts(p);
    return data.effects.flatMap(({ key, base, impacts }) => {
      const field = f[key];
      const prefix = field.name + ' ' + n(base);
      if (!impacts.length) return [field.name + ' 没有可比的单变量试算。'];
      const byChannel = new Map();
      for (const r of impacts)
        if (!byChannel.has(r.key) || Math.abs(byChannel.get(r.key).delta) < Math.abs(r.delta))
          byChannel.set(r.key, r);
      return [...byChannel.values()].map(
        (r) =>
          prefix +
          ' → ' +
          n(r.input) +
          ' ' +
          field.unit +
          '，' +
          m[r.key].name +
          ' ' +
          n(r.before) +
          ' → ' +
          n(r.after) +
          ' ' +
          m[r.key].unit +
          '（第 ' +
          r.step +
          ' 组）。',
      );
    });
  }
  function report(p, data) {
    const f = S.controls(p),
      m = B.readouts(p),
      b = data.alternative || data.base;
    const lines = [
      '# 世界实验室 · ' + B.kinds[p.kit].title + ' 联合优化',
      '',
      '## 结论',
      '',
      data.verified
        ? data.feasible
          ? '本次找到满足设定要求的候选。'
          : '试算预算内未能同时满足全部要求。'
        : '没有获得完整有效的候选。',
      '',
      '共试算 ' +
        data.rows.length +
        ' 组，' +
        data.rows.filter((r) => r.complete).length +
        ' 组数据完整。' +
        (data.verified
          ? '第 ' + data.winner + ' 组再次从初态复算，全部观测时序一致。'
          : '请检查观察步数、装置和目标。'),
      '',
      ...(b.audit
        ? [
            '## 装置与运行核对',
            '',
            ...b.audit.checks.map((v) => '- ' + v),
            ...B.bench.eventNotes(b.audit).map((v) => '- ' + v),
            ...b.audit.warnings.map((v) => '- 提示 · ' + v),
            '- 运行 ' +
              b.audit.checkedFrames +
              ' 步。' +
              (b.audit.failure ||
                (p.kit === 'micro'
                  ? '核对粒子组成与净电荷'
                  : '合力残差峰值 ' + b.audit.peakForceError + ' N')),
            ...b.audit.analytic.map(
              (c) =>
                '- ' +
                c.method +
                ' · 解析值 ' +
                c.expected +
                '，模拟值 ' +
                c.actual +
                '，绝对误差 ' +
                c.error +
                '，容差 ' +
                c.tolerance,
            ),
            '',
            p.kit === 'micro'
              ? '使用有效质量与近似力场。核组成由输入指定，单帧读数不代表平衡值。'
              : '液体采用球冠排量和浸没比例近似，换热采用集中热容。',
            '',
          ]
        : []),
      '## 可调条件',
      '',
      '|参数|范围|原值|所选值|',
      '|---|---|---|---|',
      ...p.research.variables.map(
        (v) =>
          '|' +
          f[v.key].name +
          ' ' +
          f[v.key].unit +
          '|' +
          v.min +
          ' – ' +
          v.max +
          '|' +
          S.value(p, v.key) +
          '|' +
          (data.verified ? S.value(data.next || p, v.key) : '—') +
          '|',
      ),
      '',
      '## 观测核对',
      '',
      '|观测量|要求|初始试算|所选候选|核对|',
      '|---|---|---|---|---|',
      ...p.research.goals.map(
        (g, i) =>
          '|' +
          m[g.key].name +
          ' ' +
          m[g.key].unit +
          '|' +
          goalLabel(g) +
          '|' +
          (data.base.readings[g.key].value ?? data.base.readings[g.key].reason) +
          '|' +
          (data.verified ? b.readings[g.key].value : '—') +
          '|' +
          (data.checks[i]?.pass ? (S.isExtreme(g) ? '试算极值' : '符合') : '未达') +
          '|',
      ),
      '',
      '## 单变量影响',
      '',
      '仅列在 A 组基础上单独改变一项的实际试算，每个观测取其中绝对变化最大的一组。',
      '',
      ...contrasts(p, data).map((t) => '- ' + t),
      '',
      '## 复验说明',
      '',
      '观察 ' +
        p.values.steps +
        ' 步，每步 ' +
        B.kinds[p.kit].dt +
        ' ' +
        B.kinds[p.kit].unit +
        '。候选由本地响应模型和探索采样提出，表中结果由同一模拟器逐步积分。另存试算 JSON 可查看全部输入、缺失事件、模型预估与实际模拟值。结果限于本次范围和计算预算，不保证全局最优或现实精度。',
    ];
    return lines.join('\n');
  }
  function drawResult(data) {
    const p = get(),
      out = $('readings'),
      spec = p.research;
    const b = data.alternative,
      a = data.base,
      m = B.readouts(p),
      f = S.controls(p);
    const isSearch = data.mode === 'joint',
      count = data.rows?.length || 0;
    const selected = isSearch && data.verified ? data.rows[data.winner - 1] : null;
    const amount = data.rows?.filter((r) => r.complete).length;
    const headline = !isSearch
      ? '当前初态 · 试跑完成'
      : !data.verified
        ? '缺少有效读数'
        : data.feasible
          ? b
            ? '已找到符合要求的条件'
            : '原始条件已符合要求'
          : '尚未同时达标';
    const actions = isSearch
      ? '<button id="wb-evidence" class="wb-link">试算 JSON</button><button id="wb-csv" class="wb-link">CSV</button><button id="wb-journal" class="wb-link">报告</button>'
      : '';
    const captions = spec.variables
      .map(
        (v) =>
          `<span>${safe(f[v.key].name)}　${n(S.value(p, v.key))}${b ? ' → <b>' + n(S.value(data.next, v.key)) + '</b>' : ''} ${safe(f[v.key].unit)}</span>`,
      )
      .join('');
    const reasons = [
      ...new Set(
        Object.values(a.readings)
          .map((r) => r.reason)
          .filter(Boolean),
      ),
    ];
    const traceKeys = [...new Set(spec.goals.map((g) => g.key))];
    const deltas = spec.goals
      .map((g, i) => {
        const c = data.checks?.[i];
        if (!c || c.pass || c.delta === null) return '';
        return (
          m[g.key].name +
          (c.delta > 0 ? ' 偏高 ' : ' 偏低 ') +
          n(Math.abs(c.delta)) +
          ' ' +
          m[g.key].unit
        );
      })
      .filter(Boolean);
    const proof = !isSearch
      ? ''
      : `<p>试算 ${count} 组 · ${amount} 组读数完整 · ${data.rows.filter((r) => r.forecast).length} 组有模型预估。${selected ? '第 ' + data.winner + ' 组已从初态复算，全部时序一致。' : '请检查缺测原因或延长观察。'}</p>`;
    out.innerHTML = `<div class="wj-tools wj-answer"><b class="${isSearch && !data.feasible ? 'wb-alert' : 'wj-ok'}">${headline}</b><button id="wb-revise" class="wb-link">调整目标</button>${actions}</div>
     ${proof}<div class="wj-pills">${captions}</div>${matrix(p, data)}
     ${reasons.length ? '<div class="wb-alert">' + (b ? 'A 组 · ' : '') + safe(reasons.join('，')) + '</div>' : ''}
     ${deltas.length ? '<div class="wb-alert">' + safe(deltas.join('，')) + '。可扩大可调范围或增加试算组数。</div>' : ''}
     ${b ? '<div class="wj-apply"><button id="wb-take" class="wb-secondary">采用 B 组参数</button><button id="wb-run-best" class="wb-accent">新建并运行 B 组</button></div>' : ''}
     <div class="wj-chart"><select id="wb-channel" aria-label="观察曲线">${traceKeys.map((key) => option(key, m[key].name)).join('')}</select><span class="wj-a">━ A 原值</span>${b ? '<span class="wj-b">┄ B 候选</span>' : ''}</div>
     <div id="wb-trace"></div>
     ${
       isSearch
         ? '<details id="wb-effects"><summary>单变量影响 · 对照原始条件</summary><p>每项只改一个条件，列出各观测量变化最大的一次。若原始条件缺测，跳过该项。</p>' +
           contrasts(p, data)
             .map((t) => '<p>' + safe(t) + '</p>')
             .join('') +
           '</details>'
         : ''
     }
     ${isSearch ? '<details id="wb-trials"><summary>逐轮记录 · 模型预估与积分结果</summary><div id="wb-rows"></div></details>' : ''}`;
    const trace = () => {
      const key = $('channel').value;
      const series = (r) => ({ ...r, ...r.readings[key] });
      $('trace').innerHTML = plot(series(a), b && series(b));
      if (isSearch) {
        $('rows').innerHTML =
          `<div class="wj-record"><span>组 / 阶段</span><span>可调条件值</span><span>预估</span><span>模拟</span><span>新页</span></div>` +
          data.rows
            .map(
              (r) =>
                `<div class="wj-record ${r.index === data.winner ? 'wj-chosen' : ''}"><span>${r.index} · ${S.phases[r.phase]}</span><span>${r.params.map(n).join(' / ')}</span><span title="局部学习采用 ${r.training} 组">${n(r.forecast?.[key])}</span><span>${n(r.measured[key])}</span><button type="button" class="wb-link" data-recheck="${r.index}" aria-label="在新页复验第 ${r.index} 组">复验</button>${r.reason ? '<small class="wb-alert">' + safe(r.reason) + '</small>' : ''}</div>`,
            )
            .join('');
      }
    };
    $('revise').onclick = () => {
      $('rewind').click();
      config.scrollIntoView({ block: 'nearest' });
    };
    $('channel').onchange = trace;
    if (b && p.bench) {
      const change = (g) => {
        const left = a.readings[g.key].value,
          right = b.readings[g.key].value;
        return left == null || right == null ? -1 : Math.abs(left - right) / g.tolerance;
      };
      $('channel').value = spec.goals.slice().sort((l, r) => change(r) - change(l))[0].key;
    }
    trace();
    if (isSearch) {
      $('rows').onclick = (e) => {
        const button = e.target.closest('[data-recheck]');
        if (button) rerun(Number(button.dataset.recheck));
      };
      $('evidence').onclick = () =>
        downloadable('world-lab.joint.json', { format: 'world-lab/joint-1', plan: p, ...data });
      $('journal').onclick = () =>
        downloadable('world-lab.joint.md', report(p, data), 'text/markdown;charset=utf-8');
      $('csv').onclick = () => {
        const cols = [
          '组',
          '阶段',
          ...spec.variables.map((v) => f[v.key].name + ' ' + f[v.key].unit),
          ...traceKeys.flatMap((k) => [
            '预估 ' + m[k].name + ' ' + m[k].unit,
            '模拟 ' + m[k].name + ' ' + m[k].unit,
          ]),
          '拟合组数',
          '缺测原因',
          '达标',
          '当前最佳组',
        ];
        const records = data.rows.map((r) => [
          r.index,
          S.phases[r.phase],
          ...r.params,
          ...traceKeys.flatMap((k) => [r.forecast?.[k] ?? '', r.measured[k] ?? '']),
          r.training,
          r.reason,
          r.feasible ? '是' : '否',
          r.leader,
        ]);
        downloadable(
          'world-lab.joint.csv',
          ResearchCSV.serialize([cols, ...records]),
          'text/csv;charset=utf-8',
        );
      };
    }
  }
  const completed = [];
  function progress(state) {
    if (!state) {
      completed.length = 0;
      live.hidden = true;
      live.replaceChildren();
      return;
    }
    live.hidden = false;
    if (state.record) completed.push(state.record);
    const p = get(),
      f = S.controls(p);
    const params = state.params
      .map((v, i) => f[p.research.variables[i].key].name + ' ' + n(v))
      .join(' · ');
    const chart = document.createElement('div');
    chart.className = 'wj-livechart';
    for (const row of completed) {
      const bar = document.createElement('i');
      bar.className = row.feasible ? 'pass' : row.complete ? 'short' : 'missing';
      bar.title = '第 ' + row.index + ' 组 · ' + (row.reason || (row.feasible ? '达标' : '未达'));
      chart.append(bar);
    }
    const latest = completed.at(-1);
    const reading = document.createElement('div');
    if (latest) {
      const m = B.selected(p);
      reading.textContent =
        '第 ' +
        latest.index +
        ' 组 · ' +
        m.name +
        '　' +
        (latest.forecast ? '预估 ' + n(latest.forecast[p.metric]) + ' → ' : '') +
        '模拟 ' +
        n(latest.measured[p.metric]) +
        ' ' +
        m.unit +
        '　' +
        (latest.reason || (latest.feasible ? '符合要求' : '尚未同时达标'));
    }
    const status = document.createElement('span');
    live.replaceChildren(status, chart, reading);
    status.textContent =
      (state.phase === 'verify'
        ? '复算第 ' + state.best + ' 组'
        : '第 ' + state.attempt + ' / ' + state.budget + ' 组') +
      ' · ' +
      S.phases[state.phase] +
      '　' +
      params;
  }
  function cancelRequest() {
    if (pending) {
      pending.abort();
      pending = null;
    }
    $('ask-model').textContent = '发送并规划';
    $('secret').value = '';
  }
  const freeMode = () => $('free').getAttribute('aria-pressed') === 'true';
  $('ask-model').onclick = async () => {
    if (pending) {
      cancelRequest();
      message('请求已取消');
      return;
    }
    const q = $('prompt').value.trim(),
      key = $('secret').value.trim();
    $('secret').value = '';
    reset();
    const ctl = new AbortController();
    pending = ctl;
    const timer = setTimeout(() => ctl.abort(), 45000);
    $('ask-model').textContent = '取消请求';
    message('等待模型返回装置和条件…');
    try {
      const parsed = await L.request(
        {
          question: q,
          endpoint: $('endpoint').value.trim(),
          key,
          model: $('model').value,
          free: freeMode(),
        },
        ctl.signal,
      );
      if (pending !== ctl || !el.open) return;
      cancelRequest();
      load(parsed.plan, parsed);
      if (!parsed.review) start('test');
    } catch (e) {
      if (pending === ctl) message(e.message, true);
    } finally {
      clearTimeout(timer);
      if (pending === ctl) cancelRequest();
    }
  };
  $('packet').onclick = () => {
    try {
      downloadable('world-lab.plan-request.json', {
        messages: L.messages($('prompt').value, freeMode()),
      });
    } catch (e) {
      message(e.message, true);
    }
  };
  $('read-proposal').onclick = () => $('proposal').click();
  $('proposal').onchange = async () => {
    const file = $('proposal').files[0];
    $('proposal').value = '';
    if (!file) return;
    try {
      if (file.size > 65536) throw Error('模型方案不能超过 64 KB');
      const q = $('prompt').value;
      const result = L.proposal(await file.text(), q, freeMode());
      if (q === $('prompt').value && el.open) load(result.plan, result);
    } catch (e) {
      message(e.message, true);
    }
  };
  $('auto').onclick = auto;
  for (const b of el.querySelectorAll('[data-prompt]'))
    b.onclick = () => {
      $('prompt').value = P.examples[+b.dataset.prompt][1];
      generate($('prompt').value, true);
    };
  return { render, drawResult, progress, cancelRequest };
}
