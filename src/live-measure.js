'use strict';
// A read-only view of committed simulation history. Never advance the experiment
// or use the preview trajectory to fill missing readings.
const LiveMeasure = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const N = node ? require('./live-notebook.js') : LiveNotebook;
  const C = node ? require('./live-controls.js') : LiveControls;
  const P = node ? require('./physics.js') : WorldPhysics;
  const vec = (v) => [v?.x, v?.y, v?.z];
  const triplet = (name, unit) => ['x', 'y', 'z'].map((k) => [name, k, unit].filter(Boolean).join('_'));
  const warned = (w) => !!(w.solverLimited || w.eventLimit);
  // CSV contains only numerical fields and internally enumerated labels.
  function csv(tape, events = false) {
    const columns = events
      ? ['frame', 'seconds', 'event', 'object', 'target', ...triplet('', 'm'), 'speed_m_s',
        'closing_m_s', 'direction', 'from_gate', 'interval_s', 'displacement_m',
        'mean_velocity_magnitude_m_s', ...triplet('normal_impulse', 'N_s'),
        ...triplet('tangent_impulse', 'N_s'), ...triplet('ball_before', 'm_s'),
        ...triplet('target_before','m_s'), ...triplet('ball_after','m_s'), ...triplet('target_after','m_s'),
        'cause_seconds', 'incomplete']
      : ['frame', 'seconds', 'ball', 'mass_kg', ...triplet('', 'm'), ...triplet('velocity', 'm_s'),
        ...triplet('free_acceleration', 'm_s2'), ...triplet('step_acceleration', 'm_s2'),
        ...triplet('mean_normal', 'N'), ...triplet('mean_tangent', 'N'), ...triplet('spring', 'N'),
        'ball_energy_J', 'all_springs_J', 'system_energy_J', 'substeps', 'incomplete'];
    const rows = [columns.join(',')];
    const values = (items) => items.map((v) => Number.isFinite(v) ? v : '').join(',');
    for (const w of tape.history(tape.page.frame)) {
      if (!w.macro) continue;
      if (events) {
        for (const e of D.frameEvents(w)) {
          if (!Number.isFinite(e.seconds) ||
              !['sense', 'leave', 'cross', 'hit', 'trigger'].includes(e.type)) continue;
          const direction = e.direction === 'positive' ? 1 : e.direction === 'negative' ? -1 : undefined;
          rows.push([w.frame, e.seconds, e.type, values([
            e.id, e.target, ...vec(e), e.speed, e.closing, direction, e.fromGate,
            e.interval, e.distance, e.displacementRate, ...vec(e.normalImpulse),
            ...vec(e.tangentImpulse), ...vec(e.before?.[0]), ...vec(e.before?.[1]),
            ...vec(e.after?.[0]), ...vec(e.after?.[1]), e.causeSeconds, +warned(w),
          ])].join(','));
        }
      } else {
        const sys = D.macro.coupling.totals(w);
        for (const b of w.bodies.filter(D.macro.isBall)) {
          const s = D.macro.read(w.macro, b, w), r = b.stepReading;
          rows.push(values([w.frame, w.frame * D.macro.dt, b.id, b.massKg, ...vec(b),
            b.vx, b.vy, b.vz, ...vec(s.acceleration), ...vec(r?.actualAcceleration),
            ...vec(r?.meanNormal), ...vec(r?.meanTangent), ...vec(s.spring), s.energy,
            sys.elastic, sys.energy, w.solverSteps || D.macro.substeps, +warned(w)]));
        }
      }
    }
    return rows.join('\r\n') + '\r\n';
  }
  function series(tape, id, kind, start, end) {
    const rows = [];
    for (let n = start; n <= end; n++) {
      const w = tape.states[n];
      const b = w && D.byId(w, id);
      rows.push(n <= tape.page.end && w && D.macro.isBall(b) && !warned(w)
        ? C.measure(w, C.keyOf(b), kind) : null);
    }
    return rows;
  }
  function draw(canvas, a, b, start, end) {
    const width = canvas.clientWidth, height = canvas.clientHeight;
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
    const low = Math.min(...values), high = Math.max(...values);
    const x = (i) => 55 + (width - 70) * i / Math.max(1, end - start);
    const y = (v) => low === high ? height / 2 - 5 : 12 + (height - 36) * (high - v) / (high - low);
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
    for (const [points, color] of [[a, '#6cf0ce'], [b, '#ffc477']]) {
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
  function panel({ host, tape, pages, selected, fmt, downloadable, retest, openLink }) {
    const w = tape.now;
    const balls = w.bodies.filter(D.macro.isBall);
    if (!w.macro) {
      host.innerHTML = '<div class="ws-block"><h3>宏观测量</h3><p>放入碰撞球，或从研究工具新建「双门测速」。微观读数请在控制面板的公式与逐步核对中查看。</p></div>';
      return () => {};
    }
    const $ = (name) => host.querySelector('[data-ms="' + name + '"]');
    const change = C.variation(tape.page.macroStarter, tape.page.edits[0].state);
    host.innerHTML = `<div class="wm-panel">
      <section><div class="wm-title">仪器读数 <span data-ms="time"></span></div>
      <div data-ms="interaction"></div>
      <button data-ms="link" ${balls.length >= 2 ? '' : 'hidden'}>编辑弹簧连接</button>
      <button data-ms="retest" ${change && !tape.page.compareName ? '' : 'hidden'}></button>
      <div data-ms="devices"></div><p data-ms="warning" hidden>本帧达到计算或事件上限，读数不完整，曲线已断开。</p></section>
      <section ${balls.length ? '' : 'hidden'}><div class="wm-title">曲线对照 <small>最近 9 秒</small></div>
      <label>本页<select data-ms="ball"></select></label>
      <label>对照<select data-ms="compare"></select></label>
      <label>读数<select data-ms="metric"></select></label>
      <div class="wm-values"><span data-ms="a"></span><span data-ms="b"></span></div>
      <canvas data-ms="curve" aria-label="实验对照曲线"></canvas>
      <p data-ms="delta"></p><div data-ms="forces"></div>
      <p>最近 0.05 s 的接触冲量除以时长得到平均力。整步加速度按联动执行前的速度变化计算。</p></section>
      <section><div class="wm-title">导出本页 <small>至当前帧 · SI</small></div>
      <div class="wm-files"><button data-ms="raw">逐帧数据 CSV</button><button data-ms="events">事件 CSV</button></div></section>
      </div>`;
    for (const kind of ['events', 'raw'])
      $(kind).onclick = () => downloadable('world-lab-' + kind + '.csv', csv(tape, kind === 'events'), 'text/csv;charset=utf-8');
    $('link').onclick = openLink;
    if (change) {
      $('retest').textContent = '另页复验 · ' + change.name;
      $('retest').title = '复制本页初始状态，仅改变所列变量，从零时刻运行。保留原实验。';
      $('retest').onclick = () => retest(change);
    }
    const row = (k, v) => `<div class="ws-row"><span>${k}</span><b>${v}</b></div>`;
    let other = null;
    if (balls.length) {
      for (const b of balls) $('ball').add(new Option('球 ' + b.id + ' · ' + b.massKg + ' kg', b.id));
      if (D.macro.isBall(selected)) $('ball').value = selected.id;
      const quantities = C.metrics(C.resolve(w, C.keyOf(balls[0])));
      for (const [key, [name, unit]] of Object.entries(quantities))
        if (key !== 'count') $('metric').add(new Option(name + ' · ' + unit, key));
      $('metric').value = balls.length > 1 ? 'vx' : 'speed';
      function comparisons() {
        other = null;
        $('compare').replaceChildren(new Option('不对照', ''));
        for (const [i, p] of pages.entries()) {
          const source = p === tape.page ? w : p.edits.at(-1).state;
          for (const b of source.bodies.filter(D.macro.isBall)) {
            if (p === tape.page && b.id === +$('ball').value) continue;
            const name = p === tape.page ? '本页' : p.name;
            $('compare').add(new Option(name + ' · 球 ' + b.id, i + '/' + b.id));
          }
        }
      }
      comparisons();
      $('ball').onchange = () => { comparisons(); refresh(); };
      $('metric').onchange = () => refresh();
      $('compare').onchange = () => {
        if (!$('compare').value) other = null;
        else {
          const [i, id] = $('compare').value.split('/').map(Number);
          const page = pages[i];
          // A different page is replayed only on a private cursor, capped at its last saved frame.
          other = { id, source: page === tape.page ? tape :
            new N.Tape({ ...page, frame: Math.min(tape.now.frame, page.end) }) };
        }
        refresh();
      };
      const ref = pages.findLastIndex((p) => p !== tape.page && p.name === tape.page.compareName);
      if (ref >= 0) $('compare').value = ref + '/' + $('ball').value;
      else if (balls.length > 1) {
        const partner = tape.page.macroStarter === 'chain' ? balls.at(-1) : balls.find((b) => b.id !== +$('ball').value);
        $('compare').value = pages.indexOf(tape.page) + '/' + partner.id;
      }
      if ($('compare').value) $('compare').onchange();
    }
    function refresh() {
      const now = tape.now, end = now.frame, start = Math.max(0, end - 180);
      $('time').textContent = D.timeLabel(now);
      $('warning').hidden = !warned(now);
      const coupling = D.macro.coupling;
      const contacts = now.events.map(coupling.impact).filter(Boolean).slice(-3);
      const impact = contacts.at(-1);
      const summary = [];
      if (impact) {
        const triple = (v) => vec(v).map((n) => fmt(n, 3)).join(', ');
        summary.push(row('最近球间碰撞', fmt(impact.seconds, 6) + ' s'),
          '<div class="wm-impact">碰前 → 碰后　(X, Y, Z) · m/s</div>',
          ...impact.rows.map((p) => row('球 ' + p.id, '(' + triple(p.before) + ') → (' + triple(p.after) + ')')),
          ...(!impact.supported ? [row('相互冲量大小', fmt(impact.impulse, 5) + ' N·s')] : []),
          row('两球平动动能', fmt(impact.beforeK, 5) + ' → ' + fmt(impact.afterK, 5) + ' J'),
          row('总动量变化大小', fmt(impact.drift, 6) + ' kg·m/s'));
        if (impact.supported) summary.push('<small>固定或手持端可向外传递动量。</small>');
        if (contacts.length > 1 && balls.length > 2) {
          summary.push('<div class="wm-impact">最近接触顺序 · 两球碰后的速率</div>');
          for (const c of contacts) {
            const [a, b] = c.rows;
            summary.push(row(fmt(c.seconds, 4) + ' s　' + a.id + ' ↔ ' + b.id,
              fmt(P.norm(a.after), 3) + ' / ' + fmt(P.norm(b.after), 3) + ' m/s'));
          }
        }
      }
      for (const p of coupling.pairs(now)) {
        const r = coupling.read(p);
        summary.push(row('球 ' + p.a.id + ' ↔ ' + p.b.id, '间距 ' + fmt(r.length, 4) + ' m'),
          row(r.load < 0 ? '推力' : '拉力', fmt(Math.abs(r.load), 4) + ' N'),
          row('弹性势能', fmt(r.potential, 5) + ' J'), row('阻尼耗散功率', fmt(r.dissipatedPower, 5) + ' W'));
      }
      if (balls.length >= 2) {
        const sys = coupling.totals(now);
        summary.push(row('系统机械能', fmt(sys.energy, 5) + ' J'),
          row('总动量大小', fmt(P.norm(sys.momentum), 6) + ' kg·m/s'));
      }
      $('interaction').innerHTML = summary.length ? '<div class="wm-card">' + summary.join('') + '</div>' : '';
      const devices = now.bodies.filter((o) => o.k === 'timer' || o.k === 'probe');
      const cards = devices.map((o) => {
        const t = o.latest;
        let output = row(D.labels[o.k] + ' ' + o.id, o.hits + ' 次');
        if (t) {
          output += row('球 ' + t.id + (o.k === 'probe' ? ' 进入' : t.direction === 'positive' ? ' 正向' : ' 反向'),
            fmt(t.seconds, 6) + ' s · ' + fmt(t.speed, 4) + ' m/s');
          const pair = t.interval ? t : o.k === 'timer' && now.events.findLast((e) =>
            e.type === 'cross' && e.id === t.id && e.target === o.id && Number.isSafeInteger(e.fromGate) &&
            [e.interval, e.seconds, e.distance, e.displacementRate].every(Number.isFinite));
          if (pair) {
            if (pair !== t) output += row('上次双门配对', fmt(pair.seconds, 6) + ' s');
            output += row('门 ' + pair.fromGate + ' → ' + o.id, 'Δt ' + fmt(pair.interval, 6) + ' s') +
              row('位移大小', fmt(pair.distance, 5) + ' m') + row('平均速度大小', fmt(pair.displacementRate, 5) + ' m/s');
          }
        } else if (o.k === 'probe' && o.hits) output += row('最近微观进入', fmt(o.lastSpeed) + ' Å/fs');
        return '<div class="wm-card">' + output + '</div>';
      }).join('') || (summary.length ? '' : '<p>从左侧放入光电门或探针。两道门可测同一球两次过门间的位移和时间差。</p>');
      if ($('devices').innerHTML !== cards) $('devices').innerHTML = cards;
      if (!balls.length) return;
      const id = +$('ball').value, kind = $('metric').value;
      const a = series(tape, id, kind, start, end);
      if (other && other.source !== tape)
        while (other.source.page.frame < Math.min(end, other.source.page.end)) other.source.advance();
      const b = other ? series(other.source, other.id, kind, start, end) : [];
      $('a').textContent = '━ 本页 ' + fmt(a.at(-1), 5);
      $('b').textContent = other ? '┄ 对照 ' + fmt(b.at(-1), 5) : '';
      $('delta').textContent = !other ? '选另一颗球或其他页面，按相同模拟时刻叠加。' :
        [a.at(-1), b.at(-1)].every(Number.isFinite) ? '本页 − 对照　' + fmt(a.at(-1) - b.at(-1), 6) :
          '当前时刻缺少可比数据，空缺处不补值。';
      draw($('curve'), a, b, start, end);
      const ball = D.byId(now, id);
      if (!D.macro.isBall(ball)) return;
      const s = D.macro.read(now.macro, ball, now), step = ball.stepReading;
      const vector = (v) => v ? vec(v).map((n) => fmt(n, 4)).join('　') : '—';
      $('forces').innerHTML = '<div class="wm-title">球 ' + id + ' · 受力分解 <small>X　 Y　 Z</small></div>' +
        row('重力 N', vector(s.weight)) + row('外力 N', vector(P.V(ball.fx, ball.fy, ball.fz))) +
        (now.springs?.length ? row('弹簧 N', vector(s.spring)) : '') +
        row('风阻 N', vector(s.drag)) + row('平均法向力 N', vector(step?.meanNormal)) +
        row('平均切向力 N', vector(step?.meanTangent)) +
        row('实算加速度 m/s²', vector(step?.actualAcceleration));
    }
    return refresh;
  }
  return { panel, series, csv };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveMeasure;
