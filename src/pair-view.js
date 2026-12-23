'use strict';
function createPairReview(root, { tab, downloadable }) {
  const H = Hydrogen, model = PairComparison;
  const control = H.preset('B').a[0].vx, high = H.preset('C').a[0].vx;
  let rows;
  const get = (id) => root.querySelector('#pr-' + id);
  const badge = (r) => H.titles[r.reference.result];
  const gap = (r) => r.reference.points.at(-1).r;
  const group = (r) => `<div class="pr-group">
    <div class="pr-name"><span>${r.id} 组　${r.vx.toFixed(3)} Å/fs</span><b>${badge(r)}</b></div>
    <div class="pr-detail">AI 预测　${H.titles[r.prediction.result]}　·　40 fs 核间距　${gap(r).toFixed(4)} Å</div>
    <div class="pr-detail">平均位置误差　${r.comparison.mae.toFixed(6)} Å</div></div>`;
  function readFrame() {
    const i = +get('time').value;
    get('at').textContent = rows[0].reference.points[i].t.toFixed(1) + ' fs';
    for (const cursor of root.querySelectorAll('.pr-cursor')) {
      cursor.style.left = model.cursorPosition(i) + '%';
    }
    get('readings').innerHTML = rows.map((r) =>
      `<div><b>${r.id}</b>　预测 ${r.prediction.points[i].r.toFixed(4)} Å　模拟 ${r.reference.points[i].r.toFixed(4)} Å　位置误差 ${r.comparison.errors[i].toFixed(6)} Å</div>`).join('');
  }
  function calculate(v) {
    rows = model.run(v);
    get('vx').value = v;
    get('speed').textContent = v.toFixed(3) + ' Å/fs';
    get('outcome').innerHTML = rows.map(group).join('');
    get('gap').innerHTML = model.chart(rows);
    get('error').innerHTML = model.chart(rows,true);
    const [b,c] = rows;
    get('finding').textContent = v === control
      ? '现在两组初态完全相同。两条间距曲线重合，可以用它检查是否还改变了其他条件。'
      : `40 fs 时两组核间距相差 ${Math.abs(gap(c)-gap(b)).toFixed(4)} Å。C 组相对能量为 ${c.reference.points.at(-1).energy.toFixed(4)} eV。` +
        (c.reference.result === 'scattered' ? '两核相遇后仍有足够的能量分开。' :
          c.reference.result === 'bound' ? '最后 8 fs 内持续满足束缚判据。' : '当前结果请结合相遇距离和观察时间判断。');
    get('warning').hidden = !rows.some((s) => s.outside);
    readFrame();
  }
  return function show() {
    if (rows) return;
    root.innerHTML = `<div class="pr-top">
      <div><h1>两颗氢原子相遇后，会留在一起吗？</h1>
      <p>只改第一颗原子的 X 初速度。每组由 AI 先预测，再由模拟器从该组初态独立复算。</p></div>
      <div class="pr-actions"><button class="btn" id="pr-export">导出 CSV</button>
      <button class="btn primary" id="pr-next">AI 探究与存档 →</button></div></div>
      <div class="pr-control">
        <label for="pr-vx">C 组初速度　<output id="pr-speed"></output></label>
        <input id="pr-vx" type="range" min="0" max="0.5" step="0.001" value="${high}">
        <div class="pr-actions"><button class="btn" id="pr-same">与 B 组相同</button>
        <button class="btn" id="pr-reset">恢复 ${high.toFixed(3)}</button></div>
      </div>
      <section class="pr-board">
        <div id="pr-outcome" aria-live="polite"></div>
        <div class="pr-plots">
          <div><h2>两组模拟的核间距 <small>Å</small></h2><div class="pr-chart"><div id="pr-gap"></div><span class="pr-cursor"></span></div></div>
          <div><h2>AI 预测与模拟的位置误差 <small>Å</small></h2><div class="pr-chart"><div id="pr-error"></div><span class="pr-cursor"></span></div></div>
        </div>
        <label class="pr-time" for="pr-time">时间轴 · fs <input type="range" id="pr-time" min="0" max="${H.FRAMES}" step="1" value="${H.FRAMES}">
        <output id="pr-at"></output></label><div id="pr-readings"></div>
      </section>
      <p id="pr-finding"></p>
      <p id="pr-warning" hidden>预测轨迹超出训练距离范围，外推结果须谨慎解读。</p>
      <details><summary>查看固定条件、计算方法与适用范围</summary>
        <p>第一颗原子从 X = −1.9 Å 出发，第二颗从 X = 1.9 Å 出发，速度固定为 −0.085 Å/fs。两组的平面都允许跨面作用，势强度为 1，耗散为 0.055 fs⁻¹。</p>
        <p>RBF 模型由 48 条模拟轨迹离线拟合，步长 0.1 fs。参考模拟按 Morse 势以 0.02 fs 积分。每个时刻取两颗原子预测位置与模拟位置之间欧氏距离的平均值，再跨 401 个时刻计算均值。</p>
        <p>最后 8 fs 各采样点的核间距小于 1.9 Å，且相对能量低于 −0.01 eV 时，标记为持续束缚。这里只核对简化模型中的预测，现实物性留出验证可在「AI 探究」中另行运行。</p>
      </details>`;
    get('vx').oninput = () => calculate(+get('vx').value);
    get('same').onclick = () => calculate(control);
    get('reset').onclick = () => calculate(high);
    get('time').oninput = readFrame;
    get('export').onclick = () => downloadable('world-lab-pair.csv',model.csv(rows),'text/csv;charset=utf-8');
    get('next').onclick = () => tab('inquiry');
    calculate(high);
  };
}
