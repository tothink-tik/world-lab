'use strict';
const { object, list, pick } = require('./domain');
const { options } = require('../src/live-reference');
const study = require('../src/live-reference-study');
const bound = (minimum, maximum, type = 'number') => ({ type, minimum, maximum });
const number = { type: 'number' };
const choices = pick(...options.ch2, ...options.n2, 'legacy');
const input = object({ molecule: pick('ch2', 'n2') });
const field = list(bound(-0.02, 0.02), 3, 3);
Object.assign(input.properties, {
  a: choices,
  b: choices,
  geometry: {
    oneOf: [
      object({ r1: bound(1, 1.21), r2: bound(1, 1.21), angle: bound(90, 114) }),
      object({ bohr: bound(1.68, 2.67) }),
    ],
  },
  field,
  wave: object({ kind: pick('cosine', 'pulse'), durationFs: bound(2, 200) }),
  steps: bound(0, 600, 'integer'),
  every: bound(1, 600, 'integer'),
});
const vec = list(number, 3, 3),
  atoms = list(vec, 3, 2);
const state = object({
  within: { type: 'boolean' },
  position: atoms,
  velocity: atoms,
  forces: atoms,
  permanent: vec,
  induced: vec,
  tensor: list(vec, 3, 3),
  energy: number,
});
for (const k of ['bohr', 'parallel', 'transverse', 'angle', 'r1', 'r2', 'seedS2'])
  state.properties[k] = number;
const tick = bound(0, 600, 'integer');
const row = object({
  frame: tick,
  field,
  a: state,
  b: state,
  positionRms: number,
  forceRms: number,
  permanentGap: number,
  inducedGap: number,
  energyChange: number,
});
const output = object({
  format: pick('world-lab/reference-1'),
  molecule: input.properties.molecule,
  ids: list(bound(1, 3, 'integer'), 3, 2),
  elements: list(pick('c', 'n', 'h'), 3, 2),
  a: choices,
  b: choices,
  dtFs: number,
  every: bound(1, 600, 'integer'),
  peak: field,
  units: object({
    field: pick('V/angstrom'),
    position: pick('angstrom'),
    velocity: pick('angstrom/fs'),
    force: pick('eV/angstrom'),
    energy: pick('eV'),
    dipole: pick('D'),
    alpha: pick('angstrom^3'),
    angle: pick('deg'),
  }),
  start: tick,
  end: tick,
  rows: list(row, 601, 1),
});
output.properties.wave = object({
  kind: pick('cosine', 'pulse'),
  origin: tick,
  ticks: bound(20, 2000, 'integer'),
});
module.exports = { input, output, run: study.run };
