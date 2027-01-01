'use strict';
// The numbers here describe a single integration interval. Never add a
// last-instant drag or spring force to averaged contact forces.
const LiveBalance = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const P = node ? require('./physics.js') : WorldPhysics;
  const M = D.macro,
    B = M.body;
  const { V, offset, diff, norm, times } = P;
  const zero = () => V(0, 0, 0);
  const format = (x) => (Number.isFinite(x) ? String(+x.toPrecision(6)) : '—');
  const data = [
    ['weight', '重力', '#ffb96e'],
    ['applied', '外力', '#fc9edd'],
    ['drag', '介质阻力', '#b9aeff'],
    ['buoyancy', '浮力', '#529eff'],
    ['spring', '弹力', '#73e8f5'],
    ['meanJoint', '转轴', '#ffda8d'],
    ['meanPiston', '活塞', '#7eebee'],
    ['meanGuide', '导轨', '#c6a2ff'],
    ['meanRod', '杆合力', '#63e6d6'],
    ['meanNormal', '法向', '#7ef9c8'],
    ['meanTangent', '切向', '#80caff'],
  ];
  const surface = (o) => o?.k === 'board' || o?.k === 'plane';
  const eligible = (w, o) => !!w.macro && (M.isBody(o) || surface(o));
  const pairable = (w, a, b) =>
    eligible(w, a) && eligible(w, b) && a.id !== b.id && (M.isBody(a) || M.isBody(b));
  function targets(w, o) {
    if (!eligible(w, o)) return [];
    return w.bodies.filter((b) => pairable(w, o, b));
  }
  function pair(w, a, b, edited = false) {
    if (!pairable(w, a, b)) return null;
    const wall = surface(a) ? a : surface(b) ? b : null;
    const linked = w.hinges?.some((s) => B.between(s, a.id, b.id));
    const mode = linked
      ? 'hinge'
      : (surface(a) || B.fixed(a)) && (surface(b) || B.fixed(b))
        ? 'fixed'
        : wall?.solid || 'bounce';
    const law = B.contactLaw(a, b);
    const limiting = a.rest === b.rest ? null : a.rest < b.rest ? a : b;
    const normal = wall ? P.basis(wall).n : null;
    // Read either end. The stored impulse is the one acting on its owner.
    const read = (o, id) =>
      !edited && o.stepReading?.frame === w.frame
        ? o.stepReading.ledger?.peers.find((r) => r.id === id)
        : null;
    const front = read(a, b.id),
      contact = front || read(b, a.id);
    const sign = front ? 1 : -1;
    const pulse = contact
      ? {
          normal: times(contact.normal, sign),
          tangent: times(contact.tangent, sign),
          impacts: contact.impacts,
        }
      : null;
    let reason;
    if (mode === 'pass') reason = '平面放行，不施加接触冲量。';
    else if (mode === 'stick') reason = '吸附面接触后固定物体，反弹参数不起作用。';
    else if (mode === 'hinge') reason = '这两个零件共用转轴，求解器跳过它们彼此的碰撞。';
    else if (mode === 'fixed') reason = '两端均固定，没有可运动的接触体。';
    else {
      reason = limiting
        ? B.name(limiting) + ' 的恢复系数较小。继续提高另一端不会增加回弹。'
        : '双方恢复系数相同。只提高其中一端不会增加回弹。';
      if (!law.mu) reason += ' 一端摩擦为零，切向摩擦也为零。';
      if (pulse && !pulse.impacts) reason += ' 本步为持续接触或支撑，未触发新的反弹。';
    }
    return { mode, law, normal, reason, pulse, limiting: limiting?.id ?? null };
  }
  function forces(w, o, edited = false) {
    if (!w.macro || !M.isBody(o)) return null;
    const s = !edited && o.stepReading?.frame === w.frame ? o.stepReading : null;
    const l = s?.ledger;
    const raw = l ? null : M.read(w.macro, o, w);
    const instant = raw && {
      weight: raw.weight,
      applied: V(o.fx, o.fy, o.fz),
      drag: raw.drag,
      buoyancy: raw.buoyancy,
      spring: raw.spring,
    };
    const rows = data.map(([key, label, color]) => {
      const vector = (l ? l[key] || s[key] : instant[key]) || zero();
      return { key, label, color, vector, value: norm(vector) };
    });
    const sum = rows.reduce((a, r) => offset(a, r.vector), zero());
    const inertial = l ? times(s.actualAcceleration, l.mass) : null;
    const error = l ? norm(diff(sum, inertial)) : null;
    const scale = Math.max(1, ...rows.map((r) => r.value));
    const uncertain = !!(w.solverLimited || w.eventLimit);
    let note;
    if (!l) {
      note = B.fixed(o)
        ? '当前固定或抓取中。仅列外载，未估计固定端反力。'
        : edited
          ? '本步修改过条件。以下为当前自由受力，推进一步后核对接触与约束。'
          : '尚无完整步的测量。以下只计当前自由受力，推进一步后核对。';
    } else if (uncertain) note = '本步达求解或事件上限，不能据此判定受力平衡。';
    else if (error > 1e-7 * scale) note = '分力与速度变化未闭合。检查约束、固定与干预记录。';
    else note = '本步各分力之和与 mΔv/Δt 一致。';
    return {
      rows,
      sum,
      inertial,
      error,
      note,
      uncertain,
      measured: !!l,
      complete: !!l && !uncertain && error <= 1e-7 * scale,
      frame: w.frame,
    };
  }
  const xyz = (v) => [v.x, v.y, v.z].map(format).join(' / ');
  function markdown(tape, o, peer) {
    const w = tape.now;
    if (!eligible(w, o)) return '';
    const edited = tape.edits.has(w.frame) && w.frame > 0;
    const f = forces(w, o, edited),
      p = pair(w, o, peer, edited);
    const lines = ['## 参数与受力核对 · ' + B.name(o) + ' · 第 ' + w.frame + ' 步', ''];
    if (p) {
      lines.push('接触对象为' + B.name(peer) + '。' + p.reason);
      if (p.mode === 'bounce')
        lines.push(
          '材料配对上限 e = min(' +
            o.rest +
            ', ' +
            peer.rest +
            ') = ' +
            format(p.law.rest) +
            '，μ = √(' +
            o.mu +
            ' × ' +
            peer.mu +
            ') = ' +
            format(p.law.mu) +
            '。',
        );
      if (p.pulse)
        lines.push(
          '前者承受的法向冲量为 ' +
            xyz(p.pulse.normal) +
            ' N·s，切向为 ' +
            xyz(p.pulse.tangent) +
            ' N·s。',
        );
    }
    if (f) {
      lines.push(
        '',
        f.measured ? '本步平均力，Δt = ' + M.dt + ' s。' : '即时自由受力。',
        f.note,
        '',
        '| 分量 | X (N) | Y (N) | Z (N) |',
        '|---|---:|---:|---:|',
      );
      for (const r of f.rows)
        lines.push('| ' + r.label + ' | ' + xyz(r.vector).replaceAll(' / ', ' | ') + ' |');
      lines.push('| 已列分力和 | ' + xyz(f.sum).replaceAll(' / ', ' | ') + ' |');
      if (f.inertial)
        lines.push(
          '',
          'mΔv/Δt 为 ' +
            xyz(f.inertial) +
            ' N，差值模长为 ' +
            format(f.error) +
            ' N。此项只核对模拟内部的动量变化。',
        );
    }
    return lines.join('\n');
  }
  return { data, eligible, targets, pair, forces, format, xyz, markdown };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveBalance;
