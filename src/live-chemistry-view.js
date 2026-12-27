'use strict';

function createChemistryView(api) {
  const {
    now,
    pg,
    tape,
    opt,
    pause,
    play,
    changed,
    flash,
    persist,
    refresh,
    library,
    select,
    download,
    begin,
    choosePanel,
    seek,
    openShelf,
  } = api;
  const D = LiveDynamics,
    L = LiveChemistryLab,
    Q = D.chemistry,
    S = LiveChemistryStudy;
  const research = createStructureView(api);
  const key = 'world-lab.specimens.v1';
  const proposals = new WeakMap();
  let samples = [],
    removed = null,
    protectedShelf = false,
    volatile = false,
    training = null,
    preview = null;
  let focusId = '',
    lastPage = null,
    lastSelection = null,
    work = '9',
    controlWork = '2',
    windowFs = 8,
    moles = '10',
    force = '1',
    open = new Set();
  const f = (n, d = 3) => (Number.isFinite(n) ? (+n.toFixed(d)).toString() : '—');
  const delta = (a, b, d) => (Number.isFinite(a) ? (a > b ? '+' : '') + f(a - b, d) : '—');
  const change = (el, html) => {
    if (el._last !== html) {
      // Preserve focus and pointer capture while numerical readings change.
      if (
        el.childElementCount &&
        (el.hasAttribute('data-edges') ||
          el.hasAttribute('data-dose') ||
          el.hasAttribute('data-reference'))
      ) {
        const tmp = document.createElement('template');
        tmp.innerHTML = html;
        const sync = (a, b) => {
          if (
            a.nodeType !== b.nodeType ||
            a.nodeName !== b.nodeName ||
            a.childNodes.length !== b.childNodes.length
          )
            return false;
          if (a.nodeType === 3) {
            if (a.textContent !== b.textContent) a.textContent = b.textContent;
            return true;
          }
          if (a.nodeType === 1) {
            if (a.hasAttribute('data-idbond') && a.dataset.idbond !== b.dataset.idbond)
              return false;
            for (const k of a.getAttributeNames()) if (!b.hasAttribute(k)) a.removeAttribute(k);
            for (const k of b.getAttributeNames())
              if (a.getAttribute(k) !== b.getAttribute(k)) a.setAttribute(k, b.getAttribute(k));
          }
          return Array.from(a.childNodes).every((c, i) => sync(c, b.childNodes[i]));
        };
        const matches =
          el.childNodes.length === tmp.content.childNodes.length &&
          Array.from(el.childNodes).every((c, i) => sync(c, tmp.content.childNodes[i]));
        if (!matches) el.innerHTML = html;
      } else el.innerHTML = html;
      el._last = html;
    }
  };
  const fail = (err) => flash(err.message || String(err));
  try {
    const stored = JSON.parse(localStorage.getItem(key) || '[]');
    if (!Array.isArray(stored) || stored.length > 80) throw Error();
    for (const entry of stored) {
      try {
        samples.push({ ...L.read(entry.sample), auto: entry.auto === true });
      } catch {
        protectedShelf = true;
      }
    }
  } catch {
    protectedShelf = true;
  }
  function storeShelf() {
    try {
      if (protectedShelf) throw Error();
      localStorage.setItem(
        key,
        JSON.stringify(samples.map(({ sample, auto }) => ({ sample, auto }))),
      );
      volatile = false;
    } catch {
      volatile = true;
    }
    library();
    if (volatile) flash('分子保留在本次会话，请导出样本文件。原样本库未覆盖。');
  }
  function save(id, auto = false) {
    if (samples.length >= 80) {
      if (!auto) throw Error('样本库已满，请先导出并移除旧样本');
      return false;
    }
    const entry = L.read(L.specimen(now(), id));
    if (
      auto &&
      samples.some(
        (x) =>
          x.auto &&
          x.group.formula === entry.group.formula &&
          x.sample.frame === entry.sample.frame &&
          JSON.stringify(x.sample) === JSON.stringify(entry.sample),
      )
    )
      return false;
    samples.unshift({ ...entry, auto });
    if (!auto) {
      storeShelf();
      if (!volatile) flash(entry.group.label + ' 已保存到样本库 · 可跨页放入');
    }
    return true;
  }
  function capture(events) {
    const edges = events.filter((e) => e.type === 'bond');
    if (!edges.length) return;
    const saved = [];
    try {
      for (const g of L.analyze(now())) {
        if (g.bonds.length && edges.some((e) => g.ids.includes(e.a)) && save(g.ids[0], true))
          saved.push(g.label);
      }
      if (saved.length) {
        storeShelf();
        if (!volatile) flash(saved.join('、') + ' 已成键并存入样本库 · 拖动原子或输入拉伸能量');
      } else if (samples.length >= 80) flash('样本库已满，成键已记入场景。可导出 JSON。');
    } catch (e) {
      fail(e);
    }
  }
  function place(i, point) {
    const item = samples[i];
    if (!item) return flash('未找到这个分子样本');
    const pt = point || opt.cursor;
    let id;
    if (
      changed('放入 ' + item.group.label, (w) => {
        id = L.place(w, item.sample, pt);
      })
    ) {
      opt.cursor = null;
      if (now().bodies.length === item.sample.atoms.length) api.focusSample(id);
      select(id);
      choosePanel('chemistry');
      flash('已放入 ' + item.group.label + ' · 采用本页的世界规则');
    }
  }
  const exportSample = (item) =>
    download(
      'world-lab.' +
        item.group.formula +
        (item.group.nuclides ? '-' + item.group.nuclides.join('-') : '') +
        '.json',
      item.sample,
    );
  function shelf(host) {
    host.innerHTML = `<div class="ws-shelf q-shelf">
      <div class="q-title">分子样本 <small>${samples.length} / 80</small><button data-import>导入</button></div>
      <input type="file" accept=".json" hidden>
      ${removed ? '<button data-undo>恢复上次移除的分子</button>' : ''}
      ${
        samples
          .map(
            (
              { group: g, sample: s, auto },
              i,
            ) => `<div class="ws-stored"><button data-place="${i}" draggable="true" title="独立放入 ${g.label}"><span>${g.label} · ${g.bonds.length} 条键<small>${auto ? '成键' : '取样'} ${f(s.frame * D.DT, 1)} fs</small></span></button>
        <button data-dl="${i}" title="导出 ${g.label} 样本">↓</button><button data-remove="${i}" title="移出 ${g.label}">×</button></div>`,
          )
          .join('') || '<p>成键时自动收录。也可以导入分子 JSON。</p>'
      }
    </div>`;
    const file = host.querySelector('input');
    file.onchange = async () => {
      const data = file.files[0];
      if (!data) return;
      try {
        if (data.size > 256 * 1024 || samples.length >= 80)
          throw Error('样本应小于 256 KB，样本库最多 80 份');
        const item = L.read(JSON.parse(await data.text()));
        samples.unshift({ ...item, auto: false });
        storeShelf();
        if (!volatile) flash('已导入 ' + item.group.label + '，点击样本放入当前页');
      } catch (e) {
        fail(e);
      } finally {
        file.value = '';
      }
    };
    host.querySelector('[data-import]').onclick = () => file.click();
    for (const b of host.querySelectorAll('[data-place]')) {
      b.onclick = () => place(+b.dataset.place);
      b.ondragstart = (e) => e.dataTransfer.setData('text/plain', 'specimen:' + b.dataset.place);
    }
    for (const b of host.querySelectorAll('[data-dl]'))
      b.onclick = () => exportSample(samples[+b.dataset.dl]);
    for (const b of host.querySelectorAll('[data-remove]'))
      b.onclick = () => {
        removed = samples.splice(+b.dataset.remove, 1)[0];
        storeShelf();
      };
    const undo = host.querySelector('[data-undo]');
    if (undo)
      undo.onclick = () => {
        if (samples.length >= 80) return flash('样本库已满');
        samples.unshift(removed);
        removed = null;
        storeShelf();
      };
  }
  function plot(el, id, ref) {
    if (!id) {
      el.replaceChildren();
      return;
    }
    const [a, b] = id.split('/').map(Number),
      series = [];
    const t = tape(),
      start = Math.max(0, now().frame - 200);
    for (let i = start; i <= now().frame; i++) {
      const state = t.states[i];
      if (!state) continue;
      const x = D.byId(state, a),
        y = D.byId(state, b);
      if (x && y) series.push({ i, r: WorldPhysics.norm(WorldPhysics.diff(x, y)) });
    }
    if (series.length < 2) {
      el.replaceChildren();
      return;
    }
    const vals = series.map((p) => p.r);
    const low = Math.min(...vals, ref) - 0.012,
      high = Math.max(...vals, ref) + 0.012;
    const Y = (r) => f(43 - (38 * (r - low)) / (high - low), 1);
    const points = series
      .map(
        ({ i, r }) => f(4 + ((i - start) * 290) / Math.max(1, now().frame - start), 1) + ',' + Y(r),
      )
      .join(' ');
    const y = Y(ref);
    el.innerHTML = `<svg viewBox="0 0 300 49" role="img" aria-label="键长随时间变化，虚线表示平衡距离"><path d="M4,${y}H294" stroke="#d2ab65" stroke-dasharray="4 4"/><polyline points="${points}" fill="none" stroke="#68decb" stroke-width="1.7" stroke-linejoin="round"/></svg>
      <div class="q-line q-foot"><span>${f(start / 10, 1)}–${f(now().frame / 10, 1)} fs</span><span>键长 ${f(Math.min(...vals))}–${f(Math.max(...vals))} Å</span></div>`;
  }
  function fit(origin, id, value, box, update) {
    const gen = S.train(origin, id, value, Number(controlWork), windowFs);
    const token = { origin, id, value, count: 0 };
    training = token;
    preview = null;
    function part() {
      if (training !== token) return;
      if (now() !== origin || !box.isConnected || focusId !== id || Number(work) !== value) {
        training = null;
        return;
      }
      try {
        const start = performance.now();
        while (performance.now() - start < 13) {
          const r = gen.next();
          if (r.done) {
            preview = { origin, run: r.value };
            training = null;
            update();
            return;
          }
          token.count = r.value;
        }
        update();
        setTimeout(part, 0);
      } catch (e) {
        training = null;
        fail(e);
        update();
      }
    }
    part();
  }
  function graph(rep) {
    if (!rep.trace?.length) return '';
    const rows = rep.trace,
      ctrl = rep.control;
    const max = Math.max(2.2, ...rows.flatMap((t) => [t.main || 0, t.control || 0]));
    const line = (key, color) => {
      let pts = [];
      for (const t of rows) {
        if (t[key] == null) break;
        pts.push(
          f(5 + (290 * t.step) / S.stepsFor(rep.horizonFs), 2) +
            ',' +
            f(73 - (68 * t[key]) / max, 2),
        );
        if (!t[key + 'Linked']) break;
      }
      const [cx, cy] = (pts.at(-1) || '5,73').split(',');
      return `<polyline points="${pts.join(' ')}" fill="none" stroke="${color}" stroke-width="2"/><circle cx="${cx}" cy="${cy}" r="3.3" fill="${color}"/>`;
    };
    const state = ctrl.brokenAt
      ? f(ctrl.brokenAt * 0.1, 1) + ' fs 断开'
      : ctrl.done
        ? '保持连接'
        : ctrl.editedAt
          ? '因编辑中止'
          : '观察中';
    return `<div class="q-traces"><div class="q-line"><span>实算 ${f(rep.prediction.work)} eV</span><span>对照 ${f(ctrl.work)} eV · ${state}</span></div>
      <svg viewBox="0 0 300 80" role="img" aria-label="起点相同的两次拉伸，曲线止于断键或观察窗结束"><path d="M5 5V73H295M5 39H295" stroke="#43516b" fill="none"/>${line('control', '#ffbd77')}${line('main', '#70e4c0')}</svg>
      <div class="q-line q-foot"><span>0–${rep.horizonFs} fs · 至首次断开</span><span>0–${f(max, 2)} Å</span></div></div>`;
  }
  function studyMarkup(run, result) {
    const { prediction: p, mae, correct, check, actual: a } = result;
    const observed = a
      ? a.editedAt
        ? '有额外编辑，本次不评分'
        : a.done
          ? (a.brokenAt
              ? '第 ' + f(a.brokenAt / 10, 1) + ' fs 断开'
              : result.horizonFs + ' fs 内保持连接') +
            ' · ' +
            (a.correct ? '判对' : '判错') +
            ' · 峰值误差 ' +
            f(a.error, 4) +
            ' Å'
          : '已核对 ' +
            a.steps +
            ' / ' +
            S.stepsFor(result.horizonFs) +
            ' 步 · 峰值 ' +
            f(a.peak, 4) +
            ' Å'
      : '预测已冻结 · 点击「施加拉伸并核对」同步计算两组';
    const series = S.ordered(run);
    const intervals = series
      .slice(1)
      .flatMap((o, i) =>
        (o.brokenAt == null) !== (series[i].brokenAt == null) ? [[series[i].work, o.work]] : [],
      );
    const nearest = intervals.sort(
      ([x, y], [a, b]) => Math.abs(x + y - 2 * p.work) - Math.abs(a + b - 2 * p.work),
    )[0];
    const hint = nearest
      ? `<div>相邻结果不同 · ${nearest.map((n) => f(n, 4)).join(' / ')} eV${intervals.length > 1 ? '（另有不同区间）' : ''}</div>`
      : `<div class="q-warning">训练只观察到${result.trainingBreaks ? '断开' : '维持'}，未找到分界。${result.horizonFs < 24 && !result.trainingBreaks ? '可尝试延长观察窗。' : '可改变初速或成键规则再测。'}</div>`;
    return `<div class="q-model"><strong>${a ? f(run.first * D.DT, 1) + ' fs 起 · ' : ''}${run.id} · ${f(p.work)} eV → ${p.broken ? '预计断开' : '预计维持'}</strong>
      <div>${result.horizonFs} fs 内峰值 ${f(p.peak, 4)} Å${p.outside ? ' · 超出训练区间' : ''}</div>
      <div class="q-learn-strip">${series
        .map(
          (row) =>
            `<i class="${row.brokenAt ? 'q-broken' : ''}" title="${row.work} eV · ${row.brokenAt ? '断开' : '维持'}"></i>`,
        )
        .join('')}</div>
      <div>11 组初始 + ${run.probes.length} 组主动探测 · 橙色断开 ${result.trainingBreaks} 组</div>${hint}
      <div>留出判对 ${result.baselineCorrect} → ${correct} / ${check.length} · 峰值 MAE ${f(mae, 4)} Å</div>
      <div class="q-observed">${observed}</div>${graph(result)}</div>`;
  }
  function mount(host) {
    const same = pg() === lastPage;
    if (!same) {
      const setting = pg().bondStudy ?? proposals.get(pg());
      work = String(setting?.work ?? 9);
      controlWork = String(setting?.control ?? 2);
      windowFs = setting?.windowFs ?? 8;
      moles = '10';
      force = '1';
      open = new Set();
      lastSelection = pg().selected;
      focusId = setting?.id || '';
      preview = null;
      lastPage = pg();
    }
    const top = same && host.querySelector('.q-view') ? host.scrollTop : 0;
    training = null;
    const s = Q.params(now());
    host.innerHTML = `<div class="q-view">
      <div class="q-block q-head">
        <div class="q-flex"><select aria-label="选择分子初态" data-scene>${Object.entries(L.starts)
          .map(
            ([k, v]) =>
              `<option value="${k}" ${k === pg().macroStarter ? 'selected' : ''}>${v}</option>`,
          )
          .join('')}</select><button data-act="new">新页实验</button></div>
        <label class="q-flex q-stop">新页暂停步数 <input data-stop type="number" inputmode="numeric" min="1" max="10000" step="1" placeholder="连续" value="${L.timedPause(pg().edits[0].state) || ''}" aria-label="新页暂停步数"><small>每步 0.1 fs</small></label>
        <div data-formula></div>
        <button data-act="unfold" class="q-restart" hidden>展开选中 H₂ 并启用多体规则</button>
        <div class="q-line q-selection"><div data-groups class="q-flex q-groups"></div><button data-act="all">整组选中</button></div>
        <div class="q-flex q-shortcuts"><button class="q-main" data-act="jump">拉伸实验 ↓</button><button data-act="save">保存分子</button><button data-act="shelf" aria-label="打开样本库">样本库</button><button data-act="download">导出样本</button></div>
      </div>
      <div data-instruments class="xl-tabs"></div><div data-research hidden></div>
      <div data-standard><div class="q-block">
        <div class="q-title">键与结构 <small data-moment></small><button data-act="control">改坐标 / 速度</button></div>
        <div data-edges></div>
        <div data-plot></div>
        <div data-reading></div>
        <div data-reference></div>
      </div>
      <div class="q-block" data-lab>
        <div class="q-title">拉伸实验 <small>等大反向冲量</small></div>
        <label class="q-flex q-window">观察窗 <select data-window aria-label="拉伸观察窗">${S.windows.map((n) => `<option value="${n}" ${windowFs === n ? 'selected' : ''}>${n} fs · ${S.stepsFor(n)} 步</option>`).join('')}</select><small>0 &lt; 能量 ≤ 50 eV</small></label>
        <div class="q-flex q-study">
          <label>实算 <input data-work type="number" min="0" max="50" step="any" aria-label="拉伸能量" value="${work}"> eV</label>
          <label>对照 <input data-control type="number" min="0" max="50" step="any" aria-label="对照能量" value="${controlWork}"> eV</label>
        </div>
        <div class="q-flex q-study-actions"><button data-act="learn">AI 预测</button>
          <button class="q-main" data-act="stretch">施加拉伸</button>
        </div>
        <div data-model></div>
        <div class="q-flex q-study-actions"><button data-act="fork" hidden>另页运行对照</button><button data-act="export" hidden>导出学习数据</button></div>
        <button class="q-restart" data-act="restart" hidden>从拉伸前另开一页</button>
      </div>
      <details data-box="rotor"><summary>转动常数 · 光谱对照</summary>
      <div class="q-block"><div data-rotor></div>
      <p>按当前构型和所选同位素质量（未标记时用 ¹H、¹²C、¹⁴N、¹⁶O）计算主惯量（u·Å²）与刚性转子常数（cm⁻¹）。转动常数未参与拟合，键长和角度已参考实验值。忽略振动平均，瞬时值会随运动改变。线性分子仅对比 B。</p></div></details>
      <details data-box="batch"><summary>跨层级取样 · 宏观受力</summary>
        <div class="q-block">
        <div class="q-flex">
          <label>取样 <input data-moles aria-label="取样量" type="number" min="0" step="1" value="${moles}"> mol</label>
          <label>推力 X <input data-force aria-label="水平推力" type="number" step="0.1" value="${force}"> N</label>
        </div>
        <div data-dose></div>
        <button class="q-restart" data-act="track" hidden>全部载荷同框</button>
        <div class="q-flex q-study-actions"><button data-act="dose">放入等质量载荷</button><button class="q-main" data-act="double">同力对照 · 1× / 2×</button></div>
        <p>同力对照一次放入两球，第二球的取样量加倍。Fₓ/m 只计算当前推力，实算值取上一步 Δvₓ/Δt，碰撞和其他力会影响结果。</p>
        <p>按元素组成换算样本质量。刚体半径 0.25 m，初速为零。首次启用宏观环境时重力为零。微观与宏观按不同时间尺度同步推进，不模拟流体。</p>
        </div>
      </details>
      <details data-box="settings"><summary>调整成键规则</summary>
        <div class="q-block">
        ${Object.entries(Q.fields)
          .map(
            ([k, [label, , min, max, step, unit]]) =>
              `<label class="q-field">${label}<input type="number" data-param="${k}" min="${min}" max="${max}" step="${step}" value="${s[k]}"><small>${unit}</small></label>`,
          )
          .join('')}
        <label class="q-field">N–O 有效键<select aria-label="氮氧相互作用" data-nitrogen-oxygen><option value="off">关</option><option value="on" ${s.nitrogenOxygen ? 'selected' : ''}>开</option></select></label>
        ${s.site ? `<p>局部角势 ${s.site.toUpperCase()} · ${s.stateAngle.toFixed(2)}°。恢复默认值会清除此角势。</p>` : ''}
        <div class="q-flex"><button data-act="apply" class="q-main">应用本页</button><button data-act="reset">恢复默认值</button></div>
        <p>关闭 N–O 相互作用会解除本页已有的氮氧连接，位置和速度保持不变。势阱深度为 0 时解除连接。平衡键长决定作用范围，耗散将相对运动能量传给隐式环境。</p>
        </div>
      </details>
      <details data-box="events"><summary>形成与断开记录</summary><div class="q-block" data-history></div></details>
      <details data-box="about"><summary>模型如何判定</summary><div class="q-block">
        <p>H、C、N、O 的容量为 1、4、3、2。成键通道包括 O–H、C–H、N–H、C–C、C=O、O=O 和 N≡N。双氢沿用独立模型。C、N、O 视作中性原子。</p>
        <p>先按占用和归一化距离分配候选。距离不超过平衡长度的 1.32 倍，且相对动能加径向势能低于 −0.01 eV，持续满足设定时长才成键。拉至 2.12 倍、阻断作用或拆出组分会断键。</p>
        <p>参考几何用于设定模型参数。匹配只考虑组成与连接，无法推断真实反应路线、稳定性或相态。质量按 <a target="_blank" rel="noopener noreferrer" href="https://ciaaw.org/abridged-atomic-weights.htm">CIAAW 简化原子量</a> 换算。</p>
      </div></details>
      </div>
    </div>`;
    const box = host.querySelector('.q-view');
    const instruments = research.mount(box);
    const get = (name) => box.querySelector('[data-' + name + ']');
    const action = (name) => box.querySelector('[data-act="' + name + '"]');
    let group,
      bond,
      lastResult = null;
    const update = () => {
      const w = now(),
        out = D.inspectChem(w),
        groups = L.analyze(w, out);
      const sel = pg().selected;
      action('unfold').hidden = D.byId(w, sel)?.k !== 'm';
      group = L.focus(groups, sel);
      instruments.sync(w, out, group);
      const links = group
        ? out.links.filter((p) => group.ids.includes(p.a.id) || group.ids.includes(p.b.id))
        : [];
      const available = group?.bonds || [];
      if (sel !== lastSelection) {
        focusId = '';
        lastSelection = sel;
      }
      action('all').disabled = !available.length;
      bond =
        available.find((e) => e.id === focusId) ||
        available.find((e) => e.a === sel || e.b === sel) ||
        available[0];
      focusId = bond?.id || '';
      opt.bondId = focusId;
      const link = links.find((l) => l.id === focusId) || links[0];
      const ref = group?.reference;
      const loose = groups.filter((g) => !g.bonds.length);
      const total = w.chem?.edges.length || 0;
      const logo =
        group && (available.length || total)
          ? group.label
          : out.atoms.length
            ? out.atoms
                .map((o) => Q.symbol(o))
                .slice(0, 5)
                .join(' · ')
            : '待添加';
      const subtitle = available.length
        ? ref
          ? ref.name + ' · 结构匹配'
          : group.nuclides
            ? '已标记同位素'
            : L.gasMatch(group)
              ? '可核对气相热容'
              : '未收录的结构'
        : group && total
          ? '选中的是游离原子'
          : '等待持续束缚';
      change(
        get('formula'),
        `<div class="q-name"><strong>${logo}</strong><div>${subtitle}<small>${available.length ? f(group.molar, 5) + ' g/mol' : total ? '点击下方分子切换' : '可直接拖动原子'}</small></div>
        <small>全页 ${total} 条键<br>${loose.length} 个游离原子</small></div>`,
      );
      change(
        get('groups'),
        groups
          .map(
            (g) =>
              `<button data-id="${g.ids[0]}" aria-pressed="${g === group}" title="选择原子 ${g.ids.join('、')}">${g.label} <small>#${g.ids[0]}</small></button>`,
          )
          .join(''),
      );
      for (const k of ['save', 'download', 'dose']) action(k).disabled = !available.length;
      get('moment').textContent = f(w.frame * D.DT, 1) + ' fs';
      change(
        get('edges'),
        available.length
          ? available
              .map(
                (b) =>
                  `<button class="q-bond" data-idbond="${b.id}" aria-pressed="${b === bond}"><b>${b.label}</b><span>${b.r.toFixed(4)} Å</span><span>${f(b.energy)} eV</span></button>`,
              )
              .join('')
          : links.length
            ? links
                .map((l) => {
                  const pending = w.chem?.pending.find((p) => p.a === l.a.id && p.b === l.b.id);
                  const status = pending
                    ? f((w.frame - pending.since + 1) * D.DT, 1) + ' / ' + Q.params(w).dwell + ' fs'
                    : l.r > 1.32 * l.r0
                      ? '距离偏大'
                      : l.E >= -0.01
                        ? '能量偏高'
                        : '候选';
                  return `<div class="q-line"><b>${Q.tag(l.a)} · ${Q.tag(l.b)}</b><span>${f(l.r, 4)} Å</span><span>${status}</span></div>`;
                })
                .join('')
            : `<p>${Q.params(w).depth === 0 ? '成键势已关闭，可在下方恢复默认规则。' : out.atoms.length ? '靠近可成键的原子，观察虚线何时变成实线。请检查隔离平面与可用价态。' : '从左侧加入 C、N、O 和 H，或在新页运行上方初态。'}</p>`,
      );
      plot(get('plot'), link?.id, link?.r0);
      const q = group?.valence.find((v) => v.id === sel) || group?.valence[0],
        atom = q && D.byId(w, q.id);
      change(
        get('reading'),
        (q
          ? `<div class="q-line"><span>${Q.tag(atom)} 占用 ${q.used} / ${q.total}</span><span>成键合力 ${f(WorldPhysics.norm(out.forces.get(atom)), 4)} eV/Å</span></div>`
          : '') +
          (bond
            ? `<div class="q-line"><span>伸缩 ${f(bond.dr, 4)} Å/fs</span><span>已连接 ${f((w.frame - bond.since) * D.DT, 1)} fs</span></div>`
            : '') +
          (group?.angles.length
            ? `<div class="q-line"><span>平均键角</span><b>${f(group.meanAngle, 3)}°</b><span>${group.angles.length} 个角</span></div>`
            : ''),
      );
      change(
        get('reference'),
        ref
          ? `<div class="q-ref"><div class="q-line"><a target="_blank" rel="noopener noreferrer" href="${ref.url}">NIST · ${ref.name} ↗</a><small>几何校准参考</small></div>
        <div class="q-line"><span>键长 ${ref.r} Å</span><span>平均偏差 ${delta(group.meanLength, ref.r, 4)} Å</span></div>
        ${ref.theta != null ? `<div class="q-line"><span>键角 ${ref.theta}°</span><span>平均偏差 ${delta(group.meanAngle, ref.theta, 3)}°</span></div>` : ''}</div>`
          : available.length
            ? '<p>当前连接未匹配参考库。可保存并继续观察。</p>'
            : '',
      );
      if (open.has('rotor')) {
        const axes = group?.rotor?.axes;
        change(
          get('rotor'),
          axes
            ? `<table class="q-rotor"><thead><tr><th>轴</th><th>主惯量</th><th>推算</th><th>参考</th><th>偏差</th></tr></thead><tbody>${axes
                .filter((x) => !ref || x.reference !== null)
                .map(
                  (x) =>
                    `<tr><td>${x.axis}</td><td>${f(x.moment, 4)}</td><td>${f(x.value, 4)}</td><td>${f(x.reference, 5)}</td><td>${x.errorPct == null ? '—' : f(x.errorPct, 2) + '%'}</td></tr>`,
                )
                .join('')}</tbody></table>`
            : '<p>选择已成键的组分可查看主惯量。</p>',
        );
      }
      const virtual =
        preview?.origin === w &&
        preview.run.id === focusId &&
        preview.run.work === Number(work) &&
        preview.run.control === Number(controlWork) &&
        preview.run.windowFs === windowFs
          ? preview.run
          : null;
      const actual = pg().bondStudy && S.report(tape());
      const pending = training?.origin === w;
      if (preview && preview.origin !== w) preview = null;
      for (const k of ['learn', 'stretch'])
        action(k).disabled = (!bond || pending) && !(pending && k === 'learn');
      action('learn').textContent = pending ? '取消' : 'AI 预测';
      action('stretch').textContent = virtual ? '施加拉伸并核对' : '施加拉伸';
      lastResult = virtual
        ? { run: virtual, result: S.score(virtual) }
        : actual
          ? { run: pg().bondStudy, result: actual }
          : null;
      change(
        get('model'),
        pending
          ? `<p>已计算 ${training.count} 组 · 最多 20 组，优先探测临界区…</p>`
          : lastResult
            ? studyMarkup(lastResult.run, lastResult.result)
            : '<p>点 AI 预测，从当前帧预测是否断开和截至首次断开时的最大键长，再施加拉伸查看两条曲线。直接拉伸只施加实算能量。</p>',
      );
      action('export').hidden = !lastResult || pending;
      action('fork').hidden = !actual || !!virtual || pending;
      action('restart').hidden = action('fork').hidden;
      if (open.has('batch')) {
        let dose = '先选一个已成键的分子。';
        try {
          const d = L.dose(group, Number(moles));
          dose =
            group.label +
            ' · ' +
            f(d.kg * 1000, 5) +
            ' g，单看推力 aₓ = ' +
            f(Number(force) / d.kg, 4) +
            ' m/s²';
        } catch (err) {
          dose = safe(err.message);
        }
        const batches = w.bodies.filter((o) => o.batch);
        action('dose').disabled = action('double').disabled = !available.length;
        action('track').hidden = !batches.length;
        const tracking = opt.follow === 'loads';
        action('track').setAttribute('aria-pressed', String(tracking));
        action('track').textContent = tracking ? '退出载荷跟随' : '全部载荷同框';
        change(
          get('dose'),
          `<p>${dose}</p>` +
            batches
              .map((o) => {
                const b = L.loadReading(w, o);
                return `<button data-id="${o.id}" aria-pressed="${sel === o.id}"><span>${L.sub(o.batch.formula)} #${o.id} · ${f(b.moles, 3)} mol · ${f(1000 * b.kg, 4)} g</span>
                <span class="q-line"><span>Fₓ/m ${f(b.forceOnlyAx, 4)}</span><b>实算 ${f(b.actualAx, 4)} m/s²</b></span>
                <small>速度 ${f(b.vx, 4)} m/s · 推力 ${f(b.fx, 3)} N</small></button>`;
              })
              .join(''),
        );
      }
      if (open.has('events'))
        change(
          get('history'),
          w.events
            .filter((e) =>
              [
                'h',
                'bond',
                'cleave',
                'swap',
                'vibration',
                'spectrum',
                'reaction',
                'stretch',
                'place',
                'dose',
                'break',
              ].includes(e.type),
            )
            .slice(-20)
            .reverse()
            .map(
              (e) =>
                `<button data-seek="${e.frame}">${D.eventTime(w, e.type, e.frame)} · ${safe(e.text)}</button>`,
            )
            .join('') || '<p>暂无变化</p>',
        );
    };
    for (const el of box.querySelectorAll('details')) {
      el.open = open.has(el.dataset.box);
      el.ontoggle = () => {
        if (!box.isConnected) return;
        if (el.open) open.add(el.dataset.box);
        else open.delete(el.dataset.box);
        update();
      };
    }
    get('window').onchange = (e) => {
      windowFs = Number(e.target.value);
      training = null;
      preview = null;
      update();
    };
    get('work').oninput = (e) => {
      work = e.target.value;
      training = null;
      preview = null;
      update();
    };
    get('control').oninput = (e) => {
      controlWork = e.target.value;
      training = null;
      preview = null;
      update();
    };
    get('moles').oninput = (e) => {
      moles = e.target.value;
      update();
    };
    get('force').oninput = (e) => {
      force = e.target.value;
      update();
    };
    box.onclick = (e) => {
      const target = e.target.closest('button');
      if (!target || target.disabled) return;
      const b = target.dataset;
      try {
        if (b.id) {
          focusId = '';
          select(+b.id);
          return;
        }
        if (b.idbond) {
          focusId = b.idbond;
          preview = null;
          training = null;
          update();
          return;
        }
        if (b.seek) {
          seek(+b.seek);
          return;
        }
        switch (b.act) {
          case 'unfold': {
            pause();
            let id;
            if (
              changed('H₂ 转为多体原子体系', (w) => {
                id = L.unfold(w, pg().selected);
              })
            ) {
              instruments.section('electron');
              select(id);
              play();
            }
            return;
          }
          case 'new':
            if (!get('stop').validity.valid) throw Error('暂停步数可留空或填写 1 至 10000 的整数');
            begin(get('scene').value, Number(get('stop').value));
            break;
          case 'all':
            api.group(group.ids);
            break;
          case 'control':
            choosePanel('controls');
            break;
          case 'shelf':
            openShelf();
            break;
          case 'jump':
            instruments.section('structure');
            get('lab').scrollIntoView({ block: 'start', inline: 'nearest' });
            get('window').focus({ preventScroll: true });
            break;
          case 'save':
            save(group.ids[0]);
            break;
          case 'download':
            exportSample({ group, sample: L.specimen(now(), group.ids[0]) });
            break;
          case 'restart': {
            pause();
            const s = pg().bondStudy;
            api.fork((p) =>
              proposals.set(p, { id: s.id, work: s.work, control: s.control, windowFs }),
            );
            flash('已回到拉伸前。可调整观察窗，重新预测。');
            break;
          }
          case 'fork':
            pause();
            api.fork();
            break;
          case 'learn':
            if (training) {
              training = null;
              update();
              return;
            }
            pause();
            persist();
            fit(now(), bond.id, Number(work), box, update);
            break;
          case 'stretch': {
            const value = Number(work),
              id = bond.id;
            const run =
              preview?.origin === now() &&
              preview.run.id === id &&
              preview.run.work === value &&
              preview.run.control === Number(controlWork) &&
              preview.run.windowFs === windowFs
                ? preview.run
                : null;
            pause();
            if (
              changed('拉伸 ' + bond.label + ' · ' + value + ' eV', (w) => L.pulse(w, id, value))
            ) {
              if (run) {
                pg().bondStudy = run;
                persist();
                refresh();
              }
              play();
            }
            break;
          }
          case 'export':
            if (lastResult) download('world-lab.stretch.json', lastResult);
            break;
          case 'track': {
            const first = now().bodies.find((o) => o.batch);
            if (first && opt.follow !== 'loads' && !D.byId(now(), pg().selected)?.batch)
              select(first.id);
            api.trackLoads(opt.follow !== 'loads');
            break;
          }
          case 'double':
          case 'dose': {
            const both = b.act === 'double';
            if (!force.trim()) throw Error('请填写水平推力');
            pause();
            let ids;
            if (
              changed((both ? '同力对照 ' : '取样 ') + group.label, (w) => {
                ids = L.loads(w, group.ids[0], Number(moles), Number(force), both).map((o) => o.id);
              })
            ) {
              select(ids[0]);
              if (both) api.trackLoads(true);
              flash('已放入载荷 ' + ids.join('、') + ' · 点继续计算，观察受力与速度变化');
            }
            break;
          }
          case 'reset':
          case 'apply': {
            const patch = {
              ...Q.defaults,
              nitrogenOxygen:
                b.act === 'apply' && box.querySelector('[data-nitrogen-oxygen]').value === 'on',
            };
            if (b.act === 'reset') patch.site = null;
            if (b.act === 'apply')
              for (const input of box.querySelectorAll('[data-param]')) {
                if (!input.value.trim()) throw Error('请填写全部成键参数');
                patch[input.dataset.param] = input.valueAsNumber;
              }
            if (changed('修改中性原子的成键规则', (w) => Q.configure(w, patch)))
              flash('成键规则已应用到本页');
            break;
          }
        }
      } catch (err) {
        fail(err);
      }
    };
    update();
    host.scrollTop = top;
    return update;
  }
  return { mount, shelf, place, capture };
}
