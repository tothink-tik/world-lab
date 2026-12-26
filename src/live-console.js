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
  initial,
  overlay,
  undo,
  canUndo,
  single,
  saveAudit,
  vectors,
  register,
  saveModel,
  bindProbe,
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
  <div id="wc-editor"></div>
  <section id="wc-orbit" class="wc-group" hidden>
    <div class="wc-orbit-title"><button type="button" aria-pressed="false" id="wc-circle">环绕初态</button><small id="wc-orbit-info">按质心计算切向速度</small></div>
    <div id="wc-orbit-setup" hidden>
      <div class="wc-orbit-settings">
        <label>半径 Å<input type="number" id="wc-radius" aria-label="环绕半径" min=".05" max="5" step="any" inputmode="decimal"></label>
        <label>速率倍率<input type="number" id="wc-factor" aria-label="切向速率倍率" min="0" max="1.3" step="any" inputmode="decimal"></label>
        <label>平面<select id="wc-plane" aria-label="环绕平面"><option>3D</option><option>XZ</option><option>XY</option><option>YZ</option></select></label>
      </div>
      <div class="wc-orbit-settings" id="wc-spatial">
        <label>倾角 i °<input type="number" id="wc-inclination" aria-label="轨道倾角" min="0" max="180" step="any"></label>
        <label>升交点 Ω °<input type="number" id="wc-node" aria-label="升交点经度" min="-360" max="360" step="any"></label>
        <label>相位 φ °<input type="number" id="wc-phase" aria-label="初始相位" min="-360" max="360" step="any"></label>
      </div>
      <label class="wc-pair"><span>径向速度 Å/fs</span><input type="number" id="wc-radial" aria-label="径向速度" min="-2" max="2" step="any"></label>
      <div class="wc-orbit-title"><label><input id="wc-reverse" type="checkbox">反向</label><small id="wc-speed"></small></div>
      <small id="wc-axis-now"></small><br><small>径向速度为零时，倍率 1 为近圆起速。轨迹由数值积分决定。</small>
    </div>
  </section>
  <details id="wc-audit" class="wc-group"><summary>公式与逐步核对 <small>受力 · 转轴 · 误差</small></summary>
    <div class="wc-eq-tools"><button id="wc-single" type="button">实算一步</button>
    <select id="wc-substep" aria-label="积分小步">${Array.from({ length: A.mechanics.constants.substeps }, (_, i) => '<option value="' + i + '">第 ' + (i + 1) + ' 小步</option>').join('')}</select>
    <button id="wc-save-audit" type="button" disabled>导出本帧</button></div>
    <label class="wc-show"><input type="checkbox" id="wc-arrows">显示三维转轴 ω 与相对速度 v</label>
    <div id="wc-proof"></div>
  </details>
  <details id="wc-models" class="wc-group"><summary>模型与公式 <small>场景匹配 · 22 个案例</small></summary>
    <div class="wc-eq-tools">
      <select id="wc-mode" aria-label="运算来源"><option value="scene">当前场景</option><option value="manual">独立输入</option></select>
      <select id="wc-case" aria-label="匹配模型"></select></div>
    <p id="wc-origin"></p>
    <div id="wc-params"></div>
    <div id="wc-drive" hidden>
       <label class="wc-pair"><span id="wc-gain-name">每次命中增量</span><input id="wc-gain" type="number" step="any" value="1" aria-label="每次命中增量"></label>
       <div class="wc-eq-tools"><button type="button" id="wc-bind">关联探针</button><button type="button" id="wc-unbind">解除关联</button></div>
    </div>
    <div id="wc-answer"></div>
    <div class="wc-eq-tools"><button type="button" id="wc-record-model">记入本页</button><button type="button" id="wc-save-model">导出结果</button></div>
  </details>
  <details id="wc-world" class="wc-group"><summary>微观规则 <small>Å · fs</small></summary><div id="wc-laws"></div><button type="button" id="wc-defaults">填入默认规则</button></details>
  <details id="wc-batch" class="wc-group"><summary>批量添加 <small>粘贴表格或 CSV</small></summary>
    <p>每行填类型、X、Y、Z。运动物体可再填 VX、VY、VZ。新球用 m、m/s，可再填质量 kg。例：ball,0,0,2,1,0,3,2。粒子用 Å、Å/fs。省略速度组时按零处理。</p>
    <textarea id="wc-rows" rows="4" spellcheck="false" aria-label="批量添加数据" placeholder="p, -1, 0, 1.25, 0.08, 0, 0&#10;e, 1, 0, 1.25, -0.08, 0, 0"></textarea>
    <p>可用 p、e、H、H2 或左侧对象的中文名。应用时添加到本页。</p>
  </details>
</div>
<div class="wc-foot">
  <div id="wc-note" role="status"></div>
  <div class="wc-actions"><label title="数值稳定 0.6 秒后写入当前场景。批量新增、环绕设置及拆分须手动确认。"><input type="checkbox" id="wc-auto">即时写入</label><button type="button" id="wc-clear" title="清空输入">清空</button><button type="button" id="wc-hold" title="写入本帧并保持暂停">仅应用</button><button type="button" id="wc-apply">应用并演算</button></div>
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
    const si = D.macro.isBody(t.host);
    const env = C.resolve(now(), 'macro');
    if (t.k === 'timer')
      rows.push(
        group(
          '光电门',
          '按质心通过计时',
          input(t, 'rad') +
            input(t, 'direction') +
            '<p>圆盘只测量宏观运动体。调整旋转角来改变计数方向。两道门配对后的用时和速度可在「测量」查看。</p>',
        ),
      );
    if (si) {
      rows.push(
        `<section class="wc-group wc-mechanics"><div class="wc-heading">宏观力学 <small>米 · 千克 · 秒</small></div>${input(t, 'massKg')}${input(env, 'gravity')}<div class="wc-presets"><span>重力 −Z</span><button data-gravity="0">失重</button><button data-gravity="1.62">月球</button><button data-gravity="9.81">地球</button></div></section>`,
      );
    }
    if (t.k === 'ball' && !si)
      rows.push(
        '<div class="wc-group"><div class="wc-heading">旧版碰撞体 · 缩放单位</div><p>「研究工具 → 抛体与碰撞」用千克和秒。此页保留旧参数。</p></div>',
      );
    const vectors =
      matrix(t, C.axes) +
      (t.schema.vx
        ? `<div class="wc-heading"><span id="wc-vel-label">初速度</span><small>${t.schema.vx.unit}</small><button type="button" id="wc-initial" title="保留本页，在副本中修改物体首次出现时的速度">复制初态</button></div>` +
          matrix(t, C.speeds)
        : '') +
      (t.schema.rx
        ? `<div class="wc-heading">旋转<small>°</small></div>` + matrix(t, C.angles)
        : '');
    rows.push(group(A.composite(t.host) && !t.p ? '质心位置' : '位置', t.schema.x.unit, vectors));
    if (si) {
      rows.push(
        group(
          '持续外力',
          'N',
          matrix(t, ['fx', 'fy', 'fz']) +
            '<div class="wc-heading">角速度<small>rad/s</small></div>' +
            matrix(t, ['wx', 'wy', 'wz']) +
            (t.schema.tx
              ? '<div class="wc-heading">外力矩<small>N·m</small></div>' +
                matrix(t, ['tx', 'ty', 'tz'])
              : ''),
        ),
      );
      rows.push(
        group(
          '材料、尺寸与接触',
          { ball: '均匀实心球', box: '均匀长方体', wheel: '实心圆柱 · Y 轴' }[t.k],
          [
            'material',
            'massMode',
            'rho',
            'length',
            'width',
            'height',
            'radius',
            'rest',
            'mu',
            'cd',
            'pin',
          ]
            .filter((k) => t.schema[k])
            .map((k) => input(t, k))
            .join('') +
            '<p>选预设后按密度计算质量，手填质量可覆盖。材料系数为示例，可单独修订。转轴与电机在「联动」中设置。</p>',
        ),
      );
    }
    if (env && D.isSI(now(), t.host))
      rows.push(
        group(
          '宏观环境',
          '所有宏观运动体共用',
          (si ? '' : input(env, 'gravity')) +
            ['gx', 'gy', 'air'].map((k) => input(env, k)).join('') +
            '<div class="wc-presets"><span>空气密度</span><button data-air="0">真空</button><button data-air="1.225">空气</button></div><div class="wc-heading">风速<small>m/s</small></div>' +
            matrix(env, ['windX', 'windY', 'windZ']) +
            '<p>重力 −Z 填负值可向上加速。空气密度为 0 时无风阻。每步推进 0.05 秒，微观物体另按 Å 和 fs 演算。</p>',
        ),
      );
    const rest =
      si || t.k === 'timer'
        ? []
        : Object.keys(t.schema).filter((k) => ![...C.axes, ...C.speeds, ...C.angles].includes(k));
    if (rest.length)
      rows.push(
        group(
          t.p ? '粒子设置' : D.labels[t.k] + '参数',
          t.k === 'cell' ? '含水时 298.15 K' : '',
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
    find('spatial').hidden = draft.plane !== '3D';
    for (const k of ['radius', 'factor', 'plane', 'inclination', 'node', 'phase', 'radial'])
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
    if (find('initial'))
      find('initial').onclick = () => {
        if (!dirty) initial();
      };
    for (const el of find('window').options)
      el.textContent = D.timeLabel(D.isSI(now(), t?.host) ? now() : {}, +el.value);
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
    find('hold').disabled = find('apply').disabled;
    if (find('initial')) find('initial').disabled = dirty;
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
    const clock = D.isSI(now(), C.resolve(now(), selection)?.host) ? now() : {};
    text(find('frame'), D.timeLabel(clock, result.frame) + ' 起算');
    text(find('start'), fmt(result.samples[0]));
    text(find('end-label'), '+' + D.timeLabel(clock, result.frames));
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
  let autoHeld = false;
  function holdAuto(value) {
    autoHeld = value;
    scheduleAuto();
  }
  function scheduleAuto() {
    clearTimeout(timeout);
    if (
      !autoHeld &&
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
    if (explicit) {
      scheduleAuto();
      formulaReadout();
    }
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
    const code = JSON.stringify([key, opts, t?.host.id, t?.host.feed, !!w.macro]);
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
    if (find('vel-label')) {
      const first = w.frame === (t?.host.createdFrame ?? t?.host.born ?? 0);
      text(find('vel-label'), first ? '初速度' : '当前速度');
      find('initial').hidden = first;
    }
    for (const el of root.querySelectorAll('[data-param]')) {
      const id = el.dataset.key,
        k = el.dataset.param;
      const modified = Object.hasOwn(form.patches[id] || {}, k);
      if (el.hasAttribute('data-edited') !== modified) el.toggleAttribute('data-edited', modified);
      if (modified || document.activeElement === el) continue;
      const value = id === 'world' ? (w.rules[k] ?? 0) : id === 'macro' ? w.macro?.[k] : t?.data[k];
      if (value == null) continue;
      if (el.type === 'checkbox') el.checked = !!value;
      else {
        const string = typeof value === 'number' ? fmt(value, 6) : String(value);
        if (el.value !== string) el.value = string;
      }
    }
    text(find('live'), fmt(C.measure(w, key, selectedMetric, result?.peer)));
    formulaReadout();
    models.update();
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
    if (id === 'macro' && D.macro.isBody(C.resolve(now(), selection)?.host))
      changeMetric({ gx: 'x', gy: 'y', gravity: 'z' }[k] || 'drag', C.resolve(now(), selection));
    if (id === selection) {
      if (D.macro.isBody(t.host) && ['fx', 'fy', 'fz', 'massKg', 'wx', 'wy', 'wz'].includes(k))
        changeMetric(
          k === 'massKg' ? 'momentum' : k.startsWith('f') ? 'v' + k[1] : 'rotational',
          t,
        );
      else if (k === 'partner') changeMetric('gap', t);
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
  function apply(auto = false, run = true) {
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
      if (!commit(plan, run)) return;
      clear();
    } catch (e) {
      err = e.message;
      status();
    }
  }
  function activate(on) {
    if (!on) vectors(null);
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
  for (const k of [
    'radius',
    'factor',
    'plane',
    'reverse',
    'inclination',
    'node',
    'phase',
    'radial',
  ])
    find(k).oninput = (e) => {
      if (!form.orbit) return;
      form.orbit[k] = k === 'reverse' ? e.target.checked : e.target.value;
      if (k === 'plane') find('spatial').hidden = e.target.value !== '3D';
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
  find('hold').onclick = () => apply(false, false);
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
    if (b.dataset.gravity !== undefined || b.dataset.air !== undefined) {
      const k = b.dataset.air === undefined ? 'gravity' : 'air';
      const el = find('editor').querySelector('[data-key="macro"][data-param="' + k + '"]');
      el.value = b.dataset[k];
      update('macro', k, el.value, el);
      return;
    }
    if (b.dataset.peerChoice) pick(b.dataset.peerChoice);
    if (b.id === 'wc-links') details();
    if (b.dataset.member) {
      if (!e.shiftKey || !pick(b.dataset.member)) choose('p:' + b.dataset.member);
    }
    if (b.dataset.whole) choose('o:' + b.dataset.whole);
  });
  root.addEventListener('keydown', (e) => {
    if (e.target.closest('#wc-models,#wc-audit')) return;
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
  const models = createModelPanel({
    find,
    options,
    safe,
    now,
    page,
    current,
    register,
    saveModel,
    bindProbe,
  });
  const K = A.mechanics,
    params = K.constants,
    ref = K.reference;
  const vector = (v) => (v ? ['x', 'y', 'z'].map((k) => fmt(v[k], 5)).join('  ') : '—');
  const row = (key, value) =>
    `<div class="wc-eq-row"><span>${safe(key)}</span><b>${safe(String(value))}</b></div>`;
  let ledger = null,
    ledgerPage = null,
    ledgerState = null;
  function ionPlot(ion) {
    const { r, a0, overlap, plus, minus } = ion;
    // A line section of normalized 3D probability density, not a trajectory.
    const extent = r / 2 + 2 * a0;
    const points = Array.from({ length: 101 }, (_, i) => K.density(ion, (i / 50 - 1) * extent));
    points.push(K.density(ion, -r / 2), K.density(ion, r / 2));
    points.sort((u, v) => u.at - v.at);
    const peak = Math.max(...points.map((p) => Math.max(p.plus, p.minus)));
    const x = (d) => (140 + (136 * d) / extent).toFixed(2);
    const path = (state, color) =>
      `<path fill="none" stroke="${color}" stroke-width="1.8" d="${points.map((p, i) => (i ? 'L' : 'M') + x(p.at) + ' ' + (75 - (68 * p[state]) / peak).toFixed(2)).join(' ')}"/>`;
    return (
      `<h4>H₂⁺ · 双中心对照</h4>` +
      row('质子 ' + ion.protons.join(' / ') + ' 间距 Å', fmt(r, 6)) +
      row('1s 重叠积分 S', fmt(overlap, 6)) +
      `<code>ΔE± = 1/R + (J ± K)/(1 ± S)　[原子单位]<br>Fᴿ = −dE/dR</code>` +
      row('成键 / 反键 ΔE · eV', fmt(plus.energy, 6) + ' / ' + fmt(minus.energy, 6)) +
      row('成键 / 反键 Fᴿ · eV/Å', fmt(plus.force, 6) + ' / ' + fmt(minus.force, 6)) +
      `<svg role="img" aria-label="沿两核连线的电子概率密度截面" viewBox="0 0 280 80" width="100%">
       <path d="M4 75H276M${x(-r / 2)} 3V76M${x(r / 2)} 3V76" stroke="#53697b" stroke-dasharray="3 2"/>
       ${path('minus', '#ffbd71')}${path('plus', '#56dec5')}</svg>
       <p><span style="color:#56dec5">成键</span> / <span style="color:#ffbd71">反键</span>　沿核间轴的 |ψ|²，共用纵轴。虚线为两核。</p>` +
      row('中点成键密度 a₀⁻³', fmt(K.density(ion, 0).plus, 6)) +
      '<p>以孤立 H + p⁺ 为零点，正力使核间距增大。只用当前核间距做孤立体系的固定核 1s 近似。与经典轨迹分开计算，不回写受力或配对。</p>'
    );
  }
  function formulaReadout() {
    const w = now(),
      key = current();
    if (!active) return;
    const item = C.resolve(w, key),
      body = item?.host;
    const canShow = !!(item?.p || A.composite(body));
    const trace = find('audit').open;
    if (!trace && find('orbit-setup').hidden && !find('arrows').checked) {
      vectors(null);
      return;
    }
    const pair = canShow ? LiveAudit.pairState(w, key) : null;
    const nucleus = pair
      ? A.find(w, pair.p)?.state
      : body?.k === 'p' || body?.k === 'h'
        ? body
        : null;
    const nuclearMass = nucleus ? D.chemistry.Nu.nucleus(nucleus) : params.mass.p;
    const heavy = nucleus?.nuclide === 2;
    if (pair && form.orbit)
      text(
        find('axis-now'),
        `当前 ω ${fmt(pair.omega)} rad/fs · 倾角 ${fmt(pair.inclination, 1)}°`,
      );
    if (!pair) text(find('axis-now'), '');
    vectors(find('arrows').checked ? pair : null);
    if (!trace) return;
    find('single').disabled = !!dirty || !body || page().frame < page().end;
    const data =
      ledger &&
      w === ledgerState &&
      ledgerPage === page() &&
      w.frame === ledger.frame &&
      (ledger.key === key || !C.resolve(w, ledger.key))
        ? ledger
        : null;
    find('save-audit').disabled = !data;
    const model = body ? modelFor(w, body, item) : '请选择一个对象';
    const rows = [`<p>${safe(model)}</p>`];
    if (body)
      rows.push(
        row('实算坐标 ' + item.schema.x.unit, vector(item.data)),
        row('速度 ' + (item.schema.vx?.unit || '—'), vector(D.vel(item.data))),
      );
    if (body) {
      const instrument = LiveAudit.instrument(w, item);
      rows.push('<code>' + safe(instrument.formula) + '</code>');
      for (const [label, value] of instrument.rows)
        rows.push(
          row(
            label,
            typeof value === 'number'
              ? fmt(value, 6)
              : typeof value === 'object'
                ? vector(value)
                : value,
          ),
        );
      const ion = canShow && D.ion(w);
      if (ion) rows.push(ionPlot(ion));
    }
    if (pair) {
      rows.push(
        `<h4>e⁻ ${safe(pair.e)} 与 ${heavy ? 'D⁺' : 'p⁺'} ${safe(pair.p)} · ${pair.bound ? '已束缚' : pair.cross ? '跨组' : '自由对'}</h4>`,
        '<code>r = xₑ − xₚ　 h = r × v<br>ω = |h| / |r|²　 L = μh</code>',
        row('相对位置 Å', vector(pair.r)),
        row('相对速度 Å/fs', vector(pair.v)),
        row('转轴单位向量', vector(pair.axis)),
        row('角速度 rad/fs', fmt(pair.omega, 6)),
        row('角动量 eV·fs', vector(pair.angularMomentum)),
        row('径向 / 切向 Å/fs', fmt(pair.radial) + ' / ' + fmt(pair.tangential)),
        row('双体相对能 eV', fmt(pair.energy, 6)),
      );
    }
    const uid = item?.p?.uid || pair?.e;
    if (uid) {
      const terms = LiveAudit.charges(w, uid);
      rows.push(
        `<h4>粒子 ${safe(uid)} 的电荷作用 · eV/Å</h4>`,
        '<code>Fᵢⱼ = k·s·qᵢqⱼ (xᵢ−xⱼ) / (r²+ε²)³ᐟ²</code>',
      );
      for (const t of terms) {
        const label = t.blocked
          ? '隔离'
          : t.same
            ? '同号排斥'
            : t.bond
              ? '束缚吸引'
              : t.cross
                ? '跨组吸引'
                : '异号吸引';
        rows.push(
          row(D.symbols[t.k] + ' ' + t.uid + ' ' + label, vector(t.force)),
          row('间距 Å · 系数', fmt(t.distance) + ' · ' + fmt(t.strength)),
        );
      }
      for (const c of D.exchangeOptions(w).filter((c) => [c.uid, c.old, c.next].includes(uid)))
        rows.push(
          row(
            '重配 ' + c.uid + ' → ' + c.next,
            'Δ ' + fmt(c.gain) + ' eV · ' + fmt(c.time) + ' / 0.5 fs',
          ),
        );
      rows.push(
        '<p>重配要求自动配对、自由异号粒子可达、跨组作用开启，并且改配后的能量评分连续 0.5 fs 更低。已有 H₂ 还要计入解离代价。</p>',
      );
      rows.push(
        '<p>以上为单对电荷贡献。自由粒子另有耗散、外场和接触。束缚后按组分相对运动与整体运动分别求解。</p>',
      );
    }
    if (data) {
      rows.push(
        `<h4>实算 ${data.start.frame} → ${data.frame} 帧 · ${data.start.si ? '0.05 s' : '0.1 fs'}</h4>`,
        row('上帧位置', vector(data.start.position)),
        row('预演位置', vector(data.sample?.position)),
        row('实算位置', vector(data.actual?.position)),
        row(
          data.start.si ? '同求解器位置差 m' : '同求解器位置差 Å',
          data.error == null ? '组成已变化' : fmt(data.error, 9),
        ),
        row(data.start.si ? 'Δv / Δt　m/s²' : 'Δv / Δt　Å/fs²', vector(data.delta)),
      );
      const s = data.trace?.steps[Number(find('substep').value)];
      if (s)
        rows.push(
          `<h4>相对运动 · ${s.dt} fs</h4>`,
          '<code>v½ = v₀ + a₀·δt/2<br>r₁ = r₀ + v½·δt<br>v₁ = v½ + a₁·δt/2</code>',
          row('r₀', vector(s.r0)),
          row('v₀', vector(s.v0)),
          row('半步等效 a₀', vector(s.acceleration)),
          row('v½', vector(s.halfV)),
          row('r₁', vector(s.r1)),
          row('v₁', vector(s.v1)),
          row(s.formulaR ? '公式复算差 Å' : '自由漂移差 Å', fmt(s.positionResidual, 10)),
          s.formulaV
            ? row('速度复算差 Å/fs', fmt(s.velocityResidual, 10))
            : '<p>碰撞或约束可修正自由漂移量。</p>',
        );
      for (const e of data.events) rows.push(row('事件规则', e.text));
    } else
      rows.push(
        '<p>应用待填参数后，点「实算一步」或继续计算，查看同一帧的预演和实际输入输出。</p>',
      );
    if (body && D.isSI(w, body))
      rows.push(
        '<h4>宏观演算</h4><p>每帧 12 个子步，先计算重力、外力和相对风阻，再求接触时刻、反弹与摩擦冲量。自由加速度不含支持力，实测 Δv / Δt 包含碰撞。势能以原点为零。</p>',
      );
    else
      rows.push(
        '<h4>判定与数值常量</h4><p>自由异号对须允许配对、可接触、已启用耗散，间距 &lt; 0.76 Å 且相对能 &lt; −0.4 eV 持续 0.5 fs。两颗 H 的距离与能量阈值为 1.9 Å、−0.01 eV，持续 8 fs。</p>',
        row(
          heavy ? '模拟质量 D⁺ / e' : '模拟质量 p / e',
          fmt(nuclearMass, 6) + ' / ' + params.mass.e + ' eV·fs²/Å²',
        ),
        row('耦合 / 软化', params.coupling + ' eV·Å / ' + params.softening + ' Å'),
        row('模拟质量比', fmt(nuclearMass / params.mass.e)),
        row('现实质量比', fmt(heavy ? ref.deuteronRatio : ref.ratio, 7)),
        row('现实 e²/(4πε₀)', fmt(ref.coupling, 6) + ' eV·Å'),
        '<p>现实值仅供对照。内部复算检查数值一致性，不能证明量子态或化学机理。</p>',
      );
    find('proof').innerHTML = rows.join('');
  }
  function modelFor(w, o, item) {
    if (item.p) return '电荷对按软化库仑力积分。所属方只记录来源。';
    if (o.k === 'h') return '组分按软化库仑力运动，氢原子之间另用 Morse 势。';
    if (o.k === 'm')
      return `双氢 Morse 势 · 键长 ${fmt(o.bond)} Å · 转速 ${fmt(D.molecule(o, w.rules.strength).omega)} rad/fs。组分电荷按相对坐标积分。`;
    if (o.k === 'cell')
      return `P = n / [V/(RT) + kH·m水/100] · ${fmt(D.gas(o).pressure)} kPa，${fmt(D.pneumatics.temperature(o))} K，液相 ${fmt(D.gas(o).liquid)} mmol`;
    if (D.macro.body.rigid(o))
      return '均匀刚体。平动、角动量和接触冲量实时更新，主惯量随质量和尺寸变化。';
    if (D.macro.isBody(o)) return '均匀实心球。平动和自转按质量、受力与接触冲量实时更新。';
    if (o.k === 'ball') return '重力加速度与碰撞冲量。平面法向速度按恢复系数反向，切向有损失。';
    if (o.k === 'plane') return '无限平面按带符号距离检测穿越，反射光线 d′ = d − 2(d·n)n。';
    if (o.k === 'board')
      return '有限板只接触宏观球。旋转 Y 调坡角，板面、边和角都参与碰撞。选中板点「小车」可对齐放置。';
    if (o.k === 'beam')
      return `光线与平面或粒子求交，当前路径 ${D.ray(w, o).length} 段。光子能量和脉冲间隔由输入指定。`;
    if (o.k === 'gate') return '光线到达板面时，交点到孔心的距离与通光半径比较。';
    return '按探测区域累计命中，当前 ' + (o.hits || 0) + ' 次。';
  }
  function observeStart() {
    if (!active || !find('audit').open) return null;
    return LiveAudit.before(now(), current());
  }
  function observeEnd(log) {
    ledger = LiveAudit.after(log, now());
    ledgerPage = page();
    ledgerState = now();
  }
  find('single').onclick = () => {
    if (!dirty && page().frame === page().end) single();
  };
  find('save-audit').onclick = () => {
    if (ledger) saveAudit(ledger);
  };
  find('audit').ontoggle = formulaReadout;
  find('substep').onchange = formulaReadout;
  find('arrows').onchange = formulaReadout;

  return { activate, refresh, step, pick, optPeer, observeStart, observeEnd, holdAuto };
}
