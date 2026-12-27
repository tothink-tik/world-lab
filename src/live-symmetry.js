'use strict';
// Spatial symmetry of the real, collinear Hartree–Fock determinant. No
// formula, experimental term, multiplicity ranking or bond labels are inputs.
// A symmetry test is accepted only when it maps like nuclei onto one another.
function createLiveSymmetry() {
  const axes = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  const dot = (a, b) => a.reduce((t, x, j) => t + x * b[j], 0);
  const norm = (a) => Math.hypot(...a);
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  const unit = (a) => a.map((x) => x / norm(a));
  const cross = (a, b) =>
    axes.map((_, i) => a[(i + 1) % 3] * b[(i + 2) % 3] - a[(i + 2) % 3] * b[(i + 1) % 3]);
  const reflect = (u) => (v) => v.map((x, i) => x - 2 * u[i] * dot(u, v));
  const rotate = (u, angle) => (v) => {
    const c = Math.cos(angle),
      s = Math.sin(angle),
      w = cross(u, v);
    return v.map((x, i) => x * c + s * w[i] + u[i] * dot(u, v) * (1 - c));
  };
  const negative = (v) => v.map((x) => -x);
  const packed = (i, j) => (i >= j ? (i * (i + 1)) / 2 + j : (j * (j + 1)) / 2 + i);
  function determinant(m) {
    let d = 1;
    for (let j = 0; j < m.length; j++) {
      let p = j;
      for (let i = j + 1; i < m.length; i++) if (Math.abs(m[i][j]) > Math.abs(m[p][j])) p = i;
      if (Math.abs(m[p][j]) < 1e-12) return 0;
      if (p !== j) {
        [m[j], m[p]] = [m[p], m[j]];
        d = -d;
      }
      d *= m[j][j];
      for (let i = j + 1; i < m.length; i++) {
        const a = m[i][j] / m[j][j];
        for (let k = j + 1; k < m.length; k++) m[i][k] -= a * m[j][k];
      }
    }
    return d;
  }
  // The shell order is the Cartesian order used by LiveGaussian. A rotated
  // normalized x² primitive carries 1/sqrt(3) relative to xy. Rotate the
  // polynomials, including those factors, before evaluating S overlaps.
  const powers = [[], [0], [1], [2], [0, 0], [0, 1], [0, 2], [1, 1], [1, 2], [2, 2]];
  const index = [
    [4, 5, 6],
    [5, 7, 8],
    [6, 8, 9],
  ];
  function representation(op) {
    const cols = axes.map(op);
    return powers.map(([i, j]) => {
      const t = Array(10).fill(0);
      if (i === undefined) t[0] = 1;
      else if (j === undefined) cols[i].forEach((v, a) => (t[1 + a] = v));
      else
        cols[i].forEach((v, a) =>
          cols[j].forEach((w, b) => {
            t[index[a][b]] += (v * w * (a === b ? Math.sqrt(3) : 1)) / (i === j ? Math.sqrt(3) : 1);
          }),
        );
      return t;
    });
  }
  function match(nuclei, op) {
    const perm = nuclei.map((a) => {
      const r = op(a.r);
      return nuclei.findIndex((b) => a.k === b.k && norm(sub(r, b.r)) < 2e-4);
    });
    return perm.includes(-1) || new Set(perm).size !== perm.length ? null : perm;
  }
  // det(C_occ^T S R C_occ) for each spin block, in the original AO basis.
  // This also removes orbital phases and rotations within a filled subspace.
  function overlap(g, state) {
    const shells = g.atoms.map(() => []);
    for (const a of g.shells) shells[a.i].push(a);
    const blocks = state.C.map((coeff, spin) => {
      const occ = coeff.slice(0, spin ? state.beta : state.alpha).map((c) => {
        const v = new Float64Array(g.n);
        for (let i = 0; i < g.n; i++) for (let j = 0; j < g.n; j++) v[j] += c[i] * g.X[i][j];
        return v;
      });
      const left = occ.map((a) =>
        a.map((_, i) => a.reduce((s, x, j) => s + x * g.s[packed(i, j)], 0)),
      );
      return { occ, left };
    });
    return (op) => {
      const perm = match(g.atoms, op);
      if (!perm) return null;
      const transformation = representation(op),
        entries = [];
      for (const [i, list] of shells.entries())
        for (const [k, s] of list.entries()) {
          const target = shells[perm[i]][k];
          s.ls.forEach((l, j) =>
            target.ls.forEach((m, t) => {
              const scale = transformation[l][m];
              if (Math.abs(scale) > 1e-14) entries.push([s.n + j, target.n + t, scale]);
            }),
          );
        }
      const d = blocks.map(({ occ, left }) => {
        const moved = occ.map((c) => {
          const col = new Float64Array(g.n);
          for (const [from, to, w] of entries) col[to] += w * c[from];
          return col;
        });
        return determinant(left.map((a) => moved.map((b) => dot(a, b))));
      });
      return d[0] * d.at(-1);
    };
  }
  function classify(g, state) {
    const atoms = g.atoms,
      probes = [],
      measure = overlap(g, state);
    const at = (operation, op) => {
      const value = measure(op);
      if (value !== null) probes.push({ operation, overlap: value });
      return value;
    };
    const delta = (x) => (x === null ? 1 : Math.abs(Math.abs(x) - 1));
    const result = (group, label, residual = Math.max(...probes.map((p) => delta(p.overlap)))) => ({
      group,
      label: residual <= 0.02 ? label : null,
      residual,
      probes,
    });
    const points = atoms.map((a) => a.r);
    const longest = (v) => v.reduce((a, b) => (norm(a) >= norm(b) ? a : b));
    const axis = unit(longest(points));
    const normal = longest(points.map((r) => cross(axis, r)));
    if (norm(normal) < 2e-5) {
      // A real member of a pure ±Λ pair overlaps its rotated copy by
      // cos(Λ φ). A mixed or broken determinant may fail all four fits.
      const angles = [30, 45, 60, 90, 120];
      const values = angles.map((d) => at('R' + d, rotate(axis, (d * Math.PI) / 180)));
      const residuals = [0, 1, 2, 3].map((l) =>
        Math.max(
          ...angles.map((a, i) =>
            values[i] === null ? 1 : Math.abs(values[i] - Math.cos((l * a * Math.PI) / 180)),
          ),
        ),
      );
      let residual = Math.min(...residuals);
      const lambda = residuals.indexOf(residual);
      let label = ['Σ', 'Π', 'Δ', 'Φ'][lambda];
      const inv = at('i', negative);
      if (inv !== null) {
        label += inv < 0 ? 'u' : 'g';
        residual = Math.max(residual, delta(inv));
      }
      if (lambda === 0) {
        const plane = unit(longest(axes.map((v) => cross(axis, v))));
        const p = at('σv', reflect(plane));
        residual = Math.max(residual, delta(p));
        label += p < 0 ? '⁻' : '⁺';
      }
      return result(inv === null ? 'C∞v' : 'D∞h', label, residual);
    }
    const equiv = atoms.map((a) => atoms.filter((b) => b.k === a.k).length);
    const outer = points.filter((p, i) => equiv[i] === points.length - 1);
    if (points.length === 5 && outer.length === 4) {
      const u = unit(outer[0]);
      const mirrors = outer.slice(1).map((p) => reflect(unit(sub(p, outer[0]))));
      if (match(atoms, rotate(u, (2 * Math.PI) / 3)) && mirrors.every((m) => match(atoms, m))) {
        const values = mirrors.map((m, i) => at('σd' + (i + 1), m));
        const c = at('C3', rotate(u, (2 * Math.PI) / 3));
        const parity = values.every((v) => v > 0) ? 'A₁' : values.every((v) => v < 0) ? 'A₂' : null;
        return result('Td', c > 0 ? parity : null);
      }
    }
    if (points.length === 4 && outer.length === 3) {
      const [a, b, c] = outer;
      const z = unit(cross(sub(a, b), sub(c, b)));
      const c3 = rotate(z, (2 * Math.PI) / 3),
        sv = reflect(unit(cross(z, a)));
      if (match(atoms, c3) && match(atoms, sv)) {
        const rotation = at('C3', c3);
        const vertical = at('σv', sv),
          horizontal = at('σh', reflect(z));
        if (horizontal === null)
          return result('C₃v', rotation > 0 ? (vertical > 0 ? 'A₁' : 'A₂') : null);
        const prime = horizontal > 0 ? '′' : '″';
        const rep = horizontal * vertical > 0 ? 'A₁' : 'A₂';
        return result('D₃h', rotation > 0 ? rep + prime : null);
      }
    }
    const x = unit(normal);
    const yz = at('σmol', reflect(x));
    if (yz === null) return null;
    // z is the twofold axis and the molecule lies in yz. This orientation
    // matters for distinguishing B1 and B2 in C2v.
    for (let i = 0; i < atoms.length; i++)
      for (let j = 0; j < i; j++) {
        if (atoms[i].k !== atoms[j].k) continue;
        const y = unit(sub(points[i], points[j]));
        const xz = at('σ⊥', reflect(y));
        if (xz === null) continue;
        const c2 = at('C2', rotate(unit(cross(x, y)), Math.PI));
        const rep = yz > 0 ? (xz > 0 ? 'A₁' : 'B₂') : xz > 0 ? 'B₁' : 'A₂';
        return result('C₂v', c2 * yz * xz > 0 ? rep : null);
      }
    return result('Cs', yz > 0 ? 'A′' : 'A″');
  }
  return { classify };
}
const LiveSymmetry = createLiveSymmetry();
if (typeof module === 'object' && module.exports) module.exports = LiveSymmetry;
