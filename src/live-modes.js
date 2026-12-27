'use strict';
// Local harmonic analysis on an isolated copy of the selected component.
// Coordinate/velocity edits in the world never occur during minimization.
const LiveModes = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const L = node ? require('./live-chemistry-lab.js') : LiveChemistryLab;
  const Law = node ? require('./live-gas-law.js') : LiveGasLaw;
  const Q = D.chemistry;
  const axes = ['x', 'y', 'z'];
  const dot = (x, y) => x.reduce((s, v, i) => s + v * y[i], 0);
  const norm = (x) => Math.sqrt(dot(x, x));
  const plus = (x, y, f) => x.map((v, i) => v + f * y[i]);
  const diagonal = (n, a) =>
    Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? a : 0)));
  const project = (x, rows) => rows.reduce((v, r) => plus(v, r, -dot(v, r)), x);
  const coords = (atoms) => atoms.flatMap((a) => axes.map((k) => a[k]));
  const masses = (atoms) => atoms.flatMap((a) => axes.map(() => Math.sqrt(D.mass(a))));
  function rigid(atoms) {
    const weights = masses(atoms),
      x = coords(atoms),
      sum = atoms.reduce((v, a) => v + D.mass(a), 0);
    const cm = axes.map((k) => atoms.reduce((v, a) => v + a[k] * D.mass(a), 0) / sum);
    const rows = [];
    function add(v, eps = 1e-9) {
      const u = project(project(v, rows), rows),
        r = norm(u);
      if (r > eps) rows.push(u.map((z) => z / r));
    }
    for (let k = 0; k < 3; k++) add(weights.map((v, i) => (i % 3 === k ? v : 0)));
    const rotation = axes.map((_, k) =>
      weights.map((v, i) => {
        const j = i % 3,
          m = 3 - j - k;
        if (j === k) return 0;
        return (j === (k + 1) % 3 ? -1 : 1) * v * (x[i - j + m] - cm[m]);
      }),
    );
    rotation.sort((a, b) => norm(b) - norm(a));
    const cutoff = Math.max(1e-9, norm(rotation[0]) * 2e-5);
    for (const v of rotation) add(v, cutoff);
    const count = rows.length;
    for (const v of diagonal(weights.length, 1)) add(v);
    if (rows.length !== x.length || ![5, 6].includes(count))
      throw Error('当前几何无法稳定分离平动和转动');
    return {
      linear: count === 5,
      rigid: rows.slice(0, count),
      internal: rows.slice(count),
      weights,
    };
  }
  function isolated(w, g) {
    if (!g?.bonds?.length) throw Error('请先选中已成键的分子');
    if (g.ids.length > 12) throw Error('振动求解支持最多 12 个原子，请拆小后再试');
    const copy = D.blank();
    copy.frame = w.frame;
    copy.bodies = g.ids.map((id) => {
      const a = D.byId(w, id);
      return {
        id,
        k: a.k,
        ...Q.Nu.fields(a),
        x: a.x - g.center.x,
        y: a.y - g.center.y,
        z: a.z - g.center.z,
        vx: 0,
        vy: 0,
        vz: 0,
      };
    });
    Q.configure(copy, { ...Q.settingsFor(w, g.ids, true), drag: 0 });
    if (w.chem?.reaction) Q.react(copy, w.chem.reaction);
    copy.chem.edges = w.chem.edges.filter((e) => g.ids.includes(e.a)).map((e) => ({ ...e }));
    return copy;
  }
  // Merit and gradient are derived from the same set of force terms as kick().
  function evaluate(w, x) {
    for (let j = 0; j < x.length; j++) w.bodies[Math.floor(j / 3)][axes[j % 3]] = x[j];
    const f = Q.evaluate(w, () => false);
    if (f.links.filter((p) => p.edge).length !== w.chem.edges.length) return null;
    const energy =
      f.energy?.total ??
      f.links
        .concat(f.angles)
        .reduce(
          (s, t) => s + t.V,
          f.repulsion + f.improper + (f.gauge?.energy || 0) + (f.drive?.energy || 0),
        );
    const gradient = w.bodies.flatMap((o) => axes.map((k) => -f.forces.get(o)[k]));
    return { energy, gradient };
  }
  function relax(w) {
    let x = coords(w.bodies),
      s = evaluate(w, x);
    if (!s) throw Error('初始连接不完整，无法确定局部势阱');
    const n = x.length;
    let h = diagonal(n, 0.02);
    for (let i = 0; i < 150; i++) {
      const residual = norm(s.gradient);
      if (residual < 2e-7) return { x, energy: s.energy, residual, iterations: i };
      let d = h.map((row) => -dot(s.gradient, row));
      if (dot(d, s.gradient) >= 0) d = s.gradient.map((v) => -v * 0.01);
      let a = Math.min(1, 0.26 / norm(d)),
        trial,
        y;
      for (let k = 0; k < 26; k++) {
        y = plus(x, d, a);
        trial = evaluate(w, y);
        if (trial && trial.energy <= s.energy + 1e-4 * a * dot(s.gradient, d) + 1e-13) break;
        trial = null;
        a *= 0.5;
      }
      if (!trial) break;
      const step = plus(y, x, -1),
        dg = plus(trial.gradient, s.gradient, -1),
        sy = dot(step, dg);
      if (sy > 1e-14) {
        const t = h.map((r) => dot(r, dg)),
          f = (sy + dot(dg, t)) / (sy * sy);
        for (let j = 0; j < n; j++)
          for (let k = 0; k < n; k++)
            h[j][k] += f * step[j] * step[k] - (step[j] * t[k] + t[j] * step[k]) / sy;
      } else h = diagonal(n, 0.02);
      x = y;
      s = trial;
    }
    throw Error('当前结构没有收敛到稳定几何，检查拉伸、竞争原子或弯曲刚度');
  }
  function calculate(w, id, step = 1e-4) {
    if (!Number.isFinite(step) || step < 1e-6 || step > 0.002) throw Error('差分间隔超出范围');
    const g = L.analyze(w).find((o) => o.ids.includes(id)),
      copy = isolated(w, g);
    const original = coords(copy.bodies);
    const minimum = relax(copy),
      { x } = minimum,
      n = x.length;
    const atoms = copy.bodies;
    const { weights, internal, linear } = rigid(atoms);
    const columns = [];
    for (let i = 0; i < n; i++) {
      const diff = x.slice();
      diff[i] += step;
      const forward = evaluate(copy, diff);
      diff[i] -= 2 * step;
      const back = evaluate(copy, diff);
      if (!forward || !back) throw Error('微扰改变了连接，当前结构不适合作谐振分析');
      columns.push(
        forward.gradient.map(
          (v, j) => (v - back.gradient[j]) / (2 * step * weights[i] * weights[j]),
        ),
      );
    }
    evaluate(copy, x);
    let asymmetry = 0;
    const h = columns.map((c, i) =>
      c.map((v, j) => {
        asymmetry = Math.max(asymmetry, Math.abs(v - columns[j][i]));
        return 0.5 * (v + columns[j][i]);
      }),
    );
    if (asymmetry > 2e-4) throw Error('力导数不连续，请改变初态再试');
    const projected = internal.map((row) => {
      const z = h.map((col) => dot(col, row));
      return internal.map((r) => dot(r, z));
    });
    const field = D.inspectChem(copy),
      electrons = Q.valence(copy, field, g.ids[0]);
    const levels = Q.TB.diagonalize(projected, 1e-12);
    const modes = levels.map(({ energy, coeff }, index) => {
      if (energy <= 1e-7)
        throw Error(
          energy < -1e-7
            ? '当前势阱存在虚频，无法推算热容'
            : '检测到未约束的内部自由度，不能把它当作稳定振动',
        );
      const omega = Math.sqrt(energy),
        nu = (omega * 1e15) / (2 * Math.PI * 29979245800);
      const vector = weights.map((_, i) =>
        dot(
          coeff,
          internal.map((v) => v[i]),
        ),
      );
      const displacement = vector.map((v, i) => v / weights[i]);
      let radial = 0,
        total = 0;
      for (const p of field.links.filter((p) => p.edge)) {
        const a = g.ids.indexOf(p.a.id),
          b = g.ids.indexOf(p.b.id);
        const dv = axes.map((_, i) => displacement[3 * b + i] - displacement[3 * a + i]);
        radial +=
          dot(
            dv,
            axes.map((k) => p.u[k]),
          ) ** 2;
        total += dot(dv, dv);
      }
      const hydrogen = vector.reduce(
        (s, v, i) => s + (atoms[Math.floor(i / 3)].k === 'h' ? v * v : 0),
        0,
      );
      return {
        index,
        omega,
        nu,
        hydrogen,
        stretch: total ? radial / total : 0,
        vector,
        displacement,
      };
    });
    // Degenerate eigenspaces can rotate. Average their mode descriptors so a
    // change of laboratory axes cannot change a learned spectrum.
    for (let i = 0; i < modes.length; ) {
      let j = i + 1;
      while (j < modes.length && Math.abs(modes[i].nu - modes[j].nu) < 0.02) j++;
      if (j > i + 1)
        for (const k of ['hydrogen', 'stretch']) {
          const average = modes.slice(i, j).reduce((s, m) => s + m[k], 0) / (j - i);
          for (let l = i; l < j; l++) modes[l][k] = average;
        }
      i = j;
    }
    const polarity =
      electrons?.populations?.reduce((s, a) => s + Math.abs(a.charge), 0) / atoms.length;
    return {
      frame: w.frame,
      ids: g.ids,
      kinds: atoms.map((o) => o.k),
      ...(g.nuclides ? { nuclides: g.nuclides.slice(), parentGas: L.parentGasMatch(g) } : {}),
      formula: g.formula,
      bondFamilies: [...new Set(g.bonds.map((p) => p.type))].sort(),
      label: g.label,
      molar: g.molar,
      confirmed: L.gasMatch(g),
      settings: { ...Q.settingsFor(w, g.ids, true) },
      reaction: w.chem?.reaction ? { ...w.chem.reaction } : null,
      original,
      minimum,
      linear,
      asymmetry,
      modes,
      spectrum: modes.map((m) => m.nu),
      polarity: Number.isFinite(polarity) ? polarity : null,
      gap: electrons?.gap ?? null,
    };
  }

  function excite(w, model, index, work) {
    const mode = model.modes[index];
    const group = L.analyze(w).find((g) => g.ids.includes(model.ids[0]));
    if (!sameSample(w, model) || !mode) throw Error('分子状态已变，请重新分析');
    const atoms = model.ids.map((id) => D.byId(w, id));
    if (atoms.some((o) => o.held || o.pin) || !Number.isFinite(work) || work <= 0 || work > 12)
      throw Error('请解除固定并输入大于 0 且不超过 12 eV 的能量');
    const b = rigid(atoms);
    const u = project(mode.vector, b.rigid),
      len = norm(u);
    if (len < 1e-6) throw Error('当前几何与该振动方向不兼容');
    const unit = u.map((v) => v / len);
    const velocities = atoms.flatMap((o) => axes.map((k) => o['v' + k]));
    const speed = dot(
      unit,
      velocities.map((v, i) => v * b.weights[i]),
    );
    const delta = (speed < 0 ? -1 : 1) * (Math.sqrt(speed * speed + 2 * work) - Math.abs(speed));
    unit.forEach(
      (v, i) => (atoms[Math.floor(i / 3)]['v' + axes[i % 3]] += (delta * v) / b.weights[i]),
    );
    D.metric(
      w,
      'vibration',
      group.label + ' · 模式 ' + (index + 1) + ' 输入 ' + work + ' eV',
      atoms[0],
      { mode: index, nu: mode.nu, work },
    );
  }
  const F = Q.Fiber;
  function sameSample(w, model) {
    const group = L.analyze(w).find((g) => g.ids.includes(model.ids[0]));
    return !!(
      group &&
      group.formula === model.formula &&
      group.nuclides?.join() === model.nuclides?.join() &&
      model.frame === w.frame &&
      model.ids.join() === group.ids.join() &&
      JSON.stringify(w.chem?.reaction || null) === JSON.stringify(model.reaction) &&
      Object.entries(model.settings).every(
        ([k, v]) => Q.settingsFor(w, group.ids, true)[k] === v,
      ) &&
      model.original.every(
        (x, i) =>
          Math.abs(
            x + group.center[axes[i % 3]] - D.byId(w, model.ids[Math.floor(i / 3)])[axes[i % 3]],
          ) < 1e-6,
      )
    );
  }
  // Verify the harmonic compliance independently with opposite displacements and
  // a full relaxation of the original, nonlinear potentials at each displacement.
  function testFiber(w, m, pair, options = {}) {
    if (!sameSample(w, m)) throw Error('请先对当前分子重新计算振动');
    const group = L.analyze(w).find((g) => g.ids.includes(m.ids[0]));
    const gauge = F.make(m, pair, options);
    const fit = (strain) => {
      const copy = isolated(w, group);
      copy.chem.gauge = { ...gauge, strain };
      m.minimum.x.forEach((x, i) => (copy.bodies[Math.floor(i / 3)][axes[i % 3]] = x));
      const s = relax(copy);
      evaluate(copy, s.x);
      return { ...F.read(copy), strain, residual: s.residual };
    };
    const h = 0.025,
      minus = fit(-h),
      plus = fit(h);
    const actual = fit(gauge.strain),
      inferred = F.predict(gauge);
    const measured = (plus.stress - minus.stress) / (20 * h);
    return {
      gauge,
      inferred,
      actual,
      minus,
      plus,
      measured,
      errorPct: (measured / inferred.modulus - 1) * 100,
      contributions: F.axial(m, gauge.a + '/' + gauge.b).shares,
    };
  }
  function mount(w, model, pair, options = {}) {
    if (!sameSample(w, model)) throw Error('样本已改变，请重新计算振动');
    const group = L.analyze(w).find((g) => g.ids.includes(model.ids[0]));
    if (
      group.ids.some((i) => {
        const o = D.byId(w, i);
        return o.held || o.pin;
      })
    )
      throw Error('请先解除分子上的固定和拖动');
    const gauge = F.make(model, pair, options);
    const atoms = group.ids.map((id) => D.byId(w, id));
    if (!F.valid(w, gauge)) throw Error('分子连接或夹持参数无效');
    // Initial condition is explicitly the relaxed structure with no internal
    // kinetic energy. Preserve total translation in this laboratory frame.
    for (let i = 0; i < atoms.length; i++)
      for (let k = 0; k < 3; k++) {
        atoms[i][axes[k]] = group.center[axes[k]] + model.minimum.x[i * 3 + k];
        atoms[i]['v' + axes[k]] = group.velocity[axes[k]];
      }
    w.chem.gauge = gauge;
    D.metric(
      w,
      'fixture',
      model.label + ' · 弛豫并装夹 ' + gauge.a + ' / ' + gauge.b + '，应变 ' + gauge.strain + '%',
      null,
      { ...gauge },
    );
    return gauge;
  }
  function adjust(w, options) {
    const g = w.chem?.gauge;
    if (!g) throw Error('当前没有已夹持的分子');
    const v = F.settings({
      ...Object.fromEntries(Object.keys(F.config).map((k) => [k, g[k]])),
      ...options,
    });
    const previous = F.read(w).energy;
    Object.assign(g, v);
    D.metric(w, 'fixture', '更新夹具 · 轴向应变 ' + g.strain + '%', null, {
      gauge: { ...g },
      work: F.read(w).energy - previous,
    });
  }
  return { calculate, excite, rigid, isolated, relax, Law, sameSample, testFiber, mount, adjust };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveModes;
