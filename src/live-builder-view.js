'use strict';
// One instance per workbench. Nothing is committed until the user creates
// pages, and a rejected draft never replaces the page currently open.
function createLiveBuilder({ host, safe, icon, downloadable, context, publish, resume }) {
  const B = LiveBuilder,
    Q = LiveQuestions,
    N = LiveNotebook,
    D = LiveDynamics;
  const storeKey = 'world-lab.setups.1';
  const el = document.createElement('dialog');
  el.id = 'ws-builder';
  el.setAttribute('aria-labelledby', 'wb-title');
  el.innerHTML = `
 <div class="wb-frame">
  <div class="wb-head">
   <span class="wb-icon">${icon('stack')}</span>
   <div><h2 id="wb-title">搭建实验</h2><span>在副本中试算，创建后可继续编辑</span></div>
   <div class="wb-space"></div>
   <button type="button" id="wb-jump" class="wb-link">看试算 ↓</button>
   <button type="button" id="wb-library" aria-expanded="false">我的预设</button>
   <button type="button" id="wb-close" aria-label="关闭搭建器" title="返回当前实验">×</button>
  </div>
  <section class="wb-shelf" hidden>
   <select id="wb-saved" aria-label="选择已保存的预设"></select>
   <button id="wb-load">载入</button><button id="wb-del">移除</button><button hidden id="wb-undo">撤销移除</button>
   <div class="wb-space"></div>
   <input type="file" id="wb-file" accept=".json,application/json" hidden>
   <button id="wb-in">导入预设</button><button id="wb-out">导出当前预设</button>
  </section>
  <div class="wb-body">
   <div class="wb-form">
    <div class="wb-question">
     <label for="wb-prompt" class="wb-label">你想验证什么？</label>
     <div class="wb-prompt-box">
      <textarea id="wb-prompt" rows="2" maxlength="400" placeholder="例如，月球上从 2 米高处落下的小球，怎样才能反弹到 0.8 米？"></textarea>
      <button id="wb-generate" class="wb-accent">生成方案</button>
     </div>
     <div class="wb-examples">${Q.examples.map(([label], i) => `<button data-example="${i}">${label}</button>`).join('')}</div>
     <div id="wb-mapping" role="status"></div>
    </div>
    <div class="wb-block">
     <div class="wb-row"><label for="wb-kit" class="wb-label">实验装置</label><div class="wb-space"></div><button id="wb-capture" class="wb-link">取本页初态</button><button id="wb-reset" class="wb-link">恢复初值</button></div>
     <select id="wb-kit">${Object.entries(B.kinds)
       .map(([value, k]) => `<option value="${value}">${safe(k.title)}</option>`)
       .join('')}</select>
     <div id="wb-objects" aria-label="装置清单"></div>
     <div id="wb-primary" class="wb-fields"></div>
     <details id="wb-additions">
      <summary>添加器材与边界 <span id="wb-extra-count"></span></summary>
      <div class="wb-row"><select id="wb-kind" aria-label="追加器材"></select><button id="wb-add">＋ 放入</button></div>
      <div id="wb-parts"></div>
     </details>
    </div>
    <section class="wb-block">
     <div class="wb-row"><strong class="wb-label">环境条件</strong><button class="wb-link" id="wb-inherit">读取当前页环境</button></div>
     <div id="wb-stations"></div>
     <div id="wb-env" class="wb-fields"></div>
     <details id="wb-more"><summary>更多环境参数</summary><div class="wb-fields" id="wb-advanced"></div></details>
    </section>
    <div class="wb-block">
     <div class="wb-row"><strong class="wb-label">运行设置</strong><span id="wb-time"></span></div>
     <div id="wb-clock" class="wb-fields wb-three"></div>
     <label class="wb-f"><span>方案名称</span><input id="wb-name" maxlength="28" aria-label="方案名称"></label>
    </div>
   </div>
   <div class="wb-results">
    <div class="wb-row wb-view-tools">
     <span class="wb-label">三维试算</span><span id="wb-clock-label"></span>
     <div class="wb-space"></div>
     <button id="wb-rewind" class="wb-link" hidden>回到初态</button>
     <button id="wb-fit" class="wb-link">重新取景</button>
     <button id="wb-preview" class="wb-secondary">试跑一次</button>
    </div>
    <div class="wb-stage">
     <canvas id="wb-canvas" tabindex="0" aria-label="三维装置预览，可拖动旋转和滚轮缩放"></canvas>
     <span id="wb-empty">从左边添加器材，或创建空白实验页</span>
     <div id="wb-progress" hidden><div></div></div>
    </div>
    <div class="wb-tip" id="wb-tip"></div>
    <div id="wb-study">
     <div class="wb-row wb-modes"><strong class="wb-label">条件试验</strong>
      <div class="wb-segment"><button data-method="compare">单变量对照</button><button data-method="target">按目标优化</button></div>
     </div>
     <div class="wb-row" id="wb-objective" hidden>
       <label for="wb-purpose">优化目标</label>
       <select id="wb-purpose"><option value="target">接近指定值</option><option value="max">尽量大</option><option value="min">尽量小</option></select>
     </div>
     <div id="wb-options" class="wb-fields wb-three"></div>
     <div class="wb-row wb-task"><span id="wb-bound"></span><button id="wb-test" class="wb-secondary"></button></div>
    </div>
    <div id="wb-readings" hidden></div>
   </div>
  </div>
  <div class="wb-bottom">
   <button id="wb-save">保存预设</button>
   <span id="wb-status" role="status" aria-live="polite"></span>
   <div class="wb-actions">
    <button id="wb-both" hidden>建 A / B 两页</button>
    <button id="wb-create">建页暂停</button>
    <button id="wb-run" class="wb-accent">新建并运行</button>
   </div>
  </div>
 </div>`;
  host.append(el);
  const $ = (id) => el.querySelector('#wb-' + id),
    all = (s) => [...el.querySelectorAll(s)];
  const number = (x) => (Number.isFinite(x) ? String(+x.toPrecision(6)) : '未测得');
  const nameOf = (f, v) => (f.options ? f.options[v] : number(v) + (f.unit ? ' ' + f.unit : ''));
  const option = (value, label) => `<option value="${safe(String(value))}">${safe(label)}</option>`;
  const set = (id, v) => {
    $(id).textContent = v;
  };
  const message = (v = '', isError = false) => {
    set('status', v);
    $('status').classList.toggle('wb-alert', isError);
  };
  let draft = B.initial(),
    shelf = [],
    removed,
    badStore = false;
  let current = null,
    job = null,
    version = 0,
    computation = null,
    active = false,
    returnState = null,
    askPending = false,
    queued = false;
  let lastMapping = null,
    viewError = '';
  const quiet = () => {};
  const viewport = createSpaceCanvas($('canvas'), {
    camera: quiet,
    select: quiet,
    motion: quiet,
    freeCamera: quiet,
    pairWith: () => false,
    cursor: quiet,
    multi: quiet,
    drop: quiet,
  });
  const settings = {
    tool: 'orbit',
    grid: true,
    labels: true,
    trails: true,
    forces: true,
    cursor: null,
    playing: false,
  };
  function paint(tape = current) {
    if (!el.open || !tape) return;
    const w = tape.now,
      k = B.kinds[draft.kit];
    settings.level = tape.page.level;
    viewport.draw(tape, null, w.bodies[0]?.id || 0, settings);
    set('clock-label', w.frame + ' 步 · ' + number(w.frame * k.dt) + ' ' + k.unit);
    $('empty').hidden = !!w.bodies.length;
  }
  new ResizeObserver(() => paint()).observe($('canvas'));
  const readStore = () => {
    try {
      const data = JSON.parse(localStorage.getItem(storeKey) || '[]');
      if (!Array.isArray(data) || data.length > 40) throw Error();
      shelf = data.map(B.validate);
      badStore = false;
    } catch {
      badStore = true;
    }
  };
  function writeStore(next) {
    if (badStore) return message('无法读取已有预设，已保护原数据，请改用导出。', true);
    if (next.length > 40) return message('已保存 40 份，请先导出或移除一份。', true);
    try {
      localStorage.setItem(storeKey, JSON.stringify(next));
    } catch {
      return message('本机保存失败，可在「我的预设」导出 JSON。', true);
    }
    shelf = next;
    library();
    return true;
  }
  function library() {
    set('library', '我的预设' + (shelf.length ? ' · ' + shelf.length : ''));
    $('saved').innerHTML = shelf.length
      ? shelf.map((p, i) => option(i, i + 1 + ' · ' + p.name)).join('')
      : option('', '暂无保存的预设');
    for (const id of ['load', 'del', 'saved']) $(id).disabled = !shelf.length;
    $('undo').hidden = !removed;
  }
  function toggleLibrary(show) {
    el.querySelector('.wb-shelf').hidden = !show;
    $('library').setAttribute('aria-expanded', String(show));
  }
  function field(key, f, value, part = '') {
    const id = part === '' ? 'wb-v-' + key : 'wb-part-' + part + '-' + key;
    const attr = `id="${id}" data-bkey="${key}" data-index="${part}" aria-label="${safe(f.name)}"`;
    const control = f.options
      ? `<select ${attr}>${Object.entries(f.options)
          .map(
            ([v, n]) =>
              `<option value="${safe(v)}"${value === v ? ' selected' : ''}>${safe(n)}</option>`,
          )
          .join('')}</select>`
      : `<input ${attr} type="number" min="${f.min}" max="${f.max}" step="${f.step}" value="${Number.isFinite(value) ? value : ''}" inputmode="decimal">`;
    return `<label class="wb-f" for="${id}"><span>${safe(f.name)} <small>${safe(f.unit)}</small></span>${control}</label>`;
  }
  function fields(id, keys, schema) {
    $(id).innerHTML = keys.map((key) => field(key, schema[key], draft.values[key])).join('');
    $(id).hidden = !keys.length;
  }
  function parts(index) {
    const open = all('#wb-parts details[open]').map((v) => Number(v.dataset.row));
    $('parts').innerHTML = draft.parts
      .map((o, i) => {
        const schema = B.partSchema(draft, o.kind);
        return `<details data-row="${i}"${index === i || open.includes(i) ? ' open' : ''}><summary>${D.labels[o.kind]}　${i + 1}</summary>
        <div class="wb-fields wb-three">${Object.entries(schema)
          .map(([id, f]) => field(id, f, o.values[id], i))
          .join('')}</div>
        <div class="wb-row"><button data-copy="${i}">复制器材</button><button data-remove="${i}">移除器材</button></div></details>`;
      })
      .join('');
    set('extra-count', draft.parts.length ? '· ' + draft.parts.length : '');
  }
  function stationState() {
    const environments = B.environments(draft);
    for (const b of all('[data-station]'))
      b.setAttribute(
        'aria-pressed',
        String(
          Object.entries(environments[b.dataset.station][1]).every(
            ([k, v]) => v === draft.values[k],
          ),
        ),
      );
    const cycle = el.querySelector('#wb-v-cycle');
    if (cycle) cycle.disabled = draft.values.wave === 'constant';
  }
  function study() {
    const m = B.selected(draft),
      k = B.kinds[draft.kit];
    $('study').hidden = !m;
    if (!m) {
      $('options').replaceChildren();
      return;
    }
    if (!B.axes(draft).includes(draft.axis)) draft = B.choice(draft, draft.metric);
    const f = k.schema[draft.axis],
      comp = draft.mode === 'compare';
    $('objective').hidden = comp;
    $('purpose').value = comp ? 'target' : draft.mode;
    for (const b of all('[data-method]'))
      b.setAttribute('aria-pressed', String((comp ? 'compare' : 'target') === b.dataset.method));
    const select = (key, name, list) =>
      `<label class="wb-f"><span>${name}</span><select id="wb-${key}" aria-label="${name}">${list}</select></label>`;
    $('options').innerHTML =
      select(
        'metric',
        '观测量',
        Object.entries(k.read)
          .map(([id, item]) => option(id, item.name))
          .join(''),
      ) +
      select(
        'axis',
        '改变条件',
        B.axes(draft)
          .map((id) => option(id, k.schema[id].name))
          .join(''),
      ) +
      `<label class="wb-f"><span>${comp ? 'B 组值' : '目标值'} <small>${safe(comp ? f.unit : m.unit)}</small></span><input type="number" step="any" id="wb-goal" aria-label="${comp ? 'B 组值' : '目标值'}" value="${(comp ? draft.other : draft.goal) ?? ''}"></label>`;
    $('metric').value = draft.metric;
    $('axis').value = draft.axis;
    $('goal').closest('label').hidden = !comp && draft.mode !== 'target';
    $('options').classList.toggle('wb-three', !$('goal').closest('label').hidden);
    set('test', comp ? '试算 A / B' : '搜索参数');
    updateBound();
  }
  function updateBound() {
    if (!B.selected(draft)) return;
    const f = B.kinds[draft.kit].schema[draft.axis];
    const input = nameOf(f, draft.values[draft.axis]);
    if (draft.mode !== 'compare') {
      const [lo, hi] = B.span(draft);
      set('bound', '当前 ' + input + '，搜索 ' + number(lo) + ' – ' + number(hi) + ' ' + f.unit);
    } else set('bound', 'A 组 ' + input + '，其他初始条件相同');
  }
  function editor() {
    const k = B.kinds[draft.kit],
      env = Object.keys(k.env);
    $('kit').value = draft.kit;
    $('name').value = draft.name;
    fields('primary', Object.keys(k.fields), k.schema);
    fields('clock', ['steps', 'rate', 'pause'], k.schema);
    const shown = k.macro ? 3 : k.env.wave ? 5 : 4;
    const order = k.env.wave
      ? ['ex', 'ey', 'ez', 'wave', 'cycle']
      : k.macro || k.env.drag
        ? env
        : [
            'electric',
            'cooling',
            'strength',
            'cross',
            ...env.filter((x) => !['electric', 'cooling', 'strength', 'cross'].includes(x)),
          ];
    fields('env', order.slice(0, shown), k.schema);
    fields('advanced', order.slice(shown), k.schema);
    $('more').hidden = order.length <= shown;
    $('kind').innerHTML = B.allowed(draft)
      .map((id) => option(id, D.labels[id]))
      .join('');
    $('kind').value = draft.kit === 'blank' ? 'ball' : draft.kit === 'micro' ? 'p' : 'plane';
    $('stations').innerHTML = Object.entries(B.environments(draft))
      .map(([id, [label]]) => `<button data-station="${id}">${label}</button>`)
      .join('');
    $('additions').open = !!draft.parts.length || ['blank', 'micro'].includes(draft.kit);
    set(
      'tip',
      draft.source
        ? '已取本页第 0 步的器材和连接。可更换环境、追加器材，建页后能移动所有对象。'
        : k.note,
    );
    stationState();
    parts();
    study();
  }
  function mapping(data) {
    lastMapping = data;
    askPending = !!(data && (!data.plan || data.review));
    const out = $('mapping');
    out.replaceChildren();
    if (!data) return;
    if (data.plan) {
      const info = data.matches
        .map(
          ({ label, value, unit, id }) =>
            label +
            ' ' +
            (B.kinds[data.plan.kit].schema[id].options?.[value] || value) +
            (unit ? ' ' + unit : ''),
        )
        .join(' · ');
      const div = document.createElement('div');
      div.textContent =
        '识别为「' +
        B.kinds[data.plan.kit].title +
        '」' +
        (info ? ' · ' + info : '') +
        '。其余参数采用预设值。';
      out.append(div);
    }
    for (const note of data.notes) {
      const row = document.createElement('div');
      row.className = 'wb-alert';
      row.textContent = note;
      out.append(row);
    }
    if (askPending) {
      const keep = document.createElement('button');
      keep.textContent = data.plan ? '核对后使用已识别条件' : '保留当前方案';
      keep.onclick = () => {
        mapping(null);
        message('可继续修改条件');
        ready();
      };
      out.append(keep);
    }
    if (data.alternatives.length) {
      const other = document.createElement('div');
      other.textContent = '也可以手动切换到 ';
      for (const id of data.alternatives) {
        const b = document.createElement('button');
        b.textContent = B.kinds[id].title;
        b.onclick = () => load(B.initial(id));
        other.append(b);
      }
      out.append(other);
    }
  }
  function ready() {
    const bad = !!viewError || askPending || queued,
      busy = !!job;
    for (const id of ['run', 'create', 'test', 'preview', 'out', 'save', 'both'])
      $(id).disabled = bad || busy;
    $('run').disabled ||= !current?.now.bodies.length;
    $('preview').disabled ||= !current?.now.bodies.length;
    $('both').hidden = !computation?.next;
    set('run', computation?.next ? '运行 A 组' : '新建并运行');
    set('create', computation?.next ? '仅建 A 组' : '建页暂停');
    if (job) $(job.button).disabled = false;
    if ($('goal') && !Number.isFinite($('goal').valueAsNumber)) $('test').disabled = true;
  }
  function stop(notice = false) {
    version++;
    if (job) {
      cancelAnimationFrame(job.frame);
      set(job.button, job.label);
      job = null;
      $('progress').hidden = true;
      if (notice) message('已停止试算，初始条件未改动');
    }
    ready();
  }
  function clearResult() {
    computation = null;
    $('rewind').hidden = true;
    $('readings').hidden = true;
    $('readings').replaceChildren();
  }
  function initialise(fit) {
    queued = false;
    viewError = '';
    try {
      const p = B.build(draft);
      current = new N.Tape(p);
      const items = B.inventory(current.now);
      $('objects').innerHTML = items.length
        ? items.map(({ title, count }) => `<span>${safe(title)} <b>× ${count}</b></span>`).join('')
        : '尚未放入对象';
      if ($('study').hidden === !!B.selected(draft)) study();
      if (fit) viewport.setCamera(B.frame(p));
      paint();
      const k = B.kinds[draft.kit];
      set(
        'time',
        '每步 ' + k.dt + ' ' + k.unit + ' · 共 ' + number(k.dt * draft.values.steps) + ' ' + k.unit,
      );
      if (askPending) message('请先核对问题中未采用的条件', true);
      else {
        if (draft.values.air === 0 && ['windX', 'windY', 'windZ'].some((x) => draft.values[x]))
          message('空气密度为零，风速不会产生阻力', true);
        else message('试算不改动当前页');
      }
    } catch (err) {
      viewError = err.message;
      current = null;
      $('canvas').hidden = true;
      $('empty').hidden = false;
      set('objects', '待校正条件');
      set('clock-label', '');
      message(err.message, true);
    }
    $('canvas').hidden = !!viewError;
    set('empty', viewError || '添加器材，或创建空白页后拖放');
    if (!viewError) paint();
    ready();
  }
  let timer;
  function invalidate(fit = false, fast = false) {
    if (job) stop();
    clearResult();
    clearTimeout(timer);
    queued = true;
    ready();
    if (fast) initialise(fit);
    else timer = setTimeout(() => initialise(fit), 100);
  }
  function load(plan, data = null) {
    B.build(plan);
    stop();
    mapping(data);
    draft = structuredClone(plan);
    if (!data) $('prompt').value = '';
    editor();
    invalidate(true, true);
    el.querySelector('.wb-body').scrollTop = 0;
    el.querySelector('.wb-form').scrollTop = 0;
    el.querySelector('.wb-results').scrollTop = 0;
  }
  function generate(text) {
    try {
      const result = Q.parse(text);
      if (result.plan) load(result.plan, result);
      else {
        stop();
        clearResult();
        mapping(result);
        message('未替换原方案', true);
        ready();
      }
    } catch (err) {
      mapping({ plan: null, notes: [err.message], alternatives: [] });
      message('请修改问题或选择装置', true);
      ready();
    }
  }

  function plot(a, b) {
    const values = [...a.samples, ...(b?.samples || [])].filter(Number.isFinite);
    if (!values.length) return '';
    const lo = Math.min(...values),
      hi = Math.max(...values),
      span = hi - lo;
    const y = (v) => (span ? 86 - (76 * (v - lo)) / span : 48);
    const x = (i) => 10 + (496 * i) / Math.max(a.steps, 1);
    const line = (row, color, dash) => {
      let path = '',
        live = false;
      for (const [i, v] of row.samples.entries()) {
        if (v === null) {
          live = false;
          continue;
        }
        path += (live ? 'L' : 'M') + x(i).toFixed(2) + ' ' + y(v).toFixed(2);
        live = true;
      }
      return `<path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-dasharray="${dash}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`;
    };
    return `<div class="wb-caption"><span>${safe(a.trace[0])} · ${safe(a.trace[1])}</span><span>${number(lo)} – ${number(hi)}</span></div>
   <svg class="wb-plot" role="img" aria-label="${safe(a.trace[0])}随时间变化" viewBox="0 0 516 96" preserveAspectRatio="none">
   <path d="M10 10H506M10 48H506M10 86H506" stroke="#344c5e" stroke-dasharray="3 4" fill="none"/>
   ${line(a, '#73ead0', 'none')}${b ? line(b, '#f5c075', '6 4') : ''}</svg>
   <div class="wb-caption"><span>0</span><span>${number(a.dt * a.steps)} ${B.kinds[draft.kit].unit}</span></div>`;
  }
  function result(data) {
    computation = data;
    const a = data.base,
      b = data.alternative,
      m = B.selected(draft),
      f = B.kinds[draft.kit].schema[draft.axis],
      out = $('readings');
    out.hidden = false;
    if (!m) {
      out.innerHTML = `<b>试跑完成 · ${a.steps} 步</b><div>${
        a.events.length
          ? a.events
              .slice(-3)
              .map((e) => safe(e.text))
              .join(' · ')
          : '本次没有触发事件'
      }</div>`;
    } else {
      const row = (r, title) =>
        `<div class="wb-read"><span>${title} <small>${safe(f.name)} ${nameOf(f, r.axisValue)}</small></span><b>${number(r.value)}${r.value === null ? '' : ' ' + safe(r.unit)}</b></div>${r.reason ? `<div class="wb-alert">${safe(r.reason)}</div>` : ''}`;
      let verdict = '';
      if (data.mode === 'target') {
        const count = data.rows.filter((r) => Number.isFinite(r.value)).length;
        verdict = `<p>共试算 ${data.rows.length} 组，${count} 组有读数。${!count ? '请调整时间或搜索的条件。' : !b ? '已试条件中，原值最接近目标。' : '目标 ' + number(draft.goal) + ' ' + a.unit + '，最小绝对差 ' + number(Math.abs(b.value - draft.goal)) + ' ' + a.unit + '。'}</p>`;
      } else if (data.mode === 'max' || data.mode === 'min') {
        const count = data.rows.filter((r) => Number.isFinite(r.value)).length;
        verdict =
          '<p>共试算 ' +
          data.rows.length +
          ' 组，' +
          count +
          ' 组有读数。' +
          (!count
            ? '当前时间内没有可比结果。'
            : '其中' +
              (b ? ' B 组' : '原条件') +
              '的读数' +
              (data.mode === 'max' ? '最大' : '最小') +
              '。') +
          '</p>';
      } else if (b && a.value !== null && b.value !== null) {
        verdict = `<p>B − A　${number(b.value - a.value)} ${safe(a.unit)}　·　仅改${safe(f.name)}</p>`;
      }
      out.innerHTML = `<div class="wb-row"><b>${safe(m.name)}</b><button id="wb-evidence" class="wb-link">导出试算</button></div>
       ${row(a, b ? 'A' : '当前')}${b ? row(b, 'B') : ''}${verdict}
       ${plot(a, b)}${b ? '<button id="wb-take" class="wb-secondary">采用 B 组参数</button>' : ''}`;
      $('evidence').onclick = () =>
        downloadable('world-lab.trial.json', {
          format: 'world-lab/setup-trial-1',
          plan: draft,
          ...data,
        });
      if (b)
        $('take').onclick = () => {
          const next = structuredClone(data.next);
          next.other = draft.values[draft.axis];
          load(next);
          message('已采用 B 组条件，可继续编辑或新建实验页');
        };
    }
    $('rewind').hidden = current?.now?.frame === 0;
    if (matchMedia('(max-width: 830px)').matches)
      $('readings').scrollIntoView({ block: 'nearest' });
    else {
      const pane = el.querySelector('.wb-results');
      pane.scrollTop = pane.scrollHeight - pane.clientHeight;
    }
    ready();
  }
  function start(button) {
    if (job) {
      if (job.button === 'preview') {
        if (job.paused) {
          job.paused = false;
          job.last = performance.now();
          set('preview', '暂停试跑');
          job.frame = requestAnimationFrame(job.advance);
        } else {
          cancelAnimationFrame(job.frame);
          job.paused = true;
          set('preview', '继续试跑');
          message('试跑已暂停，修改参数将重置试算');
        }
        return;
      }
      stop(true);
      return;
    }
    if (queued || viewError || askPending) return;
    try {
      const plan = structuredClone(draft);
      const isTest = button === 'test';
      const work = isTest
        ? B.explore(plan)
        : B.trial(plan, (t) => {
            current = t;
          });
      clearResult();
      const id = ++version;
      job = { button, label: $(button).textContent, frame: 0, last: performance.now(), elapsed: 0 };
      set(button, isTest ? '停止试算' : '暂停试跑');
      $('progress').hidden = false;
      $('progress').firstElementChild.style.width = '0';
      if (!isTest) {
        current = new N.Tape(B.build(plan));
        paint();
        $('rewind').hidden = false;
        if (matchMedia('(max-width:830px)').matches)
          el.querySelector('.wb-view-tools').scrollIntoView({ block: 'start' });
      }
      ready();
      const advance = () => {
        if (version !== id || !el.open) return;
        try {
          let step,
            begin = performance.now();
          if (isTest) {
            do {
              step = work.next();
            } while (!step.done && performance.now() - begin < 12);
          } else {
            job.elapsed += Math.min(100, begin - job.last) * 0.02 * Number(plan.values.rate);
            job.last = begin;
            while (job.elapsed >= 1 && performance.now() - begin < 14) {
              step = work.next();
              job.elapsed--;
              if (step.done) break;
            }
            if (!step) {
              job.frame = requestAnimationFrame(advance);
              return;
            }
          }
          if (!isTest) paint();
          if (step.done) {
            stop();
            result(isTest ? step.value : { base: step.value });
            message(isTest ? '已用模拟器独立试算，初始条件未改动' : '试算完成，建页从初态开始');
            return;
          }
          const { frame, total, attempt, value } = step.value;
          $('progress').firstElementChild.style.width = (frame / total) * 100 + '%';
          message(
            (isTest
              ? '第 ' +
                attempt +
                ' 组 · ' +
                nameOf(B.kinds[plan.kit].schema[plan.axis], value) +
                ' · '
              : '试跑 · ') +
              frame +
              ' / ' +
              total +
              ' 步',
          );
          job.frame = requestAnimationFrame(advance);
        } catch (e) {
          stop();
          message(e.message, true);
        }
      };
      job.advance = advance;
      job.frame = requestAnimationFrame(advance);
    } catch (e) {
      stop();
      message(e.message, true);
    }
  }
  function publishPlan(mode) {
    if (job || queued || viewError || askPending) return;
    try {
      const pair = mode === 'both';
      const pages = pair ? [B.build(draft), B.build(computation.next)] : [B.build(draft)];
      if (pair) {
        const f = B.kinds[draft.kit].schema[draft.axis];
        for (const [i, p] of pages.entries()) {
          const value = nameOf(f, p.setup.values[draft.axis]);
          p.name = (i ? 'B' : 'A') + ' · ' + p.name.slice(0, 15) + ' ' + value;
          p.edits[0].action += ' · ' + f.name + ' ' + value;
        }
        pages[1].compareName = pages[0].name;
      }
      publish(pages, mode === 'run');
      returnState = null;
      el.close();
    } catch (e) {
      message(e.message, true);
    }
  }
  function changedField(input) {
    const { bkey: key, index } = input.dataset;
    if (!key) return;
    const value = input.tagName === 'SELECT' ? input.value : input.valueAsNumber;
    const values = index === '' ? draft.values : draft.parts[Number(index)].values;
    values[key] = value;
    if (lastMapping && !askPending) mapping(null);
    if (index === '' && key === 'wave') study();
    stationState();
    updateBound();
    invalidate(!['rate', 'pause'].includes(key));
  }
  el.addEventListener('input', (e) => {
    const t = e.target;
    if (t.dataset.bkey && t.tagName === 'INPUT') changedField(t);
    if (t === $('name')) {
      draft.name = t.value;
      invalidate();
    }
    if (t === $('goal')) {
      draft[draft.mode === 'compare' ? 'other' : 'goal'] = t.valueAsNumber;
      invalidate();
    }
  });
  el.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.bkey && t.tagName === 'SELECT') changedField(t);
    if (t === $('purpose')) {
      draft.mode = t.value;
      study();
      invalidate();
    }
    if (t === $('metric')) {
      draft = B.choice(draft, t.value);
      study();
      invalidate();
    }
    if (t === $('axis')) {
      draft.axis = t.value;
      const f = B.kinds[draft.kit].schema[t.value],
        v = draft.values[t.value],
        m = B.selected(draft);
      draft.other =
        m.axis === t.value && m.other !== v
          ? m.other
          : Math.min(f.max, v + Math.max(5 * f.step, Math.abs(v) * 0.25));
      if (draft.other === v) draft.other = Math.max(f.min, v - 5 * f.step);
      draft.other = +draft.other.toPrecision(8);
      study();
      invalidate();
    }
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    try {
      if (d.example != null) {
        $('prompt').value = Q.examples[d.example][1];
        generate($('prompt').value);
      }
      if (d.station) {
        Object.assign(draft.values, B.environments(draft)[d.station][1]);
        if (draft.axis === 'cycle' && draft.values.wave === 'constant')
          draft = B.choice(draft, draft.metric);
        editor();
        invalidate();
      }
      if (d.method) {
        draft.mode = d.method;
        study();
        invalidate();
      }
      if (d.remove != null) {
        draft.parts.splice(+d.remove, 1);
        parts();
        invalidate(true);
      }
      if (d.copy != null) {
        if (draft.parts.length >= 24) throw Error('最多追加 24 件器材');
        const o = structuredClone(draft.parts[+d.copy]);
        o.values.x += 1;
        draft.parts.push(o);
        parts(draft.parts.length - 1);
        invalidate(true);
      }
    } catch (e) {
      message(e.message, true);
    }
  });
  $('kit').onchange = () => load(B.initial($('kit').value));
  $('capture').onclick = () => {
    try {
      load(B.capture(context().page));
      message('已复制第 0 步的初态，未带入后续轨迹');
    } catch (e) {
      message(e.message, true);
    }
  };
  $('reset').onclick = () => load(B.initial(draft.kit));
  $('add').onclick = () => {
    if (draft.parts.length >= 24) return message('最多追加 24 件器材', true);
    const kind = $('kind').value,
      part = B.part(draft, kind);
    const count = draft.parts.filter((p) => p.kind === kind).length;
    if (kind === 'plane')
      part.values.z = draft.kit === 'drop' || draft.kit === 'launch' ? -1 - count : count;
    else if (kind === 'meter') {
      const subject = current?.now.bodies.find(D.meter.eligible);
      if (!subject) return message('请先放入被测运动体或气室', true);
      part.values.subject = subject.id;
      part.values.x = 1.5;
      if (subject.k === 'cell') part.values.channel = 'pressure';
    } else if (current?.now.bodies.length) {
      const side = draft.parts.length % 2 ? 1 : -1;
      part.values.x = side * (1 + Math.floor(draft.parts.length / 2)) * 0.9;
    }
    draft.parts.push(part);
    parts(draft.parts.length - 1);
    invalidate(true);
    $('parts').lastElementChild?.scrollIntoView({ block: 'nearest' });
  };
  $('generate').onclick = () => generate($('prompt').value);
  $('prompt').oninput = () => {
    stop();
    clearResult();
    if ($('prompt').value.trim()) {
      mapping({
        plan: null,
        notes: ['点击「生成方案」后再试跑，或保留下面的现有条件。'],
        alternatives: [],
      });
      message('问题已修改');
    } else {
      mapping(null);
      message('可手动选择装置和环境');
    }
    ready();
  };
  $('prompt').onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      generate($('prompt').value);
    }
  };
  $('inherit').onclick = () => {
    const { world: w } = context(),
      k = B.kinds[draft.kit];
    const src = k.macro ? w.macro : k.env.wave ? null : { ...w.rules, ...w.chem?.settings };
    const p = structuredClone(draft);
    if (k.env.wave && w.chem?.drive) {
      const d = w.chem.drive;
      Object.assign(p.values, {
        ex: d.field[0],
        ey: d.field[1],
        ez: d.field[2],
        wave: d.wave?.kind || 'constant',
        cycle: (d.wave?.ticks || 120) / 10,
      });
    } else if (src) {
      for (const key of Object.keys(k.env))
        if (Object.hasOwn(src, key))
          p.values[key] = key === 'exchange' ? (src.exchange ? 'allow' : 'block') : src[key];
    } else return message('当前页没有对应尺度的环境，请选择另一预设', true);
    try {
      load(p);
      message('已读取当前页环境，其余条件沿用草稿');
    } catch (err) {
      message(err.message, true);
    }
  };
  $('library').onclick = () => toggleLibrary(el.querySelector('.wb-shelf').hidden);
  $('save').onclick = () => {
    try {
      B.build(draft);
      const value = structuredClone(draft);
      if (writeStore([value, ...shelf])) {
        toggleLibrary(true);
        message('已另存「' + value.name + '」，旧预设保留');
      }
    } catch (e) {
      message(e.message, true);
    }
  };
  $('load').onclick = () => {
    try {
      load(shelf[Number($('saved').value)]);
      message('已载入预设');
    } catch (e) {
      message(e.message, true);
    }
  };
  $('del').onclick = () => {
    const i = Number($('saved').value),
      last = shelf[i];
    if (!last) return;
    if (writeStore(shelf.filter((_, j) => j !== i))) {
      removed = { i, last };
      library();
      message('已移除「' + last.name + '」');
    }
  };
  $('undo').onclick = () => {
    if (!removed) return;
    const back = shelf.slice();
    back.splice(removed.i, 0, removed.last);
    if (writeStore(back)) {
      removed = null;
      library();
      message('已恢复预设');
    }
  };
  $('out').onclick = () => {
    try {
      B.build(draft);
      downloadable('world-lab.setup.json', draft);
      message('预设已交给浏览器下载');
    } catch (e) {
      message(e.message, true);
    }
  };
  $('in').onclick = () => $('file').click();
  $('file').onchange = async () => {
    const file = $('file').files[0];
    $('file').value = '';
    if (!file) return;
    try {
      if (file.size > 128 * 1024) throw Error('条件预设不能超过 128 KB');
      const packet = JSON.parse(await file.text());
      if (!el.open) return;
      B.build(packet);
      load(packet);
      message('已载入文件，可编辑后另存');
    } catch (err) {
      message(
        '导入失败，原草稿未改动。' +
          (err instanceof SyntaxError ? '请选择 JSON 预设' : err.message),
        true,
      );
    }
  };
  $('preview').onclick = () => start('preview');
  $('rewind').onclick = () => {
    stop();
    invalidate(false, true);
  };
  $('test').onclick = () => start('test');
  $('fit').onclick = () => {
    if (current) {
      viewport.setCamera(B.frame(current.page));
      paint();
    }
  };
  for (const id of ['run', 'create', 'both']) $(id).onclick = () => publishPlan(id);
  $('close').onclick = () => el.close();
  const scrolling = el.querySelector('.wb-body');
  const inResults = () =>
    scrolling.scrollTop >=
    Math.min(
      scrolling.scrollHeight - scrolling.clientHeight - 16,
      el.querySelector('.wb-form').offsetHeight - 40,
    );
  scrolling.addEventListener('scroll', () => set('jump', inResults() ? '改条件 ↑' : '看试算 ↓'), {
    passive: true,
  });
  $('jump').onclick = () => {
    if (inResults()) scrolling.scrollTop = 0;
    else el.querySelector('.wb-results').scrollIntoView({ block: 'start' });
  };
  el.onclose = () => {
    stop();
    clearTimeout(timer);
    queued = false;
    viewport.finishInput();
    active = false;
    if (returnState) resume(returnState);
    returnState = null;
  };
  function open(state, entry) {
    if (el.open) return;
    returnState = state;
    readStore();
    library();
    toggleLibrary(false);
    active = true;
    el.showModal();
    const source = context().setup;
    try {
      if (entry === 'moon') {
        $('prompt').value = Q.examples[0][1];
        generate($('prompt').value);
      } else if (entry && Object.hasOwn(B.kinds, entry)) load(B.initial(entry));
      else if (source) load(source);
      else load(draft, lastMapping);
    } catch {
      load(B.initial());
      message('预设无法恢复，已打开默认条件', true);
    }
    if (badStore) message('已有预设无法读取，已保护原数据。可使用导入和导出。', true);
    if (!matchMedia('(max-width: 760px)').matches) $('prompt').focus({ preventScroll: true });
    else $('close').focus({ preventScroll: true });
  }
  return {
    open,
    active: () => active,
    close: () => {
      if (active) el.close();
    },
  };
}
