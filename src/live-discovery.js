'use strict';
// Controlled experiments use copies. Measurements are projected to {x,y} before
// fitting. A holdout outcome is read only after every prediction has been frozen.
const LiveDiscovery = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const P = node ? require('./physics.js') : WorldPhysics;
  const L = node ? require('./learning.js') : ObservationLearning;
  const Q = node ? require('./inquiry.js') : Inquiry;
  const B = D.macro.body,
    dt = D.macro.dt;
  const version = 'world-lab/discovery-1';
  const tasks = {
    flight: {
      title: '质量与三轴重力',
      x: '各轴施力',
      unitX: 'N',
      y: 'Z 加速度',
      unitY: 'm/s²',
      range: [-6, 6],
      control:
        '单件同质量试样，零初速度。去掉空气、碰撞和连接，三个轴施加同一数值的外力，测 0.20 秒速度变化。',
    },
    impact: {
      title: '正碰回弹',
      x: '入射速率',
      unitX: 'm/s',
      y: '反弹速度',
      unitY: 'm/s',
      range: [0.4, 4],
      control:
        '保留试样与表面的接触参数，重力和风阻归零。表面置平，试样从正面接近，测碰后一帧速度。',
    },
    spring: {
      title: '弹簧刚度与原长',
      x: '两端间距',
      unitX: 'm',
      y: '静态拉力',
      unitY: 'N',
      range: [0.6, 3],
      control: '相同弹簧与两端，保持瞬时相对速度为 0。改变质心间距，读静态拉力，正拉负压。',
    },
    gas: {
      title: '气量与溶解平衡',
      x: '气相容积',
      unitX: 'L',
      y: '氢分压',
      unitY: 'kPa',
      range: [0.5, 3],
      control: '复制当前气样，保持温度、水量和总量。拆开负载，逐次改变容积并读取平衡压强。',
    },
    thermal: {
      title: 'H₂ 定压摩尔热容',
      x: '温度',
      unitX: 'K',
      y: '定压摩尔热容',
      unitY: 'J/(mol·K)',
      range: [250, 1600],
      control: '使用仓库内 NIST-JANAF H-050 在 0.1 MPa 下的氢气参考表，仅考察表内温度。',
    },
    table: {
      title: '自定义性质',
      x: '输入量',
      unitX: '1',
      y: '观测值',
      unitY: '1',
      control: '使用粘贴的数值对。指定的留出点不会进入拟合。请核对单位、测量条件和来源。',
    },
  };
  const stages = {
    plan: '确定范围与留出点',
    sample: '自主选点与采样',
    fit: '训练并筛选模型',
    test: '预测后再核对',
    report: '总结与建议',
  };
  const templates = {
    standard: ['plan', 'sample', 'fit', 'test', 'report'],
    refine: ['plan', 'sample', 'fit', 'sample', 'fit', 'test', 'report'],
    blank: [],
  };
  const clean = (s, fallback, max = 64) =>
    String(s ?? '')
      .trim()
      .replace(/[\x00-\x1f]/g, ' ')
      .slice(0, max) || fallback;
  const near = (a, b) => Math.abs(a - b) < 1e-10 * Math.max(1, Math.abs(a), Math.abs(b));
  const fmt = (a) => (Number.isFinite(a) ? String(+a.toPrecision(7)) : '—');
  const observations = (rows) => rows.map(({ x, y }) => ({ x, y }));
  function readTable(text, minimum = 2) {
    if (typeof text !== 'string' || text.length > 20000) throw Error('请粘贴两列数据');
    const list = [];
    for (const [i, line] of text.split(/\r?\n/).entries()) {
      if (!line.trim() || line.trim().startsWith('#')) continue;
      const fields = line.trim().split(/\s*[,，;；\t]\s*|\s+/);
      if (fields.length !== 2 || fields.some((x) => !x || !Number.isFinite(Number(x))))
        throw Error('第 ' + (i + 1) + ' 行应为一对数字');
      list.push({ x: +fields[0], y: +fields[1] });
    }
    return L.samples(list, minimum);
  }
  function subjects(w, kind) {
    if (kind === 'table' || kind === 'thermal') return [];
    if (kind === 'spring')
      return D.macro.coupling
        .pairs(w)
        .map(({ a, b }) => ({ id: a.id, peer: b.id, label: '弹簧 ' + a.id + ' ↔ ' + b.id }));
    if (kind === 'gas')
      return w.bodies
        .filter((o) => o.k === 'cell' && o.feed && o.amount > 0)
        .map((o) => ({ id: o.id, label: '气室 ' + o.id }));
    const solids = w.bodies.filter(B.body);
    if (kind === 'impact') {
      const walls = w.bodies.filter(
        (o) => ['plane', 'board'].includes(o.k) && o.solid === 'bounce',
      );
      return solids.flatMap((o) =>
        (walls.length ? walls : [null]).map((b) => ({
          id: o.id,
          peer: b?.id || 0,
          label: B.name(o) + ' × ' + (b ? B.name(b) : '理想弹性面'),
        })),
      );
    }
    return solids.map((o) => ({ id: o.id, label: B.name(o) }));
  }
  const hint = {
    flight: '请先添加宏观运动体',
    impact: '请先添加宏观运动体',
    spring: '请先在联动中连接弹簧',
    gas: '气室需要已取样的 H₂',
  };
  const ranges = { flight: [-1e4, 1e4], spring: [0.01, 100], impact: [0.1, 100], gas: [0.5, 60] };
  function describe(w, config) {
    const { kind, id, peer } = config;
    if (!Object.hasOwn(tasks, kind)) throw Error('请选择探究问题');
    const def = { ...tasks[kind], kind },
      choices = subjects(w, kind);
    const selected = choices.find(
      (p) => (id == null || p.id === id) && (peer == null || peer === p.peer),
    );
    if (!selected && hint[kind]) throw Error(hint[kind] + '，检查目标编号');
    let data;
    if (kind === 'table') {
      data = Array.isArray(config.data) ? L.samples(config.data) : readTable(config.data);
      if (data.length < 6) throw Error('自定义性质至少需要六个不同输入，以便独立留出');
      for (const k of ['title', 'x', 'y', 'unitX', 'unitY']) def[k] = clean(config[k], def[k], 32);
      def.source = clean(config.source, '用户数据 · 来源未核验', 180);
      def.range = [data[0].x, data.at(-1).x];
    } else if (kind === 'thermal') {
      data = Q.thermal.map(([x, y]) => ({ x, y }));
      def.source = Q.presets.thermal.source;
    } else {
      Object.assign(def, selected);
      def.source = '当前世界的独立模拟 · ' + selected.label;
      if (kind === 'gas') {
        const cell = D.byId(w, def.id);
        def.temperature = D.pneumatics.temperature(cell);
        def.water = cell.water;
      }
      if (kind === 'spring') {
        const d = P.norm(P.diff(D.byId(w, def.id), D.byId(w, def.peer)));
        const hi = Math.min(100, Math.max(0.3, d * 1.7));
        def.range = [Math.max(0.02, hi * 0.33), hi];
      }
    }
    if (config.range && !data) {
      const limits = ranges[kind];
      if (
        !Array.isArray(config.range) ||
        config.range.length !== 2 ||
        config.range.some((x) => !Number.isFinite(x) || x < limits[0] || x > limits[1]) ||
        config.range[1] - config.range[0] < 1e-5
      )
        throw Error('有效范围 ' + limits.join(' ～ ') + ' ' + def.unitX + '，起点需小于终点');
      def.range = config.range.slice();
    }
    return { def, data };
  }
  // A lab copy keeps constants that belong to the experiment. Only readings,
  // applied forces and the chosen coordinates are returned to the learner.
  function trial(w, def, x) {
    const body = D.byId(w, def.id);
    const z = D.blank();
    D.macro.enable(z);
    z.macro.gravity = 0;
    if (def.kind === 'gas') {
      const { amount, water, recipe, origin, temperature, custom } = body;
      const c = D.add(z, 'cell', {
        amount,
        water,
        recipe,
        origin,
        temperature,
        custom: !!custom,
        intake: false,
        volume: x,
        target: x,
      });
      // The original molecule belongs to a different page. Never let its ID
      // alias a new apparatus here; keep the measured provenance separately.
      c.feed = z.next++;
      c.sample = structuredClone(
        body.sample ?? { source: body.feed, frame: w.frame, components: [] },
      );
      c.sample.fromOtherPage = true;
      return { z, o: c };
    }
    const clone = (o, attrs = {}) => {
      const { k, massKg, mu, rest, cd, radius, width, height, length } = o;
      return D.add(z, k, {
        massKg,
        mu,
        rest,
        cd,
        ...(k === 'box'
          ? { width, height, length }
          : k === 'wheel'
            ? { width, radius }
            : { radius }),
        ...attrs,
      });
    };
    if (def.kind === 'flight') {
      z.macro = { ...w.macro, air: 0 };
      const o = clone(body, { fx: x, fy: x, fz: x });
      return { z, o };
    }
    if (def.kind === 'impact') {
      const o = clone(body, { vz: -x });
      const surface = D.byId(w, def.peer);
      o.z = B.dimensions(o)[2] + x * dt * 0.31;
      D.add(z, 'plane', {
        z: 0,
        ry: 0,
        mu: Math.min(1, surface?.mu ?? 0),
        rest: surface?.rest ?? 1,
      });
      return { z, o };
    }
    if (def.kind === 'spring') {
      const o = clone(body, { x: -x / 2, pin: true });
      const b = clone(D.byId(w, def.peer), { x: x / 2, pin: true });
      const spring = w.springs.find((s) => B.between(s, def.id, def.peer));
      D.macro.coupling.connect(z, o.id, b.id, spring);
      return { z, o };
    }
    throw Error('仅现场模拟可建立试验场景');
  }
  function observe(w, def, x, data) {
    if (data) {
      const row = data.find((r) => r.x === x);
      if (!row) throw Error('表格中没有这个输入');
      return { x, y: row.y };
    }
    const { z, o } = trial(w, def, x);
    const steps = def.kind === 'flight' ? 4 : 1;
    for (let i = 0; i < steps; i++) {
      D.step(z);
      if (z.solverLimited || z.eventLimit || z.stop)
        throw Error('试验超出数值预算，请缩小取值范围');
    }
    if (def.kind === 'flight')
      return {
        x,
        y: o.vz / (dt * steps),
        ax: o.vx / (dt * steps),
        ay: o.vy / (dt * steps),
        seconds: dt * steps,
        velocity: D.vel(o),
      };
    if (def.kind === 'impact') {
      const hit = z.events.find((e) => e.type === 'hit');
      if (!hit || o.vz < -1e-5) throw Error('本次未检测到正碰，请调整速度或接触尺寸');
      return { x, y: o.vz, seconds: hit.seconds };
    }
    const value = D.meter.read(z, {
      subject: o.id,
      channel: def.kind === 'gas' ? 'pressure' : 'load',
    });
    if (!Number.isFinite(value)) throw Error('当前仪器无法得到可用读数');
    return { x, y: value };
  }
  const limits = { steps: 14, n: 20, total: 48 };
  function plan(def, data, config) {
    const [lo, hi] = def.range;
    const x = (r) => +(lo + (hi - lo) * r).toPrecision(12);
    let hold;
    if (data) {
      const len = data.length;
      hold =
        def.kind === 'thermal'
          ? [450, 800, 1300]
          : len >= 10
            ? [data[Math.floor(0.27 * len)].x, data[Math.floor(0.73 * len)].x]
            : [data[Math.floor(0.56 * len)].x];
    } else hold = [0.173, 0.563, 0.847].map(x);
    if (config.holdout !== undefined) {
      if (
        !Array.isArray(config.holdout) ||
        config.holdout.length < 1 ||
        config.holdout.length > 12 ||
        config.holdout.some(
          (v, i, list) =>
            !Number.isFinite(v) ||
            v < lo ||
            v > hi ||
            list.slice(0, i).some((z) => near(z, v)) ||
            (data && !data.some((r) => r.x === v)),
        )
      )
        throw Error('留出点须在取值范围内且各不相同。表格任务须选择已有行');
      hold = config.holdout.slice();
    }
    const available = data ? data.map((r) => r.x) : Array.from({ length: 65 }, (_, i) => x(i / 64));
    const pool = available.filter((v) => !hold.some((u) => near(u, v)));
    if (pool.length < 4) throw Error('排除留出点后，训练输入不足四组');
    return { pool, hold };
  }
  function infer(def, fit, extra) {
    const c = fit.coefficients,
      kind = def.kind;
    if (!c) return {};
    if (kind === 'flight' && fit.kind === 'linear' && c.slope > 1e-10)
      return {
        massKg: 1 / c.slope,
        gx: extra.ax.coefficients.intercept,
        gy: extra.ay.coefficients.intercept,
        gravity: -c.intercept,
      };
    if (kind === 'impact' && ['linear', 'constant'].includes(fit.kind))
      return { restitution: c.slope };
    if (kind === 'spring' && fit.kind === 'linear' && c.slope > 0)
      return { stiffness: c.slope, length: -c.intercept / c.slope };
    if (kind === 'gas' && fit.kind === 'reciprocal' && c.slope > 0) {
      const v = c.intercept / c.slope;
      return {
        amount: 1000 / (D.gasConstants.R * def.temperature * c.slope),
        equivalentVolume: Math.abs(v) < 1e-12 ? 0 : v,
      };
    }
    return {};
  }
  const labels = {
    massKg: ['惯性质量', 'kg'],
    gravity: ['重力 −Z', 'm/s²'],
    gx: ['重力 X', 'm/s²'],
    gy: ['重力 Y', 'm/s²'],
    restitution: ['等效恢复系数', '1'],
    stiffness: ['弹簧刚度', 'N/m'],
    length: ['弹簧原长', 'm'],
    amount: ['气样总量', 'mmol'],
    equivalentVolume: ['溶解等效容积', 'L'],
  };
  function explain(r) {
    if (!r.fit) return ['尚未训练。下一步可以加入训练节点。'];
    const { fit, def, metrics } = r;
    const notes = [
      '在 ' +
        fit.n +
        ' 组训练观测中选择' +
        L.names[fit.kind] +
        '。训练集留一均方根误差为 ' +
        fmt(fit.cv) +
        ' ' +
        def.unitY +
        '。',
    ];
    for (const [k, v] of Object.entries(r.parameters))
      notes.push(labels[k][0] + ' ≈ ' + fmt(v) + ' ' + labels[k][1] + '。');
    if (metrics) {
      notes.push(
        '独立留出 ' +
          metrics.n +
          ' 组，平均绝对误差 ' +
          fmt(metrics.mae) +
          ' ' +
          def.unitY +
          '，最大绝对误差 ' +
          fmt(metrics.max) +
          ' ' +
          def.unitY +
          '。',
      );
      const worst = r.validation
        .slice()
        .sort((a, b) => Math.abs(b.residual) - Math.abs(a.residual))[0];
      if (metrics.max > 1e-6 * Math.max(1, ...r.training.map((u) => Math.abs(u.y))))
        notes.push(
          '偏差最大的输入是 ' +
            fmt(worst.x) +
            ' ' +
            def.unitX +
            '。建议在其两侧补测，并检查输入是否足以解释结果。',
        );
      else notes.push('所测区间内偏差很小。可在复制页只改变一个条件，使用冻结模型再预测。');
    } else notes.push('尚未用独立数据检验，不能据此判断泛化。');
    if (r.referenceMetrics)
      notes.push(
        '额外对照 ' +
          r.referenceMetrics.n +
          ' 组，平均绝对误差 ' +
          fmt(r.referenceMetrics.mae) +
          ' ' +
          def.unitY +
          '。请核对来源、单位和测量条件。',
      );
    if (r.reused)
      notes.push(
        '使用了 ' + r.reused + ' 条历史训练观测。若物体或规则已变，建议再做一次不带历史的对照。',
      );
    const limit = {
      flight: '只估计恒定施力下的自由运动。接触、空气和连接会使现场轨迹偏离预测。',
      spring: '静态测力不能确定动态阻尼。',
      impact: '测得的是接触组合的效果，不能单独区分两种材料。',
      gas: '结果受理想气体、等温和平衡假设限制。',
      thermal: '仅评估同种物质的表内预测。',
      table: '数据质量和单位由提供者确认。',
    }[def.kind];
    if (r.series)
      notes.push(
        '末段误差检验历史外推。未来值按冻结时刻的拟合关系计算，新的接触、制动或外力可能打破该关系。',
      );
    notes.push(limit + (def.id ? ' 留出结果来自模拟，现实精度待独立实测。' : ''));
    return notes;
  }
  function frozenPredictions(fit, xs) {
    return xs.map((x) => {
      const predicted = L.predict(fit.model, x);
      if (!Number.isFinite(predicted) || Math.abs(predicted) > 1e15)
        throw Error('预测超出拟合有效范围');
      return { x, predicted };
    });
  }
  function score(predictions, observeFn) {
    return predictions.map(({ x, predicted }) => {
      const row = observeFn(x);
      if (!row || !Number.isFinite(row.y)) throw Error('检查留出观测与参考数据');
      return { ...row, predicted, residual: predicted - row.y };
    });
  }
  function run(w, config = {}) {
    const { def, data } = describe(w, config),
      { pool, hold } = plan(def, data, config);
    const flow = config.workflow ?? templates.standard;
    if (
      !Array.isArray(flow) ||
      flow.length > limits.steps ||
      flow.some((k) => !Object.hasOwn(stages, k))
    )
      throw Error('请检查工作流节点');
    if (config.mode != null && config.mode !== 'auto' && !Object.hasOwn(L.names, config.mode))
      throw Error('未知回归形式');
    const n = config.n ?? 7;
    if (!Number.isInteger(n) || n < 1 || n > limits.n) throw Error('每批采样须在 1 至 20 之间');
    if (!flow.length) throw Error('工作流为空。添加节点后可以运行');
    const r = {
      version,
      frame: w.frame,
      def,
      workflow: flow.slice(),
      n,
      mode: config.mode || 'auto',
      trace: [],
      hold,
      training: [],
      validation: [],
      reference: [],
      reused: 0,
      parameters: {},
      notes: [],
    };
    if (data) r.data = observations(data);
    const choose = (x) => observe(w, def, x, data);
    let tested = false,
      planned = false,
      trained = false;
    for (const step of flow) {
      if (step === 'plan') {
        if (planned) throw Error('一次工作流只需一个规划节点');
        planned = true;
        const prev = config.previous;
        if (prev) {
          if (
            prev.version !== version ||
            !prev.def ||
            ['kind', 'id', 'peer', 'x', 'y', 'unitX', 'unitY', 'temperature', 'water'].some(
              (key) => prev.def[key] !== def[key],
            ) ||
            !Array.isArray(prev.training) ||
            prev.training.length > limits.total
          )
            throw Error('历史记录的测量对象、量纲、温度或水量与当前任务不一致');
          for (const p of prev.training) {
            if (
              !p ||
              !Number.isFinite(p.x) ||
              !Number.isFinite(p.y) ||
              Math.abs(p.y) > 1e15 ||
              (def.kind === 'flight' && ![p.ax, p.ay].every(Number.isFinite))
            )
              throw Error('历史训练数据无效');
            if (
              p.x < def.range[0] ||
              p.x > def.range[1] ||
              hold.some((x) => near(x, p.x)) ||
              r.training.some((o) => near(o.x, p.x)) ||
              (data && !pool.includes(p.x))
            )
              continue;
            r.training.push({
              x: p.x,
              y: p.y,
              ...(def.kind === 'flight' ? { ax: p.ax, ay: p.ay } : {}),
              reason: '沿用历史训练观测',
            });
          }
          r.reused = r.training.length;
        }
        r.trace.push({ step, inputs: pool.length, hold: hold.slice(), reused: r.reused });
        continue;
      }
      if (!planned) throw Error('第一步请先确定取值范围和留出点');
      if (step === 'sample') {
        if (tested) throw Error('检验后不能再调整训练样本，请新开一轮实验');
        const start = r.training.length;
        for (let i = 0; i < n && r.training.length < limits.total; i++) {
          const p = L.next(observations(r.training), pool);
          if (!p) break;
          r.training.push({
            ...choose(p.x),
            reason: p.reason,
            ...(p.spread != null ? { spread: p.spread } : {}),
          });
        }
        r.trace.push({ step, added: r.training.length - start, count: r.training.length });
        if (r.training.length !== start) {
          trained = false;
          delete r.fit;
          delete r.extra;
          r.parameters = {};
        }
      }
      if (step === 'fit') {
        if (tested) throw Error('检验后不可重拟合，请新开一轮实验');
        r.fit = L.train(observations(r.training), r.mode);
        if (def.kind === 'flight')
          r.extra = Object.fromEntries(
            ['ax', 'ay'].map((k) => [
              k,
              L.train(
                r.training.map((p) => ({ x: p.x, y: p[k] })),
                'linear',
              ),
            ]),
          );
        r.parameters = infer(def, r.fit, r.extra);
        r.trace.push({ step, count: r.training.length, kind: r.fit.kind, cv: r.fit.cv });
        trained = true;
      }
      if (step === 'test') {
        if (!trained || tested) throw Error('需要先训练当前样本，每轮只进行一次独立核对');
        const frozen = frozenPredictions(r.fit, hold);
        r.trace.push({ step: 'freeze', predictions: frozen });
        r.validation = score(frozen, choose);
        r.metrics = L.error(r.validation);
        if (config.reference?.length) {
          const ref =
            typeof config.reference === 'string'
              ? readTable(config.reference, 1)
              : L.samples(config.reference, 1);
          const xs = ref.map((p) => p.x);
          const predicted = frozenPredictions(r.fit, xs);
          r.reference = score(predicted, (x) => ref.find((p) => p.x === x));
          r.referenceMetrics = L.error(r.reference);
          r.referenceSource = clean(config.referenceSource, '用户额外对照 · 来源未核验', 180);
        }
        r.trace.push({ step, count: r.validation.length, mae: r.metrics.mae });
        tested = true;
      }
      if (step === 'report') {
        if (flow.at(-1) !== 'report' || r.notes.length)
          throw Error('总结节点应放在最后，保留一个即可');
        r.notes = explain(r);
        r.trace.push({ step });
      }
    }
    if (config.query != null && r.fit) r.query = query(r, config.query);
    return r;
  }
  function query(r, x) {
    if (!r.fit || !Number.isFinite(x) || Math.abs(x) > 1e12)
      throw Error('请完成训练并填写有效输入');
    const [{ predicted }] = frozenPredictions(r.fit, [x]);
    return { x, predicted, outside: x < r.fit.span[0] || x > r.fit.span[1] };
  }
  // Restoring a record recomputes all coefficients and scores from numerical
  // samples. Never execute imported expressions or trust supplied error fields.
  function restore(raw) {
    const valid = (x) => Number.isFinite(x) && Math.abs(x) <= 1e15;
    const count = (x, max = Number.MAX_SAFE_INTEGER) =>
      Number.isSafeInteger(x) && x >= 0 && x <= max;
    const kind = raw?.def?.kind,
      def = tasks[kind];
    if (
      raw?.version !== version ||
      typeof kind !== 'string' ||
      !Object.hasOwn(tasks, kind) ||
      !Array.isArray(raw.training) ||
      !Array.isArray(raw.workflow) ||
      raw.workflow[0] !== 'plan' ||
      raw.workflow.length > limits.steps ||
      raw.workflow.some((k) => typeof k !== 'string' || !Object.hasOwn(stages, k)) ||
      !Array.isArray(raw.hold) ||
      !raw.hold.length ||
      raw.hold.length > 12 ||
      !raw.hold.every(valid) ||
      !Array.isArray(raw.validation) ||
      !Array.isArray(raw.reference) ||
      raw.reference.length > 64 ||
      !count(raw.frame) ||
      !count(raw.n, limits.n) ||
      !raw.n ||
      !count(raw.reused, raw.training.length) ||
      !Array.isArray(raw.def.range) ||
      raw.def.range.length !== 2 ||
      !raw.def.range.every(valid) ||
      raw.def.range[0] >= raw.def.range[1] ||
      raw.training.length > limits.total ||
      (raw.mode !== 'auto' && !Object.hasOwn(L.names, raw.mode))
    )
      throw Error('学习记录格式无效');
    const d = {
      ...def,
      kind,
      range: raw.def.range.slice(),
      source: clean(raw.def.source, '导入数据', 180),
    };
    const r = {
      version,
      frame: raw.frame,
      def: d,
      workflow: raw.workflow.slice(),
      n: raw.n,
      mode: raw.mode,
      hold: raw.hold.slice(),
      trace: [],
      training: [],
      validation: [],
      reference: [],
      reused: raw.reused,
      parameters: {},
      notes: [],
    };
    if (raw.page) r.page = clean(raw.page, '', 80);
    if (raw.saved) r.saved = clean(raw.saved, '', 32);
    if (kind === 'table' || kind === 'thermal') {
      if (kind === 'table')
        for (const k of ['title', 'x', 'y', 'unitX', 'unitY']) d[k] = clean(raw.def[k], def[k], 32);
      else d.source = Q.presets.thermal.source;
      r.data = kind === 'thermal' ? Q.thermal.map(([x, y]) => ({ x, y })) : L.samples(raw.data);
      if (r.data.length < 6 || d.range[0] !== r.data[0].x || d.range[1] !== r.data.at(-1).x)
        throw Error('表格数据与任务范围不符');
    } else {
      d.id = raw.def.id;
      if (!count(d.id) || !d.id) throw Error('测量对象无效');
      if (['impact', 'spring'].includes(kind)) {
        if (!count(raw.def.peer) || raw.def.peer === d.id || (kind === 'spring' && !raw.def.peer))
          throw Error('配对对象无效');
        d.peer = raw.def.peer;
      }
      d.label = clean(raw.def.label, '物体 ' + d.id);
      if (kind === 'gas') {
        d.temperature = raw.def.temperature;
        d.water = raw.def.water ?? 0;
        if (!(d.temperature > 0) || !valid(d.temperature) || !valid(d.water) || d.water < 0)
          throw Error('气室条件无效');
      }
    }
    const { pool } = plan(d, r.data, { holdout: r.hold });
    const parseRow = (p, trial = false) => {
      if (
        !valid(p?.x) ||
        !valid(p?.y) ||
        (trial && kind === 'flight' && (!valid(p.ax) || !valid(p.ay)))
      )
        throw Error('观测值无效');
      const row = { x: p.x, y: p.y };
      if (trial && kind === 'flight') {
        Object.assign(row, { ax: p.ax, ay: p.ay });
        if (['x', 'y', 'z'].every((k) => valid(p.velocity?.[k]))) row.velocity = P.xyz(p.velocity);
      }
      if (trial && valid(p.seconds)) row.seconds = p.seconds;
      return row;
    };
    if (raw.training.length) L.samples(raw.training, 1);
    r.training = raw.training.map((p, i) => {
      const row = parseRow(p, true);
      if (
        p.x < d.range[0] ||
        p.x > d.range[1] ||
        r.hold.some((x) => near(p.x, x)) ||
        (r.data && !pool.includes(p.x))
      )
        throw Error('学习记录包含越界数据或泄漏的留出点');
      if (
        r.data &&
        (i >= r.reused || kind === 'thermal') &&
        r.data.find((v) => v.x === p.x)?.y !== p.y
      )
        throw Error('训练观测与表格不一致');
      row.reason = clean(p.reason, '导入观测', 120);
      if (valid(p.spread)) row.spread = p.spread;
      return row;
    });
    // Rebuild the numerical trace, never trust imported coefficients, notes or errors.
    let fitted = false,
      tested = false,
      n = r.reused;
    const recompute = (rows) => {
      if (
        !Array.isArray(rows) ||
        r.hold.length !== rows.length ||
        r.hold.some((x, i) => x !== rows[i]?.x)
      )
        throw Error('留出点与检验记录不符');
      return score(frozenPredictions(r.fit, r.hold), (x) =>
        parseRow(
          rows.find((p) => p.x === x),
          true,
        ),
      );
    };
    for (const [i, step] of r.workflow.entries()) {
      if (step === 'plan') {
        if (i) throw Error('重复规划');
        r.trace.push({ step, inputs: pool.length, hold: r.hold.slice(), reused: r.reused });
      } else if (step === 'sample') {
        if (tested) throw Error('检验后不可重新采样');
        const added = Math.min(r.n, r.training.length - n);
        n += added;
        if (added) {
          fitted = false;
          delete r.fit;
          delete r.extra;
          r.parameters = {};
        }
        r.trace.push({ step, added, count: n });
      } else if (step === 'fit') {
        if (tested) throw Error('检验后不可重新拟合');
        const samples = r.training.slice(0, n);
        r.fit = L.train(observations(samples), r.mode);
        if (kind === 'flight')
          r.extra = Object.fromEntries(
            ['ax', 'ay'].map((k) => [
              k,
              L.train(
                samples.map((p) => ({ x: p.x, y: p[k] })),
                'linear',
              ),
            ]),
          );
        r.parameters = infer(d, r.fit, r.extra);
        fitted = true;
        r.trace.push({ step, count: n, kind: r.fit.kind, cv: r.fit.cv });
      } else if (step === 'test') {
        if (!fitted || tested) throw Error('请核对训练和检验顺序');
        r.validation = recompute(raw.validation);
        if (r.data && r.validation.some((p) => r.data.find((v) => v.x === p.x)?.y !== p.y))
          throw Error('留出观测与表格不一致');
        r.metrics = L.error(r.validation);
        if (raw.reference.length) {
          const refs = L.samples(raw.reference, 1);
          r.reference = score(
            frozenPredictions(
              r.fit,
              refs.map((p) => p.x),
            ),
            (x) => refs.find((p) => p.x === x),
          );
          r.referenceMetrics = L.error(r.reference);
          r.referenceSource = clean(raw.referenceSource, '用户额外对照 · 来源未核验', 180);
        }
        r.trace.push(
          { step: 'freeze', predictions: frozenPredictions(r.fit, r.hold) },
          { step, count: r.validation.length, mae: r.metrics.mae },
        );
        tested = true;
      } else if (step === 'report') {
        if (i !== r.workflow.length - 1) throw Error('报告节点应在最后');
        r.notes = explain(r);
        r.trace.push({ step });
      }
    }
    if (n !== r.training.length || (!tested && (raw.validation.length || raw.reference.length)))
      throw Error('记录与工作流节点不符');
    if (r.fit && raw.query) r.query = query(r, raw.query.x);
    if (r.fit && d.id && raw.recheck) {
      if (!count(raw.recheck.frame)) throw Error('复验步数无效');
      const validation = recompute(raw.recheck.validation);
      const checkDef = { ...d };
      if (kind === 'gas' && valid(raw.recheck.def?.temperature) && valid(raw.recheck.def?.water))
        Object.assign(checkDef, {
          temperature: raw.recheck.def.temperature,
          water: raw.recheck.def.water,
        });
      r.recheck = {
        frame: raw.recheck.frame,
        validation,
        metrics: L.error(validation),
        def: checkDef,
      };
    }
    if (raw.series != null) attachSeries(r, raw.series);
    return r;
  }
  // Read committed samples through the current playhead only. A trace can
  // contain intervening edits, so start at the most recent manual intervention.
  const sameMeter = (m, s) =>
    m?.k === 'meter' && ['subject', 'reference', 'channel', 'every'].every((k) => m[k] === s[k]);
  function meterStudy(tape, id, config = {}) {
    const w = tape.now,
      m = D.byId(w, id);
    if (m?.k !== 'meter' || !m.subject) throw Error('请先连接数字仪表');
    const { channel, subject, reference, every } = m;
    const [y, unitY] = D.meter.channels[channel];
    const edit = tape.page.edits.findLast((e) => e.state.frame <= w.frame).state.frame;
    const rows = [];
    const limit = config.window ?? D.historySize;
    if (!Number.isSafeInteger(limit) || limit < 6 || limit > D.historySize)
      throw Error('请检查仪表取样窗口');
    for (let i = Math.max(edit + 1, w.frame - D.historySize + 1); i <= w.frame; i++) {
      const state = tape.states[i];
      if (!state || state.solverLimited || state.eventLimit) continue;
      const sensor = D.byId(state, id);
      if (!sameMeter(sensor, m) || sensor.readAt !== i || !Number.isFinite(sensor.reading))
        continue;
      rows.push({ x: i * dt, y: sensor.reading });
    }
    if (rows.length > limit) rows.splice(0, rows.length - limit);
    if (rows.length < 6)
      throw Error('上次编辑后有 ' + rows.length + ' 次有效读数，请运行到至少 6 次');
    const data =
      rows.length <= 64
        ? rows
        : Array.from({ length: 64 }, (_, i) => rows[Math.round((i * (rows.length - 1)) / 63)]);
    const count = Math.min(12, Math.max(2, Math.round(data.length / 5)));
    const holdout = data.slice(-count).map((r) => r.x);
    const { mode, n, workflow, ahead = 12 } = config;
    if (!Number.isInteger(ahead) || ahead < 1 || ahead > 24)
      throw Error('向前预测次数应在 1 至 24 之间');
    const result = run(w, {
      kind: 'table',
      data,
      holdout,
      n,
      workflow,
      mode,
      title: y + '随时间的变化',
      x: '宏观时刻',
      y,
      unitX: 's',
      unitY,
      source:
        '模拟仪表 ' +
        id +
        ' · 目标 ' +
        subject +
        ' · 原始有效采样 ' +
        rows.length +
        ' 次 · 按时间后段留出 ' +
        count +
        ' 次',
    });
    const series = { id, channel, subject, reference, every, ahead, observed: rows.length };
    attachSeries(result, series);
    return result;
  }
  function attachSeries(r, s) {
    if (
      r.def.kind !== 'table' ||
      !s ||
      !Object.hasOwn(D.meter.channels, s.channel) ||
      ![s.id, s.subject, s.every, s.ahead, s.observed].every(
        (n) => Number.isSafeInteger(n) && n > 0,
      ) ||
      !Number.isSafeInteger(s.reference) ||
      s.reference < 0 ||
      s.every > 400 ||
      s.ahead > 24 ||
      s.observed < r.data.length ||
      s.observed > D.historySize ||
      r.def.unitX !== 's' ||
      r.def.unitY !== D.meter.channels[s.channel][1] ||
      r.hold.some((x, i) => x !== r.data.at(i - r.hold.length).x) ||
      r.training.some((u) => u.x >= r.hold[0])
    )
      throw Error('仪表序列缺少来源或时间顺序无效');
    const last = Math.round(r.data.at(-1).x / dt);
    if (last > r.frame || r.data.some((p) => p.x <= 0 || !near(p.x, dt * Math.round(p.x / dt))))
      throw Error('仪表观测超出当前时间轴');
    const { id, channel, subject, reference, every, ahead, observed } = s;
    r.series = {
      id,
      channel,
      subject,
      reference,
      every,
      ahead,
      observed,
      last,
      future: [],
      checked: [],
    };
    if (r.fit) {
      for (let i = 1; i <= ahead; i++) {
        const frame = last + every * i;
        if (frame <= r.frame) continue;
        try {
          const { x, predicted } = query(r, frame * dt);
          r.series.future.push({ frame, x, predicted });
        } catch {
          break;
        }
      }
      if (s.checked?.length) {
        if (
          !Array.isArray(s.checked) ||
          s.checked.length > r.series.future.length ||
          s.checked.some(
            (p, i) =>
              !p || p.x !== r.series.future[i].x || !Number.isFinite(p.y) || Math.abs(p.y) > 1e15,
          )
        )
          throw Error('新读数与冻结时刻不一致');
        commitSeries(
          r,
          s.checked.map(({ x, y }) => ({ x, y })),
          !!s.intervened,
        );
        if (
          s.hit &&
          Number.isSafeInteger(s.hit.frame) &&
          s.hit.frame > r.frame &&
          s.hit.frame <= r.series.future.at(-1).frame &&
          Number.isFinite(s.hit.seconds) &&
          s.hit.seconds >= 0 &&
          s.hit.seconds <= s.hit.frame * dt + 1e-8
        )
          r.series.hit = { frame: s.hit.frame, seconds: s.hit.seconds };
      }
    }
    r.def.control =
      '读取上次编辑以来最多 2400 步的仪表记录，超过 64 点时按时间等距抽取。用前段拟合，末段核对。超出当前时刻的预测不参与训练。';
    if (r.workflow.includes('report')) r.notes = explain(r);
  }
  function commitSeries(r, readings, intervened) {
    const s = r.series;
    s.checked = score(s.future.slice(0, readings.length), (x) => readings.find((p) => p.x === x));
    s.metrics = L.error(s.checked);
    s.intervened = intervened;
  }
  function meterCheck(tape, r) {
    const s = r.series;
    if (!s?.future?.length) throw Error('模型没有生成有效的后续外推点');
    if (tape.now.frame >= r.frame) {
      for (const p of r.data.slice(-4)) {
        const i = Math.round(p.x / dt),
          state = tape.states[i],
          m = state && D.byId(state, s.id);
        if (!sameMeter(m, s) || m.readAt !== i || !near(m.reading, p.y))
          throw Error('当前页与冻结时的历史读数不同，或历史已超出缓存');
      }
    }
    const last = s.future.at(-1).frame;
    const upto = Math.min(last, tape.now.frame),
      values = [];
    let interrupted = '';
    for (const p of s.future) {
      if (p.frame > upto) break;
      const w = tape.states[p.frame],
        m = w && D.byId(w, s.id);
      if (
        !sameMeter(m, s) ||
        w.solverLimited ||
        w.eventLimit ||
        m.readAt !== p.frame ||
        !Number.isFinite(m.reading)
      ) {
        interrupted = '仪表已改动、读数缺失或超出缓存范围';
        break;
      }
      values.push({ x: p.x, y: m.reading });
    }
    const hit = tape.now.events.find(
      (e) =>
        e.type === 'hit' &&
        Number.isFinite(e.seconds) &&
        (e.id === s.subject || e.target === s.subject) &&
        e.frame > r.frame &&
        e.frame <= upto,
    );
    const edited =
      tape.page.edits.some((e) => e.state.frame >= r.frame && e.state.frame <= upto) ||
      tape.now.events.some(
        (e) => e.type === 'trigger' && e.action !== 'pause' && e.frame > r.frame && e.frame <= upto,
      );
    const record = { series: { future: s.future } };
    commitSeries(record, values, edited);
    return {
      ...record.series,
      interrupted,
      hit: hit ? { frame: hit.frame, seconds: hit.seconds } : null,
    };
  }
  function seriesNote(s, unit) {
    if (!s.checked?.length) return '后续预测已经冻结，等待仪表到时采样。';
    const gap = s.checked.find((p) => Math.abs(p.residual) > 1e-6 * Math.max(1, Math.abs(p.y)));
    const event = s.hit ? '记录到接触的时刻为 ' + fmt(s.hit.seconds) + ' s。' : '';
    const first = gap
      ? '在 ' +
        fmt(gap.x) +
        ' s 首次出现明显偏差，预测减读数为 ' +
        fmt(gap.residual) +
        ' ' +
        unit +
        '。'
      : '当前预测与读数的差值都在显示容差内。';
    const tip = s.hit && gap ? '可关闭接触面复验，核对误差与接触是否有关。' : '';
    return event + first + tip;
  }
  function recheck(w, result) {
    const r = restore(result);
    if (!r.fit || !r.def.id) throw Error('请先选择一份现场模型');
    const { def } = describe(w, { kind: r.def.kind, id: r.def.id, peer: r.def.peer });
    const predictions = frozenPredictions(r.fit, r.hold);
    const validation = score(predictions, (x) => observe(w, def, x));
    return { frame: w.frame, validation, metrics: L.error(validation), def };
  }
  // A visible trial is constructed at frame zero. No future state is solved here.
  // The probe stores the learned record and input, not the answer.
  const protocols = {
    flight: { channel: 'az', readAt: 4 },
    impact: { channel: 'vz', readAt: 11 },
    gas: { channel: 'pressure', readAt: 1 },
    spring: { channel: 'load', readAt: 1 },
  };
  function createProbe(w, result, x) {
    const record = restore(result);
    const { kind, id, peer } = record.def;
    if (!record.fit || !Object.hasOwn(protocols, kind)) throw Error('请先完成现场实验的训练');
    const [lo, hi] = ranges[kind];
    if (!Number.isFinite(x) || x < lo || x > hi)
      throw Error('该实验的输入范围为 ' + lo + ' 至 ' + hi + ' ' + record.def.unitX);
    record.query = query(record, x);
    const { def } = describe(w, { kind, id, peer });
    const { z, o } = trial(w, def, x);
    const { channel, readAt } = protocols[kind];
    if (kind === 'impact') o.z += x * dt * (readAt - 1);
    if (kind === 'gas') Object.assign(o, { x: 0, y: 0 });
    const meter = D.add(z, 'meter', {
      subject: o.id,
      channel,
      edge: 'off',
      x: kind === 'spring' ? 0 : 1.05,
      y: 0.7,
      z: Math.max(o.z, 1.1),
    });
    return { z, probe: { record, subject: o.id, meter: meter.id } };
  }
  function restoreProbe(probe) {
    const record = restore(probe?.record);
    const { kind } = record.def;
    const { subject, meter } = probe;
    if (
      !Object.hasOwn(protocols, kind) ||
      !record.query ||
      ![subject, meter].every((v) => Number.isSafeInteger(v) && v > 0) ||
      subject === meter ||
      record.query.x < ranges[kind][0] ||
      record.query.x > ranges[kind][1]
    )
      throw Error('实物核对记录无效');
    return { record, subject, meter };
  }
  function trajectory(w, id, result, steps = 60) {
    const o = D.byId(w, id),
      p = result.parameters;
    if (
      result.def?.kind !== 'flight' ||
      !B.body(o) ||
      B.fixed(o) ||
      !(p?.massKg > 0) ||
      ![p.massKg, p.gx, p.gy, p.gravity].every(Number.isFinite)
    )
      throw Error('选中可移动的宏观物体，并先学习质量与重力的线性模型');
    if (!Number.isInteger(steps) || steps < 1 || steps > 400)
      throw Error('轨迹长度应为 1 至 400 步');
    const acc = P.V(p.gx + o.fx / p.massKg, p.gy + o.fy / p.massKg, -p.gravity + o.fz / p.massKg);
    const start = P.xyz(o),
      speed = D.vel(o);
    const states = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i * dt,
        pos = P.offset(P.offset(start, speed, t), acc, (t * t) / 2);
      const v = P.offset(speed, acc, t);
      if (P.norm(pos) > D.positionLimit * 2) throw Error('预测超出坐标范围，请降低施力');
      return {
        frame: w.frame + i,
        bodies: [{ id: o.id, k: o.k, ...pos, vx: v.x, vy: v.y, vz: v.z, massKg: p.massKg }],
      };
    });
    return {
      model: '自由运动回归',
      target: o.id,
      parameters: { ...p },
      first: w.frame,
      last: w.frame + steps,
      states,
    };
  }
  function report(r) {
    const d = r.def,
      lines = [
        '# ' + d.title,
        '',
        d.source,
        '',
        d.control,
        '',
        '输入为' + d.x + '（' + d.unitX + '），输出为' + d.y + '（' + d.unitY + '）。',
        '工作流　' + r.workflow.map((k) => stages[k]).join(' → '),
        '',
      ];
    if (r.fit) {
      lines.push(
        '## 拟合与独立核对',
        '',
        ...r.fit.scores.map((s) => '- ' + L.names[s.kind] + '　留一 RMSE ' + fmt(s.rmse)),
        '',
        ...r.notes.map((s) => '- ' + s),
        '',
      );
      if (r.query)
        lines.push(
          '指定输入 ' +
            fmt(r.query.x) +
            ' 时，预测为 ' +
            fmt(r.query.predicted) +
            ' ' +
            d.unitY +
            (r.query.outside ? '（区间外推）' : '') +
            '。',
          '',
        );
    }
    lines.push(
      '## 训练记录',
      '',
      '| 输入 | 观测值 | 选择原因 |',
      '| ---: | ---: | --- |',
      ...r.training.map((p) => '| ' + fmt(p.x) + ' | ' + fmt(p.y) + ' | ' + p.reason + ' |'),
    );
    for (const [title, rows] of [
      ['留出核对', r.validation],
      ['额外对照 · ' + (r.referenceSource || ''), r.reference],
      ['冻结模型复验 · 第 ' + (r.recheck?.frame ?? 0) + ' 步', r.recheck?.validation || []],
    ]) {
      if (!rows.length) continue;
      lines.push(
        '',
        '## ' + title,
        '',
        '平均绝对误差 ' + fmt(L.error(rows).mae) + ' ' + d.unitY + '。',
        '',
        '| 输入 | 冻结预测 | 观测值 | 预测 − 观测 |',
        '| ---: | ---: | ---: | ---: |',
        ...rows.map((p) => '| ' + [p.x, p.predicted, p.y, p.residual].map(fmt).join(' | ') + ' |'),
      );
    }
    if (r.series?.future.length) {
      const s = r.series;
      lines.push(
        '',
        '## 后续读数核对',
        '',
        '冻结于第 ' +
          r.frame +
          ' 步，仪表 ' +
          s.id +
          '。' +
          (s.checked.length
            ? '新增 ' +
              s.checked.length +
              ' 次，平均绝对误差 ' +
              fmt(s.metrics.mae) +
              ' ' +
              d.unitY +
              '。'
            : '等待新观测。') +
          (s.intervened ? '其间发生了操作或联动。' : ''),
        seriesNote(s, d.unitY),
        '',
        '| 秒 | 冻结预测 | 仪表 | 预测 − 观测 |',
        '| ---: | ---: | ---: | ---: |',
        ...s.future.map(
          (p, i) =>
            '| ' +
            [p.x, p.predicted, s.checked[i]?.y, s.checked[i]?.residual].map(fmt).join(' | ') +
            ' |',
        ),
      );
    }
    return lines.join('\n') + '\n';
  }
  function csv(r) {
    const rows = ['split,x,observed,predicted,residual,ax,ay,seconds'];
    for (const k of ['training', 'validation', 'reference', 'recheck'])
      for (const p of k === 'recheck' ? r.recheck?.validation || [] : r[k])
        rows.push(
          [
            k,
            ...['x', 'y', 'predicted', 'residual', 'ax', 'ay', 'seconds'].map((v) =>
              Number.isFinite(p[v]) ? p[v] : '',
            ),
          ].join(','),
        );
    if (r.series)
      for (const [i, p] of r.series.future.entries()) {
        const v = r.series.checked[i];
        rows.push(
          ['future', p.x, v?.y ?? '', p.predicted, v?.residual ?? '', '', '', p.x].join(','),
        );
      }
    return rows.join('\r\n') + '\r\n';
  }
  return {
    version,
    tasks,
    meterStudy,
    meterCheck,
    seriesNote,
    protocols,
    createProbe,
    restoreProbe,
    stages,
    templates,
    labels,
    names: L.names,
    subjects,
    describe,
    trial,
    run,
    restore,
    recheck,
    trajectory,
    readTable,
    query,
    report,
    csv,
    explain,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveDiscovery;
