'use strict';
// Curves are instrument samples. The prediction is fixed before integration
// and the measured line grows only as the solver publishes observations.
function createTransferPanel(root, escape) {
  const IO = LiveProtocolIO,
    n = IO.fmt;
  let chartData = [];
  const precise = (v, x) =>
    v.law?.order === 4 && Number.isFinite(x) ? String(+x.toPrecision(10)) : n(x);
  let sweepRows = [];
  function grid(s) {
    sweepRows = s.rows;
    const label = (x) => (Number.isFinite(x) ? String(Number(x.toPrecision(5))) : '—');
    return (
      '<section class="wt-card wt-schedule wt-batch"><b>跨物质定载盲测</b><p>' +
      escape(IO.sweepLine(s)) +
      '</p>' +
      '<div class="wt-scroll"><table><caption>载荷 · ' +
      escape(s.rows[0].unit) +
      '　间距与偏差 · Å</caption>' +
      '<thead><tr><th>物质</th><th>载荷</th><th>预测</th><th>模拟</th><th>三项偏差</th><th>当前偏差</th><th>复核</th></tr></thead><tbody>' +
      s.rows
        .map(
          (r, i) =>
            '<tr data-status="' +
            (r.matched ? '复算通过' : '原时序') +
            '">' +
            [
              r.material,
              label(r.load),
              label(r.signal?.forecast),
              label(r.observed),
              label(r.signal?.reference?.error),
              label(r.signal?.error),
            ]
              .map((x) => '<td>' + escape(x) + '</td>')
              .join('') +
            '<td>' +
            (r.signal
              ? '<button class="wp-inline" data-point="' +
                i +
                '" aria-expanded="false" aria-label="查看 ' +
                escape(r.material) +
                ' ' +
                r.load +
                ' 的预测曲线">' +
                (r.matched ? '查看' : '超差') +
                '</button>'
              : '无预测') +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table></div><p>每行只读 A 与本组基线。点击查看曲线，主场景保留最后一行。</p><div class="wt-detail"></div></section>'
    );
  }
  root.addEventListener('click', (event) => {
    const button = event.target.closest('[data-point]');
    if (!button) return;
    const point = sweepRows[+button.dataset.point],
      section = button.closest('.wt-batch');
    if (!point || !section) return;
    const box = section.querySelector('.wt-detail'),
      open = button.getAttribute('aria-expanded') !== 'true';
    if (box.firstChild) chartData.pop();
    for (const item of section.querySelectorAll('[data-point]'))
      item.setAttribute('aria-expanded', item === button && open);
    box.innerHTML = open ? '<p>' + escape(point.question) + '</p>' + card(point.signal) : '';
    if (open) box.scrollIntoView({ block: 'nearest' });
  });
  // Both errors use a common logarithmic axis so that an improvement by
  // orders of magnitude stays visible without rescaling either series.
  function errors(v, measured, x, index) {
    const ref = v.reference;
    if (!ref || !measured.length) return '';
    const floor = 1e-8;
    const residual = (trace) =>
      measured.map((a, i) =>
        Number.isFinite(a) && Number.isFinite(trace[i]) ? Math.abs(a - trace[i]) : null,
      );
    const old = residual(ref.trace),
      fresh = residual(v.trace);
    const top = Math.ceil(Math.log10(Math.max(v.tolerance, ...old, ...fresh, 1e-6)));
    const y = (r) => +(82 - ((Math.log10(Math.max(floor, r)) + 8) * 70) / (top + 8)).toFixed(2);
    const line = (data, color) => {
      let gap = true;
      const d = data
        .map((r, i) => {
          if (r === null) {
            gap = true;
            return '';
          }
          const s = (gap ? 'M' : 'L') + x(i) + ' ' + y(r);
          gap = false;
          return s;
        })
        .join(' ');
      return '<path d="' + d + '" stroke="' + color + '" stroke-width="2" fill="none"/>';
    };
    const grid = [top, Math.round((top - 8) / 2), -8]
      .map(
        (p) =>
          '<text x="54" text-anchor="end" y="' +
          (y(10 ** p) + 4) +
          '">' +
          (p === -8 ? '≤' : '') +
          '1e' +
          p +
          '</text><path d="M62 ' +
          y(10 ** p) +
          ' H577" stroke="#395062"/>',
      )
      .join('');
    const last = (a) => (a.at(-1) === null ? '—' : n(a.at(-1)));
    return (
      '<div class="wt-errors"><div class="wt-key"><span>三项 ' +
      last(old) +
      '</span><span>含电子响应 ' +
      last(fresh) +
      '</span><span>绝对误差 · Å</span></div>' +
      '<svg class="wt-trace" role="img" aria-label="同载荷两模型逐步绝对误差，对数纵轴" viewBox="0 0 600 96" preserveAspectRatio="none">' +
      grid +
      '<path d="M62 ' +
      y(v.tolerance) +
      ' H577" stroke="#f39cab" stroke-dasharray="4 4"/>' +
      line(old, '#ffcb92') +
      line(fresh, '#8de7d0') +
      '<path class="wt-tick" d="M' +
      x(index) +
      ' 7 V86" stroke="#dce9f5" opacity=".72"/></svg>' +
      '<small>同载荷 · 对数刻度　虚线为容差 ' +
      n(v.tolerance) +
      ' Å</small></div>'
    );
  }
  function plot(v, live) {
    const before = v.trace,
      measured = v.actual || [];
    if (!before || before.length < 2) return '';
    const final = v.finalTrace || [];
    const full = [...before, ...measured, ...final].filter(Number.isFinite);
    if (!full.length) return '';
    const low = Math.min(...full),
      hi = Math.max(...full);
    const height = hi - low || 1;
    const x = (j) => +(62 + (515 * j) / (before.length - 1)).toFixed(2);
    const y = (a) => +(96 - ((a - low) / height) * 82).toFixed(2);
    function path(arr, color, dash) {
      let gap = true;
      const d = arr
        .map((value, j) => {
          if (!Number.isFinite(value)) {
            gap = true;
            return '';
          }
          const line = (gap ? 'M' : 'L') + x(j) + ' ' + y(value);
          gap = false;
          return line;
        })
        .join(' ');
      return (
        '<path d="' +
        d +
        '" stroke="' +
        color +
        '" fill="none" stroke-width="2.4" ' +
        (dash ? 'stroke-dasharray="6 5"' : '') +
        '/>'
      );
    }
    const index = live
      ? Math.max(0, measured.length - 1)
      : (v.first?.step ?? v.worst?.step ?? before.length - 1);
    const id = live ? -1 : chartData.push({ v, x }) - 1;
    const labels = [hi, low + height / 2, low]
      .map(
        (z) =>
          '<text x="54" text-anchor="end" y="' +
          (y(z) + 4) +
          '">' +
          Number(z.toPrecision(4)) +
          '</text>' +
          '<path d="M62 ' +
          y(z) +
          ' H577" stroke="#395062" fill="none" stroke-dasharray="3 3"/>',
      )
      .join('');
    return (
      '<div class="wt-plot" data-series="' +
      id +
      '"><div class="wt-key"><span>┄ 历史预测</span><span>━ ' +
      (live ? '实时模拟' : '迁移实算') +
      '</span>' +
      (final.length ? '<span style="color:#adbdff">━ 校正后</span>' : '') +
      '<span>' +
      escape((v.channel || v.key) + ' · ' + (v.unit || '')) +
      '</span></div>' +
      '<svg class="wt-trace" role="img" aria-label="历史预测与模拟读数对照" viewBox="0 0 600 123" preserveAspectRatio="none">' +
      labels +
      path(measured, '#76e8cf') +
      path(final, '#adbdff') +
      path(before, '#f5bd78', true) +
      '<path class="wt-tick" d="M' +
      x(index) +
      ' 7 V100" stroke="#dce9f5" opacity=".72"/>' +
      '<text x="62" y="115">0</text><text text-anchor="end" x="578" y="115">' +
      n((before.length - 1) * v.dt) +
      ' ' +
      v.timeUnit +
      '</text></svg>' +
      errors(v, measured, x, index) +
      (live
        ? ''
        : '<input aria-label="逐步核对预测和实算" type="range" min="0" max="' +
          (before.length - 1) +
          '" step="1" value="' +
          index +
          '">') +
      '<div class="wt-cursor">' +
      cursor(v, index) +
      '</div></div>'
    );
  }
  function cursor(v, i) {
    const value = v.actual?.[i],
      p = v.trace[i],
      unit = v.unit || '';
    return (
      '第 ' +
      i +
      ' 步　预测 ' +
      precise(v, p) +
      '　实算 ' +
      precise(v, value) +
      '　差 ' +
      (Number.isFinite(value) ? n(value - p) : '—') +
      (v.reference && Number.isFinite(value)
        ? '　三项偏差 ' + n(value - v.reference.trace[i])
        : '') +
      (v.finalTrace ? '　校正后 ' + n(v.finalTrace[i]) : '') +
      ' ' +
      escape(unit)
    );
  }
  root.addEventListener('input', (event) => {
    const box = event.target.closest('.wt-plot');
    if (!box) return;
    const data = chartData[+box.dataset.series];
    if (!data) return;
    const j = +event.target.value;
    box
      .querySelectorAll('.wt-tick')
      .forEach((el, i) => el.setAttribute('d', 'M' + data.x(j) + (i ? ' 7 V86' : ' 7 V100')));
    box.querySelector('.wt-cursor').innerHTML = cursor(data.v, j);
  });
  function tile(label, value) {
    return '<div><small>' + escape(label) + '</small><b>' + escape(String(value)) + '</b></div>';
  }
  function card(v, live = false, final = null) {
    const source = v.sources.map((s) => s.source).join('、');
    const val = live ? v.actual?.at(-1) : v.observed;
    const value = Number.isFinite(val) ? precise(v, val) : live ? '计算中' : '缺测';
    const result = live
      ? '—'
      : Number.isFinite(final)
        ? n(final)
        : v.correction?.accepted
          ? n(v.correction.observed)
          : v.verified
            ? value
            : '未达标';
    return (
      '<section class="wt-card"><div class="wt-route"><strong>' +
      escape(source) +
      '</strong><i>→</i><strong>' +
      escape(v.destination) +
      '</strong></div>' +
      '<div class="wt-values">' +
      tile((v.fixed ? '基线' : '目标') + ' · ' + (v.unit || ''), n(v.fixed ? v.origin : v.target)) +
      tile('事先预测', precise(v, v.forecast)) +
      tile(live ? '当前实算' : v.fixed ? '定载实算' : '首次迁移实算', value) +
      tile(
        v.fixed ? '绝对误差' : '最终通过',
        v.fixed ? (!live && Number.isFinite(v.error) ? n(Math.abs(v.error)) : '—') : result,
      ) +
      '</div>' +
      plot(v, live) +
      (v.law ? '<p class="wt-calibration">' + escape(IO.fitLine(v)) + '</p>' : '') +
      (live
        ? '<p>' + escape(v.method + ' · 试用 ' + IO.inputs(v) + '，等待测量') + '</p>'
        : '<p>' +
          escape(v.reason) +
          (v.correction ? '。' + escape(IO.adjustedLine(v) + v.correction.text) : '') +
          '</p>' +
          '<details><summary>查看来源、首次超差与校正</summary>' +
          IO.transferLines(v)
            .map((t) => '<p>' + escape(t) + '</p>')
            .join('') +
          '</details>') +
      '</section>'
    );
  }
  const output = (report, selected) => {
    chartData = [];
    sweepRows = [];
    const all = IO.transfers(report);
    const final = selected === report.stages.length - 1 || selected === report.resolved;
    const current = all.filter((t) => t.stage === selected + 1 || final);
    let html = '';
    if (report.sweep) html += grid(report.sweep);
    if (report.balances) {
      const checks = IO.physicalChecks(report);
      const frames = report.balances.reduce((n, x) => n + x.frames, 0);
      html +=
        '<details class="wt-provenance wt-balance"><summary>独立物理核对 · ' +
        escape(report.balances[0].tag) +
        ' · 主实验 ' +
        frames +
        ' 步 · ' +
        checks.length +
        ' 项通过</summary>' +
        '<p>从零复算，按每步位置和速度核对。归一化容差 1e-7。</p>' +
        checks.map((v) => '<p>' + escape(IO.balanceLine(v)) + '</p>').join('') +
        '</details>';
    }
    if (report.probe?.baseline)
      html +=
        '<p class="wt-readout">' +
        escape(
          '基线 ' +
            n(report.probe.origin) +
            ' ' +
            report.probe.unit +
            ' · ' +
            n(report.probe.baseline.value) +
            ' Å　→　固定 ' +
            n(report.probe.input) +
            ' ' +
            report.probe.unit +
            ' · 无间距目标',
        ) +
        '</p>';
    if (report.training) {
      const train = report.training;
      const pair = report.comparison;
      const trial = (name, t) => name + ' ' + t.trials + ' 组' + (t.verified ? '' : '（未通过）');
      html +=
        '<details class="wt-provenance"><summary>来源 ' +
        train.samples +
        ' 组样本　·　' +
        trial('独立', pair.cold) +
        '　→　' +
        trial(pair.assisted ? '参考历史' : '未采用历史', pair.warm) +
        '</summary><p>' +
        escape(train.source.question) +
        '</p>' +
        '<p>' +
        escape(IO.describeComparison(pair)) +
        '独立对照未参与学习。</p>' +
        train.source.steps
          .map(
            (s) =>
              '<p>' +
              escape(
                s.title +
                  ' · ' +
                  IO.status[s.status] +
                  ' · ' +
                  s.readings.map((c) => c.name + ' ' + n(c.final) + ' ' + c.unit).join('，'),
              ) +
              '</p>',
          )
          .join('') +
        '<p>来源试算 ' +
        train.source.frames +
        ' 步，单独统计。两组目标实验从相同的初态开始。</p></details>';
      if (!all.length)
        html +=
          '<p class="wp-warning">' +
          (report.learning.proposals.length
            ? '装置相同，本轮使用同类历史拟合。'
            : '没有采用跨实验提议。检查是否需要优化，或来源是否具备足够的兼容读数。') +
          '</p>';
    }
    const plans = IO.schedules(report);
    if (plans.length) {
      const num = (x) => String(Number(x.toPrecision(4)));
      const schedule = report.replan?.schedule || report.backtracks.at(-1).schedule;
      html +=
        '<section class="wt-card wt-schedule"><b>驱动时序 · ' +
        plans.length +
        ' 种</b><p>' +
        escape(schedule.reason) +
        '</p>' +
        '<div class="wt-scroll"><table><caption>按实算响应估计各轴需求 · ' +
        escape(plans[0].unit) +
        '</caption><thead><tr><th>顺序</th><th>脉宽</th><th>X</th><th>Y</th><th>Z</th><th>峰值</th><th>状态</th></tr></thead><tbody>' +
        plans
          .map(
            (s) =>
              '<tr data-status="' +
              escape(s.label) +
              '">' +
              [
                s.order,
                num(s.duration) + ' ' + s.timeUnit,
                num(s.x),
                num(s.y),
                num(s.z),
                num(100 * s.peakRatio) + '%',
                s.label,
              ]
                .map((k) => '<td>' + escape(k) + '</td>')
                .join('') +
              '</tr>',
          )
          .join('') +
        '</tbody></table></div><p>峰值按装置上限计。候选行只做估算，执行过的分支可核对实际轨迹。</p></section>';
    }
    if (report.replan)
      html +=
        '<details class="wt-replan"><summary>' +
        escape(
          report.replan.previous +
            ' → ' +
            report.replan.replacement +
            (plans.length ? ' · 已重排驱动' : ' · 已重建设备'),
        ) +
        '</summary><p>' +
        escape(IO.redesign(report)) +
        '</p>' +
        report.replan.evidence.map((l) => '<p>' + escape(l) + '</p>').join('') +
        '</details>';
    for (const v of current) {
      const s = report.stages[v.stage - 1];
      if (report.replan?.transfers.flatMap(IO.channels).includes(v)) {
        html +=
          '<details><summary>' +
          (plans.length ? '原时序 · ' + escape(v.channel) + ' 的预测与实算' : '换装前的历史提议') +
          '</summary>' +
          card(v) +
          '</details>';
      } else html += card(v, false, s?.verified ? s.selected?.readings[v.key]?.value : null);
    }
    return html;
  };
  return { card, output };
}
