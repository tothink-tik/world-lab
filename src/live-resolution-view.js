'use strict';
// Rendering consumes only the comparison computed through the notebook cursor.
const LiveResolutionView = (() => {
  const O = LiveObservations,
    R = LiveResolution,
    E = LiveChainEvidence,
    D = LiveDynamics;
  const f = (n, d = 4) => (Number.isFinite(n) ? String(+n.toPrecision(d)) : '—');
  const tag = (k) =>
    '<span class="lr-' +
    k +
    '">' +
    { fast: '快速', primary: '同步', half: '加密', actual: '模拟' }[k] +
    '</span>';
  const table = (header, rows) =>
    '<table><thead><tr>' +
    header.map((s) => '<th>' + s + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows.map((row) => '<tr>' + row.map((x) => '<td>' + x + '</td>').join('') + '</tr>').join('') +
    '</tbody></table>';
  const jump = (frame, text) =>
    '<button type="button" class="lr-jump" data-revisit="' +
    frame +
    '">' +
    text +
    ' · ' +
    frame +
    ' 步</button>';
  function settings(opts) {
    const select = (id, title, choices) =>
      '<label>' +
      title +
      '<select data-lc="' +
      id +
      '">' +
      choices
        .map(
          ([key, label]) =>
            '<option value="' +
            key +
            '" ' +
            (opts[id] === key ? 'selected' : '') +
            '>' +
            label +
            '</option>',
        )
        .join('') +
      '</select></label>';
    return (
      '<div class="lc-pair">' +
      select('profile', '预测方式', [
        ['audit', '三路核对'],
        ['refined', '同步预测'],
        ['fast', '快速预测'],
      ]) +
      select(
        'resolution',
        '标定分辨率',
        LiveChainModel.resolutions.map((x) => [x, x]),
      ) +
      '</div><p class="lr-help" data-lc="explain"></p>'
    );
  }
  function explain(opts) {
    return (
      {
        audit: '同一初态跑快速预测、同步预测与双倍宏观子步。',
        refined: '用 RBF-72-X 估计氢原子间作用，积分设置与主模拟同步。',
        fast: '减少积分子步，使用 RBF-40。分辨率选 0.01 可复查旧版。',
      }[opts.profile] + '分辨率用于速度（m/s）和力（N）。'
    );
  }
  function forms({ page, movable, chambers, opts, pref, block, btn, esc, name }) {
    const x = page.chain?.external;
    const state = pref.external ??
      x ?? { source: '', kind: 'reference', csv: '', target: opts.target, cell: chambers[0]?.id };
    const select = (key, title, arr) =>
      '<label>' +
      title +
      '<select data-lc="ref-' +
      key +
      '">' +
      arr
        .map(
          (o) =>
            '<option value="' +
            o.id +
            '" ' +
            (state[key] === o.id ? 'selected' : '') +
            '>' +
            esc(name(o)) +
            '</option>',
        )
        .join('') +
      '</select></label>';
    return (
      '<div data-lc="ref-digest" hidden></div>' +
      '<div class="lc-stack" data-lc="estimate" hidden><div data-lc="suggestion" class="lc-instrument"></div>' +
      btn('tryGravity', '按估计重力新开对照页', 'lc-accent') +
      '</div>' +
      '<section data-lc="diagnostic" class="lc-stack" hidden>' +
      '<div data-lc="digest" class="lr-digest"></div>' +
      block(
        'detail',
        '步长、接触与束缚计时',
        '<div class="lc-stack" data-lc="resolutionTable"></div>' +
          '<div class="le-tools">' +
          btn('stepsCsv', '步长 CSV') +
          btn('bondCsv', '氢原子 CSV') +
          '</div>',
      ) +
      '</section>' +
      (page.macroStarter === 'fall'
        ? '<div class="le-tools">' +
          btn('ref-first', '对照钢球 1') +
          btn('ref-second', '对照钢球 2') +
          '<a class="lr-link" target="_blank" rel="noopener noreferrer" href="' +
          LiveFreeFall.url +
          '">原表 §2.3 ↗</a></div>'
        : '') +
      block(
        'external',
        '外部测量对照 · CSV',
        '<div class="lc-stack" data-lc="readings"></div>' +
          '<p>冻结预测不会读取这组数据。按场景绝对时间对齐，坐标原点与方向需一致。数据保存在本页，导出场景时一并保存。</p>' +
          '<label>读数来源<input maxlength="80" data-lc="ref-source" value="' +
          esc(state.source) +
          '" placeholder="仪器编号或数据出处"></label>' +
          '<label>数据类型<select data-lc="ref-kind"><option value="reference">参考或练习数据</option><option value="instrument" ' +
          (state.kind === 'instrument' ? 'selected' : '') +
          '>自行采集的实测值</option></select></label>' +
          '<div class="lc-pair">' +
          select('target', '跟踪物体', movable) +
          (chambers.length ? select('cell', '跟踪气室', chambers) : '') +
          '</div>' +
          '<label>位置插值<select data-lc="ref-interpolation"><option value="linear">线性</option><option value="hermite" ' +
          (state.interpolation === 'hermite' ? 'selected' : '') +
          '>位置与速度 · 三次 Hermite</option></select></label>' +
          '<label class="lc-check"><input type="checkbox" data-lc="ref-fitGravity" ' +
          (state.fitGravity ? 'checked' : '') +
          '>另用前半段高度估计重力，后半段验证</label>' +
          '<p>首列写 frame（步）或 t_s（秒），再选 x_m、y_m、z_m、pressure_kPa、stroke_m。时间递增，最多 720 行。</p>' +
          '<label>粘贴 CSV<textarea data-lc="ref-csv" spellcheck="false" rows="5" maxlength="65536" placeholder="frame,x_m&#10;…">' +
          esc(state.csv) +
          '</textarea></label>' +
          '<div class="le-tools"><label class="lr-file">选取文件<input data-lc="ref-file" type="file" accept=".csv,.txt,text/csv,text/plain"></label>' +
          btn('attach', '核对读数', 'lc-primary') +
          btn('detach', '移除读数') +
          '</div>' +
          '<p data-lc="ref-status" class="lc-old" role="status"></p>' +
          btn('refCsv', '导出测量误差 CSV'),
      )
    );
  }
  function comparisonChart(d) {
    const rows = d.series;
    if (!rows.length || !d.metrics.fast) return '';
    const keys = ['fast', 'half', 'primary'];
    const peak = Math.max(1e-8, ...rows.flatMap((r) => keys.map((k) => r.position[k] ?? 0)));
    const y = (v) => +(70 - (64 * v) / peak).toFixed(2);
    const x = (i) => +(6 + (262 * i) / Math.max(1, rows.length - 1)).toFixed(2);
    return (
      '<div class="lc-chart"><div class="lc-between"><span>平均位置差</span><span>峰值 ' +
      E.distance(peak) +
      '</span></div>' +
      '<svg viewBox="0 0 274 78" role="img" aria-label="快速、同步和加密路径的逐步位置误差"><path d="M6 6h262M6 38h262M6 70h262" stroke="#375064" stroke-dasharray="4 3"/>' +
      keys
        .map((k) => {
          const path = rows
            .map((r, i) =>
              r.position[k] == null
                ? ''
                : (!i || r.frame !== rows[i - 1].frame + 1 ? 'M' : 'L') +
                  x(i) +
                  ' ' +
                  y(r.position[k]),
            )
            .join(' ');
          return (
            '<path class="lr-' +
            k +
            '" fill="none" stroke="currentColor" stroke-width="1.65" d="' +
            path +
            '"/>'
          );
        })
        .join('') +
      '</svg><div class="lc-between"><span>' +
      rows[0].frame +
      '</span>' +
      keys.map(tag).join('') +
      '<span>' +
      rows.at(-1).frame +
      ' 步</span></div></div>'
    );
  }
  function preferred(d) {
    const items = d.bursts;
    return (
      items.find(
        (b) =>
          b.times.fast &&
          b.times.fast.length !== b.times.actual.length &&
          b.times.actual.length >= 2,
      ) ||
      items.find((b) => b.changed && b.times.actual.length >= 2) ||
      items.find((b) => b.changed) ||
      items[0]
    );
  }
  function summary(d) {
    const keys = R.columns.filter((k) => d.metrics[k]);
    const b = d.first,
      z = preferred(d);
    let text =
      '<div class="lc-between"><strong>' +
      (d.metrics.fast ? '三路核对' : '同步预测') +
      '</strong><small>分辨率 ' +
      d.resolution +
      '</small></div>';
    if (!d.series.length) return text + '<p>运行后逐步核对。</p>';
    text += table(
      ['路径', '位置均差', '同一步匹配', '多报 / 漏报'],
      keys.map((k) => {
        const r = d.metrics[k];
        return [
          tag(k),
          E.distance(r.position),
          r.sameFrame + ' / ' + r.observed,
          r.missed + ' / ' + r.extra,
        ];
      }),
    );
    if (b) text += '<p>氢原子 ' + b.key + ' · 束缚计时首次不同</p>' + jump(b.frame, '查看能量');
    if (z)
      text +=
        '<p>对象 ' +
        z.pair +
        ' · ' +
        R.columns
          .filter((k) => z.times[k])
          .map((k) => tag(k) + ' ' + z.times[k].length)
          .join(' · ') +
        ' 次</p>' +
        jump(z.frame, '查看短接触');
    if (d.terminal.actual != null)
      text +=
        '<p>首次形成 H₂ 的步号</p><div class="lc-between">' +
        R.columns
          .filter((k) => d.terminal[k] !== undefined)
          .map((k) => tag(k) + ' ' + (d.terminal[k] ?? '—'))
          .join('') +
        '</div>';
    if (d.clipped || keys.some((k) => d.metrics[k].outside))
      text += '<p class="lc-old">有外推或未展示的原子对，展开查看范围。</p>';
    return text;
  }
  function details(d) {
    const keys = R.columns.filter((k) => d.metrics[k]);
    const z = d.bursts.find((o) => o.frame === d.through && o.changed) || preferred(d);
    const b = d.first || d.bonds.at(-1);
    const sample = d.series.find((x) => x.frame === z?.frame) || d.series.at(-1);
    let html = comparisonChart(d);
    if (sample) {
      html +=
        '<strong>第 ' +
        sample.frame +
        ' 步 · 宏观积分</strong>' +
        table(
          ['路径', '子步', '步长 ms', '反弹门槛 m/s'],
          R.columns
            .filter((k) => sample.steps[k])
            .map((k) => [
              tag(k),
              sample.steps[k],
              f((1000 * D.macro.dt) / sample.steps[k]),
              f(sample.threshold[k]),
            ]),
        );
      html +=
        '<p>刚体低速接触门槛取 4.5 × 子步秒数 × 重力大小，下限 10⁻⁶ m/s。球体专用求解器按接触方向计算。</p>';
    }
    if (z) {
      html +=
        '<strong class="lr-focus">对象 ' +
        z.pair +
        ' · 第 ' +
        z.frame +
        ' 步</strong><div class="lr-times">' +
        table(
          ['路径', '碰撞时刻 s', '接近 m/s', '冲量 N·s'],
          R.columns
            .filter((k) => z.times[k])
            .flatMap((k) =>
              z.times[k].length
                ? z.times[k].map((t) => [tag(k), t.seconds.toFixed(6), f(t.closing), f(t.normal)])
                : [[tag(k), '本步无', '—', '—']],
            ),
        ) +
        '</div>' +
        '<p>跨步会改变帧内计数。事件时间轴按同一对象、同类事件在 ±2 步内一一匹配。</p>';
      const others = d.bursts.filter((o) => o !== z);
      if (others.length)
        html +=
          '<div class="le-tools">' +
          others
            .slice(0, 6)
            .map((o) => jump(o.frame, '对象 ' + o.pair))
            .join('') +
          '</div>';
    }
    if (b) {
      const rules = D.binding;
      html +=
        '<strong class="lr-focus">氢原子 ' +
        b.key +
        ' · 第 ' +
        b.frame +
        ' 步</strong>' +
        table(
          ['路径', '核间距 Å', '能量 eV', '累计 fs'],
          R.columns
            .filter((k) => b[k])
            .map((k) => [tag(k), f(b[k].r, 6), f(b[k].energy, 6), f(b[k].time)]),
        ) +
        '<p>核间距小于 ' +
        rules.distance +
        ' Å 且相对能量低于 ' +
        rules.energy +
        ' eV，持续 ' +
        rules.duration +
        ' fs 才成键。条件中断，计时归零。</p>';
      if (d.terminal.actual != null) html += jump(d.terminal.actual, '回到形成 H₂');
      html +=
        '<p>RBF-72-X 训练范围 ' +
        d.training.domain.join('–') +
        ' Å。' +
        (d.clipped ? '每步按计时及间距展示前八对。' : '') +
        keys.map((k) => tag(k) + '外推 ' + d.metrics[k].outside + ' 对次').join('，') +
        '。</p>';
    }
    html +=
      table(
        ['平均绝对误差', '宏观时差 ms', '微观时差 fs'],
        keys.map((k) => [
          tag(k),
          d.metrics[k].secondsMAE == null ? '—' : f(1000 * d.metrics[k].secondsMAE),
          f(d.metrics[k].fsMAE),
        ]),
      ) +
      '<p>时差只统计已匹配事件。快速路径用 RBF-40 和较少子步，同步路径用 RBF-72-X 和主模拟的积分设置。加密路径仅将宏观子步请求翻倍。三路共享拟合参数和成键判据。</p>';
    return html;
  }
  const fallLabel = (m) =>
    m &&
    m.kind === 'reference' &&
    [1, 2].includes(m.target) &&
    m.source === LiveFreeFall.record(m.target).source;
  function residuals(channel) {
    const rows = channel.samples.filter((s) => s.status === 'ok');
    if (!rows.length) return '';
    const peak = Math.max(
      1e-12,
      ...rows.flatMap((s) => [
        Math.abs(s.predicted - s.measured),
        Math.abs(s.simulated - s.measured),
      ]),
    );
    const left = rows[0].seconds,
      span = rows.at(-1).seconds - left;
    const X = (t) => +(span ? 6 + (262 * (t - left)) / span : 137).toFixed(2);
    const Y = (v) => +(37 - (30 * v) / peak).toFixed(2);
    const lines = ['predicted', 'simulated'].map((key, j) => {
      const color = ['#c5a0ff', '#5ce5c8'][j];
      const markers = rows
        .map(
          (s) =>
            '<circle cx="' +
            X(s.seconds) +
            '" cy="' +
            Y(s[key] - s.measured) +
            '" r="' +
            (j ? 1.7 : 3) +
            '" fill="' +
            color +
            '"><title>' +
            f(s.seconds, 6) +
            ' s · ' +
            f(s[key] - s.measured, 6) +
            ' ' +
            channel.unit +
            '</title></circle>',
        )
        .join('');
      return '<g>' + markers + '</g>';
    });
    return (
      '<div class="lc-chart"><div class="lc-between"><span>± ' +
      f(peak) +
      ' ' +
      channel.unit +
      '</span><span style="color:#c5a0ff">预测 − 读数</span><span class="lc-green">模拟 − 读数</span></div>' +
      '<svg viewBox="0 0 274 78" role="img" aria-label="相对于外部读数的逐点偏差"><path stroke="#395067" stroke-dasharray="3 3" d="M6 7h262 M6 67h262"/><path stroke="#7591a2" d="M6 37h262"/>' +
      lines.join('') +
      '</svg><div class="lc-between"><span>' +
      f(left, 6) +
      ' s</span><span>0 为吻合</span><span>' +
      f(rows.at(-1).seconds, 6) +
      ' s</span></div></div>'
    );
  }
  function digest(m, esc) {
    if (!m) return '';
    const c = m.channels[0];
    const error = (x) => (!x ? '—' : c.unit === 'm' ? E.distance(x.mae) : f(x.mae) + ' kPa');
    return (
      '<div class="lr-digest"><div class="lc-between"><strong>外部对照 · ' +
      O.labels[c.key] +
      '</strong><small>' +
      c.used +
      ' / ' +
      m.total +
      ' 点</small></div>' +
      '<small>' +
      esc(m.source) +
      '</small>' +
      '<div class="lc-between"><span>平均绝对差</span><span>预测 ' +
      error(c.predicted) +
      '</span><span class="lc-green">模拟 ' +
      error(c.simulated) +
      '</span></div>' +
      residuals(c) +
      (m.channels.length > 1
        ? '<p>展开下方对照，可查全部 ' + m.channels.length + ' 个观测量。</p>'
        : '') +
      '</div>'
    );
  }
  function readings(m, esc) {
    if (!m) return '';
    return (
      '<strong>' +
      esc(m.source) +
      ' · ' +
      (m.kind === 'instrument' ? '自报实测' : '参考记录') +
      '</strong>' +
      (fallLabel(m)
        ? '<p>样例数据按十次独立释放处理，z = 1.2 m − 下落距离。仪器标尺分度 1 cm，计时分度 1 ms。毫米级差异需结合测量分辨率判断。场景内金色刻度表示已核对的高度，青色短线表示对应模拟高度。</p>'
        : '') +
      m.channels
        .map((c) => {
          const x = c.predicted;
          const v = c.samples
            .filter((r) => r.status !== 'ok')
            .reduce((a, r) => {
              a[r.status] = (a[r.status] || 0) + 1;
              return a;
            }, {});
          return (
            '<div class="lc-instrument"><strong>' +
            O.labels[c.key] +
            ' · ' +
            c.unit +
            '</strong><p>已用 ' +
            c.used +
            ' / ' +
            m.total +
            ' 点 · 插值 ' +
            c.interpolated +
            ' 点</p>' +
            (Object.keys(v).length
              ? '<p>' +
                Object.entries(v)
                  .map(([k, n]) => O.reasons[k] + ' ' + n + ' 点')
                  .join('，') +
                '</p>'
              : '') +
            (x
              ? table(
                  ['相对读数', 'MAE', 'RMSE', '平均偏差'],
                  [
                    ['预测', x],
                    ['主模拟', c.simulated],
                  ].map(([title, s]) => [title, f(s.mae), f(s.rmse), f(s.bias)]),
                ) +
                '<p>预测最大绝对差 ' +
                f(x.peak) +
                ' ' +
                c.unit +
                '，出现于 ' +
                f(x.at, 8) +
                ' 步。</p>' +
                jump(Math.ceil(x.at), '查看邻近状态') +
                '<div class="lr-times">' +
                table(
                  ['秒', '外部读数', '预测', '主模拟'],
                  c.samples
                    .filter((s) => s.status === 'ok')
                    .slice(-24)
                    .map((s) => [
                      '<button type="button" data-revisit="' +
                        Math.ceil(s.frame) +
                        '" title="定位到相邻的下一整步">' +
                        f(s.seconds, 5) +
                        '</button>',
                      f(s.measured, 6),
                      f(s.predicted, 6),
                      f(s.simulated, 6),
                    ]),
                ) +
                '</div><small>点秒数回看相邻整步。显示最近 24 条，完整数据可导出。</small>'
              : '') +
            '</div>'
          );
        })
        .join('') +
      '<small>偏差为计算值减读数。位置使用' +
      (m.interpolation === 'hermite' ? '三次 Hermite' : '线性') +
      ' 插值。跨编辑、跨碰撞的位置与跨取样的压强跳变会跳过。来源由使用者填写。</small>'
    );
  }
  function mount({
    q,
    bind,
    esc,
    pref,
    page,
    calc,
    getRun,
    recalc,
    output,
    seek,
    busy,
    tryGravity,
  }) {
    const exported = (file, data) =>
      output('world-lab.' + file + '.csv', data, 'text/csv;charset=utf-8');
    const value = (k) => q('ref-' + k)?.value;
    const draft = () =>
      (pref.external = {
        source: value('source'),
        kind: value('kind'),
        interpolation: value('interpolation'),
        fitGravity: q('ref-fitGravity').checked,
        csv: value('csv'),
        target: +value('target'),
        cell: +value('cell') || null,
      });
    for (const k of ['source', 'kind', 'csv', 'target', 'cell', 'interpolation', 'fitGravity'])
      if (q('ref-' + k)) q('ref-' + k).oninput = draft;
    const status = (s) => (q('ref-status').textContent = s);
    const file = q('ref-file');
    file.onchange = async () => {
      const item = file.files?.[0];
      if (!item) return;
      try {
        if (item.size > O.maxBytes) throw Error('文件大于 64 KiB。');
        const csv = await item.text();
        if (!file.isConnected || file.files?.[0] !== item) return;
        const p = O.parse(csv);
        q('ref-csv').value = csv;
        draft();
        status('读到 ' + p.rows.length + ' 行。填写来源后点「核对读数」。');
      } catch (e) {
        status(e.message);
      } finally {
        file.value = '';
      }
    };
    for (const [button, id] of [
      ['ref-first', 1],
      ['ref-second', 2],
    ])
      bind(button, () => {
        const record = O.bind(LiveFreeFall.record(id), getRun().seed);
        for (const [key, value] of Object.entries(record)) {
          const input = q('ref-' + key);
          if (key === 'fitGravity') input.checked = value;
          else input.value = value;
        }
        page.chain.external = record;
        draft();
        status('已切换对照读数，保持当前世界和冻结轨迹。');
        recalc();
      });
    bind('tryGravity', () => tryGravity(calc().external.gravity.estimated));
    bind('attach', () => {
      try {
        const x = O.bind(draft(), getRun().seed);
        page.chain.external = x;
        status('已保存读数。之后的实验步骤会继续核对。');
        recalc();
      } catch (e) {
        status(e.message);
      }
    });
    bind('detach', () => {
      delete page.chain.external;
      delete pref.external;
      q('ref-fitGravity').checked = false;
      q('ref-csv').value = '';
      q('ref-source').value = '';
      status('本页已移除读数。');
      recalc();
    });
    bind('refCsv', () => exported('observations', O.csv(calc().external)));
    bind('stepsCsv', () => exported('resolution', R.csv(calc().diagnostics)));
    bind('bondCsv', () => exported('binding', R.csv(calc().diagnostics, true)));
    for (const k of ['digest', 'resolutionTable', 'readings'])
      q(k).onclick = (e) => {
        const b = e.target.closest('[data-revisit]');
        if (!b || busy()) return;
        if (k === 'digest' || k === 'resolutionTable') {
          pref.opened.detail = true;
          pref.focusDetail = true;
        } else pref.opened.external = true;
        seek(+b.dataset.revisit);
      };
    const paint = (m) => {
      const d = m.diagnostics;
      q('diagnostic').hidden = !d;
      if (d) {
        q('digest').innerHTML = summary(d);
        q('bondCsv').hidden = !d.bonds.length;
        if (q('detail').open) {
          q('resolutionTable').innerHTML = details(d);
          if (pref.focusDetail) {
            pref.focusDetail = false;
            const section = q('resolutionTable');
            requestAnimationFrame(() => {
              if (!section.isConnected) return;
              (section.querySelector('.lr-focus') || section).scrollIntoView({ block: 'nearest' });
            });
          }
        }
      }
      const g = m.external?.gravity,
        c = page.chain;
      q('estimate').hidden = !g;
      if (g) {
        q('suggestion').innerHTML =
          '<strong>自由落体 · 估计重力</strong><p>' +
          esc(O.gravityNote(g)) +
          '</p>' +
          (g.reason
            ? ''
            : '<p>固定初始高度和竖直速度。当前 g = ' +
              f(g.baseline, 6) +
              ' m/s²，参数保持不变。</p>');
        q('tryGravity').hidden =
          !!g.reason || g.estimated === g.baseline || !!c.recent || c.changes.length > 0;
        q('tryGravity').disabled = busy();
      }
      q('ref-digest').hidden = !m.external;
      q('ref-digest').innerHTML = digest(m.external, esc);
      q('detach').hidden = q('refCsv').hidden = !m.external;
      if (q('external').open) q('readings').innerHTML = readings(m.external, esc);
    };
    for (const k of ['detail', 'external'])
      q(k).addEventListener('toggle', () => {
        const m = calc();
        if (m && q(k).open) paint(m);
      });
    return paint;
  }
  return { forms, settings, explain, mount };
})();
