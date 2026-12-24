'use strict';
// Recompute numerical records in a local research export. No remote services or code loading.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { call } = require('../design/interfaces.cjs');
const P = require('../src/particles.js');
const M = require('../src/materials.js');
const L = require('../src/study.js');
const E = require('../design/engine.js');
const I = require('../src/inquiry.js');

// Differences of nearly equal predictions lose digits. Their rounding allowance uses
// the operands in the same unit, without imposing an absolute floor on SI values.
function equivalent(actual, expected, path, trajectory = false, scale = 0) {
  if (actual === expected) return;
  if (typeof expected === 'number') {
    const tolerance = trajectory ? 1e-10 : 1e-12 * Math.abs(expected) + 64 * Number.EPSILON * scale;
    assert.ok(
      Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
      path + ' 数值不一致',
    );
  } else if (expected && typeof expected === 'object') {
    assert.ok(
      actual && typeof actual === 'object' && Array.isArray(actual) === Array.isArray(expected),
      path,
    );
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort(), path);
    for (const k of Object.keys(expected)) {
      let magnitude = 0;
      if (
        Number.isFinite(expected.predicted) &&
        ['disagreement', 'delta', 'modelDelta'].includes(k)
      )
        magnitude = Math.abs(expected.predicted);
      if (
        k === 'percent' &&
        Number.isFinite(expected.predicted) &&
        expected.reference?.value &&
        Number.isFinite(expected[k])
      )
        magnitude = Math.abs(expected.predicted / expected.reference.value) * 100;
      equivalent(actual[k], expected[k], path + '.' + k, trajectory, magnitude);
    }
  } else assert.equal(actual, expected, path);
}
function verify(packet) {
  assert.equal(packet.format, 'world-lab/research-1');
  assert.equal(packet.engine, E.engine);
  assert.deepEqual(packet.catalogs, ['p', 'e'].map(P.catalog));
  assert.deepEqual(packet.trajectoryModel, require('../src/weights.js'));
  const byId = new Map(packet.records.map((r) => [r.id, r]));
  assert.equal(byId.size, packet.records.length, '记录 ID 重复');
  const get = (id) => {
    assert.ok(byId.has(id), '缺失来源 ' + id);
    return byId.get(id);
  };
  if (packet.selection) get(packet.selection);
  const totals = {};
  for (const row of packet.records) {
    const { kind } = row;
    const parents = row.parents.map(get),
      links = row.links.map(get);
    function matches(value) {
      for (const [key, x] of Object.entries(value))
        equivalent(row[key], JSON.parse(JSON.stringify(x)), row.id + '.' + key, kind === 'run');
    }
    if ((kind === 'molecule' || kind === 'atom') && row.live) {
      matches(require('../src/live-notebook.js').product(row.live.before, row.live.id));
    } else if (kind === 'counterpart') {
      assert.equal(parents.length, 1);
      matches(require('../src/reality.js').annotate(parents[0], row.claim));
    } else if (kind === 'inquiry') {
      const result = I.run(row.result.spec, {
        legacyOrder: row.result.method === 'RBF-kernel-ridge/1',
      });
      const followup = row.followup ? I.review(result, row.followup.proposal) : null;
      matches({ result, followup });
    } else if (kind === 'specimen') {
      assert.equal(parents[0].kind, 'inquiry');
      matches(I.specimen(parents[0].result));
    } else if (kind === 'p' || kind === 'e') {
      matches(M.free(row.initial));
      matches({ observation: call('world_observe', row.initial) });
    } else if (kind === 'atom') matches(M.atom(row.state.parts, parents));
    else if (kind === 'run') {
      const report = call('world_run', { workflow: row.report.workflow });
      matches({ report, episode: report.simulate ? L.episode(report) : null });
      if (row.extra) {
        const q = row.extra.query;
        assert.deepEqual(q, L.query(get(row.extra.modelId).model, q.speed));
        assert.deepEqual(report.workflow.scene, q.scene);
      }
    } else if (kind === 'molecule') {
      const report = links.find((x) => x.report?.reality)?.report;
      assert.ok(report);
      const atoms = report.workflow.scene.atoms.map(
        (a) => parents.find((p) => p.id === a.originId) || null,
      );
      matches(M.molecule(report, atoms, row.state.prototype));
    } else if (Object.hasOwn(M.stages, kind)) {
      if(row.declared) {
        assert.equal(kind,'gas');assert.equal(row.declared,'H2');assert.equal(parents.length,0);
      }
      const t = row.declared ? M.declaredGas(row.parameter.value,row.state.custom) :
        M.transform(parents[0],kind,row.parameter.value,kind==='cell'?row.state.temperature:undefined);
      matches(t);
      if (row.prediction) {
        const model = get(row.prediction.modelId);
        assert.equal(model.operation, kind);
        assert.equal(model.parents[0], parents[0].id);
        const value = M.infer(model.train, row.parameter.value);
        const actual = t.metrics[0].value;
        equivalent(row.prediction.predicted, value, '模型预测');
        equivalent(row.prediction.actual, actual, '复算值');
        equivalent(row.prediction.absoluteError, Math.abs(actual - value), '预测误差', true);
      }
    } else if (kind === 'regression') matches(M.train(parents[0], row.operation));
    else if (kind === 'study') {
      const { scene, lo, hi, includeHistory } = row.model;
      const history = links.filter((x) => x.kind === 'run').map((x) => x.report);
      const model = { ...L.fit(scene, lo, hi, includeHistory ? history : []), includeHistory };
      matches({ model, current: L.query(model, row.current.speed) });
    } else if (kind === 'forecast') {
      matches({ query: L.query(links[0].model, row.query.speed) });
    } else if (kind === 'measurement') matches(M.measure(parents[0], row.reference, row.source));
    else throw new RangeError('未知记录类型');
    totals[kind] = (totals[kind] || 0) + 1;
  }
  return totals;
}
if (require.main === module) {
  const path = process.argv[2];
  if (!path) throw new Error('node scripts/verify-research.cjs 研究记录.json');
  const packet = JSON.parse(fs.readFileSync(path, 'utf8'));
  const counts = verify(packet);
  console.log('已用对应模块复算 ' + packet.records.length + ' 条记录', counts);
}
module.exports = verify;
