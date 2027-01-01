'use strict';
// Blank benches have no starter scene. All IDs refer to actual initial bodies,
// not their position in a mutable array. This module contains no example world.
const LiveBench = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const P = node ? require('./physics.js') : WorldPhysics;
  const F = node ? require('./live-balance.js') : LiveBalance;
  const M = D.macro,
    H = D.matter,
    C = D.chemistry;
  const { norm, diff, inner, offset, times } = P;
  const own = (o, k) => Object.hasOwn(o, k),
    finite = Number.isFinite;
  const tidy = (n) => (finite(n) ? +n.toPrecision(9) : null);
  const f = (name, unit, value, min, max, step = 0.01) => ({ name, unit, value, min, max, step });
  const micro = {
    pullK: f('拉伸器刚度', 'eV/Å²', 0, 0, 80, 0.1),
    pullF: f('恒力夹具拉力', 'eV/Å', 0, 0, 160, 0.1),
    pullL: f('拉伸器静长', 'Å', 2, 0.25, 12, 0.05),
    polarize: f('通用键场响应', '×', 1, 0, 2, 0.05),
    inward: f('各组靠近速度', 'Å/fs', 0, -0.6, 0.6, 0.001),
    span: f('首臂初始间距', 'Å', 1, 0.25, 12, 0.01),
    opening: f('前两臂初始夹角', '°', 110, 30, 180, 1),
    ...Object.fromEntries(
      H.magnetic.map((k) => [k, f('磁场 ' + k.at(-1), 'T', 0, -1e6, 1e6, 100)]),
    ),
    drag: f('键伸缩耗散', 'fs⁻¹', 0.085, 0, 0.5, 0.005),
    bend: f('弯曲刚度', '×', 1, 0, 4),
    depth: f('势阱深度', '×', 1, 0, 3),
    dwell: f('持续束缚', 'fs', 0.8, 0.1, 8, 0.1),
    ...Object.fromEntries(
      Object.entries(C.reactionFields).map(([k, [name, v, min, max, step]]) => [
        k,
        f(name, '×', v, min, max, step),
      ]),
    ),
  };
  const macro = {
    bathCapacity: f('热浴热容 · 0 恒温', 'J/K', 0, 0, 1e8, 10),
    bathPower: f('加热器功率', 'W', 0, 0, 1000000, 10),
    fluid: f('液体密度', 'kg/m³', 0, 0, 10000, 1),
    surface: f('水平液面 Z', 'm', 0, -1000, 1000),
    film: f('换热系数', 'W/(m²·K)', 0, 0, 1e5, 1),
    bathK: f('环境温度', 'K', 293.15, 1, 5000, 1),
    length: f('弹簧原长', 'm', 1, 0.02, 100),
    stiffness: f('劲度系数', 'N/m', 9, 0.01, 200, 0.1),
    damping: f('弹簧阻尼', 'N·s/m', 0.1, 0, 50),
  };
  const connections = ['length', 'stiffness', 'damping'];
  const fields = (p) => (p.kit === 'micro' ? micro : macro);
  const kinds = new Set(['micro', 'blank']);
  const eligible = (p, k) =>
    p.kit === 'blank'
      ? ['ball', 'box', 'wheel'].includes(k)
      : ['p', 'e', 'h', 'neutron', 'ion', 'c', 'n', 'o', 'm'].includes(k);
  function objects(p) {
    const w = p.source?.world,
      first = w?.next || 1;
    return [
      ...(w?.bodies || []),
      ...p.parts.map((item, i) => ({ ...item.values, k: item.kind, id: first + i })),
    ];
  }
  const slots = {
    a: '主对象 A',
    b: '配对 B',
    c: '第三对象 C',
    gate: '光电门',
    meter: '数字仪表',
  };
  function prepare(p) {
    if (!kinds.has(p.kit)) throw Error('仅空白实验台或空白微观环境可以自由绑定');
    const list = objects(p),
      ids = list.filter((o) => eligible(p, o.k)).map((o) => o.id);
    const w = p.source?.world,
      any = (k) => list.find((o) => o.k === k)?.id || 0;
    const values = Object.fromEntries(
      Object.entries(fields(p)).map(([k, g]) => [
        k,
        (p.kit === 'blank'
          ? w?.macro?.[k]
          : (w?.rules?.[k] ?? w?.chem?.settings?.[k] ?? w?.chem?.reaction?.[k])) ?? g.value,
      ]),
    );
    if (w && p.kit === 'micro') values.polarize = w.rules.polarize ?? 0;
    if (w?.pull) {
      values.pullK = w.pull.k ?? 0;
      values.pullF = w.pull.force ?? 0;
      values.pullL = w.pull.length ?? micro.pullL.value;
    }
    p.bench = {
      groups: [],
      a: ids[0] || 0,
      b: ids[1] || 0,
      c: ids[2] || 0,
      gate: any('timer'),
      meter: any('meter'),
      values,
      spring: false,
      reactive: !w || !!w.chem?.reaction,
      domains: !w || !!w.chem?.settings?.domains,
    };
    return p;
  }
  function exact(o, keys) {
    return (
      o &&
      typeof o === 'object' &&
      !Array.isArray(o) &&
      Object.keys(o).length === keys.length &&
      keys.every((k) => own(o, k))
    );
  }
  function validate(p) {
    const b = p.bench;
    // Setups saved before finite reservoirs and the actuator were introduced.
    if (b?.values && typeof b.values === 'object' && !Array.isArray(b.values))
      for (const key of p.kit === 'micro'
        ? ['pullK', 'pullL', 'pullF']
        : ['bathCapacity', 'bathPower'])
        if (!own(b.values, key)) b.values[key] = fields(p)[key].value;
    if (
      !kinds.has(p.kit) ||
      !exact(b, [
        ...Object.keys(slots),
        'groups',
        'values',
        'spring',
        'reactive',
        'domains',
        ...(b?.species !== undefined ? ['species'] : []),
        ...(b?.pulse !== undefined ? ['pulse'] : []),
        ...(b?.anchor === true ? ['anchor'] : []),
      ]) ||
      !exact(b.values, Object.keys(fields(p))) ||
      !['spring', 'reactive', 'domains'].every((k) => typeof b[k] === 'boolean') ||
      !Object.keys(slots).every((k) => Number.isSafeInteger(b[k]) && b[k] >= 0)
    )
      throw Error('空白实验的对象、连线或参数格式无效');
    if (p.kit === 'micro' && (b.spring || b.gate || b.meter))
      throw Error('微观实验不能接入米制连接或仪表');
    if (b.anchor && !b.spring) throw Error('固定端需要弹簧');
    if (b.values.pullK && b.values.pullF)
      throw Error('同一原子对只能使用恒力夹具或弹性拉伸器之一，请先卸载');
    if (
      b.pulse !== undefined &&
      (!D.pulse.valid(b.pulse, p.kit === 'blank') || b.pulse.steps > p.values.steps)
    )
      throw Error('脉冲需在本阶段内结束并使用正确的力或场强单位');
    if (
      b.species !== undefined &&
      (p.kit !== 'micro' ||
        typeof b.species !== 'string' ||
        !/^(?:[CHNO](?:[2-9]|1\d|2[0-4])?){1,4}$/.test(b.species))
    )
      throw Error('产物化学式不适用');
    if (b.values.bathCapacity > 0 && b.values.bathCapacity < 0.01)
      throw Error('有限热浴热容至少 0.01 J/K');
    if (
      !Array.isArray(b.groups) ||
      b.groups.length > 24 ||
      b.groups.some(
        (group) =>
          !Array.isArray(group) ||
          !group.length ||
          group.length > 24 ||
          group.some((id) => !Number.isSafeInteger(id) || id < 1),
      ) ||
      new Set(b.groups.flat()).size !== b.groups.flat().length ||
      (b.groups.length && (p.kit !== 'micro' || b.groups.length < 2))
    )
      throw Error('粒子分组编号无效或重复');
    for (const [k, g] of Object.entries(fields(p)))
      if (!finite(b.values[k]) || b.values[k] < g.min || b.values[k] > g.max)
        throw Error(g.name + ' 超出模型范围');
  }
  // A group may be a particle pair or a single atom. These are rigid
  // transforms of the INITIAL conditions only. The integrator sees no target.
  function releaseGroups(w, groups, v) {
    const list = groups.map((g) => g.map((id) => D.byId(w, id)));
    if (list.flat().some((o) => !o || !H.inventory(o)))
      throw Error('粒子分组已失效，请解除分组后重新绑定');
    const masses = list.map((g) => g.reduce((s, o) => s + D.mass(o), 0));
    const centers = list.map((g, i) =>
      g.reduce((s, o) => offset(s, o, D.mass(o) / masses[i]), P.V(0, 0, 0)),
    );
    const origin = centers[0],
      primary = diff(centers[1], origin),
      length = norm(primary);
    if (length < 1e-7) throw Error('首臂初始间距不能为零');
    const u = times(primary, 1 / length);
    const deltas = list.map((g, i) => {
      if (!i) return { move: P.V(0, 0, 0), speed: P.V(0, 0, 0) };
      const arm = diff(centers[i], origin);
      if (norm(arm) < 1e-7) throw Error('各组质心不能重合');
      let direction = P.unit(arm);
      if (i === 2) {
        const perp = offset(direction, u, -inner(direction, u));
        const side =
          norm(perp) > 1e-7
            ? P.unit(perp)
            : P.unit(P.cross(u, Math.abs(u.z) < 0.9 ? P.V(0, 0, 1) : P.V(0, 1, 0)));
        const rad = (v.opening * Math.PI) / 180;
        direction = offset(times(u, Math.cos(rad)), side, Math.sin(rad));
      }
      return {
        move: diff(times(direction, (norm(arm) * v.span) / length), arm),
        speed: times(direction, -v.inward),
      };
    });
    const total = masses.reduce((s, x) => s + x, 0);
    const drift = deltas.reduce((s, d, i) => offset(s, d.speed, masses[i] / total), P.V(0, 0, 0));
    list.forEach((g, i) =>
      g.forEach((o) => {
        Object.assign(o, P.xyz(offset(o, deltas[i].move)));
        D.putV(o, offset(D.vel(o), diff(deltas[i].speed, drift)));
      }),
    );
  }
  function configure(p, w) {
    const b = p.bench,
      v = b.values;
    if (w.macro) {
      for (const k of Object.keys(M.bath)) w.macro[k] = v[k];
      if (b.spring) M.coupling.connect(w, b.a, b.b, v);
      if (b.anchor) {
        const end = D.byId(w, b.b);
        end.pin = true;
        D.putV(end, P.V(0, 0, 0));
      }
    } else {
      for (const k of H.magnetic) w.rules[k] = v[k];
      for (const o of w.bodies) if (o.k === 'probe') o.swept = true;
      if (v.pullF) w.pull = { a: b.a, b: b.b, force: v.pullF };
      else if (v.pullK) w.pull = { a: b.a, b: b.b, k: v.pullK, length: v.pullL };
      else delete w.pull;
      w.rules.polarize = v.polarize;
      if (b.groups.length) releaseGroups(w, b.groups, v);
      if (
        (!p.source && w.bodies.some((o) => C.isAtom(o) || o.k === 'p' || o.k === 'ion')) ||
        w.chem ||
        (p.source && b.reactive)
      ) {
        C.configure(w, {
          domains: b.domains,
          drag: v.drag,
          bend: v.bend,
          depth: v.depth,
          dwell: v.dwell,
          nitrogenOxygen:
            !!w.chem?.settings.nitrogenOxygen ||
            (!p.source && w.bodies.some((o) => o.k === 'n') && w.bodies.some((o) => o.k === 'o')),
        });
        C.react(
          w,
          b.reactive
            ? { competition: v.competition, hopping: v.hopping, coupling: v.coupling }
            : null,
        );
      }
    }
    if (b.pulse) D.pulse.install(w, b.a, b.pulse);
  }
  function readouts(p) {
    const m = p.kit === 'blank',
      d = m ? 'm' : 'Å',
      t = m ? 's' : 'fs',
      u = m ? 'm/s' : 'Å/fs',
      b = p.bench,
      a = 'A' + b.a,
      ab = a + '–B' + b.b,
      v = m ? 'gravity' : 'field',
      result = {};
    const add = (k, name, unit, goal, tol) => {
      result[k] = {
        name,
        unit,
        goal,
        tol,
        axis: v,
        other: m ? 1.62 : 0.01,
        lo: m ? 0 : -0.15,
        hi: m ? 15 : 0.15,
      };
    };
    for (const axis of 'xyz') {
      add('pos' + axis, a + ' 末位置 ' + axis.toUpperCase(), d, 1, 0.02);
      add('vel' + axis, a + ' 末速度 ' + axis.toUpperCase(), u, 0.1, m ? 0.02 : 0.001);
    }
    add('dx', a + ' 水平位移', d, 1, 0.02);
    add('speed', a + ' 末速率', u, 1, m ? 0.02 : 0.002);
    add('kinetic', a + ' 平动动能', m ? 'J' : 'eV', 1, 0.02);
    add('pulseImpulse', a + ' 脉冲轴向冲量', m ? 'N·s' : 'eV·fs/Å', 1, 0.001);
    add('pulseWork', a + ' 脉冲做功', m ? 'J' : 'eV', 1, 0.001);
    add('distance', ab + ' 末间距', d, 1, 0.01);
    add('closest', ab + ' 最小间距', d, 0.5, 0.01);
    add('momentum', '系统总动量模', m ? 'kg·m/s' : 'eV·fs/Å', 0, 1e-6);
    if (m) {
      add('gateTime', a + ' 首过门 #' + b.gate, t, 1, 0.01);
      add('gateSpeed', a + ' 过门速率 #' + b.gate, u, 2, 0.02);
      add('height', a + ' 最高球心 Z', d, 2, 0.02);
      add('landing', a + ' 首次撞面时间', t, 1, 0.015);
      add('range', a + ' 撞面水平位移', d, 3, 0.025);
      add('hitTime', ab + ' 相撞时间', t, 0.5, 0.01);
      add('transfer', 'B' + b.b + ' 碰后 X 速度', u, 1, 0.01);
      add('period', ab + ' 伸缩周期', t, 2, 0.025);
      add('extension', ab + ' 伸长量', d, 0.25, 0.01);
      add('immersion', a + ' 浸没比例', '%', 50, 0.5);
      add('buoyancy', a + ' 浮力', 'N', 1, 0.02);
      add('sphereK', a + ' 末温度', 'K', 300, 0.1);
      add('bathHeat', a + ' 累计吸热', 'J', 50, 1);
      add('reservoirK', '热浴末温度', 'K', 310, 0.1);
      add('heatError', '热交换收支残差', 'J', 0, 1e-6);
      add('heaterWork', '阶段加热器输入能量', 'J', 100, 0.01);
      const meter = objects(p).find((o) => o.id === b.meter && o.k === 'meter'),
        channel = D.meter.channels[meter?.channel];
      if (channel) add('meter', '仪表 #' + b.meter + ' · ' + channel[0], channel[1], 1, 0.02);
    } else {
      add('charge', '总净电荷', 'e', 0, 0.001);
      add('bound', a + ' 束缚电子数', '个', 2, 0.01);
      add('electrons', '自由电子数', '个', 0, 0.01);
      add('hydrogen', '氢原子数（含成键）', '个', 1, 0.01);
      add('capture', '首次电子俘获', t, 0.5, 0.05);
      add('linkDelay', '同一中心俘获后成键延迟', t, 1, 0.051);
      add('scatter', '首次中子散射', t, 1, 0.05);
      add('probeTime', a + ' 首次到达探针', t, 2, 0.01);
      add('probeSpeed', a + ' 探针速率', u, 0.3, 0.002);
      add('fieldWork', a + ' 外电场功', 'eV', 0.1, 0.001);
      add('pairEnergy', ab + ' 相对机械能', 'eV', -1, 0.01);
      add('radialSpeed', ab + ' 径向相对速度', 'Å/fs', 0, 0.001);
      add('pairDepth', ab + ' 脱离势阱所需能量估计', 'eV', 1, 0.01);
      add('pullForce', ab + ' 拉伸力大小', 'eV/Å', 1, 0.01);
      add('pullEnergy', ab + ' 拉伸势能', 'eV', 1, 0.01);
      add('pullWork', ab + ' 拉伸器做功', 'eV', 1, 0.01);
      add('pullPeak', ab + ' 峰值拉力', 'eV/Å', 1, 0.01);
      add('cleaveTime', '首次断键时刻', t, 5, 0.051);
      if (b.species) {
        add('products', b.species + ' 独立产物数', '个', 1, 0.01);
        add('productAge', b.species + ' 连续存在时长', t, 2, 0.051);
      }
      add('bonds', '持续化学键数', '条', 1, 0.01);
      add('bond', '已成键平均键长', d, 1, 0.01);
      add('bondTime', '首次持续成键', t, 2, 0.051);
      add('cleaves', '断键次数', '次', 1, 0.01);
      add('pairBond', ab + ' 持续键长', d, 1, 0.01);
      add('bondAge', ab + ' 当前连续成键时长', 'fs', 5, 0.051);
      add('bondMean', ab + ' 最近 2 fs 平均键长', d, 1, 0.01);
      add('bondSwing', ab + ' 最近 2 fs 键长极差', d, 0.05, 0.005);
      add('angle', 'B' + b.b + '–' + a + '–C' + b.c + ' 键角', '°', 105, 0.5);
      add('coordination', a + ' 配位数', '个', 2, 0.01);
      add('thermal', '质心系平动温度估计', 'K', 300, 2);
      add('potential', '成键对势能合计', 'eV', -1, 0.05);
      add('dipole', '候选键总偶极', 'e·Å', 0.1, 0.001);
      add('induced', '键场诱导偶极', 'e·Å', 0.01, 0.0001);
      add('partial', a + ' 键场部分电荷', 'e', 0.1, 0.001);
      add('polarEnergy', '键场耦合能', 'eV', -0.01, 0.0001);
    }
    return result;
  }
  function controls(p) {
    const c = {};
    for (const [k, g] of Object.entries(fields(p))) {
      if (
        ['span', 'inward', 'opening'].includes(k) &&
        p.bench.groups.length < (k === 'opening' ? 3 : 2)
      )
        continue;
      if (p.kit === 'blank' && connections.includes(k) && !p.bench.spring) continue;
      if (p.kit === 'micro' && !p.bench.reactive && own(C.reactionFields, k)) continue;
      c['bench.' + k] = g;
    }
    return c;
  }
  // Closed-form checks are intentionally narrower than the solver. A formula
  // is used only when all its assumptions can be established from the scene.
  function straightCollision(w, b) {
    const a = D.byId(w, b.a),
      r = D.byId(w, b.b);
    if (
      !w.macro ||
      w.macro.air ||
      w.macro.fluid ||
      w.springs?.length ||
      w.rods?.length ||
      w.hinges?.length ||
      !M.isBall(a) ||
      !M.isBall(r) ||
      a === r ||
      a.pin ||
      r.pin ||
      a.held ||
      r.held ||
      a.x >= r.x ||
      a.y !== r.y ||
      a.z !== r.z ||
      w.macro.gx !== 0 ||
      a.vy !== r.vy ||
      a.vz !== r.vz ||
      [a, r].some((o) => o.fx || o.fy || o.fz || (o.material && o.material !== 'custom')) ||
      w.bodies.some((o) => o !== a && o !== r && !['meter', 'timer', 'probe'].includes(o.k)) ||
      w.triggers.some((t) => t.action !== 'pause')
    )
      return null;
    const gap = r.x - a.x - a.radius - r.radius,
      fraction = a.massKg / (a.massKg + r.massKg);
    if (gap <= 0) return null;
    return { gap, fraction, a, r };
  }
  function limit(p, w) {
    if (!p.research) return null;
    const pair = straightCollision(w, p.bench);
    if (!pair) return null;
    const { gap, fraction, a, r } = pair;
    if (
      p.research.variables.some(
        (v) =>
          ![
            'part.' + (a.id - 1) + '.vx',
            'part.' + (a.id - 1) + '.rest',
            'part.' + (r.id - 1) + '.rest',
          ].includes(v.key),
      ) ||
      p.source
    )
      return null;
    const gs = p.research.goals;
    const lower = (k) =>
      Math.max(
        -Infinity,
        ...gs
          .filter((g) => g.key === k && ['target', 'atLeast'].includes(g.op))
          .map((g) => g.value - (g.op === 'target' ? g.tolerance : 0)),
      );
    const t = lower('hitTime'),
      required = lower('transfer');
    if (!(t > 0 && finite(required))) return null;
    const maxRest = (o) =>
      p.research.variables.find((v) => v.key === 'part.' + (o.id - 1) + '.rest')?.max ?? o.rest;
    const ceiling = r.vx + ((1 + Math.min(maxRest(a), maxRest(r))) * fraction * gap) / t;
    return required > ceiling + 1e-8
      ? '按一维正碰公式，即使取允许的最大恢复系数，碰撞不早于 ' +
          tidy(t) +
          ' s 时 B 球速度上限为 ' +
          tidy(ceiling) +
          ' m/s，低于要求下界 ' +
          tidy(required) +
          ' m/s。'
      : null;
  }
  function analytic(start, b, keys, elapsed, observed) {
    const rows = [],
      a = D.byId(start, b.a);
    const test = (key, ref, method, tol = 1e-6) => {
      if (!keys.includes(key) || !finite(ref) || !finite(observed[key])) return;
      const delta = Math.abs(observed[key] - ref);
      rows.push({
        key,
        method,
        expected: tidy(ref),
        actual: tidy(observed[key]),
        error: tidy(delta),
        tolerance: tol,
        pass: delta <= tol,
      });
    };
    if (!a || a.pin || a.held || start.triggers.some((t) => t.action !== 'pause')) return rows;
    if (start.pulse) {
      D.pulse.reference(start, a, D.mass(a), D.charge(a), elapsed, start.macro ? M.dt : D.DT, test);
      return rows;
    }
    const pair = straightCollision(start, b);
    if (pair && pair.a.vx > pair.r.vx) {
      const dv = a.vx - pair.r.vx;
      test('hitTime', pair.gap / dv, '相对运动');
      test(
        'transfer',
        pair.r.vx + (1 + Math.min(a.rest, pair.r.rest)) * dv * pair.fraction,
        '一维正碰',
      );
    }
    if (start.bodies.some((o) => o !== a && !['meter', 'timer', 'probe'].includes(o.k)))
      return rows;
    const v = D.vel(a);
    if (start.macro) {
      const r = start.macro;
      if (!M.isBall(a) || r.air || r.fluid || start.springs?.length || start.pistons?.length)
        return rows;
      for (const [k, g] of [
        ['x', r.gx],
        ['y', r.gy],
        ['z', -r.gravity],
      ]) {
        const acc = g + a['f' + k] / a.massKg;
        test('pos' + k, a[k] + v[k] * elapsed + 0.5 * acc * elapsed ** 2, '匀加速位移', 1e-6);
        test('vel' + k, v[k] + acc * elapsed, '匀加速速度', 1e-6);
      }
      const timer = D.byId(start, b.gate);
      if (timer && r.gx === 0 && !a.fx && a.vx && Math.abs(P.basis(timer).n.x) > 1 - 1e-14)
        test('gateTime', (timer.x - a.x) / a.vx, '沿 X 匀速过门');
      if (a.tempK != null && r.film && r.bathCapacity) {
        const c = a.massKg * a.heatCapacity,
          cb = r.bathCapacity,
          total = c + cb;
        const watts = r.bathPower || 0;
        const equilibrium = (c * a.tempK + cb * r.bathK + watts * elapsed) / total;
        const rate = r.film * 4 * Math.PI * a.radius ** 2 * (1 / c + 1 / cb);
        const delta =
          (a.tempK - r.bathK) * Math.exp(-rate * elapsed) +
          (watts / (cb * rate)) * Math.expm1(-rate * elapsed);
        test('sphereK', equilibrium + (delta * cb) / total, '双热容解析解');
        test('reservoirK', equilibrium - (delta * c) / total, '双热容解析解');
      } else if (a.tempK != null && r.film)
        test(
          'sphereK',
          r.bathK +
            (a.tempK - r.bathK) *
              Math.exp(
                (-r.film * 4 * Math.PI * a.radius ** 2 * elapsed) / (a.massKg * a.heatCapacity),
              ),
          '集中热容解析解',
        );
    } else {
      const r = start.rules;
      if (r.gravity || !D.charge(a)) return rows;
      if (r.field || r.fieldY || r.fieldZ) {
        const acc = times(P.V(r.field, r.fieldY || 0, r.fieldZ || 0), D.charge(a) / D.mass(a));
        const magnetic = P.V(r.magX || 0, r.magY || 0, r.magZ || 0);
        const omega = (D.charge(a) * norm(magnetic) * 1e-5) / D.mass(a);
        const theta = omega * elapsed;
        let position = offset(offset(a, v, elapsed), acc, 0.5 * elapsed ** 2),
          velocity = offset(v, acc, elapsed);
        if (Math.abs(theta) > 1e-6) {
          const axis = P.unit(magnetic),
            f1 = Math.sin(theta) / omega,
            f2 = 2 * (Math.sin(theta / 2) / omega) ** 2;
          const para = (x) => times(axis, inner(axis, x));
          const integrate = (x) =>
            offset(
              offset(times(para(x), elapsed), diff(x, para(x)), f1),
              P.cross(x, axis),
              omega * f2,
            );
          const vRot = offset(
            offset(para(v), diff(v, para(v)), Math.cos(theta)),
            P.cross(v, axis),
            Math.sin(theta),
          );
          velocity = offset(vRot, integrate(acc));
          position = offset(
            offset(
              offset(offset(a, integrate(v)), para(acc), 0.5 * elapsed ** 2),
              diff(acc, para(acc)),
              f2,
            ),
            P.cross(acc, axis),
            (elapsed - f1) / omega,
          );
        }
        const tolerance = Math.max(
          2e-6,
          Math.abs(omega * 0.01) ** 2 * (1 + Math.abs(theta)) * (1 + norm(v) + elapsed * norm(acc)),
        );
        for (const k of 'xyz') {
          test('pos' + k, position[k], '匀强电磁场位移', tolerance * Math.max(1, elapsed));
          test('vel' + k, velocity[k], '匀强电磁场速度', tolerance);
        }
        test(
          'fieldWork',
          0.5 * D.mass(a) * (inner(velocity, velocity) - inner(v, v)),
          '电场功与动能变化',
          tolerance * D.mass(a) * (1 + norm(velocity)),
        );
        return rows;
      }
      const mag = P.V(r.magX || 0, r.magY || 0, r.magZ || 0),
        freq = (D.charge(a) * norm(mag) * 1e-5) / D.mass(a);
      if (!freq) return rows;
      const n = P.unit(mag),
        along = times(n, inner(n, v)),
        side = diff(v, along),
        bin = P.cross(v, n);
      const angle = freq * elapsed;
      const u = offset(offset(along, side, Math.cos(angle)), bin, Math.sin(angle));
      const end = offset(
        offset(offset(a, along, elapsed), side, Math.sin(angle) / freq),
        bin,
        (2 * Math.sin(angle / 2) ** 2) / freq,
      );
      const err = Math.abs(freq * 0.01) ** 2 * Math.max(1, norm(v)) * (1 + Math.abs(angle));
      for (const k of 'xyz') {
        test('pos' + k, end[k], '匀强磁场螺旋运动', Math.max(2e-7, err * elapsed));
        test('vel' + k, u[k], '磁场回旋速度', Math.max(2e-7, err));
      }
      test('speed', norm(v), '磁场不做功', 1e-8);
    }
    return rows;
  }
  function audit(p, w) {
    const b = p.bench,
      keys = [
        ...new Set([p.metric, ...(p.research?.goals || []).map((g) => g.key), ...(p.watch || [])]),
      ],
      has = (...ks) => keys.some((k) => ks.includes(k));
    const errors = [],
      warnings = [],
      checks = [],
      get = (k) => D.byId(w, b[k]),
      a = get('a'),
      peer = get('b'),
      third = get('c'),
      gate = get('gate'),
      meter = get('meter');
    const check = (status, ok, bad) => (status ? checks.push(ok) : errors.push(bad));
    const mobile = (o) => !!o && eligible(p, o.k) && (p.kit !== 'blank' || M.isBody(o));
    check(mobile(a), '主对象 #' + b.a + ' 已定位', '主对象 A 缺失或量纲不符，请重新绑定');
    if (w.pulse)
      check(
        D.pulse.check(w) && w.pulse.target === b.a,
        D.pulse.describe(w.pulse.drive) + ' · ' + w.pulse.drive.steps + ' 步',
        '驱动对象已失效',
      );
    if (has('pulseWork', 'pulseImpulse'))
      check(!!w.pulse, '按实际位移和受力时间核对脉冲', '脉冲读数需要本段安装的推力器或电偏转器');
    if (has('pairEnergy', 'radialSpeed', 'pairDepth')) {
      const channel = a && peer && C.channels[[a.k, peer.k].sort().join('')];
      check(
        !!channel && a !== peer && !D.blocked(w, a, peer),
        '按约化质量和双体势计算，不含其他原子的贡献',
        '双体能量需要未隔离且有对应作用通道的两个原子',
      );
    }
    if (
      b.spring ||
      has(
        'distance',
        'closest',
        'pairBond',
        'bondAge',
        'bondMean',
        'bondSwing',
        'angle',
        'hitTime',
        'transfer',
        'period',
        'extension',
      )
    ) {
      check(mobile(peer) && peer !== a, '配对 #' + b.b + ' 已定位', '需选择不同的运动体 A 与 B');
      if (
        a &&
        peer &&
        D.blocked(w, a, peer) &&
        has('pairBond', 'bondAge', 'bondMean', 'bondSwing', 'angle')
      )
        errors.push('隔离平面切断了 A 与 B 的作用');
    }
    if (has('angle')) {
      check(
        mobile(third) && third !== peer && third !== a,
        '第三对象 #' + b.c + ' 已定位',
        '键角需要三个不同的原子或原子前体',
      );
      if (a && third && D.blocked(w, a, third)) errors.push('隔离平面切断了 A 与 C 的作用');
      if (a && ['h', 'p', 'e', 'neutron', 'm'].includes(a.k))
        errors.push('A 是键角中心，请指定可形成两条键的中心原子');
    }
    if (w.macro) {
      if (b.values.fluid && (w.macro.gx || w.macro.gy || w.macro.gravity < 0))
        errors.push('水平液面需要沿 −Z 的重力');
      if (has('gateTime', 'gateSpeed') || b.gate) {
        check(gate?.k === 'timer', '过门事件锁定 #' + b.gate, '需放入光电门并绑定到有效编号');
        if (gate && a) {
          const n = P.basis(gate).n,
            s = inner(diff(gate, a), n),
            speed = inner(D.vel(a), n);
          if (Math.abs(s) < 1e-8) errors.push('光电门与被测对象初始中心共面，无法确定首次通过方向');
          else if (speed * s <= 0) warnings.push('初速没有指向门面，需核对加速度或调节初速');
        }
      }
      if (b.meter || has('meter')) {
        check(
          meter?.k === 'meter' && meter.subject === b.a,
          '仪表 #' + b.meter + ' 绑定 A' + b.a,
          '仪表测量对象与主对象 A 不一致或仪表已移除',
        );
        if (meter && has('meter') && (p.values.steps - 1) % meter.every)
          errors.push('仪表采样时刻不包含末帧，请改为每步采样');
      }
      if (has('landing', 'range'))
        check(
          w.bodies.some((o) => ['plane', 'board'].includes(o.k) && o.solid !== 'pass'),
          '存在可碰撞表面',
          '测量撞面需要可碰撞平面或有限板',
        );
      if (has('extension', 'period'))
        check(
          w.springs?.some((s) => [s.a, s.b].includes(b.a) && [s.a, s.b].includes(b.b)),
          '弹簧连接 A 与 B',
          '缺少连接 A、B 的弹簧',
        );
      if (has('sphereK', 'bathHeat', 'immersion', 'buoyancy', 'reservoirK', 'heatError'))
        check(M.isBall(a), '球体介质模型', '液体与换热观测需绑定球体');
      if (has('sphereK', 'bathHeat') && !finite(a?.tempK)) errors.push('缺少球体初始温度');
      if (has('heatError') && !w.macro.bathCapacity) errors.push('热收支测量需要有限热浴热容');
      if (w.macro.bathPower && !w.macro.bathCapacity)
        errors.push('加热器需要有限热浴，先设置热浴热容');
      if (w.macro.bathPower)
        checks.push('加热器功率 ' + tidy(w.macro.bathPower) + ' W，输入功单独入账');
      if (w.macro.bathCapacity) checks.push('共用有限热浴 ' + w.macro.bathCapacity + ' J/K');
      if (has('immersion', 'buoyancy') && !w.macro.fluid) warnings.push('液体密度为零，当前无浮力');
      if (has('sphereK', 'bathHeat') && !w.macro.film) warnings.push('换热系数为零，当前绝热');
      if (has('transfer', 'hitTime') && (!M.isBall(a) || !M.isBall(peer)))
        errors.push('碰撞转移观测需要两颗球');
    } else {
      const inv = H.ledger(w),
        centres = w.bodies.filter((o) => C.isAtom(o) || o.k === 'p' || o.k === 'ion');
      if (has('probeTime', 'probeSpeed')) {
        const sensor = w.bodies.find((o) => o.k === 'probe');
        check(sensor?.swept, '探针 #' + sensor?.id + ' 使用子步交点', '缺少微观探针');
        if (sensor && a && norm(diff(sensor, a)) <= sensor.rad)
          errors.push('主对象初始位于探针内，无法测量首次进入');
      }
      if (has('fieldWork') && !D.charge(a || {})) errors.push('电场功观测需要自由带电粒子');
      if (w.pull || has('pullForce', 'pullEnergy', 'pullWork', 'pullPeak')) {
        check(
          a && peer && w.pull && H.validPull(w.pull) && H.pull(w) && !D.blocked(w, a, peer),
          (w.pull?.force ? '恒力夹具' : '拉伸器') + '连接两个独立原子',
          '加载装置需要未被隔离的独立原子 A、B，以及正刚度或正拉力',
        );
      }
      if (b.species) checks.push('按连通分量和原子身份跟踪 ' + b.species);
      if (
        has(
          'bonds',
          'bond',
          'bondTime',
          'linkDelay',
          'pairBond',
          'angle',
          'coordination',
          'potential',
          'cleaves',
        )
      )
        check(
          centres.length + (w.bodies.some((o) => o.k === 'm') ? 2 : 0) >= 2,
          '存在成键前体',
          '缺少成键前体，至少需要两个原子或可俘获电子的中心',
        );
      if (
        has('capture') ||
        (has('linkDelay') &&
          !(
            w.frame > 0 && w.events.some((e) => ['shell', 'h'].includes(e.type) && D.byId(w, e.id))
          ))
      )
        check(
          inv.freeElectrons && centres.some((o) => D.charge(o) > 0),
          '存在正电中心与自由电子',
          '俘获观测需要正电中心与自由电子',
        );
      for (const o of w.bodies.filter((a) => a.k === 'ion'))
        checks.push(
          '#' +
            o.id +
            ' ' +
            H.label(o) +
            ' 初始占据 ' +
            H.levels(o.electrons).orbitals +
            ' · 束缚电子 ' +
            o.electrons +
            ' 个',
        );
      if (has('bound', 'capture', 'electrons', 'linkDelay'))
        checks.push('初始自由电子 ' + inv.freeElectrons + ' 个');
      if (has('scatter'))
        check(
          w.bodies.some((o) => o.k === 'neutron') &&
            w.bodies.filter((o) => H.inventory(o) && o.k !== 'e').length >= 2,
          '存在中子及碰撞对象',
          '散射需要中子与另一个非电子粒子',
        );
      if (has('thermal') && w.bodies.filter((o) => H.inventory(o) && !o.pin).length < 2)
        errors.push('质心系温度至少需要两个可动粒子');
      if (!w.rules.electric && inv.freeElectrons)
        warnings.push('电荷相互作用已关闭，无法俘获自由电子');
      if (b.domains) checks.push('按成键与孤对电子数求角势方向');
      if (has('dipole', 'induced', 'partial', 'polarEnergy'))
        check(
          w.rules.polarize > 0 && !w.chem?.drive && centres.length >= 2,
          '电场与原子受力共用响应能',
          '需两个可极化原子，开启通用键场响应并关闭专用响应模型',
        );
    }
    const bodies = w.bodies.filter((o) => mobile(o));
    for (const [i, o] of bodies.entries()) {
      for (const r of bodies.slice(i + 1)) {
        const min = M.isBall(o) && M.isBall(r) ? o.radius + r.radius : 1e-7;
        if (norm(diff(o, r)) < min - 1e-9) errors.push('初始重叠 #' + o.id + ' 与 #' + r.id);
      }
      if (M.isBall(o))
        for (const wall of w.bodies.filter((k) => k.k === 'plane' && k.solid !== 'pass'))
          if (Math.abs(inner(diff(o, wall), P.basis(wall).n)) < o.radius - 1e-7)
            errors.push('球 #' + o.id + ' 与平面 #' + wall.id + ' 初始穿透');
    }
    if (a?.pin || a?.held) warnings.push('主对象固定，速度类目标可能无响应');
    const constraint = limit(p, w);
    if (constraint) warnings.push(constraint);
    if (!errors.length) checks.push('初态几何与观测单位通过');
    return {
      ok: !errors.length,
      checks,
      warnings,
      errors,
      targets: keys,
      initial: w.bodies.length,
    };
  }
  // Resolve free particles through capture by their permanent member IDs.
  function resolve(w, original) {
    if (!original) return null;
    const direct = D.byId(w, original.id);
    if (direct) return { host: direct, state: direct };
    if (H.free(original)) return D.scale.find(w, D.scale.identity(original)) || null;
    if (original.k === 'h') {
      const match = D.scale.find(w, D.scale.sites(original)[0].p);
      if (match)
        return {
          host: match.host,
          state: D.scale.components(match.host)[match.index]?.center || match.host,
        };
    }
    return null;
  }
  function thermal(w) {
    const bodies = w.bodies.filter((o) => H.inventory(o) && !o.pin && !o.held);
    if (bodies.length < 2) return null;
    const total = bodies.reduce((s, o) => s + D.mass(o), 0);
    const center = bodies.reduce((s, o) => offset(s, D.vel(o), D.mass(o) / total), P.V(0, 0, 0));
    const twice = bodies.reduce((s, o) => {
      const d = diff(D.vel(o), center);
      return s + D.mass(o) * inner(d, d);
    }, 0);
    return twice / (3 * (bodies.length - 1) * 8.617333262145e-5);
  }
  const linkOf = (field, x, y) => field?.links.find((l) => l.edge && l.id === D.identity(x, y));
  function inspect(w) {
    const result = {};
    const field = D.inspectChem(w);
    const edges = field.links.filter((l) => l.edge),
      molecules = w.bodies.filter((o) => o.k === 'm');
    result.bonds = edges.length + molecules.length;
    if (result.bonds) {
      result.bond =
        (edges.reduce((s, l) => s + l.r, 0) + molecules.reduce((s, m) => s + m.bond, 0)) /
        result.bonds;
      result.potential =
        edges.reduce((s, l) => s + l.V, 0) +
        molecules.reduce((s, m) => s + D.molecule(m, w.rules.strength).potential, 0);
    }
    return { field, edges, result };
  }
  const missing = {
    bondSwing: '需要同一对原子连续成键至少 2 fs',
    bondMean: '需要同一对原子连续成键至少 2 fs',
    bondAge: '未形成指定键',
    meter: '仪表末帧没有有效读数，请核对采样时刻和通道',
    period: '未观测到同方向的两次回零',
    gateSpeed: '指定对象没有穿过所选光电门',
    gateTime: '指定对象没有穿过所选光电门',
    hitTime: '指定对象未碰撞',
    transfer: '指定对象未碰撞',
    landing: '还未撞到表面',
    range: '还未撞到表面',
    bond: '末帧未形成持续键',
    potential: '末帧未形成持续键',
    angle: '末帧所选 B–A–C 没有形成两条持续键',
    pairBond: '末帧所选对象没有形成持续键',
    capture: '未发生电子俘获',
    probeTime: '未通过指定微观探针',
    probeSpeed: '未通过指定微观探针',
    cleaveTime: '未出现断键',
    productAge: '指定产物未持续存在',
    linkDelay: '未记录到同一个中心先俘获电子再形成持续键',
    bondTime: '未发生持续成键',
    scatter: '未出现中子散射',
  };
  function eventNotes(audit) {
    if (!audit) return [];
    const extra = [];
    const load = audit.load;
    if (load)
      extra.push(
        (load.constant ? '恒力夹具做功 ' : '拉伸器做功 ') +
          tidy(load.work) +
          ' eV · 装置势能下降 ' +
          tidy(load.release) +
          ' eV · 逐步核对最大残差 ' +
          tidy(load.maxError) +
          ' eV',
      );
    if (!audit.changes?.length && !audit.link) return extra;
    const out = audit.changes.map(
      (c) =>
        '第 ' +
        c.frame +
        ' 步 · 中心 #' +
        c.center +
        ' 俘获电子 #' +
        c.electron +
        ' · 束缚电子 ' +
        c.before +
        ' → ' +
        c.after +
        ' · ' +
        c.orbitals,
    );
    out.push(...extra);
    const l = audit.link;
    if (l)
      out.push(
        '第 ' +
          l.bondFrame +
          ' 步 · #' +
          l.center +
          ' 与 #' +
          l.partner +
          ' 成键 · 距该中心俘获 ' +
          l.delay +
          ' fs',
      );
    out.push(
      '自由电子 ' +
        audit.initialCounts.freeElectrons +
        ' → ' +
        audit.finalCounts.freeElectrons +
        ' · 总净电荷 ' +
        audit.initialCounts.charge +
        ' → ' +
        audit.finalCounts.charge +
        ' e',
    );
    return out;
  }
  function instruments(p, start) {
    const auditResult = audit(p, start);
    if (!auditResult.ok) throw Error(auditResult.errors.join('；'));
    const keys = auditResult.targets,
      defs = readouts(p),
      b = p.bench,
      samples = Object.fromEntries(keys.map((k) => [k, []])),
      events = [],
      dt = start.macro ? M.dt : D.DT;
    const first = D.byId(start, b.a),
      second = D.byId(start, b.b),
      third = D.byId(start, b.c);
    const baseline = H.ledger(start);
    const startHeat = M.heatInventory(start),
      origin = start.frame;
    const sensor = start.bodies.find((o) => o.k === 'probe');
    let probe = null,
      firstCleave = null,
      peakHeatError = 0,
      stock = new Map(),
      products = [];
    const actuator = D.pulse.observer(start, first, dt, first ? D.charge(first) : 0);
    let drive = null;
    // Integrate the signed radial load, not absolute tension. The separate
    // elastic energy check concerns the pulling device alone.
    const initialLoad = H.pull(start);
    let lastLoad = initialLoad;
    const loadAudit = initialLoad
      ? {
          work: 0,
          release: 0,
          peak: Math.abs(initialLoad.tension),
          maxError: 0,
          ...(start.pull.force && { constant: true }),
        }
      : null;
    let work = 0,
      priorCharge = first && D.charge(first),
      previous = first;
    const captured = new Map(),
      changes = [],
      ionCounts = new Map(
        start.bodies.filter((o) => o.k === 'ion').map((o) => [o.id, o.electrons]),
      );
    // An earlier verified capture can be the antecedent of a NEW bond.
    // Other instantaneous observations reset at the boundary.
    if (origin > 0)
      for (const e of start.events)
        if (['shell', 'h'].includes(e.type) && D.byId(start, e.id) && e.frame <= origin)
          captured.set(e.id, { frame: e.frame });
    let finalCounts = baseline,
      link = null;
    let closest = Infinity,
      highest = -Infinity,
      last = null,
      prev = null,
      gate = null,
      landing = null,
      hit = null,
      capture = null,
      bondTime = null,
      scatter = null,
      cleaves = 0,
      peakForceError = 0,
      checkedFrames = 0,
      failed = '';
    const roots = [],
      window = [];
    let since = null,
      ref = [];
    const checks = () => ({
      ...auditResult,
      initialCounts: baseline,
      ...(startHeat !== null && { peakHeatError }),
      ...(b.species && { products }),
      ...(!start.macro && { finalCounts, changes, link }),
      checkedFrames,
      ...(drive && { drive }),
      ...(loadAudit && { load: loadAudit }),
      peakForceError,
      analytic: ref,
      runtime: failed ? 'invalid' : checkedFrames ? 'checked' : 'pending',
      failure: failed,
    });
    function step(w) {
      const frame = w.frame,
        local = frame - origin,
        t = local * dt;
      const next = local > 0 ? D.frameEvents(w) : [];
      for (const e of next) {
        if (e.type !== 'trigger' && e.type !== 'stage' && events.length < 40)
          events.push({ frame, text: e.text });
        if (e.type === 'cross' && e.id === b.a && e.target === b.gate) gate ??= e;
        if (e.type === 'sense' && e.id === b.a && e.target === sensor?.id && finite(e.fs))
          probe ??= e;
        if (e.type === 'hit' && e.id === b.a && ['plane', 'board'].includes(D.byId(w, e.target)?.k))
          landing ??= e;
        if (
          e.type === 'hit' &&
          e.after &&
          ((e.id === b.a && e.target === b.b) || (e.id === b.b && e.target === b.a))
        )
          hit ??= e;
        if (frame > 0 && (e.type === 'h' || e.type === 'shell')) {
          capture ??= t;
          const o = D.byId(w, e.id),
            old = e.type === 'h' ? 0 : ionCounts.get(e.id);
          const count = o && H.inventory(o)?.electrons;
          const electron = e.type === 'h' ? e.inputs?.find((o) => o.k === 'e')?.id : e.parents?.[1];
          if (
            !Number.isInteger(old) ||
            count !== old + 1 ||
            !electron ||
            D.byId(w, electron) ||
            (e.type === 'shell' &&
              (e.shells?.orbitals !== H.levels(count).orbitals || e.charge !== D.charge(o)))
          )
            failed = '电子俘获事件与粒子占据不符 #' + e.id;
          if (e.type === 'shell') ionCounts.set(e.id, count);
          const record = {
            frame,
            center: e.id,
            electron,
            before: old,
            after: count,
            orbitals: e.shells?.orbitals ?? '1s1',
            charge: e.charge ?? 0,
          };
          captured.set(e.id, record);
          changes.push(record);
        }
        if (frame > 0 && (e.type === 'm' || e.type === 'bond')) {
          bondTime ??= t;
          // Link by the actual products involved. An earlier event at another
          // centre cannot supply the start time for this observation.
          const ends = e.type === 'm' ? e.parents || [] : [e.a, e.b];
          for (const id of ends) {
            const from = captured.get(id);
            if (from && !link && from.frame < frame)
              link = {
                center: id,
                partner: ends.find((v) => v !== id),
                captureFrame: from.frame,
                bondFrame: frame,
                delay: tidy((frame - from.frame) * dt),
              };
          }
        }
        if (e.type === 'cleave' || e.type === 'break') {
          cleaves++;
          firstCleave ??= t;
        }
        if (e.type === 'scatter') scatter ??= t;
      }
      if (w.solverLimited || w.eventLimit) failed = '积分或事件数量达到上限';
      const ar = resolve(w, first),
        br = resolve(w, second),
        cr = resolve(w, third);
      const a = ar?.state,
        r = br?.state;
      const result = {};
      if (actuator) {
        drive = actuator(a, local);
        Object.assign(result, drive);
      }
      if (a) {
        for (const k of 'xyz') {
          result['pos' + k] = a[k];
          result['vel' + k] = a['v' + k];
        }
        result.dx = a.x - first.x;
        result.speed = norm(D.vel(a));
        result.kinetic = 0.5 * D.mass(a) * result.speed ** 2;
        if (r) {
          result.distance = norm(diff(a, r));
          closest = Math.min(closest, result.distance);
          result.closest = closest;
        }
      }
      if (keys.includes('momentum')) {
        const objects = w.bodies.filter((o) => (w.macro ? M.isBody(o) : !!H.inventory(o)));
        result.momentum = norm(
          objects.reduce((s, o) => offset(s, D.vel(o), D.mass(o)), P.V(0, 0, 0)),
        );
      }
      if (w.macro) {
        if (a) {
          highest = Math.max(highest, a.z);
          Object.assign(result, {
            gateTime: gate ? gate.seconds - origin * dt : null,
            gateSpeed: gate?.speed,
            landing: landing ? landing.seconds - origin * dt : null,
            range: landing ? landing.x - first.x : null,
            hitTime: hit ? hit.seconds - origin * dt : null,
            transfer: hit?.after?.[hit?.id === b.b ? 0 : 1]?.x,
            height: highest,
            immersion: M.immersion(w.macro, a) * 100,
            buoyancy: norm(M.buoyancy(w.macro, a)),
            sphereK: a.tempK,
            bathHeat: a.bathHeat ?? 0,
            reservoirK: w.macro.bathK,
          });
          if (startHeat !== null) {
            result.heaterWork = (w.macro.bathPower || 0) * t;
            result.heatError = M.heatInventory(w) - startHeat - result.heaterWork;
            if (w.macro.bathK > 5000 || w.macro.bathK < 1 || a.tempK > 5000 || a.tempK < 1)
              failed = '温度超过热模型适用范围';
            peakHeatError = Math.max(peakHeatError, Math.abs(result.heatError));
            if (
              !finite(peakHeatError) ||
              peakHeatError > Math.max(1e-7, Math.abs(startHeat) * 1e-11)
            )
              failed = '热浴与球体的热量收支不闭合';
          }
          const m = D.byId(w, b.meter);
          if (m?.k === 'meter' && m.subject === b.a && m.readAt === frame) {
            result.meter = m.reading;
            const ref = {
              speed: result.speed,
              z: a.z,
              vx: a.vx,
              vy: a.vy,
              vz: a.vz,
              kinetic: result.kinetic,
              sphereK: a.tempK,
              bathHeat: a.bathHeat ?? 0,
              buoyancy: result.buoyancy,
            }[m.channel];
            if (
              finite(ref) &&
              (!finite(m.reading) || Math.abs(m.reading - ref) > 1e-8 * Math.max(1, Math.abs(ref)))
            )
              failed = '仪表读数和被测对象状态不符 #' + m.id;
          }
          const link = w.springs?.find((s) => [s.a, s.b].includes(b.a) && [s.a, s.b].includes(b.b));
          if (link && r) {
            const x = result.distance - link.length;
            if (prev !== null && prev < 0 && x >= 0) roots.push(t - (dt * x) / (x - prev));
            prev = x;
            result.extension = x;
            if (roots.length >= 2) result.period = roots.at(-1) - roots.at(-2);
          }
        }
        if (local > 0) {
          for (const o of w.bodies.filter((o) => M.isBody(o) && !o.pin && !o.held)) {
            const balance = F.forces(w, o);
            if (balance.measured) {
              peakForceError = Math.max(peakForceError, balance.error);
              if (!balance.complete) failed = '受力与动量变化不闭合 #' + o.id;
            } else failed = '缺少受力采样 #' + o.id;
          }
        }
      } else {
        const inv = H.ledger(w);
        finalCounts = inv;
        if (['protons', 'neutrons', 'electrons', 'charge'].some((k) => baseline[k] !== inv[k]))
          failed = '粒子组成或电荷不守恒';
        Object.assign(result, {
          charge: inv.charge,
          hydrogen: inv.hydrogen,
          electrons: inv.freeElectrons,
          capture,
          linkDelay: link?.delay,
          bondTime,
          scatter,
          cleaves,
          cleaveTime: firstCleave,
          probeTime: probe ? probe.fs - origin * dt : null,
          probeSpeed: probe?.speed,
        });
        if (keys.includes('fieldWork')) {
          if (!a || !previous || !priorCharge || a.k !== first.k || D.charge(a) !== priorCharge)
            work = null;
          if (work !== null)
            work +=
              priorCharge * inner(diff(a, previous), D.internalField(w.rules) || P.V(0, 0, 0));
          result.fieldWork =
            work === null || result.pulseWork === null ? null : work + (result.pulseWork || 0);
          previous = a;
        }
        if (
          (keys.includes('pairEnergy') ||
            keys.includes('radialSpeed') ||
            keys.includes('pairDepth')) &&
          a &&
          r &&
          a !== r &&
          C.isAtom(a) &&
          C.isAtom(r) &&
          !D.blocked(w, a, r) &&
          C.channels[[a.k, r.k].sort().join('')]
        ) {
          const pair = C.pair(a, r, w.chem?.settings || C.defaults);
          result.pairEnergy = pair.E;
          result.radialSpeed = pair.dr;
          result.pairDepth = Math.max(0, -pair.E);
        }
        if (w.pull) {
          const load = H.pull(w);
          if (load && !D.blocked(w, load.a, load.b)) {
            result.pullForce = Math.abs(load.tension);
            result.pullEnergy = load.energy;
            if (lastLoad && loadAudit) {
              loadAudit.work -= 0.5 * (lastLoad.tension + load.tension) * (load.r - lastLoad.r);
              loadAudit.peak = Math.max(loadAudit.peak, Math.abs(load.tension));
              loadAudit.release = initialLoad.energy - load.energy;
              const err = Math.abs(loadAudit.work - loadAudit.release);
              loadAudit.maxError = Math.max(loadAudit.maxError, err);
              if (!(err <= 1e-8 * (1 + Math.abs(initialLoad.energy) + Math.abs(load.energy))))
                failed = '拉伸器做功与装置势能变化不符';
              result.pullPeak = loadAudit.peak;
              result.pullWork = loadAudit.work;
              lastLoad = load;
            }
          } else {
            lastLoad = null;
            if (keys.includes('pullWork') || keys.includes('pullPeak'))
              failed = '拉伸器连接中断，缺少完整做功路径';
          }
        }
        if (b.species) {
          const current = new Map();
          products = H.compounds(w).filter((x) => x.formula === b.species);
          for (const product of products) {
            const identity = product.ids.join('/');
            const born = stock.get(identity) ?? frame;
            current.set(identity, born);
            product.age = tidy((frame - born) * dt);
          }
          result.products = products.length;
          result.productAge = products.length ? Math.max(...products.map((x) => x.age)) : null;
          stock = current;
        }
        if (keys.includes('thermal')) result.thermal = thermal(w);
        const center = ar?.host,
          x = br?.host,
          y = cr?.host;
        if (center) result.bound = H.free(center) ? 0 : H.inventory(center)?.electrons;
        if (
          keys.some((k) =>
            [
              'dipole',
              'induced',
              'partial',
              'polarEnergy',
              'bonds',
              'bond',
              'potential',
              'pairBond',
              'bondAge',
              'bondSwing',
              'bondMean',
              'coordination',
              'angle',
            ].includes(k),
          )
        ) {
          const info = inspect(w);
          Object.assign(result, info.result);
          const field = info.field.polarization;
          if (field?.pairs.length) {
            result.dipole = norm(field.moment);
            result.induced = norm(field.induced);
            result.partial = field.charge.get(center?.id);
            result.polarEnergy = field.energy;
          }
          if (center) {
            result.coordination =
              center.k === 'm'
                ? 1
                : info.edges.filter((l) => l.a === center || l.b === center).length;
            if (x) {
              result.pairBond =
                center === x && center.k === 'm' ? center.bond : linkOf(info.field, center, x)?.r;
              if (finite(result.pairBond)) {
                since ??= frame;
                result.bondAge = (frame - since) * dt;
                window.push(result.pairBond);
                if (window.length > 21) window.shift();
                if (window.length === 21) {
                  result.bondSwing = Math.max(...window) - Math.min(...window);
                  result.bondMean = window.reduce((s, v) => s + v, 0) / window.length;
                }
              } else {
                since = null;
                window.length = 0;
              }
              if (y && x !== y && linkOf(info.field, center, x) && linkOf(info.field, center, y)) {
                const u = diff(x, center),
                  v = diff(y, center),
                  len = norm(u) * norm(v);
                if (len > 1e-12)
                  result.angle = (Math.acos(D.clamp(inner(u, v) / len, -1, 1)) * 180) / Math.PI;
              }
            }
          }
        }
      }
      if (local > 0) checkedFrames++;
      for (const key of keys) samples[key].push(tidy(result[key]));
      last = result;
    }
    function result() {
      ref = analytic(start, b, keys, checkedFrames * dt, last);
      if (ref.some((c) => !c.pass)) failed = '独立解析式核对超过容差';
      const readings = {};
      for (const key of keys) {
        const value = failed ? null : tidy(last?.[key]),
          def = defs[key];
        readings[key] = {
          value,
          unit: def.unit,
          reason: failed || (value == null ? missing[key] || '观测对象发生变化或缺少读数' : ''),
          trace: [def.name, def.unit],
          samples: samples[key],
        };
      }
      return {
        metric: p.metric,
        ...readings[p.metric],
        readings,
        events,
        steps: checkedFrames,
        dt,
        axisValue: p.values[p.axis],
        audit: checks(),
      };
    }
    const live = () =>
      Object.fromEntries(
        keys.map((k) => [k, { name: defs[k].name, value: tidy(last?.[k]), unit: defs[k].unit }]),
      );
    return { step, result, live };
  }
  return {
    prepare,
    objects,
    kinds,
    slots,
    eligible,
    validate,
    configure,
    readouts,
    fields,
    controls,
    audit,
    eventNotes,
    instruments,
    thermal,
    inspect,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveBench;
