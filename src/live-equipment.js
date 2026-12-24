'use strict';
const LiveEquipment = (() => {
  const P = WorldPhysics,
    D = LiveDynamics,
    B = D.macro.body,
    A = D.pneumatics;
  const num = (name, label, value, min, max) =>
    `<label>${label}<input type="number" step="any" name="${name}" min="${min}" max="${max}" value="${value}" required></label>`;
  const names = {
    area: '面积 cm²',
    base: '余隙容积 L',
    stroke: '行程上限 m',
    arm: '初距 m',
    outside: '外压 kPa',
    damping: '阻尼 N·s/m',
    gamma: '绝热指数',
  };
  const select = (name, label, items, first) =>
    `<label>${label}<select name="${name}">${Object.entries(items)
      .map(
        ([k, v]) => `<option value="${k}" ${String(first) === k ? 'selected' : ''}>${v}</option>`,
      )
      .join('')}</select></label>`;
  const menu = (list) => Object.fromEntries(list.map((o) => [o.id, B.name(o)]));
  const motor = (s) =>
    num('speed', '转速 rad/s', s.speed, -1000, 1000) +
    num('limit', '限矩 N·m', s.limit, 0, 1e5) +
    num('damping', '阻尼 N·m·s', s.damping, 0, 1e4);
  const values = (form, keys) =>
    Object.fromEntries(keys.map((k) => [k, form.elements[k].valueAsNumber]));
  const buttons = (label) =>
    `<div class="wm-files"><button type="submit">${label}</button><button type="button" name="disconnect">拆除</button></div>`;
  const part = (title, content, id) =>
    `<div class="ws-block we-editor" id="we-${id}"><h3>${title}</h3>${content}</div>`;
  function links(w, selected) {
    const list = w.bodies.filter(B.rigid),
      cells = w.bodies.filter((o) => o.k === 'cell');
    const active = w.hinges?.find((s) => s.b === selected?.id || s.a === selected?.id);
    const a = active?.a || list.find((o) => o === selected)?.id || list[0]?.id;
    const b = active?.b || list.find((o) => o !== selected && o.id !== a)?.id;
    const attached = A.link(w, selected?.id);
    const c = attached?.cell || (selected?.k === 'cell' ? selected.id : cells[0]?.id);
    const load = attached?.load || (B.body(selected) ? selected.id : undefined);
    const hinges = part(
      '转轴与电机',
      list.length < 2
        ? '<p>放入两个方块或圆柱轮，可以连接成转轴。也可直接放入「四轮车」。</p>'
        : `<form id="we-joint">
        ${select('base', '基座 A', menu(list), a) + select('rotor', '转子 B', menu(list), b)}
        ${select('axis', '转轴方向', { keep: '保留 / 默认 B 局部 Y', i: 'B 局部 X', j: 'B 局部 Y', n: 'B 局部 Z', x: '世界 X', y: '世界 Y', z: '世界 Z' })}
        <label class="ws-check"><input type="checkbox" name="pivot">自定锚点（世界坐标 m）</label>
        <div class="wm-knobs" data-pivot hidden>${['x', 'y', 'z'].map((k) => num(k, k.toUpperCase(), 0, -1e9, 1e9)).join('')}</div>
        <div class="wm-knobs">${motor(active || { speed: 0, limit: 0, damping: 0 })}</div>
        <p>新轴经过 B 的质心。限矩为 0 时自由转动，有限矩且目标转速为 0 时制动。B 相对 A 按右手定则转动。</p>
        ${buttons('连接转轴')}
        <div class="we-list">${(w.hinges || []).map((s) => `<button type="button" data-a="${s.a}" data-b="${s.b}">${s.a} → ${s.b}　${s.limit ? s.speed + ' rad/s' : '自由轴'}</button>`).join('')}</div>
      </form>`,
      'hinge',
    );
    const air = part(
      '气缸与负载',
      !cells.length || !w.bodies.some(B.body)
        ? '<p>添加一个活塞气室和一个宏观运动体。气缸沿气室局部 X 轴推动负载。</p>'
        : `<form id="we-pump">
        ${select('cell', '气室', Object.fromEntries(cells.map((o) => [o.id, '气室 ' + o.id])), c)}
        ${select('load', '负载', menu(w.bodies.filter(B.body)), load)}
        ${select('mode', '热过程', { isothermal: '等温 · 恒温热浴', adiabatic: '绝热 · 干气体' })}
        <div class="wm-knobs we-pump">${Object.entries(A.bounds)
          .map(([k, [min, max]]) => num(k, names[k], A.defaults[k], min, max))
          .join('')}${num('x', '初始位移 m', 0, 0, 5)}</div>
        <p>连接时将负载质心放到气室局部 +X 导轨。修改装置从新位置重新累计做功。振动气样由分子频率自动计算绝热指数。普通气室可在控制面板选 H₂ 来源。</p>
        ${buttons('连接气缸')}
      </form>`,
      'piston',
    );
    return selected?.k === 'cell' || attached ? air + hinges : hinges + air;
  }
  function bind({ now, changed }) {
    const joint = document.getElementById('we-joint'),
      pump = document.getElementById('we-pump');
    if (joint) {
      const e = joint.elements;
      const ids = () => [+e.base.value, +e.rotor.value];
      function fill() {
        const [a, b] = ids(),
          w = now(),
          r = B.hinges(w).find((p) => B.between(p.s, a, b));
        const s = r?.s || { speed: 0, limit: 0, damping: 0 };
        for (const k of ['speed', 'limit', 'damping']) e[k].value = s[k];
        const pt = r ? B.jointRead(r).pivot : D.byId(w, b);
        for (const k of ['x', 'y', 'z']) e[k].value = +pt[k].toPrecision(8);
        e.pivot.checked = false;
        e.pivot.onchange();
        e.axis.value = 'keep';
        e.disconnect.disabled = !r;
        joint.querySelector('[type=submit]').textContent = r ? '更新转轴' : '连接转轴';
      }
      e.pivot.onchange = () => (joint.querySelector('[data-pivot]').hidden = !e.pivot.checked);
      e.base.onchange = e.rotor.onchange = fill;
      for (const btn of joint.querySelectorAll('[data-a]'))
        btn.onclick = () => {
          e.base.value = btn.dataset.a;
          e.rotor.value = btn.dataset.b;
          fill();
        };
      e.disconnect.onclick = () => changed('拆除转轴', (w) => B.connect(w, ...ids(), null));
      joint.onsubmit = (event) => {
        event.preventDefault();
        const [a, b] = ids(),
          opts = values(joint, ['speed', 'limit', 'damping']);
        if (e.pivot.checked) opts.pivot = values(joint, ['x', 'y', 'z']);
        const basis = P.basis(D.byId(now(), b));
        if (e.axis.value !== 'keep')
          opts.axis = { x: B.axes[0], y: B.axes[1], z: B.axes[2], ...basis }[e.axis.value];
        changed('设置转轴 ' + a + ' → ' + b, (w) => B.connect(w, a, b, opts));
      };
      fill();
    }
    if (pump) {
      const e = pump.elements;
      const fill = () => {
        const p = A.link(now(), +e.cell.value);
        if (p) e.load.value = p.load;
        for (const k of [...Object.keys(A.bounds), 'mode', 'x'])
          e[k].value = p?.[k] ?? A.defaults[k] ?? 0;
        e.gamma.disabled = !!D.byId(now(), +e.cell.value)?.spectralGas;
        e.disconnect.disabled = !p;
        pump.querySelector('[type=submit]').textContent = p ? '重设气缸' : '连接气缸';
      };
      e.cell.onchange = fill;
      e.disconnect.onclick = () =>
        changed('拆除活塞连接', (w) => A.connect(w, +e.cell.value, null));
      pump.onsubmit = (event) => {
        event.preventDefault();
        const options = { ...values(pump, [...Object.keys(A.bounds), 'x']), mode: e.mode.value };
        changed('安装气缸与负载', (w) => A.connect(w, +e.cell.value, +e.load.value, options));
      };
      fill();
    }
  }
  return { links, bind, motor, values };
})();
