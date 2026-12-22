'use strict';
function renderReality(el, p, safe, download, compact = false) {
  if (!p || !el) return;
  const R = RealityScale;
  const notes = R.steps(p);
  const focused = Number(el.querySelector('[data-rs-step][aria-pressed="true"]')?.dataset.rsStep);
  const start = focused || p.level;
  const steps = R.levels
    .slice(1)
    .map(
      (label, j) =>
        `<li><button data-rs-step="${j + 1}" aria-pressed="${start === j + 1}" ${p.level === j + 1 ? 'aria-current="step"' : ''}><span>0${j + 1}</span>${label}</button></li>`,
    )
    .join('');
  const detail = (name, text) => `<div><dt>${name}</dt><dd>${safe(text)}</dd></div>`;
  el.innerHTML = `<section class="rs-box ${!p.level ? 'rs-unknown' : ''}">
   <div class="rs-title"><b>现实观察与用途</b><span>${safe(p.scale)}</span></div>
   <h3>${safe(p.name)}</h3>
   ${p.level ? `<ol class="rs-path" aria-label="查看不同尺度的用途">${steps}</ol><p class="rs-stage" aria-live="polite"></p>` : ''}
   <p class="rs-id">${safe(p.identity)}</p>
   <dl>${detail('直接观察', p.direct)}${detail('仪器与读数', p.instrument)}${detail('当前可用', p.use)}${detail('应用边界', p.limit)}${detail('下一步', p.next)}</dl>
   <div class="rs-links">${p.refs.map((k) => `<a target="_blank" rel="noopener noreferrer" href="${safe(R.sources[k][1])}">${safe(R.sources[k][0])} ↗</a>`).join('')}</div>
   ${compact ? '' : `<div class="rs-bottom">${p.caseId ? '<button data-rs-link>查看对应示例 →</button>' : ''}<button data-rs-md>导出层级说明</button></div>`}</section>`;
  if (p.level) {
    const controls = el.querySelectorAll('[data-rs-step]');
    function focus(level) {
      controls.forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.rsStep === level)));
      el.querySelector('.rs-stage').textContent =
        (level === p.level ? '当前尺度 · ' : level > p.level ? '延伸用途 · ' : '基础依据 · ') +
        notes[level - 1];
    }
    controls.forEach((b) => (b.onclick = () => focus(+b.dataset.rsStep)));
    focus(start);
  }
  const launch = el.querySelector('[data-rs-link]'),
    save = el.querySelector('[data-rs-md]');
  if (launch)
    launch.onclick = () =>
      document.dispatchEvent(new CustomEvent('open-case', { detail: p.caseId }));
  if (save)
    save.onclick = () =>
      download(
        'world-lab.reality.md',
        '# World Lab · 现实观察与用途\n\n' + R.markdown(p) + '\n',
        'text/markdown;charset=utf-8',
      );
}
function createCaseView({ safe, icon, downloadable, toast }) {
  const C = Casebook,
    R = RealityScale,
    $ = (id) => document.getElementById(id),
    el = $('evidence'),
    f = C.fmt;
  const groups = { P: '物理', C: '化学', A: 'AI 留出', X: '组合扫描' };
  const values = {},
    series = new Map();
  let active = 'C02';
  function choose(id) {
    active = C.list.some((c) => c.id === id) ? id : 'C02';
  }
  function pick(id) {
    choose(id);
    show();
    window.scrollTo(0, 0);
  }
  const cases = (k) => C.list.filter((t) => t.id[0] === k);
  function lineData(c, r) {
    if (r.trajectory)
      return {
        data: r.trajectory,
        xname: '时间 / fs',
        yname: '核间距 / Å',
        marker: [40, r.value],
        cutoff: 1.9,
        caption: '阴影为末段 8 fs，横虚线为距离上限。还需要检查相对能量。',
      };
    if (r.scan) {
      const data = C.grid().filter(
        (p) => p.n === r.scan.n && p.v === r.scan.v && p.ratio === r.scan.ratio,
      );
      return {
        data: data.map((p) => [p.water, p.dissolved]),
        xname: '水量 / kg',
        yname: '溶解量 / mmol',
        marker: [r.scan.water, r.value],
        caption: '固定本组初始条件，仅比较五种水量。',
      };
    }
    const q = c.control,
      ai = !!r.training;
    if (ai)
      return {
        data: C.holdout().map((t) => [t.x, t.fields[c.id === 'A01' ? 0 : 1].error]),
        xname: '留出温度 / K',
        yname: '预测相对差 / %',
        marker: [r.x, r.percent],
        cutoff: 0,
        caption: '每个点均来自一次重新拟合。虚线表示预测与表值一致。',
      };
    if (!series.has(c.id)) {
      const count = Math.min(100, Math.round((q.max - q.min) / q.step));
      const xs = Array.from({ length: count + 1 }, (_, i) =>
        Math.min(
          q.max,
          Math.max(q.min, Number((q.min + ((q.max - q.min) * i) / count).toPrecision(11))),
        ),
      );
      if (c.id === 'C06') xs.push(Hydrogen.EQUILIBRIUM);
      series.set(
        c.id,
        xs.sort((a, b) => a - b).map((x) => [x, C.solve(c.id, x).value]),
      );
    }
    const data = series.get(c.id);
    return {
      data,
      marker: [r.x, r.value],
      xname: q.name + (q.unit ? ' / ' + q.unit : ''),
      yname: c.metric + (c.unit ? ' / ' + c.unit : ''),
      caption:
        r.ref != null
          ? '橙色菱形是对应的参考值，重合时可查看下方差值。'
          : '曲线只改变上方一个输入，其余条件固定。',
      ref: r.ref,
    };
  }
  function chart(d) {
    const { data, marker, ref, cutoff } = d;
    const minX = data[0][0],
      maxX = data.at(-1)[0],
      ys = data.map((t) => t[1]).concat(marker[1]);
    if (ref != null) ys.push(ref);
    if (cutoff != null) ys.push(cutoff);
    const min = Math.min(...ys),
      max = Math.max(...ys),
      span = max - min || 1;
    const xx = (x) => 86 + (494 * (x - minX)) / (maxX - minX),
      yy = (y) => 173 - (138 * (y - min)) / span;
    const x = xx(marker[0]),
      y = yy(marker[1]);
    const coords = data.map(([a, b]) => `${xx(a)},${yy(b)}`).join(' ');
    return `<div class="cv-chart"><div><b>${safe(d.yname)}</b><span>${safe(d.xname)}</span></div>
      <svg viewBox="0 0 610 212" role="img" aria-label="${safe(d.yname + ' 随 ' + d.xname + ' 变化')}">
      ${d.xname === '时间 / fs' ? `<rect x="${xx(32)}" y="20" width="${xx(40) - xx(32)}" height="155" fill="#edaf4430"/>` : ''}
      ${[0, 0.5, 1].map((n) => `<path d="M86 ${173 - n * 138}H580" stroke="#36526a" stroke-dasharray="3 4"/><text x="78" y="${177 - n * 138}" text-anchor="end">${f(min + span * n, 4)}</text><text x="${86 + 494 * n}" y="197" text-anchor="middle">${f(minX + (maxX - minX) * n, 5)}</text>`).join('')}
      ${cutoff != null ? `<path d="M86 ${yy(cutoff)}H580" stroke="#ffca83" stroke-dasharray="6 4"/>` : ''}
      <polygon points="86,173 ${coords} 580,173" fill="#40cebe20"/>
      <polyline points="${coords}" fill="none" stroke="#56daca" stroke-width="2.5" stroke-linejoin="round"/>
      ${data.length <= 16 ? data.map(([a, b]) => `<circle cx="${xx(a)}" cy="${yy(b)}" r="3.4" fill="#9befde"><title>${f(a)} → ${f(b)}</title></circle>`).join('') : ''}
      <path d="M${x} 17V175" stroke="#b8d7ef" stroke-dasharray="3 4"/><circle cx="${x}" cy="${y}" r="5" fill="#59dbc9" stroke="#fff" stroke-width="2"/>
      ${ref != null ? `<path d="M${x} ${yy(ref) - 8}l8 8-8 8-8-8z" fill="none" stroke="#ffbd60" stroke-width="2.5"/>` : ''}
      <text x="${Math.max(148, Math.min(x, 534))}" y="14" text-anchor="middle">${f(marker[0])} → ${f(marker[1], 5)}</text></svg>
      <p>${safe(d.caption)}</p></div>`;
  }
  const stat = (title, value, unit = '') =>
    `<div><span>${safe(title)}</span><strong>${safe(value)}</strong><small>${safe(unit)}</small></div>`;
  function redraw() {
    const c = C.choice(active),
      r = C.solve(active, values[active]),
      q = c.control;
    $('cv-reading').textContent = `${f(r.x, 8)} ${q.unit}`;
    $('cv-range').value = q.values ? q.values.indexOf(r.x) : r.x;
    $('cv-range').setAttribute('aria-valuetext', $('cv-reading').textContent);
    let stats = stat(c.metric, f(r.value, 8), c.unit);
    if (r.ref != null)
      stats += stat(r.refLabel, f(r.ref, 8), c.unit) + stat('相对差', C.signed(r.percent), '%');
    else
      stats += r.observations
        .slice(0, 2)
        .map((a) => stat(...a))
        .join('');
    $('cv-result').innerHTML = `<div class="cv-values">${stats}</div>
    ${chart(lineData(c, r))}
    <div class="cv-minis">${r.observations
      .slice(r.ref == null ? 2 : 0)
      .map((a) => `<span>${safe(a[0])} <b>${safe(a[1])} ${safe(a[2])}</b></span>`)
      .join('')}</div>
    <section class="cv-analysis">
    <h3>观察结果</h3><p>${safe(r.effect)}</p>
    <div class="cv-eqn">${safe(r.formula)}</div>
    <h3>如何解释</h3><p>${safe(r.why)}</p>
    ${r.training ? `<p>训练温度　${r.training.join('、')} K</p>` : ''}
    <h3>再试一次</h3><p>${safe(r.test)}</p>
    <div class="rs-links">${c.refs.map((k) => `<a href="${safe(C.sources[k][1])}" rel="noopener noreferrer" target="_blank">${safe(C.sources[k][0])} ↗</a>`).join('')}</div></section>`;
    renderReality($('cv-scale'), R.example(c.id, r.x), safe, downloadable, true);
    if (r.scan) {
      Array.from(el.querySelectorAll('[data-grid-index]')).forEach((sel, i) => {
        sel.value = Math.floor((r.x - 1) / 5 ** (3 - i)) % 5;
      });
    }
    if (r.training || r.scan) {
      const rows = C.csvRows(active),
        ai = !!r.training;
      const selected = ai ? r.x : r.scan.i;
      const subset = ai
        ? rows.slice(1)
        : rows.slice(
            Math.floor((selected - 1) / 5) * 5 + 1,
            Math.floor((selected - 1) / 5) * 5 + 6,
          );
      const cols = ai ? [0, 1, 2, 3, 4, 5, 6] : [0, 4, 7, 8, 9, 15];
      $('cv-table').innerHTML =
        `<div class="cv-scroll"><table><thead><tr>${cols.map((i) => `<th>${safe(rows[0][i])}</th>`).join('')}</tr></thead><tbody>${subset.map((t) => `<tr class="${selected === t[0] ? 'cv-picked' : ''}">${cols.map((i) => `<td>${i === 0 ? `<button data-row="${t[i]}">${t[i]}</button>` : safe(typeof t[i] === 'number' ? f(t[i], 7) : t[i])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
      $('cv-table')
        .querySelectorAll('[data-row]')
        .forEach((b) => (b.onclick = () => apply(Number(b.dataset.row))));
    }
  }
  function apply(x) {
    values[active] = x;
    redraw();
  }
  function show() {
    const c = C.choice(active),
      q = c.control,
      group = c.id[0],
      index = C.list.indexOf(c);
    const opts =
      group === 'X'
        ? `<div class="cv-selects">${C.settings.map((opts, i) => `<label>${['气量 mmol', '容积 L', '倍率', '水量 kg'][i]}<select data-grid-index="${i}">${opts.map((v, j) => `<option value="${j}">${v}</option>`).join('')}</select></label>`).join('')}</div>`
        : '';
    const jumps = {
      C02: [0.085, 0.2375, 0.3],
      C05: [101.325],
      C08b: [-0.1, 0, 0.1],
      P05: [1, 1.08],
      P08: [0.8, 1, 1.25],
      A01: [700, 800],
      A02: [700, 800],
    };
    el.innerHTML = `<div class="cv-line cv-heading"><div><h1>逐例验证</h1><p>改变一个条件，观察数值、物质状态和适用范围的变化。</p></div>
     <div class="cv-controls"><button class="btn" id="cv-one">${icon('download')}本例报告</button><button class="btn primary" id="cv-all">${icon('download')}全部 ${C.list.length} 例</button></div></div>
     <div class="cv-line cv-groups"><div class="cv-tabs">${Object.entries(groups)
       .map(
         ([k, name]) =>
           `<button data-group-cv="${k}" aria-pressed="${group === k}">${safe(name)} <small>${k === 'X' ? 625 : cases(k).length}</small></button>`,
       )
       .join('')}</div>
     <div class="cv-controls"><button id="cv-prev" aria-label="上一例" ${!index ? 'disabled' : ''}>← 上一例</button><span>${index + 1} / ${C.list.length}</span><button id="cv-next" ${index + 1 === C.list.length ? 'disabled' : ''}>下一例 →</button></div></div>
     <div class="cv-layout"><aside class="cv-list">${cases(group)
       .map(
         (item) =>
           `<button data-cv="${item.id}" aria-pressed="${item.id === active}"><b>${item.id}</b><span>${safe(item.title)}</span></button>`,
       )
       .join('')}
     <p>物理 9 例，化学 9 个主题。氧化还原和酸碱分开演示。AI 按 15 个温度点复验。</p></aside>
     <article class="cv-main"><div class="cv-line"><h2>${c.id}　${safe(c.title)}</h2><span class="cv-badge">${safe(c.kind)}</span></div><p class="cv-question">${safe(c.question)}</p>
     ${opts}
     <div class="cv-slider"><div class="cv-line"><label for="cv-range">${safe(q.name)}　<output id="cv-reading"></output></label><button id="cv-reset">恢复初值</button></div>
     <input type="range" id="cv-range" min="${q.values ? 0 : q.min}" max="${q.values ? q.values.length - 1 : q.max}" step="${q.step}">
     <div class="cv-line"><small>${q.min}</small><div class="cv-jump">${(jumps[c.id] || []).map((t) => `<button data-jump="${t}">${t}</button>`).join('')}</div><small>${q.max}</small></div></div>
     <div id="cv-result"></div></article>
     <aside class="cv-aside"><div id="cv-scale"></div>
       <div class="cv-note"><b>如何读层级</b><p>当前层级取决于对象、数量和测量条件。工程应用还需要实物与设备验证。层级不代表物质鉴定或安全认证。</p></div></aside></div>
     ${['A', 'X'].includes(group) ? `<section class="cv-data"><div class="cv-line"><h3>${group === 'A' ? '15 次留出结果' : '当前条件下的 5 组水量对照'}</h3><button class="btn" id="cv-csv">导出 ${group === 'A' ? 15 : 625} 行 CSV</button></div><div id="cv-table"></div></section>` : ''}`;
    el.querySelectorAll('[data-group-cv]').forEach(
      (b) => (b.onclick = () => pick(cases(b.dataset.groupCv)[0].id)),
    );
    el.querySelectorAll('[data-cv]').forEach((b) => (b.onclick = () => pick(b.dataset.cv)));
    el.querySelectorAll('[data-jump]').forEach((b) => (b.onclick = () => apply(+b.dataset.jump)));
    $('cv-prev').onclick = () => pick(C.list[index - 1].id);
    $('cv-next').onclick = () => pick(C.list[index + 1].id);
    $('cv-range').oninput = (e) => apply(q.values ? q.values[+e.target.value] : +e.target.value);
    $('cv-reset').onclick = () => apply(q.initial);
    const selects = Array.from(el.querySelectorAll('[data-grid-index]'));
    selects.forEach(
      (sel) =>
        (sel.onchange = () => apply(1 + selects.reduce((n, el) => 5 * n + Number(el.value), 0))),
    );
    $('cv-one').onclick = () =>
      downloadable(
        `world-lab.${active}.md`,
        R.page(active, values[active]),
        'text/markdown;charset=utf-8',
      );
    $('cv-all').onclick = () =>
      downloadable('world-lab.cases.md', R.fullReport(values), 'text/markdown;charset=utf-8');
    if ($('cv-csv'))
      $('cv-csv').onclick = () =>
        downloadable(
          `world-lab.${group === 'X' ? 'scan' : 'holdout'}.csv`,
          ResearchCSV.serialize(C.csvRows(active)),
          'text/csv;charset=utf-8',
        );
    redraw();
  }
  return { show, choose };
}
