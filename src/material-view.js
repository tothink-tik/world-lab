// Only the view knows how to navigate between the experiment, material and learning tabs.
function createMaterialView({
  icon,
  safe,
  downloadable,
  toast,
  viewport,
  tab,
  learning,
  showRecord,
  loadWorld,
}) {
  const L = ResearchLog,
    M = Materials,
    $ = (id) => document.getElementById(id),
    el = $('materials');
  const titles = WorkflowLab.titles,
    stages = M.stages;
  const badges = {
    p: 'p⁺',
    e: 'e⁻',
    atom: 'H',
    molecule: 'H₂',
    gas: '气样',
    cell: '气室',
    physics: '物理',
    solution: '化学',
    membrane: '扩散',
    study: '分类',
    run: '推理',
    regression: '拟合',
    forecast: '预测',
    inquiry: '探究',
    specimen: '粒子',
    counterpart: '候选',
    measurement: '实测',
  };
  const filters = { all: '全部', sample: '物质与实验', run: '推理记录', learn: '训练批次' };
  const filterOf = (r) =>
    ['run', 'forecast', 'inquiry'].includes(r.kind)
      ? 'run'
      : ['study', 'regression'].includes(r.kind)
        ? 'learn'
        : 'sample';
  const number = (x) =>
    x == null ? '—' : !Number.isFinite(x) ? '未定义' : String(Number(x.toPrecision(8)));
  const metric = (m) => `${number(m.value)} ${safe(m.unit)}`;
  const time = (r) =>
    new Date(r.created).toLocaleString('zh-CN', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  const chip = (id, label) =>
    `<button class="ml-chip" data-log="${safe(id)}">${safe(label)}</button>`;
  let id = null,
    filter = 'all',
    last = null,
    operation = null,
    loaded = false;
  L.ready.then(() => {
    loaded = true;
    if (!el.hidden) show();
  });
  document.addEventListener('research-state', () => {
    if ($('ml-storage')) $('ml-storage').textContent = L.status();
  });
  function select(key) {
    id = key;
    filter = 'all';
    operation = null;
    last = L.all()[0]?.id;
  }
  function start() {
    tab('bench');
  }
  function go(key) {
    select(key);
    show();
    window.scrollTo(0, 0);
  }
  function bindLinks() {
    el.querySelectorAll('[data-log]').forEach((b) => (b.onclick = () => go(b.dataset.log)));
  }
  function table(head, rows) {
    return `<div class="ml-scroll"><table><thead><tr>${head.map((x) => `<th>${safe(x)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((x) => `<td>${safe(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function tiles(list) {
    return `<div class="ml-tiles">${list.map(([label, value]) => `<div><small>${safe(label)}</small><strong>${safe(value)}</strong></div>`).join('')}</div>`;
  }
  function plot(a, b, names) {
    const low = Math.min(...a, ...b),
      high = Math.max(...a, ...b);
    const points = (arr) =>
      arr
        .map(
          (v, i) =>
            `${(i / (arr.length - 1)) * 470 + 12},${105 - (90 * (v - low)) / (high - low || 1)}`,
        )
        .join(' ');
    return `<div class="ml-plot"><svg role="img" aria-label="${safe(names.join('和'))}" viewBox="0 0 494 120"><path d="M12 15H482 M12 60H482 M12 105H482" stroke="#d9e3e9"/><polyline points="${points(a)}" stroke="#007b71" stroke-width="2.4" fill="none"/><polyline points="${points(b)}" stroke="#7357c2" stroke-width="2.4" stroke-dasharray="6 4" fill="none"/></svg>
   <small><b>━ ${safe(names[0])}</b>　<span>┄ ${safe(names[1])}</span>　范围 ${number(low)} – ${number(high)}</small></div>`;
  }
  function trail(r) {
    const nodes = [],
      seen = new Set();
    const append = (x) => {
      if (!x || seen.has(x.id)) return;
      seen.add(x.id);
      x.parents.forEach((p) => append(L.get(p)));
      nodes.push(x);
    };
    append(r);
    return `<div class="ml-trail">${nodes.map((x, i) => `${i ? (x.kind === 'e' || x.kind === 'p' ? '<span>+</span>' : '<span>→</span>') : ''}${chip(x.id, badges[x.kind])}`).join('')}</div>`;
  }
  function links(r, rows) {
    const children = rows.filter((x) => x.parents.includes(r.id) || x.links.includes(r.id));
    const refs = (title, list) =>
      list.length
        ? `<div class="ml-links"><small>${title}</small>${list.map((x) => chip(x.id, x.name + ' · ' + time(x).slice(-8))).join('')}</div>`
        : '';
    return (
      refs('直接来源', r.parents.map(L.get).filter(Boolean)) +
      refs('关联数据', r.links.map(L.get).filter(Boolean)) +
      refs('使用这份记录', children)
    );
  }
  function valueCard(r) {
    const c = r.comparison;
    const compare =
      c.reference == null
        ? ''
        : tiles([
            [c.label + ' · 参考', number(c.reference) + ' ' + c.unit],
            ...(c.delta == null
              ? []
              : [
                  ['推演', number(c.calculated) + ' ' + c.unit],
                  ['推演 − 参考', number(c.delta) + ' ' + c.unit],
                ]),
          ]);
    const src = c.source;
    const link =
      src && /^https:\/\//.test(src[1])
        ? `<a target="_blank" rel="noopener noreferrer" href="${safe(src[1])}">${safe(src[0])} ↗</a>`
        : '';
    const m = r.prediction;
    return `${trail(r)}
    <div class="ml-rows">${r.metrics.map((x) => `<div><span>${safe(x.label)}</span><b>${metric(x)}</b></div>`).join('')}</div>
    ${r.parameter ? `<p class="ml-sub">${safe(r.parameter.label)}　${metric(r.parameter)}</p>` : ''}
    <p class="ml-method">${safe(r.method)}</p>
    ${r.preparation?`<p class="ml-sub">来自第 ${r.preparation.frame} 步 · ${safe(LiveSamples.detail(r))}。保留瞬时速度，参考值按移出后的单颗自由粒子计算，制备位置见导出记录。</p>`:''}
    <div class="ml-checks">${r.checks.map((c) => `<span class="${c.ok ? '' : 'bad'}">${c.ok ? '✓' : '×'} ${safe(c.label)}</span>`).join('')}</div>
    ${r.state.custom ? '<p class="ml-warn">上游使用自定义相互作用。这里沿用现实中的宏观近似，不能推断新世界的全部宏观参数。</p>' : ''}
    ${
      m
        ? `<h3>推理与检验</h3>${tiles([
            ['模型预测', number(m.predicted) + ' ' + m.unit],
            ['公式复算', number(m.actual) + ' ' + m.unit],
            ['绝对误差', number(m.absoluteError) + ' ' + m.unit],
          ])}<small>${m.known ? '该点已参与拟合。' : '该点未参与拟合。'}</small>`
        : ''
    }
    ${
      r.series
        ? plot(
            r.series.map((p) => p.leftMicroMolKg),
            r.series.map((p) => p.rightMicroMolKg),
            ['供给侧', '接收侧 · μmol/kg'],
          ) +
          `<details><summary>逐步浓度</summary>${table(
            ['步', '供给侧', '接收侧'],
            r.series.map((p) => [p.step, number(p.leftMicroMolKg), number(p.rightMicroMolKg)]),
          )}</details>`
        : ''
    }
    <h3>现实对比 <span class="tag">${safe(c.type)}</span></h3>
    ${compare}<p class="ml-sub">${safe(c.reason)} ${link}</p>
    <details class="ml-measure"><summary>补充同条件下的实测值</summary>
    <form id="ml-reference"><label>${safe(r.metrics[0].label)} · ${safe(r.metrics[0].unit)}<input id="ml-value" type="number" step="any" required></label>
    <label>来源与实验条件<input id="ml-origin" maxlength="120" required></label>
    <button class="btn">保存对比</button></form></details>`;
  }
  function dataCard(r) {
    if (r.kind === 'counterpart')
      return (
        '<p class="ml-method">玩家声明的现实对应物，待复核。下表保留模拟样本的预测值。</p>' +
        table(
          ['对应性质', '预测值', '单位'],
          r.propertiesUsed.map((p) => [p.label, number(p.value), p.unit]),
        )
      );
    if (r.kind === 'specimen' || r.kind === 'inquiry') {
      const src = r.kind === 'inquiry' ? r : L.get(r.parents[0]);
      if (!src) return '<p>缺少对应的报告</p>';
      const { spec, findings, conclusion } = src.result;
      return `<p class="ml-method">${safe(spec.question)}</p>
      <p class="ml-sub">${safe(spec.variable)}　${number(spec.x)} ${safe(spec.unit)}</p>
      ${table(
        ['性质', '预测', '复验', '现实', '单位'],
        findings.map((x) => [
          x.label,
          number(x.predicted),
          number(x.observed),
          number(x.reference?.value),
          x.unit,
        ]),
      )}
      <p class="ml-method">${safe(conclusion)}</p>
      <p class="ml-sub">这些数值是模型推测。可作为新方案的输入，未改写标准粒子的固有常数。</p>`;
    }
    if (r.kind === 'forecast')
      return (
        tiles([
          ['查询速度', r.query.speed + ' Å/fs'],
          ['模型预测', titles[r.query.result]],
          ['最近训练点', r.query.neighbour + ' Å/fs'],
        ]) +
        '<p class="ml-method">这里只保存了预测。复验会另存独立模拟结果。</p><button class="btn primary" id="ml-test">载入原模型复验</button>'
      );
    if (r.kind === 'measurement')
      return (
        `<p class="ml-method">用户提供 · ${safe(r.source)}</p>` +
        tiles([
          ['推演', metric(r.target)],
          ['实测', number(r.reference) + ' ' + r.target.unit],
          ['差值', number(r.delta) + ' ' + r.target.unit],
          ['相对差', r.percent == null ? '参照为零' : number(r.percent) + ' %'],
        ])
      );
    if (r.kind === 'run') {
      const f = r.report,
        a = r.extra;
      return `<p class="ml-method">${safe(f.workflow.question)}</p>
     ${tiles([
       ['轨迹预测', titles[f.predict?.result] || '未运行'],
       ['独立模拟', titles[f.simulate?.result] || '未运行'],
       ['平均位置误差', f.verify ? number(f.verify.mae) + ' Å' : '未运行'],
     ])}
     ${
       a
         ? `<h3>局部分类器复验</h3>` +
           tiles([
             ['H₁ 初速', a.query.speed + ' Å/fs'],
             ['训练后预测', titles[a.query.result]],
             ['与独立模拟比较', a.query.result === f.simulate.result ? '相符' : '不同'],
           ])
         : ''
     }
     ${f.predict && f.simulate ? plot(f.predict.distanceA, f.simulate.distanceA, ['预测核间距', '模拟核间距 · Å']) : ''}
     <p class="ml-sub">${safe(f.summary?.conclusion || '已保存实际执行步骤及其输出。')}</p>
     <div class="ml-links"><button id="ml-report" class="btn">打开报告</button>${r.episode ? '<button id="ml-episode" class="btn">导出学习轨迹</button><button id="ml-replay" class="btn">在三维台回放</button>' : ''}</div>`;
    }
    if (r.kind === 'study') {
      const m = r.model,
        score = (x) => (m.validation.length ? x + ' / ' + m.validation.length : '无留出点');
      return `<p class="ml-method">最近邻分类 · 取初速最接近的学习点。训练集含 ${m.historyCount} 组实验档案。</p>
      ${tiles([
        ['训练数', m.train.length],
        ['验证命中', score(m.correct)],
        ['基线命中', score(m.baselineCorrect)],
      ])}
      <p class="ml-sub">初速 ${r.current.speed} Å/fs　${r.prior ? `上次预测「${titles[r.prior.result]}」 → ` : ''}本次预测「${titles[r.current.result]}」。</p>
      <button class="btn primary" id="ml-restore">恢复这次训练并复验</button>
      <h3>留出数据</h3>${table(
        ['初速 Å/fs', '预测', '模拟', '最近邻'],
        m.validation.map((p) => [p.speed, titles[p.prediction], titles[p.result], p.neighbour]),
      )}
      <details><summary>训练样本</summary>${table(
        ['初速 Å/fs', '模拟', '来源'],
        m.train.map((p) => [p.speed, titles[p.result], p.source === 'history' ? '档案' : '扫描']),
      )}</details>`;
    }
    return `<p class="ml-method">用 9 个模拟点拟合分段直线。独立的 8 个中间点只用于核对预测。训练目标为${safe(r.output)}。</p>
    ${tiles([
      ['训练样本', r.train.length],
      ['留出样本', r.validation.length],
      ['平均绝对误差', number(r.mae) + ' ' + r.unit],
    ])}
    ${plot(
      r.validation.map((x) => x.y),
      r.validation.map((x) => x.predicted),
      ['公式计算', '模型预测 · ' + r.unit],
    )}
    <h3>留出数据</h3>${table(
      [r.input + ' ' + r.inputUnit, '预测', '计算', '绝对误差'],
      r.validation.map((p) => [p.x, p.predicted, p.y, p.absoluteError].map(number)),
    )}
    <details><summary>训练样本</summary>${table(
      [r.input, r.output],
      r.train.map((p) => [number(p.x), number(p.y)]),
    )}</details>`;
  }
  function makeActions(r) {
    const box = $('ml-build');
    if (r.kind === 'counterpart') {
      box.innerHTML =
        '<h2>对应依据</h2><p>这一条只记录现实候选。可返回原样本另存其他假设。</p>' +
        chip(r.parents[0], '回到原样本');
      return;
    }
    if (['inquiry', 'specimen'].includes(r.kind)) {
      box.innerHTML =
        '<h2>继续探究</h2><p>查看完整报告并调整性质，重做时保留原有版本。</p><button class="btn primary" id="ml-open-inquiry">打开探究报告</button><button class="btn" id="ml-inquiry-md">导出报告 MD</button>';
      $('ml-open-inquiry').onclick = () =>
        document.dispatchEvent(new CustomEvent('investigate', { detail: { record: r } }));
      $('ml-inquiry-md').onclick = () => {
        const entry = r.kind === 'inquiry' ? r : L.get(r.parents[0]);
        if (entry)
          downloadable(
            'world-lab.inquiry.md',
            Inquiry.report(entry.result, entry.followup) +
              '\n' +
              RealityScale.markdown(RealityScale.inquiry(entry.result)),
            'text/markdown;charset=utf-8',
          );
      };
      return;
    }
    const available = M.next(r.kind);
    if (!available.length) {
      const parent = L.get(r.parents[0]);
      box.innerHTML =
        r.kind === 'atom'
          ? `<h2>构建氢分子</h2><p>复用两份这颗氢原子，在双氢实验中验证能否持续束缚。达到条件后收录 H₂。</p>
     <button class="btn primary" id="ml-use">载入两份 H</button>`
          : r.kind === 'forecast'
            ? '<h2>预测记录</h2><p>关联原始训练批次。之后的学习不会覆盖这次预测。</p>'
            : r.kind === 'run'
              ? '<h2>实验数据</h2><p>保留工作流、预测、模拟和核验结果。已运行的数值模拟可导出逐帧训练轨迹。</p>'
              : r.kind === 'regression'
                ? `<h2>使用这个模型</h2><p>回到对应原料，用新参数预测并核对物性。</p><button class="btn primary" id="ml-use-model">推理新参数</button>`
                : r.kind === 'study'
                  ? '<h2>学习批次</h2><p>恢复此批次后可以改变初速并单独复验。重新训练会创建新记录。</p>'
                  : r.observation
                    ? `<h2>制备时的粒子</h2><p>导出记录可查看完整粒子资料、瞬时观测与上游场景。点击关联的氢原子可以继续制作。</p>`
                    : `<h2>以原样本再做一次</h2><p>保留这份结果，从上一步修改条件并对照。</p>${parent ? chip(parent.id, '回到' + parent.name) : ''}`;
      if ($('ml-use'))
        $('ml-use').onclick = () => {
          viewport.useMaterial(r);
          tab('world');
        };
      if ($('ml-use-model'))
        $('ml-use-model').onclick = () => {
          select(parent.id);
          operation = r.operation;
          chosenModel = r.id;
          show();
        };
      return;
    }
    if (!available.includes(operation)) operation = available[0];
    const op = operation,
      spec = stages[op];
    const matches = (x) => x?.kind === 'regression' && x.operation === op && x.parents[0] === r.id;
    let model = matches(L.get(chosenModel)) ? L.get(chosenModel) : L.all().find(matches);
    chosenModel = null;
    box.innerHTML = `<h2>继续制作与实验</h2>
      <div class="ml-switch">${available.map((k) => `<button data-material="${k}" aria-pressed="${op === k}">${stages[k].name}</button>`).join('')}</div>
      <label>${spec.parameter} ${spec.unit}<input id="ml-x" type="number" step="any" min="${spec.min}" max="${spec.max}" value="${spec.start}"></label>
      <input type="range" id="ml-slider" min="${spec.min}" max="${spec.max}" value="${spec.start}" step="${spec.step}" aria-label="${spec.parameter}">
      <div class="row"><small>${spec.min}</small><small>${spec.max}</small></div>
      <div id="ml-preview"></div>
      <button id="ml-make" class="btn primary">${icon('plus')}推演并保存</button>
      <button id="ml-fit" class="btn">${icon('predict')}${model ? '重新训练' : '训练并留出验证'}</button>
      <p id="ml-training"></p>
      ${r.kind === 'molecule' ? '<button id="ml-split" class="btn">在三维台拆解 H₂</button>' : ''}`;
    box.querySelectorAll('[data-material]').forEach(
      (b) =>
        (b.onclick = () => {
          operation = b.dataset.material;
          makeActions(r);
        }),
    );
    const field = $('ml-x'),
      slider = $('ml-slider');
    function run() {
      const x = field.valueAsNumber;
      const predicted = model ? M.infer(model.train, x) : null;
      const next = M.transform(r, op, x),
        actual = next.metrics[0].value;
      if (model)
        next.prediction = {
          modelId: model.id,
          predicted,
          actual,
          absoluteError: Math.abs(actual - predicted),
          unit: next.metrics[0].unit,
          known: model.train.some((p) => Math.abs(p.x - x) < 1e-12),
        };
      return next;
    }
    function preview() {
      const spot = $('ml-preview');
      try {
        const row = run(),
          m = row.metrics[0],
          p = row.prediction;
        spot.innerHTML = `<small>${safe(m.label)} · ${p ? '模型预测' : '公式预览'}</small><strong>${p ? number(p.predicted) + ' ' + safe(m.unit) : metric(m)}</strong>
       <p>${p ? '保存时会独立复算并记录误差。' : safe(row.method)}</p>`;
        $('ml-make').disabled = false;
      } catch (e) {
        spot.textContent = e.message;
        $('ml-make').disabled = true;
      }
      $('ml-training').innerHTML = model
        ? `验证平均绝对误差 ${number(model.mae)} ${safe(model.unit)}。${chip(model.id, '查看训练数据')}`
        : '扫描 17 组条件，9 组拟合，8 组留出验证。';
      bindLinks();
    }
    field.oninput = () => {
      if (field.value) slider.value = field.value;
      preview();
    };
    slider.oninput = () => {
      field.value = slider.value;
      preview();
    };
    $('ml-fit').onclick = () => {
      try {
        model = L.save(M.train(r, op), [r.id], model ? [model.id] : []);
        last = model.id;
        chosenModel = model.id;
        show();
        $('ml-x').value = field.value;
        $('ml-x').oninput();
        toast('已保存训练批次与验证结果');
      } catch (e) {
        toast(e.message);
      }
    };
    $('ml-make').onclick = () => {
      try {
        go(L.save(run(), [r.id], model ? [model.id] : []).id);
      } catch (e) {
        toast(e.message);
      }
    };
    if ($('ml-split'))
      $('ml-split').onclick = () => {
        viewport.useMaterial(r);
        tab('world');
      };
    preview();
  }
  let chosenModel = null;
  function show() {
    const rows = L.all();
    if (last !== rows[0]?.id) {
      select(rows[0]?.id);
      last = rows[0]?.id;
    }
    const visible = rows.filter((r) => filter === 'all' || filterOf(r) === filter);
    const r = visible.find((x) => x.id === id) || visible[0];
    if (r) id = r.id;
    const tabs = Object.keys(filters)
      .map(
        (k) => `<button data-records="${k}" aria-pressed="${filter === k}">${filters[k]}</button>`,
      )
      .join('');
    const list = visible
      .map(
        (x) =>
          `<button class="ml-record" data-entry="${safe(x.id)}" aria-pressed="${x.id === r?.id}"><b>${badges[x.kind]}</b><span>${safe(x.name)}<small>${time(x)} · ${x.id.slice(0, 5)}</small></span></button>`,
      )
      .join('');
    el.innerHTML = `<div class="ml-top"><div><h1>物质与数据</h1><small id="ml-storage">${L.status()}</small>　<small>${rows.length} 条记录</small></div><div class="ml-links">
     <button class="btn" id="ml-new">${icon('plus')}从粒子开始</button>
     <button class="btn" id="ml-csv" ${!rows.length || !loaded ? 'disabled' : ''}>训练 CSV</button>
     <button class="btn" id="ml-all" ${!rows.length || !loaded ? 'disabled' : ''}>${icon('download')}导出全部</button></div></div>
     <div class="ml-layout"><aside class="box ml-list"><div class="ml-switch">${tabs}</div><div class="ml-index">${list || '<p>还没有这类记录。</p>'}</div></aside>
     ${
       !r
         ? `<section class="box ml-empty"><span class="tag">从微观到宏观</span><h2>${loaded ? '从一颗氢原子开始' : '正在读取本地档案'}</h2>
     <div class="ml-route">p⁺ + e⁻　→　H　→　H₂　→　气样　→　气室</div>
     <p>先在三维台制备 H，再用两份 H 做双氢实验。收录 H₂ 后可以构建气样和气室，比较等温变容、气液溶解和理想膜扩散。每次推演和训练都会留下独立记录。</p>
     <button class="btn primary" id="ml-begin">进入粒子组合</button></section>`
         : `<section class="box ml-content"><div class="ml-top"><h2>${safe(r.name)}</h2><button class="btn" id="ml-export">导出本步与来源</button></div>
       <small>${time(r)} · ${safe(r.id.slice(0, 8))}</small>
       ${r.metrics ? valueCard(r) : dataCard(r)}<div id="ml-reality"></div><div class="ml-links-area">${links(r, rows)}</div></section>
       <aside class="box" id="ml-build"></aside>`
     }</div>`;
    $('ml-new').onclick = start;
    $('ml-all').onclick = () => downloadable('world-lab.research.json', L.bundle());
    $('ml-csv').onclick = () => {
      const rows = ResearchCSV.trainingRows({
        format: 'world-lab/research-1',
        records: L.all().reverse(),
      });
      if (rows.length === 1) {
        toast('还没有可导出的预测或训练记录');
        return;
      }
      downloadable('world-lab.training.csv', ResearchCSV.serialize(rows), 'text/csv;charset=utf-8');
    };
    el.querySelectorAll('[data-records]').forEach(
      (b) =>
        (b.onclick = () => {
          filter = b.dataset.records;
          id = null;
          operation = null;
          show();
        }),
    );
    el.querySelectorAll('[data-entry]').forEach(
      (b) =>
        (b.onclick = () => {
          id = b.dataset.entry;
          operation = null;
          show();
        }),
    );
    const chosen = el.querySelector('[data-entry][aria-pressed=true]');
    if (chosen) {
      const parent = chosen.parentElement;
      parent.scrollTop = chosen.offsetTop - 110;
      parent.scrollLeft = chosen.offsetLeft - 36;
    }
    if (!r) {
      $('ml-begin').onclick = start;
      return;
    }
    if (Object.hasOwn(LiveSamples.kinds,r.kind)) {
      const btn = document.createElement('button');
      btn.className = 'btn primary';
      btn.id = 'ml-place';
      btn.textContent = '放入当前场景';
      btn.onclick = () => document.dispatchEvent(new CustomEvent('live-sample', { detail: r.id }));
      $('ml-reality').before(btn);
    }
    renderReality($('ml-reality'), RealityScale.material(r, L.get), safe, downloadable);
    if (r.kind === 'specimen') {
      const note = document.createElement('details');
      note.className = 'rs-supplement';
      note.innerHTML = `<summary>补充现实对应物与用途</summary>
      <form id="rs-form"><p>填写可核对的依据。系统将另存一份带来源的玩家假设，保留原始预测。</p>
      <label>观察尺度<select name="level">${RealityScale.levels
        .slice(1)
        .map((k, i) => `<option value="${i + 1}">${k}</option>`)
        .join('')}</select></label>
      ${Object.entries(RealityScale.declaration)
        .map(
          ([key, label]) =>
            `<label>${safe(label)}<input name="${key}" required maxlength="${key === 'name' ? 56 : 240}"></label>`,
        )
        .join('')}
      <button class="btn primary">另存候选记录</button></form>`;
      $('ml-reality').append(note);
      $('rs-form').onsubmit = (e) => {
        e.preventDefault();
        const fields = Object.fromEntries(new FormData(e.target));
        fields.level = Number(fields.level);
        try {
          go(L.save(RealityScale.annotate(r, fields), [r.id]).id);
          toast('已保存玩家声明及原样本来源');
        } catch (error) {
          toast(error.message);
        }
      };
    }
    $('ml-export').onclick = () =>
      downloadable(`world-lab.${r.kind}-${r.id.slice(0, 8)}.json`, L.bundle(r.id));
    if ($('ml-reference'))
      $('ml-reference').onsubmit = (e) => {
        e.preventDefault();
        try {
          go(L.save(M.measure(r, $('ml-value').valueAsNumber, $('ml-origin').value), [r.id]).id);
        } catch (err) {
          toast(err.message);
        }
      };
    if ($('ml-test'))
      $('ml-test').onclick = () => {
        learning.restoreBatch(L.get(r.links[0]), r);
        tab('learn');
      };
    if ($('ml-restore'))
      $('ml-restore').onclick = () => {
        learning.restoreBatch(r);
        tab('learn');
      };
    if ($('ml-report')) $('ml-report').onclick = () => showRecord(r.report);
    if ($('ml-episode'))
      $('ml-episode').onclick = () => downloadable('world-lab.episode.json', r.episode);
    if ($('ml-replay'))
      $('ml-replay').onclick = () =>
        loadWorld(r.report.workflow.scene, { at: Hydrogen.FRAMES, label: '档案复现' });
    makeActions(r);
    if (['p', 'e', 'atom', 'molecule', 'gas', 'cell', 'physics', 'solution'].includes(r.kind)) {
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.id = 'ml-inquire';
      btn.textContent = '基于样本做 AI 探究';
      btn.onclick = () =>
        document.dispatchEvent(new CustomEvent('investigate', { detail: { record: r } }));
      $('ml-build').append(btn);
    }
    bindLinks();
  }

  return { select, show };
}
