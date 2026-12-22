// Pure execution. No DOM, disk writes, network or implicit calls to a language model.
const WorkflowLab = (() => {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const H = node ? require('../src/hydrogen.js') : Hydrogen;
  const W = node ? require('../src/weights.js') : HydrogenWeights;
  const S = node ? require('./domain.js') : LabSpec;
  const { titles } = H;
  const fields = {
    barrier: '第一块平面的作用',
    speed: '第一颗原子的 X 初速度',
    strength: '相互作用强度',
    damping: '环境耗散',
  };
  const units = { barrier: '', speed: ' Å/fs', strength: ' ×', damping: ' fs⁻¹' };
  const nist = 'https://webbook.nist.gov/cgi/cbook.cgi?ID=C1333740&Mask=1000#Diatomic';
  const fmt = (x, n = 3) => Number(x).toFixed(n);
  const display = (key, val) =>
    key === 'barrier' ? (val ? '隔离' : '穿透') : String(val) + units[key];
  const { snapshot } = S;
  const engine = 'pair-v0.3/1';
  function location(scene) {
    const src = snapshot(scene);
    const n = src.a.length - 2;
    const d = Math.hypot(...['x', 'y', 'z'].map((k) => src.a[0][k] - src.a[1][k]));
    const parts = src.a.slice(0, 2).filter((h) => h.parts?.length).length;
    return {
      distance: d,
      planes: n,
      custom: parts,
      description:
        '初始核间距 ' +
        fmt(d) +
        ' Å，' +
        (n === 0
          ? '无平面'
          : n + ' 块平面，第一块' + display('barrier', S.controls(scene).barrier)),
    };
  }
  const describe = (x) => ({
    result: x.result,
    closest: x.closest,
    closestTime: x.closestTime,
    endDistance: x.points.at(-1).r,
    endEnergy: x.points.at(-1).energy,
    hits: x.points.at(-1).hits,
    distanceA: x.points.map((p) => p.r),
  });
  function predict(scene) {
    const model = H.predict(snapshot(scene), W);
    return { model: W.name, intervalFs: H.STEP, steps: H.FRAMES, ...describe(model) };
  }
  function compareReality(run, scene) {
    const card = {
      source: 'NIST Chemistry WebBook · SRD 69 · H₂ · X ¹Σg⁺',
      url: nist,
      dataRevision: 'nist-h2-x/1',
      state: 'unavailable',
      metric: 'ωₑ',
      unit: 'cm⁻¹',
      reference: 4401.21,
      calculated: null,
      delta: null,
      percent: null,
      worldShift: null,
      equilibrium: {
        state: 'calibration',
        reference: 0.74144,
        parameter: H.EQUILIBRIUM,
        unit: 'Å',
      },
    };
    if (run.result !== 'bound')
      return { ...card, reason: '原实验未取得持续束缚的 H₂ 样本，不能比较氢分子常数。' };
    // Relative coordinate has twice the single-atom acceleration. Compute the harmonic
    // limit of the isolated potential, not a frequency from the 40 fs damped trajectory.
    const dx = 1e-5,
      r = H.EQUILIBRIUM,
      a = H.referenceAcceleration;
    const c = 2.99792458e-5; // cm/fs
    const omega = Math.sqrt((a(r + dx) - a(r - dx)) / dx) / (2 * Math.PI * c);
    const calculated = omega * Math.sqrt(scene.strength);
    const altered = scene.strength !== 1,
      delta = calculated - card.reference;
    return {
      ...card,
      state: altered ? 'custom' : 'estimate',
      calculated,
      delta,
      percent: (100 * delta) / card.reference,
      worldShift: calculated - omega,
      reason: altered
        ? '相互作用已修改。仅比较假设世界与现实基准，偏差不作精度评分。'
        : '取孤立、无耗散、小振幅极限，比较势能曲线的局部曲率与光谱常数。未核实拟合独立性，不作精度认证。',
    };
  }
  function judge(run, predicted, threshold) {
    const { mae, peak, errors } = H.compare(predicted, run);
    const i = errors.findIndex((x) => x >= threshold);
    return {
      mae,
      peak,
      threshold,
      firstFs: i < 0 ? null : run.points[i].t,
      agreement: run.result === predicted.result,
    };
  }
  function localAdvice(focus, r) {
    const s = S.controls(r.workflow.scene),
      state = r.simulate.result;
    const note = (hypothesis, evidence, nextTest) => ({ hypothesis, evidence, nextTest });
    if (focus === 'accuracy') {
      const v = r.verify;
      if (r.isolated)
        return note(
          '预测和模拟共用隔离规则，轨迹接近可能只反映相同的反射几何。',
          ['simulate', 'verify'],
          '把隔开两核的平面改为穿透，保持原速度，再核对相互作用下的误差。',
        );
      return note(
        (v.firstFs === null
          ? '误差未达到选定阈值。'
          : '首次达到阈值的时间是 ' + fmt(v.firstFs, 1) + ' fs。') +
          '径向加速度拟合与积分步长都可能影响位置偏差。',
        ['predict', 'simulate', 'verify'],
        '只改变初速度，比较误差峰值是否随最近接距离变化。要分离步长影响，还需等步长复算。',
      );
    }
    if (focus === 'change') {
      const t = r.change;
      const effect =
        t.result === state
          ? '在这两个取值下结局相同，仍需比较轨迹。'
          : '在这两个取值下结局发生了改变，尚不能据此确定转变阈值。';
      return note(
        '只改变' + fields[t.field] + '。' + effect,
        ['simulate', 'change'],
        t.field === 'barrier'
          ? '固定初速度，在另一组耗散条件下重做隔离和穿透对照。'
          : '保持其余输入不变，再试中间值 ' +
              display(t.field, Number(((t.from + t.to) / 2).toFixed(5))) +
              '。',
      );
    }
    if (focus === 'reality' && r.reality.state !== 'unavailable') {
      return note(
        '谐振常数取决于势阱曲率和质量。当前双体近似与光谱参考存在差值，仅凭此差值无法确定唯一原因。',
        ['simulate', 'reality'],
        s.strength === 1
          ? '只改变相互作用强度，检查小振幅估计的变化。不能把用于调参的参考再次当作独立验证。'
          : '将强度恢复为 1，分开观察规则改动和默认近似各自引入的偏差。',
      );
    }
    const evidence = focus === 'reality' ? ['simulate', 'reality'] : ['simulate'];
    if (r.isolated)
      return note(
        '隔离平面阻断了跨面相互作用。两颗原子无法在这组边界下形成束缚。',
        evidence,
        '将隔开两核的平面切换到穿透，再测最近核间距。',
      );
    if (state === 'bound')
      return note(
        '末段的间距和相对能量满足束缚判据。环境耗散可能帮助带走了相对运动能量。',
        evidence,
        s.damping > 0
          ? '保持初态不变，令耗散为 0，再看是否持续束缚。'
          : '只提高入射速度，再检查束缚是否维持。',
      );
    if (state === 'scattered')
      return note(
        '两颗原子曾经接近，末帧相对能量为正，随后分离。一次相遇不足以证明持续束缚。',
        evidence,
        '只降低入射速度，比较末段相对能量。',
      );
    return note(
      '观察窗内没有满足持续束缚的全部证据。',
      evidence,
      '先核对两颗原子是否相向运动，再调整第一颗原子的初速度。',
    );
  }
  function digest(r, style) {
    const s = S.controls(r.workflow.scene),
      a = r.simulate;
    const facts = r.observations.map((x) => x.text);
    const header =
      location(r.workflow.scene).description +
      '，H₁ 的 X 初速度 ' +
      display('speed', s.speed) +
      '，强度 ' +
      s.strength +
      '，耗散 ' +
      display('damping', s.damping) +
      '。';
    const limits = ['结论限于 40 fs 的简化双体模型。'];
    if (r.reality) limits.push(r.reality.reason);
    if (r.predict) limits.push('模型的训练数据来自模拟器，位置误差只针对同初态的数值模拟。');
    return {
      title: r.workflow.question,
      conclusion: '在本次设定下，模拟结果为「' + titles[a.result] + '」。',
      conditions: header,
      evidence:
        style === 'audit' ? facts : facts.filter((_, i) => r.observations[i].step !== 'predict'),
      hypothesis: r.analyze?.hypothesis || null,
      nextTest: r.analyze?.nextTest || null,
      limits,
    };
  }
  function run(input) {
    const f = structuredClone(input);
    const issues = S.problems(f);
    if (issues.length) throw new RangeError(issues.join(' · '));
    const src = snapshot(f.scene);
    const r = {
      format: 'world-lab/report-1',
      engine,
      workflow: f,
      intervalFs: H.STEP,
      steps: H.FRAMES,
      trace: [],
      observations: [],
    };
    let model, actual;
    for (const s of f.steps) {
      const k = s.kind;
      const observe = (text) => r.observations.push({ step: k, text });
      if (k === 'predict') {
        model = H.predict(src, W);
        r.predict = { model: W.name, ...describe(model) };
        observe(
          W.name +
            ' 预测「' +
            titles[model.result] +
            '」，最近核间距 ' +
            fmt(model.closest) +
            ' Å。',
        );
      } else if (k === 'simulate') {
        actual = H.simulate(src);
        r.simulate = describe(actual);
        r.isolated = actual.isolated;
        observe(
          '独立模拟为「' +
            titles[actual.result] +
            '」，最近核间距 ' +
            fmt(actual.closest) +
            ' Å，末帧相对能量 ' +
            fmt(r.simulate.endEnergy) +
            ' eV。',
        );
      } else if (k === 'verify') {
        r.verify = judge(actual, model, s.threshold);
        observe(
          '401 帧、两个原子的平均位置误差为 ' +
            fmt(r.verify.mae, 5) +
            ' Å，峰值 ' +
            fmt(r.verify.peak, 5) +
            ' Å。',
        );
      } else if (k === 'change') {
        const before = S.controls(f.scene)[s.field];
        const other = H.simulate(snapshot(S.change(f.scene, s.field, s.value)));
        r.change = { field: s.field, from: before, to: s.value, ...describe(other) };
        observe(
          fields[s.field] +
            '从' +
            display(s.field, before) +
            '改为' +
            display(s.field, s.value) +
            '，对照模拟为「' +
            titles[other.result] +
            '」。',
        );
      } else if (k === 'reality') {
        const x = (r.reality = compareReality(actual, S.controls(f.scene)));
        observe(
          x.calculated === null
            ? x.reason
            : (x.state === 'custom' ? '自定义世界' : '模型') +
                '的小振幅估计为 ' +
                fmt(x.calculated, 2) +
                ' cm⁻¹，NIST 参考值 ' +
                x.reference +
                ' cm⁻¹，相对差 ' +
                fmt(x.percent, 2) +
                '%。平衡核间距是校准输入。',
        );
      } else if (k === 'analyze') {
        const skipped =
          (s.when === 'bound' && actual.result !== 'bound') ||
          (s.when === 'unbound' && !['scattered', 'barrier', 'missed'].includes(actual.result));
        if (skipped) {
          r.trace.push({ step: k, state: 'skipped' });
          continue;
        }
        r.analyze = localAdvice(s.focus, r);
        r.adviceRequest = {
          task: 'hypothesize',
          question: f.question,
          scene: S.controls(f.scene),
          focus: s.focus,
          observations: structuredClone(r.observations),
        };
      } else if (k === 'summary') r.summary = digest(r, s.style);
      r.trace.push({ step: k, state: 'done' });
    }
    return r;
  }
  // Optional integration port. The caller supplies a trusted provider. A model note
  // remains separate, never overwrites measurements and cannot trigger another run.
  async function requestAdvice(report, provider, signal) {
    const packet = report.adviceRequest;
    if (!packet || S.check(S.noteRequest, packet)) throw new RangeError('缺少可发送的分析输入');
    signal?.throwIfAborted();
    const reply = await provider(structuredClone(packet), signal);
    signal?.throwIfAborted();
    const err = S.check(S.advice, reply);
    if (err || reply.evidence.some((key) => !packet.observations.some((obs) => obs.step === key)))
      throw new RangeError('AI 建议缺少有效的证据引用');
    return structuredClone(reply);
  }
  return { run, predict, requestAdvice, titles, fields, units, display, nist, engine, location };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = WorkflowLab;
