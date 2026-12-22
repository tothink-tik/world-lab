// UI for the two independent rollouts. The original input is frozen before
// prediction. Reference data becomes available only on the first play or scrub.
const PairExperiment = (() => {
  'use strict';
  const H = Hydrogen;
  const $ = (selector) => document.querySelector('#wm-plane-lab ' + selector);
  const chart = $('#chart'),
    ctx = chart.getContext('2d');
  const text = (sel, value) => {
    const el = $(sel);
    if (el.textContent !== value) el.textContent = value;
  };
  const fmt = (x, d = 3) => x.toFixed(d);
  const end = H.FRAMES;
  const labels = { A: '隔离', B: '穿透', C: '高速' };
  let errorPlot = false;
  function chartMode(available) {
    const button = $('#error-mode');
    button.disabled = !available;
    if (!available) errorPlot = false;
    button.setAttribute('aria-pressed', String(errorPlot));
    button.textContent = errorPlot ? '查看间距' : '查看误差';
    text('#plot-measure', errorPlot ? '两核运动的平均位置误差 / Å' : '核间距 / Å');
    $('.forecast-key').hidden = $('.actual-key').hidden = errorPlot;
    $('.ref-key').hidden = errorPlot || !ref;
  }
  function togglePlot() {
    errorPlot = !errorPlot;
  }
  const plain = (scene) => ({
    a: scene.a.map((o) => {
      const { x, y, z, a, k } = o;
      return k === 'h'
        ? { k, x, y, z, a, vx: o.vx, vy: o.vy, vz: o.vz }
        : { k, x, y, z, a, rx: o.rx, ry: o.ry, separate: o.separate };
    }),
    rules: { ...scene.rules },
  });
  const stamp = (scene) => JSON.stringify(plain(scene));
  function caseName(scene) {
    return ['A', 'B', 'C'].find((k) => stamp(scene) === stamp(H.preset(k))) || '';
  }
  function prepare(scene) {
    const source = structuredClone(plain(scene));
    const problem = H.validate(source);
    const base = { source, problem, points: [], forecast: null, run: null, checked: 0 };
    if (problem) return base;
    const forecast =
      typeof HydrogenWeights !== 'undefined' ? H.predict(source, HydrogenWeights) : null;
    return { ...base, forecast, points: forecast?.points || Array(end + 1).fill(null) };
  }
  function verify(track) {
    if (track.run || track.problem) return;
    track.run = H.simulate(track.source);
    track.points = track.run.points;
    if (track.forecast) track.comparison = H.compare(track.forecast, track.run);
  }
  let ref = null,
    refStamp = '';
  function setReference(input) {
    if (!input || H.validate(input)) {
      ref = null;
      refStamp = '';
      return;
    }
    if (stamp(input) === refStamp) return;
    refStamp = stamp(input);
    const label = caseName(input);
    ref = { ...H.simulate(input), label: label ? label + ' ' + labels[label] : '自定义' };
  }
  function controls(scene) {
    setReference(scene.reference);
    const id = caseName(scene);
    document
      .querySelectorAll('[data-case]')
      .forEach((b) => b.setAttribute('aria-pressed', String(id === b.dataset.case)));
    document.querySelectorAll('[data-rule]').forEach((el) => {
      el.value = scene.rules[el.dataset.rule];
    });
    text('#strength-val', Number(scene.rules.strength.toFixed(3)) + ' ×');
    text('#damping-val', scene.rules.damping.toFixed(3) + ' fs⁻¹');
    const made = scene.a.slice(0, 2).filter((h) => h.parts?.length).length;
    text('#pair-origin', ['标准 H × 2', '自制 H + 标准 H', '自制 H × 2'][made]);
    text(
      '#rule-note',
      id === 'A'
        ? '隔离面阻断两侧相互作用，接触时反射。'
        : id === 'B'
          ? '切换到 C，只改变第一颗原子的初速。'
          : id === 'C'
            ? '相对 B，第一颗原子的初速从 0.085 提至 0.300 Å/fs。'
            : '自定义实验 · 当前参数会用于新的预测和模拟。',
    );
    $('.ref-key').hidden = !ref;
    text('.ref-key', ref ? '对照 ' + ref.label : '');
    $('#unpin').hidden = !ref;
  }
  function explain(track) {
    const { run } = track,
      last = run.points.at(-1);
    let explanation;
    if (run.isolated)
      explanation = last.hits
        ? '平面隔开两颗原子，记录到 ' + last.hits + ' 次反射。改为穿透后重试。'
        : '两侧相互作用已被隔离。试试让原子朝平面运动。';
    else if (run.result === 'bound')
      explanation = '最后 8 fs 均满足束缚条件。环境带走了 ' + fmt(last.heat, 2) + ' eV。';
    else if (run.result === 'scattered')
      explanation = '最近距离 ' + fmt(run.closest) + ' Å，末态相对能量仍为正。试着降低初速。';
    else if (run.result === 'missed')
      explanation = '40 fs 内未充分接近。可调整入射方向或减小初始间距。';
    else explanation = '观察窗内证据不足，未达到持续束缚或已分离的判据。';
    if (ref) explanation += ' 对照末态相差 ' + fmt(Math.abs(last.r - ref.points.at(-1).r)) + ' Å。';
    return explanation;
  }
  function refresh(track, frame, playing) {
    const { forecast, run, comparison, problem } = track;
    chartMode(!!comparison && frame > 0);
    const done = frame === end && !!run;
    const current = track.points[frame];
    const guess = forecast ? H.titles[forecast.result] : '模型不可用';
    const label = problem
      ? '调整初态'
      : playing
        ? '暂停'
        : done
          ? '再次运行'
          : frame
            ? '继续运行'
            : '运行模拟';
    text('#wm-main', label);
    $('#wm-main').disabled = !!problem;
    $('#wm-restart').disabled = frame === 0 && !playing;
    $('#wm-time').max = end;
    $('#wm-time').value = frame;
    $('#wm-time').disabled = !!problem;
    $('#step').disabled = !!problem || done;
    text('#wm-clock', fmt(frame * H.STEP, 1) + ' fs');
    $('#pin').disabled = !done;
    $('#export').disabled = !done;
    $('#collect').hidden = !done || run.result !== 'bound';
    $('#probe').hidden = !!problem;
    if (problem) {
      text('#wm-read', problem);
      text('#wm-sub', '更改参数后会重新预测');
      text('#analysis-title', '初态不满足要求');
      text('#analysis-message', problem);
    } else {
      text(
        '#distance',
        fmt(current?.r ?? WorldPhysics.norm(WorldPhysics.diff(...track.source.a.slice(0, 2)))) +
          ' Å',
      );
      text('#pair-energy', current ? '相对能量 ' + fmt(current.energy, 2) + ' eV' : '');
      text(
        '#wm-read',
        done
          ? '模拟 · ' + H.titles[run.result]
          : playing
            ? '模拟中'
            : frame
              ? '已暂停'
              : '预测 · ' + guess,
      );
      text(
        '#wm-sub',
        done
          ? '预测 · ' + guess + '　最近距离 ' + fmt(run.closest) + ' Å'
          : frame
            ? '环境吸收 ' + fmt(current.heat, 2) + ' eV　·　反射 ' + current.hits + ' 次'
            : '初态已确定　·　40 fs 观察窗',
      );
      if (!run || !frame) {
        text('#analysis-title', forecast ? 'RBF-40 · 多步预测' : '仅运行数值模拟');
        const outside = forecast?.points.some(
          (f) => f.r < HydrogenWeights.range[0] || f.r > HydrogenWeights.range[1],
        );
        text(
          '#analysis-message',
          outside
            ? '部分间距在训练范围外。运行模拟可检查预测误差。'
            : forecast
              ? '虚线来自 48 组模拟轨迹训练的径向力模型。运行后，实线将显示独立模拟结果。'
              : '没有可用的模型权重，预测曲线和误差将留空。',
        );
      } else {
        text(
          '#analysis-title',
          comparison
            ? (done ? '平均位置误差 ' : '当前平均位置误差 ') +
                fmt(done ? comparison.mae : comparison.errors[frame], 4) +
                ' Å'
            : '本次未生成预测',
        );
        text(
          '#analysis-message',
          done
            ? explain(track)
            : '模拟核间距 ' +
                fmt(current.r) +
                ' Å' +
                (forecast ? '，预测 ' + fmt(forecast.points[frame].r) + ' Å。' : '。') +
                (comparison?.first != null && comparison.first <= current.t
                  ? '首次偏离 0.05 Å 的时刻为 ' + fmt(comparison.first, 1) + ' fs。'
                  : ''),
        );
      }
    }
    plot(track, frame);
  }

  function plot(track, frame) {
    const W = chart.clientWidth,
      Ht = chart.clientHeight;
    if (!W || !Ht) return;
    const scale = Math.min(devicePixelRatio || 1, 2);
    if (chart.width !== Math.round(W * scale) || chart.height !== Math.round(Ht * scale)) {
      chart.width = Math.round(W * scale);
      chart.height = Math.round(Ht * scale);
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, W, Ht);
    if (track.problem) return;
    const left = 28,
      right = W - 14,
      top = 9,
      bottom = Ht - 22;
    const strokes =
      errorPlot && track.comparison
        ? [
            {
              data: track.comparison.errors.slice(0, frame + 1).map((r) => ({ r })),
              c: '.forecast-key',
              pattern: [],
            },
          ]
        : [
            { data: ref?.points, c: '.ref-key', pattern: [2, 4] },
            { data: track.run?.points.slice(0, frame + 1), c: '.actual-key', pattern: [] },
            { data: track.forecast?.points, c: '.forecast-key', pattern: [5, 4] },
          ];
    let ymax = errorPlot ? 0.001 : 1;
    for (const { data } of strokes) if (data) for (const p of data) ymax = Math.max(ymax, p.r);
    if (errorPlot) {
      const magnitude = 10 ** Math.floor(Math.log10(ymax));
      ymax = Math.ceil(ymax / magnitude) * magnitude;
    } else ymax = 2 * Math.ceil(ymax / 2);
    const x0 = errorPlot ? 47 : left;
    const X = (i) => x0 + (i / end) * (right - x0),
      Y = (y) => bottom - (y / ymax) * (bottom - top);
    const color = (sel) => getComputedStyle($(sel)).color;
    ctx.lineWidth = 1;
    ctx.font = '11px system-ui,sans-serif';
    ctx.fillStyle = color('.legend');
    ctx.strokeStyle = getComputedStyle($('#comparison')).borderTopColor;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const value of [0, ymax / 2, ymax]) {
      ctx.fillText(+value.toPrecision(4), x0 - 7, Y(value));
      ctx.beginPath();
      ctx.moveTo(x0, Y(value));
      ctx.lineTo(right, Y(value));
      ctx.stroke();
    }
    ctx.textAlign = 'center';
    for (const i of [0, 100, 200, 300, 400])
      ctx.fillText(i === 400 ? '40 fs' : i / 10, X(i) - (i === 400 ? 5 : 0), bottom + 13);
    ctx.beginPath();
    ctx.moveTo(X(frame), top);
    ctx.lineTo(X(frame), bottom);
    ctx.strokeStyle = color('.legend');
    ctx.globalAlpha = 0.5;
    ctx.stroke();
    ctx.globalAlpha = 1;
    for (const { data, c, pattern } of strokes) {
      if (!data) continue;
      ctx.beginPath();
      ctx.strokeStyle = color(c);
      ctx.lineWidth = pattern.length ? 1.7 : 2.8;
      ctx.setLineDash(pattern);
      data.forEach((p, i) => ctx.lineTo(X(i), Y(p.r)));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(X(frame), Y(data[frame].r), 3.6, 0, Math.PI * 2);
      ctx.fillStyle = color(c);
      ctx.fill();
    }
  }
  function chartIndex(e) {
    const r = chart.getBoundingClientRect();
    const x0 = errorPlot ? 47 : 28;
    return Math.max(
      0,
      Math.min(end, Math.round(((e.clientX - r.left - x0) / (r.width - x0 - 14)) * end)),
    );
  }
  function csv(track) {
    const rows = [
      [
        'time_fs',
        'predicted_r_A',
        'simulated_r_A',
        'mean_position_error_A',
        'relative_energy_eV',
        'bath_loss_eV',
        'wall_hits',
        'strength',
        'damping_per_fs',
        'h1_x_A',
        'h1_y_A',
        'h1_z_A',
        'h2_x_A',
        'h2_y_A',
        'h2_z_A',
      ],
    ];
    const { strength, damping } = track.source.rules;
    track.run.points.forEach((f, i) =>
      rows.push(
        [
          f.t,
          track.forecast?.points[i]?.r,
          f.r,
          track.comparison?.errors[i],
          f.energy,
          f.heat,
          f.hits,
          strength,
          damping,
          f.p.x,
          f.p.y,
          f.p.z,
          f.q.x,
          f.q.y,
          f.q.z,
        ].map((v) => (v == null ? '' : v.toFixed(7))),
      ),
    );
    return rows.map((row) => row.join(',')).join('\r\n') + '\r\n';
  }
  function download(track) {
    const url = URL.createObjectURL(new Blob([csv(track)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download =
      'world-lab-' + (caseName(track.source) || 'custom') + '-' + track.run.result + '.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }
  return {
    prepare,
    verify,
    stamp,
    controls,
    refresh,
    plot,
    togglePlot,
    chartIndex,
    download,
    plain,
  };
})();
