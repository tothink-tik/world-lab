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
  const names = ['自动选择', '单重态', '双重态', '三重态', '四重态'];
  const label = (m) => (m ? names[m] + ' · ' + m : '未判定');
  const value = (v, n = 4) => (v == null ? '—' : v.toFixed(n));
  const vector = (v, n = 4) => (v ? v.map((x) => value(x, n)).join(' / ') : '—');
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
        ? `<div class="eq-plot"><div class="ep-heading">角度势能扫描 <small>${scan.joint ? 'SCS-MP2' : 'MP2'} · ΔE / eV</small></div>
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
    <p>箭头跟随分子旋转，长度固定。开启采样后每次至少间隔 30 步，后台算完才更新。需要精确到当前帧时点「重算当前帧」。</p>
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
    el('eqBatchGroup').onchange = () => {
      const sweep = groupKey() === 'sweep';
      resetAudit(
        sweep
          ? '共 ' +
              Audit.plan('sweep', Audit.settings(study)).length +
              ' 次推演，可能需要数分钟。可随时取消并导出当前结果。'
          : '',
      );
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
  function live(w) {
    if (el('txState').hidden) return;
    const v = E.oriented(w, setup, I.probe(setup), ui.draft.singlePoint),
      type = ui.draft.vector ?? 'permanent';
    const source = v?.frame == null ? '平衡构型' : '取样第 ' + v.frame + ' 步';
    put(
      'eqOriented',
      v
        ? (type === 'off' ? '' : row('XYZ · ' + source, vector(v[type], 5))) +
            row('与' + source + ' RMSD', value(v.rmsd, 5) + ' Å')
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
    limited: '减弱外推',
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
      limited: '内层缺少同类样本，只减弱超出 HF 与 MP2 之间的部分。',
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
      (g.mae == null ? '' : row('复核方案内层 MAE · Å³', value(g.mae, 5))) +
      '<p>' +
      note +
      '</p>'
    );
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
        '<details><summary>键长、弯曲与收敛</summary>' +
        (joint.fixedSCS == null ? '' : row('固定键长 SCS 估算 · °', value(joint.fixedSCS, 3))) +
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
                  value(eq[k], 4) + ' / ' + sign(x - eq[k], 5),
                );
              })
              .join('') +
            '<p>光谱平衡结构来自 HCO 和 DCO 的振转数据。上方总表仍按原 NIST 条目对照，两种口径分别保留。</p>'
          : '') +
        row('耦合 · 两臂与角 / 臂间', vector(joint.coupling, 3)) +
        row('能量计算 / 下降 eV', joint.evaluations + ' / ' + value(joint.trace.at(-1).drop, 6)) +
        '<p>联合调整两根键和夹角。下图沿新键长取切片，释放后拉伸和弯曲同时影响受力。实测表列角与理论平衡角分列。</p></details></div>'
      );
    }
    if (w) {
      const c = w.cluster,
        alt = q.reference?.aux.find((a) => a.property === 'mu');
      return (
        '<div class="eq-verify"><div class="ep-heading">单重态偶极 <small>RMP2 → 破缺对称 UMP2</small></div>' +
        show('永久 μ · D', q.dipole.diffuseMagnitude, w.magnitude, q.reference?.theory.dipole, 5) +
        row('低自旋分支 〈S²〉', value(w.s2, 5)) +
        '<p class="eq-minus">低自旋解含自旋混合，偏差以理论值核对。此分支不参与偶极比例校正。</p>' +
        (c
          ? row('限制性 CCSD(T) · D', value(c.magnitude, 5)) +
            (alt
              ? row(
                  link(alt.url, '另一理论值 / 差 · D'),
                  value(alt.value, 5) + ' / ' + sign(c.magnitude - alt.value, 5),
                )
              : '')
          : '') +
        '<details><summary>解的稳定性与方法差异</summary>' +
        row('能量降低 · eV', value(w.lowering, 6)) +
        row('双步长差 · D', w.delta.toExponential(3)) +
        row('场中最大 Δ〈S²〉', value(w.drift, 6)) +
        (c
          ? row('冻结内层 / 迭代次数', c.frozen + ' / ' + c.iterations) +
            row('残差 / T₁ 指标', c.residual.toExponential(2) + ' / ' + value(c.t1, 5)) +
            '<p>两条路径都在当前平衡结构上计算。限制性 CCSD(T) 用有限基组，仅作对照。两个文献基准的电子结构处理和几何条件可不同。</p>'
          : '') +
        '</details></div>'
      );
    }
    if (!v || q.alpha.predicted == null) return '';
    return (
      '<div class="eq-verify"><div class="ep-heading">极化率复核 <small>' +
      responseName[v.selected] +
      '</small></div>' +
      show('原模型 → 现值 · Å³', v.baseline, q.alpha.predicted, actual?.alpha, 5) +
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
                  (d.predicted == null ? '不可用' : d.use ? '校正' : '原值'),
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
        ${line('αᵥ / Å³', alpha.predicted, actual?.alpha, actual?.alphaUrl)}</div>` +
        review(q, actual, angle) +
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
    put(
      'eqTensor',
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
        '<p>弥散混合基用 3-21G 加弥散价层与外层极化函数。MP2 能量对场求一阶导，HF 偶极用 ±0.001、±0.0005 原子单位场差分。稳定的 MP2 能量曲率可参与闭壳层均值校正。均值校正按比例缩放张量，方向分量尚无独立核验。</p>',
    );
    put('eqLearn', evidence(q));
    renderAudit();
  }
  const Audit = LiveElectronicAudit;
  let batch = null,
    profile = null,
    trials = [];
  const groupKey = () => el('eqBatchGroup').value;
  const scores = new WeakMap();
  const rowsForAudit = () =>
    trials.map((f) => {
      if (!scores.has(f)) scores.set(f, {});
      const pair = scores.get(f);
      return (pair[study.revealed ? 'shown' : 'blind'] ??= Audit.score(f, study.revealed));
    });
  // Show the same material across different training sets. Avoid pooling two
  // rows of a partly completed case or interpreting them as new substances.
  function renderSweep(rows) {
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
        const title = LiveChemistryLab.sub(f) + ' · ' + subset.length + ' 次';
        if (!shown)
          return row(
            title,
            number(Math.min(...predicted)) + ' – ' + number(Math.max(...predicted)),
          );
        const s = Audit.compare(subset);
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
        r.error == null || r.priorError == null ? 0 : Math.abs(r.priorError) - Math.abs(r.error);
      return (
        number(r.estimate) +
        (delta > 0 ? '<b class="eq-plus"> ↓</b>' : delta < 0 ? '<b class="eq-minus"> ↑</b>' : '')
      );
    };
    const total = Audit.plan('sweep', profile).length;
    const table = [...groups.values()]
      .map((entry) => cells(name(entry.removed), ...targets.map((f) => read(entry[f]))))
      .join('');
    const s = Audit.compare(rows);
    return `<div class="eq-verify"><div class="ep-heading">训练集敏感性 <small>${rows.length} / ${total} 次</small></div>
    <p>两种目标始终排除。再从当前库移除零至两种有极化率标签的供体。同一物质多次测量，单位 Å³。</p>
    ${row('调整 / 已算', changes + ' / ' + rows.length)}
    ${shown && s.count ? row('总体 MAE · 复核前 → 后', number(s.baseline) + ' → ' + number(s.current)) : '<p>当前为预测范围。揭示参考值后显示复核前后的平均绝对误差。</p>'}
    ${summary}</div>
    <div class="eq-sweep">${cells('额外移除', 'N₂', 'CO₂') + table}</div>
    <p>${shown ? '↓ 绝对误差减小，↑ 增大。' : ''}导出 CSV 可查看每次的供体、旧值和修正依据。</p>`;
  }

  const batchMessage = (message) => (el('eqBatchProgress').textContent = message);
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
      ? '改前'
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
            '改善 / 持平 / 退步',
            stats.better + ' / ' + (count - stats.better - stats.worse) + ' / ' + stats.worse,
          );
    const spectral = rows.find((r) => r.equilibriumAngle != null);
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
    <p>${study.revealed ? '↓ 绝对误差减小，↑ 增大。' : ''}${rows.some((r) => r.correction) ? '* 采用内层留出校正。' : ''}${theory ? '理论值独立计分。' : ''}${raw ? '基线用未校正值。' : ''}</p>${exclude ? '<p>同时移除 ' + exclude.map((f) => LiveChemistryLab.sub(f)).join('、') + '，包括同位素和自填值。原回归也用相同子集重训。留出校正证据不足时回退为 HF。</p>' : ''}${mixed ? '<p>按行比较，不合并不同单位。N₂、CO₂ 为极化率，改前为原残差模型含回退。CH₂ 为单重态永久偶极，与 RMP2 比较，参考来自理论计算。HCO 按 NIST 原条目计分，光谱平衡角另列。</p>' : ''}${mixed && rows.some((r) => r.momentS2 != null) ? '<p class="eq-minus">CH₂ 的低自旋解混有其他自旋成分。〈S²〉为 ' + value(rows.find((r) => r.momentS2 != null).momentS2, 4) + '。</p>' : ''}`,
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
  function updateSample() {
    const sample = ui.draft.singlePoint;
    const rows = trace();
    button('eq-trace').disabled = !rows.length;
    if (!sample) return;
    put(
      'eqSnapshot',
      row('B · 第 ' + sample.frame + ' 步', '弛豫值 → 本次取样') +
        row(
          '原始永久偶极 · D',
          value(
            setup.electronic.dipole.weak?.magnitude ??
              setup.electronic.dipole.diffuseMagnitude ??
              setup.electronic.dipole.magnitude,
          ) +
            ' → ' +
            value(
              sample.dipole.weak?.magnitude ??
                sample.dipole.diffuseMagnitude ??
                sample.dipole.magnitude,
            ),
        ) +
        row(
          '平均 αᵥ · Å³',
          value(setup.electronic.polar?.mean) + ' → ' + value(sample.polar?.mean),
        ) +
        (sample.dipole.weak ? row('本帧低自旋 〈S²〉', value(sample.dipole.weak.s2, 5)) : '') +
        (sample.dipole.weakIssue
          ? '<p class="eq-minus">本帧低自旋核对未完整收敛，详情见本帧 JSON。</p>'
          : '') +
        row('本帧轨道对称性', sample.state.symmetry?.label ?? '未判定') +
        row('固定核 MP2 · Eₕ', value(sample.state.total, 7)) +
        '<p>上面两列为原始计算值。下方记录包含通过留出复验的校正。最近保留 ' +
        rows.length +
        ' / 64 帧，切页前可导出。</p>' +
        '<div class="tx-list tx-four">' +
        cells('步数', '角 / °', 'μ / D', 'αᵥ / Å³') +
        rows
          .slice(-4)
          .map((r) => cells(r.frame, value(r.angle, 2), value(r.magnitude), value(r.alpha)))
          .join('') +
        '</div>',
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
