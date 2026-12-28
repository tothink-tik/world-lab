'use strict';
// A surface net built from actual 3-D orbital samples. Vertices are averages
// of interpolated zero crossings on cell edges. No 2-D textures or videos.
const LiveOrbitalSurface = (() => {
  const Q =
    typeof module === 'object' && module.exports ? require('./live-valence.js') : LiveValence;
  const keys = ['x', 'y', 'z'];
  const edges = [];
  for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) edges.push([i, i | bit]);
  // Same display basis as LiveValence.amplitude. Precompute coordinate
  // offsets and reuse the AO work vector across all samples of this grid.
  // In difference mode the scalar is phi^T [P(E)-P(0)] phi, NOT the
  // difference of arbitrary orbital eigenvectors.
  function grid(data, atoms, level, min, h, n, samples) {
    const delta = level === 'response' ? data.densityChange.matrix : null;
    const coeff = delta ? null : data.levels[level].coeff;
    const q = new Float64Array(data.dimension);
    const nodes = atoms.map((a) => ({
      hydrogen: a.k === 'h',
      offset: keys.map((k, i) =>
        Float64Array.from({ length: n[i] }, (_, j) => min[i] + j * h - a[k]),
      ),
    }));
    let peak = 0,
      at = 0;
    for (let iz = 0; iz < n[2]; iz++)
      for (let iy = 0; iy < n[1]; iy++)
        for (let ix = 0; ix < n[0]; ix++) {
          let j = 0;
          for (const a of nodes) {
            j = Q.basisAt(q, j, a.hydrogen, a.offset[0][ix], a.offset[1][iy], a.offset[2][iz]);
          }
          let value = 0;
          if (delta) {
            for (let i = 0; i < q.length; i++) {
              const row = delta[i];
              let v = row[i] * q[i];
              for (let j = 0; j < i; j++) v += 2 * row[j] * q[j];
              value += v * q[i];
            }
          } else for (let i = 0; i < q.length; i++) value += q[i] * coeff[i];
          samples[at++] = value;
          peak = Math.max(peak, Math.abs(value));
        }
    return peak;
  }
  function build(data, atoms, level, fraction = 0.22) {
    if (
      (level === 'response' ? !data?.densityChange?.norm : !data?.levels?.[level]) ||
      data.ids.length !== atoms.length ||
      atoms.some((a, i) => data.ids[i] !== a.id)
    )
      return [];
    const min = keys.map((k) => Math.min(...atoms.map((o) => o[k])) - 1.54);
    const span = keys.map((k, i) => Math.max(...atoms.map((o) => o[k])) + 1.54 - min[i]);
    const h = Math.max(0.13, Math.max(...span) / 32);
    const n = span.map((d) => Math.ceil(d / h) + 1),
      sx = n[0],
      sy = n[0] * n[1],
      size = sy * n[2];
    const a = new Float64Array(size);
    const peak = grid(data, atoms, level, min, h, n, a);
    if (peak < 1e-10) return [];
    const corners = [0, 1, sx, sx + 1, sy, sy + 1, sy + sx, sy + sx + 1];
    const faces = [];
    for (const sign of [1, -1]) {
      const iso = sign * fraction * peak,
        vertices = new Array(size);
      for (let z = 0; z < n[2] - 1; z++)
        for (let y = 0; y < n[1] - 1; y++)
          for (let x = 0; x < n[0] - 1; x++) {
            const base = x + y * sx + z * sy;
            let mask = 0;
            for (let i = 0; i < 8; i++) if (a[base + corners[i]] > iso) mask |= 1 << i;
            if (mask === 0 || mask === 255) continue;
            let dx = 0,
              dy = 0,
              dz = 0,
              count = 0;
            for (const [i, j] of edges) {
              if (((mask >> i) & 1) === ((mask >> j) & 1)) continue;
              const first = a[base + corners[i]];
              const t = (iso - first) / (a[base + corners[j]] - first);
              dx += (i & 1) + ((j & 1) - (i & 1)) * t;
              dy += ((i >> 1) & 1) + (((j >> 1) & 1) - ((i >> 1) & 1)) * t;
              dz += (i >> 2) + ((j >> 2) - (i >> 2)) * t;
              count++;
            }
            const v = {
              x: min[0] + h * (x + dx / count),
              y: min[1] + h * (y + dy / count),
              z: min[2] + h * (z + dz / count),
            };
            vertices[base] = v;
            function face(bit, i, j) {
              if ((mask & 1) === ((mask >> bit) & 1)) return;
              const b = vertices[base - i],
                c = vertices[base - i - j],
                d = vertices[base - j];
              if (b && c && d) faces.push({ vertices: [v, b, c, d], sign });
            }
            if (y && z) face(1, sx, sy);
            if (x && z) face(2, sy, 1);
            if (x && y) face(4, 1, sx);
          }
    }
    return faces;
  }
  return { build, grid };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveOrbitalSurface;
