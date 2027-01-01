'use strict';
// Read the accepted 3D states on the independent zero-page replay. Do not
// reuse the trajectory predictor or call the solver a second time here.
const LivePhysicsAudit = (() => {
  const D =
    typeof module === 'object' && module.exports ? require('./live-dynamics') : LiveDynamics;
  const coords = ['x', 'y', 'z'];
  const pos = (o) => coords.map((k) => o[k]),
    vel = (o) => coords.map((k) => o['v' + k]);
  const norm = (x) => Math.hypot(...x);
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  const add = (a, b, m = 1) => a.map((x, i) => x + m * b[i]);
  const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  const scale = (a, m) => a.map((x) => m * x);
  const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a];
  const round = (x) => +x.toPrecision(8);
  function observer(design, w, index) {
    if (!design?.flight && !design?.probe) return null;
    const primary = !!design.flight,
      macro = !!w.macro,
      r = w.rules;
    const list = w.bodies.filter((o) => !['meter', 'timer'].includes(o.k));
    const tag = primary ? (macro ? '重力与推力' : '电场与磁场') : '双原子';
    if (
      list.length !== (primary ? 1 : 2) ||
      list.some((o) => o.pin || o.held) ||
      w.springs?.length ||
      w.macro?.air ||
      w.macro?.fluid
    )
      throw Error('当前装置不适合独立收支核对');
    let n = 0;
    const record = [];
    function bound(i, name, unit, amount, denom) {
      const adjusted = Math.abs(amount) / Math.max(1, Math.abs(denom));
      if (!Number.isFinite(adjusted)) throw Error(name + ' 未取得有限数值');
      if (!record[i] || adjusted > record[i].relative)
        record[i] = { name, unit, step: n, absolute: Math.abs(amount), relative: adjusted };
    }
    const [a, b] = list;
    let advance;
    if (primary) {
      const m = D.mass(a),
        q = D.charge(a),
        h = macro ? D.macro.dt : D.DT;
      const field = macro ? [0, 0, 0] : [r.magX || 0, r.magY || 0, r.magZ || 0];
      const steady = macro
        ? [a.fx + m * w.macro.gx, a.fy + m * w.macro.gy, a.fz - m * w.macro.gravity]
        : [q * (r.field || 0), q * (r.fieldY || 0), q * (r.fieldZ || 0) - m * (r.gravity || 0)];
      const drive = w.pulse?.drive,
        offset = w.pulse ? w.frame - w.pulse.at : 0;
      const v = vel(a),
        energy = 0.5 * m * dot(v, v);
      let last = pos(a),
        work = 0,
        impulse = [0, 0, 0];
      advance = (scene) => {
        const body = D.byId(scene, a.id);
        const position = pos(body),
          delta = sub(position, last),
          u = vel(body);
        const f = steady.slice();
        if (drive)
          f[coords.indexOf(drive.axis)] +=
            (macro ? 1 : q) * drive.value * D.pulse.weight(drive, n - 1 + offset);
        work += dot(f, delta);
        // Integral of q v × B dt equals q Δr × B for a constant B.
        impulse = add(add(impulse, f, h), cross(delta, field), q * 1e-5);
        const p = scale(sub(u, v), m),
          K = 0.5 * m * dot(u, u);
        bound(
          0,
          '冲量与动量变化',
          macro ? 'N·s' : 'eV·fs/Å',
          norm(sub(p, impulse)),
          norm(impulse) + m * (norm(v) + norm(u)),
        );
        bound(
          1,
          macro ? '外力功与动能变化' : '电场与重力做功，磁场无功',
          macro ? 'J' : 'eV',
          K - energy - work,
          K + energy + Math.abs(work),
        );
        last = position;
      };
    } else {
      const m = D.mass(a),
        k = D.mass(b),
        total = m + k;
      const center = (x, y) => scale(add(scale(x, m), y, k), 1 / total);
      const start = center(pos(a), pos(b)),
        drift = center(vel(a), vel(b));
      const initial = norm(sub(pos(a), pos(b))),
        load = w.pull;
      let distance = initial,
        work = 0;
      const tension = (r) => (load ? (load.force ?? load.k * (load.length - r)) : 0);
      advance = (scene) => {
        const x = D.byId(scene, a.id),
          y = D.byId(scene, b.id),
          p = pos(x),
          q = pos(y);
        const centroid = center(p, q),
          reference = add(start, drift, n * D.DT);
        const dv = sub(center(vel(x), vel(y)), drift);
        bound(
          0,
          '双体总动量',
          'eV·fs/Å',
          total * norm(dv),
          m * norm(vel(x)) + k * norm(vel(y)) + total * norm(drift),
        );
        bound(1, '质心匀速运动', 'Å', norm(sub(centroid, reference)), norm(reference));
        if (load) {
          const next = norm(sub(p, q));
          work += ((next - distance) * (tension(distance) + tension(next))) / 2;
          const analytic =
            load.force !== undefined
              ? load.force * (next - initial)
              : 0.5 * load.k * ((initial - load.length) ** 2 - (next - load.length) ** 2);
          bound(2, '加载功与外势下降', 'eV', work - analytic, Math.abs(work) + Math.abs(analytic));
          distance = next;
        }
      };
    }
    return {
      step(scene) {
        n++;
        advance(scene);
      },
      finish() {
        const tolerance = 1e-7;
        const passed = n > 0 && record.every((x) => x.relative <= tolerance);
        return {
          stage: index,
          tag,
          frames: n,
          tolerance,
          passed,
          checks: record.map((x) => ({
            ...x,
            absolute: round(x.absolute),
            relative: round(x.relative),
          })),
        };
      },
    };
  }
  return { observer };
})();
if (typeof module === 'object' && module.exports) module.exports = LivePhysicsAudit;
