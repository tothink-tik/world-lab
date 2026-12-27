'use strict';
// Label-free electronic calculations. Inputs are the nuclear species,
// Cartesian coordinates in angstrom, local connectivity and spin control.
// The browser worker and the synchronous Node/offline path share these functions.
function createLiveQuantum() {
  const node = typeof module === 'object' && module.exports;
  const G = node ? require('./live-gaussian.js') : LiveGaussian;
  const S = node ? require('./live-scf.js') : LiveSCF;
  const cluster = node ? require('./live-cluster.js') : LiveCluster;
  const pair = node ? require('./live-pair.js') : LivePair;
  const symmetry = node ? require('./live-symmetry.js') : LiveSymmetry;
  const ids = [0, 1, 2];
  const radians = Math.PI / 180;
  const norm = (x) => Math.hypot(...x);
  const unit = (x) => x.map((t) => t / norm(x));
  const dot = (a, b) => a.reduce((s, v, j) => s + v * b[j], 0);
  const sub = (x, y) => x.map((v, j) => v - y[j]);
  const vec = (points, i) => points.slice(3 * i, 3 * i + 3);
  const sum = (x) => x.reduce((s, v) => s + v, 0);
  const cross = (x, y) =>
    ids.map((i) => x[(i + 1) % 3] * y[(i + 2) % 3] - x[(i + 2) % 3] * y[(i + 1) % 3]);
  const mul = (a, b) => a.map((x) => x * b);
  const atomicNumber = (k) => {
    if (typeof k !== 'string' || !Object.hasOwn(G.charge, k))
      throw Error('电子态仅支持中性 H、C、N、O 组合');
    return G.charge[k];
  };
  function spins(kinds) {
    if (!Array.isArray(kinds) || kinds.length < 2 || kinds.length > 10)
      throw Error('电子态分析需要一个小分子');
    const zs = Array.from(kinds, atomicNumber);
    if (sum(zs.map((z) => (z === 1 ? 6 : 19))) > 60)
      throw Error('电场响应超过 60 个基函数，请选较小分子或关闭电子态');
    return sum(zs) % 2 ? [2, 4] : [1, 3];
  }
  // An orthonormal body frame. Choose a deterministic plane for a linear
  // rotor. For a degenerate pi pair, report the azimuthal ensemble, not a
  // preferred transverse direction from the eigensolver.
  function frame(points) {
    const vectors = [];
    for (let i = 1; i < points.length / 3; i++) vectors.push(sub(vec(points, i), vec(points, 0)));
    const longest = (list) => list.reduce((a, b) => (norm(a) >= norm(b) ? a : b));
    const axis = unit(longest(vectors));
    let normal = longest(vectors.map((v) => cross(axis, v)));
    const linear = norm(normal) < 1e-6;
    if (linear)
      normal = longest(
        ids.map((i) =>
          cross(
            axis,
            ids.map((j) => +(i === j)),
          ),
        ),
      );
    normal = unit(normal);
    const axes = [axis, cross(normal, axis), normal];
    const local = [0, 0, 0, ...vectors.flatMap((v) => axes.map((a) => dot(v, a)))];
    const plane = !linear && vectors.every((v) => Math.abs(dot(v, normal)) < 1e-7);
    const global = (x) => ids.map((i) => sum(axes.map((a, j) => x[j] * a[i])));
    const tensor = (m) =>
      ids.map((i) => ids.map((j) => sum(m.map((row, k) => global(row)[j] * axes[k][i]))));
    return { axes, local, global, tensor, linear, rank: linear ? 1 : plane ? 2 : 3 };
  }
  function details(r, g) {
    const { multiplicity, alpha, beta, energy, s2, ideal, iterations, error, atoms } = r;
    const levels = r.orbitals.map((e, i) => {
      const n = i ? beta : alpha;
      return {
        homo: n ? e[n - 1] * G.hartree : null,
        lumo: n < e.length ? e[n] * G.hartree : null,
      };
    });
    return {
      multiplicity,
      alpha,
      beta,
      energy,
      s2,
      ideal,
      iterations,
      error,
      atoms,
      levels,
      symmetry: symmetry.classify(g, r),
    };
  }
  function solve(g, m) {
    try {
      return S.solveState(g, m);
    } catch {
      return S.solveState(g, m, { guess: 'core', steps: 96 });
    }
  }
  function rank({ kinds, points, spin }, progress) {
    const options = spins(kinds);
    if (spin !== 0 && !options.includes(spin))
      throw Error('电子数与自旋不匹配，可选多重度 ' + options.join('、'));
    const g = S.setup(kinds, frame(points).local, 'p631');
    const candidates = [],
      failed = [];
    for (const m of options) {
      progress('同一构型求解 · 多重度 ' + m);
      try {
        const r = solve(g, m),
          corr = S.correlation(g, r);
        candidates.push({
          ...details(r, g),
          total: corr.energy,
          correlation: corr.correction,
          minDenominator: corr.gap,
        });
      } catch (e) {
        failed.push({ multiplicity: m, reason: e.message });
      }
    }
    if (!candidates.length || (spin && !candidates.some((c) => c.multiplicity === spin)))
      throw Error('所需电子态求解失败 · ' + failed.map((x) => x.reason).join(' / '));
    const lower = (key) => candidates.reduce((a, b) => (a[key] <= b[key] ? a : b)).multiplicity;
    const ranked = failed.length === 0;
    const gap = ranked ? Math.abs(candidates[1].total - candidates[0].total) * G.hartree : null;
    const winner = ranked ? lower('total') : null;
    return {
      requested: spin,
      electrons: g.total,
      candidates,
      failed,
      winner,
      hfWinner: ranked ? lower('energy') : null,
      gap,
      selected: spin || lower('total'),
    };
  }
  // One independent angle in an under-coordinated star, with fixed arm
  // lengths. A pyramidal star is scanned only for three equivalent H arms.
  function site({ kinds, points, bonds }) {
    if (![3, 4].includes(kinds.length) || bonds.length !== kinds.length - 1) return null;
    const center = kinds.findIndex((k, i) => bonds.every((b) => b.includes(i)));
    if (center < 0 || !['c', 'n'].includes(kinds[center])) return null;
    const arms = kinds.map((k, i) => i).filter((i) => i !== center);
    const key =
      kinds[center] +
      arms
        .map((i) => kinds[i])
        .sort()
        .join('');
    if (arms.length === 3 && key !== 'chhh') return null;
    if (key === 'coo') return null;
    const vectors = arms.map((i) => sub(vec(points, i), vec(points, center)));
    const lengths = vectors.map(norm);
    if (arms.length === 3 && Math.max(...lengths) - Math.min(...lengths) > 1e-4) return null;
    const angle =
      Math.acos(Math.min(1, Math.max(-1, dot(unit(vectors[0]), unit(vectors[1]))))) / radians;
    return { key, center, arms, lengths, angle };
  }
  function bendAt(shape, angle) {
    const { arms, lengths } = shape;
    const x = Array(3 * (arms.length + 1)).fill(0);
    const c = Math.cos(angle * radians);
    if (arms.length === 2) {
      x[3 * arms[0]] = lengths[0];
      x[3 * arms[1]] = lengths[1] * c;
      x[3 * arms[1] + 1] = lengths[1] * Math.sin(angle * radians);
    } else {
      const z = angle === 120 ? 0 : Math.sqrt((1 + 2 * c) / 3),
        v = Math.sqrt(1 - z * z);
      arms.forEach((i, t) => {
        const a = (2 * Math.PI * t) / 3;
        x.splice(3 * i, 3, ...mul([v * Math.cos(a), v * Math.sin(a), z], lengths[t]));
      });
    }
    return x;
  }
  // Quadratic interpolation stays inside a bracket. It can never turn a
  // monotone scan or a failed electronic calculation into a minimum.
  function vertex(left, mid, right) {
    const a = left.angle - mid.angle,
      b = right.angle - mid.angle;
    const x = (left.energy - mid.energy) / a,
      y = (right.energy - mid.energy) / b;
    const k = (x - y) / (a - b);
    if (k < 1e-10) return null;
    const shift = 0.5 * (a - x / k);
    return shift > a && shift < b ? mid.angle + shift : null;
  }
  function scanAngle(input, progress) {
    const shape = site(input);
    if (!shape) return null;
    const trig = shape.arms.length === 3;
    const rows = [];
    const sample = (angle) => {
      const old = rows.find((r) => Math.abs(r.angle - angle) < 1e-5);
      if (old) return old;
      progress('固定键长扫描 · ' + angle.toFixed(1) + '°');
      const g = S.setup(input.kinds, bendAt(shape, angle), 'p631');
      const r = solve(g, input.multiplicity);
      const energy = S.correlation(g, r).energy;
      const row = { angle, energy, s2: r.s2 };
      rows.push(row);
      return row;
    };
    const grid = (trig ? [94, 102, 110, 116, 119, 120] : [75, 95, 115, 135, 155, 170]).map(sample);
    const mid = grid.reduce((a, b) => (a.energy < b.energy ? a : b));
    const index = grid.indexOf(mid);
    let best = null,
      umbrella = 0;
    if (trig && mid.angle === 120) {
      best = mid;
      // The triple product squared of the three arm unit vectors is
      // det(Gram). Match the local energy increase near the flat limit.
      const near = sample(119.8),
        c = Math.cos(near.angle * radians);
      umbrella = (2 * (near.energy - mid.energy) * G.hartree) / ((1 + 2 * c) * (1 - c) ** 2);
      if (!(umbrella > 0 && umbrella <= 30)) best = null;
    } else if (index > 0 && index < grid.length - 1) {
      const x = vertex(grid[index - 1], mid, grid[index + 1]);
      if (x !== null) {
        const step = Math.min(3, x - grid[0].angle, grid.at(-1).angle - x);
        if (step > 0.05) {
          const centre = sample(x),
            a = sample(x - step),
            b = sample(x + step);
          const refined = vertex(a, centre, b);
          if (refined !== null) {
            const result = sample(refined);
            if (result.energy <= Math.min(...rows.map((r) => r.energy)) + 1e-8) best = result;
          }
        }
      }
    }
    rows.sort((a, b) => a.angle - b.angle);
    const min = Math.min(...rows.map((r) => r.energy));
    // V(cos theta) = k/2 (cos theta - cos theta0)^2. At the minimum
    // d²V/dtheta² = k sin²(theta0). Use nearby scan points on both sides.
    // The umbrella coordinate in a three-arm scan is not an in-plane bend.
    let stiffness = null;
    if (best && !trig) {
      const i = rows.indexOf(best),
        a = rows[i - 1],
        b = rows[i + 1];
      if (a && b) {
        const left = (a.energy - best.energy) / (best.angle - a.angle);
        const right = (b.energy - best.energy) / (b.angle - best.angle);
        const k =
          (2 * G.hartree * (left + right)) /
          ((b.angle - a.angle) * (Math.sin(best.angle * radians) * radians) ** 2);
        if (k > 0.01 && k <= 120) stiffness = k;
      }
    }
    return {
      site: shape.key,
      stiffness,
      center: shape.center,
      arms: shape.arms,
      lengths: shape.lengths,
      initial: shape.angle,
      optimum: best?.angle ?? null,
      umbrella: best ? umbrella : 0,
      points: rows.map((r) => ({ ...r, above: (r.energy - min) * G.hartree })),
    };
  }

  // With inequivalent arms a fixed-length minimum misses stretch/bend
  // coupling. Minimize all three internal coordinates, without labels. Use
  // a radial prior only for the additional bond order on mixed-order sites.
  // The electronic scan already contains a sigma bond along either arm.
  function relaxPair(input, shape, fixed, progress) {
    const steps = [0.004, 0.004, 0.4],
      cache = new Map(),
      trace = [];
    const base = [...shape.lengths, fixed.optimum];
    const radial = shape.arms.map((i) => input.springs[i]);
    const springs = radial.slice();
    const orders = input.orders && shape.arms.map((i) => input.orders[i]);
    if (orders && !orders.every((v) => Number.isInteger(v) && v >= 1 && v <= 3))
      throw Error('无效的键级');
    if (!radial.every((k) => Number.isFinite(k) && k > 0)) throw Error('缺少拉伸系数');
    const mixed = orders?.includes(1) && orders.some((v) => v > 1);
    // Average *energies* at each geometry, not fitted minima. The Hessian,
    // the descent criterion and the final profile then share one objective.
    const bases = mixed ? ['p631', 'plus'] : ['p631'];
    const energyAt = (point) => {
      const key = point.map((x) => x.toFixed(10)).join('/');
      if (cache.has(key)) return cache.get(key);
      const [r, s, angle] = point;
      const coordinates = bendAt({ ...shape, lengths: [r, s] }, angle);
      const surfaces = bases.map((basis, i) => {
        progress(
          '联合弛豫 · 构型 ' + (cache.size + 1) + ' · ' + (i ? '6-31++G(d,p)' : '6-31G(d,p)'),
        );
        const g = S.setup(input.kinds, coordinates, basis);
        const state = solve(g, input.multiplicity),
          c = S.correlation(g, state);
        // Conventional SCS-MP2 weights for opposite and same spin.
        const energy = state.energy + 1.2 * c.opposite + c.same / 3;
        if (!Number.isFinite(energy) || !(Math.abs(state.s2 - state.ideal) <= 0.15))
          throw Error('联合弛豫遇到不可靠的电子态');
        return { basis, energy, s2: state.s2 };
      });
      const row = {
        angle,
        surfaces,
        energy: sum(surfaces.map((r) => r.energy)) / surfaces.length,
        s2: Math.max(...surfaces.map((r) => r.s2)),
      };
      cache.set(key, row);
      return row;
    };
    const at = (point, i, k, j = -1, l = 0) =>
      point.map((x, t) => x + steps[t] * ((i === t ? k : 0) + (j === t ? l : 0)));
    // All curvatures are in eV/Å². Freeze these coefficients at the input
    // geometry before any minimization so the objective has a true gradient.
    // Never put a penalty in the cache used for bare electronic energies.
    const local = radial.map((_, i) => {
      const E = (sign) => energyAt(at(base, i, sign)).energy;
      return ((E(1) + E(-1) - 2 * E(0)) * G.hartree) / steps[i] ** 2;
    });
    if (mixed) {
      for (const [i, order] of orders.entries()) {
        if (!(local[i] > 0) || !Number.isFinite(local[i])) throw Error('初始拉伸曲率无效');
        // A model prior, not a universal law. In the absence of a separately
        // fitted uncertainty, give equal weight to each estimate of stiffness.
        springs[i] = ((order - 1) * (radial[i] + local[i])) / 2;
      }
    }
    const restraint = (point) => sum(springs.map((k, i) => 0.5 * k * (point[i] - base[i]) ** 2));
    const sample = (point) => {
      const row = energyAt(point);
      return { ...row, value: row.energy * G.hartree + restraint(point) };
    };
    function derivatives(x, withHessian) {
      const f = sample(x).value;
      const plus = ids.map((i) => sample(at(x, i, 1)).value),
        minus = ids.map((i) => sample(at(x, i, -1)).value);
      const gradient = ids.map((i) => (plus[i] - minus[i]) / (2 * steps[i]));
      if (!withHessian) return { gradient };
      const matrix = ids.map(() => [0, 0, 0]);
      for (let i = 0; i < 3; i++) {
        matrix[i][i] = (plus[i] + minus[i] - 2 * f) / steps[i] ** 2;
        for (let j = 0; j < i; j++) {
          const d = sample(at(x, i, 1, j, 1)).value + sample(at(x, i, -1, j, -1)).value;
          matrix[i][j] = matrix[j][i] =
            (d - plus[i] - minus[i] - plus[j] - minus[j] + 2 * f) / (2 * steps[i] * steps[j]);
        }
      }
      return { gradient, matrix };
    }
    // Reuse the locally estimated Hessian while it is positive definite.
    // A rejected step never replaces the fixed-length trajectory.
    let x = base,
      H,
      residual;
    for (let iter = 0; iter <= 5; iter++) {
      const { gradient, matrix } = derivatives(x, iter === 0 || iter === 2);
      if (matrix) H = matrix;
      const area = H[0][0] * H[1][1] - H[1][0] ** 2;
      const det = dot(H[0], cross(H[1], H[2]));
      if (!(H[0][0] > 0 && area > 0 && det > 1e-10)) throw Error('联合弛豫未找到正定曲率');
      const step = ids.map((i) => dot(cross(H[(i + 1) % 3], H[(i + 2) % 3]), gradient) / det);
      residual = Math.max(...step.map((a, i) => Math.abs(a) / steps[i]));
      trace.push({
        lengths: x.slice(0, 2),
        angle: x[2],
        drop: sample(base).value - sample(x).value,
        residual,
      });
      if (residual < 0.005) break;
      let trial;
      for (const gain of [1, 0.5, 0.25, 0.125]) {
        const p = x.map((a, i) => a - step[i] * gain);
        if (
          p[2] < 80 ||
          p[2] > 165 ||
          p.slice(0, 2).some((v, i) => Math.abs(v / base[i] - 1) > 0.08)
        )
          continue;
        if (sample(p).value < sample(x).value) {
          trial = p;
          break;
        }
      }
      if (!trial) throw Error('联合弛豫没有下降方向');
      x = trial;
    }
    if (!(residual < 0.005)) throw Error('联合弛豫未收敛');
    // A small net force can hide disagreement between bases. Report each
    // derivative including the same frozen restraint in eV/(Å, Å, degree).
    const surfaces = bases.map((basis, i) => {
      const plane = (point) => energyAt(point).surfaces[i];
      const objective = (point) => plane(point).energy * G.hartree + restraint(point);
      const fixedAt = (k) => {
        const point = at(base, 2, k);
        return { angle: point[2], energy: plane(point).energy };
      };
      return {
        ...plane(x),
        fixed: vertex(fixedAt(-1), fixedAt(0), fixedAt(1)),
        gradient: ids.map(
          (j) => (objective(at(x, j, 1)) - objective(at(x, j, -1))) / (2 * steps[j]),
        ),
      };
    });
    const lengths = x.slice(0, 2),
      optimum = x[2];
    const curve = Array.from(
      new Set([75, 95, 115, 135, 155, 170, optimum - steps[2], optimum, optimum + steps[2]]),
    )
      .sort((a, b) => a - b)
      .map((a) => sample([...lengths, a]));
    const best = sample(x);
    if (curve.some((p) => p.value < best.value - 1e-7)) throw Error('化学键弛豫后存在更低的候选');
    const k = sample(at(x, 2, -1)).value + sample(at(x, 2, 1)).value - 2 * best.value;
    const stiffness = k / (steps[2] * Math.sin(optimum * radians) * radians) ** 2;
    if (!(stiffness > 0.01 && stiffness <= 120)) throw Error('角度曲率异常');
    // The simulator expresses bending in cos(theta), hence the minus signs.
    const corr = (i, j) => H[i][j] / Math.sqrt(H[i][i] * H[j][j]);
    const coupling = [-corr(0, 2), -corr(1, 2), corr(0, 1)];
    if (coupling.some((r) => !Number.isFinite(r) || Math.abs(r) > 0.45))
      throw Error('拉伸与弯曲耦合超出局部模型');
    return {
      ...fixed,
      optimum,
      stiffness,
      points: curve.map(({ angle, energy, s2, value }) => ({
        angle,
        energy,
        s2,
        above: value - best.value,
      })),
      joint: {
        fixed: fixed.optimum,
        // Hold both lengths unchanged to isolate the spin-scaling effect.
        fixedSCS: surfaces[0].fixed,
        surfaces,
        springs,
        radial,
        local,
        orders: orders || null,
        prior: mixed ? 'multiple' : 'both',
        lengths,
        coupling,
        trace,
        evaluations: cache.size,
      },
    };
  }
  function bend(input, progress) {
    const fixed = scanAngle(input, progress),
      shape = site(input);
    if (
      !fixed?.optimum ||
      shape.arms.length !== 2 ||
      !input.springs ||
      input.kinds[shape.arms[0]] === input.kinds[shape.arms[1]]
    )
      return fixed;
    try {
      return relaxPair(input, shape, fixed, progress);
    } catch (e) {
      return { ...fixed, fallback: e.message };
    }
  }

  function mirror(kinds, local, axis) {
    // A mirror perpendicular to an axis forbids that component of the
    // permanent moment. Centre the operation at the nuclear centroid.
    const n = kinds.length;
    const mid = sum(kinds.map((_, i) => local[3 * i + axis])) / n;
    return kinds.every((k, i) =>
      kinds.some(
        (other, j) =>
          k === other &&
          ids.every(
            (a) =>
              Math.abs(
                (a === axis ? 2 * mid - local[3 * i + a] : local[3 * i + a]) - local[3 * j + a],
              ) < 1e-7,
          ),
      ),
    );
  }
  function finite(g, zero, j, h) {
    const state = (sign) =>
      S.solveState(g, zero.multiplicity, {
        start: zero.C,
        field: ids.map((i) => (i === j ? sign * h : 0)),
        tolerance: 2e-10,
      });
    return [state(1), state(-1)];
  }
  // Differentiate total MP2 energies. An unrelaxed HF density alone
  // lacks the correlation contribution, important for e.g. carbon monoxide.
  function permanent(g, zero, body, kinds, progress) {
    const h = 0.001;
    const components = ids.map((j) => {
      if (j >= body.rank || mirror(kinds, body.local, j)) return 0;
      progress('永久偶极 · MP2 正负场 ' + (j + 1) + ' / ' + body.rank);
      const [p, n] = finite(g, zero, j, h).map((e) => S.correlation(g, e).energy);
      return (-(p - n) * S.debye) / (2 * h);
    });
    const hf = body.global(zero.vector);
    return {
      step: h,
      vector: body.global(components),
      magnitude: norm(components),
      hf,
      hfMagnitude: norm(hf),
    };
  }
  // Symmetry axes for the permanent dipole only. Use the bisector for
  // equivalent arms. Keep vector-valued derivatives on deformed structures.
  function directions(kinds, body) {
    if (kinds.length === 3 && body.rank === 2) {
      const i = kinds.findIndex((k, i) => kinds.indexOf(k) === i && kinds.lastIndexOf(k) === i);
      if (i >= 0) {
        const arms = ids.filter((j) => j !== i);
        const [u, v] = arms.map((j) => sub(vec(body.local, j), vec(body.local, i)));
        if (kinds[arms[0]] === kinds[arms[1]] && Math.abs(norm(u) - norm(v)) < 1e-6) {
          return [unit(ids.map((j) => u[j] + v[j]))];
        }
      }
    }
    return ids
      .filter((j) => j < body.rank && !mirror(kinds, body.local, j))
      .map((j) => ids.map((i) => +(i === j)));
  }
  function fieldDerivative(g, state, axes, step, evaluate) {
    const moment = [0, 0, 0];
    for (const axis of axes) {
      const [p, n] = [1, -1].map((sign) =>
        evaluate(
          S.solveState(g, 1, {
            field: mul(axis, sign * step),
            start: state.C,
            steps: 96,
            tolerance: 2e-10,
          }),
        ),
      );
      for (const j of ids) moment[j] -= (axis[j] * S.debye * (p - n)) / (2 * step);
    }
    if (!moment.every(Number.isFinite)) throw Error('有限场导数无效');
    return moment;
  }
  function probeSpin(g, zero, body, kinds, progress) {
    const axes = directions(kinds, body);
    if (!axes.length) return null;
    progress('单重态稳定性 · 反向旋转前线轨道');
    const low = S.brokenSinglet(g, zero);
    if (!low) return null;
    if (low.s2 > 1.05) throw Error('破缺对称解的自旋混合超出双态近似');
    let drift = 0;
    function energy(r) {
      drift = Math.max(drift, Math.abs(r.s2 - low.s2));
      if (drift > 0.05) throw Error('正负场下未能跟随同一低自旋分支');
      return S.correlation(g, r).energy;
    }
    progress('低自旋分支 · 双步长有限场 UMP2');
    const full = fieldDerivative(g, low, axes, 0.001, energy);
    const half = fieldDerivative(g, low, axes, 0.0005, energy);
    const delta = norm(sub(full, half));
    if (delta > 0.005) throw Error('低自旋分支的双步长差超过 0.005 D');
    const vector = body.global(ids.map((j) => (4 * half[j] - full[j]) / 3));
    return {
      s2: low.s2,
      lowering: (zero.energy - low.energy) * G.hartree,
      drift,
      delta,
      vector,
      magnitude: norm(vector),
      hf: low.dipole,
      cluster: null,
    };
  }
  // Independent spin-adapted two-electron control. The paired RHF core
  // stays doubly occupied. It is not an all-electron FCI for larger systems.
  function pairDerivative(g, zero, body, kinds, progress) {
    const axes = directions(kinds, body);
    progress('单重态电子对 · 求解组态与自然占据数');
    const ref = pair.solve(g, zero);
    let drift = 0,
      maxS2 = ref.s2;
    const energy = (r) => {
      const solution = pair.solve(g, r, false);
      if (solution.s2 > 1e-9) throw Error('正负场的电子对自旋偏离单重态');
      maxS2 = Math.max(maxS2, solution.s2);
      drift = Math.max(drift, Math.abs(solution.referenceWeight - ref.referenceWeight));
      if (drift > 0.05) throw Error('电子对在外场下改变组态过大');
      return solution.energy;
    };
    const full = fieldDerivative(g, zero, axes, 0.001, energy);
    const half = fieldDerivative(g, zero, axes, 0.0005, energy);
    const delta = norm(sub(full, half));
    if (delta > 0.005) throw Error('电子对有限场导数尚未收敛');
    const vector = body.global(ids.map((j) => (4 * half[j] - full[j]) / 3));
    return { ...ref, delta, drift, maxS2, vector, magnitude: norm(vector) };
  }
  // Perturb both the valence and polarization basis while preserving the
  // diffuse shells, spin branch, number of functions, geometry and field.
  // Average the vectors, not their norms. The spread is a sensitivity check,
  // not a statistical error bar or a spin projection.
  function pairedBases(first, body, kinds, progress) {
    const record = ({ s2, lowering, delta, drift, hf, vector, magnitude }, basis) => ({
      basis,
      s2,
      lowering,
      delta,
      drift,
      hf,
      vector,
      magnitude,
    });
    const coarse = record(first, 'response');
    first.bases = [coarse];
    first.spread = null;
    first.expanded = null;
    progress('双基组复算 · 6-31++G(d,p)');
    const g = S.setup(kinds, body.local, 'plus');
    const second = probeSpin(g, solve(g, 1), body, kinds, progress);
    if (
      !second ||
      Math.abs(first.s2 - second.s2) > 0.05 ||
      dot(first.vector, second.vector) < -1e-8
    )
      throw Error('两套弥散基未跟随同一低自旋分支，沿用首套基组');
    first.bases.push(record(second, 'plus'));
    first.spread = norm(sub(first.vector, second.vector));
    first.vector = ids.map((i) => (first.vector[i] + second.vector[i]) / 2);
    first.magnitude = norm(first.vector);
  }
  // Independent restricted finite-basis channel. The finite-field
  // derivative uses total energies, not a borrowed UHF expectation value.
  function compareSinglet(g, zero, body, kinds, progress, step = 0.001) {
    const axes = directions(kinds, body);
    const core = kinds.filter((k) => k !== 'h').length;
    if (g.n > 43 || zero.alpha - core > (g.n > 26 ? 3 : 5))
      throw Error('限制性耦合簇对照超过小分子计算范围');
    const records = [];
    if (!axes.length) throw Error('没有可微分的偶极分量');
    const local = fieldDerivative(g, zero, axes, step, (r) => {
      progress(
        '限制性 CCSD(T) · ' +
          g.n +
          ' 个基函数 · h=' +
          step +
          ' · ' +
          (records.length + 1) +
          ' / ' +
          2 * axes.length,
      );
      const out = cluster.solve(g, r, core);
      records.push(out);
      return out.energy + out.triples;
    });
    const max = (f) => Math.max(...records.map(f));
    return {
      magnitude: norm(local),
      vector: body.global(local),
      frozen: core,
      step,
      iterations: max((r) => r.iterations),
      residual: max((r) => r.error),
      t1: max((r) => r.t1),
      largest: max((r) => r.max),
    };
  }
  // A slightly bent linear molecule has two distinct transverse directions.
  // In the body plane one mixed derivative is enough, since reflection
  // through the plane forbids xz and yz. Rotate this response with the molecule.
  function planarResponse(g, state, body, reference, diag, h, progress) {
    const n = body.local.length / 3;
    const p = Array.from({ length: n }, (_, i) => vec(body.local, i));
    const centered = p.map((r) => ids.map((i) => r[i] - sum(p.map((a) => a[i])) / n));
    const cov = (j, k) => sum(centered.map((x) => x[j] * x[k]));
    const a = cov(0, 0),
      b = cov(1, 1),
      c = cov(0, 1);
    const shape = Math.min(1, ((a - b) ** 2 + 4 * c * c) / (a + b) ** 2);
    if (!(shape > 0 && diag.every((v) => v > 0))) return null;
    function at(d) {
      const values = [-1, 1].map((sign) => {
        const f = (sign * d) / Math.SQRT2;
        const r = S.solveState(g, 1, { field: [f, f, 0], start: state.C, tolerance: 2e-10 });
        return S.correlation(g, r).energy;
      });
      return (-(sum(values) - 2 * reference) * G.bohr ** 3) / (d * d);
    }
    progress('面内混合响应 · 正负对角场');
    const full = at(h),
      half = at(h / 2),
      change = Math.abs(full - half);
    const crossTerm = (4 * half - full) / 3 - (diag[0] + diag[1]) / 2;
    if (!(change < (0.01 * sum(diag)) / 3 && diag[0] * diag[1] > crossTerm ** 2)) return null;
    return {
      shape,
      change,
      matrix: body.tensor([
        [diag[0], crossTerm, 0],
        [crossTerm, diag[1], 0],
        [0, 0, diag[2]],
      ]),
    };
  }
  function susceptibility(kinds, body, multiplicity, progress, compare, basis = 'response') {
    const extended = basis === 'augDZ';
    if (extended) progress('第二套方向计算 · aug-cc-pVDZ / 6d 积分');
    const g = S.setup(kinds, body.local, basis);
    const state = solve(g, multiplicity);
    const h = 0.001;
    // Reuse the full-step SCF determinants for an independent MP2 moment.
    // A near-degenerate perturbation must not invalidate the HF response.
    let issue = null;
    const moment = [0, 0, 0],
      small = [0, 0, 0];
    // An independent response estimate from the curvature of the MP2
    // energy. Stable curvature can inform the response fit without target labels.
    const second = [];
    let baseline = null;
    try {
      baseline = S.correlation(g, state).energy;
    } catch {
      /* keep HF available */
    }
    function at(d) {
      const columns = ids.map((j) => {
        progress(
          (extended ? '扩展极化 · ' : '电子极化 · ') +
            (d === h ? '全' : '半') +
            '步正负场 ' +
            (j + 1) +
            ' / 3',
        );
        const [p, n] = finite(g, state, j, d);
        const relevant = j < body.rank && !mirror(kinds, body.local, j);
        try {
          const plus = S.correlation(g, p).energy,
            minus = S.correlation(g, n).energy;
          if (relevant) (d === h ? moment : small)[j] = (-(plus - minus) * S.debye) / (2 * d);
          if (baseline !== null)
            second.push((-(plus + minus - 2 * baseline) * G.bohr ** 3) / (d * d));
        } catch (e) {
          // A symmetry-forbidden component is exactly zero. Failure in
          // its energy curvature need not discard the allowed components.
          if (relevant) issue = e.message;
        }
        return mul(sub(p.au, n.au), G.bohr ** 3 / (2 * d));
      });
      return ids.map((i) => columns.map((c) => c[i]));
    }
    const full = at(h),
      half = at(h / 2);
    let curvature = null,
      planar = null,
      directional = null;
    if (second.length === 6 && second.every(Number.isFinite)) {
      const diag = ids.map((i) => (4 * second[i + 3] - second[i]) / 3);
      const mean = sum(diag) / 3;
      const convergence = Math.max(...ids.map((i) => Math.abs(second[i + 3] - second[i])));
      const stable = diag.every((x) => x > 0) && convergence < 0.01 * mean;
      curvature = { mean, convergence, stable };
      const testMoment = (mean * h * S.debye) / G.bohr ** 3;
      if (stable && body.rank === 2 && multiplicity === 1 && state.dipole < testMoment) {
        try {
          planar = planarResponse(g, state, body, baseline, diag, h, progress);
        } catch {
          /* A failed mixed derivative must not erase the HF matrix. */
        }
      }
      if (body.linear && stable) {
        const transverse = (diag[1] + diag[2]) / 2;
        if (Math.abs(diag[1] - diag[2]) < 0.01 * mean) directional = [diag[0], transverse];
      }
    }
    const fieldError = issue ? null : norm(sub(small, moment));
    if (fieldError !== null && fieldError > 0.005) issue = '偶极差分减半步长后偏移超过 0.005 D';
    const rich = ids.map((i) => ids.map((j) => (4 * half[i][j] - full[i][j]) / 3));
    const asymmetry = Math.max(
      ...ids.flatMap((i) => ids.map((j) => Math.abs(rich[i][j] - rich[j][i]))),
    );
    const convergence = Math.max(...sub(full.flat(), half.flat()).map(Math.abs));
    let matrix = ids.map((i) => ids.map((j) => (rich[i][j] + rich[j][i]) / 2));
    if (body.linear) {
      const transverse = (matrix[1][1] + matrix[2][2]) / 2;
      matrix = [
        [matrix[0][0], 0, 0],
        [0, transverse, 0],
        [0, 0, transverse],
      ];
    }
    const mean = sum(matrix.map((r, i) => r[i])) / 3;
    const minor = matrix[0][0] * matrix[1][1] - matrix[0][1] ** 2;
    const positive =
      matrix[0][0] > 0 && minor > 0 && dot(matrix[0], cross(matrix[1], matrix[2])) > 0;
    const stable = positive && convergence < 0.01 * mean && asymmetry < 0.01 * mean;
    let weak = null,
      weakIssue = null;
    if (compare && multiplicity === 1) {
      try {
        weak = probeSpin(g, state, body, kinds, progress);
      } catch (e) {
        weakIssue = e.message;
      }
    }
    return {
      weak,
      weakIssue,
      polar: {
        step: h,
        stable,
        linear: body.linear,
        axial: body.linear
          ? { axis: body.axes[0], hf: [matrix[0][0], matrix[1][1]], mp2: directional }
          : null,
        mean,
        matrix: body.tensor(matrix),
        planar,
        convergence,
        asymmetry,
        descriptor: state.dipole,
        curvature,
        fieldError,
      },
      diffuse: issue ? null : body.global(moment),
      issue,
    };
  }
  function properties(
    { kinds, points, multiplicity, compare = false, monitor = false, refine = false },
    progress,
  ) {
    if (!spins(kinds).includes(multiplicity)) throw Error('电子态多重度无效');
    const body = frame(points);
    const g = S.setup(kinds, body.local, 'p631');
    progress('在弛豫后的 B 上重新求解电子态');
    const r = solve(g, multiplicity);
    const correlated = S.correlation(g, r);
    const dipole = permanent(g, r, body, kinds, progress);
    let weak = null,
      weakIssue = null,
      polar = null,
      issue = null,
      diffuse = null;
    try {
      ({ polar, diffuse, issue, weak, weakIssue } = susceptibility(
        kinds,
        body,
        multiplicity,
        progress,
        compare,
      ));
    } catch (e) {
      issue = e.message;
    }
    if (
      refine &&
      multiplicity === 1 &&
      kinds.length <= 3 &&
      polar?.stable &&
      polar.curvature?.stable &&
      (polar.axial?.mp2 || polar.planar) &&
      polar.descriptor < (polar.mean * polar.step * S.debye) / G.bohr ** 3
    ) {
      try {
        const second = susceptibility(kinds, body, 1, progress, false, 'augDZ').polar;
        if (
          !second.stable ||
          !second.curvature?.stable ||
          !(polar.linear ? second.axial?.mp2 : second.planar)
        )
          throw Error('双步长、互易性、正定性或混合响应未通过');
        polar.second = second;
      } catch (e) {
        polar.secondIssue = e.message;
      }
    }
    const warnings = weakIssue ? [weakIssue] : [];
    dipole.pair = null;
    if (compare && multiplicity === 1) {
      try {
        dipole.pair = pairDerivative(g, r, body, kinds, progress);
      } catch (e) {
        warnings.push('电子对 · ' + e.message);
      }
    }
    if (weak) {
      try {
        pairedBases(weak, body, kinds, progress);
      } catch (e) {
        warnings.push(e.message);
      }
    }
    if (weak && (!monitor || refine)) {
      try {
        weak.cluster = compareSinglet(g, r, body, kinds, progress);
      } catch (e) {
        warnings.push(e.message);
      }
      // Only explicitly refined snapshots use the costly aug-cc-pVDZ/6d control.
      // Limit both memory and time on larger or deformed molecules.
      const budget = sum(kinds.map((k) => (k === 'h' ? 9 : 25)));
      if (
        budget <= 43 &&
        directions(kinds, body).length <= (refine ? 2 : 1) &&
        r.alpha - kinds.filter((k) => k !== 'h').length <= 3
      ) {
        try {
          progress('扩展限制性对照 · aug-cc-pVDZ / 6d');
          const large = S.setup(kinds, body.local, 'augDZ');
          const restricted = solve(large, 1);
          weak.expanded = compareSinglet(large, restricted, body, kinds, progress);
          if (dipole.pair && refine) {
            const full = weak.expanded;
            const half = compareSinglet(large, restricted, body, kinds, progress, full.step / 2);
            const delta = norm(sub(full.vector, half.vector));
            const vector = ids.map((j) => (4 * half.vector[j] - full.vector[j]) / 3);
            if (
              !(
                delta < 0.005 &&
                norm(vector) < 50 &&
                Math.abs(restricted.s2) < 1e-9 &&
                dot(vector, dipole.pair.vector) >= -1e-8
              )
            )
              throw Error('耦合簇步长、自旋参考或偶极方向不稳定');
            dipole.refined = {
              vector,
              magnitude: norm(vector),
              delta,
              half,
              referenceS2: Math.abs(restricted.s2),
              basisDifference: weak.cluster ? norm(sub(vector, weak.cluster.vector)) : null,
            };
          }
          if (dipole.pair) {
            const check = pairDerivative(large, restricted, body, kinds, progress);
            dipole.pair.expanded = {
              basis: 'augDZ',
              active: check.active,
              configurations: check.configurations,
              magnitude: check.magnitude,
              s2: check.s2,
              maxS2: check.maxS2,
              delta: check.delta,
              difference: norm(sub(check.vector, dipole.pair.vector)),
            };
          }
        } catch (e) {
          warnings.push('大基组对照 · ' + e.message);
        }
      }
    }
    dipole.weak = weak;
    dipole.weakIssue = warnings.join('。') || null;
    dipole.diffuse = diffuse;
    dipole.diffuseMagnitude = diffuse ? norm(diffuse) : null;
    dipole.disagreement = diffuse ? norm(sub(diffuse, dipole.vector)) : null;
    return { state: { ...details(r, g), total: correlated.energy }, dipole, polar, issue };
  }
  // Optional fixed-nuclei check for closed-shell homonuclear diatomics.
  // Compute only the correlation increment in the smaller basis. Inversion
  // gives E(-F) = E(F); cylindrical symmetry makes the second transverse
  // curvature identical. No measured targets enter this calculation.
  function postMP2({ kinds, points, multiplicity }, progress) {
    if (
      kinds.length !== 2 ||
      kinds[0] !== kinds[1] ||
      multiplicity !== 1 ||
      points.length !== 6 ||
      !points.every(Number.isFinite)
    )
      throw Error('相关能增量限同核双原子单重态');
    const d = norm(sub(points.slice(0, 3), points.slice(3)));
    if (!(d > 0.1)) throw Error('核间距无效');
    const core = kinds.filter((k) => k !== 'h').length;
    const g = S.setup(kinds, [-d / 2, 0, 0, d / 2, 0, 0], 'plus');
    if (g.n > 38 || g.total / 2 - core > 5) throw Error('超出有限场复核范围');
    const zero = solve(g, 1);
    let t1 = 0,
      residual = 0,
      count = 0;
    function increment(state) {
      progress('相关能增量 · RCCSD(T) − MP2 · ' + ++count + ' / 5');
      const c = cluster.solve(g, state, core);
      t1 = Math.max(t1, c.t1);
      residual = Math.max(residual, c.error);
      return c.correction + c.triples - S.correlation(g, state, core).correction;
    }
    const center = increment(zero);
    function curv(h) {
      return [0, 1].map((axis) => {
        const r = S.solveState(g, 1, {
          start: zero.C,
          field: ids.map((i) => (i === axis ? h : 0)),
          tolerance: 1e-10,
        });
        return (-2 * (increment(r) - center) * G.bohr ** 3) / (h * h);
      });
    }
    const step = 0.002;
    const full = curv(step),
      half = curv(step / 2);
    const delta = half.map((v, i) => (4 * v - full[i]) / 3);
    const difference = Math.max(...half.map((x, i) => Math.abs(x - full[i])));
    if (!delta.every(Number.isFinite) || !(difference < 0.005))
      throw Error('相关能增量未通过步长检验');
    return { distance: d, core, step, full, half, delta, difference, t1, residual };
  }
  function execute(input, progress = () => {}) {
    switch (input.job) {
      case 'rank':
        return rank(input, progress);
      case 'bend':
        return bend(input, progress);
      case 'properties':
        return properties(input, progress);
      case 'postMP2':
        return postMP2(input, progress);
      default:
        throw Error('未知电子计算任务');
    }
  }
  return { spins, execute, frame, site };
}
const LiveQuantum = createLiveQuantum();
if (typeof module === 'object' && module.exports) module.exports = LiveQuantum;
