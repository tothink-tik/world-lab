'use strict';
// The charge panel is recomputed on the current coordinates. Numerical
// differentiation and the gas estimate use a distinct equilibrium sample.
function createElectricView(api, ui, setup) {
  const { el, put, fmt, sign, row } = ui;
  const I = LiveIsotope,
    E = LiveElectric,
    L = LiveChemistryLab;
  const study = setup.study,
    axes = ['X', 'Y', 'Z'];
  const read = () => I.probe(setup);
  const box = (i) => el('ep' + i);
  const html = () => `<section data-x="txElectric" hidden>
   <div class="ep-heading">B 组 · 弱场探针 <small>V/Å</small></div>
   <div class="tx-form ep-form">${axes.map((a, i) => `<label><span>${a}</span><input aria-label="探针电场 ${a}" data-x="ep${i}" type="number" step="any" min="-0.02" max="0.02"></label>`).join('')}</div>
   <div class="tx-buttons"><button data-run="ep-zero">撤场</button><button data-run="ep-swap">反向</button><button data-run="ep-next">换轴</button></div>
   <p class="q-warning" data-x="epError" role="alert" hidden></p>
   <div data-x="epNow" class="ep-live"></div>
   <p>逐帧读取 B 组坐标并复算电子分布。探针不向世界施力。每轴范围 ±0.02 V/Å。</p>
   <div class="ep-heading">平衡几何 · 性质推演</div>
   <div data-x="epPrediction"></div>
   <details class="xl-source"><summary>三轴响应与差分核对</summary><div data-x="epTensor"></div></details>
   <details class="xl-source"><summary>训练依据与逐种移除</summary><div data-x="epLearn"></div>
    <button data-run="ep-save">导出电学训练 CSV</button>
   </details>
   <details class="xl-source"><summary>用自己的其他物质数据训练</summary>
    <p>每行写分子式和极化率体积 Å³。覆盖对应训练值，目标及已移除物质不可用。自填数据未经核实。</p>
    <p data-x="epAllowed"></p>
    <textarea aria-label="其他物质极化率" data-x="epData" maxlength="1024" rows="3" placeholder="H2O,1.501"></textarea>
    <div class="xl-controls"><button data-run="ep-fit">更新极化率学习</button><button data-run="ep-reset">恢复参考训练</button></div>
    <p data-x="epFitStatus" role="status"></p>
   </details>
   <div data-x="epGas"></div>
   <p>理想气体的稀薄近似，只估计电子诱导贡献。温度和压强来自定压页的推荐路径。未计入永久偶极的取向、凝聚或局部结构。</p>
  </section>`;
  const signed = (v, n = 5) => sign(Math.abs(v) < 0.5 * 10 ** -n ? 0 : v, n);
  const value = (v, n = 4) => (v == null ? '—' : fmt(v, n));
  function mount() {
    setBoxes(study.probe.field);
    el('epData').value = study.probe.data.map((d) => d.formula + ',' + d.alpha).join('\n');
    const req = study.calibration;
    const labels = LiveFieldTransfer.names(req.pool).filter(
      (f) => f !== setup.arms[1].model.formula && !req.omit.includes(f),
    );
    el('epAllowed').textContent = '可用分子式 ' + labels.join('、');
    for (let i = 0; i < 3; i++) {
      box(i).oninput = () => edit(false);
      box(i).onchange = () => edit(true);
    }
  }
  function setBoxes(values) {
    values.forEach((x, i) => {
      box(i).value = String(x);
    });
  }
  function live(w) {
    if (el('txElectric').hidden) return;
    const f = E.live(w, setup.arms[1].model, study.probe.field);
    if (!f) {
      put('epNow', '当前 B 组已改变、耦合停用或超出轨道上限。暂停实时读数，保留原样本推演。');
      return;
    }
    const max = Math.max(1e-3, ...f.charges.map((p) => Math.abs(p.delta)));
    const label = f.charges
      .map((p) => {
        const width = Math.min(49, (Math.abs(p.delta) / max) * 49);
        const left = p.delta >= 0 ? 50 : 50 - width;
        return `<div class="ep-charge"><span>${p.k.toUpperCase()} · ${p.id}</span><span class="ep-scale"><i style="left:${left}%;width:${width}%;background:${p.delta >= 0 ? '#ffbd89' : '#76dfce'}"></i></span><span>${signed(p.delta, 6)}</span></div>`;
      })
      .join('');
    put(
      'epNow',
      `<div class="ep-heading">实时 · 第 ${w.frame} 步 <small>电荷变化 Δq / e</small></div>${label}` +
        row('诱导偶极 |Δμ|', value(f.magnitude, 7) + ' D') +
        row('瞬时零场 |μ|', value(f.dipole, 6) + ' D'),
    );
  }
  function details(r) {
    const { learning: l, measurement: m, field: f, reference: ref, gas: g } = r;
    const t = l.trained;
    const link = (url, title) =>
      url ? `<a target="_blank" rel="noopener noreferrer" href="${url}">${title} ↗</a>` : title;
    const note = ref
      ? '表值用作量级对照。偶极矩资料的振动态口径可能不同。'
      : study.revealed
        ? '没有匹配的电学表值，保留推演。'
        : '对照值随实验一起揭示。';
    put(
      'epPrediction',
      row('零场偶极矩 · D', value(f?.dipole)) +
        (ref?.dipole != null ? row(link(ref.dipoleUrl, '偶极矩参考 · D'), value(ref.dipole)) : '') +
        row('三轴平均 αᵥ · Å³', value(m?.alpha)) +
        row('跨物质学习 · Å³', value(t?.predicted)) +
        (ref?.alpha != null ? row(link(ref.alphaUrl, 'αᵥ 参考 · Å³'), value(ref.alpha)) : '') +
        (ref?.alpha != null && t
          ? row('预测 − 参考 · Å³', signed(t.predicted - ref.alpha, 4))
          : '') +
        `<p>${note} ${f?.open ? '部分占据轨道，未求解自旋。' : ''}${m?.stable ? '' : '三轴响应不可用或差分未收敛。'}${!t ? '训练不足、元素缺失或响应无效，暂停学习修正。' : ''}</p>`,
    );
    const matrix = m?.tensor;
    put(
      'epTensor',
      matrix
        ? `<div class="tx-list tx-four"><span>αᵥ / Å³</span><span>X</span><span>Y</span><span>Z</span>${matrix.map((r, i) => `<span>${axes[i]}</span>` + r.map((x) => `<span>${value(x)}</span>`).join('')).join('')}</div>` +
            row('减半步长最大差', m.diff.toExponential(2) + ' Å³') +
            row('对称性最大偏差', m.skew.toExponential(2) + ' Å³') +
            row('平衡诱导 |Δμ|', value(f.magnitude, 7) + ' D') +
            '<p>按三个方向分别施加 ±0.001 及 ±0.0005 V/Å 的静电场，中心差分求响应。紧束缚模型仅包含原子间电荷转移，平面外分量可能为零。回归只修正三轴均值。</p>'
        : '<p>无可用张量。</p>',
    );
    const source = link(l.source, 'NIST 极化率表');
    put(
      'epLearn',
      row('剔除目标和同位素', L.sub(l.target.formula)) +
        row('训练物质', l.rows.length + ' 种') +
        row('内层留出 MAE', value(l.inner.mae) + ' Å³ · ' + l.inner.count + ' 种') +
        (t
          ? row('只按原子数估计', value(t.perAtom) + ' Å³') +
            `<p>预测为各元素数目乘系数后求和，再加上原始极化率乘响应系数。${['H', 'C', 'N', 'O', '响应'].map((x, i) => x + ' ' + value(t.beta[i])).join(' · ')}</p>`
          : '') +
        `<div class="tx-list tx-four"><span>物质</span><span>训练值</span><span>内层预测</span><span>删后预测</span>${l.rows.map((d) => `<span>${L.sub(d.formula)}${d.custom ? '*' : ''}</span><span>${value(d.alpha, 3)}</span><span>${value(d.inner, 3)}</span><span>${value(d.without, 3)}</span>`).join('')}</div>
      <p>${source}，单位 Å³。内层预测针对该行物质，删后预测针对 B。两项都排除该行。* 表示自填。缺少元素时留空。</p>`,
    );
    put(
      'epGas',
      `<div class="ep-heading">气体电子响应 <small>${value(g.pressure, 2)} kPa</small></div>` +
        row('αᵥ 来源', { raw: '三轴平均', learned: '跨物质学习', none: '未推演' }[g.source]) +
        row('εᵣ · ' + value(g.start, 2) + ' K', value(g.initial, 8)) +
        row('εᵣ · ' + value(g.end, 2) + ' K', value(g.final, 8)),
    );
  }
  function refresh() {
    if (el('txElectric').hidden) return;
    details(read());
    live(api.now());
  }
  function edit(save) {
    try {
      I.setProbe(setup, { ...study.probe, field: axes.map((_, i) => box(i).valueAsNumber) });
      el('epError').hidden = true;
      refresh();
      if (save) api.persist();
    } catch (err) {
      el('epError').hidden = false;
      el('epError').textContent = err.message + '。读数和存档沿用上一次有效电场。';
    }
  }
  function click(k) {
    if (!k?.startsWith('ep-')) return false;
    if (k === 'ep-save') {
      api.download('world-lab.electric.csv', E.csv(read()), 'text/csv;charset=utf-8');
    } else if (k === 'ep-fit' || k === 'ep-reset') {
      const reset = k === 'ep-reset';
      try {
        const data = reset ? [] : E.parse(el('epData').value);
        const r = I.setProbe(setup, { field: study.probe.field, data });
        if (reset) el('epData').value = '';
        el('epFitStatus').textContent =
          (reset ? '恢复参考训练。' : '已用 ' + data.length + ' 行自填数据重新训练。') +
          'B 的 αᵥ 为 ' +
          value(r.learning.trained?.predicted) +
          ' Å³。';
        api.persist();
        refresh();
      } catch (err) {
        el('epFitStatus').textContent = err.message + '。保留原模型。';
      }
    } else {
      const [x, y, z] = study.probe.field;
      setBoxes(k === 'ep-zero' ? [0, 0, 0] : k === 'ep-next' ? [z, x, y] : [-x, -y, -z]);
      edit(true);
    }
    return true;
  }
  return { html, mount, click, live, refresh };
}
