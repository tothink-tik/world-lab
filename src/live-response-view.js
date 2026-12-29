'use strict';
// Compact controls for the standard valence tab, sharing the notebook,
// picking, camera, forces, time cursor and import/export paths.
function createResponseView(api, ui, draft) {
  const { el, button, put, row, displayError } = ui;
  const { now, pg, tape, pause, play, adjustResponse, download, opt } = api;
  const M = LiveFieldMotion,
    L = LiveResponseLab,
    E = LiveElectronic;
  const norm = (v) => Math.hypot(...v);
  // A weak nonzero field near a pulse edge must not read as exactly off.
  const reading = (v, digits) =>
    v !== 0 && Math.abs(v) < 10 ** -digits ? v.toExponential(2) : v.toFixed(digits);
  const drive = () => !pg().isotopeStudy && now().chem?.drive;
  const isN = drive()?.kinds?.join('') === 'nn';
  const panel = createReferencePanel(ui, isN, drive, api);
  const axis = ['x', 'y', 'z'];
  const fieldLabel = ['X', 'Y', 'Z'];
  const scalar = (
    key,
    label,
    min,
    max,
    step,
    unit,
  ) => `<label class="lr-control"><span>${label}</span>
    <input data-x="lrS${key}" aria-label="拖动${label}" type="range" min="${min}" max="${max}" step="${step}">
    <input data-x="lrN${key}" aria-label="${label}（${unit}）" type="number" min="${min}" max="${max}" step="any"></label>`;
  function html() {
    const entry = `<div class="lr-switch"><button data-run="lr-ch2">＋ CH₂ 单重态</button><button data-run="lr-n2">＋ N₂ 极化</button></div>`;
    if (!drive())
      return `<div class="q-block"><div class="q-title">实时电子响应 <small>单重态</small></div>
      ${pg().isotopeStudy ? '<p>当前双组实验请在「同位素」页调场。</p>' : '<button data-run="lr-attach" class="q-restart">对选中的 CH₂ 或 N₂ 加场</button><p>沿用现场位置、速度和原有键势。初始场为 (0.012, −0.004, 0.016) V/Å。</p>'}
      ${entry}</div>`;
    return `<section class="q-block lr-panel">
    <div class="q-title">电子响应 <small data-x="lrStep"></small><button data-run="lr-save">导出 CSV</button></div>
    <div class="lr-head"><select data-x="lrMode" aria-label="受力响应方式">
      <option value="live">随构型更新</option><option value="hold">固定初始参数</option></select>
      <select data-x="lrArrow" aria-label="显示偶极方向"><option value="permanent">永久偶极</option><option value="induced">诱导偶极</option><option value="off">隐藏偶极</option></select></div>
    <div class="lr-title"><span data-x="lrChange"></span><button data-run="lr-density">查看密度差</button></div>
    <div data-x="lrStats"></div>
    ${panel.html()}
    <div class="lr-phase" data-x="lrPhase"></div>
    <div data-x="lrTrace"></div>
    <div class="lr-title"><b>${isN ? '核间距 · a₀' : 'C–H 长度 · Å  /  键角 · °'}</b><button data-run="lr-free">释放</button></div>
    ${
      isN
        ? scalar('bohr', 'R', 1.68, 2.67, 0.001, 'bohr')
        : `
      ${scalar('r1', 'C–H₁', 1, 1.21, 0.001, 'Å')}
      ${scalar('r2', 'C–H₂', 1, 1.21, 0.001, 'Å')}
      ${scalar('angle', '键角', 90, 114, 0.1, '°')}`
    }
    <div class="lr-switch lr-quick">${
      isN
        ? '<button data-run="lr-0">1.750</button><button data-run="lr-1">2.070</button><button data-run="lr-2">2.600</button>'
        : '<button data-run="lr-eq">场景平衡构型</button><button data-run="lr-ref">文献构型</button>'
    }</div>
    <div class="lr-title"><b data-x="lrFieldTitle">电场 · V/Å</b><div><button data-run="lr-reverse">反向</button><button data-run="lr-zero">清零</button><button data-run="lr-default">初始场</button></div></div>
    <div class="lr-program">
      <select data-x="lrProgram" aria-label="外场波形">
        <option value="constant">恒定电场</option><option value="cosine">余弦交变场</option><option value="pulse">单次脉冲</option>
      </select>
      <label data-x="lrDurationBox" hidden><span data-x="lrDurationTitle">周期</span>
        <input data-x="lrDuration" type="number" value="12" min="2" max="200" step="0.1" aria-label="周期或脉宽（fs）"> fs</label>
      <button data-run="lr-restart" hidden>重新触发</button>
    </div>
    ${axis.map((k, i) => scalar(k, 'E' + fieldLabel[i], -0.02, 0.02, 0.0001, 'V/Å')).join('')}
    <div data-x="lrSignal"></div>
    <div data-x="lrFoot"></div>
    <div class="lr-switch"><button data-run="lr-scan">${isN ? '扫描 86 个间距' : '扫描 61 个键角'}</button><button data-run="lr-scan-save" hidden>导出扫描 CSV</button></div>
    <div data-x="lrSweep"></div>
    <p class="lr-tip">修改几何会暂停并清零原子速度。调场保留位置和速度，金色箭头按本步峰值显示场力。</p>
    <details data-x="lrDetails"><summary>布居、电荷与受力</summary><div data-x="lrDensity"></div></details>
    <details><summary>算法与适用范围</summary><p>${
      isN
        ? 'TZ 和 QZ 在 8 个核间距上按相同基组分别拟合两个分量。文献模式采用 Lang 等人的固定核均值（CC BY 4.0，24 点，1.80–2.55 a₀）。方向差可选 QZ 或分步外推。外推只处理冻结芯层的价电子相关，仍有基组误差。<a href="https://doi.org/10.5281/zenodo.22662189" target="_blank" rel="noopener noreferrer">数据与许可 ↗</a>'
        : '两种起点在 39 个构型上分别求解。纯态保留各自的 CASSCF 响应。校准项通过 14 个构型向受限 CCSD(T) 迁移，叠加中心基组修正。极化张量来自 MP2。拟合区为平均键长 1.060–1.150 Å、两键差不超过 0.070 Å、键角 96–108°。超出后过渡到局部模型。<a href="https://www.lct.jussieu.fr/pagesperso/toulouse/publications/TraTouGin-JCP-22.pdf#page=4" target="_blank" rel="noopener noreferrer">文献对照 ↗</a>'
    }</p>
      <p>轨道按当前坐标和电场做紧束缚求解。‖ΔP‖ 是有场和零场价电子密度矩阵之差的 Frobenius 范数。外场力来自响应能的梯度。固定模式沿用加场时的电荷和张量，仍随分子转动。曲线展示最近 160 步，改变条件会另起对照。</p>
      <p>交变场从正峰开始，按余弦反向。单脉冲按正弦平方从零升到峰值，再回到零。周期或脉宽为 2–200 fs。切换波形或更改时长从当前步重算相位，调整峰值保留相位。暂停时场随模拟时间一起停止。</p>
      <p>调场功率是固定坐标下相互作用能对时间的显式导数，与原子受力做功分开记录。采用准静态响应，未模拟电子激发、吸收谱和响应延迟。</p>
      <p>金色箭头为外场力。永久和诱导偶极箭头每 D 分别显示 0.75 Å 和 72 Å，超出 1.28 Å 时截短并标 ↑。</p></details>
    <button class="q-restart" data-run="lr-detach">断开外场，保留分子</button>
    ${entry}
    </section>`;
  }
  const fields = isN ? ['bohr'] : ['r1', 'r2', 'angle'];
  let scan = null;
  function showScan() {
    pause();
    const rows = L.sweep(now());
    scan = { rows, frame: now().frame, drive: drive() };
    const activeBasis = drive().curve;
    const tensor = ['n2-tz', 'n2-qz', 'n2-core'].includes(activeBasis)
      ? activeBasis.slice(3)
      : null;
    const showError = (v) => (v === '' ? '—' : v.toExponential(2));
    const combined =
      activeBasis === 'n2-limit'
        ? '<table class="lr-holdout" aria-label="外推方向留出差值"><thead><tr><th>R / a₀</th><th>轴向差</th><th>横向差</th><th>各向异性差</th></tr></thead><tbody>' +
          rows
            .filter((t) => t.limit_split_check_A3 !== '')
            .map(
              (t) =>
                '<tr><td>' +
                t.R_bohr.toFixed(3) +
                '</td><td>' +
                showError(t.limit_error_parallel_A3) +
                '</td><td>' +
                showError(t.limit_error_transverse_A3) +
                '</td><td>' +
                showError(t.limit_split_error_A3) +
                '</td></tr>',
            )
            .join('') +
          '</tbody></table><p>单位 Å³。各向异性取轴向减横向。10 处可核对方向差，3 处同时有留出的文献均值，可以重建两个分量。其余位置用 — 表示。</p>'
        : '';
    const comparison = tensor
      ? '<table class="lr-holdout" aria-label="核间距方向留出差值"><thead><tr><th>R / a₀</th><th>Δ轴向</th><th>Δ横向</th></tr></thead><tbody>' +
        rows
          .filter((t) => t[tensor + '_check_parallel_A3'] !== '')
          .map(
            (t) =>
              '<tr><td>' +
              t.R_bohr.toFixed(3) +
              '</td><td>' +
              t[tensor + '_error_parallel_A3'].toExponential(2) +
              '</td><td>' +
              t[tensor + '_error_transverse_A3'].toExponential(2) +
              '</td></tr>',
          )
          .join('') +
        '</tbody></table><p>单位 Å³。两列均为预测减' +
        (tensor === 'core'
          ? '含芯层修正的双向外推复算。没有使用文献均值。'
          : '同基组 ' + tensor.toUpperCase() + ' 有限场复算。') +
        '</p>'
      : '';
    const review = isN
      ? '<table class="lr-holdout" aria-label="核间距留出对照"><thead><tr><th>R / a₀</th><th>预测</th><th>文献</th><th>差值</th></tr></thead><tbody>' +
        rows
          .filter((t) => t.reference_A3 !== '')
          .map(
            (t) =>
              '<tr><td>' +
              t.R_bohr.toFixed(3) +
              '</td><td>' +
              t.alpha_A3.toFixed(6) +
              '</td><td>' +
              t.reference_A3.toFixed(6) +
              '</td><td>' +
              t.error_A3.toExponential(2) +
              '</td></tr>',
          )
          .join('') +
        '</tbody></table><p>单位 Å³。差值为预测减文献。两端为外推，中间为插值。CSV 含参考不确定度和方向导数。</p>'
      : row(
          '开角力矩范围 · eV/rad',
          Math.min(...rows.map((t) => t.bend_torque_eV_rad)).toExponential(2) +
            ' 至 ' +
            Math.max(...rows.map((t) => t.bend_torque_eV_rad)).toExponential(2),
        ) + '<p>正值表示外场倾向于增大键角，负值倾向于减小键角。实际运动还受内力和初速度影响。</p>';
    put(
      'lrSweep',
      `<div class="lr-scan-plot"></div><p>第 ${scan.frame} 步固定瞬时场和方向，${isN ? '只改核间距' : '保持键长，只改键角'}。选点后可应用到当前页。</p>${combined}${comparison || review}`,
    );
    const activeScan = scan;
    panel.plot(
      el('lrSweep').querySelector('.lr-scan-plot'),
      rows,
      () => scan === activeScan && now().frame === scan.frame && drive() === scan.drive,
    );
    button('lr-scan-save').hidden = false;
  }
  const scalarKeys = fields.concat(axis);
  const box = (k, t) => el('lr' + t + k);
  function edit(k, v, coalesce) {
    if (axis.includes(k)) {
      const f = drive().field.slice();
      f[axis.indexOf(k)] = v;
      return adjustResponse('调节三轴电场', (w) => M.retune(w, f), coalesce);
    }
    pause();
    return adjustResponse('设置核坐标', (w) => L.setGeometry(w, { [k]: v }), coalesce);
  }
  function program() {
    const kind = el('lrProgram').value;
    const duration = el('lrDuration');
    if (kind !== 'constant' && (!duration.value || !duration.validity.valid)) {
      displayError(Error('周期或脉宽应在 2 至 200 fs，精确到 0.1 fs'));
      duration.value = String(drive()?.wave ? drive().wave.ticks * LiveDynamics.DT : 12);
      return;
    }
    el('error').hidden = true;
    const label = { constant: '恢复恒定外场', cosine: '施加交变电场', pulse: '触发单次脉冲' }[kind];
    adjustResponse(label, (w) => M.program(w, kind, duration.valueAsNumber));
  }
  function mount() {
    opt.liveVector = draft.liveVector ?? (isN ? 'induced' : 'permanent');
    if (!el('lrMode')) return;
    panel.bind();
    el('lrArrow').value = opt.liveVector;
    el('lrArrow').onchange = (e) => {
      opt.liveVector = draft.liveVector = e.target.value;
      api.redraw();
    };
    el('lrMode').onchange = (e) => {
      const live = e.target.value === 'live';
      adjustResponse(live ? '逐步求解电子响应' : '固定初始电子参数', (w) => L.profile(w, live));
    };
    el('lrDetails').ontoggle = () => sync(now());
    el('lrProgram').onchange = el('lrDuration').onchange = program;
    for (const k of scalarKeys) {
      const slider = box(k, 'S'),
        input = box(k, 'N');
      let sliding = false;
      slider.oninput = () => {
        if (edit(k, slider.valueAsNumber, sliding)) sliding = true;
      };
      slider.onchange = slider.onblur = () => {
        sliding = false;
      };
      input.onchange = () => {
        if (!input.value || !input.validity.valid || !Number.isFinite(input.valueAsNumber)) {
          displayError(Error('请填写 ' + input.min + ' 到 ' + input.max + ' 之间的数值'));
          return;
        }
        el('error').hidden = true;
        edit(k, input.valueAsNumber, false);
      };
      input.onblur = () => sync(now());
    }
  }
  function plot(trace) {
    const rows = trace.rows.slice(-160);
    const y = rows.map((r) => (isN ? r.electronic?.tensorMean : norm(r.permanent)));
    if (!y.every(Number.isFinite) || y.length < 2)
      return '<div class="lr-empty">释放后记录本次轨迹</div>';
    const lo = Math.min(...y),
      hi = Math.max(...y);
    const xy = y.map((a, i) => [
      (4 + (258 * i) / (y.length - 1)).toFixed(2),
      (40 - (33 * (a - lo)) / Math.max(hi - lo, 1e-12)).toFixed(2),
    ]);
    const last = xy.at(-1);
    return `<div class="lr-plot"><svg viewBox="0 0 270 48" role="img" aria-label="${isN ? '平均极化率' : '永久偶极'}随时间变化">
      <path d="M4 7H266M4 23H266M4 40H266" stroke="#2b4355" stroke-dasharray="3 3"/>
      <polyline points="${xy.join(' ')}" fill="none" stroke="#6fe3c7" stroke-width="1.65"/>
      <circle cx="${last[0]}" cy="${last[1]}" r="3" fill="#ffcc85"/></svg>
      <div><span>${isN ? 'ᾱ' : 'μ₀'} · ${((rows.length - 1) * LiveDynamics.DT).toFixed(1)} fs</span><span>${lo.toFixed(4)} – ${hi.toFixed(4)}</span></div></div>`;
  }
  function waveDisplay(w, d, r, trace) {
    const wave = r.wave;
    const period = el('lrDuration');
    el('lrProgram').value = wave?.kind ?? 'constant';
    el('lrDurationBox').hidden = button('lr-restart').hidden = !wave;
    put('lrFieldTitle', wave ? '峰值 · V/Å' : '电场 · V/Å');
    if (!wave) {
      put('lrSignal', '');
      return;
    }
    const pulse = wave.kind === 'pulse';
    put('lrDurationTitle', pulse ? '脉宽' : '周期');
    if (document.activeElement !== period) period.value = String(+wave.duration.toFixed(1));
    const elapsed = (w.frame - wave.origin) * LiveDynamics.DT;
    const ended = pulse && w.frame - wave.origin >= d.wave.ticks;
    const phase = ended ? '脉冲已结束' : '已过 ' + elapsed.toFixed(1) + ' fs';
    const rows = trace?.rows.slice(-160) ?? [];
    const amplitude = norm(wave.peak);
    let chart = '';
    if (rows.length > 1 && amplitude > 0) {
      const induced = rows.map((t) =>
        t.induced.reduce((s, v, i) => s + (v * wave.peak[i]) / amplitude, 0),
      );
      const scale = Math.max(1e-12, ...induced.map(Math.abs));
      const line = (values, color) =>
        '<polyline fill="none" stroke="' +
        color +
        '" stroke-width="1.45" points="' +
        values
          .map(
            (v, i) =>
              (4 + (262 * i) / (values.length - 1)).toFixed(2) + ',' + (24 - 19 * v).toFixed(2),
          )
          .join(' ') +
        '"/>';
      chart =
        '<div class="lr-plot lr-evolution"><svg viewBox="0 0 270 48" role="img" aria-label="实际外场和诱导偶极沿峰值方向的投影">' +
        '<path d="M4 24H266" stroke="#466070" stroke-dasharray="3 3"/>' +
        line(
          rows.map((t) => t.wave.factor),
          '#ffcc85',
        ) +
        line(
          induced.map((v) => v / scale),
          '#c5a4ff',
        ) +
        '</svg><div><span>外场 / 峰值</span><span>Δμ 投影 / ' +
        scale.toExponential(2) +
        ' D</span></div></div>';
    }
    put(
      'lrSignal',
      chart +
        row(phase, '× ' + reading(wave.factor, 4)) +
        row('瞬时 E · V/Å', wave.field.map((v) => reading(v, 4)).join(' / ')) +
        row('调场功率 · eV/fs', wave.power.toExponential(3)),
    );
  }
  const compare = (g, m, alpha) => {
    if (isN) {
      const reference = L.nitrogenReference(g.bohr);
      if (!reference) return '';
      const { mean: ref, k2: eps } = reference;
      return (
        row('留出均值 · Å³', ref.toFixed(6) + ' ± ' + eps.toFixed(5)) +
        row('预测 − 文献 · Å³', (alpha - ref).toExponential(3))
      );
    }
    if (Object.keys(L.paper).every((k) => Math.abs(g[k] - L.paper[k]) < 0.000001)) {
      const mixed = LiveReference.mixed(drive()?.curve);
      const ref = mixed ? L.dipoleReference.unrestricted : L.dipoleReference.restricted;
      return (
        row(mixed ? '非受限 CCSD(T)/CBS · D' : '受限 CCSD(T)/CBS · D', ref.toFixed(mixed ? 4 : 5)) +
        row('预测 − 文献 · D', (m - ref).toFixed(6))
      );
    }
    return '';
  };
  function sync(w) {
    if (!el('lrMode')) return;
    if (scan && (scan.frame !== w.frame || scan.drive !== drive())) {
      scan = null;
      put('lrSweep', '');
      button('lr-scan-save').hidden = true;
    }
    const d = drive(),
      g = d && L.geometry(w),
      r = d && M.evaluate(w);
    const active = !!(r && g);
    if (el('lrMode').disabled === active) {
      for (const b of el('lrMode').closest('.lr-panel').querySelectorAll('input,select,button')) {
        if (!['lr-ch2', 'lr-n2', 'lr-detach'].includes(b.dataset.run)) b.disabled = !active;
      }
    }
    if (!active) {
      panel.update(null);
      put('lrStep', '已断开');
      put('lrStats', '<p>原子或连接改变，已停止该分子的外场响应。可回到先前时刻继续。</p>');
      for (const k of ['lrFoot', 'lrTrace', 'lrDensity', 'lrSignal', 'lrPhase']) put(k, '');
      return;
    }
    const e = r.electronic,
      s = e?.surface,
      m = norm(r.permanent),
      p = norm(r.induced);
    button('lr-scan').disabled = !e;
    const alpha = e?.tensorMean ?? d.tensor.reduce((v, a, i) => v + a[i] / 3, 0);
    const bend = isN ? null : L.bendForce(g, r);
    el('lrMode').value = e ? 'live' : 'hold';
    put('lrStep', '#' + w.frame + ' · ' + (w.frame * LiveDynamics.DT).toFixed(1) + ' fs');
    put(
      'lrStats',
      `<div class="lr-metrics"><span>永久 μ₀ · D<b>${m.toFixed(5)}</b></span>
      <span>平均 ᾱ · Å³<b>${alpha.toFixed(5)}</b></span><span>诱导 Δμ · D<b>${reading(p, 5)}</b></span></div>`,
    );
    const trace = E.driveTrace(tape());
    panel.update(g);
    waveDisplay(w, d, r, trace);
    const hasPlot = trace && (e || !isN);
    button('lr-save').disabled = !trace;
    put('lrTrace', hasPlot ? plot(trace) : '<div class="lr-empty">固定张量 · 跟随分子转动</div>');
    if (r.wave) {
      const side = r.wave.factor < 0 ? 'right' : 'left';
      const span = (50 * Math.abs(r.wave.factor)).toFixed(2);
      put(
        'lrPhase',
        '<span>' +
          (r.wave.kind === 'cosine' ? '交变场' : '单脉冲') +
          '</span>' +
          '<span class="lr-track"><i style="' +
          side +
          ':50%;width:' +
          span +
          '%"></i></span><span>× ' +
          reading(r.wave.factor, 3) +
          '</span>',
      );
    } else put('lrPhase', '');
    for (const k of scalarKeys) {
      const field = axis.includes(k);
      const v = field ? d.field[axis.indexOf(k)] : g[k];
      if (!Number.isFinite(v)) continue;
      const input = box(k, 'N'),
        slider = box(k, 'S');
      if (document.activeElement !== input)
        input.value = String(+v.toFixed(field ? 6 : k === 'angle' ? 3 : 5));
      if (!slider.matches(':active')) slider.value = String(v);
    }
    put(
      'lrFoot',
      (s && !s.within
        ? '<div class="lr-warn">已超出适用范围 · ' + (isN ? '平滑延伸' : '局部近似') + '</div>'
        : s?.insideTrainingRange === false
          ? '<div class="lr-warn">端点外推 · 训练间距为 1.80–2.55 a₀</div>'
          : '') +
        (e && (!d.curve || !isN || ['n2-lang', 'n2-limit'].includes(d.curve))
          ? compare(g, m, alpha)
          : '') +
        (isN && s?.type === 'n2'
          ? row('α∥ / α⊥ · Å³', s.parallel.toFixed(5) + ' / ' + s.transverse.toFixed(5)) +
            row('沿键场力 · eV/Å', s.radial.toExponential(3))
          : row('场力峰值 · eV/Å', r.peak.toExponential(3))) +
        (bend != null ? row('开角力矩 · eV/rad', bend.toExponential(3)) : '') +
        (trace ? row('相对无场 RMS · Å', trace.last.rms.toExponential(3)) : ''),
    );
    if (el('lrDetails').open) put('lrDensity', density(r, d));
  }
  function density(r, d) {
    const e = r.electronic;
    return (
      (e
        ? row('价电子 / 多重度', e.electrons + ' / ' + e.spin) +
          row('前沿能隙 · eV', e.gap == null ? '—' : e.gap.toFixed(6)) +
          e.populations
            .map((a, i) =>
              row(
                a.k.toUpperCase() + a.id + ' 布居 / 有效 q',
                a.population.toFixed(6) + ' / ' + e.charges[i].toFixed(6),
              ),
            )
            .join('') +
          e.bonds.map((b) => row('键指标 ' + b.id, b.index.toFixed(6))).join('') +
          row('局域偶极合量 · D', norm(e.local).toFixed(7))
        : '') +
      r.forces
        .map((a, i) => row('原子 ' + d.ids[i] + ' · 力模', norm(a).toExponential(4)))
        .join('') +
      row('净场力 · eV/Å', norm(r.net).toExponential(3)) +
      row('场能 · eV', r.energy.toExponential(4))
    );
  }
  function click(k) {
    if (!k?.startsWith('lr-')) return false;
    if (k === 'lr-ch2' || k === 'lr-n2')
      api.responsePage(k === 'lr-ch2' ? 'methylene' : 'nitrogen');
    else if (k === 'lr-attach') {
      const w = now(),
        q = LiveChemistryLab;
      const group = q.focus(q.analyze(w, LiveDynamics.inspectChem(w)), pg().selected);
      if (!group?.ids.includes(pg().selected)) throw Error('请先选中分子中的一个原子');
      draft.liveVector = group.ids.every((i) => LiveDynamics.byId(w, i).k === 'n')
        ? 'induced'
        : 'permanent';
      api.changed('对所选分子加场', (world) =>
        L.connect(world, group.ids, L.initialField, 'current'),
      );
    } else if (k === 'lr-detach') api.changed('断开分子外场', (w) => M.configure(w, null));
    else if (k === 'lr-free') play();
    else if (k === 'lr-axis' || k === 'lr-side') {
      const axial = k === 'lr-axis';
      adjustResponse(axial ? '按当前键轴设置外场' : '按当前横向设置外场', (w) =>
        L.align(w, axial ? 'parallel' : 'transverse'),
      );
    } else if (k === 'lr-apply-fixture') {
      const selected = L.testInputs(isN ? 'n2' : 'ch2').find(
        (p) => p.key === el('lrFixture').value,
      );
      if (!selected) throw Error('找不到所选复验点');
      pause();
      adjustResponse('设置复验点 · ' + selected.key, (w) => L.setGeometry(w, selected.geometry));
    } else if (k.startsWith('lr-external-')) {
      const entry = L.external.find((p) => k === 'lr-external-' + p.id);
      if (!entry) throw Error('找不到该文献构型');
      pause();
      adjustResponse('设置文献核间距 · ' + entry.title, (w) =>
        L.setGeometry(w, { bohr: entry.r / L.bohr }),
      );
    } else if (['lr-mid', 'lr-match', 'lr-unequal', 'lr-swap'].includes(k)) {
      pause();
      const g = L.geometry(now());
      const args =
        k === 'lr-mid'
          ? { bohr: 2.16 }
          : k === 'lr-match'
            ? { r1: 1.1089, r2: 1.1089, angle: 101.89 }
            : k === 'lr-unequal'
              ? {
                  r1: 1.105 + 0.045 * 0.61 + 0.035 * 0.7,
                  r2: 1.105 + 0.045 * 0.61 - 0.035 * 0.7,
                  angle: 104.88,
                }
              : { r1: g.r2, r2: g.r1 };
      adjustResponse(k === 'lr-swap' ? '交换两根键长' : '设置留出构型', (w) =>
        L.setGeometry(w, args),
      );
    } else if (k === 'lr-scan') showScan();
    else if (k === 'lr-export-pair') panel.download();
    else if (k === 'lr-export-point') panel.savePoint();
    else if (k === 'lr-restart') program();
    else if (k === 'lr-scan-save' && scan)
      download(
        isN ? 'world-lab.N2-R.csv' : 'world-lab.CH2-angle.csv',
        L.sweepCSV(scan.rows),
        'text/csv;charset=utf-8',
      );
    else if (k === 'lr-save')
      download('world-lab.field-motion.csv', E.motionCSV(tape()), 'text/csv;charset=utf-8');
    else if (['lr-reverse', 'lr-zero', 'lr-default'].includes(k)) {
      const f =
        k === 'lr-default' ? L.initialField : drive().field.map((v) => (k === 'lr-zero' ? 0 : -v));
      adjustResponse('调节三轴电场', (w) => M.retune(w, f));
    } else {
      pause();
      const args = isN
        ? { bohr: [1.75, 2.07, 2.6][Number(k.at(-1))] }
        : k === 'lr-ref' || k === 'lr-papers'
          ? L.paper
          : { r1: 1.09, r2: 1.09, angle: 101.9444881395 };
      adjustResponse('指定分子构型', (w) => L.setGeometry(w, args));
    }
    return true;
  }
  return { html, mount, sync, click };
}
