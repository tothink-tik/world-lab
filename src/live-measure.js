'use strict';
// A read-only view of committed simulation history. Never advance the experiment
// or use the preview trajectory to fill missing readings.
const LiveMeasure = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const R = node ? require('./live-rebound.js') : LiveRebound;
  const N = node ? require('./live-notebook.js') : LiveNotebook;
  const C = node ? require('./live-controls.js') : LiveControls;
  const P = node ? require('./physics.js') : WorldPhysics;
  const vec = (v) => [v?.x, v?.y, v?.z];
  const triplet = (name, unit) =>
    ['x', 'y', 'z'].map((k) => [name, k, unit].filter(Boolean).join('_'));
  const warned = (w) => !!(w.solverLimited || w.eventLimit);
  // CSV contains only numerical fields and internally enumerated labels.
  function csv(tape, events = false) {
    const columns = events
      ? [
          'frame',
          'seconds',
          'event',
          'object',
          'target',
          ...triplet('', 'm'),
          'speed_m_s',
          'closing_m_s',
          'direction',
          'from_gate',
          'interval_s',
          'displacement_m',
          'mean_velocity_magnitude_m_s',
          ...triplet('normal_impulse', 'N_s'),
          ...triplet('tangent_impulse', 'N_s'),
          ...triplet('ball_before', 'm_s'),
          ...triplet('target_before', 'm_s'),
          ...triplet('ball_after', 'm_s'),
          ...triplet('target_after', 'm_s'),
          'cause_seconds',
          ...triplet('contact', 'm'),
          ...triplet('omega_before', 'rad_s'),
          ...triplet('target_omega_before', 'rad_s'),
          ...triplet('omega_after', 'rad_s'),
          ...triplet('target_omega_after', 'rad_s'),
          'rotation_before_J',
          'rotation_after_J',
          'channel',
          'value',
          'threshold',
          'previous',
          'incomplete',
        ]
      : [
          'frame',
          'seconds',
          'ball',
          'mass_kg',
          ...triplet('', 'm'),
          ...triplet('velocity', 'm_s'),
          ...triplet('free_acceleration', 'm_s2'),
          ...triplet('step_acceleration', 'm_s2'),
          ...triplet('mean_normal', 'N'),
          ...triplet('mean_tangent', 'N'),
          ...triplet('spring', 'N'),
          'ball_energy_J',
          'all_springs_J',
          'system_energy_J',
          'substeps',
          ...triplet('mean_rod', 'N'),
          'rod_count',
          'max_rod_error_m',
          'incomplete',
        ];
    const rows = [columns.join(',')];
    const values = (items) => items.map((v) => (Number.isFinite(v) ? v : '')).join(',');
    for (const w of tape.history(tape.page.frame)) {
      if (!w.macro) continue;
      if (events) {
        for (const e of D.frameEvents(w)) {
          if (
            !Number.isFinite(e.seconds) ||
            !['sense', 'leave', 'cross', 'hit', 'trigger', 'meter', 'stop'].includes(e.type)
          )
            continue;
          const direction =
            e.direction === 'positive' ? 1 : e.direction === 'negative' ? -1 : undefined;
          rows.push(
            [
              w.frame,
              e.seconds,
              e.type,
              values([
                e.id,
                e.target,
                ...vec(e),
                e.speed,
                e.closing,
                direction,
                e.fromGate,
                e.interval,
                e.distance,
                e.displacementRate,
                ...vec(e.normalImpulse),
                ...vec(e.tangentImpulse),
                ...vec(e.before?.[0]),
                ...vec(e.before?.[1]),
                ...vec(e.after?.[0]),
                ...vec(e.after?.[1]),
                e.causeSeconds,
                ...vec(e.point),
                ...vec(e.spinBefore?.[0]),
                ...vec(e.spinBefore?.[1]),
                ...vec(e.spinAfter?.[0]),
                ...vec(e.spinAfter?.[1]),
                e.rotationBefore,
                e.rotationAfter,
              ]),
              Object.hasOwn(D.meter.channels, e.channel) ? e.channel : '',
              values([e.value, e.threshold, e.previous, +warned(w)]),
            ].join(','),
          );
        }
      } else {
        const sys = D.macro.coupling.totals(w);
        const rods = D.macro.structure.inspect(w);
        for (const b of w.bodies.filter(D.macro.isBody)) {
          const s = D.macro.read(w.macro, b, w),
            r = b.stepReading;
          rows.push(
            values([
              w.frame,
              w.frame * D.macro.dt,
              b.id,
              b.massKg,
              ...vec(b),
              b.vx,
              b.vy,
              b.vz,
              ...vec(s.acceleration),
              ...vec(r?.actualAcceleration),
              ...vec(r?.meanNormal),
              ...vec(r?.meanTangent),
              ...vec(s.spring),
              s.energy,
              sys.elastic,
              sys.energy,
              w.solverSteps || D.macro.substeps,
              ...vec(r?.meanRod),
              rods.rows.length,
              rods.error,
              +warned(w),
            ]),
          );
        }
      }
    }
    return rows.join('\r\n') + '\r\n';
  }
  const plot = (o) => D.macro.isBody(o) || o?.k === 'cell' || o?.k === 'meter';
  function deviceCsv(tape) {
    const rows = ['frame,seconds,device,id,target,channel,value,unit,incomplete'];
    for (const w of tape.history(tape.page.frame)) {
      const add = (kind, id, target, key, value, unit) => {
        if (Number.isFinite(value))
          rows.push(
            [w.frame, w.frame * D.macro.dt, kind, id, target, key, value, unit, +warned(w)].join(
              ',',
            ),
          );
      };
      if (w.macro && w.bodies.some(D.macro.isBody)) {
        const sys = D.macro.coupling.totals(w);
        for (const k of ['translation', 'rotation', 'elastic', 'gravitational', 'energy'])
          add('system', 0, 0, k, sys[k], 'J');
        for (const [key, unit] of Object.entries({
          center: 'm',
          velocity: 'm/s',
          momentum: 'kg·m/s',
          angular: 'kg·m²/s',
        }))
          for (const a of ['x', 'y', 'z']) add('system', 0, 0, key + '_' + a, sys[key][a], unit);
      }
      for (const m of w.bodies) {
        if (m.k === 'meter' && m.readAt === w.frame)
          add('meter', m.id, m.subject, m.channel, m.reading, D.meter.channels[m.channel][1]);
        if (m.k === 'cell') {
          const p = D.pneumatics.link(w, m.id);
          const r = p
            ? D.pneumatics.read({ s: p, c: m, b: D.byId(w, p.load) })
            : { ...D.gas(m), temperature: D.pneumatics.temperature(m), volume: m.volume };
          for (const k of D.meter.gasChannels)
            add('cell', m.id, p?.load || 0, k, r[k === 'stroke' ? 'x' : k], D.meter.channels[k][1]);
          if (p)
            for (const k of ['backWork', 'heatLoss', 'stopLoss'])
              add('cell', m.id, p.load, k, r[k], 'J');
        }
        if (D.macro.isBody(m)) {
          add(m.k, m.id, 0, 'density', m.massKg / D.macro.body.volume(m), 'kg/m³');
          for (const k of ['x', 'y', 'z']) {
            add(m.k, m.id, 0, 'w' + k, m['w' + k], 'rad/s');
            for (const key of ['meanGuide', 'meanPiston', 'meanJoint', 'meanAxleTorque'])
              add(
                m.k,
                m.id,
                0,
                key + '_' + k,
                m.stepReading?.[key]?.[k],
                key === 'meanAxleTorque' ? 'N·m' : 'N',
              );
          }
        }
      }
      for (const p of D.macro.body.hinges(w)) {
        const r = D.macro.body.jointRead(p);
        for (const [key, value, unit] of [
          ['rate', r.rate, 'rad/s'],
          ['speed', p.s.speed, 'rad/s'],
          ['limit', p.s.limit, 'N·m'],
          ['gap', r.error, 'm'],
        ])
          add('axis', p.a.id, p.b.id, key, value, unit);
      }
    }
    return '\ufeff' + rows.join('\r\n') + '\r\n';
  }
  function series(tape, id, kind, start, end) {
    const rows = [];
    const live = D.byId(tape.states[end] || tape.now, id);
    for (let n = start; n <= end; n++) {
      const w = tape.states[n];
      const b = w && D.byId(w, id);
      rows.push(
        n <= tape.page.end &&
          w &&
          plot(b) &&
          !warned(w) &&
          (b.k !== 'meter' ||
            (b.channel === live?.channel &&
              b.subject === live?.subject &&
              b.reference === live?.reference))
          ? C.measure(w, C.keyOf(b), kind)
          : null,
      );
    }
    return rows;
  }
  function draw(canvas, a, b, start, end) {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width || !height) return;
    if (canvas.width !== 2 * width || canvas.height !== 2 * height) {
      canvas.width = width * 2;
      canvas.height = height * 2;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const values = [...a, ...b].filter(Number.isFinite);
    if (!values.length) return;
    const low = Math.min(...values),
      high = Math.max(...values);
    const x = (i) => 55 + ((width - 70) * i) / Math.max(1, end - start);
    const y = (v) =>
      low === high ? height / 2 - 5 : 12 + ((height - 36) * (high - v)) / (high - low);
    ctx.font = '11px Consolas, monospace';
    ctx.fillStyle = '#93abc1';
    ctx.textAlign = 'right';
    for (const v of low === high ? [low] : [low, low + (high - low) / 2, high]) {
      ctx.fillText(String(+v.toPrecision(4)), 49, y(v) + 4, 47);
      ctx.fillRect(55, y(v), width - 70, 0.35);
    }
    ctx.fillText((end * D.macro.dt).toFixed(2) + ' s', width - 10, height - 4);
    ctx.textAlign = 'left';
    ctx.fillText((start * D.macro.dt).toFixed(2) + ' s', 54, height - 4);
    for (const [points, color] of [
      [a, '#6cf0ce'],
      [b, '#ffc477'],
    ]) {
      ctx.beginPath();
      ctx.lineWidth = 2;
      ctx.strokeStyle = color;
      ctx.setLineDash(points === a ? [] : [5, 4]);
      let pen = false;
      points.forEach((v, i) => {
        if (Number.isFinite(v)) ctx[pen ? 'lineTo' : 'moveTo'](x(i), y(v));
        pen = Number.isFinite(v);
      });
      ctx.stroke();
      if (pen) {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(x(points.length - 1), y(points.at(-1)), 3, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
  }
  function reboundChart(r, q) {
    const prior = Array.from({ length: r.last + 1 }, (_, i) => R.predict(r, i));
    const values = prior
      .flatMap((p) => [p.vz, p.base])
      .concat(
        q.rows.map((p) => p.y),
        0,
      );
    const lo = Math.min(...values),
      hi = Math.max(...values);
    const x = (i) => 9 + (272 * i) / r.last,
      y = (v) => 84 - (74 * (v - lo)) / (hi - lo || 1);
    const line = (key, color, dash) =>
      '<polyline points="' +
      prior.map((p) => x(p.frame) + ',' + y(p[key])).join(' ') +
      '" stroke="' +
      color +
      '" stroke-dasharray="' +
      dash +
      '" stroke-width="1.8" fill="none"/>';
    const marker = x(r.time / D.macro.dt);
    return (
      '<svg viewBox="0 0 290 102" role="img" aria-label="竖直速度，两条冻结预测和逐步实测的模拟仪表点">' +
      '<path d="M9 ' +
      y(0) +
      'H281M' +
      marker +
      ' 5V86" stroke="#40556d" stroke-dasharray="3 2"/>' +
      line('base', '#ffc083', '5 3') +
      line('vz', '#c8aeff', 'none') +
      q.rows
        .map(
          (p) =>
            '<circle cx="' +
            x(p.frame) +
            '" cy="' +
            y(p.y) +
            '" r="2.45" fill="#70e7cd" stroke="#173540" stroke-width=".7"/>',
        )
        .join('') +
      '<g fill="#b1c2d5" font-size="10"><text x="9" y="98">0 s</text><text x="281" y="98" text-anchor="end">' +
      +(r.last * D.macro.dt).toFixed(3) +
      ' s</text></g></svg>'
    );
  }
  function panel({
    host,
    tape,
    pages,
    selected,
    fmt,
    downloadable,
    retest,
    learn,
    hasPrediction,
    openLink,
    tune,
    adjust,
  }) {
    const w = tape.now;
    const balls = w.bodies.filter(D.macro.isBody);
    const targets = w.bodies.filter(plot),
      B = D.macro.body;
    const shaft =
      w.hinges?.find((s) => s.a === selected?.id || s.b === selected?.id) || w.hinges?.[0];
    const rotor = selected?.id === shaft?.b ? shaft?.b : shaft?.a;
    const driveAll = w.hinges?.filter((s) => s.a === rotor || s.b === rotor).length || 0;
    const cyl =
      D.pneumatics.pairs(w).find((p) => p.b === selected || p.c === selected) ||
      D.pneumatics.pairs(w)[0];
    if (!w.macro) {
      host.innerHTML =
        '<div class="ws-block"><h3>宏观测量</h3><p>放入碰撞球，或从研究工具新建「双门测速」。微观读数请在控制面板的公式与逐步核对中查看。</p></div>';
      return () => {};
    }
    const $ = (name) => host.querySelector('[data-ms="' + name + '"]');
    const change = C.variation(tape.page.macroStarter, tape.page.edits[0].state);
    const boards = w.bodies.filter((o) => o.k === 'board');
    const loads = balls.filter((o) => o.cartPart === 'load');
    const rig = loads.length === 1 && boards.length === 1 && w.rods?.length;
    const initial = tape.page.edits[0].state;
    const canStart =
      rig &&
      initial.frame === 0 &&
      D.byId(initial, boards[0].id)?.k === 'board' &&
      D.byId(initial, loads[0].id)?.cartPart === 'load';
    host.innerHTML = `<div class="wm-panel">
      ${
        tape.page.rebound
          ? `<section>
        <div class="wm-title">换高度复验 <small data-ms="reboundCount"></small></div>
        <p>球心高度 ${fmt(tape.page.rebound.sourceZ)} → ${fmt(tape.page.rebound.z)} m · 只改初始 Z</p>
        <div class="wd-pair">
          <div>
            <div data-ms="reboundPlot"></div>
        <span style="color:#ffc083">┄ 自由落体</span>　<span style="color:#c8aeff">━ 反弹</span>　<span style="color:#70e7cd">● 仪表</span>
          </div>
          <div data-ms="reboundData"></div>
        </div>
        <p data-ms="reboundNote"></p>
        <details><summary>推理依据与限制</summary>
        <p>用接触前的速度斜率估计竖直加速度。由初始间隙推算接触时刻，将接触后的速度跃升除以预计入射速率再减 1，得到组合恢复系数。两条预测在新页运行前冻结，只比较首次反弹，未读取求解器的恢复系数。</p></details>
        <button data-ms="reboundFile">导出两种预测与仪表 CSV</button>
      </section>`
          : ''
      }
      ${
        tape.page.macroStarter === 'forecast'
          ? `<section><div class="wm-title">落体预测 <small>逐步采样</small></div>
        <p data-ms="stageInfo">第 10 步暂停。只给模型此前的竖直速度，先冻结后 12 次预测，再继续演算。第 22 步再次暂停。</p>
        <button data-ms="learn">从仪表预测并继续</button>
        <p data-ms="learnNote"></p></section>`
          : ''
      }
      ${
        shaft
          ? `<section><div class="wm-title">转轴与驱动 <small>关联 ${driveAll} 根轴 · ${rotor === shaft.b ? '单轮' : '基座 ' + rotor}</small></div>
        <form data-ms="motor">
          <div class="wm-knobs">${LiveEquipment.motor(shaft)}</div>
          <div class="wm-files"><button>更新电机</button><button type="button" name="brake">制动</button><button type="button" name="free">自由滚动</button></div>
          <p>制动将目标设为 0，保留限矩。选单个车轮可单独控制。</p>
          <div data-ms="drive"></div>
        </form></section>`
          : ''
      }
      ${
        cyl
          ? `<section><div class="wm-title">气室 ${cyl.c.id} → 负载 ${cyl.b.id} <small>${cyl.s.mode === 'adiabatic' ? '绝热' : '等温'}</small></div>
        <form data-ms="air">
          <div class="wm-knobs">
            <label>气量 mmol<input required name="amount" type="number" min="1" max="40" step="any" value="${cyl.c.amount}"></label>
            <label>外压 kPa<input required name="outside" type="number" min="0" max="1000" step="any" value="${cyl.s.outside}"></label>
            <label>负载 kg<input required name="massKg" type="number" min="0.001" max="1000000" step="any" value="${cyl.b.massKg}"></label>
          </div><button>应用到当前帧</button>
        </form><div data-ms="pump"></div></section>`
          : ''
      }
      ${
        rig
          ? `<section><div class="wm-title">小车与斜坡 <small>板 ${boards[0].id} · 载荷球 ${loads[0].id}</small></div>
      <form data-ms="tune">
        <div class="wm-knobs">
          <label>坡角 Y °<input name="ry" type="number" required step="any" min="-360" max="360" value="${boards[0].ry}"></label>
          <label>载荷 kg<input name="massKg" type="number" required step="any" min="0.001" max="1000000" value="${loads[0].massKg}"></label>
          <label>X 推力 N<input name="fx" type="number" required step="any" min="-100000" max="100000" value="${loads[0].fx}"></label>
        </div>
        <div class="wm-files"><button type="submit">应用到当前帧</button>
        ${canStart ? '<button name="start" type="submit">按初态另页起跑</button>' : ''}</div>
        <p>初态调坡时小车一起转动。运行后转板，小车保持原来的位置和速度。</p>
      </form></section>`
          : ''
      }
      <section><div class="wm-title">仪器读数 <span data-ms="time"></span></div>
      <div data-ms="interaction"></div>
      <button data-ms="link" ${balls.length || cyl ? '' : 'hidden'}>编辑转轴、气缸与连接</button>
      <button data-ms="retest" ${change && !tape.page.compareName ? '' : 'hidden'}></button>
      <div data-ms="devices"></div><p data-ms="warning" hidden>约束误差或计算、记录次数超过上限，读数可能失准，曲线已断开。</p></section>
      <section ${targets.length ? '' : 'hidden'}><div class="wm-title">曲线对照 <small>最近 9 秒</small></div>
      <label>本页<select data-ms="ball"></select></label>
      <label>对照<select data-ms="compare"></select></label>
      <label>读数<select data-ms="metric"></select></label>
      <div class="wm-values"><span data-ms="a"></span><span data-ms="b"></span></div>
      <canvas data-ms="curve" aria-label="实验对照曲线"></canvas>
      <p data-ms="delta"></p><div data-ms="forces"></div>
      <p>最近 0.05 s 的接触冲量除以时长得到平均力。整步加速度按联动执行前的速度变化计算。</p></section>
      <section><div class="wm-title">导出本页 <small>至当前帧 · SI</small></div>
      <div class="wm-files"><button data-ms="raw">逐帧数据 CSV</button><button data-ms="events">事件 CSV</button><button data-ms="devicesFile">仪表与装置 CSV</button></div></section>
      </div>`;
    for (const kind of ['events', 'raw'])
      $(kind).onclick = () =>
        downloadable(
          'world-lab-' + kind + '.csv',
          csv(tape, kind === 'events'),
          'text/csv;charset=utf-8',
        );
    if ($('reboundFile'))
      $('reboundFile').onclick = () =>
        downloadable('world-lab-rebound.csv', R.csv(R.measure(tape)), 'text/csv;charset=utf-8');
    $('link').onclick = openLink;
    $('devicesFile').onclick = () =>
      downloadable('world-lab-devices.csv', deviceCsv(tape), 'text/csv;charset=utf-8');
    if (shaft) {
      const form = $('motor'),
        go = (values) => adjust('调整电机', (w) => C.tuneMotor(w, rotor, values));
      form.onsubmit = (event) => {
        event.preventDefault();
        go(LiveEquipment.values(form, ['speed', 'limit', 'damping']));
      };
      form.elements.brake.onclick = () => go({ speed: 0, limit: shaft.limit || 0.42 });
      form.elements.free.onclick = () => go({ limit: 0, damping: 0 });
    }
    if (cyl)
      $('air').onsubmit = (event) => {
        event.preventDefault();
        const { amount, outside, massKg } = LiveEquipment.values(event.currentTarget, [
          'amount',
          'outside',
          'massKg',
        ]);
        adjust('改变气量、外压与负载', (world) => {
          const s = D.pneumatics.link(world, cyl.c.id),
            c = D.byId(world, cyl.c.id);
          if (c.amount !== amount) D.pneumatics.reset(s);
          c.amount = amount;
          s.outside = outside;
          const load = D.byId(world, s.load);
          if (load.massKg !== massKg) B.apply(load, { massKg });
          if (!D.macro.valid(world)) throw Error('气缸或负载参数无效');
        });
      };
    if (rig)
      $('tune').onsubmit = (e) => {
        e.preventDefault();
        tune(
          loads[0].id,
          boards[0].id,
          Object.fromEntries(new FormData(e.currentTarget)),
          e.submitter?.name === 'start',
        );
      };
    if ($('learn'))
      $('learn').onclick = () =>
        learn(
          hasPrediction?.()
            ? null
            : tape.now.bodies.find((m) => m.k === 'meter' && m.channel === 'vz' && m.subject)?.id,
        );
    if (change) {
      $('retest').textContent = '另页复验 · ' + change.name;
      $('retest').title = '复制本页初始状态，仅改变所列变量，从零时刻运行。保留原实验。';
      $('retest').onclick = () => retest(change);
    }
    const row = (k, v) => `<div class="ws-row"><span>${k}</span><b>${v}</b></div>`;
    let other = null;
    if (targets.length) {
      const label = (b) =>
        B.body(b) ? B.name(b) + ' · ' + fmt(b.massKg, 4) + ' kg' : D.labels[b.k] + ' ' + b.id;
      for (const b of targets) $('ball').add(new Option(label(b), b.id));
      if (plot(selected)) $('ball').value = selected.id;
      const current = () => D.byId(tape.now, +$('ball').value);
      function quantities() {
        const b = current();
        $('metric').replaceChildren();
        for (const [key, [name, unit]] of Object.entries(
          C.metrics(C.resolve(tape.now, C.keyOf(b))),
        ))
          if (key !== 'count') $('metric').add(new Option(name + ' · ' + unit, key));
        $('metric').value =
          b.k === 'meter'
            ? 'reading'
            : b.k === 'cell'
              ? 'pressure'
              : balls.length > 1
                ? 'vx'
                : 'speed';
      }
      quantities();
      function comparisons() {
        other = null;
        $('compare').replaceChildren(new Option('不对照', ''));
        for (const [i, p] of pages.entries()) {
          const source = p === tape.page ? w : p.edits.at(-1).state;
          for (const b of source.bodies.filter(plot)) {
            if (B.body(b) !== B.body(current()) || (!B.body(b) && b.k !== current().k)) continue;
            if (b.k === 'meter' && b.channel !== current().channel) continue;
            if (p === tape.page && b.id === +$('ball').value) continue;
            const name = p === tape.page ? '本页' : p.name;
            $('compare').add(new Option(name + ' · ' + label(b), i + '/' + b.id));
          }
        }
      }
      comparisons();
      $('ball').onchange = () => {
        quantities();
        comparisons();
        refresh();
      };
      $('metric').onchange = () => refresh();
      $('compare').onchange = () => {
        if (!$('compare').value) other = null;
        else {
          const [i, id] = $('compare').value.split('/').map(Number);
          const page = pages[i];
          // A different page is replayed only on a private cursor, capped at its last saved frame.
          other = {
            id,
            source:
              page === tape.page
                ? tape
                : new N.Tape({ ...page, frame: Math.min(tape.now.frame, page.end) }),
          };
        }
        refresh();
      };
      const ref = pages.findLastIndex((p) => p !== tape.page && p.name === tape.page.compareName);
      if (ref >= 0) $('compare').value = ref + '/' + $('ball').value;
      else if (balls.length > 1 && B.body(current()) && !shaft) {
        const partner =
          tape.page.macroStarter === 'chain'
            ? balls.at(-1)
            : balls.find((b) => b.id !== +$('ball').value);
        $('compare').value = pages.indexOf(tape.page) + '/' + partner.id;
      }
      if ($('compare').value) $('compare').onchange();
    }
    function refresh() {
      const now = tape.now,
        end = now.frame,
        start = Math.max(0, end - 180);
      $('time').textContent = D.timeLabel(now);
      if (tape.page.rebound) {
        const r = tape.page.rebound,
          q = R.measure(tape),
          p = r.parameters;
        const error = (v) => (v == null ? '—' : fmt(v, 6) + ' m/s');
        $('reboundCount').textContent = q.rows.length + ' / ' + r.last + ' 次';
        $('reboundPlot').innerHTML = reboundChart(r, q);
        $('reboundData').innerHTML =
          row('自由落体 MAE', error(q.baseline)) +
          row('单次反弹 MAE', error(q.revised)) +
          row('估计向下加速度', fmt(p.g, 5) + ' m/s²') +
          row('估计恢复系数', fmt(p.e, 6)) +
          row('预计触地', fmt(r.time, 5) + ' s');
        $('reboundNote').textContent = q.missed
          ? '有 ' + q.missed + ' 步缺测。'
          : q.edited
            ? '实验条件已改动，结果包含干预影响。'
            : !q.complete
              ? '已冻结两种预测，等待逐步核对。'
              : q.baseline > q.revised
                ? '本次新高度下，反弹模型更接近模拟读数。'
                : '本次新高度下，加入反弹未降低误差。';
      }
      if ($('learn')) {
        const m = now.bodies.find((o) => o.k === 'meter' && o.channel === 'vz' && o.subject);
        const available = !!hasPrediction?.();
        $('stageInfo').hidden = available;
        $('learn').textContent = available ? '查看本页预测与复验' : '从仪表预测并继续';
        $('learn').disabled = !available && (!m || m.samples < 6);
        $('learnNote').textContent = m
          ? '仪表 ' +
            m.id +
            ' 已采样 ' +
            m.samples +
            ' 次。' +
            (available ? '保留首次预测。可在 AI 学习中从当前数据另做一轮。' : '')
          : '请连接一块测量 Z 速度的仪表。';
      }
      $('warning').hidden = !warned(now);
      const coupling = D.macro.coupling;
      const contacts = now.events.map(coupling.impact).filter(Boolean).slice(-3);
      const impact = contacts.at(-1);
      if (shaft) {
        const a = B.hinges(now).filter((p) => p.s.a === rotor || p.s.b === rotor);
        if (a.length) {
          const r = B.jointRead(a[0]),
            v = P.norm(B.speed(a[0].a));
          $('drive').innerHTML =
            row('基座速率', fmt(v, 4) + ' m/s') +
            row('轴 ' + r.a + ' → ' + r.b + ' 实测', fmt(r.rate, 4) + ' rad/s') +
            (a[0].b.k === 'wheel'
              ? row('轮缘相对速率', fmt(Math.abs(r.rate) * a[0].b.radius, 4) + ' m/s')
              : '') +
            row(
              '最大锚点偏差',
              fmt(Math.max(...a.map((p) => B.jointRead(p).error)) * 1000, 5) + ' mm',
            );
        }
      }
      if (cyl) {
        const p = D.pneumatics.pairs(now).find((p) => p.c.id === cyl.c.id);
        if (p) {
          const r = D.pneumatics.read(p);
          $('pump').innerHTML =
            '<p>' +
            (p.c.feed
              ? '已取样 H₂ ' + p.c.feed + ' · ' + fmt(r.total, 2) + ' mmol'
              : '等待 H₂ 进入取样区，空室内压为 0') +
            '</p>' +
            row('压强 / 温度', fmt(r.pressure, 3) + ' kPa · ' + fmt(r.temperature, 2) + ' K') +
            row('行程 / 容积', fmt(r.x, 4) + ' m · ' + fmt(r.volume, 4) + ' L') +
            row('压差推力 / 功率', fmt(r.force, 3) + ' N · ' + fmt(r.power, 3) + ' W') +
            row('气体功 / 扣背压净功', fmt(r.gasWork, 4) + ' J · ' + fmt(r.work, 4) + ' J');
        }
      }
      const summary = [];
      if (boards.length) {
        for (const { o, touching } of D.macro.structure.surfaces(now)) {
          const text =
            o.solid === 'pass'
              ? '允许穿过'
              : touching.length
                ? '接触物体 ' + touching.join('、')
                : '无接触';
          summary.push(row(D.labels[o.k] + ' ' + o.id, text));
        }
      }
      if (now.rods?.length) {
        const state = D.macro.structure.inspect(now);
        summary.push(
          row(state.rows.length + ' 根杆 · 最大偏差', fmt(state.error * 1000, 5) + ' mm'),
        );
        const check = D.macro.structure.rolling(now);
        if (check)
          summary.push(
            row('沿坡加速度 · 纯滚动理论', fmt(check.expected, 5) + ' m/s²'),
            row(
              '本帧质心实算',
              check.actual === null ? '等待完整步' : fmt(check.actual, 5) + ' m/s²',
            ),
          );
        else if (rig) summary.push('<small>当前不满足四球沿板纯滚动的核对条件。</small>');
      }
      if (impact) {
        const triple = (v) =>
          vec(v)
            .map((n) => fmt(n, 3))
            .join(', ');
        summary.push(
          row('最近物体碰撞', fmt(impact.seconds, 6) + ' s'),
          '<div class="wm-impact">碰前 → 碰后　(X, Y, Z) · m/s</div>',
          ...impact.rows.map((p) =>
            row('物体 ' + p.id, '(' + triple(p.before) + ') → (' + triple(p.after) + ')'),
          ),
          ...(!impact.supported ? [row('相互冲量大小', fmt(impact.impulse, 5) + ' N·s')] : []),
          row('双方平动动能', fmt(impact.beforeK, 5) + ' → ' + fmt(impact.afterK, 5) + ' J'),
          ...(impact.beforeR != null
            ? [row('双方转动能', fmt(impact.beforeR, 5) + ' → ' + fmt(impact.afterR, 5) + ' J')]
            : []),
          row('总动量变化大小', fmt(impact.drift, 6) + ' kg·m/s'),
        );
        if (impact.coupled && !impact.supported)
          summary.push('<small>速度变化还包含其他同时接触或连接的影响。</small>');
        if (impact.supported) summary.push('<small>固定或手持端可向外传递动量。</small>');
        if (contacts.length > 1 && balls.length > 2) {
          summary.push('<div class="wm-impact">最近接触顺序 · 物体碰后的速率</div>');
          for (const c of contacts) {
            const [a, b] = c.rows;
            summary.push(
              row(
                fmt(c.seconds, 4) + ' s　' + a.id + ' ↔ ' + b.id,
                fmt(P.norm(a.after), 3) + ' / ' + fmt(P.norm(b.after), 3) + ' m/s',
              ),
            );
          }
        }
      }
      for (const p of coupling.pairs(now)) {
        const r = coupling.read(p);
        summary.push(
          row('物体 ' + p.a.id + ' ↔ ' + p.b.id, '间距 ' + fmt(r.length, 4) + ' m'),
          row(r.load < 0 ? '推力' : '拉力', fmt(Math.abs(r.load), 4) + ' N'),
          row('弹性势能', fmt(r.potential, 5) + ' J'),
          row('阻尼耗散功率', fmt(r.dissipatedPower, 5) + ' W'),
        );
      }
      const balance = N.balance(tape);
      if (balance) {
        const { after: sys, from, sources } = balance;
        const small = (x) =>
          Math.abs(x) > 0 && Math.abs(x) < 1e-6 ? x.toExponential(2) : fmt(x, 6);
        summary.push(
          '<div class="wm-impact">系统核对 · 自第 ' + from + ' 步起</div>',
          row(
            '总质量 / 质心速率',
            fmt(sys.mass, 4) + ' kg · ' + fmt(P.norm(sys.velocity), 4) + ' m/s',
          ),
          row('平动 / 转动', fmt(sys.translation, 5) + ' / ' + fmt(sys.rotation, 5) + ' J'),
          row('机械能 / ΔE', fmt(sys.energy, 5) + ' / ' + small(balance.deltaE) + ' J'),
          row(
            '总动量 / |Δp|',
            fmt(P.norm(sys.momentum), 5) + ' / ' + small(balance.deltaP) + ' kg·m/s',
          ),
          row(
            '绕质心 |L| / |ΔL|',
            fmt(P.norm(sys.angular), 5) + ' / ' + small(balance.deltaL) + ' kg·m²/s',
          ),
          '<small>' +
            (sources.length
              ? '检查外界作用或耗散 · ' + sources.join('、')
              : '发生非弹性碰撞时，机械能可下降。') +
            '</small>',
        );
      }
      $('interaction').innerHTML = summary.length
        ? '<div class="wm-card">' + summary.join('') + '</div>'
        : '';
      const devices = now.bodies.filter((o) => o.k === 'timer' || o.k === 'probe');
      const cards =
        devices
          .map((o) => {
            const t = o.latest;
            let output = row(D.labels[o.k] + ' ' + o.id, o.hits + ' 次');
            if (t) {
              output += row(
                '物体 ' +
                  t.id +
                  (o.k === 'probe' ? ' 进入' : t.direction === 'positive' ? ' 正向' : ' 反向'),
                fmt(t.seconds, 6) + ' s · ' + fmt(t.speed, 4) + ' m/s',
              );
              const pair = t.interval
                ? t
                : o.k === 'timer' &&
                  now.events.findLast(
                    (e) =>
                      e.type === 'cross' &&
                      e.id === t.id &&
                      e.target === o.id &&
                      Number.isSafeInteger(e.fromGate) &&
                      [e.interval, e.seconds, e.distance, e.displacementRate].every(
                        Number.isFinite,
                      ),
                  );
              if (pair) {
                if (pair !== t) output += row('上次双门配对', fmt(pair.seconds, 6) + ' s');
                output +=
                  row('门 ' + pair.fromGate + ' → ' + o.id, 'Δt ' + fmt(pair.interval, 6) + ' s') +
                  row('位移大小', fmt(pair.distance, 5) + ' m') +
                  row('平均速度大小', fmt(pair.displacementRate, 5) + ' m/s');
              }
            } else if (o.k === 'probe' && o.hits)
              output += row('最近微观进入', fmt(o.lastSpeed) + ' Å/fs');
            return '<div class="wm-card">' + output + '</div>';
          })
          .join('') ||
        (summary.length || now.bodies.some((o) => o.k === 'meter')
          ? ''
          : '<p>从左侧放入光电门或探针。两道门可测同一物体两次过门的位移与时间差。</p>');
      const sensors = now.bodies
        .filter((o) => o.k === 'meter')
        .map((o) => {
          const [name, unit] = D.meter.channels[o.channel];
          return (
            '<div class="wm-card">' +
            row(
              '仪表 ' + o.id + ' · ' + name,
              o.samples && D.meter.read(now, o) != null
                ? fmt(o.reading, 5) + ' ' + unit
                : '等待有效输入',
            ) +
            (o.samples
              ? row('范围', fmt(o.low, 4) + ' ～ ' + fmt(o.high, 4)) +
                row('采样 / 越阈', o.samples + ' / ' + o.crossings)
              : '') +
            '</div>'
          );
        })
        .join('');
      if ($('devices').innerHTML !== sensors + cards) $('devices').innerHTML = sensors + cards;
      if (!targets.length) return;
      const id = +$('ball').value,
        kind = $('metric').value;
      const a = series(tape, id, kind, start, end);
      if (other && other.source !== tape)
        while (other.source.page.frame < Math.min(end, other.source.page.end))
          other.source.advance();
      const b = other ? series(other.source, other.id, kind, start, end) : [];
      $('a').textContent = '━ 本页 ' + fmt(a.at(-1), 5);
      $('b').textContent = other ? '┄ 对照 ' + fmt(b.at(-1), 5) : '';
      $('delta').textContent = !other
        ? '选其他对象或页面，按相同模拟时刻叠加。'
        : [a.at(-1), b.at(-1)].every(Number.isFinite)
          ? '本页 − 对照　' + fmt(a.at(-1) - b.at(-1), 6)
          : '当前时刻缺少可比数据，空缺处不补值。';
      draw($('curve'), a, b, start, end);
      const ball = D.byId(now, id);
      if (!B.body(ball)) {
        $('forces').textContent = '';
        return;
      }
      const s = D.macro.read(now.macro, ball, now),
        step = ball.stepReading;
      const vector = (v) =>
        v
          ? vec(v)
              .map((n) => fmt(n, 4))
              .join('　')
          : '—';
      $('forces').innerHTML =
        '<div class="wm-title">' +
        B.name(ball) +
        ' · 受力分解 <small>X　 Y　 Z</small></div>' +
        row('重力 N', vector(s.weight)) +
        row('外力 N', vector(P.V(ball.fx, ball.fy, ball.fz))) +
        (now.springs?.length ? row('弹簧 N', vector(s.spring)) : '') +
        row('风阻 N', vector(s.drag)) +
        row('平均法向力 N', vector(step?.meanNormal)) +
        row('平均切向力 N', vector(step?.meanTangent)) +
        (now.hinges?.length
          ? row('转轴 N', vector(step?.meanJoint)) + row('轴转矩 N·m', vector(step?.meanAxleTorque))
          : '') +
        (now.pistons?.length
          ? row('活塞 N', vector(step?.meanPiston)) + row('导轨 N', vector(step?.meanGuide))
          : '') +
        (now.rods?.length ? row('平均杆合力 N', vector(step?.meanRod)) : '') +
        row('实算加速度 m/s²', vector(step?.actualAcceleration));
    }
    return refresh;
  }
  return { panel, series, csv, deviceCsv };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveMeasure;
