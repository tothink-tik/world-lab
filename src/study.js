'use strict';
const WorldStudy = (() => {
  const common = typeof module !== 'undefined' && module.exports;
  const S = common ? require('../design/domain.js') : LabSpec;
  const E = common ? require('../design/engine.js') : WorkflowLab;
  const H = common ? require('./hydrogen.js') : Hydrogen;
  const P = common ? require('./particles.js') : ParticlePhysics;
  const precision = (v) => Number(v.toFixed(9));
  function branch(report) {
    if (!report.change) throw new RangeError('该报告没有对照实验');
    return S.change(report.workflow.scene, report.change.field, report.change.to);
  }
  // Compare all dynamical inputs except the one under study. Ignore labels,
  // camera pose, editor locks and geometry internal to each hydrogen atom.
  function context(data) {
    const { a, rules } = S.snapshot(data);
    return JSON.stringify([
      a.slice(0, 2).map(({ x, y, z, vx, vy, vz }, i) => [x, y, z, i ? vx : 0, vy, vz]),
      a.slice(2).map(({ x, y, z, rx, ry, a, separate }) => [x, y, z, rx, ry, a, separate]),
      rules.strength,
      rules.damping,
    ]);
  }
  function historyFor(data, reports) {
    const key = context(data),
      rows = new Map();
    function take(scene, measure) {
      if (!measure || context(scene) !== key) return;
      const speed = precision(S.controls(scene).speed);
      if (!rows.has(speed)) rows.set(speed, { speed, result: measure.result, source: 'history' });
    }
    for (const r of reports) {
      if (r.engine !== E.engine) continue;
      take(r.workflow.scene, r.simulate);
      if (r.change) take(branch(r), r.change);
    }
    return [...rows.values()];
  }
  function nearest(train, x) {
    if (!train.length || !Number.isFinite(x)) throw new RangeError('缺少训练数据或输入速度');
    return train.reduce((p, n) => (Math.abs(n.speed - x) < Math.abs(p.speed - x) - 1e-12 ? n : p));
  }
  function fit(scene, lo, hi, reports = []) {
    if (
      !Number.isFinite(lo) ||
      !Number.isFinite(hi) ||
      lo < -0.5 ||
      hi > 0.5 ||
      hi - lo < 0.032 - 1e-10
    )
      throw new RangeError('两端速度应在 −0.5 到 0.5 之间，区间至少为 0.032 Å/fs');
    S.snapshot(scene);
    const records = historyFor(scene, reports).filter((row) => row.speed >= lo && row.speed <= hi);
    const known = new Map(records.map((r) => [r.speed, r]));
    const train = [...records],
      validation = [];
    // Split before labelling. History is eligible for training only, and
    // validation outcomes never participate in nearest-neighbour lookup.
    for (let i = 0; i <= 32; i++) {
      const speed = precision(lo + ((hi - lo) * i) / 32);
      if (known.has(speed)) continue;
      const src = S.snapshot(S.change(scene, 'speed', speed));
      const row = { speed, result: H.simulate(src).result, source: 'sweep' };
      (i % 2 ? validation : train).push(row);
    }
    train.sort((a, b) => a.speed - b.speed);
    const counts = new Map();
    for (const t of train) counts.set(t.result, (counts.get(t.result) || 0) + 1);
    const baseline = [...counts].sort((a, b) => b[1] - a[1])[0][0];
    for (const row of validation) {
      const n = nearest(train, row.speed);
      row.prediction = n.result;
      row.neighbour = n.speed;
    }
    const correct = validation.filter((t) => t.prediction === t.result).length;
    const baselineCorrect = validation.filter((t) => t.result === baseline).length;
    const changes = train
      .slice(1)
      .flatMap((row, i) =>
        row.result === train[i].result ? [] : [{ a: train[i].speed, b: row.speed }],
      );
    return {
      format: 'world-lab/study-1',
      engine: E.engine,
      algorithm: 'nearest-velocity/1',
      scene: structuredClone(scene),
      lo,
      hi,
      train,
      validation,
      correct,
      baseline,
      baselineCorrect,
      changes,
      historyCount: records.length,
    };
  }
  function query(model, speed) {
    if (!Number.isFinite(speed) || speed < model.lo || speed > model.hi)
      throw new RangeError('查询速度超出学习范围');
    const n = nearest(model.train, speed);
    const sample = model.validation.some((t) => t.speed === speed)
      ? 'validation'
      : n.speed === speed
        ? 'train'
        : 'new';
    return {
      speed,
      result: n.result,
      neighbour: n.speed,
      sample,
      scene: S.change(model.scene, 'speed', speed),
    };
  }
  // Save simulation targets separately from the starting snapshot and intervention.
  function episode(report) {
    if (!report.simulate || report.engine !== E.engine)
      throw new RangeError('请先运行当前版本的数值模拟');
    const initial = report.workflow.scene;
    const trajectory = (data, action, record) => {
      const src = S.snapshot(data),
        result = H.simulate(src);
      if (
        result.result !== record.result ||
        result.points.some((p, i) => Math.abs(record.distanceA[i] - p.r) > 1e-9)
      )
        throw new Error('复算与记录不一致，无法导出');
      return {
        action,
        initial: S.capture(src),
        frames: result.points.map(({ t, p, q, v, w, energy, heat, hits }) => [
          t,
          p.x,
          p.y,
          p.z,
          q.x,
          q.y,
          q.z,
          v.x,
          v.y,
          v.z,
          w.x,
          w.y,
          w.z,
          energy,
          heat,
          hits,
        ]),
        outcome: result.result,
      };
    };
    const runs = [trajectory(initial, null, report.simulate)];
    if (report.change) {
      const { field, from, to } = report.change;
      runs.push(trajectory(branch(report), { field, from, to }, report.change));
    }
    return {
      format: 'world-lab/episode-1',
      engine: E.engine,
      particleReference: P.version,
      source: 'independent-simulation',
      intervalFs: H.STEP,
      columns: [
        'time_fs',
        'x1_A',
        'y1_A',
        'z1_A',
        'x2_A',
        'y2_A',
        'z2_A',
        'vx1_A_fs',
        'vy1_A_fs',
        'vz1_A_fs',
        'vx2_A_fs',
        'vy2_A_fs',
        'vz2_A_fs',
        'relative_eV',
        'heat_eV',
        'hits',
      ],
      runs,
    };
  }
  return { branch, historyFor, fit, query, episode };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = WorldStudy;
