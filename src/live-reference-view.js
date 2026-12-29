'use strict';
// The comparison is calculated at the live geometry. Its holdouts are
// opened only for exact matches and are never inputs to the force law.
function createReferencePanel(ui, isN, drive, api) {
  const { el, put, row } = ui,
    L = LiveResponseLab,
    { options, titles } = LiveReference;
  const type = isN ? 'n2' : 'ch2',
    round = (x) => (Math.abs(x) < 5e-7 ? '0.000000' : x.toFixed(6)),
    norm = (v) => Math.hypot(...v);
  const err = (v) => (v === 0 ? '0' : v.toExponential(2));
  const gap = (a, b) => norm(a.map((v, i) => v - b[i]));
  const table = (name, header, rows) =>
    '<table class="lr-holdout lr-compare" aria-label="' +
    name +
    '"><thead><tr>' +
    header.map((h) => '<th scope="col">' + h + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows
      .map(
        ([id, ...cols]) =>
          '<tr' +
          (id === (drive()?.curve ?? 'legacy') ? ' class="lr-selected"' : '') +
          '>' +
          cols.map((v) => '<td>' + v + '</td>').join('') +
          '</tr>',
      )
      .join('') +
    '</tbody></table>';
  function comparisonControl() {
    const saved = api.pg().referenceCurve;
    const initial =
      saved === 'legacy' || LiveReference.valid(type, saved) ? saved : isN ? 'legacy' : 'ch2-raw-u';
    return `<div class="lr-choice lr-twin"><label>对照模型<select data-x="lrOther" aria-label="对照模型">
      ${[...options[type], 'legacy'].map((k) => '<option value="' + k + '"' + (k === initial ? ' selected' : '') + '>' + titles[k] + '</option>').join('')}</select></label>
      <div data-x="lrBetween"></div>
      <button type="button" data-run="lr-export-pair" class="q-restart">导出双轨迹 JSON</button>
      <p>同初态只改变模型，分别积分。干预后每 600 步开始一段。导出的 JSON 可从顶栏重新导入，按场景操作复算。</p></div>`;
  }
  function comparisonPlot() {
    const alt = el('lrOther').value;
    const exportButton = ui.button('lr-export-pair');
    try {
      const trace = LiveReferenceStudy.track(api.tape(), alt);
      if (!trace) throw Error('当前段有拖动或断键。可在新起点调整电场。');
      exportButton.disabled = false;
      const { last: r, rows } = trace;
      const peak = Math.max(...rows.map((a) => a.positionRms));
      const coords = rows
        .map(
          (t, i) =>
            (5 + (250 * i) / Math.max(1, rows.length - 1)).toFixed(2) +
            ',' +
            (43 - (36 * t.positionRms) / Math.max(peak, 1e-15)).toFixed(2),
        )
        .join(' ');
      put(
        'lrBetween',
        row('场力 RMS 差 · eV/Å', err(r.forceRms)) +
          row(
            isN ? '诱导偶极矢量差 · D' : '永久偶极矢量差 · D',
            err(isN ? r.inducedGap : r.permanentGap),
          ) +
          row('位置 RMS 差 · Å', err(r.positionRms)) +
          (trace.a === alt ? '<p>两组选择了相同模型，可用于零差校验。</p>' : '') +
          '<div class="lr-plot"><svg viewBox="0 0 260 50" role="img" aria-label="同初态位置差轨迹">' +
          '<path d="M5 7H255 M5 25H255 M5 43H255" stroke="#334e61" stroke-dasharray="3 3"/>' +
          '<polyline stroke="#f8c783" stroke-width="1.5" fill="none" points="' +
          coords +
          '"/></svg>' +
          '<div><span>#' +
          trace.first +
          ' → #' +
          r.frame +
          '</span><span>峰值 ' +
          err(peak) +
          ' Å</span></div></div>',
      );
    } catch {
      exportButton.disabled = true;
      put('lrBetween', '<p>对照需要连续轨迹。请检查分子连接或从当前帧重新调场。</p>');
    }
  }
  function download() {
    const report = LiveReferenceStudy.exportTrack(api.tape(), el('lrOther').value);
    // The shared download helper performs JSON serialization exactly once.
    api.download(isN ? 'world-lab.N2-pair.json' : 'world-lab.CH2-pair.json', report);
  }
  function savePoint() {
    const data = LiveReferenceStudy.exportPoint(api.tape());
    api.download('world-lab.' + (isN ? 'N2' : 'CH2') + '-point-' + data.frame + '.json', data);
  }
  function html() {
    return `<div class="lr-choice"><label>响应模型<select data-x="lrCurve" aria-label="响应模型">
      ${[...options[type], 'legacy'].map((k) => '<option value="' + k + '">' + titles[k] + '</option>').join('')}</select></label></div>
    <div data-x="lrPair"></div>
      <details data-x="lrBench" class="lr-bench">
        <summary>${isN ? '同间距方向对照' : '同构型自旋对照'}</summary>
        <div class="lr-samples"><select data-x="lrFixture" aria-label="复验构型"></select><button data-run="lr-apply-fixture" type="button">应用复验点</button></div>
        <div class="lr-switch">${isN ? L.external.map((p) => '<button data-run="lr-external-' + p.id + '">' + (p.id === 'hh' ? 'Hait' : 'HR46') + ' · ' + p.r + ' Å</button>').join('') : '<button data-run="lr-papers">对照两篇文献</button>'}</div>
        <div data-x="lrCompare"></div>
        <button class="q-restart" data-run="lr-export-point" type="button">导出本帧对照 JSON</button>
        <div class="lr-switch">${
          isN
            ? '<button data-run="lr-mid">检查 2.160 a₀</button><button data-run="lr-axis">沿轴加场</button><button data-run="lr-side">横向加场</button>'
            : '<button data-run="lr-match">TZ2P 构型</button><button data-run="lr-unequal">不等键长</button><button data-run="lr-swap">交换键长</button>'
        }</div>
        <p>${
          isN
            ? '沿轴和横向按点击时的分子朝向设场，随后实验室方向固定。保留波形，峰值大小最多 0.02 V/Å。'
            : '纯态从两种起点分别求解同一单重态。全电子修正随平均键长和键角更新，只沿角平分线施加，保留非受限参考的自旋混合。'
        }</p>
      </details>
      <details data-x="lrTwin" class="lr-bench"><summary>同初态双轨迹</summary>${comparisonControl()}</details>`;
  }
  function bind() {
    const list = el('lrFixture');
    for (const { key, geometry: g } of L.testInputs(type)) {
      const option = document.createElement('option');
      option.value = key;
      option.textContent = isN
        ? key + ' a₀'
        : key +
          ' · ' +
          g.angle.toFixed(2) +
          '° · ' +
          g.r1.toFixed(4) +
          ' / ' +
          g.r2.toFixed(4) +
          ' Å';
      list.appendChild(option);
    }
    el('lrCurve').onchange = (e) => {
      const v = e.target.value;
      api.adjustResponse('切换响应模型 · ' + titles[v], (w) => L.curve(w, v));
    };
    el('lrBench').ontoggle = () => update(L.geometry(api.now()));
    el('lrTwin').ontoggle = () => update(L.geometry(api.now()));
    // Startup may rebuild the inspector more than once. Only consume
    // the link after the final panel is attached to the active page.
    const panel = el('lrBench'),
      page = api.pg();
    requestAnimationFrame(() => {
      if (!panel.isConnected || api.pg() !== page) return;
      const opening = L.takePoint(page);
      if (!opening) return;
      if (Array.from(list.options).some((o) => o.value === opening)) list.value = opening;
      panel.open = true;
      update(L.geometry(api.now()));
      panel.scrollIntoView({ block: 'start' });
    });
    el('lrOther').onchange = () => {
      api.pg().referenceCurve = el('lrOther').value;
      api.persist();
      comparisonPlot();
    };
  }
  function bars(title, a, b, tagA, tagB, unit) {
    const scale = Math.max(a, b, 1e-12);
    return (
      '<div class="lr-pair" role="group" aria-label="' +
      title +
      '">' +
      [
        [tagA, a],
        [tagB, b],
      ]
        .map(
          ([label, value]) =>
            '<div><span>' +
            label +
            '</span><i><u style="width:' +
            ((100 * value) / scale).toFixed(2) +
            '%"></u></i><b>' +
            value.toFixed(5) +
            ' ' +
            unit +
            '</b></div>',
        )
        .join('') +
      '</div>'
    );
  }
  const pairText = (v) => v.map(round).join(' / ');
  function spinTable(m) {
    const active = drive()?.curve;
    const selected = (k) => (active?.startsWith('ch2-' + k + '-') ? active : null);
    let html = table('同构型永久偶极', '方法 受限起步 非受限起步'.split(' '), [
      [selected('raw'), '原始 · DZ', round(norm(m.r)), round(norm(m.u))],
      [selected('core'), '全电子修正', round(norm(m.cr)), round(norm(m.cu))],
      [selected('cas'), '纯态 · DZ', round(norm(m.sr)), round(norm(m.su))],
      [selected('pure'), '单重态校准', round(norm(m.mr)), round(norm(m.mu))],
    ]);
    html +=
      row('UHF 参考 ⟨S²⟩', m.s2.toFixed(5)) +
      row('原始矢量差 · D', err(m.rawGap)) +
      row('全电子修正后矢量差 · D', err(m.coreGap)) +
      row('纯态矢量差 · D', err(m.pureGap)) +
      row('校准矢量差 · D', err(m.calibratedGap));
    const key = LiveReference.key[drive()?.curve];
    if (key) html += row('平分线 / 横向 · D', pairText(m[key]));
    const ref = m.reference;
    if (ref) {
      html +=
        '<div class="lr-proof">同构型留出 · ' +
        ref.key +
        ' · 矢量误差</div>' +
        row('原始 R / U · D', err(gap(m.r, ref.r)) + ' / ' + err(gap(m.u, ref.u))) +
        row('纯态 R / U · D', err(gap(m.sr, ref.sr)) + ' / ' + err(gap(m.su, ref.su)));
      if (ref.core) {
        html +=
          row('全电子复算 R / U · D', pairText(ref.core)) +
          row(
            '拟合 − 复算 R / U · D',
            signed(norm(m.cr) - ref.core[0]) + ' / ' + signed(norm(m.cu) - ref.core[1]),
          );
      }
      if (ref.key === 'paper') {
        const { restricted, unrestricted } = L.dipoleReference;
        const chosen = key ? norm(m[key]) : norm(LiveFieldMotion.evaluate(api.now()).permanent);
        html +=
          '<div class="lr-proof">文献几何 · 预测减各自理论值</div>' +
          row('受限 · ' + restricted.toFixed(5) + ' D', signed(chosen - restricted) + ' D') +
          row('非受限 · ' + unrestricted.toFixed(4) + ' D', signed(chosen - unrestricted) + ' D') +
          (ref.core
            ? row(
                '复算 − 各自文献 R / U',
                signed(ref.core[0] - restricted) +
                  ' / ' +
                  signed(ref.core[1] - unrestricted) +
                  ' D',
              )
            : '') +
          row(
            '拟合 − 各自文献 R / U',
            signed(norm(m.cr) - restricted) + ' / ' + signed(norm(m.cu) - unrestricted) + ' D',
          ) +
          '<p><a href="https://www.lct.jussieu.fr/pagesperso/toulouse/publications/TraTouGin-JCP-22-sup.pdf#page=10" target="_blank" rel="noopener noreferrer">Traoré 等</a> 和 <a href="https://arxiv.org/pdf/1709.05075#page=8" target="_blank" rel="noopener noreferrer">Hait 等</a> 采用不同参考态与基组处理。校准面向受限结果，两种起点收敛一致不表示同时复现两篇论文。</p>';
      }
    }
    return (
      html +
      '<p>所有偶极均为 D。DZ 为相同双ζ基组。纯态采用 CASSCF(6,6)，校准项来自另一组有限场计算。⟨S²⟩ 为起始行列式的估计。</p>'
    );
  }
  const signed = (v) =>
    v === 0 ? '0' : (v > 0 ? '+' : '') + (Math.abs(v) < 1e-5 ? v.toExponential(2) : v.toFixed(6));
  function axisTable(m) {
    const models = [
      ['core', '外推 + 芯层'],
      ['limit', '文献 + 外推'],
      ['tz', '同级 TZ'],
      ['qz', '同级 QZ'],
      ['lang', '文献 + QZ'],
      ['legacy', 'v0.30'],
    ];
    const nameOf = (k) => (k === 'legacy' ? k : 'n2-' + k);
    let html = table(
      '相同核间距下的极化率',
      ['模型 · Å³', '轴向 α∥', '横向 α⊥'],
      models.map(([k, t]) => [nameOf(k), t, ...m[k].map(round)]),
    );
    const ref = m.reference;
    html += row('均值差 · 芯层 − 文献拟合', signed(m.meanGap) + ' Å³');
    if (m.coreMeanError != null)
      html += row('芯层均值 − 留出文献值', signed(m.coreMeanError) + ' Å³');
    if (ref) {
      html += '<div class="lr-proof">' + ref.r.toFixed(3) + ' a₀ · 留出复算 · Å³</div>';
      html +=
        row('外推 ∥ − ⊥ 复算', round(ref.split)) +
        row('方向差的预测误差', signed(m.limit[0] - m.limit[1] - ref.split));
      if (ref.limit) {
        html +=
          row('组合参考 ∥ / ⊥', pairText(ref.limit)) +
          row('组合预测差 ∥ / ⊥', m.limit.map((v, i) => signed(v - ref.limit[i])).join(' / ')) +
          '<p>用留出的文献均值和独立复算的方向差重建分量。</p>';
      } else html += '<p>此处没有留出的文献均值，文献均值模式只核对方向差。</p>';
      html +=
        row('芯层增量 ∥ / ⊥', ref.increment.map(signed).join(' / ')) +
        row('双向外推复算 ∥ / ⊥', pairText(ref.core)) +
        row('外推含芯层差 ∥ / ⊥', m.core.map((v, i) => signed(v - ref.core[i])).join(' / '));
      for (const basis of ['tz', 'qz'])
        if (ref[basis]) {
          const values = ref[basis];
          const errors = m[basis].map((v, i) => err(v - values[i]));
          html +=
            row(basis.toUpperCase() + ' 参考 ∥ / ⊥', pairText(values)) +
            row('差值 ∥ / ⊥', errors.join(' / '));
        }
    } else if (m.external) {
      const p = m.external;
      html +=
        '<div class="lr-proof"><a target="_blank" rel="noopener noreferrer" href="' +
        p.url +
        '">' +
        p.title +
        ' ↗</a> · ' +
        p.r +
        ' Å</div>' +
        row(
          '外部理论 ∥ / ⊥',
          p.id === 'hh' ? '2.184 / 1.506' : p.parallel.toFixed(4) + ' / ' + p.transverse.toFixed(4),
        ) +
        table(
          '各模型与独立理论值比较',
          ['预测 − 文献', 'Δ轴向', 'Δ横向'],
          models.map(([k, t]) => [
            nameOf(k),
            t,
            signed(m[k][0] - p.parallel),
            signed(m[k][1] - p.transverse),
          ]),
        );
      if (p.qz) {
        for (const k of ['tz', 'qz']) {
          html += row(
            k.toUpperCase() + ' 拟合值 − Q-Chem',
            m[k].map((v, i) => signed(v - p[k][i])).join(' / '),
          );
        }
      }
      if (m.direct) {
        const selected = drive()?.curve?.slice(3);
        const k = ['tz', 'qz'].includes(selected) ? selected : 'core';
        const direct = m.direct[k];
        const target = [p.parallel, p.transverse];
        html +=
          '<div class="lr-proof">' +
          (k === 'core' ? '芯层修正' : k.toUpperCase()) +
          ' · 同间距独立复算 · Å³</div>' +
          row('直接复算 ∥ / ⊥', pairText(direct)) +
          row('拟合 − 复算', direct.map((v, i) => signed(m[k][i] - v)).join(' / ')) +
          row('复算 − 文献', direct.map((v, i) => signed(v - target[i])).join(' / '));
      }
      html +=
        '<p>单位 Å³。上表比较不同方法的结果。' +
        (p.qz ? 'Q-Chem 两行对照同基组结果。' : '文献原表仅保留三位小数。') +
        '拟合差与方法差相加得到文献总差。两处文献构型均未用于方向拟合。</p>';
    } else html += '<p>此间距没有同条件留出值。可选择上方文献构型或下方复验位置。</p>';
    return (
      html +
      '<p>TZ 和 QZ 按相同基组核对。文献模式固定均值曲线。芯层模式独立外推两个方向，加入 MP2 芯层增量。两处外部理论对照用于评估默认模式。</p>'
    );
  }
  let lastMatch = null;
  function update(g) {
    if (!el('lrCurve')) return;
    const d = drive(),
      active = !!(d?.response && g);
    el('lrCurve').value = d?.curve ?? 'legacy';
    el('lrCurve').disabled = !active;
    el('lrBench').hidden = !active;
    el('lrTwin').hidden = !active;
    if (active && el('lrTwin').open) comparisonPlot();
    const m = active ? L.comparison(g) : null;
    // Keep direct geometry buttons and the point selector in sync,
    // without overriding the next choice while the user is selecting.
    const key = m?.reference ? (isN ? m.reference.r.toFixed(3) : m.reference.key) : null;
    if (key && key !== lastMatch) el('lrFixture').value = key;
    lastMatch = key;
    if (active && el('lrBench').open) {
      for (const tag of isN ? ['hh', 'hr46'] : ['paper']) {
        const control = ui.button(isN ? 'lr-external-' + tag : 'lr-papers');
        const atPoint = isN ? m?.external?.id === tag : m?.reference?.key === tag;
        if (control.getAttribute('aria-pressed') !== String(atPoint))
          control.setAttribute('aria-pressed', String(atPoint));
      }
    }
    if (!m) {
      put('lrPair', active ? '<p class="lr-warn">已超出对照范围</p>' : '');
      // Leave the geometry picker accessible so an out-of-domain
      // vibration can be brought back to a verified test point.
      put('lrCompare', active ? '<p>可用上方的复验构型返回适用范围。</p>' : '');
      return;
    }
    let quick;
    if (isN) {
      const v = m[d.curve?.slice(3) ?? 'legacy'];
      quick = bars('当前方向极化率', ...v, '轴向 ∥', '横向 ⊥', 'Å³');
      if (d.curve === 'n2-core' || d.curve === 'n2-limit') {
        quick += row('均值差 · 芯层 − 文献拟合', signed(m.meanGap) + ' Å³');
        if (m.coreMeanError != null)
          quick += row('芯层均值 − 留出文献值', signed(m.coreMeanError) + ' Å³');
      }
      const ref = m.reference?.[d.curve?.slice(3)];
      if (ref)
        quick += row(
          d.curve === 'n2-limit' ? '组合差 ∥ / ⊥ · Å³' : '同级差 ∥ / ⊥ · Å³',
          err(v[0] - ref[0]) + ' / ' + err(v[1] - ref[1]),
        );
      else if (m.reference && d.curve === 'n2-limit')
        quick += row('方向差误差 · Å³', signed(v[0] - v[1] - m.reference.split));
      if (m.external)
        quick += row(
          '文献差 ∥ / ⊥ · Å³',
          signed(v[0] - m.external.parallel) + ' / ' + signed(v[1] - m.external.transverse),
        );
    } else {
      const [prefix, label] = {
        raw: ['', '原始'],
        pure: ['m', '校准'],
        core: ['c', '修正'],
        cas: ['s', '纯态'],
      }[d.curve?.split('-')[1]] ?? ['', '原始'];
      quick = bars(
        d.curve ? '两种初始参考的永久偶极' : '原始双ζ参考对照',
        norm(m[prefix + 'r']),
        norm(m[prefix + 'u']),
        label + ' R',
        label + ' U',
        'D',
      );
      if (!d.curve) quick += '<p>旧版响应仍在驱动分子。上方 R 和 U 仅供比较。</p>';
      quick += row('矢量差 · 原始 → 纯态', m.rawGap.toFixed(4) + ' → ' + err(m.pureGap) + ' D');
      if (LiveReference.mixed(d.curve)) quick += '<div class="lr-warn">自旋混合 · 仅作诊断</div>';
    }
    put('lrPair', quick);
    if (el('lrBench').open) put('lrCompare', isN ? axisTable(m) : spinTable(m));
  }
  function plot(parent, rows, frozen) {
    const colors = ['#8ce5d1', '#c7b3ff', '#ffcc85'];
    const normAt = (r, k) => Math.hypot(r[k + '_bisector_D'], r[k + '_lateral_D']);
    const pure = rows.every((t) => t.response_curve && t.in_domain === 1);
    const tracks = isN
      ? [
          ['轴向', (t) => t.parallel_A3],
          ['横向', (t) => t.transverse_A3],
          ['均值', (t) => t.alpha_A3],
        ]
      : pure
        ? [
            ['受限原值', (t) => normAt(t, 'r')],
            ['非受限原值', (t) => normAt(t, 'u')],
            ['当前模型', (t) => t.permanent_D],
          ]
        : [['永久偶极', (t) => t.permanent_D]];
    const series = tracks.map(([, f]) => rows.map(f));
    const min = Math.min(...series.flat()),
      max = Math.max(...series.flat());
    const x = (i) => 6 + (248 * i) / (rows.length - 1),
      y = (v) => 84 - (76 * (v - min)) / Math.max(1e-12, max - min);
    const ref = rows
      .map((r, j) =>
        isN && r.tz_check_parallel_A3 !== undefined && r.tz_check_parallel_A3 !== ''
          ? '<path d="M' + x(j) + ' 5v81" stroke="#3c5267" stroke-dasharray="2 4"/>'
          : '',
      )
      .join('');
    const lines = series
      .map(
        (s, j) =>
          '<polyline fill="none" stroke="' +
          colors[j] +
          '" stroke-width="1.6" points="' +
          s.map((v, i) => x(i).toFixed(2) + ',' + y(v).toFixed(2)).join(' ') +
          '"/>',
      )
      .join('');
    const name = isN ? '核间距' : '键角';
    parent.innerHTML = `<div class="lr-legend">${tracks.map(([title], j) => '<span style="color:' + colors[j] + '">' + title + '</span>').join('')}</div>
    <svg viewBox="0 0 260 91" preserveAspectRatio="none" role="img" aria-label="${name}扫描曲线">
    <path d="M6 8H254 M6 46H254 M6 84H254" stroke="#293f50"/>${ref}${lines}
    <path class="lr-cursor"/>${tracks.map((_, j) => '<circle r="3" fill="' + colors[j] + '"/>').join('')}</svg>
    <div class="lr-legend"><span>${isN ? '1.75 a₀' : '96°'}</span><span>${min.toFixed(4)} – ${max.toFixed(4)} ${isN ? 'Å³' : 'D'}</span><span>${isN ? '2.60 a₀' : '108°'}</span></div>
    <input type="range" aria-label="选取扫描点" min="0" max="${rows.length - 1}" step="1">
    <output></output><button type="button">应用到当前场景</button>
    ${rows[0].field_work_eV != null ? '<details class="lr-work"><summary>场力做功核对</summary><div></div><p>从扫描起点算到滑块位置，固定瞬时电场。将' + (isN ? '沿键场力按距离' : '开角力矩按弧度') + '积分，再与外场势能的下降量比较。只包含外场作用。</p></details>' : ''}`;
    const slider = parent.querySelector('input'),
      svg = parent.querySelector('svg');
    const label = parent.querySelector('output');
    const check = parent.querySelector('.lr-work div');
    const circles = svg.querySelectorAll('circle');
    const render = (j) => {
      slider.value = String(j);
      svg.querySelector('.lr-cursor').setAttribute('d', 'M' + x(j) + ' 1v88');
      circles.forEach((v, i) => {
        v.setAttribute('cx', x(j));
        v.setAttribute('cy', y(series[i][j]));
      });
      const current = rows[j];
      const pos = isN ? current.R_bohr.toFixed(3) + ' a₀' : current.angle_deg.toFixed(1) + '°';
      slider.setAttribute('aria-valuetext', pos);
      label.textContent =
        pos + ' · ' + series.map((a) => a[j].toFixed(5)).join(' / ') + (isN ? ' Å³' : ' D');
      if (check)
        check.innerHTML =
          row((isN ? '1.750 a₀' : '96°') + ' → ' + pos, 'eV') +
          row('场力做功', current.field_work_eV.toExponential(6)) +
          row('外场势能下降', current.field_energy_drop_eV.toExponential(6)) +
          row('积分残差', err(current.field_work_residual_eV)) +
          (isN ? row('芯层 − 文献拟合均值', signed(current.core_minus_lang_fit_A3) + ' Å³') : '');
    };
    const g = L.geometry(api.now());
    render(
      Math.max(
        0,
        Math.min(rows.length - 1, Math.round(isN ? (g.bohr - 1.75) * 100 : (g.angle - 96) * 5)),
      ),
    );
    slider.oninput = () => render(slider.valueAsNumber);
    const pick = (e) => {
      const rect = svg.getBoundingClientRect();
      const index = Math.round(
        ((((e.clientX - rect.left) / rect.width) * 260 - 6) / 248) * (rows.length - 1),
      );
      render(Math.max(0, Math.min(rows.length - 1, index)));
    };
    svg.onpointerdown = pick;
    svg.onpointermove = (e) => {
      if (e.buttons === 1) pick(e);
    };
    parent.querySelector('button').onclick = () => {
      if (!frozen()) return;
      const r = rows[slider.valueAsNumber];
      api.pause();
      api.adjustResponse('应用扫描构型', (w) =>
        L.setGeometry(w, isN ? { bohr: r.R_bohr } : { angle: r.angle_deg }),
      );
    };
  }
  return { html, bind, update, plot, download, savePoint };
}
