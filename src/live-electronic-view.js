'use strict';
// A view onto the actual A/B experiment. Electronic energies refer to the
// prepared specimen. Angle markers and readouts sample the current positions.
function createElectronicView(api, ui, setup) {
  const { el, put, choice, fmt, sign, row, button } = ui;
  const { download, tape, now, pause, changed, play } = api;
  const I = LiveIsotope,
    E = LiveElectronic;
  const { study, arms } = setup;
  const { rank, scan } = setup.electronic;
  const fingerprint = arms[1].model.kinds.slice().sort().join('');
  const group =
    rank.selected === 1
      ? fingerprint === 'chh'
        ? 'ch2'
        : fingerprint === 'nn'
          ? 'n2'
          : null
      : null;
  const referenceOptions = (group ? LiveReference.options[group] : [])
    .map((k) => choice(k, LiveReference.titles[k]))
    .join('');
  const regions = { B: '仅 B', A: '仅 A', both: 'A、B 同向', opposed: 'A、B 反向' };
  const names = ['自动选择', '单重态', '双重态', '三重态', '四重态'];
  const label = (m) => (m ? names[m] + ' · ' + m : '未判定');
  const value = (v, n = 4) => (v == null ? '—' : v.toFixed(n));
  const vector = (v, n = 4) => (v ? v.map((x) => value(x, n)).join(' / ') : '—');
  const fieldVector = (v) =>
    v.map((x) => (x !== 0 && Math.abs(x) < 0.0001 ? x.toExponential(2) : value(x, 4))).join(' / ');
  const link = (url, text) =>
    url ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${text} ↗</a>` : text;
  const lo = scan?.points[0].angle,
    hi = scan?.points.at(-1).angle;
  const project = (x) => 28 + ((x - lo) / (hi - lo)) * 250;
  const html = () => `<section class="eq" data-x="txState" hidden>
    <div data-x="eqHeadline"></div>
    <div class="xl-controls"><select aria-label="复验多重度" data-x="eqSpin">
      ${[0, ...LiveQuantum.spins(arms[1].model.kinds)].map((m) => choice(m, m ? label(m) : names[m])).join('')}
    </select><button data-run="eq-run">新页复验</button></div>
    <p role="status" data-x="eqPending"></p>
    <section class="eq-motion">
      <div class="ep-heading">电场与运动 <small data-x="eqDriveState">仅测量</small></div>
      <label class="eq-compare">电子响应
        <select aria-label="逐步电子响应" data-x="eqResponse">
          ${referenceOptions}<option value="live">实时 · v0.30</option><option value="fixed">固定参考 · v0.29</option>
        </select>
      </label>
      <div data-x="eqLive"></div>
      <label class="eq-compare">施力对象
        <select aria-label="电场施力对象" data-x="eqRegion">
          ${Object.entries(regions)
            .map(([k, v]) => choice(k, v))
            .join('')}
        </select>
      </label>
      <p data-x="eqRegionNote" hidden></p>
      <div class="lr-program">
        <select aria-label="下次施力波形" data-x="eqWave">
          <option value="constant">恒定电场</option><option value="cosine">余弦交变场</option><option value="pulse">单次脉冲</option>
        </select>
        <label data-x="eqDurationBox" hidden><span data-x="eqDurationTitle">周期</span>
          <input aria-label="下次施力时长（fs）" data-x="eqDuration" type="number" min="2" max="200" step="0.1" value="12"> fs</label>
      </div>
      <p data-x="eqWaveHint" hidden>下次加场从当前步触发，探针三轴值作为峰值。双组时共用周期或脉宽，按区域选择方向。</p>
      <div class="xl-controls"><button data-run="eq-drive">对 B 加场并运行</button><button data-run="eq-undrive" disabled>停止施力</button></div>
      <details class="eq-quick"><summary>新页复验 65 fs</summary>
        <p>按所选组从本页初态重新积分。沿用质量和电子模型，第 1 步施加恒定三轴场（${I.trialField.join(' / ')} V/Å），到第 651 步暂停。原页不变。</p>
        <button data-run="eq-repeat" class="q-restart">新页应用三轴场</button>
      </details>
      <div data-x="eqMotion"></div>
      <label data-x="eqCompareBox" class="eq-compare" hidden>无场对照
        <select aria-label="无场对照位移显示" data-x="eqCompare"><option value="0">隐藏</option><option value="1">真实比例</option><option value="10">位移 ×10</option><option value="100">位移 ×100</option><option value="1000">位移 ×1000</option><option value="10000">位移 ×10000</option></select>
      </label>
      <details data-x="eqDriveMore" hidden><summary>逐原子受力与无场对照</summary>
         <div data-x="eqMotionAtoms"></div>
          <p>青圈为无场坐标，放大线超过 2.2 Å 时截短。金箭头为本步场力，按峰值缩放。实时模式逐次求解价轨道并计算响应能梯度，固定模式沿用最近有效取样或平衡参数。</p>
      </details>
      <button data-run="eq-motion-csv" class="q-restart" hidden>导出受力轨迹 CSV</button>
    </section>
    <div data-x="eqValues"></div>
    <details class="xl-source"><summary>多物质留出复验</summary>
      <p>每项从初态重算，沿用当前的训练库、移除项与自填数据，排除目标及其同位素。「本轮四项」指定 CH₂ 为单重态，其余自动选态。与上方共用「揭示参考值」。</p>
      <div class="xl-controls"><select aria-label="复验项目" data-x="eqBatchGroup">${Object.entries(
        Audit.groups,
      )
        .map(([k, g]) => choice(k, g.title))
        .join('')}</select>
      <button data-run="eq-batch">开始复验</button></div>
      <p role="status" data-x="eqBatchProgress"></p>
      <div data-x="eqComparison"></div>
      <button data-run="eq-batch-csv" class="q-restart" disabled>导出复验 CSV</button>
      <p>复验会暂停当前实验。可随时取消并保留已算出的行，切页前请导出。</p>
    </details>
    ${
      scan
        ? `<div class="eq-plot"><div class="ep-heading">角度势能扫描 <small>${scan.joint ? (scan.joint.surfaces.length === 2 ? '双基组 SCS-MP2' : 'SCS-MP2') : 'MP2'} · ΔE / eV</small></div>
      <div data-x="eqPlot"></div>
      <div class="eq-live"><span data-x="eqA"></span><span data-x="eqB"></span></div>
      <label class="eq-range">干预 B<input data-x="eqDrag" aria-label="调整 B 组键角" type="range" min="${lo}" max="${hi}" step=".1">
      <b data-x="eqTarget"></b></label>
      <button class="q-restart" data-run="eq-bend">按此角度释放 B</button>
      <p data-x="eqWork">改变坐标将结束原对照的统计。后续由实时受力决定。</p></div>`
        : ''
    }
    <div class="ep-heading">三维偶极方向 <small>实验室坐标 · D</small></div>
    <div class="xl-controls"><select data-x="eqVector" aria-label="三维偶极箭头">
      <option value="permanent">永久偶极 μ</option><option value="induced">诱导偶极 Δμ</option><option value="off">关闭箭头</option>
      </select><button data-run="eq-frame">重算当前帧</button></div>
    <div data-x="eqOriented"></div>
    <div class="xl-controls"><button data-run="eq-auto" aria-pressed="false">边运行边采样</button>
      <button data-run="eq-trace" disabled>导出采样 CSV</button></div>
    <small data-x="eqProgress" role="status"></small>
    <div data-x="eqSnapshot"></div>
    <button data-run="eq-json" class="q-restart" hidden>导出本帧 JSON</button>
    <div data-x="eqHistory"></div>
    <p>永久偶极 1 D 对应 1 Å，诱导偶极另放大 400 倍。超过 2.7 Å 时用 ↑ 标出。实时模式每步更新，后台精算采样至少间隔 30 步，单独留作比较。</p>
    <div data-x="eqWarnings"></div>
    <details class="xl-source"><summary>自旋能量与原子布居</summary><div data-x="eqSpinData"></div></details>
    <details class="xl-source"><summary>永久偶极与极化张量</summary><div data-x="eqTensor"></div></details>
    <details class="xl-source"><summary>跨物质检验与逐种移除</summary><div data-x="eqLearn"></div><button data-run="eq-train">输入其他物质的偶极和极化率</button></details>
    <div class="xl-controls"><button data-run="eq-go">调整探针电场</button>
      <button data-run="eq-save">导出电子态 CSV</button></div>
    <p>固定核电子态取自 B 的弛豫结构。运行时按局部势积分，电子快照保留用于对照。</p>
  </section>`;
  function graph(q, refAngle) {
    const top = Math.max(0.001, ...scan.points.map((p) => p.above));
    const y = (v) => 88 - (72 * v) / top;
    const points = scan.points.map((p) => [project(p.angle), y(p.above)].join(',')).join(' ');
    const vertical = (axis, angle, extra = '') =>
      `<line class="${axis}" x1="${project(angle)}" x2="${project(angle)}" y1="10" y2="89" ${extra}/>`;
    const best = scan.optimum;
    const ref = refAngle ?? q.reference?.aux.find((a) => a.property === 'angle')?.value;
    const eq = q.reference?.equilibrium;
    const band = eq
      ? '<rect x="' +
        project(eq.angle - eq.angleUncertainty) +
        '" y="10" width="' +
        (project(eq.angle + eq.angleUncertainty) - project(eq.angle - eq.angleUncertainty)) +
        '" height="79" fill="#73caff" opacity=".32"/>' +
        vertical('eq-spectrum', eq.angle)
      : '';
    return `<svg viewBox="0 0 294 111" role="img" aria-label="固定键长 ${scan.joint ? 'SCS-MP2' : 'MP2'} 相对能量与实际键角">
      <path d="M28 16 H278 M28 52 H278 M28 88 H278" stroke="#314556" stroke-dasharray="3 3"/>
      <text x="1" y="19">${fmt(top, 2)}</text><text x="15" y="89">0</text>
      <polyline points="${points}" fill="none" stroke="#8cb8e9" stroke-width="1.5"/>
      ${scan.points.map((p) => `<circle cx="${project(p.angle)}" cy="${y(p.above)}" r="2.3" fill="#c2dcf8"><title>${value(p.angle, 2)}° · ${value(p.above)} eV</title></circle>`).join('')}
      ${ref == null ? '' : vertical('eq-ref', ref)}${band}
      ${vertical('eq-a', scan.initial, 'data-x="eqLineA"') + vertical('eq-b', best ?? scan.initial, 'data-x="eqLineB"')}
      ${vertical('eq-set', scan.initial, 'data-x="eqMark"')}
      <text x="28" y="105">${lo}°</text><text text-anchor="end" x="278" y="105">${hi}°</text>
      <text text-anchor="middle" x="153" y="105">${best == null ? '未收敛' : '极小值 ' + value(best, 2) + '°'}</text></svg>
      ${ref == null ? '' : `<small class="eq-legend">${eq ? '灰虚线 · NIST 条目' : '虚线参考角'} ${value(ref, 2)}°${eq ? '<br><span class="eq-spectral-label">蓝点线 · 光谱平衡角 ' + value(eq.angle, 2) + ' ± ' + value(eq.angleUncertainty, 2) + '°</span>' : ''}</small>`}`;
  }
  function mark(name, angle) {
    const line = el(name);
    if (!line) return;
    const x = angle != null && angle >= lo && angle <= hi ? project(angle) : -1;
    line.setAttribute('x1', x);
    line.setAttribute('x2', x);
  }
  function target() {
    const angle = el('eqDrag').valueAsNumber;
    ui.draft.angle = angle;
    put('eqTarget', value(angle, 1) + '°');
    mark('eqMark', angle);
  }
  function mount() {
    el('eqResponse').value = study.probe.curve ?? (study.probe.adaptive ? 'live' : 'fixed');
    el('eqResponse').onchange = () => {
      const value = el('eqResponse').value;
      const adaptive = value !== 'fixed';
      const before = study.probe;
      try {
        halt();
        stopBatch();
        const next = { ...before, adaptive };
        delete next.curve;
        if (LiveReference.valid(group, value)) {
          next.curve = value;
          if (group === 'ch2') {
            next.singlet = 'cluster';
            next.refine = true;
          }
        }
        I.setProbe(setup, next);
        ui.draft.txPrecision = adaptive ? 'adaptive' : before.refine ? 'refined' : 'base';
        delete ui.draft.singlePoint;
        if (api.opt.twinMotion) api.opt.twinMotion.point = null;
        if (now().chem?.drive) {
          if (
            !changed('切换电子响应', (w) =>
              E.drive(w, setup, I.probe(setup), null, LiveFieldMotion.targetOf(w.chem.drive)),
            )
          )
            throw Error('请先检查分子连接');
          return;
        }
        api.persist();
        refresh();
        live(now());
        api.redraw();
      } catch (error) {
        I.setProbe(setup, before);
        el('eqResponse').value = before.curve ?? (before.adaptive ? 'live' : 'fixed');
        api.flash(error.message);
      }
    };
    el('eqBatchGroup').onchange = () => {
      const sweep = groupKey() === 'sweep';
      resetAudit(
        sweep
          ? '共 ' +
              Audit.plan('sweep', Audit.settings(study)).length +
              ' 次推演，可能需要数分钟。可随时取消并导出当前结果。'
          : groupKey() === 'stability'
            ? '每种目标从原子初态求解一次。固定几何后，最多再移除三种极化率数据。默认共 512 次重训。'
            : groupKey() === 'distance'
              ? '三种核间距分别计算单重态响应。迁移基线排除 N₂，实时曲线另用同一研究的其他 24 个距离。' +
                (study.probe.refine
                  ? '精算会追加两种电子相关方法的差值，可能需要数分钟，可随时取消。'
                  : '启用精算后可追加耦合簇对照。')
              : '',
      );
    };
    el('eqDriveMore').ontoggle = () => {
      if (el('eqDriveMore').open) live(now());
    };
    el('eqRegion').value = ui.draft.region ?? LiveFieldMotion.targetOf(now().chem?.drive);
    const wave = now().chem?.drive?.wave;
    const select = el('eqWave'),
      duration = el('eqDuration');
    select.value = wave?.kind ?? 'constant';
    duration.value = wave ? String(+(wave.ticks * LiveDynamics.DT).toFixed(1)) : '12';
    const updateWave = () => {
      el('eqDurationBox').hidden = el('eqWaveHint').hidden = select.value === 'constant';
      put('eqDurationTitle', select.value === 'pulse' ? '脉宽' : '周期');
    };
    select.onchange = updateWave;
    updateWave();
    el('eqRegion').onchange = () => {
      ui.draft.region = el('eqRegion').value;
      live(now());
    };
    el('eqCompare').value = String(ui.draft.compareGain ?? 1);
    el('eqCompare').onchange = () => {
      const gain = Number(el('eqCompare').value);
      ui.draft.compareGain = gain;
      if (api.opt.twinMotion) api.opt.twinMotion.compareGain = gain;
      api.redraw();
    };
    el('eqVector').value = ui.draft.vector ?? 'permanent';
    el('eqVector').onchange = () => {
      const k = (ui.draft.vector = el('eqVector').value);
      if (api.opt.twinMotion) api.opt.twinMotion.vector = k;
      live(now());
      api.redraw();
    };
    updateSample();
    const other = rank.candidates.find((c) => c.multiplicity !== rank.selected);
    el('eqSpin').value = String(other?.multiplicity ?? 0);
    if (scan) {
      const v = scan.optimum ?? scan.initial;
      el('eqDrag').value = String(ui.draft.angle ?? (v > hi - 5 ? v - 5 : v + 5));
      el('eqDrag').oninput = target;
      target();
    }
  }
  function motion(w, pose) {
    const d = w.chem?.drive,
      field = study.probe.field;
    const go = button('eq-drive');
    const target = el('eqRegion').value || 'B';
    const connected = LiveFieldMotion.targetOf(d);
    const missingA = target !== 'B' && !E.current(w, setup, 0);
    const ready =
      (target === 'A' ? I.probe(setup).electronic.field.tensor : pose?.tensor) && !missingA;
    go.disabled = !ready || !field.some(Boolean) || !w.frame;
    go.textContent =
      d && connected === target
        ? '重新加场并运行'
        : '对 ' + (target === 'A' || target === 'B' ? target : regions[target]) + ' 加场并运行';
    const hint = el('eqRegionNote');
    hint.hidden = target === 'B' && (!d || connected === target);
    hint.textContent =
      (d && connected !== target
        ? '当前仍为「' + regions[connected] + '」，点击加场后切换。'
        : '') +
      (target === 'A'
        ? 'A 沿用 B 的平衡电子参数，质量、坐标和速度来自 A。'
        : target === 'B'
          ? ''
          : (study.probe.adaptive
              ? '两组共用响应模型，各自按当前坐标和外场求解。'
              : '两组共用 B 的初始参数，各自按姿态受力。') +
            (target === 'opposed'
              ? '两个区域分别对 B 施加 E、对 A 施加 −E。'
              : '两组处于同一均匀电场。'));
    button('eq-undrive').disabled = !d;
    const trace = d ? E.driveTrace(tape()) : null;
    const card = (arm, r) => {
      const e = r?.electronic;
      if (!e) return '';
      const s = e.surface;
      const source =
        s.type === 'n2' ? 'N₂ 留距拟合' : s.type === 'ch2' ? 'CH₂ 单重态曲面' : '局部尺度近似';
      return (
        row(
          arm + ' · ' + source,
          s.type === 'local'
            ? '模型值'
            : !s.within
              ? '区外过渡'
              : s.insideTrainingRange === false
                ? '端点外推'
                : '区间内',
        ) +
        row(
          '永久 μ₀ / 诱导 Δμ · D',
          value(Math.hypot(...r.permanent), 6) + ' / ' + value(Math.hypot(...r.induced), 6),
        ) +
        row('平均 ᾱ · Å³ / 能隙 · eV', value(e.tensorMean, 6) + ' / ' + value(e.gap, 5)) +
        row('有效电荷 · e', e.charges.map((v) => value(v, 5)).join(' / '))
      );
    };
    put(
      'eqLive',
      d
        ? (d.response
            ? card('A', trace?.last.partner) + card(LiveFieldMotion.armOf(d), trace?.last)
            : '') +
            (!!d.response !== !!study.probe.adaptive || d.curve !== study.probe.curve
              ? '<p class="q-warning">时间轴保留了另一种响应方式。重新加场可使用当前选择。</p>'
              : '')
        : card('B 探针', pose),
    );
    button('eq-motion-csv').hidden = !trace;
    el('eqDriveMore').hidden = !trace;
    el('eqCompareBox').hidden = !trace;
    const note = d
      ? regions[connected] +
        (d.wave
          ? d.wave.kind === 'cosine'
            ? ' · 交变场'
            : w.frame >= d.wave.origin + d.wave.ticks
              ? ' · 脉冲结束'
              : ' · 单脉冲'
          : d.field.some(Boolean)
            ? ' · 正在施力'
            : ' · 零场')
      : '仅测量';
    el('eqDriveState').textContent = note;
    el('eqDriveState').parentElement.parentElement.classList.toggle('applied', !!d);
    if (!trace) {
      put(
        'eqMotion',
        row('探针 · V/Å', vector(field, 4)) +
          '<p>' +
          (!w.frame
            ? '请先前进一帧。'
            : !ready
              ? missingA
                ? '需要连接完整的 A 组。'
                : '请检查分子连接和极化张量。'
              : !field.some(Boolean)
                ? '请先选择非零电场。'
                : d
                  ? '正在操作对象，松开后重新比较。'
                  : '加场将改变选中组的实际轨迹，结束原振动统计。可先在方向响应中设定电场。') +
          '</p>',
      );
      return;
    }
    const { first, rows, last: r } = trace;
    const top = Math.max(...rows.map((v) => Math.max(v.rms, v.partner?.rms ?? 0)));
    const stride = Math.max(1, Math.ceil(rows.length / 148));
    const points = rows.filter((_, i) => i % stride === 0 || i === rows.length - 1);
    const line = (height) =>
      points
        .map(
          (v) =>
            (3 + (272 * (v.frame - first)) / Math.max(1, r.frame - first)).toFixed(2) +
            ',' +
            height(v).toFixed(2),
        )
        .join(' ');
    const fmt = (x) => (Math.abs(x) < 1e-16 ? '0' : x.toExponential(3));
    const curve = (height, color, dashed = false) =>
      '<polyline points="' +
      line(height) +
      '" stroke="' +
      color +
      '" fill="none" stroke-width="1.9"' +
      (dashed ? ' stroke-dasharray="5 2"' : '') +
      '/>';
    const rmsY = (arm) => (v) =>
      50 - (43 * (arm === 'A' ? v.partner.rms : v.rms)) / Math.max(1e-16, top);
    // A and B can agree to many digits. Give their signed difference its own
    // symmetric vertical scale without amplifying a zero or rounding residual.
    let deltaGraph = '';
    if (r.partner) {
      const diff = (v) => v.rms - v.partner.rms;
      const bound = Math.max(...rows.map((v) => Math.abs(diff(v))));
      const scale = Math.max(1e-16, bound);
      deltaGraph =
        '<div class="eq-scale"><span>差值 B − A · 中线为零</span><span>' +
        (bound < 1e-16 ? '两组重合' : '±' + fmt(bound) + ' Å') +
        '</span></div>' +
        '<svg class="eq-drift eq-difference" viewBox="0 0 278 42" role="img" aria-label="两组 RMS 位移之差，正值表示 B 组偏离无场更多">' +
        '<path d="M3 21H275" stroke="#648997" stroke-dasharray="4 3"/>' +
        curve((v) => 21 - (17 * (bound < 1e-16 ? 0 : diff(v))) / scale, '#dcb1ff') +
        '</svg>';
    }
    put(
      'eqMotion',
      row((r.partner ? 'B ' : '') + '实际场 · V/Å', fieldVector(r.field)) +
        (r.partner ? row('A 实际场 · V/Å', fieldVector(r.partner.field)) : '') +
        (r.wave
          ? row('时长 / 当前倍率', value(r.wave.duration, 1) + ' fs / ' + value(r.wave.factor, 4)) +
            row('总调场功率 · eV/fs', fmt(r.wave.power + (r.partner?.wave?.power ?? 0)))
          : '') +
        row(
          '取向参数',
          (d.source == null ? '平衡构型' : '第 ' + d.source + ' 步') +
            ' · ' +
            {
              pair: '自旋纯 CI',
              cluster: '扩展 RCCSD(T)',
              mixed: 'UMP2',
              dual: '双基组 UMP2',
              diffuse: '弥散基',
              compact: '紧凑基',
            }[d.method],
        ) +
        (r.partner
          ? row('A · 青线　RMS', fmt(r.partner.rms) + ' Å') +
            row('B · 橙线　RMS', fmt(r.rms) + ' Å') +
            row('位移差 B − A', fmt(r.rms - r.partner.rms) + ' Å')
          : row('无场对照 · RMS 位移', fmt(r.rms) + ' Å')) +
        '<svg class="eq-drift" viewBox="0 0 278 56" role="img" aria-label="同初态有场与无场的原子位置均方根差"><path d="M3 6H275 M3 28H275 M3 50H275" stroke="#2c4953" stroke-dasharray="3 3"/>' +
        (r.partner
          ? curve(rmsY('A'), '#73ead4') + curve(rmsY('B'), '#ffb978', true)
          : curve(rmsY('B'), '#73ead4')) +
        '</svg>' +
        '<div class="eq-scale"><span>第 ' +
        first +
        ' 步起</span><span>峰值 ' +
        fmt(top) +
        ' Å</span><span>' +
        value((r.frame - first) * LiveDynamics.DT, 1) +
        ' fs</span></div>' +
        deltaGraph +
        row('原子外力峰值', fmt(Math.max(r.peak, r.partner?.peak ?? 0)) + ' eV/Å') +
        row('总外场势能', fmt(r.energy + (r.partner?.energy ?? 0)) + ' eV') +
        (r.partner
          ? row(
              'A / B 转矩 · eV',
              fmt(Math.hypot(...r.partner.torque)) + ' / ' + fmt(Math.hypot(...r.torque)),
            )
          : row('转矩模长', fmt(Math.hypot(...r.torque)) + ' eV')) +
        (connected !== 'A' && pose?.frame != null && pose.frame !== d.source
          ? '<p>新取样限于观测。点击「重新加场并运行」可采用第 ' + pose.frame + ' 步的响应。</p>'
          : '') +
        (d.field.some((v, i) => Math.abs(v - field[i]) > 1e-10)
          ? '<p class="q-warning">当前探针与时间轴上的实际场不同。重新加场可应用探针。</p>'
          : ''),
    );
    if (el('eqDriveMore').open) {
      const details = (r, arm) =>
        '<strong>' +
        arm +
        ' 组</strong>' +
        row('永久 / 诱导势能 · eV', fmt(r.permanentEnergy) + ' / ' + fmt(r.inducedEnergy)) +
        row('瞬时功率 · eV/fs', fmt(r.power)) +
        row('合力残差 · eV/Å', fmt(Math.hypot(...r.net))) +
        row('转矩残差 · eV', fmt(r.torqueGap)) +
        '<div class="eq-grid">' +
        cells('eV/Å', 'Fx', 'Fy', 'Fz') +
        r.members
          .map((a) => cells(a.k.toUpperCase() + a.id, ...a.force.map((x) => x.toExponential(2))))
          .join('') +
        '</div>';
      put(
        'eqMotionAtoms',
        (r.partner ? details(r.partner, 'A') : '') +
          details(r, LiveFieldMotion.armOf(d)) +
          '<p>同帧复制整个世界，副本撤场后独立积分。干预后重开对照，每段最多 2400 步。双组中任一组断键都会结束本次联合施力。</p>',
      );
    }
  }
  function live(w) {
    if (el('txState').hidden) return;
    const v = E.oriented(w, setup, I.probe(setup), ui.draft.singlePoint),
      type = ui.draft.vector ?? 'permanent';
    motion(w, v);
    if (button('eq-along')) {
      const data = E.fieldReading(v, study.probe.field);
      const input = el('eqFieldAngle');
      for (const k of [
        'eq-along',
        'eq-across',
        'eq-field-log',
        'eq-field-set',
        'eq-field-zero',
        'eq-field-reverse',
      ])
        button(k).disabled = !data;
      input.disabled = !data;
      for (const key of ['eqTheta', 'eqPhi', 'eqStrength']) el(key).disabled = !data;
      button('eq-field-reverse').disabled = !data?.strength;
      put(
        'eqAxisNote',
        data
          ? '方位零点取实验室 ' +
              data.zero +
              ' 轴在横截面上的投影。' +
              (v.line
                ? '调场正向从 ' +
                  v.line.from +
                  ' 指向 ' +
                  v.line.to +
                  '。使用完整张量，两个横向可以不同。'
                : '')
          : '',
      );
      if (data && !input._initialField) input.value = String(data.angle ?? 0);
      put('eqAngleLive', data?.angle != null ? value(data.angle, 1) + '°' : '—');
      put(
        'eqAxisNow',
        data
          ? row('方向依据', v.line ? v.line.from + ' → ' + v.line.to + ' 连线' : '直线分子轴') +
              row('场强 · V/Å', value(data.strength, 6)) +
              row('电场与轴夹角', data.angle == null ? '零场' : value(data.angle, 2) + '°') +
              row(
                '实际方位 / 轴向分量',
                (data.azimuth == null ? '—' : value(data.azimuth, 2) + '°') +
                  ' / ' +
                  ['负向', '零', '正向'][data.direction + 1],
              ) +
              row('诱导偶极 · D', value(data.magnitude, 7)) +
              row('沿场投影 · D', value(data.projection, 7)) +
              row(
                '偏转角 / 沿场 α',
                data.alpha == null
                  ? '—'
                  : value(data.deflection, 2) + '° / ' + value(data.alpha, v.line ? 8 : 5) + ' Å³',
              ) +
              row(
                '响应来源',
                v.electronic
                  ? '实时第 ' + w.frame + ' 步'
                  : v.frame == null
                    ? '平衡张量'
                    : '取样第 ' + v.frame + ' 步',
              )
          : v
            ? '当前构型缺少可用方向或稳定张量。'
            : '连接或组成改变，暂停测量。',
      );
    }
    const source = v?.electronic
      ? '实时第 ' + w.frame + ' 步'
      : v?.frame == null
        ? '平衡构型'
        : '取样第 ' + v.frame + ' 步';
    put(
      'eqOriented',
      v
        ? (type === 'off'
            ? ''
            : row('XYZ · ' + source, vector(v[type], 5)) +
              row(
                type === 'induced' ? '诱导偶极 · D' : '永久偶极 · D',
                v[type] ? value(Math.hypot(...v[type]), type === 'induced' ? 7 : 5) : '—',
              )) +
            row('与' + (v.electronic ? '平衡构型' : source) + ' RMSD', value(v.rmsd, 5) + ' Å')
        : '当前组成或连接已变，暂停显示。',
    );
    button('eq-frame').disabled = !v && !job;
    button('eq-auto').disabled = !v && !streaming;
    if (streaming) {
      if (!v) halt('连接已变，已停止采样');
      else if (w.frame < last) halt('时间轴已回溯，已停止采样');
      else if (!job && w.frame - last >= 30) takeSample(true);
    }
    if (!scan) return;
    const edit = tape().page.edits.find((e) => e.state.frame > 0 && e.state.frame <= w.frame);
    put(
      'eqWork',
      edit
        ? '第 ' + edit.state.frame + ' 步已干预。只统计干预前的轨迹，角度继续实时更新。'
        : '改变坐标将结束原对照的统计。后续由实时受力决定。',
    );
    for (const [i, k] of ['A', 'B'].entries()) {
      const v = E.liveAngle(w, arms[i].model, scan);
      put('eq' + k, k + ' · ' + (v === null ? '连接已变' : value(v, 2) + '°'));
      mark('eqLine' + k, v);
      if (i) button('eq-bend').disabled = v === null || !w.frame;
    }
  }
  const cells = (...list) => list.map((x) => '<span>' + x + '</span>').join('');
  function sensitivity(d) {
    if (d.predicted == null || !d.rows.length) return '';
    const change = (x) => Math.abs(x.without - d.predicted);
    const max = d.rows.reduce((a, b) => (change(a) >= change(b) ? a : b));
    return change(max) < 0.00005
      ? row('逐种移除', '变化小于 0.00005')
      : row(
          '移除 ' + LiveChemistryLab.sub(max.formula) + ' 后变化最大',
          sign(max.without - d.predicted, 5),
        );
  }
  const responseName = {
    raw: '原始响应',
    ridge: '残差回归',
    combined: '联合校正',
    consensus: '中位数复核',
    limited: '有限修正',
    sparse: '小样本限幅',
    soft: '小样本对数收缩',
    bounded: '限制幅度',
    compact: '小范围外推',
    extended: '大范围外推',
    curvature: '能量曲率',
  };
  function correction(v, after) {
    const g = v.guard;
    const note = {
      unavailable: '曲率未通过稳定性检查。',
      open: '开壳层沿用原有求解。',
      polar: '永久偶极主导，沿用回归验证结果。',
      range: '原始响应不在训练范围内，保留原方案。',
      evidence: '两种回归未同时通过复验，保留原方案。',
      validation: '修正增加了训练集内层误差，保留原方案。',
      unchanged: '复核未改变本次估值。',
      consensus: '用两个回归值和 MP2 的中位数，再减弱超出 HF 与 MP2 之间的部分。',
      limited: '内层缺少可比样本，向中位数移动一半，并限制区间外的偏移。',
      sparse:
        '两种回归都超出电子响应区间。以 MP2 为起点，压低缺少验证的超出部分。达到上限时，多次重训可能给出相同值。',
      soft: '两种回归值都越过了电子响应区间。超过旧阈值的部分按对数收缩，保留不同训练集的影响。',
      bounded: '中位数未通过复验，仅采用复验支持的幅度限制。',
      compact: '低于训练范围。逐种删样后两项回归的差异方向仍一致，向原回归过渡。',
      extended: '超出训练范围及已见能量偏移，按超出比例向联合模型过渡。',
      curvature: '训练集中没有极性分子，采用稳定的 MP2 曲率。',
      spin: '无同自旋非极性供体，且 HF 与 MP2 差距较大，回退到 HF。',
    }[g.reason ?? g.mode];
    const trace =
      g.mode === 'none'
        ? ''
        : row('复核前 → 复核后 · Å³', value(v.beforeGuard, 5) + ' → ' + value(after, 5));
    return (
      trace +
      row('训练范围 · Å³', g.low == null ? '—' : value(g.low, 4) + ' – ' + value(g.high, 4)) +
      row('适用权重 / 可比折数', value(g.weight, 3) + ' / ' + g.folds) +
      (g.center == null
        ? ''
        : row('中心 / 区间投影 · Å³', value(g.center, 5) + ' / ' + value(g.edge, 5))) +
      (g.retain == null ? '' : row('保留区间外偏移', value(100 * g.retain, 2) + '%')) +
      (g.ceiling == null
        ? ''
        : row(
            g.mode === 'soft' ? 'v0.28 / 本轮 · Å³' : 'v0.27 / 上限 · Å³',
            g.mode === 'soft'
              ? value(v.v028, 7) + ' / ' + value(after, 7)
              : value(v.v027, 5) + ' / ' + value(g.ceiling, 5) + (g.capped ? ' · 已限幅' : ''),
          )) +
      (g.mae == null ? '' : row('复核方案内层 MAE · Å³', value(g.mae, 5))) +
      '<p>' +
      note +
      '</p>'
    );
  }

  function reliability(v, predicted) {
    const s = v.sensitivity;
    if (!s) return '';
    const { low, high, worst, runs } = s;
    const pct =
      high > low ? Math.max(0, Math.min(100, (100 * (predicted - low)) / (high - low))) : 50;
    const names = worst.omit.map((x) => LiveChemistryLab.sub(x)).join('、');
    const effect = Math.abs(worst.predicted - predicted) > 1e-6;
    return `<div class="eq-verify">
      <div class="ep-heading">删样后的预测范围 <small>固定几何 · Å³</small></div>
      <div class="eq-span" aria-hidden="true"><i style="left:${pct}%"></i></div>
      <div class="eq-scale"><span>${value(low, 5)}</span><b>当前 ${value(predicted, 5)}</b><span>${value(high, 5)}</span></div>
      ${effect ? row('移除 ' + names + ' 后变动最大', sign(worst.predicted - predicted, 5)) : row('重训结果', '基本不变')}
      <details><summary>查看 ${runs} 次重训依据</summary>
        ${row('改变了算法的组合', s.changes + ' / ' + runs)}
        <p>每次只移除一种或两种物质的极化率数据，至少保留四种供体。范围包括当前预测，不能当作置信区间。</p>
        ${
          effect
            ? `<button class="q-restart" data-run="eq-omit">新页移除 ${names} 并重算</button>
        <p>新页会同时重训受力和电学模型，结果可能超出上面的范围。</p>`
            : ''
        }
      </details></div>`;
  }
  const readings = () => ui.draft.fieldPoints ?? [];
  function showFieldHistory() {
    const records = readings(),
      target = el('eqFieldHistory');
    if (!target) return;
    button('eq-field-csv').disabled = !records.length;
    const points = records.filter((r) => r.alpha != null);
    // Compare two interventions only if the geometry and tensor match.
    const tail = records.at(-1),
      earlier = records.at(-2);
    const paired =
      tail?.alpha != null &&
      earlier?.alpha != null &&
      tail.frame === earlier.frame &&
      tail.source === earlier.source &&
      tail.method === earlier.method &&
      tail.tensor.every((v, i) => v.every((x, j) => Math.abs(x - earlier.tensor[i][j]) < 1e-10));
    const ys = points.map((r) => r.alpha),
      max = Math.max(...ys),
      min = Math.min(...ys);
    const plot =
      points.length < 2
        ? ''
        : `<svg class="eq-series" viewBox="0 0 280 58" role="img" aria-label="沿场极化率与夹角的记录点，横轴 0 至 90 度">
       <path d="M6 6H274M6 23H274M6 40H274" stroke="#375364"/>
       <g fill="#a4bece" font-size="10"><text x="4" y="55">0°</text><text x="132" y="55">45°</text><text x="257" y="55">90°</text></g>
       ${points.map((r) => `<circle cx="${6 + (r.angle * 268) / 90}" cy="${max - min > 1e-9 ? 40 - ((r.alpha - min) * 34) / (max - min) : 23}" r="2.8" fill="${r === records.at(-1) ? '#ffd38a' : '#8dead8'}"><title>第 ${r.frame} 步 · ${value(r.angle, 2)}° · ${value(r.alpha, 8)} Å³</title></circle>`).join('')}
       </svg>`;
    put(
      'eqFieldHistory',
      records.length
        ? `<details ${target.querySelector('details')?.open ? 'open' : ''}><summary>调场记录 · ${records.length} / 64 次</summary>
       ${points.length > 1 ? row('沿场 α · Å³', value(min, 8) + ' – ' + value(max, 8)) : ''}
       ${paired ? row('同帧 α 变化 · Å³', sign(tail.alpha - earlier.alpha, 8)) : ''}
       ${plot}<div class="tx-list tx-four">${
         cells('步数', '角 / °', 'Δμ / D', 'α / Å³') +
         records
           .slice(-4)
           .map((r) => cells(r.frame, value(r.angle, 1), value(r.magnitude, 6), value(r.alpha, 4)))
           .join('')
       }</div>
       <p>横轴为夹角，纵轴按非零场记录缩放。高位数用于复算，不能当作实验精度。切页前可导出最近 64 次调场。</p></details>`
        : '',
    );
  }
  function noteField() {
    const rows = (ui.draft.fieldPoints ??= []);
    if (E.recordField(rows, now(), setup, I.probe(setup), ui.draft.singlePoint)) showFieldHistory();
  }
  function setFieldBoxes(theta, phi, strength) {
    const write = (key, number, digits) => {
      el(key).value = String(+number.toFixed(digits));
    };
    write('eqTheta', theta, 6);
    write('eqPhi', phi, 6);
    write('eqStrength', strength, 12);
  }
  function turn(degrees, commit, { azimuth = ui.draft.fieldAzimuth ?? 0, strength, preset } = {}) {
    const pose = E.oriented(now(), setup, I.probe(setup), ui.draft.singlePoint);
    if (!pose?.axis) return;
    const box = el('eqFieldAngle');
    const base = box._initialField ?? study.probe.field;
    if (!commit) box._initialField = base.slice();
    const field = preset ?? E.angleProbe(pose.axis, base, degrees, azimuth, strength);
    const nextProbe = I.setProbe(setup, { ...study.probe, field });
    field.forEach((x, i) => {
      el('ep' + i).value = String(x);
    });
    el('epError').hidden = true;
    el('eqVector').value = ui.draft.vector = 'induced';
    if (api.opt.twinMotion) api.opt.twinMotion.vector = 'induced';
    if (commit) {
      delete box._initialField;
      if (!preset) ui.draft.fieldAzimuth = azimuth;
      const reading = E.fieldReading(pose, field);
      setFieldBoxes(reading?.angle ?? degrees, azimuth, Math.hypot(...field));
      noteField();
      api.persist();
    }
    put(
      'eqFieldLimit',
      !preset && (strength ?? Math.hypot(...base)) > Math.hypot(...field) + 1e-12
        ? '已按单轴限值等比缩小场强。'
        : '',
    );
    fieldDetails(nextProbe.electronic);
    if (commit && now().chem?.drive)
      changed('调整已连接的外场', (w) => LiveFieldMotion.retune(w, field));
    live(now());
    api.redraw();
  }
  function attachAngle() {
    const box = el('eqFieldAngle');
    if (!box) return;
    const pose = E.oriented(now(), setup, I.probe(setup), ui.draft.singlePoint);
    const r = E.fieldReading(pose, study.probe.field);
    if (!el('eqTheta').value) {
      if (r?.azimuth != null && ui.draft.fieldAzimuth == null) ui.draft.fieldAzimuth = r.azimuth;
      setFieldBoxes(r?.angle ?? 0, ui.draft.fieldAzimuth ?? r?.azimuth ?? 0, r?.strength ?? 0.005);
    }
    box.oninput = () => turn(box.valueAsNumber, false);
    box.onchange = () => turn(box.valueAsNumber, true);
    showFieldHistory();
    live(now());
  }
  function directions(q) {
    const a = q.field.axial;
    if (!a)
      return q.field.tensor
        ? `<div class="eq-verify"><div class="ep-heading">方向响应 <small>完整三维张量</small></div>${fieldPanel()}</div>`
        : '';
    const ref = q.reference?.axial;
    const format = (s, i) => (i === 3 ? (s[0] + 2 * s[1]) / 3 : i === 2 ? s[0] - s[1] : s[i]);
    const max = Math.max(...a.predicted, ...(ref?.components ?? []));
    const bars = ['沿轴', '横向']
      .map(
        (name, i) => `<div class="eq-bar">
      <span>${name}</span><span class="eq-track"><i style="width:${(100 * a.predicted[i]) / max}%"></i>${ref ? `<b style="left:${(100 * ref.components[i]) / max}%"></b>` : ''}</span>
      <span>${value(a.predicted[i], 5)}</span></div>`,
      )
      .join('');
    return `<div class="eq-verify">
      <div class="ep-heading">方向响应 <small>平衡构型 · Å³</small></div>
      ${bars}
      ${row('沿轴 − 横向', value(format(a.predicted, 2), 5))}
      ${row('张量均值 / 气体估计', value(q.field.tensorMean, 5) + ' / ' + value(q.alpha.predicted, 5))}
      ${
        q.field.live?.surface.type === 'n2'
          ? row(
              '固定参数对照 · 沿轴 / 横向',
              q.field.fixed.axial.predicted.map((x) => value(x, 5)).join(' / '),
            ) +
            '<p>当前均值按核间距拟合，方向差由另组有限场样本估计。三处均值误差不能代表两个方向各自的精度。</p>'
          : q.field.trial
            ? row('扩展张量权重', value(100 * q.field.trial.weight, 1) + '%') +
              row(
                'v0.28 沿轴 / 横向',
                q.field.trial.previousAxes.map((x) => value(x, 5)).join(' / '),
              ) +
              '<p>' +
              (q.field.trial.weight
                ? '气相估计落在两套响应区间内，合并能量曲率和扩展基组各向异性。'
                : '两套基组未同时支持修正，保留原有方向张量。') +
              '</p>'
            : ''
      }
      <p>气体介电估计沿用跨物质回归值。外场力使用方向张量。</p>
      ${
        ref
          ? `<div class="eq-grid">${
              cells(link(ref.url, 'W4 理论'), '参考', '旧偏差', '新偏差') +
              ['沿轴', '横向', '差值', '均值']
                .map((k, i) => {
                  const t = format(ref.components, i),
                    d = format(a.predicted, i) - t,
                    old =
                      format(
                        q.field.fixed?.axial?.predicted ?? q.field.trial?.previousAxes ?? a.v027,
                        i,
                      ) - t;
                  const cls =
                    Math.abs(d) > Math.abs(old) + 1e-7
                      ? 'eq-minus'
                      : Math.abs(d) < Math.abs(old) - 1e-7
                        ? 'eq-plus'
                        : '';
                  return cells(
                    k,
                    value(t, 4),
                    sign(old, 4),
                    '<b class="' + cls + '">' + sign(d, 4) + '</b>',
                  );
                })
                .join('')
            }</div><p>橙色刻度为独立理论值。旧偏差按 ${q.field.fixed?.axial ? '固定参考' : q.field.trial ? 'v0.28' : 'v0.27'} 计算，两列均用预测减参考。W4 的三轴均值与实验值可能不同，分量偏差同时受均值和方向差影响。</p>`
          : ''
      }
      ${fieldPanel()}
    </div>`;
  }
  function fieldPanel() {
    return `      <div class="xl-controls"><button data-run="eq-along">沿轴加场</button><button data-run="eq-across">横向加场</button></div>
      <label class="eq-range">调场<input type="range" min="0" max="90" step="0.1" data-x="eqFieldAngle" aria-label="电场与轴夹角"><b data-x="eqAngleLive"></b></label>
      <div data-x="eqAxisNow"></div>
      <details data-x="eqExact"><summary>精确调场 · 角度、方位与场强</summary>
        <div class="eq-angles">
          <label>夹角 °<input type="number" aria-label="指定电场夹角" data-x="eqTheta" min="0" max="90" step="any"></label>
          <label>方位 °<input type="number" aria-label="指定电场方位" data-x="eqPhi" min="0" max="360" step="any"></label>
          <label>场强 V/Å<input type="number" aria-label="指定电场强度" data-x="eqStrength" min="0" max="0.03464101615137755" step="any"></label>
        </div>
        <div class="xl-controls">
          <button data-run="eq-field-set">按数值加场</button><button data-run="eq-field-reverse">反向电场</button><button data-run="eq-field-zero">电场归零</button>
        </div>
        <p data-x="eqAxisNote"></p>
        <p>夹角范围 0° 到 90°。方位绕正轴按右手方向旋转，用反向电场切换另一侧。每个轴最多 ±0.02 V/Å。</p>
      </details>
      <p class="q-warning" data-x="eqFieldLimit"></p>
      <div class="xl-controls"><button data-run="eq-field-log">记录当前场</button><button data-run="eq-field-csv" disabled>导出调场 CSV</button></div>
      <div data-x="eqFieldHistory"></div>
      <p>调场后自动记录。金色虚线标电场方向，紫色箭头标诱导偶极。在上方加场后，松开滑块也会改变实际受力。取样不自动替换受力参数。零场时拖动会使用 0.005 V/Å。</p>
    `;
  }
  function compareSinglets(q) {
    const w = q.dipole.weak,
      c = w?.cluster,
      p = q.dipole.pair;
    const probe = w?.expanded;
    const alt = q.reference?.aux.find((x) => x.property === 'mu' && x.label.includes('CBS'));
    const ref = q.reference?.theory?.dipole;
    const fci = q.reference?.aux.find((t) => t.property === 'mu' && t.label.includes('TZ2P'));
    const weak = w?.bases.length === 2 ? '双基组 UMP2' : '单基组 UMP2';
    const active = q.field.method === 'dual' ? 'mixed' : q.field.method;
    const precise = q.dipole.refined;
    const toggle = (select, txt) =>
      `<button data-run="eq-${select}" aria-pressed="${active === select}">${txt}</button>`;
    return `<div class="eq-verify">
      <div class="ep-heading">单重态偶极 <small>作用于已连接组 · D</small></div>
      ${w && p ? `<div class="xl-controls eq-model">${toggle('mixed', weak) + toggle('pair', '自旋纯电子对') + (precise ? toggle('cluster', '扩展 CCSD(T)') : '')}</div>` : ''}
      ${row('平衡构型永久偶极', value(q.field.magnitude, 5) + ' D')}
      ${q.field.live?.surface.type === 'ch2' ? '<p>单重态曲面按当前两条键长与键角更新。下方基组诊断保留平衡构型的双步长原解。文献的构型与计算方法各异，严格同构型核对可在价电子页选择「文献构型」。</p>' : ''}
      ${q.field.live?.surface.curve ? row('场力所用模型', LiveReference.titles[q.field.live.surface.curve]) : ''}
      ${row(LiveReference.mixed(q.field.live?.surface.curve) && q.field.live.surface.within ? 'UHF 起始 〈S²〉' : active === 'cluster' ? '受限参考 〈S²〉' : '当前偶极 〈S²〉', q.field.momentS2.toExponential(3))}
      ${
        precise
          ? row('双步长外推 · D', value(precise.magnitude, 6)) +
            row('全步与半步差 · D', precise.delta.toExponential(3)) +
            (precise.basisDifference == null
              ? ''
              : row('基组差 · D', value(precise.basisDifference, 6))) +
            (alt ? row('本次与 CBS 差 · D', sign(q.field.magnitude - alt.value, 5)) : '') +
            (fci ? row('本次与 FCI 差 · D', sign(q.field.magnitude - fci.value, 5)) : '') +
            (ref != null ? row('本次与 Hait 差 · D', sign(q.field.magnitude - ref, 5)) : '') +
            '<p>扩展法由限制性耦合簇总能对电场求导。步长差只反映差分稳定性。</p>'
          : ''
      }
      ${p?.expanded ? row('电子对 · 扩展基组', value(p.expanded.magnitude, 5) + ' D') + row('两基组矢量差', value(p.expanded.difference, 5) + ' D') + row('正负场最大 〈S²〉', Math.max(p.maxS2, p.expanded.maxS2).toExponential(2)) : ''}
      ${
        w
          ? row(weak, value(w.magnitude, 5)) +
            (ref != null
              ? row(
                  link(q.reference.theory.dipoleUrl, 'Hait 理论值 / UMP2 差'),
                  value(ref, 5) + ' / ' + sign(w.magnitude - ref, 5),
                )
              : '') +
            row('两基组矢量差', value(w.spread, 5)) +
            '<p class="eq-minus">UMP2 的低自旋解混有其他自旋成分，取均值仍有这一限制。</p>'
          : ''
      }
      ${p ? row('电子对 μ / 〈S²〉', value(p.magnitude, 5) + ' / ' + value(p.s2, 6)) : ''}
      ${p && fci ? row(link(fci.url, 'TZ2P FCI / 电子对差'), value(fci.value, 5) + ' / ' + sign(p.magnitude - fci.value, 5)) : ''}
      ${
        probe
          ? row('扩展 CCSD(T)', value(probe.magnitude, 5)) +
            (alt
              ? row(
                  link(alt.url, 'Traoré 理论值 / 差'),
                  value(alt.value, 5) + ' / ' + sign(probe.magnitude - alt.value, 5),
                )
              : '')
          : ''
      }
      <details><summary>基组、自旋和轨道占据</summary>
      ${
        w
          ? w.bases
              .map(
                (t) =>
                  row(
                    t.basis === 'plus' ? '6-31++G(d,p)' : '混合弥散基',
                    value(t.magnitude, 5) + ' D',
                  ) +
                  row('〈S²〉 / 步长差 D', value(t.s2, 5) + ' / ' + t.delta.toExponential(2)) +
                  row('降低 eV / 最大 Δ〈S²〉', value(t.lowering, 5) + ' / ' + value(t.drift, 6)),
              )
              .join('')
          : ''
      }
      ${
        p
          ? row('开放轨道 / 组态数', p.active + ' / ' + p.configurations) +
            row('参考组态权重', value(100 * p.referenceWeight, 3) + '%') +
            row(
              '最高两项自然占据',
              value(p.occupations[0], 5) + ' / ' + value(p.occupations[1], 5),
            ) +
            row(
              '组态残差 / 步长差 D',
              p.residual.toExponential(2) + ' / ' + p.delta.toExponential(2),
            ) +
            '<p>显式求解一对电子。其余电子对保持双占据，无法代表全部电子的相关效应。</p>'
          : ''
      }
      ${[c, probe]
        .map((t, i) =>
          t
            ? row(i ? 'aug-cc-pVDZ / 6d' : '6-31G(d,p)', value(t.magnitude, 5) + ' D') +
              row('冻结内层 / 迭代次数', t.frozen + ' / ' + t.iterations) +
              row('残差 / T₁ 指标', t.residual.toExponential(2) + ' / ' + value(t.t1, 5))
            : '',
        )
        .join('')}
      <p>切换会改变永久偶极、合偶极、外场力及后续快照。单重态局部曲面只在实时模式选用扩展 CCSD(T) 时启用，同时更新极化张量。UMP2 用于比较自旋混合的影响。</p>
      </details></div>`;
  }
  function review(q, actual, angle) {
    const v = q.alpha.response,
      w = q.dipole.weak,
      joint = q.scan?.joint;
    const show = (name, before, after, ref, n) => {
      if (before == null || after == null) return '';
      const transition = (x, y) => value(x, n) + ' → ' + value(y, n);
      return (
        row(name, transition(before, after)) +
        (ref == null
          ? ''
          : row('绝对偏差', transition(Math.abs(before - ref), Math.abs(after - ref))))
      );
    };
    if (joint) {
      const eq = q.reference?.equilibrium;
      const independent = q.reference?.aux.find((a) => a.property === 'angle');
      const armName = (i) =>
        arms[1].model.kinds[scan.center].toUpperCase() +
        '–' +
        arms[1].model.kinds[scan.arms[i]].toUpperCase();
      return (
        '<div class="eq-verify"><div class="ep-heading">键角复核 <small>固定键长 → 联合弛豫</small></div>' +
        row('初始角 · °', value(scan.initial, 3)) +
        show('MP2 → 联合 · °', joint.fixed, scan.optimum, angle?.reference, 3) +
        (eq
          ? row(
              link(eq.url, '光谱平衡角 / 偏差 · °'),
              value(eq.angle, 2) + ' / ' + sign(scan.optimum - eq.angle, 4),
            )
          : '') +
        (independent ? row('相对理论平衡角 · °', sign(scan.optimum - independent.value, 3)) : '') +
        joint.lengths
          .map((x, i) =>
            row(
              armName(i) + ' · Å',
              value(x, 5) + (eq ? ' / 差 ' + sign(x - eq[armName(i).replace('–', '')], 5) : ''),
            ),
          )
          .join('') +
        '<details><summary>键长、弯曲与收敛</summary>' +
        (joint.prior === 'multiple'
          ? '<p>单键沿电子势能面自由弛豫，多重键对额外键级保留长度约束。下列数值为电子曲率与附加约束，单位 eV/Å²。</p>'
          : '') +
        joint.local
          .map((k, i) =>
            row(
              armName(i) + ' · 键级 ' + (joint.orders?.[i] ?? '—'),
              value(k, 3) + ' / ' + value(joint.springs[i], 3),
            ),
          )
          .join('') +
        (joint.fixedSCS == null
          ? ''
          : row('固定键长 SCS · 6-31G(d,p) / °', value(joint.fixedSCS, 3))) +
        (joint.surfaces.length === 2
          ? '<p>每个构型分别计算两套 SCS-MP2 能量，取均值后再加约束。下表为最终构型各自的梯度，前两项单位 eV/Å，末项 eV/°。</p>' +
            joint.surfaces
              .map((t) =>
                row(t.basis === 'plus' ? '6-31++G(d,p)' : '6-31G(d,p)', vector(t.gradient, 5)),
              )
              .join('')
          : '') +
        joint.lengths
          .map((x, i) => row(armName(i) + ' · Å', value(scan.lengths[i], 5) + ' → ' + value(x, 5)))
          .join('') +
        (eq
          ? row(
              link(eq.methodUrl, '光谱平衡角 · °'),
              value(eq.angle, 2) + ' ± ' + value(eq.angleUncertainty, 2),
            ) +
            joint.lengths
              .map((x, i) => {
                const k = armName(i).replace('–', '');
                return row(
                  armName(i) + ' 光谱 / 偏差 · Å',
                  value(eq[k], 4) +
                    ' ± ' +
                    value(eq[k + 'Uncertainty'], 4) +
                    ' / ' +
                    sign(x - eq[k], 5),
                );
              })
              .join('') +
            '<p>光谱平衡结构来自 HCO 和 DCO 的振转数据。上方总表仍按原 NIST 条目对照，两种口径分别保留。</p>'
          : '') +
        row('耦合 · 两臂与角 / 臂间', vector(joint.coupling, 3)) +
        row('构型数 / 下降 eV', joint.evaluations + ' / ' + value(joint.trace.at(-1).drop, 6)) +
        '<p>联合调整两根键和夹角。下图沿新键长取切片，释放后拉伸和弯曲同时影响受力。实测表列角与理论平衡角分列。</p></details></div>'
      );
    }
    if (w || q.dipole.pair) return compareSinglets(q);
    if (!v || q.alpha.predicted == null) return '';
    return (
      '<div class="eq-verify"><div class="ep-heading">极化率复核 <small>' +
      responseName[v.selected] +
      '</small></div>' +
      show('v0.26.1 → 现值 · Å³', v.previous, q.alpha.predicted, actual?.alpha, 5) +
      (v.guard.mode === 'none' ? '' : row('本次调整 · Å³', sign(v.guard.adjustment, 5))) +
      row('内层 MAE · 原回归 / 联合', value(v.priorError, 5) + ' / ' + value(v.combinedError, 5)) +
      '<details><summary>校正由哪些量决定</summary>' +
      row(
        'HF / MP2 曲率 · Å³',
        value(q.polar.mean, 5) + ' / ' + value(q.polar.curvature?.mean, 5),
      ) +
      row('响应权重 / 偏移 Å³', value(v.fraction, 5) + ' / ' + value(v.offset, 5)) +
      row('原回归 / 联合 · Å³', value(v.prior, 5) + ' / ' + value(v.combined, 5)) +
      correction(v, q.alpha.predicted) +
      '<p>用其他分子轮流留出，比较原回归与联合校正。若两者均未降低内层平均绝对误差，则保留 HF 值。探针电场大小不影响选取。</p></details></div>'
    );
  }
  function evidence({ mu, alpha, dipole }) {
    return (
      [
        [mu, '永久偶极 · D'],
        [alpha, '极化率体积 · Å³'],
      ]
        .map(([d, title]) =>
          d === mu && dipole.weak
            ? '<p>低自旋分支单独给出偶极，不混用基态训练比例。</p>'
            : `<div class="ep-heading">${title} <small>${d.rows.length} 种</small></div>` +
              row('内层 MAE · 原值 → 校正', value(d.rawError) + ' → ' + value(d.trainedError)) +
              row(
                '校正候选 / 采用',
                value(d.candidate) +
                  ' / ' +
                  (d.predicted == null
                    ? '不可用'
                    : d.response?.selected === 'curvature'
                      ? 'MP2 曲率'
                      : d.use
                        ? '校正'
                        : '原值'),
              ) +
              sensitivity(d) +
              `<div class="tx-list tx-four">${
                cells('物质', '参考', '留出', '删后 B') +
                d.rows
                  .map((r) =>
                    cells(
                      LiveChemistryLab.sub(r.formula) + (r.custom ? '*' : ''),
                      value(r.target, 3),
                      value(r.inner, 3),
                      value(r.without, 3) + (r.usedWithout ? '†' : ''),
                    ),
                  )
                  .join('')
              }</div>`,
        )
        .join('') +
      '<p>按分子式整组移除，连同目标的同位素。留出列预测该行，删后 B 列表示移除该行后重新做内层复验的最终值。† 表示采用校正，* 表示玩家提供的训练值。</p>'
    );
  }
  function refresh() {
    const e = I.probe(setup),
      q = e.electronic;
    const { reference: r, field, alpha, dipole, polar, state: s } = q;
    const { reference: actual } = e;
    const revealed = study.revealed;
    const theory = r?.theory;
    const bench = (name, k, pred, unit) =>
      theory?.[k] == null || pred == null
        ? ''
        : row(
            link(theory[k + 'Url'], name + ' · ' + unit),
            value(theory[k]) + ' / ' + sign(pred - theory[k], 4),
          );
    const geometry = LiveCalibration.geometry(study.sample, arms[1].model, !!r?.matched);
    const angle = geometry.rows.find((v) => v.unit === '°');
    const line = (key, predicted, ref, url, n = 4) =>
      cells(
        link(url, key),
        value(predicted, n),
        revealed ? value(ref, n) : '待揭示',
        ref == null || predicted == null ? '—' : sign(predicted - ref, n),
      );
    const formula =
      arms[1].model.formula === 'CHO' ? 'HCO' : LiveChemistryLab.sub(arms[1].model.formula);
    const symmetry = s.symmetry;
    const spatial = (c) =>
      c.symmetry?.label ? ['', '¹', '²', '³', '⁴'][c.multiplicity] + c.symmetry.label : '未判定';
    put(
      'eqHeadline',
      `<div class="eq-heading"><div><strong>${formula} · ${names[s.multiplicity]}</strong>
      <small>${rank.requested ? '指定' : '自动'} · ${rank.electrons} 电子</small></div>
      <div><b>↑ ${s.alpha}　↓ ${s.beta}</b><small>${dipole.weak ? '受限态 ' : ''}〈S²〉 ${value(s.s2, 3)}</small></div></div>`,
    );
    put(
      'eqValues',
      `<div class="eq-grid">${cells('B 平衡态', '预测', '参考', '偏差')}${line('多重度', rank.selected, r?.ground, r?.url, 0)}
        ${cells(link(r?.symmetryUrl, '空间对称性'), symmetry?.label ?? '—', revealed ? (r?.symmetry ?? '—') : '待揭示', r?.agreement == null ? '—' : r.agreement ? '相符' : '不同')}
        ${scan ? line('键角 °', angle?.value, angle?.reference, geometry.url, 2) : ''}
        ${line('μ / D', field.magnitude, actual?.dipole, actual?.dipoleUrl)}
        ${line('气体 α / Å³', alpha.predicted, actual?.alpha, actual?.alphaUrl)}</div>` +
        (field.live
          ? '<p>表中为平衡构型与气体回归。当前时刻的场力使用上方实时张量。两种极化率的计算条件不同。</p>'
          : '') +
        review(q, actual, angle) +
        directions(q) +
        reliability(alpha.response, alpha.predicted) +
        (r?.aux ?? [])
          .map((a) =>
            row(
              link(a.url, a.label),
              value(a.value, a.property === 'angle' ? 2 : 4) +
                (a.property === 'angle' ? '°' : ' D'),
            ),
          )
          .join('') +
        (theory?.dipole != null || theory?.alpha != null
          ? '<div class="ep-heading">独立理论对照 <small>基准 / 偏差</small></div>' +
            bench('μ', 'dipole', field.magnitude, 'D') +
            bench('αᵥ', 'alpha', alpha.predicted, 'Å³') +
            '<p>CCSD(T) 平衡几何，各用各自的键长和键角。只用于核对。</p>'
          : '') +
        (revealed ? '<p>横线表示无匹配值。目录值和理论值不计入实验误差。</p>' : ''),
    );
    attachAngle();
    if (scan) {
      put('eqPlot', graph(q, angle?.reference));
      target();
      live(now());
    }
    el('eqWarnings').replaceChildren(
      ...q.notes.map((msg) => {
        const p = document.createElement('p');
        p.className = 'q-warning';
        p.textContent = msg;
        return p;
      }),
    );
    put(
      'eqSpinData',
      `<div class="eq-grid">${
        cells('初始构型', 'HF / Eₕ', 'MP2 / Eₕ', 'ΔS²') +
        rank.candidates
          .map((c) =>
            cells(
              c.symmetry?.label ? spatial(c) : names[c.multiplicity],
              value(c.energy, 4),
              value(c.total, 4),
              sign(c.s2 - c.ideal, 3),
            ),
          )
          .join('')
      }</div>` +
        row('HF → MP2 最低候选', label(rank.hfWinner) + ' → ' + label(rank.winner)) +
        row('候选能差 · eV', value(rank.gap, 5)) +
        (scan?.stiffness
          ? row(
              '角势系数 · eV',
              value(scan.stiffness) +
                ' × ' +
                value(arms[1].model.settings.depth * arms[1].model.settings.bend, 3),
            )
          : '') +
        (scan?.umbrella
          ? row(
              '离面势系数 · eV',
              value(scan.umbrella) +
                ' × ' +
                value(arms[1].model.settings.depth * arms[1].model.settings.bend, 3),
            )
          : '') +
        row('弛豫 B · 对称性', symmetry ? spatial(s) + ' · ' + symmetry.group : '未判定') +
        (symmetry
          ? row('对称操作最大残差', symmetry.residual.toExponential(2)) +
            '<p>占据轨道变换重叠　' +
            symmetry.probes.map((p) => p.operation + ' ' + sign(p.overlap, 3)).join('　') +
            '</p>'
          : '') +
        row('弛豫 B · MP2 能量', value(s.total, 7) + ' Eₕ') +
        row('自洽迭代 / 残差', s.iterations + ' / ' + s.error.toExponential(2)) +
        s.levels
          .map((l, i) =>
            row(
              (s.levels.length === 1 ? 'αβ' : i ? 'β' : 'α') + ' · 轨道边界 eV',
              value(l.homo, 3) + ' / ' + value(l.lumo, 3),
            ),
          )
          .join('') +
        `<div class="tx-list tx-four">${
          cells('原子', 'α', 'β', '自旋') +
          s.atoms
            .map((a, i) =>
              cells(
                a.k.toUpperCase() + arms[1].model.ids[i],
                value(a.alpha, 3),
                value(a.beta, 3),
                sign(a.spin, 3),
              ),
            )
            .join('')
        }</div>` +
        '<p>6-31G(d,p) · 单重态用 RHF，其他态用 UHF。ΔS² 相对理想自旋值。对称性来自 HF 行列式的空间变换，分子面取 yz，C₂ 轴取 z。比较同构型的两个候选，未求解自旋轨道分裂。表中 Σ 可能省略反射宇称。布居按 Mulliken 划分。</p>',
    );
    fieldDetails(q);
    put('eqLearn', evidence(q));
    renderAudit();
  }
  function fieldDetails({ dipole, field, polar }) {
    put(
      'eqTensor',
      '<p>以下矢量采用 B 的初始平衡取向。实时旋转后的读数见三维偶极方向。</p>' +
        row('HF · D', value(dipole.hfMagnitude, 6)) +
        row('MP2 · 6-31G(d,p) / D', value(dipole.magnitude, 6)) +
        row('MP2 · 弥散混合基 / D', value(dipole.diffuseMagnitude, 6)) +
        row('基组间矢量差 · D', value(dipole.disagreement, 6)) +
        row('偶极半步变化 · D', polar?.fieldError?.toExponential(2) ?? '—') +
        row('永久 μ · XYZ / D', vector(field.permanent)) +
        row('诱导 Δμ · XYZ / D', vector(field.induced, 6)) +
        row('总偶极 · XYZ / D', vector(field.total)) +
        (field.tensor
          ? `<div class="tx-list tx-four">${cells('αᵥ / Å³', 'X', 'Y', 'Z') + field.tensor.map((v, i) => cells('XYZ'[i], ...v.map((x) => value(x)))).join('')}</div>`
          : '') +
        row('HF 三轴均值 · Å³', value(polar?.mean, 6)) +
        row(
          'MP2 曲率核对 · Å³',
          polar?.curvature?.stable ? value(polar.curvature.mean, 6) : '未通过',
        ) +
        row('曲率半步最大差 · Å³', polar?.curvature?.convergence.toExponential(2) ?? '—') +
        row('减半步长最大差 · Å³', polar?.convergence.toExponential(2) ?? '—') +
        row('互易偏差 · Å³', polar?.asymmetry.toExponential(2) ?? '—') +
        '<p>弥散混合基用 3-21G 加弥散价层与外层极化函数。MP2 能量对场求一阶导，HF 偶极用 ±0.001、±0.0005 原子单位场差分。稳定的 MP2 能量曲率可参与闭壳层均值校正。对弱偶极闭壳层的线性或近线性平面构型，用 HF 与 MP2 的方向响应估计各向异性。气相估计落在两种计算之间时，方向张量均值向能量曲率有限移动，与气相标量分列。</p>',
    );
  }
  const Audit = LiveElectronicAudit;
  let batch = null,
    profile = null,
    trials = [];
  const groupKey = () => el('eqBatchGroup').value;
  const scores = new WeakMap();
  const rowsForAudit = () =>
    trials.flatMap((f) => {
      if (!scores.has(f)) scores.set(f, {});
      const pair = scores.get(f);
      return (pair[study.revealed ? 'shown' : 'blind'] ??=
        f.key === 'stability'
          ? Audit.stability(f, study.revealed)
          : [Audit.score(f, study.revealed)]);
    });
  // Show the same material across different training sets. Avoid pooling two
  // rows of a partly completed case or interpreting them as new substances.
  function resolutionNote(rows) {
    const checks = Audit.resolution(rows);
    if (!checks.length) return '';
    const lower = checks[0],
      nominal = checks[1];
    const flip = (lower.current - lower.baseline) * (nominal.current - nominal.baseline) < 0;
    const table = checks
      .map((c, i) =>
        cells(
          ['末位下界', '表中值', '末位上界', '273.16 K', '303 K'][i],
          value(c.target, 5),
          value(c.baseline, 6),
          value(c.current, 6),
        ),
      )
      .join('');
    return (
      '<details class="eq-precision"><summary>N₂ · 参考值变化会改变结论吗？</summary>' +
      '<p>预测保持不动。' +
      link('https://cccbdb.nist.gov/pollistx.asp', 'NIST') +
      ' 列出 1.710 Å³。上下各移动显示末位的一半，仅检查舍入敏感性，不能当作实验不确定度。</p>' +
      '<div class="eq-grid">' +
      cells('条件', '参照', '旧 MAE', '新 MAE') +
      table +
      '</div>' +
      (flip
        ? '<p class="eq-minus">若采用下界，两个版本的误差排名会互换。不能据此断言实测精度提高。</p>'
        : '') +
      '<p>最后两行用 ' +
      link('https://doi.org/10.1063/5.0353670', 'Lang 等的半经验静态值') +
      '，仅展示量级。它们包含温度平均，当前训练预测只取单个几何构型。全部数值单位为 Å³。</p></details>'
    );
  }
  function renderDistance(rows) {
    const visible = rows.every((r) => r.reference != null);
    const precise = rows.every((r) => r.step != null);
    const values = rows.flatMap((r) => [r.estimate, r.direct, ...(visible ? [r.reference] : [])]);
    const lo = Math.min(...values),
      hi = Math.max(...values);
    const point = (r, key) => [
      21 + (235 * (r.bohr - 1.75)) / 0.85,
      63 - (52 * (r[key] - lo)) / Math.max(1e-6, hi - lo),
    ];
    const series = (key, color) => {
      const pts = rows.map((r) => point(r, key));
      return (
        '<polyline points="' +
        pts.map((p) => p.join(',')).join(' ') +
        '" stroke="' +
        color +
        '" stroke-width="2" fill="none"/>' +
        pts
          .map(
            ([x, y]) =>
              '<circle cx="' +
              x +
              '" cy="' +
              y +
              '" r="3" stroke="' +
              color +
              '" stroke-width="1.7" fill="#10222c"/>',
          )
          .join('')
      );
    };
    const curve =
      rows.length < 2
        ? ''
        : '<svg class="eq-series" viewBox="0 0 278 88" role="img" aria-label="横轴为核间距，纵轴为极化率体积，青色为当前推演，橙色为文献值">' +
          '<path d="M8 11 H270 M8 37 H270 M8 63 H270" stroke="#395163" stroke-dasharray="3 4"/>' +
          (visible ? series('reference', '#ffb978') : '') +
          (precise ? series('direct', '#dcb1ff') : '') +
          series('estimate', '#76efd6') +
          rows
            .map(
              (r) =>
                '<text text-anchor="middle" fill="#bed3e2" font-size="11" x="' +
                point(r, 'estimate')[0] +
                '" y="82">' +
                value(r.bohr, 3) +
                '</text>',
            )
            .join('') +
          '</svg>';
    return (
      '<div class="eq-verify"><div class="ep-heading">N₂ · 固定核间距 <small>' +
      rows.length +
      ' / 3</small></div>' +
      (rows[0]?.calibration
        ? '<p>实时曲线 · 24 个其他间距训练，表中三点未参与选择和拟合。下方单列排除整种 N₂ 的迁移对照。</p>' +
          '<div class="eq-grid">' +
          cells('R', '实时 ᾱ', '与表 I 差', 'dᾱ/dR') +
          rows
            .map((r) =>
              cells(
                value(r.bohr, 3),
                value(r.calibrated, 6),
                visible ? r.calibratedError.toExponential(2) : '待揭示',
                value(r.derivative, 4),
              ),
            )
            .join('') +
          '</div>' +
          (visible
            ? row(
                '留距 · 落入文献区间',
                rows.filter((r) => r.calibratedWithin).length + ' / ' + rows.length,
              )
            : '') +
          '<p>ᾱ 单位 Å³，导数单位 Å²。固定核均值使用同一文献数据集，不能视为未见物质盲测。</p>'
        : '') +
      '<p>横轴为 R（bohr）。纵轴为极化张量迹的三分之一（Å³）。' +
      (precise
        ? '<span class="eq-plus">青色为复合推演</span>，<span style="color:#dcb1ff">紫色为常规张量</span>'
        : '青色为常规张量') +
      (visible ? '，<span class="eq-minus">橙色为文献</span>' : '') +
      '。连线仅辅助读图。</p>' +
      curve +
      '<div class="eq-grid">' +
      cells('R', '常规', precise ? '复合' : 'HF', visible ? '参考' : 'MP2') +
      rows
        .map((r) =>
          cells(
            value(r.bohr, 3),
            value(r.direct, 5),
            value(precise ? r.estimate : r.raw, 5),
            value(visible ? r.reference : r.firstMP2, 5),
          ),
        )
        .join('') +
      '</div>' +
      (precise
        ? '<p>复合值取扩展基组 MP2，加上小基组中 RCCSD(T) 与 MP2 的响应差。两者使用相同的冻结芯层。该单点复核不会改写场景中的力。</p>' +
          (visible
            ? '<div class="eq-grid">' +
              cells('R', '常规差', '复合差', 'T₁') +
              rows
                .map((r) =>
                  cells(value(r.bohr, 3), sign(r.directError, 5), sign(r.error, 5), value(r.t1, 4)),
                )
                .join('') +
              '</div>' +
              '<p>差值为推演减文献值。T₁ 为各场点中最大单激发诊断值，拉伸时需警惕单参考近似失效。</p>'
            : '')
        : '') +
      (visible
        ? row('迁移 · 落入文献区间', rows.filter((r) => r.within).length + ' / ' + rows.length) +
          '<p>' +
          link(rows[0].source, 'Lang 等 · 表 I') +
          '。区间为文献的扩展不确定度（k=2），不包含模型本身的不确定度。</p>' +
          rows
            .map((r) =>
              row(
                value(r.distance, 5) + ' Å',
                value(r.reference, 5) + ' ± ' + value(r.uncertainty, 5) + ' Å³',
              ),
            )
            .join('')
        : '<p>揭示后可查看同一间距的理论值与差值。</p>') +
      '<p>每一行都移动 B 组核坐标后固定求解。没有弛豫或温度平均。目标分子不进入训练。</p></div>'
    );
  }
  function renderSweep(rows) {
    const prior = study.probe.refine ? 'v028Error' : 'v027Error';
    const version = study.probe.refine ? 'v0.28' : 'v0.27';
    const soft = rows.filter((r) => r.guardMode === 'soft').length;
    const groups = new Map();
    for (const r of rows) {
      if (!groups.has(r.caseId)) groups.set(r.caseId, { removed: r.removed });
      groups.get(r.caseId)[r.formula] = r;
    }
    const shown = study.revealed;
    const changes = rows.filter((r) => r.guardMode !== 'none').length;
    const number = (x) => value(x, 5);
    const name = (extra) =>
      extra.length ? extra.map((f) => LiveChemistryLab.sub(f)).join(' + ') : '不再移除';
    const targets = ['N2', 'CO2'];
    const summary = targets
      .map((f) => {
        const subset = rows.filter((r) => r.formula === f);
        if (!subset.length) return '';
        const predicted = subset.map((r) => r.estimate);
        const title =
          LiveChemistryLab.sub(f) +
          ' · ' +
          subset.length +
          ' 次' +
          (subset.some((r) => r.capped) ? ' / 限幅 ' + subset.filter((r) => r.capped).length : '') +
          (subset.some((r) => r.guardMode === 'soft')
            ? ' / 收缩 ' + subset.filter((r) => r.guardMode === 'soft').length
            : '');
        if (!shown)
          return row(
            title,
            number(Math.min(...predicted)) + ' – ' + number(Math.max(...predicted)),
          );
        const s = Audit.compare(subset, prior, 1e-8);
        if (!s.count) return row(title, '缺少参考');
        const worst = subset
          .filter((r) => r.error != null)
          .reduce((a, b) => (Math.abs(a.error) >= Math.abs(b.error) ? a : b));
        return (
          row(link(worst.source, title), number(s.baseline) + ' → ' + number(s.current)) +
          row(
            '改善 / 持平 / 退步',
            s.better + ' / ' + (s.count - s.better - s.worse) + ' / ' + s.worse,
          ) +
          row('最大偏差 · ' + name(worst.removed), sign(worst.error, 5))
        );
      })
      .join('');
    const read = (r) => {
      if (!r) return '—';
      const delta =
        r.error == null || r[prior] == null ? 0 : Math.abs(r[prior]) - Math.abs(r.error);
      return (
        number(r.estimate) +
        (delta > 1e-8
          ? '<b class="eq-plus"> ↓</b>'
          : delta < -1e-8
            ? '<b class="eq-minus"> ↑</b>'
            : '')
      );
    };
    const total = Audit.plan('sweep', profile).length;
    const table = [...groups.values()]
      .map((entry) => cells(name(entry.removed), ...targets.map((f) => read(entry[f]))))
      .join('');
    const s = Audit.compare(rows);
    const revised = Audit.compare(rows, prior, 1e-8);
    const previous = rows.filter((r) => r.previousError != null);
    const last = previous.length
      ? previous.reduce((a, x) => a + Math.abs(x.previousError), 0) / previous.length
      : null;
    return `<div class="eq-verify"><div class="ep-heading">训练集敏感性 <small>${rows.length} / ${total} 次</small></div>
    <p>两种目标始终排除。再从当前库移除零至两种有极化率标签的供体。同一物质多次测量，单位 Å³。</p>
    ${row('调整 / 已算', changes + ' / ' + rows.length)}
    ${shown && last != null ? row('MAE · v0.26.1 → 当前', number(last) + ' → ' + number(s.current)) : ''}
    ${shown && s.count ? row('总体 MAE · 复核前 → 后', number(s.baseline) + ' → ' + number(s.current)) : '<p>当前为预测范围。揭示参考值后显示复核前后的平均绝对误差。</p>'}
    ${shown && revised.count ? row('MAE · ' + version + ' → 当前', number(revised.baseline) + ' → ' + number(revised.current)) + row('改善 / 持平 / 退步', revised.better + ' / ' + (revised.count - revised.better - revised.worse) + ' / ' + revised.worse) : ''}
    <p>${shown ? '以下分物质 MAE 和箭头对比 ' + version + '。' : '以下为当前预测范围。'}硬限幅 ${rows.filter((r) => r.capped).length} 组，对数收缩 ${soft} 组。</p>
    ${summary}${resolutionNote(rows)}</div>
    <div class="eq-sweep">${cells('额外移除', 'N₂', 'CO₂') + table}</div>
    <p>${shown ? '↓ 绝对误差减小，↑ 增大。' : ''}导出 CSV 可查看每次的供体、旧值和修正依据。</p>`;
  }

  const batchMessage = (message) => (el('eqBatchProgress').textContent = message);
  function renderStability(rows) {
    const prior = study.probe.refine ? 'v028Error' : 'v027Error';
    const version = study.probe.refine ? 'v0.28' : 'v0.27';
    const soft = rows.filter((r) => r.guardMode === 'soft').length;
    const sum = (entries) => Audit.compare(entries, prior, 1e-8);
    const visible = study.revealed,
      all = sum(rows);
    const materials = [...new Set(rows.map((r) => r.formula))];
    const table = materials
      .map((f) => {
        const r = rows.filter((t) => t.formula === f),
          stats = sum(r);
        const values = r.map((t) => t.estimate);
        return cells(
          LiveChemistryLab.sub(f),
          r.length +
            ' / ' +
            r.filter((item) => item.capped).length +
            ' / ' +
            r.filter((item) => item.guardMode === 'soft').length,
          visible ? (stats.count ? value(stats.baseline, 6) : '—') : value(Math.min(...values), 5),
          visible ? (stats.count ? value(stats.current, 6) : '—') : value(Math.max(...values), 5),
        );
      })
      .join('');
    const paired = rows.filter((r) => r.error != null && r[prior] != null);
    const worst = paired.reduce(
      (p, t) => (!p || Math.abs(t.error) > Math.abs(p.error) ? t : p),
      null,
    );
    const gain = paired
      .filter((r) => Math.abs(r.error) + 1e-8 < Math.abs(r[prior]))
      .sort(
        (a, b) => Math.abs(b[prior]) - Math.abs(b.error) - (Math.abs(a[prior]) - Math.abs(a.error)),
      );
    const loss = paired.filter((r) => Math.abs(r.error) > Math.abs(r[prior]) + 1e-8);
    const fmtCase = (r) =>
      row(
        LiveChemistryLab.sub(r.formula) +
          ' · 移除 ' +
          (r.removed.map((f) => LiveChemistryLab.sub(f)).join('、') || '无'),
        value(Math.abs(r[prior]), 7) + ' → ' + value(Math.abs(r.error), 7),
      );
    return `<div class="eq-verify"><div class="ep-heading">固定几何删样 <small>${materials.length} 种 · ${rows.length} 组</small></div>
      <p>从相同几何重新拟合极化率，只改电学训练数据。每种目标最多移除三种，至少保留四种。${visible ? '下表为平均绝对误差（MAE）。' : '下表为预测范围。'}单位 Å³。第二列为总数、硬限幅、对数收缩。硬限幅 ${rows.filter((r) => r.capped).length} 组，对数收缩 ${soft} 组。</p><p>两种响应都在供体范围内才放宽硬上限。重复重训反映对删样的敏感性，不能代表新物质数量。</p>
      <div class="eq-grid">${cells('物质', '总 / 限 / 缩', visible ? version : '最低', visible ? '当前' : '最高') + table}</div>
      ${resolutionNote(rows)}
      ${
        visible && all.count
          ? row(
              '整体 MAE · ' + version + ' → 当前',
              value(all.baseline, 7) + ' → ' + value(all.current, 7),
            ) +
            row(
              '改善 / 持平 / 退步',
              all.better + ' / ' + (all.count - all.better - all.worse) + ' / ' + all.worse,
            ) +
            (gain.length
              ? '<details><summary>改善最多的组合</summary>' +
                gain.slice(0, 3).map(fmtCase).join('') +
                '</details>'
              : '') +
            '<details><summary>最大误差与退步组合</summary>' +
            (worst ? fmtCase(worst) : '') +
            loss.slice(0, 8).map(fmtCase).join('') +
            '<p>数值为 ' +
            version +
            ' 与当前绝对误差。完整组合可导出 CSV。</p></details>'
          : '<p>揭示前仅显示当前算法的预测范围。</p>'
      }
      </div>`;
  }
  function renderAudit() {
    if (profile && JSON.stringify(Audit.settings(study)) !== JSON.stringify(profile)) {
      resetAudit('训练条件已改变，请重新复验。');
      return;
    }
    const rows = rowsForAudit();
    button('eq-batch-csv').disabled = !rows.length;
    if (!rows.length) {
      put('eqComparison', '');
      return;
    }
    const { unit, property, theory, raw, items, exclude, guardTest, sweep } =
      Audit.groups[groupKey()];
    if (groupKey() === 'distance') {
      put('eqComparison', renderDistance(rows));
      return;
    }
    if (groupKey() === 'stability') {
      put('eqComparison', renderStability(rows));
      return;
    }
    if (sweep) {
      const before = el('eqComparison').querySelector('.eq-sweep')?.scrollTop;
      put('eqComparison', renderSweep(rows));
      if (before) el('eqComparison').querySelector('.eq-sweep').scrollTop = before;
      return;
    }
    const mixed = property === 'mixed';
    const spin = property === 'spin';
    const decimals = spin ? 0 : property === 'angle' ? 2 : 4;
    const number = (v) => value(v, decimals);
    const stats = Audit.compare(rows);
    const kind = mixed
      ? '算法基线'
      : guardTest
        ? '复核前'
        : exclude
          ? '原回归'
          : spin
            ? 'HF'
            : raw
              ? '原值'
              : property === 'angle'
                ? '初始角'
                : '旧模型';
    const symbol = spin ? 'MP2' : property === 'angle' ? '弛豫角' : '推演';
    const count = stats.count;
    const head = mixed ? '本轮四项' : theory ? 'CCSD(T)' : spin ? '多重度' : 'NIST';
    const summary = !study.revealed
      ? '揭示参考值后，可查看偏差。'
      : !count
        ? '尚无可成对比较的样本。'
        : row('可比较 / 已算 / 总数', count + ' / ' + rows.length + ' / ' + items.length) +
          (mixed
            ? ''
            : spin
              ? row('命中 · HF → MP2', stats.priorHits + ' → ' + stats.hits)
              : row('MAE · ' + unit, number(stats.baseline) + ' → ' + number(stats.current)) +
                (stats.raw == null || raw ? '' : row('未校正 MAE · ' + unit, number(stats.raw)))) +
          row(
            mixed ? '比基线好 / 持平 / 差' : '改善 / 持平 / 退步',
            stats.better + ' / ' + (count - stats.better - stats.worse) + ' / ' + stats.worse,
          );
    const spectral = rows.find((r) => r.equilibriumAngle != null);
    const details = mixed
      ? rows
          .map((r) => {
            if (r.pairD != null)
              return (
                row(
                  'CH₂ 单基组 → 当前 · D',
                  value(r.singleBasisD, 5) + ' → ' + value(r.estimate, 5),
                ) +
                row('CH₂ 自旋纯电子对 · D', value(r.pairD, 5)) +
                row('扩展 CCSD(T) · D', value(r.expandedD, 5)) +
                (r.clusterDelta == null ? '' : row('双步长差 · D', r.clusterDelta.toExponential(3)))
              );
            if (r.CH != null)
              return row('HCO · C–H / C–O · Å', value(r.CH, 5) + ' / ' + value(r.CO, 5));
            if (r.anisotropy != null)
              return (
                row(
                  LiveChemistryLab.sub(r.formula) + ' · v0.26.1 → 当前',
                  value(r.previous, 5) + ' → ' + value(r.estimate, 5),
                ) +
                row(
                  LiveChemistryLab.sub(r.formula) + ' · α∥ − α⊥ / Å³',
                  value(r.anisotropy, 5) +
                    (r.anisotropyW4 != null ? ' / W4 ' + value(r.anisotropyW4, 5) : ''),
                )
              );
            return '';
          })
          .join('')
      : '';
    const table = rows
      .map((r) => {
        const delta =
          r.priorError == null || r.error == null ? 0 : Math.abs(r.priorError) - Math.abs(r.error);
        const trend =
          delta > 0 ? '<b class="eq-plus"> ↓</b>' : delta < 0 ? '<b class="eq-minus"> ↑</b>' : '';
        return cells(
          link(
            r.source,
            (r.formula === 'CHO' ? 'HCO' : LiveChemistryLab.sub(r.formula)) +
              (mixed ? ' ' + r.unit : ''),
          ) + trend,
          number(r.estimate) + (r.correction ? '*' : ''),
          number(r.baseline),
          study.revealed ? number(r.reference) : '—',
        );
      })
      .join('');
    put(
      'eqComparison',
      `<div class="ep-heading">${head} <small>${unit}</small></div>
    <div class="eq-grid">${cells('物质', symbol, kind, '参考') + table}</div>${summary}${spectral ? row(link(spectral.equilibriumSource, 'HCO 光谱平衡角 / 差 · °'), value(spectral.equilibriumAngle, 2) + ' / ' + (spectral.equilibriumError == null ? '—' : sign(spectral.equilibriumError, 4))) : ''}
    ${details}<p>${study.revealed ? '↓ 绝对误差减小，↑ 增大。' : ''}${rows.some((r) => r.correction) ? '* 采用内层留出校正。' : ''}${theory ? '理论值独立计分。' : ''}${raw ? '基线用未校正值。' : ''}</p>${exclude ? '<p>同时移除 ' + exclude.map((f) => LiveChemistryLab.sub(f)).join('、') + '，包括同位素和自填值。原回归也用相同子集重训。留出校正证据不足时回退为 HF。</p>' : ''}${mixed ? '<p>逐行与算法基线比较。此表没有比较版本。N₂、CO₂ 对照原极化率回归，HCO 对照固定键长的 MP2。CH₂ 在单重态构型下与受限 MP2 对比。当前用' + (rows.some((r) => r.methodAfter === 'RCCSD(T)_two_step') ? '扩展 CCSD(T) 双步长解' : '可用的单重态偶极解') + '，参考来自理论计算。HCO 按 NIST 原条目计分，光谱平衡角另列。</p>' : ''}${mixed && rows.some((r) => r.momentS2 != null) ? '<p>CH₂ ' + (rows.some((r) => r.methodAfter === 'RCCSD(T)_two_step') ? '受限参考行列式' : '当前偶极分支') + '的 〈S²〉为 ' + value(rows.find((r) => r.momentS2 != null).momentS2, 4) + '。</p>' : ''}`,
    );
  }
  function stopBatch(message = '已取消，保留已完成的行。') {
    if (!batch) return;
    const t = batch;
    batch = null;
    t.abort?.();
    if (!t.button.isConnected) return;
    t.button.textContent = '开始复验';
    el('eqBatchGroup').disabled = false;
    batchMessage(message);
  }
  function resetAudit(message = '') {
    stopBatch();
    trials = [];
    profile = null;
    batchMessage(message);
    renderAudit();
  }
  function startAudit() {
    if (batch) {
      stopBatch();
      return;
    }
    halt();
    pause();
    resetAudit();
    const key = groupKey();
    profile = Audit.settings(study);
    const jobs = Audit.plan(key, profile),
      items = jobs.map((j) => j.formula);
    if (!jobs.length) return resetAudit('可用供体不足，请恢复部分训练数据。');
    if (profile.vary === 'bend' && Audit.groups[key].exclude)
      return resetAudit('双原子没有弯曲自由度，请切换到联合校准后再复验。');
    const ticket = (batch = { button: button('eq-batch') });
    ticket.button.textContent = '取消复验';
    el('eqBatchGroup').disabled = true;
    let solver = null;
    const alive = () => batch === ticket && ticket.button.isConnected;
    const progress = (msg) => {
      if (!alive()) {
        ticket.abort?.();
        return;
      }
      batchMessage(
        trials.length +
          1 +
          ' / ' +
          items.length +
          ' · ' +
          (jobs[trials.length]?.extra?.length
            ? '移除 ' +
              jobs[trials.length].extra.map((f) => LiveChemistryLab.sub(f)).join('、') +
              ' · '
            : '') +
          (items[trials.length] === 'CHO' ? 'HCO' : LiveChemistryLab.sub(items[trials.length])) +
          (jobs[trials.length]?.bohr ? ' · ' + jobs[trials.length].bohr.toFixed(3) + ' bohr' : '') +
          ' · ' +
          msg,
      );
    };
    function fail(e) {
      if (alive()) stopBatch('复验停在 ' + items[trials.length] + '，' + e.message);
    }
    function next() {
      if (!alive()) return;
      try {
        if (!solver) {
          solver = Audit.trial(key, items[trials.length], profile, jobs[trials.length]);
          progress('生成样本与逐种留出训练…');
        }
        const until = performance.now() + 9;
        do {
          const part = solver.next();
          if (part.done) {
            trials.push(part.value);
            solver = null;
            renderAudit();
            if (trials.length === items.length) {
              stopBatch(
                '已完成 ' +
                  trials.length +
                  (Audit.groups[key].sweep
                    ? ' 次预测，覆盖 ' + trials.length / 2 + ' 种训练组合。'
                    : key === 'distance'
                      ? ' 组固定核间距响应。'
                      : key === 'stability'
                        ? ' 种目标，' + rowsForAudit().length + ' 组固定几何重训。'
                        : ' 种物质的独立复验。'),
              );
              return;
            }
            break;
          }
          if (part.value.stage === 'electronic') {
            ticket.abort = part.value.run(
              progress,
              () => {
                ticket.abort = null;
                requestAnimationFrame(next);
              },
              fail,
            );
            return;
          }
        } while (performance.now() < until);
        requestAnimationFrame(next);
      } catch (e) {
        fail(e);
      }
    }
    requestAnimationFrame(next);
  }
  let job = null,
    streaming = false,
    last = -Infinity;
  const trace = () => ui.draft.tracePoints ?? [];
  function tracePlot(rows, key, label) {
    const samples = rows.filter((r) => Number.isFinite(r[key]));
    if (samples.length < 2) return '';
    const values = samples.map((r) => r[key]);
    const lo = Math.min(...values),
      hi = Math.max(...values);
    const x0 = rows[0].frame,
      x1 = rows.at(-1).frame;
    const dots = samples
      .map((r) => {
        const x = 5 + (270 * (r.frame - x0)) / Math.max(1, x1 - x0);
        const y = hi > lo ? 36 - (30 * (r[key] - lo)) / (hi - lo) : 21;
        const color = key === 'alpha' ? '#c5b8ff' : r.method === 'pair' ? '#ffc087' : '#8dead8';
        return `<circle cx="${x}" cy="${y}" r="2.5" fill="${color}"><title>第 ${r.frame} 步 · ${value(r[key], 6)}</title></circle>`;
      })
      .join('');
    return `<div class="ep-heading">${label}<small>${value(lo, 5)} – ${value(hi, 5)}</small></div>
     <svg class="eq-series" viewBox="0 0 280 42" role="img" aria-label="${label}，第 ${x0} 到 ${x1} 步，最小 ${lo}，最大 ${hi}"><path d="M3 6H277 M3 21H277 M3 36H277" stroke="#2c4353"/>${dots}</svg>`;
  }
  function history(rows) {
    if (!rows.length) return '';
    return `<div class="eq-verify"><div class="ep-heading">取样记录 <small>保留 ${rows.length} / 64 帧</small></div>
      ${tracePlot(rows, 'magnitude', '永久偶极 · D')}
      ${tracePlot(rows, 'alpha', '极化率 · Å³')}
      ${rows.length > 1 ? row('横轴 · 模拟步', rows[0].frame + ' → ' + rows.at(-1).frame) : ''}
      ${rows.some((r) => r.method === 'pair') ? '<p>永久偶极的橙色点表示使用自旋纯电子对解。</p>' : ''}
      <div class="tx-list tx-four">${
        cells('步数', '角 / °', 'μ / D', 'αᵥ / Å³') +
        rows
          .slice(-4)
          .map((r) => cells(r.frame, value(r.angle, 2), value(r.magnitude, 5), value(r.alpha, 5)))
          .join('')
      }</div>
      <p>仅显示已完成的计算，包含采用的校正。最近四帧列在表中，切页前可导出全部采样。</p>
    </div>`;
  }
  function updateSample() {
    const sample = ui.draft.singlePoint;
    const rows = trace();
    button('eq-trace').disabled = !rows.length;
    put('eqHistory', history(rows));
    if (!sample) return;
    const origin = I.probe(setup, sample.probe, false).electronic;
    put(
      'eqSnapshot',
      row('B · 第 ' + sample.frame + ' 步', '弛豫值 → 本次取样') +
        row('采样时电场 · V/Å', vector(sample.probe.field, 6)) +
        '<p>本帧 JSON 与采样 CSV 保留求解时的电场。后续的调场值请从调场记录导出。</p>' +
        row(
          '原始永久偶极 · D',
          value(
            (sample.field.method === 'cluster'
              ? setup.electronic.dipole.refined?.magnitude
              : sample.field.method === 'pair'
                ? setup.electronic.dipole.pair?.magnitude
                : setup.electronic.dipole.weak?.magnitude) ??
              setup.electronic.dipole.diffuseMagnitude ??
              setup.electronic.dipole.magnitude,
          ) +
            ' → ' +
            value(
              (sample.field.method === 'cluster'
                ? sample.dipole.refined?.magnitude
                : sample.field.method === 'pair'
                  ? sample.dipole.pair?.magnitude
                  : sample.dipole.weak?.magnitude) ??
                sample.dipole.diffuseMagnitude ??
                sample.dipole.magnitude,
            ),
        ) +
        row(
          'HF 平均 αᵥ · Å³',
          value(setup.electronic.polar?.mean) + ' → ' + value(sample.polar?.mean),
        ) +
        row(
          '采用 μ · D',
          value(origin.field.magnitude, 5) + ' → ' + value(sample.field.magnitude, 5),
        ) +
        row(
          '气相 αᵥ · Å³',
          value(origin.alpha.predicted, 5) + ' → ' + value(sample.alpha.predicted, 5),
        ) +
        (sample.dipole.pair
          ? row(
              '本帧电子对 μ / 〈S²〉',
              value(sample.dipole.pair.magnitude, 5) + ' / ' + value(sample.dipole.pair.s2, 6),
            )
          : '') +
        (sample.dipole.weak ? row('对照 UMP2 〈S²〉', value(sample.dipole.weak.s2, 5)) : '') +
        (sample.dipole.weakIssue
          ? '<p class="eq-minus">本帧低自旋核对未完整收敛，详情见本帧 JSON。</p>'
          : '') +
        row('本帧轨道对称性', sample.state.symmetry?.label ?? '未判定') +
        row('固定核 MP2 · Eₕ', value(sample.state.total, 7)),
    );
    button('eq-json').hidden = false;
  }
  function controls() {
    const auto = button('eq-auto'),
      frame = button('eq-frame');
    auto.setAttribute('aria-pressed', String(streaming));
    auto.textContent = streaming ? '停止采样' : '边运行边采样';
    frame.textContent = job && !streaming ? '取消复算' : '重算当前帧';
  }
  function halt(message = '') {
    const active = streaming || job;
    streaming = false;
    job?.abort?.();
    job = null;
    if (!active) return;
    if (!button('eq-frame')?.isConnected) return;
    controls();
    el('eqProgress').textContent = message || '已停止采样';
  }
  function takeSample(auto = false) {
    if (!auto) {
      if (job && !streaming) {
        halt('已取消复算');
        return;
      }
      halt();
      pause();
    }
    const w = now();
    last = w.frame;
    const ctl = button('eq-frame');
    const work = (job = {});
    const task = I.snapshotTask(w, setup);
    const valid = () => ctl.isConnected && work === job;
    const progress = (message) => {
      if (!valid()) {
        work.abort?.();
        return;
      }
      el('eqProgress').textContent = message;
    };
    const fail = (err) => {
      if (valid()) halt(err.message);
    };
    const next = () => {
      if (!valid()) return;
      try {
        const part = task.next();
        if (part.done) {
          const sample = part.value;
          if (now().frame < sample.frame) {
            halt('已回溯到取样之前，停止采样');
            return;
          }
          ui.draft.singlePoint = sample;
          ui.draft.tracePoints = E.appendReading(trace(), sample);
          if (api.opt.twinMotion?.setup === setup) api.opt.twinMotion.point = sample;
          progress('第 ' + sample.frame + ' 步已复算');
          job = null;
          controls();
          updateSample();
          live(now());
          api.redraw();
          return;
        }
        work.abort = part.value.run(progress, () => requestAnimationFrame(next), fail, auto);
      } catch (err) {
        fail(err);
      }
    };
    controls();
    progress('正在读取 B 组第 ' + last + ' 步…');
    next();
  }
  function click(k, start) {
    if (k === 'eq-repeat') {
      stopBatch();
      pause();
      const target = el('eqRegion').value;
      try {
        api.fieldTrial(target, regions[target]);
      } catch (err) {
        api.flash(err.message);
      }
      return true;
    }
    if (k === 'eq-drive' || k === 'eq-undrive') {
      stopBatch();
      const on = k === 'eq-drive';
      const kind = el('eqWave').value,
        duration = el('eqDuration');
      if (on && kind !== 'constant' && (!duration.value || !duration.validity.valid)) {
        api.flash('周期或脉宽应在 2 至 200 fs，精确到 0.1 fs');
        return true;
      }
      pause();
      if (
        changed(on ? '施加电场 · ' + regions[el('eqRegion').value] : '停止施力', (w) => {
          if (on) {
            E.drive(w, setup, I.probe(setup), ui.draft.singlePoint, el('eqRegion').value);
            LiveFieldMotion.program(w, kind, duration.valueAsNumber);
          } else LiveFieldMotion.configure(w, null);
        }) &&
        on
      )
        play();
      return true;
    }
    if (k === 'eq-motion-csv') {
      download('world-lab.field-motion.csv', E.motionCSV(tape()), 'text/csv;charset=utf-8');
      return true;
    }
    if (k === 'eq-along' || k === 'eq-across') {
      turn(k === 'eq-along' ? 0 : 90, true);
      return true;
    }
    if (k === 'eq-field-set') {
      try {
        const num = (key) => el(key).valueAsNumber;
        turn(num('eqTheta'), true, { azimuth: num('eqPhi'), strength: num('eqStrength') });
      } catch (err) {
        put('eqFieldLimit', err.message + '，保留上次有效读数。');
      }
      return true;
    }
    if (k === 'eq-field-reverse' || k === 'eq-field-zero') {
      const preset = study.probe.field.map((x) => (k === 'eq-field-zero' ? 0 : -x));
      turn(0, true, { preset });
      return true;
    }
    if (k === 'eq-field-log') {
      noteField();
      return true;
    }
    if (k === 'eq-field-csv') {
      download('world-lab.field-samples.csv', E.fieldCSV(readings()), 'text/csv;charset=utf-8');
      return true;
    }
    if (['eq-mixed', 'eq-pair', 'eq-cluster'].includes(k)) {
      const singlet = k.slice(3);
      if (
        (study.probe.singlet ?? (setup.electronic.dipole.refined ? 'cluster' : 'pair')) === singlet
      )
        return true;
      halt('已切换永久偶极算法。请重新采样当前帧。');
      const next = { ...study.probe, singlet };
      if (singlet !== 'cluster') delete next.curve;
      I.setProbe(setup, next);
      el('eqResponse').value = next.curve ?? (next.adaptive ? 'live' : 'fixed');
      if (now().chem?.drive)
        changed('更新单重态电场力', (w) =>
          E.drive(w, setup, I.probe(setup), null, LiveFieldMotion.targetOf(w.chem.drive)),
        );
      delete ui.draft.singlePoint;
      put('eqSnapshot', '');
      button('eq-json').hidden = true;
      el('eqVector').value = ui.draft.vector = 'permanent';
      if (api.opt.twinMotion) {
        api.opt.twinMotion.vector = 'permanent';
        api.opt.twinMotion.point = null;
      }
      el('eqProgress').textContent = '已切换永久偶极算法。可重算当前帧。';
      api.persist();
      refresh();
      live(now());
      api.redraw();
      return true;
    }
    if (k === 'eq-omit') {
      const omitNow = I.probe(setup).electronic.alpha.response.sensitivity?.worst.omit;
      if (!omitNow?.length) return true;
      stopBatch();
      halt();
      const omit = [...new Set([...(study.calibration.omit ?? []), ...omitNow])];
      const data = (study.calibration.data ?? []).filter((d) => !omit.includes(d.formula));
      start(study.sample, study.options, '删样复算 · ' + omitNow.join(' + '), {
        ...study.calibration,
        omit,
        data,
      });
      return true;
    }

    if (k === 'eq-batch') {
      startAudit();
      return true;
    }
    if (k === 'eq-batch-csv') {
      download(
        'world-lab.audit-' + groupKey() + '.csv',
        Audit.csv(rowsForAudit()),
        'text/csv;charset=utf-8',
      );
      return true;
    }
    if (['eq-auto', 'eq-frame', 'eq-run', 'eq-bend'].includes(k)) stopBatch();
    if (k === 'eq-auto') {
      if (streaming) {
        halt();
        return true;
      }
      halt();
      streaming = true;
      takeSample(true);
      if (streaming) play();
      return true;
    }
    if (k === 'eq-trace') {
      download('world-lab.electronic-samples.csv', E.traceCSV(trace()), 'text/csv;charset=utf-8');
      return true;
    }
    if (k === 'eq-frame') {
      takeSample();
      return true;
    }
    if (k === 'eq-json') {
      download(
        'world-lab.electronic-frame-' + ui.draft.singlePoint.frame + '.json',
        ui.draft.singlePoint,
      );
      return true;
    }
    if (k === 'eq-run') {
      halt();
      const spin = Number(el('eqSpin').value);
      start(study.sample, study.options, '电子态 · ' + names[spin], { ...study.calibration, spin });
    } else if (k === 'eq-save') {
      download(
        'world-lab.electronic.csv',
        E.csv(I.report(tape(), undefined, true)),
        'text/csv;charset=utf-8',
      );
    } else if (k === 'eq-bend') {
      const degrees = el('eqDrag').valueAsNumber;
      pause();
      if (
        changed('改变 B 组键角至 ' + degrees + '°', (w) =>
          E.perturb(w, arms[1].model, scan, degrees),
        )
      ) {
        play();
      }
    } else return false;
    return true;
  }
  return {
    html,
    mount,
    click,
    live,
    refresh,
    halt: () => {
      halt();
      stopBatch();
    },
  };
}
