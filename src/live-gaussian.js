'use strict';
// All-electron Cartesian s,p,d Gaussian integrals in atomic units. Numerical
// basis data for H, C, N, O from Basis Set Exchange, version 1.
// Each row lists primitive exponents, s coefficients and any shared p coefficients.
function createLiveGaussian() {
  const tables = {
    small: {
      h: [
        [
          [3.425250914, 0.6239137298, 0.168855404],
          [0.1543289673, 0.5353281423, 0.4446345422],
        ],
      ],
      c: [
        [
          [71.61683735, 13.04509632, 3.53051216],
          [0.1543289673, 0.5353281423, 0.4446345422],
        ],
        [
          [2.941249355, 0.6834830964, 0.2222899159],
          [-0.09996722919, 0.3995128261, 0.7001154689],
          [0.155916275, 0.6076837186, 0.3919573931],
        ],
      ],
      n: [
        [
          [99.10616896, 18.05231239, 4.885660238],
          [0.1543289673, 0.5353281423, 0.4446345422],
        ],
        [
          [3.780455879, 0.8784966449, 0.2857143744],
          [-0.09996722919, 0.3995128261, 0.7001154689],
          [0.155916275, 0.6076837186, 0.3919573931],
        ],
      ],
      o: [
        [
          [130.7093214, 23.80886605, 6.443608313],
          [0.1543289673, 0.5353281423, 0.4446345422],
        ],
        [
          [5.033151319, 1.169596125, 0.38038896],
          [-0.09996722919, 0.3995128261, 0.7001154689],
          [0.155916275, 0.6076837186, 0.3919573931],
        ],
      ],
    },
    split: {
      h: [
        [
          [5.447178, 0.82454724],
          [0.1562849787, 0.9046908767],
        ],
        [[0.18319158], [1]],
      ],
      c: [
        [
          [172.256, 25.9109, 5.53335],
          [0.06176690738, 0.3587940429, 0.7007130837],
        ],
        [
          [3.66498, 0.770545],
          [-0.3958951621, 1.215834356],
          [0.2364599466, 0.8606188057],
        ],
        [[0.195857], [1], [1]],
      ],
      n: [
        [
          [242.766, 36.4851, 7.81449],
          [0.05986570051, 0.352955003, 0.706513006],
        ],
        [
          [5.42522, 1.14915],
          [-0.4133000774, 1.224417267],
          [0.2379720162, 0.8589530586],
        ],
        [[0.283205], [1], [1]],
      ],
      o: [
        [
          [322.037, 48.4308, 10.4206],
          [0.05923939339, 0.3514999608, 0.707657921],
        ],
        [
          [7.40294, 1.5762],
          [-0.4044535832, 1.221561761],
          [0.244586107, 0.8539553735],
        ],
        [[0.373684], [1], [1]],
      ],
    },
    six: {
      h: [
        [
          [18.73113696, 2.825394365, 0.6401216923],
          [0.03349460434, 0.2347269535, 0.8137573261],
        ],
        [[0.1612777588], [1]],
      ],
      c: [
        [
          [3047.52488, 457.369518, 103.948685, 29.2101553, 9.28666296, 3.16392696],
          [0.001834737132, 0.01403732281, 0.06884262226, 0.2321844432, 0.4679413484, 0.3623119853],
        ],
        [
          [7.86827235, 1.88128854, 0.544249258],
          [-0.1193324198, -0.1608541517, 1.143456438],
          [0.06899906659, 0.316423961, 0.7443082909],
        ],
        [[0.1687144782], [1], [1]],
      ],
      n: [
        [
          [4173.51146, 627.457911, 142.902093, 40.2343293, 12.8202129, 4.39043701],
          [0.00183477216, 0.013994627, 0.06858655181, 0.232240873, 0.4690699481, 0.3604551991],
        ],
        [
          [11.62636186, 2.716279807, 0.7722183966],
          [-0.1149611817, -0.1691174786, 1.145851947],
          [0.06757974388, 0.3239072959, 0.7408951398],
        ],
        [[0.2120314975], [1], [1]],
      ],
      o: [
        [
          [5484.67166, 825.234946, 188.046958, 52.9645, 16.8975704, 5.79963534],
          [0.00183107443, 0.0139501722, 0.0684450781, 0.232714336, 0.470192898, 0.358520853],
        ],
        [
          [15.53961625, 3.599933586, 1.01376175],
          [-0.1107775495, -0.1480262627, 1.130767015],
          [0.07087426823, 0.3397528391, 0.7271585773],
        ],
        [[0.2700058226], [1], [1]],
      ],
    },
  };
  // aug-cc-pVDZ v1, BSE, Dunning (1989) + Kendall et al. (1992).
  // Angular momentum, primitive exponents, contraction. Cartesian 6d.
  // This table is used only in the independent restricted comparison.
  const augmented = {
    h: [
      [0, [13.01, 1.962, 0.4446, 0.122], [0.019685, 0.137977, 0.478148, 0.50124]],
      [0, [0.122], [1]],
      [1, [0.727], [1]],
      [0, [0.02974], [1]],
      [1, [0.141], [1]],
    ],
    c: [
      [
        0,
        [6665, 1000, 228, 64.71, 21.06, 7.495, 2.797, 0.5215, 0.1596],
        [0.000692, 0.005329, 0.027077, 0.101718, 0.27474, 0.448564, 0.285074, 0.015204, -0.003191],
      ],
      [
        0,
        [6665, 1000, 228, 64.71, 21.06, 7.495, 2.797, 0.5215, 0.1596],
        [
          -0.000146, -0.001154, -0.005725, -0.023312, -0.063955, -0.149981, -0.127262, 0.544529,
          0.580496,
        ],
      ],
      [0, [0.1596], [1]],
      [1, [9.439, 2.002, 0.5456, 0.1517], [0.038109, 0.20948, 0.508557, 0.468842]],
      [1, [0.1517], [1]],
      [2, [0.55], [1]],
      [0, [0.0469], [1]],
      [1, [0.04041], [1]],
      [2, [0.151], [1]],
    ],
    n: [
      [
        0,
        [9046, 1357, 309.3, 87.73, 28.56, 10.21, 3.838, 0.7466, 0.2248],
        [0.0007, 0.005389, 0.027406, 0.103207, 0.278723, 0.44854, 0.278238, 0.01544, -0.002864],
      ],
      [
        0,
        [9046, 1357, 309.3, 87.73, 28.56, 10.21, 3.838, 0.7466, 0.2248],
        [
          -0.000153, -0.001208, -0.005992, -0.024544, -0.067459, -0.158078, -0.121831, 0.549003,
          0.578815,
        ],
      ],
      [0, [0.2248], [1]],
      [1, [13.55, 2.917, 0.7973, 0.2185], [0.039919, 0.217169, 0.510319, 0.462214]],
      [1, [0.2185], [1]],
      [2, [0.817], [1]],
      [0, [0.06124], [1]],
      [1, [0.05611], [1]],
      [2, [0.23], [1]],
    ],
    o: [
      [
        0,
        [11720, 1759, 400.8, 113.7, 37.03, 13.27, 5.025, 1.013, 0.3023],
        [0.00071, 0.00547, 0.027837, 0.1048, 0.283062, 0.448719, 0.270952, 0.015458, -0.002585],
      ],
      [
        0,
        [11720, 1759, 400.8, 113.7, 37.03, 13.27, 5.025, 1.013, 0.3023],
        [
          -0.00016, -0.001263, -0.006267, -0.025716, -0.070924, -0.165411, -0.116955, 0.557368,
          0.572759,
        ],
      ],
      [0, [0.3023], [1]],
      [1, [17.7, 3.854, 1.046, 0.2753], [0.043018, 0.228913, 0.508728, 0.460531]],
      [1, [0.2753], [1]],
      [2, [1.185], [1]],
      [0, [0.07896], [1]],
      [1, [0.06856], [1]],
      [2, [0.332], [1]],
    ],
  };
  const diffuse = { h: 0.036, c: 0.0438, n: 0.0639, o: 0.0845 };
  // Separate diffuse and polarization shells. Six Cartesian d functions.
  // response uses split-valence orbitals, diffuse valence functions from
  // 6-31++G and the outer p(H)/d(C,N,O) exponents of aug-cc-pVDZ. It is
  // a mixed basis, NOT the full aug-cc-pVDZ set.
  const tail = { h: 0.141, c: 0.151, n: 0.23, o: 0.332 };
  const specs = {
    small: ['small'],
    split: ['split'],
    p631: ['six', 'polar'],
    plus: ['six', 'polar', true],
    augDZ: ['augDZ'],
    response: ['split', 'diffuse', true],
  };
  const charge = { h: 1, c: 6, n: 7, o: 8 };
  const bohr = 0.529177210544; // Å
  const hartree = 27.211386245981; // eV
  const zeros = (n) => new Float64Array(n);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const diff = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const pair = (i, j) => (i >= j ? (i * (i + 1)) / 2 + j : (j * (j + 1)) / 2 + i);
  const axes = [1, 9, 81];
  // Base-nine multi-indices, sorted by total derivative order.
  const code = [0],
    first = [0],
    previous = [0],
    twice = [0],
    repeat = [0];
  const sizes = [1];
  for (let order = 1; order <= 8; order++) {
    for (let x = order; x >= 0; x--)
      for (let y = order - x; y >= 0; y--) {
        const z = order - x - y;
        const i = x + 9 * y + 81 * z;
        const k = x ? 0 : y ? 1 : 2;
        const m = [x, y, z][k];
        first.push(k);
        repeat.push(m - 1);
        previous.push(code.indexOf(i - axes[k]));
        twice.push(m === 1 ? 0 : code.indexOf(i - 2 * axes[k]));
        code.push(i);
      }
    sizes.push(code.length);
  }
  const lookup = new Map(code.map((v, i) => [v, i]));
  const powers = code.map((c) => [c % 9, Math.floor(c / 9) % 9, Math.floor(c / 81)]);
  const degree = powers.map((a) => a[0] + a[1] + a[2]);
  const combine = Array.from({ length: 35 }, (_, i) =>
    Array.from({ length: 35 }, (_, j) => lookup.get(code[i] + code[j])),
  );
  // Boys integrals F_j(t). Positive series for the highest required order,
  // then downward recursion avoids cancellation at short distances.
  function boys(t, m, out) {
    if (t > 42) {
      out[0] = 0.5 * Math.sqrt(Math.PI / t);
      for (let j = 1; j <= m; j++) out[j] = ((2 * j - 1) * out[j - 1]) / (2 * t);
      return;
    }
    const ex = Math.exp(-t);
    let term = 1 / (2 * m + 1),
      sum = term;
    for (let i = 1; i < 165; i++) {
      term *= t / (m + i + 0.5);
      sum += term;
      if (term <= sum * 1e-16) break;
    }
    out[m] = ex * sum;
    for (let i = m - 1; i >= 0; i--) out[i] = (2 * t * out[i + 1] + ex) / (2 * i + 1);
  }
  // R^j_ijk derivatives of F0(rho |P-Q|²). A single scratch buffer per build.
  function coulomb(P, Q, rho, order, buffer) {
    const { r, f, d } = buffer;
    for (let i = 0; i < 3; i++) d[i] = P[i] - Q[i];
    boys(rho * dot(d, d), order, f);
    for (let j = 0, scale = 1; j <= order; j++, scale *= -2 * rho) r[j][0] = scale * f[j];
    for (let l = 1; l <= order; l++) {
      const lo = sizes[l - 1],
        hi = sizes[l];
      for (let j = 0; j <= order - l; j++) {
        const a = r[j],
          b = r[j + 1];
        for (let i = lo; i < hi; i++) a[i] = d[first[i]] * b[previous[i]] + repeat[i] * b[twice[i]];
      }
    }
    return r[0];
  }
  function shells(kinds, points, spec) {
    const [key, polar, extra] = spec;
    const result = [];
    let n = 0;
    for (const [i, k] of kinds.entries()) {
      const add = (exponents, ls, coeffs) => {
        const prim = exponents.map((a, j) => {
          const c = ((2 * a) / Math.PI) ** 0.75;
          const coeff = ls.map(
            (l, t) =>
              (coeffs[t][j] * c * (4 * a) ** (degree[l] / 2)) /
              (powers[l].includes(2) ? Math.sqrt(3) : 1),
          );
          return { a, coeff };
        });
        result.push({
          n,
          size: ls.length,
          ls,
          level: degree[ls.at(-1)],
          prim,
          origin: points[i],
          i,
        });
        n += ls.length;
      };
      if (key === 'augDZ') {
        const powersByL = [[0], [1, 2, 3], [4, 5, 6, 7, 8, 9]];
        for (const [l, exponents, coeff] of augmented[k]) {
          const ls = powersByL[l];
          add(
            exponents,
            ls,
            ls.map(() => coeff),
          );
        }
        continue;
      }
      for (const [exponents, s, p] of tables[key][k]) {
        if (p) add(exponents, [0, 1, 2, 3], [s, p, p, p]);
        else add(exponents, [0], [s]);
      }
      if (extra) {
        const ls = k === 'h' ? [0] : [0, 1, 2, 3];
        add(
          [diffuse[k]],
          ls,
          ls.map(() => [1]),
        );
      }
      if (polar) {
        const ls = k === 'h' ? [1, 2, 3] : [4, 5, 6, 7, 8, 9];
        add(
          [polar === 'diffuse' ? tail[k] : k === 'h' ? 1.1 : 0.8],
          ls,
          ls.map(() => [1]),
        );
      }
    }
    // Only the second response calculation for a diatomic or triatomic
    // uses up to 3 × 25 Cartesian functions. Other jobs retain the old cap.
    const limit = key === 'augDZ' && kinds.length <= 3 ? 75 : 60;
    if (n > limit) throw Error('选定基组超过 ' + limit + ' 个函数，需选更小的分子');
    return { shells: result, n };
  }
  // Expand (x-A)^i (x-B)^j into derivatives, using x-P times a
  // Hermite Gaussian of rank t = sigma times rank t+1 plus t times rank t-1.
  function hermite(i, j, da, db, sigma) {
    const e = [1, 0, 0, 0, 0];
    for (let l = 0; l < i + j; l++) {
      const center = l < i ? da : db;
      let last = 0;
      for (let t = 0; t <= l + 1; t++) {
        const v = e[t];
        e[t] = center * v + sigma * last + (t + 1) * (e[t + 1] || 0);
        last = v;
      }
    }
    return e;
  }
  function products(A, B, u, v, one, buf) {
    const a = u.a,
      b = v.a,
      p = a + b,
      sigma = 0.5 / p;
    const P = A.origin.map((x, i) => (a * x + b * B.origin[i]) / p);
    const delta = diff(A.origin, B.origin);
    const factor = Math.exp(((-a * b) / p) * dot(delta, delta));
    if (factor < 1e-19) return null;
    const da = diff(P, A.origin),
      db = diff(P, B.origin);
    const order = A.level + B.level,
      width = sizes[order],
      volume = (Math.PI / p) ** 1.5;
    const attr = zeros(width);
    for (const atom of one.atoms) {
      const R = coulomb(P, atom.r, p, order, buf);
      const fac = (-2 * Math.PI * atom.z) / p;
      for (let t = 0; t < width; t++) attr[t] += fac * R[t];
    }
    const columns = [];
    const terms = [[], [], []];
    for (let k = 0; k < 3; k++)
      for (let i = 0; i <= A.level; i++)
        for (let j = 0; j <= B.level; j++) terms[k][3 * i + j] = hermite(i, j, da[k], db[k], sigma);
    for (let i = 0; i < A.size; i++)
      for (let j = 0; j < B.size; j++) {
        if (A === B && j > i) continue;
        const id = pair(A.n + i, B.n + j);
        const l = powers[A.ls[i]],
          r = powers[B.ls[j]];
        const f = factor * u.coeff[i] * v.coeff[j];
        const e = zeros(width);
        const dir = [
          terms[0][3 * l[0] + r[0]],
          terms[1][3 * l[1] + r[1]],
          terms[2][3 * l[2] + r[2]],
        ];
        const nz = [];
        for (let t = 0; t < width; t++) {
          const x = powers[t];
          const value = f * dir[0][x[0]] * dir[1][x[1]] * dir[2][x[2]];
          if (value !== 0) {
            e[t] = value;
            nz.push(t);
            one.h[id] += value * attr[t];
          }
        }
        const overlap = volume * e[0];
        one.s[id] += overlap;
        // Apply the Laplacian to the right primitive. Integrate r_B^2 by
        // differentiating the first and second Gaussian moments analytically.
        let moment = overlap * (dot(db, db) + 3 * sigma),
          lower = 0;
        for (let t = 0; t < 3; t++) {
          const linear = volume * (e[t + 1] || 0);
          one.pos[t][id] += P[t] * overlap + linear;
          moment += 2 * (db[t] * linear + volume * (e[combine[t + 1][t + 1]] || 0));
          if (r[t] === 2)
            lower += volume * f * terms[t][3 * l[t]][0] * dir[(t + 1) % 3][0] * dir[(t + 2) % 3][0];
        }
        one.h[id] += (2 * degree[B.ls[j]] + 3) * b * overlap - 2 * b * b * moment - lower;
        columns.push({ id, e, nz });
      }
    return { P, p, order, width, columns };
  }
  // ERIs in a packed AO-pair basis. Each primitive shell pair uses
  // derivatives up to order 4, so the Coulomb kernel needs at most order 8.
  function repulsion(left, right, eri, m, buf) {
    const p = left.p,
      q = right.p;
    const scale = (2 * Math.PI ** 2.5) / (p * q * Math.sqrt(p + q));
    const R = coulomb(left.P, right.P, (p * q) / (p + q), left.order + right.order, buf);
    const tmp = buf.tmp;
    for (const a of left.columns) {
      for (let j = 0; j < right.width; j++) {
        let x = 0;
        for (let i = 0; i < a.nz.length; i++) {
          const t = a.nz[i];
          x += a.e[t] * R[combine[t][j]];
        }
        tmp[j] = (degree[j] % 2 === 1 ? -scale : scale) * x;
      }
      for (const b of right.columns) {
        let sum = 0;
        for (let j = 0; j < b.nz.length; j++) {
          const t = b.nz[j];
          sum += tmp[t] * b.e[t];
        }
        eri[a.id * m + b.id] += sum;
        if (left !== right) eri[b.id * m + a.id] += sum;
      }
    }
  }
  function integrals(kinds, xyz, basis = 'split') {
    if (
      !Object.hasOwn(specs, basis) ||
      !Array.isArray(kinds) ||
      !kinds.length ||
      kinds.length > 12 ||
      Array.from(kinds).some((k) => typeof k !== 'string' || !Object.hasOwn(charge, k)) ||
      !Array.isArray(xyz) ||
      xyz.length !== 3 * kinds.length ||
      Array.from(xyz).some((v) => !Number.isFinite(v) || Math.abs(v) > 10000)
    )
      throw Error('高斯基组只支持 H、C、N、O 和完整的三维坐标');
    const total = kinds.reduce((s, k) => s + charge[k], 0);
    // Keeping the origin near the molecule protects translational invariance.
    const center = [0, 1, 2].map(
      (j) => kinds.reduce((s, k, i) => s + xyz[3 * i + j] * charge[k], 0) / total,
    );
    const positions = kinds.map((_, i) => center.map((x, j) => (xyz[3 * i + j] - x) / bohr));
    const atoms = kinds.map((k, i) => ({ k, z: charge[k], r: positions[i] }));
    let nuclear = 0;
    for (let i = 1; i < atoms.length; i++)
      for (let j = 0; j < i; j++) {
        const r = Math.hypot(...diff(positions[i], positions[j]));
        if (r < 0.5) throw Error('原子核过近，无法稳定求解电子态');
        nuclear += (atoms[i].z * atoms[j].z) / r;
      }
    const { shells: list, n } = shells(kinds, positions, specs[basis]);
    const m = (n * (n + 1)) / 2;
    const buf = { r: sizes.slice().reverse().map(zeros), f: zeros(9), d: zeros(3), tmp: zeros(35) };
    const one = { atoms, s: zeros(m), h: zeros(m), pos: [zeros(m), zeros(m), zeros(m)] };
    const productsList = [],
      owner = [];
    for (const [i, a] of list.entries()) {
      for (let k = 0; k < a.size; k++) owner.push(a.i);
      for (let j = 0; j <= i; j++) {
        const b = list[j];
        for (const u of a.prim)
          for (const v of b.prim) {
            const value = products(a, b, u, v, one, buf);
            if (value) productsList.push(value);
          }
      }
    }
    const eri = zeros(m * m);
    for (let i = 0; i < productsList.length; i++)
      for (let j = 0; j <= i; j++) repulsion(productsList[i], productsList[j], eri, m, buf);
    // Symmetrized exchange for a packed, symmetric density matrix.
    const exchange = zeros(m * m);
    for (let i = 0; i < n; i++)
      for (let j = 0; j <= i; j++) {
        const row = pair(i, j) * m;
        for (let k = 0; k < n; k++)
          for (let l = 0; l <= k; l++) {
            exchange[row + pair(k, l)] =
              0.5 * (eri[pair(i, k) * m + pair(j, l)] + eri[pair(i, l) * m + pair(j, k)]);
          }
      }
    return {
      ...one,
      basis,
      n,
      m,
      total,
      owner,
      nuclear,
      eri,
      exchange,
      shells: list.map(({ i, n, ls }) => ({ i, n, ls })),
    };
  }
  return { integrals, bohr, hartree, pair, charge: Object.freeze(charge) };
}
const LiveGaussian = createLiveGaussian();
if (typeof module === 'object' && module.exports) module.exports = LiveGaussian;
