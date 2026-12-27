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
    const z = zeros(n2 * n2),
      rot = zeros(n2 * n2),
      f = zeros(n2),
      temp = zeros(n2);
    const W = zeros(o ** 4),
      X = zeros(singles * singles),
      Y = zeros(singles * singles);
    const u = (m, b, e, j) => ((j * o + m) * v + b - o) * v + e - o;
    const V = (p, q, r, s) => z[(p * n + r) * n2 + q * n + s];
    // e^(-T1) a^+ e^(T1) and its annihilation counterpart act on
    // opposite slots. Pair transpose permits contiguous inner loops.
    function dress(x) {
      function transform(src, dst) {
        for (let w = 0; w < n2; w++) {
          const start = w * n2;
          for (let p = 0; p < n; p++) {
            const k = start + p * n;
            for (let r = 0; r < n; r++) temp[p * n + r] = src[k + r];
            if (p >= o)
              for (let i = 0; i < o; i++) {
                const a = x[t(i, p)];
                if (Math.abs(a) < 1e-15) continue;
                for (let r = 0; r < n; r++) temp[p * n + r] -= a * src[start + i * n + r];
              }
            for (let j = 0; j < o; j++) {
              let sum = 0;
              for (let a = o; a < n; a++) sum += x[t(j, a)] * temp[p * n + a];
              temp[p * n + j] += sum;
            }
            for (let r = 0; r < n; r++) dst[(p * n + r) * n2 + w] = temp[p * n + r];
          }
        }
      }
      transform(ints, rot);
      transform(rot, z);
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
              for (let l = 0; l < o; l++)
                for (let a = o; a < n; a++) {
                  const v1 = V(m, l, e, a),
                    v2 = V(m, l, a, e),
                    c = A(j, l, a, b),
                    k = A(j, l, b, a);
                  direct -= 0.5 * (v1 * (c - 2 * k) + v2 * k);
                  exchange -= 0.5 * v2 * c;
                }
              X[u(m, b, e, j)] = direct;
              Y[u(m, b, e, j)] = exchange;
            }
      function mixed(i, j, a, b) {
        let y = 0;
        for (let e = o; e < n; e++) {
          y += A(i, j, a, e) * f[b * n + e];
          for (let m = 0; m < o; m++) {
            const k = u(m, b, e, j);
            y += tau(i, m, a, e) * X[k] - A(i, m, a, e) * Y[k] - A(i, m, e, b) * Y[u(m, a, e, j)];
          }
        }
        for (let m = 0; m < o; m++) y -= A(i, m, a, b) * f[m * n + j];
        return y;
      }
      for (let i = 0; i < o; i++)
        for (let j = 0; j <= i; j++)
          for (let a = o; a < n; a++)
            for (let b = o; b < (i === j ? a + 1 : n); b++) {
              let r = V(a, b, i, j) + mixed(i, j, a, b) + mixed(j, i, b, a);
              for (let m = 0; m < o; m++)
                for (let l = 0; l < o; l++) r += W[((m * o + l) * o + i) * o + j] * A(m, l, a, b);
              // Particle-particle ladder.
              let k = T(i, j, o, o);
              for (let e = o; e < n; e++) {
                let q = (a * n + e) * n2 + b * n + o;
                for (let c = o; c < n; c++) r += z[q++] * x[k++];
              }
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
                      if ((si === sa || sj === sa) && (sk === sc || sk === sb)) {
                        for (let d = o; d < n; d++) {
                          const amp =
                            (si === sa ? A(I, J, U, d) : 0) - (sj === sa ? A(I, J, d, U) : 0);
                          const g =
                            (sc === sk ? V(B, C, d, K) : 0) - (sb === sk ? V(B, C, K, d) : 0);
                          W += amp * g;
                        }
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
    if (
      res.C.length !== 1 ||
      res.multiplicity !== 1 ||
      !Number.isInteger(core) ||
      core < 0 ||
      core >= res.alpha ||
      res.alpha - core > 5 ||
      g.n > 26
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
  return { solve };
}
const LiveCluster = createLiveCluster();
if (typeof module === 'object' && module.exports) module.exports = LiveCluster;
