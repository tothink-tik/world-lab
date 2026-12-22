'use strict';
const ParticleUI = (() => {
  const P = ParticlePhysics,
    $ = (id) => document.getElementById(id);
  const dialog = $('particle-atlas'),
    body = $('pt-body'),
    search = $('pt-search'),
    group = $('pt-group');
  const catalogs = ['e', 'p'].map(P.catalog);
  const groups = [
    '质量与电荷',
    '身份与量子数',
    '磁性',
    '长度与结构',
    '相互作用与响应',
    '稳定性与实验界限',
    '粒子与反粒子',
    '相对测量',
    '介质中的测量',
  ];
  let current = null,
    selection = 'both',
    experiment = null;
  const node = (tag, text, style) => {
    const n = document.createElement(tag);
    if (text != null) n.textContent = text;
    if (style) n.className = style;
    return n;
  };
  const format = (n, unit = '') => {
    if (n == null) return '—';
    if (typeof n === 'string') return n + (unit ? ' ' + unit : '');
    const [base, ex] = String(n).split('e');
    const exp =
      ex == null
        ? ''
        : ' × 10' +
          [...String(Number(ex))].map((x) => '⁰¹²³⁴⁵⁶⁷⁸⁹⁻'['0123456789-'.indexOf(x)]).join('');
    return base.replace('-', '−') + exp + (unit ? ' ' + unit : '');
  };
  const compact = (v, unit = '') => (v == null ? '—' : format(Number(v.toPrecision(5)), unit));
  const vector = (a, scale, unit) =>
    a ? `(${[a.x, a.y, a.z].map((x) => compact(x * scale)).join(', ')}) ${unit}` : '—';
  function link(id) {
    const [label, url] = P.sources[id],
      a = node('a', label + ' ↗');
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }
  function pair(label, data) {
    const row = node('div', null, 'pt-metric');
    row.append(node('span', label), node('b', data));
    return row;
  }
  function update(objects, index, bz, skip) {
    const o = objects[index],
      free = o?.k === 'e' || o?.k === 'p';
    const h = $('h-reference');
    $('particle-card').hidden = !free;
    h.hidden = o?.k !== 'h';
    current = free ? P.observe(objects, index, bz) : null;
    experiment = free ? { objects, index, bz } : null;
    if (!h.hidden) {
      const { ionizationEv, referenceEv, deltaEv, bohrAngstrom } = P.hydrogen();
      h.replaceChildren(
        node('strong', 'H · 基态对照'),
        pair('修正玻尔半径', compact(bohrAngstrom, 'Å')),
        pair('约化质量近似', ionizationEv.toFixed(8) + ' eV'),
        pair('实测电离能', referenceEv.toFixed(8) + ' eV'),
        pair('计算 − 实测', compact(deltaEv * 1000, 'meV')),
        node('small', '以电子和质子静止质量估算孤立氢原子。未计相对论、辐射及核尺寸等修正。'),
        link('hydrogen'),
      );
      if (o.parts?.[0]?.preparedBz != null)
        h.append(pair('制备磁场 Bᶻ', compact(o.parts[0].preparedBz, 'T')));
      for (const part of o.parts || []) {
        const ms = part.ms == null ? '未指定' : part.ms > 0 ? '+½ ℏ' : '−½ ℏ';
        h.append(pair(P.catalog(part.k).symbol + ' · 制备自旋', ms));
      }
    }
    if (!free) return;
    const c = P.catalog(o.k),
      d = current;
    $('pt-name').textContent = c.name + ' ' + c.symbol;
    $('particle-details').textContent = `全部性质 · ${c.properties.length}`;
    $('pt-base').textContent =
      `${o.k === 'e' ? '−' : '+'}1 e　·　${compact(P.value(o.k, 'massKg'), 'kg')}　·　s = ½`;
    const spin = $('particle-spin'),
      field = $('particle-field');
    spin.value = o.ms == null ? '' : String(o.ms);
    spin.disabled = !!o.locked;
    if (field !== skip) field.value = String(bz);
    $('pt-live').replaceChildren(
      pair('动能', compact(d.kineticEv, 'eV')),
      pair('德布罗意波长', d.wavelengthM == null ? '静止' : compact(d.wavelengthM * 1e10, 'Å')),
      pair('库仑势能', compact(d.potentialEv, 'eV')),
      pair('合力大小', d.forceNormN == null ? '—' : compact(d.forceNormN * 1e9, 'nN')),
      pair('自旋磁能', d.zeemanEv == null ? '未指定' : compact(d.zeemanEv * 1e6, 'μeV')),
    );
    $('pt-note').textContent = d.overlap
      ? '位置重合，点电荷模型在此处无定义。'
      : `瞬时值 · ${d.coupled} 个相互作用，${d.isolated} 个被隔离`;
  }
  function stateCard(d) {
    const section = node('details', null, 'pt-state');
    section.open = true;
    section.append(node('summary', '实验台 · ' + P.catalog(d.kind).name + '当前状态'));
    const rows = node('div');
    rows.append(
      pair('位置', vector(d.positionAngstrom, 1, 'Å')),
      pair('速度', vector(d.velocityMps, 1, 'm/s')),
      pair('动量', vector(d.momentumKgMps, 1, 'kg·m/s')),
      pair('动能', compact(d.kineticEv, 'eV')),
      pair(
        '德布罗意波长',
        d.wavelengthM == null ? '静止，无有限值' : compact(d.wavelengthM * 1e10, 'Å'),
      ),
      pair('库仑势能', compact(d.potentialEv, 'eV')),
      pair('库仑力', vector(d.electricForceN, 1e9, 'nN')),
      pair('磁场力', vector(d.magneticForceN, 1e9, 'nN')),
      pair('磁场 Bᶻ', compact(d.bzTesla, 'T')),
      pair('自旋投影', d.ms == null ? '未指定' : format(d.ms, 'ℏ')),
      pair('磁矩投影', compact(d.momentZJPerT, 'J/T')),
      pair('自旋磁能', compact(d.zeemanEv, 'eV')),
      pair('两自旋态能量差', compact(d.splittingEv * 1e6, 'μeV')),
      pair('拉莫尔频率', compact(d.larmorMHz, 'MHz')),
    );
    section.append(
      rows,
      node(
        'small',
        d.overlap
          ? '位置重合，库仑力与势能无定义。'
          : '自由点电荷的瞬时估算，隔离平面切断跨面作用。磁场沿 Z 轴，采用弱场近似。',
      ),
    );
    return section;
  }
  function result(row) {
    const box = node('div', null, 'pt-value');
    if (!row) {
      box.append(node('small', '未列此项'));
      return box;
    }
    const s = row.relation === '=' ? '' : row.relation + ' ';
    box.append(node('b', s + format(row.value, row.unit)));
    if (row.uncertainty !== null)
      box.append(
        node(
          'small',
          row.uncertainty === 0 ? '模型采用精确值' : '± ' + format(row.uncertainty, row.unit),
        ),
      );
    if (row.confidence) box.append(node('small', '置信水平 ' + 100 * row.confidence + '%'));
    if (row.note) box.append(node('small', row.note));
    box.append(link(row.source));
    return box;
  }
  const included = () => catalogs.filter((c) => selection === 'both' || c.kind === selection);
  function paint() {
    const filter = search.value.trim().toLowerCase(),
      active = included(),
      both = active.length === 2;
    $('pt-log').hidden = !current || !active.some((c) => c.kind === current.kind);
    body.replaceChildren();
    body.classList.toggle('comparing', both);
    for (const b of dialog.querySelectorAll('[data-species]'))
      b.setAttribute('aria-pressed', String(b.dataset.species === selection));
    if (current && active.some((c) => c.kind === current.kind) && !filter && !group.value)
      body.append(stateCard(current));
    const head = node('div', null, 'pt-line pt-head');
    head.append(node('span', '物理量'));
    for (const c of active) head.append(node('strong', c.name + ' ' + c.symbol));
    body.append(head);
    let n = 0;
    for (const category of groups) {
      if (group.value && group.value !== category) continue;
      const maps = active.map(
        (c) =>
          new Map(c.properties.filter((row) => row.group === category).map((r) => [r.code, r])),
      );
      const codes = new Set(maps.flatMap((m) => [...m.keys()]));
      let start = true;
      for (const k of codes) {
        const rows = maps.map((m) => m.get(k)),
          present = rows.filter(Boolean);
        if (
          filter &&
          !present.some((r) =>
            [k, r.label, r.unit, r.value, r.note, r.group, P.sources[r.source][0]]
              .join(' ')
              .toLowerCase()
              .includes(filter),
          )
        )
          continue;
        if (start) {
          body.append(node('h3', category));
          start = false;
        }
        const item = node('div', null, 'pt-line pt-item');
        item.append(node('span', present[0].label));
        rows.forEach((r) => item.append(result(r)));
        body.append(item);
        n += present.length;
      }
    }
    if (!n) body.append(node('p', '没有匹配的条目。请切换分类或更换关键词。'));
    $('pt-count').textContent =
      `${n} 条记录　·　CODATA 2022 / PDG 2026 等　·　导出包含所选粒子的全部分类`;
    body.scrollTop = 0;
  }
  function open(k) {
    $('pt-log').textContent = '保存观测';
    $('pt-log').disabled = false;
    selection = k;
    search.value = '';
    group.value = '';
    paint();
    dialog.showModal();
    body.scrollTop = 0;
  }
  group.add(new Option('全部分类', ''));
  for (const g of groups) group.add(new Option(g, g));
  group.onchange = search.oninput = paint;
  for (const b of dialog.querySelectorAll('[data-species]'))
    b.onclick = () => {
      selection = b.dataset.species;
      paint();
    };
  $('pt-inquiry').onclick = () => {
    const k = selection === 'both' ? current?.kind || 'e' : selection;
    dialog.close();
    document.dispatchEvent(new CustomEvent('investigate', { detail: { particle: k } }));
  };
  $('pt-close').onclick = () => dialog.close();
  $('open-particles').onclick = () => open('both');
  $('particle-details').onclick = () => open(current.kind);
  $('pt-log').onclick = () => {
    const { objects, index, bz } = experiment;
    ResearchLog.save(Materials.free(P.initial(objects, index, bz)));
    $('pt-log').disabled = true;
    $('pt-log').textContent = '已记录';
  };
  $('pt-save').onclick = () => {
    const data = {
      version: P.version,
      catalogs: included(),
      hydrogen: P.hydrogen(),
      hydrogenSource: P.sources.hydrogen[1],
    };
    if (current && data.catalogs.some((c) => c.kind === current.kind)) {
      const { objects, index, bz } = experiment;
      data.initial = P.initial(objects, index, bz);
      data.units = { position: 'Å', velocity: 'Å/fs', ms: 'ℏ', angle: '°' };
      data.observation = current;
    }
    const a = document.createElement('a'),
      url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
      );
    a.href = url;
    a.download = `world-lab.particles-${selection}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return { update };
})();
