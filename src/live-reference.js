'use strict';
// Fit coefficients ONLY. Display-only reference calculations are loaded by
// the lab, never by this module or the integrator.
const LiveReference = (() => {
  const table =
    typeof module === 'object' && module.exports
      ? require('./live-reference-data')
      : LiveReferenceData;
  const options = Object.freeze({
    ch2: Object.freeze([
      'ch2-pure-u',
      'ch2-pure-r',
      'ch2-core-u',
      'ch2-core-r',
      'ch2-cas-u',
      'ch2-cas-r',
      'ch2-raw-u',
      'ch2-raw-r',
    ]),
    n2: Object.freeze(['n2-core', 'n2-limit', 'n2-qz', 'n2-tz', 'n2-lang']),
  });
  const titles = Object.freeze({
    'ch2-pure-u': '单重态校准 · 非受限起步',
    'ch2-pure-r': '单重态校准 · 受限起步',
    'ch2-cas-u': 'CASSCF · 非受限起步',
    'ch2-cas-r': 'CASSCF · 受限起步',
    'ch2-raw-u': '原始非受限 · UCCSD(T)',
    'ch2-raw-r': '原始受限 · RCCSD(T)',
    'ch2-core-u': '非受限 · 全电子修正',
    'ch2-core-r': '受限 · 全电子修正',
    'n2-tz': '同基组张量 · TZ',
    'n2-qz': '同基组张量 · QZ',
    'n2-lang': '文献均值 + QZ 方向差',
    'n2-limit': '文献均值 + 外推方向差',
    'n2-core': '双向外推 + 芯层修正',
    legacy: 'v0.30 · 原响应',
  });
  const valid = (type, curve) => (type === 'ch2' || type === 'n2') && options[type].includes(curve);
  function powers(x) {
    const v = [1, x, x * x];
    v.push(v[2] * x, v[2] * v[2]);
    return v;
  }
  // A value and three first derivatives. Avoid dividing by coordinates:
  // equal bonds and exactly central geometries are common interventions.
  function polynomial(terms, c, u) {
    let value = 0,
      dx = 0,
      dy = 0,
      dz = 0;
    const [x, y, z] = u;
    for (let i = 0; i < c.length; i++) {
      const [a, b, h] = terms[i],
        v = c[i];
      value += v * x[a] * y[b] * z[h];
      if (a) dx += v * a * x[a - 1] * y[b] * z[h];
      if (b) dy += v * b * x[a] * y[b - 1] * z[h];
      if (h) dz += v * h * x[a] * y[b] * z[h - 1];
    }
    return [value, dx, dy, dz];
  }
  const key = {
    'ch2-raw-r': 'r',
    'ch2-raw-u': 'u',
    'ch2-cas-r': 'sr',
    'ch2-cas-u': 'su',
    'ch2-pure-r': 'mr',
    'ch2-pure-u': 'mu',
    'ch2-core-r': 'cr',
    'ch2-core-u': 'cu',
  };
  const mixed = (curve) => curve === 'ch2-raw-u' || curve === 'ch2-core-u';
  function seedS2(r1, r2, angle) {
    const u = [((r1 + r2) / 2 - 1.105) / 0.045, (angle - 102) / 6, (r1 - r2) / 0.07];
    if (!u.every((v) => Number.isFinite(v) && Math.abs(v) <= 1 + 1e-10)) return null;
    return polynomial(table.ch2.even, table.ch2.s2, u.map(powers))[0];
  }
  function chPair(x, y, z, curve) {
    if (!valid('ch2', curve)) throw Error('请选择适用于 CH₂ 的单重态或原始参考');
    const c = table.ch2,
      u = [powers(x), powers(y), powers(z)];
    const k = key[curve],
      transfer = k.startsWith('m');
    const core = k.startsWith('c');
    const [e, o] = c[transfer ? 's' + k[1] : core ? k[1] : k];
    const axial = polynomial(c.even, e, u),
      lateral = polynomial(c.odd, o, u);
    // Independent restricted and unrestricted basis corrections. As
    // the geometry moves, differentiate both the amplitude and the axes.
    if (core) {
      const [stretch, bend, ss, bb] = c.shape[k[1]];
      axial[0] += c.offset[k[1]] + x * (stretch + x * ss) + y * (bend + y * bb);
      axial[1] += stretch + 2 * ss * x;
      axial[2] += bend + 2 * bb * y;
    }
    if (transfer) {
      const a = polynomial(c.correction[0], c.transfer[0], u);
      const b = polynomial(c.correction[1], c.transfer[1], u);
      for (let j = 0; j < 4; j++) {
        axial[j] += a[j];
        lateral[j] += b[j];
      }
      axial[0] += c.shift;
    }
    return { axial, lateral };
  }
  function spin(r1, r2, angle) {
    const x = ((r1 + r2) / 2 - 1.105) / 0.045,
      y = (angle - 102) / 6,
      z = (r1 - r2) / 0.07;
    if (![x, y, z].every((v) => Number.isFinite(v) && Math.abs(v) <= 1 + 1e-10)) return null;
    const c = table.ch2;
    const result = { s2: polynomial(c.even, c.s2, [powers(x), powers(y), powers(z)])[0] };
    for (const curve of options.ch2) {
      const p = chPair(x, y, z, curve);
      result[key[curve]] = [p.axial[0], p.lateral[0]];
    }
    return result;
  }
  function evaluate(c, x) {
    let v = 0,
      d = 0;
    for (let i = c.length - 1; i >= 0; i--) {
      d = d * x + v;
      v = v * x + c[i];
    }
    return [v, d];
  }
  // Both components use a common theory and basis. Preserve the trace
  // exactly. The optional hybrid mode substitutes the Lang mean explicitly.
  function nPair(x, dx, curve, mean, slope) {
    if (!valid('n2', curve)) throw Error('请选择适用于 N₂ 的极化率模型');
    if (curve === 'n2-limit') {
      const [split, d] = evaluate(table.n2.split, x);
      return {
        parallel: mean + (2 * split) / 3,
        transverse: mean - split / 3,
        dParallel: dx * (slope + (2 * d) / 3),
        dTransverse: dx * (slope - d / 3),
        mean,
        derivative: dx * slope,
      };
    }
    const [a, b] = table.n2[curve === 'n2-lang' ? 'qz' : curve.slice(3)];
    let [parallel, da] = evaluate(a, x),
      [transverse, db] = evaluate(b, x);
    if (curve === 'n2-lang') {
      const shift = mean - (parallel + 2 * transverse) / 3;
      const ds = slope - (da + 2 * db) / 3;
      parallel += shift;
      transverse += shift;
      da += ds;
      db += ds;
    }
    return {
      parallel,
      transverse,
      dParallel: da * dx,
      dTransverse: db * dx,
      mean: (parallel + 2 * transverse) / 3,
      derivative: (dx * (da + 2 * db)) / 3,
    };
  }
  return { options, titles, key: Object.freeze(key), valid, chPair, nPair, spin, seedS2, mixed };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveReference;
