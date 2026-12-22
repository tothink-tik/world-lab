'use strict';
function createLearningView({
  toast,
  downloadable,
  icon,
  safe,
  loadWorld,
  remember,
  showRecord,
  tab,
  reports,
  viewport,
}) {
  const S = LabSpec,
    E = WorkflowLab,
    L = WorldStudy,
    $ = (id) => document.getElementById(id);
  const el = $('learn');
  let forecastId = null,
    modelId = null,
    source,
    baseName,
    model = null,
    current = null,
    verification = null,
    lo = 0,
    hi = 0.4,
    history = true,
    prior = null;
  const label = (n) => Number(n.toFixed(6));
  const score = (a, n) => (n ? `${a}/${n}` : '无留出点');
  const tone = {
    bound: '#027e72',
    barrier: '#6953b7',
    scattered: '#c46b19',
    pending: '#697e99',
    missed: '#4176bd',
  };
  function setScene(data, name) {
    source = S.capture(S.snapshot(data));
    baseName = name;
    model = null;
    modelId = null;
    forecastId = null;
    current = null;
    verification = null;
    prior = null;
    const v = S.controls(source).speed;
    lo = v < 0 ? -0.5 : 0;
    hi = v < 0 ? 0 : v > 0.4 ? 0.5 : 0.4;
  }
  function importScene() {
    try {
      setScene(viewport.capture(), '三维实验台');
      show();
    } catch (e) {
      toast(e.message);
    }
  }
  function show() {
    if (!source) {
      try {
        setScene(viewport.capture(), '三维实验台');
      } catch (e) {
        el.innerHTML =
          '<div class="empty"><h2>双氢初态无法运行</h2><p class="muted">' +
          safe(e.message) +
          '</p><button id="fix" class="btn primary" style="margin:18px auto">回到三维实验台</button></div>';
        $('fix').onclick = () => tab('world');
        return;
      }
    }
    const known = L.historyFor(source, reports);
    const d = E.location(source),
      m = model,
      settings = S.controls(source);
    el.innerHTML = `
      <div class="report-tools">
        <div><h1>AI 学习 · 双氢实验</h1><p class="muted">只改变 H₁ 的 X 初速度，学习这组初态下会出现哪些结果。</p></div>
        <div class="actions"><button class="btn" id="read-latest">${icon('simulate')}读取双氢场景</button>
        ${m ? `<button class="btn" id="dataset">${icon('download')}导出学习集</button>` : ''}</div>
      </div>
      <div class="study-layout">
        <aside class="box study-config">
          <div class="row"><h2>实验条件</h2><span class="tag">${baseName}</span></div>
          <div class="setting-pair"><span>初始核间距</span><b>${d.distance.toFixed(3)} Å</b></div>
          <div class="setting-pair"><span>绝对平面</span><b>${d.planes} 块 · ${source.planes.filter((x) => x.separate === 'block').length} 块隔离</b></div>
          <div class="setting-pair"><span>相互作用强度</span><b>${settings.strength} ×</b></div>
          <div class="setting-pair"><span>环境耗散</span><b>${settings.damping} fs⁻¹</b></div>
          <div class="line"></div>
          <h3>扫描范围 · Å/fs</h3>
          <div class="range-limits"><input aria-label="最小初速" id="lo" type="number" min="-0.5" max="0.5" step=".001" value="${lo}">到<input aria-label="最大初速" id="hi" type="number" min="-0.5" max="0.5" step=".001" value="${hi}"></div>
          <label class="toggle-record"><input type="checkbox" id="use-records" ${history ? 'checked' : ''}>使用符合条件的实验档案</label>
          <p class="muted" id="available"></p>
          <button class="btn primary" id="fit">${icon('predict')}${m ? '重新学习' : '扫描并学习'}</button>
          <p class="muted" id="refit-msg"></p>
        </aside>
        <div class="stack" id="results"></div>
      </div>
      <details class="box method"><summary>模型学到了什么？</summary>
        <p>程序固定两个原子的其余位置与速度、全部平面和环境。扫描 33 个等距初速度，奇偶点交替分给学习集与验证集。启用档案时，只加入相同条件下已完成模拟的不同速度，重复值合并，已经学过的速度排除在验证集之外。</p>
        <p>局部分类器使用最近邻法。遇到新速度时，取学习集中初速最接近的那条实验的结局，等距时取较低速度。对照基线总是猜学习集中最常见的结局。它只适用于这组物理条件，不能从验证分数推断其他世界或现实精度。</p>
        <p>三维台原有的 RBF 模型负责推演位置。这里的学习不会替换它。改变初态需重新学习，档案里的「暂未判定」作为单独的观察结果。</p>
      </details>`;
    const getRange = () => [$('lo').valueAsNumber, $('hi').valueAsNumber];
    function config() {
      const [a, b] = getRange();
      const n = known.filter((x) => x.speed >= a && x.speed <= b).length;
      $('available').textContent = history
        ? `同一场景、此范围内有 ${n} 个不同初速度可用。`
        : '本次只使用扫描数据。';
      $('refit-msg').textContent =
        m && (lo !== a || hi !== b || m.includeHistory !== history)
          ? '尚未重新学习，右侧仍显示上次结果。'
          : m
            ? '训练数据已记入「物质与数据」。'
            : '将在本机计算 33 个速度点。';
    }
    $('read-latest').onclick = importScene;
    try {
      if (JSON.stringify(viewport.capture()) !== JSON.stringify(source)) {
        $('read-latest').classList.add('primary');
        $('read-latest').textContent = '双氢场景不同 · 重新读取';
      }
    } catch {
      $('read-latest').textContent = '请先修正三维初态';
    }
    $('lo').oninput = $('hi').oninput = config;
    $('use-records').onchange = (e) => {
      history = e.target.checked;
      config();
    };
    config();
    $('fit').onclick = () => {
      const [a, b] = getRange();
      try {
        const next = L.fit(source, a, b, history ? reports : []);
        prior = current && current.speed >= a && current.speed <= b ? current : null;
        model = { ...next, includeHistory: history };
        lo = a;
        hi = b;
        const zone = model.changes[0] || { a: lo, b: hi };
        const recommendation = Number((zone.a + (zone.b - zone.a) * 0.41).toFixed(6));
        current = L.query(model, prior?.speed ?? recommendation);
        verification = null;
        forecastId = null;
        modelId = ResearchLog.logStudy(model, current, prior, modelId, reports);
        show();
      } catch (e) {
        toast(e.message);
      }
    };
    if (m) $('dataset').onclick = () => downloadable('world-lab.study.json', m);
    if (!m) {
      $('results').innerHTML = `<div class="box experiment-plan">
        <span class="tag">局部分类 · 最近邻模型</span>
        <h2>怎样让两颗原子持续束缚？</h2>
        <p class="muted">让模拟器在不同初速下重复实验，再用一部分实验结果预测未参加学习的速度点。</p>
        <div class="ticks">${Array.from({ length: 33 }, (_, i) => `<span class="${i % 2 ? 'held' : 'known'}"></span>`).join('')}</div>
        <div class="keys"><span><b class="known"></b>17 个学习点</span><span><b class="held"></b>16 个验证点</span></div>
        <div class="line"></div>
        <div class="method-steps"><p><b>01</b>扫描初速<br><span>独立运行模拟</span></p><p><b>02</b>学习结果<br><span>查找结局变化区间</span></p><p><b>03</b>验证预测<br><span>实测并载回三维台</span></p></div></div>`;
      return;
    }
    results(m);
  }
  function results(m) {
    const n = m.validation.length;
    const tile = (title, value, sub) =>
      `<div class="tile"><small>${title}</small><strong>${value}</strong><span class="muted">${sub}</span></div>`;
    const points = [...m.train, ...m.validation].sort((a, b) => a.speed - b.speed);
    const legend = [...new Set(points.map((t) => t.result))];
    const percent = (v) => (100 * (v - m.lo)) / (m.hi - m.lo);
    const pick = (row, i) => {
      const predicted = row.prediction;
      const missed = predicted && predicted !== row.result;
      const title =
        label(row.speed) +
        ' Å/fs · ' +
        (predicted
          ? '验证点，预测' + E.titles[predicted]
          : row.source === 'history'
            ? '实验档案'
            : '学习点') +
        ' · 模拟' +
        E.titles[row.result];
      return `<button type="button" aria-label="${title}" data-speed="${i}" class="${predicted ? 'validation' : 'training'}" title="${title}" style="--c:${tone[row.result]};left:${percent(row.speed)}%">${missed ? '×' : row.source === 'history' ? '◆' : ''}</button>`;
    };
    const transitions = m.changes
      .map(
        (x) =>
          `<button class="transition" data-mid="${label((x.a + x.b) / 2)}">${label(x.a)} – ${label(x.b)}</button>`,
      )
      .join('');
    $('results').innerHTML = `<div class="tiles study-tiles">
      ${tile('学习集', m.train.length + ' 组', '含档案 ' + m.historyCount + ' 组')}
      ${tile('验证集命中', score(m.correct, n), '最近邻分类')}
      ${tile('基线命中', score(m.baselineCorrect, n), '总猜「' + E.titles[m.baseline] + '」')}
    </div><section class="box"><div class="row"><h2>模拟结果分布</h2><small>H₁ 速度 / Å/fs</small></div>
    <div class="keys">${legend.map((k) => `<span><b style="background:${tone[k]}"></b>${E.titles[k]}</span>`).join('')}</div>
    <div class="speed-map"><div class="rows"><span>学习</span><span>验证</span></div><div class="map">
      ${points.map(pick).join('')}<div class="indicator" id="cursor-speed"></div>
      <span class="low">${m.lo}</span><span class="high">${m.hi}</span>
    </div></div>
    <p class="muted">点选样本查看预测。◆ 来自档案，× 表示未猜中。颜色代表模拟结果。</p>
    ${transitions ? `<div class="zones">相邻样本结局不同 ${transitions}</div>` : '<p class="hint">学习集内结局一致。试着扩大范围、调整耗散或检查平面是否隔离。</p>'}
    </section>
    <section class="box"><h2>换一个初速验证</h2><div class="speed-test">
      <label for="query-speed">H₁ 的 X 初速度 · Å/fs</label>
      <input type="range" id="query-range" min="${m.lo}" max="${m.hi}" step="any" value="${current.speed}" aria-label="尝试其他初速"/>
      <input type="number" step="0.001" min="${m.lo}" max="${m.hi}" value="${current.speed}" id="query-speed"/></div>
      <div id="prediction"></div>
      <div class="actions"><button id="verify-speed" class="btn primary">${icon('play')}运行模拟验证</button><button class="btn" id="save-prediction">保存预测</button><button class="btn" id="send-speed">载入三维台</button><button class="btn" id="view-verified" hidden>查看实验报告</button></div>
    </section>`;
    function paint() {
      const v = current;
      $('cursor-speed').style.left = percent(v.speed) + '%';
      $('query-speed').value = v.speed;
      $('query-range').value = v.speed;
      $('verify-speed').disabled = !!verification;
      $('save-prediction').disabled = !!forecastId || !!verification;
      $('save-prediction').textContent = forecastId ? '预测已记录' : '保存预测';
      $('view-verified').hidden = !verification;
      const state = verification?.simulate.result;
      const msg = state
        ? `<p><b>模拟结果 · ${E.titles[state]}　${state === v.result ? '与预测相符' : '与预测不同'}</b></p><p class="muted">已加入实验档案。再次学习时可使用这条记录。</p>`
        : '';
      const comparison =
        prior?.speed === v.speed
          ? `<p><b>重新学习前后</b>　${E.titles[prior.result]} → ${E.titles[v.result]}${v.sample === 'train' ? '。该速度已在学习集中，不计入验证成绩。' : ''}</p>`
          : '';
      $('prediction').innerHTML =
        `<div class="result-band"><p>局部模型预测　<b>${E.titles[v.result]}</b>　<span class="tag">${{ train: '已知样本', validation: '留出点', new: '新速度' }[v.sample]}</span></p>
        <p class="muted">最近学习点 ${label(v.neighbour)} Å/fs，与当前初速相差 ${label(Math.abs(v.neighbour - v.speed))} Å/fs。</p>${comparison}${msg}</div>`;
    }
    function choose(value) {
      try {
        current = L.query(m, value);
        verification = null;
        forecastId = null;
      } catch (e) {
        toast(e.message);
      }
      paint();
    }
    $('query-range').oninput = (e) => choose(label(e.target.valueAsNumber));
    $('query-speed').onchange = (e) => choose(e.target.valueAsNumber);
    $('results')
      .querySelectorAll('[data-speed]')
      .forEach((b) => (b.onclick = () => choose(points[b.dataset.speed].speed)));
    $('results')
      .querySelectorAll('[data-mid]')
      .forEach((b) => (b.onclick = () => choose(Number(b.dataset.mid))));
    $('save-prediction').onclick = () => {
      forecastId = ResearchLog.forecast(current, modelId);
      paint();
      toast('可在「物质与数据」的推理记录中查看');
    };
    $('verify-speed').onclick = () => {
      const f = structuredClone(S.presets[0]);
      f.name = '学习复验 · ' + label(current.speed) + ' Å/fs';
      f.question = '局部最近邻预测为「' + E.titles[current.result] + '」，独立模拟能否复现？';
      f.scene = current.scene;
      verification = E.run(f);
      remember(verification, { modelId, query: current, prior, forecastId });
      paint();
      $('available').textContent = '复验已记入档案，重新学习后更新样本数。';
    };
    $('send-speed').onclick = () =>
      loadWorld(current.scene, { at: verification ? Hydrogen.FRAMES : 0, label: 'AI 复验' });
    $('view-verified').onclick = () => showRecord(verification);
    paint();
  }

  function restoreBatch(row, forecast = null) {
    setScene(row.model.scene, '已存学习批次');
    model = structuredClone(row.model);
    modelId = row.id;
    lo = model.lo;
    hi = model.hi;
    history = model.includeHistory;
    current = structuredClone(forecast?.query || row.current);
    forecastId = forecast?.id ?? null;
    prior = structuredClone(row.prior);
  }
  return { setScene, show, restoreBatch };
}
