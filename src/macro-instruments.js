'use strict';
// The solver calls segment() for each actual straight drift, including the pieces
// before and after an impact. Position corrections and editor movements are not drifts.
const MacroInstruments = (() => {
  const P = typeof module === 'object' && module.exports ? require('./physics.js') : WorldPhysics;
  const { diff, inner, norm, offset, times, xyz, V } = P;
  const zero = () => V(0, 0, 0);
  const eps = 1e-10;

  function begin(w, balls, dt, metric) {
    const start = (w.frame - 1) * dt;
    const sums = new Map();
    const pending = [];
    const sensors = w.bodies.filter((o) => o.k === 'timer' || o.k === 'probe').map((o) =>
      o.k === 'timer'
        ? { o, n: P.basis(o).n }
        : { o, inside: new Set(o.inside) },
    );
    for (const b of balls) {
      delete b.stepReading;
      if (!b.pin && !b.held)
        sums.set(b, { v: V(b.vx, b.vy, b.vz), normal: zero(), tangent: zero() });
    }
    // All impulses, including low-speed support, contribute to the frame average.
    function contact(a, b, n, impulse, closing, impact, elapsed, before) {
      const normal = times(n, inner(impulse, n));
      const tangent = diff(impulse, normal);
      for (const [body, sign] of [[a, 1], [b, -1]]) {
        const s = sums.get(body);
        if (!s) continue;
        s.normal = offset(s.normal, normal, sign);
        s.tangent = offset(s.tangent, tangent, sign);
      }
      if (!impact) return;
      if (b.k === 'plane') b.impacts = (b.impacts || 0) + 1;
      const target = b.k === 'plane' ? '平面' : '球';
      const action = b.solid === 'stick' ? '吸附于' : '接触';
      const text = `球 ${a.id} ${action}${target} ${b.id} · 法向接近速度 ${+closing.toFixed(3)} m/s`;
      metric(w, 'hit', text, a, {
        target: b.id, closing, seconds: start + elapsed, normalImpulse: normal, tangentImpulse: tangent,
        ...(before ? {
          before, after: [a, b].map((o) => o.pin || o.held ? zero() : V(o.vx, o.vy, o.vz)),
          masses: [a.massKg, b.massKg], supported: !!(a.pin || a.held || b.pin || b.held),
          point: offset(a, n, -a.radius),
        } : {}),
      });
    }
    function segment(b, v, duration, elapsed) {
      if (!sensors.length || b.held) return;
      const speed = norm(v);
      for (const { o, n, inside } of sensors) {
        const d = diff(b, o);
        const note = (type, t, direction) => {
          t = Math.min(duration, Math.max(0, t));
          pending.push({
            type, b, o, point: offset(b, v, t), speed, direction, seconds: start + elapsed + t,
          });
        };
        if (n) {
          // Half-open time interval (0, duration] prevents duplicate boundary hits.
          const signed = inner(n, d), vn = inner(n, v);
          if (Math.abs(signed) <= eps || signed * vn >= 0) continue;
          const direction = vn > 0 ? 'positive' : 'negative';
          if (o.direction !== 'both' && direction !== o.direction) continue;
          const t = -signed / vn;
          if (t <= duration + eps / Math.abs(vn) && norm(offset(d, v, t)) <= o.rad + eps)
            note('cross', t, direction);
          continue;
        }
        // Clip the drift to the interior of a sphere. A mere tangent is not an entry.
        const update = (yes, t) => {
          if (inside.has(b.id) === yes) return;
          if (yes) inside.add(b.id);
          else inside.delete(b.id);
          note(yes ? 'sense' : 'leave', t);
        };
        if (!speed) {
          update(norm(d) <= o.rad, 0);
          continue;
        }
        const mid = -inner(d, v) / (speed * speed);
        const near = offset(d, v, mid);
        const delta = o.rad ** 2 - inner(near, near);
        if (delta <= 0) {
          update(false, 0);
          continue;
        }
        const half = Math.sqrt(delta) / speed;
        const enter = mid - half, leave = mid + half;
        const tol = eps / speed;
        if (leave <= tol || enter > duration + tol) {
          update(false, 0);
          continue;
        }
        if (enter > tol) update(false, 0);
        update(true, enter);
        if (leave <= duration + tol) update(false, leave);
      }
    }
    function flush() {
      // Sort across all balls and instruments, independently of their creation order.
      pending.sort((a, b) => a.seconds - b.seconds);
      for (const { type, b, o, point, speed, direction, seconds } of pending) {
        const data = { ...point, target: o.id, speed, seconds };
        let message;
        if (type === 'cross') {
          data.direction = direction;
          const last = b.lastGate;
          if (last && last.id !== o.id && seconds - last.seconds > 1e-12) {
            data.fromGate = last.id;
            data.interval = seconds - last.seconds;
            data.distance = norm(diff(point, last));
            data.displacementRate = data.distance / data.interval;
          }
          b.lastGate = { id: o.id, ...point, seconds };
          message = (direction === 'positive' ? '正向' : '反向') + '过门 ' + o.id;
          if (data.interval) message += ' · Δt ' + +data.interval.toFixed(6) + ' s';
        } else message = (type === 'sense' ? '进入' : '离开') + '探针 ' + o.id;
        if (type !== 'leave') {
          o.hits++;
          o.siSpeed = true;
          o.lastSpeed = speed;
          o.latest = { ...data, id: b.id };
        }
        metric(w, type, `球 ${b.id} ${message} · ${+speed.toFixed(4)} m/s`, b, data);
      }
      pending.length = 0;
    }
    function finish() {
      for (const { o, inside } of sensors) {
        if (inside) o.inside = balls.filter((b) => inside.has(b.id)).map((b) => b.id);
      }
      for (const [b, s] of sums) {
        b.stepReading = {
          frame: w.frame,
          normalImpulse: s.normal,
          tangentImpulse: s.tangent,
          meanNormal: times(s.normal, 1 / dt),
          meanTangent: times(s.tangent, 1 / dt),
          actualAcceleration: times(diff(V(b.vx, b.vy, b.vz), s.v), 1 / dt),
        };
      }
    }
    return { contact, segment, flush, finish };
  }
  return { begin };
})();
if (typeof module === 'object' && module.exports) module.exports = MacroInstruments;
