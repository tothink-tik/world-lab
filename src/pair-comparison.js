'use strict';
// Shared by the interactive bench, the reproducible figure and the CLI.
const PairComparison = (() => {
  const node = typeof module === 'object' && module.exports;
  const H = node ? require('./hydrogen.js') : Hydrogen;
  const weights = node ? require('./weights.js') : HydrogenWeights;
  const colours = ['#5be0c3', '#ffbc69'];
  function run(vx = H.preset('C').a[0].vx) {
    const scenes = [H.preset('B'), H.preset('B')];
    scenes[1].a[0].vx = vx;
    // Finish both learned rollouts before requesting any reference data.
    const predictions = scenes.map((s) => H.predict(structuredClone(s), weights));
    return scenes.map((scene, i) => {
      const prediction = predictions[i];
      const reference = H.simulate(structuredClone(scene));
      const comparison = H.compare(prediction, reference);
      return {
        id: i ? 'C' : 'B', vx: scene.a[0].vx, scene, prediction, reference, comparison,
        peakTime: reference.points[comparison.errors.indexOf(comparison.peak)].t,
        outside: prediction.points.some((p) => p.r < weights.range[0] || p.r > weights.range[1]),
      };
    });
  }
  function csv(pair) {
    const fields = ['time_fs'];
    for (const {id} of pair) {
      for (const key of ['vx1_A_fs', 'predict_r_A', 'simulate_r_A', 'position_error_A', 'simulate_energy_eV'])
        fields.push(id + '_' + key);
    }
    const rows = pair[0].reference.points.map((p, i) =>
      [p.t.toFixed(1), ...pair.flatMap((s) => [
        s.vx, s.prediction.points[i].r, s.reference.points[i].r,
        s.comparison.errors[i], s.reference.points[i].energy,
      ])].join(','));
    return [fields.join(','), ...rows].join('\r\n') + '\r\n';
  }

  const width = 540, height = 225, x0 = 68, x1 = 517, y0 = 16, y1 = 186;
  const cursorPosition = (frame) => (100 * (x0 + (x1 - x0) * frame / H.FRAMES) / width);
  function chart(pair, error = false) {
    const tracks = pair.map((s) => error ? s.comparison.errors : s.reference.points.map((p) => p.r));
    const maximum = Math.max(1e-7, ...tracks.flat());
    const scale = 10 ** Math.floor(Math.log10(maximum / 4));
    const tick = Math.ceil(maximum / 4 / scale) * scale;
    const x = (i) => (x0 + (x1 - x0) * i / H.FRAMES).toFixed(2);
    const y = (v) => (y1 - (y1 - y0) * v / (4 * tick)).toFixed(2);
    const ticks = [0, 1, 2, 3, 4].map((i) =>
      `<path d="M${x0} ${y(i*tick)}H${x1}" stroke="#334963"/>
      <text x="${x0-10}" y="${+y(i*tick)+5}" text-anchor="end">${+(tick*i).toPrecision(3)}</text>
      <text x="${x(H.FRAMES*i/4)}" y="211" text-anchor="middle">${i*H.FRAMES*H.STEP/4}</text>`).join('');
    const lines = tracks.map((series, k) =>
      `<polyline fill="none" stroke="${colours[k]}" stroke-width="${k ? 2.6 : 3}" stroke-linejoin="round"
       ${k ? 'stroke-dasharray="8 4"' : ''} points="${series.map((v,i) => x(i)+','+y(v)).join(' ')}"/>
       <circle cx="${x1}" cy="${y(series.at(-1))}" fill="${colours[k]}" r="4"/>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${error ? 'AI 预测与模拟的位置误差' : '模拟核间距'}随时间变化"
      viewBox="0 0 ${width} ${height}" font-family="Arial, sans-serif" font-size="14" fill="#b5c8df">
      ${ticks}${lines}</svg>`;
  }
  function figure(pair) {
    const block = (left, title, err) => `<g transform="translate(${left} 122)">
      <text font-size="19" x="15" y="0" fill="#eef7ff">${title}</text>
      <g transform="translate(0 8)">${chart(pair,err).replace('role="img"', 'width="540" height="225" role="img"')}</g>
      </g>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1140 460" width="1140" height="460"
      role="img" aria-label="双氢单变量对照。第一张图显示两组独立模拟的核间距，第二张图显示各自的预测误差。"
      font-family="Segoe UI, Microsoft YaHei, PingFang SC, sans-serif">
      <rect width="1140" height="460" rx="18" fill="#101e30"/>
      <text x="36" y="48" fill="#f5fbff" font-size="25" font-weight="bold">只改变第一个氢原子的 X 初速度</text>
      <text x="1102" y="47" text-anchor="end" fill="#a2b9d1" font-size="16">World Lab　/　每组 ${H.FRAMES+1} 个时刻</text>
      ${pair.map((s,i) => `<path d="M${37+i*550} 78 h38" stroke="${colours[i]}" stroke-width="3" ${i?'stroke-dasharray="8 4"':''}/>
      <text x="${87+i*550}" y="84" font-size="18" fill="${colours[i]}">${s.id}　${s.vx.toFixed(3)} Å/fs　${H.titles[s.reference.result]}</text>`).join('')}
      ${block(20, '两组模拟的核间距（Å）',false)}
      ${block(570, '各组 AI 预测与模拟的位置误差（Å）',true)}
      <text x="1102" y="370" fill="#bbd0e8" font-size="15" text-anchor="end">时间（fs）</text>
      <path d="M36 380H1104" stroke="#39516b"/>
      ${pair.map((s,i) => `<text x="${36+i*550}" y="424" font-size="17" fill="${colours[i]}">${s.id}　末帧核间距 ${s.reference.points.at(-1).r.toFixed(4)} Å　平均位置误差 ${s.comparison.mae.toFixed(6)} Å</text>`).join('')}
    </svg>\n`;
  }
  return { run, chart, csv, figure, cursorPosition };
})();
if (typeof module === 'object' && module.exports) module.exports = PairComparison;
