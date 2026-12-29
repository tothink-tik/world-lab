'use strict';
// Mounted inside the existing molecule control panel. Only an explicit click
// creates the two free, editable specimens. No animation or recorded path.
function createIsotopeView(api, ui) {
  const { now, pg, opt, persist, pause, changed, redraw, flash, download } = api;
  const {
    surface,
    el,
    button,
    put,
    value,
    update,
    trace,
    fmt,
    sign,
    row,
    label,
    choice,
    displayError,
  } = ui;
  const I = LiveIsotope,
    D = LiveDynamics,
    L = LiveChemistryLab,
    Nu = D.chemistry.Nu,
    Learn = LiveTransfer;
  const page = pg();
  // This draft lives with the current page's other control values. Remounting
  // a panel after an edit must not change the next intervention.
  const draft = ui.draft;
  const calibration = createCalibrationView(api, ui);
  const tx = createCalorimetryView(api, ui);
  const split = tx && I.readPage(page).calibration.fit.transfer.liveControl;
  function mount() {
    for (const input of surface.querySelectorAll('[data-num]')) {
      const saved = draft.numbers[input.dataset.num];
      if (Number.isFinite(saved)) input.value = String(saved);
    }
    calibration.mount();
    tx?.mount();
    if (page.isotopeStudy?.calibration) {
      el('source').value = 'calibration';
      el('twinMetric').value = 'deltaMm';
    }
    if (draft.metric) el('twinMetric').value = draft.metric;
    if (
      draft.source &&
      (['field', 'calibration'].includes(draft.source) || page.isotopeStudy?.trained)
    )
      el('source').value = draft.source;
    if (draft.arrows !== undefined) button('arrows').setAttribute('aria-pressed', draft.arrows);
  }
  function remember(target) {
    calibration.remember(target);
    if (target.hasAttribute('data-nuclide') || target === el('pairMode')) selection();
    if (target.dataset.num && target.validity.valid && Number.isFinite(target.valueAsNumber))
      draft.numbers[target.dataset.num] = target.valueAsNumber;
    if (target === el('source')) draft.source = target.value;
    if (target === el('twinMetric')) draft.metric = target.value;
  }
  const config =
    page.isotopeStudy?.options || (draft.txSpin ? { ...I.defaults, stop: 2100 } : I.defaults);
  const table = (a, b, parts) => `<div class="ix-grid">
    <span></span><b>A · ${a}</b><b>B · ${b}</b>
    ${parts.map(([title, x, y]) => `<span>${title}</span><span>${x}</span><span>${y}</span>`).join('')}
    </div>`;
  const pair = (r, parts) => table(r.A.label, r.B.label, parts);
  let current,
    batch = null,
    formKey = '',
    running = null,
    frozen = null,
    lastReport = null;
  const html = () => `<div class="q-block ix-live" data-x="twin" hidden>
    <div class="q-title">${tx ? '跨物质学习' : '双样本测振'} <small data-x="step"></small><button data-run="exportTwins">导出报告</button></div>
    ${page.isotopeStudy ? '<small>初始样本取自第 ' + page.isotopeStudy.sample.frame + ' 步 · 新页从第 0 步计算</small>' : ''}
    ${tx?.nav() ?? ''}
    <div data-x="txOriginal">
    ${calibration.panel()}
    <div data-x="timeline"></div>
    <button class="q-restart" data-run="csvMotion">导出位移 CSV</button>
    <div class="xl-controls"><button data-run="repeatTwins">原条件再跑</button><button data-run="arrows" aria-pressed="true">位移放大 ×30</button></div>
    <div data-x="expectation"></div></div>
    <div class="xl-controls"><button data-run="learnTwin" class="q-main">跨物质学习</button><button data-run="reveal">揭示参考值</button></div>
    ${tx?.body() ?? ''}
    <div data-x="txLegacy">${calibration.report()}
    <div class="ix-gas" data-x="piston">
      <div class="q-title">同位素双缸 <small>独立宏观时钟</small></div>
      <div data-x="twinTools" hidden>
        <select data-x="twinChoice" aria-label="气缸组" hidden></select>
        <div class="xl-controls"><select aria-label="同位素双缸曲线" data-x="twinMetric">
          <option value="x">两缸行程 · mm</option>
          <option value="deltaMm">行程差 · mm</option>
          <option value="deltaK">温差 · K</option>
          <option value="deltaKPa">压强差 · kPa</option>
          <option value="deltaJ">做功差 · J</option>
        </select><button data-run="csvDevice">导出双缸 CSV</button></div>
      </div>
      <div data-x="pistonResult"></div>
      <div class="xl-controls"><select aria-label="双缸频谱" data-x="source">
        ${page.isotopeStudy?.calibration ? '<option value="calibration">校准前后 · 同一 B</option>' : ''}
        <option value="field" ${split ? 'hidden' : ''}>${page.isotopeStudy?.calibration ? '已校准 · A / B' : '原始频谱'}</option>
        <option value="learned">学习频谱</option>
        <option value="guarded">验证加权</option>
      </select><button data-run="pistons" class="q-main">本页装双缸</button></div>
      <details class="xl-source"><summary>气量、温度与活塞参数</summary>
        ${label('每缸气量', 'quantity', 20, 1, 40, 'mmol')}
        ${label('气缸初温', 'cellT', Math.max(200, Math.min(1000, config.T)), 200, 1000, 'K')}
        ${label('气缸外压', 'cellP', Math.min(1000, config.pressure), 0, 1000, 'kPa')}
        ${label('负载质量', 'loadKg', 22, 0.5, 500, 'kg')}
        ${label('初始容积', 'initialL', 0.6, 0.5, 5, 'L')}
        ${label('装缸后暂停', 'until', 60, 1, 10000, '步', 1)}
        <p>气缸初温和外压独立可调，默认继承本次实验设定并限制在装置范围。初压由气量、温度、容积决定。</p>
      </details>
      <p>${page.isotopeStudy?.calibration ? '校准前后模式下，A 缸取原参数的 B 样本，B 缸取校准后的同种样本。其他模式比较两种质量。' : '用本次 A 和 B 的冻结频谱。'}等物质的量、等初温、等负载。学习与加权需先训练。</p>
    </div>
    <div data-x="learnedTwin"></div><div data-x="refTwin"></div>
    <div data-x="investigate"></div>
    <details class="xl-source"><summary>各振动模式与匹配依据</summary><div data-x="matches"></div></details>
    <details class="xl-source"><summary>气体与轴向试样</summary><div data-x="twinMaterial"></div></details>
    <p>仅用坐标过零计时。拖动或改参后截断对照，仍可继续操作和保存。</p></div>
  </div>
  <div class="q-block ix-form">
    <div class="q-title">同位素替换 <small data-x="sourceAtom"></small></div>
    <div data-x="selection"></div>
    <div data-x="prepare">
      <small data-x="sourceTip"></small>
      ${calibration.markup()}
      <button data-run="twins" class="q-main q-restart">新页运行双样本</button>
      <p>双样本用同一套受力参数。结构迁移时，若 B 也用轻核，A 保留原受力，B 用学到的受力。两份分子各激发一次，能量相同。</p>
      <div data-x="masses" class="ix-masses"></div>
      <div class="xl-controls"><button data-run="light">全部轻核</button><button data-run="heavy">全部重核</button></div>
      <label class="ix-mode">激发模式<select data-x="pairMode" aria-label="激发模式"></select></label>
      ${label('每份能量', 'energy', config.work, 0.00001, 0.08, 'eV')}
      ${label('采样步数', 'length', config.stop, 10, 2400, '步', 1)}
      ${label('气体温度', 'gasT', config.T, 100, 3000, 'K')}
      ${label('气体压强', 'gasP', config.pressure, 0.01, 10000, 'kPa')}
      <div class="xl-controls"><button data-run="applyIso">本页替换为 B</button><button data-run="means">恢复平均质量</button></div>
      <p>本页替换会保留坐标和速度，移除相关夹具，外部干预会改变动量和动能。已取样的气缸和载荷独立保留。</p>
    </div>
    <details class="xl-source"><summary>规则与单位</summary>
    <p>按 <a href="https://physics.nist.gov/Comp" target="_blank" rel="noopener noreferrer">NIST 同位素质量</a> 改变惯性，不改变元素、电子数或势能参数。D 表示氘。质量用 u 表示，氢核和电子沿用实验室的有效质量比例。未求解核反应。</p>
    <p>双样本取自当前分子。清除整体运动，关闭阻尼、重力、外场和跨电子作用。以 0.1 fs 采样，按质量加权位移在初始模式上的投影测量周期。以过零插值换算波数。位移箭头只影响显示。</p>
    </details>
  </div>`;
  const selectAtoms = () => [...surface.querySelectorAll('[data-nuclide]')];
  const masses = () => selectAtoms().map((v) => Number(v.value));
  function selection() {
    if (!batch || !batch.length) return;
    draft.form = { key: formKey, masses: masses(), mode: el('pairMode').value };
    const B = batch.map((a, i) => ({ k: a.k, nuclide: draft.form.masses[i] }));
    const A = batch.map((a) => ({ k: a.k, nuclide: Nu.light(a.k) }));
    const a = L.composition(A),
      b = L.composition(B);
    put(
      'selection',
      `<div class="ix-setup"><div>A · ${a.label}<small>${fmt(a.molar, 5)} g/mol</small></div>
      <div>B · ${b.label}<small>${fmt(b.molar, 5)} g/mol</small></div></div>` +
        (Nu.signature(A).join() === Nu.signature(B).join()
          ? '<p>同质量 · 选择结构迁移可比较两套受力。</p>'
          : ''),
    );
  }
  function form({ w, group }) {
    const hasGroup = !!group?.bonds.length;
    const selected = D.byId(w, page.selected);
    const ids = hasGroup ? group.ids : D.chemistry.isAtom(selected) ? [selected.id] : [];
    batch = ids.map((i) => D.byId(w, i));
    const key =
      ids.join() + '|' + Nu.signature(batch).join() + '|' + batch.map((a) => a.k).join('');
    if (formKey === key) return;
    formKey = key;
    put('sourceAtom', hasGroup ? '取自 ' + group.label : batch.length ? '单原子' : '待成键');
    el('prepare').hidden = !batch.length;
    button('twins').disabled = !hasGroup || batch.length > 12;
    calibration.form(group, batch.length);
    if (!batch.length) {
      put('selection', '<p>选择一个中性原子以改质量，或等待分子成键后对照振动。</p>');
      return;
    }
    const saved = draft.form?.key === key ? draft.form : null;
    const B =
      saved?.masses ||
      (draft.transferEntry ? batch.map((o) => o.nuclide ?? Nu.light(o.k)) : I.suggest(batch));
    const controls = batch
      .map(
        (o, i) => `<label><span>${Nu.symbol(o)} #${o.id}</span>
      <select aria-label="原子 ${o.id} 的同位素" data-nuclide="${i}">${Nu.choices(o.k)
        .map((n) => {
          const item = { k: o.k, nuclide: n };
          return choice(n, Nu.symbol(item) + ' · ' + fmt(Nu.weight(item), 6) + ' u');
        })
        .join('')}</select></label>`,
      )
      .join('');
    put('masses', controls);
    selectAtoms().forEach((v, i) => (v.value = String(B[i])));
    const count = hasGroup && batch.length <= 12 ? LiveModes.rigid(batch).internal.length : 0;
    put(
      'pairMode',
      choice('auto', '默认 · 最高频') +
        Array.from({ length: count }, (_, i) => choice(i, '模式 ' + (i + 1) + ' · 按 A 升序')).join(
          '',
        ),
    );
    el('pairMode').value = draft.calibrationEntry && count ? '0' : 'auto';
    if (page.isotopeStudy && config.mode < count) el('pairMode').value = String(config.mode);
    if (saved?.mode === 'auto' || (saved?.mode && Number(saved.mode) < count))
      el('pairMode').value = saved.mode;
    selection();
  }
  const measureText = (arm) => (arm.measurement.nu == null ? '待测' : fmt(arm.measurement.nu, 2));
  function timeline(r) {
    const { A: a, B: b, shift: d } = r;
    const rows = r.rows;
    const world = now(),
      start = world.chem?.drive?.start;
    const timer = world.triggers.find(
      (t) => t.when === 'clock' && t.action === 'pause' && t.at >= world.frame && t.at > start,
    );
    put(
      'step',
      start == null
        ? r.edited == null
          ? r.until + ' / ' + r.options.stop + ' 步'
          : '测振止于第 ' + r.until + ' 步'
        : '加场 ' + (world.frame - start) + (timer ? ' / ' + (timer.at - start) : '') + ' 步',
    );
    const end = rows.at(-1)?.fs ?? 0;
    const gap = Math.max(1, Math.ceil(rows.length / 500));
    if (calibration.chart() && r.calibration)
      return calibration.timeline(
        r,
        rows.filter((x, j) => j % gap === 0 || j === rows.length - 1),
        end,
      );
    const lines = [a, b].map((arm, i) => ({
      label: (i ? 'B · ' : 'A · ') + arm.label,
      values: rows
        .filter((x, j) => j % gap === 0 || j === rows.length - 1)
        .map((x) => x[i ? 'B' : 'A']),
    }));
    const error =
      r.edited != null
        ? '第 ' + r.edited + ' 步已有干预，统计截止上一步。'
        : d.measuredPct == null
          ? r.until >= r.options.stop
            ? '采样不足，增加采样步数再运行。'
            : '正在积分，等待两次同向过零…'
          : '';
    return (
      trace(lines, '0 – ' + fmt(end, 1) + ' fs', 'Å') +
      pair(r, [
        ['预测 cm⁻¹', fmt(a.nu, 2), fmt(b.nu, 2)],
        ['轨迹 cm⁻¹', measureText(a), measureText(b)],
        ['完整周期', a.measurement.cycles, b.measurement.cycles],
        ['实测周期 fs', fmt(a.measurement.periodFs, 3), fmt(b.measurement.periodFs, 3)],
      ]) +
      (error ? `<p class="q-warning">${error}</p>` : '') +
      `<div class="ix-change">${row('波数变化 · 预测', sign(d.nuPct, 3) + '%')}${row('波数变化 · 轨迹', d.measuredPct == null ? '待测' : sign(d.measuredPct, 3) + '%')}</div>`
    );
  }
  function details(r) {
    calibration.details(r);
    tx?.details(r);
    const { A: a, B: b, selected: m, shift: d, options: o } = r;
    put(
      'expectation',
      calibration.chart()
        ? ''
        : row('模式 ' + (m.i + 1) + ' → ' + (m.j + 1) + ' · 重叠', fmt(100 * m.overlap, 1) + '%') +
            (m.ambiguous ? '<p class="q-warning">模式混合或简并，单独编号的对应不唯一。</p>' : '') +
            row('理想气体声速变化 · ' + o.T + ' K', sign(d.soundPct, 3) + '%'),
    );
    put(
      'matches',
      r.matched
        .map((x) =>
          row(
            x.i + 1 + ' → ' + (x.j + 1) + (x.ambiguous ? ' · 混合/简并' : ''),
            fmt(x.light, 1) + ' / ' + fmt(x.heavy, 1) + ' cm⁻¹',
          ),
        )
        .join('') +
        '<p>按质量加权振型平方重叠最大化配对。简并或重叠低于 70% 时标记。图中位移由实际三维原子坐标得到。</p>',
    );
    put(
      'twinMaterial',
      row('温度 / 压强', o.T + ' K / ' + o.pressure + ' kPa') +
        pair(r, [
          ['g/mol', fmt(a.molar, 5), fmt(b.molar, 5)],
          ['能隙 eV', fmt(a.gap, 4), fmt(b.gap, 4)],
          ['Cₚ J/(mol·K)', fmt(a.gas.cp, 4), fmt(b.gas.cp, 4)],
          ['气体 kg/m³', fmt(a.gas.density, 5), fmt(b.gas.density, 5)],
          ['声速 m/s', fmt(a.gas.sound), fmt(b.gas.sound)],
          ['假想链 GPa', fmt(a.solid.modulus, 5), fmt(b.solid.modulus, 5)],
          ['链密度 kg/m³', fmt(a.solid.density, 2), fmt(b.solid.density, 2)],
          ['链波速 m/s', fmt(a.solid.sound, 2), fmt(b.solid.sound, 2)],
        ]) +
        '<p>声速取 √(γRT/M)，Cₚ 使用全部模式。干燥理想气体不判断相态。假想链沿最长端距串联相同连接件，质量改变密度，静态刚度由势能面决定。不能当作真实块材测量值。</p>',
    );
    button('reveal').textContent = r.revealed ? '隐藏参考值' : '揭示参考值';
    const learning = r.learning;
    let prediction = '';
    if (learning) {
      const { A, B } = learning;
      prediction =
        row('整组留出 ' + L.sub(learning.heldOut), learning.trainedOn.length + ' 种训练物质') +
        row('验证加权 · 采用修正', fmt(B.selection.weight * 100, 1) + '%') +
        pair(r, [
          ['原始 Cₚ', fmt(A.current.field, 4), fmt(B.current.field, 4)],
          ['学习 Cₚ', fmt(A.current.learned, 4), fmt(B.current.learned, 4)],
          ['加权 Cₚ', fmt(A.current.guarded, 4), fmt(B.current.guarded, 4)],
          ...(r.revealed ? [['参考 Cₚ', fmt(A.current.actual, 4), fmt(B.current.actual, 4)]] : []),
        ]) +
        `<p>${o.T} K · J/(mol·K)。热容学习基于原参数，独立于光谱校准。训练时排除同分子式的所有样本。${o.T < 500 || o.T > 1000 ? '温度在训练区间之外。' : ''}</p>`;
      if (r.revealed) {
        const scores = [A, B]
          .map((arm, i) =>
            arm.summary.points
              ? row(
                  (i ? 'B' : 'A') + ' · 六点误差',
                  [arm.summary.field, arm.summary.learned, arm.summary.guarded]
                    .map((x) => fmt(x, 4))
                    .join(' / '),
                ) +
                '<p><a rel="noopener noreferrer" target="_blank" href="' +
                arm.source +
                '">' +
                arm.label +
                ' · NIST 气体热容 ↗</a>' +
                (arm.naturalProxy ? ' 普通物质参考值，用作轻同位素近似。' : '') +
                '</p>'
              : '<p>' + (i ? 'B' : 'A') + ' 缺少对应的热容参考，不参与评分。</p>',
          )
          .join('');
        prediction += '<p>500–1000 K 六点平均绝对误差，依次为力场、学习、加权。</p>' + scores;
      }
    }
    put('learnedTwin', prediction);
    const references = [a, b]
      .map((arm, i) => {
        const key = (i ? 'B · ' : 'A · ') + arm.label;
        const ref = arm.reference;
        if (!ref) return '<p>' + key + ' 没有匹配的光谱参考。</p>';
        const title = key + ' · ' + (ref.kind === 'fundamental' ? '实测基频' : '谐振常数');
        return (
          `<p><a href="${ref.source}" target="_blank" rel="noopener noreferrer">${title} ↗</a></p>` +
          ref.bands
            .map((nu, j) =>
              row(fmt(arm.spectrum[j], 1) + ' / ' + nu + ' cm⁻¹', sign(ref.errorPct[j], 2) + '%'),
            )
            .join('') +
          (ref.cp298 === null
            ? ''
            : row('298.15 K 的 Cₚ', fmt(ref.cpField298, 3) + ' / ' + ref.cp298))
        );
      })
      .join('');
    const suggestion = r.followup;
    const titles = { mode: '新页复验偏差最大模式', work: '新页降低激发能量', stop: '新页延长采样' };
    put(
      'investigate',
      suggestion
        ? '<div class="ix-change"><p>' +
            suggestion.finding +
            suggestion.reason +
            '</p>' +
            (suggestion.field
              ? '<button class="q-restart" data-run="investigate">' +
                titles[suggestion.field] +
                '</button>'
              : '') +
            '</div>'
        : '',
    );
    put(
      'refTwin',
      r.revealed
        ? `<div class="ix-refs">
      <p>按频率升序看模型值 / 参考值。实测基频含非谐效应，与模型谐频口径不同。</p>${references}</div>`
        : '',
    );
  }
  let picked = draft.picked || 0,
    choices = '';
  const devices = {
    calibration: '校准前后',
    field: page.isotopeStudy?.calibration ? '已校准' : '原始',
    learned: '学习',
    guarded: '验证加权',
  };
  const deviceMetrics = {
    deltaMm: ['行程差', 'mm'],
    deltaK: ['温差', 'K'],
    deltaJ: ['做功差', 'J'],
    deltaKPa: ['压强差', 'kPa'],
  };
  function refreshDevice() {
    draft.picked = picked = Number(el('twinChoice').value);
    lastReport = null;
    update();
  }
  function device(r) {
    const record = r.devices.find((d) => d.A === picked) || r.devices[0];
    picked = record?.A ?? 0;
    el('twinTools').hidden = !record;
    const choiceKey = r.devices.map((d) => d.A + ':' + d.B + ':' + d.method).join(',');
    if (choiceKey !== choices) {
      choices = choiceKey;
      put(
        'twinChoice',
        r.devices
          .map((d) =>
            choice(
              d.A,
              devices[d.method] + ' · #' + d.A + ' / #' + d.B + ' · 第 ' + d.from + ' 步',
            ),
          )
          .join(''),
      );
    }
    el('twinChoice').hidden = r.devices.length < 2;
    el('twinChoice').value = String(picked);
    const lock = !page.isotopeStudy.trained;
    for (const o of el('source').options)
      o.disabled = lock && ['learned', 'guarded'].includes(o.value);
    button('pistons').disabled = now().frame === 0;
    if (!record) {
      put('pistonResult', '');
      return;
    }
    const point = record.rows.at(-1);
    if (!point) {
      put('pistonResult', '<p>请检查活塞连接。</p>');
      return;
    }
    const name = devices[record.method];
    const metric = el('twinMetric').value;
    const [caption, unit] = deviceMetrics[metric] || ['行程', 'mm'];
    const isPair = metric === 'x';
    const plots = isPair
      ? [
          { label: 'A · ' + record.first, values: record.rows.map((v) => 1000 * v.A.x) },
          { label: 'B · ' + record.second, values: record.rows.map((v) => 1000 * v.B.x) },
        ]
      : [{ label: 'B − A · ' + caption, values: record.rows.map((v) => v[metric]) }];
    const A = point.A,
      B = point.B;
    put(
      'pistonResult',
      row(name + ' · 气缸 #' + record.A + ' / #' + record.B, fmt(point.seconds, 3) + ' s') +
        trace(
          plots,
          caption + ' ' + fmt(record.rows[0].seconds, 2) + ' – ' + fmt(point.seconds, 2) + ' s',
          unit,
        ) +
        table(record.first, record.second, [
          ['温度 K', fmt(A.T, 2), fmt(B.T, 2)],
          ['压强 kPa', fmt(A.pressure, 3), fmt(B.pressure, 3)],
          ['行程 mm', fmt(1000 * A.x, 3), fmt(1000 * B.x, 3)],
          ['做功 J', fmt(A.work, 4), fmt(B.work, 4)],
        ]) +
        (isPair
          ? row('B − A · 行程', sign(point.deltaMm, 4) + ' mm') +
            row('B − A · 做功', sign(point.deltaJ, 4) + ' J')
          : row('B − A · ' + caption, sign(point[metric], 5) + ' ' + unit)) +
        (record.peaks
          ? row(
              (record.peaks.start === record.from ? '' : '窗口内') +
                (isPair ? '行程差' : caption) +
                '绝对峰值',
              fmt(Math.abs(record.peaks[isPair ? 'deltaMm' : metric].value), 5) +
                ' ' +
                unit +
                ' · ' +
                fmt(record.peaks[isPair ? 'deltaMm' : metric].seconds, 3) +
                ' s',
            )
          : '') +
        (record.edits.length
          ? '<p class="q-warning">装缸后修改过场景，差异可能包含其他因素。</p>'
          : ''),
    );
  }
  function install() {
    const args = {
      T: value('cellT'),
      outside: value('cellP'),
      amount: value('quantity'),
      volume: value('initialL'),
      mass: value('loadKg'),
    };
    const method = el('source').value,
      at = value('until');
    const setup = I.readPage(page);
    pause();
    let cells;
    if (
      changed('同位素双缸装样', (w) => {
        cells = LiveThermalBridge.installTwins(w, setup, args, method);
        ui.scheduleStop(w, at);
        draft.picked = cells[0].cell;
      })
    ) {
      picked = cells[0].cell;
      lastReport = null;
      api.focusCylinders(cells.map((o) => o.cell));
      const anchor = document.querySelector('#ws-detail [data-x="piston"]');
      anchor?.scrollIntoView({ block: 'start', inline: 'nearest' });
      api.play();
    }
  }
  // A deep link may produce a bonded specimen before its requested
  // pause. A deliberate manual pause always permits the current sample.
  function sourceReady(w) {
    if (!draft.calibrationEntry || page.isotopeStudy) return true;
    const at = L.timedPause(w);
    const wait = opt.playing && at > w.frame;
    button('fitRun').disabled = wait;
    put(
      'sourceTip',
      wait
        ? '正在推演至第 ' + at + ' 步。提前暂停可用当时构型。'
        : opt.playing
          ? '点击时取当前构型。'
          : '当前样本取自第 ' + w.frame + ' 步。',
    );
    return !wait;
  }
  function sync(latest) {
    current = latest;
    form(latest);
    sourceReady(latest.w);
    const setup = I.readPage(page);
    el('twin').hidden = !setup;
    if (!setup) {
      opt.twinMotion = null;
      return;
    }
    const arrows = button('arrows').getAttribute('aria-pressed') === 'true';
    opt.twinMotion = {
      page,
      setup,
      arrows,
      point: draft.singlePoint,
      vector: draft.vector ?? 'permanent',
      compareGain: draft.compareGain ?? 1,
    };
    if (split) button('unify').hidden = !latest.w.chem?.control;
    button('learnTwin').textContent = running
      ? '取消训练'
      : page.isotopeStudy.trained
        ? '重新学习'
        : '跨物质学习';
    if (
      lastReport?.state === latest.w &&
      lastReport.revealed === page.isotopeStudy.revealed &&
      lastReport.trained === page.isotopeStudy.trained
    )
      return;
    const r = I.report(api.tape(), undefined, true);
    device(r);
    tx?.live(latest.w);
    lastReport = { state: latest.w, revealed: r.revealed, trained: !!r.learning };
    put('timeline', timeline(r));
    const key = r.revealed + '-' + !!r.learning;
    if (frozen !== key) {
      details(r);
      frozen = key;
    }
  }
  function start(sample, options, title, profile = null) {
    if (profile)
      return calibration.start(
        sample,
        options,
        (setup, name) => {
          if (setup.study.heating && page.isotopeStudy?.heating)
            I.setHeating(setup, page.isotopeStudy.heating);
          if (setup.study.probe && page.isotopeStudy?.probe) {
            const prev = page.isotopeStudy.probe,
              allowed = LiveFieldTransfer.names(setup.study.calibration.pool);
            const kept = (d) =>
              allowed.includes(d.formula) &&
              !setup.study.calibration.omit.includes(d.formula) &&
              d.formula !== setup.arms[1].model.formula;
            I.setProbe(setup, {
              field: prev.field,
              data: prev.data.filter(kept),
              ...(setup.study.probe.refine ? { refine: true } : {}),
              ...(setup.study.probe.adaptive ? { adaptive: true } : {}),
              ...(setup.study.probe.curve ? { curve: setup.study.probe.curve } : {}),
              ...(setup.electronic?.dipole[
                prev.singlet === 'cluster' ? 'refined' : prev.singlet === 'pair' ? 'pair' : 'weak'
              ] && prev.singlet
                ? { singlet: prev.singlet }
                : {}),
              ...(setup.electronic && prev.moments ? { moments: prev.moments.filter(kept) } : {}),
            });
          }
          launch(setup, name);
        },
        profile,
        title,
      );
    pause();
    launch(I.prepare(sample, options), title);
  }
  function launch(setup, title) {
    const [a, b] = setup.arms.map((x) => x.model);
    api.begin(
      page.macroStarter && Object.hasOwn(L.starts, page.macroStarter) ? page.macroStarter : 'water',
      0,
      {
        w: setup.w,
        study: setup.study,
        prepared: setup,
        selected: b.ids[0],
        custom: true,
        name: a.label + ' / ' + b.label + ' ' + (title || '同位素对照'),
      },
    );
  }
  function train() {
    if (running) {
      running = null;
      frozen = lastReport = null;
      update();
      return;
    }
    const setup = I.readPage(page);
    const task = Learn.fitTask(
      (setup.calibration?.base || setup).arms[0].model,
      [],
      setup.study.calibration?.omit,
    );
    running = task;
    button('learnTwin').textContent = '取消训练';
    function step() {
      if (
        running !== task ||
        pg() !== page ||
        page.isotopeStudy !== setup.study ||
        !surface.isConnected ||
        !button('learnTwin')
      )
        return;
      try {
        const next = task.next();
        if (!next.done) {
          const progress = next.value;
          put(
            'learnedTwin',
            '<p>训练中 · ' +
              (progress.omit
                ? '留出 ' + L.sub(progress.omit)
                : L.sub(progress.formula) + ' · ' + progress.step + ' 步') +
              '</p>',
          );
          requestAnimationFrame(step);
          return;
        }
        running = null;
        I.learn(setup, next.value, false);
        setup.study.trained = true;
        frozen = lastReport = null;
        persist();
        update();
      } catch (e) {
        running = null;
        displayError(e);
      }
    }
    requestAnimationFrame(step);
  }
  function click(k) {
    if (tx?.click(k, start)) return;
    if (k === 'unify') {
      pause();
      if (changed('统一两组后续受力', (w) => D.chemistry.clearControl(w)))
        flash('两组已共用页面参数。原对照统计截止。');
      return;
    }
    if (
      calibration.click(
        k,
        () => {
          lastReport = frozen = null;
          update();
        },
        start,
      )
    )
      return;
    if (k === 'light' || k === 'heavy') {
      selectAtoms().forEach((v, i) => (v.value = String(Nu[k](batch[i].k))));
      selection();
    }
    if (k === 'pistons') install();
    if (k === 'fitRun' && !sourceReady(now())) return;
    if (k === 'twins' || k === 'fitRun') {
      const mode = el('pairMode').value;
      const options = {
        target: masses(),
        work: value('energy'),
        stop: value('length'),
        T: value('gasT'),
        pressure: value('gasP'),
        ...(mode === 'auto' ? {} : { mode: Number(mode) }),
      };
      const sample = L.specimen(now(), current.group.ids[0]);
      if (k === 'fitRun')
        calibration.start(
          sample,
          options,
          launch,
          null,
          el('fitSource').value === 'transfer' ? '结构迁移' : '光谱校准',
        );
      else start(sample, options);
    }
    if (k === 'repeatTwins')
      start(
        page.isotopeStudy.sample,
        page.isotopeStudy.options,
        '原条件复验',
        page.isotopeStudy.calibration,
      );
    if (k === 'investigate') {
      const { followup: x, options, sample } = I.report(api.tape(), undefined, true);
      if (!x?.field) throw Error('请先揭示有对应数据的参考值');
      const name = {
        mode: '复验模式 ' + (x.value + 1),
        work: '复验 ' + x.value + ' eV',
        stop: '复验 ' + x.value + ' 步',
      };
      start(
        sample,
        { ...options, [x.field]: x.value },
        name[x.field],
        page.isotopeStudy.calibration,
      );
    }
    if (k === 'applyIso' || k === 'means') {
      const ids = batch.map((o) => o.id);
      const target = k === 'means' ? ids.map(() => 0) : masses();
      pause();
      if (changed('替换同位素质量', (w) => I.substitute(w, ids, target)))
        flash('已替换质量 · 可继续运行或保存分子');
    }
    if (k === 'arrows') {
      const b = button(k);
      b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'));
      draft.arrows = b.getAttribute('aria-pressed');
      update();
      redraw();
    }
    if (k === 'csvMotion')
      download('world-lab.isotopes.csv', I.csv(I.trace(api.tape())), 'text/csv;charset=utf-8');
    if (k === 'csvDevice') {
      const G = LiveThermalBridge;
      const pair = G.twins(now()).find((d) => d.A === picked);
      if (!pair) throw Error('请先装入完整的双缸');
      download(
        'world-lab.pistons-' + pair.A + '-' + pair.B + '.csv',
        I.csv(G.twinTrace(api.tape(), pair), true),
        'text/csv;charset=utf-8',
      );
    }
    if (k === 'exportTwins') tx?.stop();
    if (k === 'exportTwins') download('world-lab.isotopes.json', I.report(api.tape()));
    if (k === 'learnTwin') train();
    if (k === 'reveal') {
      page.isotopeStudy.revealed = !page.isotopeStudy.revealed;
      persist();
      update();
    }
  }
  return { html, mount, sync, click, remember, refreshDevice };
}
