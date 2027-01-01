'use strict';
// A response is transported as a measured dimensionless gain. The physics
// supplies scales and units, never an outcome from the candidate trajectory.
const LiveSimilarity = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics') : LiveDynamics;
  const Vector = node ? require('./live-vector-flight') : LiveVectorFlight;
  const labels = {
    plate: '匀强电场',
    flat: '矩形脉冲',
    rise: '渐强脉冲',
    fall: '渐弱脉冲',
    triangle: '三角脉冲',
    heat: '热浴供能',
    cooldown: '加热后断电',
    spring: '弹性拉伸器',
    clamp: '恒力夹具',
    launch: '自由发射',
  };
  const methods = {
    electric: '电荷与惯量归一化',
    motion: '质量与冲量归一化',
    thermal: '热容与供热时间归一化',
    length: '约化质量与加载力归一化',
    rupture: '势阱与断键时间归一化',
    flight: '飞行时间归一化',
  };
  const signals = { position: /^pos[xyz]$/, velocity: /^vel[xyz]$/ };
  const own = (obj, k) => Object.hasOwn(obj, k);
  const finite = (x) => Number.isFinite(x) && Math.abs(x) < 1e12;
  const round = (v) => Number(v.toPrecision(10));
  const clip = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const median = (a) => {
    const v = a.slice().sort((a, b) => a - b),
      mid = v.length >> 1;
    return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const numeric = [
    'lo',
    'span',
    'mass',
    'gain',
    'duration',
    'delay',
    'tick',
    'setting',
    'period',
    'geometry',
    'window',
  ];
  const keys = ['family', 'kind', 'rig', 'metric', ...numeric];
  const species = ['e', 'p', 'ion', 'ball', 'neutron', ...Object.keys(D.chemistry.channels)];
  function validate(d) {
    if (
      !d ||
      typeof d !== 'object' ||
      Array.isArray(d) ||
      !keys.every((k) => own(d, k)) ||
      Object.keys(d).length !== keys.length + Number(own(d, 'curve')) ||
      !['family', 'kind', 'rig', 'metric'].every((k) => typeof d[k] === 'string') ||
      !own(methods, d.family) ||
      !own(labels, d.rig) ||
      !species.includes(d.kind) ||
      !numeric.every((k) => finite(d[k])) ||
      d.mass <= 0 ||
      d.span <= 0 ||
      !d.gain ||
      d.tick <= 0 ||
      d.duration <= 0 ||
      d.delay < 0 ||
      d.period <= 0 ||
      d.duration > 3600 * d.tick + 1e-6 ||
      d.window <= 0 ||
      d.window > d.duration + d.delay + 1e-5 ||
      (own(d, 'curve') &&
        (!Array.isArray(d.curve) ||
          d.curve.length !== 9 ||
          d.curve.some((v) => !finite(v) || Math.abs(v) > 10) ||
          d.curve.at(-1) !== 1))
    )
      return false;
    const moving = signals.position.test(d.metric) || signals.velocity.test(d.metric);
    const drive = own(D.pulse.profiles, d.rig);
    if (d.family === 'electric')
      return moving && ['e', 'p', 'ion'].includes(d.kind) && (drive || d.rig === 'plate');
    if (d.family === 'motion') return moving && d.kind === 'ball' && drive;
    if (d.family === 'flight')
      return moving && ['ball', 'p', 'e', 'ion', 'neutron'].includes(d.kind) && d.rig === 'launch';
    if (d.family === 'thermal')
      return d.kind === 'ball' && ['heat', 'cooldown'].includes(d.rig) && d.metric === 'sphereK';
    return (
      own(D.chemistry.channels, d.kind) &&
      ['spring', 'clamp'].includes(d.rig) &&
      d.metric === (d.family === 'length' ? 'distance' : 'cleaveTime')
    );
  }
  function describe(d) {
    const symbol =
      { e: '电子', p: '质子', ion: '离子', neutron: '中子', ball: '球体' }[d.kind] ||
      (d.kind[0] === d.kind[1] ? d.kind[0].toUpperCase() + '₂' : d.kind.toUpperCase());
    const what =
      d.family === 'thermal'
        ? symbol + ' · ' + round(d.mass) + ' J/K'
        : d.kind === 'ball'
          ? symbol + ' · ' + round(d.mass) + ' kg'
          : symbol;
    const scope =
      d.family === 'electric' && d.rig !== 'plate'
        ? '偏转器'
        : d.family === 'motion'
          ? '推力器'
          : '';
    return (
      what +
      ' / ' +
      labels[d.rig] +
      scope +
      (/^(vel|pos)[xyz]$/.test(d.metric) ? ' ' + d.metric.at(-1).toUpperCase() : '')
    );
  }
  // records are the already-integrated baseline only. The final observation
  // value is intentionally NOT part of this descriptor or the source lookup.
  function profile(records, axes, goals, vector = false) {
    if (
      !records?.length ||
      axes.length !== 1 ||
      goals.length !== 1 ||
      !['target', 'observe'].includes(goals[0].op)
    )
      return null;
    const axis = axes[0],
      start = axis.stage ?? 0,
      phase = records[start],
      end = records.at(-1);
    if (!phase || !end) return null;
    const active = records.slice(start);
    if (active.some((s) => !s?.start || !s?.observer || !s?.result || s.g.until || s.g.hold))
      return null;
    const key = goals[0].key,
      control = axis.control || axis.key;
    const w = phase.start,
      subject = phase.observer.bench.a,
      a = D.byId(w, subject);
    if (!a || a.pin || a.held || end.observer.bench.a !== subject) return null;
    const dt = phase.result.dt;
    const seconds = (s) => s.result.steps * dt;
    const elapsed = active.reduce((t, s) => t + seconds(s), 0);
    if (active.some((s) => s.result.dt !== dt || s.observer.bench.a !== subject)) return null;
    const d = {
      family: '',
      kind: a.k,
      rig: '',
      metric: key,
      lo: axis.min,
      span: axis.max - axis.min,
      mass: D.mass(a),
      gain: 0,
      duration: seconds(phase),
      delay: 0,
      tick: dt,
      setting: 0,
      period: 1,
      geometry: 0,
      window: seconds(end),
    };
    const passive = active.every(
      (s) =>
        s.start.bodies.every(
          (o) => o.id === subject || ['meter', 'timer', 'probe'].includes(o.k),
        ) &&
        !s.start.springs?.length &&
        !s.start.triggers?.length,
    );
    if (passive && (signals.position.test(key) || signals.velocity.test(key))) {
      const dir = key.at(-1),
        v = signals.velocity.test(key);
      const fld = dir === 'x' ? 'field' : 'field' + dir.toUpperCase();
      if (
        !vector &&
        active.some((s) => s.start.rules.magX || s.start.rules.magY || s.start.rules.magZ)
      )
        return null;
      if (axis.drive && axis.drive.axis === dir) {
        d.family = w.macro ? 'motion' : 'electric';
        d.rig = axis.drive.profile || 'flat';
        d.duration = axis.drive.steps * dt;
        const m = D.pulse.moments(axis.drive, dt, elapsed);
        d.gain = ((w.macro ? 1 : D.charge(a)) / d.mass) * (v ? m.impulse : m.displacement);
      } else if (control === fld && !w.macro) {
        d.family = 'electric';
        d.rig = 'plate';
        let duration = 0;
        for (const s of active) {
          if (s !== phase && s.g.fixed.includes(fld)) break;
          duration += seconds(s);
        }
        d.duration = duration;
        d.gain = (D.charge(a) / d.mass) * duration * (v ? 1 : elapsed - duration / 2);
      } else if (!start && control === 'part.' + (phase.p.bench.a - 1) + '.v' + dir) {
        d.family = 'flight';
        d.rig = 'launch';
        d.duration = elapsed;
        d.gain = v ? 1 : elapsed;
      } else return null;
      d.setting = w.macro ? w.macro.air || 0 : D.charge(a);
      d.geometry = w.macro ? a.radius || 0 : 0;
    } else if (passive && w.macro && key === 'sphereK' && control === 'bench.bathPower') {
      if (
        active.some(
          (s) => s.start.macro.fluid || !s.start.macro.bathCapacity || !s.start.macro.film,
        )
      )
        return null;
      d.family = 'thermal';
      d.rig = 'heat';
      d.duration = elapsed;
      let duration = 0;
      for (const s of active) {
        if (
          s !== phase &&
          (s.g.fixed.includes('bench.bathPower') || s.action?.tune?.bathPower !== undefined)
        )
          break;
        duration += seconds(s);
      }
      d.duration = duration;
      if (duration < elapsed - 1e-9) d.rig = 'cooldown';
      d.mass = a.massKg * a.heatCapacity;
      const bath = w.macro.bathCapacity;
      d.gain = duration / (d.mass + bath);
      d.setting = bath;
      d.geometry = 4 * Math.PI * a.radius ** 2 * w.macro.film;
      d.period = 1 / (d.geometry * (1 / d.mass + 1 / bath));
    } else if (
      !w.macro &&
      ['bench.pullK', 'bench.pullF'].includes(control) &&
      ['distance', 'cleaveTime'].includes(key)
    ) {
      const b = D.byId(w, phase.observer.bench.b);
      if (
        !b ||
        b === a ||
        b.pin ||
        b.held ||
        !D.chemistry.isAtom(a) ||
        !D.chemistry.isAtom(b) ||
        active.some(
          (s) =>
            s.start.bodies.length !== 2 || s.observer.bench.b !== b.id || D.blocked(s.start, a, b),
        )
      )
        return null;
      const kind = [a.k, b.k].sort().join('');
      const channel = D.chemistry.channels[kind];
      if (
        !channel ||
        !w.chem?.edges?.some((e) => [e.a, e.b].includes(a.id) && [e.a, e.b].includes(b.id))
      )
        return null;
      const cfg = w.chem.settings,
        pair = D.chemistry.pair(a, b, cfg);
      d.family = key === 'distance' ? 'length' : 'rupture';
      d.kind = kind;
      d.rig = control === 'bench.pullK' ? 'spring' : 'clamp';
      d.mass = pair.reduced;
      const force = d.rig === 'spring' ? phase.p.bench.values.pullL - pair.r : 1;
      if (!(force > 0)) return null;
      d.duration = 0;
      for (const s of active) {
        if (
          s !== phase &&
          (!s.start.pull || Object.hasOwn(s.start.pull, 'force') !== (d.rig === 'clamp'))
        )
          break;
        d.duration += seconds(s);
      }
      const depth = channel.depth * cfg.depth;
      d.setting = channel.alpha * depth;
      d.geometry = pair.r;
      d.period = Math.sqrt(d.mass / (2 * depth * channel.alpha ** 2));
      d.gain =
        key === 'distance'
          ? (force * d.duration * (elapsed - d.duration / 2)) / d.mass
          : force / d.setting;
      if (key === 'cleaveTime') d.geometry = elapsed - seconds(end);
    } else return null;
    d.delay = Math.max(0, elapsed - d.duration);
    if (!validate(d)) return null;
    for (const k of numeric) d[k] = round(d[k]);
    return validate(d) ? d : null;
  }
  // Learn the relative shape of the measured response at nine phase points.
  // Only changes from baseline enter the reusable library; absolute trajectories
  // and the query are not stored. Sparse events do not have a continuous path.
  function curve(samples, base) {
    if (
      samples?.length !== base?.length ||
      !samples?.length ||
      !samples.every(finite) ||
      !base.every(finite)
    )
      return;
    const dy = samples.at(-1) - base.at(-1);
    if (Math.abs(dy) < 1e-7) return;
    const c = Array.from({ length: 9 }, (_, j) => {
      const t = ((base.length - 1) * j) / 8,
        l = Math.floor(t),
        r = Math.ceil(t);
      const diff = (i) => samples[i] - base[i];
      return round((diff(l) + (diff(r) - diff(l)) * (t - l)) / dy);
    });
    if (c.every((v) => finite(v) && Math.abs(v) <= 10)) return c;
  }
  function compatible(a, b) {
    if (a.family !== b.family) return false;
    if (a.family === 'flight' && (a.kind === 'ball') !== (b.kind === 'ball')) return false;
    if (signals.position.test(a.metric) !== signals.position.test(b.metric)) return false;
    if (a.family === 'rupture' && a.delay > 1e-7 !== b.delay > 1e-7) return false;
    // Repeating a setup with different bounds is not a transfer example.
    if (
      !['kind', 'rig', 'metric', 'mass', 'duration', 'delay', 'setting', 'period', 'geometry'].some(
        (k) => a[k] !== b[k],
      )
    )
      return false;
    return true;
  }
  function fit(group, d) {
    const src = group.scale;
    // A pair of complete traces can carry much more information than
    // two endpoints. Keep the three-sample rule for ordinary secants.
    const surface = group.law?.surface;
    // For a two-drive calibration require both compression below the
    // equilibrium and extension into the taper. Two separated endpoints
    // or a truncated history cannot establish a four-component law.
    const identified =
      group.vector ||
      (d.family === 'length' &&
        surface?.points >= 24 &&
        surface.drives === 2 &&
        group.law.drives === 2 &&
        surface.span[0] < 1 &&
        surface.span[1] > 1.5);
    if (
      !src ||
      group.n !== 1 ||
      group.m !== 1 ||
      group.data.length < (identified ? 2 : 3) ||
      !compatible(src, d)
    )
      return null;
    const rows = group.data.map(([x, y]) => [src.lo + x * src.span, y]);
    const event = d.family === 'rupture';
    const transform = (y) => (src.period / (src.geometry + y)) ** 2;
    const slopes = [];
    for (let i = 0; i < rows.length; i++)
      for (let j = 0; j < i; j++) {
        const [x0, y0] = rows[i],
          [x1, y1] = rows[j];
        const dx = (x1 - x0) * src.gain;
        if (Math.abs(dx) < 1e-9) continue;
        const slope = event ? (transform(y1) - transform(y0)) / dx : (y1 - y0) / dx;
        if (finite(slope)) slopes.push(slope);
      }
    if (slopes.length < (identified ? 1 : 3)) return null;
    const slope = median(slopes);
    if (!(slope > 1e-6 && slope < 100)) return null;
    const error = median(slopes.map((v) => Math.abs(v - slope))) / slope;
    if (!Number.isFinite(error) || error > 0.8) return null;
    const intercept = event ? median(rows.map(([x, y]) => transform(y) - slope * x * src.gain)) : 0;
    if (!finite(intercept)) return null;
    const shift =
      Math.abs(Math.log((d.duration + d.delay) / (src.duration + src.delay))) +
      (d.kind !== src.kind ? 0.35 : 0) +
      (d.rig !== src.rig ? 0.3 : 0) +
      Math.min(2, Math.abs(Math.log(d.period / src.period)));
    return {
      id: group.id,
      source:
        describe(src) + (group.vector ? ' · 多轴响应分解' : group.derived ? ' · 双脉冲分解' : ''),
      rig: src.rig,
      kind: src.kind,
      metric: src.metric,
      count: rows.length,
      slope,
      intercept,
      error,
      rank: shift + 2 * error + (slopes.length < 3 ? 0.5 : 0),
      curve: src.curve,
      src,
      law: group.law,
    };
  }
  // Two separated drives act on the same body. The two columns encode
  // independent impulses, not two copies of one final position measurement.
  function flightColumn(d) {
    const m = D.pulse.moments(
      { steps: Math.round(d.duration / d.tick), profile: d.rig },
      d.tick,
      d.duration + d.delay,
    );
    return m.impulse / m.displacement;
  }
  function validBasis(b) {
    if (
      !b ||
      Array.isArray(b) ||
      Object.keys(b).length !== 2 ||
      ![0, 1].includes(b.position) ||
      !Array.isArray(b.parts) ||
      b.parts.length !== 2 ||
      !b.parts.every(
        (d) =>
          validate(d) &&
          ['electric', 'motion'].includes(d.family) &&
          own(D.pulse.profiles, d.rig) &&
          signals.position.test(d.metric) &&
          d.delay + 1e-7 >= d.window &&
          d.duration >= d.tick - 1e-8 &&
          Math.round(d.duration / d.tick) <= 600 &&
          finite(flightColumn(d)),
      )
    )
      return false;
    const [a, c] = b.parts;
    return (
      ['kind', 'mass', 'setting', 'geometry', 'window', 'tick', 'metric', 'family'].every(
        (k) => a[k] === c[k],
      ) && Math.abs(flightColumn(a) - flightColumn(c)) > 1e-9
    );
  }
  function basis(records, axes, goals) {
    if (
      !records ||
      axes.length !== 2 ||
      goals.length !== 2 ||
      !axes.every((a) => a.drive) ||
      !goals.every((g) => g.op === 'target')
    )
      return null;
    const position = goals.findIndex((g) => signals.position.test(g.key));
    if (position < 0 || goals[1 - position].key !== 'vel' + goals[position].key.at(-1)) return null;
    const parts = axes.map((a) => profile(records, [a], [goals[position]]));
    const b = { parts, position };
    return validBasis(b) ? b : null;
  }
  // A two-drive experiment stores the raw measured pair. Only while fitting
  // do we separate the two impulse contributions via their time moments.
  function expand(groups) {
    return groups.flatMap((g) => {
      if (g.flight) return Vector.expanded(g);
      if (!g.basis) return [g];
      const b = g.basis;
      const ratio = b.parts.map(flightColumn);
      return b.parts.map((d, i) => ({
        n: 1,
        m: 1,
        scale: d,
        id: g.id,
        derived: true,
        data: g.data
          .map((r) => [
            r[i],
            (r[3 - b.position] - ratio[1 - i] * r[2 + b.position]) / (ratio[i] - ratio[1 - i]),
          ])
          .filter((row) => row.every(finite)),
      }));
    });
  }
  function transferable(groups, id, d) {
    if (!d) return null;
    const sources = groups
      .filter((g) => g.id !== id)
      .map((g) => fit(g, d))
      .filter(Boolean)
      .sort((a, b) => a.rank - b.rank || b.count - a.count || a.id.localeCompare(b.id))
      .slice(0, 4);
    if (!sources.length) return null;
    const weight = (s) => Math.sqrt(Math.min(s.count, 16)) / (0.25 + s.rank);
    const sum = sources.reduce((n, s) => n + weight(s), 0);
    const average = (f) => sources.reduce((n, s) => n + weight(s) * f(s), 0) / sum;
    const slope = average((s) => s.slope),
      intercept = average((s) => s.intercept);
    const count = sources.reduce((n, s) => n + s.count, 0);
    const curved = sources.filter((s) => s.curve);
    // A new observation window need not start at the same fraction of the
    // flight. Translate the learned residual, preserving its signed scale.
    const path = curved.length
      ? Array.from({ length: 9 }, (_, i) => {
          const correction = median(curved.map((s) => s.curve[i] - reference(s.src, i / 8)));
          return reference(d, i / 8) + correction;
        })
      : ['motion', 'electric', 'flight', 'thermal'].includes(d.family)
        ? Array.from({ length: 9 }, (_, i) => reference(d, i / 8))
        : null;
    const trained = sources.filter((s) => s.law);
    let radial = null;
    if (d.family === 'length' && trained.length) {
      const w = trained.reduce((a, s) => a + weight(s), 0);
      const mix = (f) => round(trained.reduce((a, s) => a + weight(s) * f(s.law), 0) / w);
      radial = {
        points: trained.reduce((a, s) => a + s.law.points, 0),
        drives: trained.reduce((a, s) => a + s.law.drives, 0),
        coefficients: [0, 1, 2].map((i) => mix((l) => l.coefficients[i])),
        error: mix((l) => l.error),
        sourceIds: trained.map((s) => s.id),
      };
      const resolved = trained.filter((s) => s.law.surface);
      if (resolved.length) {
        const weight4 = (s) => weight(s) / (1 + s.law.surface.error * 100);
        const w = resolved.reduce((n, s) => n + weight4(s), 0);
        const mean = (f) =>
          round(resolved.reduce((n, s) => n + weight4(s) * f(s.law.surface), 0) / w);
        radial.surface = {
          coefficients: [0, 1, 2, 3].map((j) => mean((l) => l.coefficients[j])),
          error: mean((l) => l.error),
          sourceIds: resolved.map((s) => s.id),
          span: [
            Math.min(...resolved.map((s) => s.law.surface.span[0])),
            Math.max(...resolved.map((s) => s.law.surface.span[1])),
          ],
          points: resolved.reduce((n, s) => n + s.law.surface.points, 0),
          drives: resolved.reduce((n, s) => n + s.law.surface.drives, 0),
        };
      }
    }
    return {
      slope,
      intercept,
      count,
      path,
      radial,
      destination: describe(d),
      sources: sources.map((s) => ({
        id: s.id,
        source: s.source,
        rows: s.count,
        gain: round(s.slope),
        spread: round(s.error),
        weight: round(weight(s) / sum),
        materialChanged: s.kind !== d.kind || s.src.mass !== d.mass,
        deviceChanged: s.rig !== d.rig,
        clockChanged: s.src.duration !== d.duration || s.src.delay !== d.delay,
      })),
    };
  }
  function reference(d, t) {
    const end = d.duration + d.delay,
      T = end - (1 - t) * d.window;
    if (d.family === 'length' || d.family === 'rupture') return 0;
    const position = signals.position.test(d.metric);
    if (d.family === 'flight') return position ? T / end : 1;
    const moment = (time) => {
      const width = Math.min(time, d.duration);
      if (d.family === 'thermal') {
        const tau = d.period;
        return width + tau * Math.exp(-(time - width) / tau) * Math.expm1(-width / tau);
      }
      if (d.rig === 'plate' || d.rig === 'flat')
        return position ? width * (time - width / 2) : width;
      const steps = Math.min(3600, Math.max(1, Math.round(d.duration / d.tick)));
      const m = D.pulse.moments({ steps, profile: d.rig }, d.tick, time);
      return position ? m.displacement : m.impulse;
    };
    const full = moment(end);
    return Math.abs(full) > 1e-10 ? moment(T) / full : 0;
  }
  const interp = (v, t) => {
    const p = clip(t, 0, 1) * 8,
      i = Math.min(7, Math.floor(p));
    return v[i] + (v[i + 1] - v[i]) * (p - i);
  };
  function propose(fit, d, goal, base, measured, baseline) {
    const y0 = measured[d.metric],
      event = d.family === 'rupture';
    if (!fit || (!event && !finite(y0)) || (event && goal.value <= 0)) return null;
    const x0 = d.lo + d.span * base[0];
    const seek = event
      ? ((d.period / (d.geometry + goal.value)) ** 2 - fit.intercept) / (d.gain * fit.slope)
      : x0 + (goal.value - y0) / (fit.slope * d.gain);
    // Zero on a load control removes the sensor and the actuator together.
    // Probe inside the admissible interval if extrapolation would detach it.
    const guarded =
      (d.rig === 'spring' || d.rig === 'clamp') && seek <= 0 && d.lo === 0 && base[0] > 0;
    const x = guarded ? base[0] / 5 : clip((seek - d.lo) / d.span, 0, 1),
      physical = d.lo + x * d.span;
    if (!finite(x) || Math.abs(x - base[0]) < 1e-7) return null;
    const y = event
      ? d.period / Math.sqrt(fit.intercept + physical * d.gain * fit.slope) - d.geometry
      : y0 + (physical - x0) * d.gain * fit.slope;
    if (
      !finite(y) ||
      (event && y <= 0) ||
      (finite(y0) && Math.abs(y - goal.value) >= Math.abs(y0 - goal.value) - 1e-10)
    )
      return null;
    const prediction = round(y);
    const trace =
      !event && fit.path?.every(finite) && baseline?.length && baseline.every(finite)
        ? baseline.map((v, j) =>
            round(v + (prediction - y0) * interp(fit.path, j / Math.max(1, baseline.length - 1))),
          )
        : null;
    const insight = {
      method: methods[d.family],
      family: d.family,
      destination: describe(d),
      sources: fit.sources,
      axisUnit:
        d.family === 'thermal'
          ? 'W'
          : d.family === 'motion'
            ? 'N'
            : d.family === 'electric'
              ? 'V/Å'
              : d.family === 'flight'
                ? d.kind === 'ball'
                  ? 'm/s'
                  : 'Å/fs'
                : d.rig === 'spring'
                  ? 'eV/Å²'
                  : 'eV/Å',
      timeUnit: d.kind === 'ball' ? 's' : 'fs',
      dt: d.tick,
      key: d.metric,
      target: goal.value,
      tolerance: goal.tolerance,
      input: round(physical),
      origin: finite(y0) ? y0 : null,
      originInput: round(x0),
      forecast: prediction,
      gain: round(fit.slope),
      trace,
      guarded,
      constrained: physical !== seek && Math.abs(physical - seek) > 1e-8,
    };
    return { x: [x], pred: { [d.metric]: { value: prediction } }, trained: fit.count, insight };
  }
  function dual(groups, id, b, axes, goals, baselines) {
    if (!b) return null;
    const { position, parts } = b;
    const fits = parts.map((d) => transferable(groups, id, d));
    if (fits.some((f) => !f)) return null;
    const pos = goals[position],
      vel = goals[1 - position];
    const ratio = parts.map(flightColumn);
    const columns = parts.map((d, i) => d.gain * fits[i].slope);
    const decompose = (p, v) => ratio.map((k, i) => (v - ratio[1 - i] * p) / (k - ratio[1 - i]));
    const actual = (xs) => xs.map((u, i) => parts[i].lo + u * parts[i].span);
    const solve = (base, measured, gain) => {
      const a = decompose(pos.value - measured[pos.key], vel.value - measured[vel.key]);
      const desired = a.map((dx, i) => base[i] + dx / (gain[i] * parts[i].span));
      if (!desired.every(finite)) return null;
      const x = desired.map((u) => clip(u, 0, 1));
      if (x.every((t, i) => Math.abs(t - base[i]) < 1e-9)) return null;
      const delta = x.map((u, i) => (u - base[i]) * parts[i].span * gain[i]);
      const p = measured[pos.key] + delta[0] + delta[1];
      const v = measured[vel.key] + delta[0] * ratio[0] + delta[1] * ratio[1];
      const loss = (x0, v0) =>
        ((x0 - pos.value) / pos.tolerance) ** 2 + ((v0 - vel.value) / vel.tolerance) ** 2;
      if (!finite(p) || !finite(v) || loss(p, v) >= loss(measured[pos.key], measured[vel.key]))
        return null;
      return {
        x,
        pred: { [pos.key]: { value: round(p) }, [vel.key]: { value: round(v) } },
        delta,
        constrained: x.some((u, i) => u !== desired[i]),
      };
    };
    const propose = (base, measured) => {
      const result = solve(base, measured, columns);
      if (!result) return null;
      const controls = actual(result.x)
        .map((value, i) => ({
          stage: axes[i].stage + 1,
          index: i,
          from: round(actual(base)[i]),
          input: round(value),
          name: labels[parts[i].rig],
          gain: round(fits[i].slope),
        }))
        .sort((a, b) => a.stage - b.stage);
      const sources = [];
      for (const f of fits)
        for (const s of f.sources) {
          const match = sources.find((a) => s.id === a.id && s.source === a.source);
          if (!match) sources.push({ ...s, weight: s.weight / 2, deviceChanged: true });
          else match.weight += s.weight / 2;
        }
      const d = parts[0],
        destination =
          describe(d).split(' / ')[0] +
          ' / ' +
          controls.map((a) => a.name).join(' → ') +
          ' ' +
          d.metric.at(-1).toUpperCase();
      const build = (g, isPos) => {
        const samples = baselines[g.key];
        const trace =
          samples?.length && samples.every(finite)
            ? samples.map((y, j) => {
                const t = j / Math.max(1, samples.length - 1);
                const contribution = result.delta.map(
                  (dp, i) =>
                    dp *
                    (isPos
                      ? fits[i].path
                        ? interp(fits[i].path, t)
                        : reference(parts[i], t)
                      : ratio[i]),
                );
                return round(y + contribution[0] + contribution[1]);
              })
            : null;
        return {
          method: methods[d.family] + ' · 位置与速度联合求解',
          family: d.family,
          destination,
          sources,
          controls,
          axisUnit: axes[0].unit,
          timeUnit: d.kind === 'ball' ? 's' : 'fs',
          dt: d.tick,
          key: g.key,
          target: g.value,
          tolerance: g.tolerance,
          input: controls[0].input,
          origin: measured[g.key],
          originInput: controls[0].from,
          forecast: result.pred[g.key].value,
          trace,
          constrained: result.constrained,
        };
      };
      const insight = build(pos, true);
      insight.other = build(vel, false);
      return {
        x: result.x,
        pred: result.pred,
        trained: sources.reduce((n, s) => n + s.rows, 0),
        insight,
      };
    };
    // A biased source response must not be trusted on the second attempt.
    // Estimate both local gains from two measured position/velocity pairs.
    propose.correct = (history) => {
      if (history.length !== 2 || !history.every((r) => r.complete) || history[1].feasible)
        return null;
      const [a, c] = history;
      const dp = decompose(
        c.measured[pos.key] - a.measured[pos.key],
        c.measured[vel.key] - a.measured[vel.key],
      );
      const gain = dp.map((z, i) => z / ((c.x[i] - a.x[i]) * parts[i].span));
      if (gain.some((x, i) => !finite(x) || x * columns[i] <= 0)) return null;
      return solve(a.x, a.measured, gain);
    };
    return propose;
  }
  function residuals({ forecast, trace }, observed, sensor, tolerance) {
    const error = finite(observed) ? round(observed - forecast) : null;
    const n = trace?.length === sensor?.samples?.length && trace ? trace.length : 0;
    let first = null,
      worst = null,
      total = 0,
      count = 0;
    const actual = n ? sensor.samples.slice() : null;
    for (let i = 0; i < n; i++) {
      if (!finite(actual[i])) continue;
      const delta = round(actual[i] - trace[i]);
      const point = { step: i, forecast: trace[i], measured: actual[i], delta };
      if (!worst || Math.abs(delta) > Math.abs(worst.delta)) worst = point;
      if (!first && Math.abs(delta) > tolerance) first = point;
      total += Math.abs(delta);
      count++;
    }
    const mismatch = error === null || Math.abs(error) > tolerance;
    return { error, mismatch, actual, first, worst, mean: count ? round(total / count) : null };
  }
  function examine(insight, row, result, stage, scope) {
    const { key, forecast, tolerance, target } = insight;
    const observed = row.measured[key],
      sensor = result?.readings?.[key];
    const margin = finite(observed) && finite(target) ? round(observed - target) : null;
    const scores = residuals(insight, observed, sensor, tolerance);
    const { error, mismatch, first } = scores;
    let reference;
    if (insight.reference) {
      const { actual, ...metrics } = residuals(insight.reference, observed, sensor, tolerance);
      reference = { ...insight.reference, ...metrics };
    }
    const flags = [
      ...new Set(
        insight.sources.flatMap((s) => [
          ...(s.materialChanged ? ['物质或惯量'] : []),
          ...(s.deviceChanged ? ['加载装置'] : []),
          ...(s.clockChanged ? ['作用时间'] : []),
        ]),
      ),
    ];
    let reason = !finite(observed)
      ? row.reason || '这一组没有取得完整读数'
      : insight.guarded
        ? '外推会卸下装置，改用基线的五分之一探测低载荷响应'
        : !row.feasible && insight.constrained
          ? '装置范围限制了预估的调节量'
          : mismatch
            ? '末值偏差超过目标容差'
            : !row.feasible
              ? '有其他约束未满足'
              : first
                ? '中途偏差超过末值容差，末值在范围内'
                : '末值与预测在同一容差内';
    let response = null;
    const drive = insight.input - insight.originInput;
    if (insight.fixed) {
      reason = !finite(observed)
        ? '本次未取得有效间距，不评估预测。'
        : (mismatch ? '预测超差' : '预测落在容差内') +
          (insight.axisUnit === 'eV/Å²' ? '。固定刚度未调整。' : '。固定拉力未调整。') +
          (mismatch ? '请结合基线偏移和加载范围核对跨物质模型。' : '');
      if (mismatch && first && insight.law) {
        const c = insight.law.condition;
        const tick = c.total - c.window + first.step;
        reason +=
          '第 ' +
          first.step +
          ' 个观测步首次超差，发生在' +
          (tick === c.active && tick < c.total
            ? '卸载交接'
            : tick > c.active
              ? '卸载后'
              : '加载中') +
          '。';
        if (finite(insight.law.slope)) {
          const scale = Math.abs(insight.law.slope);
          reason +=
            '预测器给出的局部灵敏度为 ' +
            Number(scale.toPrecision(4)) +
            ' Å / (' +
            insight.axisUnit +
            ')。';
          if (scale * 0.01 > tolerance) reason += '建议另开对照实验缩小载荷间隔，原实验保持不变。';
        }
      }
    } else if (insight.vector) {
      const limit = insight.controls.filter((x) => x.limited);
      if (limit.length)
        reason +=
          '。' +
          limit
            .map(
              (a) =>
                a.axis.toUpperCase() +
                ' 向需要 ' +
                round(a.required) +
                '，限幅后 ' +
                a.input +
                ' ' +
                insight.axisUnit,
            )
            .join('，');
      if (insight.compensated) reason += '。已按三轴位置容差联合分配剩余驱动力，补偿磁场引起的偏移';
      if (mismatch) reason += '。利用各轴位移重新分解实际驱动响应';
    } else if (insight.controls) {
      if (mismatch) reason += '。根据两次驱动的时刻和漂移时间，联合检查冲量与位移';
    } else if (
      finite(observed) &&
      finite(insight.origin) &&
      Math.abs(drive) > 1e-9 &&
      Math.abs(forecast - insight.origin) > 1e-8
    ) {
      const estimate = (forecast - insight.origin) / drive,
        actual = (observed - insight.origin) / drive;
      const ratio = actual / estimate;
      if ([estimate, actual, ratio].every(finite)) {
        response = { estimate: round(estimate), actual: round(actual), ratio: round(ratio) };
        if (mismatch && insight.law?.slope != null) {
          const local = insight.law.slope;
          reason +=
            '。在提议附近，模型估计载荷每变 0.01 ' +
            insight.axisUnit +
            '，末间距约变 ' +
            Number((Math.abs(local) * 0.01).toPrecision(4)) +
            ' Å';
          if (Math.abs(local) * 0.01 > tolerance) reason += '，超过本题容差';
          if (Math.abs(local) > 1e-8)
            reason += '。下一轮优先' + ((target - observed) / local > 0 ? '增加' : '减小') + '载荷';
        } else if (mismatch) {
          reason +=
            '。' +
            (ratio < 0
              ? '实测变化方向与提议相反'
              : '相同调节量下，实测变化是预计的 ' + Number(ratio.toPrecision(4)) + ' 倍');
          if (insight.family === 'length' && insight.sources.some((s) => s.deviceChanged))
            reason += '。弹性拉伸器的力随间距变化，恒力夹具维持设定值';
          if (insight.family === 'thermal') reason += '。热容和换热时间改变会影响停机后的余热传递';
          if (Math.abs(actual) > 1e-10)
            reason +=
              '。本轮斜率建议' + ((target - observed) / actual > 0 ? '上调' : '下调') + '控制量';
        }
      }
    } else if (finite(observed) && insight.family === 'rupture' && mismatch) {
      reason +=
        '。断键比预估' +
        (error < 0 ? '早' : '晚') +
        ' ' +
        Number(Math.abs(error).toPrecision(5)) +
        ' fs。优先试验' +
        (error < 0 ? '减小' : '增加') +
        '加载量，并复核断键事件';
    }
    if (mismatch && first?.step === 0) reason += '。交接时偏差已出现，检查上一段';
    const other = insight.other ? examine(insight.other, row, result, stage, scope) : null;
    return {
      ...insight,
      ...(other && { other }),
      stage,
      scope,
      attempt: row.index,
      flags,
      unit: sensor?.unit || '',
      dt: result?.dt ?? null,
      channel: sensor?.trace[0] || key,
      ...scores,
      ...(reference && { reference }),
      observed: finite(observed) ? observed : null,
      margin,
      response,
      verified: !!row.feasible && (!insight.fixed || !mismatch),
      reason,
      correction: null,
    };
  }
  function finish(log, rows) {
    if (log.other) finish(log.other, rows);
    const follow = rows.filter((r) => r.index > log.attempt),
      solution = follow.find((r) => r.feasible);
    if (log.verified) return;
    const row = solution || follow.at(-1);
    log.correction = {
      retried: follow.length,
      accepted: !!solution,
      phase: row?.phase ?? null,
      params: row?.params || [],
      observed: row?.measured?.[log.key] ?? null,
      text: !follow.length
        ? '预算或约束不允许继续，保留已核对的前段。'
        : (log.scope === 'rollback' ? '回到前段' : '从本段起点') +
          '按新读数重算 ' +
          follow.length +
          ' 组。' +
          (solution && log.controls
            ? '各段控制量调到 ' +
              log.controls.map((c) => Number(solution.params[c.index].toPrecision(5))).join('、') +
              ' ' +
              log.axisUnit +
              ' 后联合达标。'
            : solution
              ? '控制量从 ' +
                Number(log.input.toPrecision(5)) +
                ' 调到 ' +
                Number(solution.params[0].toPrecision(5)) +
                ' ' +
                log.axisUnit +
                ' 后达标。'
              : '仍未达标。'),
    };
  }
  return {
    profile,
    validate,
    transferable,
    curve,
    propose,
    examine,
    finish,
    describe,
    methods,
    basis,
    validBasis,
    dual,
    expand,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveSimilarity;
