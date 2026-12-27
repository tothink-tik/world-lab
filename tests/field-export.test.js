'use strict';
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { verify } = require('../scripts/check-field.cjs');
const rows = fs
  .readFileSync(path.resolve(__dirname, '../examples/World-Lab-v0.27-field.csv'), 'utf8')
  .trim()
  .split(/\r?\n/);
const keys = rows[0].split(',');
const at = (predicate) =>
  rows.findIndex(
    (v, i) => i > 0 && predicate(Object.fromEntries(v.split(',').map((x, j) => [keys[j], x]))),
  );
function alter(i, key, value) {
  const changed = rows.slice();
  const row = changed[i].split(',');
  const j = keys.indexOf(key);
  assert.ok(i > 0 && j >= 0);
  row[j] = String(value);
  changed[i] = row.join(',');
  return changed.join('\r\n');
}
test('调场 CSV · 读取带 BOM 的实际 44 次记录并区分初态和张量取样时刻', () => {
  const result = verify('\uFEFF' + rows.join('\r\n'));
  assert.equal(result.count, 44);
  assert.ok(rows.slice(1).every((x) => x.split(',')[keys.indexOf('specimen_frame')] === '150'));
  assert.ok(at((r) => r.tensor_source === 'equilibrium') > 0);
  assert.ok(at((r) => r.tensor_source === '506' && r.axis_type === 'atom_pair') > 0);
  assert.ok(at((r) => r.tensor_source === '2100' && r.axis_type === 'linear') > 0);
});
test('调场 CSV · 逐行检出篡改的投影、角度、来源、向量、张量与空值', () => {
  const i = at((r) => r.axis_type === 'atom_pair' && r.angle_deg === '34.5');
  for (const [key, value] of [
    ['angle_deg', 12],
    ['deflection_deg', 20],
    ['projection_D', 0],
    ['axis_sign', 0],
    ['alpha_along_field_A3', 1],
    ['axis_x', 1.2],
    ['permanent_y_D', 1],
    ['total_x_D', 0.412],
    ['alpha_xy_A3', 0.2],
    ['alpha_xx_A3', -3],
    ['field_x_V_A', '.025'],
    ['azimuth_deg', 15],
    ['tensor_source', 9999],
    ['alpha_parallel_A3', 2],
    ['atom_to', ''],
    ['induced_D', 'NaN'],
    ['induced_x_D', ''],
  ]) {
    assert.throws(() => verify(alter(i, key, value)), new RegExp('第 ' + (i + 1) + ' 行'), key);
  }
  const zero = at((r) => r.field_V_A === '0');
  assert.throws(() => verify(alter(zero, 'angle_deg', 0)), /零场/);
  const straight = at((r) => r.axis_type === 'linear');
  assert.throws(() => verify(alter(straight, 'alpha_parallel_A3', 3)), /轴对称/);
  assert.throws(() => verify(rows[0] + '\n' + rows[1] + ',0'), /列数/);
  assert.throws(() => verify(rows[0] + ',frame\n' + rows[1] + ',0'), /表头/);
});
