'use strict';
function createModelPanel({
  find,
  options,
  safe,
  now,
  page,
  current,
  register,
  saveModel,
  bindProbe,
}) {
  const M = LiveModels;
  const pane = find('models'),
    mode = find('mode'),
    choice = find('case'),
    rows = find('params'),
    out = find('answer');
  let initial = '',
    result = null,
    last = null;
  const field = (name, title, unit, lo, hi, value, choices) => {
    const attrs = `aria-label="${safe(title)}" data-labkey="${safe(name)}"`;
    return `<label class="wc-pair"><span>${safe(title)} <small>${safe(unit)}</small></span>${
      choices
        ? `<select ${attrs}>${options(
            choices.map((t) => [t, t]),
            value,
          )}</select>`
        : `<input type="number" ${attrs} step="any" min="${lo}" max="${hi}" value="${value}" title="${lo} ~ ${hi}">`
    }</label>`;
  };
  const probe = () => LiveControls.resolve(now(), current())?.host;
  const linked = () => mode.value === 'scene' && choice.value === 'probe';
  const manual = () => mode.value === 'manual';
  function resetFields() {
    const c = M.cases.find((b) => b.id === choice.value);
    rows.innerHTML = '';
    find('drive').hidden = probe()?.k !== 'probe' || (!manual() && !linked());
    find('unbind').hidden = !probe()?.meter;
    find('bind').hidden = !manual();
    find('gain').parentElement.hidden = !manual();
    if (!c) {
      compute();
      return;
    }
    const q = c.control;
    find('gain-name').textContent = q.values ? '命中后移动几个温度点' : '每次命中增量 ' + q.unit;
    find('gain').value = q.values ? 1 : q.step;
    rows.innerHTML = manual()
      ? field('x', q.name, q.unit, q.min, q.max, q.initial, q.values) +
        (M.extras[c.id] || [])
          .map(([name, title, unit, x, lo, hi]) => field(name, title, unit, lo, hi, x))
          .join('')
      : '';
    compute();
  }
  function compute() {
    const w = now(),
      key = current(),
      id = choice.value;
    result = null;
    const scope = linked()
      ? '探针进入次数按你设定的增量换算。'
      : manual()
        ? id.startsWith('A')
          ? '按温度点留出氢气样本，结果只适用于这组数据。'
          : M.extras[id]
            ? '需要独立填写反应条件，未从三维物体推断反应物。'
            : '独立案例自带初始条件，输入与当前页面分开。'
        : '使用场景读数或选中粒子的参考属性，缺少条件时暂停计算。';
    if (find('origin').textContent !== scope) find('origin').textContent = scope;
    try {
      const { x, ...args } = Object.fromEntries(
        Array.from(rows.querySelectorAll('[data-labkey]')).map((el) => [
          el.dataset.labkey,
          el.value,
        ]),
      );
      const r = manual() ? M.manual(id, x, args) : linked() ? M.probe(w, key) : M.scene(w, key, id);
      const line = (a, b) =>
        `<div class="wc-eq-row"><span>${safe(a)}</span><b>${safe(String(b))}</b></div>`;
      const format = (n) => (n === 0 ? '0' : String(Number(n.toPrecision(8))));
      if (!Number.isFinite(r.value)) throw Error('数据不足，无法计算');
      result = { ...r, atFrame: w.frame, scene: page().name };
      out.innerHTML =
        `<h4>${safe(r.metric)}　${safe(format(r.value))} ${safe(r.unit)}</h4>
        <code>${safe(r.formula)}</code>` +
        (manual()
          ? line('来源', '独立输入 · ' + id)
          : line('当前帧', String(r.frame) + ' · ' + (key || '本页'))) +
        r.observations
          .map(([name, value, unit]) => line(String(name), value + ' ' + (unit || '')))
          .join('') +
        (r.ref != null ? line(r.refLabel || '参考值', format(r.ref) + ' ' + r.unit) : '') +
        (r.percent != null ? line('相对差', format(r.percent) + ' %') : '') +
        `<p>${safe(r.why || '')}</p>`;
    } catch (e) {
      out.textContent = e.message;
    }
    find('record-model').disabled = !result || page().frame < page().end;
    find('save-model').disabled = !result;
  }
  function update(force = false) {
    if (!pane.open) return;
    const w = now(),
      key = current(),
      kind = LiveControls.resolve(w, key)?.k;
    const signature = manual() ? 'manual' : 'scene-' + kind + '-' + (probe()?.meter?.id || '');
    if (manual()) {
      find('drive').hidden = kind !== 'probe';
      find('unbind').hidden = !probe()?.meter;
    }
    if (last !== page() || initial !== signature || force) {
      initial = signature;
      last = page();
      const map = new Map(M.cases.map((c) => [c.id, c.title]));
      const ids = manual() ? Array.from(map.keys()) : M.eligible(w, key);
      if (!manual() && kind === 'probe' && probe()?.meter) {
        ids.unshift('probe');
        map.set('probe', '已关联 ' + probe().meter.id);
      }
      const selected = ids.includes(choice.value) && manual() ? choice.value : ids[0];
      choice.innerHTML = options(
        ids.map((id) => [id, id + ' · ' + map.get(id)]),
        selected,
      );
      resetFields();
    } else if (!manual()) compute();
  }
  find('bind').onclick = () => {
    try {
      compute();
      if (!result) return;
      const data = M.binding(
        probe(),
        result.id,
        result.input,
        result.params,
        find('gain').valueAsNumber,
      );
      bindProbe(probe().id, data);
      mode.value = 'scene';
      update(true);
    } catch (e) {
      out.textContent = e.message;
    }
  };
  find('unbind').onclick = () => {
    if (probe()?.k === 'probe') {
      bindProbe(probe().id, null);
      update(true);
    }
  };
  mode.onchange = () => update(true);
  choice.onchange = resetFields;
  rows.oninput = compute;
  pane.ontoggle = () => update();
  find('record-model').onclick = () => {
    compute();
    if (result) register(result);
  };
  find('save-model').onclick = () => {
    compute();
    if (result) saveModel(result);
  };
  return { update };
}
