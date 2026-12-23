'use strict';
// Build an offline browser page from the same entry point and script order used in development.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const scripts = [];
const page = read('index.html')
  .replace(
    /<link rel="stylesheet" href="((?:src|design)\/[\w.-]+\.css)(?:\?v=[\d.]+)?"\s*\/?>/g,
    (_, file) => `<style>\n${read(file)}\n</style>`,
  )
  .replace(
    /<script src="((?:src|design)\/[\w.-]+\.js)(?:\?v=[\d.]+)?" defer><\/script>/g,
    (_, file) => {
      const code = read(file).replace(/<\/script/gi, '<\\/script');
      scripts.push(`<script>\n${code}\n</script>`);
      return '';
    },
  )
  .replace('</body>', () => `${scripts.join('\n')}\n</body>`);
if (!scripts.length || /<script src=|<link rel="stylesheet"/.test(page))
  throw new Error('发现尚未内嵌的脚本或样式');
const target = path.resolve(process.argv[2] || 'World-Lab-v0.13.html');
if (path.extname(target) !== '.html' || target === path.join(root, 'index.html'))
  throw new Error('请指定新的 HTML 输出文件');
const html = process.argv.includes('--cases')
  ? page.replace('<body>', '<body data-open-cases>')
  : process.argv.includes('--duel') ? page.replace('<body>', '<body data-open-scene="duel">') : page;
fs.writeFileSync(target, html, 'utf8');
console.log('文档含 ' + scripts.length + ' 份内嵌脚本，共 ' + Buffer.byteLength(html) + ' 字节');
