'use strict';
const ResearchCSV = (() => {
  const { titles } =
    typeof module !== 'undefined' && module.exports ? require('../design/engine.js') : WorkflowLab;
  function trainingRows({ format, records }) {
    if (format !== 'world-lab/research-1' || !Array.isArray(records))
      throw new Error('请选择研究记录 JSON');
    const byId = new Map(records.map((r) => [r.id, r]));
    const rows = [
      [
        '批次 ID',
        '任务',
        '用途',
        '数据来源',
        '输入量',
        '输入单位',
        '输入',
        '目标量',
        '目标单位',
        '预测',
        '复验结果或参考值',
        '绝对误差',
        '分类命中',
      ],
    ];
    for (const r of records) {
      if (r.kind === 'inquiry') {
        const { spec, train, trace, findings } = r.result;
        const source = spec.mode === 'rule' ? '自设公式' : '给定样本';
        function append(j, role, origin, x, y, observed) {
          const f = spec.fields[j];
          rows.push([
            r.id,
            r.name,
            role,
            origin,
            spec.variable,
            spec.unit,
            x,
            f.label,
            f.unit,
            y ?? '',
            observed ?? '',
            y == null || observed == null ? '' : Math.abs(y - observed),
            '',
          ]);
        }
        train.forEach((p, i) =>
          p.y.forEach((v, j) => {
            const step = trace[i - 4];
            append(
              j,
              step ? '主动采样 ' + step.round : '初始拟合',
              source,
              p.x,
              step?.predicted[j],
              v,
            );
          }),
        );
        findings.forEach((f, j) => {
          append(
            j,
            '目标预测',
            f.observed == null ? '无复验值' : spec.mode === 'rule' ? '规则复算' : '留出样本',
            spec.x,
            f.predicted,
            f.observed,
          );
          if (f.reference)
            append(
              j,
              '现实对照',
              f.reference.name + ' / ' + f.reference.source,
              spec.x,
              f.predicted,
              f.reference.value,
            );
        });
        if (r.followup) {
          const { proposal, predicted, observed } = r.followup;
          append(proposal.field, '外部建议复验', source, proposal.x, predicted, observed);
        }
      } else if (r.kind === 'regression') {
        for (const [role, points] of [
          ['拟合', r.train],
          ['验证', r.validation],
        ]) {
          for (const p of points)
            rows.push([
              r.id,
              r.name,
              role,
              '公式采样',
              r.input,
              r.inputUnit,
              p.x,
              r.output,
              r.unit,
              p.predicted,
              p.y,
              p.absoluteError,
              '',
            ]);
        }
      } else if (r.kind === 'study') {
        const m = r.model;
        for (const [role, points] of [
          ['拟合', m.train],
          ['验证', m.validation],
        ]) {
          for (const p of points)
            rows.push([
              r.id,
              r.name,
              role,
              p.source === 'history' ? '历史模拟' : '扫描模拟',
              'H₁ 初速',
              'Å/fs',
              p.speed,
              '双氢结局',
              '',
              titles[p.prediction],
              titles[p.result],
              '',
              p.prediction ? (p.result === p.prediction ? '是' : '否') : '',
            ]);
        }
      } else if (r.kind === 'run' && r.extra) {
        const x = r.extra.query,
          actual = r.report.simulate.result;
        rows.push([
          r.extra.modelId,
          byId.get(r.extra.modelId)?.name,
          '独立复验',
          x.sample === 'train' ? '已参与训练' : '未参与训练',
          'H₁ 初速',
          'Å/fs',
          x.speed,
          '双氢结局',
          '',
          titles[x.result],
          titles[actual],
          '',
          x.result === actual ? '是' : '否',
        ]);
      } else if (r.prediction) {
        const q = r.prediction;
        rows.push([
          q.modelId,
          r.name,
          '单次推演',
          q.known ? '已参与训练' : '未参与训练',
          r.parameter.label,
          r.parameter.unit,
          r.parameter.value,
          r.metrics[0].label,
          q.unit,
          q.predicted,
          q.actual,
          q.absoluteError,
          '',
        ]);
      }
    }
    return rows;
  }
  function cell(x) {
    let t = String(x ?? '');
    if (typeof x !== 'number' && /^\s*[=+\-@]/.test(t)) t = "'" + t;
    return '"' + t.replace(/"/g, '""') + '"';
  }

  function serialize(rows) {
    return '\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
  }
  return { trainingRows, cell, serialize };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = ResearchCSV;
