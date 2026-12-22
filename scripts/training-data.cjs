'use strict';
// Read a research export without executing imported code or opening remote links.
const { readFileSync, writeFileSync } = require('node:fs');
const { trainingRows, cell, serialize } = require('../src/research-csv.js');
if (require.main === module) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || !output.endsWith('.csv'))
    throw new Error('node scripts/training-data.cjs 输入.json 输出.csv');
  const rows = trainingRows(JSON.parse(readFileSync(input, 'utf8')));
  writeFileSync(output, serialize(rows), {
    encoding: 'utf8',
    flag: 'wx',
  });
  console.log('已导出 ' + (rows.length - 1) + ' 条训练、验证和推演数据');
}
module.exports = { trainingRows, cell };
