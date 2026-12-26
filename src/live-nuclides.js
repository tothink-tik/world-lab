'use strict';
// Stable neutral isotopes from the NIST atomic weights tables. Unlabelled atoms
// retain the original mean masses, including in old JSON. A tagged p is the
// effective +1 nucleus of H, not a free neutron or a nuclear reaction model.
const LiveNuclides = (() => {
  const node = typeof module === 'object' && module.exports;
  const H = node ? require('./hydrogen.js') : Hydrogen;
  const K = node ? require('./mechanics.js') : LabMechanics;
  const mean = Object.freeze({ h: 1.008, c: 12.011, n: 14.007, o: 15.999 });
  const table = Object.freeze({
    h: Object.freeze({ 1: 1.00782503223, 2: 2.01410177812 }),
    c: Object.freeze({ 12: 12, 13: 13.00335483507 }),
    n: Object.freeze({ 14: 14.00307400443, 15: 15.00010889888 }),
    o: Object.freeze({ 16: 15.99491461957, 17: 16.9991317565, 18: 17.99915961286 }),
  });
  const element = (k) => (k === 'p' ? 'h' : k);
  const choices = (k) => Object.keys(table[element(k)]).map(Number);
  const light = (k) => choices(k)[0];
  const heavy = (k) => choices(k).at(-1);
  function valid(o) {
    if (o.nuclide === undefined) return true;
    const k = element(o.k);
    return (
      typeof k === 'string' &&
      Object.hasOwn(table, k) &&
      Number.isInteger(o.nuclide) &&
      Object.hasOwn(table[k], o.nuclide)
    );
  }
  function weight(o) {
    const k = element(o.k);
    if (!valid(o) || !Object.hasOwn(table, k)) throw Error('元素与同位素质量数不匹配');
    return o.nuclide === undefined ? mean[k] : table[k][o.nuclide];
  }
  const rotorWeight = (o) => (o.nuclide ? weight(o) : table[o.k][light(o.k)]);
  // Preserve the existing eV / Å / fs calibration across the whole force field.
  const inertia = (o) => H.MASS * (weight(o) / mean.h);
  function nucleus(o) {
    return o.nuclide ? inertia(o) - K.constants.mass.e : K.constants.mass.p;
  }
  const fields = (o) => (o.nuclide === undefined ? {} : { nuclide: o.nuclide });
  const signature = (atoms) => atoms.map((a) => a.nuclide ?? 0);
  const fromSignature = (k, n) => (n === 0 ? { k } : { k, nuclide: n });
  function validSignature(kinds, sig) {
    return (
      Array.isArray(sig) &&
      sig.length === kinds.length &&
      kinds.every((k, i) => Number.isInteger(sig[i]) && valid(fromSignature(k, sig[i])))
    );
  }
  const superscript = (n) => String(n).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);
  const subscript = (n) => String(n).replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[d]);
  function symbol(o, compact = false) {
    const k = element(o.k);
    if (k === 'h' && o.nuclide === 2) return 'D';
    const prefix = o.nuclide && (!compact || o.nuclide !== light(k)) ? superscript(o.nuclide) : '';
    return prefix + k.toUpperCase();
  }
  // Keep the elemental formula as the train/test split key. Only this display
  // string distinguishes the isotopologues. Mixed mean/light labels stay distinct.
  function label(atoms) {
    const compact = atoms.every((a) => !!a.nuclide);
    const kinds = new Set(atoms.map((a) => a.k));
    const order = kinds.has('c') ? 'chno' : kinds.has('n') ? 'nho' : 'ho';
    const parts = [];
    for (const k of order) {
      if (!kinds.has(k)) continue;
      for (const n of [0, ...choices(k)]) {
        const count = atoms.filter((a) => a.k === k && (a.nuclide ?? 0) === n).length;
        if (!count) continue;
        const name = symbol(fromSignature(k, n), compact);
        const tail = count === 1 ? '' : subscript(count);
        parts.push(name + tail);
      }
    }
    return parts.join('');
  }
  const sampleName = (g) =>
    g.nuclides ? label(g.kinds.map((k, i) => fromSignature(k, g.nuclides[i]))) : g.formula;
  return {
    sampleName,
    mean,
    table,
    choices,
    light,
    heavy,
    valid,
    weight,
    rotorWeight,
    inertia,
    nucleus,
    fields,
    signature,
    fromSignature,
    validSignature,
    symbol,
    label,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveNuclides;
