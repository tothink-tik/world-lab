'use strict';
// Curves are instrument samples. The prediction is fixed before integration
// and the measured line grows only as the solver publishes observations.
function createTransferPanel(root, escape) {
  const IO = LiveProtocolIO,
    n = IO.fmt;
  let chartData = [];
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
      n(p) +
      '　实算 ' +
      n(value) +
      '　差 ' +
      (Number.isFinite(value) ? n(value - p) : '—') +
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
    box.querySelector('.wt-tick').setAttribute('d', 'M' + data.x(j) + ' 7 V100');
    box.querySelector('.wt-cursor').innerHTML = cursor(data.v, j);
  });
  function tile(label, value) {
    return '<div><small>' + escape(label) + '</small><b>' + escape(String(value)) + '</b></div>';
  }
  function card(v, live = false, final = null) {
    const source = v.sources.map((s) => s.source).join('、');
    const val = live ? v.actual?.at(-1) : v.observed;
    const value = Number.isFinite(val) ? n(val) : live ? '计算中' : '缺测';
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
      tile('事先预测', n(v.forecast)) +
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
    const all = IO.transfers(report);
    const final = selected === report.stages.length - 1 || selected === report.resolved;
    const current = all.filter((t) => t.stage === selected + 1 || final);
    let html = '';
    if (report.probe?.baseline)
      html +=
        '<p class="wt-readout">' +
        escape(
          '基线 ' +
            n(report.probe.origin) +
            ' eV/Å · ' +
            n(report.probe.baseline.value) +
            ' Å　→　固定 ' +
            n(report.probe.input) +
            ' eV/Å · 无间距目标',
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
    if (report.replan)
      html +=
        '<details class="wt-replan"><summary>' +
        escape(report.replan.previous + ' → ' + report.replan.replacement + ' · 已重建设备') +
        '</summary><p>' +
        escape(IO.redesign(report)) +
        '</p>' +
        report.replan.evidence.map((l) => '<p>' + escape(l) + '</p>').join('') +
        '</details>';
    for (const v of current) {
      const s = report.stages[v.stage - 1];
      if (report.replan?.transfers.includes(v)) {
        html += '<details><summary>换装前的历史提议</summary>' + card(v) + '</details>';
      } else html += card(v, false, s?.verified ? s.selected?.readings[v.key]?.value : null);
    }
    return html;
  };
  return { card, output };
}
