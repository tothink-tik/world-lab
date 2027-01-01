'use strict';
// Each tick integrates the current editable world. The renderer never decides a reaction.
const LiveDynamics = (() => {
  const node = typeof module === 'object' && module.exports;
  const P = node ? require('./physics.js') : WorldPhysics;
  const chemistry = node ? require('./live-chemistry.js') : LiveChemistry;
  const matter = node ? require('./live-matter.js') : LiveMatter;
  const macro = node ? require('./macro-physics.js') : MacroPhysics;
  const meter = node ? require('./live-meter.js') : LiveMeter;
  const pulse = node ? require('./live-pulse.js') : LivePulse;
  const positionLimit = 1e9;
  const isSI = (w, o) =>
    macro.isBody(o) ||
    ['timer', 'meter', 'board'].includes(o?.k) ||
    (Boolean(w.macro) && ['plane', 'probe', 'cell'].includes(o?.k));
  const timeLabel = (w, frame = w.frame) =>
    w.macro ? (frame * macro.dt).toFixed(2) + ' s' : (frame / 10).toFixed(1) + ' fs';
  // A mixed scene has two independent clocks. Instrument traces use the
  // measured subject's clock, while the page event log keeps absolute times.
  function observationClock(w, selected) {
    const target = selected?.k === 'meter' ? byId(w, selected.subject) : selected;
    const piston = target && macro.pneumatics.link(w, target.id);
    const cell = piston ? byId(w, piston.cell) : target;
    const gas = cell?.spectralGas;
    const origin = gas ? macro.pneumatics.Law.installedAt(cell) : 0;
    const scale = target && !isSI(w, target) ? {} : w;
    return { origin, relative: !!gas, label: (n) => timeLabel(scale, n - origin) };
  }
  const microEvents = new Set([
    'h',
    'm',
    'assign',
    'particle',
    'isotope',
    'extract',
    'impulse',
    'exchange',
    'break',
    'bond',
    'cleave',
    'swap',
    'reaction',
    'vibration',
    'fixture',
    'stretch',
    'place',
    'light',
    'blocked',
  ]);
  const eventTime = (w, type, frame) => timeLabel(microEvents.has(type) ? {} : w, frame);
  // A pair can be installed after hundreds of microscopic samples. An earlier
  // trigger has already fired by the time a new apparatus is added to its frame.
  function eventClock(page, w) {
    const first =
      page.isotopeStudy && page.edits.find((e) => e.state.frame <= w.frame && e.state.macro)?.state;
    const origin = first?.bodies.some((c) => c.spectralGas?.isotopeArm) ? first.frame : null;
    function stamp(kind, n, seconds) {
      if (origin != null) {
        if (n < origin || (n === origin && kind === 'trigger') || microEvents.has(kind))
          return timeLabel({}, n);
        if (Number.isFinite(seconds)) return +(seconds - origin * macro.dt).toFixed(5) + ' s';
        return timeLabel(w, n - origin);
      }
      return Number.isFinite(seconds) ? +seconds.toFixed(5) + ' s' : eventTime(w, kind, n);
    }
    return { origin, stamp };
  }
  const A = node ? require('./atomic-scale.js') : AtomicScale;
  const H = node ? require('./hydrogen.js') : Hydrogen;
  const M = node ? require('./materials.js') : Materials;
  const PP = node ? require('./particles.js') : ParticlePhysics;
  const weights = node ? require('./weights.js') : HydrogenWeights;
  const learned = H.fittedAcceleration(weights);
  const refinedWeights = node ? require('./hydrogen-refined.js') : HydrogenRefined;
  const refined = H.boundedFit(refinedWeights);
  const binding = Object.freeze({ distance: 1.9, energy: -0.01, duration: 8 });
  const { V, xyz, diff, offset, times, inner, unit, norm, basis } = P;
  const K = A.mechanics;
  const DT = K.constants.frame,
    sub = K.constants.substeps,
    historySize = 2400;
  const labels = {
    neutron: '中子',
    ion: '多电子离子',
    p: '质子',
    e: '电子',
    h: '氢原子',
    c: '碳原子',
    n: '氮原子',
    o: '氧原子',
    m: '氢分子',
    ball: '碰撞球',
    box: '刚体方块',
    wheel: '圆柱轮',
    plane: '绝对平面',
    board: '有限板',
    beam: '光源',
    gate: '小孔板',
    probe: '探针',
    timer: '光电门',
    meter: '数字仪表',
    screen: '光屏',
    cell: '活塞气室',
  };
  const symbols = {
    neutron: 'n⁰',
    ion: 'X⁺',
    p: 'p⁺',
    e: 'e⁻',
    h: 'H',
    c: 'C',
    n: 'N',
    o: 'O',
    m: 'H₂',
    ball: '●',
    box: '▣',
    wheel: '◉',
    plane: '▱',
    board: '▰',
    beam: '↣',
    gate: '◉',
    probe: '◎',
    timer: '◫',
    meter: '∿',
    screen: '▥',
    cell: '◫',
  };
  const moving = ['p', 'e', 'neutron', 'ion', 'h', 'c', 'n', 'o', 'm', 'ball', 'box', 'wheel'];
  // Reduced inertial masses for the capture sandbox, in eV fs² / Å².
  // Their sum matches the original Morse simulator. They are not the measured masses.
  const Nu = chemistry.Nu;
  const masses = { ...A.masses, ...chemistry.mass, h: H.MASS, m: 2 * H.MASS, ball: 240 };
  const rules = {
    electric: 1,
    cross: 0.02,
    strength: 1,
    damping: 0.055,
    cooling: 0.26,
    gravity: 0,
    field: 0,
    fieldY: 0,
    fieldZ: 0,
    exchange: true,
  };
  const vel = (o) => V(o.vx, o.vy, o.vz);
  const putV = (o, v) => Object.assign(o, { vx: v.x, vy: v.y, vz: v.z });
  const mass = (o) =>
    o.k === 'ion' || o.k === 'neutron'
      ? matter.inertia(o)
      : macro.isBody(o)
        ? o.massKg
        : o.k === 'ball'
          ? (o.massScale ?? masses.ball)
          : o.nuclide
            ? o.k === 'p'
              ? Nu.nucleus(o)
              : chemistry.atomMass(o)
            : masses[o.k] || Infinity;
  const charge = matter.charge;
  const hydrogenPair = (a, b) => matter.free(a) && matter.free(b) && a.k !== b.k;
  const mobile = (o) => moving.includes(o.k);
  const pos = (o, p) => Object.assign(o, xyz(p));
  const byId = (w, id) => w.bodies.find((o) => o.id === id);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const round = (v) => Number(v.toFixed(4));
  function blank() {
    return {
      frame: 0,
      next: 1,
      rules: { ...rules },
      bodies: [],
      pairs: {},
      events: [],
      triggers: [],
    };
  }
  function add(w, k, props = {}) {
    if (!Object.hasOwn(labels, k) || w.bodies.length >= 48) throw Error('每页最多容纳 48 件对象');
    if (['board', 'box', 'wheel', 'meter'].includes(k) && !macro.enable(w))
      throw Error('请新建宏观场景放置刚体和有限板');
    const common = { k, x: 0, y: 0, z: 1.25, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, a: 0, pin: false };
    const defs = {
      ion: matter.core,
      plane: { ...P.newPlane(0, 0, 1.25, 0, 90), rest: 0.86, mu: 0.03 },
      board: macro.structure.board,
      meter: meter.defaults,
      screen: { x: 3.6, ry: 90, hits: 0 },
      gate: { x: -1.5, ry: 90, aperture: 0.32 },
      probe: { rad: 0.85, hits: 0, inside: [], lastSpeed: 0 },
      timer: { rad: 0.65, ry: 90, hits: 0, lastSpeed: 0, direction: 'both' },
      beam: { x: -4.2, z: 1.25, energy: 15, on: true, period: 3, last: -1000 },
      ball: w.macro ? { ...macro.sphere, z: 2.5 } : { z: 3.1, radius: 0.28, vz: -0.13, vx: 0.052 },
      m: { bond: H.EQUILIBRIUM, rv: 0, angular: V(0, 0, 0) },
      cell: {
        x: 2.7,
        y: 1.2,
        z: 1.25,
        volume: 1.36,
        target: 1.36,
        amount: 20,
        water: 0,
        intake: true,
        feed: null,
      },
    };
    const o = {
      ...common,
      ...defs[k],
      ...(macro.body.defaults[k]
        ? { ...macro.sphere, ...macro.body.defaults[k], tx: 0, ty: 0, tz: 0 }
        : {}),
      ...props,
      k,
      id: w.next++,
      ...(w.frame ? { createdFrame: w.frame } : {}),
    };
    if (!Nu.valid(o)) throw Error('元素与同位素质量数不匹配');
    if (!matter.valid(o))
      throw Error('离子组成无效，需 2–10 个质子，0–20 个中子，电子数最多比质子数多 1 且不超过 10');
    matter.neutralize(o);
    if (k === 'box') delete o.radius;
    if (props.material || props.massMode || props.rho !== undefined)
      macro.body.apply(o, { ...props, k, id: o.id, ...(w.frame ? { createdFrame: w.frame } : {}) });
    if (!w.frame) delete o.createdFrame;
    delete o.uid;
    A.initialize(o);
    w.bodies.push(o);
    return o;
  }
  const held = (o) => o.pin || o.held;
  // Taking a constituent out of its parent's rigid representation makes it an
  // independent body. Start exactly at the modelled position and velocity.
  function take(w, id, part, reason = 'drag') {
    let o = byId(w, id);
    if (!o) throw Error('对象已变化，请重新选择');
    if (part) {
      const depth = Number(o.k === 'm') + Number(part.k !== 'h');
      if (w.bodies.length + depth > 48) throw Error('本页剩余空间不足，无法展开组分');
      if (!A.composite(o) || !A.sites(o)[part.index] || !['h', 'p', 'e'].includes(part.k))
        throw Error('所选组分不存在');
      if (o.k === 'm') {
        const sites = A.sites(o),
          dv = A.relativeVelocity(o),
          pairs = A.components(o);
        remove(w, o.id);
        const kids = pairs.map(({ center }, i) => {
          const child = add(w, 'h', { ...center, custom: !!o.custom });
          child.sites = [sites[i]];
          putV(child, offset(vel(o), dv, i === 0 ? -0.5 : 0.5));
          return child;
        });
        metric(
          w,
          reason === 'escape' ? 'break' : 'extract',
          reason === 'escape'
            ? '组分超出范围 · H₂ 拆为两个 H'
            : reason === 'exchange'
              ? '竞争重配 · H₂ 解组'
              : '手动取出组分 · H₂ 拆为两个 H',
          o,
          {
            children: kids.map((k) => k.id),
            reason,
          },
        );
        o = kids[part.index];
      }
      if (part.k !== 'h') {
        const pair = A.components(o)[0];
        remove(w, o.id);
        const kids = [pair.p, pair.e].map((item) => {
          const child = add(w, item.k, { ...item, custom: !!o.custom });
          child.uid = item.uid;
          return child;
        });
        metric(
          w,
          reason === 'escape' ? 'break' : 'extract',
          reason === 'escape'
            ? '失去束缚 · e⁻ ' + pair.e.uid + ' 离开 p⁺ ' + pair.p.uid
            : reason === 'exchange'
              ? '竞争重配 · 原束缚解除'
              : '手动取出组分 · H 拆为质子与电子',
          o,
          {
            children: kids.map((k) => k.id),
            reason,
          },
        );
        o = kids.find((k) => k.k === part.k);
      }
    }
    o.held = true;
    if (macro.isBody(o)) delete o.lastGate;
    for (const key of Object.keys(w.pairs))
      if (key.split('/').includes(String(o.id))) delete w.pairs[key];
    return o;
  }
  function turnGroup(w, o, attrs) {
    const B = macro.body;
    if (!B.rigid(o)) return;
    const group = macro.structure.component(w, o.id).filter((b) => b !== o);
    if (!group.length || group.some(B.fixed)) return;
    const before = basis(o),
      after = basis({ ...o, ...attrs });
    for (const b of group) {
      const next = offset(o, B.world(after, B.toLocal(before, diff(b, o))));
      B.reorient(b, before, after);
      pos(b, next);
      delete b.lastGate;
    }
  }
  function move(w, id, values) {
    const o = byId(w, id);
    if (!o?.held) throw Error('没有抓取这个对象');
    if ('x' in values) {
      if (macro.isBody(o)) macro.structure.translate(w, o, diff(values, o));
      pos(o, values);
    } else {
      turnGroup(w, o, values);
      o.a = values.a;
      o.ry = values.ry;
      steer(o);
    }
    macro.pneumatics.align(w, id);
    reconcileChem(w);
  }
  function drop(w, id, start) {
    const o = byId(w, id);
    if (!o) return;
    delete o.held;
    const distance = norm(diff(o, start));
    const action =
      distance > 0.0001 ? '移动 ' + round(distance) + (isSI(w, o) ? ' m' : ' Å') : '调整朝向';
    metric(w, 'move', labels[o.k] + ' ' + A.identity(o) + ' · ' + action, o, {
      from: xyz(start),
      distance,
      angle: [o.a, o.ry],
    });
  }
  // Pairing is a constraint on capture. It never creates a bond or changes a force.
  const targetOf = (w, uid) => w.targets?.[uid] ?? 'auto';
  function permitted(w, a, b) {
    const x = A.identity(a),
      y = A.identity(b);
    const left = targetOf(w, x),
      right = targetOf(w, y);
    return (left === 'auto' || left === y) && (right === 'auto' || right === x);
  }
  function unlink(targets, uid) {
    const peer = targets[uid];
    if (peer && targets[peer] === uid) delete targets[peer];
    delete targets[uid];
  }
  function discard(w, id) {
    const o = byId(w, id);
    if (!o) return;
    const targets = { ...w.targets };
    for (const p of A.members(o)) unlink(targets, p.uid);
    if (w.targets) w.targets = targets;
    remove(w, id);
  }
  function release(w, uid, reason = 'assign') {
    const p = A.find(w, uid);
    if (!p) throw Error('未找到这颗粒子');
    if (p.partner === null) return p.host;
    const free = take(w, p.host.id, { k: p.k, index: p.index }, reason);
    delete free.held;
    return free;
  }
  function assign(w, uid, to) {
    const source = A.find(w, uid);
    if (!source) throw Error('粒子已移除');
    const auto = to === 'auto',
      free = to === 'free';
    const peer = auto || free ? null : A.find(w, to);
    if (!auto && !free && (!peer || peer.k === source.k)) throw Error('请选择同页另一种电荷的粒子');
    if (targetOf(w, uid) === to) return source.host;
    const changed = [uid, to, targetOf(w, uid), targetOf(w, to)];
    const targets = { ...w.targets };
    unlink(targets, uid);
    if (peer) {
      unlink(targets, to);
      targets[uid] = to;
      targets[to] = uid;
    } else if (free) targets[uid] = 'free';
    // Work on a copy so capacity errors cannot leave a half-released molecule.
    const work = {
      ...w,
      bodies: w.bodies.map((o) => ({ ...o })),
      pairs: { ...w.pairs },
      events: [...w.events],
      targets,
    };
    if (!auto && source.partner !== to) {
      release(work, uid);
      if (peer) release(work, to);
    }
    const affected = new Set(changed.map((x) => A.find(work, x)?.host.id).filter(Boolean));
    for (const key of Object.keys(work.pairs))
      if (key.split('/').some((id) => affected.has(+id))) delete work.pairs[key];
    const o = A.find(work, uid).host;
    const label = auto
      ? '自动配对'
      : free
        ? '保持自由'
        : '仅与 ' + symbols[peer.k] + ' ' + to + ' 配对';
    metric(work, 'assign', symbols[source.k] + ' ' + uid + ' · ' + label, o, {
      uid,
      to,
      previous: targetOf(w, uid),
    });
    Object.assign(w, work);
    return o;
  }
  const coordinateKeys = ['x', 'y', 'z', 'vx', 'vy', 'vz'];
  function editParticle(w, uid, patch) {
    const selected = A.find(w, uid);
    if (!selected) throw Error('粒子已移除');
    const { k, index, host } = selected;
    const entries = Object.entries(patch);
    if (
      !entries.length ||
      entries.some(([key, value]) =>
        key === 'owner'
          ? typeof value !== 'string' || !A.validGroup(value)
          : !coordinateKeys.includes(key) ||
            !Number.isFinite(value) ||
            Math.abs(value) > (key.startsWith('v') ? 6 : positionLimit),
      )
    )
      throw Error('分组限 24 字，坐标绝对值不超过 10⁹ Å，速度范围 ±6 Å/fs');
    const update = { ...patch };
    if ('owner' in update) update.owner = update.owner.trim();
    const physical = coordinateKeys.some((key) => Object.hasOwn(update, key));
    let result = host;
    if (index < 0) {
      Object.assign(host, update);
    } else {
      const sites = A.sites(host),
        s = sites[index];
      const revised = { ...s };
      if ('owner' in update) revised[k + 'Owner'] = update.owner;
      if (physical) {
        // Move only the selected constituent. Reconstruct centre and relative
        // coordinates so every other particle keeps its instantaneous state.
        const pairs = A.components(host),
          pair = pairs[index],
          old = pair[k],
          next = { ...old, ...update };
        const mp = Nu.nucleus(host);
        const fraction = mass(old) / (mp + A.masses.e);
        const delta = diff(next, old),
          dv = diff(vel(next), vel(old));
        const direction = k === 'e' ? 1 : -1;
        revised.r = offset(s.r, delta, direction);
        revised.v = offset(s.v, dv, direction);
        const mu = (mp * A.masses.e) / (mp + A.masses.e);
        const energy =
          (mu * inner(revised.v, revised.v)) / 2 + K.potential(norm(revised.r), s.strength);
        const shift = times(delta, fraction),
          kick = times(dv, fraction);
        const atomMove = host.k === 'h' ? 1 : 0.5;
        let d, relative;
        if (host.k === 'm') {
          const side = index === 0 ? -1 : 1;
          d = offset(diff(pairs[1].center, pairs[0].center), shift, side);
          relative = offset(A.relativeVelocity(host), kick, side);
        }
        if (energy >= 0 || norm(revised.r) > 2.5 || (d && (norm(d) < 0.28 || norm(d) > 1.9))) {
          result = release(w, uid, 'particle');
          Object.assign(result, update);
        } else {
          pos(host, offset(host, shift, atomMove));
          putV(host, offset(vel(host), kick, atomMove));
          if (d) {
            host.bond = norm(d);
            host.rv = inner(relative, unit(d));
            host.angular = offset(V(0, 0, 0), P.cross(d, relative));
            setAxis(host, unit(d));
          }
        }
      }
      if (result === host) host.sites = sites.map((x, i) => (i === index ? revised : x));
    }
    if (physical)
      for (const key of Object.keys(w.pairs))
        if (key.split('/').includes(String(result.id))) delete w.pairs[key];
    const message = physical
      ? '单独调整 ' +
        entries
          .filter(([k]) => k !== 'owner')
          .map(([name, value]) => name + '=' + round(value))
          .join('、')
      : '所属方改为 ' + (update.owner || '未分组');
    metric(w, 'particle', symbols[k] + ' ' + uid + ' · ' + message, result, { uid, update });
    return result;
  }
  function validParticles(w) {
    const list = A.list(w),
      members = new Map(list.map((p) => [p.uid, p]));
    if (members.size !== list.length || list.some((p) => !A.validId(p.uid))) return false;
    if (w.targets === undefined) return true;
    if (!w.targets || typeof w.targets !== 'object' || Array.isArray(w.targets)) return false;
    for (const [uid, value] of Object.entries(w.targets)) {
      const p = members.get(uid);
      if (!p) return false;
      if (value === 'free') {
        if (p.partner !== null) return false;
        continue;
      }
      const target = members.get(value);
      if (
        !target ||
        target.k === p.k ||
        w.targets[value] !== uid ||
        (p.partner !== null && p.partner !== value)
      )
        return false;
    }
    return true;
  }

  function seed(transverse = 0) {
    const w = blank();
    for (const side of [-1, 1]) {
      add(w, 'p', { x: side * 2.18, vx: -side * 0.078, vz: side * transverse });
      add(w, 'e', { x: side * 3.12, z: 2.95, vx: -side * 0.1, vz: -0.035 + side * transverse });
    }
    return w;
  }
  const metric = (w, type, text, o, extra = {}) => {
    const e = { frame: w.frame, type, text, ...(o ? { id: o.id, ...xyz(o) } : {}), ...extra };
    w.events.push(e);
    if (w.events.length > 100) {
      const dropped = w.events.shift();
      // The short rolling view is not the source of truth for dense frame exports.
      if (dropped.frame === w.frame) {
        w.overflow ??= [];
        if (w.overflow.length < 4096) w.overflow.push(dropped);
        else w.eventLimit = true;
      }
    }
    return e;
  };
  const frameEvents = (w) => [
    ...(w.overflow || []),
    ...w.events.filter((e) => e.frame === w.frame),
  ];
  const dist = (plane, p) => inner(plane.n, diff(p, plane.o));
  const walls = (w) => w.bodies.filter((o) => o.k === 'plane').map((o) => ({ o, n: basis(o).n }));
  function separated(sides, a, b) {
    return sides.some((s) => s.o.separate === 'block' && dist(s, a) * dist(s, b) < 0);
  }
  function inspectChem(w) {
    const sides = walls(w);
    return chemistry.evaluate(w, (a, b) => separated(sides, a, b));
  }
  function reconcileChem(w) {
    if (!w.chem) return;
    const sides = walls(w);
    chemistry.update(w, (a, b) => separated(sides, a, b), metric, DT, false);
  }
  function remove(w, id) {
    chemistry.remove(w, id, metric);
    w.bodies = w.bodies.filter((o) => o.id !== id);
    meter.detach(w, id);
    if (w.springs?.length) w.springs = w.springs.filter((s) => s.a !== id && s.b !== id);
    if (w.rods?.length) w.rods = w.rods.filter((s) => s.a !== id && s.b !== id);
    if (w.pistons?.length) w.pistons = w.pistons.filter((s) => s.cell !== id && s.load !== id);
    if (w.hinges?.length) w.hinges = w.hinges.filter((s) => s.a !== id && s.b !== id);
    for (const key in w.pairs) if (key.split('/').includes(String(id))) delete w.pairs[key];
  }
  const identity = (a, b) => Math.min(a.id, b.id) + '/' + Math.max(a.id, b.id);
  function contact(a, b, w, field = null) {
    const r = Math.max(1e-6, norm(diff(a, b))),
      v = diff(vel(a), vel(b));
    const kinetic = (((mass(a) * mass(b)) / (mass(a) + mass(b))) * inner(v, v)) / 2;
    if (!field && chemistry.isAtom(a) && chemistry.isAtom(b) && chemistry.active(w))
      field = inspectChem(w);
    const chem =
      field?.engaged.has(a.id) &&
      field.engaged.has(b.id) &&
      field.links.find((l) => l.id === identity(a, b));
    if (chem) {
      const e = chem.edge || w.chem?.pending.find((x) => x.a === chem.a.id && x.b === chem.b.id);
      return {
        r,
        energy: chem.E,
        kinetic,
        potential: chem.V,
        chemical: true,
        linked: !!chem.edge,
        atomic: false,
        pair: false,
        time: e ? round((w.frame - e.since + Number(!chem.edge)) * DT) : 0,
      };
    }
    const atomic = hydrogenPair(a, b),
      pair =
        chemistry.compactPair(a, b) &&
        !(field && (field.engaged.has(a.id) || field.engaged.has(b.id)));
    const potential =
      charge(a) && charge(b)
        ? -charge(a) * charge(b) * K.potential(r, w.rules.electric)
        : pair
          ? H.potential(r) * w.rules.strength
          : 0;
    return {
      r,
      energy: kinetic + potential,
      kinetic,
      potential,
      atomic,
      pair,
      time: w.pairs[identity(a, b)] || 0,
    };
  }
  function gauge(w, id) {
    const a = byId(w, id);
    if (!a) return null;
    if (a.k === 'cell') return gas(a);
    if (!mobile(a)) return null;
    const field = chemistry.isAtom(a) && chemistry.active(w) ? inspectChem(w) : null;
    const scored = w.bodies
      .filter((b) => mobile(b) && a !== b && macro.isBody(a) === macro.isBody(b))
      .map((b) => ({ b, ...contact(a, b, w, field) }));
    // Measure the designated partner even if another opposite charge is closer.
    const priority = (c) =>
      c.chemical ? (c.linked ? 4 : 3) : c.atomic ? (permitted(w, a, c.b) ? 2 : 1) : Number(c.pair);
    const nearest = scored.sort((x, y) => priority(y) - priority(x) || x.r - y.r)[0];
    if (nearest) nearest.blocked = separated(walls(w), a, nearest.b);
    return nearest;
  }
  function ion(w) {
    // A geometry comparison for exactly two protons and one electron.
    if (w.bodies.reduce((n, b) => n + ({ p: 1, e: 1, h: 2, m: 4 }[b.k] || 0), 0) !== 3) return null;
    const members = A.list(w),
      p = members.filter((x) => x.k === 'p'),
      sides = walls(w);
    if (
      p.length !== 2 ||
      members.some((x) => members.some((y) => separated(sides, x.state, y.state)))
    )
      return null;
    const r = norm(diff(p[0].state, p[1].state));
    if (r < 0.05) return null;
    return {
      ...K.twoCentre(r),
      protons: p.map((x) => x.uid),
      electron: members.find((x) => x.k === 'e').uid,
    };
  }
  const { gas, constants: gasConstants } = macro.pneumatics;

  // Cross-site forces are evaluated at the actual particle positions. A bound
  // site's relative motion responds to all external charges. The existing H-H
  // model already advances the centres of neutral sites, so only a free charge
  // can also exchange centre-of-mass momentum with a composite here.
  const chargeFactor = K.chargeFactor;
  function crossKick(parts, sides, rules, dt) {
    const scale = (rules.cross || 0) * rules.electric;
    if (!scale || !parts.some(A.composite)) return;
    const sites = [],
      free = [];
    for (const o of parts) {
      if (charge(o)) free.push({ host: o, state: o, q: charge(o), v: V(0, 0, 0) });
      else if (A.composite(o)) {
        const states = A.components(o);
        states.forEach((pair, index) => {
          const site = { o, index, center: V(0, 0, 0) };
          for (const k of ['p', 'e'])
            site[k] = { host: o, state: pair[k], site, q: charge(pair[k]), v: V(0, 0, 0) };
          sites.push(site);
        });
      }
    }
    const addImpulse = (part, impulse, sign, exchange) => {
      if (held(part.host)) return;
      part.v = offset(part.v, impulse, sign / mass(part.state));
      if (exchange && part.site)
        part.site.center = offset(
          part.site.center,
          impulse,
          sign / (part.host.nuclide ? mass(part.host) : H.MASS),
        );
    };
    function interact(a, b, exchange) {
      if ((held(a.host) && held(b.host)) || separated(sides, a.state, b.state)) return;
      const d = diff(b.state, a.state);
      const impulse = times(d, -a.q * b.q * dt * chargeFactor(scale, inner(d, d)));
      addImpulse(a, impulse, 1, exchange);
      addImpulse(b, impulse, -1, exchange);
    }
    for (let i = 0; i < sites.length; i++) {
      const a = sites[i];
      for (const b of free) {
        interact(a.p, b, true);
        interact(a.e, b, true);
      }
      for (let j = i + 1; j < sites.length; j++) {
        const b = sites[j];
        interact(a.p, b.p, false);
        interact(a.p, b.e, false);
        interact(a.e, b.p, false);
        interact(a.e, b.e, false);
      }
    }
    for (const a of free) if (!held(a.host)) putV(a.host, offset(vel(a.host), a.v));
    for (const { o, index, p, e, center } of sites) {
      if (held(o)) continue;
      const dv = diff(e.v, p.v);
      o.sites = A.sites(o).map((s, i) => (i === index ? { ...s, v: offset(s.v, dv) } : s));
      putV(o, offset(vel(o), center, o.k === 'h' ? 1 : 0.5));
      if (o.k === 'm' && inner(center, center) > 0) {
        const axis = basis(o).i;
        const sign = index === 0 ? -1 : 1;
        o.rv += sign * inner(axis, center);
        o.angular = offset(o.angular || V(0, 0, 0), P.cross(axis, center), sign * o.bond);
      }
    }
  }
  // These readings describe the corresponding pair term, not the resultant
  // force, a probability of capture, or the number of chemical bonds.
  function connections(w, uid) {
    const source = A.find(w, uid);
    if (!source) return [];
    const sides = walls(w);
    const target = targetOf(w, uid);
    const competition = exchangeOptions(w, sides);
    return A.list(w)
      .filter((peer) => peer.k !== source.k)
      .map((peer) => {
        const bond = source.partner === peer.uid;
        const cross = !bond && (source.index >= 0 || peer.index >= 0);
        const r = norm(diff(source.state, peer.state));
        const blocked = !bond && separated(sides, source.state, peer.state);
        const strength = blocked
          ? 0
          : bond
            ? A.sites(source.host)[source.index].strength
            : w.rules.electric * (cross ? w.rules.cross || 0 : 1);
        const force = r * chargeFactor(strength, r * r);
        const designated = target === peer.uid;
        const option = competition.find(
          (t) => (t.uid === uid && t.next === peer.uid) || (t.next === uid && t.uid === peer.uid),
        );
        const c = !bond && !cross ? contact(source.host, peer.host, w) : null;
        let reason;
        if (bond) reason = '已束缚';
        else if (blocked) reason = '隔离平面阻挡';
        else if (cross && !w.rules.cross) reason = '跨组作用已关';
        else if (!w.rules.electric) reason = '电荷作用已关';
        else if (cross && option?.valid) reason = '竞争重配 ' + option.time + ' / 0.5 fs';
        else if (cross && option)
          reason =
            option.r >= 0.76
              ? '跨组作用 · 间距过大'
              : option.energy >= -0.4
                ? '跨组作用 · 能量过高'
                : '跨组作用 · 原配对更优';
        else if (cross) reason = '跨组作用';
        else if (held(source.host) || held(peer.host)) reason = '固定或抓取中';
        else if (!permitted(w, source.host, peer.host))
          reason =
            target === 'free' || targetOf(w, peer.uid) === 'free' ? '保持自由' : '另有指定目标';
        else if (!w.rules.cooling) reason = '耗散已关';
        else if (r >= 0.76) reason = '间距过大';
        else if (c.energy >= -0.4) reason = '相对能量过高';
        else reason = '满足俘获条件';
        return {
          peer,
          bond,
          cross,
          designated,
          blocked,
          r,
          force,
          reason,
          time: c?.time || 0,
          energy: c?.energy,
        };
      });
  }
  function kick(parts, sides, rules, dt, predict, chemWorld, frame) {
    const engaged =
      chemWorld && chemistry.kick(chemWorld, parts, (a, b) => separated(sides, a, b), dt, frame);
    // v0.8 replay keeps its sequential damping. All new scenes evaluate each
    // charge pair from the same velocities, including when cross is set to zero.
    const initial = rules.cross !== undefined && parts.length > 2 ? [] : null;
    if (chemWorld?.pull) {
      const load = matter.pull(chemWorld);
      if (load && !separated(sides, load.a, load.b)) {
        for (const [o, sign] of [
          [load.a, 1],
          [load.b, -1],
        ])
          if (!held(o)) putV(o, offset(vel(o), load.force, (sign * dt) / mass(o)));
      }
    }
    for (const a of parts) {
      if (!held(a)) {
        a.vz -= rules.gravity * dt;
        a.vx += (charge(a) * rules.field * dt) / mass(a);
        if (rules.fieldY) a.vy += (charge(a) * rules.fieldY * dt) / mass(a);
        if (rules.fieldZ) a.vz += (charge(a) * rules.fieldZ * dt) / mass(a);
      }
      if (initial) initial.push(vel(a));
    }
    for (let i = 0; i < parts.length; i++)
      for (let j = i + 1; j < parts.length; j++) {
        const a = parts[i],
          b = parts[j],
          q = charge(a) * charge(b),
          pair = chemistry.compactPair(a, b);
        if (
          !(q || pair) ||
          (pair && engaged && (engaged.has(a.id) || engaged.has(b.id))) ||
          separated(sides, a, b)
        )
          continue;
        const d = diff(b, a),
          r = Math.max(norm(d), 1e-6);
        const f = pair
          ? H.MASS *
            (predict === 'refined'
              ? refined(r)
              : predict
                ? learned(r)
                : H.referenceAcceleration(r)) *
            rules.strength
          : (-q * K.constants.coupling * r * rules.electric) / K.denominator(r * r);
        const damping = pair
          ? rules.damping * clamp((2 - r) / 0.6, 0, 1)
          : q === -1
            ? rules.cooling * clamp((1.9 - r) / 1.3, 0, 1)
            : 0;
        const ia = held(a) ? 0 : 1 / mass(a),
          ib = held(b) ? 0 : 1 / mass(b);
        if (!ia && !ib) continue;
        const impulse = offset(
          times(d, (dt * f) / r),
          q && initial ? diff(initial[j], initial[i]) : diff(vel(b), vel(a)),
          (1 - Math.exp(-dt * damping)) / (ia + ib),
        );
        if (ia) putV(a, offset(vel(a), impulse, ia));
        if (ib) putV(b, offset(vel(b), impulse, -ib));
      }
  }
  // h = r × dr/dt is angular momentum per reduced mass. A central Morse
  // force and purely radial dissipation exert no torque.
  function molecule(o, strength = 1) {
    const h = norm(o.angular || V(0, 0, 0));
    const tangential = h / o.bond;
    return {
      omega: tangential / o.bond,
      potential: strength * H.potential(o.bond),
      energy: (H.MASS / 4) * (o.rv ** 2 + tangential ** 2) + strength * H.potential(o.bond),
      force: H.MASS * strength * H.referenceAcceleration(o.bond),
    };
  }
  function setAxis(o, n) {
    o.a = (Math.atan2(n.y, n.x) * 180) / Math.PI;
    o.ry = (-Math.asin(clamp(n.z, -1, 1)) * 180) / Math.PI;
  }
  function steer(o) {
    if (o.k !== 'm' || !o.angular) return;
    const n = basis(o).i;
    o.angular = offset(o.angular, n, -inner(o.angular, n));
  }
  function impulse(w, id, mode, delta) {
    const o = byId(w, id);
    if (
      o?.k !== 'm' ||
      o.pin ||
      !['radial', 'tangent'].includes(mode) ||
      !Number.isFinite(delta) ||
      Math.abs(delta) > 1
    )
      throw Error('请选中未固定的 H₂，速度增量应在 ±1 Å/fs 以内');
    if (mode === 'radial') o.rv += delta;
    else {
      const h = o.angular || V(0, 0, 0);
      const normal = norm(h) > 1e-9 ? unit(h) : basis(o).j;
      o.angular = offset(h, normal, delta * o.bond);
    }
    metric(
      w,
      'impulse',
      (mode === 'radial' ? '径向' : '切向') + '相对速度增量 ' + round(delta) + ' Å/fs',
      o,
      { mode, delta },
    );
  }
  function vibrate(o, rules, dt) {
    const r = o.bond,
      n = basis(o).i,
      h = o.angular || V(0, 0, 0),
      h2 = inner(h, h);
    const outward = h2 / (r * r * r);
    o.rv += (outward - 2 * H.referenceAcceleration(r) * rules.strength) * dt;
    o.rv *= Math.exp(-rules.damping * dt);
    o.bond = clamp(r + o.rv * dt, 0.28, 2.5);
    if (h2 > 1e-24) {
      const angle = (Math.sqrt(h2) * dt) / (r * o.bond);
      const next = offset(
        times(n, Math.cos(angle)),
        P.cross(h, n),
        Math.sin(angle) / Math.sqrt(h2),
      );
      setAxis(o, unit(next));
    }
  }

  function travel(w, o, sides, dt) {
    if (o.pin) return;
    if (o.k === 'm') vibrate(o, w.rules, dt);
    if (o.held) return;
    const last = xyz(o);
    pos(o, offset(o, vel(o), dt));
    for (const s of sides) {
      const plane = s.o;
      if (plane.solid === 'pass') continue;
      const n = times(s.n, dist(s, last) >= 0 ? 1 : -1);
      const gap = inner(diff(o, plane), n) - (o.radius || 0.025),
        v = vel(o),
        u = inner(n, v);
      if (gap >= 0 || u >= -1e-9) continue;
      pos(o, offset(o, n, -gap));
      const stuck = plane.solid === 'stick';
      const tang = offset(v, n, -u);
      putV(
        o,
        stuck
          ? V(0, 0, 0)
          : offset(times(tang, Math.max(0, 1 - plane.mu)), n, -u * (u < -0.003 ? plane.rest : 0)),
      );
      if (stuck) o.pin = true;
      if (!o.lastHit || w.frame - o.lastHit > 4) {
        metric(w, 'hit', `${symbols[o.k]}${stuck ? ' 吸附于' : ' 撞到'}平面 ${plane.id}`, o, {
          target: plane.id,
        });
        o.lastHit = w.frame;
      }
      if (stuck) break;
    }
  }
  function bump(w, a, b) {
    const delta = diff(b, a),
      r = norm(delta),
      total = (a.radius || 0.14) + (b.radius || 0.14);
    if (r >= total) return;
    const n = r ? times(delta, 1 / r) : V(1, 0, 0),
      ia = held(a) ? 0 : 1 / mass(a),
      ib = held(b) ? 0 : 1 / mass(b);
    if (!ia && !ib) return;
    const d = (total - r) / (ia + ib);
    pos(a, offset(a, n, -ia * d));
    pos(b, offset(b, n, ib * d));
    const closing = inner(diff(vel(a), vel(b)), n);
    if (closing <= 0) return;
    const u = (1.91 * closing) / (ia + ib);
    putV(a, offset(vel(a), n, -u * ia));
    putV(b, offset(vel(b), n, u * ib));
    if (closing > 0.005)
      metric(w, 'hit', `${symbols[a.k]} 与 ${symbols[b.k]} 碰撞`, a, { target: b.id });
  }
  // A limited classical charge-exchange channel. Only a currently free charge
  // may replace a partner. Compare two competing assignments at the same phase
  // point and let the ordinary capture path build the new atom.
  function exchangeOptions(w, sides = walls(w)) {
    if (!w.rules.exchange || !w.rules.cross || !w.rules.cooling || !w.rules.electric) return [];
    const options = [];
    const sources = w.bodies.filter(
      (b) => matter.free(b) && !held(b) && targetOf(w, A.identity(b)) === 'auto',
    );
    if (!sources.length) return options;
    for (const host of w.bodies) {
      if (!A.composite(host) || held(host)) continue;
      const penalty = host.k === 'm' ? Math.max(0, -molecule(host, w.rules.strength).energy) : 0;
      for (const member of A.members(host)) {
        if (targetOf(w, member.uid) !== 'auto' || targetOf(w, member.partner) !== 'auto') continue;
        const site = A.sites(host)[member.index];
        const prior =
          ((1 / A.inverse(host)) * inner(site.v, site.v)) / 2 +
          K.potential(norm(site.r), site.strength);
        for (const other of sources) {
          if (other.k === member.k || separated(sides, other, member.state)) continue;
          const c = contact(member.state, other, w);
          const gain = prior - c.energy - penalty;
          const key = ['exchange', host.id, other.id, member.uid].join('/');
          const valid = c.r < 0.76 && c.energy < -0.4 && gain > 0;
          options.push({
            key,
            host: host.id,
            uid: member.uid,
            old: member.partner,
            next: A.identity(other),
            prior,
            energy: c.energy,
            gain,
            penalty,
            r: c.r,
            valid,
            time: valid ? w.pairs[key] || 0 : 0,
          });
        }
      }
    }
    return options.sort(
      (a, b) => b.gain - a.gain || a.uid.localeCompare(b.uid) || a.next.localeCompare(b.next),
    );
  }
  function exchangeThenReact(w, parts, sides) {
    const proposals = exchangeOptions(w, sides).filter((c) => c.valid);
    const reserved = new Set(),
      priority = [],
      timers = {};
    for (const c of proposals) {
      const host = byId(w, c.host),
        other = A.find(w, c.next)?.host;
      if (!host || !other || reserved.has(other.id) || reserved.has(host.id)) continue;
      const time = round(c.time + DT);
      if (time < 0.5) {
        timers[c.key] = time;
        continue;
      }
      if (w.bodies.length + (host.k === 'm' ? 2 : 1) > 48) continue;
      const released = release(w, c.uid, 'exchange');
      reserved.add(other.id);
      reserved.add(released.id);
      reserved.add(host.id);
      // This pair already passed all five physical ticks, including this tick.
      w.pairs[identity(released, other)] = round(time - DT);
      priority.push(released, other);
      metric(
        w,
        'exchange',
        `竞争重配 · ${c.uid} 从 ${c.old} 转向 ${c.next} · 能量评分降低 ${round(c.gain)} eV`,
        released,
        { ...c, time },
      );
    }
    if (priority.length)
      parts = priority.concat(w.bodies.filter((o) => mobile(o) && !reserved.has(o.id)));
    reactions(w, parts, sides);
    for (const c of proposals) {
      if (timers[c.key] && byId(w, c.host) && A.find(w, c.next)?.index === -1)
        w.pairs[c.key] = timers[c.key];
    }
  }

  // A free electron must remain bound continuously. The most strongly bound
  // candidate wins. Identity of the nucleus survives, the electron becomes part
  // of its inventory. A pinned charge or an explicit p/e assignment is respected.
  function captureShell(w, parts, sides, pairs, used) {
    if (!w.rules.cooling || !w.rules.electric || !parts.some((o) => o.k === 'ion')) return;
    const proposals = [];
    for (const a of parts) {
      if (a.k !== 'ion' || charge(a) <= 0 || held(a)) continue;
      for (const e of parts) {
        if (
          e.k !== 'e' ||
          held(e) ||
          targetOf(w, A.identity(e)) !== 'auto' ||
          separated(sides, a, e)
        )
          continue;
        const c = contact(a, e, w);
        if (c.r < 0.76 && c.energy < -0.4) proposals.push({ a, e, c });
      }
    }
    proposals.sort((u, v) => u.c.energy - v.c.energy || u.a.id - v.a.id || u.e.id - v.e.id);
    const reserved = new Set();
    for (const { a, e, c } of proposals) {
      if (reserved.has(a) || reserved.has(e)) continue;
      reserved.add(a);
      reserved.add(e);
      const key = identity(a, e),
        time = round((w.pairs[key] || 0) + DT);
      if (time < 0.5) {
        pairs[key] = time;
        continue;
      }
      const f = mass(e) / (mass(a) + mass(e)),
        before = matter.label(a),
        uid = A.identity(e);
      putV(a, offset(vel(a), diff(vel(e), vel(a)), f));
      pos(a, offset(a, diff(e, a), f));
      a.electrons++;
      const shells = matter.levels(a.electrons);
      matter.neutralize(a);
      used.add(e);
      used.add(a);
      remove(w, e.id);
      metric(
        w,
        'shell',
        before +
          ' 俘获 e⁻ ' +
          uid +
          ' → ' +
          (matter.label(a) || symbols[a.k]) +
          ' · ' +
          shells.orbitals,
        a,
        { uid, parents: [a.id, e.id], shells, charge: charge(a), energy: c.energy, time },
      );
    }
  }
  function reactions(w, parts, sides) {
    const used = new Set(),
      pairs = {};
    captureShell(w, parts, sides, pairs, used);
    const field = chemistry.active(w)
      ? chemistry.update(w, (a, b) => separated(sides, a, b), metric, DT)
      : null;
    const engaged = field?.engaged;
    for (let i = 0; i < parts.length; i++)
      for (let j = i + 1; j < parts.length; j++) {
        const a = parts[i],
          b = parts[j];
        if (used.has(a) || used.has(b) || held(a) || held(b) || separated(sides, a, b)) continue;
        if (!(hydrogenPair(a, b) || chemistry.compactPair(a, b))) continue;
        if (engaged && (engaged.has(a.id) || engaged.has(b.id))) continue;
        if (charge(a) && !permitted(w, a, b)) continue;
        const c = contact(a, b, w, field),
          atom = c.atomic,
          goal = atom ? 0.5 : binding.duration;
        const valid = atom
          ? w.rules.cooling > 0 && w.rules.electric > 0 && c.r < 0.76 && c.energy < -0.4
          : c.r < binding.distance && c.energy < binding.energy;
        if (!valid) continue;
        const key = identity(a, b),
          time = round(c.time + DT);
        if (time < goal) {
          pairs[key] = time;
          continue;
        }
        const f = mass(b) / (mass(a) + mass(b)),
          d = diff(b, a),
          dv = diff(vel(b), vel(a));
        const center = offset(a, d, f),
          velocity = offset(vel(a), dv, f);
        const k = atom ? 'h' : 'm';
        const mod = !!(
          a.custom ||
          b.custom ||
          (atom ? w.rules.electric !== 1 : w.rules.strength !== 1)
        );
        remove(w, a.id);
        remove(w, b.id);
        used.add(a);
        used.add(b);
        const o = add(w, k, {
          ...center,
          custom: mod,
          born: w.frame,
          ...(atom ? Nu.fields(a.k === 'p' ? a : b) : {}),
        });
        putV(o, velocity);
        if (atom)
          o.parts = [a, b].map((x) => ({
            ...P.model(x.k, 0, 0, 0),
            ...diff(x, center),
            vx: x.vx,
            vy: x.vy,
            vz: x.vz,
          }));
        if (!atom) {
          o.bond = c.r;
          o.rv = inner(dv, unit(d));
          // Canonicalize signed zeros so JSON round trips preserve a site exactly.
          o.angular = offset(V(0, 0, 0), P.cross(d, dv));
          setAxis(o, unit(d));
        }
        o.sites = atom ? [A.pair(a, b, w.rules.electric)] : [...A.sites(a), ...A.sites(b)];
        metric(
          w,
          k,
          atom
            ? o.nuclide
              ? Nu.symbol(o) + '⁺ + e⁻ → ' + Nu.symbol(o)
              : 'p⁺ + e⁻ → H'
            : 'H + H → H₂',
          o,
          {
            parents: [a.id, b.id],
            energy: c.energy,
            r: c.r,
            time,
            custom: mod,
            inputs: [{ ...a }, { ...b }],
            product: { ...o },
            strength: w.rules.strength,
          },
        );
      }
    const ids = new Set(w.bodies.map((o) => o.id));
    w.pairs = Object.fromEntries(
      Object.entries(pairs).filter(([key]) => key.split('/').every((n) => ids.has(+n))),
    );
  }

  function ray(w, src) {
    const line = [];
    if (!src.on) return line;
    let start = xyz(src),
      dir = basis(src).i;
    for (let i = 0; i < 8; i++) {
      let distance = 13,
        target,
        n;
      for (const o of w.bodies) {
        if (o === src) continue;
        let t = Infinity,
          normal;
        if (o.k === 'plane' || o.k === 'screen' || o.k === 'gate') {
          if (o.k === 'plane' && o.light === 'transmit') continue;
          const q = basis(o);
          normal = q.n;
          const den = inner(dir, q.n);
          if (Math.abs(den) < 1e-8) continue;
          t = inner(diff(o, start), q.n) / den;
          const d = diff(offset(start, dir, t), o);
          if (o.k !== 'plane' && (Math.abs(inner(d, q.i)) > 1 || Math.abs(inner(d, q.j)) > 0.86))
            continue;
          if (o.k === 'gate' && norm(d) < o.aperture) continue;
        } else if (['h', 'm', 'ball'].includes(o.k)) {
          const r = o.radius || (o.k === 'h' ? 0.38 : 0.54),
            v = diff(o, start);
          const dot = inner(dir, v),
            delta = r * r - inner(v, v) + dot * dot;
          if (delta >= 0) t = dot - Math.sqrt(delta);
        }
        if (t > 1e-5 && t < distance) {
          distance = t;
          target = o;
          n = normal;
        }
      }
      const end = offset(start, dir, distance);
      line.push({ start, end, dir, target });
      if (target?.k !== 'plane' || target.light !== 'mirror') break;
      start = end;
      dir = offset(dir, n, -2 * inner(dir, n));
    }
    return line;
  }
  function photonThreshold(w, o) {
    if (o?.k === 'h') return PP.hydrogen(o.nuclide).ionizationEv;
    if (o?.k === 'm') return H.DEPTH * w.rules.strength;
    return null;
  }
  function irradiate(w, s) {
    if (!s.on || w.frame - s.last + 1e-7 < s.period / DT) return;
    const beam = ray(w, s).at(-1),
      o = beam?.target;
    s.last = w.frame;
    if (!o) return;
    if (o.k === 'gate') {
      metric(w, 'blocked', '光束被小孔板遮挡', o, { ...beam.end, source: s.id });
      return;
    }
    if (o.k === 'screen') {
      o.hits++;
      metric(w, 'light', '光屏 ' + o.id + ' 接收脉冲', o, { ...beam.end, source: s.id });
      return;
    }
    const atom = o.k === 'h';
    if (!atom && o.k !== 'm') return;
    const threshold = photonThreshold(w, o);
    if (s.energy < threshold || held(o) || w.bodies.length >= 48) {
      metric(
        w,
        'probe',
        held(o) ? '目标已固定' : s.energy < threshold ? '光子能量低于模型阈值' : '对象数量已达上限',
        o,
        { source: s.id, threshold },
      );
      return;
    }
    const axis = atom ? beam.dir : basis(o).i;
    remove(w, o.id);
    const a = add(w, atom ? 'p' : 'h', { ...xyz(o), ...Nu.fields(o), custom: !!o.custom });
    const b = add(w, atom ? 'e' : 'h', { ...xyz(o), custom: !!o.custom });
    const sites = A.sites(o);
    if (atom) {
      a.uid = sites[0].p;
      b.uid = sites[0].e;
      if (sites[0].pOwner) a.owner = sites[0].pOwner;
      if (sites[0].eOwner) b.owner = sites[0].eOwner;
    } else {
      a.sites = [sites[0]];
      b.sites = [sites[1]];
    }
    const ma = mass(a),
      mb = mass(b),
      mu = (ma * mb) / (ma + mb);
    const r = atom ? 0.6 : Math.max(0.5, o.bond);
    const depth = atom ? -K.potential(r, w.rules.electric) : -H.potential(r) * w.rules.strength;
    const u = Math.sqrt((2 * Math.max(0, s.energy - threshold + depth)) / mu);
    for (const [obj, f] of [
      [a, -mb / (ma + mb)],
      [b, ma / (ma + mb)],
    ]) {
      pos(obj, offset(o, axis, r * f));
      const impulse = atom ? times(axis, u) : offset(A.relativeVelocity(o), axis, u - o.rv);
      putV(obj, offset(vel(o), impulse, f));
    }
    metric(
      w,
      'break',
      atom
        ? o.nuclide
          ? '光致电离 · ' + Nu.symbol(o) + ' → ' + Nu.symbol(o) + '⁺ + e⁻'
          : '光致电离 · H → p⁺ + e⁻'
        : '光致解离 · H₂ → H + H',
      o,
      {
        source: s.id,
        threshold,
        energy: s.energy,
        children: [a.id, b.id],
      },
    );
  }
  function emptyCell(w, o) {
    if (o.k !== 'cell') throw Error('请选择气室');
    Object.assign(o, { feed: null, intake: false, origin: null, custom: false });
    delete o.sample;
    delete o.recipe;
    delete o.spectralGas;
    const s = macro.pneumatics.link(w, o.id);
    if (s) macro.pneumatics.reset(s);
  }
  function fill(w, o, m) {
    if (o.k !== 'cell' || m?.k !== 'm') throw Error('仅可用 H₂ 作为气样模板');
    delete o.recipe;
    delete o.spectralGas;
    o.feed = m.id;
    o.custom = !!m.custom;
    o.origin = m.origin || null;
    o.sample = {
      source: m.id,
      frame: w.frame,
      bond: m.bond,
      components: A.members(m).map((p) => p.uid),
    };
    const piston = macro.pneumatics.link(w, o.id);
    if (piston) macro.pneumatics.reset(piston);
    metric(w, 'fill', `气室 ${o.id} 取样 H₂ · ${o.amount} mmol`, o, { source: m.id });
  }
  function operate(w, t) {
    const o = byId(w, t.target);
    if (t.action === 'pause') w.stop = true;
    else if (t.action === 'field') w.rules.field = t.value;
    else if (!o) return false;
    else if (t.action === 'open' || t.action === 'shut') {
      if (o.k !== 'plane') return false;
      const open = t.action === 'open';
      o.separate = open ? 'allow' : 'block';
      o.solid = open ? 'pass' : 'bounce';
      o.light = open ? 'transmit' : 'mirror';
    } else if (t.action === 'on' || t.action === 'off') {
      if (o.k !== 'beam') return false;
      o.on = t.action === 'on';
      if (o.on) o.last = -1000;
    } else if (t.action === 'push' && mobile(o)) {
      o.vx = t.value;
      o.pin = false;
    } else if (t.action === 'motor' && macro.body.body(o)) {
      const axes = w.hinges?.filter((s) => s.a === o.id || s.b === o.id);
      if (!axes?.length) return false;
      for (const s of axes) s.speed = t.value;
    } else if (t.action === 'force' && macro.body.body(o)) o.fx = t.value;
    else if (
      t.action === 'bath' &&
      o.k === 'cell' &&
      !o.water &&
      macro.pneumatics.link(w, o.id)?.mode !== 'adiabatic'
    )
      o.temperature = t.value;
    else if (t.action === 'volume' && o.k === 'cell' && !macro.pneumatics.link(w, o.id))
      o.target = t.value;
    else return false;
    return true;
  }
  const conditions = {
    clock: '到达时间',
    sense: '进入探针范围',
    leave: '运动体离开探针',
    cross: '质心通过光电门',
    meter: '仪表越过阈值',
    stop: '活塞到达止点',
    blocked: '小孔板遮光',
    hit: '发生碰撞',
    light: '光屏收到脉冲',
    h: '形成 H',
    m: '形成 H₂',
    bond: '中性原子成键',
    cleave: '中性原子断键',
    break: '发生解离或电离',
    fill: '气室取样',
  };
  const actions = {
    pause: '暂停',
    field: '设置电场',
    open: '平面放行',
    shut: '平面阻挡',
    on: '打开光源',
    off: '关闭光源',
    push: '设置 X 速度',
    volume: '调整独立气室容积',
    force: '设置 X 外力',
    motor: '设置关联电机转速',
    bath: '设置等温热浴温度',
  };
  // The cutoff matches the editable model's internal range. Rebuild by UID
  // because one molecular split can change both original host IDs.
  function releaseEscaped(w, parts) {
    if (!w.rules.cross && !internalField(w.rules) && w.rules.exchange === undefined) return parts;
    const escaped = [];
    for (const o of parts)
      if (A.composite(o) && !held(o)) {
        for (const s of A.sites(o)) if (inner(s.r, s.r) > 2.5 ** 2) escaped.push(s.e);
      }
    if (!escaped.length) return parts;
    for (const uid of escaped) {
      const member = A.find(w, uid);
      if (!member || member.index < 0) continue;
      if (w.bodies.length + (member.host.k === 'm' ? 2 : 1) > 48) {
        w.stop = true;
        metric(w, 'limit', '粒子超出束缚范围，空间不足。请移除其他对象后继续。', member.host, {
          uid,
        });
        continue;
      }
      release(w, uid, 'escape');
    }
    return w.bodies.filter((o) => mobile(o) && !macro.isBody(o));
  }
  // Scenes saved before 0.11 applied X fields only to free charges.
  function internalField(rules) {
    if (rules.fieldY === undefined && rules.fieldZ === undefined) return null;
    return rules.field || rules.fieldY || rules.fieldZ
      ? V(rules.field, rules.fieldY || 0, rules.fieldZ || 0)
      : null;
  }
  function step(w, predict = false, trace = null, coarse = false) {
    const transition = w.program
      ? (node ? require('./live-interventions') : LiveInterventions).enter(w)
      : null;
    const actuator = !transition?.error && w.pulse ? pulse.engage(w, metric) : null;
    w.frame++;
    delete w.overflow;
    delete w.eventLimit;
    w.stop = false;
    if (transition?.error || actuator?.error) {
      delete w.pulse;
      delete w.program;
      metric(w, 'stage', '阶段未执行 · ' + (transition?.error || actuator.error), null, {
        ok: false,
      });
      w.stop = true;
      return w;
    }
    if (transition)
      metric(
        w,
        'stage',
        '进入第 ' + transition.index + ' 阶段 · 新增 ' + transition.added + ' 件',
        null,
        { ok: true, phase: transition.index },
      );
    actuator?.begin();
    // Existing molecules also respond to changes in the potential well.
    for (const o of w.bodies.slice()) {
      if (o.k !== 'm' || held(o) || w.bodies.length >= 48) continue;
      const energy = molecule(o, w.rules.strength).energy;
      if (w.rules.strength > 0 && (energy < 0 || o.rv <= 0)) continue;
      remove(w, o.id);
      const axis = basis(o).i;
      const children = [-1, 1].map((side, i) => {
        const part = add(w, 'h', { ...offset(o, axis, (side * o.bond) / 2), custom: true });
        part.sites = [A.sites(o)[i]];
        putV(part, offset(vel(o), A.relativeVelocity(o), side / 2));
        return part.id;
      });
      metric(w, 'break', '失去束缚 · H₂ → H + H', o, { children, energy });
    }
    const sides = walls(w),
      parts = w.bodies.filter((o) => mobile(o) && !macro.isBody(o)),
      chemWorld = chemistry.active(w) ? w : null,
      dt = DT / sub;
    if (w.macro) {
      macro.step(w, sides, metric, coarse);
      if (macro.exchangeHeat(w) === false) {
        w.stop = true;
        w.solverLimited = true;
        metric(w, 'limit', '本步供电将超出 5000 K 的模型范围。已断开热源，保留被动换热并暂停');
      }
    }
    crossKick(parts, sides, w.rules, DT / 2);
    const e = trace && A.find(w, trace.e),
      p = trace && A.find(w, trace.p);
    const freePair = e?.index === -1 && p?.index === -1;
    const relative = () => diff(vel(e.state), vel(p.state));
    const magnetic = w.rules.magX || w.rules.magY || w.rules.magZ;
    const detectors = !w.macro && w.bodies.filter((o) => o.k === 'probe' && o.swept);
    const swept = detectors?.length ? new Map(detectors.map((p) => [p, new Set(p.inside)])) : null;
    // Any collision partner, detector or boundary requires the ordinary
    // substep solver. A single free charge can integrate the tick exactly.
    const freeField =
      magnetic &&
      !trace &&
      !w.macro &&
      parts.length === 1 &&
      w.bodies.every((o) => o === parts[0] || o.k === 'meter' || o.k === 'timer') &&
      matter.freeField(parts[0], w.rules, mass(parts[0]), DT);
    for (let i = 0; !freeField && i < sub; i++) {
      const record = freePair ? { dt, r0: diff(e.state, p.state), v0: relative() } : null;
      kick(parts, sides, w.rules, dt / 2, predict, chemWorld, w.frame - 1 + i / sub);
      if (magnetic) for (const o of parts) matter.rotate(o, w.rules, mass(o), dt / 2);
      if (record) record.halfV = relative();
      for (const o of parts) {
        const last = swept && xyz(o);
        travel(w, o, sides, dt);
        if (swept)
          for (const [probe, inside] of swept) {
            const fraction = inside.has(o.id) ? null : matter.probeEntry(last, o, probe);
            if (fraction !== null) {
              const fs = (w.frame - 1) * DT + (i + fraction) * dt;
              probe.hits++;
              probe.siSpeed = false;
              probe.lastSpeed = norm(vel(o));
              metric(w, 'sense', symbols[o.k] + ' ' + o.id + ' 穿过探针 ' + probe.id, o, {
                ...xyz(offset(last, diff(o, last), fraction)),
                target: probe.id,
                speed: probe.lastSpeed,
                fs,
              });
            }
            if (norm(diff(probe, o)) <= probe.rad) inside.add(o.id);
            else inside.delete(o.id);
          }
      }
      for (let j = 0; j < parts.length; j++)
        for (let k = j + 1; k < parts.length; k++) {
          const a = parts[j],
            b = parts[k];
          if ((a.k === 'neutron' || b.k === 'neutron') && !separated(sides, a, b)) {
            const impulse = matter.scatter(a, b, mass(a), mass(b));
            if (impulse)
              metric(w, 'scatter', '中性硬球散射 · ' + a.id + ' ↔ ' + b.id, a, {
                target: b.id,
                impulse,
              });
            continue;
          }
          if (
            (a.k === 'ball' || b.k === 'ball' || a.k === 'm' || b.k === 'm') &&
            !separated(sides, a, b)
          )
            bump(w, a, b);
        }
      if (magnetic) for (const o of parts) matter.rotate(o, w.rules, mass(o), dt / 2);
      kick(parts, sides, w.rules, dt / 2, predict, chemWorld, w.frame - 1 + (i + 1) / sub);
      if (record) trace.steps.push({ ...record, r1: diff(e.state, p.state), v1: relative() });
    }
    const field = internalField(w.rules);
    for (const o of parts) A.advance(o, dt, sub, field, trace);
    crossKick(parts, sides, w.rules, DT / 2);
    exchangeThenReact(w, releaseEscaped(w, parts), sides);
    for (const o of w.bodies.slice()) {
      if (o.k === 'beam') irradiate(w, o);
      if (o.k === 'cell') {
        if (!macro.pneumatics.link(w, o.id)) {
          const delta = o.target - o.volume;
          o.volume =
            Math.abs(delta) <= 0.02 + 1e-12 ? o.target : o.volume + Math.sign(delta) * 0.02;
        }
        if (!o.feed && o.intake) {
          const m = w.bodies.find(
            (m) => m.k === 'm' && norm(diff(o, m)) <= 1.15 && !separated(sides, o, m),
          );
          if (m) fill(w, o, m);
        }
      }
    }
    for (const probe of w.bodies.filter((b) => b.k === 'probe')) {
      if (swept?.has(probe)) {
        probe.inside = [...swept.get(probe)].filter((id) => byId(w, id));
        continue;
      }
      const si = probe.inside.filter((id) => macro.isBody(byId(w, id)));
      const inside = w.bodies.filter(
        (o) => mobile(o) && !macro.isBody(o) && norm(diff(probe, o)) <= probe.rad,
      );
      for (const o of inside) {
        if (probe.inside.includes(o.id)) continue;
        probe.hits++;
        probe.lastSpeed = norm(vel(o));
        probe.siSpeed = false;
        delete probe.latest;
        metric(w, 'sense', symbols[o.k] + ' ' + o.id + ' 进入探针 ' + probe.id, o, {
          target: probe.id,
          speed: probe.lastSpeed,
        });
      }
      probe.inside = si.concat(inside.map((o) => o.id));
    }
    actuator?.end();
    return finishFrame(w);
  }
  // The refined solver shares the time grid, never the unmasked state.
  // Half-step repeats only the mechanical part for a sensitivity check.
  function projectMechanical(w, profile = 'fast') {
    if (profile === 'fast') return step(w, true, null, true);
    if (profile !== 'refined' && profile !== 'half') throw Error('未知的推演设置。');
    return step(w, 'refined', null, profile === 'half' ? 'half' : false);
  }
  function finishFrame(w) {
    if (w.program?.end === w.frame) w.stop = true;
    meter.step(w, metric);
    const events = frameEvents(w);
    for (const t of w.triggers) {
      if (t.done) continue;
      const match = events.find(
        (e) =>
          e.type === t.when &&
          (!t.source ||
            e.id === t.source ||
            e.target === t.source ||
            e.source === t.source ||
            (['bond', 'cleave'].includes(e.type) && e.b === t.source)),
      );
      if (t.when === 'clock' ? w.frame < t.at : !match) continue;
      t.done = !t.repeat || t.when === 'clock';
      t.runs = (t.runs || 0) + 1;
      const ok = operate(w, t);
      metric(
        w,
        'trigger',
        `${conditions[t.when]} → ${actions[t.action]}${ok ? '' : ' · 目标已失效'}`,
        byId(w, t.target),
        {
          ok,
          action: t.action,
          ...(Number.isFinite(match?.seconds)
            ? { causeSeconds: match.seconds, seconds: w.frame * macro.dt }
            : {}),
        },
      );
    }
    if (w.eventLimit) {
      metric(w, 'limit', '单帧事件过多，记录不完整。已暂停，请减少对象或降低速度。');
      w.stop = true;
    }
    return w;
  }

  return {
    macro,
    matter,
    pulse,
    chemistry,
    inspectChem,
    reconcileChem,
    projectMechanical,
    binding,
    positionLimit,
    isSI,
    timeLabel,
    eventTime,
    observationClock,
    eventClock,
    scale: A,
    internalField,
    exchangeOptions,
    gasConstants,
    ion,
    photonThreshold,
    blocked: (w, a, b) => separated(walls(w), a, b),
    editParticle,
    assign,
    permitted,
    validParticles,
    connections,
    targetOf,
    discard,
    blank,
    seed,
    labels,
    symbols,
    rules,
    DT,
    substeps: sub,
    historySize,
    take,
    move,
    turnGroup,
    drop,
    molecule,
    impulse,
    steer,
    vel,
    putV,
    mass,
    charge,
    mobile,
    add,
    byId,
    remove: discard,
    step,
    ray,
    gas,
    fill,
    emptyCell,
    meter,
    pneumatics: macro.pneumatics,
    contact,
    gauge,
    actions,
    conditions,
    metric,
    frameEvents,
    identity,
    clamp,
    round,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveDynamics;
