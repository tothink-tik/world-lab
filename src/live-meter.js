'use strict';
// Physical instruments sample committed solver states, never interpolated poses.
const LiveMeter = (() => {
  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./physics.js') : WorldPhysics;
  const M = node ? require('./macro-physics.js') : MacroPhysics;
  const { norm, diff } = P;
  const defaults = {
    subject: 0,
    reference: 0,
    channel: 'speed',
    every: 1,
    threshold: 1,
    edge: 'rising',
    samples: 0,
    crossings: 0,
  };
  const channels = {
    az: ['Z 加速度', 'm/s²'],
    speed: ['速率', 'm/s'],
    vx: ['X 速度', 'm/s'],
    vy: ['Y 速度', 'm/s'],
    vz: ['Z 速度', 'm/s'],
    z: ['高度', 'm'],
    distance: ['距离', 'm'],
    angularSpeed: ['角速率', 'rad/s'],
    actualAcceleration: ['加速度', 'm/s²'],
    meanNormal: ['法向力', 'N'],
    meanTangent: ['切向力', 'N'],
    meanJoint: ['轴承合力', 'N'],
    meanAxleTorque: ['转轴力矩', 'N·m'],
    meanPiston: ['活塞净力', 'N'],
    meanGuide: ['导轨反力', 'N'],
    kinetic: ['平动动能', 'J'],
    rotational: ['转动动能', 'J'],
    energy: ['物体机械能', 'J'],
    buoyancy: ['浮力', 'N'],
    sphereK: ['球温', 'K'],
    bathHeat: ['吸收热量', 'J'],
    load: ['弹簧拉力', 'N'],
    extension: ['弹簧伸长', 'm'],
    rate: ['轴相对角速度', 'rad/s'],
    pressure: ['气体压强', 'kPa'],
    temperature: ['温度', 'K'],
    volume: ['气相容积', 'L'],
    liquid: ['溶解量', 'mmol'],
    stroke: ['活塞位移', 'm'],
    force: ['压差推力', 'N'],
    gasWork: ['气体做功', 'J'],
    work: ['扣背压净功', 'J'],
    power: ['压差功率', 'W'],
  };
  const gasChannels = Object.keys(channels).slice(Object.keys(channels).indexOf('pressure'));
  const eligible = (o) => M.isBody(o) || o?.k === 'cell';
  const find = (w, id) => w.bodies.find((o) => o.id === id);
  const names = Object.fromEntries(
    Object.entries(channels).map(([k, [name, unit]]) => [k, name + ' · ' + unit]),
  );
  const available = (o) =>
    Object.fromEntries(
      Object.entries(names).filter(
        ([k]) =>
          !o ||
          (gasChannels.includes(k) === (o.k === 'cell') &&
            (!['buoyancy', 'sphereK', 'bathHeat'].includes(k) || M.isBall(o))),
      ),
    );
  const ok = (w, o) =>
    eligible(find(w, o.subject)) && Object.hasOwn(available(find(w, o.subject)), o.channel);
  function reset(o) {
    for (const k of ['reading', 'low', 'high', 'sum', 'readAt', 'lastCrossing']) delete o[k];
    o.samples = o.crossings = 0;
  }
  function valid(w) {
    for (const o of w.bodies.filter((b) => b.k === 'meter')) {
      if (
        !w.macro ||
        !Object.hasOwn(channels, o.channel) ||
        !['rising', 'falling', 'both', 'off'].includes(o.edge) ||
        !Number.isInteger(o.every) ||
        o.every < 1 ||
        o.every > 400 ||
        !Number.isFinite(o.threshold) ||
        Math.abs(o.threshold) > 1e12 ||
        ![o.samples, o.crossings, o.subject, o.reference].every(
          (x) => Number.isSafeInteger(x) && x >= 0,
        ) ||
        (o.subject && !ok(w, o)) ||
        (o.reference && !M.isBody(find(w, o.reference))) ||
        (o.subject && o.reference === o.subject) ||
        o.crossings > o.samples ||
        (o.lastCrossing !== undefined &&
          (!Number.isFinite(o.lastCrossing) || o.lastCrossing < 0)) ||
        (o.samples &&
          (!Number.isSafeInteger(o.readAt) ||
            o.readAt < 0 ||
            o.readAt > w.frame ||
            ![o.reading, o.low, o.high, o.sum].every(Number.isFinite) ||
            o.reading < o.low ||
            o.reading > o.high)) ||
        (!o.samples && [o.low, o.high, o.reading, o.sum, o.readAt].some((x) => x !== undefined))
      )
        return false;
    }
    return true;
  }
  function read(w, o) {
    const b = find(w, o.subject),
      k = o.channel;
    if (!b || !ok(w, o)) return null;
    if (b.k === 'cell') {
      if (k === 'temperature') return M.pneumatics.temperature(b);
      if (k === 'volume') return b.volume;
      if (k === 'pressure' || k === 'liquid') return M.pneumatics.gas(b)[k];
      const p = M.pneumatics.pairs(w).find((p) => p.c === b);
      return p ? M.pneumatics.read(p)[k === 'stroke' ? 'x' : k] : null;
    }
    if (k === 'az') return b.stepReading?.actualAcceleration?.z ?? null;
    if (k === 'sphereK') return b.tempK ?? null;
    if (k === 'bathHeat') return b.tempK == null ? null : b.bathHeat || 0;
    if (k === 'buoyancy') return norm(M.buoyancy(w.macro, b));
    if (k === 'distance') return norm(diff(b, find(w, o.reference) || o));
    if (k === 'angularSpeed') return norm(M.body.spin(b));
    if (['z', 'vx', 'vy', 'vz'].includes(k)) return b[k];
    if (['kinetic', 'rotational', 'energy', 'speed'].includes(k)) return M.read(w.macro, b, w)[k];
    if (k === 'load' || k === 'extension' || k === 'rate') {
      const joint = k === 'rate';
      const item = (joint ? M.body.hinges(w) : M.coupling.pairs(w)).find(
        ({ a, b: right }) =>
          (a === b && (!o.reference || right.id === o.reference)) ||
          (right === b && (!o.reference || a.id === o.reference)),
      );
      return item ? (joint ? M.body.jointRead(item).rate : M.coupling.read(item)[k]) : null;
    }
    const v = b.stepReading?.[k];
    return v ? norm(v) : null;
  }
  function reconcile(w) {
    for (const m of w.bodies) {
      if (m.k !== 'meter' || !m.samples) continue;
      if (
        !ok(w, m) ||
        (['load', 'extension', 'rate', 'stroke', 'force', 'gasWork', 'work', 'power'].includes(
          m.channel,
        ) &&
          !Number.isFinite(read(w, m)))
      )
        reset(m);
    }
  }
  function step(w, metric) {
    for (const o of w.bodies) {
      if (o.k !== 'meter' || !o.subject || (o.readAt != null && w.frame - o.readAt < o.every))
        continue;
      const value = read(w, o);
      if (!Number.isFinite(value)) {
        if (o.samples) reset(o);
        continue;
      }
      const prev = o.reading;
      const up = prev < o.threshold && value >= o.threshold,
        down = prev > o.threshold && value <= o.threshold;
      const seconds = w.frame * M.dt;
      if ((up || down) && (o.edge === 'both' || o.edge === (up ? 'rising' : 'falling'))) {
        o.crossings++;
        o.lastCrossing = seconds;
        const [label, unit] = channels[o.channel];
        metric(
          w,
          'meter',
          `仪表 ${o.id} · ${label}${up ? '升至' : '降至'} ${+value.toPrecision(5)} ${unit}`,
          o,
          {
            target: o.subject,
            value,
            threshold: o.threshold,
            seconds,
            channel: o.channel,
            direction: up ? 'positive' : 'negative',
            previous: prev,
            previousFrame: o.readAt,
          },
        );
      }
      o.reading = value;
      o.low = Math.min(o.low ?? value, value);
      o.high = Math.max(o.high ?? value, value);
      o.sum = (o.sum || 0) + value;
      o.samples++;
      o.readAt = w.frame;
    }
  }
  function detach(w, id) {
    for (const o of w.bodies)
      if (o.k === 'meter' && (o.subject === id || o.reference === id)) {
        if (o.subject === id) o.subject = 0;
        if (o.reference === id) o.reference = 0;
        reset(o);
      }
  }
  return {
    defaults,
    channels,
    names,
    eligible,
    available,
    gasChannels,
    ok,
    valid,
    read,
    reset,
    reconcile,
    step,
    detach,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveMeter;
