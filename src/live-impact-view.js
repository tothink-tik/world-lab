'use strict';
function createImpactView({
  now,
  page,
  currentTape,
  cur,
  el,
  text,
  safe,
  button,
  select,
  box,
  read,
  use,
  flash,
  output,
  fmt,
  label,
  clock,
  panel,
  localPeer,
  pinPeer,
  startImpact,
  branchImpact,
  fitImpact,
  pick,
  step,
  seek,
}) {
  const T = LiveImpact,
    L = LiveContactModel,
    D = LiveDynamics,
    P = WorldPhysics;
  const mode = { trial: '沿用表面', pass: '改为放行', stick: '改为吸附', bounce: '改为反弹' };
  const velocities = {
    training: ['入法', '入切', '出法', '出切', '轮缘'],
    hold: ['入法', '入切', '预测', '模拟', '偏差'],
  };
  const val = (x) => (x == null ? '—' : Math.abs(x) < 1e-12 ? '0' : String(+x.toPrecision(4)));
  function table(head, rows) {
    return (
      '<table class="le-values"><thead><tr>' +
      head.map((t) => '<th>' + t + '</th>').join('') +
      '</tr></thead><tbody>' +
      rows
        .map((row) => '<tr>' + row.map((x) => '<td>' + val(x) + '</td>').join('') + '</tr>')
        .join('') +
      '</tbody></table>'
    );
  }
  function plot(projection, m, r) {
    const xs = projection.states.map((s, i) => ({
      time: i,
      guess: P.inner(r.normal, D.vel(s.bodies[0])),
      base: P.inner(r.normal, s.baseline.v),
    }));
    const actual = m.rows.map((x) => ({ time: x.frame - r.first, v: x.incoming }));
    const values = xs.flatMap((o) => [o.guess, o.base]).concat(actual.map((o) => o.v));
    const lo = Math.min(-0.05, ...values),
      hi = Math.max(0.05, ...values);
    const x = (t) => 9 + (262 * t) / (xs.length - 1),
      y = (v) => 8 + (76 * (hi - v)) / (hi - lo);
    const poly = (d, k, c, dash) =>
      '<polyline fill="none" stroke="' +
      c +
      '" stroke-width="' +
      (dash ? 1.7 : 2.4) +
      '" stroke-dasharray="' +
      dash +
      '" points="' +
      d.map((o) => x(o.time) + ',' + y(o[k])).join(' ') +
      '"/>';
    const at = x(r.time / D.macro.dt);
    const series = actual.length ? [{ time: 0, v: xs[0].guess }, ...actual] : [];
    const last = series.at(-1);
    return (
      '<svg viewBox="0 0 280 93" role="img" aria-label="法向速度随时间变化，预测与逐步观测"><path stroke="#405162" d="M9 ' +
      y(0) +
      ' H271 M' +
      at +
      ' 6 V86" stroke-dasharray="2 3"/>' +
      poly(xs, 'base', '#efb55f', '4 3') +
      poly(series, 'v', '#69e3bc', '') +
      poly(xs, 'guess', '#ccacff', '4 4') +
      (last
        ? '<circle cx="' + x(last.time) + '" cy="' + y(last.v) + '" r="3" fill="#8bf8d1"/>'
        : '') +
      '</svg>'
    );
  }
  function mount() {
    const p = page(),
      a = cur(),
      r = p.impact,
      w = now();
    const peers = w.bodies.filter((o) =>
      a.k === 'plane' ? o.k === 'ball' && D.macro.isBody(o) : a.k === 'ball' && o.k === 'plane',
    );
    const b = peers.find((o) => o === localPeer()) || peers[0];
    if (b) pinPeer(b);
    const target = () => D.byId(now(), b?.id);
    const can = !!b,
      ready = r?.fit.complete,
      run = r?.run;
    const prediction = run && T.trajectory(r);
    const options = w.bodies.filter((o) => o.k === 'ball' && D.macro.isBody(o));
    const budget = r?.source.budget || 9;
    const pickPair = can
      ? `<label class="le-wide">接触对象 ${select(
          'contactPeer',
          'AI 接触对象',
          peers.map((o) => [o.id, label(o)]),
          b.id,
        )}</label>
      <div class="le-wide le-limit">${box('budget', '最多探测次数', budget, 'min="3" max="12"')}${button('explore', r ? '重新探测' : '开始自主探测', r ? 'soft' : 'main')}</div>
      <small>只在独立副本碰撞。保留球半径与平面方向，去掉重力、风、连接和初始自转。前三次使用预设条件，观测不足时按读数调整下一次入射速度。</small>`
      : '<p>请选择一颗宏观碰撞球和一个绝对平面。可从「实验推荐」新开斜面碰撞页。有限板边缘、车轮与方块暂不适用。</p><div class="le-tools">' +
        options.map((o) => button('selectBall' + o.id, label(o))).join('') +
        '</div>';
    const scores = ready
      ? `<div class="le-law"><div><small>留出速度误差 m/s</small><b>${val(r.velocity)}</b></div><div><small>无接触基线 m/s</small><b>${val(r.free)}</b></div></div>`
      : '';
    const trials = r
      ? `<div class="le-box">
      <div class="le-head"><strong>${r.fit.complete ? L.kinds[r.fit.mode] : '待补观测'}</strong><small>${r.training.length} 次探测 · ${r.tests.length} 次留出</small></div>
      <p>${T.note(r)}</p>
      ${ready && can ? button('testHere', '冻结预测并在本页运行', 'main') : ''}
      ${scores}
      <small>源球 ${r.source.subject} × 平面 ${r.source.plane} · 第 ${r.source.frame} 步。只估计配对响应。留出检验使用不同的方位和自转，误差来自模拟数据。</small>
      <details><summary>选点依据与观测</summary>
      ${r.training.map((x, i) => '<p>' + (i + 1) + ' · ' + x.reason + '</p>').join('')}
      ${table(
        velocities.training,
        r.training.map((x) => [x.u, x.t, x.n, x.v, x.w]),
      )}
      <p>入法、入切表示入射的法向速度大小与切向速度。出法、出切和轮缘为碰撞后的有向读数。单位 m/s。</p>
      ${
        ready
          ? table(
              velocities.hold,
              r.tests.map((x) => [x.u, x.t, x.predicted.v, x.v, x.velocityError]),
            ) +
            '<p>预测与模拟列为切向速度。末列为三维速度差的模，轮缘平均偏差 ' +
            val(r.rim) +
            ' m/s。</p>'
          : ''
      }
      <p>按出射法向速度与入射法向速率之比估计恢复系数。用切向速度变化区分比例段与滑动上限。若只见到一段，给出范围并暂停预测。</p></details>
      </div>`
      : '';
    const original = run && currentTape().states[run.first],
      surface = original && D.byId(original, run.wall);
    const compare = surface?.solid === 'pass' ? 'bounce' : 'pass';
    const canChange = surface?.k === 'plane' && (run.editedAt == null || run.editedAt > run.first);
    const chart = run
      ? `<div class="le-box" data-ek="run">
      <div class="le-head"><strong>本次轨迹核对</strong><small data-ek="counted"></small></div>
      <div data-ek="curve" class="le-curve"></div>
      <div class="le-legend"><span>模拟</span><span>预测</span><span>无接触</span><small>法向 m/s</small></div>
      <div class="le-law"><div><small>速度偏差 m/s</small><b data-ek="avg"></b></div><div><small>无接触基线 m/s</small><b data-ek="avg0"></b></div></div>
      <p data-ek="outcome" role="status"></p>
      ${canChange ? button('toggleHere', '同初态另页 · 只' + mode[compare], 'soft') : ''}
      <div class="le-tools">${button('step', '单步计算')}${button('event', '定位预计接触')}${button('frameBoth', '两轨同框')}</div><div class="le-tools">${button('md', '报告 MD')}${button('csv', '数据 CSV')}</div>
      <details><summary>偏差分析与复验建议</summary>
        <p data-ek="evidence"></p><p data-ek="result"></p><p data-ek="next"></p>
        <small>0.05 m/s 仅用于定位偏差，不作为精度标准。</small>
        ${button('jumpDiff', '定位首次超出 0.05 m/s', 'soft')}
      </details>
      <details><summary>位置、自转与逐步误差</summary>
      <p data-ek="extra"></p><div data-ek="rows"></div></details>
    </div>`
      : '';
    const ref = r?.reference;
    const compareRef = ready
      ? `<details class="le-external" ${ref ? 'open' : ''}>
        <summary>外部实测对照 ${ref ? '· ' + ref.rows.length + ' 条' : '· 可选'}</summary>
        <div class="le-box">
        <p>使用相同材料和方向，在撞击前后取速度，统一为 m/s。每行可填法向入速大小、出射有向速度，或依次填入射的法向、切向、轮缘三项及出射的对应三项。</p>
        <p>法向正方向指向来球侧。切向与入射切速同向，轮缘取半径乘绕垂直于入射面的有向角速度，纯滚动时与切速同号。</p>
        <label>观测来源和条件<input data-ek="obsSource" maxlength="180" value="${safe(ref?.source || '')}" placeholder="记录仪器、材料、条件或数据出处"></label>
        <label>外部碰撞读数<textarea data-ek="obsData" rows="4" placeholder="每行两列或六列数字，用逗号分隔">${ref ? ref.data.map((row) => row.join(', ')).join('\\n') : ''}</textarea></label>
        ${button('verifyExternal', '用冻结模型核对', 'soft')}
        <p data-ek="obsError" role="status"></p>
        ${
          ref
            ? `<div class="le-coord">法向 MAE ${val(ref.normal)} m/s${ref.tangent === null ? ' · 仅法向' : ' · 切向 ' + val(ref.tangent) + ' m/s · 轮缘 ' + val(ref.rim) + ' m/s'}</div>
        ${table(
          ['入速', '预测', '观测', '法向差'],
          ref.rows.map((x) => [x.u, x.expected, x.observed, x.delta]),
        )}
        <small>偏差取预测减观测。外部数据未加入训练。请核实来源是否独立，检查表面状态、速度范围与测量方向。</small>${button('clearExternal', '移除对照')}`
            : '<small>只使用你填入的观测，不自动生成实测。</small>'
        }
        </div>
      </details>`
      : '';
    const change =
      ready && can
        ? `<div class="le-box">
      <strong>换入射条件 · 新页</strong>
      <div class="le-two">${box('un', '法向入速 m/s', 2.1, 'min=".1" max="20"')}${box('ut', '切向入速 m/s', 2.6, 'min="0" max="60"')}</div>
      <div class="le-two">${box('uw', '轮缘速度 m/s', 0.35, 'min="-20" max="20"')}${box('angle', '面内方位 °', 38, 'min="-360" max="360"')}</div>
      <label>预测冻结后的操作${select('condition', '预测冻结后的操作', Object.entries(mode), 'trial')}</label>
      ${button('testNext', '新页实时核对', 'soft')}
      <small>隔离重力和其他物体，保留当前接触参数。改变表面作用可检验旧规律何时失效。</small>
    </div>`
        : '';
    el('sheet').innerHTML = `<div class="le-grid"><div>
      ${chart}
      ${!run && r ? trials : ''}
      <div class="le-box">
        <strong>碰撞后会滑动、回弹还是停止？</strong>
        ${pickPair}
        <p data-ek="alert" role="alert"></p>
      </div>
      ${!run && r ? '<div class="le-tools">' + button('md', '导出模型报告 MD') + button('csv', '导出观测 CSV') + '</div>' : ''}
      </div><div>
      ${run ? trials : ''}
      ${change}
      ${compareRef}
      <div class="le-box"><strong>检验范围</strong><p>只读接触前后的速度与自转。先拟合，再冻结四次新入射的预测，最后运行模拟核对。</p>
      <p>本页预测使用实际位置、速度、角速度和已设恒定加速度，只预计一次球面接触。其他物体、联动与干预都可能造成偏差。训练结果随场景保存。</p></div>
      </div></div>`;
    const guard = (k, f) =>
      use(k, () => {
        try {
          f();
        } catch (e) {
          text('alert', e.message);
          flash(e.message);
        }
      });
    if (b) {
      el('contactPeer').onchange = () => {
        pinPeer(D.byId(now(), +el('contactPeer').value));
        panel('balance');
      };
      guard('explore', () => {
        const result = T.explore(now(), cur(), target(), read('budget'));
        startImpact(result);
        flash(
          result.training.length +
            ' 次探测 · ' +
            (result.fit.complete ? '已用另外 4 次入射核对' : '不足以确定完整规律'),
        );
      });
      guard('testHere', () => startImpact(T.freeze(now(), cur(), target(), r), null, true));
      guard('testNext', () => {
        const spec = { u: read('un'), t: read('ut'), s: read('uw'), angle: read('angle') };
        const result = T.trial(now(), cur(), target(), r, spec, el('condition').value);
        startImpact(result.record, result.w, true);
      });
    } else
      for (const o of options)
        use('selectBall' + o.id, () => {
          pick([o.id]);
          panel('balance');
        });
    use('md', () =>
      output('world-lab.impact.md', T.markdown(currentTape()), 'text/markdown;charset=utf-8'),
    );
    use('csv', () =>
      output('world-lab.impact.csv', T.csv(currentTape()), 'text/csv;charset=utf-8'),
    );
    use('verifyExternal', () => {
      try {
        const result = T.attach(r, el('obsSource').value, el('obsData').value);
        startImpact(result);
        flash('已保存独立对照栏，模型未重训');
      } catch (e) {
        text('obsError', e.message);
      }
    });
    guard('clearExternal', () => startImpact({ ...r, reference: undefined }));
    guard('toggleHere', () => branchImpact(compare));
    use('step', step);
    use('frameBoth', fitImpact);
    const frame = run && run.first + Math.ceil(run.time / D.macro.dt);
    use('event', () => seek(frame));
    let last = -1;
    return () => {
      clock();
      if (!run || last === now().frame) return;
      last = now().frame;
      const m = T.measure(currentTape(), r, prediction);
      const n = m.rows.length;
      text('counted', n + ' / ' + (run.last - run.first) + ' 步');
      text('avg', val(m.mean));
      text('avg0', val(m.free));
      el('event').disabled = p.end < frame;
      el('curve').innerHTML = plot(prediction, m, run);
      const state = m.missed
        ? '部分读数无效，暂不作完整结论。'
        : m.complete
          ? Math.abs(m.free - m.mean) < 1e-8
            ? '两种预测的速度偏差相近。'
            : m.mean < m.free
              ? '接触模型的速度偏差较小。'
              : '无接触基线的偏差较小，旧规律不能解释这次运动。'
          : '第 ' + run.first + ' 步冻结，预计 ' + fmt(run.time) + ' 秒后到达表面。';
      text(
        'outcome',
        (m.condition ? mode[run.condition] + ' · 干预试验。' : '') +
          (m.edited ? '期间有编辑或触发，按干预记录。' : '') +
          state,
      );
      const review = T.interpret(r, m);
      text('evidence', review?.evidence || '等待冻结后的第一步观测。');
      text('result', review?.result || '');
      text('next', review?.next || '');
      el('jumpDiff').disabled = review?.first == null;
      el('jumpDiff').onclick = () => {
        if (review?.first != null) seek(review.first);
      };
      text(
        'extra',
        '平均位置差 ' +
          val(m.position) +
          ' m，轮缘偏差 ' +
          val(m.rim) +
          ' m/s。下表为法向速度、三维速度偏差和三维位置偏差。',
      );
      if (el('rows').parentElement.open)
        el('rows').innerHTML = table(
          ['步', '预测', '模拟', '差 m/s', '差 m'],
          m.rows.map((x) => [x.frame, x.expected, x.incoming, x.velocity, x.position]),
        );
      el('rows').parentElement.ontoggle = (e) => {
        if (e.target.open)
          el('rows').innerHTML = table(
            ['步', '预测', '模拟', '差 m/s', '差 m'],
            m.rows.map((x) => [x.frame, x.expected, x.incoming, x.velocity, x.position]),
          );
      };
    };
  }
  return { mount };
}
