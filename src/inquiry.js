'use strict';
const Inquiry = (() => {
  const common = typeof module !== 'undefined' && module.exports;
  const P = common ? require('./particles.js') : ParticlePhysics;
  const version = 'world-lab/inquiry-1';
  const janaf = 'https://janaf.nist.gov/tables/H-050.html';
  const nist = 'https://physics.nist.gov/cuu/Constants/Table/allascii.txt';
  const standard =
    'https://www.govinfo.gov/content/pkg/GOVPUB-C13-c9d934023648513856b130d4004ac597/pdf/GOVPUB-C13-c9d934023648513856b130d4004ac597.pdf#page=48';
  // Standard pressure 0.1 MPa. T (K), Cp and S (J mol^-1 K^-1). NIST-JANAF H-050.
  const thermal = [
    [250, 28.344, 125.64],
    [300, 28.849, 130.858],
    [350, 29.081, 135.325],
    [400, 29.181, 139.216],
    [450, 29.229, 142.656],
    [500, 29.26, 145.737],
    [600, 29.327, 151.077],
    [700, 29.441, 155.606],
    [800, 29.624, 159.548],
    [900, 29.881, 163.051],
    [1000, 30.205, 166.216],
    [1100, 30.581, 169.112],
    [1200, 30.992, 171.79],
    [1300, 31.423, 174.288],
    [1400, 31.861, 176.633],
    [1500, 32.298, 178.846],
    [1600, 32.725, 180.944],
  ];
  const heatUnit = 'J/(mol·K)';
  const refs = {};
  const ref = (code, family, name, metric, unit, value, conditions, source, url) => {
    refs[code] = { code, family, name, metric, unit, value, conditions, source, url };
  };
  for (const [id, symbol, name, energy] of [
    [1, 'H', '氢', 13.598434599702],
    [2, 'He', '氦', 24.587389011],
    [3, 'Li', '锂', 5.391714996],
    [8, 'O', '氧', 13.618055],
    [10, 'Ne', '氖', 21.564541],
  ]) {
    ref(
      'ion' + id,
      'ion',
      name + ' ' + symbol,
      '第一电离能',
      'eV',
      energy,
      '孤立中性原子 · 基态',
      'NIST 元素资料',
      'https://physics.nist.gov/cgi-bin/Elements/elInfo.pl?element=' + id,
    );
  }
  for (const [k, s] of [
    ['e', '电子'],
    ['p', '质子'],
  ]) {
    for (const code of ['chargeMass', 'moment', 'massKg', 'gyroMHz']) {
      const row = P.catalog(k).properties.find((x) => x.code === code);
      ref(k + code, code, s, row.label, row.unit, row.value, '自由粒子', 'NIST CODATA 2022', nist);
    }
  }
  for (const [key, name, rho] of [
    ['H2', '氢气 H₂', 0.08988],
    ['N2', '氮气 N₂', 1.2506],
    ['O2', '氧气 O₂', 1.429],
    ['CO2', '二氧化碳 CO₂', 1.9769],
  ]) {
    ref(
      'gas' + key,
      'rho',
      name,
      '气体密度',
      'g/L',
      rho,
      '0 °C · 1 atm，历史参考表',
      '美国标准局 · 表 3',
      standard,
    );
  }
  for (const [key, name] of [
    ['cp', '定压摩尔热容'],
    ['entropy', '标准摩尔熵'],
  ]) {
    ref(key, key, '氢气 H₂', name, heatUnit, null, '标准压强 0.1 MPa', 'NIST-JANAF', janaf);
  }
  const param = (label, unit, value) => ({ label, unit, value });
  const field = (label, unit, rule, reference = 'none') => ({ label, unit, rule, reference });
  const presets = {
    thermal: {
      name: '氢气样本 · 热性质',
      question: '缺少目标温度的记录时，定压摩尔热容和标准摩尔熵各是多少？',
      mode: 'samples',
      variable: '温度',
      unit: 'K',
      x: 800,
      lo: 250,
      hi: 1600,
      rounds: 5,
      parameters: [],
      fields: [
        field('定压摩尔热容', heatUnit, '', 'cp'),
        field('标准摩尔熵', heatUnit, '', 'entropy'),
      ],
      source: 'NIST-JANAF · H₂，0.1 MPa · ' + janaf,
      rows: thermal.filter((row) => row[0] !== 800).map(([x, ...y]) => ({ x, y })),
    },
    atom: {
      name: '类氢原子 · 01',
      question: '有效核电荷改变后，电离能与中性氢相差多少？',
      mode: 'rule',
      variable: '有效核电荷数',
      unit: '1',
      x: 1.05,
      lo: 0.6,
      hi: 1.6,
      rounds: 4,
      parameters: [
        param('电子质量倍率', '1', 1),
        param('核质量 / 标准电子质量', '1', P.value('p', 'partnerMass')),
      ],
      fields: [
        field('电离能', 'eV', '13.60569312299 * x^2 * a * b / (a + b)', 'ion1'),
        field('特征半径', 'Å', '0.529177210544 * (a + b) / (a * b * x)'),
      ],
      source: '单电子库仑近似 · 可改写规则',
      rows: [],
    },
    gas: {
      name: '理想气样 · 01',
      question: '理想模型预测的气体密度最接近哪种参考气体？',
      mode: 'rule',
      variable: '摩尔质量',
      unit: 'g/mol',
      x: 2.01565,
      lo: 1,
      hi: 48,
      rounds: 4,
      parameters: [param('温度', 'K', 273.15), param('压强', 'kPa', 101.325)],
      fields: [field('气体密度', 'g/L', 'b * x / (8.31446261815324 * a)', 'gasH2')],
      source: '理想气体状态方程',
      rows: [],
    },
    blank: {
      name: '',
      question: '',
      mode: 'rule',
      variable: '',
      unit: '1',
      x: 1,
      lo: 0.5,
      hi: 1.5,
      rounds: 3,
      parameters: [],
      fields: [field('', '', '')],
      rows: [],
      source: '',
    },
  };
  for (const k of ['e', 'p']) {
    const c = P.catalog(k);
    presets[k] = {
      name: c.name + '变体 · 01',
      question: '保持电荷与 g 因子约定，改变质量会怎样影响荷质比和磁矩？',
      mode: 'rule',
      variable: '静止质量倍率',
      unit: '1',
      x: 1.1,
      lo: 0.5,
      hi: 1.8,
      rounds: 4,
      parameters: [
        param('基准质量', 'kg', P.value(k, 'massKg')),
        param('电荷', 'C', P.value(k, 'chargeC')),
        param('带符号 g 因子', '1', P.value(k, 'g')),
      ],
      fields: [
        field('荷质比', 'C/kg', 'b / (a * x)', k + 'chargeMass'),
        field('磁矩', 'J/T', 'c * abs(b) * 1.0545718176461565e-34 / (4 * a * x)', k + 'moment'),
      ],
      rows: [],
      source: '由标准粒子参数派生，磁矩使用带符号 g 因子',
    };
  }
  const symbols = ['a', 'b', 'c', 'd', 'e', 'f'];
  const fail = (s) => {
    throw new RangeError(s);
  };
  const pretty = (x, digits = 7) =>
    x == null
      ? '—'
      : Math.abs(x) >= 1e6 || (Math.abs(x) > 0 && Math.abs(x) < 0.0001)
        ? x.toExponential(digits - 1)
        : String(Number(x.toPrecision(digits)));
  const unit = (u) => (u === '1' ? '' : u);
  function finite(v, label) {
    if (!Number.isFinite(v) || Math.abs(v) > 1e60) fail(label + '应是有限数值，绝对值不超过 10⁶⁰');
    return v;
  }
  // Arithmetic only. Never evaluate JS or dynamically look up arbitrary functions.
  function compile(text, keys) {
    const s = text.trim();
    if (!s || s.length > 180) fail('请填写不超过 180 字符的性质公式');
    const tokens = s.match(/\d+(?:\.\d*)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|[a-zA-Z]\w*|\S/g);
    if (tokens.length > 100) fail('公式过长');
    let i = 0;
    const checked = (v) => (Number.isFinite(v) ? v : fail('公式出现除零、溢出或无效的函数输入'));
    const take = (t) => (tokens[i] === t ? (i++, true) : false);
    function base() {
      if (take('(')) {
        const r = add();
        if (!take(')')) fail('缺少右括号');
        return r;
      }
      const key = tokens[i++];
      if (key === undefined) fail('公式没有写完');
      if (/^[\d.]/.test(key) && Number.isFinite(Number(key))) return () => Number(key);
      if (key === 'pi') return () => Math.PI;
      if (['abs', 'sqrt', 'exp', 'log'].includes(key)) {
        if (!take('(')) fail('函数后需要括号');
        const r = add();
        if (!take(')')) fail('缺少右括号');
        return (scope) => checked(Math[key](r(scope)));
      }
      if (!keys.includes(key)) fail('无法使用符号「' + key + '」');
      return (scope) => scope[key];
    }
    function unary() {
      if (take('-')) {
        const r = unary();
        return (x) => -r(x);
      }
      if (take('+')) return unary();
      const u = base();
      if (!take('^')) return u;
      const v = unary();
      return (x) => checked(u(x) ** v(x));
    }
    function mul() {
      let r = unary();
      while (['*', '/'].includes(tokens[i])) {
        const op = tokens[i++],
          a = r,
          b = unary();
        r = (x) => checked(op === '*' ? a(x) * b(x) : a(x) / b(x));
      }
      return r;
    }
    function add() {
      let r = mul();
      while (['+', '-'].includes(tokens[i])) {
        const op = tokens[i++],
          a = r,
          b = mul();
        r = (x) => checked(op === '+' ? a(x) + b(x) : a(x) - b(x));
      }
      return r;
    }
    const rule = add();
    if (i !== tokens.length) fail('请检查「' + tokens[i] + '」附近的公式');
    return rule;
  }
  function solver(spec) {
    const keys = ['x', ...symbols.slice(0, spec.parameters.length)];
    const fns = spec.fields.map((field, i) => {
      const f = compile(field.rule, keys);
      keys.push('y' + (i + 1));
      return f;
    });
    return (x, params = spec.parameters) => {
      const scope = { x };
      params.forEach((p, i) => (scope[symbols[i]] = p.value));
      return fns.map(
        (f, i) =>
          (scope['y' + (i + 1)] = finite(
            f(scope),
            spec.fields[i].label + ' 在 x = ' + pretty(x) + ' 时的值',
          )),
      );
    };
  }
  const S = common ? require('../design/domain.js') : LabSpec;
  const { object, list, pick } = S;
  const text = (n, min = 1) => ({
    type: 'string',
    minLength: min,
    maxLength: n,
    ...(min ? { pattern: '\\S' } : {}),
  });
  const n = { type: 'number', minimum: -1e60, maximum: 1e60 };
  const point = object({ x: n, y: list(n, 4, 1) });
  const specField = object({
    label: text(36),
    unit: text(24),
    rule: text(180, 0),
    reference: pick('none', 'manual', ...Object.keys(refs)),
  });
  specField.properties.hypothesis = text(320);
  specField.properties.manual = object({
    name: text(56),
    value: n,
    conditions: text(120),
    source: text(200),
  });
  const input = object({
    name: text(56),
    question: text(240),
    mode: pick('rule', 'samples'),
    variable: text(32),
    unit: text(24),
    x: n,
    lo: n,
    hi: n,
    rounds: { type: 'integer', minimum: 1, maximum: 10 },
    parameters: list(object({ label: text(36), unit: text(24), value: n }), 6),
    fields: list(specField, 4, 1),
    source: text(220, 0),
    rows: list(point, 100),
  });
  function validate(spec) {
    const error = S.check(input, spec);
    if (error) fail('检查名称、问题、单位与数值。' + error);
    const { lo, hi, x, rows, fields, parameters, mode } = spec;
    if (!(lo < x && x < hi) || hi - lo < 1e-10 * Math.max(Math.abs(lo), Math.abs(hi)))
      fail('目标值必须在研究范围内部，且区间宽度足够');
    if (mode === 'rule' && rows.length) fail('规则模式不能附带样本');
    if (mode === 'samples') {
      if (parameters.length || fields.some((f) => f.rule || f.hypothesis))
        fail('样本模式仅使用数据表');
      if (!spec.source.trim()) fail('请标明样本来源与条件');
      if (rows.some((row) => row.y.length !== fields.length))
        fail('每行必须给出 x 和每个性质的数值');
      if (new Set(rows.map((r) => r.x)).size !== rows.length) fail('同一 x 有重复观测，请先合并');
    }
    if (new Set(fields.map((f) => f.label.trim())).size !== fields.length)
      fail('同一方案中的性质名称不能重复');
    for (const f of fields) {
      const r = refs[f.reference];
      if ((f.reference === 'manual') !== !!f.manual) fail('请提供对照物质、参考值、条件与来源');
      if (r && r.unit !== f.unit) fail(f.label + ' 的参考单位应为 ' + r.unit + '，请先换算');
      if (r && r.value === null && spec.unit !== 'K') fail('氢气热力学表的输入应为温度，单位 K');
    }
  }
  // Local Gaussian kernel ridge regression with a linear mean. Cholesky solves the positive
  // definite kernel system once for all outputs. The two length scales form a committee.
  function model(train, lo, hi, width = 0.21) {
    const pos = (x) => (x - lo) / (hi - lo);
    const X = train.map((p) => pos(p.x)),
      size = train.length;
    const avg = (a) => a.reduce((s, y) => s + y, 0) / a.length;
    const mx = avg(X),
      variance = avg(X.map((x) => (x - mx) ** 2));
    if (!(variance > 0)) fail('训练点缺少变化');
    const kernel = (a, b) => Math.exp(-0.5 * ((a - b) / width) ** 2);
    const L = X.map(() => Array(size).fill(0));
    for (let i = 0; i < size; i++)
      for (let j = 0; j <= i; j++) {
        let v = kernel(X[i], X[j]) + (i === j ? 1e-5 : 0);
        for (let k = 0; k < j; k++) v -= L[i][k] * L[j][k];
        L[i][j] = i === j ? Math.sqrt(v) : v / L[j][j];
      }
    const forward = (b) => {
      const y = b.slice();
      for (let i = 0; i < size; i++) {
        for (let j = 0; j < i; j++) y[i] -= L[i][j] * y[j];
        y[i] /= L[i][i];
      }
      return y;
    };
    const fit = train[0].y.map((_, j) => {
      const y = train.map((t) => t.y[j]),
        my = avg(y);
      const slope = avg(y.map((v, i) => (v - my) * (X[i] - mx))) / variance;
      const w = forward(y.map((v, i) => v - my - slope * (X[i] - mx)));
      const scale = Math.max(Math.max(...y) - Math.min(...y), 1e-9 * Math.abs(my), 1e-100);
      return { my, slope, w, scale };
    });
    return (x) => {
      const t = pos(x),
        k = forward(X.map((u) => kernel(u, t)));
      const y = fit.map(({ my, slope, w }) =>
        finite(my + slope * (t - mx) + w.reduce((s, b, i) => s + b * k[i], 0), '预测结果'),
      );
      return {
        y,
        scale: fit.map((f) => f.scale),
        variance: Math.max(0, 1 - k.reduce((v, z) => v + z * z, 0)),
      };
    };
  }
  function committee(train, spec) {
    const f = model(train, spec.lo, spec.hi),
      g = model(train, spec.lo, spec.hi, 0.105);
    return (x) => {
      const u = f(x),
        v = g(x);
      return {
        x,
        y: u.y,
        secondary: v.y,
        ambiguity: u.y.map((y, i) => Math.abs(y - v.y[i]) / u.scale[i]),
        variance: u.variance,
      };
    };
  }
  function compare(spec, field, predicted, observed) {
    const manual = field.manual;
    let r = manual
      ? {
          ...manual,
          code: 'manual',
          family: 'user',
          metric: field.label,
          unit: field.unit,
          url: '',
        }
      : refs[field.reference];
    if (!r)
      return {
        reference: null,
        note: '没有指定可比资料，保留预测。',
        delta: null,
        percent: null,
        peers: [],
      };
    r = { ...r };
    if (r.value === null) {
      const line = thermal.find((row) => row[0] === spec.x);
      if (!line)
        return {
          reference: null,
          note: '参考表无该温度条目，不以邻近温度代替。',
          delta: null,
          percent: null,
          peers: [],
        };
      r.value = line[field.reference === 'cp' ? 1 : 2];
      r.conditions += ` · ${spec.x} K`;
    }
    const gas = r.family === 'rho';
    if (gas && spec.mode === 'rule') {
      const a = spec.parameters.find((p) => p.label === '温度' && p.unit === 'K');
      const b = spec.parameters.find((p) => p.label === '压强' && p.unit === 'kPa');
      if (!a || !b || a.value !== 273.15 || b.value !== 101.325)
        return {
          reference: null,
          note: '标准密度要求温度 273.15 K、压强 101.325 kPa。当前参数不匹配。',
          delta: null,
          percent: null,
          peers: [],
        };
    }
    const delta = predicted - r.value;
    const peers = Object.values(refs)
      .filter((p) => p.family === r.family && p.value !== null)
      .map((p) => ({
        name: p.name,
        value: p.value,
        distance: Math.abs(predicted - p.value),
        url: p.url,
      }))
      .sort((a, b) => a.distance - b.distance);
    const percent = r.value === 0 ? null : (delta / Math.abs(r.value)) * 100;
    let note = manual
      ? '对照来自玩家录入，需核对来源、单位和条件。'
      : '对照物质由玩家或模板指定，不据此判定物质身份。';
    if (spec.mode === 'samples' && r.family === 'rho')
      note += ' 样本表的温压条件须由玩家另行核对。';
    if (spec.mode === 'samples' && observed !== null)
      note += ' 目标行已留出，复验和参考可能来自同一份资料。';
    return { reference: r, delta, percent: Number.isFinite(percent) ? percent : null, peers, note };
  }
  function dataset(spec) {
    const { lo, hi, x, mode } = spec;
    const same = (t) => Math.abs(t - x) <= (hi - lo) * 1e-10;
    const solve = mode === 'rule' ? solver(spec) : null;
    const rows = solve
      ? Array.from({ length: 41 }, (_, i) => ({ x: lo + ((hi - lo) * i) / 40 }))
      : spec.rows.filter((t) => t.x >= lo && t.x <= hi).sort((a, b) => a.x - b.x);
    const sample = rows.filter((t) => !same(t.x));
    if (sample.length < 5) fail('移除目标点后，研究范围内至少需要 5 行不同的样本');
    if (mode === 'samples' && (sample[0].x >= x || sample.at(-1).x <= x))
      fail('需要目标两侧都有样本，暂不外推');
    const read = (t) => ({ x: t.x, y: solve ? solve(t.x) : t.y.slice() });
    const start = [
      0,
      Math.round((sample.length - 1) / 3),
      Math.round((2 * (sample.length - 1)) / 3),
      sample.length - 1,
    ];
    return {
      read,
      train: start.map((i) => read(sample[i])),
      pool: sample.filter((_, i) => !start.includes(i)),
      verify: () => (solve ? solve(x) : (rows.find((r) => r.x === x)?.y ?? null)),
    };
  }
  function probe(spec, train, pool, legacyOrder) {
    const predict = committee(train, spec);
    const focus = spec.fields.map((f) => spec.question.includes(f.label));
    let best;
    // Inspect candidate coordinates only. Unobserved values never enter acquisition.
    for (const candidate of pool) {
      const p = predict(candidate.x);
      p.ambiguity.forEach((gap, i) => {
        const proximity = 1 - Math.abs(p.x - spec.x) / (spec.hi - spec.lo);
        const score = (gap + 0.18 * p.variance) * (1 + 2 * proximity ** 3) * (focus[i] ? 1.5 : 1);
        // Proportional outputs have the same normalized score up to roundoff.
        // Keep input order on ties so Chrome and Node ask about the same quantity.
        const epsilon = legacyOrder ? 0 : 1e-12 * Math.max(1, score);
        if (!best || score > best.score + epsilon) best = { candidate, i, p, score };
      });
    }
    return best;
  }
  function diagnose(spec, findings, train) {
    const { x, lo, hi, mode } = spec;
    const ranked = findings
      .map((r, i) => {
        const scale = Math.max(Math.abs(r.predicted), Math.abs(r.reference?.value ?? 0), 1e-100);
        return {
          i,
          score:
            (Math.abs(r.delta ?? r.disagreement) / scale) *
            (spec.question.includes(r.label) ? 2 : 1),
        };
      })
      .sort((a, b) => b.score - a.score);
    const i = ranked[0].i,
      r = findings[i];
    const choices = []; // Counterfactuals never affect the fitted model.
    if (mode === 'rule') {
      const solve = solver(spec);
      function attempt(label, from, to, params, xv, unit, index = -1) {
        try {
          const value = solve(xv, params)[i];
          choices.push({ label, from, to, unit, index, value, change: value - r.observed });
        } catch (e) {
          if (!(e instanceof RangeError)) throw e;
        }
      }
      for (const sign of [-1, 1]) {
        const next = x + sign * 0.05 * (hi - lo);
        if (next > lo && next < hi)
          attempt(spec.variable, x, next, spec.parameters, next, spec.unit);
        spec.parameters.forEach((a, k) => {
          if (
            a.value === 0 ||
            Math.abs(a.value * (1 + sign * 0.05)) > 1e60 ||
            (refs[spec.fields[i].reference]?.family === 'rho' && ['温度', '压强'].includes(a.label))
          )
            return;
          const params = structuredClone(spec.parameters);
          params[k].value = a.value * (1 + sign * 0.05);
          attempt(a.label, a.value, params[k].value, params, x, a.unit, k);
        });
      }
    }
    const target = r.reference?.value;
    choices.sort((a, b) =>
      target == null
        ? Math.abs(b.change) - Math.abs(a.change)
        : Math.abs(a.value - target) - Math.abs(b.value - target),
    );
    const first = choices[0];
    let suggestion;
    if (first) {
      const gap = target == null ? null : Math.abs(first.value - target);
      const conclusion =
        target == null
          ? '用于检验敏感性。'
          : gap < Math.abs(r.observed - target)
            ? '这次改动缩小了与参考值的差距。'
            : '单独修改该条件没有缩小差距。';
      suggestion = `把${first.label}从 ${pretty(first.from)} 改为 ${pretty(first.to)}${first.unit === '1' ? '' : ' ' + first.unit}，其余不变。规则给出的${r.label}为 ${pretty(first.value)} ${r.unit}。${conclusion}这只是候选解释。`;
    } else {
      const left = train.filter((t) => t.x < x).sort((a, b) => b.x - a.x)[0],
        right = train.filter((t) => t.x > x).sort((a, b) => a.x - b.x)[0];
      if (!left || !right)
        return {
          field: i,
          question: '目标附近是否缺少可用样本？',
          choices,
          suggestion: '扩大目标两侧的取值范围，检查公式定义域后再复验。',
        };
      const next = (x + (right.x - x > x - left.x ? right.x : left.x)) / 2;
      suggestion = `${r.label}在 ${pretty(left.x)} 到 ${pretty(right.x)} ${spec.unit} 之间由 ${pretty(left.y[i])} 变为 ${pretty(right.y[i])} ${r.unit}。建议在 ${pretty(next)} ${spec.unit} 补充独立观测，判断局部变化是否被低估。`;
    }
    return {
      field: i,
      question: `${r.label}的偏差是否与${first?.label || '目标附近的样本间距'}有关？`,
      choices,
      suggestion,
    };
  }
  function follow(result) {
    const { field, choices } = result.diagnosis;
    if (!choices.length) fail('该探究需要补充实测样本');
    const spec = structuredClone(result.spec),
      best = choices[0];
    if (best.index < 0) spec.x = best.to;
    else spec.parameters[best.index].value = best.to;
    spec.name = spec.name.slice(0, 48) + ' · 复验';
    spec.question = '只改变' + best.label + '，' + spec.fields[field].label + '的偏差是否缩小？';
    return spec;
  }
  function run(draft, { legacyOrder = false } = {}) {
    const spec = structuredClone(draft);
    validate(spec);
    const { fields, x, lo, hi } = spec;
    const { train, pool, read, verify } = dataset(spec);
    const prior = committee(train, spec)(x).y;
    const trace = [];
    for (let round = 1; round <= spec.rounds && pool.length; round++) {
      const { candidate, i, p } = probe(spec, train, pool, legacyOrder);
      const f = fields[i];
      const before = committee(train, spec)(x).y;
      const measured = read(candidate);
      train.push(measured);
      pool.splice(pool.indexOf(candidate), 1);
      const after = committee(train, spec)(x).y;
      trace.push({
        round,
        field: i,
        x: p.x,
        predicted: p.y,
        alternative: p.secondary,
        measured: measured.y,
        before,
        after,
        question:
          pretty(p.y[i]) === pretty(p.secondary[i])
            ? `两种模型在 ${pretty(p.x)} ${unit(spec.unit)} 附近给出相同的${f.label}，新样本是否支持？`
            : `${spec.variable}为 ${pretty(p.x)} ${unit(spec.unit)} 时，${f.label}更接近 ${pretty(p.y[i])} 还是 ${pretty(p.secondary[i])} ${f.unit}？`,
        outcome: `${spec.mode === 'rule' ? '规则复算' : '读取样本'}得到 ${pretty(measured.y[i])} ${f.unit}。目标预测从 ${pretty(before[i])} 更新为 ${pretty(after[i])} ${f.unit}。`,
      });
    }
    const predict = committee(train, spec);
    // Freeze predictions before consulting any target value or real reference.
    const final = predict(x),
      actual = verify();
    const findings = fields.map((field, i) => {
      const predicted = final.y[i],
        observed = actual?.[i] ?? null;
      const contrast = compare(spec, field, predicted, observed);
      return {
        label: field.label,
        unit: field.unit,
        prior: prior[i],
        predicted,
        observed,
        disagreement: Math.abs(predicted - final.secondary[i]),
        modelDelta: observed == null ? null : predicted - observed,
        referenceResidual:
          observed == null || !contrast.reference ? null : observed - contrast.reference.value,
        ...contrast,
      };
    });
    const diagnosis = diagnose(spec, findings, train);
    const key = findings[diagnosis.field];
    const conclusion =
      `${spec.variable}为 ${pretty(x)}${unit(spec.unit) ? ' ' + spec.unit : ''} 时，模型预测${key.label}为 ${pretty(key.predicted)} ${key.unit}。` +
      (key.delta == null
        ? '暂无同条件的现实对照。'
        : `与${key.reference.name} 的参考值${key.delta === 0 ? '一致' : (key.delta > 0 ? '相比偏高 ' : '相比偏低 ') + pretty(Math.abs(key.delta)) + ' ' + key.unit}。`) +
      (key.observed == null
        ? '目标处尚无独立复验值。'
        : `预测减去${spec.mode === 'rule' ? '规则复算值' : '留出值'}为 ${pretty(key.modelDelta)} ${key.unit}。`);
    for (const r of findings) {
      if (r.referenceResidual == null)
        r.interpretation = r.reference
          ? '此处只有现实对照，仍需独立样本区分模型误差和物质差异。'
          : '缺少可比资料，暂时无法判断与现实的偏差。';
      else if (spec.mode === 'samples')
        r.interpretation =
          r.referenceResidual === 0
            ? '留出行与参考值相同，误差来自数值预测。'
            : '留出观测与参考值不同，应先核对实验条件和数据来源。';
      else
        r.interpretation =
          Math.abs(r.modelDelta) > Math.abs(r.referenceResidual)
            ? '模型逼近规则的误差更大，建议增加目标附近的训练点。'
            : '当前规则与参考值之间的差距更大，应优先核对近似假设和参数。';
    }
    return {
      version,
      spec,
      method: legacyOrder ? 'RBF-kernel-ridge/1' : 'RBF-kernel-ridge/2',
      train,
      trace,
      findings,
      diagnosis,
      conclusion,
    };
  }
  function predictAt(result, x) {
    return committee(result.train, result.spec)(x).y;
  }
  // Keep formula proposals separate from numerical forecasts. No reference values are sent.
  const ideaSchema = object({
    label: text(36),
    unit: text(24),
    rule: text(180),
    reference: pick('none', ...Object.keys(refs)),
    reason: text(320),
  });
  function proposalBase(draft) {
    if (draft.mode !== 'rule') fail('只有规则模式能添加推算公式');
    const target = structuredClone(draft);
    const last = target.fields.at(-1);
    if (last && !last.rule.trim()) {
      if (last.reference !== 'none' || last.label.trim() || last.unit.trim())
        fail('请先完成当前性质，或留一行全空的性质给 AI 提议');
      target.fields.pop();
    }
    if (target.fields.length >= 4) fail('当前方案已有四项性质');
    const check = {
      ...target,
      fields: target.fields.length ? target.fields : [field('临时校验', '1', 'x')],
    };
    validate(check);
    solver(check)(target.x);
    return target;
  }
  function designBrief(draft) {
    const { variable, unit, lo, hi, x, parameters, fields, question } = proposalBase(draft);
    const references = Object.entries(refs).map(([code, r]) => ({
      code,
      material: r.name,
      property: r.metric,
      unit: r.unit,
      conditions: r.conditions,
    }));
    return {
      question,
      variable,
      unit,
      target: x,
      range: [lo, hi],
      parameters: parameters.map(({ label, value, unit }, i) => ({
        symbol: symbols[i],
        label,
        value,
        unit,
      })),
      existing: fields.map(({ label, unit, rule }, i) => ({
        symbol: 'y' + (i + 1),
        label,
        unit,
        rule,
      })),
      references,
    };
  }
  function extend(draft, idea) {
    const target = proposalBase(draft);
    if (S.check(ideaSchema, idea)) fail('提议需要有效的 label、unit、rule、reference 和 reason');
    if (!/\b(?:x|[a-f]|y[1-3])\b/.test(idea.rule)) fail('新公式必须引用已有的量');
    const { label, unit, rule, reference, reason } = idea;

    target.fields.push({ ...field(label, unit, rule, reference), hypothesis: reason });
    validate(target);
    const solve = solver(target);
    for (let i = 0; i <= 40; i++) solve(target.lo + ((target.hi - target.lo) * i) / 40);
    solve(target.x);
    return target;
  }

  // A remote language model can only propose one constrained follow-up.
  function brief(result) {
    const { spec, findings, diagnosis, train } = result;
    const eligible =
      spec.mode === 'samples'
        ? spec.rows
            .map((r) => r.x)
            .filter(
              (x) => x >= spec.lo && x <= spec.hi && x !== spec.x && !train.some((t) => t.x === x),
            )
        : null;
    return {
      question: spec.question,
      variable: spec.variable,
      unit: spec.unit,
      range: [spec.lo, spec.hi],
      target: spec.x,
      findings: findings.map((r) => ({
        label: r.label,
        unit: r.unit,
        predicted: r.predicted,
        observed: r.observed,
        reference: r.reference?.value ?? null,
        material: r.reference?.name ?? null,
        condition: r.reference?.conditions ?? null,
      })),
      nextQuestion: diagnosis.question,
      alreadySampled: train.map((t) => t.x),
      remainingSamples: eligible,
    };
  }
  function review(result, proposal) {
    if (
      !proposal ||
      typeof proposal !== 'object' ||
      Array.isArray(proposal) ||
      Object.keys(proposal).some((k) => !['hypothesis', 'question', 'x', 'field'].includes(k))
    )
      fail('外部建议字段不正确');
    const { hypothesis, question, x, field } = proposal;
    for (const s of [hypothesis, question])
      if (typeof s !== 'string' || !s.trim() || s.length > 320)
        fail('请给出不超过 320 字的假设及问题');
    const { spec } = result;
    if (!Number.isInteger(field) || !spec.fields[field]) fail('外部建议必须选用本次已有的性质');
    if (
      !Number.isFinite(x) ||
      x < spec.lo ||
      x > spec.hi ||
      x === spec.x ||
      result.train.some((t) => t.x === x)
    )
      fail('复验点必须位于区间内，且是未使用的新点');
    const forecast = predictAt(result, x)[field];
    const observed =
      spec.mode === 'rule' ? solver(spec)(x)[field] : spec.rows.find((r) => r.x === x)?.y[field];
    if (observed == null) fail('尚无该输入的观测，请提供未使用的样本点');
    return {
      proposal: { hypothesis, question, x, field },
      predicted: forecast,
      observed,
      delta: forecast - observed,
    };
  }
  function report(result, followup = null) {
    const { spec, findings, train, trace, diagnosis } = result;
    const clean = (v) =>
      String(v ?? '')
        .replace(/[\r\n]/g, ' ')
        .replace(/[\\`*_[\]<>|]/g, '\\$&');
    const lines = [
      `# ${clean(spec.name)} · AI 性质探究报告`,
      '',
      clean(spec.question),
      '',
      clean(result.conclusion),
      '',
      '## 实验设置',
      '',
      `输入为${clean(spec.variable)}，目标 ${spec.x} ${clean(spec.unit)}，研究范围 [${spec.lo}, ${spec.hi}]。`,
      `数据与假设来自 ${clean(spec.source || '玩家定义的性质公式')}。`,
      '',
      `本机核回归模型 ${result.method} 从 4 个初始点开始，经过 ${trace.length} 轮共使用 ${train.length} 个训练点。目标值与对照值在预测完成后读取。`,
    ];
    spec.parameters.forEach((p, i) =>
      lines.push(`- ${symbols[i]}　${clean(p.label)}　${p.value} ${clean(p.unit)}`),
    );
    spec.fields.forEach((p, i) => {
      if (p.rule) lines.push(`- y${i + 1}　${clean(p.label)}　\`${p.rule}\`　${clean(p.unit)}`);
      if (p.hypothesis) lines.push(`  - 外部模型提议，待验证。${clean(p.hypothesis)}`);
    });
    lines.push(
      '',
      '## 预测与核对',
      '',
      '| 性质 | 单位 | 初始预测 | 最终预测 | 复验值 | 现实参考 | 相对差 |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: |',
    );
    for (const r of findings)
      lines.push(
        `| ${clean(r.label)} | ${clean(r.unit)} | ${pretty(r.prior)} | ${pretty(r.predicted)} | ${pretty(r.observed)} | ${pretty(r.reference?.value)} | ${r.percent == null ? '—' : pretty(r.percent) + '%'} |`,
      );
    lines.push(
      '',
      '相对差按预测值减去参考值，再除以参考值的绝对值计算。表中横线表示缺少可比数据或分母为零。',
      '',
    );
    for (const r of findings) {
      lines.push(
        `### ${clean(r.label)} · ${clean(r.unit)}`,
        '',
        `两种预测模型的差距为 ${pretty(r.disagreement)} ${clean(r.unit)}。`,
      );
      if (r.observed != null)
        lines.push(
          `${spec.mode === 'rule' ? '规则复算' : '留出观测'}得到 ${pretty(r.observed)}，预测减复验为 ${pretty(r.modelDelta)}。`,
        );
      const ref = r.reference;
      if (ref)
        lines.push(
          `对照物质为${clean(ref.name)}，条件为${clean(ref.conditions)}。参考值 ${ref.value}。预测减参考为 ${pretty(r.delta)}。` +
            (r.referenceResidual == null
              ? ''
              : '复验减参考为 ' + pretty(r.referenceResidual) + '。'),
          ref.url ? `[${clean(ref.source)}](${ref.url})` : `玩家提供的来源　${clean(ref.source)}`,
        );
      if (r.peers.length > 1)
        lines.push(
          '',
          '按这项性质的绝对差列出最接近的参考对象。',
          '',
          ...r.peers
            .slice(0, 3)
            .map(
              (p) =>
                `- [${clean(p.name)}](${p.url})　${pretty(p.value)} ${clean(r.unit)}，相差 ${pretty(p.distance)} ${clean(r.unit)}`,
            ),
        );
      lines.push('', clean(r.interpretation), clean(r.note), '');
    }
    lines.push('## 自主探究', '');
    trace.forEach((t) => lines.push(`${t.round}. ${clean(t.question)} ${clean(t.outcome)}`));
    lines.push('', clean(diagnosis.question), '', clean(diagnosis.suggestion));
    if (diagnosis.choices.length) {
      const f = findings[diagnosis.field];
      lines.push(
        '',
        '### 单变量试探',
        '',
        `只改变一项条件，按规则复算${clean(f.label)}（${clean(f.unit)}）。这些结果不参与本轮拟合。`,
        '',
        '| 条件 | 原值 | 调整值 | 复算结果 | 变化量 |',
        '| --- | ---: | ---: | ---: | ---: |',
      );
      for (const r of diagnosis.choices)
        lines.push(
          `| ${clean(r.label)}（${clean(r.unit)}） | ${pretty(r.from)} | ${pretty(r.to)} | ${pretty(r.value)} | ${pretty(r.change)} |`,
        );
    }
    if (followup) {
      const { proposal: p } = followup;
      lines.push(
        '',
        '## 外部模型建议与本地复验',
        '',
        clean(p.question),
        '',
        clean(p.hypothesis),
        '',
        `在 x = ${p.x} 复验${clean(spec.fields[p.field].label)}，预测 ${pretty(followup.predicted)}，复验 ${pretty(followup.observed)}，差值 ${pretty(followup.delta)}。外部假设尚未获证实。`,
      );
    }
    lines.push(
      '',
      '## 训练点',
      '',
      `| x | ${spec.fields.map((f) => clean(f.label)).join(' | ')} |`,
      `| --- | ${spec.fields.map(() => '---').join(' | ')} |`,
    );
    train.forEach((p) => lines.push(`| ${[p.x, ...p.y].join(' | ')} |`));
    lines.push(
      '',
      '## 限制',
      '',
      '本机模型按所选变量和数值样本学习。两模型分歧不能当作置信区间。自设或由模型提议的公式需另行核对量纲和实验条件。单项性质相近不足以确认物质身份。',
    );
    return lines.join('\n') + '\n';
  }
  function specimen(result) {
    const { spec, findings } = result;
    return {
      kind: 'specimen',
      name: spec.name,
      parameters: structuredClone(spec.parameters),
      variable: { label: spec.variable, unit: spec.unit, value: spec.x },
      properties: findings.map((f) => ({
        label: f.label,
        unit: f.unit,
        value: f.predicted,
        verified: f.observed,
        reference: f.reference?.value ?? null,
      })),
      method: result.method,
      classification: 'model-estimate',
    };
  }
  // Only extract inputs. Imported results and external hypotheses have no authority.
  function importSpec(data) {
    if (data?.format === version) return data.result?.spec;
    if (data?.format !== 'world-lab/research-1') return data;
    if (!Array.isArray(data.records)) fail('没有可读取的记录');
    const rows = new Map(data.records.map((r) => [r.id, r]));
    let row = data.selection
      ? rows.get(data.selection)
      : data.records.findLast((r) => r.kind === 'inquiry');
    if (row?.kind === 'specimen') row = rows.get(row.parents?.[0]);
    if (row?.kind !== 'inquiry') fail('请选择探究报告或粒子样本的导出文件');
    return row.result.spec;
  }
  function response(spec) {
    const r = run(spec);
    return {
      version,
      report: report(r),
      predictions: r.findings.map((f) => ({
        label: f.label,
        unit: f.unit,
        predicted: f.predicted,
        observed: f.observed,
        reference: f.reference?.value ?? null,
        delta: f.delta,
      })),
      train: r.train,
      rounds: r.trace.map((t) => ({ x: t.x, question: t.question, outcome: t.outcome })),
    };
  }

  return {
    version,
    refs,
    presets,
    thermal:thermal.map((row)=>row.slice()),
    symbols,
    run,
    report,
    compile,
    solver,
    model,
    brief,
    review,
    predictAt,
    input,
    point,
    response,
    specimen,
    pretty,
    follow,
    importSpec,
    designBrief,
    extend,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Inquiry;
