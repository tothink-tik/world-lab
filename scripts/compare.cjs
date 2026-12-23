'use strict';
const fs = require('node:fs');
const path = require('node:path');
const pair = require('../src/pair-comparison.js');
const H = require('../src/hydrogen.js');
const result = pair.run();
if (process.argv.includes('--figure')) {
  fs.writeFileSync(path.join(__dirname, '../docs/hydrogen-pair.svg'), pair.figure(result));
}
if (process.argv.includes('--csv')) process.stdout.write(pair.csv(result));
else console.table(result.map((r) => ({
  组别: r.id, '初速 Å/fs': r.vx, AI预测: H.titles[r.prediction.result],
  独立模拟: H.titles[r.reference.result], 采样数: r.reference.points.length,
  '末距 Å': r.reference.points.at(-1).r.toFixed(6),
  '平均位置误差 Å': r.comparison.mae.toFixed(6),
  '峰值误差 Å': r.comparison.peak.toFixed(6), '峰值时刻 fs': r.peakTime.toFixed(1),
})));
