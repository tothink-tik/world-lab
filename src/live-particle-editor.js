'use strict';
// UI state belongs to one constituent, independently of the visible level.
function createLiveParticleEditor({
  D,
  now,
  $,
  safe,
  fmt,
  tag,
  section,
  track,
  preview,
  choose,
  apply,
  flash,
}) {
  const A = D.scale;
  let draft = null;
  const label = (p) => D.symbols[p.k] + ' ' + p.uid;
  const chip = (p, active) =>
    `<button type="button" data-uid="${safe(p.uid)}" class="ws-constituent ws-${p.k}" aria-label="编辑${D.labels[p.k]} ${safe(p.uid)}" title="${safe(label(p))} · ${safe(p.state.owner || '未分组')}" aria-pressed="${active === p.uid}"><b>${safe(label(p))}</b>${p.state.owner ? `<span>${safe(p.state.owner)}</span>` : ''}</button>`;
  function chips(o, active) {
    if (!A.composite(o)) return '';
    const members = A.members(o);
    return A.sites(o)
      .map(
        (_, i) =>
          `<div class="ws-particle-list"><span>${o.k === 'm' ? 'H ' + (i + 1) : 'H'}</span>${members
            .filter((p) => p.index === i)
            .map((p) => chip(p, active))
            .join('')}</div>`,
      )
      .join('');
  }
  function bindChips(root, choosePeer = previewPartner) {
    for (const el of root.querySelectorAll('[data-uid]'))
      el.onclick = (event) => {
        if (event.shiftKey && choosePeer(el.dataset.uid)) return;
        choose(el.dataset.uid);
      };
  }
  function member(o, uid) {
    if (!o) return null;
    if (o.k === 'p' || o.k === 'e') return A.members(o)[0];
    return uid ? A.members(o).find((p) => p.uid === uid) : null;
  }
  function location(p) {
    const host = p.host.k === 'm' ? `H₂ ${p.host.id} · 第 ${p.index + 1} 个 H` : `H ${p.host.id}`;
    return p.partner === null
      ? '自由粒子'
      : host + ' · ' + (p.k === 'p' ? 'e⁻ ' : 'p⁺ ') + p.partner;
  }
  function partnerOptions(p, all) {
    return all
      .filter((t) => t.k !== p.k)
      .map((t) => {
        const parent =
          t.partner === null
            ? '自由'
            : t.host.k === 'm'
              ? `H₂ ${t.host.id} / H ${t.index + 1}`
              : `H ${t.host.id}`;
        return `<option value="${safe(t.uid)}">${safe(label(t))} · ${safe(parent)}${t.state.owner ? ' · ' + safe(t.state.owner) : ''}</option>`;
      })
      .join('');
  }
  function previewPartner(uid) {
    const target = $('partner');
    if (!target || !draft) return false;
    const peer = A.find(now(), uid),
      source = A.find(now(), draft.uid);
    if (!peer || !source || peer.k === source.k) return false;
    target.value = uid;
    if (target.value !== uid) return false;
    target.dispatchEvent(new Event('change'));
    $('set-partner').scrollIntoView({ block: 'nearest' });
    return true;
  }
  function updateList(p, rows) {
    const list = $('contacts');
    if (!list) return;
    const key = rows.map((r) => r.peer.uid).join('|') || 'none';
    if (list.dataset.key !== key) {
      list.dataset.key = key;
      list.innerHTML =
        rows
          .map(
            ({ peer }) =>
              `<button type="button" data-peer="${safe(peer.uid)}" aria-label="选择${D.labels[peer.k]} ${safe(peer.uid)}为配对目标"><b>${safe(label(peer))}</b><span></span><em></em><small></small></button>`,
          )
          .join('') || `<p>请在同一页添加${p.k === 'e' ? '质子' : '电子'}。</p>`;
      for (const el of list.querySelectorAll('[data-peer]'))
        el.onclick = () => previewPartner(el.dataset.peer);
    }
    rows.forEach((row, i) => {
      const el = list.children[i];
      const chosen = $('partner').value === row.peer.uid;
      el.setAttribute('aria-pressed', String(chosen));
      el.dataset.kind = row.blocked
        ? 'blocked'
        : row.bond
          ? 'bond'
          : row.force > 0
            ? 'field'
            : 'off';
      el.children[1].textContent = fmt(row.r, 3);
      el.children[2].textContent =
        row.force > 0 && row.force < 0.0001 ? row.force.toExponential(1) : fmt(row.force, 4);
      el.children[3].textContent =
        (row.designated ? '指定 · ' : chosen ? '待应用 · ' : '') + row.reason;
      el.title = label(row.peer) + ' · ' + row.reason + ' · 点击选为配对目标';
    });
  }
  function markup(p) {
    const w = now(),
      all = A.list(w);
    if (draft?.uid !== p.uid) draft = { uid: p.uid };
    const options = partnerOptions(p, all);
    const names = Array.from(new Set(all.map((t) => t.state.owner).filter(Boolean)));
    const controls = section(
      '粒子归属',
      `
      <div class="ws-location"><span>当前归属</span><b>${safe(location(p))}</b></div>
      <div class="ws-charge-head"><b>${p.k === 'e' ? '质子' : '电子'}</b><span>距离 Å</span><span>吸引项 eV/Å</span></div>
      <div id="ws-contacts"></div>
      <div class="ws-contact-note">点一行选目标，或按 Shift 点另一颗粒子。</div>
      ${w.rules.cross ? '' : '<button type="button" id="ws-cross-on">开启跨组作用</button>'}
      <label class="ws-particle-label" for="ws-partner">配对目标 <small>应用后生效</small></label>
      <div class="ws-set"><select id="ws-partner" aria-label="配对目标"><option value="auto">自动配对</option><option value="free">保持自由</option>${options}</select><button id="ws-set-partner" type="button">应用</button></div>
      <p id="ws-pair-help"></p>
      <div id="ws-pair-progress"></div>
      <label class="ws-particle-label" for="ws-owner">所属方 <small>自定义分组</small></label>
      <div class="ws-set"><input type="text" id="ws-owner" maxlength="24" list="ws-owner-list" placeholder="未分组" autocomplete="off" aria-label="所属方" value="${safe(draft.owner ?? p.state.owner ?? '')}"><button type="button" id="ws-set-owner">保存</button></div>
      <datalist id="ws-owner-list">${names.map((n) => `<option value="${safe(n)}"></option>`).join('')}</datalist>`,
    );
    if (p.index < 0) return controls;
    function axes(keys, name) {
      return `<div class="ws-vectors">${keys.map((k) => `<label><span class="a-${k.slice(-1)}">${k.slice(-1).toUpperCase()}</span><input type="number" aria-label="${name} ${k}" data-component="${k}" value="${fmt(p.state[k], 5)}" step="${k.startsWith('v') ? 0.01 : 0.05}" min="${k.startsWith('v') ? -6 : -D.positionLimit}" max="${k.startsWith('v') ? 6 : D.positionLimit}"></label>`).join('')}</div>`;
    }
    return (
      `<div class="ws-section">${tag(p.k)}<b>${D.labels[p.k]} ${safe(p.uid)}</b><span class="ws-spacer"></span><button id="ws-back-host">返回整体</button></div>` +
      section('选择组分', chips(p.host, p.uid)) +
      controls +
      section('粒子位置 · Å', axes(['x', 'y', 'z'], '粒子位置')) +
      section(
        '粒子速度 · Å/fs',
        axes(['vx', 'vy', 'vz'], '粒子速度') +
          '<p>单独修改当前粒子。超出束缚模型范围会拆开组合，其他粒子的瞬时位置和速度保持不变。</p>',
      )
    );
  }
  function bind(o, uid) {
    bindChips($('detail'));
    const p = member(o, uid);
    if (!p || !$('owner')) return;
    const owner = $('owner'),
      target = $('partner');
    owner.onfocus = target.onfocus = () => track(p.uid);
    const pairing = D.targetOf(now(), p.uid);
    target.value = draft.to ?? pairing;
    if (!target.value) target.value = pairing;
    const warn = () => {
      const choice = target.value;
      const peer = A.find(now(), choice);
      const detach =
        choice !== 'auto' &&
        ((p.partner && p.partner !== choice) || (peer?.partner && peer.partner !== p.uid));
      const mutual =
        peer && D.targetOf(now(), peer.uid) !== 'auto' && D.targetOf(now(), peer.uid) !== p.uid;
      $('pair-help').textContent =
        (detach ? '应用后先拆开涉及的原组合。' : '') +
        (mutual ? '会替换对方原来的配对设置。' : '') +
        (choice === 'auto'
          ? '按实时条件自动判断。'
          : choice === 'free'
            ? '仍然受力，不参与俘获。'
            : '双方只允许彼此配对。靠近并满足能量和持续时间条件后才会束缚。');
      $('set-partner').disabled = choice === pairing;
      preview(peer?.uid || null);
      updateList(p, D.connections(now(), p.uid));
    };
    if ($('cross-on'))
      $('cross-on').onclick = () =>
        apply('开启跨组作用', p.uid, (w) => {
          w.rules.cross = D.rules.cross;
          const host = A.find(w, p.uid).host;
          D.metric(w, 'rule', '开启跨组电荷作用', host);
          return host;
        });
    if ($('back-host')) $('back-host').onclick = () => choose(null);
    owner.oninput = () => {
      draft.owner = owner.value;
    };
    owner.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        $('set-owner').click();
      }
    };
    $('set-owner').onclick = () => {
      const value = owner.value.trim();
      delete draft.owner;
      apply('更改粒子所属方', p.uid, (w) => D.editParticle(w, p.uid, { owner: value }), true);
    };
    target.onchange = () => {
      track(p.uid);
      draft.to = target.value;
      warn();
    };
    // Another particle can be captured or released while this inspector is open.
    target.addEventListener('partners-changed', () => {
      const choice = target.value;
      target.length = 2;
      target.insertAdjacentHTML('beforeend', partnerOptions(p, A.list(now())));
      target.value = choice;
      if (!target.value) target.value = pairing;
      warn();
    });
    $('set-partner').onclick = () => {
      const to = target.value;
      delete draft.to;
      apply('设置粒子配对', p.uid, (w) => D.assign(w, p.uid, to));
    };
    warn();
    for (const el of $('detail').querySelectorAll('[data-component]')) {
      const key = el.dataset.component;
      el.onchange = () => {
        const v = el.valueAsNumber;
        if (!Number.isFinite(v) || v < +el.min || v > +el.max) {
          flash('请输入 ' + el.min + ' 到 ' + el.max + ' 之间的数值');
          el.value = fmt(A.find(now(), p.uid)?.state[key], 5);
          return;
        }
        apply('调整单颗粒子', p.uid, (w) => D.editParticle(w, p.uid, { [key]: v }));
      };
      el.onkeydown = (e) => {
        if (e.key === 'Enter') el.blur();
      };
    }
  }
  function read(o, uid) {
    if (!$('owner')) return;
    const p = member(o, uid);
    if (!p) return;
    for (const el of $('detail').querySelectorAll('[data-component]')) {
      if (document.activeElement !== el) el.value = fmt(p.state[el.dataset.component], 5);
    }
    const w = now(),
      rows = D.connections(w, p.uid);
    updateList(p, rows);
    const to = D.targetOf(w, p.uid),
      peer = rows.find((r) => r.bond || r.designated);
    let status = p.partner
      ? '已束缚'
      : to === 'free'
        ? '已排除俘获'
        : to === 'auto'
          ? '自动判断中'
          : '等待束缚';
    if (peer) {
      if (!p.partner) status = peer.reason + ' · ' + fmt(peer.time, 1) + ' / 0.5 fs';
      status = '当前 · ' + label(peer.peer) + '　' + status + '　' + fmt(peer.r, 4) + ' Å';
    }
    $('pair-progress').textContent = status;
  }
  return {
    chips,
    member,
    markup,
    bind,
    read,
    bindChips,
    previewPartner,
    reset: () => {
      draft = null;
    },
  };
}
