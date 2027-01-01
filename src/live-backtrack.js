'use strict';
// A rollback is a trial on an isolated suffix of the accepted experiment.
// Nothing from the rejected suffix can be substituted for an integration.
const LiveBacktrack = (() => {
  const node = typeof module === 'object' && module.exports;
  const B = node ? require('./live-builder') : LiveBuilder;
  const D = node ? require('./live-dynamics') : LiveDynamics;
  const S = node ? require('./live-search') : LiveSearch;
  const P = node ? require('./live-protocol-plan') : LiveProtocolPlan;
  const R = node ? require('./live-repair') : LiveRepair;
  const E = node ? require('./live-experience') : LiveExperience;
  const Vector = node ? require('./live-vector-flight') : LiveVectorFlight;
  const Similarity = node ? require('./live-similarity') : LiveSimilarity;
  const clone = structuredClone;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const num = (x) => (Number.isFinite(x) ? Number(x.toPrecision(8)) : null);
  const values = (r) =>
    Object.fromEntries(Object.entries(r.readings).map(([k, o]) => [k, o.value]));
  const short = (i, s) => '第 ' + (i + 1) + ' 段' + s;
  function select(draft, old, last) {
    const failed = old[last],
      r = failed.result,
      policy = draft.policy;
    const goals = failed.g.goals,
      primary = goals.find((g) => !S.assess([g], r.readings).feasible) || goals[0];
    const key =
        primary?.key ||
        Object.keys(r.readings).find((k) => r.readings[k].value == null) ||
        r.metric,
      direction = /^(?:vel|pos)[xyz]$/.test(key) ? key.at(-1) : 'x';
    const target = goals.find(
      (t) => t.key === 'products' && ['atLeast', 'target'].includes(t.op) && t.value > 0,
    );
    const missing =
      target && failed.p.bench.species && failed.start
        ? P.deficit(failed.start, failed.p.bench.species, Math.ceil(target.value))
        : [];
    const needHeat = ['reservoirK', 'sphereK', 'bathHeat'].includes(key);
    const tasks = [],
      axes = [],
      reasons = [];
    const add = (i, type, k, base, min, max, name, unit, extra = {}) => {
      if (![base, min, max].every(Number.isFinite) || base < min || base > max || max <= min)
        return;
      if (axes.some((a) => a.stage === i && a.control === k)) return;
      axes.push({
        stage: i,
        type,
        key: i + 1 + '.' + k,
        control: k,
        name,
        unit,
        value: base,
        min,
        max,
        ...extra,
      });
    };
    for (let i = last - 1; i >= 0; i--) {
      const a = old[i],
        g = a.g,
        p = a.p,
        text = draft.stages[i].text;
      if (!g.rewritable || g.hold) continue;
      const obj = a.start.bodies[p.bench.a - 1];
      if (
        missing.length &&
        g.supplement &&
        policy.hardware &&
        !/禁止(?:自动)?补料|不允许(?:自动)?补料|不补充|仅用|只用/.test(draft.question)
      ) {
        if (
          draft.stages
            .slice(i + 1, last + 1)
            .some((t) => /(?:对象|器材|粒子|编号)[#为=\s]*\d+/.test(t.text))
        ) {
          reasons.push('后续显式绑定编号，禁止增添会改变编号的原子');
          continue;
        }
        const material = missing.map((s) => s.k.toUpperCase() + ' × ' + s.missing).join('、');
        tasks.push({ stage: i, type: 'supplement', name: '补入 ' + material, missing });
        reasons.push(
          '成品要求的原子核数超过投料，' + short(i, '允许补料。按核种缺口补入 ' + material),
        );
        break;
      }
      if (missing.length) continue;
      if (
        g.pulse &&
        policy.hardware &&
        !p.bench.pulse &&
        obj &&
        !obj.pin &&
        (g.pulse.kind === 'electric' ? D.charge(obj) !== 0 : obj.k === 'ball') &&
        /^(pos|vel|speed|landing|gate|probe|hitTime|transfer|range|dx|height|distance|scatter|kinetic)/.test(
          key,
        )
      ) {
        const d = g.pulse,
          axis = d.axis || direction,
          cap = d.value;
        const existing =
          d.kind === 'thrust'
            ? obj['f' + axis] || 0
            : p.values[axis === 'x' ? 'field' : 'field' + axis.toUpperCase()] || 0;
        const limit = d.kind === 'thrust' ? 100000 : 1;
        add(
          i,
          'pulse',
          'pulse.' + axis,
          0,
          Math.max(-cap, -limit - existing),
          Math.min(cap, limit - existing),
          (d.kind === 'thrust' ? '加装推力器 ' : '加装电偏转器 ') + axis.toUpperCase(),
          d.kind === 'thrust' ? 'N' : 'V/Å',
          { drive: { ...d, axis } },
        );
      }
      if (
        needHeat &&
        policy.hardware &&
        g.heaterLimit &&
        policy.heaterLimit &&
        p.bench.values.bathCapacity > 0 &&
        !p.bench.values.bathPower &&
        !g.fixed.includes('bench.bathPower') &&
        !g.declared.includes('bench.bathPower')
      )
        add(i, 'heater', 'bench.bathPower', 0, 0, g.heaterLimit, '安装前段加热器', 'W');
      const controls = S.controls(p);
      for (const v of g.reserve || []) {
        const f = controls[v.key];
        if (!f) continue;
        // Coordinates of previously accepted moving bodies are never controls.
        const m = /^part\.(\d+)\.(.*)$/.exec(v.key);
        if (
          m &&
          g.projection &&
          +m[1] < g.projection.ids.length &&
          !['vx', 'vy', 'vz', 'rest', 'mu'].includes(m[2])
        )
          continue;
        if (m && /^(vx|vy|vz)$/.test(m[2]) && /固定初速|锁定初速|禁止调.*速度/.test(text)) continue;
        add(i, 'range', v.key, S.value(p, v.key), v.min, v.max, f.name, f.unit);
      }
      // Only infer unassigned launch components for an isolated free body.
      // A typed velocity (including a zero vector) has priority over inference.
      if (
        i === 0 &&
        !axes.length &&
        !g.declared.length &&
        !g.pulse &&
        !/速度|初速|静止|释放|固定|锁定|禁止|只记录|不调节/.test(text) &&
        obj &&
        !obj.pin &&
        ['ball', 'p', 'e', 'ion', 'neutron'].includes(obj.k) &&
        p.parts.filter((o) => B.bench.eligible(p, o.kind)).length === 1
      ) {
        for (const t of goals) {
          const k = /^(pos|vel)[xyz]$/.test(t.key) ? t.key.at(-1) : t.key === 'dx' ? 'x' : null;
          if (!k) continue;
          const id = 'part.' + (p.bench.a - 1) + '.v' + k,
            f = controls[id];
          if (!f || g.fixed.includes(id)) continue;
          const radius = p.kit === 'blank' ? 15 : 0.9,
            v = S.value(p, id);
          add(
            i,
            'inferred',
            id,
            v,
            Math.max(f.min, Math.min(v, -radius)),
            Math.min(f.max, Math.max(v, radius)),
            '补设初速 ' + k.toUpperCase(),
            f.unit,
          );
        }
      }
    }
    if (tasks.length) return { from: tasks[0].stage, axes: [], tasks, reasons };
    if (!axes.length) return null;
    // A locally optimal control can cease to be optimal once its input
    // state changes. Reopen only explicitly ranged controls of that stage.
    if (failed.g.rewritable && failed.p.research?.variables?.length) {
      const controls = S.controls(failed.p);
      const initial = axes.length;
      for (const range of failed.g.reserve || []) {
        const key = range.key,
          f = controls[key];
        if (
          !f ||
          !failed.p.research.variables.some((v) => v.key === key) ||
          failed.g.fixed.includes(key)
        )
          continue;
        const m = /^part\.(\d+)\.(.*)$/.exec(key);
        if (
          m &&
          +m[1] < failed.g.projection.ids.length &&
          !['vx', 'vy', 'vz', 'rest', 'mu'].includes(m[2])
        )
          continue;
        add(last, 'range', key, S.value(failed.p, key), range.min, range.max, f.name, f.unit);
      }
      if (axes.length > initial && initial < 5)
        reasons.push('当前段单独优化未通过，与上游条件一起调整本段明确指定的变量。');
    }
    const chosen = axes.slice(0, 5);
    const measurement = r.readings[key];
    if (measurement)
      reasons.push(
        '原分支 ' +
          measurement.trace[0] +
          ' ' +
          (measurement.value == null
            ? measurement.reason || '缺测'
            : num(measurement.value) + ' ' + measurement.unit),
      );
    if (needHeat) reasons.push('检查传入的球温、浴温和先前的供能。沿用本段的供热与换热条件。');
    else if (/cleave|bonds|bond|pair|product|radial/.test(key))
      reasons.push('核对前段交接时的相对位置、速度和势能，寻找导致后段断键或未成键的条件。');
    else reasons.push('从上游发射与受力条件重算交接速度和位置，保留后段的观测装置与目标。');
    if (axes.length > 5) reasons.push('本轮按距离故障段由近至远检查前五个变量。');
    const aim = aimSensor(old, chosen, key, primary, reasons);
    return { from: Math.min(...chosen.map((v) => v.stage)), axes: chosen, tasks: [], reasons, aim };
  }
  // A geometric proposal for a fixed detector. Extrapolate free flight to
  // the event window, then let the real force law and sensor decide.
  function aimSensor(old, axes, key, goal, reasons) {
    if (!/^(gate|probe)(Time|Speed)$/.test(key)) return;
    const last = old.at(-1),
      first = old[0],
      w = last.start;
    if (!w || !last.observer) return;
    const probe = key.startsWith('probe'),
      sensor = probe ? w.bodies.find((o) => o.k === 'probe') : D.byId(w, last.observer.bench.gate);
    const a = D.byId(first.start, last.observer.bench.a);
    if (!a || !sensor) return;
    const missed = last.result.diagnostics?.closest;
    const unit = w.macro ? 'm' : 'Å';
    if (missed)
      reasons.push(
        '原轨迹离探测中心最近 ' +
          num(missed.gap) +
          ' ' +
          unit +
          '，探测半径 ' +
          num(sensor.rad) +
          ' ' +
          unit,
      );
    const dt = last.result.dt,
      window = last.result.steps * dt;
    const t = goal?.op === 'target' && key.endsWith('Time') ? goal.value : window / 2;
    if (!(t > 0 && t <= window)) return;
    const flight = w.frame * dt + t,
      dist = Math.hypot(...[...'xyz'].map((k) => sensor[k] - a[k]));
    if (!dist || !flight) return;
    const fraction = probe ? Math.max(0, 1 - sensor.rad / dist) : 1;
    const answer = axes.map((axis) => {
      const match = /^part\.(\d+)\.v([xyz])$/.exec(axis.control);
      if (axis.stage !== 0 || !match || first.start.bodies[+match[1]]?.id !== a.id)
        return axis.value;
      const k = match[2],
        v = ((sensor[k] - a[k]) * fraction) / flight;
      return Math.max(axis.min, Math.min(axis.max, v));
    });
    if (!answer.every(Number.isFinite) || answer.every((x, i) => x === axes[i].value)) return;
    reasons.push(
      '按第 ' +
        old.length +
        ' 段内 ' +
        num(t) +
        (w.macro ? ' s' : ' fs') +
        ' 的探测窗口估计发射方向与初速，再按实际受力验证。',
    );
    return answer;
  }
  // Only issue a proof of incompatible constraints for isolated, undriven
  // straight motion. A search that merely exhausted its budget is different.
  function straightConflict(plan, old, last) {
    const [axis] = plan.axes;
    const m = axis && /^part\.(\d+)\.v([xyz])$/.exec(axis.control);
    if (!m || plan.from || plan.axes.length !== 1 || axis.type !== 'range') return null;
    const k = m[2],
      a = old[0].start.bodies[+m[1]],
      u = old[0].start.macro ? 'm/s' : 'Å/fs';
    if (!a || a.pin || a.held || !['ball', 'p', 'e', 'neutron'].includes(a.k)) return null;
    let lo = axis.min,
      hi = axis.max,
      time = 0;
    for (let i = 0; i <= last; i++) {
      const s = old[i],
        w = s.start,
        body = D.byId(w, a.id),
        r = w.macro || w.rules;
      if (
        !body ||
        s.g.until ||
        !s.result ||
        s.g.hold ||
        body.k !== a.k ||
        (s.observer?.bench.a && s.observer.bench.a !== a.id) ||
        w.pulse ||
        w.triggers.length ||
        w.bodies.some((o) => o !== body && !['meter', 'timer', 'probe'].includes(o.k)) ||
        w.springs?.length ||
        r.air ||
        r.fluid ||
        r.magX ||
        r.magY ||
        r.magZ ||
        r.field ||
        r.fieldY ||
        r.fieldZ ||
        (k === 'z' ? r.gravity : r['g' + k]) ||
        body['f' + k] ||
        !same(body['v' + k], a['v' + k]) ||
        s.g.fixed.some((x) => x.endsWith('.v' + k))
      )
        return null;
      const startPos = a[k] + time * a['v' + k];
      if (Math.abs(body[k] - startPos) > 1e-7) return null;
      time += s.result.steps * s.result.dt;
      if (i && s.g.notes.some((x) => x.startsWith('沿用第 '))) return null;
      for (const g of s.g.goals) {
        if (g.op !== 'target' || !['pos' + k, 'vel' + k].includes(g.key)) continue;
        const pos = g.key === 'pos' + k;
        const center = (g.value - (pos ? a[k] : 0)) / (pos ? time : 1),
          d = g.tolerance / (pos ? time : 1);
        const need = [center - d, center + d];
        if (hi < need[0] - 1e-7 || lo > need[1] + 1e-7) {
          if (i !== last) return null;
          return {
            stage: i + 1,
            unit: u,
            allowed: [lo, hi].map(num),
            required: need.map(num),
            explanation:
              '沿 ' +
              k.toUpperCase() +
              ' 匀速运动。前段允许初速 ' +
              num(lo) +
              '–' +
              num(hi) +
              ' ' +
              u +
              '。第 ' +
              (i + 1) +
              ' 段需要 ' +
              num(need[0]) +
              '–' +
              num(need[1]) +
              ' ' +
              u +
              '，两区间不相交',
          };
        }
        lo = Math.max(lo, need[0]);
        hi = Math.min(hi, need[1]);
      }
    }
    return null;
  }
  // For a single sphere in a constant-area unpowered finite bath, both
  // required endpoint temperatures constrain the very same film coefficient.
  // Invert the monotone exponential only in this strictly defined case.
  function bathConflict(plan, old, last) {
    if (
      last !== 1 ||
      plan.from !== 0 ||
      plan.axes.length !== 1 ||
      plan.axes[0].control !== 'bench.film'
    )
      return null;
    const [first, second] = old;
    if (
      !second.g.hold ||
      second.g.actions?.length ||
      first.g.until ||
      first.g.goals.length !== 1 ||
      !same(first.g.goals, second.g.goals)
    )
      return null;
    const g = first.g.goals[0];
    if (g.op !== 'target' || g.key !== 'sphereK') return null;
    const [w, next] = [first.start, second.start];
    if (
      !w?.macro ||
      !next?.macro ||
      w.macro.bathCapacity <= 0 ||
      w.macro.film !== next.macro.film ||
      [w, next].some(
        (x) =>
          x.macro.fluid ||
          x.macro.bathPower ||
          x.triggers?.length ||
          x.bodies.some((o) => !['ball', 'meter'].includes(o.k)),
      )
    )
      return null;
    const balls = w.bodies.filter((o) => o.k === 'ball'),
      o = balls[0];
    if (
      balls.length !== 1 ||
      !same(first.world.bodies, next.bodies) ||
      !same(first.world.macro, next.macro) ||
      first.observer.bench.a !== o.id ||
      second.observer?.bench.a !== o.id
    )
      return null;
    const cs = o.massKg * o.heatCapacity,
      cb = w.macro.bathCapacity;
    const equilibrium = (cs * o.tempK + cb * w.macro.bathK) / (cs + cb);
    const rate = 4 * Math.PI * o.radius ** 2 * (1 / cs + 1 / cb);
    const lower = g.value - g.tolerance,
      upper = g.value + g.tolerance;
    const factors = [lower, upper].map((t) => (t - equilibrium) / (o.tempK - equilibrium));
    if (!factors.every((t) => t > 0 && t < 1) || !Number.isFinite(rate) || rate <= 0) return null;
    const interval = (t) => factors.map((x) => -Math.log(x) / (rate * t)).sort((a, b) => a - b);
    const t1 = first.result.steps * first.result.dt,
      t2 = t1 + second.result.steps * second.result.dt;
    const [a, b] = interval(t1),
      [c, d] = interval(t2);
    const lo = Math.max(a, plan.axes[0].min),
      hi = Math.min(b, plan.axes[0].max);
    if (lo > hi || (hi >= c - 1e-5 && lo <= d + 1e-5)) return null;
    const unit = 'W/(m²·K)';
    return {
      stage: 2,
      unit,
      allowed: [lo, hi].map(num),
      required: [c, d].map(num),
      kind: 'film',
      explanation:
        '单球与有限热浴持续被动换热，平衡温度 ' +
        num(equilibrium) +
        ' K。第 ' +
        num(t1) +
        ' s 达标要求换热系数 ' +
        num(lo) +
        '–' +
        num(hi) +
        ' ' +
        unit +
        '。第 ' +
        num(t2) +
        ' s 仍达标需要 ' +
        num(c) +
        '–' +
        num(d) +
        ' ' +
        unit +
        '，两区间不相交',
    };
  }
  function boundary(record) {
    const { world: w, observer: b } = record;
    const a = D.byId(w, b.bench.a),
      peer = D.byId(w, b.bench.b);
    const out = { step: w.frame, lines: [] };
    if (a) {
      const position = ['x', 'y', 'z'].map((k) => num(a[k])),
        velocity = ['vx', 'vy', 'vz'].map((k) => num(a[k]));
      out.position = position;
      out.velocity = velocity;
      out.lines.push(
        '交接位置 (' +
          position.join(', ') +
          ') ' +
          (w.macro ? 'm' : 'Å') +
          '，速度 (' +
          velocity.join(', ') +
          ') ' +
          (w.macro ? 'm/s' : 'Å/fs'),
      );
    }
    if (w.macro?.bathCapacity && a?.tempK != null) {
      out.temperature = [num(a.tempK), num(w.macro.bathK)];
      out.lines.push('球温 ' + out.temperature[0] + ' K，浴温 ' + out.temperature[1] + ' K');
    }
    if (
      !w.macro &&
      a &&
      peer &&
      a !== peer &&
      D.chemistry.isAtom(a) &&
      D.chemistry.isAtom(peer) &&
      D.chemistry.channels[[a.k, peer.k].sort().join('')] &&
      !D.blocked(w, a, peer)
    ) {
      const pair = D.chemistry.pair(a, peer, w.chem?.settings || D.chemistry.defaults);
      out.relative = {
        r: num(pair.r),
        dr: num(pair.dr),
        K: num(pair.K),
        V: num(pair.V),
        E: num(pair.E),
      };
      out.lines.push(
        '交接核间距 ' +
          num(pair.r) +
          ' Å，径向相对速度 ' +
          num(pair.dr) +
          ' Å/fs，双体相对能 ' +
          num(pair.E) +
          ' eV',
      );
    }
    if (record.result.audit.load) {
      const load = record.result.audit.load;
      out.load = clone(load);
      out.lines.push(
        '本段拉伸器做功 ' + num(load.work) + ' eV，峰值拉力 ' + num(load.peak) + ' eV/Å',
      );
    }
    if (record.start.pulse) {
      const first = D.byId(record.start, record.start.pulse.target);
      const drive = D.pulse.observer(record.start, first, record.result.dt, D.charge(first));
      if (drive) {
        const r = record.result.audit.drive;
        if (r)
          out.lines.push(
            '驱动冲量 ' +
              num(r.pulseImpulse) +
              (w.macro ? ' N·s' : ' eV·fs/Å') +
              '，驱动功 ' +
              num(r.pulseWork) +
              (w.macro ? ' J' : ' eV'),
          );
      }
    }
    return out;
  }
  function set(p, key, x) {
    const [group, k, prop] = key.split('.');
    if (group === 'part') p.parts[k].values[prop] = x;
    else if (group === 'bench') p.bench.values[k] = x;
    else p.values[key] = x;
  }
  // Rebind against the new topology before copying authorized adjustments.
  // In particular, never copy the old endpoint or an inherited position.
  function rebase(g, prior) {
    const p = clone(g.p),
      before = prior.g.p,
      after = prior.p;
    const copy = (a, b, to) => {
      for (const key of Object.keys(b)) if (!same(a[key], b[key])) to[key] = clone(b[key]);
    };
    copy(before.values, after.values, p.values);
    copy(before.bench.values, after.bench.values, p.bench.values);
    if (after.bench.pulse) p.bench.pulse = clone(after.bench.pulse);
    if (
      same(
        before.parts.map((o) => o.kind),
        p.parts.map((o) => o.kind),
      )
    ) {
      before.parts.forEach((o, j) => copy(o.values, after.parts[j].values, p.parts[j].values));
      if (after.parts.length > before.parts.length) {
        p.parts.push(...clone(after.parts.slice(before.parts.length)));
        for (const slot of ['a', 'b', 'c', 'gate', 'meter'])
          if (before.bench[slot] !== after.bench[slot]) p.bench[slot] = after.bench[slot];
      }
    } else if (!same(before.parts, after.parts)) {
      throw Error('物体编号改变，不能沿用原有接线或对物体的直接干预');
    }
    return p;
  }
  function edits(plan, params) {
    const list = plan.tasks.map((t) => short(t.stage, ' ' + t.name));
    for (const [j, a] of plan.axes.entries())
      if (params[j] !== a.value)
        list.push(
          short(
            a.stage,
            ' ' +
              a.name +
              ' ' +
              num(a.value) +
              ' → ' +
              Number(params[j].toPrecision(7)) +
              ' ' +
              a.unit +
              (a.drive ? '，持续 ' + a.drive.steps + ' 步' : ''),
          ),
        );
    return list;
  }
  function configure(plan, params, position, g, old, removeFeed = false) {
    const p = position === plan.from ? clone(old.p) : rebase(g, old);
    if (!removeFeed)
      for (const task of plan.tasks)
        if (task.stage === position) P.supplement(old.start, p, task.missing);
    for (const [j, a] of plan.axes.entries()) {
      if (a.stage !== position) continue;
      const v = params[j];
      if (!Number.isFinite(v) || v < a.min || v > a.max) throw Error('跨段候选超出指定边界');
      if (a.type === 'pulse') {
        if (v) p.bench.pulse = { ...a.drive, value: v };
        else delete p.bench.pulse;
      } else set(p, a.control, v);
    }
    if (p.research && g.goals.length) p.research.goals = clone(g.goals);
    return B.validate(p);
  }
  // Infer signed residual gradients from real (including rejected) prefixes.
  // Project a proposed design onto the local constraints. If the fit is poor,
  // evaluation simply rejects it. A prefix is never continued past failure.
  function protect(track, x) {
    const { axes, rows, from, failed } = track,
      n = axes.length;
    if (n < 2 || rows.length < n + 1 || !rows.some((r) => r.where < failed && !r.feasible)) return;
    const base = rows[0];
    const scale = (params) => params.map((v, j) => (v - axes[j].min) / (axes[j].max - axes[j].min));
    const start = scale(base.params);
    const equations = [];
    for (let stage = from; stage < failed; stage++) {
      const i = stage - from,
        before = base.trail[i];
      if (!before?.passed) continue;
      for (const [k, g] of before.goals.entries()) {
        if (S.isExtreme(g) || !Number.isFinite(before.measured[g.key])) continue;
        const offset = before.measured[g.key] - g.value;
        const samples = [];
        for (const r of rows.slice(1)) {
          const phase = r.trail[i],
            v = phase?.measured[g.key];
          if (!Number.isFinite(v) || !phase.goals[k]) continue;
          const delta = scale(r.params).map((u, j) => (axes[j].stage < stage ? u - start[j] : 0));
          const d2 = delta.reduce((a, u) => a + u * u, 0);
          if (d2 > 1e-10) samples.push([delta, v - phase.goals[k].value - offset, 1 / d2]);
        }
        if (samples.length < axes.filter((a) => a.stage < stage).length) continue;
        const slope = S.solve(n, samples, 1e-8);
        const residual = offset + slope.reduce((a, u, j) => a + u * (x[j] - start[j]), 0);
        if ((g.op === 'atMost' && residual <= 0) || (g.op === 'atLeast' && residual >= 0)) continue;
        if (!Number.isFinite(residual) || !slope.some((v) => Math.abs(v) > 1e-10)) continue;
        equations.push([slope.map((v) => v / g.tolerance), -residual / g.tolerance, g.weight]);
      }
    }
    if (!equations.length) return;
    const correction = S.boundedMove(x, equations, 1);
    if (!correction.every(Number.isFinite) || correction.every((v) => Math.abs(v) < 1e-8)) return;
    return { x: x.map((u, j) => u + correction[j]), samples: rows.length };
  }
  function* retry({ draft, report, accepted, context, stage, test, render, count }) {
    const last = stage.index - 1,
      original = context.current;
    if (!original?.g || !original.result || original.g.goals.some(S.isExtreme)) return false;
    const old = [...accepted, original],
      plan = select(draft, old, last);
    if (!plan) return false;
    const { from, axes, tasks } = plan;
    const track = {
      failed: last + 1,
      from: from + 1,
      reason: stage.reason || '后段观测未达标',
      evidence: plan.reasons,
      axes: clone(axes),
      rows: [],
      verified: false,
      channels: Object.fromEntries(
        Object.entries(original.result.readings).map(([k, r]) => [
          k,
          { name: r.trace[0], unit: r.unit },
        ]),
      ),
      baseline: values(original.result),
      before: [],
      controls: [],
      edits: [],
      winner: null,
      budget: context.remaining,
    };
    for (let i = from; i <= last; i++) {
      const r = old[i].result,
        entry = report.stages[i];
      track.before.push({
        stage: i + 1,
        at: entry.from,
        steps: r.steps,
        status: entry.status,
        readings: values(r),
        goals: entry.goals,
        rounds: entry.rounds,
        terminal: entry.terminal || null,
        ...(entry.search && { search: entry.search }),
      });
    }
    report.backtracks.push(track);
    track.priorBoundary = boundary(old[last - 1]);
    track.originalReason = track.reason;
    track.evidence.push(...track.priorBoundary.lines);
    yield { event: 'start', from: from + 1, summary: clone(track) };
    let bondConflict = null;
    if (draft.design?.keep && last === 2) {
      const w = original.start;
      const goal = original.g.goals.find((g) => g.key === 'distance' && g.op === 'target');
      if (goal && w?.chem && w.bodies.length === 2 && w.bodies.every(D.chemistry.isAtom)) {
        const { cutoff } = D.chemistry.pair(w.bodies[0], w.bodies[1], w.chem.settings);
        const minimum = goal.value - goal.tolerance;
        if (minimum >= cutoff)
          bondConflict = {
            kind: 'bond',
            minimum,
            cutoff,
            explanation:
              '目标下界 ' +
              Number(minimum.toPrecision(6)) +
              ' Å 已超出当前模型的成键作用范围 ' +
              Number(cutoff.toPrecision(6)) +
              ' Å。改变加载量也无法同时保持连接。',
          };
      }
    }
    const conflict =
      bondConflict || straightConflict(plan, old, last) || bathConflict(plan, old, last);
    if (conflict) {
      track.conflict = conflict;
      track.evidence.push(conflict.explanation);
      track.reason =
        conflict.kind === 'bond'
          ? conflict.explanation
          : conflict.kind === 'film'
            ? '调温与保持要求的换热系数不相容'
            : '前后段初速约束不相容';
      stage.reason = track.reason;
      stage.notes.push(conflict.explanation);
      yield { event: 'reject', summary: clone(track) };
      return false;
    }
    function* evaluate(params, removeFeed, preview, attempt) {
      const records = accepted.slice(0, from),
        trail = [];
      for (let i = from; i <= last; i++) {
        const prev = records.at(-1),
          ck = prev?.world || null;
        let g, p, sample;
        try {
          g =
            i === from
              ? old[i].g
              : P.compile(draft.stages[i], ck, { prior: prev?.observer.bench, records });
          if (
            !same(
              g.goals.map((x) => [x.key, x.op, x.tolerance, x.weight]),
              old[i].g.goals.map((x) => [x.key, x.op, x.tolerance, x.weight]),
            )
          )
            throw Error('回溯后观测通道或约束发生变化');
          p = configure(plan, params, i, g, old[i], removeFeed);
          const it = test(g, p, ck, preview, count);
          for (;;) {
            const x = it.next();
            if (x.done) {
              sample = x.value;
              break;
            }
            yield { event: 'trial', attempt, segment: i + 1, from: from + 1, ...x.value };
          }
        } catch (e) {
          if (/计算预算/.test(e.message)) throw e;
          return { trail, where: i, pass: false, reason: short(i, ' ' + e.message) };
        }
        const assessment = R.assess(g, sample.result);
        trail.push({
          stage: i + 1,
          from: sample.start.frame,
          to: sample.world.frame,
          passed: assessment.feasible,
          measured: values(sample.result),
          goals: clone(g.goals),
          ...(sample.result.stability && { stability: sample.result.stability }),
          ...(sample.result.audit.analytic?.length
            ? { analytic: sample.result.audit.analytic }
            : {}),
          ...(sample.world.chem?.edges?.length
            ? { links: sample.world.chem.edges.map((e) => [e.a, e.b, e.order || 1]) }
            : {}),
        });
        records.push({ ...sample, p, g });
        if (!assessment.feasible) {
          const evidence = assessment.checks
            .filter((c) => !c.pass)
            .map((c) => c.reason || sample.result.readings[c.key]?.trace[0] + ' 偏离目标');
          return {
            records,
            trail,
            where: i,
            pass: false,
            reason: short(i, ' ' + evidence.join('、')),
          };
        }
      }
      return { records, trail, where: last, pass: true, reason: '' };
    }
    const goals = original.g.goals;
    const model = original.g.hold
      ? {}
      : context.memory.study(
          'rollback',
          [
            old.slice(from).map((s) => E.shape(s.p)),
            from ? P.snapshot(old[from - 1].world) : null,
            axes.map((a) => a.drive || null),
            old.slice(from).map((s) => s.g.goals.map((t) => [t.key, t.op])),
          ],
          axes,
          goals,
          last + 1,
          old,
        );
    const search = axes.length
      ? S.experiment(axes, goals, model.propose, plan.aim, (x) => protect(track, x))
      : null;
    const flight = draft.design?.flight;
    const motion = flight
      ? Vector.describe(old, axes, goals, Similarity.profile, Similarity.validate)
      : null;
    let picked = null;
    const base = axes.map((a) => a.value);
    while (context.remaining > 0) {
      const point = search ? search.next() : { params: [] };
      if (!point) break;
      const attempt = track.rows.length + 1;
      if (point.insight)
        yield {
          kind: 'transfer',
          event: 'forecast',
          insight: clone(point.insight),
          attempt,
          from: from + 1,
        };
      context.remaining--;
      const run = yield* evaluate(point.params, false, render, attempt);
      const reached = run.where === last && run.records?.length === last + 1;
      let reading = reached ? run.records[last].result.readings : {};
      if (reached && original.g.hold) {
        // Optimize the most displaced actual sample, not the endpoint.
        // No synthetic peak is ever stored as a sensor reading.
        reading = clone(reading);
        for (const goal of goals) {
          const sensor = reading[goal.key];
          if (!sensor) continue;
          const v = sensor.samples;
          const gap = (n) =>
            goal.op === 'atLeast'
              ? goal.value - n
              : goal.op === 'atMost'
                ? n - goal.value
                : Math.abs(n - goal.value);
          sensor.value = v.every(Number.isFinite)
            ? v.reduce((a, b) => (gap(b) > gap(a) ? b : a))
            : null;
        }
      }
      // Later references are recomputed from the new actual measurement.
      // Rank on residual relative to that new target, and record it explicitly.
      const shifted = reached && !same(goals, run.records[last].g.goals);
      if (shifted) {
        reading = clone(reading);
        const applied = new Set();
        for (const [j, t] of goals.entries()) {
          if (applied.has(t.key)) continue;
          applied.add(t.key);
          if (Number.isFinite(reading[t.key]?.value))
            reading[t.key].value += t.value - run.records[last].g.goals[j].value;
        }
      }
      const proposal = search?.add(point, reading, !!reached);
      const row = {
        index: attempt,
        phase: proposal?.phase || 'device',
        params: point.params,
        training: proposal?.training || 0,
        forecast: shifted || original.g.hold ? null : proposal?.forecast || null,
        measured: reached ? values(run.records[last].result) : {},
        feasible: run.pass,
        complete: !!(
          reached &&
          !shifted &&
          (goals.length ? (proposal?.complete ?? run.pass) : run.pass)
        ),
        trail: run.trail,
        where: run.where + 1,
        reason: run.reason,
      };
      track.rows.push(row);
      const transfer = model.observe?.(
        row,
        reached ? run.records[last].result : null,
        point,
        reached ? run.records : null,
      );
      if (transfer) {
        const line = transfer.method + ' · ' + transfer.reason;
        track.evidence.push(line);
        yield { kind: 'transfer', event: 'compare', insight: transfer, attempt, from: from + 1 };
      }
      if (row.phase === 'project' && !track.projected) {
        track.projected = true;
        track.evidence.push(
          '利用前段通过和未通过的试算估计条件变化对偏差的影响。校正新提议后，从原起点逐步重算。',
        );
      }
      yield { event: 'result', row: clone(row), from: from + 1, budget: track.budget };
      if (run.pass) {
        picked = run;
        track.winner = attempt;
        break;
      }
      if (motion && attempt >= 2) {
        const analysis = Vector.diagnose(motion, axes, goals, track.rows, flight);
        if (analysis && analysis.current.peak > 1.000001) {
          const needed = analysis.current.settings;
          const key = Object.keys(needed).sort(
            (a, b) => Math.abs(needed[b]) - Math.abs(needed[a]),
          )[0];
          const why =
            key.toUpperCase() +
            ' 向估计需要 ' +
            num(Math.abs(needed[key])) +
            ' ' +
            flight.unit +
            '，装置上限 ' +
            flight.limit +
            ' ' +
            flight.unit +
            '。';
          track.schedule = { ...analysis, reason: why };
          track.evidence.push(
            why +
              '用 ' +
              analysis.probes +
              ' 组已测响应比较 ' +
              analysis.variants.length +
              ' 种获准时序。',
          );
          if (analysis.changed) {
            track.evidence.push(
              '预计将峰值需求从上限的 ' +
                num(100 * analysis.current.peak) +
                '% 降至 ' +
                num(100 * analysis.best.peak) +
                '%。',
            );
            break;
          }
          // Keep searching within the original budget. The requested
          // tolerance may still permit a clipped input.
        }
      }
      if (!search) break;
    }
    model.record?.(track.rows);
    if (!picked) {
      track.reason = track.schedule
        ? track.schedule.reason +
          (track.schedule.changed
            ? '改用预测峰值更低的获准时序。'
            : '允许的时序中没有找到更低峰值的方案。')
        : (context.remaining ? '候选方案已用尽' : '已用完回溯预算') +
          '，未找到同时通过各段的方案。保留已复核的原分支。';
      const reached = track.rows.filter((r) => r.where === last + 1);
      track.evidence.push(
        '共 ' +
          track.rows.length +
          ' 组，' +
          (track.rows.length - reached.length) +
          ' 组因前段条件不满足提前停止。',
      );
      for (const [k, c] of Object.entries(track.channels)) {
        const y = reached.map((r) => r.measured[k]).filter(Number.isFinite);
        track.evidence.push(
          c.name +
            ' · ' +
            (y.length
              ? '本轮测得 ' + num(Math.min(...y)) + ' 到 ' + num(Math.max(...y)) + ' ' + c.unit
              : '没有有效读数'),
        );
      }
      if (tasks.length && context.remaining) track.reason = '补料后仍未通过，保持原始投料。';
      stage.notes.push(track.reason);
      yield { event: 'reject', summary: clone(track) };
      return false;
    }
    const params = track.rows[track.winner - 1].params.slice();
    // Remove redundant interventions, one at a time. If the design changes,
    // repeat earlier negative controls against the smaller design.
    track.discarded = [];
    const required = [];
    for (const [k, item] of [...tasks, ...axes].entries()) {
      const j = k - tasks.length;
      if (j >= 0 && params[j] === base[j]) continue;
      const contrast = params.slice();
      if (j >= 0) contrast[j] = base[j];
      const result = yield* evaluate(contrast, j < 0, render, 0);
      const record = {
        stage: item.stage + 1,
        title: item.name,
        passed: result.pass,
        failedAt: result.pass ? null : result.where + 1,
        values: result.trail.at(-1)?.measured || {},
        reason: result.reason,
        trail: result.trail,
      };
      if (result.pass && j >= 0) {
        track.discarded.push(record);
        params[j] = base[j];
        picked = result;
        for (const pair of required) pair.recheck = true;
      } else required.push({ j, record });
      yield { event: 'contrast', control: clone(record) };
    }
    for (const { j, record, recheck } of required) {
      if (recheck) {
        const contrast = params.slice();
        if (j >= 0) contrast[j] = base[j];
        const result = yield* evaluate(contrast, j < 0, render, 0);
        Object.assign(record, {
          passed: result.pass,
          failedAt: result.pass ? null : result.where + 1,
          values: result.trail.at(-1)?.measured || {},
          reason: result.reason,
          trail: result.trail,
        });
        yield { event: 'contrast', control: clone(record) };
      }
      track.controls.push(record);
    }
    track.applied = params;
    track.edits = edits(plan, params);
    if (!track.edits.length) throw Error('结果缺少可解释的上游干预');
    const verified = yield* evaluate(params, false, render, -1);
    if (
      !verified.pass ||
      !same(verified.trail, picked.trail) ||
      verified.records
        .slice(from)
        .some(
          (v, j) =>
            !same(v.result.readings, picked.records[from + j].result.readings) ||
            !same(v.world, picked.records[from + j].world),
        )
    )
      throw Error('重建后逐步复算不一致，保留原分支');
    const updates = [];
    for (let i = from; i <= last; i++) {
      const record = verified.records[i],
        prev = report.stages[i];
      const { start, world, result, p, g } = record;
      const evidence = ['本段重算 ' + result.steps + ' 步，仍需通过原观测要求'];
      const event = {
        round: prev.rounds.length + 1,
        status: 'backtrack',
        cause: '第 ' + (last + 1) + ' 段受阻，从第 ' + (from + 1) + ' 段重算',
        evidence,
        edits: track.edits.filter((x) => x.startsWith('第 ' + (i + 1) + ' 段')),
        passed: true,
        measured: values(result),
        checks: R.assess(g, result).checks,
        reason: '',
      };
      const state = {
        ...prev,
        from: start.frame,
        verified: true,
        status: 'passed',
        reason: '',
        backtrack: report.backtracks.length,
        rounds: [...prev.rounds, event],
        maxSteps: p.values.steps,
        goals: g.goals,
        watch: g.watch || [],
        notes: [
          ...g.notes,
          '回溯采用第 ' + track.winner + ' 组，本段从第 ' + start.frame + ' 步重新积分',
        ],
        original: prev.original || old[i].result,
        selected: result,
        checks: event.checks,
        action: record.action,
        inventory: B.inventory(start),
        start: P.snapshot(start),
        terminal: P.snapshot(world),
        conditionChanges: event.edits,
        controls: [],
      };
      if (state.search) {
        (state.previousSearches = state.previousSearches?.slice() || []).push(state.search);
        delete state.search;
      }
      delete state.last;
      updates.push(state);
    }
    // One atomic commit after all validations. No rejected branch is ever
    // written to the player's notebook or used as the next stage's checkpoint.
    for (const [j, v] of updates.entries()) {
      const state = report.stages[from + j];
      delete state.last;
      delete state.search;
      Object.assign(state, v);
    }
    accepted.splice(from, accepted.length - from, ...verified.records.slice(from));
    track.verified = true;
    track.boundary = boundary(verified.records[last - 1]);
    track.after = values(verified.records[last].result);
    track.reason = '第 ' + (from + 1) + ' 至 ' + (last + 1) + ' 段重新积分一致';
    yield { event: 'adopt', summary: clone(track), stages: clone(updates) };
    return true;
  }
  return { retry };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveBacktrack;
