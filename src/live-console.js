'use strict';
function createLiveConsole({
  root,
  safe,
  tag,
  now,
  page,
  current,
  choose,
  details,
  track,
  commit,
  overlay,
  undo,
  canUndo,
}) {
  const C = LiveControls,
    D = LiveDynamics,
    A = D.scale;
  const find = (id) => root.querySelector('#wc-' + id);
  const fmt = (n, d = 4) =>
    Number.isFinite(n)
      ? n !== 0 && Math.abs(n) < 1e-4
        ? n.toExponential(2)
        : String(+n.toFixed(d))
      : '—';
  const text = (node, s) => {
    if (node.textContent !== s) node.textContent = s;
  };
  const drafts = new WeakMap();
  let active = false,
    form,
    signature = '',
    selection = '',
    selectedMetric = '',
    pending,
    job,
    result,
    timeout,
    valid = false,
    dirty = false,
    err = '',
    lastStart = 0,
    lastFrame = -1;
  root.innerHTML = `
<div class="wc-head">
  <div class="wc-title"><span id="wc-symbol"></span><select id="wc-target" aria-label="控制对象"></select><button type="button" id="wc-undo" title="撤销上一次编辑">撤销</button><button type="button" id="wc-detail" title="查看当前对象的详细属性">属性 ↗</button></div>
  <div class="wc-instrument">
    <div class="wc-toolbar"><select id="wc-metric" aria-label="观测量"></select><span id="wc-unit"></span><span class="ws-spacer"></span><select id="wc-window" aria-label="预演时长"><option value="5">0.5 fs</option><option value="20" selected>2 fs</option><option value="50">5 fs</option><option value="100">10 fs</option></select></div>
    <div class="wc-values"><div>当前<b id="wc-live">—</b></div><div><span id="wc-after">起算值</span><b id="wc-start">—</b></div><div><span id="wc-end-label">+2 fs</span><b id="wc-end">—</b></div></div>
    <svg id="wc-chart" viewBox="0 0 300 37" preserveAspectRatio="none" role="img" aria-label="模拟器短时预演曲线"><path d="M0 5H300M0 19H300M0 33H300" stroke="#283c4e" stroke-dasharray="3 4"/><path id="wc-curve" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" vector-effect="non-scaling-stroke"/></svg>
    <div class="wc-caption"><span id="wc-frame"></span><span id="wc-outcome"></span></div>
  </div>
</div>
<div id="wc-scroll">
  <section id="wc-orbit" class="wc-group" hidden>
    <div class="wc-orbit-title"><button type="button" aria-pressed="false" id="wc-circle">环绕初态</button><small id="wc-orbit-info">按质心计算切向速度</small></div>
    <div id="wc-orbit-setup" hidden>
      <div class="wc-orbit-settings">
        <label>半径 Å<input type="number" id="wc-radius" aria-label="环绕半径" min=".05" max="5" step="any" inputmode="decimal"></label>
        <label>速率倍率<input type="number" id="wc-factor" aria-label="切向速率倍率" min="0" max="1.3" step="any" inputmode="decimal"></label>
        <label>平面<select id="wc-plane" aria-label="环绕平面"><option>XZ</option><option>XY</option><option>YZ</option></select></label>
      </div>
      <div class="wc-orbit-title"><label><input id="wc-reverse" type="checkbox">反向</label><small id="wc-speed"></small></div>
      <small>1 为近圆起速，0 为径向运动。后续按模型受力演算，轨迹仅供模拟。</small>
    </div>
  </section>
  <div id="wc-editor"></div>
  <details id="wc-world" class="wc-group"><summary>世界规则 <small>全场生效</small></summary><div id="wc-laws"></div><button type="button" id="wc-defaults">填入默认规则</button></details>
  <details id="wc-batch" class="wc-group"><summary>批量添加 <small>粘贴表格或 CSV</small></summary>
    <p>每行填类型、X、Y、Z。运动物体可再填 VX、VY、VZ。单位为 Å 和 Å/fs，留空的速度组按零处理。</p>
    <textarea id="wc-rows" rows="4" spellcheck="false" aria-label="批量添加数据" placeholder="p, -1, 0, 1.25, 0.08, 0, 0&#10;e, 1, 0, 1.25, -0.08, 0, 0"></textarea>
    <p>可用 p、e、H、H2 或左侧对象的中文名。应用时添加到本页。</p>
  </details>
</div>
<div class="wc-foot">
  <div id="wc-note" role="status"></div>
  <div class="wc-actions"><label title="数值稳定 0.6 秒后写入当前场景。批量新增、环绕设置及拆分须手动确认。"><input type="checkbox" id="wc-auto">即时写入</label><button type="button" id="wc-clear">清空输入</button><button type="button" id="wc-apply">应用并演算</button></div>
</div>`;
  const val = (target, k) =>
    Object.hasOwn(form.patches[target.key] || {}, k) ? form.patches[target.key][k] : target.data[k];
  const options = (rows, value) =>
    rows
      .map(
        ([id, name]) =>
          `<option value="${safe(id)}" ${String(id) === String(value) ? 'selected' : ''}>${safe(name)}</option>`,
      )
      .join('');
  const group = (name, unit, contents) =>
    `<section class="wc-group"><div class="wc-heading">${name}<small>${unit}</small></div>${contents}</section>`;
  function input(t, k, label = null) {
    const spec = t.schema[k],
      value = val(t, k);
    const props = `data-param="${k}" data-key="${safe(t.key)}" aria-label="${safe(spec.name)}"`;
    const flag = spec.type === 'checkbox';
    const field = flag
      ? `<input type="checkbox" ${props} ${value ? 'checked' : ''}>`
      : spec.type === 'select'
        ? `<select ${props}>${options(Object.entries(spec.choices), value)}</select>`
        : spec.type === 'text'
          ? `<input type="text" maxlength="24" autocomplete="off" placeholder="未分组" ${props} value="${safe(value)}">`
          : `<input type="number" inputmode="decimal" step="any" min="${spec.min}" max="${spec.max}" title="${safe(spec.name)}　${spec.min} ~ ${spec.max} ${spec.unit}" ${props} value="${safe(typeof value === 'number' ? fmt(value, 6) : value)}">`;
    return `<label class="${flag ? 'wc-flag' : label ? 'wc-axis' : 'wc-pair'}" ${label ? `data-axis="${label}"` : ''}><span>${label || spec.name}${!label && spec.unit ? ` <small>${spec.unit}</small>` : ''}</span>${field}</label>`;
  }
  const matrix = (t, keys) =>
    `<div class="wc-matrix">${keys.map((k, i) => input(t, k, 'XYZ'[i])).join('')}</div>`;
  function fields(t) {
    if (!t) return `<div class="wc-empty">左侧添加对象，或在下方粘贴多行数据。</div>`;
    const rows = [];
    if (t.p || A.composite(t.host)) {
      const chips = A.members(t.host)
        .map(
          (p) =>
            `<button type="button" data-member="${safe(p.uid)}" aria-pressed="${t.p?.uid === p.uid}">${D.symbols[p.k]} ${safe(p.uid)}</button>`,
        )
        .join('');
      rows.push(
        `<div class="wc-members">${A.composite(t.host) ? `<button type="button" data-whole="${t.host.id}" aria-pressed="${!t.p}">${D.symbols[t.host.k]} ${t.host.id}</button>${chips}` : `<span>自由${D.labels[t.k]}</span>`}${t.p ? '<span class="ws-spacer"></span><button type="button" id="wc-links">作用明细 ↗</button>' : ''}</div>`,
      );
    }
    const vectors =
      matrix(t, C.axes) +
      (t.schema.vx
        ? `<div class="wc-heading">速度<small>Å/fs</small></div>` + matrix(t, C.speeds)
        : '') +
      (t.schema.rx
        ? `<div class="wc-heading">旋转<small>°</small></div>` + matrix(t, C.angles)
        : '');
    rows.push(group(A.composite(t.host) && !t.p ? '质心位置' : '位置', 'Å', vectors));
    const rest = Object.keys(t.schema).filter(
      (k) => ![...C.axes, ...C.speeds, ...C.angles].includes(k),
    );
    if (rest.length)
      rows.push(
        group(
          t.p ? '粒子设置' : D.labels[t.k] + '参数',
          t.k === 'cell' ? '298.15 K' : '',
          rest.map((k) => input(t, k)).join(''),
        ),
      );
    if (t.p) rows.push('<div id="wc-relations"></div>');
    return rows.join('');
  }
  function orbitFields(t) {
    const draft = form.orbit;
    find('orbit').hidden = !draft && !t?.p && !A.composite(t?.host);
    find('orbit-setup').hidden = !draft;
    find('circle').setAttribute('aria-pressed', String(!!draft));
    text(find('circle'), draft ? '取消环绕设置' : '环绕初态');
    text(
      find('orbit-info'),
      draft
        ? draft.pairs.map((x) => 'e⁻ ' + x.e + ' ↔ p⁺ ' + x.p).join(' / ')
        : '按质心计算切向速度',
    );
    if (!draft) return;
    for (const k of ['radius', 'factor', 'plane'])
      if (document.activeElement !== find(k)) find(k).value = draft[k];
    find('reverse').checked = draft.reverse;
  }
  function toggleOrbit() {
    const t = C.resolve(now(), selection);
    if (form.orbit) {
      form.orbit = null;
    } else {
      try {
        const plan = C.prepare(now(), form.patches, form.rows);
        form.orbit = C.orbitDraft(plan.w, selection);
        find('window').value = '50';
        changeMetric('relx', t);
      } catch (e) {
        err = e.message;
        status();
        return;
      }
    }
    orbitFields(t);
    start(true);
  }
  function redrawFields(t) {
    orbitFields(t);
    const scroll = find('scroll');
    const pos = scroll.scrollTop,
      focused = document.activeElement;
    const was = focused?.dataset?.param,
      owner = focused?.dataset?.key;
    find('editor').innerHTML = fields(t);
    const world = C.resolve(now(), 'world');
    find('laws').innerHTML = Object.keys(C.rules)
      .map((k) => input(world, k))
      .join('');
    if (!t) find('batch').open = true;
    const choices = C.metrics(t);
    if (!Object.hasOwn(choices, selectedMetric)) selectedMetric = Object.keys(choices)[0];
    if (t?.p && !C.counterpart(now(), t.key) && ['gap', 'force'].includes(selectedMetric))
      selectedMetric = 'speed';
    find('metric').innerHTML = options(
      Object.entries(choices).map(([k, v]) => [k, v[0]]),
      selectedMetric,
    );
    find('unit').textContent = choices[selectedMetric][1];
    find('symbol').innerHTML = t ? tag(t.k) : '∅';
    find('detail').disabled = !t;
    if (was && owner) {
      const next = Array.from(root.querySelectorAll('[data-param]')).find(
        (el) => el.dataset.key === owner && el.dataset.param === was,
      );
      if (next && (!focused.isConnected || focused === document.activeElement))
        next.focus({ preventScroll: true });
    }
    scroll.scrollTop = pos;
  }
  function cancel() {
    job = null;
    result = null;
    pending = null;
    valid = false;
    overlay(null);
    clearTimeout(timeout);
  }
  function status() {
    const count = Object.values(form.patches).reduce(
      (sum, row) => sum + Object.keys(row).length,
      0,
    );
    dirty = !!(count || form.rows.trim() || form.orbit);
    const note = find('note');
    const split = pending?.split;
    const pausedDraft =
      dirty && (page().frame < page().end || split || form.rows.trim() || form.orbit);
    note.dataset.alert = err ? 'error' : pausedDraft ? 'warn' : '';
    const labels = [];
    if (form.orbit) {
      labels.push('环绕设置需手动应用');
      const speeds = pending?.orbits.map((c) => fmt(c.to, 4));
      text(
        find('speed'),
        speeds?.length ? '相对速率 ' + Array.from(new Set(speeds)).join(' / ') + ' Å/fs' : '',
      );
    }
    if (count) labels.push(count + ' 项修改');
    if (form.rows.trim()) labels.push('新增 ' + (pending?.added.length || 0) + ' 件');
    if (split) labels.push('应用将拆开原组合');
    if (page().frame < page().end) labels.push('写入后从此帧重新推演');
    if (!labels.length) labels.push('输入即预演，可切换对象连续填入');
    else if (!pausedDraft) labels.push(find('auto').checked ? '0.6 秒后写入' : '回车应用');
    text(note, err || labels.join(' · '));
    find('clear').disabled = !dirty;
    find('apply').disabled = !dirty || !!err || !valid;
    find('apply').textContent = split ? '拆分并演算' : '应用并演算';
    find('apply').title = pausedDraft ? '确认并从当前帧应用' : 'Enter 写入并继续计算';
    root.dataset.dirty = dirty ? 'yes' : 'no';
    text(find('after'), dirty ? '输入后' : '起算值');
  }
  function drawCurve(data) {
    const values = data.filter(Number.isFinite);
    if (!values.length) {
      find('curve').setAttribute('d', '');
      return;
    }
    const low = Math.min(...values),
      high = Math.max(...values);
    let path = '',
      pen = false;
    data.forEach((v, i) => {
      if (!Number.isFinite(v)) {
        pen = false;
        return;
      }
      const x = (300 * i) / Math.max(1, data.length - 1),
        y = high === low ? 18 : 33 - (29 * (v - low)) / (high - low);
      path += (pen ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
      pen = true;
    });
    find('curve').setAttribute('d', path);
  }
  function showResult() {
    if (!result) return;
    drawCurve(result.samples);
    text(find('live'), fmt(C.measure(now(), selection, selectedMetric, result.peer)));
    text(find('frame'), fmt(result.frame / 10, 1) + ' fs 起算');
    text(find('start'), fmt(result.samples[0]));
    text(find('end-label'), '+' + fmt(result.frames / 10, 1) + ' fs');
    text(find('end'), fmt(result.samples.at(-1)));
    const rel = selection.startsWith('p:') ? C.counterpart(pending.w, selection) : null;
    const caption =
      result.notice ||
      (rel
        ? D.symbols[rel.peer.k] + ' ' + rel.peer.uid + ' · ' + rel.reason
        : result.samples.at(-1) == null
          ? '对象组成已变化'
          : dirty
            ? '琥珀线 · 输入预演'
            : '随当前场景更新');
    text(find('outcome'), caption);
    overlay(dirty ? result.paths : null);
  }
  function scheduleAuto() {
    clearTimeout(timeout);
    if (
      active &&
      find('auto').checked &&
      dirty &&
      !err &&
      !pending?.split &&
      !form.orbit &&
      !form.rows.trim() &&
      page().frame === page().end
    )
      timeout = setTimeout(() => apply(true), 600);
  }
  function resetPreview() {
    for (const k of ['start', 'end', 'frame']) text(find(k), '—');
    text(find('outcome'), '');
    drawCurve([]);
    overlay(null);
  }
  function start(explicit = false) {
    lastStart = performance.now();
    lastFrame = now().frame;
    err = '';
    pending = null;
    job = null;
    valid = false;
    if (explicit) {
      result = null;
      resetPreview();
    }
    try {
      pending = C.prepare(now(), form.patches, form.rows, form.orbit);
      const key = selection || pending.added[0] || '';
      job = C.preview(pending, key, selectedMetric, Number(find('window').value));
      valid = true;
    } catch (e) {
      err = e.message;
      result = null;
      resetPreview();
    }
    status();
    if (explicit) scheduleAuto();
  }
  function step() {
    if (!active) return;
    if (!job && lastFrame !== now().frame && performance.now() - lastStart > 240) start();
    if (!job) return;
    const end = performance.now() + 4;
    try {
      do {
        const next = job.next();
        if (next.done) {
          job = null;
          result = next.value;
          showResult();
          break;
        }
      } while (performance.now() < end);
    } catch (e) {
      err = e.message;
      cancel();
      resetPreview();
      status();
    }
  }
  function refresh(force = false) {
    if (!active) return;
    const w = now(),
      key = current(),
      t = C.resolve(w, key);
    find('undo').disabled = !canUndo();
    const opts = C.targets(w);
    const code = JSON.stringify([key, opts, t?.host.id, t?.host.feed]);
    if (force || code !== signature) {
      const change = selection !== key;
      signature = code;
      if (change) {
        selection = key;
        selectedMetric = '';
        find('scroll').scrollTop = 0;
      }
      find('target').innerHTML = options(
        opts.length ? (t ? opts : [['', '选择对象'], ...opts]) : [['', '空白场景']],
        key,
      );
      find('target').disabled = !opts.length;
      redrawFields(t);
      start(true);
    }
    for (const el of root.querySelectorAll('[data-param]')) {
      const id = el.dataset.key,
        k = el.dataset.param;
      const modified = Object.hasOwn(form.patches[id] || {}, k);
      if (el.hasAttribute('data-edited') !== modified) el.toggleAttribute('data-edited', modified);
      if (modified || document.activeElement === el) continue;
      const value = id === 'world' ? (w.rules[k] ?? 0) : t?.data[k];
      if (value == null) continue;
      if (el.type === 'checkbox') el.checked = !!value;
      else {
        const string = typeof value === 'number' ? fmt(value, 6) : String(value);
        if (el.value !== string) el.value = string;
      }
    }
    text(find('live'), fmt(C.measure(w, key, selectedMetric, result?.peer)));
    if (t?.p && find('relations')) {
      const box = find('relations'),
        rows = D.connections(w, t.p.uid);
      const ids = rows.map((r) => r.peer.uid).join(',') || 'empty';
      if (box.dataset.ids !== ids) {
        box.dataset.ids = ids;
        box.innerHTML = rows
          .map(
            ({ peer }) =>
              `<button type="button" data-peer-choice="${safe(peer.uid)}"><b>${D.symbols[peer.k]} ${safe(peer.uid)}</b><span></span><small></small></button>`,
          )
          .join('');
      }
      rows.forEach((r, i) => {
        const btn = box.children[i];
        text(btn.children[1], fmt(r.r, 3) + ' Å');
        text(btn.children[2], r.reason);
        const selected = optPeer() === r.peer.uid;
        if (btn.getAttribute('aria-pressed') !== String(selected))
          btn.setAttribute('aria-pressed', String(selected));
      });
    }
  }
  function optPeer() {
    return form?.patches[selection]?.partner || null;
  }
  function changeMetric(kind, t) {
    const names = C.metrics(t);
    if (!Object.hasOwn(names, kind)) return;
    selectedMetric = kind;
    find('metric').value = kind;
    text(find('live'), fmt(C.measure(now(), selection, kind)));
    find('unit').textContent = names[kind][1];
  }
  function update(id, k, raw, el) {
    const t = C.resolve(now(), id);
    if (!t) return;
    const patch = (form.patches[id] ??= {});
    patch[k] = raw;
    if (el) {
      try {
        C.parse(t.schema[k], raw);
        el.removeAttribute('aria-invalid');
      } catch {
        el.setAttribute('aria-invalid', 'true');
      }
    }
    if (id === selection) {
      if (k === 'partner') changeMetric('gap', t);
      else if (k === 'amount' || k === 'target' || k === 'water' || k === 'feed' || k === 'volume')
        changeMetric('pressure', t);
      else changeMetric(k, t);
    }
    if (k === 'partner' && form.orbit) {
      form.orbit = null;
      orbitFields(t);
    }
    if (t.p) track(t.p.uid);
    start(true);
    refresh();
  }
  function pick(uid) {
    if (!active) return false;
    const t = C.resolve(now(), selection);
    const el = root.querySelector('[data-param="partner"]');
    if (!el || !t?.p || !Object.hasOwn(t.schema.partner.choices, uid)) return false;
    el.value = uid;
    update(selection, 'partner', uid, el);
    return true;
  }
  function clear() {
    cancel();
    err = '';
    form.patches = {};
    form.rows = '';
    form.orbit = null;
    find('rows').value = '';
    find('rows').removeAttribute('aria-invalid');
    refresh(true);
  }
  function apply(auto = false) {
    if (!active || !dirty) return;
    clearTimeout(timeout);
    try {
      const plan = C.prepare(now(), form.patches, form.rows, form.orbit);
      if (
        auto &&
        (form.orbit ||
          form.rows.trim() ||
          plan.split ||
          page().frame !== page().end ||
          !find('auto').checked)
      )
        return;
      if (plan.split && !pending?.split) {
        start(true);
        return;
      }
      if (!commit(plan)) return;
      clear();
    } catch (e) {
      err = e.message;
      status();
    }
  }
  function activate(on) {
    const changed = active !== on;
    active = on;
    root.hidden = !on;
    if (!on) {
      cancel();
      return;
    }
    const pg = page();
    const fresh = form !== drafts.get(pg) || !form;
    if (fresh) {
      cancel();
      form = drafts.get(pg) || { patches: {}, rows: '' };
      drafts.set(pg, form);
      find('rows').value = form.rows;
      find('auto').checked = false;
      find('batch').open = !!form.rows || !now().bodies.length;
      find('world').open = false;
      selection = '';
    }
    refresh(changed || fresh);
  }
  find('circle').onclick = toggleOrbit;
  for (const k of ['radius', 'factor', 'plane', 'reverse'])
    find(k).oninput = (e) => {
      if (!form.orbit) return;
      form.orbit[k] = k === 'reverse' ? e.target.checked : e.target.value;
      if (k === 'plane')
        changeMetric(e.target.value === 'YZ' ? 'rely' : 'relx', C.resolve(now(), selection));
      start(true);
    };
  find('target').onchange = (e) => choose(e.target.value);
  find('detail').onclick = details;
  find('undo').onclick = undo;
  find('metric').onchange = (e) => {
    changeMetric(e.target.value, C.resolve(now(), selection));
    start(true);
  };
  find('window').onchange = () => start(true);
  find('defaults').onclick = () => {
    form.patches.world = { ...D.rules };
    refresh(true);
  };
  find('clear').onclick = clear;
  find('apply').onclick = () => apply();
  find('auto').onchange = () => {
    status();
    scheduleAuto();
  };
  root.addEventListener('input', (e) => {
    const el = e.target;
    if (el === find('rows')) {
      form.rows = el.value;
      start(true);
      el.setAttribute('aria-invalid', String(!!err));
    } else if (el.dataset.param) {
      update(el.dataset.key, el.dataset.param, el.type === 'checkbox' ? el.checked : el.value, el);
    }
  });
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.peerChoice) pick(b.dataset.peerChoice);
    if (b.id === 'wc-links') details();
    if (b.dataset.member) {
      if (!e.shiftKey || !pick(b.dataset.member)) choose('p:' + b.dataset.member);
    }
    if (b.dataset.whole) choose('o:' + b.dataset.whole);
  });
  root.addEventListener('keydown', (e) => {
    if (
      e.key === 'Enter' &&
      !e.isComposing &&
      (e.target.matches('input:not([type=checkbox])') ||
        (e.target.matches('textarea') && (e.ctrlKey || e.metaKey)))
    ) {
      e.preventDefault();
      e.stopPropagation();
      apply();
    }
  });
  return { activate, refresh, step, pick, optPeer };
}
