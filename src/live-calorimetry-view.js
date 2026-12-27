'use strict';
// The calorimeter is an equilibrium calculation on the sampled B spectrum.
// Power integrates an independent heat input. No stored animation or time series.
function createCalorimetryView(api, ui) {
  const { el, button, put, fmt, sign, row, choice, trace, draft } = ui;
  const { pg, persist, download } = api;
  const Heat = LiveCalorimetry,
    I = LiveIsotope,
    L = LiveChemistryLab;
  const page = pg();
  if (page.isotopeStudy?.calibration?.source !== 'transfer') return null;
  // The first lookup validates the notebook and canonicalizes study inputs.
  // Bind controls to the resulting study, not the pre-validation object.
  const study = I.readPage(page).study;
  const electric = createElectricView(api, ui, I.readPage(page));
  const electronic =
    study.calibration.spin === undefined ? null : createElectronicView(api, ui, I.readPage(page));
  const tabs = {
    ...(electronic ? { state: '电子态' } : {}),
    heat: '定压推演',
    electric: '电学探针',
    sources: '训练依据',
    motion: '测振与双缸',
  };
  const routes = { raw: '原参数', field: '结构迁移', learned: '联合估计', reference: '参考换算' };
  const names = { cp: 'Cₚ', h: 'ΔH', s: 'ΔS' };
  const units = { cp: 'J/(mol·K)', h: 'J/mol', s: 'J/(mol·K)' };
  const field = (name, key, unit, lo, hi) =>
    `<label><span>${name} · ${unit}</span><input type="number" aria-label="${name}" data-h="${key}" min="${lo}" max="${hi}" step="any"></label>`;
  const input = (k) => el('txBody').querySelector('[data-h="' + k + '"]');
  const nav = () =>
    `<div class="tx-nav${electronic ? ' tx-state-nav' : ''}" aria-label="结构迁移实验">${Object.entries(
      tabs,
    )
      .map(([k, name]) => `<button data-run="tx-${k}" aria-pressed="false">${name}</button>`)
      .join('')}</div>`;
  const body = () => `<div data-x="txBody" class="tx">
   ${electronic?.html() ?? ''}
   <section data-x="txHeat">
    <div class="xl-controls"><select aria-label="定压推演路径" data-x="txRoute">${['field', 'learned', 'raw'].map((k) => choice(k, routes[k])).join('')}</select>
    <button data-run="tx-invert" title="以当前路径的预测值作为新输入">反向求解</button></div>
    <div data-x="txDisplay"></div>
    <div class="tx-form">
      ${field('定压初温', 'initial', 'K', 100, 3000)}
      ${field('恒定压强', 'pressure', 'kPa', 0.01, 10000)}
      ${field('气体用量', 'mmol', 'mmol', 1, 100)}
      ${field('输入热量', 'heat', 'J', -5000, 5000)}
      ${field('指定终温', 'endT', 'K', 100, 3000)}
    </div>
    <div data-x="txPower">
      <div class="tx-buttons"><button data-run="tx-cool">移热</button><button data-run="tx-zero">清零</button><button data-run="tx-warm" class="q-main">供热</button></div>
      <label class="tx-watt"><span>功率</span><input type="range" min="1" max="150" step="1" aria-label="加热与移热功率" data-x="txWatts"><b data-x="txW"></b></label>
    </div>
    <p data-x="txError" role="alert" class="q-warning" hidden></p>
    <div data-x="txCompare"></div>
    <details class="xl-source"><summary>能量收支与气体性质</summary>
      <div data-x="txDetail"></div>
      <p>固定组成的理想气体，定压、准静态，正功表示气体膨胀做功。供热和移热有独立时钟。拖动微观粒子不会改变已经取样的频谱。</p>
    </details>
    <div class="xl-controls">
      <select aria-label="推演性质" data-x="txMetric">${choice('cp', '摩尔热容 Cₚ') + choice('h', '摩尔焓变 ΔH') + choice('s', '摩尔熵变 ΔS')}</select>
      <button data-run="tx-error">看偏差</button>
    </div>
    <div data-x="txTrend"></div>
    <div class="xl-controls"><button data-run="tx-grid">导出性质 CSV</button><button data-run="tx-process">导出定压 CSV</button></div>
    <p data-x="txNote"></p>
   </section>
       ${electric.html()}
    <section data-x="txSources" hidden>
    <div data-x="txEvidence"></div>
    <div class="xl-controls"><select data-x="txOmit" aria-label="移除训练物质"></select><button data-run="tx-drop">移除后复验</button></div>
    <p data-x="txOmitHint"></p>
    <div data-x="txTheory"></div>
    <button data-run="tx-joint" class="q-restart">用旧版全局校准对照</button>
   </section>
   <small role="status" data-x="txNotice"></small>
 </div>`;
  let running = 0,
    active = null,
    current = null,
    previous = 0,
    lastSave = 0,
    ownBoard;
  const route = () => el('txRoute').value;
  const expanded = (r, k) => r.end[k];
  function stop(save = true) {
    if (!running) return;
    running = 0;
    cancelAnimationFrame(active);
    if (button('tx-warm')) {
      button('tx-warm').textContent = '供热';
      button('tx-cool').textContent = '移热';
    }
    if (save) persist();
  }
  function select(key) {
    stop();
    draft.thermalTab = key;
    for (const k of Object.keys(tabs))
      button('tx-' + k).setAttribute('aria-pressed', String(k === key));
    if (electronic) {
      el('txState').hidden = key !== 'state';
      if (key === 'state') electronic.refresh();
      else electronic.halt();
    }
    el('txHeat').hidden = key !== 'heat';
    el('txSources').hidden = key !== 'sources';
    el('txElectric').hidden = key !== 'electric';
    if (key === 'electric') electric.refresh();
    el('txBody').hidden = key === 'motion';
    el('txOriginal').hidden = key !== 'motion';
    el('txLegacy').hidden = key !== 'motion';
    button('learnTwin').hidden = key !== 'motion';
  }
  const clean = (x) => (Math.abs(x) < 1e-8 ? 0 : x);
  function display(r) {
    const key = route(),
      p = expanded(r, key),
      a = r.request;
    const inverse = a.endT !== undefined;
    const bar = (x) => Math.max(1, Math.min(99, (x / Math.max(p.initialL, p.finalL)) * 92));
    const frac = bar(p.finalL),
      start = bar(p.initialL);
    const positive = p.heat >= 0;
    const result = inverse ? 'heat' : 'endT',
      unit = inverse ? ' J' : ' K';
    put(
      'txDisplay',
      `<div class="tx-meter ${positive ? '' : 'tx-cold'}">
    <div><span>${r.meta.label} · ${inverse ? '所需热量' : '终温'}</span><span>体积变化</span></div>
    <div><strong>${fmt(clean(p[result]), 2)}${unit}</strong><b>${sign(clean(p.deltaL), 5)} L</b></div>
    <div class="tx-cylinder" aria-label="初始和末态体积示意"><i style="width:${frac}%"></i><em style="left:${start}%"></em></div>
    <div><small>初始 ${fmt(p.initialL, 5)} L</small><small>末态 ${fmt(p.finalL, 5)} L</small></div>
   </div>`,
    );
    const ref = r.end.reference;
    const range = r.sensitivity.map((x) => x[result]).filter(Number.isFinite);
    const spread = range.length
      ? `<p>每次排除一种光谱样本，结构路径的${inverse ? '热量' : '终温'}为 ${fmt(Math.min(...range), 3)} 至 ${fmt(Math.max(...range), 3)}${unit}。共 ${range.length}/${r.sensitivity.length} 次可解，范围仅表示对样本的敏感度。</p>`
      : '';
    const tip =
      r.meta.recommended === 'field'
        ? '同类训练集中没有模式数更少的物质，同模式数样本不足两种，建议先看结构迁移。'
        : '建议先看联合估计。';
    put(
      'txCompare',
      `<div class="tx-list"><span>同一${inverse ? '终温' : '热量'}</span><span>${inverse ? '热量 J' : '终温 K'}</span><span>${ref ? '偏差' : '体积 L'}</span>${Object.keys(
        routes,
      )
        .filter((k) => r.end[k])
        .map((k) => {
          const x = r.end[k];
          return `<span class="${key === k ? 'tx-mark' : ''}">${routes[k]}</span><span>${fmt(clean(x[result]), 3)}</span><span>${ref ? (k === 'reference' ? '—' : sign(clean(x[result] - ref[result]), 3)) : fmt(x.finalL, 5)}</span>`;
        })
        .join('')}</div>` +
        '<p>' +
        tip +
        '</p>' +
        spread +
        (r.outside ? '<p class="q-warning">至少一条路径超出 500–1000 K，属于温度外推。</p>' : '') +
        (r.url && !ref ? '<p>参考温区无法覆盖这次过程，未给出过程评分。</p>' : ''),
    );
    put(
      'txDetail',
      row('气体吸热 Q', fmt(clean(p.heat), 6) + ' J') +
        row('对外做功 W', fmt(clean(p.work), 6) + ' J') +
        row('内能变化 ΔU', fmt(clean(p.deltaU), 6) + ' J') +
        row('Q − W − ΔU', fmt(clean(p.closure), 9) + ' J') +
        row('摩尔焓变', fmt(clean(p.deltaH), 4) + ' J/mol') +
        row('摩尔熵变', fmt(clean(p.deltaS), 6) + ' J/(mol·K)') +
        row('末态 Cₚ / Cᵥ', fmt(p.cp, 4) + ' / ' + fmt(p.cv, 4) + ' J/(mol·K)') +
        row('热容比 γ', fmt(p.gamma, 6)),
    );
  }
  function trend(r) {
    const k = el('txMetric').value,
      compare = !!r.summary && draft.txError,
      stat = r.summary?.[k];
    const lines = ['raw', 'field', 'learned'].map((path) => ({
      label: routes[path],
      values: r.rows.map((d) => d[path][k] - (compare ? d.reference[k] : 0)),
    }));
    if (r.summary && !compare)
      lines.push({ label: '参考', values: r.rows.map((d) => d.reference[k]) });
    button('tx-error').textContent = compare ? '看数值' : '看偏差';
    button('tx-error').disabled = !r.summary;
    let content = trace(lines, '500 – 1000 K', units[k]);
    if (stat)
      content += row(
        stat.count + ' 点平均绝对误差 · ' + names[k],
        fmt(stat[route()], 4) + ' ' + units[k],
      );
    const columns = ['raw', route() === 'raw' ? 'field' : route()];
    content += `<div class="tx-list tx-four"><span>K</span>${columns.map((p) => `<span>${routes[p]}</span>`).join('')}<span>${compare ? '零线' : '参考'}</span>${r.rows.map((x) => `<span>${x.T}</span>${[...columns, 'reference'].map((path) => `<span>${x[path] ? fmt(x[path][k] - (compare ? x.reference[k] : 0), 3) : '—'}</span>`).join('')}`).join('')}</div>`;
    put('txTrend', content + (k === 'cp' ? '' : '<p>相对 500 K 的定压变化。评分排除起点。</p>'));
    put(
      'txNote',
      (r.url
        ? `<a href="${r.url}" target="_blank" rel="noopener noreferrer">气相参考 ↗</a> ${r.naturalProxy ? '自然丰度近似轻核。' : ''}焓变、熵变与参考终温由同一条热容曲线换算。`
        : study.revealed
          ? '缺少匹配的气相参考，保留预测。'
          : '揭示前不读取目标参考值。') +
        (r.meta.outside ? ' 目标超出基础热容训练范围。' : '') +
        ' 结构固定，不判断相变、解离或自由基寿命。',
    );
  }
  function evidence(report) {
    const c = report.calibration,
      h = report.heating.meta,
      t = c.transfer,
      donors = t.donors;
    const ranked = donors.slice().sort((a, b) => Math.abs(b.deltaCp) - Math.abs(a.deltaCp));
    const enabled = donors.filter((x) => x.stretchWeight + x.angleWeight > 0);
    const strongest = ranked[0];
    const pct = (x) => fmt(100 * x, 1) + '%';
    const mass = (x) => L.sub(x.formula);
    const score =
      report.revealed && c.maeAfter != null
        ? row('全谱误差 · cm⁻¹', fmt(c.maeBefore, 2) + ' → ' + fmt(c.maeAfter, 2))
        : '';
    const g = c.geometry;
    const audit = `<div class="tx-list tx-four"><span>B 平衡</span><span>计算</span><span>参考</span><span>差值</span>${g.rows
      .map((x) => {
        const n = x.unit === '°' ? 2 : 4;
        return `<span>${x.key} ${x.unit}</span><span>${fmt(x.value, n)}</span><span>${x.reference == null ? '—' : fmt(x.reference, n)}</span><span>${x.delta == null ? '—' : sign(clean(x.delta), n)}</span>`;
      })
      .join(
        '',
      )}</div><p>${g.note ?? '同类键和角取平均，几何表值在揭示后按分子匹配。'} ${g.url ? `<a href="${g.url}" target="_blank" rel="noopener noreferrer">几何来源 ↗</a>` : ''} ${g.shared ? '部分量与建模取值有关，不计入独立评分。' : ''}</p>`;
    const zero = !enabled.length;
    const note = zero
      ? '缺少相近的键环境，保留原受力参数。'
      : enabled.length === 1
        ? '只有一种直接来源，移除它可检验依赖程度。'
        : '每一行只移除一种物质，再独立求解 B 的振动。';
    put(
      'txEvidence',
      row('排除整个分子式', L.sub(c.formula) + ' 和全部同位素') +
        row('光谱训练 / 有直接权重', donors.length + ' / ' + enabled.length + ' 种') +
        score +
        audit +
        row('势阱深度 ×', fmt(c.original.depth, 4) + ' → ' + fmt(c.params.depth, 4)) +
        row('弯曲刚度 ×', fmt(c.original.bend, 4) + ' → ' + fmt(c.params.bend, 4)) +
        row('氢平均部分电荷', t.shape.hydrogen ? fmt(t.shape.chargeH, 4) + ' e' : '无氢') +
        `<div class="tx-list tx-weights"><span>来源</span><span>伸缩</span><span>弯曲</span><span>移除 ΔCₚ</span>${ranked.map((d) => `<span>${mass(d)}${d.custom ? '*' : ''}</span><span>${pct(d.stretchWeight)}</span><span>${pct(d.angleWeight)}</span><span>${sign(clean(d.deltaCp), 4)}</span>`).join('')}</div>
      <p>${note} ${c.cp.T} K 下的热容变化以 J/(mol·K) 计。权重余量保留原值。${c.request.data.length ? ' * 为玩家提供，来源未核实。' : ''}</p>`,
    );
    const selected = el('txOmit').value;
    put('txOmit', ranked.map((d) => choice(d.formula, mass(d))).join(''));
    if (selected) el('txOmit').value = selected;
    button('tx-drop').disabled = donors.length <= 1;
    put(
      'txOmitHint',
      zero
        ? '可改用自填谱线或更换样本。'
        : Math.abs(strongest.deltaCp) < 1e-8
          ? '在当前温度逐一移除的影响很小。'
          : '移除 ' + mass(strongest) + ' 时，结构路径的热容变化最大。',
    );
    const labels = (x) => (x.length ? x.map(L.sub).join('、') : '无');
    const theory = `<p>从每个分子单独反演深度和角向刚度，按键型、原子数和氢电荷分配权重，再用训练库内的逐一留出结果抑制不稳定的修正。</p>
      <p>目标有 ${h.support.modes} 个振动模式。热容复验样本的模式数为 ${h.support.coverage.map((x) => L.sub(x.formula) + ' ' + x.modes).join('、') || '无'}。推荐路径只依据训练覆盖，揭示后保持不变。</p>
      <p>联合估计按 ${pct(h.thermalWeight)} 采用独立热容模型，其余来自结构迁移。热容模型使用 ${labels(h.thermalSources)}，权重验证使用 ${labels(h.inner)}。${h.correction.sources.length ? '另外学习 ' + labels(h.correction.sources.map((x) => x.formula)) + ' 的热容残差。' : '本次未加残差修正。'}</p>
      <p>移除后另开一页，保留取样、激发和定压条件。旧版全局对照单独使用基础六种中的其他物质。</p>`;
    put('txTheory', theory);
  }
  function showError(err) {
    el('txError').hidden = !err;
    el('txError').textContent = err ? err.message + '。图表和存档保留上次有效值。' : '';
  }
  function assign(q) {
    for (const k of ['initial', 'pressure', 'mmol', 'heat', 'endT']) {
      input(k).parentElement.hidden = q[k] === undefined;
      if (q[k] !== undefined) input(k).value = String(+q[k].toPrecision(12));
    }
    el('txPower').hidden = q.heat === undefined;
  }
  function apply(q, save = true) {
    const run = I.readPage(page);
    current = I.setHeating(run, q);
    display(current);
    showError(null);
    if (save) persist();
  }
  function edit(save) {
    stop(false);
    const query = {};
    for (const k of Object.keys(study.heating)) query[k] = input(k).valueAsNumber;
    try {
      apply(query, save);
    } catch (err) {
      showError(err);
    }
  }
  function pump(now) {
    if (!running) return;
    if (
      pg() !== page ||
      !ownBoard?.isConnected ||
      ownBoard !== el('txBody') ||
      el('txHeat').hidden ||
      document.hidden
    ) {
      stop(false);
      return;
    }
    const dt = Math.min(0.25, Math.max(0, (now - previous) / 1000));
    if (dt < 0.06) {
      active = requestAnimationFrame(pump);
      return;
    }
    previous = now;
    const next = {
      ...study.heating,
      heat: study.heating.heat + running * el('txWatts').valueAsNumber * dt,
    };
    try {
      apply(next, now - lastSave > 1000);
      if (now - lastSave > 1000) lastSave = now;
      input('heat').value = String(+next.heat.toFixed(6));
      active = requestAnimationFrame(pump);
    } catch (err) {
      stop();
      showError(err);
    }
  }
  function mount() {
    electric.mount();
    electronic?.mount();
    assign(study.heating);
    el('txMetric').value = draft.txMetric || 'cp';
    el('txRoute').value = draft.txRoute || I.heating(I.readPage(page)).meta.recommended;
    el('txWatts').value = draft.txW || 30;
    const watts = () => {
      draft.txW = el('txWatts').value;
      put('txW', draft.txW + ' W');
    };
    watts();
    const board = el('txBody');
    ownBoard = board;
    board.oninput = (e) => {
      if (e.target === el('txWatts')) watts();
      if (e.target.dataset.h) edit(false);
    };
    board.onchange = (e) => {
      if (e.target.dataset.h) edit(true);
      if (e.target === el('txMetric') || e.target === el('txRoute')) {
        draft.txMetric = el('txMetric').value;
        draft.txRoute = route();
        trend(current);
        display(current);
      }
    };
    select(draft.thermalTab || (electronic ? 'state' : 'heat'));
  }
  function details(report) {
    current = report.heating;
    display(current);
    trend(current);
    evidence(report);
    if (electronic && !el('txState').hidden) electronic.refresh();
    electric.refresh();
  }
  function click(k, start) {
    if (k === 'eq-go' || k === 'eq-train') {
      select('electric');
      if (k === 'eq-train') {
        el('epTrain').open = true;
        el('epTrain').scrollIntoView({ block: 'nearest' });
      }
      return true;
    }
    if (electronic?.click(k, start)) return true;
    if (electric.click(k)) return true;
    if (!k?.startsWith('tx-')) return false;
    const id = k.slice(3);
    if (Object.hasOwn(tabs, id)) {
      select(id);
      return true;
    }
    if (['warm', 'cool'].includes(id)) {
      const direction = id === 'warm' ? 1 : -1;
      const old = running;
      stop();
      if (old === direction) return true;
      if (!el('txError').hidden) {
        assign(study.heating);
        showError(null);
      }
      running = direction;
      button(k).textContent = '暂停';
      previous = lastSave = performance.now();
      active = requestAnimationFrame(pump);
      return true;
    }
    if (id === 'zero' || id === 'invert') {
      stop();
      const { initial, pressure, mmol, heat } = study.heating;
      const result = current.end[route()];
      const next = {
        initial,
        pressure,
        mmol,
        ...(id === 'zero'
          ? { heat: 0 }
          : heat !== undefined
            ? { endT: result.endT }
            : { heat: result.heat }),
      };
      try {
        apply(next);
        assign(next);
      } catch (err) {
        showError(err);
      }
    }
    if (id === 'error') {
      draft.txError = !draft.txError;
      trend(current);
    }
    if (id === 'grid' || id === 'process') {
      stop();
      download(
        'world-lab.' + id + '.csv',
        id === 'grid' ? Heat.csv(current) : Heat.processCSV(current),
        'text/csv;charset=utf-8',
      );
    }
    if (id === 'drop' || id === 'joint') {
      stop();
      const c = study.calibration,
        f = el('txOmit').value;
      const cfg =
        id === 'drop'
          ? { ...c, omit: [...c.omit, f], data: c.data.filter((x) => x.formula !== f) }
          : { source: 'others', kind: c.kind, vary: c.vary };
      start(study.sample, study.options, id === 'drop' ? '移除 ' + L.sub(f) : '全局对照', cfg);
    }
    return true;
  }
  return {
    nav,
    body,
    mount,
    click,
    details,
    stop,
    live: (w) => {
      electric.live(w);
      electronic?.live(w);
    },
  };
}
