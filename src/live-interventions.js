'use strict';
// Only bounded physical operations can cross an experiment boundary.
// A schedule contains neither observations nor later snapshots of the scene.
const LiveInterventions = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics') : LiveDynamics;
  const B = node ? require('./live-builder') : LiveBuilder;
  const M = D.macro;
  const own = (obj, k) => Object.hasOwn(obj, k);
  const record = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
  const exact = (o, keys) =>
    record(o) && Object.keys(o).length === keys.length && keys.every((k) => own(o, k));
  const fail = (ok, msg) => {
    if (!ok) throw Error(msg);
  };
  const id = (n) => Number.isSafeInteger(n) && n > 0 && n <= 1e6;
  const types = {
    blank: ['ball', 'box', 'wheel', 'plane', 'board', 'timer', 'meter'],
    micro: ['e', 'p', 'neutron', 'ion', 'o', 'n', 'h', 'c', 'm', 'plane', 'probe'],
  };
  const mutable = new Set([
    'vx',
    'vy',
    'vz',
    'subject',
    'channel',
    'every',
    'x',
    'y',
    'z',
    'solid',
    'separate',
    'rest',
    'mu',
  ]);
  const devices = ['meter', 'timer', 'probe', 'board', 'plane'];
  function links(w) {
    return (w.chem?.edges || [])
      .map(({ a, b, order }) => [Math.min(a, b), Math.max(a, b), order || 1])
      .sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  }
  function number(v, f) {
    if (!f) return false;
    if (f.options) return typeof v === 'string' && own(f.options, v);
    return Number.isFinite(v) && v >= f.min && v <= f.max;
  }
  function validCommand(cmd, kit) {
    fail(
      own(types, kit) &&
        exact(cmd, [
          'at',
          'next',
          'require',
          'links',
          'parts',
          'edit',
          'env',
          'tune',
          'pull',
          ...(cmd?.pulse !== undefined ? ['pulse'] : []),
        ]),
      '分段干预格式错误',
    );
    fail(
      Number.isInteger(cmd.at) && cmd.at >= 1 && cmd.at <= 3600 && id(cmd.next),
      '分段时钟或编号无效',
    );
    fail(
      Array.isArray(cmd.require) &&
        cmd.require.length <= 24 &&
        cmd.require.every((x) => Array.isArray(x) && x.length === 2) &&
        cmd.require.every(([i, k]) => id(i) && i < cmd.next && types[kit].includes(k)) &&
        new Set(cmd.require.map(([i]) => i)).size === cmd.require.length,
      '需要的器材编号无效',
    );
    const atoms = new Set(cmd.require.filter(([, k]) => own(D.matter.numbers, k)).map(([i]) => i));
    fail(
      Array.isArray(cmd.links) &&
        cmd.links.length <= 48 &&
        cmd.links.every(
          (t) =>
            Array.isArray(t) &&
            t.length === 3 &&
            atoms.has(t[0]) &&
            atoms.has(t[1]) &&
            t[0] < t[1] &&
            [1, 2, 3].includes(t[2]),
        ) &&
        new Set(cmd.links.map(([i, j]) => i + '-' + j)).size === cmd.links.length,
      '分段分子连接条件无效',
    );
    const template = B.initial(kit);
    B.bench.prepare(template);
    const fields = B.bench.fields(template);
    fail(
      Array.isArray(cmd.parts) && cmd.parts.length + cmd.require.length <= 24,
      '阶段物体超过上限',
    );
    fail(
      record(cmd.env) && record(cmd.tune) && Array.isArray(cmd.edit) && cmd.edit.length <= 72,
      '阶段条件格式无效',
    );
    for (const item of cmd.parts) {
      fail(exact(item, ['kind', 'values']) && types[kit].includes(item.kind), '阶段器材不支持');
      const schema = B.partSchema(template, item.kind);
      fail(
        exact(item.values, Object.keys(schema)) &&
          Object.entries(schema).every(([k, f]) => number(item.values[k], f)),
        '阶段器材参数错误',
      );
      if (item.kind === 'ion')
        fail(D.matter.valid({ k: 'ion', ...item.values }), '阶段离子组成错误');
      if (item.kind === 'meter')
        fail(id(item.values.subject) && Number.isInteger(item.values.every), '阶段仪表接线错误');
    }
    const seen = new Set();
    for (const a of cmd.edit) {
      fail(Array.isArray(a) && a.length === 3 && id(a[0]) && mutable.has(a[1]), '阶段操作不支持');
      const [i, k, v] = a,
        kind = cmd.require.find((x) => x[0] === i)?.[1];
      fail(
        kind && !seen.has(i + '.' + k) && number(v, B.partSchema(template, kind)[k]),
        '阶段修改字段不适用',
      );
      if (['x', 'y', 'z'].includes(k)) fail(devices.includes(kind), '不能传送已有运动体');
      if (['subject', 'every'].includes(k)) fail(id(v), '编号或间隔需为正整数');
      seen.add(i + '.' + k);
    }
    for (const [key, v] of Object.entries(cmd.env))
      fail(own(B.kinds[kit].env, key) && number(v, B.kinds[kit].env[key]), '阶段环境量超出范围');
    for (const [key, v] of Object.entries(cmd.tune)) {
      const allowed =
        kit === 'micro'
          ? [
              'magX',
              'magY',
              'magZ',
              'polarize',
              'drag',
              'bend',
              'depth',
              'dwell',
              'competition',
              'coupling',
              'hopping',
            ]
          : Object.keys(M.bath);
      fail(allowed.includes(key) && number(v, fields[key]), '阶段装置量超出范围');
      if (key === 'bathCapacity') fail(v === 0 || v >= 0.01, '热浴热容过小');
    }
    fail(
      cmd.pull === null ||
        (kit === 'micro' && (cmd.pull === false || D.matter.validPull(cmd.pull))),
      '无效的拉伸器',
    );
    if (cmd.pulse !== undefined)
      fail(
        exact(cmd.pulse, ['id', 'drive']) &&
          id(cmd.pulse.id) &&
          D.pulse.valid(cmd.pulse.drive, kit === 'blank'),
        '脉冲驱动参数无效',
      );
    return cmd;
  }
  function validProgram(data, kit) {
    fail(
      exact(data, ['version', 'end', 'commands']) &&
        data.version === 1 &&
        Number.isInteger(data.end) &&
        data.end > 0 &&
        data.end <= 3600 &&
        Array.isArray(data.commands) &&
        data.commands.length <= 5,
      '实验阶段格式无效',
    );
    let last = 0;
    for (const [i, s] of data.commands.entries()) {
      validCommand(s, kit);
      fail(s.at > last && s.at < data.end, '阶段必须按时间先后排列');
      if (s.pulse)
        fail(
          s.at + s.pulse.drive.steps <= (data.commands[i + 1]?.at ?? data.end),
          '脉冲持续时间超出当前阶段',
        );
      last = s.at;
    }
    return true;
  }
  // The optimizer sees only editable numbers. Positions, internal state and
  // contacts for an existing object always come from the resolved checkpoint.
  function project(w, prior = null) {
    const kit = w.macro ? 'blank' : 'micro',
      p = B.initial(kit),
      ids = [];
    p.bench = {};
    const source = w.macro || w.rules;
    for (const k of Object.keys(B.kinds[kit].env))
      if (own(source, k))
        p.values[k] = k === 'exchange' ? (source[k] ? 'allow' : 'block') : source[k];
    for (const o of w.bodies) {
      fail(types[kit].includes(o.k), '当前连续实验不支持 ' + o.k);
      ids.push(o.id);
      const item = B.part(p, o.k);
      for (const [k, f] of Object.entries(B.partSchema(p, o.k))) {
        if (o[k] !== undefined && number(o[k], f)) item.values[k] = o[k];
      }
      p.parts.push(item);
    }
    for (const a of p.parts)
      if (a.kind === 'meter') a.values.subject = ids.indexOf(a.values.subject) + 1;
    B.bench.prepare(p);
    const b = p.bench;
    if (prior) {
      const occupied = new Set();
      for (const slot of ['a', 'b', 'c', 'gate', 'meter']) {
        const id = prior[slot];
        let current = ids.indexOf(id);
        if (id && current < 0 && !w.macro) {
          const host = D.scale.find(w, String(id))?.host;
          if (host) current = ids.indexOf(host.id);
          if (current < 0) {
            const event = w.events.findLast(
              (e) => e.parents?.includes(id) && ['shell', 'h', 'm'].includes(e.type),
            );
            if (event) current = ids.indexOf(event.id);
          }
        }
        if (id && current >= 0 && !occupied.has(current)) {
          occupied.add(current);
          b[slot] = current + 1;
        } else b[slot] = 0;
      }
      for (const slot of ['a', 'b', 'c'])
        if (!b[slot]) {
          const i = w.bodies.findIndex((o, j) => B.bench.eligible(p, o.k) && !occupied.has(j));
          if (i >= 0) {
            occupied.add(i);
            b[slot] = i + 1;
          }
        }
    }
    for (const k of Object.keys(b.values)) {
      const v = w.macro?.[k] ?? w.rules[k] ?? w.chem?.settings?.[k] ?? w.chem?.reaction?.[k];
      if (v !== undefined) b.values[k] = v;
    }
    if (w.pull) {
      b.a = ids.indexOf(w.pull.a) + 1;
      b.b = ids.indexOf(w.pull.b) + 1;
      b.values.pullK = w.pull.k ?? 0;
      b.values.pullF = w.pull.force ?? 0;
      b.values.pullL = w.pull.length ?? b.values.pullL;
    }
    b.reactive = !!w.chem?.reaction;
    b.domains = w.chem?.settings?.domains ?? true;
    if (w.springs?.length === 1) {
      const spring = w.springs[0];
      b.spring = true;
      b.a = ids.indexOf(spring.a) + 1;
      b.b = ids.indexOf(spring.b) + 1;
      for (const key of ['damping', 'stiffness', 'length']) b.values[key] = spring[key];
    }
    p.values.steps = kit === 'micro' ? 80 : 40;
    return { p: B.instrument(p), ids };
  }
  const actual = (map, i) => (i ? map[i - 1] || 0 : 0);
  function mapped(plan, map) {
    const result = structuredClone(plan);
    for (const key of Object.keys(B.bench.slots)) result.bench[key] = actual(map, plan.bench[key]);
    return result;
  }
  function compile(w, projected, p) {
    const base = projected.p,
      n = base.parts.length,
      ids = [...projected.ids];
    fail(p.kit === base.kit && p.parts.length >= n, '跨场景需要新建空白实验');
    const cmd = {
      at: w.frame,
      next: w.next,
      require: w.bodies.map((o) => [o.id, o.k]),
      links: links(w),
      parts: [],
      edit: [],
      env: {},
      tune: {},
      pull: null,
    };
    for (let i = n; i < p.parts.length; i++) ids.push(w.next + i - n);
    for (const [i, item] of p.parts.entries()) {
      const old = base.parts[i];
      if (!old) {
        const added = structuredClone(item);
        if (added.kind === 'meter') added.values.subject = actual(ids, added.values.subject);
        cmd.parts.push(added);
        continue;
      }
      fail(old.kind === item.kind, '不能替换上阶段物体');
      for (const [field, z] of Object.entries(item.values)) {
        if (old.values[field] === z) continue;
        fail(
          mutable.has(field),
          '连续阶段不能重写已有对象的 ' + field + '，请明确新建装置或从初态重新推演',
        );
        cmd.edit.push([ids[i], field, field === 'subject' ? actual(ids, z) : z]);
      }
    }
    for (const k of Object.keys(B.kinds[p.kit].env))
      if (p.values[k] !== base.values[k]) cmd.env[k] = p.values[k];
    const b = p.bench,
      v = b.values;
    for (const k of Object.keys(v)) {
      if (v[k] === base.bench.values[k] || ['pullK', 'pullL', 'pullF'].includes(k)) continue;
      cmd.tune[k] = v[k];
    }
    if (p.kit === 'micro' && (v.pullK || v.pullF || w.pull))
      cmd.pull = v.pullF
        ? { a: actual(ids, b.a), b: actual(ids, b.b), force: v.pullF }
        : v.pullK
          ? { a: actual(ids, b.a), b: actual(ids, b.b), k: v.pullK, length: v.pullL }
          : false;
    if (b.pulse) cmd.pulse = { id: actual(ids, b.a), drive: structuredClone(b.pulse) };
    return { cmd: validCommand(cmd, p.kit), observer: mapped(p, ids) };
  }
  function apply(source, cmd) {
    const kit = source.macro ? 'blank' : 'micro';
    validCommand(cmd, kit);
    fail(
      source.frame === cmd.at &&
        source.next === cmd.next &&
        source.bodies.length === cmd.require.length &&
        cmd.require.every(([i, k]) => D.byId(source, i)?.k === k),
      '上一步对象发生变化，停止应用后续动作',
    );
    fail(
      JSON.stringify(links(source)) === JSON.stringify(cmd.links),
      '原子连接或键级已经改变，请从当前状态重新设计后续实验',
    );
    const w = structuredClone(source);
    w.stop = false;
    for (const [k, v] of Object.entries(cmd.env))
      (w.macro || w.rules)[k] = k === 'exchange' ? v === 'allow' : v;
    for (const [i, k, v] of cmd.edit) {
      const o = D.byId(w, i);
      o[k] = v;
      if (o.k === 'meter') D.meter.reset(o);
    }
    for (const { kind, values } of cmd.parts) {
      const o = D.add(w, kind, values);
      if (o.k === 'probe') o.swept = true;
    }
    for (const o of w.bodies)
      if (o.k === 'meter') {
        const subject = D.byId(w, o.subject);
        fail(
          subject && M.isBody(subject) && own(D.meter.available(subject), o.channel),
          '阶段仪表绑定无效',
        );
      }
    if (cmd.pulse) D.pulse.install(w, cmd.pulse.id, cmd.pulse.drive);
    if (w.macro) {
      Object.assign(w.macro, cmd.tune);
    } else {
      if (cmd.pull === false) delete w.pull;
      if (cmd.pull) {
        w.pull = structuredClone(cmd.pull);
        const load = D.matter.pull(w);
        fail(load && !D.blocked(w, load.a, load.b), '当前原子无法安装拉伸器');
      }
      const changes = {},
        reaction = {};
      for (const [k, v] of Object.entries(cmd.tune)) {
        if (['magX', 'magY', 'magZ', 'polarize'].includes(k)) w.rules[k] = v;
        else if (own(D.chemistry.reactionFields, k)) reaction[k] = v;
        else changes[k] = v;
      }
      if (Object.keys(changes).length) D.chemistry.configure(w, changes);
      if (Object.keys(reaction).length) D.chemistry.react(w, { ...w.chem?.reaction, ...reaction });
      if (!w.chem && w.bodies.some(D.chemistry.isAtom)) {
        D.chemistry.configure(w, { domains: true });
        D.chemistry.react(w, {});
      }
      if (
        w.chem &&
        w.bodies.some((o) => o.k === 'n') &&
        w.bodies.some((o) => o.k === 'o') &&
        !w.chem.settings.nitrogenOxygen
      )
        D.chemistry.configure(w, { nitrogenOxygen: true });
    }
    return w;
  }
  function enter(w) {
    const i = w.program.commands.findIndex((c) => c.at === w.frame);
    if (i < 0) return null;
    const cmd = w.program.commands[i];
    try {
      const next = apply(w, cmd);
      if (cmd.pull === false) delete w.pull;
      Object.assign(w, next);
      return { index: i + 2, added: cmd.parts.length };
    } catch (err) {
      delete w.program;
      return { error: err.message };
    }
  }
  return { project, compile, apply, enter, validProgram, devices, types };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveInterventions;
