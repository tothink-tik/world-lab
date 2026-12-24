'use strict';
// A single pending job belongs to one page and one snapshot. Forecast steps
// run in small slices. Only a completed job may replace a notebook record.
function createChainView({
  persist,
  page,
  now,
  currentTape,
  cur,
  pause,
  commit,
  isMoving,
  setPreview,
  repaint,
  flash,
  nextName,
  seek,
  output,
  save,
  report,
  sample,
  followPaths,
  edit,
}) {
  const RV = LiveResolutionView,
    K = LiveChain,
    E = LiveChainEvidence,
    D = LiveDynamics,
    M = D.macro,
    B = M.body,
    N = LiveNotebook;
  const cached = new Map(),
    keys = new WeakMap(),
    preferences = new WeakMap();
  let job = null,
    active = null,
    base = null,
    visible = true,
    lastMessage = '',
    current = null,
    comparison = null;
  const esc = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const fmt = (x) => (Number.isFinite(x) ? String(+x.toPrecision(4)) : '—');
  const name = (o) =>
    now().hinges?.filter((h) => h.a === o?.id).length >= 2
      ? '车架 ' + o.id
      : B.body(o)
        ? B.name(o)
        : (D.labels[o?.k] || '对象') + ' ' + o?.id;
  const key = (r) => {
    if (!keys.has(r)) keys.set(r, JSON.stringify(r));
    return keys.get(r);
  };
  const get = (r) => (r ? cached.get(key(r)) : null);
  const show = () => (visible && active && now().frame >= active.first ? active : null);
  const calc = () => {
    if (!active) return null;
    if (current !== now() || !comparison) {
      current = now();
      comparison = E.measure(currentTape(), active, base);
    }
    return comparison;
  };
  const sync = () => {
    const c = page().chain;
    if (!c && active) {
      base = active = comparison = null;
      setPreview(null);
      return;
    }
    if (!c) return;
    const recent = c.recent && now().frame >= c.recent.seed.frame;
    const r = recent ? c.recent : c.root;
    const a = get(r);
    if (!a) return;
    const prior = recent ? get(c.root) : null;
    if (active?.states !== a.states || prior !== base) {
      base = prior;
      active = base ? { ...a, prior: base } : a;
      comparison = null;
    }
    setPreview(show());
  };
  function cancel(reason = '') {
    if (!job) return;
    job = null;
    lastMessage = reason;
  }
  function run(c, mode, branch) {
    if (job) return;
    const start = now(),
      source = page(),
      t = currentTape();
    const task = (job = { percent: 0, mode });
    lastMessage = '';
    const pool = [c.root, c.recent].filter((r) => r && !get(r));
    const total = pool.reduce((n, r) => n + r.span * K.paths(r).length, 0);
    let it = null,
      steps = 0;
    const loop = () => {
      if (job !== task) return;
      if (source !== page() || t !== currentTape() || (mode !== 'restore' && start !== now())) {
        cancel('场景已变动，已取消本次预测。');
        repaint();
        return;
      }
      try {
        const t0 = performance.now();
        while (pool.length) {
          const r = pool[0];
          it ??= K.integrate(r);
          const item = it.next();
          if (item.done) {
            cached.set(key(r), item.value);
            pool.shift();
            it = null;
            if (cached.size > 8)
              for (const [k] of cached) {
                if (k !== key(c.root) && (!c.recent || k !== key(c.recent))) {
                  cached.delete(k);
                  break;
                }
              }
          } else steps++;
          if (performance.now() - t0 > 14) {
            task.percent = Math.round((steps / total) * 100);
            repaint();
            setTimeout(loop, 0);
            return;
          }
        }
        job = null;
        if (mode !== 'restore') {
          visible = true;
          lastMessage = '';
          commit(c, mode === 'play', branch);
        } else {
          sync();
          repaint();
        }
      } catch (e) {
        job = null;
        lastMessage = e.message;
        flash(e.message);
        repaint();
      }
    };
    if (total) {
      if (mode !== 'restore') repaint();
      setTimeout(loop, 0);
    } else loop();
  }
  function activate() {
    cancel();
    lastMessage = '';
    active = base = comparison = current = null;
    visible = true;
    if (page().chain) {
      const c = page().chain;
      if (get(c.root) && (!c.recent || get(c.recent))) sync();
      else run(c, 'restore');
    }
  }
  function toggle() {
    if (!active) {
      if (page().chain && !job) run(page().chain, 'restore');
      return;
    }
    visible = !visible;
    sync();
    repaint();
  }
  function start(opts, mode, rebase = false) {
    if (isMoving()) throw Error('请先放下对象。');
    if (page().frame < page().end && mode === 'play')
      throw Error('此处有后续记录。可先只冻结预测，或回到最新一步继续。');
    pause();
    const next = rebase
      ? K.rebase(page().chain, now(), { target: opts.target, range: opts.range, reuse: opts.reuse })
      : K.make(K.freeze(now(), opts));
    if (
      !rebase &&
      page().macroStarter === 'fall' &&
      now().frame === 0 &&
      [1, 2].includes(opts.target)
    ) {
      next.external = LiveFreeFall.record(opts.target);
    }
    run(next, mode);
  }
  function fork(choice, here, opts) {
    if (isMoving()) throw Error('请先放下对象。');
    pause();
    const p = (here ? K.forkHere : K.fork)(
      currentTape(),
      choice,
      nextName() + ' · ' + choice.title,
      opts,
    );
    p.chain = K.rebase(p.chain, new N.Tape(p).now, { reuse: opts.reuse });
    if (page().chain.external) p.chain.external = structuredClone(page().chain.external);
    p.rate = page().rate || 0.5;
    p.selected = p.chain.recent.target;
    delete p.particle;
    run(p.chain, 'play', p);
  }
  function graph(m, linear) {
    const r = m.rows,
      old = r.some((x) => x.previous != null);
    const max = Math.max(
      1e-6,
      ...r.map((x) => Math.max(x.position, linear ? x.linear : 0, x.previous || 0)),
    );
    const x = (frame) => +(((frame - m.first) / (m.last - m.first)) * 274 + 5).toFixed(2);
    const y = (v) => +(73 - (65 * v) / max).toFixed(2);
    const path = (key, color) => {
      const a = r.filter((e) => Number.isFinite(e[key]));
      if (!a.length) return '';
      const d = a
        .map(
          (v, i) =>
            (!i || a[i - 1].frame !== v.frame - 1 ? 'M' : 'L') + x(v.frame) + ' ' + y(v[key]),
        )
        .join(' ');
      return (
        '<path d="' +
        d +
        '" stroke="' +
        color +
        '" stroke-width="1.8" fill="none"/><circle cx="' +
        x(a.at(-1).frame) +
        '" cy="' +
        y(a.at(-1)[key]) +
        '" r="2.6" fill="' +
        color +
        '"/>'
      );
    };
    return (
      '<div class="lc-scale">' +
      E.distance(max) +
      '</div><svg viewBox="0 0 284 81" role="img" aria-label="逐步三维平均位置偏差"><path d="M5 8h274 M5 40h274 M5 73h274" stroke="#365063" stroke-dasharray="3 3"/>' +
      [...new Set(m.observed.map((e) => e.frame))]
        .map((i) => '<path d="M' + x(i) + ' 7v66" stroke="#8fa0ba" opacity=".21"/>')
        .join('') +
      (linear ? path('linear', '#83b7fc') : '') +
      path('previous', '#ffbc72') +
      path('position', '#59e0c3') +
      '</svg><div class="lc-between"><span>' +
      m.first +
      ' 步</span><span class="lc-green">' +
      (old ? '重推' : '预测') +
      '</span>' +
      (old ? '<span class="lc-old">原预测</span>' : '') +
      (linear ? '<span style="color:#83b7fc">匀速</span>' : '') +
      '<span>' +
      m.last +
      ' 步</span></div>'
    );
  }
  function gasPlot(m, id) {
    const gas = m.gas.find((x) => x.id === id) || m.gas[0];
    if (!gas) return '<p>第一步后开始记录取样、压强和活塞行程。</p>';
    const rows = m.rows.flatMap((x) => {
      const s = x.cells.find((u) => u.id === gas.id);
      return s ? [{ ...s, frame: x.frame }] : [];
    });
    const start = Math.max(
      m.first,
      Math.min(gas.fill ?? Infinity, gas.predictedFill ?? Infinity, m.until) - 8,
    );
    const near = rows.filter((x) => x.frame >= start);
    const x = (n) => +(((n - start) / Math.max(2, m.last - start)) * 269 + 7).toFixed(2);
    const y = (v, max) => +(62 - (55 * v) / max).toFixed(2);
    const plot = (k, title, unit, mean, peak) => {
      const max = Math.max(0.001, ...near.flatMap((x) => [x.actual[k], x.predicted[k]]));
      const path = (key, color, dash) => {
        const d = near
          .filter((s) => s[key][k] != null)
          .map((s, i) => (i ? 'L' : 'M') + x(s.frame) + ' ' + y(s[key][k], max))
          .join(' ');
        return (
          '<path d="' +
          d +
          '" stroke="' +
          color +
          '" stroke-width="1.9" fill="none" stroke-dasharray="' +
          dash +
          '"/>'
        );
      };
      const peakAt = rows.find((s) => Math.abs(s.actual[k] - s.predicted[k]) === peak)?.frame;
      return (
        '<div class="lc-chart"><div class="lc-between"><b>' +
        title +
        ' ' +
        unit +
        '</b><span class="lc-green">' +
        fmt(gas.latest.actual[k]) +
        '</span><span class="lc-old">' +
        fmt(gas.latest.predicted[k]) +
        '</span></div>' +
        '<svg viewBox="0 0 284 69" role="img" aria-label="' +
        title +
        '预测与实时模拟"><path d="M7 7h269 M7 34h269 M7 62h269" stroke="#365063" stroke-dasharray="3 3"/>' +
        path('actual', '#59e0c3', 'none') +
        path('predicted', '#ffbc72', '4 3') +
        '</svg>' +
        '<div class="lc-between"><span>' +
        start +
        ' 步</span><span>0 – ' +
        fmt(max) +
        ' ' +
        unit +
        '</span><span>' +
        m.last +
        ' 步</span></div>' +
        '<p>平均差 ' +
        (k === 'stroke' ? E.distance(mean) : fmt(mean) + ' kPa') +
        ' · 峰值差 ' +
        (k === 'stroke' ? E.distance(peak) : fmt(peak) + ' kPa') +
        (peakAt && peak > 0
          ? ' <button data-peak="' + peakAt + '" type="button">第 ' + peakAt + ' 步</button>'
          : '') +
        '</p></div>'
      );
    };
    const event = m.links.links.find(
      (x) =>
        (x.observed || x.predicted).kind === 'fill' && (x.observed || x.predicted).id === gas.id,
    );
    const delta =
      event?.observed && event.predicted ? event.predicted.frame - event.observed.frame : null;
    const timeline =
      '取样 · 预测 ' +
      (event?.predicted?.frame ?? '—') +
      ' 步 / 模拟 ' +
      (event?.observed?.frame ?? '—') +
      ' 步' +
      (delta == null
        ? ''
        : delta === 0
          ? ' · 同步'
          : ' · 预测' + (delta > 0 ? '晚 ' : '早 ') + Math.abs(delta) + ' 步');
    return (
      '<p>' +
      timeline +
      '</p>' +
      plot('pressure', '氢分压', 'kPa', gas.pressureMAE, gas.peakPressure) +
      (gas.strokeMAE != null
        ? plot('stroke', '活塞行程', 'm', gas.strokeMAE, gas.peakStroke)
        : '') +
      '<small>按步号对齐。微观每步 0.1 fs，宏观每步 0.05 s。分子用作样本模板，取样量单独设定。</small>'
    );
  }
  function ledger(m, all) {
    const links = all && m.previous ? m.previous : m.links;
    return (
      links.links
        .map(({ observed: a, predicted: p, state, delta }, i) => {
          const e = a || p,
            visit = a || p.frame <= m.until;
          const timing = Number.isFinite(e.fs)
            ? fmt(p?.fs) + ' → ' + fmt(a?.fs) + ' fs'
            : (p ? fmt(p.seconds) : '—') + ' → ' + (a ? fmt(a.seconds) : '—') + ' s';
          return (
            '<button type="button" class="lc-event" data-state="' +
            state +
            '" data-link="' +
            i +
            '" ' +
            (visit ? 'data-seek="' + e.frame + '"' : '') +
            ' title="' +
            (visit ? '回看第 ' + e.frame + ' 步' : '等待该时刻') +
            '"><b>' +
            e.frame +
            '</b><span>' +
            esc(e.title) +
            '<small>' +
            timing +
            '</small></span><em>' +
            E.status[state] +
            '</em></button>'
          );
        })
        .join('') || '<p>窗口内暂无事件。</p>'
    );
  }
  function itemInfo(a, p) {
    const e = a || p;
    if (!e) return '';
    if (Number.isFinite(e.fs))
      return (
        '<strong>' +
        esc(e.title) +
        ' · 第 ' +
        e.frame +
        ' 步</strong><p>预测 ' +
        fmt(p?.fs) +
        ' fs · 模拟 ' +
        fmt(a?.fs) +
        ' fs</p>'
      );
    const delta = a && p ? ' · 时间差 ' + fmt((a.seconds - p.seconds) * 1000) + ' ms' : '';
    const title =
      '<strong>' +
      esc(e.title) +
      ' · 第 ' +
      e.frame +
      ' 步</strong><p>预测 ' +
      fmt(p?.seconds) +
      ' s · 模拟 ' +
      fmt(a?.seconds) +
      ' s' +
      delta +
      '</p>';
    if (!a) return title + '<p>此时尚无匹配的实时观测。</p>';
    if (e.kind === 'hit')
      return (
        title +
        '<p>法向 / 切向冲量　' +
        fmt(a.normal) +
        ' / ' +
        fmt(a.tangent) +
        ' N·s<br>总动能　' +
        fmt(a.before) +
        ' → ' +
        fmt(a.after) +
        ' J<br>ΔK　' +
        fmt(a.deltaK) +
        ' J · ' +
        esc(a.scope) +
        '<br>Δp　' +
        E.vector(a.deltaP) +
        ' kg·m/s</p>'
      );
    if (e.kind === 'trigger')
      return title + '<p>目标 ' + e.id + ' · ' + (e.ok === false ? '执行失败' : '已触发') + '</p>';
    if (Number.isFinite(e.extension))
      return (
        title + '<p>伸长 ' + fmt(e.extension * 1000) + ' mm · 弹性势能 ' + fmt(e.elastic) + ' J</p>'
      );
    return title + (Number.isFinite(e.speed) ? '<p>通过速度 ' + fmt(e.speed) + ' m/s</p>' : '');
  }
  function mount(host, clock) {
    const root = page().chain?.root,
      w = now(),
      movable = w.bodies.filter(B.body);
    const q = (id) => host.querySelector('[data-lc="' + id + '"]');
    const set = (id, s) => {
      const x = q(id);
      if (x && x.textContent !== s) x.textContent = s;
    };
    const btn = (id, s, cls = '') =>
      '<button type="button" data-lc="' + id + '" class="' + cls + '">' + s + '</button>';
    const block = (id, title, body, open = false) =>
      '<details data-lc="' +
      id +
      '" ' +
      (open ? 'open' : '') +
      '><summary>' +
      title +
      '</summary><div class="lc-stack">' +
      body +
      '</div></details>';
    const bind = (id, f) => {
      if (q(id))
        q(id).onclick = () => {
          try {
            lastMessage = '';
            f();
          } catch (e) {
            lastMessage = e.message;
            flash(e.message);
            update();
          }
        };
    };
    const chambers = w.bodies.filter((o) => o.k === 'cell');
    const startRecord = K.current(page().chain);
    const pref = preferences.get(page()) || {
      span:
        startRecord?.span ?? (page().macroStarter === 'fall' ? 12 : w.pistons?.length ? 300 : 70),
      target: startRecord?.target || cur()?.id,
      profile: startRecord ? startRecord.profile || 'fast' : 'audit',
      resolution: startRecord ? LiveChainModel.resolution(startRecord.raw) : 0.0001,
      range: startRecord?.range ?? false,
      linear: false,
      old: false,
      preview: true,
      opened: { external: page().macroStarter === 'fall' && !!page().chain?.external },
    };
    preferences.set(page(), pref);
    if (!movable.some((o) => o.id === pref.target)) pref.target = movable[0]?.id;
    const opts = {
      target: pref.target,
      profile: pref.profile,
      resolution: pref.resolution,
      range: pref.range,
      span: pref.span,
      reuse: pref.reuse ?? startRecord?.method === 'reuse',
    };
    const observe = movable
      .map(
        (o) =>
          '<option value="' +
          o.id +
          '" ' +
          (o.id === pref.target ? 'selected' : '') +
          '>' +
          esc(name(o)) +
          '</option>',
      )
      .join('');
    const options =
      '<div class="lc-pair"><label>重点跟踪<select data-lc="target">' +
      observe +
      '</select></label><label>新一轮步数<input type="number" min="1" max="360" required step="1" value="' +
      esc(opts.span) +
      '" data-lc="span"></label></div>' +
      RV.settings(opts) +
      '<label class="lc-check"><input type="checkbox" data-lc="range" ' +
      (opts.range ? 'checked' : '') +
      '>测量精度扰动 · 额外推演两次</label>' +
      '<p data-lc="duration"></p><div class="le-tools">' +
      btn('start', root ? '从当前步新开一轮' : '预测并实时运行', 'lc-primary') +
      btn('freeze', '只冻结预测') +
      '</div>' +
      '<p>冻结后可直接拖动或改参数。实线跟随当前场景，淡紫虚线保留冻结时的预测。</p>';
    const setup = root
      ? block('config', '新一轮预测设置', options)
      : '<div class="le-box">' + options + '</div>';
    const locked = root && page().chain.changes.some((x) => x.frame <= root.seed.frame);
    const startScene = root && currentTape().states[root.seed.frame];
    const hasStart = !locked && startScene;
    const variations = (world) => {
      const list = K.variations(world);
      if (page().macroStarter !== 'fall') return list;
      const g = list.find((x) => x.kind === 'gravity');
      g.value = g.value === 9.5 ? 9.81 : 9.5;
      return [g, ...list.filter((x) => x !== g)];
    };
    let choices = variations(hasStart ? startScene : w);
    const variants = choices.length
      ? '<div class="le-box"><div class="le-title"><strong>单变量对照</strong><small>保留原页</small></div>' +
        '<select aria-label="选择分支起点" data-lc="origin">' +
        (hasStart ? '<option value="root">原始冻结 · 第 ' + root.seed.frame + ' 步</option>' : '') +
        '<option value="here">当前时刻 · 重新标定</option></select>' +
        '<select aria-label="选择对照条件" data-lc="variant">' +
        choices.map((o, i) => '<option value="' + i + '">' + esc(o.label) + '</option>').join('') +
        '</select>' +
        '<label data-lc="valueBox" class="lc-inline">新值<input type="number" step="any" required data-lc="value"></label>' +
        '<div class="le-tools">' +
        btn('fork', '在新页对照', 'lc-accent') +
        '</div><p>保留此页，另页只改一项。两份预测都用新页的实时位置核对。</p></div>'
      : '';
    host.innerHTML =
      '<div class="lc-stack lc-main">' +
      '<div class="lc-between"><strong>连续多体推演</strong><small data-lc="meta"></small></div>' +
      '<div class="lc-progress" data-lc="progress" role="status" hidden><progress data-lc="percent" max="100"></progress><div class="lc-between"><span data-lc="busy"></span>' +
      btn('cancel', '取消') +
      '</div></div>' +
      '<p role="status" data-lc="notice" class="lc-old"></p>' +
      (!movable.length
        ? '<p>本页还没有可预测的运动体。可放入碰撞球、方块和车轮，也可以在新页搭一组连锁装置。</p>' +
          btn('sample', '搭建连锁装置', 'lc-primary')
        : (!root
            ? '<p>先用副本测量接触和弹簧参数。冻结全部运动体的轨迹后，实验台从同一初态逐步独立计算。</p>' +
              setup +
              (page().macroStarter === 'fall'
                ? '<section class="lc-instrument"><strong>两颗钢球，二十组计时</strong><p>选择跟踪球 1 或 2，模型从 1.2 m 处静止释放。每颗球对照十组独立落体读数。可切换钢球、改重力再比较。</p><p>公开教学样例只覆盖首次着地前。碰撞、反弹和球体显示大小不参与实测校验。</p></section>'
                : chambers.length
                  ? '<section class="lc-instrument"><strong>追踪取样对负载的影响</strong><p>氢原子相互作用使用训练过的力模型。预测何时形成 H₂，再把取样、压强和活塞位置逐步对照。</p><p>按步同步两种时间尺度，气量另设。可在新页只改取样量。</p></section>'
                  : page().macroStarter === 'cascade'
                    ? '<section class="lc-instrument"><strong>观察装置怎样相互影响</strong><p>球下坡后能否把方块推向小车？车架通过光电门才会打开挡板，启动轮轴电机。</p><p>可在运行前修改斜面、球速或弹簧。完成后试试移开光电门。</p></section>'
                    : '') +
              '<div class="le-tools">' +
              btn('edit', '编辑当前对象') +
              btn('sample', '另建连锁装置') +
              '</div>'
            : '') +
          (root
            ? '<section class="lc-stack" data-lc="results" hidden>' +
              btn('latest', '返回最新一步', 'lc-refresh') +
              '<div class="lc-metrics"><div><small>平均位置差</small><b data-lc="mae"></b></div><div><small>事件匹配</small><b data-lc="hits"></b></div><div><small>已核对</small><b data-lc="ticks"></b></div></div>' +
              '<div data-lc="chart" class="lc-chart"></div><label class="lc-check"><input type="checkbox" data-lc="linear" ' +
              (pref.linear ? 'checked' : '') +
              '>显示匀速基线 <span data-lc="baseline"></span></label>' +
              '<div class="lc-notes" data-lc="notes"></div>' +
              RV.forms({ page: page(), movable, chambers, opts, pref, block, btn, esc, name }) +
              (chambers.length
                ? '<div class="lc-between"><select aria-label="跟踪气室" data-lc="chamber">' +
                  chambers
                    .map((o) => '<option value="' + o.id + '">气室 ' + o.id + '</option>')
                    .join('') +
                  '</select><span class="lc-green">模拟</span><span class="lc-old">预测</span>' +
                  btn('gasCSV', '导出 CSV') +
                  '</div><div class="lc-stack" data-lc="gas"></div>'
                : '') +
              '<label class="lc-check"><input type="checkbox" data-lc="reuse" ' +
              (opts.reuse ? 'checked' : '') +
              '>重推与分支沿用首轮标定</label>' +
              '<div class="le-tools">' +
              btn('rebase', '按当前状态重推', 'lc-primary') +
              btn('fit', '全程取景') +
              '</div>' +
              '<small data-lc="rebaseNote"></small><p data-lc="intervention"></p>' +
              variants +
              '<div class="lc-between"><strong>事件时间轴</strong><small>预测 → 模拟</small></div>' +
              '<label class="lc-check" data-lc="oldBox"><input type="checkbox" data-lc="old" ' +
              (pref.old ? 'checked' : '') +
              '>用原预测核对事件</label>' +
              '<p data-lc="eventSummary"></p><div data-lc="events" class="lc-ledger"></div>' +
              '<div class="lc-instrument" data-lc="item"></div>' +
              '<small>点已发生的事件回到那一步。同类型和对象在 ±2 步内一一匹配。动能含转动，多处同时碰撞时，动能变化不能直接累加。</small>' +
              block(
                'stats',
                '逐物体偏差与能量',
                '<div data-lc="byBody"></div><p data-lc="energy"></p>',
              ) +
              block(
                'model',
                '拟合参数与留出误差',
                '<div data-lc="params"></div><p>对每个表面以三组速度标定，第四组单独核对。弹簧使用伸长与速率读数。重力、几何、质量和机械约束已知。两次参数扰动只用于检查灵敏度。</p><p>预测和实时模拟共享力学方程，分别积分。实物精度尚未验证。</p>',
              ) +
              '<div class="le-tools">' +
              btn('csv', '逐步 CSV') +
              btn('eventsCsv', '事件 CSV') +
              btn('data', '训练数据') +
              '</div>' +
              '<div class="le-tools">' +
              btn('save', '保存场景') +
              btn('report', '实验报告') +
              btn('edit', '编辑对象') +
              '</div>' +
              '</section>' +
              setup +
              '<div class="le-tools">' +
              btn('sample', '另建连锁装置') +
              btn('clear', '结束本轮对照') +
              '</div>'
            : '')) +
      '</div>';
    for (const e of host.querySelectorAll('details[data-lc]')) {
      if (pref.opened[e.dataset.lc]) e.open = true;
      e.ontoggle = () => (pref.opened[e.dataset.lc] = e.open);
    }
    bind('sample', sample);
    bind('latest', () => seek(page().end));
    bind('cancel', () => {
      cancel('预测已取消，场景保持不变。');
      update();
    });
    if (!movable.length) return clock;
    const config = () => {
      pref.target = opts.target = +q('target').value;
      pref.span = opts.span = q('span').valueAsNumber;
      pref.range = opts.range = q('range').checked;
      pref.profile = opts.profile = q('profile').value;
      pref.resolution = opts.resolution = +q('resolution').value;
      set('explain', RV.explain(opts));
      set(
        'duration',
        q('span').validity.valid
          ? fmt(opts.span * M.dt) +
              ' s · 每步 ' +
              M.dt +
              ' s · 跟踪全部 ' +
              movable.length +
              ' 个运动体'
          : '填入 1 至 360 的整数。',
      );
    };
    for (const id of ['target', 'range', 'span', 'profile', 'resolution']) q(id).oninput = config;
    config();
    bind('start', () => start(opts, 'play'));
    bind('freeze', () => start(opts, 'freeze'));
    bind('rebase', () => start(opts, page().frame < page().end ? 'freeze' : 'play', true));
    bind('clear', () => {
      pause();
      commit(null, false);
    });
    bind('edit', edit);
    bind('fit', () => followPaths(active, base));
    bind('csv', () => output('world-lab.motion.csv', E.csv(calc()), 'text/csv;charset=utf-8'));
    bind('eventsCsv', () =>
      output('world-lab.events.csv', E.csv(calc(), true), 'text/csv;charset=utf-8'),
    );
    bind('data', () => output('world-lab.training.json', K.dataset(currentTape(), active, calc())));
    bind('gasCSV', () => output('world-lab.gas.csv', E.gasCSV(calc()), 'text/csv;charset=utf-8'));
    if (q('chamber'))
      q('chamber').onchange = () => {
        cacheMeasure = null;
        update();
      };
    bind('save', save);
    bind('report', report);
    if (q('variant')) {
      const pick = () => choices[+q('variant').value];
      (q('variant').onchange = () => {
        const c = pick(),
          v = q('value');
        q('valueBox').hidden = c.value == null;
        v.value = c.value ?? '';
        v.min = c.min ?? '';
        v.max = c.max ?? '';
        set('fork', c.title + ' · 新页');
      })();
      q('origin').onchange = () => {
        choices = variations(q('origin').value === 'here' ? now() : startScene);
        q('variant').innerHTML = choices
          .map((o, i) => '<option value="' + i + '">' + esc(o.label) + '</option>')
          .join('');
        q('variant').onchange();
      };
      bind('fork', () =>
        fork(
          { ...pick(), value: pick().value == null ? null : q('value').valueAsNumber },
          q('origin').value === 'here',
          opts,
        ),
      );
    }
    if (q('reuse'))
      q('reuse').onchange = () => {
        pref.reuse = opts.reuse = q('reuse').checked;
      };
    if (q('linear'))
      q('linear').onchange = () => {
        pref.linear = q('linear').checked;
        update();
      };
    if (q('old'))
      q('old').onchange = () => {
        pref.old = q('old').checked;
        update();
      };
    let stamp = '',
      cacheMeasure,
      cacheLinear,
      cacheOld;
    const paint = root
      ? RV.mount({
          q,
          bind,
          esc,
          pref,
          page: page(),
          calc,
          tryGravity: (value) =>
            fork({ kind: 'gravity', id: 0, value, title: '验证估计重力' }, false, {
              ...opts,
              reuse: true,
            }),
          getRun: () => {
            const c = page().chain;
            return c.recent && now().frame >= c.recent.seed.frame ? c.recent : c.root;
          },
          recalc: () => {
            comparison = null;
            cacheMeasure = null;
            persist();
            repaint();
            update();
          },
          output,
          seek,
          busy: () => !!job,
        })
      : null;
    function update() {
      clock();
      q('progress').hidden = !job;
      if (job) {
        set(
          'busy',
          (job.mode === 'restore' ? '从原始读数恢复' : '积分预测轨迹') + ' · ' + job.percent + '%',
        );
        q('percent').value = job.percent;
      }
      for (const id of ['start', 'rebase', 'fork', 'freeze', 'clear'])
        if (q(id)) q(id).disabled = !!job;
      set('notice', lastMessage);
      set('meta', movable.length + ' 体 · ' + fmt(now().frame * M.dt) + ' s');
      if (!q('results')) return;
      q('results').hidden = !active;
      q('latest').hidden = page().frame === page().end;
      if (!active) return;
      const m = calc();
      if (m === cacheMeasure && cacheLinear === pref.linear && cacheOld === pref.old) return;
      cacheMeasure = m;
      cacheLinear = pref.linear;
      cacheOld = pref.old;
      set('mae', E.distance(m.average));
      set('hits', m.links.matched + ' / ' + (active.events.length + m.links.extra));
      set('ticks', m.rows.length + ' / ' + (m.last - m.first));
      q('chart').innerHTML = graph(m, pref.linear);
      set('baseline', E.distance(m.linear));
      paint(m);
      q('notes').innerHTML = E.signals(m, false)
        .map((x) => '<p>' + esc(x) + '</p>')
        .join('');
      if (q('gas')) {
        q('gas').innerHTML = gasPlot(m, +q('chamber').value);
        for (const b of q('gas').querySelectorAll('[data-peak]'))
          b.onclick = () => seek(+b.dataset.peak);
      }
      const change = page()
        .chain?.changes.filter((c) => c.frame <= now().frame)
        .at(-1);
      set('intervention', change ? '最近干预 · 第 ' + change.frame + ' 步 ' + change.action : '');
      const rebase = now().frame >= K.end(page().chain);
      q('rebase').disabled = !!job || now().frame < root.seed.frame;
      set(
        'rebaseNote',
        rebase
          ? '当前窗口已结束。重推将从此刻延长，超出原窗口的部分不做新旧比较。'
          : '重推保留原预测，使用当前状态算到第 ' + K.end(page().chain) + ' 步。',
      );
      q('oldBox').hidden = !m.previous;
      const l = pref.old && m.previous ? m.previous : m.links;
      set(
        'eventSummary',
        '匹配 ' +
          l.matched +
          ' · 未发生 ' +
          l.missed +
          ' · 额外发生 ' +
          l.extra +
          ' · 待核对 ' +
          l.pending,
      );
      const id = [m.first, m.until, l.matched, l.extra, l.missed, pref.old].join('/');
      if (stamp !== id) {
        stamp = id;
        const list = q('events');
        const top = pref.ledger ?? 0;
        list.onscroll = () => {
          pref.ledger = list.scrollTop;
        };
        list.innerHTML = ledger(m, pref.old);
        list.scrollTop = top;
        const select = (item) => {
          q('item').innerHTML = item
            ? itemInfo(item.observed, item.predicted)
            : '<p>预测已冻结。继续计算后逐次核对。</p>';
        };
        const newest = l.links.filter((i) => i.observed).at(-1);
        const selected = l.links.find(
          (i) =>
            pref.item?.key === (i.observed || i.predicted).key &&
            pref.item.time === (i.observed || i.predicted).seconds &&
            pref.item.frame === now().frame,
        );
        select(selected || newest || l.links[0]);
        for (const b of list.querySelectorAll('button')) {
          const item = l.links[+b.dataset.link],
            event = item.observed || item.predicted;
          b.setAttribute('aria-current', String(event.frame === now().frame));
          b.onclick = () => {
            select(item);
            if (!b.dataset.seek || job) return;
            pref.item = { key: event.key, time: event.seconds, frame: event.frame };
            seek(+b.dataset.seek);
          };
        }
      }
      const table = (header, rows) =>
        '<table><thead><tr>' +
        header.map((s) => '<th>' + s + '</th>').join('') +
        '</tr></thead><tbody>' +
        rows
          .map((r) => '<tr>' + r.map((s) => '<td>' + esc(s) + '</td>').join('') + '</tr>')
          .join('') +
        '</tbody></table>';
      q('byBody').innerHTML = table(
        ['编号', '均差', '峰值', '速度差 m/s'],
        m.objects.map((x) => [x.id, E.distance(x.position), E.distance(x.peak), fmt(x.velocity)]),
      );
      const u = m.rows.at(-1);
      set(
        'energy',
        u
          ? '动能 ' +
              fmt(u.kinetic) +
              ' J · 弹性势能 ' +
              fmt(u.elastic) +
              ' J · 最大压缩 ' +
              E.distance(u.compression) +
              ' · 总动量 ' +
              E.vector(u.momentum) +
              ' kg·m/s'
          : '等待第一步',
      );
      const a = active.parameters,
        c = active.check;
      q('params').innerHTML =
        '<p>留出速度差 ' +
        fmt(c.speedMAE) +
        ' m/s' +
        (c.forceCount ? ' · 载荷差 ' + fmt(c.forceMAE) + ' N' : '') +
        '</p>' +
        (u?.range != null ? '<p>目标对参数扰动的位移 ' + E.distance(u.range) + '</p>' : '') +
        table(
          ['表面', '恢复系数', '摩擦系数'],
          a.surfaces.map((x) => [x.id, fmt(x.e.value), fmt(x.mu.value)]),
        ) +
        (a.springs.length
          ? table(
              ['弹簧', '刚度 N/m', '阻尼 N·s/m'],
              a.springs.map((s) => [s.a + '–' + s.b, fmt(s.k.value), fmt(s.d.value)]),
            )
          : '');
    }
    return update;
  }
  return {
    activate,
    cancel,
    mount,
    sync,
    toggle,
    calc,
    get active() {
      return active;
    },
    get base() {
      return base;
    },
    get busy() {
      return !!job;
    },
  };
}
