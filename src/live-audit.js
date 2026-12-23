'use strict';
const LiveAudit = (() => {
  const node = typeof module === 'object' && module.exports;
  const C = node ? require('./live-controls.js') : LiveControls;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const N = node ? require('./live-notebook.js') : LiveNotebook;
  const P = node ? require('./physics.js') : WorldPhysics;
  const A = D.scale,
    K = A.mechanics;
  const { xyz, V, diff, inner, offset, times, norm } = P;
  // Return individual Coulomb terms at this instant, before damping, constraints,
  // collisions and the centre-of-mass reduction. Include like charges.
  function charges(w, uid) {
    const x = A.find(w, uid);
    if (!x) return [];
    return A.list(w)
      .filter((y) => y.uid !== uid)
      .map((y) => {
        const bond = x.partner === y.uid,
          cross = !bond && (x.index >= 0 || y.index >= 0);
        const same = x.k === y.k;
        const blocked = !bond && D.blocked(w, x.state, y.state);
        const strength = blocked
          ? 0
          : bond
            ? A.sites(x.host)[x.index].strength
            : w.rules.electric * (cross ? w.rules.cross || 0 : 1);
        const r = diff(y.state, x.state),
          f = times(r, K.chargeFactor(strength, inner(r, r)) * (same ? -1 : 1));
        return {
          uid: y.uid,
          k: y.k,
          bond,
          cross,
          blocked,
          same,
          strength,
          force: f,
          distance: norm(r),
          magnitude: norm(f),
        };
      });
  }
  function pairState(w, key) {
    const item = C.resolve(w, key);
    if (!item?.p && !A.composite(item?.host)) return null;
    const first = item.p ?? A.find(w, A.sites(item.host)[0].e);
    const peer = first.partner || C.counterpart(w, 'p:' + first.uid)?.peer.uid;
    if (!peer) return null;
    const e = first.k === 'e' ? first.uid : peer,
      p = first.k === 'p' ? first.uid : peer;
    const a = A.find(w, p),
      b = A.find(w, e),
      bound = a.partner === e;
    const r = diff(b.state, a.state),
      v = diff(D.vel(b.state), D.vel(a.state));
    const t = charges(w, e).find((x) => x.uid === p);
    const rotating = K.rotation(r, v);
    const center = offset(
      a.state,
      r,
      K.constants.mass.e / (K.constants.mass.p + K.constants.mass.e),
    );
    const force = t.force,
      acceleration = times(force, K.inv);
    return {
      p,
      e,
      r,
      v,
      center,
      origin: xyz(b.state),
      bound,
      cross: t.cross,
      blocked: t.blocked,
      strength: t.strength,
      force,
      acceleration,
      energy: (K.mu * inner(v, v)) / 2 + K.potential(norm(r), t.strength),
      ...rotating,
    };
  }
  // Numerical readings for the selected instrument, including when paused.
  function instrument(w, item) {
    const o = item?.host;
    if (!o) return null;
    const rows = [];
    const record = (label, value) => rows.push([label, value]);
    const output = (formula) => ({ formula, rows });
    const near = (fn) =>
      w.bodies
        .filter((b) => b !== o && D.mobile(b))
        .map((b) => ({ id: b.id, si: D.macro.isBall(b), ...fn(b) }))
        .sort((a, b) => a.distance - b.distance)[0];
    if (item.p) {
      const q = D.charge(item.p.state);
      const m = D.mass(item.p.state);
      const E = V(w.rules.field, w.rules.fieldY || 0, w.rules.fieldZ || 0);
      record('电荷 / e', q);
      record('模拟质量', m);
      record('电场 V/Å', E);
      const sum = charges(w, item.p.uid).reduce((f, t) => offset(f, t.force), V(0, 0, 0));
      record('各电荷项矢量和 eV/Å', sum);
      if (item.p.index < 0 && !o.pin && !o.held)
        record(
          '不含耗散及接触的 a',
          offset(times(offset(sum, E, q), 1 / m), V(0, 0, -w.rules.gravity)),
        );
      return output('F场 = qE　 F电 = Σ Fᵢⱼ');
    }
    if (o.k === 'm') {
      const a = D.molecule(o, w.rules.strength);
      record('角动量 / μ', o.angular || V(0, 0, 0));
      record('相对能量 eV', a.energy);
      record('径向吸引项 eV/Å', a.force);
      record('离心项 Å/fs²', a.omega ** 2 * o.bond);
      return output('ω = |r × v| / r²　 r″ = ω²r − 2F/mH − γr′');
    }
    if (o.k === 'h') {
      const g = D.gauge(w, o.id);
      if (g?.pair) {
        record('相邻 H 编号', g.b.id);
        record('核间距 Å', g.r);
        record('跨面隔离', g.blocked ? '是' : '否');
        record('相对能量 eV', g.energy);
        record('已累计 fs', g.time);
      }
      record('光致电离阈值 eV', D.photonThreshold(w, o));
      return output('E相对 = mH |Δv|²/4 + s U(r)');
    }
    if (o.k === 'plane') {
      const n = P.basis(o).n;
      record('平面法向', n);
      record('恢复系数', o.rest);
      record(w.macro ? '摩擦系数' : '切向损失', o.mu);
      const s = near((b) => {
        const signed = inner(diff(b, o), n);
        return { distance: Math.abs(signed), signed, vn: inner(n, D.vel(b)) };
      });
      if (s) {
        record('最近物体编号', s.id);
        record(s.si ? '有向距离 m' : '有向距离 Å', s.signed);
        record(s.si ? '法向速度 m/s' : '法向速度 Å/fs', s.vn);
      }
      return output('d = (x − x₀) · n　 vₙ = v · n');
    }
    if (D.macro.isBall(o)) {
      const r = D.macro.read(w.macro, o, w);
      record('质量 kg', o.massKg);
      record('平均密度 kg/m³', r.density);
      record('重力 N', r.weight);
      record('持续外力 N', V(o.fx, o.fy, o.fz));
      if (w.springs?.length) record('弹簧合力 N', r.spring);
      record('空气阻力 N', r.drag);
      record('非接触合力 N', r.force);
      record('自由加速度 m/s²', r.acceleration);
      const step = o.stepReading;
      if (step) {
        record('整步法向冲量 N·s', step.normalImpulse);
        record('整步切向冲量 N·s', step.tangentImpulse);
        record('平均法向力 N', step.meanNormal);
        record('平均切向力 N', step.meanTangent);
        record('实算 Δv/Δt m/s²', step.actualAcceleration);
      }
      if (w.solverLimited || w.eventLimit) record('注意', '本帧触发计算或记录上限');
      record('动量 kg·m/s', r.momentum);
      record('转动惯量 kg·m²', D.macro.inertia(o));
      record('平动动能 J', r.kinetic);
      record('转动动能 J', r.rotational);
      record('重力势能 J', r.potential);
      record('机械能 J', r.energy);
      return output('F自由 = mg + F外 + F弹簧 − ½ρCᴅπr²|v−u|(v−u)　平均接触力 = ΣJ / 0.05 s　I = ⅖mr²　E球 = ½mv² + ½Iω² − mg·x');
    }
    if (o.k === 'ball') {
      const v = D.vel(o);
      record('质量', D.mass(o));
      record('动量 eV·fs/Å', times(v, D.mass(o)));
      record('动能 eV', (D.mass(o) * inner(v, v)) / 2);
      record('重力势能 eV', D.mass(o) * w.rules.gravity * o.z);
      return output('p = mv　 K = ½m|v|²　 U = mgz');
    }
    if (o.k === 'beam') {
      const path = D.ray(w, o),
        target = path.at(-1)?.target;
      record('光子能量 eV', o.energy);
      record('脉冲间隔 fs', o.period);
      record(
        '追迹总长 Å',
        path.reduce((n, l) => n + norm(diff(l.end, l.start)), 0),
      );
      record('末端物体', target ? D.labels[target.k] + ' ' + target.id : '未命中');
      const threshold = D.photonThreshold(w, target);
      if (threshold != null) {
        record('分解阈值 eV', threshold);
        record('超过阈值 eV', o.energy - threshold);
      }
      return output('x(t) = x₀ + t d　 t = (x板 − x₀) · n / (d · n)');
    }
    if (o.k === 'cell') {
      const g = D.gas(o);
      record('总量 mmol', g.total);
      record('气相 mmol', g.gas);
      record('液相 mmol', g.liquid);
      record('容积 L', o.volume);
      return output('n总 = pV/(RT) + kH (p/100) m水');
    }
    if (o.k === 'timer') {
      record('门法向', P.basis(o).n);
      record('门半径 m', o.rad);
      record('累计过门', o.hits);
      const p = o.latest;
      if (p) {
        record('球编号', p.id);
        record('时刻 s', p.seconds);
        record('过门速率 m/s', p.speed);
        record('方向', p.direction === 'positive' ? '沿法向' : '逆法向');
        if (p.interval) {
          record('上一道门', p.fromGate);
          record('用时 s', p.interval);
          record('位移大小 m', p.distance);
          record('平均速度大小 m/s', p.displacementRate);
        }
      }
      return output('球心过门 (x − x门) · n = 0，|x − x门| ≤ R　|v平均| = |Δx| / Δt');
    }
    if (o.k === 'probe') {
      const s = near((b) => ({ distance: norm(diff(b, o)) }));
      if (s) record(s.si ? '最近中心距离 m' : '最近中心距离 Å', s.distance);
      record(w.macro ? '探测半径 m' : '探测半径 Å', o.rad);
      record('上帧末区域内物体数', o.inside.length);
      if (o.latest) record('最近宏观进入时刻 s', o.latest.seconds);
      if (o.hits) record(o.siSpeed ? '最近一次进入速度 m/s' : '最近一次进入速度 Å/fs', o.lastSpeed);
      return output('命中条件 |x − x探针| ≤ R，按新进入的编号累计');
    }
    const n = P.basis(o).n;
    record('板面法向', n);
    if (o.k === 'gate') record('孔半径 Å', o.aperture);
    for (const src of w.bodies.filter((b) => b.k === 'beam' && b.on)) {
      for (const l of D.ray(w, src)) {
        const den = inner(n, l.dir);
        if (Math.abs(den) < 1e-8) continue;
        const t = inner(diff(o, l.start), n) / den;
        if (t <= 1e-5 || t > norm(diff(l.end, l.start)) + 1e-7) continue;
        const d = norm(diff(offset(l.start, l.dir, t), o));
        record('光源 ' + src.id + ' 距板心 Å', d);
        record(
          '光路判定',
          l.target === o
            ? o.k === 'gate'
              ? '被挡'
              : '命中'
            : o.k === 'gate' && d < o.aperture
              ? '穿孔'
              : '板外',
        );
      }
    }
    return output('交点 x = x₀ + td　 轴距 = |x − x板心|');
  }
  function read(w, key) {
    const item = C.resolve(w, key);
    if (!item) return null;
    const x = item.data;
    return {
      si: D.isSI(w, item.host),
      position: xyz(x),
      velocity: D.vel(x),
      type: item.k,
      frame: w.frame,
      instrument: instrument(w, item),
      ion: D.ion(w),
      ...(item.k === 'cell' ? D.gas(x) : {}),
      ...(item.k === 'm' ? { bond: x.bond, rv: x.rv, ...D.molecule(x, w.rules.strength) } : {}),
      ...(item.k === 'beam' ? { path: D.ray(w, x).map((b) => b.target?.id || null) } : {}),
    };
  }
  // A numerical forecast is made on a copy BEFORE the live frame. Only the
  // authoritative integrator receives the recorder for the five substeps.
  function before(w, key) {
    const start = read(w, key);
    if (!start) return null;
    const pair = pairState(w, key);
    const uid = C.resolve(w, key).p?.uid || pair?.e;
    const prediction = D.step(N.snapshot(w));
    const sample = read(prediction, key);
    return {
      key,
      start,
      sample,
      pair,
      terms: uid ? charges(w, uid) : [],
      uid,
      field: D.internalField(w.rules),
      rules: { ...w.rules },
      trace: pair ? { e: pair.e, p: pair.p, steps: [] } : null,
    };
  }
  function after(log, w) {
    if (!log) return null;
    const { key, start, pair, sample, trace, field } = log;
    const actual = read(w, key);
    const next = actual && sample;
    const error = next ? norm(diff(sample.position, actual.position)) : null;
    const delta = actual
      ? times(diff(actual.velocity, start.velocity), 1 / (start.si ? D.macro.dt : D.DT))
      : null;
    const events = w.events
      .filter((e) => e.frame === w.frame)
      .map((e) => ({ type: e.type, text: e.text, energy: e.energy, r: e.r, time: e.time }));
    for (const s of trace?.steps || []) {
      // Independent position identity using the half-step velocity. A plane or
      // contact correction during free travel can leave a nonzero residual.
      const freeDrift = offset(s.r0, s.halfV, s.dt);
      s.positionResidual = norm(diff(s.r1, freeDrift));
      s.acceleration = times(diff(s.halfV, s.v0), 2 / s.dt);
      if (pair.bound) {
        const calc = (r) =>
          times(
            offset(times(r, K.chargeFactor(pair.strength, inner(r, r))), field || V(0, 0, 0)),
            -1 / K.mu,
          );
        const a0 = calc(s.r0),
          check = offset(s.v0, a0, s.dt / 2);
        s.formulaR = offset(s.r0, check, s.dt);
        s.formulaV = offset(check, calc(s.formulaR), s.dt / 2);
        s.positionResidual = norm(diff(s.r1, s.formulaR));
        s.velocityResidual = norm(diff(s.v1, s.formulaV));
      }
    }
    return { ...log, actual, events, frame: w.frame, error, delta };
  }
  return { charges, pairState, before, after, read, instrument };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveAudit;
