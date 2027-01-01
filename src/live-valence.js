'use strict';
// Orthogonal valence-only tight binding. All energies including the effective H site
// are illustrative on-site / hopping parameters, not measured orbital energies.
function createLiveValence() {
  const sites = {
    h: { n: 1, s: -11.5 },
    c: { n: 4, s: -19, p: -10.2 },
    n: { n: 5, s: -23, p: -12.4 },
    o: { n: 6, s: -26, p: -14.5 },
  };
  const limit = 32;
  // Default bond lengths (Å) used by the hopping envelope and the
  // mechanical channels. H-H also has a dedicated oscillator in hydrogen.js.
  const lengths = Object.freeze({
    hh: 0.74144,
    ho: 0.96,
    ch: 1.09,
    hn: 1.01,
    co: 1.16,
    no: (1.1 + 1.21) / 2,
    oo: 1.21,
    nn: 1.1,
    cc: 1.54,
    cn: Math.sqrt(1.54 * 1.1 * 1.18),
  });
  const orbitals = (k) => (k === 'h' ? ['1s'] : ['2s', '2px', '2py', '2pz']);
  const matrix = (n) => Array.from({ length: n }, () => new Float64Array(n));
  // Cyclic Jacobi rotations. Coefficients are column eigenvectors, returned
  // one level per row in energy order. A degenerate subspace has no preferred axis.
  function diagonalize(input, tol = 1e-11, largeSCF = false) {
    const n = input.length;
    if (
      !n ||
      n > (largeSCF ? 75 : 60) ||
      input.some((r) => r.length !== n || !r.every(Number.isFinite))
    )
      throw Error('矩阵维数或数值不正确');
    const a = input.map((row) => Float64Array.from(row)),
      v = matrix(n);
    for (let i = 0; i < n; i++) v[i][i] = 1;
    for (let sweep = 0; sweep <= 50; sweep++) {
      let max = 0;
      for (let i = 0; i < n - 1; i++)
        for (let j = i + 1; j < n; j++) {
          const d = a[i][j];
          max = Math.max(max, Math.abs(d));
          if (Math.abs(d) <= tol) continue;
          const tau = (a[j][j] - a[i][i]) / (2 * d);
          const t = (tau < 0 ? -1 : 1) / (Math.abs(tau) + Math.hypot(1, tau));
          const c = 1 / Math.sqrt(1 + t * t),
            s = c * t;
          a[i][i] -= t * d;
          a[j][j] += t * d;
          a[i][j] = a[j][i] = 0;
          for (let k = 0; k < n; k++) {
            if (k !== i && k !== j) {
              const x = a[k][i],
                y = a[k][j];
              a[i][k] = a[k][i] = c * x - s * y;
              a[j][k] = a[k][j] = s * x + c * y;
            }
            const u = v[k][i],
              w = v[k][j];
            v[k][i] = c * u - s * w;
            v[k][j] = s * u + c * w;
          }
        }
      if (max <= tol) {
        return a
          .map((row, i) => {
            const coeff = v.map((r) => r[i]);
            const major = coeff.reduce((x, y) => (Math.abs(y) > Math.abs(x) ? y : x), 0);
            return { energy: row[i], coeff: major < 0 ? coeff.map((x) => -x) : coeff };
          })
          .sort((x, y) => x.energy - y.energy);
      }
    }
    throw Error('对角化未收敛');
  }

  // Direction-cosine s,p blocks and their analytic gradients with respect to R_b-R_a.
  function block(p, hopping) {
    const { a, b, r, r0 } = p;
    const rho = Math.hypot(r, 0.045 * r0);
    const u = [b.x - a.x, b.y - a.y, b.z - a.z].map((d) => d / rho);
    const t = Math.max(0, Math.min(1, (r / r0 - 1.5) / 0.62));
    const envelope = hopping * Math.exp(0.92 * (1 - (r / r0) ** 2));
    const f = envelope * (1 - t) ** 2 * (1 + 2 * t);
    const df = (-1.84 * r * f) / (r0 * r0) - (6 * t * (1 - t) * envelope) / (0.62 * r0);
    const radial = [p.u.x, p.u.y, p.u.z];
    const terms = [];
    for (let i = 0; i < orbitals(a.k).length; i++)
      for (let j = 0; j < orbitals(b.k).length; j++) {
        const l = i - 1,
          m = j - 1;
        const sp = l < 0 ? 4.3 : -4.3;
        const index = Math.max(l, m);
        const value =
          !i && !j ? -3.4 : !i || !j ? sp * u[index] : 7.55 * u[l] * u[m] - (i === j ? 2.45 : 0);
        const grad = radial.map((axis, k) => {
          const du = (z) => (Number(z === k) - u[z] * u[k]) / rho;
          const directional =
            !i && !j ? 0 : !i || !j ? sp * du(index) : 7.55 * (du(l) * u[m] + u[l] * du(m));
          return df * axis * value + f * directional;
        });
        terms.push({ i, j, h: f * value, grad });
      }
    return terms;
  }
  function solve(atoms, pairs, hopping = 1) {
    return electronic(atoms, pairs, hopping, null);
  }
  function probe(atoms, pairs, hopping, field) {
    const r = electronic(atoms, pairs, hopping, field);
    if (r.skipped) return null;
    return { dipole: r.dipole, net: r.net, populations: r.populations, open: r.open };
  }
  // In the live inspector keep the selected multiplicity, including open
  // shells. Ordinary solve/probe callers retain their original occupations.
  // An on-site s-p dipole allows a transverse field to polarize a linear
  // molecule, even if both sites have the same electrostatic potential.
  function inField(atoms, pairs, hopping, field, spin) {
    return electronic(atoms, pairs, hopping, field, spin);
  }
  function electronic(atoms, pairs, hopping, probe, spin = null) {
    const basis = [],
      offsets = new Map();
    let electrons = 0,
      separated = 0;
    for (const a of atoms) {
      const info = sites[a.k];
      offsets.set(a, basis.length);
      electrons += info.n;
      separated += info.s * Math.min(2, info.n) + (info.p || 0) * Math.max(0, info.n - 2);
      for (const label of orbitals(a.k))
        basis.push({ id: a.id, label, onsite: label.endsWith('s') ? info.s : info.p });
    }
    const ids = atoms.map((a) => a.id),
      n = basis.length;
    if (n > limit)
      return {
        ids,
        electrons,
        skipped: true,
        dimension: n,
        reason: '相互作用团簇超过 ' + limit + ' 个价轨道，暂不展示全团簇轨道',
      };
    if (!Number.isFinite(hopping) || hopping < 0 || hopping > 2)
      throw Error('轨道耦合倍率范围为 0 到 2');
    const H = matrix(n);
    basis.forEach((b, i) => (H[i][i] = b.onsite));
    // An electron sees +e E·(r-r0) in eV for V/Å and Å. The neutral
    // charge response is independent of origin. The live spectrum uses
    // the centroid as zero so interchanging atoms cannot shift its levels.
    const sp = [];
    if (probe) {
      if (
        !Array.isArray(probe) ||
        probe.length !== 3 ||
        !Array.from(probe).every((v) => Number.isFinite(v) && Math.abs(v) <= 0.02)
      )
        throw Error('各方向探针电场需在 ±0.02 V/Å 内');
      const origin =
        spin == null
          ? atoms[0]
          : Object.fromEntries(
              ['x', 'y', 'z'].map((k) => [k, atoms.reduce((s, a) => s + a[k], 0) / atoms.length]),
            );
      for (const atom of atoms) {
        const shift = ['x', 'y', 'z'].reduce((q, k, i) => q + probe[i] * (atom[k] - origin[k]), 0);
        const start = offsets.get(atom);
        for (let i = 0; i < orbitals(atom.k).length; i++) H[start + i][start + i] += shift;
        if (spin != null && atom.k !== 'h') {
          // Illustrative one-centre length, in Å, not a fitted static alpha.
          const length = 0.4;
          sp.push({ start, length });
          for (let j = 0; j < 3; j++)
            H[start][start + j + 1] = H[start + j + 1][start] = length * probe[j];
        }
      }
    }
    const links = pairs.map((p) => {
      const rows = block(p, hopping),
        x = offsets.get(p.a),
        y = offsets.get(p.b);
      for (const { i, j, h } of rows) H[x + i][y + j] = H[y + j][x + i] = h;
      return { p, rows, x, y };
    });
    const levels = diagonalize(H);
    let rest = electrons,
      energy = 0;
    let up = (electrons + (spin ?? 1) - 1) / 2,
      down = electrons - up;
    if (
      spin != null &&
      (!Number.isInteger(up) || !Number.isInteger(spin) || spin < 1 || up > n || down < 0)
    )
      throw Error('电子数与所选多重度不匹配');
    const density = matrix(n);
    for (let i = 0; i < n; ) {
      let j = i + 1;
      while (j < n && Math.abs(levels[j].energy - levels[i].energy) < 1e-8) j++;
      const width = j - i;
      const na = Math.min(up, width),
        nb = Math.min(down, width);
      const count = spin == null ? Math.min(rest, 2 * width) : na + nb;
      up -= na;
      down -= nb;
      rest -= count;
      for (let k = i; k < j; k++) {
        const level = levels[k],
          v = level.coeff;
        level.occupation = count / (j - i);
        if (spin != null) {
          level.alpha = na / width;
          level.beta = nb / width;
        }
        energy += level.occupation * level.energy;
        if (level.occupation > 0)
          for (let x = 0; x < n; x++)
            for (let y = 0; y < n; y++) density[x][y] += level.occupation * v[x] * v[y];
      }
      i = j;
    }
    const populations = atoms.map((o) => {
      const start = offsets.get(o),
        count = orbitals(o.k).length;
      const occupancies = Array.from({ length: count }, (_, i) => density[start + i][start + i]);
      const population = occupancies.reduce((s, x) => s + x, 0);
      return {
        id: o.id,
        k: o.k,
        neutral: sites[o.k].n,
        population,
        charge: sites[o.k].n - population,
        occupancies,
      };
    });
    let homo = -1,
      lumo = -1;
    levels.forEach((l, i) => {
      if (l.occupation > 1e-9) homo = i;
      if (lumo < 0 && l.occupation < 2 - 1e-9) lumo = i;
    });
    // Tr[P dH] with both symmetric blocks. This is a partial derivative
    // at fixed electron number; no finite differences are used during motion.
    const interactions = links.map(({ p, x, y, rows }) => {
      const g = [0, 0, 0];
      let index = 0;
      for (const { i, j, grad } of rows) {
        const element = density[x + i][y + j];
        index += element * element;
        for (let k = 0; k < 3; k++) g[k] += 2 * element * grad[k];
      }
      return { a: p.a.id, b: p.b.id, id: p.id, index, gradient: { x: g[0], y: g[1], z: g[2] } };
    });
    const dipole = ['x', 'y', 'z'].map((k) =>
      populations.reduce((s, o, i) => s + o.charge * (atoms[i][k] - atoms[0][k]), 0),
    );
    for (const { start, length } of sp)
      for (let i = 0; i < 3; i++) dipole[i] -= 2 * length * density[start][start + i + 1];
    return {
      ids,
      basis,
      levels,
      electrons,
      homo,
      lumo,
      open: levels.some((l) => l.occupation > 0 && l.occupation < 2),
      gap: lumo < 0 || homo < 0 ? null : Math.max(0, levels[lumo].energy - levels[homo].energy),
      energy,
      separated,
      shift: energy - separated,
      interactions,
      populations,
      dipole,
      dipoleEA: Math.hypot(...dipole),
      net: populations.reduce((s, o) => s + o.charge, 0),
      dimension: n,
    };
  }

  // Solve neutral contact components independently. A wall or a large gap
  // cannot transfer a fractional electron to an unrelated molecule.
  function components(atoms, pairs, hopping = 1, focus = null) {
    if (hopping === 0) pairs = [];
    const neighbours = new Map(atoms.map((a) => [a, []]));
    for (const p of pairs) {
      neighbours.get(p.a).push(p.b);
      neighbours.get(p.b).push(p.a);
    }
    const done = new Set(),
      groups = [];
    for (const atom of atoms) {
      if (done.has(atom)) continue;
      const members = new Set([atom]);
      for (const a of members) {
        done.add(a);
        for (const b of neighbours.get(a)) members.add(b);
      }
      if (focus != null && ![...members].some((a) => a.id === focus)) continue;
      groups.push(
        solve(
          [...members].sort((a, b) => a.id - b.id),
          pairs.filter((p) => members.has(p.a)),
          hopping,
        ),
      );
    }
    return groups;
  }
  // Continuous electronic interaction expansion. Each subtraction uses the
  // SAME number of valence states and electrons, including any spectator.
  // A 3-site increment is F(p,q)-F(p,0)-F(0,q)+F(0,0). It goes to zero as
  // either hopping vanishes, even when isolated atoms have unequal site energies.
  function unperturbed(atoms) {
    let rest = 0;
    const es = [];
    for (const o of atoms) {
      const t = sites[o.k];
      rest += t.n;
      es.push(t.s);
      if (t.p != null) es.push(t.p, t.p, t.p);
    }
    es.sort((a, b) => a - b);
    let e = 0;
    for (const value of es) {
      const count = Math.min(rest, 2);
      e += value * count;
      rest -= count;
      if (!rest) break;
    }
    return e;
  }
  function correction(atoms, pairs, neighbors, capacity, hopping, apply, coefficient) {
    // Bound worst-case cubic electronic work by population, never by distance.
    // Moving atoms through a cutoff must not toggle the approximation.
    if (atoms.length > 12 && coefficient > 0 && hopping > 0)
      return { pair: 0, three: 0, count: 0, total: 0, limited: true };
    const index = new Map(atoms.map((o) => [o.id, o]));
    const add = (system, sign) => {
      for (const g of system.interactions) {
        apply(index.get(g.a), g.gradient, coefficient * sign);
        apply(index.get(g.b), g.gradient, -coefficient * sign);
      }
      return sign * system.energy;
    };
    let pairEnergy = 0,
      threeEnergy = 0,
      count = 0;
    if (coefficient > 0 && hopping > 0) {
      for (const p of pairs) {
        const group = [p.a, p.b];
        pairEnergy += add(solve(group, [p], hopping), 1) - unperturbed(group);
      }
      // Only mutually incompatible channels need a competitive increment.
      // Non-competing angles already have an independent bending potential.
      for (const [center, list] of neighbors)
        for (let i = 0; i < list.length; i++)
          for (let j = i + 1; j < list.length; j++) {
            const p = list[i],
              q = list[j];
            if (p.order + q.order <= capacity(center)) continue;
            const group = [p.a === center ? p.b : p.a, center, q.a === center ? q.b : q.a];
            threeEnergy +=
              add(solve(group, [p, q], hopping), 1) +
              add(solve(group, [p], hopping), -1) +
              add(solve(group, [q], hopping), -1) +
              unperturbed(group);
            count++;
          }
    }
    return {
      pair: coefficient * pairEnergy,
      three: coefficient * threeEnergy,
      count,
      total: coefficient * (pairEnergy + threeEnergy),
    };
  }
  // Compare density operators in exactly the same orthogonal AO basis.
  // Taking the projector sum before differencing makes the observable
  // independent of eigensolver phases and rotations of filled subspaces.
  function difference(on, off) {
    if (
      on?.skipped ||
      off?.skipped ||
      !on ||
      !off ||
      on.dimension !== off.dimension ||
      on.electrons !== off.electrons ||
      on.ids.join('/') !== off.ids.join('/')
    )
      throw Error('电子密度对照需要同一构型与价轨道基组');
    const n = on.dimension;
    const delta = Array.from({ length: n }, () => Array(n).fill(0));
    for (const [system, sign] of [
      [on, 1],
      [off, -1],
    ]) {
      for (const { occupation, coeff } of system.levels) {
        if (occupation === 0) continue;
        for (let i = 0; i < n; i++) {
          const weight = sign * occupation * coeff[i];
          for (let j = 0; j <= i; j++) delta[i][j] += weight * coeff[j];
        }
      }
    }
    let norm = 0,
      trace = 0;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= i; j++) {
        if (Math.abs(delta[i][j]) < 1e-14) delta[i][j] = 0;
        delta[j][i] = delta[i][j];
        norm += (i === j ? 1 : 2) * delta[i][j] ** 2;
      }
      trace += delta[i][i];
    }
    return {
      matrix: delta,
      norm: Math.sqrt(norm),
      trace,
      populations: on.populations.map((a, i) => a.population - off.populations[i].population),
    };
  }
  // Slater-like display functions at true 3-D positions. Colour visualizes the
  // sign of the real orbital; these unnormalised shapes are not used by the solver.
  function basisAt(q, j, hydrogen, x, y, z) {
    const r = Math.sqrt(x * x + y * y + z * z);
    if (hydrogen) q[j++] = Math.exp(-2.9 * r);
    else {
      const f = Math.exp(-3.2 * r);
      q[j++] = f * (1 - 1.2 * r);
      q[j++] = 4.8 * f * x;
      q[j++] = 4.8 * f * y;
      q[j++] = 4.8 * f * z;
    }
    return j;
  }
  function amplitude(data, atoms, level, point) {
    const vector = data.levels[level].coeff;
    const q = new Float64Array(vector.length);
    let j = 0;
    for (const a of atoms)
      j = basisAt(q, j, a.k === 'h', point.x - a.x, point.y - a.y, point.z - a.z);
    return vector.reduce((v, c, i) => v + c * q[i], 0);
  }
  return {
    sites,
    lengths,
    orbitals,
    limit,
    diagonalize,
    solve,
    probe,
    inField,
    components,
    correction,
    amplitude,
    difference,
    basisAt,
  };
}
const LiveValence = createLiveValence();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveValence;
