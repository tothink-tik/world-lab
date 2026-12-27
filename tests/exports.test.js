'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const createLabExports = require('../design/exports.js');

function fixture({ deny, fail, copy, modal } = {}) {
  const files = new Map(), downloads = [], delayed = [], clipboard = [];
  const node = (tag) => ({
    tag, children: [],
    appendChild(el) {
      this.children.push(el);
      el.parent = this;
    },
    remove() {
      this.parent.children = this.parent.children.filter((child) => child !== this);
    },
    setAttribute(k, v) { this[k] = v; },
    click() {
      if (this.tag === 'a') {
        assert.ok(this.parent.parent, 'download link is attached');
        if (deny) throw Error('automatic download restricted');
        this.onclick();
        downloads.push([this.download, this.href]);
      }
    },
    focus() { this.focused = true; },
    select() { this.selected = true; },
  });
  const body = node('body');
  const dialog = node('dialog');
  const doc = { body, createElement: node, activeElement: { closest: () => modal ? dialog : null } };
  let seq = 0;
  const urls = {
    createObjectURL(blob) {
      if (fail) throw Error('object URLs unavailable');
      const url = 'blob:file' + ++seq;
      files.set(url, blob);
      return url;
    },
    revokeObjectURL(url) { files.delete(url); },
  };
  const download = createLabExports(
    doc, urls, () => ({ writeText: copy || ((s) => clipboard.push(s)) }),
    (fn, ms) => delayed.push({ fn, ms }),
  );
  const parent = modal ? dialog : body;
  const panel = () => parent.children[0];
  return { files, downloads, delayed, clipboard, download, body, parent, panel };
}
const csvType = 'text/csv;charset=utf-8';
test('保留原始 CSV 的字节、文件名与链接，时间轴推进后可直接重试', async () => {
  const h = fixture();
  const raw = '\ufeffframe,force\r\n651,−1.21\r\n';
  h.download('受力.csv', raw, csvType);
  const [, link, copy] = h.panel().children;
  assert.equal(h.delayed.length, 0);
  const file = h.files.get(link.href);
  assert.equal(file.type, csvType);
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), Buffer.from(raw));
  link.click();
  assert.deepEqual(h.downloads, [['受力.csv', link.href], ['受力.csv', link.href]]);
  assert.equal(h.files.size, 1);
  assert.equal(h.clipboard.length, 0);
  await copy.onclick();
  assert.equal(h.clipboard[0], raw);
});
test('第二份文件替换提示，旧链接延迟释放，关闭后没有遗留链接', async () => {
  const h = fixture({ modal: true });
  const sample = { frame: 1, units: 'Å' };
  h.download('场景.json', sample);
  const first = h.downloads[0][1];
  sample.frame++;
  assert.equal(JSON.parse(await h.files.get(first).text()).frame, 1);
  assert.equal(h.body.children.length, 0);
  h.download('summary.md', '# 结论', 'text/markdown;charset=utf-8');
  assert.equal(h.parent.children.length, 1);
  assert.equal(h.delayed.length, 1);
  assert.ok(h.delayed[0].ms >= 30000);
  h.delayed[0].fn();
  assert.equal(h.files.has(first), false);
  assert.equal(h.files.size, 1);
  h.panel().children[3].onclick();
  assert.equal(h.parent.children.length, 0);
  h.delayed[1].fn();
  assert.equal(h.files.size, 0);
});
test('自动下载受限时仍可使用原链接，剪贴板拒绝后可全选原文', async () => {
  const h = fixture({ deny: true, copy: () => Promise.reject(new Error('denied')) });
  const raw = 'n,w\n1,2\n';
  h.download('<sample>.csv', raw, csvType);
  const [meta, link, copy] = h.panel().children;
  assert.equal(meta.children[0].textContent, '<sample>.csv');
  assert.ok(link.href && !link.hidden);
  await copy.onclick();
  const manual = h.panel().children[4];
  assert.ok(manual.readOnly && manual.focused && manual.selected);
  assert.equal(manual.value, raw);
  await copy.onclick();
  assert.equal(h.panel().children.length, 5);
});
test('无 Blob 地址时保留文本，过时的复制错误不能覆盖新导出', async () => {
  let reject;
  const h = fixture({ fail: true, copy: () => new Promise((_, r) => (reject = r)) });
  h.download('a.json', { data: 'a' });
  assert.ok(h.panel().children[1].hidden);
  const pending = h.panel().children[2].onclick();
  h.download('b.json', { data: 'b' });
  reject(new Error('closed'));
  await pending;
  assert.equal(h.panel().children.length, 4);
  assert.equal(h.panel().children[0].children[0].textContent, 'b.json');
  assert.equal(h.files.size, 0);
});
