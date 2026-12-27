'use strict';
// Restricted closed-shell CCSD(T) with a T1-transformed Hamiltonian. Spatial orbitals,
// T2(i,j,a,b)=t(i alpha,j beta -> a alpha,b beta). Virtual indices start at o.
function createLiveCluster() {
  const node = typeof module === 'object' && module.exports;
  const S = node ? require('./live-scf.js') : LiveSCF;
  const zeros = (n) => new Float64Array(n);
  function dot(x, y) {
    let v = 0;
    for (let i = 0; i < x.length; i++) v += x[i] * y[i];
    return v;
  }
  // Write (p r | q s) ordered as p,r,q,s. First transform one AO pair to
  // a packed MO pair. The second transform reads its transpose by row.
  function orbitals(g, res, core) {
    const n = g.n - core,
      n2 = n * n,
      o = res.alpha - core;
    const c = res.C[0].slice(core).map((row) => {
      const r = zeros(g.n);
      for (let j = 0; j < g.n; j++) for (let i = 0; i < g.n; i++) r[i] += row[j] * g.X[j][i];
      return r;
    });
    const m = (n * (n + 1)) / 2;
    const half = zeros(m * g.m),
      ints = zeros(n2 * n2),
      B = zeros(n * g.n);
    function pass(src, rows, final) {
      for (let u = 0; u < rows; u++) {
        const offset = u * g.m;
        B.fill(0);
        for (let i = 0, k = offset; i < g.n; i++) {
          for (let j = 0; j <= i; j++) {
            const v = src[k++];
            if (v === 0) continue;
            for (let a = 0, t = 0; a < n; a++, t += g.n) {
              B[t + j] += c[a][i] * v;
              if (i !== j) B[t + i] += c[a][j] * v;
            }
          }
        }
        for (let a = 0, h = 0, z = 0; a < n; a++, h += g.n) {
          for (let b = 0; b <= a; b++, z++) {
            let sum = 0;
            const v = c[b];
            for (let k = 0; k < g.n; k++) sum += v[k] * B[h + k];
            if (!final) half[z * g.m + u] = sum;
            else {
              const p = pairA[u],
                r = pairB[u];
              ints[(p * n + r) * n2 + a * n + b] =
                ints[(p * n + r) * n2 + b * n + a] =
                ints[(r * n + p) * n2 + a * n + b] =
                ints[(r * n + p) * n2 + b * n + a] =
                  sum;
            }
          }
        }
      }
    }
    const pairA = [],
      pairB = [];
    for (let a = 0; a < n; a++)
      for (let b = 0; b <= a; b++) {
        pairA.push(a);
        pairB.push(b);
      }
    pass(g.eri, g.m, false);
    pass(half, m, true);
    const eps = res.orbitals[0].slice(core);
    // Reconstruct the one-electron part including the frozen orbitals.
    const h = zeros(n2);
    for (let p = 0; p < n; p++)
      for (let r = 0; r < n; r++) {
        let x = p === r ? eps[p] : 0;
        for (let i = 0; i < o; i++)
          x -= 2 * ints[(p * n + r) * n2 + i * n + i] - ints[(p * n + i) * n2 + i * n + r];
        h[p * n + r] = x;
      }
    return { n, o, ints, h, eps };
  }
  function equations({ n, o, ints, h, eps }) {
    const v = n - o,
      n2 = n * n,
      packet = v * v,
      singles = v * o,
      L = singles + singles * singles;
    const T = (i, j, a, b) => singles + (i * o + j) * packet + (a - o) * v + (b - o);
    const t = (i, a) => i * v + a - o;
    const denom = zeros(L);
    for (let i = 0; i < o; i++)
      for (let a = o; a < n; a++) {
        denom[t(i, a)] = eps[i] - eps[a];
        for (let j = 0; j < o; j++)
          for (let b = o; b < n; b++) denom[T(i, j, a, b)] = eps[i] + eps[j] - eps[a] - eps[b];
      }
    if (denom.some((x) => x >= -0.01)) throw Error('闭壳层轨道能隙过小');
    // All dressed integrals used by the residual have at least one occupied
    // index, except the particle-particle ladder. Store just these pair rows.
    const rows = o * (n + v);
    const z = zeros(rows * n2),
      rot = zeros(rows * n2),
      f = zeros(n2),
      temp = zeros(n2);
    const W = zeros(o ** 4),
      X = zeros(singles * singles),
      Y = zeros(singles * singles);
    const u = (m, b, e, j) => ((j * o + m) * v + b - o) * v + e - o;
    const row = (p, r) => (p < o ? p * n + r : o * n + (p - o) * o + r);
    const V = (p, q, r, s) =>
      p < o || r < o ? z[row(p, r) * n2 + q * n + s] : z[row(q, s) * n2 + p * n + r];

    // Couple symmetric and antisymmetric virtual pairs separately. Integral
    // permutation symmetry exchanges BOTH free indices when e,f are swapped.
    // Assemble the bare matrices once, then transform only the two external
    // bra indices for each iterate instead of rotating all v^4 integrals.
    const pairs = (v * (v + 1)) / 2,
      size = (n * (n + 1)) / 2;
    const even = zeros(pairs * size),
      odd = zeros(pairs * size);
    for (let a = 0, k = 0; a < n; a++)
      for (let b = 0; b <= a; b++) {
        for (let e = o; e < n; e++)
          for (let d = o; d <= e; d++, k++) {
            const ab = ints[(a * n + e) * n2 + b * n + d],
              ba = e === d ? 0 : ints[(a * n + d) * n2 + b * n + e];
            even[k] = ab + ba;
            odd[k] = ab - ba;
          }
      }
    const plus = zeros(pairs),
      minus = zeros(pairs),
      bare = zeros(n2),
      ladder = zeros(L);
    function particles(x) {
      for (let i = 0; i < o; i++)
        for (let j = 0; j <= i; j++) {
          let r = 0;
          for (let e = o; e < n; e++)
            for (let d = o; d <= e; d++, r++) {
              const a = x[T(i, j, e, d)],
                b = x[T(i, j, d, e)];
              plus[r] = 0.5 * (a + b);
              minus[r] = 0.5 * (a - b);
            }
          let k = 0;
          for (let a = 0; a < n; a++)
            for (let b = 0; b <= a; b++) {
              let s = 0,
                h = 0;
              if (i === j || a === b) {
                for (let c = 0; c < pairs; c++, k++) s += even[k] * plus[c];
              } else {
                for (let c = 0; c < pairs; c++, k++) {
                  s += even[k] * plus[c];
                  h += odd[k] * minus[c];
                }
              }
              bare[a * n + b] = s + h;
              bare[b * n + a] = s - h;
            }
          for (let a = o; a < n; a++)
            for (let b = 0; b < n; b++) {
              let s = bare[a * n + b];
              for (let m = 0; m < o; m++) s -= x[t(m, a)] * bare[m * n + b];
              bare[a * n + b] = s;
            }
          for (let a = o; a < n; a++)
            for (let b = o; b < n; b++) {
              let s = bare[a * n + b];
              for (let m = 0; m < o; m++) s -= x[t(m, b)] * bare[a * n + m];
              ladder[T(i, j, a, b)] = s;
            }
        }
    }
    function dress(x) {
      // L A R, L = I - t1, R = I + t1. L changes virtual rows, R
      // changes occupied columns. Each pass reads a contiguous pair block.
      function transform(src, dst, count, first) {
        for (let w = 0; w < count; w++) {
          const off = w * n2;
          for (let p = 0; p < n; p++) {
            const width = first && p >= o ? o : n;
            const k = off + p * n;
            for (let j = 0; j < o; j++) {
              let a = src[k + j];
              for (let b = o; b < n; b++) a += x[t(j, b)] * src[k + b];
              temp[p * n + j] = a;
            }
            for (let r = o; r < width; r++) temp[p * n + r] = src[k + r];
            if (p >= o)
              for (let i = 0; i < o; i++) {
                const a = x[t(i, p)];
                for (let r = 0; r < width; r++) temp[p * n + r] -= a * temp[i * n + r];
              }
            if (first) {
              for (let r = 0; r < width; r++) dst[row(p, r) * n2 + w] = temp[p * n + r];
            } else {
              for (let r = 0; r < n; r++) dst[k + r] = temp[p * n + r];
            }
          }
        }
      }
      transform(ints, rot, n2, true);
      transform(rot, z, rows, false);
      particles(x);
      for (let p = 0; p < n; p++) {
        for (let r = 0; r < n; r++) {
          let a = h[p * n + r];
          if (p >= o) for (let i = 0; i < o; i++) a -= x[t(i, p)] * h[i * n + r];
          temp[p * n + r] = a;
        }
        for (let r = 0; r < n; r++) {
          let a = temp[p * n + r];
          if (r < o) for (let b = o; b < n; b++) a += x[t(r, b)] * temp[p * n + b];
          for (let i = 0; i < o; i++) a += 2 * V(p, i, r, i) - V(p, i, i, r);
          f[p * n + r] = a;
        }
      }
    }
    function step(x) {
      dress(x);
      const d = zeros(L);
      const A = (i, j, a, b) => x[T(i, j, a, b)];
      const tau = (i, j, a, b) => 2 * A(i, j, a, b) - A(i, j, b, a);
      let energy = 0;
      for (let i = 0; i < o; i++)
        for (let a = o; a < n; a++) {
          let r = f[a * n + i];
          for (let m = 0; m < o; m++)
            for (let e = o; e < n; e++) {
              const mult = tau(i, m, a, e);
              r += f[m * n + e] * mult;
              for (let b = o; b < n; b++) r += V(a, m, e, b) * tau(i, m, e, b);
              for (let j = 0; j < o; j++) r -= V(m, j, i, e) * tau(m, j, a, e);
              energy +=
                V(i, m, a, e) * (mult + 2 * x[t(i, a)] * x[t(m, e)] - x[t(i, e)] * x[t(m, a)]);
            }
          d[t(i, a)] = r;
        }
      // Occupied and virtual Fock blocks. V(m,n,e,f) is unchanged by T1.
      for (let b = o; b < n; b++)
        for (let e = o; e < n; e++) {
          let val = 0;
          for (let m = 0; m < o; m++)
            for (let l = 0; l < o; l++)
              for (let a = o; a < n; a++) val += tau(m, l, b, a) * V(m, l, e, a);
          f[b * n + e] -= val;
        }
      for (let m = 0; m < o; m++)
        for (let j = 0; j < o; j++) {
          let val = 0;
          for (let l = 0; l < o; l++)
            for (let e = o; e < n; e++)
              for (let a = o; a < n; a++) val += tau(j, l, e, a) * V(m, l, e, a);
          f[m * n + j] += val;
        }
      for (let m = 0; m < o; m++)
        for (let l = 0; l < o; l++)
          for (let i = 0; i < o; i++)
            for (let j = 0; j < o; j++) {
              let val = V(m, l, i, j);
              for (let e = o; e < n; e++)
                for (let b = o; b < n; b++) val += V(m, l, e, b) * A(i, j, e, b);
              W[((m * o + l) * o + i) * o + j] = val;
            }
      for (let j = 0; j < o; j++)
        for (let m = 0; m < o; m++)
          for (let b = o; b < n; b++)
            for (let e = o; e < n; e++) {
              let direct = V(m, b, e, j),
                exchange = V(m, b, j, e);
              for (let l = 0; l < o; l++) {
                // V(m,l,e,a) is unchanged by T1. Exchange the pair and
                // amplitude slots together to keep all four reads contiguous.
                let i1 = (m * n + e) * n2 + l * n + o,
                  i2 = (l * n + e) * n2 + m * n + o;
                let t1 = T(l, j, b, o),
                  t2 = T(j, l, b, o);
                for (let a = o; a < n; a++) {
                  const v1 = ints[i1++],
                    v2 = ints[i2++],
                    c = x[t1++],
                    k = x[t2++];
                  direct -= 0.5 * (v1 * (c - 2 * k) + v2 * k);
                  exchange -= 0.5 * v2 * c;
                }
              }
              X[u(m, b, e, j)] = direct;
              Y[u(m, b, e, j)] = exchange;
            }
      function mixed(i, j, a, b) {
        let y = 0;
        let q = T(i, j, a, o);
        for (let e = o; e < n; e++) y += x[q++] * f[b * n + e];
        for (let m = 0; m < o; m++) {
          let k = u(m, b, o, j),
            g = u(m, a, o, j);
          let p = T(i, m, a, o),
            r = T(m, i, a, o),
            h = T(m, i, b, o);
          for (let e = o; e < n; e++, k++) {
            const c = x[p++];
            y += (2 * c - x[r++]) * X[k] - c * Y[k] - x[h++] * Y[g++];
          }
          y -= A(i, m, a, b) * f[m * n + j];
        }
        return y;
      }
      for (let i = 0; i < o; i++)
        for (let j = 0; j <= i; j++)
          for (let a = o; a < n; a++)
            for (let b = o; b < (i === j ? a + 1 : n); b++) {
              let r = V(a, b, i, j) + mixed(i, j, a, b) + mixed(j, i, b, a);
              for (let m = 0; m < o; m++)
                for (let l = 0; l < o; l++) r += W[((m * o + l) * o + i) * o + j] * A(m, l, a, b);
              r += ladder[T(i, j, a, b)];
              d[T(i, j, a, b)] = d[T(j, i, b, a)] = r;
            }
      for (let k = 0; k < L; k++) d[k] /= denom[k];
      return { d, energy };
    }
    return { step, L, singles };
  }

  // Canonical perturbative triples, spin-flipped triples have equal energy.
  // Ordered spatial indices for each equal-spin subset eliminate the 3! terms.
  function triples({ n, o, ints, eps }, x) {
    const v = n - o,
      v2 = v * v,
      n2 = n * n;
    const V = (p, q, r, s) => ints[(p * n + r) * n2 + q * n + s];
    const A = (i, j, a, b) => x[o * v + (i * o + j) * v2 + (a - o) * v + b - o];
    const T = (i, a) => x[i * v + a - o];
    let energy = 0;
    // Cache sum_d T_ij(U,d) (B d | C K). Both exchange terms use
    // permutations of the same spatial contraction. Keep d contiguous.
    const contracted = zeros(o ** 3 * v ** 3);
    const index = (i, j, k, a, b, c) =>
      ((((i * o + j) * o + k) * v + a - o) * v + b - o) * v + c - o;
    let pos = 0;
    for (let i = 0; i < o; i++)
      for (let j = 0; j < o; j++)
        for (let k = 0; k < o; k++)
          for (let a = o; a < n; a++)
            for (let b = o; b < n; b++)
              for (let c = o; c < n; c++) {
                let s = 0,
                  d = (c * n + k) * n2 + b * n + o,
                  q = o * v + (i * o + j) * v2 + (a - o) * v;
                for (let r = 0; r < v; r++) s += x[q++] * ints[d++];
                contracted[pos++] = s;
              }
    for (let beta = 0; beta < 2; beta++) {
      const spin = [0, 0, beta];
      const oi = new Int32Array(3),
        va = new Int32Array(3);
      for (let i = 0; i < o; i++)
        for (let j = 0; j < i; j++)
          for (let k = 0; k < (beta ? o : j); k++) {
            oi[0] = i;
            oi[1] = j;
            oi[2] = k;
            const e = eps[i] + eps[j] + eps[k];
            for (let a = o; a < n; a++)
              for (let b = o; b < a; b++)
                for (let c = o; c < (beta ? n : b); c++) {
                  va[0] = a;
                  va[1] = b;
                  va[2] = c;
                  let W = 0,
                    D = 0;
                  for (let r = 0; r < 3; r++) {
                    const s = (r + 1) % 3,
                      t = (r + 2) % 3;
                    const I = oi[r],
                      J = oi[s],
                      K = oi[t],
                      si = spin[r],
                      sj = spin[s],
                      sk = spin[t];
                    for (let q = 0; q < 3; q++) {
                      const p = (q + 1) % 3,
                        z = (q + 2) % 3;
                      const U = va[q],
                        B = va[p],
                        C = va[z],
                        sa = spin[q],
                        sb = spin[p],
                        sc = spin[z];
                      if (si === sa) {
                        const g = (sj === sb ? V(B, C, J, K) : 0) - (sk === sb ? V(B, C, K, J) : 0);
                        D += T(I, U) * g;
                      }
                      if (si === sa) {
                        if (sc === sk) W += contracted[index(I, J, K, U, B, C)];
                        if (sb === sk) W -= contracted[index(I, J, K, U, C, B)];
                      }
                      if (sj === sa) {
                        if (sc === sk) W -= contracted[index(J, I, K, U, B, C)];
                        if (sb === sk) W += contracted[index(J, I, K, U, C, B)];
                      }
                      if ((si === sa || si === sb) && (sk === sc || sj === sc)) {
                        for (let l = 0; l < o; l++) {
                          const amp =
                            (si === sa ? A(I, l, U, B) : 0) - (si === sb ? A(I, l, B, U) : 0);
                          const g =
                            (sc === sk ? V(l, C, J, K) : 0) - (sc === sj ? V(l, C, K, J) : 0);
                          W -= amp * g;
                        }
                      }
                    }
                  }
                  energy += (2 * W * (W + D)) / (e - eps[a] - eps[b] - eps[c]);
                }
          }
    }
    return energy;
  }
  function solve(g, res, core = 0) {
    // The optional homonuclear field check has two independent axes and
    // inversion symmetry. Bound that more expensive configuration separately.
    const symmetric =
      g.n <= 38 && g.basis === 'plus' && g.atoms.length === 2 && g.atoms[0].k === g.atoms[1].k;
    if (
      res.C.length !== 1 ||
      res.multiplicity !== 1 ||
      !Number.isInteger(core) ||
      core < 0 ||
      core >= res.alpha ||
      res.alpha - core > 5 ||
      g.n > 43 ||
      (g.n > 26 && res.alpha - core > 3 && !symmetric)
    )
      throw Error('超出小型闭壳层范围');
    const active = orbitals(g, res, core);
    const { step, L, singles } = equations(active);
    const history = [];
    let x = zeros(L),
      last = null;
    for (let i = 0; i < 45; i++) {
      const { d, energy } = step(x);
      const error = Math.sqrt(dot(d, d));
      if (i && error < 5e-10 && Math.abs(last - energy) < 5e-11)
        return {
          triples: triples(active, x),
          correction: energy,
          energy: res.energy + energy,
          core,
          error,
          iterations: i + 1,
          t1: Math.sqrt(dot(x.subarray(0, singles), x.subarray(0, singles)) / active.o),
          max: Math.max(...x.map(Math.abs)),
        };
      if (!Number.isFinite(error) || error > 5) break;
      last = energy;
      for (let k = 0; k < L; k++) x[k] += d[k];
      history.push({ x, error: d });
      if (history.length > 7) history.shift();
      const w = S.pulay(history);
      if (w) {
        x = zeros(L);
        for (let j = 0; j < history.length; j++) {
          const old = history[j].x;
          for (let k = 0; k < L; k++) x[k] += w[j] * old[k];
        }
      } else x = x.slice();
    }
    throw Error('耦合簇求解未收敛');
  }
  function pairSpace(g, res) {
    if (
      res.C.length !== 1 ||
      res.multiplicity !== 1 ||
      res.alpha < 1 ||
      res.alpha >= g.n ||
      g.n > 43 ||
      g.n - res.alpha + 1 > 40
    )
      throw Error('电子对计算需要小型受限闭壳层参考');
    return orbitals(g, res, res.alpha - 1);
  }
  return { solve, pairSpace };
}
const LiveCluster = createLiveCluster();
if (typeof module === 'object' && module.exports) module.exports = LiveCluster;
