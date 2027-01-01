'use strict';
// The solver calls segment() for each actual straight drift, including the pieces
// before and after an impact. Position corrections and editor movements are not drifts.
const MacroInstruments = (() => {
  const P = typeof module === 'object' && module.exports ? require('./physics.js') : WorldPhysics;
  const B = typeof module === 'object' && module.exports ? require('./macro-body.js') : MacroBody;
  const { diff, inner, norm, offset, times, xyz, V } = P;
  const zero = () => V(0, 0, 0);
  const eps = 1e-10;

  function begin(w, balls, dt, metric) {
    const start = (w.frame - 1) * dt;
    const sums = new Map();
    const pending = [];
    const sensors = w.bodies
      .filter((o) => o.k === 'timer' || o.k === 'probe')
      .map((o) => (o.k === 'timer' ? { o, n: P.basis(o).n } : { o, inside: new Set(o.inside) }));
    for (const b of balls) {
      delete b.stepReading;
      if (!b.pin && !b.held)
        sums.set(b, { v: V(b.vx, b.vy, b.vz), spin: B.spin(b), normal: zero(), tangent: zero() });
    }
    function rod(o, n, j) {
      const s = sums.get(o);
      if (s) s.rod = offset(s.rod || zero(), n, j);
    }
    // All impulses, including low-speed support, contribute to the frame average.
    function reaction(o, kind, v, t = 1) {
      const s = sums.get(o);
      if (s) s[kind] = offset(s[kind] || zero(), v, t);
    }
    function contact(a, b, n, impulse, closing, impact, elapsed, before, point, state) {
      const normal = times(n, inner(impulse, n));
      const tangent = diff(impulse, normal);
      for (const [body, sign] of [
        [a, 1],
        [b, -1],
      ]) {
        const s = sums.get(body);
        if (!s) continue;
        // Multiple contact iterations can occur within one display frame.
        // Keep impulses per physical peer rather than summing their magnitudes.
        if (inner(impulse, impulse) > 1e-30 || impact) {
          const peer = body === a ? b : a;
          s.peers ??= new Map();
          const record = s.peers.get(peer.id) || {
            id: peer.id,
            normal: zero(),
            tangent: zero(),
            impacts: 0,
          };
          record.normal = offset(record.normal, normal, sign);
          record.tangent = offset(record.tangent, tangent, sign);
          if (impact) record.impacts++;
          s.peers.set(peer.id, record);
        }
        s.normal = offset(s.normal, normal, sign);
        s.tangent = offset(s.tangent, tangent, sign);
      }
      if (!impact) return;
      if (b.k === 'plane' || b.k === 'board') b.impacts = (b.impacts || 0) + 1;
      const target = B.name(b);
      const action = b.solid === 'stick' ? '吸附于' : '接触';
      const text = `${B.name(a)} ${action}${target} · 法向接近速度 ${+closing.toFixed(3)} m/s`;
      metric(w, 'hit', text, a, {
        target: b.id,
        closing,
        seconds: start + elapsed,
        normalImpulse: normal,
        tangentImpulse: tangent,
        // A fixed wall is not a second finite mass. Record the moving body's
        // actual pre/post state, including simultaneous constraint impulses.
        ...(state?.wall
          ? {
              wallMotion: {
                ...state.wall,
                after: B.speed(a),
                spinAfter: B.spin(a),
                rotationAfter: B.rotational(a),
              },
            }
          : {}),
        ...(point ? { point } : {}),
        ...(before
          ? {
              before,
              after: [a, b].map((o) => (o.pin || o.held ? zero() : V(o.vx, o.vy, o.vz))),
              masses: [a.massKg, b.massKg],
              supported: !!(a.pin || a.held || b.pin || b.held),
              point: point || offset(a, n, -a.radius),
              ...(state
                ? {
                    spinBefore: state.spin,
                    spinAfter: [B.spin(a), B.spin(b)],
                    rotationBefore: state.rotation,
                    rotationAfter: B.rotational(a) + B.rotational(b),
                  }
                : {}),
            }
          : {}),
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
            type,
            b,
            o,
            point: offset(b, v, t),
            speed,
            direction,
            seconds: start + elapsed + t,
          });
        };
        if (n) {
          // Half-open time interval (0, duration] prevents duplicate boundary hits.
          const signed = inner(n, d),
            vn = inner(n, v);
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
        const enter = mid - half,
          leave = mid + half;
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
        metric(w, type, `${B.name(b)} ${message} · ${+speed.toFixed(4)} m/s`, b, data);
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
          ledger: {
            mass: b.massKg,
            // Actual integrated contributions, not endpoint force estimates.
            weight: times(s.weight || zero(), 1 / dt),
            applied: times(s.applied || zero(), 1 / dt),
            ...(s.drag ? { drag: times(s.drag, 1 / dt) } : {}),
            ...(s.buoyancy ? { buoyancy: times(s.buoyancy, 1 / dt) } : {}),
            ...(s.spring ? { spring: times(s.spring, 1 / dt) } : {}),
            peers: s.peers ? Array.from(s.peers.values()) : [],
          },
          normalImpulse: s.normal,
          tangentImpulse: s.tangent,
          meanNormal: times(s.normal, 1 / dt),
          meanTangent: times(s.tangent, 1 / dt),
          ...(w.rods?.length ? { meanRod: times(s.rod || zero(), 1 / dt) } : {}),
          ...(w.hinges?.length
            ? {
                meanJoint: times(s.joint || zero(), 1 / dt),
                meanAxleTorque: times(s.tau || zero(), 1 / dt),
              }
            : {}),
          ...(w.pistons?.length
            ? {
                meanPiston: times(s.piston || zero(), 1 / dt),
                meanGuide: times(s.guide || zero(), 1 / dt),
              }
            : {}),
          ...(B.rigid(b) ? { angularAcceleration: times(diff(B.spin(b), s.spin), 1 / dt) } : {}),
          actualAcceleration: times(diff(V(b.vx, b.vy, b.vz), s.v), 1 / dt),
        };
      }
    }
    return { contact, rod, segment, flush, finish, reaction };
  }
  return { begin };
})();
if (typeof module === 'object' && module.exports) module.exports = MacroInstruments;
