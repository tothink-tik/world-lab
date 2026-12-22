'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const N = require('../src/live-notebook.js');
const C = require('../src/live-controls.js');
const blank = () => '新空白页';
const reload = ({ pages, index }) => {
  const saved = JSON.parse(JSON.stringify({ pages, index }));
  return { pages: saved.pages.map(N.validate), index: saved.index };
};

test('删除任一同名场景只按页签身份定位，后台删除保留当前页，前台删除优先选左邻页', () => {
  for (let count = 2; count <= 5; count++)
    for (let active = 0; active < count; active++)
      for (let at = 0; at < count; at++) {
        const pages = Array.from({ length: count }, () => N.page('同名'));
        const result = N.removePage(pages, active, pages[at], () => assert.fail('还有其他场景'));
        const selected = active === at ? pages[at - 1] || pages[1] : pages[active];
        assert.equal(pages.length, count);
        assert.equal(result.pages.length, count - 1);
        assert.equal(result.pages[result.index], selected);
        assert.ok(!result.pages.includes(pages[at]));
        const restored = N.restorePage(result.pages, result.removed);
        assert.equal(restored.index, at);
        pages.forEach((p, i) => assert.equal(restored.pages[i], p));
      }
});
test('删除最后一页后，持久化数据只包含新空白页，重新载入不会创建预设场景', () => {
  const page = N.page('旧场景', C.defaultScene());
  const t = new N.Tape(page);
  t.advance();
  const saved = reload(N.removePage([page], 0, page, blank));
  assert.equal(saved.pages.length, 1);
  assert.equal(saved.index, 0);
  const next = saved.pages[0];
  assert.equal(next.name, blank());
  assert.equal(next.frame, 0);
  assert.equal(next.end, 0);
  assert.deepEqual(new N.Tape(next).now.bodies, []);
  assert.deepEqual(next.refs, {});
  assert.doesNotMatch(JSON.stringify(saved), /旧场景/);
});
test('恢复包含时间轴、样本引用和粒子选择的场景，保留删除后新建的内容', () => {
  const p = N.page('对照', C.exchangeScene());
  p.particle = 'H1.1e';
  p.refs = { '5-5': 'material-5' };
  const t = new N.Tape(p);
  for (let n = 0; n < 10; n++) t.advance();
  t.seek(4);
  const expected = structuredClone(t.now);
  const gone = N.removePage([p], 0, p, blank);
  const replacement = gone.pages[0];
  replacement.name = '接着操作';
  const restored = N.restorePage([...gone.pages, N.page('新开页')], gone.removed);
  assert.equal(restored.pages[1], replacement);
  assert.equal(restored.pages[2].name, '新开页');
  const state = reload(restored),
    current = state.pages[state.index];
  assert.deepEqual(current.refs, p.refs);
  assert.equal(current.particle, p.particle);
  assert.equal(current.frame, 4);
  assert.equal(current.end, 10);
  const replay = new N.Tape(current);
  assert.deepEqual(JSON.parse(JSON.stringify(replay.now)), JSON.parse(JSON.stringify(expected)));
  replay.seek(5);
  assert.ok(replay.now.events.some((e) => e.type === 'exchange'));
});
test('已删除的页和已恢复的页无法重复操作，越界选择不改动其他页', () => {
  const p = N.page('A'),
    q = N.page('B'),
    both = [p, q];
  const result = N.removePage(both, 1, p, blank);
  assert.throws(() => N.removePage(result.pages, 0, p, blank));
  assert.throws(() => N.removePage(both, 2, q, blank));
  assert.throws(() => N.restorePage(both, result.removed));
  assert.throws(() => N.restorePage(both, null));
  assert.deepEqual(both, [p, q]);
});
