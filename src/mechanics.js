'use strict';
// Units in the interactive solver: angstrom, fs, eV, +e. Reference SI values
// are read from the particle catalog and never silently mixed into the sandbox.
const LabMechanics = (() => {
  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./physics.js') : WorldPhysics;
  const PP = node ? require('./particles.js') : ParticlePhysics;
  const { V, inner, unit, norm, cross, offset, times } = P;
  const constants = Object.freeze({
    mass: Object.freeze({ p: 100, e: 4.4 }),
    coupling: 2.8,
    softening: 0.38,
    frame: 0.1,
    substeps: 5,
  });
  const { mass, coupling, softening } = constants;
  const inv = 1 / mass.p + 1 / mass.e,
    mu = 1 / inv;
  const si = Object.freeze({
    p: PP.value('p', 'massKg'),
    e: PP.value('e', 'massKg'),
    charge: PP.value('p', 'chargeC'),
    epsilon: PP.epsilon0,
  });
  const reference = Object.freeze({
    ...si,
    ratio: si.p / si.e,
    deuteronRatio: PP.deuteron.massKg / si.e,
    coupling: (si.charge * 1e10) / (4 * Math.PI * si.epsilon),
  });
  const degrees = 180 / Math.PI;
  const denominator = (r2) => (r2 + softening ** 2) ** 1.5;
  const chargeFactor = (scale, r2) => (coupling * scale) / denominator(r2);
  const potential = (radius, scale) => (-coupling * scale) / Math.hypot(radius, softening);
  const speed = (radius, scale = 1, inverseMass = inv) =>
    Math.sqrt((inverseMass * coupling * scale * radius ** 2) / denominator(radius ** 2));
  // Rodrigues rotation. Angles in the UI use degrees, the integrator uses radians.
  function rotate(vector, axis, radians) {
    if (norm(axis) < 1e-14) {
      if (!radians) return P.xyz(vector);
      throw Error('转轴长度为零');
    }
    const n = unit(axis),
      c = Math.cos(radians);
    const transverse = offset(times(vector, c), cross(n, vector), Math.sin(radians));
    return offset(transverse, n, inner(n, vector) * (1 - c));
  }
  function orientation(inclination, node, phase) {
    const z = V(0, 0, 1),
      u = rotate(V(1, 0, 0), z, node / degrees);
    const normal = rotate(z, u, inclination / degrees),
      axis = rotate(u, normal, phase / degrees);
    return { normal, axis, tangent: cross(normal, axis) };
  }
  function rotation(r, v, reduced = mu) {
    const r2 = inner(r, r),
      h = cross(r, v),
      mag = norm(h),
      axis = mag > 1e-12 ? unit(h) : null;
    return {
      radius: Math.sqrt(r2),
      h,
      axis,
      angularMomentum: times(h, reduced),
      omega: r2 > 1e-24 ? mag / r2 : null,
      inclination: axis ? Math.acos(Math.max(-1, Math.min(1, axis.z))) * degrees : null,
      radial: r2 > 1e-24 ? inner(r, v) / Math.sqrt(r2) : null,
      tangential: r2 > 1e-24 ? mag / Math.sqrt(r2) : null,
    };
  }
  // Fixed nuclei, one electron. Energies are relative to the H(1s) + p asymptote.
  // J includes only electron attraction. Add +1/x ONCE, then simplify before
  // evaluating to avoid cancellation near dissociation. Never used by kick().
  const atom = PP.hydrogen(),
    a0 = (atom.bohrAngstrom * atom.reducedKg) / si.e,
    hartree = reference.coupling / a0;
  function twoCentre(r) {
    if (!Number.isFinite(r) || r < 0.05)
      throw new RangeError('核间距过小，两个 1s 基函数接近线性相关');
    const x = r / a0,
      u = Math.exp(-x),
      S = (1 + x + (x * x) / 3) * u,
      dS = (-x * (1 + x) * u) / 3;
    const direct = (1 + 1 / x) * u * u,
      exchange = -(1 + x) * u + S / x;
    const dDirect = -(2 + 2 / x + 1 / (x * x)) * u * u,
      dExchange = x * u + dS / x - S / (x * x);
    function state(sign) {
      const weight = 1 + sign * S,
        energy = (direct + sign * exchange) / weight;
      const slope = (dDirect + sign * dExchange - energy * sign * dS) / weight;
      return { energy: energy * hartree, force: (-slope * hartree) / a0 };
    }
    return { r, a0, hartree, overlap: S, plus: state(1), minus: state(-1) };
  }
  function density(s, at) {
    const a = Math.exp(-Math.abs(at + s.r / 2) / s.a0),
      b = Math.exp(-Math.abs(at - s.r / 2) / s.a0);
    return {
      at,
      plus: (a + b) ** 2 / (2 * Math.PI * (1 + s.overlap)),
      minus: (a - b) ** 2 / (2 * Math.PI * (1 - s.overlap)),
    };
  }
  return {
    constants,
    reference,
    inv,
    mu,
    twoCentre,
    density,
    rotate,
    orientation,
    rotation,
    denominator,
    chargeFactor,
    potential,
    speed,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LabMechanics;
