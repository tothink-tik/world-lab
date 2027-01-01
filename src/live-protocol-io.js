'use strict';
const LiveProtocolIO = (() => {
  const node = typeof module === 'object' && module.exports;
  const A = node ? require('./live-protocol') : LiveProtocol;
  const S = node ? require('./live-search') : LiveSearch;
  const B = node ? require('./live-builder') : LiveBuilder;
  const CSV = node ? require('./research-csv') : ResearchCSV;
  const N = node ? require('./live-notebook') : LiveNotebook;
  const fmt = (x) => (Number.isFinite(x) ? String(+x.toPrecision(7)) : '缺测');
  const text = (s) =>
    String(s)
      .replace(/[\x00-\x1f|<>[\]#*_\\]/g, ' ')
      .trim();
  const status = {
    passed: '通过',
    blocked: '受阻',
    skipped: '未执行',
    pending: '待执行',
    running: '进行中',
  };
  const label = {
    wire: '改接仪表',
    sample: '调整采样',
    addGate: '安装光电门',
    addProbe: '安装探针',
    alignGate: '对准光电门',
    alignProbe: '对准探针',
    addPlane: '安装平面',
    supplement: '补齐投料',
    addPull: '安装拉伸器',
    cooling: '恢复耗散',
    heater: '安装热源',
    extend: '延长观察',
    exhausted: '未达标',
    optimized: '条件优化',
    adjust: '分析偏差',
    blocked: '受阻',
    accepted: '验证通过',
  };
  Object.assign(label, {
    powerOff: '关闭热源',
    isolate: '隔热',
    electricOff: '关闭电场',
    magneticOff: '关闭磁场',
    feed: '修正投料位置',
  });
  function stability(s) {
    const r = s.selected || s.last || s.original;
    const series = r?.stability;
    if (!series) return [];
    return series.channels.map((c) => {
      const m = r.readings[c.key];
      return (
        m.trace[0] +
        ' · ' +
        (series.samples - c.failed) +
        ' / ' +
        series.samples +
        ' 个采样点通过，最大可测偏差 ' +
        fmt(c.peak) +
        ' ' +
        m.unit +
        (c.first ? '，第 ' + c.first.index + ' 步首次偏离或缺测' : '')
      );
    });
  }
  function rows(s) {
    const last = s.selected || s.last || s.original;
    if (!last) return [];
    const first = s.original || last;
    return Object.entries(last.readings).map(([key, v]) => {
      const goals = (s.goals || []).filter((g) => g.key === key);
      const drift = last.stability?.channels.find((c) => c.key === key && c.failed);
      return {
        key,
        name: v.trace[0],
        unit: v.unit,
        initial: first.readings[key]?.value ?? null,
        final: v.value,
        target:
          goals
            .map((g) =>
              S.isExtreme(g)
                ? S.ops[g.op]
                : S.ops[g.op] +
                  ' ' +
                  fmt(g.value) +
                  (g.op === 'target' ? ' ± ' + fmt(g.tolerance) : ''),
            )
            .join('，') || '记录',
        pass:
          !drift &&
          (goals.length ? S.assess(goals, last.readings).feasible : Number.isFinite(v.value)),
        reason: drift ? '保持区间未通过' : v.reason,
      };
    });
  }
  const searches = (s) => [...(s.previousSearches || []), ...(s.search ? [s.search] : [])];
  const trials = (s) => searches(s).reduce((sum, attempt) => sum + attempt.rows.length, 0);
  function report(r) {
    const out = [
      '# 世界实验室 · 多阶段实验报告',
      '',
      r.verified
        ? '各阶段满足给定观测要求，且从第零步连续复算一致。'
        : '未完成全部阶段。未通过的状态没有传给后续阶段。',
      '',
      '## 问题',
      '',
      text(r.question),
      '',
      r.strategy +
        '。完成 ' +
        r.resolved +
        ' / ' +
        r.stages.length +
        ' 段。搜索与核对共积分 ' +
        r.frames +
        ' 步，另作整页连续复算。',
      '',
    ];
    for (const s of r.stages) {
      out.push(
        '## ' + s.index + ' · ' + s.title + ' · ' + status[s.status],
        '',
        text(s.text),
        '',
        s.why,
        '',
      );
      for (const t of s.notes || []) out.push('- ' + text(t));
      if (s.start)
        out.push(
          '- 全程第 ' +
            s.start.frame +
            ' 到 ' +
            s.terminal.frame +
            ' 步，阶段时长 ' +
            fmt(s.selected.steps * s.selected.dt) +
            ' ' +
            s.terminal.unit,
        );
      if (s.reason) out.push('- ' + text(s.reason));
      for (const line of stability(s)) out.push('- ' + text(line));
      out.push('');
      for (const attempt of s.rounds) {
        out.push('### 第 ' + attempt.round + ' 轮 · ' + label[attempt.status], '');
        if (attempt.cause) out.push(text(attempt.cause), '');
        for (const row of [...attempt.evidence, ...attempt.edits]) out.push('- ' + text(row));
        if (attempt.reason) out.push('- ' + text(attempt.reason));
        out.push('');
      }
      if (rows(s).length) {
        out.push(
          '| 观测 | 单位 | 目标 | 首次实算 | 末次所选 | 核对 |',
          '| --- | --- | --- | --- | --- | --- |',
        );
        for (const line of rows(s))
          out.push(
            '| ' +
              [
                line.name,
                line.unit,
                line.target,
                fmt(line.initial),
                fmt(line.final),
                line.pass ? '符合' : line.reason || '未达',
              ]
                .map(text)
                .join(' | ') +
              ' |',
          );
        out.push('');
      }
      for (const search of searches(s)) {
        const model = search.rows.filter((x) => x.forecast).length;
        out.push(
          '观察上限 ' +
            search.steps +
            ' 步，试算 ' +
            search.rows.length +
            ' 组。' +
            model +
            ' 组有模型预估。' +
            (search.winner && search.feasible
              ? '所选第 ' + search.winner + ' 组。'
              : '未取得符合条件的读数。'),
          '',
        );
        for (const x of search.effects) {
          const effect = x.impacts.slice().sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))[0];
          if (effect)
            out.push(
              '- 单变量试算 ' +
                x.key +
                '。将 ' +
                fmt(x.base) +
                ' 调为 ' +
                fmt(effect.input) +
                '，' +
                effect.key +
                ' 从 ' +
                fmt(effect.before) +
                ' 变为 ' +
                fmt(effect.after),
            );
        }
      }
      if (s.controls?.length)
        out.push('', '### 逐项撤回复验', '', ...withdrawals(s).map((e) => '- ' + text(e)), '');
      const sample = s.selected || s.last || s.original;
      if (sample) {
        for (const t of [
          ...sample.audit.checks,
          ...sample.audit.warnings,
          ...B.bench.eventNotes(sample.audit),
        ])
          out.push('- ' + text(t));
        for (const t of sample.audit.analytic)
          out.push(
            '- ' +
              t.method +
              '，解析值 ' +
              fmt(t.expected) +
              '，实算 ' +
              fmt(t.actual) +
              '，绝对差 ' +
              fmt(t.error),
          );
        if (sample.audit.peakHeatError != null)
          out.push('- 热收支最大绝对残差 ' + fmt(sample.audit.peakHeatError) + ' J');
        if (
          sample.audit.peakForceError != null &&
          sample.audit.initialCounts &&
          !sample.audit.finalCounts
        )
          out.push('- 受力核对最大残差 ' + fmt(sample.audit.peakForceError) + ' N');
        for (const e of sample.events.slice(0, 16))
          out.push('- 全程第 ' + e.frame + ' 步，' + text(e.text));
      }
      out.push('');
    }
    out.push(
      '## 适用范围',
      '',
      '模型提出候选，模拟器计算读数。只在声明的参数范围内搜索。缺测保持为空。搜索失败只说明本次未找到条件，有独立物理上界的例外。',
      '',
      '粒子采用有效质量，成键采用 H、C、N、O 近似力场。分子式和连通性不能区分全部异构体。热浴使用集中热容近似。复算一致不能证明现实材料或反应速率的准确性。',
      '',
    );
    return out.join('\n');
  }
  function csv(r) {
    const lines = [
      [
        '阶段',
        '实验',
        '类型',
        '轮次',
        '阶段起点',
        '步',
        '观测量',
        '单位',
        '预估',
        '模拟',
        '状态',
        '原因',
        '拟合组数',
        '变量',
      ],
    ];
    for (const s of r.stages) {
      for (const e of s.rounds)
        lines.push([
          s.index,
          s.title,
          '诊断',
          e.round,
          s.from,
          '',
          '',
          '',
          '',
          '',
          label[e.status],
          [e.cause, ...e.evidence, e.reason].filter(Boolean).join(' · '),
          '',
          e.edits.join(' · '),
        ]);
      for (const e of s.controls || [])
        for (const v of rows(s))
          lines.push([
            s.index,
            s.title,
            '撤回复验',
            '',
            s.from,
            '',
            v.key,
            v.unit,
            '',
            e.values[v.key],
            e.valid ? (e.passed ? '仍满足' : '未达') : '不可测',
            e.reason,
            '',
            e.title,
          ]);
      for (const batch of searches(s))
        for (const row of batch.rows)
          for (const line of rows(s)) {
            lines.push([
              s.index,
              s.title,
              '试算',
              row.index,
              s.from,
              '',
              line.key,
              line.unit,
              row.forecast?.[line.key],
              row.measured[line.key],
              row.feasible ? '符合' : '未达',
              row.reason,
              row.training,
              'steps=' +
                batch.steps +
                ' ' +
                s.variables.map((v, i) => v.key + '=' + row.params[i]).join(' '),
            ]);
          }
      for (const [k, run] of [
        ['首次', s.original],
        ['所选', s.selected || s.last],
      ])
        if (run) {
          for (const [name, reading] of Object.entries(run.readings)) {
            reading.samples.forEach((v, index) =>
              lines.push([
                s.index,
                s.title,
                k,
                '',
                s.from,
                s.from + index,
                name,
                reading.unit,
                '',
                v,
                v == null ? '缺测' : '采样',
                v == null && index === run.steps ? reading.reason : '',
                '',
                '',
              ]),
            );
          }
        }
    }
    return CSV.serialize(lines);
  }
  // Imported study files supply a question and controls only. Cached reports,
  // even internally consistent ones, can never be used to skip integration.
  function input(question, policy) {
    const draft = A.plan(question, policy);
    const { align, hardware, repair, repairLimit } = draft.policy;
    return {
      format: 'world-lab/protocol-input-1',
      question,
      policy: { align, hardware, repair, repairLimit },
    };
  }
  function read(raw) {
    if (typeof raw !== 'string' || raw.length > 12000000) throw Error('实验文件过大');
    const result = JSON.parse(raw);
    const q = result?.format === 'world-lab/protocol-result-1' ? result.input : result;
    if (
      q?.format !== 'world-lab/protocol-input-1' ||
      Object.keys(q).sort().join(',') !== 'format,policy,question'
    )
      throw Error('请选择多阶段实验条件或试算文件');
    return input(q.question, q.policy);
  }
  function packet(r) {
    return {
      format: 'world-lab/protocol-result-1',
      input: input(r.question, {
        align: r.policy.align,
        hardware: r.policy.hardware,
        repair: r.policy.repair,
        repairLimit: r.policy.repairLimit,
      }),
      result: r,
    };
  }
  function scene(r) {
    if (!r.page || !r.verified) throw Error('需要先通过全部阶段和连续复算');
    return { version: N.version, page: N.validate(structuredClone(r.page)) };
  }
  function withdrawals(s) {
    const lines = rows(s);
    return (s.controls || []).map((e) => {
      const changed = lines.filter((v) => v.final !== e.values[v.key]);
      const evidence = changed
        .slice(0, 4)
        .map((v) => v.name + ' ' + fmt(v.final) + ' → ' + fmt(e.values[v.key]) + ' ' + v.unit)
        .join('，');
      return (
        e.title +
        ' · ' +
        (e.valid
          ? (e.passed ? '仍满足' : '未达标') + (evidence ? ' · ' + evidence : '')
          : '未通过校验 · ' + e.reason)
      );
    });
  }
  return {
    fmt,
    status,
    label,
    rows,
    report,
    csv,
    packet,
    scene,
    input,
    read,
    withdrawals,
    searches,
    trials,
    stability,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveProtocolIO;
