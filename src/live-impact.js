'use strict';
// The experiment adapter controls copies. Only observed velocities are returned
// to the learner. The live run uses the user's ordinary editable tape.
const LiveImpact = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const P = node ? require('./physics.js') : WorldPhysics;
  const L = node ? require('./live-contact-model.js') : LiveContactModel;
  const { body: B, dt } = D.macro;
  const { V, xyz, offset, diff, times, norm, cross, inner, basis } = P;
  const version = 'world-lab/contact-1';
  const fmt = (x) => (Number.isFinite(x) ? String(+x.toPrecision(6)) : '—');
  const center = () => V(0, 0, 0);
  const velocity = (o) => V(o.vx, o.vy, o.vz);
  const omega = (o) => V(o.wx, o.wy, o.wz);
  function scene() {
    const w = D.blank();
    D.macro.enable(w);
    const b = D.add(w, 'ball', {
      x: -1.18,
      y: -0.28,
      z: 2.22,
      radius: 0.23,
      vx: 2.4,
      vy: 0.76,
      vz: -0.15,
      wy: 1.25,
      mu: 0.11,
      rest: 0.74,
    });
    D.add(w, 'plane', { z: 0.15, rx: 0, ry: 11, a: 0, mu: 0.18, rest: 0.86, separate: 'allow' });
    D.add(w, 'meter', { x: -2.65, y: 0.28, z: 1.15, subject: b.id, channel: 'speed' });
    for (const at of [5, 25])
      w.triggers.push({
        when: 'clock',
        at,
        action: 'pause',
        target: 0,
        source: 0,
        value: 0,
        done: false,
      });
    return w;
  }
  function pair(w, a, b) {
    const ball = a?.k === 'ball' ? a : b,
      plane = a?.k === 'plane' ? a : b;
    if (
      !w.macro ||
      !B.body(ball) ||
      ball.k !== 'ball' ||
      plane?.k !== 'plane' ||
      !w.bodies.includes(ball) ||
      !w.bodies.includes(plane)
    )
      throw Error('请选一颗宏观碰撞球和一个绝对平面。有限板有边缘碰撞，需要另一种模型。');
    return { ball, plane };
  }
  function isolate(w, a, b, spec, delay = 0.125) {
    const { ball, plane } = pair(w, a, b);
    const { u, t, s, angle } = L.input(spec);
    const { n, i, j } = basis(plane),
      r = (angle * Math.PI) / 180;
    const axis = offset(times(i, Math.cos(r)), j, Math.sin(r));
    const start = offset(times(n, ball.radius + u * delay), axis, -t * delay);
    const v = offset(times(n, -u), axis, t);
    const o = cross(n, axis),
      spin = times(o, s / ball.radius);
    const copy = D.blank();
    D.macro.enable(copy);
    copy.macro.gravity = 0;
    const probe = D.add(copy, 'ball', {
      ...start,
      radius: ball.radius,
      massKg: ball.massKg,
      mu: ball.mu,
      rest: ball.rest,
      cd: ball.cd,
    });
    B.put(probe, v);
    B.rotate(probe, spin);
    const wall = D.add(copy, 'plane', {
      ...center(),
      rx: plane.rx,
      ry: plane.ry,
      a: plane.a,
      mu: plane.mu,
      rest: plane.rest,
      solid: plane.solid,
      separate: 'allow',
    });
    for (const [obj, src] of [
      [probe, ball],
      [wall, plane],
    ])
      if (src.profile) {
        obj.profile = structuredClone(src.profile);
        if (src.massMode === 'density') {
          obj.rho = src.rho;
          obj.massMode = 'density';
        }
      }
    if (!D.macro.valid(copy)) throw Error('无法建立可测量的独立接触副本');
    return { copy, probe, wall, n, o, axis };
  }
  function probe(w, a, b, spec) {
    const { copy, probe, n, o, axis } = isolate(w, a, b, spec);
    for (let i = 0; i < 5; i++) {
      D.step(copy);
      if (copy.solverLimited || copy.eventLimit || copy.overflow?.length)
        throw Error('副本触及求解限制，本次观测已丢弃');
    }
    return {
      ...L.input(spec),
      n: inner(velocity(probe), n),
      v: inner(velocity(probe), axis),
      w: inner(omega(probe), o) * probe.radius,
    };
  }
  function explore(w, a, b, budget = 9) {
    if (!Number.isInteger(budget) || budget < 3 || budget > 12)
      throw Error('探测上限为 3 至 12 次');
    const { ball, plane } = pair(w, a, b);
    const training = [];
    for (let i = 0; i < budget; i++) {
      const spec = L.choose(training);
      if (!spec) break;
      training.push(probe(w, ball, plane, spec));
    }
    const { fit } = L.calibrate(training);
    const tests = [];
    if (fit.complete) {
      const frozen = L.checks.map((spec) => ({ spec, predicted: L.predict(fit, spec) }));
      for (const { spec, predicted } of frozen)
        tests.push({ ...probe(w, ball, plane, spec), predicted });
    }
    return restore({
      version,
      training,
      tests,
      source: {
        subject: ball.id,
        plane: plane.id,
        frame: w.frame,
        rx: plane.rx,
        ry: plane.ry,
        a: plane.a,
        budget,
      },
    });
  }
  function reference(model, raw) {
    if (!model?.complete) throw Error('完成辨识后才能核对外部实测');
    const source = raw?.source;
    if (
      typeof source !== 'string' ||
      !source.trim() ||
      source.length > 180 ||
      /[<>\x00-\x1f]/.test(source)
    )
      throw Error('请标明外部观测的来源与条件，最多 180 字符');
    const data = raw.data;
    if (
      !Array.isArray(data) ||
      data.length < 1 ||
      data.length > 64 ||
      !data.every(
        (row) => Array.isArray(row) && [2, 6].includes(row.length) && row.every(Number.isFinite),
      )
    )
      throw Error('请提供 1 至 64 条实测，每行 2 个或 6 个数值');
    const rows = data.map((values) => {
      const full = values.length === 6;
      const [u, t, s, n, v, w] = full ? values : [values[0], 0, 0, values[1], 0, 0];
      const r = L.observation({ u, t, s, n, v, w, angle: 0 }),
        g = L.predict(model, r);
      return {
        u,
        observed: n,
        expected: g.n,
        delta: g.n - n,
        ...(full ? { vtDelta: g.v - v, rimDelta: g.w - w } : {}),
      };
    });
    const mae = (k) => {
      const valid = rows.filter((x) => Number.isFinite(x[k]));
      return valid.length ? valid.reduce((s, x) => s + Math.abs(x[k]), 0) / valid.length : null;
    };
    const normal = mae('delta'),
      tangent = mae('vtDelta'),
      rim = mae('rimDelta');
    return { source: source.trim(), data: data.map((a) => a.slice()), rows, normal, tangent, rim };
  }
  function attach(record, source, lines) {
    if (typeof lines !== 'string' || lines.length > 10000) throw Error('外部数据过长');
    const data = lines
      .split(/\r?\n/)
      .filter((s) => s.trim())
      .map((s) =>
        s
          .trim()
          .split(/\s*[,，;；\t]\s*|\s+/)
          .map((v) => (v ? Number(v) : NaN)),
      );
    return restore({ ...record, reference: { source, data } });
  }
  function restore(raw) {
    if (raw?.version !== version || !raw.source) throw Error('碰撞学习档案格式不符');
    const { subject, plane, frame, rx, ry, a, budget } = raw.source;
    if (
      ![subject, plane].every((k) => Number.isSafeInteger(k) && k > 0) ||
      plane === subject ||
      !Number.isSafeInteger(frame) ||
      frame < 0 ||
      frame > 1e6 ||
      ![rx, ry, a].every((k) => Number.isFinite(k) && Math.abs(k) <= 1e6) ||
      !Number.isInteger(budget) ||
      budget < 3 ||
      budget > 12
    )
      throw Error('碰撞初始来源格式不符');
    const { training, fit } = L.calibrate(raw.training);
    if (training.length > budget) throw Error('实验次数超出声明上限');
    const score = L.score(fit, raw.tests);
    const record = {
      version,
      source: { subject, plane, frame, rx, ry, a, budget },
      training,
      fit,
      ...score,
    };
    if (raw.reference) record.reference = reference(fit, raw.reference);
    if (raw.run != null) {
      const { condition, editedAt } = raw.run;
      if (!['live', 'trial', 'pass', 'bounce', 'stick'].includes(condition))
        throw Error('未知核对方式');
      const q = L.initial(raw.run);
      if (
        editedAt !== undefined &&
        (!Number.isSafeInteger(editedAt) || editedAt < 0 || editedAt > 1e6)
      )
        throw Error('干预时刻无效');
      const solved = L.solve(q, fit, dt);
      record.run = {
        ...q,
        condition,
        time: solved.time,
        last: q.first + solved.steps,
        ...(editedAt !== undefined ? { editedAt } : {}),
      };
    }
    return record;
  }
  function freeze(w, a, b, record, condition = 'live') {
    const { ball, plane } = pair(w, a, b);
    if (ball.pin || ball.held) throw Error('请解除固定再预测，或换入射条件在新页核对');
    if (w.macro.air && ball.cd) throw Error('本页有空气阻力。关闭空气或在隔离页核对');
    if (
      ['springs', 'rods', 'hinges'].some((k) =>
        w[k]?.some((x) => x.a === ball.id || x.b === ball.id),
      ) ||
      w.pistons?.some((x) => x.load === ball.id)
    )
      throw Error('此球连接了其他装置。请换入射条件在隔离页核对');
    const axis = basis(plane).n;
    const normal = inner(diff(ball, plane), axis) < 0 ? times(axis, -1) : axis;
    const acc = offset(
      V(w.macro.gx, w.macro.gy, -w.macro.gravity),
      V(ball.fx, ball.fy, ball.fz),
      1 / ball.massKg,
    );
    const run = {
      condition,
      first: w.frame,
      target: ball.id,
      wall: plane.id,
      start: xyz(ball),
      velocity: velocity(ball),
      omega: omega(ball),
      radius: ball.radius,
      origin: xyz(plane),
      normal,
      acc,
    };
    return restore({ ...record, run });
  }
  function trial(w, a, b, record, spec, condition = 'trial') {
    const { copy, probe, wall } = isolate(w, a, b, spec, 0.425);
    const learned = freeze(copy, probe, wall, record, condition);
    if (condition !== 'trial') wall.solid = condition;
    return { w: copy, record: learned };
  }
  function trajectory(record) {
    const p = record?.run;
    if (!p) return null;
    const { time, steps, free, after } = L.solve(p, record.fit, dt);
    const states = Array.from({ length: steps + 1 }, (_, i) => {
      const { point, v, spin } = after(i * dt);
      const body = { k: 'ball', id: p.target, radius: p.radius, ...point };
      B.put(body, v);
      B.rotate(body, spin);
      return { frame: p.first + i, bodies: [body], baseline: free(i * dt) };
    });
    return {
      first: p.first,
      last: p.first + steps,
      target: p.target,
      model: '三维接触辨识',
      parameters: { ...record.fit, time },
      states,
    };
  }
  function measure(tape, record = tape.page.impact, projection = trajectory(record)) {
    if (!projection) return null;
    const p = record.run,
      end = Math.min(tape.now.frame, p.last),
      rows = [];
    let missed = 0,
      edited = p.editedAt != null && p.editedAt <= end;
    const count = Math.max(0, end - p.first);
    const known = tape.states;
    for (let i = p.first + 1; i <= end; i++) {
      const w = known[i],
        actual = w && D.byId(w, p.target);
      if (!w || w.eventLimit || w.solverLimited || actual?.k !== 'ball' || !B.body(actual)) {
        missed++;
        continue;
      }
      const frame = projection.states[i - p.first],
        guess = frame.bodies[0];
      const v = velocity(actual),
        s = omega(actual),
        u = velocity(guess);
      rows.push({
        frame: i,
        seconds: (i - p.first) * dt,
        incoming: inner(v, p.normal),
        expected: inner(u, p.normal),
        velocity: norm(diff(v, u)),
        free: norm(diff(v, frame.baseline.v)),
        rim: p.radius * norm(diff(s, omega(guess))),
        position: norm(diff(actual, guess)),
        predicted: xyz(guess),
        actual: xyz(actual),
        prediction: u,
        measured: v,
      });
    }
    edited ||=
      tape.page.edits.some((e) => e.state.frame > p.first && e.state.frame <= end) ||
      tape.now.events.some(
        (e) => e.frame > p.first && e.frame <= end && e.type === 'trigger' && e.action !== 'pause',
      );
    const avg = (k) => (rows.length ? rows.reduce((s, x) => s + x[k], 0) / rows.length : null);
    const condition = ['pass', 'bounce', 'stick'].includes(p.condition);
    return {
      rows,
      count,
      missed,
      complete: !missed && end === p.last,
      edited,
      condition,
      mean: avg('velocity'),
      free: avg('free'),
      position: avg('position'),
      rim: avg('rim'),
      peak: rows.length ? Math.max(...rows.map((r) => r.velocity)) : null,
    };
  }
  function note(record) {
    const f = record.fit;
    if (!f.complete)
      return (
        (f.need === 'faster'
          ? '仅见到小滑移的比例段，μ 至少为 ' + fmt(f.muMin) + '。'
          : '仅见到滑动受限段，比例系数至少为 ' + fmt(f.betaMin) + '。') + '增大探测次数后再辨识。'
      );
    if (f.mode === 'pass') return '这些入射条件下未测到速度变化。模型预测穿过平面。';
    if (f.mode === 'stick') return '正入射和斜入射后均停住，且无残余自转。模型预测吸附。';
    return (
      '组合恢复系数 e = ' +
      fmt(f.e) +
      '。' +
      (f.frictionless
        ? '没有测到切向耦合，预测切向速度不变。'
        : '组合摩擦系数 μ = ' +
          fmt(f.mu) +
          '，小滑移斜率 ' +
          fmt(f.beta) +
          '，轮缘增速与切向减速之比 ' +
          fmt(f.gain) +
          '。')
    );
  }
  // This display threshold is a navigation aid, not an acceptance criterion.
  // The winner compares both hypotheses on exactly the same observed steps.
  function interpret(r, m) {
    if (!r?.run || !m?.rows.length) return null;
    const threshold = 0.05,
      first = m.rows.find((x) => x.velocity > threshold);
    const hit = r.run.first + Math.ceil(r.run.time / dt);
    const after = m.rows.find((x) => x.frame === hit);
    const last = m.rows.at(-1);
    const lead = m.missed ? '存在缺测。' : m.edited ? '期间出现编辑或触发。' : '';
    const stage = m.complete ? '终点' : '当前';
    const gap = first
      ? '第 ' + first.frame + ' 步的速度偏差首次超过 ' + threshold + ' m/s。'
      : '已有读数的速度偏差均未超过 ' + threshold + ' m/s。';
    const evidence =
      lead +
      gap +
      stage +
      '位置偏差 ' +
      fmt(last.position) +
      ' m。' +
      (after
        ? '预计接触后的第一个采样点为第 ' +
          hit +
          ' 步，法向速度预测 ' +
          fmt(after.expected) +
          ' m/s，模拟 ' +
          fmt(after.incoming) +
          ' m/s。'
        : '');
    let result, next;
    if (m.missed || m.edited) {
      result = '还有其他干预或读数缺失，不能将偏差单独归给接触参数。';
      next = '在副本中保留球与平面，停用额外触发器，重新冻结并跑满核对窗口。';
    } else if (!m.complete) {
      result = '核对窗口尚未结束。';
      next = '继续计算至第 ' + r.run.last + ' 步，再比较两种预测。';
    } else if (Math.abs(m.free - m.mean) < 1e-8) {
      result = '两种预测的平均偏差相近，本次读数无法区分它们。';
      next = '保持入射条件不变，在另一页开启反弹并检查法向速度是否改变。';
    } else if (m.free < m.mean) {
      result =
        r.run.condition === 'pass' && m.free < 1e-7
          ? '改为放行后，速度与无接触运动一致。冻结模型仍按原来的表面作用预测，因此从预计接触处开始偏离。'
          : '无接触预测的平均偏差更小。旧的接触响应没有改善这次预测。';
      next = '保持入射速度和自转不变，将平面恢复到探测时的模式，复算同一时间段。';
    } else {
      result =
        '在这段运动里，加入接触响应后，速度平均偏差从 ' +
        fmt(m.free) +
        ' 降至 ' +
        fmt(m.mean) +
        ' m/s。';
      next = '只改变平面作用，再看同一份预测的偏差。若想检查可迁移性，可在新页只改变切向入速。';
    }
    return { first: first?.frame ?? null, threshold, evidence, result, next };
  }
  function summary(record, measured) {
    const lines = [record.training.length + ' 次探测。' + note(record)];
    if (record.tests.length)
      lines.push(
        '独立留出 ' +
          record.tests.length +
          ' 次，速度向量平均误差 ' +
          fmt(record.velocity) +
          ' m/s，轮缘速率平均误差 ' +
          fmt(record.rim) +
          ' m/s。',
      );
    if (measured) {
      const m = measured;
      lines.push(
        '逐步核对 ' +
          m.rows.length +
          '/' +
          (record.run.last - record.run.first) +
          '。' +
          (m.condition ? '已主动改变接触模式。' : '') +
          (m.edited ? '有中途干预。' : '') +
          (m.missed ? '缺失或无效 ' + m.missed + ' 步。' : ''),
      );
      if (m.rows.length)
        lines.push(
          '速度平均误差 ' +
            fmt(m.mean) +
            ' m/s，无接触基线 ' +
            fmt(m.free) +
            ' m/s。位置平均偏差 ' +
            fmt(m.position) +
            ' m。',
        );
    }
    const ref = record.reference;
    if (ref)
      lines.push(
        '外部观测 ' +
          ref.rows.length +
          ' 条，法向速度 MAE ' +
          fmt(ref.normal) +
          ' m/s。' +
          (ref.tangent !== null
            ? '切向 MAE ' + fmt(ref.tangent) + ' m/s，轮缘 MAE ' + fmt(ref.rim) + ' m/s。'
            : '仅检验了法向。') +
          '来源由用户填写，需另行核实条件和独立性。',
      );
    return lines.join(' ');
  }
  function markdown(tape) {
    const r = tape.page.impact,
      m = measure(tape),
      s = r.source;
    const lines = [
      '# 三维碰撞学习记录',
      '',
      '球 ' +
        s.subject +
        ' 与平面 ' +
        s.plane +
        '，源场景第 ' +
        s.frame +
        ' 步。平面方向 ' +
        [s.rx, s.ry, s.a].map(fmt).join(' / ') +
        '°。',
      '',
      summary(r, m),
      '',
      '## 方法和限制',
      '',
      '只在无重力、无风、无额外载荷的隔离副本上做单次接触。以初速和末速估计法向恢复、切向减速和自转增量。仅能辨识这对表面的组合响应，不能分别确定两件材料的参数。结果只针对当前刚体模型，未做现实实测验证。',
      '',
      '## 探测顺序',
      '',
      '先按三个给定条件入射。观测不足时，根据已测的切向变化调整下一次入射速度。',
      '',
      '|法向入速|切向入速|法向末速|切向末速|轮缘末速|理由|',
      '|---:|---:|---:|---:|---:|---|',
      ...r.training.map(
        (x) => '|' + [x.u, x.t, x.n, x.v, x.w].map(fmt).join('|') + '|' + x.reason + '|',
      ),
    ];
    if (r.tests.length)
      lines.push(
        '',
        '## 先冻结再核对的入射条件',
        '',
        '|方位 °|法向入速|切向入速|初始轮缘速度|预测法向|实际法向|预测切向|实际切向|速度向量差|',
        '|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
        ...r.tests.map(
          (x) =>
            '|' +
            [x.angle, x.u, x.t, x.s, x.predicted.n, x.n, x.predicted.v, x.v, x.velocityError]
              .map(fmt)
              .join('|') +
            '|',
        ),
      );
    if (m)
      lines.push(
        '',
        '## 同一初态的实时核对',
        '',
        '按恒定加速度与一次接触预测。开始于第 ' +
          r.run.first +
          ' 步，预测球面到达平面所需时间 ' +
          fmt(r.run.time) +
          ' s。实验条件为 ' +
          r.run.condition +
          '。模拟器继续逐步计算，其他物体、触发器和重新编辑都可能改变运动。',
        '',
        '|步|相对秒|法向预测|法向实际|速度向量差|无接触基线差|位置差 m|',
        '|---:|---:|---:|---:|---:|---:|---:|',
        ...m.rows.map(
          (x) =>
            '|' +
            [x.frame, x.seconds, x.expected, x.incoming, x.velocity, x.free, x.position]
              .map(fmt)
              .join('|') +
            '|',
        ),
      );
    const review = interpret(r, m);
    if (review)
      lines.push(
        '',
        '## 偏差分析与下一次复验',
        '',
        review.evidence,
        '',
        review.result,
        '',
        review.next,
        '',
        '0.05 m/s 仅用于定位偏差，现实精度需要独立评估。',
      );
    if (r.reference) {
      const ref = r.reference;
      const escaped = ref.source.replace(/[\\\x60*_\[\]#<>!|]/g, '');
      lines.push(
        '',
        '## 外部实测对照',
        '',
        '来源与条件　' + escaped + '。这些观测未传入拟合器，是否独立及其真实性需另行核实。',
        '',
        '|法向入速|预测法向|实测法向|法向差|切向差|轮缘差|',
        '|---:|---:|---:|---:|---:|---:|',
        ...ref.rows.map(
          (x) =>
            '|' +
            [x.u, x.expected, x.observed, x.delta, x.vtDelta, x.rimDelta].map(fmt).join('|') +
            '|',
        ),
      );
    }
    lines.push('', '速度及轮缘读数均为 m/s。速度偏差取向量差的模，位置偏差取三维欧氏距离。');
    return lines.join('\n');
  }
  function csv(tape) {
    const r = tape.page.impact,
      m = measure(tape);
    const lines = [
      [
        'kind',
        'step',
        'seconds',
        'in_normal',
        'in_tangent',
        'in_rim',
        'angle_deg',
        'pred_normal',
        'obs_normal',
        'pred_tangent',
        'obs_tangent',
        'pred_rim',
        'obs_rim',
        'error_mps',
        'free_error_mps',
        'pos_error_m',
        'rim_error_mps',
        'pred_vx',
        'pred_vy',
        'pred_vz',
        'obs_vx',
        'obs_vy',
        'obs_vz',
      ],
    ];
    for (const x of [...r.training, ...r.tests])
      lines.push([
        x.predicted ? 'holdout' : 'training',
        null,
        null,
        x.u,
        x.t,
        x.s,
        x.angle,
        x.predicted?.n,
        x.n,
        x.predicted?.v,
        x.v,
        x.predicted?.w,
        x.w,
        x.velocityError,
        x.freeError,
        null,
        x.spinError,
      ]);
    if (m)
      for (const x of m.rows)
        lines.push([
          'live',
          x.frame,
          x.seconds,
          null,
          null,
          null,
          null,
          x.expected,
          x.incoming,
          null,
          null,
          null,
          null,
          x.velocity,
          x.free,
          x.position,
          x.rim,
          x.prediction.x,
          x.prediction.y,
          x.prediction.z,
          x.measured.x,
          x.measured.y,
          x.measured.z,
        ]);
    if (r.reference)
      r.reference.rows.forEach((x, i) => {
        const vals = r.reference.data[i],
          full = vals.length === 6;
        lines.push([
          'external',
          null,
          null,
          x.u,
          full ? vals[1] : null,
          full ? vals[2] : null,
          null,
          x.expected,
          x.observed,
          full ? vals[4] + x.vtDelta : null,
          full ? vals[4] : null,
          full ? vals[5] + x.rimDelta : null,
          full ? vals[5] : null,
          full ? Math.hypot(x.delta, x.vtDelta) : Math.abs(x.delta),
          null,
          null,
          full ? Math.abs(x.rimDelta) : null,
        ]);
      });
    for (const row of lines) row.length = lines[0].length;
    return lines.map((row) => row.join(',')).join('\n');
  }
  return {
    version,
    scene,
    pair,
    probe,
    explore,
    restore,
    attach,
    trial,
    freeze,
    trajectory,
    measure,
    note,
    interpret,
    summary,
    markdown,
    csv,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveImpact;
