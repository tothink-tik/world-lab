'use strict';
// A control group and a live comparison inside the existing isotope instrument.
// Keep form input local to the page and never inject custom text into the DOM.
function createCalibrationView(api, ui) {
  const { pg, pause, download } = api;
  const { draft, el, button, put, fmt, row, choice, trace, sign, displayError } = ui;
  const C = LiveCalibration,
    I = LiveIsotope,
    L = LiveChemistryLab;
  const page = pg(),
    saved = page.isotopeStudy?.calibration;
  const split =
    saved?.source === 'transfer' && I.readPage(page).calibration.fit.transfer.liveControl;
  let pending = null,
    abort = null;
  const spinNames = ['自动比较自旋态', '单重态 · 1', '双重态 · 2', '三重态 · 3', '四重态 · 4'];
  const kinds = { fundamental: '基频 · 等效校准', harmonic: '谐振常数' };
  const sources = {
    light: '仅用轻样本 A',
    transfer: '结构迁移 · 整种留出',
    others: '全局拟合 · 整种留出',
    custom: '自填轻样本 A 的谱线',
  };
  const roles = {
    isotope: '同位素留出',
    family: '整种物质留出',
    repeat: '同质量复验',
    unverified: '自填 · 独立性待核',
  };
  const knobs = { joint: '深度与弯曲', depth: '仅势阱深度', bend: '仅弯曲刚度' };
  const opts = (o) =>
    Object.entries(o)
      .map(([v, name]) => choice(v, name))
      .join('');
  const markup = () => `<div class="ix-fit" data-x="fitControls" hidden>
    <div class="q-title">光谱校准 <small>拟合受力 → 复测 B</small></div>
    <button class="q-main q-restart" data-run="fitRun">新页校准并运行</button>
    <label class="ix-mode">训练数据<select data-x="fitSource" aria-label="光谱训练数据">${opts(sources)}</select></label>
    <div class="xl-controls">
      <select data-x="fitKind" aria-label="光谱口径">${opts(kinds)}</select>
      <select data-x="fitVary" aria-label="拟合参数">${opts(knobs)}</select>
    </div>
    <div data-x="txControls" hidden>
      <label class="ix-mode">电子态<select data-x="txSpin" aria-label="指定电子态">
        <option value="">关闭 · 仅紧束缚</option>
        ${spinNames.map((s, i) => choice(String(i), s)).join('')}</select></label>
      <label class="ix-mode" data-x="txPrecisionBox">响应精度<select data-x="txPrecision" aria-label="电子响应精度">
        <option value="adaptive">实时 · 随构型与外场求解</option><option value="refined">固定 · v0.29 精算</option><option value="base">标准 · v0.28</option>
      </select></label>
      <p class="eq-intro" data-x="txSpinHint" hidden></p>
      <label class="ix-mode">训练库<select data-x="txPool" aria-label="结构训练库">
        <option value="extended">扩展 · 10 种</option><option value="core">基础 · 6 种</option></select></label>
      <details class="ix-custom xl-source"><summary>自定训练样本</summary>
        <p>H2O、CH4、NH3、CO2、O2、N2。扩展库另有 CH2O、HO、NH、H2。目标分子和同位素自动排除。</p>
        <label>额外移除 · 逗号分隔<textarea rows="1" data-x="txExclude" aria-label="额外移除物质" maxlength="120" placeholder="CH4,CO2"></textarea></label>
        <label>替换训练谱线 · 每行一种<textarea rows="2" data-x="txInput" aria-label="自填训练谱线" maxlength="3600" placeholder="H2O,1595,3657,3756"></textarea></label>
        <p>分子式后填当前口径的升序波数 cm⁻¹，简并项重复。输入会保存在场景和报告中。</p>
      </details>
    </div>
    <label class="ix-custom" data-x="fitPaste" hidden>轻样本波数 · cm⁻¹
      <textarea rows="2" aria-label="自填轻样本波数" maxlength="1024" data-x="fitBands" placeholder="升序输入，简并项重复，逗号分隔"></textarea>
    </label>
    <p data-x="fitHint" role="status"></p>
  </div>`;
  const panel = () =>
    !saved
      ? ''
      : `<div class="ix-fit-top">
    <div class="xl-controls ix-switch" role="group" aria-label="测振对照">
      <button data-run="showFit">${split ? '原参数 / 迁移' : 'B 校准前后'}</button>
      <button data-run="showMass">${split ? '振型对照' : 'A / B 质量'}</button>
    </div>
    <div data-x="fitBadge"></div>
    ${split ? '<button class="q-restart" data-run="unify">统一两组后续受力</button>' : ''}
  </div>`;
  const report = () =>
    !saved
      ? ''
      : `<div class="ix-fit-report">
    <div data-x="fitOutcome"></div>
    <details class="xl-source"><summary>哪些振动改变了热容</summary>
      <div data-x="contributions"></div>
      <button class="q-restart" data-run="heatCSV">导出热容 CSV</button>
    </details>
    <div data-x="externalScore"></div>
    <details class="xl-source" data-x="observed" hidden><summary>录入 B 的独立测量</summary>
      <p data-x="observedHint"></p>
      <textarea rows="2" aria-label="B 实测波数" maxlength="1024" data-x="observedB" placeholder="按升序填写，简并项重复，逗号分隔"></textarea>
      <div class="xl-controls"><button data-run="scoreB">核对我的光谱</button><button data-run="clearB">移除自填对照</button></div>
      <p>仅在本实验页保存。自填值单独评分，未经来源验证，不影响动力学和内置参考。</p>
    </details>
    <details class="xl-source"><summary>受力参数、训练来源与每步误差</summary>
      <div data-x="fitTraining"></div>
    </details>
    <div class="xl-controls">
      <button data-run="fitOriginal">原参数新页复验</button>
      <button data-run="fitCSV">导出光谱 CSV</button>
    </div>
    <button class="q-restart" data-run="fitOther">${['transfer', 'others'].includes(saved.source) ? '改用轻样本复验' : '排除本物质再测'}</button>
    <small data-x="refitStatus" role="status"></small>
  </div>`;
  const chart = () => !!saved && !draft.compareMass;
  function hint() {
    if (pending) return;
    const source = el('fitSource').value;
    el('fitPaste').hidden = source !== 'custom';
    el('txControls').hidden = source !== 'transfer';
    const active = source === 'transfer' && el('txSpin').value !== '';
    el('txSpinHint').hidden = !active;
    el('txPrecisionBox').hidden = !active;
    put(
      'txSpinHint',
      '从当前原子坐标比较自旋、键角和电响应。' +
        (el('txPrecision').value !== 'base'
          ? '精算会为适用的小分子追加基组和步长对照，可能需要数十秒。'
          : '') +
        '计算在本机进行，可随时取消。',
    );
    if (!pending)
      button('fitRun').textContent = active
        ? '计算电子态并运行'
        : source === 'transfer'
          ? '新页学习并推演'
          : '新页校准并运行';
    const about = {
      light: '只拟合 A。B 的参考值等你揭示。',
      transfer: '键势迁移训练排除目标分子式。相同质量比较受力，替换同位素比较质量。实时电子响应的校准数据另列。',
      others: '训练排除当前分子式及其全部同位素。',
      custom: '填写 A 的完整光谱。自填数据无法核实是否独立。',
    };
    const type =
      el('fitKind').value === 'harmonic'
        ? '缺少谐振常数时不以基频代替。'
        : '用实测基频拟合等效谐振模型。';
    put('fitHint', about[source] + type);
  }
  function mount() {
    const start = saved || C.defaults('');
    el('fitSource').value = draft.fitSource ?? start.source;
    el('txSpin').value = draft.txSpin ?? (start.spin === undefined ? '' : String(start.spin));
    el('txPrecision').value =
      draft.txPrecision ??
      (!page.isotopeStudy?.probe || page.isotopeStudy.probe.adaptive
        ? 'adaptive'
        : page.isotopeStudy.probe.refine
          ? 'refined'
          : 'base');
    el('txPool').value = draft.txPool ?? start.pool ?? 'extended';
    el('txExclude').value = draft.txExclude ?? start.omit?.join(', ') ?? '';
    el('txInput').value =
      draft.txInput ?? start.data?.map((r) => [r.formula, ...r.bands].join(',')).join('\n') ?? '';
    el('fitKind').value = draft.fitKind ?? start.kind;
    el('fitVary').value = draft.fitVary ?? start.vary;
    el('fitBands').value = draft.fitBands ?? start.bands?.join(', ') ?? '';
    if (saved) el('observedB').value = page.isotopeStudy.observedB?.join(', ') || '';
    hint();
  }
  function remember(o) {
    const key = o.dataset.x;
    if (
      ![
        'fitSource',
        'fitKind',
        'fitVary',
        'fitBands',
        'txSpin',
        'txPrecision',
        'txPool',
        'txExclude',
        'txInput',
      ].includes(key)
    )
      return;
    draft[key] = o.value;
    hint();
  }
  function form(group, count) {
    el('fitControls').hidden = !group?.bonds.length || count > 12;
    if (!group) return;
    const electrons = Object.entries(group.counts).reduce(
      (s, [k, v]) => s + v * LiveGaussian.charge[k.toLowerCase()],
      0,
    );
    for (const opt of el('txSpin').options)
      opt.disabled = Number(opt.value) > 0 && (Number(opt.value) - 1 + electrons) % 2 === 1;
    if (el('txSpin').selectedOptions[0]?.disabled) el('txSpin').value = '0';
    if (!draft.fitKind && !saved) el('fitKind').value = C.defaults(group.formula).kind;
    hint();
  }
  function start(sample, options, launch, previous = null, title = '光谱校准') {
    if (pending) {
      cancel();
      return;
    }
    const source = el('fitSource').value;
    const cfg = previous ?? {
      source,
      kind: el('fitKind').value,
      vary: el('fitVary').value,
      ...(source === 'transfer'
        ? {
            ...(el('txSpin').value !== '' ? { spin: Number(el('txSpin').value) } : {}),
            pool: el('txPool').value,
            omit: el('txExclude')
              .value.split(/[,，\s]+/)
              .filter(Boolean),
            data: LiveFieldTransfer.parse(el('txInput').value, C.parse),
          }
        : {}),
      ...(source === 'custom' ? { bands: C.parse(el('fitBands').value) } : {}),
    };
    pause();
    const token = button('fitRun'),
      task = I.prepareTask(
        sample,
        options,
        cfg,
        'bondOrder',
        cfg.spin !== undefined && el('txPrecision').value !== 'base',
      );
    pending = task;
    if (button('eq-run')) button('eq-run').textContent = '取消计算';
    token.textContent = '取消校准';
    for (const e of el('fitControls').querySelectorAll('select,textarea')) e.disabled = true;
    if (button('fitOther')) button('fitOther').textContent = '取消校准';
    const progress = (text) => {
      put('fitHint', text);
      put('refitStatus', text);
      put('txNotice', text);
      put('eqPending', text);
    };
    progress('正在准备独立的训练样本…');
    function step() {
      if (!token.isConnected || pending !== task || pg() !== page || button('fitRun') !== token)
        return;
      try {
        const until = performance.now() + 9;
        let state;
        do {
          state = task.next();
          if (state.done) {
            if (state.value?.electronic && el('txPrecision').value === 'adaptive')
              I.setProbe(state.value, { ...state.value.study.probe, adaptive: true });
            cancel();
            launch(state.value, title);
            return;
          }
          const p = state.value;
          if (p.stage === 'electronic') {
            progress('电子态 · 生成基组与积分…');
            abort = p.run(
              progress,
              () => {
                abort = null;
                requestAnimationFrame(step);
              },
              (err) => {
                if (pending !== task || !token.isConnected || pg() !== page) return;
                cancel();
                displayError(err);
              },
            );
            return;
          }
          if (p.stage === 'electric') progress('复算三轴电响应 · ' + L.sub(p.formula));
          if (p.stage === 'thermal') progress('热容留出训练 · ' + L.sub(p.formula || p.omit));
          if (p.stage === 'sensitivity')
            progress('逐一移除 ' + L.sub(p.formula) + '，换算热容变化');
          if (p.stage === 'donor') progress('反演 ' + L.sub(p.formula) + ' 的受力参数');
          if (p.stage === 'iteration') {
            progress('第 ' + p.step + ' 轮 · 对数均方根误差 ' + fmt(p.loss, 6));
            break;
          }
          if (p.stage === 'build')
            progress(
              '生成 ' + L.sub(p.formula) + ' · 第 ' + p.step + ' / ' + (p.total ?? 180) + ' 步',
            );
        } while (performance.now() < until);
        requestAnimationFrame(step);
      } catch (e) {
        cancel();
        displayError(e);
      }
    }
    requestAnimationFrame(step);
  }
  function cancel() {
    abort?.();
    abort = null;
    pending = null;
    put('eqPending', '');
    if (button('eq-run')) button('eq-run').textContent = '新页复验';
    const token = button('fitRun');
    if (!token) return;
    token.textContent = '新页校准并运行';
    put('refitStatus', '');
    put('txNotice', '');
    if (button('fitOther'))
      button('fitOther').textContent = ['transfer', 'others'].includes(saved.source)
        ? '改用轻样本复验'
        : '排除本物质再测';
    for (const e of el('fitControls').querySelectorAll('select,textarea')) e.disabled = false;
    hint();
  }
  function timeline(r, rows, end) {
    const c = r.calibration,
      m = c.measurement,
      b = r.B,
      n = b.measurement;
    const line = trace(
      [
        { label: '原参数 · ' + b.label, values: rows.map((r) => r.B0) },
        { label: '校准后 · ' + b.label, values: rows.map((r) => r.B) },
      ],
      '0 – ' + fmt(end, 1) + ' fs',
      'Å',
    );
    const data = [
      ['模式', c.baselineMode + 1, b.mode + 1],
      ['预测 cm⁻¹', fmt(c.before[c.baselineMode], 2), fmt(b.nu, 2)],
      ['轨迹 cm⁻¹', fmt(m.nu, 2), fmt(n.nu, 2)],
      ['周期 fs', fmt(m.periodFs, 3), fmt(n.periodFs, 3)],
      ['完整周期', m.cycles, n.cycles],
    ];
    let note =
      r.edited != null
        ? '第 ' + r.edited + ' 步有人为干预，统计已截止。'
        : !m.cycles || !n.cycles
          ? r.until >= r.options.stop
            ? '周期不足，请延长采样。'
            : '正在积分，等待两次同向过零…'
          : split
            ? '同质量，同能量。左侧 A 使用原参数，右侧 B 使用迁移参数。'
            : '两套受力独立积分。三维区显示校准后的 A、B。';
    if (c.ambiguous) note += ' 振型混合或简并，模式配对不唯一。';
    return line + grid('原参数', '校准后', data) + '<p>' + note + '</p>';
  }
  const grid = (
    left,
    right,
    entries,
  ) => `<div class="ix-grid"><span></span><b>${left}</b><b>${right}</b>
    ${entries.map(([k, x, y]) => `<span>${k}</span><span>${x}</span><span>${y}</span>`).join('')}</div>`;
  function details(r) {
    if (!r.calibration) return;
    const c = r.calibration,
      cfg = c.request,
      h = c.history,
      m = c.cp;
    button('showFit').setAttribute('aria-pressed', String(chart()));
    button('showMass').setAttribute('aria-pressed', String(!chart()));
    put('fitBadge', row(roles[c.role], kinds[cfg.kind]));
    const ref = r.B.reference;
    let score = r.revealed
      ? '<p>当前 B 缺少同口径光谱，暂不评分。</p>'
      : '<p>预测已生成。揭示参考值后可核对每条谱线。</p>';
    if (ref) {
      const change = c.maeAfter - c.maeBefore;
      const outcome = Math.abs(change) < 1e-6 ? '持平' : change < 0 ? '缩小' : '增大';
      score = `<div class="ix-change">${row('B 全谱平均绝对误差 · ' + outcome, fmt(c.maeBefore, 2) + ' → ' + fmt(c.maeAfter, 2) + ' cm⁻¹')}</div>`;
    }
    const entries = c.before.map((v, i) => [
      ref ? '#' + (i + 1) + ' · ' + ref.bands[i] : '#' + (i + 1),
      fmt(v, 2),
      fmt(c.after[i], 2),
    ]);
    const compare =
      `<p>波数 cm⁻¹ · 按升序排列${ref ? '，左列标出参考值' : ''}</p>` +
      grid('原参数', '校准后', entries);
    const heat =
      row(m.T + ' K · Cₚ', fmt(m.before, 4) + ' → ' + fmt(m.after, 4)) +
      (m.reference == null
        ? ''
        : row(
            '<a href="' + m.url + '" target="_blank" rel="noopener noreferrer">参考 Cₚ ↗</a>',
            fmt(m.reference, 4) + ' J/(mol·K)',
          ) + (m.naturalProxy ? '<p>普通气体数据用作轻同位素的近似。</p>' : ''));
    const stats = m.series.length
      ? row('六点 Cₚ 平均绝对误差', fmt(m.maeBefore, 4) + ' → ' + fmt(m.maeAfter, 4)) +
        (m.maeAfter > m.maeBefore
          ? '<p class="q-warning">热容误差增大。谱线更接近时，热容仍可能偏离。</p>'
          : '')
      : '';
    put('fitOutcome', score + heat + stats + compare);
    const values = m.contributions;
    const peak = values.reduce((best, x) => (Math.abs(x.delta) > Math.abs(best.delta) ? x : best));
    const note =
      Math.abs(peak.delta) < 1e-7
        ? '各模式的贡献几乎不变。'
        : peak.ambiguous
          ? '最大变化来自混合或简并模式，单一编号的归属不唯一。'
          : '模式 ' +
            (peak.beforeMode + 1) +
            ' → ' +
            (peak.afterMode + 1) +
            ' 的变化最大，贡献 ' +
            sign(peak.delta, 5) +
            ' J/(mol·K)。';
    put(
      'contributions',
      row(m.T + ' K · 总变化', sign(m.after - m.before, 5) + ' J/(mol·K)') +
        '<p>' +
        note +
        '在同温度下，较低的振动频率通常让该模式贡献更多热容。正负变化会抵消。</p>' +
        values
          .map((x) =>
            row(
              '模式 ' +
                (x.beforeMode + 1) +
                ' → ' +
                (x.afterMode + 1) +
                (x.ambiguous ? ' · 混合' : ''),
              sign(x.delta, 6),
            ),
          )
          .join('') +
        '<p>按振型重叠配对。表中一项代表一个模式的热容变化，单位 J/(mol·K)。光谱不随温度变化。</p>',
    );
    el('observed').hidden = !r.revealed;
    button('clearB').disabled = !c.external;
    put(
      'observedHint',
      r.B.label + ' · ' + kinds[cfg.kind] + ' · 填写 ' + c.after.length + ' 条波数，单位 cm⁻¹。',
    );
    const ext = c.external;
    put(
      'externalScore',
      ext
        ? '<div class="ix-change">' +
            row(
              '自填 B · 平均绝对误差',
              fmt(ext.maeBefore, 2) + ' → ' + fmt(ext.maeAfter, 2) + ' cm⁻¹',
            ) +
            grid(
              '原参数偏差',
              '校准偏差',
              ext.bands.map((v, i) => [
                fmt(v, 2),
                sign((c.before[i] / v - 1) * 100, 2) + '%',
                sign((c.after[i] / v - 1) * 100, 2) + '%',
              ]),
            ) +
            '<p>玩家提供，来源未验证。左列为自填波数。</p></div>'
        : '',
    );
    const link = (t) =>
      t.url
        ? '<a target="_blank" rel="noopener noreferrer" href="' +
          t.url +
          '">' +
          L.sub(t.formula) +
          ' ↗</a>'
        : '自填 · ' + L.sub(t.formula);
    const end = {
      limit: '达到轮数上限',
      noImprovement: '未找到更优步长',
      stationary: '参数变化足够小',
      residual: '残差足够小',
    }[c.reason];
    put(
      'fitTraining',
      grid('原参数', '校准后', [
        ['势阱深度 ×', fmt(c.original.depth, 6), fmt(c.params.depth, 6)],
        ['弯曲刚度 ×', fmt(c.original.bend, 6), fmt(c.params.bend, 6)],
      ]) +
        row('振型平方重叠', fmt(c.overlap * 100, 2) + '%') +
        (c.transfer
          ? '<p>各训练物质分别拟合。这里只显示训练集反演前后的平均对数均方根误差，目标物质单独核对。</p>' +
            row('独立拟合前 / 后', fmt(h[0].loss, 6) + ' / ' + fmt(h.at(-1).loss, 6))
          : '<p>训练物质等权，物质内部各模式等权。对数均方根误差仅衡量拟合程度。</p>' +
            trace(
              [{ label: '训练误差', values: h.map((x) => x.loss) }],
              '0 – ' + (h.length - 1) + ' 轮',
              '',
            ) +
            h.map((p, i) => row('第 ' + i + ' 轮', fmt(p.loss, 7))).join('') +
            '<p>' +
            end +
            '。两项分别控制势能整体倍率和相对弯曲刚度。简并项按重数计入。</p>') +
        (m.series.length
          ? grid(
              '原参数',
              '校准后',
              m.series.map((x) => [x.T + ' K', fmt(x.before, 3), fmt(x.after, 3)]),
            ) +
            '<p><a href="' +
            m.url +
            '" target="_blank" rel="noopener noreferrer">Cₚ 参考 ↗</a> · ' +
            m.series.map((x) => fmt(x.actual, 3)).join(' / ') +
            ' J/(mol·K)</p>'
          : '') +
        c.training
          .map((t) => '<p>' + link(t) + ' · ' + t.bands.join(' / ') + ' cm⁻¹</p>')
          .join('') +
        (cfg.kind === 'fundamental' ? '<p>基频包含非谐效应，校准后的参数只代表等效近似。</p>' : ''),
    );
  }
  function click(k, rerender, original) {
    if (k === 'showFit' || k === 'showMass') {
      draft.compareMass = k === 'showMass';
      rerender();
      return true;
    }
    if (k === 'heatCSV') {
      download('world-lab.heat.csv', I.heatCSV(I.report(api.tape())), 'text/csv;charset=utf-8');
      return true;
    }
    if (k === 'fitCSV') {
      download(
        'world-lab.spectrum.csv',
        I.calibrationCSV(I.report(api.tape())),
        'text/csv;charset=utf-8',
      );
      return true;
    }
    if (k === 'scoreB' || k === 'clearB') {
      const setup = I.readPage(page);
      if (!setup.study.revealed) throw Error('请先揭示参考值');
      const input = el('observedB');
      I.setObservation(setup, k === 'clearB' ? null : C.parse(input.value));
      input.value = setup.study.observedB?.join(', ') || '';
      api.persist();
      rerender();
      return true;
    }
    if (k === 'fitOther') {
      if (pending) {
        cancel();
        return true;
      }
      const { study } = I.readPage(page);
      const source = ['transfer', 'others'].includes(saved.source) ? 'light' : 'others';
      original(study.sample, study.options, source === 'light' ? '轻样本复验' : '整组留出复验', {
        source,
        kind: saved.kind,
        vary: saved.vary,
      });
      return true;
    }
    if (k === 'fitOriginal') {
      const setup = I.readPage(page);
      original(setup.study.sample, setup.calibration.base.study.options, '原参数复验');
      return true;
    }
    if (k === 'fitRun' && pending) {
      cancel();
      return true;
    }
    return false;
  }
  return { markup, panel, report, chart, mount, form, remember, start, timeline, details, click };
}
