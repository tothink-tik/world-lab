'use strict';
function createLabEditor({
  host,
  now,
  page,
  currentTape,
  cur,
  pick,
  layout,
  apply,
  duplicate,
  erase,
  flash,
  tool,
  focus,
  options,
  setPanel,
  seek,
  step,
  output,
  history,
  record,
  cascade,
  startImpact,
  branchImpact,
  fitImpact,
}) {
  const E = LiveSceneEdit,
    F = LiveBalance,
    D = LiveDynamics,
    M = D.macro,
    P = WorldPhysics;
  const safe = (x) =>
    String(x ?? '').replace(
      /[&<>"']/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const fmt = F.format,
    val = (x, unit = '') => fmt(x) + (unit ? ' ' + unit : '');
  const label = (o) => (o ? (D.labels[o.k] || M.body.name(o)) + ' ' + o.id : '未选中');
  const el = (k) => host.querySelector('[data-ek="' + k + '"]');
  const text = (k, s) => {
    const target = el(k);
    if (target && target.textContent !== String(s)) target.textContent = s;
  };
  const button = (key, title, style = '') =>
    '<button type="button" data-ek="' + key + '" class="' + style + '">' + title + '</button>';
  const box = (key, label, initial, params = '') =>
    '<label><span>' +
    label +
    '</span><input data-ek="' +
    key +
    '" type="number" step="any" required value="' +
    initial +
    '" ' +
    params +
    '></label>';
  const select = (key, title, pairs, v) =>
    '<select data-ek="' +
    key +
    '" aria-label="' +
    title +
    '">' +
    pairs
      .map(
        ([n, t]) =>
          '<option value="' +
          safe(n) +
          '" ' +
          (String(n) === String(v) ? 'selected' : '') +
          '>' +
          safe(t) +
          '</option>',
      )
      .join('') +
    '</select>';
  const toggle = (key, title, active) => button(key, title, active ? 'on' : '');
  const use = (key, fn) => {
    if (el(key))
      el(key).onclick = () => {
        try {
          fn();
        } catch (e) {
          flash(e.message);
        }
      };
  };
  const read = (key) => {
    const f = el(key);
    if (!f.checkValidity() || !Number.isFinite(f.valueAsNumber)) {
      f.reportValidity();
      throw Error('请检查填写的数值');
    }
    return f.valueAsNumber;
  };
  const axes = ['X', 'Y', 'Z'];
  const inputs = (k, title, unit) =>
    '<div class="le-triple">' +
    axes
      .map((a, i) => box(k + i, title + ' ' + a + unit, 0, 'aria-label="' + title + ' ' + a + '"'))
      .join('') +
    '</div>';
  const vector = (k) => P.V(...axes.map((_, i) => read(k + i)));
  const here = () => E.picked(now(), page());
  const peers = new WeakMap();
  const localPeer = () => {
    const w = now(),
      a = cur(),
      b = F.targets(w, a);
    const old = peers.get(page());
    const chosen = old && old.id === a?.id && b.find((o) => o.id === old.peer);
    if (chosen) return chosen;
    const other = here().find((id) => id !== a?.id && b.some((o) => o.id === id));
    const touched = a?.stepReading?.ledger?.peers?.[0]?.id;
    return (
      b.find((o) => o.id === other) ||
      b.find((o) => o.id === touched) ||
      b.find((o) => o.k === 'plane' || o.k === 'board') ||
      b[0]
    );
  };
  const pinPeer = (b) => {
    if (cur()) peers.set(page(), { id: cur().id, peer: b?.id });
  };
  const clock = () => {
    text('frame', '第 ' + now().frame + ' 步');
  };
  function mountEdit() {
    const p = page(),
      w = now(),
      v = p.layout || E.blank(),
      ids = here(),
      a = cur();
    const locked = ids.length && ids.every((i) => v.locked.includes(i)),
      hidden = ids.length && ids.every((i) => v.hidden.includes(i));
    const solo =
      v.solo.length && ids.length === v.solo.length && ids.every((i) => v.solo.includes(i));
    const connected = a ? E.closure(w, ids, { springs: true, meters: true }) : [];
    const effective = a ? E.closure(w, ids) : [];
    const mixed = a && effective.some((i) => D.isSI(w, D.byId(w, i)) !== D.isSI(w, a));
    const unit = a ? (mixed ? '格' : D.isSI(w, a) ? 'm' : 'Å') : '';
    const hiddenCount = E.visibility(w, p).size;

    const active = (i) => ids.includes(i);
    const mode = options.tool === 'rect';
    const selectedGroup = v.groups
      .map((g, i) => ({ g, i, ids: g.ids.filter((j) => D.byId(w, j)) }))
      .filter((x) => x.ids.length);
    const groups = selectedGroup
      .map(
        ({ g, i, ids }) =>
          '<div class="le-group">' +
          button('group' + i, safe(g.name) + ' · ' + ids.length, 'soft') +
          button('remove' + i, '解组') +
          '</div>',
      )
      .join('');
    const choices = w.bodies
      .map(
        (o) =>
          '<button type="button" data-id="' +
          o.id +
          '" aria-label="多选 ' +
          label(o) +
          '" aria-pressed="' +
          active(o.id) +
          '" title="' +
          label(o) +
          '">' +
          (v.locked.includes(o.id) ? '锁 · ' : E.visibility(w, p).has(o.id) ? '隐 · ' : '') +
          label(o) +
          '</button>',
      )
      .join('');
    host.innerHTML = `<section class="le-main" aria-label="场景编辑器">
      <div class="le-head"><strong>已选 ${ids.length} / ${w.bodies.length} 件</strong><small data-ek="frame"></small></div>
      <div class="le-grid">
        <div>
          <div class="le-tools">${toggle('box', '框选 B', mode)}${button('all', '全选')}${button('none', '取消选择')}${button('linked', '选中装置')}</div>
          <div class="le-chips" data-ek="objects">${choices || '<small>从添加对象开始，或打开实验推荐。</small>'}</div>
          <div class="le-tools">${toggle('hide', hidden ? '显示' : '隐藏', hidden)}${toggle('solo', solo ? '退出独显' : '独显', solo)}${toggle('lock', locked ? '解锁摆放' : '锁定摆放', locked)}${button('show', '全部显示')}</div>
          <small>${hiddenCount ? hiddenCount + ' 件已隐藏，仍参与运算。' : 'Ctrl 点击加选，或直接点对象名。'} 锁定仅限制摆放操作。</small>
          <div class="le-name"><input data-ek="name" aria-label="新组名称" maxlength="28" placeholder="输入组名" value="组 ${v.groups.length + 1}">${button('group', '编组')}</div>
          ${groups}
          <div class="le-tools">${button('undo', '撤销')}${button('redo', '重做')}${button('copy', '复制所选')}${button('remove', '移除所选', 'danger')}</div>
        </div>
        ${
          a
            ? `<div class="le-box">
          <div class="le-head"><strong>${label(a)} · 主对象</strong>${button('focus', '聚焦 F')}</div>
          <div class="le-coord" data-ek="pos"></div>
          ${effective.length > ids.length ? '<p>刚性连接和气缸将一起移动，共 ' + effective.length + ' 件。复制只含选中项。</p>' : ''}
          ${mixed ? '<p>每格对微观对象为 1 Å，对宏观对象为 1 m。仅共同摆放。</p>' : ''}
          <div class="le-two"><label>变换中心${select(
            'pivot',
            '变换中心',
            [
              ['active', '主对象'],
              ['center', '选区中心'],
              ['world', '世界原点'],
              ['cursor', '放置点'],
            ],
            'active',
          )}</label>
          <label>拖动吸附${select(
            'snap',
            '拖动吸附',
            [
              ['0', '关闭'],
              ['0.01', '0.01 ' + unit],
              ['0.05', '0.05 ' + unit],
              ['0.1', '0.1 ' + unit],
              ['0.25', '0.25 ' + unit],
              ['0.5', '0.5 ' + unit],
              ['1', '1 ' + unit],
            ],
            v.snap,
          )}</label></div>
          ${inputs('d', '平移', ' · ' + unit)}${inputs('r', '旋转', ' °')}
          <div class="le-two">${box('scale', '尺寸倍率', 1, 'min="0.000001" max="100"')}<label class="le-check"><input type="checkbox" data-ek="spin">旋转运动方向</label></div>
          ${button('apply', '应用到选区', 'main')}
          <small>角度依次绕世界 X、Y、Z 轴。密度模式随尺寸重算质量。编组不添加物理约束。</small>
        </div>`
            : '<p>选择一个物体后调整位置、方向与尺寸。</p>'
        }
      </div>
    </section>`;
    use('box', () => tool(mode ? 'move' : 'rect'));
    use('all', () =>
      pick(
        w.bodies.map((o) => o.id),
        a?.id,
      ),
    );
    use('none', () => pick([]));
    use('linked', () => pick(connected, a?.id));
    use('focus', () => focus(a));
    el('objects').onclick = (e) => {
      const id = Number(e.target.closest('[data-id]')?.dataset.id);
      if (id) pick(active(id) ? ids.filter((i) => i !== id) : ids.concat(id));
    };
    for (const [k, op] of [
      ['hide', 'hidden'],
      ['solo', 'solo'],
      ['lock', 'locked'],
      ['show', 'show'],
    ])
      use(k, () => layout((page) => E.toggle(page, op, ids)));
    use('group', () => layout((page) => E.addGroup(page, el('name').value, ids)));
    for (const { i, ids: groupIds } of selectedGroup) {
      use('group' + i, () => pick(groupIds));
      use('remove' + i, () => layout((page) => page.layout.groups.splice(i, 1)));
    }
    use('undo', () => history(false));
    use('redo', () => history(true));
    use('copy', () => {
      let delta = vector('d');
      if (!P.norm(delta)) delta = E.spacing(now(), ids);
      if (duplicate(delta)) flash('副本偏移 ' + F.xyz(delta) + '。仅复制选区内部连接。');
    });
    use('remove', erase);
    for (const k of ['hide', 'solo', 'lock', 'copy', 'remove', 'group', 'linked'])
      el(k).disabled = !ids.length;
    if (a) {
      if (effective.some((i) => v.locked.includes(i))) {
        el('apply').disabled = true;
        text('apply', '先解锁选区或连接件');
      }
      el('snap').onchange = () => layout((page) => (page.layout.snap = +el('snap').value));
      use('apply', () => {
        const action = {
          active: a.id,
          translate: vector('d'),
          rotate: vector('r'),
          scale: read('scale'),
          point: options.cursor,
          pivot: el('pivot').value,
          rotateMotion: el('spin').checked,
        };
        if (!P.norm(action.translate) && !P.norm(action.rotate) && action.scale === 1)
          return flash('先填写平移、旋转或尺寸倍率');
        E.editable(page(), effective);
        if (apply('选区变换', (w) => E.transform(w, ids, action)))
          flash('已调整 ' + effective.length + ' 件对象，可撤销');
      });
    }
    return () => {
      clock();
      if (cur()) text('pos', 'X / Y / Z   ' + F.xyz(cur()) + ' ' + unit);
    };
  }
  const kit = {
    now,
    cur,
    here,
    el,
    text,
    safe,
    button,
    select,
    box,
    read,
    use,
    apply,
    record,
    flash,
    output,
    fmt,
    label,
    clock,
    panel: setPanel,
    page,
    currentTape,
    pick,
    seek,
    step,
  };
  const profiles = createProfileView(kit);
  const impact = createImpactView({
    ...kit,
    startImpact,
    branchImpact,
    fitImpact,
    localPeer,
    pinPeer,
  });
  let sheet = 'forces';
  function section(next) {
    sheet = next;
    setPanel('balance');
    host.scrollTop = 0;
  }
  function mountBalance() {
    const a = cur(),
      w = now();
    if (sheet !== 'cascade' && !F.eligible(w, a)) {
      const candidates = w.bodies.filter((o) => F.eligible(w, o));
      host.innerHTML =
        '<div class="le-main"><div class="le-head"><strong>力学分析</strong></div><p>选择碰撞球、方块、车轮、绝对平面或有限板，核对实际受力。电子和质子的力请在控制面板中逐步核对。</p><div class="le-tools">' +
        candidates.map((o) => button('b' + o.id, label(o))).join('') +
        '</div>' +
        button('go', '打开控制面板') +
        '</div>';
      for (const o of candidates)
        use('b' + o.id, () => {
          pick([o.id]);
          setPanel('balance');
        });
      use('go', () => setPanel('controls'));
      return () => {};
    }
    const b = sheet === 'cascade' ? null : localPeer();
    if (sheet !== 'cascade') pinPeer(b);
    const body = M.isBody(a);
    const tabs = [
      ['forces', '受力明细'],
      ['profiles', '材料库'],
      ['impact', 'AI 碰撞'],
      ['cascade', 'AI 连锁'],
    ];
    const header =
      '<div class="le-head"><strong>' +
      label(a) +
      ' · 力学分析</strong><small data-ek="frame"></small></div>' +
      '<div class="le-tools le-tabs">' +
      tabs
        .map(
          ([k, title]) =>
            '<button data-ek="tab-' +
            k +
            '" aria-pressed="' +
            (k === sheet) +
            '">' +
            title +
            '</button>',
        )
        .join('') +
      '</div>';
    const bind = () => tabs.forEach(([k]) => use('tab-' + k, () => section(k)));
    if (sheet !== 'forces') {
      host.innerHTML =
        '<section class="le-main" aria-label="力学分析">' +
        header +
        '<div data-ek="sheet"></div></section>';
      bind();
      if (sheet === 'cascade') return cascade.mount(el('sheet'), clock);
      return sheet === 'impact' ? impact.mount() : profiles.mount();
    }
    const pairInputs = (o, k) =>
      '<div class="le-pair-input"><span>' +
      label(o) +
      '</span>' +
      box('e' + k, '恢复 e', o.rest, 'aria-label="' + label(o) + ' 恢复系数" min="0" max="1"') +
      box(
        'u' + k,
        '摩擦 μ',
        o.mu,
        'aria-label="' + label(o) + ' 摩擦系数" min="0" max="' + (o.k === 'plane' ? 1 : 2) + '"',
      ) +
      '</div>';
    host.innerHTML = `<section class="le-main" aria-label="力学分析">
      ${header}
      <div class="le-grid">
      <div>
        ${
          b
            ? `<div class="le-box">
          <label class="le-wide">接触对象 ${select(
            'peer',
            '接触对象',
            F.targets(w, a).map((o) => [o.id, label(o)]),
            b.id,
          )}</label>
          <div class="le-law"><div><small>配对恢复系数 e</small><b data-ek="rest"></b></div><div><small>配对摩擦系数 μ</small><b data-ek="mu"></b></div></div>
          <div class="le-coord" data-ek="formula"></div><p data-ek="why"></p>
          <div class="le-event" data-ek="pulse"></div>
          <div class="le-tools">${button('jump', '定位上次撞击')}${button('next', '单步计算')}</div>
          <details open><summary>调整接触参数</summary>
          ${pairInputs(a, 'a')}${pairInputs(b, 'b')}
          <p data-ek="preview" role="status"></p>${button('commit', '应用接触参数', 'main')}
          </details></div>`
            : '<p>添加第二件刚体或平面，可查看材料配对规则。</p>'
        }
        ${a.profile ? '<p>' + safe(LiveProfiles.describe(a)) + '</p>' : ''}
      </div>
      <div>
      ${
        body
          ? `<div class="le-title"><strong data-ek="measure"></strong><small>单位 N</small></div>
      <div class="le-forces"><div class="le-row"><em>分力</em><b>X</b><b>Y</b><b>Z</b></div>
      ${F.data.map(([key, label, color]) => '<div class="le-row" data-ek="row' + key + '" style="--tone:' + color + '"><em>' + label + '</em><b></b><b></b><b></b></div>').join('')}
      <div class="le-row le-total" data-ek="sum"><em>合计</em><b></b><b></b><b></b></div></div>
      <div class="le-box le-read"><strong data-ek="error"></strong><p data-ek="status"></p><div class="le-coord" data-ek="obs"></div></div>
      <small>亮条长度为该项力的大小与本步最大分力之比。瞬时外载与整步平均值分开显示。</small>
      <details><summary>计算依据与单位</summary><p>重力 mg，风阻 −½ρC A|v−u|(v−u)。弹簧按伸长与径向速度求力，接触与约束按冲量除以 Δt 取平均。与求解器同一时段的 mΔv/Δt 交叉核对。</p><p>普通碰撞取 e = min(e₁, e₂)，μ = √(μ₁μ₂)。静止支撑、吸附和放行情形分别处理。低速接触可抑制回弹。</p></details>`
          : '<div class="le-box"><strong>表面朝向</strong><div class="le-coord" data-ek="normal"></div><p>静态表面不积分自身运动。选接触物体查看其分力与动量。</p>' +
            (b ? button('swap', '查看' + label(b) + '受力', 'main') : '') +
            '</div>'
      }
      ${button('report', '导出受力核对 MD', 'soft')}
      </div></div>
    </section>`;
    bind();
    const other = () => D.byId(now(), b?.id);
    const edit = () => currentTape().edits.has(now().frame) && now().frame > 0;
    const current = () => F.pair(now(), cur(), other(), edit());
    if (b) {
      el('peer').onchange = () => {
        pinPeer(D.byId(now(), +el('peer').value));
        setPanel('balance');
      };
      use('swap', () => {
        pick([b.id]);
        pinPeer(a);
        setPanel('balance');
      });
      use('next', step);
      use('jump', () => {
        const hit = lastHit();
        if (hit) seek(hit.frame);
      });
      const patches = () => ['a', 'b'].map((k) => ({ rest: read('e' + k), mu: read('u' + k) }));
      const preview = () => {
        if (['ea', 'eb', 'ua', 'ub'].some((k) => !el(k).checkValidity()))
          return text('preview', '请输入范围内的数值。');
        const [first, second] = patches();
        const law = M.body.contactLaw(first, second),
          result = current();
        if (!result) return;
        const noChange = law.rest === result.law.rest && law.mu === result.law.mu;
        text(
          'preview',
          result.mode !== 'bounce'
            ? '当前接触模式下，系数不会直接产生反弹。'
            : noChange
              ? '这次改动不会改变本组配对系数。'
              : '预计 e = ' + fmt(law.rest) + '，μ = ' + fmt(law.mu) + '。',
        );
      };
      for (const k of ['ea', 'eb', 'ua', 'ub']) el(k).oninput = preview;
      use('commit', () => {
        const values = patches(),
          before = current();
        if (
          apply('修改接触参数', (w) => {
            M.body.apply(D.byId(w, a.id), values[0]);
            M.body.apply(D.byId(w, b.id), values[1]);
            if (!M.valid(w)) throw Error('接触参数超出范围');
          })
        ) {
          const after = current();
          flash(
            after?.law.rest === before?.law.rest && after?.law.mu === before?.law.mu
              ? '已应用 · 这组配对值未改变'
              : '已应用 · 下一步使用新参数',
          );
        }
      });
    }
    const lastHit = () =>
      now().events.findLast(
        (e) =>
          e.type === 'hit' &&
          ((e.id === a.id && e.target === b?.id) || (e.id === b?.id && e.target === a.id)),
      );
    use('report', () =>
      output(
        'world-lab.forces.md',
        F.markdown(currentTape(), cur(), other()),
        'text/markdown;charset=utf-8',
      ),
    );
    const rows = Object.fromEntries(F.data.map(([key]) => [key, el('row' + key)]));
    const drawRow = (target, v) => {
      [v.x, v.y, v.z].forEach((n, i) => {
        const s = Math.abs(n) < 1e-10 ? '0' : String(+n.toPrecision(4));
        if (target.children[i + 1].textContent !== s) target.children[i + 1].textContent = s;
      });
    };
    return () => {
      clock();
      const pair = current();
      if (pair) {
        text('rest', pair.mode === 'bounce' ? fmt(pair.law.rest) : '—');
        text('mu', pair.mode === 'bounce' ? fmt(pair.law.mu) : '—');
        text(
          'formula',
          pair.mode === 'bounce'
            ? 'min(' +
                fmt(cur().rest) +
                ', ' +
                fmt(other().rest) +
                ')　 √(' +
                fmt(cur().mu) +
                ' × ' +
                fmt(other().mu) +
                ')'
            : '此接触模式不使用反弹公式',
        );
        text('why', pair.reason);
        const hit = lastHit();
        const q = pair.pulse;
        text(
          'pulse',
          q
            ? (q.impacts ? '碰撞 ' + q.impacts + ' 次' : '持续接触') +
                ' · 法向 ' +
                val(P.norm(q.normal)) +
                ' / 切向 ' +
                val(P.norm(q.tangent)) +
                ' N·s'
            : hit
              ? '最近撞击 · ' + fmt(hit.seconds) + ' s · 第 ' + hit.frame + ' 步'
              : '本步没有这组接触冲量',
        );
        el('jump').disabled = !hit;
        if (pair.normal) text('normal', 'n = ' + F.xyz(pair.normal));
      } else if (!body) text('normal', 'n = ' + F.xyz(P.basis(cur()).n));
      const result = F.forces(now(), cur(), edit());
      if (!result) return;
      const peak = Math.max(1e-14, ...result.rows.map((r) => r.value));
      for (const row of result.rows) {
        const target = rows[row.key];
        target.hidden = row.value < 1e-12 && !['weight', 'applied'].includes(row.key);
        target.style.setProperty('--length', Math.round((row.value / peak) * 100) + '%');
        drawRow(target, row.vector);
      }
      drawRow(el('sum'), result.sum);
      text('measure', result.measured ? '整步平均力 · ' + M.dt + ' s' : '瞬时自由受力');
      text('obs', result.inertial ? 'mΔv/Δt = ' + F.xyz(result.inertial) + ' N' : '');
      text('error', result.error === null ? '等待完整测量' : '合力差值 ' + val(result.error, 'N'));
      text('status', result.note);
      el('error').dataset.ok = String(result.complete);
    };
  }
  return {
    mountEdit,
    mountBalance,
    localPeer,
    section,
    show: (key) => {
      sheet = key;
    },
  };
}
