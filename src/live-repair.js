'use strict';
// Instrument failures and a valid, off-target measurement require different
// actions. Repairs never alter the goal vector, its tolerance, or pass criteria.
const LiveRepair = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics') : LiveDynamics;
  const P = node ? require('./physics') : WorldPhysics;
  const B = node ? require('./live-builder') : LiveBuilder;
  const S = node ? require('./live-search') : LiveSearch;
  const { norm, diff, offset, inner } = P;
  const num = (x) => (Number.isFinite(x) ? +x.toPrecision(7) : null);
  const xyz = (o) => [o.x, o.y, o.z].map(num);
  const fact = (s) => ({ kind: 'blocked', cause: s, evidence: [], edits: [] });
  function stability(goals, readings, steps, dt) {
    const channels = goals.map((goal) => {
      const key = goal.key,
        series = readings[key]?.samples || [];
      let first = null,
        failed = 0,
        peak = 0,
        missing = 0;
      for (let i = 0; i <= steps; i++) {
        const value = series[i],
          check = S.assess([goal], { [key]: { value } }).checks[0];
        if (!Number.isFinite(value)) missing++;
        else peak = Math.max(peak, Math.abs(check.delta));
        if (!check.pass) {
          failed++;
          first ??= { index: i, time: num(i * dt), value: check.value };
        }
      }
      return { key, first, failed, peak: num(peak), missing };
    });
    return { samples: steps + 1, pass: channels.every((c) => !c.failed), channels };
  }
  function assess(g, result) {
    const goals = g.goals;
    const assessment = S.assess(goals, result.readings);
    const required = new Set(g.watch || []);
    if (!goals.length) required.add(result.metric);
    for (const key of required) {
      const reading = result.readings[key],
        pass = Number.isFinite(reading?.value);
      assessment.checks.push({
        key,
        value: reading?.value ?? null,
        pass,
        reason: reading?.reason || '',
      });
      if (!pass) assessment.feasible = assessment.complete = false;
    }
    if (g.hold) {
      const series = result.stability;
      if (!series) throw Error('缺少逐步稳定性检验');
      for (const [i, c] of series.channels.entries()) {
        if (c.failed) {
          assessment.feasible = false;
          if (c.missing) assessment.complete = false;
          assessment.checks[i].pass = false;
          assessment.checks[i].reason =
            '保持区间第 ' + c.first.index + ' 步首次偏离，共 ' + c.failed + ' 次';
        }
      }
    }
    return assessment;
  }
  function diagnostic(w, observer) {
    const a = D.byId(w, observer.bench.a),
      m = w.macro,
      dt = m ? D.macro.dt : D.DT;
    const device = m ? D.byId(w, observer.bench.gate) : w.bodies.find((o) => o.k === 'probe');
    const r = D.byId(w, observer.bench.b);
    const pair =
      a &&
      r &&
      D.chemistry.isAtom(a) &&
      D.chemistry.isAtom(r) &&
      D.chemistry.channels[[a.k, r.k].sort().join('')];
    const potential =
      pair && D.chemistry.well(pair, norm(diff(r, a)), w.chem?.settings || D.chemistry.defaults);
    const normal = m && device ? P.basis(device).n : null;
    const stats = {
      minDistance: null,
      crossing: null,
      closest: null,
      origin: a ? xyz(a) : null,
      electric: w.rules.electric,
      cooling: w.rules.cooling,
      heater: w.macro?.film,
      blocked: a && r && D.blocked(w, a, r),
      atomCharge: a ? D.charge(a) : null,
      terminal: null,
      ...(potential && { cutoff: potential.cutoff, equilibrium: potential.r0 }),
    };
    let before = null;
    function observe(now) {
      const o = D.byId(now, a?.id),
        other = D.byId(now, r?.id);
      if (!o) return;
      stats.terminal = xyz(o);
      if (other)
        stats.minDistance = num(Math.min(stats.minDistance ?? Infinity, norm(diff(o, other))));
      if (device && before) {
        const v = diff(o, before),
          d = diff(device, before),
          length = inner(v, v);
        const u = length ? Math.max(0, Math.min(1, inner(v, d) / length)) : 0;
        const point = offset(before, v, u),
          gap = norm(diff(point, device));
        if (!stats.closest || gap < stats.closest.gap)
          stats.closest = {
            gap: num(gap),
            point: xyz(point),
            time: num((now.frame - 1 - w.frame + u) * dt),
          };
        if (normal && !stats.crossing) {
          const denominator = inner(v, normal);
          const fraction = Math.abs(denominator) > 1e-12 ? inner(d, normal) / denominator : -1;
          if (fraction >= 0 && fraction <= 1) {
            const point = offset(before, v, fraction);
            stats.crossing = {
              point: [point.x, point.y, point.z],
              gap: num(norm(diff(point, device))),
              time: num((now.frame - 1 - w.frame + fraction) * dt),
              radius: device.rad,
            };
          }
        }
      }
      before = P.xyz(o);
    }
    return { observe, stats };
  }
  function diagnose(g, p, r, exception, policy, used, start) {
    const course = structuredClone(p);
    const b = course.bench,
      kinds = new Set([p.metric, ...g.goals.map((x) => x.key), ...(g.watch || [])]);
    const needs = (...v) => v.some((k) => kinds.has(k));
    const get = (i) => course.parts[i - 1],
      a = get(b.a),
      m = get(b.meter);
    const bad = String(exception?.message || '');
    const disabled = !policy.repair || used >= policy.repairLimit;
    function proposal(code, cause, evidence, action, enabled, apply, blocked) {
      const result = { kind: code, cause, evidence, edits: [] };
      if (disabled || !enabled) {
        result.kind = 'blocked';
        result.reason = disabled ? (policy.repair ? '修正轮数已用完' : '已关闭装置修正') : blocked;
        if (
          r &&
          p.research &&
          policy.repair &&
          ['alignGate', 'alignProbe', 'extend'].includes(code)
        )
          result.search = true;
        return result;
      }
      const before = JSON.stringify(course);
      try {
        apply();
        if (JSON.stringify(course) === before) throw Error('无新调整');
        if (JSON.stringify(p.research) !== JSON.stringify(course.research))
          throw Error('不得重写目标或搜索范围');
        B.validate(course);
        result.edits.push(action);
        result.next = course;
      } catch (e) {
        result.kind = 'blocked';
        result.reason = e.message;
      }
      return result;
    }
    if (bad) {
      if (m?.kind === 'meter' && m.values.subject !== b.a && a && /仪表/.test(bad))
        return proposal(
          'wire',
          '仪表没有接到正在追踪的对象',
          [bad, '主对象 #' + b.a + '，仪表接在 #' + m.values.subject],
          '仪表 #' + b.meter + ' 的输入从 #' + m.values.subject + ' 改接到 #' + b.a,
          policy.align,
          () => {
            m.values.subject = b.a;
          },
          '接线已锁定',
        );
      if (m && /采样/.test(bad))
        return proposal(
          'sample',
          '采样间隔跳过了末帧',
          [bad],
          '把仪表采样改为每步一次',
          policy.align,
          () => {
            m.values.every = 1;
          },
          '采样间隔已锁定',
        );
      if (needs('gateTime', 'gateSpeed') && !b.gate && a && /光电门/.test(bad)) {
        const v = P.V(a.values.vx, a.values.vy, a.values.vz);
        const t = (p.values.steps * D.macro.dt) / 2,
          point = offset(a.values, v, t);
        return proposal(
          'addGate',
          '没有可读的光电门',
          [bad],
          '根据当前初速度，在估计路径中段添加光电门。X = ' + num(point.x) + ' m',
          policy.hardware && Math.abs(v.x) > 1e-7,
          () => {
            course.parts.push(B.part(course, 'timer', { ...P.xyz(point), ry: 90 }));
            b.gate = course.parts.length;
          },
          '没有可用的 X 向入射速度或禁止加装',
        );
      }
      if (
        needs('landing', 'range') &&
        /平面|碰撞表面/.test(bad) &&
        a &&
        !course.parts.some((t) => ['plane', 'board'].includes(t.kind))
      )
        return proposal(
          'addPlane',
          '没有能与运动体接触的平面',
          [bad],
          '在 Z=0 m 放置可碰撞水平面',
          policy.hardware,
          () => course.parts.push(B.part(course, 'plane', { z: 0, ry: 0 })),
          '禁止加装平面',
        );
      if (needs('probeTime', 'probeSpeed') && /缺少微观探针/.test(bad) && a) {
        const point = offset(a.values, D.vel(a.values), (p.values.steps * D.DT) / 2);
        return proposal(
          'addProbe',
          '没有安装微观探针',
          [bad],
          '在估计飞行路径中点安装被动探针',
          policy.hardware && norm(D.vel(a.values)) > 1e-7,
          () => course.parts.push(B.part(course, 'probe', { ...P.xyz(point), rad: 0.12 })),
          '缺少入射速度或禁止加装探针',
        );
      }
      if (
        needs('pullForce', 'pullEnergy', 'pullWork', 'pullPeak') &&
        !b.values.pullK &&
        !b.values.pullF &&
        !g.declared.includes('bench.pullF') &&
        /拉伸器/.test(bad) &&
        a &&
        get(b.b)
      )
        return proposal(
          'addPull',
          '需要测力，但尚未安装拉伸器',
          [bad],
          '在 A、B 间安装刚度 1 eV/Å² 的拉伸器',
          policy.hardware &&
            !g.fixed.includes('bench.pullK') &&
            !g.declared.includes('bench.pullK'),
          () => {
            b.values.pullK = 1;
          },
          '拉伸器已锁定',
        );
      return fact(bad);
    }
    const stats = r.diagnostics,
      assessment = assess(g, r);
    const evidence = assessment.checks
      .filter((c) => !c.pass)
      .map(
        (c) =>
          r.readings[c.key].trace[0] +
          ' · ' +
          (c.value === null ? c.reason || '未测得' : num(c.value) + ' ' + r.readings[c.key].unit),
      );
    const product = g.goals.find(
      (t) => t.key === 'products' && ['target', 'atLeast'].includes(t.op) && t.value > 0,
    );
    if (start && b.species && product && !g.hold && r.readings.products?.value < product.value) {
      const planner = node ? require('./live-protocol-plan') : LiveProtocolPlan;
      const required = Math.ceil(
        product.op === 'target' ? product.value - product.tolerance : product.value,
      );
      const shortages = planner.deficit(start, b.species, required);
      if (shortages.length) {
        const balance = shortages.map(
          (s) => s.k.toUpperCase() + ' 核需要 ' + s.need + ' 个，已有 ' + s.have + ' 个',
        );
        const missing = shortages.map((s) => s.k.toUpperCase() + ' × ' + s.missing).join('、');
        const instructions = [];
        const result = proposal(
          'supplement',
          '现有原子核数量不足以满足 ' + b.species + ' 的组成要求',
          [...evidence, ...balance],
          '从本段起点补入中性原子 ' + missing + '，保留原装置并重新检查成键',
          g.supplement && policy.hardware,
          () => instructions.push(...planner.supplement(start, course, shortages)),
          '没有补料许可，保持物料清单不变',
        );
        if (result.next) result.edits.push(...new Set(instructions));
        return result;
      }
    }
    if (g.hold && !r.stability.pass) {
      const failing = r.stability.channels.filter((c) => c.failed),
        clock = B.kinds[p.kit].unit;
      for (const c of failing) {
        const v = r.readings[c.key];
        evidence.push(
          v.trace[0] +
            ' 首次越界或缺测在 ' +
            c.first.time +
            ' ' +
            clock +
            '，读数 ' +
            (c.first.value ?? '缺测') +
            ' ' +
            v.unit +
            '，共 ' +
            c.failed +
            ' / ' +
            r.stability.samples +
            ' 个点未通过，最大可测偏差 ' +
            c.peak +
            ' ' +
            v.unit,
        );
      }
      const allowed = (name) => g.actions.includes(name);
      if (p.kit === 'blank' && failing.some((c) => ['sphereK', 'reservoirK'].includes(c.key))) {
        if (allowed('关闭加热器') && b.values.bathPower)
          return proposal(
            'powerOff',
            '热源仍在输入能量',
            evidence,
            '将热源功率由 ' + num(b.values.bathPower) + ' W 调为零',
            true,
            () => {
              b.values.bathPower = 0;
            },
          );
        if (
          allowed('隔热') &&
          b.values.film &&
          a?.kind === 'ball' &&
          Math.abs(a.values.tempK - b.values.bathK) > 1e-8
        )
          return proposal(
            'isolate',
            '热浴与球体仍有温差，换热持续进行',
            [...evidence, '交接温差 ' + num(b.values.bathK - a.values.tempK) + ' K'],
            '隔热，将换热系数由 ' + num(b.values.film) + ' W/(m²·K) 变为零，保留两侧温度',
            policy.hardware,
            () => {
              b.values.film = 0;
            },
            '禁止改变隔热装置',
          );
      }
      if (
        p.kit === 'micro' &&
        stats.atomCharge &&
        failing.some((c) => /^(?:vel|pos|speed)/.test(c.key))
      ) {
        const fields = ['field', 'fieldY', 'fieldZ'],
          mag = ['magX', 'magY', 'magZ'];
        if (allowed('关闭电场') && fields.some((k) => course.values[k]))
          return proposal(
            'electricOff',
            '带电粒子在保持阶段仍受电场力',
            evidence,
            '撤去电场并保留速度，检验漂移是否消失',
            true,
            () => {
              for (const k of fields) course.values[k] = 0;
            },
          );
        if (allowed('关闭磁场') && mag.some((k) => b.values[k]))
          return proposal(
            'magneticOff',
            '外磁场可能改变带电粒子的速度方向',
            evidence,
            '撤去磁场并保留速度，检验漂移是否消失',
            true,
            () => {
              for (const k of mag) b.values[k] = 0;
            },
          );
      }
      return {
        ...fact('保持区间出现偏离或缺测'),
        evidence,
        reason: '没有其余允许的干预，保留初始状态和目标',
      };
    }
    const hasMissing = (...ks) =>
      ks.some((k) => needs(k) && !Number.isFinite(r.readings[k]?.value));
    const bound = r.audit.warnings.find((x) => x.includes('上限为') && x.includes('要求下界'));
    if (bound)
      return {
        ...fact('解析上界排除了给定范围内的目标组合'),
        evidence: [bound, ...evidence],
        reason: '保留原目标，后续阶段暂停',
      };
    // A previous-stage atom cannot be moved. On a fresh attempt only the
    // newly introduced feed can be re-positioned along its original ray.
    if (
      needs('bonds', 'products', 'productAge', 'bondTime', 'pairBond', 'bondAge', 'linkDelay') &&
      stats.cutoff &&
      stats.minDistance > stats.cutoff &&
      !stats.blocked &&
      !r.events.some((e) => e.text.includes('成键')) &&
      !g.goals.some((t) => ['bonds', 'products'].includes(t.key) && t.value === 0 && t.op !== 'max')
    ) {
      const feed = get(b.b),
        fresh = b.b > (g.projection?.ids.length || 0);
      const old = feed.values,
        ray = diff(old, a.values),
        radius = 1.3 * stats.equilibrium;
      const dest = offset(a.values, ray, radius / norm(ray));
      const constrained = [...g.fixed, ...g.declared].some((k) =>
        ['x', 'y', 'z'].some((axis) => k === 'part.' + (b.b - 1) + '.' + axis),
      );
      const context = [
        ...evidence,
        'A、B 的最小采样间距 ' +
          num(stats.minDistance) +
          ' Å，大于本对原子力场截断距离 ' +
          num(stats.cutoff) +
          ' Å',
      ];
      const action =
        '从阶段起点重试，只调整本轮新增的 B 投料位置 (' +
        xyz(old).join(', ') +
        ') → (' +
        xyz(dest).join(', ') +
        ') Å，保留速度';
      const response = proposal(
        'feed',
        '两个反应中心未进入有效成键范围',
        context,
        action,
        fresh && g.moveFeed && policy.align && !constrained,
        () => {
          Object.assign(old, P.xyz(dest));
        },
        !fresh
          ? '不能移动上一阶段已有原子'
          : constrained
            ? '投料位置已由其他显式条件约束'
            : '投料位置未获调整许可',
      );
      if (!response.next && p.research && policy.repair) response.search = true;
      return response;
    }
    if (hasMissing('gateTime', 'gateSpeed', 'probeTime', 'probeSpeed')) {
      const gate = p.kit === 'blank',
        dev = gate ? get(b.gate) : course.parts.find((o) => o.kind === 'probe');
      const miss = gate ? stats.crossing : stats.closest;
      if (dev && miss && miss.gap > dev.values.rad) {
        const center = dev.values;
        const [x, y, z] = miss.point;
        const dest = P.V(x, y, z);
        if (gate) {
          const normal = P.basis(center).n,
            correction = inner(diff(dest, center), normal);
          Object.assign(dest, P.xyz(offset(dest, normal, -correction)));
        }
        const amount = gate ? ' m' : ' Å';
        const message = gate ? '光电门平面有交点，轨迹落在通光孔之外' : '粒子轨迹与探针球面相离';
        return proposal(
          gate ? 'alignGate' : 'alignProbe',
          message,
          [
            ...evidence,
            '轨迹与中心相距 ' + num(miss.gap) + amount + '，半径 ' + center.rad + amount,
          ],
          (gate ? '沿门面平移光电门' : '平移探针到最近的轨迹点') +
            ' (' +
            xyz(center).join(', ') +
            ') → (' +
            xyz(dest).join(', ') +
            ')' +
            amount,
          policy.align &&
            !(!gate && g.goals.some((t) => ['probeTime', 'probeSpeed'].includes(t.key))),
          () => {
            Object.assign(center, P.xyz(dest));
          },
          !policy.align ? '探测器坐标已锁定' : '探针读数是定量目标，保持位置并尝试调整入射条件',
        );
      }
    }
    if (
      needs('capture', 'electrons', 'bound', 'hydrogen', 'linkDelay', 'products', 'bonds') &&
      r.audit.initialCounts?.freeElectrons
    ) {
      if (!stats.electric)
        return {
          ...fact('电荷相互作用关闭，当前模型无法俘获'),
          evidence,
          reason: '保留用户指定的电荷定律',
        };
      if (!stats.cooling) {
        const change = 0.02;
        return proposal(
          'cooling',
          '俘获耗散为零，当前模型不会锁定电子',
          [...evidence, '最小间距 ' + (stats.minDistance ?? '未测得') + ' Å，俘获耗散为零'],
          '恢复俘获耗散 0 → ' + change + ' fs⁻¹',
          policy.restoreCooling && !g.declared.includes('cooling'),
          () => {
            course.values.cooling = change;
          },
          '需要在问题中明确允许恢复耗散',
        );
      }
    }
    if (
      hasMissing(
        'probeTime',
        'gateTime',
        'gateSpeed',
        'landing',
        'capture',
        'bondMean',
        'bondTime',
        'productAge',
      ) &&
      g.extendMax
    ) {
      const n = Math.min(g.extendMax, 2 * p.values.steps);
      if (n > p.values.steps)
        return proposal(
          'extend',
          '观察窗口内没有记录到所需事件',
          evidence,
          '按允许的观察策略，把阶段从 ' + p.values.steps + ' 步延长到 ' + n + ' 步',
          true,
          () => {
            course.values.steps = n;
          },
          '观察步数已到上限',
        );
    }
    if (
      p.kit === 'blank' &&
      a?.kind === 'ball' &&
      b.values.bathCapacity &&
      !b.values.bathPower &&
      p.parts.filter((x) => x.kind === 'ball').length === 1 &&
      needs('sphereK', 'reservoirK') &&
      !g.fixed.includes('bench.bathPower') &&
      !g.declared.includes('bench.bathPower') &&
      !p.research?.variables.some((v) => !['bench.film'].includes(v.key))
    ) {
      const c = a.values.massKg * a.values.heatCapacity,
        cb = b.values.bathCapacity;
      const ts = a.values.tempK,
        tb = b.values.bathK,
        equilibrium = (ts * c + tb * cb) / (c + cb);
      const beyond = g.goals.find(
        (o) =>
          ['sphereK', 'reservoirK'].includes(o.key) &&
          ['target', 'atLeast'].includes(o.op) &&
          o.value - o.tolerance > Math.max(o.key === 'sphereK' ? ts : tb, equilibrium),
      );
      if (beyond && Number.isFinite(equilibrium)) {
        const limit = policy.heaterLimit && (g.heaterLimit ?? policy.heaterLimit);
        const cause = '有限热浴的被动换热上限低于目标';
        const context = [
          ...evidence,
          '初态热平衡温度 ' + num(equilibrium) + ' K，调大换热系数只能加快趋近平衡',
        ];
        if (!limit || !policy.hardware || disabled)
          return {
            ...fact(cause),
            evidence: context,
            reason: !limit ? '未允许外部供能，保留封闭系统' : '禁止加装或已达修正上限',
          };
        const variables = [
          ...(course.research?.variables || []),
          { key: 'bench.bathPower', min: 0, max: limit },
        ];
        const next = S.attach(course, { goals: g.goals, variables, budget: g.budget || 24 });
        return {
          kind: 'heater',
          cause,
          evidence: context,
          edits: [
            '加装独立热源，功率在 0 到 ' + limit + ' W 内搜索。初温、热容、目标和时长保持不变',
          ],
          next,
        };
      }
    }
    const reason = assessment.complete ? '实测偏差超出了目标容差' : '观测窗口内事件缺失';
    const label = stats.blocked
      ? '隔离平面挡住粒子间作用'
      : hasMissing('gateTime', 'gateSpeed') && !stats.crossing
        ? '目标在本阶段没有穿过门所在的平面'
        : reason;
    return {
      ...fact(label),
      kind: p.research ? 'adjust' : 'blocked',
      evidence,
      reason: p.research ? '保留装置并在允许范围内调参' : '没有可调项',
      search: true,
    };
  }
  // Retry a different observation horizon only with local permission. An
  // optimizer that stalls never gets a larger field range or a softer target.
  function replan(g, p, attempt, policy, used, remaining) {
    if (
      !policy.repair ||
      used >= policy.repairLimit ||
      remaining < 8 ||
      !(g.extendMax > p.values.steps)
    )
      return null;
    const next = structuredClone(p),
      old = p.values.steps,
      steps = Math.min(g.extendMax, 2 * old);
    next.values.steps = steps;
    const context = [];
    for (const goal of g.goals) {
      const values = attempt.rows.map((row) => row.measured[goal.key]).filter(Number.isFinite);
      const descriptor = B.readouts(p)[goal.key];
      if (!values.length) context.push(descriptor.name + ' 在本轮均缺测');
      else
        context.push(
          descriptor.name +
            ' 本轮范围 ' +
            num(Math.min(...values)) +
            ' 到 ' +
            num(Math.max(...values)) +
            ' ' +
            descriptor.unit,
        );
    }
    return {
      kind: 'extend',
      cause: '当前时长内的 ' + attempt.rows.length + ' 组试算未同时达标',
      evidence: context,
      edits: [
        '观察从 ' +
          old +
          ' 步改为 ' +
          steps +
          ' 步，按原边界重新估计响应。剩余 ' +
          remaining +
          ' 组',
      ],
      next: B.validate(next),
    };
  }
  // Repeat the winning experiment with exactly one intervention withdrawn.
  // Keep all other optimized parameters, including those selected after a repair.
  function controls(candidate, history, original) {
    const runs = [],
      seen = new Set();
    function add(p, title, key) {
      if (seen.has(key)) return;
      seen.add(key);
      delete p.research;
      runs.push({ p, title, key });
    }
    for (const { before, after, kind } of history) {
      const p = structuredClone(candidate);
      if (kind === 'wire' || kind === 'sample') {
        const idx = before.bench.meter - 1,
          field = kind === 'wire' ? 'subject' : 'every';
        p.parts[idx].values[field] = before.parts[idx].values[field];
        add(p, kind === 'wire' ? '恢复原仪表接线' : '恢复原采样频率', kind);
      } else if (['powerOff', 'isolate', 'electricOff', 'magneticOff'].includes(kind)) {
        const [fields, title] = {
          powerOff: [['bathPower'], '重新接通热源'],
          isolate: [['film'], '撤去隔热'],
          electricOff: [['field', 'fieldY', 'fieldZ'], '恢复原电场'],
          magneticOff: [['magX', 'magY', 'magZ'], '恢复原磁场'],
        }[kind];
        for (const k of fields) {
          if (kind === 'electricOff') p.values[k] = before.values[k];
          else p.bench.values[k] = before.bench.values[k];
        }
        add(p, title, kind);
      } else if (kind === 'cooling') {
        p.values.cooling = before.values.cooling;
        add(p, '恢复原俘获耗散', 'cooling');
      } else if (kind === 'heater') {
        p.bench.values.bathPower = 0;
        add(p, '单独断开加热器', 'bench.bathPower');
      } else if (kind === 'supplement') {
        p.parts.splice(before.parts.length, after.parts.length - before.parts.length);
        for (const slot of ['b', 'c']) p.bench[slot] = before.bench[slot];
        add(p, '只撤销补料，保留原始投料', 'supplement');
      } else if (kind === 'feed') {
        const i = before.bench.b - 1;
        for (const k of 'xyz') p.parts[i].values[k] = before.parts[i].values[k];
        add(p, '仅还原进料位置', kind);
      } else if (kind === 'alignGate' || kind === 'alignProbe') {
        const index =
          kind === 'alignGate'
            ? before.bench.gate - 1
            : before.parts.findIndex((o) => o.kind === 'probe');
        for (const axis of 'xyz') p.parts[index].values[axis] = before.parts[index].values[axis];
        add(p, kind === 'alignGate' ? '仅撤回光电门平移' : '仅撤回探针对准', kind);
      } else if (kind === 'extend') {
        p.values.steps = original.values.steps;
        add(p, '还原观察时长', kind);
      } else if (kind === 'addPull') {
        p.bench.values.pullK = 0;
        add(p, '移除拉伸器', 'bench.pullK');
      } else if (
        after.parts.length === before.parts.length + 1 &&
        p.parts.length === after.parts.length
      ) {
        const part = p.parts.pop();
        if (kind === 'addGate') p.bench.gate = 0;
        add(p, '移除新增的' + D.labels[part.kind], kind);
      }
    }
    for (const { key } of candidate.research?.variables || []) {
      const old = S.value(original, key);
      if (!Number.isFinite(old) || old === S.value(candidate, key) || seen.has(key)) continue;
      const p = structuredClone(candidate);
      const [kind, k, field] = key.split('.');
      if (kind === 'part') p.parts[k].values[field] = old;
      else if (kind === 'bench') p.bench.values[k] = old;
      else p.values[key] = old;
      add(p, '仅还原' + S.controls(candidate)[key].name + '至 ' + num(old), key);
    }
    return runs;
  }
  function changes(p, q) {
    if (!q?.research) return [];
    const controls = S.controls(p),
      lines = [];
    for (const { key } of q.research.variables) {
      const a = S.value(p, key),
        b = S.value(q, key),
        f = controls[key];
      if (a !== b) lines.push(f.name + ' ' + num(a) + ' → ' + num(b) + ' ' + f.unit);
    }
    return lines;
  }
  return { assess, stability, diagnostic, diagnose, replan, changes, controls };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveRepair;
