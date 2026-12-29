'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const N = require('../src/live-notebook');
const L = require('../src/live-response-lab');
const D = require('../src/live-dynamics');
const E = require('../src/live-electronic');
const S = require('../src/live-reference-study');
const law = require('../src/live-reference');
const { verify } = require('../scripts/check-field.cjs');
const { call } = require('../design/interfaces.cjs');
const M = D.chemistry.Motion;
const at = (kind, method) => L.page(kind === 'n2' ? 'nitrogen' : 'methylene', undefined, method);
const world = (...args) => at(...args).edits[0].state;
const norm = (v) => Math.hypot(...v);
function near(actual, expected, tol = 1e-9) {
  if (Array.isArray(actual)) {
    assert.equal(actual.length, expected.length);
    actual.forEach((v, i) => near(v, expected[i], tol));
  } else
    assert.ok(
      Number.isFinite(actual) && Math.abs(actual - expected) <= tol,
      actual + ' vs ' + expected,
    );
}
const xyz = ['x', 'y', 'z'];
function state(w) {
  return w.bodies.map((a) => [a.id, a.x, a.y, a.z, a.vx, a.vy, a.vz]);
}
const dy = [
  { r1: 1.122, r2: 1.074, angle: 100.14 },
  L.paper,
  { r1: 1.095, r2: 1.082, angle: 108.2 },
];

test('CH₂ · 起点独立，实际自旋与原始非受限参考的混合分开报告', () => {
  const m = L.comparison({ type: 'ch2', ...L.paper });
  assert.equal(m.reference.key, 'paper');
  assert.ok(m.s2 > 0.68 && m.s2 < 0.74);
  assert.ok(m.rawGap > 0.25 && m.rawGap < 0.28);
  assert.ok(m.pureGap > 0 && m.pureGap < 1e-7);
  near(m.calibratedGap, m.pureGap, 1e-14);
  near(m.mr[0], 1.69051558, 0.0017);
  near(m.mu[0], 1.69051558, 0.0017);
  near(m.cr[0], 1.69051558, 0.01);
  near(m.cu[0], 1.4942, 0.01);
  assert.ok(m.coreGap > 0.16 && m.coreGap < 0.22);
  near(m.cu[1], 0);
  const shifted = L.comparison({ type: 'ch2', ...dy[0] });
  assert.ok(Math.abs(shifted.cu[0] - shifted.u[0] - (m.cu[0] - m.u[0])) > 1e-4);
  const sameMean = L.comparison({ type: 'ch2', r1: 1.098, r2: 1.098, angle: 100.14 });
  near(shifted.cu[0] - shifted.u[0], sameMean.cu[0] - sameMean.u[0]);
  near(shifted.cr[0] - shifted.r[0], sameMean.cr[0] - sameMean.r[0]);
  near(shifted.cu[1], shifted.u[1]);
  near(shifted.cr[1], shifted.r[1]);
  near(m.sr[0], 1.63350761, 0.00001);
  assert.notEqual(m.r[0], m.sr[0]);
  assert.equal(L.comparison({ type: 'ch2', ...L.paper, angle: 94 }), null);
  assert.equal(
    L.comparison({ type: 'ch2', ...L.paper, angle: L.paper.angle + 0.00018 }).reference,
    null,
  );
});

test('复验构型只传核坐标，在相同几何上动态读取，不用留出观测值驱动分子', () => {
  for (const type of ['ch2', 'n2']) {
    const ch = type === 'ch2';
    const inputs = L.testInputs(type);
    assert.equal(inputs.length, ch ? 12 : 10);
    const w = world(type, ch ? 'ch2-core-u' : 'n2-qz');
    for (const { geometry, key } of inputs) {
      assert.deepEqual(Object.keys(geometry).sort(), ch ? ['angle', 'r1', 'r2'] : ['bohr']);
      L.setGeometry(w, geometry);
      const before = M.evaluate(w);
      const same = L.comparison(L.geometry(w));
      assert.equal(ch ? same.reference.key : same.reference.r.toFixed(3), key);
      if (ch) {
        assert.equal(!!same.reference.core, ['paper', 'g15', 'v03', 'v04'].includes(key));
        near(norm(before.permanent), norm(same.cu));
        same.reference.u[0] = 200;
        if (same.reference.core) same.reference.core[1] = 500;
      } else {
        near(before.electronic.surface.parallel, same.qz[0]);
        same.reference.qz[0] = -11;
      }
      assert.deepEqual(before.forces, M.evaluate(w).forces);
      assert.notDeepEqual(same.reference, L.comparison(L.geometry(w)).reference);
    }
    inputs[0].geometry[ch ? 'r1' : 'bohr'] = 200;
    assert.notDeepEqual(inputs, L.testInputs(type));
  }
});

test('复验链接只设置指定分子的核坐标，不向模型提供参考值或覆盖已有记录', () => {
  for (const [type, method, key] of [
    ['ch2', 'ch2-core-u', 'paper'],
    ['n2', 'n2-core', 'hh'],
    ['n2', 'n2-qz', 'hr46'],
    ['n2', 'n2-limit', '2.160'],
  ]) {
    const page = at(type, method);
    page.running = true;
    const initial = structuredClone(page);
    assert.equal(L.openPoint(page, '__proto__'), false);
    assert.equal(L.openPoint(page, type === 'n2' ? 'paper' : 'hh'), false);
    assert.deepEqual(page, initial);
    const p = L.point(type, key);
    assert.deepEqual(Object.keys(p), ['key', 'geometry']);
    assert.equal(L.openPoint(page, key), true);
    L.setGeometry(initial.edits[0].state, p.geometry);
    initial.running = false;
    assert.deepEqual(page, initial);
    assert.equal(L.takePoint(structuredClone(page)), undefined);
    assert.equal(L.takePoint(page), key);
    assert.equal(L.takePoint(page), undefined);
    const t = new N.Tape(page);
    const m = L.comparison(L.geometry(t.now));
    assert.equal(m.external?.id ?? m.reference?.key ?? m.reference.r.toFixed(3), key);
    t.advance();
    assert.equal(L.openPoint(page, key), false);
  }
});

test('CH₂ · 交换键长的奇偶对称、氢编号置换和场反向', () => {
  for (const choice of law.options.ch2) {
    const w = world('ch2', choice);
    L.setGeometry(w, dy[0]);
    const a = M.evaluate(w),
      [c, h1, h2] = w.bodies;
    const input = structuredClone(w.chem.drive);
    const snap = state(w);
    const exchange = {
      ...input,
      ids: [c.id, h2.id, h1.id],
      ref: [input.ref[0], input.ref[2], input.ref[1]],
      q: [input.q[0], input.q[2], input.q[1]],
    };
    const b = M.evaluate(w, exchange);
    near(a.permanent, b.permanent);
    near(a.electronic.surface.lateral, -b.electronic.surface.lateral);
    near(a.forces, [b.forces[0], b.forces[2], b.forces[1]]);
    M.retune(
      w,
      input.field.map((v) => -v),
    );
    const reversed = M.evaluate(w);
    near(a.permanent, reversed.permanent);
    near(
      a.induced,
      reversed.induced.map((x) => -x),
    );
    M.retune(w, [0, 0, 0]);
    const off = M.evaluate(w);
    near(off.permanent, a.permanent);
    near(off.energy, 0);
    off.forces.forEach((f) => near(norm(f), 0));
    assert.deepEqual(state(w), snap);
    L.setGeometry(w, { r2: dy[0].r1 });
    near(M.evaluate(w).electronic.surface.lateral, 0, 1e-10);
  }
});

test('CH₂ · 选择模型仅改变场力和响应，保留坐标、速度、原子连接、波形与相位', () => {
  const w = world('ch2', 'ch2-raw-u');
  M.program(w, 'cosine', 12);
  for (let i = 0; i < 23; i++) D.step(w);
  const a = M.evaluate(w),
    before = state(w),
    edges = structuredClone(w.chem.edges);
  L.curve(w, 'ch2-pure-u');
  assert.deepEqual(w.chem.edges, edges);
  assert.deepEqual(state(w), before);
  const b = M.evaluate(w);
  near(a.wave.field, b.wave.field, 0);
  assert.equal(w.chem.drive.start, w.frame);
  assert.ok(Math.abs(a.energy - b.energy) > 1e-6);
  assert.ok(Math.abs(a.peak - b.peak) > 1e-6);
  const old = structuredClone(w);
  L.curve(w, 'ch2-pure-r');
  near(M.evaluate(w).permanent, b.permanent, 1e-7);
  L.profile(w, false);
  assert.ok(!M.evaluate(w).electronic);
  L.profile(w, true);
  assert.equal(w.chem.drive.curve, 'ch2-pure-r');
  M.program(w, 'constant');
  assert.ok(M.valid(w, w.chem.drive));
  assert.ok(M.valid(old, old.chem.drive));
});

test('兼容性 · 原 v0.30 初态按旧参数恢复，不接受伪造或跨分子参考名', () => {
  for (const [kind, name] of [
    ['ch2', 'CH2'],
    ['n2', 'N2'],
  ]) {
    const old = JSON.parse(
      fs.readFileSync(
        path.join(__dirname, '../examples/World-Lab-v0.30-' + name + '.scene.json'),
        'utf8',
      ),
    );
    const t = new N.Tape(N.restore(old));
    const w = t.now;
    assert.equal(w.chem.drive.curve, undefined);
    assert.equal(M.evaluate(w).electronic.surface.curve, undefined);
    const other = kind === 'ch2' ? 'n2-tz' : 'ch2-raw-u';
    for (const s of [null, '', '__proto__', 'constructor', 'legacy-x', other, {}, false]) {
      const d = structuredClone(w.chem.drive);
      d.curve = s;
      assert.equal(M.valid(w, d), false);
      assert.throws(() => L.curve(w, s));
    }
    assert.throws(() =>
      N.restore({ ...old, page: { ...old.page, referenceCurve: 'constructor' } }),
    );
    const current = structuredClone(w);
    for (const k of law.options[kind]) {
      L.curve(current, k);
      assert.deepEqual(state(current), state(w));
    }
  }
});

test('同初态对照 · 无未来帧、换模型后重建、零差校验及导出重算', () => {
  const t = new N.Tape(at('ch2', 'ch2-pure-u'));
  for (let i = 0; i < 64; i++) t.advance();
  const stateBefore = structuredClone(t.now);
  const a = S.exportTrack(t, 'ch2-raw-u');
  assert.equal(verify(JSON.stringify(a)).count, 65);
  assert.equal(a.rows.length, 65);
  assert.equal(a.start, 0);
  assert.equal(a.end, 64);
  near(a.rows[0].positionRms, 0, 0);
  assert.ok(a.rows.at(-1).positionRms > 1e-7);
  assert.deepEqual(t.now, stateBefore);
  const nullReport = S.exportTrack(t, 'ch2-pure-u');
  nullReport.rows.forEach((r) => {
    near(r.positionRms, 0, 1e-12);
    near(r.energyChange, 0, 1e-13);
  });
  const malicious = structuredClone(a);
  malicious.rows.at(-1).a.permanent[0] = 5000;
  malicious.rows[0].b.position[1] = [9, 9, 9];
  assert.throws(() => verify(JSON.stringify(malicious)));
  const restored = new N.Tape(N.restore(malicious));
  assert.equal(restored.page.referenceCurve, 'ch2-raw-u');
  const replay = S.exportTrack(restored, restored.page.referenceCurve);
  assert.deepEqual(replay.rows, a.rows);
  t.seek(18);
  const back = S.track(t, 'ch2-raw-u');
  assert.equal(back.last.frame, 18);
  assert.equal(back.rows.length, 19);
  near(back.last.positionRms, a.rows[18].positionRms);
  t.seek(64);
  near(S.track(t, 'ch2-raw-u').last.positionRms, a.rows[64].positionRms);
});

test('导出不会跟随缓存增长，干预只使当步及以后的轨迹失效', () => {
  const t = new N.Tape(at('n2', 'n2-limit'));
  const other = 'n2-qz';
  const id = t.now.bodies[0].id;
  const initial = t.beginDrag(id);
  t.advance();
  const copy = S.exportTrack(t, other);
  const first = structuredClone(copy);
  t.advance();
  assert.equal(S.track(t, other).last.frame, 2);
  assert.deepEqual(copy, first);
  copy.rows[1].a.position[0][0] = 1e4;
  assert.notEqual(S.track(t, other).last.a.position[0][0], 1e4);
  const { x, y, z } = t.now.bodies[0];
  t.drag(id, { x: x + 0.001, y, z });
  assert.equal(S.track(t, other), null);
  t.advance();
  assert.equal(S.track(t, other), null);
  t.seek(1);
  assert.deepEqual(S.track(t, other).rows, first.rows);
  t.seek(3);
  assert.equal(S.track(t, other), null);
  t.seek(1);
  assert.equal(S.track(t, other).last.frame, 1);
  t.seek(3);
  t.endDrag(initial);
  assert.equal(S.track(t, other).first, 3);
});

test('施加干预后跨越 600 步的同相对照可回到上一段复算', () => {
  const t = new N.Tape(at('n2', 'n2-limit'));
  for (let i = 0; i < 7; i++) t.advance();
  t.change('余弦场', (w) => M.program(w, 'cosine', 13));
  const other = 'n2-tz';
  for (let i = 0; i < 600; i++) t.advance();
  const first = S.exportTrack(t, other);
  assert.equal(first.start, 7);
  assert.equal(first.end, 607);
  assert.equal(first.rows.length, 601);
  t.advance();
  const next = S.exportTrack(t, other);
  assert.equal(next.start, 607);
  assert.equal(next.end, 608);
  assert.equal(next.rows[0].positionRms, 0);
  assert.deepEqual(next.rows[0].field, first.rows.at(-1).field);
  assert.deepEqual(next.rows[0].a, first.rows.at(-1).a);
  const replay = new N.Tape(N.restore(next));
  assert.deepEqual(S.exportTrack(replay, other).rows, next.rows);
  t.seek(606);
  const back = S.track(t, other);
  assert.equal(back.first, 7);
  assert.deepEqual(back.last, first.rows[599]);
});

test('HTTP / MCP · 电子响应工具用同一积分器，全采样和稀疏采样初末帧一致', () => {
  const req = {
    molecule: 'ch2',
    field: [0.01, -0.008, 0.004],
    steps: 27,
    wave: { kind: 'pulse', durationFs: 4 },
  };
  const a = call('world_reference', req);
  const b = call('world_reference', { ...req, every: 10 });
  assert.equal(verify(JSON.stringify(b)).count, 4);
  assert.deepEqual(
    b.rows,
    [0, 10, 20, 27].map((i) => a.rows[i]),
  );
  assert.deepEqual(b.rows[0].a.velocity, b.rows[0].b.velocity);
  assert.deepEqual(b.rows[0].a.position, b.rows[0].b.position);
  assert.ok(b.rows.at(-1).positionRms > 0);
  assert.deepEqual(call('world_reference', { ...req, every: 10 }), b);
  for (const invalid of [
    { field: [0.4, 0, 0] },
    { a: 'n2-tz' },
    { geometry: { bohr: 2 } },
    { geometry: { r1: 1.1 } },
    { wave: { kind: 'pulse', durationFs: 2.25 } },
    { steps: 601 },
    { every: 0 },
    { b: 'constructor' },
    { rows: [] },
  ]) {
    assert.throws(() => call('world_reference', { ...req, ...invalid }));
  }
});

test('从面板经公共下载函数导出，JSON 一次解析后可复算，匹配每一帧的每个读数', async () => {
  const vm = require('node:vm');
  const { verifyReplay } = require('../scripts/check-reference.cjs');
  const createDownload = require('../design/exports');
  const source = fs.readFileSync(path.join(__dirname, '../src/live-reference-view.js'), 'utf8');
  const panel = vm.runInNewContext(source + '\ncreateReferencePanel', {
    LiveReference: law,
    LiveResponseLab: L,
    LiveReferenceStudy: S,
  });
  for (const [kind, a, b] of [
    ['ch2', 'ch2-core-u', 'ch2-pure-r'],
    ['n2', 'n2-limit', 'n2-qz'],
  ]) {
    const t = new N.Tape(at(kind, a));
    for (let i = 0; i < 23; i++) t.advance();
    let file;
    const fake = () => ({ setAttribute() {}, appendChild() {}, click() {}, remove() {} });
    const download = createDownload(
      { body: fake(), createElement: fake },
      {
        createObjectURL(blob) {
          file = blob;
          return 'blob:pair';
        },
        revokeObjectURL(url){assert.equal(url,'blob:pair')},
      },
      undefined,
      (callback)=>callback(),
    );
    const handle = panel({ el: () => ({ value: b }) }, kind === 'n2', () => t.now.chem.drive, {
      tape: () => t,
      download,
    });
    handle.download();
    const text = await file.text(),
      payload = JSON.parse(text);
    assert.equal(payload.format, 'world-lab/reference-1');
    assert.equal(payload.page.referenceCurve, b);
    assert.equal(verifyReplay(text).frames, 24);
    handle.savePoint();
    const snapshot = await file.text();
    assert.equal(JSON.parse(snapshot).format, 'world-lab/reference-point-1');
    assert.equal(verifyReplay(snapshot).frame, 23);
    payload.rows[8].a.velocity[1][2] += 0.001;
    const changed = JSON.stringify(payload);
    assert.equal(verify(changed).count, 24);
    assert.throws(() => verifyReplay(changed), /velocity/);
  }
});

test('本帧对照 · 保留精确核坐标与参考差，对照结果不参与存档重算', () => {
  const { verifyReplay } = require('../scripts/check-reference.cjs');
  for (const [kind, key, curve] of [
    ['n2', 'hh', 'n2-core'],
    ['n2', 'hr46', 'n2-qz'],
    ['n2', '2.160', 'n2-core'],
    ['ch2', 'paper', 'ch2-core-u'],
    ['ch2', 'v01', 'ch2-cas-r'],
  ]) {
    const page = at(kind, curve);
    assert.ok(L.openPoint(page, key));
    const tape = new N.Tape(page);
    const exported = S.exportPoint(tape);
    const m = exported.comparison;
    assert.equal(Object.keys(m.methods).length, law.options[kind].length + 1);
    const actual = m.methods[curve];
    if (kind === 'n2') {
      near([exported.state.parallel, exported.state.transverse], actual.values);
      if (m.literature) {
        assert.equal(m.literature.id, key);
        assert.equal(m.grid, null);
        near(
          actual.minusLiterature,
          actual.minusDirect.map((v, i) => v + actual.directMinusLiterature[i]),
        );
      } else {
        assert.equal(actual.minusLiterature, null);
        assert.equal(m.grid.r, 2.16);
        assert.equal(m.coreMinusLangCheck_A3, null);
      }
    } else {
      near(norm(exported.state.permanent), actual.norm_D);
      assert.ok(Number.isFinite(actual.vectorError_D));
      if (key === 'paper') {
        near(actual.minusUnrestricted_D, actual.norm_D - 1.4942);
        near(
          actual.minusUnrestricted_D,
          actual.normMinusDirect_D + actual.directMinusMatchedLiterature_D,
        );
      } else assert.equal(actual.minusUnrestricted_D, null);
    }
    const saved = JSON.stringify(exported);
    assert.equal(verifyReplay(saved).maxGap, 0);
    actual.values[0] += 0.005;
    assert.throws(() => verifyReplay(JSON.stringify(exported)), /复算不符/);
    const restored = new N.Tape(N.restore(exported));
    assert.deepEqual(S.exportPoint(restored).comparison, JSON.parse(saved).comparison);
    tape.advance();
    assert.equal(exported.frame, 0);
  }
});

test('N₂ · 轴向与横向均以同基组验收，10 个 TZ 和 10 个 QZ 留出点', () => {
  const checks = require('../src/live-reference-checks.js');
  assert.deepEqual(
    checks.n2.map((s) => s.r),
    [1.75, 1.81, 1.92, 2.04, 2.07, 2.16, 2.29, 2.41, 2.55, 2.6],
  );
  assert.equal(checks.n2.filter((s) => s.qz).length, 10);
  assert.equal(at('n2', 'current').edits[0].state.chem.drive.curve, 'n2-core');
  assert.equal(S.run({ molecule: 'n2' }).b, 'n2-core');
  for (const item of checks.n2) {
    const p = L.comparison({ type: 'n2', bohr: item.r });
    assert.ok(Math.abs(p.limit[0] - p.limit[1] - item.split) < 0.002);
    assert.equal(!!p.reference.limit, [1.75, 2.07, 2.6].includes(item.r));
    if (p.reference.limit)
      near((p.reference.limit[0] + 2 * p.reference.limit[1]) / 3, p.mean.mean, 1e-10);
    near(p.lang[0] + 2 * p.lang[1], p.legacy[0] + 2 * p.legacy[1], 1e-11);
    near(p.lang[0] - p.lang[1], p.qz[0] - p.qz[1], 1e-11);
    near(p.limit[0] + 2 * p.limit[1], p.legacy[0] + 2 * p.legacy[1], 1e-11);
    assert.equal(item.core.length, 2);
    for (const i of [0, 1]) {
      near(p.core[i], item.core[i], 0.002);
      assert.ok(Math.abs(item.increment[i]) < 0.1);
    }
    for (const k of ['tz', 'qz']) {
      if (!item[k]) continue;
      for (let i = 0; i < 2; i++) {
        const e = Math.abs(p[k][i] - item[k][i]),
          before = Math.abs(p.legacy[i] - item[k][i]);
        assert.ok(e < before, k + ' direction must improve over mixed reference');
        assert.ok(e < (k === 'tz' ? 0.0003 : 0.0015), k + ' component accuracy ' + e);
      }
    }
  }
  assert.equal(L.comparison({ type: 'n2', bohr: 2.123 }).reference, null);
  assert.equal(L.comparison({ type: 'n2', bohr: 2.16 }).reference.qz.length, 2);
  assert.equal(L.comparison({ type: 'n2', bohr: 1.7 }), null);
});

test('N₂ · 直接双向模型的数值和导数不读取旧均值或方向差', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/live-response.js'), 'utf8');
  const engine = require('node:vm').runInNewContext(source + '\nLiveResponse;', {
    LiveReference: law,
    LiveValence: {},
    LiveResponseData: {
      get n2() {
        throw Error('读取了旧版均值');
      },
    },
  });
  for (const curve of ['n2-core', 'n2-tz', 'n2-qz']) {
    for (const r of [1.75, 2.075, 2.16, 2.29, 2.6]) {
      const u = engine.nitrogen(r * L.bohr, curve);
      const v = M.Response.nitrogen(r * L.bohr, curve);
      for (const k of ['parallel', 'transverse', 'mean', 'dParallel', 'dTransverse', 'derivative'])
        near(u[k], v[k], 1e-12);
    }
  }
  assert.throws(() => engine.nitrogen(1.1, 'n2-limit'), /旧版均值/);
});

test('N₂ · 两个独立文献构型只在正确间距显示，对照表不改变外场力', () => {
  const w = world('n2', 'n2-limit');
  for (const [k, tag] of ['hh', 'hr46'].entries()) {
    const r = [1.0976, 2.23661922 - 1.12684078][k],
      bohr = r / 0.529177210544;
    L.setGeometry(w, { bohr });
    const before = M.evaluate(w);
    const result = L.comparison(L.geometry(w));
    assert.equal(result.external.id, tag);
    assert.equal(result.reference, null);
    assert.equal(result.mean, null);
    assert.ok(Object.isFrozen(result.external));
    assert.ok(result.direct);
    near(result.direct.bohr, bohr, 1e-10);
    assert.equal(L.comparison({ type: 'n2', bohr: bohr + 0.0001 }).direct, undefined);
    const original = structuredClone(result.direct);
    result.direct.core[0] = 999;
    assert.deepEqual(L.comparison(L.geometry(w)).direct, original);
    assert.ok(!L.comparison({ type: 'n2', bohr: bohr + 1e-5 }).external);
    assert.ok(!L.comparison({ type: 'n2', bohr: Math.round(bohr * 1000) / 1000 }).external);
    const { parallel: a, transverse: b } = result.external;
    near((a + 2 * b) / 3, k ? 1.7513 : 1.732, 1e-10);
    near(a - b, k ? 0.7012 : 0.678, 1e-10);
    near(before.electronic.surface.parallel, result.limit[0], 1e-11);
    near(before.electronic.surface.transverse, result.limit[1], 1e-11);
    assert.ok(Math.abs(result.limit[0] - result.lang[0]) > 1e-7);
    result.limit[0] = 0;
    result.lang[1] = 0;
    assert.deepEqual(M.evaluate(w).forces, before.forces);
  }
});

test('N₂ · 拉伸后仅比较当前 R 的值，张量和场力在零场与逆场中满足对称性', () => {
  for (const k of law.options.n2) {
    const w = world('n2', k);
    for (const bohr of [1.82, 2.04, 2.173, 2.455, 2.57]) {
      L.setGeometry(w, { bohr });
      M.retune(w, [0.011, 0.012, -0.007]);
      const plus = M.evaluate(w);
      M.retune(w, [-0.011, -0.012, 0.007]);
      const minus = M.evaluate(w);
      M.retune(w, [0, 0, 0]);
      const zero = M.evaluate(w);
      near(zero.energy, 0);
      near(plus.energy, minus.energy);
      for (let i = 0; i < 3; i++) {
        near(plus.induced[i], -minus.induced[i]);
        near(zero.induced[i], 0);
        near(plus.permanent[i], 0);
        near(plus.forces[0][i], minus.forces[0][i]);
        near(zero.forces[0][i], 0);
        for (let j = 0; j < 3; j++)
          near(plus.electronic.tensor[i][j], zero.electronic.tensor[i][j]);
      }
    }
  }
});

test('N₂ · 任意三维取向的纯轴向与纯横向响应、旋转协变性及场反向', () => {
  const f = 0.02,
    scale = 4.803204713 / (27.211386245981 * 0.529177210544);
  for (const k of law.options.n2)
    for (const bohr of [1.75, 1.93, 2.07, 2.123, 2.6]) {
      const w = world('n2', k);
      L.setGeometry(w, { bohr });
      const [a, b] = w.bodies;
      const r = 0.529177210544 * bohr,
        axis = [1 / 3, -2 / 3, 2 / 3];
      xyz.forEach((name, i) => {
        a[name] = 0.7 - (r * axis[i]) / 2;
        b[name] = 0.7 + (r * axis[i]) / 2;
      });
      const snap = state(w);
      for (const dir of ['parallel', 'transverse']) {
        M.retune(w, [0.016, 0.012, 0]);
        L.align(w, dir);
        const signal = w.chem.drive.field;
        const dot = signal.reduce((s, n, i) => s + n * axis[i], 0);
        near(dot, dir === 'parallel' ? f : 0, 1e-13);
        const q = M.evaluate(w),
          s = q.electronic.surface;
        near(
          q.induced,
          signal.map((v) => s[dir] * v * scale),
          1e-11,
        );
        near(q.permanent, [0, 0, 0]);
        near(q.net, [0, 0, 0], 1e-12);
        near(
          q.forces[0],
          q.forces[1].map((v) => -v),
          1e-12,
        );
        near(q.torque, [0, 0, 0], 1e-12);
        near(q.electronic.tensorMean, (s.parallel + 2 * s.transverse) / 3, 1e-11);
        M.retune(
          w,
          signal.map((v) => -v),
        );
        const reverse = M.evaluate(w);
        near(reverse.forces, q.forces);
        near(reverse.energy, q.energy);
        near(
          reverse.induced,
          q.induced.map((x) => -x),
        );
      }
      assert.deepEqual(snap, state(w));
    }
});

test('解析受力与几何响应势能的负梯度相符，包含域边界、平滑过渡、斜场和交换键长', () => {
  let count = 0;
  for (const kind of ['ch2', 'n2']) {
    const bodies =
      kind === 'ch2'
        ? [...dy, { r1: 1.18, r2: 1.162, angle: 95 }, { r1: 1.085, r2: 1.13, angle: 102.8 }]
        : [1.706, 1.75, 1.81, 2.07, 2.422, 2.6, 2.646].map((bohr) => ({ bohr }));
    for (const k of law.options[kind])
      for (const step of bodies) {
        const w = world(kind, k);
        L.setGeometry(w, step);
        M.retune(w, [0.0143, -0.0172, 0.0191]);
        const r = M.evaluate(w);
        near(r.net, [0, 0, 0], 1e-11);
        near(r.torqueGap, 0, 1e-10);
        for (const [i, a] of r.atoms.entries())
          for (const [j, coord] of xyz.entries()) {
            const x = a[coord],
              h = 1e-6;
            a[coord] = x + h;
            const plus = M.evaluate(w).energy;
            a[coord] = x - h;
            const minus = M.evaluate(w).energy;
            a[coord] = x;
            near(r.forces[i][j], (minus - plus) / (2 * h), 2e-8);
            count++;
          }
      }
  }
  // Eight CH2 curves at five poses, and five N2 curves at seven poses.
  // Three Cartesian derivatives per nucleus.
  assert.equal(count, 8 * 5 * 3 * 3 + 5 * 7 * 2 * 3);
});

test('N₂ · 逐步积分与初态电场不同，切换响应后重建，并可回溯、导入', () => {
  const t = new N.Tape(at('n2', 'n2-qz'));
  const choose = (v) => t.change('更换响应', (w) => L.curve(w, v));
  t.change('短脉冲', (w) => M.program(w, 'pulse', 5));
  for (let i = 0; i < 19; i++) t.advance();
  const a = S.track(t, 'n2-tz');
  assert.equal(a.rows.length, 20);
  assert.ok(a.last.positionRms > 0 && a.last.forceRms > 0);
  const before = state(t.now);
  choose('n2-lang');
  assert.deepEqual(before, state(t.now));
  const b = S.track(t, 'n2-qz');
  assert.equal(b.first, 19);
  near(b.last.positionRms, 0);
  for (let i = 0; i < 61; i++) t.advance();
  const report = S.exportTrack(t, 'n2-tz');
  assert.equal(verify(JSON.stringify(report)).count, 62);
  assert.ok(report.rows.at(-1).positionRms > 0);
  near(report.rows.at(-1).field, [0, 0, 0]);
  const reload = new N.Tape(N.restore(report));
  assert.deepEqual(state(reload.now), state(t.now));
  const csv = E.motionCSV(t);
  assert.equal(verify(csv).count, 62);
  assert.throws(() => verify(csv.replace('n2-lang,', 'ch2-cas-u,')));
  t.seek(13);
  assert.equal(t.now.chem.drive.curve, 'n2-qz');
  const c = S.track(t, 'n2-tz');
  assert.equal(c.last.frame, 13);
  assert.deepEqual(c.last, a.rows[13]);
  choose('n2-tz');
  assert.equal(t.page.end, 13);
  near(S.track(t, 'n2-tz').last.positionRms, 0);
});

test('扫描复验 · 脱离场景副本、轴向留出篡改、角度两端导数和自旋列防混', () => {
  for (const k of [...law.options.ch2, ...law.options.n2]) {
    const n = k.startsWith('n2'),
      w = world(n ? 'n2' : 'ch2', k);
    const before = structuredClone(w);
    const out = L.sweep(w);
    assert.deepEqual(w, before);
    assert.equal(verify(L.sweepCSV(out)).count, n ? 86 : 61);
    assert.ok(out.every((r) => Math.abs(r.field_work_residual_eV) < 1e-8));
    const twist = (column, x = 0, patch = 0.01) => {
      const rows = structuredClone(out);
      rows[x][column] += patch;
      assert.throws(() => verify(L.sweepCSV(rows)), column);
    };
    twist('field_work_eV', 19);
    twist('field_energy_drop_eV', 32);
    twist('field_work_residual_eV', 1);
    if (n) {
      twist('tz_error_transverse_A3', 32);
      twist('qz_check_parallel_A3', 85);
      twist('d_transverse_A2');
      twist('d_parallel_A2', 85);
      twist('lang_transverse_A3', 1);
      twist('limit_parallel_A3', 3);
      twist('core_check_parallel_A3', 41);
      twist('core_error_transverse_A3', 32);
      twist('core_minus_lang_check_A3', 32);
      twist('core_minus_lang_fit_A3', 33);
      twist('limit_split_check_A3', 41);
      twist('limit_check_parallel_A3', 32);
      twist('limit_error_transverse_A3', 41);
    } else {
      twist('raw_gap_D');
      twist('singlet_gap_D', 40);
      twist('mu_bisector_D', 60);
      twist('cu_bisector_D', 5);
      twist('core_gap_D', 6);
      twist('bend_torque_eV_rad', 60);
    }
    const malicious = structuredClone(out);
    malicious[2].response_curve = 'legacy';
    assert.throws(() => verify(L.sweepCSV(malicious)));
  }
});
