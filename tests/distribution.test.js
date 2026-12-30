'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { spawnSync } = require('node:child_process');
const { Script } = require('node:vm');
const D = require('../src/live-dynamics'),
  C = require('../src/live-controls');
const N = require('../src/live-notebook'),
  A = require('../src/live-discovery'),
  R = require('../src/live-rebound');

test('四个推荐场景只有初态，加载后每份都能产生新的模拟数据', () => {
  for (const key of ['drive', 'piston', 'forecast', 'spin']) {
    const packet = require('../examples/World-Lab-v0.17-' + key + '.json');
    const t = new N.Tape(N.restore(packet));
    assert.equal(t.page.macroStarter, key);
    assert.equal(packet.frames.length, 1);
    assert.equal(t.now.frame, 0);
    const original = JSON.parse(JSON.stringify(C[key + 'Scene']()));
    assert.deepEqual(t.now, original);
    t.advance();
    assert.equal(t.now.frame, 1);
    assert.deepEqual(t.states[0], original);
  }
});
test('公开的两份学习记录和换高度实验可在全新环境重建', () => {
  for (const key of ['thermal', 'learn']) {
    const record = require('../examples/World-Lab-v0.17-' + key + '.json');
    const r = A.restore(record);
    assert.ok(Math.abs(r.metrics.mae - record.metrics.mae) < 1e-8);
    const csv = A.csv(r);
    assert.ok(csv.includes('validation,'));
    if (key === 'learn') {
      assert.equal(r.series.checked.length, 12);
      assert.equal(csv.split('future,').length, 13);
    }
  }
  const t = new N.Tape(N.restore(require('../examples/World-Lab-v0.17-rebound.json')));
  assert.ok(R.measure(t).complete);
  const csv = fs.readFileSync(
    path.join(__dirname, '../examples/World-Lab-v0.17-rebound.csv'),
    'utf8',
  );
  assert.equal(csv.replaceAll('\r', ''), R.csv(R.measure(t)).replaceAll('\r', ''));
});
test('受控气样复制保留实验来源，分配本页独立供气编号，原始属性互不影响', () => {
  const w = D.blank();
  D.macro.enable(w);
  const mol = D.add(w, 'm', { custom: true, origin: 'hydrogen-A' });
  const c = D.add(w, 'cell', { amount: 33, temperature: 305, water: 0 });
  D.fill(w, c, mol);
  const r = A.run(w, { kind: 'gas' });
  const { z, probe } = A.createProbe(w, r, 1.4);
  const b = D.byId(z, probe.subject);
  assert.equal(b.custom, true);
  assert.equal(b.temperature, 305);
  assert.equal(b.origin, 'hydrogen-A');
  assert.equal(b.sample.source, mol.id);
  assert.ok(b.feed > 0 && b.feed < z.next && !D.byId(z, b.feed));
  assert.notEqual(c.sample, b.sample);
  b.sample.components.pop();
  assert.equal(c.sample.components.length, 4);
});
test('数字仪表在拆除转轴和弹簧时清除无效读数，历史帧保留原始采样', () => {
  for (const [w, k, channel] of [
    [C.driveScene(), 'hinges', 'rate'],
    [C.interactionScene('spring'), 'springs', 'load'],
  ]) {
    const ids = w[k][0];
    const meter = D.add(w, 'meter', { subject: ids.a, reference: ids.b, channel, every: 4 });
    const t = new N.Tape(N.validate(N.page('拆装', w)));
    t.advance();
    t.advance();
    assert.equal(D.byId(t.now, meter.id).samples, 1);
    t.change('断开', (z) => (z[k] = []));
    assert.equal(D.byId(t.now, meter.id).samples, 0);
    assert.equal(D.byId(t.now, meter.id).reading, undefined);
    assert.equal(D.byId(t.states[1], meter.id).samples, 1);
    assert.ok(D.meter.valid(t.now));
  }
});
test('离线包完整内嵌网页脚本和样式，入口与版本号一致，脚本逐一通过语法检查', () => {
  const root = path.join(__dirname, '..');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'world-lab-build-'));
  const file = path.join(tmp, 'offline.html');
  try {
    const entry = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const scripts = [...entry.matchAll(/<script src="([^"?]+)\?v=([\d.]+)" defer><\/script>/g)];
    const version = require('../package.json').version;
    assert.ok(scripts.length > 45 && scripts.every((m) => m[2] === version));
    for (const scene of [
      'cascade',
      'transducer',
      'incline',
      'drive',
      'forecast',
      'default',
      'electronic',
      'singlet',
      'builder',
      'ai',
    ]) {
      const output = spawnSync(
        process.execPath,
        [path.join(root, 'scripts', 'bundle.cjs'), file, '--' + scene],
        { encoding: 'utf8', windowsHide: true, timeout: 12000 },
      );
      assert.equal(output.status, 0, output.stderr);
      const html = fs.readFileSync(file, 'utf8');
      if (scene === 'ai') {
        assert.ok(html.includes('<body data-open-builder="ai">'));
        for (const symbol of [
          'LivePlanner',
          'LiveSearch',
          'LiveIntent',
          'LiveAssembly',
          'LivePlanProvider',
          'createLiveResearch',
        ])
          assert.ok(html.includes(symbol));
      } else if (scene === 'builder') {
        assert.ok(html.includes('<body data-open-builder="moon">'));
        assert.ok(html.includes('function createLiveBuilder('));
      } else if (['electronic', 'singlet'].includes(scene)) {
        assert.ok(
          html.includes(
            '<body data-open-scene="methylene" data-open-pause="150" data-open-study="electronic"',
          ),
        );
        assert.equal(html.includes(' data-open-spin="1">'), scene === 'singlet');
        assert.ok(html.includes('function createLivePair('));
      } else {
        assert.ok(
          html.includes(scene === 'default' ? '<body>' : '<body data-open-scene="' + scene + '">'),
        );
      }
      assert.doesNotMatch(html, /<script src=|<link rel="stylesheet"/);
      const inline = [...html.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)];
      assert.equal(inline.length, scripts.length);
      if (scene === 'drive')
        for (const [i, m] of inline.entries()) new Script(m[1], { filename: scripts[i][1] });
    }
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(tmp);
  }
});
