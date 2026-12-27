'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { verify } = require('../scripts/check-field.cjs');
const { compareTable } = require('../scripts/check-response.cjs');
const { call } = require('../design/interfaces.cjs');
const X = require('../src/live-electric');
const A = require('../src/live-electronic-audit');
const Q = require('../src/live-quantum');
const S = require('../src/live-scf');
const C = require('../src/live-cluster');
const G = require('../src/live-gaussian');
const load = (name) =>
  fs
    .readFileSync(path.join(__dirname, '../examples/World-Lab-v0.29-' + name + '.csv'), 'utf8')
    .replace(/\r\n/g, '\n');
const edit = (text, key, value, column = 4) =>
  text
    .split('\n')
    .map((line) => {
      const cols = line.split(',');
      if (cols[0] === key) cols[column] = value;
      return cols.join(',');
    })
    .join('\n');

test('双步长、单重态有效分支和张量分量导出可独立复核，不能漏列或伪造主值', () => {
  const ch = load('methylene-electronic'),
    co = load('carbon-electronic'),
    n = load('nitrogen-electronic');
  for (const data of [ch, co, n]) assert.equal(verify(data).count, 1);
  assert.throws(() => verify(edit(ch, 'cluster_half', '1.72')), /双步长/);
  assert.throws(() => verify(edit(ch, 'active_moment_S2', '0.71')), /自旋/);
  assert.throws(() => verify(edit(ch, 'cluster_reference_S2', '0.71')), /自旋/);
  assert.throws(() => verify(ch.replace(/^cluster_half,.+\n/m, '')), /缺失/);
  assert.throws(() => verify(ch.replace(/^cluster_.+\n/gm, '')), /双步长/);
  assert.throws(() => verify(co.replace(/^dual_transverse,.+\n/m, '')), /方向分量/);
  assert.throws(() => verify(co.replace(/^dual_parallel,.+\n/m, '$&$&')), /重复/);
  assert.throws(() => verify(edit(co, 'dual_tensor', '-0.2', 6)));
  assert.throws(() => verify(edit(co, 'dual_transverse', '1.7')), /横向/);
  assert.throws(() =>
    verify(edit(n, 'dual_curvature', '1.1').replace(/,0,interval_weight/, ',1,interval_weight')),
  );
});
test('脚本允许跨引擎末位差，但拒绝更换样本、场值、分支或列名', () => {
  const src = load('methylene-electronic');
  assert.ok(compareTable(src, '\uFEFF' + src.replace(/\n/g, '\r\n'), '导出').rows > 100);
  assert.throws(() => compareTable(src, src.replace('CH2', 'NH2'), '导出'));
  assert.throws(() => compareTable(src, edit(src, 'field_x', 0.0150001), '导出'));
  assert.throws(() => compareTable(src, edit(src, 'active_moment', 'pair', 7), '导出'));
  assert.throws(() => compareTable(src, src.replace('property', 'field'), '导出'));
});
test('N₂ 留出分数只有在揭示后才可做标签敏感性分析，替换参照不改动预测', () => {
  const a = {
    property: 'alpha',
    unit: 'Å³',
    formula: 'N2',
    referenceType: 'NIST',
    reference: null,
    estimate: 1.70991,
    v028: 1.70986,
  };
  assert.deepEqual(A.resolution([a]), []);
  const shown = { ...a, reference: 1.71 };
  const before = structuredClone(shown);
  const r = A.resolution([shown, { ...shown, formula: 'CO2', estimate: 2.5 }]);
  assert.equal(r.length, 5);
  assert.equal(r[0].worse, 1);
  assert.equal(r[1].better, 1);
  assert.equal(r[1].count, 1);
  assert.ok(Math.abs(r[4].target - 11.735962 * G.bohr ** 3) < 1e-13);
  assert.deepEqual(before, shown);
});
test('收缩只出现在有训练范围支撑的删样组合，旧上限和保留强度可查', () => {
  const [top, ...lines] = load('stability')
    .trim()
    .split('\n')
    .map((s) => s.split(','));
  const rows = lines.map((r) => Object.fromEntries(r.map((v, i) => [top[i], v])));
  const n = rows.filter((r) => r.formula === 'N2');
  assert.equal(n.length, 64);
  assert.equal(new Set(n.map((r) => (+r.estimate).toFixed(8))).size, 64);
  assert.ok(n.some((r) => r.capped === 'true' && r.estimate === r.v028));
  for (const r of rows) {
    assert.ok(!r.donors.split(' ').includes(r.formula));
    if (r.guardMode === 'soft') {
      assert.ok(+r.estimate > +r.v028 && +r.logSlope > 0);
      assert.equal(r.capped, 'false');
    } else assert.ok(Math.abs(+r.estimate - +r.v028) < 1e-12);
  }
});
test('新字段限有效电子态请求，旧请求不会被自动升级', () => {
  const yes = { singlet: 'cluster', refine: true };
  assert.equal(X.controls(yes, [], true).singlet, 'cluster');
  assert.equal(Object.hasOwn(X.controls({}, [], true), 'refine'), false);
  for (const p of [
    { refine: 1 },
    { refine: 'true' },
    { ...yes, refine: false },
    { singlet: 'arbitrary' },
  ])
    assert.throws(() => X.controls(p, [], true));
  assert.throws(() => X.controls(yes, [], false));
  const req = require('../examples/World-Lab-v0.29-request.json');
  const { driveStart, ...noStart } = req;
  assert.throws(() => call('world_isotope', noStart), /driveStart/);
  assert.throws(() => call('world_isotope', { ...req, driveTarget: 'third' }));
  assert.throws(() => call('world_isotope', { ...req, driveStart: req.stop }), /driveStart/);
});
test('同核轴向相关能增量与 H₂ 独立正负场求解一致，旋转和平移不改变结果', () => {
  const points = [0, 0, -0.37, 0, 0, 0.37],
    kinds = ['h', 'h'];
  const q = { job: 'postMP2', kinds, points, multiplicity: 1 };
  const r = Q.execute(q);
  assert.throws(() => Q.execute({ ...q, kinds: ['n', 'c'] }));
  assert.throws(() => Q.execute({ ...q, multiplicity: 3 }));
  assert.throws(() => Q.execute({ ...q, points: points.map(() => 0) }));
  const g = S.setup(kinds, [1, 2, 2.63, 1, 2, 3.37], 'plus');
  const z = S.solveState(g, 1);
  assert.throws(() => S.correlation(g, z, 1));
  assert.throws(() => S.correlation(g, z, -1));
  assert.deepEqual(S.correlation(g, z), S.correlation(g, z, 0));
  function shift(m) {
    const out = C.solve(g, m);
    return out.correction + out.triples - S.correlation(g, m).correction;
  }
  const base = shift(z);
  for (const [j, axis] of [2, 0].entries()) {
    const curv = (h) =>
      (-[1, -1].reduce(
        (s, sign) =>
          s +
          shift(
            S.solveState(g, 1, {
              start: z.C,
              field: [0, 1, 2].map((k) => (k === axis ? sign * h : 0)),
              tolerance: 1e-10,
            }),
          ) -
          base,
        0,
      ) *
        G.bohr ** 3) /
      (h * h);
    const response = (4 * curv(r.step / 2) - curv(r.step)) / 3;
    assert.ok(Math.abs(r.delta[j] - response) < 1e-6);
  }
});
test('固定核间距复验计划仅含输入，不夹带参考标签', () => {
  const jobs = A.plan('distance', { refine: true });
  assert.deepEqual(
    jobs.map((j) => j.bohr),
    [1.75, 2.07, 2.6],
  );
  for (const j of jobs) assert.deepEqual(Object.keys(j).sort(), ['bohr', 'caseId', 'formula']);
});
