'use strict';
// Small molecule unrestricted Hartree-Fock, real orbitals, neutral isolated
// nuclei. The singlet is spin restricted. Explicit alpha/beta occupations,
// Pulay mixing, overlap metric and finite-field response, all in atomic units.
function createLiveSCF() {
  const node = typeof module === 'object' && module.exports;
  const G = node ? require('./live-gaussian.js') : LiveGaussian;
  const V = node ? require('./live-valence.js') : LiveValence;
  const debye = 4.803204713 * G.bohr;
  const zeros = (n) => new Float64Array(n);
  const matrix = (n) => Array.from({ length: n }, () => zeros(n));
  const packed = (flat, n) =>
    Array.from({ length: n }, (_, i) => {
      const row = zeros(n);
      for (let j = 0; j < n; j++) row[j] = flat[G.pair(i, j)];
      return row;
    });
  function dot(a, b) {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  }
  function multiply(a, b) {
    const n = b[0].length;
    return a.map((row) => {
      const out = zeros(n);
      for (let k = 0; k < b.length; k++) {
        const x = row[k],
          r = b[k];
        for (let j = 0; j < n; j++) out[j] += x * r[j];
      }
      return out;
    });
  }
  function symmetric(a, b) {
    const out = matrix(a.length);
    for (let i = 0; i < a.length; i++)
      for (let j = 0; j <= i; j++) out[i][j] = out[j][i] = dot(a[i], b[j]);
    return out;
  }
  function transform(h, X) {
    const a = multiply(X, packed(h, X.length));
    return symmetric(a, X);
  }
  function diagonalize(h) {
    return V.diagonalize(h, 1e-12, true);
  }
  function solve(a, b) {
    const n = b.length;
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let j = i + 1; j < n; j++) if (Math.abs(a[j][i]) > Math.abs(a[p][i])) p = j;
      if (Math.abs(a[p][i]) < 1e-14) return null;
      [a[p], a[i]] = [a[i], a[p]];
      [b[p], b[i]] = [b[i], b[p]];
      for (let j = i + 1; j < n; j++) {
        const f = a[j][i] / a[i][i];
        for (let k = i + 1; k < n; k++) a[j][k] -= f * a[i][k];
        b[j] -= f * b[i];
      }
    }
    for (let i = n - 1; i >= 0; i--) {
      for (let j = i + 1; j < n; j++) b[i] -= a[i][j] * b[j];
      b[i] /= a[i][i];
    }
    return b;
  }
  function pulay(history) {
    const k = history.length;
    if (k < 2) return null;
    const a = matrix(k + 1),
      b = zeros(k + 1);
    let largest = 0;
    for (let i = 0; i < k; i++)
      for (let j = 0; j <= i; j++) {
        const value = dot(history[i].error, history[j].error);
        a[j][i] = a[i][j] = value;
        largest = Math.max(largest, value);
      }
    if (largest < 1e-30) return null;
    for (let i = 0; i < k; i++) {
      for (let j = 0; j < k; j++) a[i][j] /= largest;
      a[i][i] += 1e-14;
      a[k][i] = a[i][k] = 1;
    }
    b[k] = 1;
    const weights = solve(a, b);
    if (!weights || weights.some((x) => !Number.isFinite(x) || Math.abs(x) > 40)) return null;
    return weights;
  }
  function diis(history) {
    const k = history.length,
      last = history[k - 1],
      weights = pulay(history);
    if (!weights) return last.fs;
    return last.fs.map((f, s) => {
      const v = matrix(f.length);
      for (let i = 0; i < k; i++) {
        const w = weights[i],
          u = history[i].fs[s];
        for (let j = 0; j < v.length; j++)
          for (let t = 0; t < v.length; t++) v[j][t] += w * u[j][t];
      }
      return v;
    });
  }
  function setup(kinds, points, basis = 'split') {
    const g = G.integrals(kinds, points, basis);
    const eigen = diagonalize(packed(g.s, g.n));
    if (eigen[0].energy < 1e-7) throw Error('基组线性相关，电子态求解中止');
    // Rows of X span an orthonormal basis, X S X^t = I.
    g.X = eigen.map((e) => Float64Array.from(e.coeff, (x) => x / Math.sqrt(e.energy)));
    return g;
  }
  function population(C, occ, g) {
    const a = multiply(C.slice(0, occ), g.X);
    const d = zeros(g.m);
    // Off-diagonal matrix elements count twice in a trace.
    for (let i = 0, k = 0; i < g.n; i++)
      for (let j = 0; j <= i; j++, k++) {
        let p = 0;
        for (const row of a) p += row[i] * row[j];
        d[k] = i === j ? p : 2 * p;
      }
    return d;
  }
  function fock(g, ds, h) {
    const { m, eri, exchange } = g;
    const total = zeros(m);
    for (let i = 0; i < m; i++) total[i] = ds[0][i] + ds.at(-1)[i];
    const a = zeros(m),
      b = ds.length === 2 ? zeros(m) : null;
    const d = ds[0],
      e = ds[1];
    for (let i = 0, k = 0; i < m; i++) {
      let j = h[i],
        x = 0,
        y = 0;
      if (b)
        for (let l = 0; l < m; l++, k++) {
          j += eri[k] * total[l];
          x += exchange[k] * d[l];
          y += exchange[k] * e[l];
        }
      else
        for (let l = 0; l < m; l++, k++) {
          j += eri[k] * total[l];
          x += exchange[k] * d[l];
        }
      a[i] = j - x;
      if (b) b[i] = j - y;
    }
    const fs = b ? [a, b] : [a];
    const energy = g.nuclear + 0.5 * (dot(h, total) + dot(a, d) + dot(b || a, b ? e : d));
    return { total, energy, fs: fs.map((f) => transform(f, g.X)) };
  }
  function residual(fs, C, occ) {
    const n = fs[0].length;
    // Orthogonal-basis F P - P F. Use occupied columns directly.
    const error = zeros((fs.length * n * (n - 1)) / 2);
    let t = 0;
    for (let a = 0; a < fs.length; a++) {
      const u = C[a].slice(0, occ[a]),
        v = multiply(u, fs[a]);
      for (let i = 1; i < n; i++)
        for (let j = 0; j < i; j++) {
          let s = 0;
          for (let o = 0; o < u.length; o++) s += v[o][i] * u[o][j] - v[o][j] * u[o][i];
          error[t++] = s;
        }
    }
    return error;
  }
  function analyze(g, C, occ, ds) {
    const spins = C.length === 2;
    const z = (occ[0] - occ.at(-1)) / 2;
    let s2 = z * (z + 1);
    if (spins) {
      s2 += occ[1];
      for (let i = 0; i < occ[0]; i++)
        for (let j = 0; j < occ[1]; j++) s2 -= dot(C[0][i], C[1][j]) ** 2;
    }
    // Mulliken populations; assign half of each cross-atom overlap to each atom.
    const atoms = g.atoms.map((a) => ({ k: a.k, alpha: 0, beta: 0 }));
    for (let i = 0, k = 0; i < g.n; i++)
      for (let j = 0; j <= i; j++, k++) {
        for (const which of [i, j]) {
          const a = atoms[g.owner[which]],
            w = g.s[k] / 2;
          a.alpha += ds[0][k] * w;
          a.beta += ds.at(-1)[k] * w;
        }
      }
    atoms.forEach((a) => {
      a.spin = a.alpha - a.beta;
    });
    atoms.forEach((a, i) => {
      a.charge = g.atoms[i].z - a.alpha - a.beta;
    });
    return { atoms, s2, ideal: z * (z + 1) };
  }
  // Spherical, spin-averaged isolated-atom density. Fill each degenerate
  // p shell uniformly. No molecular term symbols or reference data enter.
  const atomsCache = new Map();
  function atomDensity(k, basis) {
    const key = k + '-' + basis;
    if (atomsCache.has(key)) return atomsCache.get(key);
    const g = setup([k], [0, 0, 0], basis);
    let f = transform(g.h, g.X),
      d = zeros(g.m);
    for (let iter = 0; iter < 48; iter++) {
      const e = diagonalize(f);
      const tmp = zeros(g.m);
      let left = g.total / 2;
      for (let i = 0; i < e.length && left > 0; ) {
        let j = i + 1;
        while (j < e.length && e[j].energy - e[i].energy < 1e-7) j++;
        const taken = Math.min(j - i, left);
        left -= taken;
        const part = population(
          e.slice(i, j).map((x) => x.coeff),
          j - i,
          g,
        );
        for (let t = 0; t < g.m; t++) tmp[t] += (part[t] * taken) / (j - i);
        i = j;
      }
      let change = 0;
      for (let t = 0; t < g.m; t++) {
        const dx = tmp[t] - d[t];
        change = Math.max(change, Math.abs(dx));
        d[t] += dx * (iter ? 0.68 : 1);
      }
      if (change < 1e-10) break;
      f = fock(g, [d], g.h).fs[0];
    }
    atomsCache.set(key, d);
    return d;
  }
  function atomicGuess(g) {
    if (g.guess) return g.guess;
    const d = zeros(g.m);
    for (const [i, a] of g.atoms.entries()) {
      const part = atomDensity(a.k, g.basis);
      const start = g.owner.indexOf(i);
      let t = 0;
      for (let p = start; g.owner[p] === i; p++)
        for (let q = start; q <= p; q++) d[G.pair(p, q)] = part[t++];
    }
    g.guess = diagonalize(fock(g, [d], g.h).fs[0]).map((e) => e.coeff);
    return g.guess;
  }
  function solveState(g, multiplicity, options = {}) {
    const { field = [0, 0, 0], start = null, steps = 72, tolerance = 2e-9 } = options;
    const delta = multiplicity - 1;
    if (
      !Number.isInteger(multiplicity) ||
      delta < 0 ||
      delta > g.total ||
      (g.total + delta) % 2 ||
      g.total + delta > 2 * g.n
    )
      throw Error('自旋多重度与中性电子数不相容');
    if (
      !Array.isArray(field) ||
      field.length !== 3 ||
      Array.from(field).some((x) => !Number.isFinite(x) || Math.abs(x) > 0.02)
    )
      throw Error('原子单位电场输入无效');
    const occ =
      delta || start?.length === 2 ? [(g.total + delta) / 2, (g.total - delta) / 2] : [g.total / 2];
    const h = Float64Array.from(g.h);
    for (let j = 0; j < 3; j++)
      if (field[j]) for (let i = 0; i < g.m; i++) h[i] += field[j] * g.pos[j][i];
    const occupied = (f) => diagonalize(f).map((e) => e.coeff);
    let C =
      start ||
      Array(occ.length).fill(
        options.guess === 'core' ? occupied(transform(h, g.X)) : atomicGuess(g),
      );
    const history = [];
    let last = Infinity;
    for (let iter = 1; iter <= steps; iter++) {
      const ds = C.map((c, i) => population(c, occ[i], g));
      const { total, fs, energy } = fock(g, ds, h);
      const error = residual(fs, C, occ),
        norm = Math.sqrt(dot(error, error));
      if (!Number.isFinite(norm) || !Number.isFinite(energy)) break;
      if (norm < tolerance && (Math.abs(last - energy) < 1e-9 || iter === 1)) {
        // A stationary determinant can have inverted levels. Also require the
        // occupied space to contain the lowest Fock eigenvalues.
        const spectra = fs.map((f) => diagonalize(f));
        let penalty = 0;
        for (let s = 0; s < fs.length; s++) {
          const v = multiply(C[s].slice(0, occ[s]), fs[s]);
          for (let i = 0; i < occ[s]; i++) penalty += dot(C[s][i], v[i]) - spectra[s][i].energy;
        }
        if (penalty <= 1e-7) {
          const au = g.pos.map(
            (a, i) => g.atoms.reduce((x, t) => x + t.z * t.r[i], 0) - dot(a, total),
          );
          const vector = au.map((d) => d * debye);
          const spin = analyze(g, C, occ, ds);
          return {
            energy,
            iterations: iter,
            error: norm,
            multiplicity,
            alpha: occ[0],
            beta: occ.at(-1),
            ...spin,
            au,
            vector,
            dipole: Math.hypot(...vector),
            orbitals: spectra.map((levels) => levels.map((l) => l.energy)),
            C: spectra.map((levels) => levels.map((l) => l.coeff)),
          };
        }
      }
      history.push({ fs, error });
      if (history.length > 8) history.shift();
      const next = diis(history);
      C = next.map(occupied);
      last = energy;
    }
    throw Error('电子态未自洽，请更换初始结构或自旋态');
  }
  // Sum canonical MP2 double excitations in the same finite basis. Only
  // occupied/virtual products are transformed, never the full MO tensor.
  function correlation(g, result, core = 0) {
    // For a post-MP2 correlation increment use the *same* frozen occupied
    // orbitals as the restricted coupled-cluster calculation. The ordinary
    // MP2 property calculation remains all-electron.
    if (
      !Number.isInteger(core) ||
      core < 0 ||
      (core && (result.C.length !== 1 || core >= result.alpha))
    )
      throw Error('冻结芯层需要有效的受限闭壳层占据数');
    const { n, m, eri, X } = g;
    const blocks = result.C.map((rotation, spin) => {
      const c = multiply(rotation, X),
        occ = spin ? result.beta : result.alpha,
        eps = result.orbitals[spin];
      const rows = c.map((row) => {
        const indices = [];
        for (let j = 0; j < n; j++) if (Math.abs(row[j]) > 1e-14) indices.push(j);
        return indices;
      });
      return { c, rows, occ, eps, v: n - occ };
    });
    // (ia|jb) from four successive index contractions. Keep the two
    // untransformed indices packed, and materialize only one occupied i
    // at a time. In particular no O(n^6) pair-by-pair ERI transform.
    const packed = Array.from({ length: n }, (_, i) =>
      Int32Array.from({ length: n }, (_, j) => G.pair(i, j)),
    );
    const first = Array.from({ length: n }, () => zeros(m));
    const second = Array.from({ length: n }, () => zeros(m));
    function rotate(i, left) {
      const v = left.c[i];
      for (let u = 0; u < n; u++) {
        const dest = first[u];
        dest.fill(0);
        for (const k of left.rows[i]) {
          const off = packed[u][k] * m,
            c = v[k];
          for (let l = 0; l < m; l++) dest[l] += c * eri[off + l];
        }
      }
      for (let a = left.occ; a < n; a++) {
        const dest = second[a];
        dest.fill(0);
        for (const k of left.rows[a]) {
          const row = first[k],
            c = left.c[a][k];
          for (let l = 0; l < m; l++) dest[l] += c * row[l];
        }
      }
    }
    let minDen = Infinity;
    const third = zeros(n),
      table = Array.from({ length: n }, () => zeros(n));
    function terms(left, right, i, sameSpin, oppositeSpin) {
      const { c, rows, eps, occ } = right;
      let same = 0,
        opposite = 0;
      for (let j = oppositeSpin ? core : i + 1; j < occ; j++) {
        const scale = left.eps[i] + eps[j];
        for (let a = left.occ; a < n; a++) {
          const col = second[a],
            dest = table[a];
          third.fill(0);
          for (const k of rows[j]) {
            const u = c[j][k],
              ids = packed[k];
            for (let t = 0; t < n; t++) third[t] += u * col[ids[t]];
          }
          for (let b = occ; b < n; b++) dest[b] = dot(third, c[b]);
        }
        for (let a = left.occ; a < n; a++)
          for (let b = occ; b < n; b++) {
            const w = table[a][b];
            const d = left.eps[a] + eps[b] - scale;
            if (Math.abs(w) > 1e-12) {
              minDen = Math.min(minDen, d);
              if (!(d > 0.005)) throw Error('电子激发能隙过小，二阶微扰不可靠');
              if (oppositeSpin) opposite -= (w * w) / d;
            }
            if (sameSpin && j > i && b > a) {
              const asym = w - table[b][a];
              if (Math.abs(asym) > 1e-12) {
                if (!(d > 0.005)) throw Error('电子激发能隙过小，二阶微扰不可靠');
                same -= (asym * asym) / d;
              }
            }
          }
      }
      return { same, opposite };
    }
    const a = blocks[0],
      b = blocks.at(-1);
    let same = 0,
      opposite = 0;
    for (let i = core; i < a.occ; i++) {
      rotate(i, a);
      const pair = terms(a, b, i, a === b, true);
      opposite += pair.opposite;
      same += a === b ? 2 * pair.same : terms(a, a, i, true, false).same;
    }
    if (a !== b)
      for (let i = 0; i < b.occ - 1; i++) {
        rotate(i, b);
        same += terms(b, b, i, true, false).same;
      }
    const correction = opposite + same;
    return {
      opposite,
      same,
      correction,
      energy: result.energy + correction,
      gap: Number.isFinite(minDen) ? minDen : null,
    };
  }
  // Stability probe at M_s=0. Opposite rotations of the two occupied
  // frontier orbitals seed two spin blocks; never call this a pure singlet.
  function brokenSinglet(g, r) {
    if (r.multiplicity !== 1 || r.C.length !== 1) throw Error('需要限制性单重态作为起点');
    const i = r.alpha - 1;
    const rotate = (a, k) =>
      r.C[0].map((row, j) =>
        j !== i && j !== k
          ? row
          : Float64Array.from(
              row,
              (t, l) =>
                t * Math.cos(a) + Math.sin(a) * (j === i ? 1 : -1) * r.C[0][j === i ? k : i][l],
            ),
      );
    let best = null,
      attempts = 0;
    for (let a = i + 1; a <= Math.min(i + 6, g.n - 1); a++) {
      try {
        const candidate = solveState(g, 1, {
          start: [rotate(0.5, a), rotate(-0.5, a)],
          steps: 96,
          tolerance: 2e-10,
        });
        attempts++;
        if (
          candidate.s2 > 0.001 &&
          candidate.energy < r.energy - 1e-7 &&
          (!best || candidate.energy < best.energy - 1e-9)
        )
          best = candidate;
      } catch {
        // An individual starting rotation may fail to converge.
      }
    }
    if (!attempts) throw Error('六种轨道初猜均未自洽');
    return best;
  }
  return { setup, solveState, correlation, brokenSinglet, pulay, debye };
}
const LiveSCF = createLiveSCF();
if (typeof module === 'object' && module.exports) module.exports = LiveSCF;
