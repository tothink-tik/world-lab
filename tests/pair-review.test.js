'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const H = require('../src/hydrogen.js');
const M = require('../src/pair-comparison.js');

test('评审对照只改变第一颗原子的 X 初速度，同速复验的预测与模拟逐帧重合', () => {
  const [b,c] = M.run();
  assert.deepEqual(b.scene, H.preset('B'));
  assert.deepEqual(c.scene, H.preset('C'));
  assert.deepEqual([b.reference.result,c.reference.result], ['bound','scattered']);
  const [base, same] = M.run(b.vx);
  assert.deepEqual(same.reference, base.reference);
  assert.deepEqual(same.prediction, base.prediction);
  assert.deepEqual(same.comparison.errors, base.comparison.errors);
  assert.throws(() => M.run(0.501), RangeError);
  assert.throws(() => M.run('0.3'), RangeError);
  assert.equal(M.run(0.5)[1].outside, true);
});
test('导出的每行均对应同一时刻的两套计算和两核平均位置误差', () => {
  const rows = M.run(0.214);
  const lines = M.csv(rows).trim().split('\r\n');
  assert.equal(lines.length, H.FRAMES + 2);
  for (let i=0; i<=H.FRAMES; i++) {
    const values = lines[i+1].split(',').map(Number);
    assert.equal(values.length,11);
    assert.equal(values[0],i/10);
    rows.forEach((s,j) => {
      const p = s.prediction.points[i], r = s.reference.points[i];
      const error = (Math.abs(p.p.x-r.p.x)+Math.abs(p.q.x-r.q.x))/2;
      assert.deepEqual(values.slice(1+5*j,6+5*j),[s.vx,p.r,r.r,error,r.energy]);
    });
  }
});
test('README 的双氢图使用与网页相同的权重和模拟数据', () => {
  const svg = fs.readFileSync(path.join(__dirname,'../docs/hydrogen-pair.svg'),'utf8');
  assert.equal(svg.replaceAll('\r\n','\n'),M.figure(M.run()));
});
