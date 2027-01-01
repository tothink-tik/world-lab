'use strict';
// All instruments share one editable scene and its time cursor.
function createStructureView(api) {
  const { now, pg, opt, pause, play, persist, changed, flash, download, redraw } = api;
  const D = LiveDynamics,
    Q = D.chemistry,
    L = LiveChemistryLab,
    M = LiveModes,
    T = LiveTransfer,
    G = LiveThermalBridge,
    F = Q.Fiber;
  const names = {
    structure: '键与结构',
    electron: '价电子',
    reaction: '多体换键',
    isotope: '同位素',
    material: '材料推演',
    fiber: '轴向试样',
  };
  const pages = new WeakMap();
  const fmt = (n, k = 3) => (Number.isFinite(n) ? Number(n.toFixed(k)).toString() : '—');
  const sign = (n, k = 3) => (n > 0 ? '+' : '') + fmt(n, k);
  const row = (title, value) => `<div class="xl-row"><span>${title}</span><b>${value}</b></div>`;
  const choice = (value, label) => `<option value="${value}">${label}</option>`;
  const label = (t, k, v, lo, hi, unit, step = 'any') =>
    `<label class="xl-input">${t}<input data-num="${k}" aria-label="${t}" type="number" value="${v}" min="${lo}" max="${hi}" step="${step}"><small>${unit}</small></label>`;
  function trace(lines, xLabel = '', yLabel = '') {
    const flat = lines.flatMap((l) => l.values).filter(Number.isFinite);
    if (!flat.length) return '';
    const lo = Math.min(...flat),
      hi = Math.max(...flat),
      colors = ['#7fe7cb', '#ffb978', '#b79bff', '#a5dcff'];
    const y = (v) => (hi === lo ? 35 : 63 - (55 * (v - lo)) / (hi - lo));
    return `<div class="xl-graph">
      <div>${lines.map((l, i) => `<small style="color:${colors[i]}">${l.label}</small>`).join('')}</div>
      <svg viewBox="0 0 292 74" role="img" aria-label="${yLabel}">
        <path stroke="#345063" d="M2 8H289M2 35H289M2 63H289" fill="none" stroke-dasharray="4 3"/>
        ${lines
          .map(({ values }, i) => {
            let active = false;
            const d = values
              .map((v, j) => {
                if (!Number.isFinite(v)) {
                  active = false;
                  return '';
                }
                const out =
                  (active ? 'L' : 'M') +
                  fmt(3 + (j * 285) / Math.max(1, values.length - 1), 2) +
                  ' ' +
                  fmt(y(v), 2);
                active = true;
                return out;
              })
              .join(' ');
            return `<path fill="none" stroke-width="1.9" stroke="${colors[i]}" d="${d}"/>`;
          })
          .join('')}
      </svg><div><small>${xLabel}</small><small>${fmt(lo)} – ${fmt(hi)} ${yLabel}</small></div></div>`;
  }
  const startPage = pg();
  function newState(page) {
    let key = now().chem?.gauge
      ? 'fiber'
      : page.macroStarter === 'exchange'
        ? 'reaction'
        : page.materialStudy || page.macroStarter === 'formaldehyde'
          ? 'material'
          : 'structure';
    if (page.macroStarter === 'dihydrogen' && !page.materialStudy && !now().chem?.gauge)
      key = 'electron';
    if (page.structureTab && Object.hasOwn(names, page.structureTab)) key = page.structureTab;
    const requested =
      api.openStudy ||
      (!page.structureTab &&
      !page.materialStudy &&
      page.macroStarter === document.body.dataset.openScene
        ? document.body.dataset.openStudy
        : null);
    if (page === startPage && requested && Object.hasOwn(names, requested)) key = requested;
    const transferEntry =
      (page === startPage && ['transfer', 'electronic'].includes(requested)) ||
      ((!page.structureTab || page.structureTab === 'isotope') &&
        !page.isotopeStudy &&
        !page.materialStudy &&
        !requested &&
        [
          'amino',
          'formyl',
          'monoxide',
          'methylidyne',
          'methylene',
          'methyl',
          'nitric',
          'nitro',
        ].includes(page.macroStarter));
    const calibrationEntry = transferEntry || (page === startPage && requested === 'calibrate');
    if (calibrationEntry) key = 'isotope';
    page.structureTab = key;
    const origin = page.edits[0].state,
      impact = page.macroStarter === 'exchange' ? D.byId(origin, 3) : null;
    return {
      key,
      pair: '',
      curve: 'temperature',
      isotopeDraft: {
        numbers: {},
        calibrationEntry,
        transferEntry,
        ...(transferEntry
          ? {
              fitSource: 'transfer',
              txSpin:
                requested === 'transfer'
                  ? ''
                  : requested === 'electronic' && !page.isotopeStudy && page === startPage
                    ? (api.openSpin ?? '0')
                    : '0',
            }
          : {}),
      },
      test: null,
      measurements: T.toCSV(page.materialStudy?.measured),
      level: 'homo',
      fraction: 0.21,
      overlay: true,
      mode: 0,
      inputs: {
        ...G.defaults,
        ...Object.fromEntries(
          Object.keys(F.config).map((k) => [k, now().chem?.gauge?.[k] ?? F.defaults[k]]),
        ),
        fiberStop: 180,
        T: page.materialStudy?.T ?? 700,
        outside: page.materialStudy?.pressure ?? 101.325,
        pulse: 0.2,
        stop: 20,
        speed: impact ? Math.abs(impact.vx) : 0.09,
        offset: impact ? +(impact.z - 1.5).toFixed(5) : 0.05,
      },
    };
  }
  function mount(box) {
    const page = pg();
    if (!pages.has(page)) pages.set(page, newState(page));
    const s = pages.get(page);
    const tabs = box.querySelector('[data-instruments]'),
      surface = box.querySelector('[data-research]'),
      standard = box.querySelector('[data-standard]');
    const el = (k) => surface.querySelector('[data-x="' + k + '"]');
    const button = (k) => surface.querySelector('[data-run="' + k + '"]');
    const input = (k) => surface.querySelector('[data-num="' + k + '"]');
    const value = (k) => {
      const e = input(k);
      if (!e || !e.value.trim() || !e.validity.valid || !Number.isFinite(e.valueAsNumber))
        throw Error(
          '请检查' +
            (e?.getAttribute('aria-label') || '输入') +
            '，范围 ' +
            e?.min +
            ' 至 ' +
            e?.max,
        );
      return e.valueAsNumber;
    };
    const put = (k, html) => {
      const o = el(k);
      if (o && o._content !== html) {
        o.innerHTML = html;
        o._content = html;
      }
    };
    const screen = (k, show) => {
      el(k).hidden = !show;
    };
    let latest,
      processing = null;
    const displayError = (err) => {
      const error = el('error');
      if (error) {
        error.textContent = err.message;
        error.hidden = false;
      }
      flash(err.message);
    };
    tabs.innerHTML = Object.entries(names)
      .map(([k, label]) => `<button data-section="${k}">${label}</button>`)
      .join('');
    let isotope, realtime;
    function setup() {
      opt.twinMotion = null;
      isotope = null;
      realtime = null;
      processing = null;
      opt.labOrbital = null;
      for (const b of tabs.querySelectorAll('[data-section]'))
        b.setAttribute('aria-pressed', b.dataset.section === s.key);
      standard.hidden = s.key !== 'structure';
      surface.hidden = !standard.hidden;
      box.dataset.instrument = s.key;
      const { inputs: v } = s;
      const rules = now().chem?.reaction || Q.reactiveDefaults;
      if (!standard.hidden) {
        surface.innerHTML = '';
        return;
      }
      let html = '<p role="alert" class="xl-error" data-x="error" hidden></p>';

      if (s.key === 'isotope') {
        isotope = createIsotopeView(api, {
          draft: s.isotopeDraft,
          scheduleStop,
          surface,
          el,
          button,
          put,
          value,
          update,
          trace,
          fmt,
          sign,
          row,
          label,
          choice,
          displayError,
        });
        html += isotope.html();
      }
      if (s.key === 'electron') {
        realtime = createResponseView(api, { el, button, put, row, choice, displayError }, s);
        html +=
          realtime.html() +
          `<div class="q-block">
        <div class="q-title">价电子结构 <small data-x="count"></small><button data-run="electroExport">导出</button></div>
        <div class="xl-controls"><select data-x="orbital" aria-label="选择分子轨道"></select><button data-run="overlay">三维轨道</button></div>
        <label class="xl-iso"><span data-x="isoPlus" class="xl-positive">正相</span><span data-x="isoMinus" class="xl-negative">负相</span><input type="range" data-x="iso" aria-label="轨道等值面" min=".1" max=".48" step=".01" value="${s.fraction}"><small data-x="cut"></small></label>
        <div data-x="levels"></div><div data-x="population"></div>
        <p>单轨道颜色表示相位。密度差比较同一时刻、同一坐标的有场与零场占据态，颜色表示电子增加或减少。等值面按每帧峰值归一化，强弱请看数值。</p>
        <p>采用正交 s、p 价轨道和模型参数。实时响应按指定多重度填充，简并能级平均占据。能隙仅作模型内比较。</p>
      </div>`;
      }
      if (s.key === 'reaction')
        html += `<div class="q-block">
        <div class="q-title">多体竞争 <small data-x="enabled"></small></div>
        <div data-x="flow"></div><div data-x="distances"></div>
        <div class="xl-controls"><button data-run="impact" class="q-main">新页对撞</button><button data-run="slower">对照 · 0.065</button></div>
        ${label('N 入射速度', 'speed', v.speed, 0, 0.4, 'Å/fs')}
        ${label('Z 偏移', 'offset', v.offset, -3, 3, 'Å')}
        <p>两页沿用下方规则。只改速度时，其余初态相同。对撞默认在 280 步暂停，顶部可改步数。</p>
      </div><div class="q-block">
        <div class="q-title">多体规则 <small>可作用于本页所有原子</small></div>
        ${Object.entries(Q.reactionFields)
          .map(([k, [name, , min, max]]) => label(name, k, rules[k], min, max, '×'))
          .join('')}
        <div class="xl-controls"><button class="q-main" data-run="enable">应用多体规则</button><button data-run="disable">恢复原规则</button></div>
        <div data-x="energy"></div><button data-run="exportReaction" class="q-restart">导出竞争轨迹</button>
        <p>同时计算作用范围内各对的吸引、短程排斥和角度力。共同争用价位的邻居降低有效键级。橙色虚线标出未占位的候选。</p>
        <p>开启后，H₂ 保持两个可编辑的原子，按本页成键参数演算。电子力使用二中心和竞争三中心的能量差。电荷图展示全团簇。力场阈值用于判断连接，未模拟真实反应速率。</p>
      </div>`;
      if (s.key === 'material')
        html += `<div class="q-block">
        <div class="q-title">从结构到热容 <small data-x="mark"></small></div>
        <div class="xl-controls"><button class="q-main" data-run="analyze">计算振动</button><button data-run="fit">跨物质学习</button></div>
        <button class="q-restart" data-run="openTransfer">电子态 · 结构迁移与定压推演</button>
        <details class="xl-source"><summary>用我的热容测量训练</summary>
          <p>每行填写分子式、温度 K、定压摩尔热容 J/(mol·K)，用逗号分隔。可用 H2O、CH4、NH3、CO2、O2、N2，排除当前目标。温度取 500 至 1000 的整百数。</p>
          <textarea aria-label="训练热容测量表" data-x="measured" rows="4" maxlength="4200" placeholder="formula,T_K,cp_J_molK"></textarea>
          <p>点击学习后替换对应训练点，其余训练点使用 NIST。清空后重训可恢复默认。存档和导出报告包含已用测量值。</p><p class="q-warning" data-x="dirty" hidden>测量表已更改，重新学习后生效。</p>
        </details>
        <div data-x="memo"></div>
        <div data-x="result" hidden>
          <div class="xl-controls"><button data-run="show">揭示参考值</button><button data-run="export">导出推演</button></div>
          <div data-x="score"></div>
          ${label('气体温度', 'T', v.T, 200, 1000, 'K')}
          ${label('参考外压', 'outside', v.outside, 0, 1000, 'kPa')}
          <div data-x="props"></div>
          <p>以外压计算干燥理想气体的密度和绝热体积模量。气缸初压由气量、初始体积和温度决定。</p>
        </div>
      </div>
      <div data-x="device" class="q-block">
        <div class="q-title">气缸实算 <small>独立宏观时钟</small></div>
        <select data-x="curve" aria-label="双缸曲线" hidden>
          <option value="temperature">两缸温度</option>
          <option value="deltaK">温差 · K</option>
          <option value="deltaMm">行程差 · mm</option>
          <option value="deltaJ">气体做功差 · J</option>
          <option value="deltaKPa">压强差 · kPa</option>
        </select>
        <div data-x="cylinders"></div>
        <div data-x="create">
          <div class="xl-controls"><button data-run="single">单缸 · 原始</button><button data-run="pair" class="q-main">双缸对照</button></div>
          <button data-run="guarded" class="q-restart">双缸 · 原始与验证加权</button>
          ${label('气量', 'amount', v.amount, 1, 40, 'mmol')}
          ${label('初始体积', 'volume', v.volume, 0.5, 5, 'L')}
          ${label('活塞负载', 'mass', v.mass, 0.5, 500, 'kg')}
          ${label('运行后暂停', 'stop', v.stop, 0, 10000, '步', 1)}
          <p>按取样时频谱建缸，0 步表示持续运行。双缸只改变频谱，使用同一气量和初始条件。</p>
        </div>
      </div>
      <div class="q-block" data-x="normal">
        <div class="q-title">振动模式 <small>质量加权力常数矩阵</small></div>
        <div data-x="modes"></div>
        <select data-x="mode" aria-label="选择振动模式"></select>
        ${label('模式能量', 'pulse', v.pulse, 0.0001, 12, 'eV')}
        <button class="q-restart" data-run="excite">沿所选模式注入能量</button>
        <p>在当前几何上去除平动和转动，施加净冲量与净角冲量为零的速度变化。后续按场景受力演算。</p>
      </div>`;
      if (s.key === 'fiber')
        html += `<div class="q-block">
        <div class="q-title">轴向试样 <small>理想定向分子链</small></div>
        <div data-x="fiberLive">
          <div data-x="fiberRead"></div>
          <div class="xl-controls"><button data-run="adjust" class="q-main">更新加载</button>
          <button data-run="release">卸下夹具</button><button data-run="fiberExport">导出</button></div>
        </div>
        <div data-x="fiberActions">
          <div class="xl-controls"><select data-x="ends" aria-label="选择夹持端点"></select></div>
          <div class="xl-controls"><button data-run="measure">测算刚度</button><button data-run="mount" class="q-main">弛豫并装夹</button></div>
          <p>装夹时恢复分子的平衡几何，保留质心速度，清除内部振动和转动。可从时间轴回到装夹前。</p>
        </div>
        ${label('轴向应变', 'strain', v.strain, -2, 2, '%')}
        ${label('加载后暂停', 'fiberStop', v.fiberStop, 0, 10000, '步', 1)}
        <div data-x="fiberReport"></div>
      </div>
      <div class="q-block">
        <div class="q-title">排布与截面 <small>由你设定</small></div>
        ${Object.entries(F.config)
          .filter(([key]) => key !== 'strain')
          .map(([key, [name, , lo, hi, unit]]) => label(name, key, v[key], lo, hi, unit))
          .join('')}
        <p>假定相同分子沿受力方向重复排列，由无质量弹簧串联，再按截面并联。排布占比为 0 到 1 的小数。此值不代表真实块材的弹性、强度或相态。</p>
        <p>振动谱决定分子刚度。绿色曲线使用逐步积分后的端距计算，橙色为小应变估计。改应变后点「更新加载」。结构断开会自动卸夹。</p>
      </div>`;
      surface.innerHTML = html;
      realtime?.mount();
      if (isotope) isotope.mount();
      if (s.key === 'material') el('measured').value = s.measurements;
    }

    function renderOrbitals({ w, out, group }) {
      realtime?.sync(w);
      const id = group?.ids[0],
        q = id ? Q.valence(w, out, id) : null;
      opt.labOrbital = null;
      latest.orbitals = q;
      const picker = el('orbital');
      picker.disabled =
        button('overlay').disabled =
        button('electroExport').disabled =
          !q || !!q.skipped;
      button('overlay').setAttribute('aria-pressed', s.overlay);
      put('cut', Math.round(s.fraction * 100) + '%');
      if (!q || q.skipped) {
        put('count', '');
        put('orbital', choice('homo', '等待有效结构'));
        put('levels', q?.reason || '请在场景添加或选中 H、C、N、O 原子。');
        put('population', '');
        return;
      }
      if (!['homo', 'lumo'].includes(s.level) && !q.levels[Number(s.level)]) s.level = 'homo';
      put('count', q.electrons + ' e⁻ · ' + q.dimension + ' 个轨道');
      put(
        'orbital',
        choice('homo', '最高占据 · HOMO') +
          choice('lumo', '最低可占 · LUMO') +
          q.levels.map((l, i) => choice(i, '轨道 ' + (i + 1))).join(''),
      );
      picker.value = s.level;
      const current = s.level === 'homo' ? q.homo : s.level === 'lumo' ? q.lumo : Number(s.level);
      const l = q.levels[current];
      const difference = !!q.densityChange && !!s.difference;
      if (s.overlay && (difference || l))
        opt.labOrbital = { id, level: s.level, fraction: s.fraction, difference };
      put('isoPlus', difference ? '电子增加' : '正相');
      put('isoMinus', difference ? '电子减少' : '负相');
      if (el('lrChange')) {
        button('lr-density').disabled = !q.densityChange;
        button('lr-density').setAttribute('aria-pressed', difference && s.overlay);
        button('lr-density').textContent = difference && s.overlay ? '查看轨道' : '查看密度差';
        put(
          'lrChange',
          q.densityChange
            ? (difference && s.overlay
                ? q.densityChange.norm
                  ? '<span class="xl-positive">增加</span> / <span class="xl-negative">减少</span>'
                  : '零场 · 无密度差'
                : '轨道相位') +
                '　‖ΔP‖ ' +
                q.densityChange.norm.toExponential(2)
            : '固定模式 · 无场价轨道',
        );
      }
      const hi = q.levels.at(-1).energy,
        lo = q.levels[0].energy;
      const bands = q.levels.map((v, i) => {
        const y = 103 - (87 * (v.energy - lo)) / (hi - lo || 1);
        const color = i === current ? '#ffbf7a' : v.occupation ? '#79ebcb' : '#bba2f9';
        return `<path d="M99 ${y}h93" stroke="${color}" stroke-width="${i === current ? 3 : 1.5}"/>`;
      });
      if (current >= 0) bands.push(bands[current]);
      const frontier = q.open ? '部分占据' : '占据轨道均已填满';
      put(
        'levels',
        `<div class="xl-bands"><svg viewBox="0 0 291 119" aria-label="轨道能级 单位电子伏特" role="img">
      <g fill="#aec7db" font-size="11"><text x="4" y="18">${fmt(hi, 2)} eV</text><text x="4" y="105">${fmt(lo, 2)} eV</text>
      <text x="207" y="43">前沿能隙</text><text fill="#96efda" x="207" y="66" font-size="15">${fmt(q.gap, 2)} eV</text></g>
      <path d="M79 12v94" stroke="#5d7885"/>${bands.join('')}</svg></div>
      ${l ? row('轨道 ' + (current + 1) + ' · ' + fmt(l.occupation, 2) + ' e⁻', fmt(l.energy, 4) + ' eV') : '<p>当前没有空轨道。</p>'}
      ${row('电子占据', frontier)}${row('部分电荷总和', fmt(q.net, 7) + ' e')}`,
      );
      put(
        'population',
        `<table class="q-rotor"><thead><tr><th>原子</th><th>s 占据</th><th>p 占据</th><th>电荷 / e</th></tr></thead><tbody>
        ${q.populations.map((a) => `<tr><td>${Q.tag(a)}</td><td>${fmt(a.occupancies[0])}</td><td>${a.k === 'h' ? '—' : fmt(a.population - a.occupancies[0])}</td><td>${sign(a.charge)}</td></tr>`).join('')}</tbody></table>
        ${row(q.field ? '紧束缚偶极矩' : '点电荷偶极矩', fmt(q.dipoleEA, 4) + ' e·Å')}
        ${q.densityChange ? row('外场引起的布居变化 · e', q.densityChange.populations.map((x) => sign(x, 6)).join(' / ')) : ''}
        ${q.interactions.map((b) => row('电子键指标 ' + Q.tag(D.byId(w, b.a)) + ' / ' + Q.tag(D.byId(w, b.b)), fmt(b.index, 4))).join('')}`,
      );
    }
    function renderReaction({ w, out }) {
      const on = !!w.chem?.reaction;
      put('enabled', on ? '已开启 · ' + fmt(w.frame * D.DT, 1) + ' fs' : '当前页使用原规则');
      button('disable').disabled = !on;
      const latestSwap = w.events.findLast((e) => e.type === 'swap');
      const links = out.candidates
        .slice()
        .sort((a, b) => a.r / a.r0 - b.r / b.r0)
        .slice(0, 8);
      const contact = out.competitions?.[0];
      let status = '';
      if (latestSwap) {
        const tags = [latestSwap.id, latestSwap.old, latestSwap.partner]
          .map((i) => D.byId(w, i))
          .map((a) => (Q.isAtom(a) ? Q.tag(a) : '已移除'));
        status = `<div class="xl-note">第 ${latestSwap.frame} 步 · ${tags[0]} 换伴<br>${tags[1]} → ${tags[2]}，间隔 ${fmt(latestSwap.interval, 2)} fs</div>`;
      } else if (contact)
        status = `<div class="xl-note">${Q.tag(D.byId(w, contact.id))} 同时受到 ${contact.partners.length} 个邻居作用</div>`;
      else
        status = on
          ? '<p>实时观察两侧距离和配位，进入作用范围后显示竞争。</p>'
          : '<p>可在当前场景开启多体规则，也可以从 O、H、N 的初态发起碰撞。</p>';
      const rows = on
        ? links
            .map((p) => {
              const label = Q.linkName(p.a, p.b, p.order);
              const linked = out.links.includes(p);
              return `<div class="xl-order"><strong>${label}</strong><span>${fmt(p.r, 3)} Å</span><span>${p.edge && linked ? '成键' : linked ? '接近' : '竞争'}</span><em>${fmt(p.effective, 3)}</em>
      <div style="width:${Math.min(100, (p.effective / p.order) * 100)}%;background:${linked ? '#65ebcb' : '#ffb060'}"></div></div>`;
            })
            .join('')
        : '';
      const notice = out.correction?.limited
        ? '<p class="q-warning">本页原子超过 12 个，已停用电子力修正。配位和角度力仍在计算。</p>'
        : '';
      put(
        'flow',
        notice + status + (rows ? '<small>原子对 · 距离 · 状态 · 有效键级</small>' + rows : ''),
      );
      let list = [];
      if (
        page.macroStarter === 'exchange' &&
        [1, 2, 3].every((i, j) => D.byId(w, i)?.k === ['o', 'h', 'n'][j])
      )
        list = [
          [1, 2],
          [2, 3],
        ];
      else if (contact) list = contact.partners.slice(0, 2).map((p) => [contact.id, p.id]);
      else list = links.slice(0, 2).map((p) => [p.a.id, p.b.id]);
      const frames = api
        .tape()
        .states.slice(Math.max(0, w.frame - 319), w.frame + 1)
        .filter(Boolean);
      const lines = list.map(([x, y]) => ({
        label: Q.tag(D.byId(w, x)) + ' / ' + Q.tag(D.byId(w, y)),
        values: frames.map((v) => {
          const a = D.byId(v, x),
            b = D.byId(v, y);
          return a && b ? Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) : null;
        }),
      }));
      put('distances', trace(lines, '第 ' + (frames[0]?.frame ?? 0) + '–' + w.frame + ' 步', 'Å'));
      put(
        'energy',
        out.energy
          ? row('径向势能', fmt(out.energy.pairs, 5) + ' eV') +
              row('角度与面外势能', fmt(out.energy.angles, 5) + ' eV') +
              row('额外排斥', fmt(out.energy.repulsion, 5) + ' eV') +
              row('电子二体修正', sign(out.correction.pair, 6) + ' eV') +
              row('电子三体修正', sign(out.correction.three, 6) + ' eV') +
              row('化学势能合计', fmt(out.energy.total, 6) + ' eV')
          : '',
      );
      button('exportReaction').disabled = !on;
    }
    function renderMaterial({ w, group }) {
      const record = page.materialStudy;
      const result = record?.sample.frame <= w.frame ? G.results(w, record) : null;
      latest.result = result;
      const { modes: m, fit, prediction: p } = result || {};
      screen('dirty', !processing && s.measurements.trim() !== T.toCSV(fit?.measured));
      const match =
        m &&
        m.frame === w.frame &&
        group &&
        m.ids.join() === group.ids.join() &&
        m.nuclides?.join() === group.nuclides?.join() &&
        Object.entries(m.settings).every(([k, v]) => Q.params(w)[k] === v) &&
        JSON.stringify(m.reaction) === JSON.stringify(w.chem?.reaction || null) &&
        record.sample.atoms.every((a) => {
          const o = D.byId(w, a.id);
          return o && ['x', 'y', 'z'].every((k) => Math.abs(a[k] + group.center[k] - o[k]) < 1e-6);
        });
      const cells = G.readings(w);
      screen('result', !!m);
      screen('normal', !!m);
      screen('device', !!m || !!cells.length);
      screen('create', !!m);
      button('analyze').disabled = !group?.bonds.length;
      button('fit').disabled = !group?.bonds.length;
      button('fit').textContent = processing
        ? '取消训练'
        : fit && match
          ? '重新学习'
          : '跨物质学习';
      button('single').disabled = button('excite').disabled = !match || !!processing;
      button('guarded').disabled = button('pair').disabled = !fit || !match || !!processing;
      button('show').disabled = !fit || !!processing;
      button('show').textContent = record?.revealed ? '隐藏参考值' : '揭示参考值';
      put('mark', m ? m.label + ' · 第 ' + m.frame + ' 步取样' : '');
      const cabinet = cells
        .map(
          (r) => `<div class="xl-sample" data-gas-source="${r.source}">
    ${row('气室 ' + r.cell + ' · ' + L.sub(Q.Nu.sampleName(D.byId(w, r.cell).spectralGas)) + ' / ' + LiveThermalBridge.sourceName(D.byId(w, r.cell).spectralGas), fmt(r.seconds, 3) + ' s')}
    ${row(fmt(r.volume, 4) + ' L · ' + fmt(r.pressure, 3) + ' kPa', fmt(r.T, 3) + ' K')}
    ${row('γ ' + fmt(r.gamma, 5) + ' · 行程 ' + fmt(r.x, 5) + ' m', fmt(r.work, 4) + ' J')}
  </div>`,
        )
        .join('');
      const pair = G.comparisonPair(w, pg().selected);
      let comparison = '';
      screen('curve', !!pair);
      if (pair) {
        el('curve').value = s.curve;
        const frames = api
          .tape()
          .states.slice(Math.max(pair.from, w.frame - 159), w.frame + 1)
          .filter(Boolean)
          .map((v) => G.difference(v, pair))
          .filter(Boolean);
        const current = G.difference(w, pair);
        const fields = {
          deltaK: ['温差', 'K'],
          deltaMm: ['行程差', 'mm'],
          deltaJ: ['气体做功差', 'J'],
          deltaKPa: ['压强差', 'kPa'],
        };
        const delta = fields[s.curve];
        const lines = delta
          ? [{ label: delta[0] + ' · 学习减原始', values: frames.map((r) => r[s.curve]) }]
          : [
              { label: '原始温度 #' + pair.field, values: frames.map((r) => r.fieldK) },
              { label: '学习温度 #' + pair.learned, values: frames.map((r) => r.learnedK) },
            ];
        comparison =
          trace(
            lines,
            '装缸后 ' + fmt(frames[0]?.seconds ?? 0, 2) + ' – ' + fmt(current.seconds, 2) + ' s',
            delta ? delta[1] : 'K',
          ) +
          row('温差 · 学习减原始', sign(current.deltaK, 4) + ' K') +
          row('行程差', sign(current.deltaMm, 4) + ' mm') +
          row('气体做功差', sign(current.deltaJ, 4) + ' J') +
          row('压强差', sign(current.deltaKPa, 4) + ' kPa');
      }
      put('cylinders', comparison + cabinet);
      if (!m) {
        put(
          'memo',
          processing
            ? '<p>' + processing.note + '</p>'
            : group?.bonds.length
              ? '<p>选中分子后计算振动，或直接点「跨物质学习」。模型先计算目标结构，再用其他物质的气相热容学习频率修正。</p>'
              : '<p>等待分子形成。选择已连接的原子可分析振动和气体性质。</p>',
        );
        return;
      }
      const r = p.field,
        b = p.learned;
      const subtitle = m.modes.length + ' 个内部模式 · ' + (m.linear ? '线形' : '非线形');
      const values = p.variation?.map((o) => o.cp) || [];
      const val = result.validation,
        guard = val?.selection;
      const assessed = val
        ? row('验证加权 Cₚ', fmt(val.prediction.cp, 5) + ' J/(mol·K)') +
          '<details class="xl-source"><summary>采用 ' +
          fmt(guard.weight * 100, 1) +
          '% 的频率修正</summary>' +
          '<p>逐种移除训练物质再训练，在同类留出样本上选择权重。按训练集支持的键种数限制混合键修正。只对修正后的对数频率加权，不读取目标答案。</p>' +
          row('同类留出', guard.donors.map(L.sub).join('、') || '无') +
          row('内层权重 × 键种覆盖', fmt(guard.innerWeight, 2) + ' × ' + fmt(guard.coverage, 2)) +
          (guard.donors.length < 2
            ? '<p class="q-warning">同类物质少于两种，保留原始频谱。</p>'
            : '') +
          '</details>'
        : '';
      const stats = fit
        ? '<p>整种留出 ' +
          m.label +
          ' · ' +
          fit.rows +
          ' 个训练点' +
          (fit.measured.length ? '（自填 ' + fit.measured.length + '）' : '') +
          '<br>训练物质 ' +
          fit.trainedOn.map(L.sub).join('、') +
          '</p>' +
          (values.length
            ? '<details class="xl-source"><summary>训练敏感性 · ' +
              fmt(Math.min(...values), 3) +
              ' – ' +
              fmt(Math.max(...values), 3) +
              '</summary>' +
              '<p>再去掉一种训练物质，重训后预测当前温度下的 Cₚ，单位 J/(mol·K)。这反映对样本的依赖程度，不能当作置信区间。</p>' +
              p.variation.map((x) => row('另去掉 ' + L.sub(x.omit), fmt(x.cp, 5))).join('') +
              row('优化目标', fmt(fit.initialLoss, 3) + ' → ' + fmt(fit.loss, 3)) +
              '</details>'
            : '')
        : '';
      put(
        'memo',
        `<div class="xl-note">${row(subtitle, r.T + ' K')}${row('原始 Cₚ', fmt(r.cp, 5) + ' J/(mol·K)')}${b ? row('学习 Cₚ', fmt(b.cp, 5) + ' J/(mol·K)') : ''}</div>` +
          assessed +
          (processing ? '<p>' + processing.note + '</p>' : stats) +
          (!match
            ? '<p class="q-warning">保留取样时的结果。要对当前结构操作，请重新计算。</p>'
            : '') +
          (p.outside
            ? '<p class="q-warning">超出训练条件，仅供探索。学习结果可能增加误差。</p>'
            : ''),
      );
      let report = '';
      if (fit && record.revealed) {
        const { summary, evaluation, reference, source } = result;
        if (summary.points) {
          report += trace(
            [
              ['field', '原始'],
              ['learned', '学习'],
              ['actual', '参考'],
            ].map(([key, name]) => ({ label: name, values: evaluation.map((x) => x[key]) })),
            '500 – 1000 K',
            'J/(mol·K)',
          );
          report +=
            reference == null
              ? '<p>当前温度超出对照范围。</p>'
              : row('当前参考 Cₚ', fmt(reference, 5) + ' J/(mol·K)') +
                row(
                  '原始 / 学习偏差',
                  sign(r.cp - reference, 4) + ' / ' + sign(b.cp - reference, 4),
                );
          report +=
            row('验证加权 · 平均绝对误差', fmt(val.summary.guarded, 4)) +
            (reference == null ? '' : row('加权偏差', sign(val.prediction.cp - reference, 4))) +
            row(
              '原始 → 学习 · 平均绝对误差',
              fmt(summary.field, 4) + ' → ' + fmt(summary.learned, 4),
            ) +
            `<p class="${summary.learned > summary.field ? 'q-warning' : ''}">${summary.learned > summary.field ? '学习后误差增大' : '学习后误差降低'}，${summary.wins}/6 点改善。<a href="${source}" target="_blank" rel="noopener noreferrer">NIST 气相热容 ↗</a></p>`;
        } else report = '<p class="q-warning">未匹配独立参考值。保留推演，暂不计分。</p>';
        const check = result.spectralCheck;
        if (check) {
          const delta = (x) => fmt(x.field, 2) + ' → ' + fmt(x.learned, 2) + ' cm⁻¹';
          const comparable = check.harmonic || check.fundamental;
          const crossed =
            (comparable.learned - comparable.field) * (summary.learned - summary.field) < 0;
          report +=
            (crossed
              ? '<p class="q-warning">' +
                (summary.learned < summary.field
                  ? '热容误差下降，振动波数偏差增加。'
                  : '热容误差上升，振动波数偏差减小。') +
                '</p>'
              : '') +
            '<details class="xl-source"><summary>振动光谱核对 · ' +
            check.rows.length +
            ' 个频率</summary>' +
            '<p>按波数从小到大比较，展开简并，不指定振动对称性。基频含非谐效应。热容训练没有使用这些数据。</p>' +
            row('基频平均绝对偏差', delta(check.fundamental)) +
            (check.harmonic
              ? row('谐振平均绝对偏差', delta(check.harmonic))
              : '<p>此表缺少独立的谐振参考。</p>') +
            '<table class="q-rotor"><thead><tr><th>原始</th><th>学习</th><th>基频</th><th>谐振</th></tr></thead><tbody>' +
            check.rows
              .map(
                (x) =>
                  '<tr><td>' +
                  fmt(x.field, 1) +
                  '</td><td>' +
                  fmt(x.learned, 1) +
                  '</td><td>' +
                  x.fundamental +
                  '</td><td>' +
                  (x.harmonic ?? '—') +
                  '</td></tr>',
              )
              .join('') +
            '</tbody></table><p>单位 cm⁻¹ · <a href="' +
            check.source +
            '" target="_blank" rel="noopener noreferrer">NIST 振动频率 ↗</a></p></details>';
        }
      }
      put('score', report);
      const fields = [
        ['cv', 'Cᵥ · J/(mol·K)'],
        ['gamma', '绝热指数'],
        ['cpMass', '比热容 · J/(kg·K)'],
        ['density', '密度 · kg/m³'],
        ['sound', '声速 · m/s'],
        ['bulk', '绝热体积模量 · kPa'],
      ];
      put(
        'props',
        `<table class="q-rotor"><thead><tr><th>理想气体估计</th><th>原始</th>${b ? '<th>学习</th>' : ''}</tr></thead><tbody>` +
          fields
            .map(
              ([key, name]) =>
                `<tr><td>${name}</td><td>${fmt(r[key], 4)}</td>${b ? '<td>' + fmt(b[key], 4) + '</td>' : ''}</tr>`,
            )
            .join('') +
          '</tbody></table>',
      );
      put(
        'modes',
        `<table class="q-rotor"><thead><tr><th>模式</th><th>原始 cm⁻¹</th>${fit ? '<th>学习 cm⁻¹</th>' : ''}<th>伸缩分量</th></tr></thead><tbody>` +
          m.modes
            .map(
              (v, i) =>
                `<tr><td>${i + 1}</td><td>${fmt(v.nu, 2)}</td>${fit ? '<td>' + fmt(fit.spectrum[i], 2) + '</td>' : ''}<td>${Math.round(v.stretch * 100)}%</td></tr>`,
            )
            .join('') +
          '</tbody></table>',
      );
      put(
        'mode',
        m.modes
          .map((v, i) => choice(i, '模式 ' + (i + 1) + ' · ' + fmt(v.nu, 2) + ' cm⁻¹'))
          .join(''),
      );
      if (!m.modes[s.mode]) s.mode = 0;
      el('mode').value = String(s.mode);
    }

    function gaugeValues() {
      return Object.fromEntries(Object.keys(F.config).map((k) => [k, value(k)]));
    }
    function fixtureTrace(gauge) {
      return Array.from(api.tape().history(now().frame))
        .filter(
          (w) =>
            w.chem?.gauge?.frame === gauge.frame &&
            w.chem.gauge.a === gauge.a &&
            w.chem.gauge.b === gauge.b,
        )
        .map((w) => ({
          ...F.read(w),
          strain: w.chem.gauge.strain,
          linear: F.predict(w.chem.gauge).stress,
        }));
    }
    function renderFiber({ w, group }) {
      const g = w.chem?.gauge;
      const model = s.test?.model;
      const canStart = !!group?.bonds.length;
      button('measure').disabled = !canStart;
      button('mount').disabled = !canStart || !!g;
      button('release').disabled = button('adjust').disabled = button('fiberExport').disabled = !g;
      screen('fiberActions', !g);
      screen('fiberLive', !!g);
      const select = el('ends');
      select.disabled = !!g || !canStart;
      const pairs = [];
      if (group)
        for (let i = 0; i < group.ids.length; i++)
          for (const b of group.ids.slice(i + 1)) {
            const a = group.ids[i];
            pairs.push(choice(a + '/' + b, Q.tag(D.byId(w, a)) + ' ↔ ' + Q.tag(D.byId(w, b))));
          }
      put('ends', choice('', '自动 · 最长端距') + pairs.join(''));
      if (!Array.from(select.options).some((o) => o.value === s.pair)) s.pair = '';
      select.value = s.pair || '';
      if (g) {
        const t = F.predict(g),
          instant = F.read(w);
        const frames = api
          .tape()
          .states.slice(Math.max(g.frame, w.frame - 179), w.frame + 1)
          .filter((v) => v?.chem?.gauge?.frame === g.frame);
        const graph = trace(
          [
            { label: '实时应力', values: frames.map((v) => F.read(v).stress) },
            { label: '线性估计', values: frames.map((v) => F.predict(v.chem.gauge).stress) },
          ],
          fmt((frames[0]?.frame - g.frame) * D.DT, 1) +
            ' – ' +
            fmt((w.frame - g.frame) * D.DT, 1) +
            ' fs',
          'MPa',
        );
        put(
          'fiberRead',
          `<div class="xl-note">
       ${row(L.sub(g.formula) + ' · 夹持 ' + g.a + ' / ' + g.b, sign(g.strain, 4) + '%')}
       ${row('试样拉力', fmt(instant.force, 4) + ' N')}
       ${row('当前端距', fmt(instant.span, 6) + ' Å')}
       ${row('瞬时应力', fmt(instant.stress, 4) + ' MPa')}</div>${graph}`,
        );
      }
      const base = g || (model && M.sameSample(w, model) ? F.make(model, s.pair || null) : null);
      if (!base) {
        put(
          'fiberReport',
          canStart
            ? '<p>选取分子两端，测算轴向刚度。也可直接装夹，在场景内施加应变。</p>'
            : '<p>请先选中已成键的分子。</p>',
        );
        return;
      }
      const v = {
        ...base,
        ...Object.fromEntries(Object.keys(F.config).map((k) => [k, s.inputs[k]])),
      };
      const t = F.predict(v);
      const dirty = g && Object.keys(F.config).some((k) => v[k] !== g[k]);
      const audit = s.test?.report;
      const same =
        audit &&
        Object.keys(audit.gauge).every(
          (k) => JSON.stringify(v[k]) === JSON.stringify(audit.gauge[k]),
        );
      const details = same
        ? row('双向复算模量', fmt(audit.measured, 5) + ' GPa') +
          row('两种算法相对差', sign(audit.errorPct, 6) + '%') +
          row('弛豫平衡应力', fmt(audit.actual.stress, 4) + ' MPa') +
          '<p>另取副本施加 ±0.025% 应变，独立求平衡后取应力斜率。动态曲线包含振动，读数会偏离平衡值。</p>'
        : '';
      put(
        'fiberReport',
        `<div class="xl-note">
      ${row('选取端点 ' + v.a + ' / ' + v.b, fmt(v.span, 5) + ' Å')}
      ${row('分子刚度', fmt(v.spring, 4) + ' N/m')}
      ${row('串联刚度', fmt(t.unit, 4) + ' N/m')}
      ${row('等效杨氏模量', fmt(t.modulus, 5) + ' GPa')}
      ${row('线性应力', fmt(t.stress, 4) + ' MPa')}
      ${row('伸长量', fmt(t.elongation, 5) + ' mm')}
      ${row('线性拉力', fmt(t.force, 4) + ' N')}
      ${row('试样刚度', fmt(t.stiffness, 3) + ' N/mm')}
      ${row('等效密度', fmt(t.density, 3) + ' kg/m³')}
      ${row('细杆纵波速度', fmt(t.sound, 3) + ' m/s')}</div>
      ${dirty ? '<p class="q-warning">当前为参数预估，点击「更新加载」后作用于场景。</p>' : ''}
      ${details}`,
      );
    }
    function scheduleStop(w, n) {
      if (n) {
        if (w.triggers.length >= 64 || w.frame + n > 1e6) throw Error('当前页无法添加定步暂停');
        w.triggers.push({
          when: 'clock',
          at: w.frame + n,
          action: 'pause',
          target: 0,
          source: 0,
          repeat: false,
          value: 0,
          done: false,
        });
      }
    }
    function fiberClick(k) {
      if (k === 'fiberExport') {
        pause();
        const gauge = now().chem.gauge;
        download('world-lab.fiber.json', {
          version: 'world-lab/fiber-1',
          gauge,
          prediction: F.predict(gauge),
          initialAudit: s.test?.report ?? null,
          frames: fixtureTrace(gauge),
        });
      }
      if (k === 'release') {
        pause();
        changed('卸下分子夹具', (w) => Q.release(w, D.metric));
        s.test = null;
      }
      if (k === 'adjust') {
        const params = gaugeValues(),
          stop = value('fiberStop');
        pause();
        if (
          changed('调整试样应变和连接参数', (w) => {
            M.adjust(w, params);
            scheduleStop(w, stop);
          })
        )
          play();
      }
      if (k === 'mount' || k === 'measure') {
        pause();
        const w = now(),
          model = M.calculate(w, latest.group.ids[0]),
          params = gaugeValues();
        const report = M.testFiber(w, model, s.pair || null, params);
        s.test = { report, model };
        update();
        if (k === 'mount') {
          const stop = value('fiberStop');
          if (
            changed('弛豫并装夹分子', (v) => {
              M.mount(v, model, s.pair || null, params);
              scheduleStop(v, stop);
            })
          ) {
            (
              document.querySelector('#ws-detail [data-x="fiberLive"]') || el('fiberLive')
            )?.scrollIntoView({ block: 'start', inline: 'nearest' });
            play();
          }
        } else el('fiberReport').scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    }

    function sync(w, out, group) {
      if (pg() !== page || !box.isConnected) return;
      latest = { w, out, group };
      if (
        processing &&
        (processing.state !== w ||
          processing.frame !== w.frame ||
          processing.group !== group?.ids.join())
      )
        processing = null;
      try {
        if (s.key === 'isotope') isotope.sync(latest);
        if (s.key === 'electron') renderOrbitals(latest);
        if (s.key === 'reaction') renderReaction(latest);
        if (s.key === 'material') renderMaterial(latest);
        if (s.key === 'fiber') renderFiber(latest);
      } catch (err) {
        el('error').textContent = err.message;
        el('error').hidden = false;
      }
    }
    function update() {
      const w = now(),
        out = D.inspectChem(w);
      sync(w, out, L.focus(L.analyze(w, out), pg().selected));
      redraw();
    }
    function section(k) {
      s.key = k;
      page.structureTab = k;
      if (!box.isConnected) return;
      setup();
      box.parentElement.scrollTop = 0;
      update();
      persist();
    }
    tabs.onclick = (e) => {
      const tab = e.target.closest('[data-section]');
      if (tab) section(tab.dataset.section);
    };
    function save(sample, modes, fit, revealed) {
      const pressure = value('outside'),
        Tgas = value('T');
      page.materialStudy = G.record(sample, modes, fit, revealed, Tgas, pressure);
      persist();
      update();
    }
    function fitModel() {
      if (processing) {
        processing = null;
        update();
        return;
      }
      pause();
      const w = now(),
        id = latest.group.ids[0];
      const model = M.calculate(w, id),
        sample = L.specimen(w, id);
      const measured = T.parseCSV(s.measurements, model.formula);
      const task = T.fitTask(model, measured);
      const item = (processing = {
        state: w,
        group: latest.group.ids.join(),
        frame: w.frame,
        note: '计算其他物质的振动谱…',
      });
      save(sample, model, null, false);
      const tick = () => {
        if (!box.isConnected || pg() !== page || item !== processing || w !== now()) return;
        try {
          let step;
          const t = performance.now();
          do {
            step = task.next();
          } while (!step.done && performance.now() - t < 16);
          if (step.done) {
            processing = null;
            s.measurements = T.toCSV(step.value.measured);
            el('measured').value = s.measurements;
            save(sample, model, step.value, false);
            flash('已冻结跨物质预测 · 可揭示参考值或启动双缸');
          } else {
            item.note = step.value.omit
              ? '复验模型 · 再去掉 ' + L.sub(step.value.omit)
              : '计算 ' + L.sub(step.value.formula) + ' · ' + step.value.step + '/180 步';
            renderMaterial(latest);
            requestAnimationFrame(tick);
          }
        } catch (err) {
          processing = null;
          displayError(err);
          update();
        }
      };
      requestAnimationFrame(tick);
    }
    const formRules = () =>
      Object.fromEntries(Object.keys(Q.reactionFields).map((k) => [k, value(k)]));
    surface.oninput = (e) => {
      const v = e.target,
        key = v.dataset.num;
      if (v === el('measured')) {
        s.measurements = v.value;
        processing = null;
        update();
        return;
      }
      if (v === el('iso')) {
        s.fraction = v.valueAsNumber;
        update();
      }
      if (key && Object.hasOwn(s.inputs, key) && v.validity.valid && v.value !== '') {
        s.inputs[key] = v.valueAsNumber;
        if (s.key === 'fiber') update();
        if ((key === 'T' || key === 'outside') && latest.result) {
          const study = page.materialStudy;
          page.materialStudy = G.record(
            study.sample,
            latest.result.modes,
            latest.result.fit,
            study.revealed,
            s.inputs.T,
            s.inputs.outside,
          );
          update();
        }
      }
    };
    surface.onchange = (e) => {
      if (s.key === 'isotope') isotope.remember(e.target);
      if (s.key === 'isotope' && ['twinMetric', 'twinChoice'].includes(e.target.dataset.x))
        isotope.refreshDevice();
      if (e.target === el('orbital')) {
        s.level = e.target.value;
        s.difference = false;
        s.overlay = true;
        update();
      }
      if (e.target === el('curve')) {
        s.curve = e.target.value;
        update();
      }
      if (e.target === el('mode')) s.mode = Number(e.target.value);
      if (e.target === el('ends')) {
        s.pair = e.target.value;
        update();
      }
      if (e.target.dataset.num) persist();
    };
    surface.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      const k = b.dataset.run,
        r = latest.result;
      el('error').hidden = true;
      try {
        if (k === 'lr-density') {
          s.difference = !(s.overlay && s.difference);
          s.overlay = true;
          update();
          return;
        }
        if (realtime?.click(k)) return;
        if (k === 'openTransfer') {
          Object.assign(s.isotopeDraft, {
            transferEntry: true,
            calibrationEntry: true,
            fitSource: 'transfer',
            txSpin: '0',
          });
          section('isotope');
          return;
        }
        if (s.key === 'isotope') {
          isotope.click(k);
          return;
        }
        if (s.key === 'fiber') {
          fiberClick(k);
          return;
        }
        if (k === 'overlay') {
          s.overlay = !s.overlay;
          update();
        }
        if (k === 'electroExport')
          download('world-lab.valence.json', {
            frame: now().frame,
            method: 'orthogonal-sp',
            level: s.level,
            system: latest.orbitals,
          });
        if (k === 'enable' || k === 'disable') {
          pause();
          const settings = k === 'enable' ? formRules() : null;
          changed(settings ? '开启或修改多体规则' : '恢复优先保留已占用键', (w) => {
            Q.react(w, settings);
            D.metric(w, 'reaction', settings ? '启用连续配位竞争' : '恢复原成键规则', null, {
              settings,
            });
          });
        }
        if (k === 'impact' || k === 'slower') {
          const pauseField = box.querySelector('[data-stop]');
          if (!pauseField.validity.valid) throw Error('检查顶部的新页暂停步数');
          const at = pauseField.value === '' ? 280 : pauseField.valueAsNumber;
          const speed = k === 'slower' ? 0.065 : value('speed'),
            offset = value('offset');
          const w = L.scene('exchange', at, { speed, offset, reaction: formRules() });
          api.begin('exchange', at, {
            w,
            custom: true,
            name: 'N 入射 ' + speed + ' Å/fs，偏移 ' + offset + ' Å',
          });
        }
        if (k === 'exportReaction') {
          pause();
          const frames = Array.from(api.tape().history(now().frame), (w) =>
            Q.reactionPoint(w, D.inspectChem(w)),
          );
          download('world-lab.exchange.json', { version: 'world-lab/exchange-1', frames });
        }
        if (k === 'analyze') {
          processing = null;
          pause();
          const w = now(),
            id = latest.group.ids[0];
          s.mode = 0;
          save(L.specimen(w, id), M.calculate(w, id), null, false);
        }
        if (k === 'fit') fitModel();
        if (k === 'show')
          save(page.materialStudy.sample, r.modes, r.fit, !page.materialStudy.revealed);
        if (k === 'export') {
          const pairedTrace = G.pairedTrace(api.tape(), pg().selected);
          download('world-lab.spectrum.json', { ...r, pairedTrace });
        }
        if (k === 'excite') {
          const amount = value('pulse');
          pause();
          if (changed('注入振动能量', (w) => M.excite(w, r.modes, s.mode, amount))) play();
        }
        if (k === 'pair' || k === 'single' || k === 'guarded') {
          pause();
          const args = Object.fromEntries(Object.keys(G.defaults).map((n) => [n, value(n)])),
            stop = value('stop');
          let ids;
          if (
            changed('分子频谱驱动气缸', (w) => {
              ids = G.install(w, r.modes, args, k === 'single' ? null : r.fit, k === 'guarded');
              scheduleStop(w, stop);
            })
          ) {
            api.focusCylinders(ids.map((o) => o.cell));
            const panel =
              box.parentElement?.querySelector('[data-x="device"]') ||
              document.querySelector('#ws-detail [data-x="device"]');
            panel?.scrollIntoView({ block: 'start', inline: 'nearest' });
            play();
          }
        }
      } catch (err) {
        processing = null;
        displayError(err);
      }
    };
    setup();
    return { sync, section };
  }
  return { mount };
}
