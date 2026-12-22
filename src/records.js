'use strict';
// Immutable snapshots. IndexedDB transactions commit each event with its inputs.
// Report IDs are independent of the 20-entry shortcut list in the report tab.
const ResearchLog = (() => {
  const dbName = 'world-lab.research.v1',
    data = new Map(),
    origin = new WeakMap();
  let db = null,
    failed = false,
    pending = 0;
  function notify() {
    document.dispatchEvent(new Event('research-state'));
  }
  function offline() {
    failed = true;
    const el = document.getElementById('save-status');
    if (el) el.textContent = '研究档案未能全部写入浏览器。关闭前请到「物质与数据」导出全部记录。';
    notify();
  }
  const ready = new Promise((resolve) => {
    try {
      const req = indexedDB.open(dbName, 1);
      req.onupgradeneeded = () => req.result.createObjectStore('snapshots', { keyPath: 'id' });
      req.onerror = req.onblocked = () => {
        offline();
        resolve();
      };
      req.onsuccess = () => {
        db = req.result;
        db.onversionchange = () => {
          db.close();
          offline();
        };
        const read = db.transaction('snapshots').objectStore('snapshots').getAll();
        read.onsuccess = () => {
          for (const r of read.result)
            if (r.version === 1 && !data.has(r.id)) {
              data.set(r.id, r);
              if (r.kind === 'run') origin.set(r.report, r.id);
            }
          resolve();
          notify();
        };
        read.onerror = () => {
          offline();
          resolve();
        };
      };
    } catch {
      offline();
      resolve();
    }
  });
  function persist(batch) {
    pending++;
    notify();
    ready.then(() => {
      if (!db) {
        pending--;
        offline();
        return;
      }
      try {
        const tx = db.transaction('snapshots', 'readwrite');
        const table = tx.objectStore('snapshots');
        tx.oncomplete = () => {
          pending--;
          notify();
        };
        tx.onabort = () => {
          pending--;
          offline();
        };
        for (const r of batch) table.add(r);
      } catch {
        pending--;
        offline();
      }
    });
  }
  let serial = 0;
  const all = () => [...data.values()].sort((a, b) => b.created - a.created || b.order - a.order);
  const get = (id) => data.get(id);
  const status = () =>
    failed
      ? '当前会话 · 请导出备份'
      : pending
        ? '正在保存…'
        : db
          ? '已保存在本机'
          : '读取本机记录…';
  function create(entry, parents = [], links = []) {
    const r = structuredClone({
      ...entry,
      version: 1,
      id: crypto.randomUUID(),
      created: Date.now(),
      order: ++serial,
      parents,
      links,
    });
    data.set(r.id, r);
    return r;
  }
  function save(entry, parents, links) {
    const r = create(entry, parents, links);
    persist([r]);
    return r;
  }
  function atomOf(a) {
    const original = get(a.originId);
    if (original?.kind !== 'atom') return null;
    const fingerprint = (parts) =>
      parts.map((p) => [
        p.k,
        p.x,
        p.y,
        p.z,
        p.a,
        p.vx ?? 0,
        p.vy ?? 0,
        p.vz ?? 0,
        p.ms ?? null,
        p.preparedBz ?? null,
      ]);
    return JSON.stringify(fingerprint(a.parts)) ===
      JSON.stringify(fingerprint(original.state.parts))
      ? original
      : null;
  }
  const parentsOf = (scene) =>
    scene.atoms
      ?.map(atomOf)
      .filter(Boolean)
      .map((r) => r.id) || [];
  function logAtom(objects, bzTesla, indices, parts) {
    const inputs = indices.map((i) => Materials.free(ParticlePhysics.initial(objects, i, bzTesla)));
    const result = Materials.atom(parts, inputs);
    const parents = inputs.map((r) => create(r));
    const atom = create(
      result,
      parents.map((r) => r.id),
    );
    persist([...parents, atom]);
    return atom.id;
  }
  function logRun(report, extra = null) {
    if (origin.has(report)) return get(origin.get(report));
    const episode = report.simulate ? WorldStudy.episode(report) : null;
    const r = save(
      { kind: 'run', name: report.workflow.name, report, episode, extra },
      parentsOf(report.workflow.scene),
      [extra?.modelId, extra?.forecastId].filter(Boolean),
    );
    origin.set(report, r.id);
    origin.set(r.report, r.id);
    return r;
  }
  function logMolecule(scene, prototype) {
    const same = JSON.stringify(scene);
    let record = all().find(
      (x) =>
        x.kind === 'run' &&
        x.report.simulate?.result === 'bound' &&
        x.report.reality &&
        JSON.stringify(x.report.workflow.scene) === same,
    );
    if (!record)
      record = logRun(WorkflowLab.run({ ...structuredClone(LabSpec.presets[0]), scene }));
    const atoms = scene.atoms.map(atomOf);
    const product = Materials.molecule(record.report, atoms, prototype);
    return save(product, parentsOf(scene), [record.id]).id;
  }
  function forecast(query, modelId) {
    return save(
      { kind: 'forecast', name: '初速 ' + query.speed + ' Å/fs · 分类预测', query },
      parentsOf(query.scene),
      [modelId],
    ).id;
  }
  function logStudy(model, current, prior, previousId, reports) {
    const links = new Set(previousId ? [previousId] : []);
    if (model.includeHistory) {
      const used = new Set(model.train.filter((p) => p.source === 'history').map((p) => p.speed));
      for (const report of reports) {
        const matches = WorldStudy.historyFor(model.scene, [report]).filter((r) =>
          used.has(r.speed),
        );
        if (!matches.length) continue;
        const old =
          origin.get(report) ||
          all().find(
            (x) =>
              x.kind === 'run' &&
              JSON.stringify(x.report.workflow) === JSON.stringify(report.workflow),
          )?.id;
        links.add(old || logRun(report).id);
        matches.forEach((r) => used.delete(r.speed));
      }
    }
    return save(
      {
        kind: 'study',
        name: '双氢结局 · ' + model.train.length + ' 个学习点',
        model,
        current,
        prior,
      },
      parentsOf(model.scene),
      [...links],
    ).id;
  }
  function lineage(id) {
    const visited = new Set(),
      result = [];
    function visit(key) {
      const row = get(key);
      if (!row || visited.has(key)) return;
      visited.add(key);
      [...row.parents, ...row.links].forEach(visit);
      result.push(row);
    }
    visit(id);
    return result;
  }
  function bundle(id) {
    return {
      format: 'world-lab/research-1',
      created: new Date().toISOString(),
      selection: id || null,
      catalogs: ['p', 'e'].map(ParticlePhysics.catalog),
      engine: WorkflowLab.engine,
      trajectoryModel: HydrogenWeights,
      records: id ? lineage(id) : all().reverse(),
    };
  }
  return {
    ready,
    get,
    save,
    all,
    logAtom,
    logRun,
    logMolecule,
    logStudy,
    forecast,
    status,
    lineage,
    bundle,
  };
})();
