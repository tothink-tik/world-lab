'use strict';
// A bounded drive. Each impulse is applied inside the existing force
// integrator, then the steady setting is restored before the next observation.
const LivePulse = (() => {
  const own = (o, k) => Object.hasOwn(o, k);
  const exact = (x, fields) =>
    x &&
    typeof x === 'object' &&
    !Array.isArray(x) &&
    Object.keys(x).length === fields.length &&
    fields.every((k) => own(x, k));
  const field = (axis) => (axis === 'x' ? 'field' : 'field' + axis.toUpperCase());
  const profiles = { flat: '矩形', rise: '渐强', fall: '渐弱', triangle: '三角' };
  // The drive is piecewise constant for each whole solver tick. Ramps use
  // midpoint samples; integrate the cusp exactly for odd length triangles.
  function weight(d, tick) {
    const n = d.steps;
    if (tick < 0 || tick >= n) return 0;
    const u = (tick + 0.5) / n;
    if (d.profile === 'rise') return u;
    if (d.profile === 'fall') return 1 - u;
    if (d.profile === 'triangle')
      return 2 * Math.min(u, 1 - u) - (2 * tick + 1 === n ? 0.5 / n : 0);
    return 1;
  }
  // Unit-amplitude impulse and displacement coefficients at a requested
  // time. No simulated positions or velocities enter these sums.
  function moments(d, dt, elapsed, offset = 0) {
    let impulse = 0,
      displacement = 0,
      first = 0;
    const n = Math.min(d.steps - offset, Math.round(elapsed / dt));
    for (let j = 0; j < n; j++) {
      const impulseJ = weight(d, j + offset) * dt;
      impulse += impulseJ;
      first += impulseJ * (j + 0.5) * dt;
    }
    displacement = elapsed * impulse - first;
    return { impulse, displacement, first };
  }
  function valid(p, macro) {
    return !!(
      exact(p, [
        'kind',
        'axis',
        'steps',
        'value',
        ...(p?.profile !== undefined ? ['profile'] : []),
      ]) &&
      (p.profile === undefined || (typeof p.profile === 'string' && own(profiles, p.profile))) &&
      p.kind === (macro ? 'thrust' : 'electric') &&
      ['x', 'y', 'z'].includes(p.axis) &&
      Number.isInteger(p.steps) &&
      p.steps > 0 &&
      p.steps <= 600 &&
      Number.isFinite(p.value) &&
      Math.abs(p.value) <= (macro ? 10000 : 1)
    );
  }
  function check(w) {
    const p = w.pulse;
    if (
      !exact(p, ['drive', 'at', 'target']) ||
      !valid(p.drive, !!w.macro) ||
      !Number.isInteger(p.at) ||
      p.at < 0 ||
      p.at > w.frame ||
      p.at + p.drive.steps <= w.frame ||
      !Number.isSafeInteger(p.target) ||
      p.target < 1
    )
      return false;
    const o = w.bodies.find((o) => o.id === p.target);
    if (!o || o.pin || o.held) return false;
    if (w.macro) return o.k === 'ball' && Math.abs(o['f' + p.drive.axis] + p.drive.value) <= 1e5;
    return (
      (o.k === 'p' || o.k === 'e' || (o.k === 'ion' && o.protons !== o.electrons)) &&
      Math.abs((w.rules[field(p.drive.axis)] || 0) + p.drive.value) <= 1 + 1e-12
    );
  }
  function install(w, id, drive) {
    if (w.pulse) throw Error('上一次脉冲尚未结束');
    w.pulse = { drive: structuredClone(drive), at: w.frame, target: id };
    if (!check(w)) {
      delete w.pulse;
      throw Error('脉冲强度或受力对象不适用，请选带电粒子或可动球');
    }
  }
  const describe = (d) =>
    (d.profile ? profiles[d.profile] : '') +
    (d.kind === 'thrust' ? '推力器' : '电偏转器') +
    ' ' +
    d.axis.toUpperCase() +
    ' ' +
    Number(d.value.toPrecision(6)) +
    (d.kind === 'thrust' ? ' N' : ' V/Å');
  function engage(w, metric) {
    const p = w.pulse;
    if (!p) return null;
    if (!check(w)) {
      delete w.pulse;
      return { error: '脉冲对象或条件已改变，停止供能' };
    }
    const d = p.drive,
      o = w.bodies.find((x) => x.id === p.target);
    const host = w.macro ? o : w.rules,
      key = w.macro ? 'f' + d.axis : field(d.axis),
      previous = host[key];
    host[key] = (previous || 0) + d.value * weight(d, w.frame - p.at);
    return {
      begin() {
        if (w.frame === p.at + 1) metric(w, 'pulse', describe(d) + ' · 接通', o, { active: true });
      },
      end() {
        if (previous === undefined) delete host[key];
        else host[key] = previous;
        if (w.frame >= p.at + d.steps) {
          delete w.pulse;
          metric(w, 'pulse', describe(d) + ' · 断开', o, { active: false });
        } else if (!check(w)) {
          delete w.pulse;
          metric(w, 'pulse', '受力对象改变，提前断开', o, { active: false, interrupted: true });
          w.stop = true;
        }
      },
    };
  }
  // Accumulated work is force times measured displacement along the selected
  // axis. The free-flight solution below is independent of the sampled path.
  function observer(start, o, dt, charge) {
    if (!start.pulse || !o || o.id !== start.pulse.target) return null;
    const { drive: d, at } = start.pulse;
    const steps = d.steps + at - start.frame;
    const force = d.value * (start.macro ? 1 : charge);
    let displacement = 0,
      work = 0,
      impulse = 0,
      prior = o[d.axis],
      last = 0,
      valid = true;
    return (body, tick) => {
      if (tick <= steps) {
        if (!body || body.k !== o.k || body.id !== o.id) valid = false;
        else if (tick > last) {
          if (tick !== last + 1) valid = false;
          const active = force * weight(d, tick - 1 + start.frame - at);
          work += active * (body[d.axis] - prior);
          impulse += active * dt;
          prior = body[d.axis];
          last = tick;
          displacement = body[d.axis] - o[d.axis];
        }
      }
      return {
        pulseWork: valid ? (d.profile ? work : force * displacement) : null,
        pulseImpulse: valid ? (d.profile ? impulse : force * dt * Math.min(tick, steps)) : null,
      };
    };
  }
  function reference(w, o, mass, charge, elapsed, dt, test) {
    const pulse = w.pulse,
      d = pulse.drive;
    if (
      !o ||
      o.id !== pulse.target ||
      o.held ||
      o.pin ||
      w.bodies.some((a) => a !== o && !['meter', 'timer', 'probe'].includes(a.k)) ||
      w.springs?.length ||
      w.macro?.air ||
      w.macro?.fluid ||
      w.rules.magX ||
      w.rules.magY ||
      w.rules.magZ
    )
      return;
    const { impulse, displacement, first } = moments(d, dt, elapsed, w.frame - pulse.at);
    const f = d.value * (w.macro ? 1 : charge),
      driver = f / mass;
    const label = d.profile ? '分段驱动冲量与时间矩' : '分段恒力解析解';
    for (const k of 'xyz') {
      const v = o['v' + k],
        g = k === 'z' ? -(w.macro || w.rules).gravity : w.macro?.['g' + k] || 0;
      const a = g + (w.macro ? o['f' + k] : charge * (w.rules[field(k)] || 0)) / mass;
      const extra = k === d.axis ? driver : 0;
      test('pos' + k, o[k] + v * elapsed + (a * elapsed ** 2) / 2 + extra * displacement, label);
      test('vel' + k, v + a * elapsed + extra * impulse, label);
      if (k === d.axis) {
        test('pulseImpulse', f * impulse, '按通电时长累计冲量');
        test(
          'pulseWork',
          f * (v * impulse + a * first + (extra * impulse ** 2) / 2),
          '分段功与动能增量',
        );
      }
    }
  }
  return {
    valid,
    check,
    describe,
    install,
    engage,
    observer,
    reference,
    profiles,
    weight,
    moments,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LivePulse;
