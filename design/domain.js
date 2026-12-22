// Shared by the browser editor, the HTTP API and the MCP stdio adapter.
const LabSpec = (() => {
  'use strict';
  const object = (properties) => ({
    type: 'object',
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  });
  const list = (items, maxItems, minItems = 0) => ({ type: 'array', items, minItems, maxItems });
  const str = (maxLength) => ({ type: 'string', minLength: 1, maxLength, pattern: '\\S' });
  const num = (minimum, maximum) => ({ type: 'number', minimum, maximum });
  const pick = (...values) => ({ type: 'string', enum: values });
  const fixed = (value) => ({ type: typeof value, const: value });
  const bool = { type: 'boolean' };
  const H =
    typeof module !== 'undefined' && module.exports ? require('../src/hydrogen.js') : Hydrogen;
  const controlsSchema = object({
    barrier: bool,
    speed: num(-0.5, 0.5),
    strength: num(0.4, 1.6),
    damping: num(0, 0.15),
  });
  // Input v1 remains compatible. A full snapshot never falls back to preset coordinates.
  const angle = num(-180, 180),
    velocity = controlsSchema.properties.speed;
  const pose = { x: num(-4.5, 4.5), y: num(-3, 3), z: num(-3, 4.5), a: angle, locked: bool };
  const spin = { oneOf: [{ type: 'null' }, { type: 'number', enum: [-0.5, 0.5] }] };
  const particleState = { vx: num(-9, 9), vy: num(-9, 9), vz: num(-9, 9), ms: spin };
  const part = object({
    k: pick('p', 'e'),
    x: num(-10, 10),
    y: num(-10, 10),
    z: num(-10, 10),
    a: angle,
    locked: bool,
  });
  // Existing pair/2 files contain only relative poses. New preparation attributes are optional.
  Object.assign(part.properties, particleState, { preparedBz: num(-100, 100) });
  const position = { x: num(-4.5, 4.5), y: num(-3, 3), z: num(-3, 4.5) };
  const free = object({ k: pick('p', 'e'), ...position });
  Object.assign(free.properties, particleState);
  const wall = object({
    k: fixed('plane'),
    ...position,
    rx: angle,
    ry: angle,
    a: angle,
    separate: pick('block', 'allow'),
  });
  const observation = object({
    objects: list({ oneOf: [free, wall] }, 8, 1),
    index: { type: 'integer', minimum: 0, maximum: 7 },
    bzTesla: num(-100, 100),
  });
  const atom = object({
    k: fixed('h'),
    ...pose,
    vx: velocity,
    vy: velocity,
    vz: velocity,
    parts: list(part, 2),
  });
  atom.properties.originId = str(64);
  const plane = object({
    k: fixed('plane'),
    ...pose,
    rx: angle,
    ry: angle,
    separate: pick('block', 'allow'),
  });
  const spatial = object({
    layout: fixed('pair/2'),
    atoms: list(atom, 2, 2),
    planes: list(plane, 6),
    rules: object({
      strength: controlsSchema.properties.strength,
      damping: controlsSchema.properties.damping,
    }),
  });
  const scene = { oneOf: [controlsSchema, spatial] };
  function capture(source) {
    const copyPose = ({ k, x, y, z, a, locked }) => ({ k, x, y, z, a, locked: !!locked });
    const result = {
      layout: 'pair/2',
      atoms: source.a
        .slice(0, 2)
        .map((h) => ({
          ...copyPose(h),
          ...(h.originId ? { originId: h.originId } : {}),
          vx: h.vx,
          vy: h.vy,
          vz: h.vz,
          parts: (h.parts || []).map((o) => ({
            ...copyPose(o),
            vx: o.vx ?? 0,
            vy: o.vy ?? 0,
            vz: o.vz ?? 0,
            ms: o.ms ?? null,
            ...(o.preparedBz == null ? {} : { preparedBz: o.preparedBz }),
          })),
        })),
      planes: source.a
        .slice(2)
        .map((p) => ({ ...copyPose(p), rx: p.rx, ry: p.ry, separate: p.separate })),
      rules: { strength: source.rules.strength, damping: source.rules.damping },
    };
    snapshot(result);
    return result;
  }
  function snapshot(data) {
    const err = check(data?.layout ? spatial : controlsSchema, data);
    if (err) throw new RangeError(err);
    let src;
    if (data.layout) {
      for (const h of data.atoms) {
        if (
          h.parts.length &&
          h.parts
            .map((x) => x.k)
            .sort()
            .join('') !== 'ep'
        )
          throw new RangeError('自制 H 必须包含一个质子与一个电子');
      }
      src = structuredClone({ a: [...data.atoms, ...data.planes], rules: data.rules });
    } else {
      src = H.preset(data.barrier ? 'A' : 'B');
      src.a[0].vx = data.speed;
      src.rules = { strength: data.strength, damping: data.damping };
    }
    const problem = H.validate(src);
    if (problem) throw new RangeError(problem);
    return src;
  }
  function controls(data) {
    if (!data.layout) return { ...data };
    return {
      speed: data.atoms[0].vx,
      barrier: data.planes[0]?.separate === 'block',
      ...data.rules,
    };
  }
  function change(data, key, value) {
    if (
      !Object.hasOwn(controlsSchema.properties, key) ||
      check(controlsSchema.properties[key], value)
    )
      throw new RangeError('变量类型或范围有误');
    const result = structuredClone(data);
    if (!result.layout) result[key] = value;
    else if (key === 'barrier') {
      if (!result.planes.length) throw new RangeError('请在三维实验台添加绝对平面，或改用其他变量');
      result.planes[0].separate = value ? 'block' : 'allow';
    } else if (key === 'speed') result.atoms[0].vx = value;
    else result.rules[key] = value;
    return result;
  }
  const kinds = {
    predict: {
      title: '预测轨迹',
      note: '离线 RBF 模型 · 在模拟前锁定预测',
      needs: [],
      options: {},
    },
    simulate: { title: '运行模拟', note: '用同一初态独立求解 40 fs', needs: [], options: {} },
    verify: {
      title: '核验预测',
      note: '逐帧比较两个原子的位置',
      needs: ['predict', 'simulate'],
      options: { threshold: num(0.0001, 1) },
      init: { threshold: 0.05 },
    },
    change: {
      title: '改变一个条件',
      note: '创建副本，保持原实验不变',
      needs: ['simulate'],
      options: {
        field: pick('barrier', 'speed', 'strength', 'damping'),
        value: { oneOf: [bool, num(-0.5, 1.6)] },
      },
      init: { field: 'speed', value: 0.3 },
    },
    reality: {
      title: '与现实对比',
      note: '检查物质与物理量，再读 NIST 参考值',
      needs: ['simulate'],
      options: {},
    },
    analyze: {
      title: '分析与建议',
      note: '从已有证据提出原因假设与复验方法',
      needs: ['simulate'],
      options: {
        focus: pick('outcome', 'accuracy', 'reality', 'change'),
        when: pick('always', 'bound', 'unbound'),
      },
      init: { focus: 'outcome', when: 'always' },
    },
    summary: {
      title: '生成总结',
      note: '汇总条件、结果、依据和限制',
      needs: ['simulate'],
      options: { style: pick('short', 'audit') },
      init: { style: 'audit' },
    },
  };
  const kindIds = Object.keys(kinds);
  const step = { oneOf: kindIds.map((k) => object({ kind: fixed(k), ...kinds[k].options })) };
  const flow = object({
    format: fixed('world-lab/1'),
    name: str(56),
    revision: { type: 'integer', minimum: 1, maximum: 1000000 },
    question: str(240),
    scene,
    steps: list(step, kindIds.length),
  });
  const stepOf = (kind, params = {}) => ({ kind, ...kinds[kind].init, ...params });
  const base = { barrier: false, speed: 0.085, strength: 1, damping: 0.055 };
  const blank = (name = '未命名工作流') => ({
    format: 'world-lab/1',
    name,
    revision: 1,
    question: '',
    scene: { ...base },
    steps: [],
  });
  function recipe(name, question, scene, arr) {
    return {
      ...blank(name),
      question,
      scene: { ...base, ...scene },
      steps: arr.map((s) => (typeof s === 'string' ? stepOf(s) : s)),
    };
  }
  const presets = [
    recipe('双氢预测与复核', '两颗氢原子会持续束缚吗？模型的预测偏差有多大？', {}, [
      'predict',
      'simulate',
      'verify',
      'reality',
      stepOf('analyze', { focus: 'accuracy' }),
      'summary',
    ]),
    recipe('单变量推演', '只提高第一颗原子的初速度，能否改变结果？', {}, [
      'predict',
      'simulate',
      'change',
      stepOf('analyze', { focus: 'change' }),
      'summary',
    ]),
    recipe('失败原因排查', '两颗原子为何没有结合？移除隔离会怎样？', { barrier: true }, [
      'simulate',
      stepOf('change', { field: 'barrier', value: false }),
      stepOf('analyze', { focus: 'change', when: 'unbound' }),
      'summary',
    ]),
    recipe('现实数据核对', '模型中的氢分子与现实参考值相差多少？', {}, [
      'simulate',
      'reality',
      stepOf('analyze', { focus: 'reality' }),
      stepOf('summary', { style: 'short' }),
    ]),
  ];
  const input = object({ workflow: flow });
  const draft = object({ ...flow.properties, question: { type: 'string', maxLength: 240 } });
  const sign = pick('barrier', 'bound', 'scattered', 'missed', 'pending');
  const factKeys = ['predict', 'simulate', 'verify', 'change', 'reality'];
  const advice = object({
    hypothesis: str(420),
    evidence: list(pick(...factKeys), 5, 1),
    nextTest: str(280),
  });
  const noteRequest = object({
    task: fixed('hypothesize'),
    question: str(240),
    scene: controlsSchema,
    focus: kinds.analyze.options.focus,
    observations: list(object({ step: pick(...factKeys), text: str(520) }), 5, 1),
  });
  // Evaluate the small closed subset of JSON Schema used here, including unknown key rejection.
  function check(s, v, path = '$') {
    const fail = (m) => path + ' ' + m;
    if (s.oneOf)
      return s.oneOf.filter((b) => !check(b, v, path)).length === 1
        ? ''
        : fail('结构或参数不符合定义');
    if (s.type === 'null') return v === null ? '' : fail('需要空值');
    if (s.type === 'object') {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return fail('需要对象');
      for (const k of Object.keys(v))
        if (!Object.hasOwn(s.properties, k)) return fail('含未声明字段 ' + k);
      for (const k of s.required) if (!Object.hasOwn(v, k)) return fail('缺少 ' + k);
      for (const k of Object.keys(v)) {
        const e = check(s.properties[k], v[k], path + '.' + k);
        if (e) return e;
      }
    } else if (s.type === 'array') {
      if (!Array.isArray(v) || v.length < s.minItems || v.length > s.maxItems)
        return fail('列表长度超出限制');
      for (let i = 0; i < v.length; i++) {
        const e = check(s.items, v[i], path + '[' + i + ']');
        if (e) return e;
      }
    } else if (s.type === 'integer' || s.type === 'number') {
      if (
        !Number.isFinite(v) ||
        (s.type === 'integer' && !Number.isInteger(v)) ||
        v < s.minimum ||
        v > s.maximum
      )
        return fail('范围为 ' + s.minimum + ' 至 ' + s.maximum);
    } else if (typeof v !== s.type) return fail('值的类型有误');
    if (
      s.type === 'string' &&
      ((s.pattern && !/\S/.test(v)) || [...v].length < s.minLength || [...v].length > s.maxLength)
    )
      return fail('文本为空或过长');
    if (s.enum && !s.enum.includes(v)) return fail('选项不存在');
    if (Object.hasOwn(s, 'const') && s.const !== v) return fail('需要 ' + s.const);
    return '';
  }
  function problems(f) {
    const error = check(draft, f);
    if (error) return [error];
    const out = [],
      seen = new Set();
    if (!f.question.trim()) out.push('填写本次要验证的问题');
    if (!f.steps.length) out.push('从空白开始，添加预测或模拟步骤');
    try {
      snapshot(f.scene);
    } catch (err) {
      out.push(err.message);
    }
    for (const [i, s] of f.steps.entries()) {
      const k = s.kind,
        def = kinds[k],
        label = '第 ' + (i + 1) + ' 步「' + def.title + '」';
      if (seen.has(k)) out.push(label + '重复');
      const deps = [...def.needs];
      if (k === 'analyze' && s.focus !== 'outcome')
        deps.push(s.focus === 'accuracy' ? 'verify' : s.focus);
      for (const d of deps)
        if (!seen.has(d)) out.push(label + '之前需要「' + kinds[d].title + '」');
      if (k === 'predict' && seen.has('simulate')) out.push('预测必须在模拟前完成');
      if (k === 'change') {
        try {
          snapshot(change(f.scene, s.field, s.value));
          if (s.value === controls(f.scene)[s.field]) out.push(label + '的对照值与初态相同');
        } catch (err) {
          out.push(label + '的对照值类型或范围有误 · ' + err.message);
        }
      }
      if (k === 'summary' && i !== f.steps.length - 1) out.push('总结需要放在最后');
      seen.add(k);
    }
    return out;
  }
  return {
    object,
    list,
    pick,
    scene,
    controlsSchema,
    capture,
    snapshot,
    controls,
    change,
    spatial,
    observation,
    spin,
    flow,
    draft,
    input,
    advice,
    noteRequest,
    sign,
    kindIds,
    kinds,
    stepOf,
    base,
    blank,
    presets,
    problems,
    check,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LabSpec;
