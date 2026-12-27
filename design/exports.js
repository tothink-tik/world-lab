'use strict';

// The browser does not report when a blob download has finished. Keep the exact
// snapshot around for a real user-initiated retry, including in an offline tab.
function createLabExports(doc, urls, getClipboard, later = setTimeout) {
  let active;
  function dismiss(item) {
    if (!item || item !== active) return;
    active = null;
    item.panel.remove();
    // A second export or a quick dismissal can race a still pending download.
    const url = item.url;
    if (url) later(() => urls.revokeObjectURL(url), 60000);
  }
  return function downloadable(filename, data, type = 'application/json') {
    const text = type === 'application/json' ? JSON.stringify(data, null, 2) : String(data);
    const file = new Blob([text], { type });
    const panel = doc.createElement('aside');
    panel.className = 'lab-export';
    panel.setAttribute('aria-label', '最近生成的文件');
    const add = (tag, label, parent = panel) => {
      const el = doc.createElement(tag);
      if (tag === 'button') el.type = 'button';
      el.textContent = label;
      parent.appendChild(el);
      return el;
    };
    const meta = add('div', '');
    const name = add('strong', filename, meta);
    name.title = filename;
    const size = file.size >= 1048576
      ? (file.size / 1048576).toFixed(2) + ' MiB'
      : Math.ceil(file.size / 1024) + ' KiB';
    const status = add('small', '文件已生成 · ' + size, meta);
    status.setAttribute('role', 'status');
    const link = add('a', '重新下载');
    const copy = add('button', '复制内容');
    const close = add('button', '×');
    close.setAttribute('aria-label', '关闭文件提示');
    const item = { panel };
    close.onclick = () => dismiss(item);
    let manual;
    copy.onclick = async () => {
      try {
        await getClipboard().writeText(text);
        if (active === item) status.textContent = '已复制 · ' + size;
      } catch {
        if (active !== item) return;
        if (!manual) {
          manual = add('textarea', '');
          manual.readOnly = true;
          manual.setAttribute('aria-label', '导出文件原文');
          manual.value = text;
        }
        status.textContent = '已选中原文，请手动复制';
        manual.focus();
        manual.select();
      }
    };
    dismiss(active);
    active = item;
    (doc.activeElement?.closest('dialog[open]') || doc.body).appendChild(panel);
    try {
      item.url = urls.createObjectURL(file);
      link.href = item.url;
      link.download = filename;
      link.onclick = () => {
        status.textContent = '已请求下载 · ' + size;
      };
      link.click();
    } catch {
      link.hidden = !item.url;
      status.textContent = item.url ? '可重新下载或复制' : '请复制文件内容';
    }
  };
}

const LabExports = typeof document === 'undefined'
  ? null
  : createLabExports(document, URL, () => navigator.clipboard);
if (typeof module !== 'undefined') module.exports = createLabExports;
