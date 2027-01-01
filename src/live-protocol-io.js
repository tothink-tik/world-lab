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
    backtrack: '回溯复算',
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
  const attempts = (r) =>
    r.stages.reduce((sum, s) => sum + trials(s), 0) +
    (r.backtracks || []).reduce((sum, t) => sum + t.rows.length, 0) +
    (r.replan?.spent || 0) +
    (r.probe ? (r.probe.failed ? 1 : 2) : 0);
  function comparison(cold, warm) {
    const describe = (r) => ({
      trials: attempts(r),
      frames: r.frames,
      verified: r.verified,
      stages: r.resolved,
    });
    return {
      cold: describe(cold),
      warm: describe(warm),
      sameQuestion: cold.question === warm.question,
      comparable: cold.question === warm.question && cold.verified && warm.verified,
      assisted: !!(
        warm.learning.proposals.length ||
        warm.learning.transfers?.length ||
        warm.replan?.transfers?.length
      ),
    };
  }
  function describeComparison(pair) {
    const c = pair.cold,
      w = pair.warm;
    return (
      '同题对照 · 独立试算 ' +
      c.trials +
      ' 组 / ' +
      c.frames +
      ' 步，参考历史 ' +
      w.trials +
      ' 组 / ' +
      w.frames +
      ' 步。' +
      (!pair.assisted
        ? '没有可用的历史提议。'
        : pair.comparable
          ? '两组均通过复算。'
          : '有分支未通过，不能比较提速。')
    );
  }
  function describeTransfer(t) {
    const results = Object.keys(t.forecast || {}).map(
      (k) =>
        (t.channels?.[k]?.name || k) +
        ' 预估 ' +
        fmt(t.forecast[k]) +
        '，实算 ' +
        fmt(t.measured[k]) +
        ' ' +
        (t.channels?.[k]?.unit || ''),
    );
    return (
      '第 ' +
      t.stage +
      ' 段 · 采用 ' +
      t.samples +
      ' 组历史响应拟合。' +
      (results.join('，') || '未取得有效读数') +
      (t.verified ? '。本组达标。' : '。未达标，保留实算偏差。')
    );
  }
  const transfers = (r) =>
    [...(r.replan?.transfers || []), ...(r.learning?.transfers || [])].flatMap((t) =>
      t.other ? [t, t.other] : [t],
    );
  const inputs = (v) =>
    v.controls
      ? v.controls
          .map((c) => '第 ' + c.stage + ' 段 ' + c.name + ' ' + fmt(c.input) + ' ' + v.axisUnit)
          .join('，')
      : fmt(v.input) + ' ' + v.axisUnit;
  const sourceCount = (v) =>
    [...new Map(v.sources.map((s) => [s.id, s.rows])).values()].reduce((a, b) => a + b, 0);
  const fitLine = (v) =>
    v.law
      ? '来源 ' +
        v.law.points +
        ' 个时间间隔 · 同一载荷下线性估计 ' +
        fmt(v.law.linear) +
        ' Å，受力模型 ' +
        fmt(v.forecast) +
        ' Å'
      : '';
  const adjustedLine = (v) =>
    v.refit
      ? '用目标装置 ' +
        v.refit.drives +
        ' 条实算轨迹重新拟合，载荷 ' +
        fmt(v.refit.input) +
        ' ' +
        v.axisUnit +
        '，重估 ' +
        fmt(v.refit.forecast) +
        ' Å，实算 ' +
        fmt(v.refit.observed) +
        ' Å。'
      : '';
  function transferLines(v) {
    const result = [
      '第 ' + v.stage + ' 段 · ' + v.method + ' · ' + v.destination,
      ...v.sources.map(
        (s) =>
          '来源 ' +
          s.source +
          ' · ' +
          s.rows +
          ' 组 · 拟合斜率 ' +
          fmt(s.gain) +
          ' · 占比 ' +
          fmt(s.weight * 100) +
          '%',
      ),
      '变化项 · ' + (v.flags.join('、') || '装置参数') + '。历史提议 ' + inputs(v),
      v.channel +
        (v.fixed ? ' · 基线 ' + fmt(v.origin) : ' · 目标 ' + fmt(v.target)) +
        ' ' +
        v.unit +
        '，预测 ' +
        fmt(v.forecast) +
        '，实算 ' +
        fmt(v.observed) +
        '，偏差 ' +
        fmt(v.error) +
        ' ' +
        v.unit,
      v.reason,
    ];
    if (v.law)
      result.push(
        fitLine(v),
        '受力模型的吸引、排斥和耗散系数为 ' +
          v.law.coefficients.map((x) => fmt(x)).join('、') +
          '。来源拟合的无量纲均方根误差 ' +
          fmt(v.law.error) +
          '，目标基线最大偏移 ' +
          fmt(v.law.adjustment) +
          ' Å。预测器评估 ' +
          v.law.calls +
          ' 次。',
      );
    if (v.refit) result.push(adjustedLine(v));
    if (v.law?.baselineFit) {
      const b = v.law.baselineFit;
      result.push(
        '先验系数 ' +
          v.law.prior.map((x) => fmt(x)).join('、') +
          '。只用基线 ' +
          b.points +
          ' 个时间间隔微调，基线受力拟合误差从 ' +
          fmt(b.before) +
          ' 降到 ' +
          fmt(b.after) +
          '。',
      );
    }
    if (v.first)
      result.push(
        '第 ' + v.first.step + ' 步首次超出末值容差，偏差 ' + fmt(v.first.delta) + ' ' + v.unit,
      );
    if (v.response)
      result.push(
        '原始控制量 ' +
          fmt(v.originInput) +
          ' ' +
          v.axisUnit +
          '，基线读数 ' +
          fmt(v.origin) +
          ' ' +
          v.unit +
          '。每单位调节量的预测变化 ' +
          fmt(v.response.estimate) +
          '，实测变化 ' +
          fmt(v.response.actual),
      );
    if (v.worst)
      result.push(
        '观测段 ' +
          v.actual.length +
          ' 个时点 · 最大绝对偏差 ' +
          fmt(Math.abs(v.worst.delta)) +
          ' ' +
          v.unit +
          ' · 平均绝对偏差 ' +
          fmt(v.mean) +
          ' ' +
          v.unit,
      );
    if (v.correction)
      result.push(
        v.correction.text +
          (v.correction.observed != null
            ? ' 后续实算 ' + fmt(v.correction.observed) + ' ' + v.unit
            : ''),
      );
    return result;
  }
  function connectivity(r) {
    if (r.design?.domain !== 'molecule' || !r.verified) return '';
    const last = r.stages.at(-1).terminal;
    const events = r.stages
      .slice(1)
      .flatMap((s) => s.selected?.events || [])
      .filter((e) => /^断键/.test(e.text));
    const names = last.products.map((o) => o.formula).join(' + ');
    const change = events.length ? '第 ' + events[0].frame + ' 步断键。' : '';
    const outcome = last.bonds.length ? '末态仍有连接' : '末态原子已分离';
    return (
      change + outcome + ' · ' + names + (r.design.keep ? ' · 已核对加载和观测全程不断键' : '')
    );
  }
  function redesign(r) {
    const a = r.replan;
    return a
      ? '原装置 ' +
          a.previous +
          ' 在 ' +
          a.spent +
          ' 组内未达标，回到第 ' +
          a.from +
          ' 段改用' +
          a.replacement +
          '。保留目标 ' +
          a.goal +
          '，剩余预算 ' +
          a.remaining +
          ' 组。' +
          (a.verified ? '替代方案通过复算。' : '替代方案仍未通过。')
      : '';
  }
  function rewindLines(b) {
    const lines = ['原始原因 · ' + b.originalReason, ...b.evidence, ...b.edits];
    if (b.boundary) lines.push(...b.boundary.lines.map((t) => '调整后 · ' + t));
    for (const c of b.discarded || [])
      lines.push('取消第 ' + c.stage + ' 段的“' + c.title + '”仍然达标，保留原值。');
    for (const c of b.controls) {
      const changed =
        c.trail.at(-1)?.stage === b.failed && b.after
          ? Object.keys(b.after)
              .filter((k) => b.after[k] !== c.values[k])
              .map(
                (k) =>
                  (b.channels[k]?.name || k) +
                  ' ' +
                  fmt(b.after[k]) +
                  ' → ' +
                  fmt(c.values[k]) +
                  ' ' +
                  (b.channels[k]?.unit || ''),
              )
          : [];
      lines.push(
        '撤回第 ' +
          c.stage +
          ' 段的“' +
          c.title +
          '”后，' +
          (changed.length ? changed.join('，') + '。' : '') +
          (c.passed ? '仍能达标。' : '未通过。' + c.reason),
      );
    }
    return lines;
  }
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
    if (r.design)
      out.push('## 装置与约束', '', text(r.design.conditions.join(' · ')), text(r.design.goal), '');
    if (connectivity(r)) out.push(text(connectivity(r)), '');
    if (r.probe?.baseline)
      out.push(
        '## 定载预测复核',
        '',
        '基线 ' +
          fmt(r.probe.origin) +
          ' eV/Å 下的末间距为 ' +
          fmt(r.probe.baseline.value) +
          ' Å。测试拉力固定为 ' +
          fmt(r.probe.input) +
          ' eV/Å，不设置期望间距。复算状态与预测容差分别判断。',
        r.learning.transfers.length ? '' : '当前没有兼容的受力模型，仅列出读数。',
        '',
      );
    if (r.training) {
      const t = r.training;
      out.push(
        '## 隔离迁移对照',
        '',
        text(t.source.question),
        '',
        '来源共 ' +
          t.samples +
          ' 组数值样本，' +
          t.source.frames +
          ' 步试算。' +
          (t.source.verified ? '来源通过复算。' : '只使用来源中有效的观测。') +
          '两次目标实验相互隔离。独立组结果未进入学习库。',
        '',
      );
      for (const arm of ['source', 'cold']) {
        out.push('### ' + (arm === 'source' ? '来源实验' : '独立目标实验'), '');
        for (const s of t[arm].steps)
          out.push(
            '- ' +
              text(
                s.title +
                  ' · ' +
                  status[s.status] +
                  ' · ' +
                  s.readings.map((k) => k.name + ' ' + fmt(k.final) + ' ' + k.unit).join('，'),
              ),
          );
        out.push('');
      }
    }
    if (r.replan)
      out.push(
        '## 换装复验',
        '',
        text(redesign(r)),
        ...r.replan.evidence.map((x) => '- ' + text(x)),
        '',
      );
    if (r.learning) {
      const m = r.learning;
      out.push(
        '## 历史学习',
        '',
        m.enabled
          ? '运行前有 ' +
              m.before +
              ' 组，新增 ' +
              m.added +
              ' 组有效数值响应，历史提议 ' +
              (m.proposals.length + transfers(r).length) +
              ' 次。'
          : '本次独立运行，未读取历史样本。',
        '',
      );
      if (r.comparison) out.push(describeComparison(r.comparison), '');
      for (const hint of m.proposals) out.push('- ' + text(describeTransfer(hint)));
      out.push('');
    }
    if (transfers(r).length) {
      out.push('## 跨实验预测与偏差', '');
      for (const v of transfers(r)) out.push(...transferLines(v).map((x) => '- ' + text(x)), '');
    } else if (r.training) out.push('本题没有兼容的跨实验提议。保留实际试算结果。', '');
    for (const b of [...(r.replan ? [r.replan.prior] : []), ...(r.backtracks || [])]) {
      out.push(
        '## 从第 ' + b.failed + ' 段回溯到第 ' + b.from + ' 段',
        '',
        text(b.reason),
        '',
        ...rewindLines(b).map((t) => '- ' + text(t)),
        '',
      );
      if (b.rows.length) {
        out.push('| 组 | 提议来源 | 条件 | 后段实算 | 核对 |', '| --- | --- | --- | --- | --- |');
        for (const row of b.rows) {
          const x =
            row.params
              .map((v, j) => b.axes[j].name + ' ' + fmt(v) + ' ' + b.axes[j].unit)
              .join('，') || '装置修正';
          const y =
            Object.entries(row.measured)
              .map(([k, v]) => k + ' ' + fmt(v))
              .join('，') || '未到达';
          out.push(
            '| ' +
              [row.index, S.phases[row.phase] || '补料', x, y, row.feasible ? '通过' : row.reason]
                .map(text)
                .join(' | ') +
              ' |',
          );
        }
        out.push('');
      }
    }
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
    if (r.probe?.baseline)
      r.probe.baseline.samples.forEach((x, i) =>
        lines.push([
          3,
          '定载预测',
          '基线逐步读数',
          1,
          '',
          i,
          'distance',
          'Å',
          '',
          x,
          '基线',
          '',
          0,
          r.probe.origin + ' eV/Å',
        ]),
      );
    for (const h of transfers(r)) {
      const count = sourceCount(h);
      const conditions =
        h.sources.map((s) => s.source).join('，') + ' → ' + h.destination + ' · ' + inputs(h);
      lines.push([
        h.stage,
        h.destination,
        '跨实验预测',
        h.attempt,
        '',
        '',
        h.key,
        h.unit,
        h.forecast,
        h.observed,
        h.verified ? '符合' : '未达',
        h.reason,
        count,
        conditions,
      ]);
      if (h.law)
        lines.push([
          h.stage,
          h.destination,
          '同载荷线性估计',
          h.attempt,
          '',
          '',
          h.key,
          h.unit,
          h.law.linear,
          h.observed,
          '对照',
          fitLine(h),
          h.law.points,
          conditions,
        ]);
      if (h.refit)
        lines.push([
          h.stage,
          h.destination,
          '目标轨迹重拟合',
          h.attempt + 1,
          '',
          '',
          h.key,
          h.unit,
          h.refit.forecast,
          h.refit.observed,
          '实测校正',
          adjustedLine(h),
          h.refit.points,
          h.refit.input + ' ' + h.axisUnit,
        ]);
      if (h.law?.baselineFit)
        lines.push([
          h.stage,
          h.destination,
          '受力模型校准',
          h.attempt,
          '',
          '',
          'forceResidual',
          '无量纲',
          h.law.baselineFit.before,
          h.law.baselineFit.after,
          '基线',
          '均方根误差',
          h.law.baselineFit.points,
          h.law.coefficients.join(' '),
        ]);
      for (let i = 0; i < (h.actual?.length || 0); i++) {
        const delta = Number.isFinite(h.actual[i]) ? h.actual[i] - h.trace[i] : null;
        lines.push([
          h.stage,
          h.destination,
          '迁移逐步对照',
          h.attempt,
          '',
          i,
          h.key,
          h.unit,
          h.trace[i],
          h.actual[i],
          delta === null ? '缺测' : Math.abs(delta) > h.tolerance ? '超出末值容差' : '范围内',
          delta === null ? '' : fmt(delta),
          count,
          conditions,
        ]);
      }
      if (h.correction)
        lines.push([
          h.stage,
          h.destination,
          '迁移后校正',
          h.correction.retried,
          '',
          '',
          h.key,
          h.unit,
          h.target,
          h.correction.observed,
          h.correction.accepted ? '达标' : '未达',
          h.correction.text,
          '',
          h.correction.params.join(' '),
        ]);
      (h.finalTrace || []).forEach((y, i) =>
        lines.push([
          h.stage,
          h.destination,
          '校正后逐步复算',
          h.correction.retried,
          '',
          i,
          h.key,
          h.unit,
          h.trace[i],
          y,
          '复算',
          '',
          count,
          h.correction.params.join(' '),
        ]),
      );
    }
    if (r.training)
      for (const [key, name] of [
        ['source', '来源实验'],
        ['cold', '独立求解'],
      ]) {
        for (const s of r.training[key].steps)
          for (const reading of s.readings)
            lines.push([
              s.stage,
              s.title,
              name,
              '',
              '',
              '',
              reading.key,
              reading.unit,
              '',
              reading.final,
              status[s.status],
              s.reason,
              '',
              '',
            ]);
      }
    for (const t of [...(r.replan ? [r.replan.prior] : []), ...(r.backtracks || [])]) {
      for (const row of t.rows) {
        const params = row.params.map((v, j) => t.axes[j].key + '=' + v).join(' ');
        for (const phase of row.trail)
          for (const [key, v] of Object.entries(phase.measured)) {
            const unit = rows(r.stages[phase.stage - 1]).find((x) => x.key === key)?.unit || '';
            lines.push([
              phase.stage,
              '回溯到第 ' + t.from + ' 段',
              '回溯实算',
              row.index,
              phase.from,
              phase.to,
              key,
              unit,
              phase.stage === t.failed ? row.forecast?.[key] : '',
              v,
              phase.passed ? '通过' : '未达',
              row.reason,
              row.training,
              params || '调整投料',
            ]);
          }
        if (!row.trail.length)
          lines.push([
            row.where,
            '回溯',
            '回溯实算',
            row.index,
            '',
            '',
            '',
            '',
            '',
            '',
            '受阻',
            row.reason,
            row.training,
            params,
          ]);
      }
      for (const c of [...t.controls, ...(t.discarded || [])])
        for (const [k, v] of Object.entries(c.values)) {
          const unit =
            rows(r.stages[c.trail.at(-1)?.stage - 1] || {}).find((x) => x.key === k)?.unit || '';
          lines.push([
            c.stage,
            '回溯复核',
            '跨段撤回',
            '',
            '',
            '',
            k,
            unit,
            '',
            v,
            c.passed ? '仍满足' : '未达',
            c.reason,
            '',
            c.title,
          ]);
        }
    }
    for (const h of r.learning?.proposals || []) {
      for (const [k, pred] of Object.entries(h.forecast || {})) {
        const unit = rows(r.stages[h.stage - 1]).find((x) => x.key === k)?.unit || '';
        lines.push([
          h.stage,
          '历史学习',
          '历史响应提议',
          '',
          '',
          '',
          k,
          unit,
          pred,
          h.measured[k],
          h.verified ? '符合' : '未达',
          '',
          h.samples,
          h.params.join(' '),
        ]);
      }
    }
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
  function input(question, policy, source) {
    const draft = A.plan(question, policy);
    if (source !== undefined) A.plan(source, policy);
    const { align, hardware, repair, repairLimit, backtrack, branchBudget, learn, transfer } =
      draft.policy;
    return {
      format: source !== undefined ? 'world-lab/transfer-input-1' : 'world-lab/protocol-input-1',
      ...(source !== undefined && { source }),
      question,
      policy: {
        align,
        hardware,
        repair,
        repairLimit,
        ...(!backtrack && { backtrack }),
        ...(branchBudget !== 20 && { branchBudget }),
        ...(!learn && { learn }),
        ...(!transfer && { transfer }),
      },
    };
  }
  function read(raw) {
    if (typeof raw !== 'string' || raw.length > 12000000) throw Error('实验文件过大');
    const result = JSON.parse(raw);
    const q = result?.format === 'world-lab/protocol-result-1' ? result.input : result;
    if (
      q?.format === 'world-lab/transfer-input-1' &&
      typeof q.source === 'string' &&
      Object.keys(q).sort().join(',') === 'format,policy,question,source'
    )
      return input(q.question, q.policy, q.source);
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
      input: input(
        r.question,
        {
          align: r.policy.align,
          hardware: r.policy.hardware,
          repair: r.policy.repair,
          repairLimit: r.policy.repairLimit,
          backtrack: r.policy.backtrack,
          branchBudget: r.policy.branchBudget,
          learn: r.policy.learn,
          transfer: r.policy.transfer,
        },
        r.training?.source?.question,
      ),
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
    attempts,
    comparison,
    describeComparison,
    describeTransfer,
    transferLines,
    transfers,
    redesign,
    inputs,
    sourceCount,
    fitLine,
    adjustedLine,
    connectivity,
    rewindLines,
    stability,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveProtocolIO;
