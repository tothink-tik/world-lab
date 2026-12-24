'use strict';
function createProfileView({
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
  panel,
}) {
  const R = LiveProfiles,
    B = LiveDynamics.macro.body;
  let storage;
  try {
    storage = localStorage;
  } catch {}
  const store = R.library(storage);
  let removed = null;
  const nums = ['rho', 'cd', 'rest', 'mu'];
  const titles = { rho: '密度 · kg/m³', cd: '阻力系数 C', rest: '恢复系数 e', mu: '摩擦系数 μ' };
  const key = (k) => 'profile-' + k;
  const err = (message) => {
    text('msg', message);
    el('msg').classList.add('bad');
  };
  function mount() {
    const a = cur(),
      body = B.body(a),
      r = record();
    const model = r?.def?.kind === 'table' && r.fit;
    const choices = R.fields(a);
    let evidence;
    const info = a.profile
      ? R.describe(a)
      : '尚未应用材料。下方是当前数值，应用后运动体按密度计算质量。';
    const query = model ? (r.query?.x ?? r.hold[0]) : 0;
    const selected = here();
    const list = () =>
      select(
        'library',
        '选择已存材料',
        [['', '当前对象'], ...store.all().map((p, i) => [i, p.name])],
        '',
      );
    el('sheet').innerHTML = `
      <div class="le-grid"><div>
        <div class="le-box">
        <div class="le-head"><strong>材料库</strong><small data-ek="count"></small></div>
        <div data-ek="list"></div>
        <div class="le-tools">${button('saveMat', '保存为材料', 'soft')}${button('readMat', '导入')}${button('writeMat', '导出')}${button('removeMat', '移除', 'danger')}${button('restoreMat', '恢复移除')}</div>
        <input data-ek="fileMat" hidden type="file" accept=".json,application/json">
        <p>${safe(info)}</p>
        </div>
        <div class="le-box">
        <label>材料名称<input data-ek="profile-name" maxlength="36" placeholder="给材料命名"></label>
        <label>来源与条件<input data-ek="profile-source" maxlength="180"></label>
        <div class="le-two">${nums
          .filter((k) => choices.includes(k))
          .map((k) =>
            box(
              key(k),
              titles[k],
              0,
              'min="' +
                (k === 'rho' ? '0.000000001' : '0') +
                '" max="' +
                { rho: 1e9, rest: 1, mu: a.k === 'plane' ? 1 : 2, cd: 5 }[k] +
                '" aria-label="材料' +
                R.names[k] +
                '"',
            ),
          )
          .join('')}</div>
        <div class="le-coord" data-ek="mass"></div>
        <p role="status" data-ek="msg"></p>
        <div class="le-tools">${button('applyMat', '应用到' + label(a), 'main')}${selected.length > 1 ? button('multiMat', '应用到选中 ' + selected.length + ' 件', 'soft') : ''}</div>
        <small>${body ? '质量 = 密度 × 体积。阻力还取决于形状和空气。' : '表面使用恢复与摩擦两个系数，无质量和空气阻力。'} 本机材料可跨页复用。应用会保存一份独立副本。</small>
        </div>
      </div><div>
      <div class="le-box">
        <div class="le-head"><strong>由观测推测性质</strong>${button('study', 'AI 学习 ↗', 'soft')}</div>
        ${
          model
            ? `<p>${safe(r.def.title)} · ${safe(r.def.y)}（${safe(r.def.unitY)}），可用区间 ${fmt(r.fit.span[0])} ～ ${fmt(r.fit.span[1])} ${safe(r.def.unitX)}。</p>
          <div class="le-two"><label>写入性质${select(
            'map',
            '写入性质',
            choices.map((k) => [k, R.names[k]]),
            choices.find((k) => r.def.y.includes(R.names[k])) || choices[0],
          )}</label>
          ${box('at', safe(r.def.x + ' · ' + r.def.unitX), query, 'aria-label="材料模型输入"')}</div>
          ${button('predictMat', '推测并填入草稿', 'soft')}`
            : '<p>在「AI 学习」中选自定义性质，用自己的数据训练。密度可用 g/cm³ 或 kg/m³，其余性质用 1 或 %。</p>'
        }
        <div data-ek="proof" hidden><p data-ek="scores"></p><p data-ek="reference"></p>
        <div class="le-two">${box('again', '变更模型输入', 0, 'aria-label="重算材料条件"')}${button('refitMat', '按新条件重算')}</div>
        <small>保留原始训练与对照数据。手动改写拟合值会解除该字段与模型的关联。</small></div>
      </div>
      <p>表面配对会进一步限制反弹和摩擦。可到受力明细核查双方实际采用的值。</p>
      </div></div>`;
    const msg = (v) => {
      el('msg').classList.remove('bad');
      text('msg', v);
    };
    const guards = (id, fn) =>
      use(id, () => {
        try {
          fn();
        } catch (e) {
          err(e.message);
          flash(e.message);
        }
      });
    const proof = (q) => {
      evidence = q?.evidence;
      el('proof').hidden = !q;
      if (!q) return;
      const { x, at, unitX, y, unitY, key: k, source } = evidence;
      el('again').value = at;
      const stats = (metric, title) =>
        metric
          ? title +
            ' ' +
            metric.n +
            ' 点 MAE ' +
            fmt(metric.mae) +
            ' ' +
            R.units[k] +
            (metric.atQuery
              ? '，此处观测 ' +
                fmt(metric.atQuery.value) +
                '，预测减观测 ' +
                fmt(metric.atQuery.error)
              : '')
          : title + '暂无数据';
      text(
        'scores',
        x +
          ' = ' +
          fmt(at) +
          ' ' +
          unitX +
          ' → ' +
          y +
          '（' +
          unitY +
          '）换算为' +
          R.names[k] +
          ' ' +
          fmt(q.value) +
          ' ' +
          R.units[k] +
          '。' +
          stats(q.hold, '留出') +
          '。',
      );
      text(
        'reference',
        stats(q.reference, '额外对照') +
          '。来源为' +
          source +
          (q.reference ? '，对照来自' + evidence.referenceSource : '') +
          '。数据真实性待核实。',
      );
    };
    const preview = () => {
      if (body) {
        const rho = el(key('rho')).valueAsNumber,
          v = B.volume(cur());
        text(
          'mass',
          '体积 ' +
            fmt(v) +
            ' m³ · 预计质量 ' +
            (Number.isFinite(rho) ? fmt(rho * v) + ' kg' : '—'),
        );
      } else text('mass', '仅应用表面参数');
    };
    const fill = (p) => {
      el(key('name')).value = p.name;
      el(key('source')).value = p.source;
      const base = R.extract(cur());
      for (const k of choices) el(key(k)).value = p[k] ?? base[k];
      proof(p.learn && choices.includes(p.learn.key) ? R.review(p.learn) : null);
      msg(p.rho === undefined && body ? '此材料来自表面，密度与阻力沿用当前物体数值。' : '');
      preview();
    };
    const draft = () =>
      R.restore({
        version: R.version,
        name: el(key('name')).value.trim(),
        source: el(key('source')).value.trim(),
        ...Object.fromEntries(choices.map((k) => [k, read(key(k))])),
        ...(evidence ? { learn: evidence } : {}),
      });
    const saveState = (saved) =>
      saved ? '已保存在本机，可从其他页面选用。' : '仅本次会话有效，请导出材料 JSON。';
    const renderList = (i = '') => {
      const data = store.all();
      text('count', data.length + ' / 48');
      el('list').innerHTML = list();
      el('library').value = String(i);
      el('removeMat').disabled = i === '';
      el('restoreMat').hidden = !removed;
      el('library').onchange = () => {
        const v = el('library').value;
        el('removeMat').disabled = v === '';
        if (v === '') actual();
        else fill(data[Number(v)]);
      };
    };
    const actual = () => {
      if (a.profile && !R.override(a).length) fill(a.profile);
      else fill(R.extract(cur()));
    };
    renderList();
    actual();
    for (const k of choices)
      el(key(k)).oninput = () => {
        if (evidence?.key === k) {
          proof(null);
          msg('已改为手动值，保留原材料与学习档案。');
        } else msg('');
        preview();
      };
    guards('saveMat', () => {
      const p = draft(),
        saved = store.save(p);
      renderList(0);
      msg(saveState(saved));
      flash(p.name + ' · ' + saveState(saved));
    });
    const commit = (ids) => {
      const p = draft();
      ids.forEach((id) => R.evaluate(LiveDynamics.byId(now(), id), p));
      if (apply('应用材料 · ' + p.name, (w) => R.apply(w, ids, p)))
        flash(p.name + ' 已应用到 ' + ids.length + ' 件对象');
    };
    guards('applyMat', () => commit([a.id]));
    guards('multiMat', () => commit(selected));
    guards('removeMat', () => {
      const i = el('library').value;
      if (i === '') return;
      removed = store.all()[+i];
      const saved = store.remove(removed.name);
      renderList();
      msg(saved ? '已从库移除，场景中的副本仍可用。' : '本次会话中已移除，存储不可用。');
    });
    guards('restoreMat', () => {
      if (!removed) return;
      const saved = store.save(removed);
      fill(removed);
      removed = null;
      renderList(0);
      msg(saveState(saved));
    });
    guards('writeMat', () => output('world-lab.material.json', draft(), 'application/json'));
    use('readMat', () => el('fileMat').click());
    el('fileMat').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      e.target.value = '';
      try {
        if (f.size > 65536) throw Error('材料文件过大');
        const p = R.restore(JSON.parse(await f.text()));
        if (!e.target.isConnected) return;
        const saved = store.save(p);
        renderList(0);
        fill(p);
        msg('导入成功。' + saveState(saved));
      } catch (error) {
        if (e.target.isConnected) err(error.message);
      }
    };
    const putPrediction = (q) => {
      if (evidence && evidence.key !== q.evidence.key)
        throw Error('每种材料保留一个拟合字段。请先手动修改原拟合值或选择另一种材料');
      const k = q.evidence.key;
      if (a.k === 'plane' && k === 'mu' && q.value > 1) throw Error('绝对平面的摩擦系数不能大于 1');
      el(key(k)).value = q.value;
      proof(q);
      preview();
      msg('已填入' + R.names[k] + '，确认后应用到对象。');
    };
    guards('predictMat', () => putPrediction(R.learn(r, el('map').value, read('at'))));
    guards('refitMat', () => putPrediction(R.review({ ...evidence, at: read('again') })));
    use('study', () => panel('discovery'));
    return clock;
  }
  return { mount };
}
