'use strict';
// A profile is a value snapshot. Its one optional fitted field carries raw
// samples, never executable expressions, model weights or a trusted score.
const LiveProfiles = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const L = node ? require('./learning.js') : ObservationLearning;
  const B = D.macro.body;
  const version = 'world-lab/material-1';
  const names = { rho: '密度', rest: '恢复系数', mu: '摩擦系数', cd: '阻力系数' };
  const units = { rho: 'kg/m³', rest: '1', mu: '1', cd: '1' };
  const max = { rho: 1e9, rest: 1, mu: 2, cd: 5 };
  const supported = (o) => B.body(o) || o?.k === 'board' || o?.k === 'plane';
  const fields = (o) => (B.body(o) ? Object.keys(names) : ['rest', 'mu']);
  const near = (a, b) =>
    a === b ||
    (Number.isFinite(a) &&
      Number.isFinite(b) &&
      Math.abs(a - b) <= 1e-10 * Math.max(1e-10, Math.abs(a), Math.abs(b)));
  const clean = (x, n = 36) => {
    if (typeof x !== 'string' || !x.trim() || x.length > n || /[\u0000-\u001f<>]/.test(x))
      throw Error('请检查名称、单位与来源，不能空缺或含尖括号与控制字符');
    return x.trim();
  };
  function quantity(k, v) {
    if (!Number.isFinite(v) || v < 0 || (k === 'rho' && v < 1e-9) || v > max[k])
      throw Error(names[k] + '超出范围，请检查数据和单位');
    return v;
  }
  function multiplier(k, u) {
    if (!Object.hasOwn(names, k)) throw Error('请选择一个可计算的性质');
    const text = clean(u).toLowerCase().replace(/\s|\^/g, '').replace(/³/g, '3');
    if (k === 'rho') {
      if (['kg/m3', 'g/l'].includes(text)) return 1;
      if (['g/cm3', 'kg/l', 'g/ml'].includes(text)) return 1000;
      throw Error('密度只接受 kg/m³、g/cm³、g/L、kg/L 或 g/mL，请检查输出单位');
    }
    if (['1', '无量纲', '无单位', '-', '—'].includes(text)) return 1;
    if (['%', '％'].includes(text)) return 0.01;
    throw Error(names[k] + '只接受无量纲单位 1 或百分号 %');
  }
  const tuples = (rows) => rows.map(({ x, y }) => [x, y]);
  function points(values, limit, min = 1) {
    if (
      !Array.isArray(values) ||
      values.length > limit ||
      values.some((p) => !Array.isArray(p) || p.length !== 2)
    )
      throw Error('材料的原始数据格式不符');
    return L.samples(
      values.map(([x, y]) => ({ x, y })),
      min,
    );
  }
  function review(raw) {
    if (
      !raw ||
      !Object.hasOwn(names, raw.key) ||
      typeof raw.mode !== 'string' ||
      !(raw.mode === 'auto' || Object.hasOwn(L.names, raw.mode))
    )
      throw Error('材料模型类型有误');
    const { key, at, mode } = raw;
    const unitY = clean(raw.unitY),
      factor = multiplier(key, unitY);
    const train = points(raw.training, 48, 4),
      test = points(raw.hold, 12, 0),
      ref = points(raw.reference, 64, 0);
    if (test.some((r) => train.some((s) => near(r.x, s.x))))
      throw Error('留出点不能进入材料训练集');
    if (!Number.isFinite(at) || at < train[0].x || at > train.at(-1).x)
      throw Error(
        '材料只接受训练范围 ' +
          train[0].x +
          ' 至 ' +
          train.at(-1).x +
          ' 内的推测值。超出范围请先补观测',
      );
    const fit = L.train(train, mode);
    const value = quantity(key, L.predict(fit.model, at) * factor);
    const score = (rows) => {
      if (!rows.length) return null;
      const results = rows.map(({ x, y }) => ({
        x,
        y: y * factor,
        predicted: L.predict(fit.model, x) * factor,
      }));
      if (!results.every((r) => Number.isFinite(r.predicted))) throw Error('对照数据超出范围');
      const atQuery = results.find((r) => near(r.x, at));
      return {
        n: rows.length,
        mae: L.error(results).mae,
        atQuery: atQuery ? { value: atQuery.y, error: value - atQuery.y } : null,
      };
    };
    const evidence = {
      key,
      mode,
      at,
      x: clean(raw.x),
      y: clean(raw.y),
      unitX: clean(raw.unitX),
      unitY,
      source: clean(raw.source, 180),
      training: tuples(train),
      hold: tuples(test),
      reference: tuples(ref),
      ...(ref.length ? { referenceSource: clean(raw.referenceSource, 180) } : {}),
    };
    return {
      value,
      kind: fit.kind,
      span: fit.span,
      hold: score(test),
      reference: score(ref),
      evidence,
    };
  }
  function learn(r, key, at) {
    if (r?.def?.kind !== 'table' || !r.fit) throw Error('请先用 AI 学习中的自定义性质训练模型');
    const { x, y, unitX, unitY, source } = r.def;
    return review({
      key,
      at,
      x,
      y,
      unitX,
      unitY,
      source,
      mode: r.mode,
      training: tuples(r.training),
      hold: tuples(r.validation),
      reference: tuples(r.reference),
      referenceSource: r.referenceSource,
    });
  }
  function restore(source) {
    if (source?.version !== version) throw Error('请选择 World Lab 材料 JSON');
    const p = { version, name: clean(source.name), source: clean(source.source, 180) };
    for (const k of Object.keys(names)) {
      if ((k === 'rho' || k === 'cd') && source[k] === undefined) continue;
      p[k] = quantity(k, source[k]);
    }
    if (source.learn !== undefined) {
      const q = review(source.learn),
        k = q.evidence.key;
      if (!near(q.value, p[k])) throw Error('材料数值与原始样本重算值不符');
      p[k] = q.value;
      p.learn = q.evidence;
    }
    return p;
  }
  function extract(o) {
    if (!supported(o)) throw Error('先选择运动体或表面');
    const data = {
      version,
      name: B.name(o) + ' 材料',
      source: '玩家自设 · 待独立验证',
      rest: o.rest,
      mu: o.mu,
    };
    if (B.materials[o.material]) data.source = B.materials[o.material].name + ' · 场景预设';
    if (B.body(o)) {
      data.rho = o.massKg / B.volume(o);
      data.cd = o.cd;
    }
    return restore(data);
  }
  function evaluate(o, p) {
    if (!supported(o))
      throw Error('选择中包含仪表或其他非材料对象，请只选球、方块、车轮、平面或有限板');
    if (o.k === 'plane' && p.mu > 1) throw Error('绝对平面摩擦范围为 0 至 1，未改变任何对象');
    if (p.learn && !fields(o).includes(p.learn.key)) throw Error('该推测性质需要应用给运动体');
    const attr = { material: 'custom', profile: p, mu: p.mu, rest: p.rest };
    if (B.body(o)) {
      if (p.rho !== undefined) Object.assign(attr, { rho: p.rho, massMode: 'density' });
      if (p.cd !== undefined) attr.cd = p.cd;
    }
    return B.apply({ ...o }, attr);
  }
  function apply(w, ids, source) {
    const p = restore(source);
    if (!w.macro || !Array.isArray(ids) || !ids.length) throw Error('请先在宏观场景选中目标');
    const targets = [...new Set(ids)].map((id) => D.byId(w, id));
    const changes = targets.map((o) => evaluate(o, p));
    const bodies = w.bodies.map((o) => (targets.includes(o) ? changes[targets.indexOf(o)] : o));
    if (!D.macro.valid({ ...w, bodies })) throw Error('材料和装置不兼容，场景保持原样');
    targets.forEach((o, i) => Object.assign(o, changes[i]));
    return changes;
  }
  function override(o) {
    return o.profile
      ? fields(o).filter(
          (k) =>
            o.profile[k] !== undefined &&
            ((k === 'rho' && o.massMode !== 'density') || !near(o.profile[k], o[k])),
        )
      : [];
  }
  function describe(o) {
    const p = o.profile;
    if (!p) return '';
    const changed = override(o);
    let line =
      B.name(o) +
      ' · ' +
      p.name +
      '。' +
      fields(o)
        .filter((k) => p[k] !== undefined)
        .map(
          (k) =>
            names[k] +
            ' ' +
            Number((k === 'rho' ? o.massKg / B.volume(o) : o[k]).toPrecision(6)) +
            (k === 'rho' ? ' kg/m³' : ''),
        )
        .join('，') +
      '。';
    if (changed.length) line += changed.map((k) => names[k]).join('、') + '有单独调整。';
    if (p.learn) {
      const q = review(p.learn),
        k = q.evidence.key;
      line +=
        '原材料的' +
        names[k] +
        '由 ' +
        q.evidence.x +
        ' = ' +
        q.evidence.at +
        ' ' +
        q.evidence.unitX +
        ' 推测，' +
        q.evidence.training.length +
        ' 条训练观测，' +
        (q.hold
          ? q.hold.n + ' 条留出 MAE ' + Number(q.hold.mae.toPrecision(5)) + ' ' + units[k]
          : '未做留出核对') +
        '。';
      if (q.reference)
        line += '外部对照 MAE ' + Number(q.reference.mae.toPrecision(5)) + ' ' + units[k] + '。';
      line += '样本来源为' + q.evidence.source + '，真实性待核实。';
    }
    return line;
  }
  function library(storage) {
    const key = 'world-lab.profiles.v1';
    let list = [],
      unreadable = false;
    try {
      list = JSON.parse(storage.getItem(key) || '[]');
      if (!Array.isArray(list) || list.length > 48) throw Error();
      list = list.map(restore);
    } catch {
      list = [];
      unreadable = true;
    }
    const write = (next) => {
      if (next.length > 48) throw Error('最多保存 48 种材料，请导出后再移除不用的记录');
      list = next;
      if (unreadable) return false;
      try {
        storage.setItem(key, JSON.stringify(list));
        return true;
      } catch {
        return false;
      }
    };
    return {
      all: () => structuredClone(list),
      save(profile) {
        const p = restore(profile);
        if (list.some((item) => item.name === p.name && JSON.stringify(item) !== JSON.stringify(p)))
          throw Error('同名材料已存在，请给新版本另起一个名称');
        return write([p, ...list.filter((item) => item.name !== p.name)]);
      },
      remove(name) {
        return write(list.filter((item) => item.name !== name));
      },
    };
  }
  return {
    version,
    names,
    units,
    fields,
    supported,
    multiplier,
    learn,
    review,
    restore,
    extract,
    evaluate,
    apply,
    override,
    describe,
    library,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveProfiles;
