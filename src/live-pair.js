'use strict';
// Frozen pairs + a spin-adapted two-electron CI in the RHF frontier
// orbital and every virtual orbital. Orbital relaxation is via a new RHF
// solution at each finite field. No measured energies or formula names.
function createLivePair() {
  const node = typeof module === 'object' && module.exports;
  const V = node ? require('./live-valence.js') : LiveValence;
  const cluster = node ? require('./live-cluster.js') : LiveCluster;
  const zero = (n) => new Float64Array(n);
  const dot = (x, y) => {
    let z = 0;
    for (let i = 0; i < x.length; i++) z += x[i] * y[i];
    return z;
  };
  // Davidson iteration in the spin/spatial symmetry sector of the
  // reference configuration. The residual is checked in the full space.
  function lowest(H) {
    const columns = [],
      images = [],
      projected = [];
    const n = H.length;
    let next = zero(n);
    next[0] = 1;
    for (let it = 1; it <= Math.min(48, n); it++) {
      for (let repeat = 0; repeat < 2; repeat++)
        for (const col of columns) {
          const f = dot(col, next);
          for (let i = 0; i < n; i++) next[i] -= col[i] * f;
        }
      const norm = Math.sqrt(dot(next, next));
      if (!(norm > 1e-13)) break;
      for (let i = 0; i < n; i++) next[i] /= norm;
      columns.push(next);
      const prod = Float64Array.from(H, (r) => dot(r, next));
      images.push(prod);
      const row = columns.map((x) => dot(x, prod));
      for (const [j, r] of projected.entries()) r.push(row[j]);
      projected.push(row);
      const { energy, coeff } = V.diagonalize(projected, 1e-14)[0];
      const x = zero(n),
        res = zero(n);
      for (let k = 0; k < it; k++)
        for (let i = 0; i < n; i++) {
          x[i] += coeff[k] * columns[k][i];
          res[i] += coeff[k] * images[k][i];
        }
      for (let i = 0; i < n; i++) res[i] -= energy * x[i];
      const error = Math.sqrt(dot(res, res));
      if (error < 1e-10) return { energy, x, error, iterations: it };
      for (let i = 0; i < n; i++) {
        const d = energy - H[i][i];
        res[i] /= Math.abs(d) < 1e-6 ? (d > 0 ? 1 : -1) * 1e-6 : d;
      }
      next = res;
    }
    throw Error('电子对组态未收敛');
  }
  // Reconstruct the spin-summed AO density of the CI state, including
  // every off-diagonal MO coherence. Do not borrow UHF populations.
  function populations(g, r, density) {
    const n = g.n,
      core = r.alpha - 1;
    const mo = r.C[0].map((row) =>
      Float64Array.from({ length: n }, (_, i) => {
        let s = 0;
        for (let j = 0; j < n; j++) s += row[j] * g.X[j][i];
        return s;
      }),
    );
    const weighted = mo.map((row, i) =>
      i < core
        ? Float64Array.from(row, (x) => 2 * x)
        : Float64Array.from({ length: n }, (_, j) => {
            let s = 0;
            for (let k = 0; k < density.length; k++) s += density[i - core][k] * mo[core + k][j];
            return s;
          }),
    );
    const atoms = g.atoms.map((a) => ({ k: a.k, electrons: 0 }));
    for (let i = 0, p = 0; i < n; i++)
      for (let j = 0; j <= i; j++, p++) {
        let charge = 0;
        for (let l = 0; l < n; l++) charge += mo[l][i] * weighted[l][j];
        atoms[g.owner[i]].electrons += charge * g.s[p];
        if (i !== j) atoms[g.owner[j]].electrons += charge * g.s[p];
      }
    if (Math.abs(atoms.reduce((s, a) => s + a.electrons, 0) - 2 * r.alpha) > 1e-7)
      throw Error('电子对布居积分未守恒');
    return atoms.map(({ k, electrons }, i) => ({
      k,
      alpha: electrons / 2,
      beta: electrons / 2,
      spin: 0,
      charge: g.atoms[i].z - electrons,
    }));
  }
  function solve(g, r, analyze = true) {
    const { n, h, ints } = cluster.pairSpace(g, r);
    // Normalized symmetric spatial products, i >= j. In the unsymmetrized
    // basis H(ij,kl) = h_ik δ_jl + h_jl δ_ik + (ik|jl).
    const pairs = [];
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) pairs.push([i, j]);
    const elem = (i, j, k, l) =>
      (j === l ? h[i * n + k] : 0) +
      (i === k ? h[j * n + l] : 0) +
      ints[(i * n + k) * n * n + j * n + l];
    const H = pairs.map(() => zero(pairs.length));
    for (const [a, [i, j]] of pairs.entries())
      for (let b = 0; b <= a; b++) {
        const [k, l] = pairs[b];
        const value =
          (elem(i, j, k, l) + elem(i, j, l, k)) / Math.sqrt((i === j ? 2 : 1) * (k === l ? 2 : 1));
        H[a][b] = H[b][a] = value;
      }
    const ground = lowest(H);
    const C = Array.from({ length: n }, () => zero(n));
    for (const [a, [i, j]] of pairs.entries())
      C[i][j] = C[j][i] = ground.x[a] / (i === j ? 1 : Math.SQRT2);
    // At M_s=0, <S²> equals 1 minus the spatial exchange expectation.
    // Diagonalize the spin-summed one-particle density, trace = 2.
    let exchange = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) exchange += C[i][j] * C[j][i];
    const density = C.map((row) => Float64Array.from(C, (col) => 2 * dot(row, col)));
    const occupations = V.diagonalize(density, 1e-13)
      .reverse()
      .map((e) => Math.max(0, e.energy));
    const s2 = Math.abs(1 - exchange);
    const correction = ground.energy - H[0][0];
    if (
      !(
        s2 < 1e-9 &&
        Math.abs(occupations.reduce((a, b) => a + b, 0) - 2) < 1e-9 &&
        correction <= 1e-10
      )
    )
      throw Error('电子对自旋、占据数或变分检查失败');
    return {
      ...(analyze ? { atoms: populations(g, r, density) } : {}),
      active: n,
      frozen: r.alpha - 1,
      configurations: H.length,
      iterations: ground.iterations,
      residual: ground.error,
      energy: r.energy + correction,
      correction,
      s2,
      occupations,
      referenceWeight: ground.x[0] ** 2,
    };
  }
  return { solve };
}
const LivePair = createLivePair();
if (typeof module === 'object' && module.exports) module.exports = LivePair;
