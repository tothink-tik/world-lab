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
const args = process.argv.slice(2);
const version = require('../package.json').version.replace(/\.0$/, '');
const flags = args.filter((a) => a.startsWith('--'));
const names = args.filter((a) => !a.startsWith('--'));
const scene = (flags[0] || '--cascade').slice(2);
const targets = [
  'nitric',
  'nitro',
  'amino',
  'formyl',
  'monoxide',
  'methylidyne',
  'methylene',
  'methyl',
];
if (
  names.length > 1 ||
  flags.length > 1 ||
  ![
    'drive',
    'forecast',
    'cascade',
    'water',
    'exchange',
    'dihydrogen',
    'formaldehyde',
    'material',
    'isotope',
    'calibrate',
    'transfer',
    'electronic',
    'singlet',
    'live',
    ...targets,
    'carbon',
    'ammonia',
    'methane',
    'oxygen',
    'nitrogen',
    'transducer',
    'fall',
    'incline',
    'spin',
    'piston',
    'default',
    'builder',
    'free',
    'sequence',
    'adaptive',
    'transferlab',
    'researchlab',
    'ai',
    'cases',
    'cart',
    'duel',
    'spring',
    'glance',
    'chain',
    'timing',
    'mass',
    'macro',
  ].includes(scene)
)
  throw new Error('指定目标 HTML 和一个初始场景，例如 --cascade 或 --incline');
const target = path.resolve(names[0] || 'World-Lab-v' + version + '.html');
if (
  path.extname(target) !== '.html' ||
  [path.join(root, 'index.html'), path.join(root, 'design', 'index.html')].some(
    (file) => target.toLowerCase() === file.toLowerCase(),
  )
)
  throw new Error('请指定新的 HTML 输出文件');
const html =
  scene === 'cases'
    ? page.replace('<body>', '<body data-open-cases>')
    : scene === 'free' || scene === 'sequence' || scene === 'adaptive'||scene==='transferlab'||scene==='researchlab'
      ? page.replace('<body>', '<body data-open-builder="' + scene + '">')
      : scene === 'ai'
        ? page.replace('<body>', '<body data-open-builder="ai">')
        : scene === 'builder'
          ? page.replace('<body>', '<body data-open-builder="moon">')
          : scene === 'live'
            ? page.replace('<body>', '<body data-open-scene="methylene" data-open-study="live">')
            : scene === 'singlet'
              ? page.replace(
                  '<body>',
                  '<body data-open-scene="methylene" data-open-pause="150" data-open-study="electronic" data-open-spin="1">',
                )
              : ['electronic', 'nitric', 'nitro'].includes(scene)
                ? page.replace(
                    '<body>',
                    `<body data-open-scene="${scene === 'electronic' ? 'methylene' : scene}" data-open-pause="150" data-open-study="electronic">`,
                  )
                : scene === 'transfer' || targets.includes(scene)
                  ? page.replace(
                      '<body>',
                      `<body data-open-scene="${scene === 'transfer' ? 'amino' : scene}" data-open-pause="150" data-open-study="transfer">`,
                    )
                  : ['material', 'isotope', 'calibrate'].includes(scene)
                    ? page.replace(
                        '<body>',
                        '<body data-open-scene="water" data-open-pause="150" data-open-study="' +
                          scene +
                          '">',
                      )
                    : scene === 'default'
                      ? page
                      : page.replace('<body>', '<body data-open-scene="' + scene + '">');
if (!html.includes('<body')) throw new Error('页面缺少正文');
fs.writeFileSync(target, html, 'utf8');
console.log('文档含 ' + scripts.length + ' 份内嵌脚本，共 ' + Buffer.byteLength(html) + ' 字节');
