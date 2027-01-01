'use strict';
const LiveNotebook = (() => {
  const node = typeof module !== 'undefined' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const P = node ? require('./physics.js') : WorldPhysics;
  const Rebound = node ? require('./live-rebound.js') : LiveRebound;
  const Learn = node ? require('./live-discovery.js') : LiveDiscovery;
  const H = node ? require('./hydrogen.js') : Hydrogen;
  const PP = node ? require('./particles.js') : ParticlePhysics;
  const M = node ? require('./materials.js') : Materials;
  const Impact = node ? require('./live-impact.js') : LiveImpact;
  const Profiles = node ? require('./live-profiles.js') : LiveProfiles;
  const SceneEdit = node ? require('./live-scene-edit.js') : LiveSceneEdit;
  const version = 'world-lab/live-1';
  // Resolve lazily. A chain's evidence is kept outside the live dynamics.
  const stretch = () => (node ? require('./live-chemistry-study.js') : LiveChemistryStudy);
  const isotope = () => (node ? require('./live-isotope.js') : LiveIsotope);
  const thermal = () => (node ? require('./live-thermal-bridge.js') : LiveThermalBridge);
  const chemLab = () => (node ? require('./live-chemistry-lab.js') : LiveChemistryLab);
  const chain = () => (node ? require('./live-chain.js') : LiveChain);
  const evidence = () => (node ? require('./live-chain-evidence.js') : LiveChainEvidence);
  const clean = (w) => ({ ...w, events: [], overflow: undefined });
  function snapshot(w) {
    return {
      ...w,
      rules: { ...w.rules },
      ...(w.chem
        ? {
            chem: {
              settings: { ...w.chem.settings },
              ...(w.chem.drive ? { drive: structuredClone(w.chem.drive) } : {}),
              ...(w.chem.control
                ? { control: { ...w.chem.control, ids: [...w.chem.control.ids] } }
                : {}),
              ...(w.chem.gauge ? { gauge: { ...w.chem.gauge, ids: [...w.chem.gauge.ids] } } : {}),
              ...(w.chem.reaction ? { reaction: { ...w.chem.reaction } } : {}),
              edges: w.chem.edges.map((e) => ({ ...e })),
              pending: w.chem.pending.map((e) => ({ ...e })),
            },
          }
        : {}),
      ...(w.macro ? { macro: { ...w.macro } } : {}),
      ...(w.springs ? { springs: w.springs.map((s) => ({ ...s })) } : {}),
      ...(w.rods ? { rods: w.rods.map((s) => ({ ...s })) } : {}),
      ...(w.pistons ? { pistons: w.pistons.map((s) => ({ ...s })) } : {}),
      ...(w.hinges ? { hinges: w.hinges.map((s) => ({ ...s })) } : {}),
      ...(w.rigidContacts ? { rigidContacts: w.rigidContacts.slice() } : {}),
      bodies: w.bodies.map((o) =>
        o.spectralGas ? { ...o, spectralGas: structuredClone(o.spectralGas) } : { ...o },
      ),
      events: [...w.events],
      ...(w.overflow ? { overflow: [...w.overflow] } : {}),
      pairs: { ...w.pairs },
      triggers: w.triggers.map((t) => ({ ...t })),
    };
  }
  function page(name, w = D.blank()) {
    return {
      name,
      level: 'micro',
      edits: [{ state: structuredClone(w), action: '初态' }],
      frame: w.frame,
      end: w.frame,
      refs: {},
      selected: w.bodies[0]?.id || 0,
    };
  }
  // Only the returned pages and index are persisted. The removed page stays
  // in the caller's memory for one undo and is never part of another export.
  function removePage(pages, index, target, nextName) {
    const at = pages.indexOf(target);
    if (at < 0 || !Number.isInteger(index) || !pages[index]) {
      throw new RangeError('目标场景已变化，请重新选择');
    }
    const remaining = pages.slice();
    remaining.splice(at, 1);
    if (!remaining.length) remaining.push(page(nextName()));
    return {
      pages: remaining,
      index: index === at ? Math.max(0, at - 1) : remaining.indexOf(pages[index]),
      removed: { at, page: target },
    };
  }
  function restorePage(pages, removed) {
    if (!removed?.page || pages.includes(removed.page)) throw new Error('没有可恢复的场景');
    const next = pages.slice();
    const index = Math.min(removed.at, next.length);
    // Never replace a page the player may already have edited, even a blank one.
    next.splice(index, 0, removed.page);
    return { pages: next, index };
  }
  const stamp = (n, id) => n + '-' + id;
  function lookup(page, o) {
    return o?.origin || page.refs[stamp(o?.born, o?.id)];
  }
  // Defer only the expensive electronic solve on local UI loads. The
  // pending marker lives outside the notebook and cannot be serialized.
  const pendingStudies = new WeakSet();
  const pending = (page) => pendingStudies.has(page);
  function* resumeTask(page) {
    if (!pending(page)) return;
    yield* isotope().recoverPageTask(page);
    pendingStudies.delete(page);
  }
  class Tape {
    constructor(p) {
      if (pending(p)) throw Error('请先完成电子态存档复算');
      this.page = p;
      this.states = [];
      this.recent = new Set();
      this.edits = new Map(p.edits.map((e) => [e.state.frame, e.state]));
      this.build(p.frame);
      const start = p.chain?.root?.seed?.frame;
      if (start != null && start <= p.frame && !this.states[start])
        this.build(Math.min(p.frame, start + p.chain.root.span));
      if (
        p.chain?.recent &&
        p.chain.recent.seed.frame <= p.frame &&
        !this.states[p.chain.recent.seed.frame]
      )
        this.build(Math.min(p.frame, p.chain.recent.seed.frame + p.chain.recent.span));
      if (p.impact?.run && p.impact.run.last <= p.frame && !this.states[p.impact.run.first])
        this.build(p.impact.run.last);
    }
    get now() {
      return this.states[this.page.frame];
    }
    // Keep a bounded, dense window for charts and one sparse checkpoint per 60 fs.
    // Full exports and old seeks deterministically replay evicted frames from edits.
    remember(world) {
      const i = world.frame;
      this.states[i] = world;
      if (
        i % 600 === 0 ||
        (this.page.chain &&
          [this.page.chain.root, this.page.chain.recent].some(
            (r) => r && i >= r.seed.frame && i <= r.seed.frame + r.span,
          )) ||
        (this.page.rebound && i <= this.page.rebound.last) ||
        (this.page.impact?.run &&
          i >= this.page.impact.run.first &&
          i <= this.page.impact.run.last) ||
        (this.page.probe && Learn.protocols[this.page.probe.record.def.kind].readAt === i)
      )
        return;
      this.recent.delete(i);
      this.recent.add(i);
      if (this.recent.size > D.historySize) {
        const oldest = this.recent.values().next().value;
        this.recent.delete(oldest);
        delete this.states[oldest];
      }
    }
    replayFrame(i, previous, trace = null) {
      if (this.states[i]) return this.states[i];
      const edit = this.edits.get(i);
      if (edit) return snapshot(edit);
      const w = D.step(snapshot(previous), false, trace);
      const move = this.page.moves?.[i];
      if (move) D.move(w, move.id, move.values);
      return w;
    }
    *history(until = this.page.end) {
      let state;
      for (let i = 0; i <= until; i++) {
        state = this.replayFrame(i, state);
        yield state;
      }
    }
    build(target) {
      let start = Math.floor(Math.max(0, target - 180) / 600) * 600;
      while (start > 0 && !this.states[start] && !this.edits.has(start)) start -= 600;
      for (let i = start; i <= target; i++) this.remember(this.replayFrame(i, this.states[i - 1]));
    }
    seek(t) {
      this.page.frame = D.clamp(Math.round(t), 0, this.page.end);
      this.build(this.page.frame);
      return this.now;
    }
    advance(onNew, trace = null) {
      const before = this.now,
        at = ++this.page.frame;
      const now = this.replayFrame(at, before, trace);
      this.remember(now);
      if (at > this.page.end) {
        this.page.end = at;
        if (onNew)
          for (const event of D.frameEvents(now))
            if (event.frame === at && event.product) onNew(event, before);
      }
      return true;
    }

    beginDrag(id, part) {
      let start;
      this.change(part ? '拖出组分' : '抓取对象', (w) => {
        start = { ...D.take(w, id, part) };
      });
      this.page.selected = start.id;
      return start;
    }
    drag(id, values) {
      const n = this.page.frame;
      const frame = snapshot(this.now);
      D.move(frame, id, values);
      this.remember(frame);
      if (this.edits.has(n)) {
        const entry = this.page.edits.at(-1);
        entry.state = snapshot(frame);
        this.edits.set(n, entry.state);
      } else {
        this.page.moves ??= {};
        this.page.moves[n] = { id, values: { ...values } };
      }
    }
    endDrag(start) {
      this.change('放下' + D.labels[start.k], (w) => D.drop(w, start.id, start));
    }
    branch() {
      if (this.page.frame < this.page.end)
        this.change('从历史帧重新推演', (w) => {
          for (const o of w.bodies) delete o.held;
        });
    }
    change(action, apply) {
      const p = this.page,
        n = p.frame,
        w = snapshot(this.now);
      apply(w);
      if (p.isotopeStudy && n === 0) delete p.isotopeStudy;
      if (p.materialStudy && n < p.materialStudy.sample.frame) delete p.materialStudy;
      if (p.bondStudy && n <= p.bondStudy.first) delete p.bondStudy;
      if (p.chain) chain().annotate(p, n, action, this.now);
      const run = p.impact?.run;
      if (run && n <= run.last) run.editedAt = Math.min(n, run.editedAt ?? n);
      D.meter.reconcile(w);
      D.reconcileChem(w);
      w.stop = false;
      p.end = n;
      if (p.moves) for (const k of Object.keys(p.moves)) if (+k >= n) delete p.moves[k];
      this.states.length = n + 1;
      for (const key of this.recent) if (key > n) this.recent.delete(key);
      this.remember(w);
      for (const key of Object.keys(p.refs)) if (+key.split('-')[0] > n) delete p.refs[key];
      p.edits = p.edits.filter((e) => e.state.frame < n);
      p.edits.push({ state: snapshot(w), action });
      this.edits = new Map(p.edits.map((e) => [e.state.frame, e.state]));
      return w;
    }
    fork(name) {
      const p = structuredClone(this.page);
      p.name = name;
      return p;
    }
  }
  // Fork exactly at the forecast origin. Keep every other state variable and
  // the pre-computed model frozen, including absolute time and scheduled actions.
  function contactFork(tape, name, mode) {
    const run = tape.page.impact?.run;
    if (!run || run.first > tape.page.end || (run.editedAt != null && run.editedAt <= run.first))
      throw Error('预测初态有变动，请先重新冻结');
    const p = tape.fork(name);
    p.frame = run.first;
    p.running = false;
    p.compareName = tape.page.name;
    const copy = new Tape(p);
    const wall = D.byId(copy.now, run.wall);
    if (!['pass', 'bounce', 'stick'].includes(mode) || wall?.k !== 'plane' || wall.solid === mode)
      throw Error('请选择另一种接触模式');
    const learned = structuredClone(tape.page.impact);
    delete learned.run.editedAt;
    learned.run.condition = mode;
    copy.change('仅改变绝对平面作用', (w) => {
      D.byId(w, run.wall).solid = mode;
    });
    p.impact = Impact.restore(learned);
    p.selected = run.target;
    delete p.particle;
    return validate(p);
  }
  function initialPage(tape, name) {
    const p = tape.fork(name),
      id = p.selected,
      body = D.byId(tape.now, id);
    const first = p.edits.find((e) => D.byId(e.state, id))?.state.frame;
    p.frame = Math.min(p.frame, body?.createdFrame ?? body?.born ?? first ?? 0);
    p.running = false;
    const start = new Tape(p);
    if (!D.byId(start.now, id)) throw Error('初始对象无法定位');
    start.change('复制对象初态', () => {});
    return p;
  }
  function extendPrediction(forecast) {
    const next = D.step(snapshot(forecast.states.at(-1)), true);
    forecast.states.push(next);
    forecast.last = next.frame;
    return !next.stop;
  }
  function predict(w, frames = 400) {
    const result = { first: w.frame, states: [snapshot(w)], last: w.frame };
    for (let i = 0; i < frames; i++) if (!extendPrediction(result)) break;
    return result;
  }
  function compare(w, forecast) {
    const model = forecast?.states[w.frame - forecast.first];
    if (!model) return null;
    if (forecast.target) {
      const actual = D.byId(w, forecast.target),
        predicted = D.byId(model, forecast.target);
      if (!actual || !predicted || actual.k !== predicted.k) return { diverged: true };
      return {
        diverged: false,
        mae: P.norm(P.diff(actual, predicted)),
        unit: ' m',
        target: actual.id,
      };
    }
    const items = w.bodies.filter(D.mobile);
    const expected = model.bodies.filter(D.mobile);
    const aligned = items.map((o) => [o, expected.find((p) => p.id === o.id && p.k === o.k)]);
    if (items.length !== expected.length || aligned.some((pair) => !pair[1]))
      return { diverged: true };
    const mean = (pairs) =>
      pairs.length ? pairs.reduce((s, [o, p]) => s + P.norm(P.diff(o, p)), 0) / pairs.length : null;
    const balls = aligned.filter(([o]) => D.macro.isBody(o));
    if (balls.length)
      return {
        diverged: false,
        mae: mean(balls),
        unit: ' m',
        microMae: mean(aligned.filter(([o]) => !D.macro.isBody(o))),
      };
    return { diverged: false, mae: mean(aligned) };
  }
  function product(before, id) {
    const next = D.step(snapshot(clean(before)));
    const e = next.events.find((x) => x.product && x.id === id);
    if (!e) throw Error('该时间点没有形成这种物质');
    const live = { before: clean(snapshot(before)), id };
    const parts = e.inputs.map((o) => ({
      ...P.model(o.k, 0, 0, 0),
      ...D.chemistry.Nu.fields(o),
      ...P.diff(o, e.product),
      vx: o.vx,
      vy: o.vy,
      vz: o.vz,
    }));
    let result;
    if (e.type === 'h') {
      result = M.atom(
        parts,
        parts.map((p) => ({
          kind: p.k,
          state: { massKg: PP.particleMass(p), chargeC: PP.value(p.k, 'chargeC') },
        })),
      );
      result.state.custom = e.custom;
      result.method =
        '按软化库仑势推进。俘获需要开启耗散，连续 0.5 fs 满足 r < 0.76 Å 且模型相对能量 < −0.4 eV。组成后的质量和电离阈值另按标准氢近似计算。';
      if (e.product.nuclide) {
        result.state.nuclide = e.product.nuclide;
        result.state.massKg = D.chemistry.Nu.weight(e.product) * 1.66053906892e-27;
        result.metrics.find((m) => m.label === '静止质量').value = result.state.massKg;
        result.name = D.chemistry.Nu.symbol(e.product) + ' 原子';
        result.method =
          '按有效库仑势推进。标记核质量用于约化质量和电离阈值计算，中性原子质量来自 NIST 同位素表。';
      }
      if (e.custom || e.product.nuclide)
        result.comparison = {
          ...result.comparison,
          type: '自定义世界',
          reason: e.product.nuclide
            ? '同位素质量已修改。标准氢仅作参照。'
            : '相互作用已修改。标准氢仅作参照。',
          delta: null,
          calculated: null,
        };
    } else {
      const dx = 1e-5,
        r = H.EQUILIBRIUM,
        a = H.referenceAcceleration;
      const wave =
        Math.sqrt(((a(r + dx) - a(r - dx)) * e.strength) / dx) / (2 * Math.PI * 2.99792458e-5);
      const prototype = {
        ...P.model('m', 0, 0, 1.25),
        parts: parts.map((p, i) => ({
          ...p,
          parts: e.inputs[i].parts || [P.model('p', 0, 0, 0), P.model('e', 0.52, 0, 0)],
        })),
        observation: { r: e.r, energy: e.energy, source: '连续推演' },
      };
      const reference = 4401.21;
      result = M.molecule(
        {
          simulate: { result: 'bound', endDistance: e.r, endEnergy: e.energy },
          reality: {
            source: 'NIST · H₂',
            url: 'https://webbook.nist.gov/cgi/cbook.cgi?ID=C1333740&Mask=1000#Diatomic',
            state: e.custom ? 'custom' : 'estimate',
            reference,
            calculated: wave,
            unit: 'cm⁻¹',
            reason: '谐振波数取自孤立双氢势的局部曲率，未模拟光谱强度。',
          },
        },
        [null, null],
        prototype,
      );
      result.method =
        '连续 8 fs 的每次采样均满足 r < 1.9 Å 且相对能量 < −0.01 eV。后续按质心和键振动推进，忽略分子结合能对质量的修正。';
    }
    result.metrics.push(
      { label: '生成时刻', value: e.frame * D.DT, unit: 'fs' },
      { label: '生成前间距', value: e.r, unit: 'Å' },
      { label: '相对能量', value: e.energy, unit: 'eV' },
    );
    return { ...result, live };
  }

  function sampleState(record) {
    if (!record.live) return {};
    const { before, id } = record.live;
    const event = D.step(snapshot(clean(before))).events.find((e) => e.product && e.id === id);
    if (!event) return {};
    const o = event.product;
    return {
      sites: D.scale.sites(o),
      ...D.chemistry.Nu.fields(o),
      ...(o.k === 'm' ? { bond: o.bond, rv: o.rv, a: o.a, ry: o.ry, angular: o.angular } : {}),
    };
  }
  function validate(p, defer = null) {
    // A plan is metadata for reopening the initial controls. Imported studies
    // must pass the same allow-list as a saved preset, never execute on load.
    if (p && Object.hasOwn(p, 'setup')) {
      (node ? require('./live-builder.js') : LiveBuilder).validate(p.setup);
    }
    if (p && Object.hasOwn(p, 'referenceCurve')) {
      const law = D.chemistry.Motion.Response.law;
      if (
        p.referenceCurve !== 'legacy' &&
        !law.valid('n2', p.referenceCurve) &&
        !law.valid('ch2', p.referenceCurve)
      )
        throw Error('无效的场景对照模型');
    }
    const fail = () => {
      throw Error('场景数据不完整或格式不符');
    };
    if (
      !p ||
      !SceneEdit.validLayout(p.layout) ||
      (p.rate !== undefined && ![0.25, 0.5, 1, 2, 4, 8].includes(p.rate)) ||
      (p.level !== undefined && !['micro', 'atom'].includes(p.level)) ||
      (p.particle != null && !D.scale.validId(p.particle)) ||
      typeof p.name !== 'string' ||
      !Array.isArray(p.edits) ||
      !p.edits.length ||
      p.edits.length > 100000 ||
      !p.refs ||
      typeof p.refs !== 'object'
    )
      fail();
    if (
      !Number.isInteger(p.end) ||
      !Number.isInteger(p.frame) ||
      p.frame < 0 ||
      p.frame > p.end ||
      p.end > 1000000 ||
      p.edits[0].state.frame !== 0
    )
      fail();
    if (p.moves !== undefined) {
      if (!p.moves || typeof p.moves !== 'object' || Array.isArray(p.moves)) fail();
      for (const [frame, m] of Object.entries(p.moves)) {
        if (
          !/^\d+$/.test(frame) ||
          +frame > p.end ||
          !Number.isSafeInteger(m?.id) ||
          !m.values ||
          typeof m.values !== 'object'
        )
          fail();
        const keys = 'x' in m.values ? ['x', 'y', 'z'] : ['a', 'ry'];
        if (
          !keys.every(
            (k) =>
              Number.isFinite(m.values[k]) &&
              Math.abs(m.values[k]) <= (keys.length === 3 ? D.positionLimit : 360),
          )
        )
          fail();
      }
    }
    let prev = -1;
    for (const edit of p.edits) {
      const w = edit.state;
      if (
        typeof edit.action !== 'string' ||
        !Number.isInteger(w.frame) ||
        w.frame <= prev ||
        w.frame > p.end ||
        !Array.isArray(w.bodies) ||
        w.bodies.length > 48 ||
        !Array.isArray(w.events) ||
        w.events.length > 100 ||
        (w.overflow !== undefined && (!Array.isArray(w.overflow) || w.overflow.length > 4096)) ||
        !Array.isArray(w.triggers) ||
        w.triggers.length > 64 ||
        !w.pairs ||
        typeof w.pairs !== 'object' ||
        Array.isArray(w.pairs) ||
        Object.values(w.pairs).some((t) => !Number.isFinite(t) || t < 0 || t >= 8) ||
        !Number.isSafeInteger(w.next)
      )
        fail();
      prev = w.frame;
      // Files created before cross-site forces were added replay with that term off.
      if (!w.rules || w.rules.cross < 0 || w.rules.cross > 1) fail();
      if (
        w.rules.polarize !== undefined &&
        (!Number.isFinite(w.rules.polarize) || w.rules.polarize < 0 || w.rules.polarize > 2)
      )
        fail();
      if (
        D.matter.magnetic.some(
          (k) =>
            Object.hasOwn(w.rules, k) &&
            (!Number.isFinite(w.rules[k]) || Math.abs(w.rules[k]) > 1000000),
        )
      )
        fail();
      for (const k of Object.keys(D.rules)) {
        if (k === 'exchange') {
          if (w.rules.exchange !== undefined && typeof w.rules.exchange !== 'boolean') fail();
          continue;
        }
        if (['cross', 'fieldY', 'fieldZ'].includes(k) && !Object.hasOwn(w.rules, k)) continue;
        if (['fieldY', 'fieldZ'].includes(k) && Math.abs(w.rules[k]) > 1) fail();
        if (!Number.isFinite(w.rules[k]) || Math.abs(w.rules[k]) > 10) fail();
      }
      if (w.pull !== undefined && (w.macro || !D.matter.validPull(w.pull))) fail();
      if (w.pulse !== undefined && !D.pulse.check(w)) fail();
      if (w.program !== undefined)
        (node ? require('./live-interventions') : LiveInterventions).validProgram(
          w.program,
          w.macro ? 'blank' : 'micro',
        );
      if (w.pulse && w.program) {
        const boundary = w.program.commands.find((c) => c.at > w.pulse.at)?.at ?? w.program.end;
        if (w.pulse.at + w.pulse.drive.steps > boundary) fail();
      }
      if (!D.macro.valid(w) || !D.meter.valid(w) || !D.chemistry.valid(w)) fail();
      const seen = new Set();
      for (const o of w.bodies) {
        if (
          typeof o.k !== 'string' ||
          !Object.hasOwn(D.labels, o.k) ||
          !D.scale.valid(o) ||
          !D.matter.valid(o) ||
          (o.batch !== undefined && !chemLab().validBatch(o, w.frame)) ||
          !Number.isSafeInteger(o.id) ||
          o.id <= 0 ||
          (o.createdFrame !== undefined &&
            (!Number.isSafeInteger(o.createdFrame) ||
              o.createdFrame < 0 ||
              o.createdFrame > w.frame)) ||
          o.id >= w.next ||
          seen.has(o.id)
        )
          fail();
        seen.add(o.id);
        if (o.profile !== undefined) {
          if (!Profiles.supported(o)) fail();
          o.profile = Profiles.restore(o.profile);
        }
        const params = {
          gate: ['aperture'],
          probe: ['rad', 'hits', 'lastSpeed'],
          timer: ['rad', 'hits', 'lastSpeed'],
          m: ['bond', 'rv'],
          beam: ['last', 'energy', 'period'],
          ball: ['radius'],
          plane: ['mu', 'rest'],
          screen: ['hits'],
          cell: ['volume', 'target', 'water', 'amount'],
        };
        for (const k of ['x', 'y', 'z', 'a', 'rx', 'ry', 'vx', 'vy', 'vz', ...(params[o.k] || [])])
          if (
            !Number.isFinite(o[k]) ||
            Math.abs(o[k]) > (['x', 'y', 'z'].includes(k) || D.macro.isBody(o) ? 1e12 : 1e6)
          )
            fail();
        if (
          o.k === 'cell' &&
          (o.volume < 0.5 ||
            o.target < 0.5 ||
            o.amount < 0 ||
            o.water < 0 ||
            (o.feed != null && !Number.isSafeInteger(o.feed)))
        )
          fail();
        if (
          o.k === 'plane' &&
          (o.mu < 0 ||
            o.mu > 1 ||
            o.rest < 0 ||
            o.rest > 1 ||
            !['pass', 'stick', 'bounce'].includes(o.solid) ||
            !['mirror', 'transmit', 'absorb'].includes(o.light) ||
            !['allow', 'block'].includes(o.separate))
        )
          fail();
        if (
          o.k === 'm' &&
          (o.bond <= 0 ||
            (o.angular !== undefined &&
              !['x', 'y', 'z'].every(
                (k) => Number.isFinite(o.angular?.[k]) && Math.abs(o.angular[k]) < 1e4,
              )))
        )
          fail();
        if (
          o.k === 'ball' &&
          (o.radius <= 0 ||
            (o.massScale !== undefined &&
              (!Number.isFinite(o.massScale) || o.massScale < 0.1 || o.massScale > 1e5)))
        )
          fail();
        if (o.k === 'beam' && (o.period < 0.5 || o.energy < 0)) fail();
        if (o.k === 'probe' && (!Array.isArray(o.inside) || o.rad <= 0)) fail();
        if (o.swept !== undefined && (o.k !== 'probe' || typeof o.swept !== 'boolean')) fail();
        if (
          o.k === 'timer' &&
          (!(o.rad >= 0.01 && o.rad <= 100) ||
            !['both', 'positive', 'negative'].includes(o.direction))
        )
          fail();
        if (['timer', 'probe'].includes(o.k) && (!Number.isSafeInteger(o.hits) || o.hits < 0))
          fail();
        if (!D.macro.validReading(o, w.frame)) fail();
        if (o.meter !== undefined) {
          const m = o.meter;
          if (
            o.k !== 'probe' ||
            !m ||
            typeof m.id !== 'string' ||
            !Number.isFinite(m.x) ||
            !Number.isInteger(m.start) ||
            m.start < 0 ||
            m.start > o.hits ||
            !Number.isFinite(m.gain) ||
            m.gain === 0 ||
            Math.abs(m.gain) > 10000 ||
            !m.params ||
            Array.isArray(m.params) ||
            typeof m.params !== 'object' ||
            Object.values(m.params).some((x) => !Number.isFinite(x))
          )
            fail();
          const B = node ? require('./casebook.js') : Casebook;
          const c = B.list.find((c) => c.id === m.id);
          if (
            !c ||
            m.x < c.control.min ||
            m.x > c.control.max ||
            (c.control.values && !c.control.values.includes(m.x))
          )
            fail();
        }
        if (o.k === 'gate' && (o.aperture <= 0 || o.aperture > 0.8)) fail();
      }
      if (!D.validParticles(w)) fail();
      for (const e of [...(w.overflow || []), ...w.events])
        if (!Number.isInteger(e.frame) || typeof e.text !== 'string' || typeof e.type !== 'string')
          fail();
      for (const t of w.triggers)
        if (
          !Object.hasOwn(D.actions, t.action) ||
          !Object.hasOwn(D.conditions, t.when) ||
          (t.repeat !== undefined && typeof t.repeat !== 'boolean') ||
          (t.runs !== undefined && (!Number.isSafeInteger(t.runs) || t.runs < 0)) ||
          !Number.isSafeInteger(t.at) ||
          !Number.isSafeInteger(t.target) ||
          !Number.isSafeInteger(t.source) ||
          !Number.isFinite(t.value) ||
          Math.abs(t.value) >
            (t.action === 'force'
              ? 1e5
              : t.action === 'motor'
                ? 1000
                : t.action === 'bath'
                  ? 1000
                  : t.action === 'push' && D.macro.isBody(D.byId(w, t.target))
                    ? 1000
                    : 20) ||
          (t.action === 'bath' && t.value < 1) ||
          (t.action === 'volume' && t.value < 0.5)
        )
          fail();
    }
    // Camera is view metadata. A damaged transform must not lose valid time steps.
    const c = p.camera;
    if (
      c != null &&
      (![c.yaw, c.pitch, c.zoom, c.center?.x, c.center?.y, c.center?.z].every(Number.isFinite) ||
        c.zoom < 0.001 ||
        c.zoom > 7 ||
        [c.center.x, c.center.y, c.center.z].some((x) => Math.abs(x) > 1e12))
    )
      delete p.camera;
    if (p.chain != null) {
      if (p.impact || p.rebound || p.probe) fail();
      p.chain = chain().restore(p.chain);
      if (
        p.chain.root.seed.frame > p.end ||
        p.chain.recent?.seed.frame > p.end ||
        p.chain.changes.some((x) => x.frame > p.end)
      )
        fail();
    }
    if (
      p.structureTab != null &&
      !['structure', 'electron', 'reaction', 'material', 'fiber', 'isotope'].includes(
        p.structureTab,
      )
    )
      delete p.structureTab;
    if (p.isotopeStudy != null) {
      const cfg = p.isotopeStudy.calibration;
      if (defer === pendingStudies && cfg?.source === 'transfer' && Object.hasOwn(cfg, 'spin')) {
        isotope().checkStudy(p.isotopeStudy);
        pendingStudies.add(p);
      } else {
        isotope().recoverPage(p);
        pendingStudies.delete(p);
      }
    }
    if (p.materialStudy != null) p.materialStudy = thermal().restore(p.materialStudy, p.end);
    if (p.bondStudy != null) p.bondStudy = stretch().restore(p);
    if (p.impact != null) p.impact = Impact.restore(p.impact);
    if (p.probe != null) p.probe = Learn.restoreProbe(p.probe);
    if (p.rebound != null) {
      if (p.probe) fail();
      p.rebound = Rebound.canonical(p.rebound);
    }
    return p;
  }
  // A bad page should not replace a whole workspace on the first autosave.
  // Keep the original JSON before continuing, or stay in session-only mode.
  function loadWorkspace(storage, key, { deferElectronic = false } = {}) {
    const result = { pages: [], index: 0, serial: 1, skipped: 0, protected: false };
    let raw;
    try {
      raw = storage.getItem(key);
    } catch {
      return { ...result, protected: true };
    }
    if (raw === null) return result;
    try {
      const data = JSON.parse(raw);
      if (!Array.isArray(data.pages)) throw Error();
      for (const [at, p] of data.pages.entries()) {
        try {
          const page = validate(p, deferElectronic ? pendingStudies : null);
          if (at === data.index) result.index = result.pages.length;
          result.pages.push(page);
        } catch {
          result.skipped++;
        }
      }
      result.serial = Math.max(
        1,
        data.pages.length,
        Number.isSafeInteger(data.serial) && data.serial < Number.MAX_SAFE_INTEGER
          ? data.serial
          : 0,
      );
    } catch {
      result.skipped++;
    }
    if (result.skipped) {
      try {
        const backup = key + '.backup.' + Date.now();
        if (storage.getItem(backup) != null) throw Error();
        storage.setItem(backup, raw);
        result.backup = backup;
      } catch {
        result.protected = true;
      }
    }
    return result;
  }
  function describeParticle(w, p) {
    const target = D.targetOf(w, p.uid);
    const partner = p.k === 'e' ? 'p⁺' : 'e⁻';
    const location =
      p.index < 0
        ? '自由粒子'
        : (p.host.k === 'm' ? `H₂ ${p.host.id} · 第 ${p.index + 1} 个 H` : `H ${p.host.id}`) +
          `，组分搭档 ${partner} ${p.partner}`;
    const rule =
      target === 'free'
        ? '保持自由'
        : target === 'auto'
          ? '自动配对'
          : `仅与 ${partner} ${target} 配对`;
    return `${D.symbols[p.k]} ${p.uid}　${p.state.owner || '未分组'}　${location}。${rule}。`;
  }
  // Capture a meter at its specified frame, even after later edits. Rewinding
  // below that frame must hide the reading until time advances again.
  function verification(tape) {
    const { probe, frame, edits, moves } = tape.page;
    if (!probe) return null;
    const { record, subject, meter } = probe,
      { kind, x: label, y, unitX, unitY } = record.def;
    const { readAt, channel } = Learn.protocols[kind];
    const { x, predicted, outside } = record.query;
    const result = {
      kind,
      x,
      label,
      y,
      unitX,
      unitY,
      predicted,
      outside,
      readAt,
      seconds: readAt * D.macro.dt,
      edited:
        edits.some((e) => e.state.frame <= readAt && e.action !== '冻结预测') ||
        Object.keys(moves || {}).some((i) => +i <= readAt),
      status: 'pending',
    };
    if (frame < readAt) return result;
    const state = tape.states[readAt],
      m = state && D.byId(state, meter);
    if (
      !state ||
      state.solverLimited ||
      state.eventLimit ||
      m?.k !== 'meter' ||
      m.channel !== channel ||
      m.subject !== subject ||
      m.readAt !== readAt ||
      !Number.isFinite(m.reading) ||
      (kind === 'impact' && !state.events.some((e) => e.type === 'hit' && e.id === subject))
    )
      return { ...result, status: 'missing' };
    return { ...result, status: 'measured', actual: m.reading, residual: predicted - m.reading };
  }
  function probeText(p) {
    const show = (v) => +v.toPrecision(6);
    return (
      p.label +
      ' ' +
      show(p.x) +
      ' ' +
      p.unitX +
      ' · 冻结预测 ' +
      show(p.predicted) +
      ' ' +
      p.unitY +
      (p.outside ? '（外推）' : '') +
      '\n' +
      show(p.seconds) +
      ' s · ' +
      (p.status === 'measured'
        ? '仪表 ' + show(p.actual) + ' · 差值 ' + show(p.residual) + ' ' + p.unitY
        : p.status === 'pending'
          ? '等待仪表采样'
          : '未获得有效读数') +
      (p.edited ? ' · 条件已改动' : '')
    );
  }
  function balance(tape) {
    const w = tape.now;
    if (!w.macro || !w.bodies.some(D.macro.isBody)) return null;
    const initial = tape.page.edits.findLast((e) => e.state.frame <= w.frame).state;
    const before = D.macro.coupling.totals(initial),
      after = D.macro.coupling.totals(w);
    const sources = [];
    if (w.bodies.some((o) => D.macro.isBody(o) && (o.fx || o.fy || o.fz || o.tx || o.ty || o.tz)))
      sources.push('外力或力矩');
    if (w.macro.gravity || w.macro.gx || w.macro.gy) sources.push('重力');
    if (w.macro.air) sources.push('空气');
    if (w.bodies.some((o) => D.macro.isBody(o) && (o.held || o.pin)))
      sources.push('固定或手动干预');
    if (w.bodies.some((o) => ['plane', 'board'].includes(o.k) && o.solid !== 'pass'))
      sources.push('接触面');
    if (w.hinges?.some((s) => s.limit || s.damping)) sources.push('电机或轴阻尼');
    if (w.springs?.some((s) => s.damping)) sources.push('弹簧阻尼');
    if (w.pistons?.length) sources.push('气缸');
    if (w.events.some((e) => e.type === 'trigger' && e.frame > initial.frame)) sources.push('联动');
    return {
      from: initial.frame,
      to: w.frame,
      before,
      after,
      sources,
      deltaP: P.norm(P.diff(after.momentum, before.momentum)),
      deltaL: P.norm(P.diff(after.angular, before.angular)),
      deltaE: after.energy - before.energy,
    };
  }
  function selectedElectrons(tape) {
    const w = tape.now,
      p = tape.page;
    if (!w.chem?.reaction && !w.chem?.gauge && !p.materialStudy && p.structureTab !== 'electron')
      return null;
    const atom = D.byId(w, p.selected);
    if (!atom || !D.chemistry.isAtom(atom)) return null;
    return D.chemistry.valence(w, D.inspectChem(w), atom.id);
  }
  function responseAt(w) {
    const d = w.chem?.drive;
    if (!d?.response || d.partner) return null;
    const s = D.chemistry.Motion.evaluate(w, d);
    if (!s) return null;
    return {
      frame: w.frame,
      field: s.wave?.field ?? d.field,
      ...(s.wave ? { wave: s.wave } : {}),
      ids: d.ids,
      permanent: s.permanent,
      induced: s.induced,
      forces: s.forces,
      energy: s.energy,
      net: s.net,
      torque: s.torque,
      ...s.electronic,
      units: {
        field: 'V/angstrom',
        force: 'eV/angstrom',
        energy: 'eV',
        dipole: 'D',
        alpha: 'angstrom^3',
      },
    };
  }
  function summarize(tape, forecast = null, chainResult = null) {
    const w = tape.now;
    const fmt = (x, n = 4) => Number(x.toFixed(n));
    function composition(world) {
      const counts = new Map();
      for (const o of world.bodies) counts.set(o.k, (counts.get(o.k) || 0) + 1);
      return (
        Array.from(counts, ([k, n]) => `${D.symbols[k]} ${D.labels[k]} × ${n}`).join('、') ||
        '空场景'
      );
    }
    const rows = D.chemistry.active(w) || w.bodies.some((o) => o.batch) ? chemLab().summary(w) : [];
    const state = !tape.page.isotopeStudy && responseAt(w);
    if (state)
      rows.unshift(
        '电子响应 · ' +
          (state.surface.curve
            ? D.chemistry.Motion.Response.law.titles[state.surface.curve] + ' · '
            : '') +
          '第 ' +
          w.frame +
          ' 步，永久偶极 ' +
          fmt(Math.hypot(...state.permanent), 6) +
          ' D，诱导偶极 ' +
          fmt(Math.hypot(...state.induced), 6) +
          ' D，平均极化率 ' +
          fmt(state.tensorMean, 6) +
          ' Å³。' +
          (state.surface.type === 'n2'
            ? '轴向 / 横向 ' +
              fmt(state.surface.parallel, 6) +
              ' / ' +
              fmt(state.surface.transverse, 6) +
              ' Å³。'
            : '') +
          (D.chemistry.Motion.Response.law.mixed(state.surface.curve)
            ? '非受限参考含自旋污染。'
            : '') +
          '外场能量 ' +
          state.energy.toExponential(5) +
          ' eV。' +
          (state.wave
            ? (state.wave.kind === 'cosine' ? '交变场' : '单脉冲') +
              '，当前场强 ' +
              fmt(Math.hypot(...state.field), 6) +
              ' V/Å，调场功率 ' +
              state.wave.power.toExponential(4) +
              ' eV/fs。'
            : '') +
          (state.surface.within ? '' : '本帧使用局部近似或拟合域外延伸。'),
      );
    const level = selectedElectrons(tape);
    if (level)
      rows.push(
        level.reason ||
          '原子 ' +
            level.ids.join('、') +
            ' 的接触团簇，' +
            level.electrons +
            ' 个价电子，' +
            level.dimension +
            ' 个价轨道，净电荷 ' +
            fmt(level.net, 6) +
            ' e，紧束缚估计偶极矩大小 ' +
            fmt(level.dipoleEA, 5) +
            ' e·Å。' +
            (level.gap != null ? '模型轨道能隙 ' + fmt(level.gap, 5) + ' eV。' : '') +
            (level.spin
              ? '指定多重度 ' + level.spin + '。'
              : level.open
                ? '存在部分占据，未区分自旋多重度。'
                : ''),
      );
    if (tape.page.isotopeStudy) rows.push(...isotope().describe(tape));
    if (tape.page.materialStudy?.sample.frame <= w.frame) {
      try {
        rows.push(...thermal().describe(w, tape.page.materialStudy));
      } catch {
        rows.push('已保留原始分子样本，频谱无法复算。');
      }
    }
    const study = tape.page.bondStudy && stretch().report(tape);
    if (study) rows.push(stretch().describe(study));
    const probe = verification(tape);
    if (tape.page.impact)
      rows.push('AI 碰撞 · ' + Impact.summary(tape.page.impact, Impact.measure(tape)));
    if (tape.page.rebound)
      rows.push('换高度复验 · ' + Rebound.note(tape.page.rebound, Rebound.measure(tape)));
    if (probe)
      rows.push(
        '新页验算 · ' + probeText(probe).replace('\n', '。') + '。差值取预测减去仪表读数。',
      );
    const ball = D.byId(w, tape.page.selected);
    if (ball?.profile) rows.push(Profiles.describe(ball));
    if (w.rods?.length) {
      const r = D.macro.structure.inspect(w);
      rows.push(`共 ${r.rows.length} 根定长杆，当前最大长度偏差 ${fmt(r.error * 1000, 6)} mm。`);
      if (r.rows.length === 10) {
        for (let j = w.frame; j >= Math.max(1, w.frame - 400); j--) {
          const frame = tape.states[j];
          if (!frame || tape.edits.has(j)) continue;
          const check = D.macro.structure.rolling(frame);
          if (check?.actual == null) continue;
          rows.push(
            `${fmt(j * D.macro.dt)} s 时四球近似纯滚动，沿板长方向的理论加速度为 ${fmt(check.expected, 6)} m/s²，质心实算为 ${fmt(check.actual, 6)} m/s²。理论值用总外力沿坡分量除以总质量与滚动球等效转动质量之和，供模型内部核对。`,
          );
          break;
        }
      }
    }
    if (w.bodies.some((o) => o.k === 'board')) {
      for (const { o, touching } of D.macro.structure.surfaces(w)) {
        const label = D.labels[o.k] + ' ' + o.id;
        rows.push(
          label +
            (touching.length
              ? ' 当前与物体 ' + touching.join('、') + ' 接触。'
              : ' 当前无物体接触。'),
        );
        const hit = w.events.find(
          (e) => e.type === 'hit' && e.target === o.id && Number.isFinite(e.seconds),
        );
        if (hit)
          rows.push(`记录中首次撞击${label} 的是物体 ${hit.id}，发生在 ${fmt(hit.seconds, 5)} s。`);
      }
    }
    for (const o of w.bodies.filter((o) => o.k === 'meter')) {
      const [channel, unit] = D.meter.channels[o.channel];
      const target = D.byId(w, o.subject);
      const label =
        o.channel === 'pressure' && target?.k === 'cell' && !target.spectralGas
          ? '氢分压'
          : channel;
      rows.push(
        `仪表 ${o.id} · ${label}，` +
          (o.samples
            ? `共 ${o.samples} 次采样，范围 ${fmt(o.low, 5)} 至 ${fmt(o.high, 5)} ${unit}，均值 ${fmt(o.sum / o.samples, 5)} ${unit}，越阈 ${o.crossings} 次。`
            : '等待有效读数。'),
      );
    }
    for (const p of D.pneumatics.pairs(w)) {
      const r = D.pneumatics.read(p);
      rows.push(
        `气室 ${r.cell} → 负载 ${r.load}，行程 ${fmt(r.x, 5)} m，压差推力 ${fmt(r.force, 4)} N，气体做功 ${fmt(r.gasWork, 5)} J，扣除背压后 ${fmt(r.work, 5)} J。`,
      );
      if (p.c.spectralGas) {
        const m = p.c.spectralGas;
        rows.push(
          m.formula +
            ' · ' +
            (m.source === 'field' ? '原始' : '跨物质学习') +
            '振动频谱，取自第 ' +
            m.frame +
            ' 步。气室 ' +
            r.cell +
            ' 中温度 ' +
            fmt(r.temperature, 4) +
            ' K，定压摩尔热容 ' +
            fmt(r.thermal.cp, 5) +
            ' J/(mol·K)，绝热指数 ' +
            fmt(r.thermal.gamma, 5) +
            '。',
        );
      } else if (p.c.recipe)
        rows.push(`气样来自已存配方，指定 ${p.c.amount} mmol，保留独立气室的取样条件。`);
      else if (p.c.sample)
        rows.push(
          `结构来自 H₂ ${p.c.sample.source}，第 ${p.c.sample.frame} 帧取样，指定 ${p.c.amount} mmol。微观和宏观分别计时，取样不消耗原分子。`,
        );
    }
    if (w.hinges?.length) {
      const joints = D.macro.body.hinges(w).map(D.macro.body.jointRead);
      rows.push(
        `共有 ${joints.length} 根转轴，最大锚点偏差 ${fmt(Math.max(...joints.map((j) => j.error)) * 1000, 6)} mm。`,
      );
      for (const [i, j] of joints.entries()) {
        const s = w.hinges[i];
        rows.push(
          `轴 ${s.a}→${s.b} · ${s.limit ? '目标 ' + s.speed + ' rad/s，限矩 ' + s.limit + ' N·m' : '自由转动'}，实测相对角速度 ${fmt(j.rate, 4)} rad/s。`,
        );
      }
    }
    if (D.macro.isBody(ball)) {
      const s = D.macro.read(w.macro, ball, w);
      const v = [ball.vx, ball.vy, ball.vz].map((x) => fmt(x)).join(', ');
      rows.push(
        `${D.macro.body.name(ball)} · ${fmt(ball.massKg, 5)} kg，高度 ${fmt(ball.z)} m，速度 (${v}) m/s。`,
      );
      rows.push(
        `重力 ${fmt(P.norm(s.weight))} N，空气阻力 ${fmt(P.norm(s.drag))} N，动量大小 ${fmt(P.norm(s.momentum))} kg·m/s。平动 ${fmt(s.kinetic)} J，转动 ${fmt(s.rotational)} J，重力势能 ${fmt(s.potential)} J，机械能 ${fmt(s.energy)} J。`,
      );
      const hit = w.events
        .filter((e) => e.type === 'hit' && (e.id === ball.id || e.target === ball.id))
        .at(-1);
      if (hit)
        rows.push(
          '最近接触发生在 ' +
            (Number.isFinite(hit.seconds)
              ? fmt(hit.seconds, 5) + ' s'
              : D.timeLabel(w, hit.frame)) +
            '。' +
            hit.text +
            '。',
        );
      if (ball.stepReading) {
        const s = ball.stepReading;
        if (s.meanRod)
          rows.push(
            `${D.macro.body.name(ball)} 最近一帧受到的平均杆合力大小为 ${fmt(P.norm(s.meanRod))} N。`,
          );
        rows.push(
          `最近 0.05 s 的平均法向力大小 ${fmt(P.norm(s.meanNormal))} N，平均切向力大小 ${fmt(P.norm(s.meanTangent))} N，实算加速度大小 ${fmt(P.norm(s.actualAcceleration))} m/s²。读数截至联动执行前。`,
        );
      }
    }
    const coupling = D.macro.coupling;
    const collisions = w.events
      .filter((e) => e.before)
      .map(coupling.impact)
      .filter(Boolean);
    const recent = collisions.at(-1);
    if (recent) {
      if (collisions.length > 1 && w.bodies.filter(D.macro.isBody).length > 2) {
        rows.push(
          '最近物体间接触按时间排列，括号内是对应两个物体的碰后速率。' +
            collisions
              .slice(-3)
              .map(({ rows, seconds }) => {
                const [a, b] = rows;
                const name = D.byId(w, a.id)?.k === 'ball' ? '球' : '物体';
                return `${fmt(seconds, 5)} s ${name} ${a.id} ↔ ${b.id}（${fmt(P.norm(a.after), 4)} / ${fmt(P.norm(b.after), 4)} m/s）`;
              })
              .join('，') +
            '。',
        );
      }
      const vector = (v) => '(' + [v.x, v.y, v.z].map((x) => fmt(x, 4)).join(', ') + ')';
      rows.push(
        `最近一次物体间碰撞在 ${fmt(recent.seconds, 6)} s。碰前 → 碰后速度（m/s）` +
          recent.rows
            .map((p) => `物体 ${p.id} ${vector(p.before)} → ${vector(p.after)}`)
            .join('，') +
          '。',
      );
      rows.push(
        `这次碰撞两个物体的总动量变化量的大小为 ${fmt(recent.drift, 7)} kg·m/s，平动动能 ${fmt(recent.beforeK, 5)} → ${fmt(recent.afterK, 5)} J。` +
          coupling.explain(recent),
      );
    }
    for (const pair of coupling.pairs(w)) {
      const r = coupling.read(pair);
      rows.push(
        `弹簧 ${pair.a.id} ↔ ${pair.b.id}，当前长度 ${fmt(r.length, 5)} m，${r.load < 0 ? '推' : '拉'}力大小 ${fmt(Math.abs(r.load), 5)} N，弹性势能 ${fmt(r.potential, 6)} J，阻尼耗散功率 ${fmt(r.dissipatedPower, 5)} W。`,
      );
    }
    const energy = balance(tape);
    if (energy) {
      const { after: sys, deltaP, deltaL, deltaE, sources } = energy;
      rows.push(
        `宏观物体总质量 ${fmt(sys.mass, 6)} kg，质心速度大小 ${fmt(P.norm(sys.velocity), 6)} m/s，总动量大小 ${fmt(P.norm(sys.momentum), 6)} kg·m/s。`,
      );
      rows.push(
        `系统机械能 ${fmt(sys.energy, 6)} J，含平动 ${fmt(sys.translation, 6)} J、转动 ${fmt(sys.rotation, 6)} J、重力势能 ${fmt(sys.gravitational, 6)} J 和弹簧势能 ${fmt(sys.elastic, 6)} J。`,
      );
      rows.push(
        `自第 ${energy.from} 步起，|Δp| = ${fmt(deltaP, 8)} kg·m/s，绕质心 |ΔL| = ${fmt(deltaL, 8)} kg·m²/s，ΔE = ${fmt(deltaE, 8)} J。` +
          (sources.length ? '需考虑' + sources.join('、') + '。' : '耗散碰撞可能降低机械能。') +
          '气体内能与热量单列在机械能之外。',
      );
    }
    const changes = w.events.filter(
      (e) =>
        e.reason !== 'exchange' &&
        ['move', 'impulse', 'extract', 'assign', 'particle', 'controls'].includes(e.type),
    );
    const run = w.events.filter((e) => e.type === 'model').at(-1);
    const change = w.events.filter((e) => e.type === 'exchange').at(-1);
    if (change)
      rows.push('自动配对发生在 ' + fmt(change.frame / 10) + ' fs。' + change.text + '。');
    if (run) rows.push('最近模型计算 · ' + run.text);
    const ion = D.ion(w);
    if (ion)
      rows.push(
        '按当前核间距 ' +
          fmt(ion.r, 6) +
          ' Å 的 H₂⁺ 固定核对照，成键与反键相对能量分别为 ' +
          fmt(ion.plus.energy, 6) +
          '、' +
          fmt(ion.minus.energy, 6) +
          ' eV。该对照未参与配对。',
      );
    const last = changes.at(-1);
    if (last) rows.push(`最近干预发生在 ${D.eventTime(w, last.type, last.frame)}。${last.text}。`);
    const reaction = w.events
      .filter((e) => e.product || e.type === 'break' || e.type === 'extract')
      .at(-1);
    if (reaction) {
      const outcome = reaction.product
        ? `判据持续满足 ${fmt(reaction.time)} fs，形成时的相对能量为 ${fmt(reaction.energy)} eV。`
        : reaction.type === 'extract'
          ? reaction.reason === 'assign'
            ? '这次拆分由修改配对目标引起。'
            : reaction.reason === 'particle'
              ? '调整后的内部状态超出束缚模型范围。'
              : reaction.reason === 'exchange'
                ? '自由电荷通过竞争重配判据。'
                : '这次拆分由拖动引起。'
          : reaction.reason === 'escape'
            ? '组分间距超过 2.5 Å，按简化模型释放，保留原编号与速度。'
            : '这是模型计算出的解离或电离。';
      rows.push(`${fmt(reaction.frame / 10)} fs，${reaction.text}。${outcome}`);
    }
    const selectedParticle = D.scale.find(w, tape.page.particle);
    if (selectedParticle) {
      rows.push(describeParticle(w, selectedParticle));
      const others = D.connections(w, selectedParticle.uid).filter((row) => !row.bond);
      const strongest = others.filter((r) => r.force > 0).sort((a, b) => b.force - a.force)[0];
      if (strongest)
        rows.push(
          `当前搭档之外，${D.symbols[strongest.peer.k]} ${strongest.peer.uid} 的吸引项最大。间距 ${fmt(strongest.r)} Å，吸引项 ${fmt(strongest.force, 6)} eV/Å。它仅表示该对粒子的相互作用。`,
        );
    }
    const current =
      w.bodies.find((o) => o.id === tape.page.selected && o.k === 'm') ||
      w.bodies.find((o) => o.k === 'm');
    if (current) {
      const motion = D.molecule(current, w.rules.strength);
      const recent = tape.states
        .slice(Math.max(0, w.frame - 100), w.frame + 1)
        .map((s) => D.byId(s, current.id)?.bond)
        .filter(Number.isFinite);
      rows.push(
        `H₂ ${current.id} 的键长为 ${fmt(current.bond)} Å，角速度为 ${fmt(motion.omega)} rad/fs，相对能量为 ${fmt(motion.energy)} eV。`,
      );
      if (recent.length > 1) {
        const min = fmt(Math.min(...recent)),
          max = fmt(Math.max(...recent));
        const range =
          min === max
            ? '键长在当前显示精度下保持 ' + min + ' Å。'
            : '键长介于 ' + min + ' 和 ' + max + ' Å 之间。';
        rows.push('最近 ' + fmt((recent.length - 1) / 10) + ' fs 内，' + range);
      }
    } else {
      const selected = D.byId(w, tape.page.selected);
      const g = selected && D.gauge(w, selected.id);
      if (g?.b)
        rows.push(
          `所选对象与 ${D.labels[g.b.k]} ${D.scale.identity(g.b)} 相距 ${fmt(g.r)} ${D.macro.isBody(selected) ? 'm' : 'Å'}。${g.blocked ? '平面隔断了相互作用。' : g.atomic || g.pair ? '当前连续满足束缚判据 ' + fmt(g.time) + ' fs。' : ''}`,
        );
    }
    for (const o of w.bodies) {
      if (o.k === 'cell' && o.feed)
        rows.push(
          `气室 ${o.id} 温度为 ${fmt(D.pneumatics.temperature(o))} K，${o.spectralGas ? D.chemistry.Nu.sampleName(o.spectralGas) + ' 气体压强' : '氢分压'}为 ${fmt(D.gas(o).pressure)} kPa，气液总量为 ${fmt(o.amount)} mmol。`,
        );
      if (o.k === 'timer') {
        const p = o.latest;
        rows.push(
          `光电门 ${o.id} 累计通过 ${o.hits} 次。` +
            (!p
              ? ''
              : `物体 ${p.id} 最近在 ${fmt(p.seconds, 6)} s ${p.direction === 'positive' ? '正向' : '反向'}通过，速率 ${fmt(p.speed, 5)} m/s。` +
                (p.interval
                  ? `从门 ${p.fromGate} 用时 ${fmt(p.interval, 6)} s，位移大小 ${fmt(p.distance, 5)} m，平均速度大小 ${fmt(p.displacementRate, 5)} m/s。`
                  : '')),
        );
      }
      if (o.k === 'probe' || o.k === 'screen')
        rows.push(
          `${D.labels[o.k]} ${o.id} 累计记录 ${o.hits} 次${o.k === 'probe' ? '进入' : '光脉冲'}。`,
        );
    }
    const cmp = compare(w, forecast);
    if (cmp)
      rows.push(
        cmp.diverged
          ? '当前组成与预测不同。'
          : cmp.mae != null
            ? `同一对象的预测位置与模拟位置平均相差 ${fmt(cmp.mae, 6)}${cmp.unit || ' Å'}。`
            : '未找到可比较的位置。',
      );
    if (forecast?.type === 'chain') {
      const e = evidence(),
        m = chainResult || e.measure(tape, forecast, forecast.prior);
      rows.unshift(e.outline(m), ...e.signals(m));
    }
    if (!rows.length) rows.push(w.events.at(-1)?.text || '当前还没有记录到碰撞、束缚或测量事件。');
    return {
      fs: fmt(w.frame / 10),
      ...(w.macro ? { seconds: fmt(w.frame * D.macro.dt) } : {}),
      initial: composition(tape.states[0]),
      current: composition(w),
      rows,
    };
  }
  function packet(tape, prediction) {
    const chainCheck =
      prediction?.type === 'chain' ? evidence().measure(tape, prediction, prediction.prior) : null;
    const page = tape.page;
    const electrons = selectedElectrons(tape);
    const frames = Array.from(tape.history(), (w) => ({
      frame: w.frame,
      fs: w.frame / 10,
      ...(D.chemistry.active(w) ? { chemistry: chemLab().frame(w) } : {}),
      ...(w.chem?.reaction ? { reaction: D.chemistry.reactionPoint(w, D.inspectChem(w)) } : {}),
      ...(w.solverLimited || w.eventLimit ? { incomplete: true } : {}),
      ...(w.macro ? { seconds: w.frame * D.macro.dt, macro: { ...w.macro } } : {}),
      ...(w.macro
        ? {
            substeps: w.solverSteps || D.macro.substeps,
            system: D.macro.coupling.totals(w),
            springs: D.macro.coupling
              .pairs(w)
              .map((p) => ({ connection: p.s, ...D.macro.coupling.read(p) })),
            ...(w.rods?.length ? { rods: D.macro.structure.inspect(w).rows } : {}),
            ...(w.pistons?.length
              ? { pistons: D.pneumatics.pairs(w).map((p) => ({ ...p.s, ...D.pneumatics.read(p) })) }
              : {}),
            ...(w.hinges?.length
              ? {
                  hinges: D.macro.body
                    .hinges(w)
                    .map((p) => ({ ...p.s, ...D.macro.body.jointRead(p) })),
                }
              : {}),
            ...(w.rods?.length === 10 ? { rollingCheck: D.macro.structure.rolling(w) } : {}),
          }
        : {}),
      bodies: w.bodies.map((o) => ({
        id: o.id,
        k: o.k,
        ...(o.batch ? { batch: structuredClone(o.batch) } : {}),
        ...P.xyz(o),
        vx: o.vx,
        vy: o.vy,
        vz: o.vz,
        ...(o.k === 'board'
          ? {
              units: 'SI',
              length: o.length,
              width: o.width,
              thickness: o.thickness,
              rx: o.rx,
              ry: o.ry,
              a: o.a,
              solid: o.solid,
              mu: o.mu,
              rest: o.rest,
            }
          : {}),
        ...(D.macro.isBody(o)
          ? {
              units: 'SI',
              massKg: o.massKg,
              ...(o.k !== 'box' ? { radius: o.radius } : {}),
              ...(D.macro.body.rigid(o)
                ? {
                    rx: o.rx,
                    ry: o.ry,
                    a: o.a,
                    width: o.width,
                    moments: D.macro.body.moments(o),
                    externalTorque: P.V(o.tx, o.ty, o.tz),
                    ...(o.k === 'box' ? { height: o.height, length: o.length } : {}),
                  }
                : {}),
              material: o.material || 'custom',
              massMode: o.massMode || 'manual',
              mu: o.mu,
              rest: o.rest,
              cd: o.cd,
              omega: P.V(o.wx, o.wy, o.wz),
              externalForce: P.V(o.fx, o.fy, o.fz),
              ...(o.stepReading ? { stepReading: o.stepReading } : {}),
              ...D.macro.read(w.macro, o, w),
            }
          : {}),
        ...(D.scale.composite(o) ? { components: D.scale.components(o) } : {}),
        ...(o.k === 'p' || o.k === 'e' ? { uid: D.scale.identity(o), owner: o.owner || '' } : {}),
        ...(o.k === 'm'
          ? { bond: o.bond, rv: o.rv, angular: o.angular, ...D.molecule(o, w.rules.strength) }
          : {}),
        ...(o.k === 'probe' || o.k === 'timer'
          ? {
              hits: o.hits,
              radius: o.rad,
              ...(o.k === 'timer' ? { normal: P.basis(o).n, direction: o.direction } : {}),
              ...(o.latest ? { latest: o.latest } : {}),
              lastSpeed: o.lastSpeed,
              speedUnit: o.siSpeed || o.k === 'timer' ? 'm/s' : 'Å/fs',
              ...(o.meter ? { meter: o.meter } : {}),
            }
          : {}),
        ...(o.k === 'meter'
          ? {
              subject: o.subject,
              reference: o.reference,
              channel: o.channel,
              unit: D.meter.channels[o.channel][1],
              threshold: o.threshold,
              edge: o.edge,
              every: o.every,
              samples: o.samples,
              readAt: o.readAt ?? null,
              reading: o.reading ?? null,
              low: o.low ?? null,
              high: o.high ?? null,
              crossings: o.crossings,
            }
          : {}),
        ...(o.k === 'cell'
          ? {
              ...D.gas(o),
              volume: o.volume,
              temperature: D.pneumatics.temperature(o),
              sample: o.sample || null,
              ...(o.spectralGas ? { spectralGas: structuredClone(o.spectralGas) } : {}),
              amount: o.amount,
              water: o.water,
            }
          : {}),
      })),
      cross: w.rules.cross || 0,
      exchange: !!w.rules.exchange,
      electricField: { x: w.rules.field, y: w.rules.fieldY || 0, z: w.rules.fieldZ || 0 },
      ...(w.targets ? { targets: { ...w.targets } } : {}),
      events: D.frameEvents(w),
      comparison: compare(w, prediction),
    }));
    return {
      version,
      page: structuredClone(page),
      summary: summarize(tape, prediction, chainCheck),
      ...(!page.isotopeStudy && tape.now.chem?.drive?.response
        ? { electronicResponse: responseAt(tape.now) }
        : {}),
      ...(electrons
        ? { electrons: { frame: tape.now.frame, selected: page.selected, system: electrons } }
        : {}),
      ...(page.materialStudy?.sample.frame <= tape.now.frame
        ? { materialStudy: thermal().results(tape.now, page.materialStudy) }
        : {}),
      ...(page.isotopeStudy ? { isotopeStudy: isotope().report(tape) } : {}),
      ...(page.bondStudy ? { bondStudy: stretch().report(tape) } : {}),
      ...(chainCheck ? { chainCheck } : {}),
      ...(page.impact?.run ? { impactCheck: Impact.measure(tape) } : {}),
      ...(page.rebound ? { reboundCheck: Rebound.measure(tape) } : {}),
      ...(page.probe ? { verification: verification(tape) } : {}),
      frames,
      prediction: prediction
        ? {
            model: prediction.model || 'RBF H-H / shared environment',
            ...(prediction.target
              ? { target: prediction.target, parameters: prediction.parameters }
              : {}),
            first: prediction.first,
            frames: prediction.states.map((w) =>
              w.bodies.map((o) => ({ id: o.id, k: o.k, ...P.xyz(o) })),
            ),
          }
        : null,
    };
  }
  function restore(bundle, { deferElectronic = false } = {}) {
    if (bundle?.version !== version) throw Error('请打开世界实验室导出的场景 JSON');
    return validate(structuredClone(bundle.page), deferElectronic ? pendingStudies : null);
  }
  return {
    version,
    snapshot,
    initialPage,
    loadWorkspace,
    pending,
    resumeTask,
    contactFork,
    stamp,
    lookup,
    page,
    removePage,
    restorePage,
    Tape,
    predict,
    extendPrediction,
    compare,
    product,
    sampleState,
    describeParticle,
    summarize,
    balance,
    verification,
    probeText,
    packet,
    restore,
    validate,
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LiveNotebook;
