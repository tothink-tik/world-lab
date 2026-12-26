'use strict';
// Recipes are immutable observations. Every placement gets a fresh identity.
// Snapshotting a component never removes it from its atom or molecule.
const LiveSamples = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const N = node ? require('./live-notebook.js') : LiveNotebook;
  const M = node ? require('./materials.js') : Materials;
  const P = node ? require('./physics.js') : WorldPhysics;
  const A = D.scale;
  const kinds = Object.freeze({
    atom: 'h',
    molecule: 'm',
    e: 'e',
    p: 'p',
    gas: 'cell',
    cell: 'cell',
    physics: 'cell',
    solution: 'cell',
  });
  function particle(w, uid) {
    const part = A.find(w, uid);
    if (!part) throw Error('请先选中一颗质子或电子');
    const { state: s, host, k } = part;
    const velocity = { vx: s.vx, vy: s.vy, vz: s.vz };
    if (!Object.values(velocity).every((v) => Number.isFinite(v) && Math.abs(v) <= 9))
      throw Error('该粒子速度超出自由粒子参考模型量程，请保存整页');
    const o = { k, ...D.chemistry.Nu.fields(s), x: 0, y: 0, z: 0, ...velocity, ms: s.ms ?? null };
    const record = M.free({ objects: [o], index: 0, bzTesla: 0 });
    record.preparation = {
      frame: w.frame,
      uid,
      host: host.id,
      owner: s.owner || '',
      position: P.xyz(s),
      sourceKind: host.k,
      ...D.chemistry.Nu.fields(s),
      partner: part.partner,
      custom: !!host.custom,
    };
    return record;
  }
  function chain(row, get) {
    const list = [],
      seen = new Set();
    for (
      let r = row;
      r && list.length < 16 && !seen.has(r.id);
      r = r.parents?.length ? get(r.parents[0]) : null
    ) {
      seen.add(r.id);
      list.push(r);
      if (r.kind === 'molecule') break;
    }
    return list;
  }
  function fluid(row, get) {
    const list = chain(row, get);
    const phase = list.find((r) => r.kind === 'cell' || r.kind === 'physics');
    const solution = row.kind === 'solution';
    const state = row.state;
    const volume = phase?.state.volume ?? 1.36;
    const amount = (solution ? state.n + state.remainingGas : state.n) * 1000;
    const temperature = phase?.state.temperature ?? D.gasConstants.T,
      water = solution ? state.water : 0;
    if (solution && !phase) throw Error('缺少气液平衡时的气室记录，无法还原体积');
    if (
      ![amount, volume, temperature, water].every(Number.isFinite) ||
      amount < 1 - 1e-9 ||
      amount > 40 + 1e-9 ||
      volume < 0.5 ||
      volume > 60 ||
      temperature <= 0 ||
      temperature > 1e7 ||
      water < 0 ||
      water > 2 ||
      (water && temperature !== D.gasConstants.T)
    )
      throw Error('样本的气量、体积或温度不在当前气室的范围内');
    return {
      origin: row.id,
      custom: !!state.custom,
      intake: false,
      amount: D.clamp(amount, 1, 40),
      water,
      volume,
      target: volume,
      temperature,
      recipe: row.id,
    };
  }
  function placement(row, get) {
    const k = kinds[row?.kind];
    if (!k) throw Error('这份记录不能直接放入场景');
    if (k === 'cell') return { k, props: fluid(row, get) };
    const props = { origin: row.id, custom: !!row.state.custom, ...N.sampleState(row) };
    if (k === 'h') props.parts = structuredClone(row.state.parts);
    if (k === 'p' || k === 'e') {
      const s = row.initial?.objects?.[row.initial.index];
      if (!s || s.k !== k) throw Error('粒子记录缺少制备数据');
      Object.assign(props, {
        vx: s.vx ?? 0,
        vy: s.vy ?? 0,
        vz: s.vz ?? 0,
        ms: s.ms ?? null,
        ...D.chemistry.Nu.fields(row.preparation || {}),
        owner: row.preparation?.owner || '',
        custom: !!row.preparation?.custom,
      });
      if (
        ![props.vx, props.vy, props.vz].every((v) => Number.isFinite(v) && Math.abs(v) <= 6) ||
        !D.chemistry.Nu.valid({ k, ...props }) ||
        !A.validGroup(props.owner)
      )
        throw Error('该粒子的速度或分组超出当前三维台的范围');
    }
    return { k, props };
  }
  function attach(w, o) {
    if (o.k !== 'cell' || !o.recipe) return;
    // Reserve a virtual feed ID. It cannot alias a live molecule on this page.
    if (!o.feed) o.feed = w.next++;
    o.sample = { source: o.feed, frame: w.frame, recipe: o.recipe, components: [] };
  }
  // Resolve the captured recipe through the immutable sample ID if the
  // original H₂ has already been removed, split or brought in from another page.
  function gasRecords(o, source, get) {
    if (o?.k !== 'cell' || !o.feed) throw Error('请先给气室取样');
    if (o.spectralGas) throw Error('请在分子面板导出本次分析，或导出完整场景');
    if (!D.pneumatics.valid({ bodies: [o] })) throw Error('气室条件无效');
    const ancestry = chain(source, get);
    const mol = ancestry.find((r) => r.kind === 'molecule');
    const prior = ancestry.find((r) => r.kind === 'gas');
    const temperature = D.pneumatics.temperature(o);
    const reusable = prior && Math.abs(prior.state.n * 1000 - o.amount) < 1e-11;
    const gas = reusable
      ? prior
      : mol
        ? M.transform(mol, 'gas', o.amount)
        : M.declaredGas(o.amount, !!o.custom);
    const cell = M.transform(gas, 'cell', o.volume, temperature);
    const entries = reusable ? [cell] : [gas, cell];
    if (o.water) entries.push(M.transform(cell, 'solution', o.water));
    const first = reusable ? prior : mol;
    return { parent: first?.id, entries };
  }
  function detail(r) {
    if (r.preparation)
      return (
        (r.preparation.owner ? r.preparation.owner + ' · ' : '') +
        (r.preparation.nuclide
          ? D.chemistry.Nu.symbol({ k: 'p', nuclide: r.preparation.nuclide }) + '⁺ 核 '
          : '粒子 ') +
        r.preparation.uid
      );
    if (r.live) return +(r.live.before.frame * 0.1 + 0.1).toFixed(1) + ' fs';
    if (r.kind === 'gas') return +(r.state.n * 1000).toFixed(5) + ' mmol';
    if (r.kind === 'solution') return r.state.water + ' kg 水';
    if (['cell', 'physics'].includes(r.kind))
      return (
        +r.state.volume.toFixed(4) +
        ' L · ' +
        +(r.state.temperature ?? D.gasConstants.T).toFixed(3) +
        ' K'
      );
    return '';
  }
  return { kinds, particle, placement, attach, gasRecords, detail };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveSamples;
