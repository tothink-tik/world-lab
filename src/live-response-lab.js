'use strict';
// Ordinary, editable notebook pages. These contain nuclear initial
// conditions, a choice of response model and a field. No output frames.
const LiveResponseLab = (() => {
  const node = typeof module === 'object' && module.exports;
  const D = node ? require('./live-dynamics.js') : LiveDynamics;
  const N = node ? require('./live-notebook.js') : LiveNotebook;
  const checks = node ? require('./live-reference-checks.js') : LiveReferenceChecks;
  const Q = D.chemistry,
    M = Q.Motion,
    R = M.Response;
  const bohr = 0.529177210544;
  // Evaluation-only literature geometries. Sources, precision, orientation
  // and the conversion from mean / anisotropy are in docs/lab-0.31.md.
  // The solver, its fit and the field integrator never read this array.
  const external = Object.freeze([
    Object.freeze({
      id: 'hh',
      r: 1.0976,
      title: 'Hait 与 Head-Gordon',
      url: 'https://doi.org/10.18710/KLQVOK',
      parallel: 2.184,
      transverse: 1.506,
    }),
    Object.freeze({
      id: 'hr46',
      r: 1.10977844,
      title: 'Zhu 与 Xu · HR46',
      url: 'https://doi.org/10.1021/acs.jctc.3c00025.s001',
      parallel: 1.7513 + (2 * 0.7012) / 3,
      transverse: 1.7513 - 0.7012 / 3,
      tz: Object.freeze([2.2329583713, 1.5246354502]),
      qz: Object.freeze([2.2274014447, 1.5240797577]),
    }),
  ]);
  const dipoleReference = Object.freeze({ restricted: 0.6651 * 2.541746473, unrestricted: 1.4942 });
  const xyz = ['x', 'y', 'z'];
  const coords = (a) => xyz.map((k) => a[k]);
  const add = (a, b) => a.map((x, i) => x + b[i]);
  const sub = (a, b) => a.map((x, i) => x - b[i]);
  const mul = (a, f) => a.map((x) => x * f);
  const norm = (v) => Math.hypot(...v);
  const unit = (v) => {
    const r = norm(v);
    if (!(r > 1e-8)) throw Error('构型退化，先把重叠或共线原子移开');
    return mul(v, 1 / r);
  };
  const z = [0, 0, 1],
    x = [1, 0, 0];
  const paper = {
    r1: Math.hypot(0.8623, 0.6936),
    r2: Math.hypot(0.8623, 0.6936),
    angle: (360 * Math.atan2(0.8623, 0.6936)) / Math.PI,
  };
  const ch = (r1, r2, angle, u = x, v = z) => {
    const a = (angle * Math.PI) / 360;
    return [
      [0, 0, 0],
      mul(add(mul(u, Math.sin(a)), mul(v, Math.cos(a))), r1),
      mul(add(mul(u, -Math.sin(a)), mul(v, Math.cos(a))), r2),
    ];
  };
  const nn = (r, axis = x) => [-1, 1].map((s) => mul(axis, s * r * bohr * 0.5));
  const atCenter = (atoms, points, center) => {
    const mass = atoms.map((a) => Q.atomMass(a));
    const total = mass.reduce((s, m) => s + m, 0);
    const com = (ps) => xyz.map((_, j) => ps.reduce((s, p, i) => s + (p[j] * mass[i]) / total, 0));
    const shift = sub(center ?? com(atoms.map(coords)), com(points));
    for (const [i, a] of atoms.entries())
      xyz.forEach((k, j) => {
        a[k] = points[i][j] + shift[j];
      });
  };
  const initialField = [0.012, -0.004, 0.016];
  // Evaluation-only rows. Neither the response kernel nor the fitting
  // targets use these values. Source and precision: Lang et al., SI,
  // doi:10.5281/zenodo.22662189 (CC BY 4.0).
  function nitrogenReference(distance) {
    const sample = [
      [1.75, 9.82554, 0.00796],
      [2.07, 11.6419, 0.0117],
      [2.6, 14.8561, 0.04],
    ].find(([r]) => Math.abs(r - distance) < 1e-7);
    if (!sample) return null;
    return { bohr: sample[0], mean: sample[1] * bohr ** 3, k2: sample[2] * bohr ** 3 };
  }
  // Generalized force conjugate to opening the H-C-H angle by one
  // radian, at fixed C-H lengths and bisector. Both H move by half of
  // the angle. The centre-of-mass correction cancels for a neutral
  // molecule in a uniform field (sum of the three forces is zero).
  function bendForce(g, response) {
    if (g?.type !== 'ch2' || !Number.isFinite(g.angle) || g.angle < 1e-6 || g.angle > 179.999999)
      return null;
    const [c, h1, h2] = g.atoms.map(coords);
    const a = unit(sub(h1, c)),
      b = unit(sub(h2, c));
    const u = unit(sub(a, b)),
      v = unit(add(a, b));
    const half = (g.angle * Math.PI) / 360;
    return [1, 2].reduce((total, i) => {
      const force = response.forces[response.atoms.findIndex((atom) => atom.id === g.atoms[i].id)];
      const tangent = add(mul(u, (i === 1 ? 1 : -1) * Math.cos(half)), mul(v, -Math.sin(half)));
      return (
        total + 0.5 * (i === 1 ? g.r1 : g.r2) * tangent.reduce((s, x, j) => s + x * force[j], 0)
      );
    }, 0);
  }
  // Connect an existing specimen without changing its mechanics, spin
  // controls elsewhere in the notebook, orientation, velocities or IDs.
  function connect(w, ids, field = initialField, choice = 'legacy') {
    if (w.chem?.drive) throw Error('请先断开原有外场');
    const atoms = ids?.map((id) => D.byId(w, id));
    if (!atoms?.length || !atoms.every((a) => a && Q.isAtom(a)))
      throw Error('请选中完整的 CH₂ 或 N₂ 分子');
    const kinds = atoms.map((a) => a.k),
      key = kinds.slice().sort().join('');
    const links = (w.chem?.edges ?? [])
      .filter((e) => ids.includes(e.a) || ids.includes(e.b))
      .map((e) => e.a + '/' + e.b);
    const method = key === 'nn' ? 'diffuse' : 'cluster';
    const shape = R.flavour({ ids, kinds, method, spin: 1, links });
    if (shape === 'local' || links.length !== atoms.length - 1)
      throw Error('此入口需要已成键的 CH₂ 或 N₂。其他分子可从同位素页开启电子态分析。');
    const ref = atoms.map(coords);
    const selected = choice === 'current' ? R.law.options[shape][0] : choice;
    const basis = selected === 'legacy' ? {} : { curve: selected };
    const anchor = R.anchor({ ids, kinds, method, spin: 1, links, ...basis }, ref);
    M.configure(w, {
      ids,
      kinds,
      source: null,
      ref,
      q: atoms.map(() => 0),
      ...anchor,
      spin: 1,
      method,
      field,
      response: 'adiabatic-1',
      ...basis,
    });
  }
  function page(key, name, choice = 'legacy') {
    const nitrogen = key === 'nitrogen';
    if (!nitrogen && key !== 'methylene') throw Error('未知实时响应初态');
    const w = D.blank();
    const points = nitrogen ? nn(2.22) : ch(1.112, 1.078, 104);
    const kinds = nitrogen ? ['n', 'n'] : ['c', 'h', 'h'];
    Q.configure(
      w,
      nitrogen
        ? { drag: 0 }
        : {
            drag: 0,
            site: 'chh',
            stateAngle: 101.9444881347066,
            stateK: 4.854551892877284,
            umbrella: 0,
          },
    );
    for (const k of kinds) D.add(w, k, { x: 0, y: 0, z: 1.45 });
    const atoms = w.bodies;
    const center = [0, 0, 1.45];
    atCenter(atoms, points, center);
    for (const a of atoms) {
      // A small initial angular velocity. No kinematic driver afterwards.
      a.vx = 0.009 * (a.z - center[2]);
      a.vy = 0.003 * a.x;
      a.vz = -0.009 * a.x;
    }
    w.chem.edges = atoms.slice(1).map((a) => ({ a: atoms[0].id, b: a.id, since: 0 }));
    connect(
      w,
      atoms.map((a) => a.id),
      initialField,
      choice,
    );
    const title = nitrogen ? 'N₂ · 核间距与极化率' : 'CH₂ · 单重态偶极';
    const p = N.page(name ? name + ' · ' + title : title, w);
    p.rate = 1;
    p.structureTab = 'electron';
    p.macroStarter = key;
    p.level = 'atom';
    p.camera = {
      yaw: 0.27,
      pitch: 0.24,
      zoom: nitrogen ? 1.83 : 1.68,
      center: { x: 0, y: 0, z: 1.45 },
    };
    return p;
  }
  // Rebuild internal coordinates about the same centre of mass, preserving
  // the current lab orientation. This is a deliberate, zero-velocity
  // intervention, isolated on the timeline. An ordinary field edit never
  // changes any position or velocity.
  function geometry(w, d = w.chem?.drive) {
    if (!d || !M.bound(w, d)) return null;
    const type = R.flavour(d);
    if (type === 'local') return null;
    const ids = d.ids.slice();
    if (type === 'ch2') ids.unshift(ids.splice(d.kinds.indexOf('c'), 1)[0]);
    const atoms = ids.map((id) => D.byId(w, id)),
      [a, b, c] = atoms.map(coords);
    const r1 = norm(sub(b, a));
    if (type === 'n2') return { type, bohr: r1 / bohr, atoms };
    const r2 = norm(sub(c, a));
    const dot = sub(b, a).reduce((s, v, i) => s + v * (c[i] - a[i]), 0);
    const angle = (Math.acos(Math.min(1, Math.max(-1, dot / (r1 * r2)))) * 180) / Math.PI;
    return { type, r1, r2, angle, atoms };
  }
  function setGeometry(w, values, d = w.chem?.drive) {
    const old = geometry(w, d);
    if (!old) throw Error('请选中完整的单重态 CH₂ 或 N₂');
    if (old.atoms.some((a) => a.pin || a.held)) throw Error('请先解锁或松开原子');
    const check = (k, lo, hi) => {
      const v = Object.hasOwn(values, k) ? values[k] : old[k];
      if (!Number.isFinite(v) || v < lo || v > hi) throw Error('坐标超出可设置范围');
      return v;
    };
    const [a, b, c] = old.atoms.map(coords);
    const u = unit(sub(b, a));
    let next;
    if (old.type === 'n2') next = nn(check('bohr', 1.68, 2.67), u);
    else {
      const v = unit(sub(c, a));
      next = ch(
        check('r1', 1, 1.21),
        check('r2', 1, 1.21),
        check('angle', 90, 114),
        unit(sub(u, v)),
        unit(add(u, v)),
      );
    }
    atCenter(old.atoms, next);
    for (const a of old.atoms) a.vx = a.vy = a.vz = 0;
  }
  function profile(w, live) {
    const d = w.chem?.drive;
    if (!d || typeof live !== 'boolean') throw Error('没有已连接的外场');
    const copy = structuredClone(d);
    for (const arm of [copy, copy.partner].filter(Boolean)) {
      if (live) arm.response = 'adiabatic-1';
      else delete arm.response;
      arm.start = w.frame;
    }
    if (!M.valid(w, copy)) throw Error('当前构型无法启用所选电子响应');
    w.chem.drive = copy;
  }
  function align(w, direction) {
    const g = geometry(w),
      d = w.chem?.drive;
    if (g?.type !== 'n2' || d.target || !['parallel', 'transverse'].includes(direction))
      throw Error('仅支持单个已连接的 N₂ 分子');
    const n = unit(sub(coords(g.atoms[1]), coords(g.atoms[0])));
    // Preserve the requested direction exactly, including an oblique rotor.
    const ref = Math.abs(n[2]) < 0.8 ? z : x;
    const v =
      direction === 'parallel'
        ? n
        : unit(
            sub(
              ref,
              mul(
                n,
                ref.reduce((s, y, i) => s + y * n[i], 0),
              ),
            ),
          );
    M.retune(w, mul(v, Math.min(0.02, norm(d.field) || 0.02)));
  }
  function curve(w, value) {
    const d = w.chem?.drive;
    if (!d || d.target || !M.bound(w, d)) throw Error('请选择已连接的单个分子');
    const type = R.flavour(d);
    if (!['n2', 'ch2'].includes(type) || (value !== 'legacy' && !R.law.valid(type, value)))
      throw Error('参考方法不适用于当前分子');
    const copy = structuredClone(d);
    copy.response = 'adiabatic-1';
    if (value === 'legacy') delete copy.curve;
    else copy.curve = value;
    // Recompute only the frozen fallback for the *original* coordinates.
    // No edits to nuclear velocities, orientation or the phase origin.
    const p = R.anchor(copy, copy.ref);
    copy.tensor = p.tensor;
    copy.permanent = p.permanent;
    copy.q = M.effective(
      copy.ref,
      p.permanent,
      copy.ids.map(() => 0),
    );
    copy.start = w.frame;
    if (!M.valid(w, copy)) throw Error('参考方法与已有初态不兼容');
    w.chem.drive = copy;
  }
  const pairGap = (a, b) => norm(sub(a, b));
  const close = (a, b) => Math.abs(a - b) < 1e-7;
  function testInputs(type) {
    // The only writable values here are coordinates, never observables.
    if (type === 'ch2')
      return checks.ch2.map(({ key, r1, r2, angle }) => ({ key, geometry: { r1, r2, angle } }));
    if (type === 'n2')
      return checks.n2.map(({ r }) => ({ key: r.toFixed(3), geometry: { bohr: r } }));
    throw Error('未知分子');
  }
  // A link selects coordinates only. Neither an observed number nor a
  // precomputed trajectory is copied into a notebook. A WeakMap keeps
  // the one-time expansion out of the saved or imported experiment.
  const openings = new WeakMap();
  function point(type, key) {
    if (!key || !['n2', 'ch2'].includes(type)) return null;
    const input = testInputs(type).find((v) => v.key === key);
    if (input) return input;
    const source = type === 'n2' && external.find((v) => v.id === key);
    return source ? { key, geometry: { bohr: source.r / bohr } } : null;
  }
  function openPoint(page, key) {
    const w = page.edits?.[0]?.state;
    if (!w || w.frame !== 0 || page.frame !== 0 || page.end !== 0 || page.edits.length !== 1)
      return false;
    const item = point(geometry(w)?.type, key);
    if (!item) return false;
    setGeometry(w, item.geometry);
    page.running = false;
    openings.set(page, key);
    return true;
  }
  function takePoint(page) {
    const key = openings.get(page);
    openings.delete(page);
    return key;
  }
  // Evaluation-only data is kept out of the equation of motion. The same
  // pose, not a nearby equilibrium or rounded distance, is required here.
  function comparison(g) {
    if (!g) return null;
    if (g.type === 'n2') {
      if (!Number.isFinite(g.bohr) || g.bohr < 1.75 - 1e-10 || g.bohr > 2.6 + 1e-10) return null;
      const ref = checks.n2.find((p) => close(p.r, g.bohr));
      const out = {
        type: 'n2',
        reference: ref
          ? {
              r: ref.r,
              tz: [...ref.tz],
              qz: [...ref.qz],
              split: ref.split,
              core: [...ref.core],
              increment: [...ref.increment],
            }
          : null,
      };
      for (const mode of ['tz', 'qz', 'lang', 'limit', 'core', 'legacy']) {
        const p = R.nitrogen(g.bohr * bohr, mode === 'legacy' ? undefined : 'n2-' + mode);
        out[mode] = [p.parallel, p.transverse];
      }
      out.mean = nitrogenReference(g.bohr);
      // A difference of two models throughout the scan. Compare to the
      // actual held-out trace only at its three exact geometries.
      const trace = (v) => (v[0] + 2 * v[1]) / 3;
      out.meanGap = trace(out.core) - trace(out.limit);
      out.coreMeanError = out.mean ? trace(out.core) - out.mean.mean : null;
      // Recombine only where *both* the published trace and the
      // calculated anisotropy are held out. No fitted mean as a label.
      if (out.reference && out.mean) {
        const mean = out.mean.mean;
        out.reference.limit = [mean + (2 * ref.split) / 3, mean - ref.split / 3];
      }
      out.external = external.find((point) => close(point.r / bohr, g.bohr)) ?? null;
      // These extra calculations were performed after selecting the
      // response. Keep their residuals separate from the ten grid tests.
      if (out.external) {
        const control = checks.sources?.[out.external.id];
        if (control && close(control.bohr, g.bohr)) out.direct = structuredClone(control);
      }
      return out;
    }
    if (g.type !== 'ch2') return null;
    const s = R.law.spin(g.r1, g.r2, g.angle);
    if (!s) return null;
    const hi = Math.max(g.r1, g.r2),
      lo = Math.min(g.r1, g.r2);
    const ref = checks.ch2.find(
      (p) => close(hi, p.r1) && close(lo, p.r2) && close(g.angle, p.angle),
    );
    const reference = ref
      ? {
          key: ref.key,
          ...(ref.core ? { core: [...ref.core] } : {}),
          ...Object.fromEntries(
            ['r', 'u', 'sr', 'su', 'tz'].map((k) => [
              k,
              [ref[k][0], g.r1 < g.r2 ? -ref[k][1] : ref[k][1]],
            ]),
          ),
        }
      : null;
    return {
      type: 'ch2',
      ...s,
      reference,
      rawGap: pairGap(s.r, s.u),
      coreGap: pairGap(s.cr, s.cu),
      pureGap: pairGap(s.sr, s.su),
      calibratedGap: pairGap(s.mr, s.mu),
    };
  }
  function scanColumns(g, value) {
    if (!value) return {};
    const m = comparison(g);
    const record = { response_curve: value };
    if (g.type === 'n2') {
      const split = m?.reference?.split;
      record.core_minus_lang_fit_A3 = m?.meanGap ?? '';
      record.core_minus_lang_check_A3 = m?.coreMeanError ?? '';
      record.limit_split_check_A3 = split ?? '';
      record.limit_split_error_A3 = split == null ? '' : m.limit[0] - m.limit[1] - split;
      for (const k of ['tz', 'qz', 'lang', 'limit', 'core', 'legacy']) {
        const label = m?.reference?.[k];
        for (const [i, prefix] of ['parallel', 'transverse'].entries()) {
          const pred = m?.[k]?.[i];
          record[k + '_' + prefix + '_A3'] = pred ?? '';
          if (k === 'tz' || k === 'qz' || k === 'limit' || k === 'core') {
            record[k + '_check_' + prefix + '_A3'] = label?.[i] ?? '';
            record[k + '_error_' + prefix + '_A3'] = label ? pred - label[i] : '';
          }
        }
      }
    } else {
      for (const k of ['r', 'u', 'sr', 'su', 'mr', 'mu', 'cr', 'cu']) {
        record[k + '_bisector_D'] = m?.[k]?.[0] ?? '';
        record[k + '_lateral_D'] = m?.[k]?.[1] ?? '';
      }
      record.uhf_seed_s2 = m?.s2 ?? '';
      record.raw_gap_D = m?.rawGap ?? '';
      record.core_gap_D = m?.coreGap ?? '';
      record.singlet_gap_D = m?.pureGap ?? '';
      record.transfer_gap_D = m?.calibratedGap ?? '';
    }
    return record;
  }
  // Frozen-coordinate interventions on a private copy. No trajectory or
  // camera edits are made. Keep the actual lab axis and current field.
  // Fixed geometry path and fixed instantaneous field. Integrate only
  // the generalized external force, independently of the energy column.
  // Composite Simpson on even endpoints; integrate a local quadratic
  // over the remaining half-panel at odd endpoints.
  function auditWork(rows) {
    const n = rows[0].model === 'n2';
    const q = rows.map((r) => (n ? r.radial_force_eV_A : r.bend_torque_eV_rad));
    const step = n ? 0.01 * bohr : (0.2 * Math.PI) / 180;
    let pairs = 0;
    for (const [i, t] of rows.entries()) {
      let partial = 0;
      if (i && i % 2 === 0) pairs += (step * (q[i - 2] + 4 * q[i - 1] + q[i])) / 3;
      if (i % 2)
        partial =
          (step * (i === 1 ? 5 * q[0] + 8 * q[1] - q[2] : -q[i - 2] + 8 * q[i - 1] + 5 * q[i])) /
          12;
      t.field_work_eV = pairs + partial;
      t.field_energy_drop_eV = rows[0].energy_eV - t.energy_eV;
      t.field_work_residual_eV = t.field_work_eV - t.field_energy_drop_eV;
    }
  }
  function sweep(w) {
    const d = w.chem?.drive;
    if (!d?.response || d.target || !geometry(w)) throw Error('请先开启当前分子的实时响应');
    const copy = structuredClone(w),
      g = geometry(copy);
    for (const atom of g.atoms) {
      atom.pin = false;
      atom.held = false;
    }
    const points = g.type === 'n2' ? 86 : 61;
    const field = M.signal(d, w.frame)?.field ?? d.field;
    const rows = [];
    for (let j = 0; j < points; j++) {
      const value = g.type === 'n2' ? (175 + j) / 100 : (480 + j) / 5;
      setGeometry(copy, g.type === 'n2' ? { bohr: value } : { angle: value });
      const r = M.evaluate(copy),
        e = r.electronic,
        s = e.surface;
      const reference = g.type === 'n2' ? nitrogenReference(value) : null;
      const vectors = (name, v) =>
        Object.fromEntries(xyz.map((k, i) => [name + '_' + k + '_D', v[i]]));
      rows.push({
        frame: w.frame,
        step: j,
        model: g.type,
        ...(g.type === 'n2'
          ? {
              R_bohr: value,
              R_A: value * bohr,
              parallel_A3: s.parallel,
              transverse_A3: s.transverse,
              derivative_A2: s.derivative,
              d_parallel_A2: s.dParallel,
              d_transverse_A2: s.dTransverse,
              in_training_range: +s.insideTrainingRange,
              reference_A3: reference?.mean ?? '',
              k2_A3: reference?.k2 ?? '',
              error_A3: reference ? e.tensorMean - reference.mean : '',
              radial_force_eV_A: s.radial,
            }
          : {
              angle_deg: value,
              r1_A: g.r1,
              r2_A: g.r2,
              bend_torque_eV_rad: bendForce(geometry(copy), r),
            }),
        field_x_V_A: field[0],
        field_y_V_A: field[1],
        field_z_V_A: field[2],
        permanent_D: norm(r.permanent),
        induced_D: norm(r.induced),
        alpha_A3: e.tensorMean,
        ...vectors('permanent', r.permanent),
        ...vectors('induced', r.induced),
        ...Object.fromEntries(
          xyz.flatMap((a, i) => xyz.map((b, j) => ['alpha_' + a + b + '_A3', e.tensor[i][j]])),
        ),
        energy_eV: r.energy,
        peak_force_eV_A: r.peak,
        gap_eV: e.gap,
        in_domain: +s.within,
        ...scanColumns(geometry(copy), d.curve),
      });
    }
    if (d.curve) auditWork(rows);
    return rows;
  }
  function sweepCSV(rows) {
    const keys = Object.keys(rows[0]);
    return [keys.join(','), ...rows.map((r) => keys.map((k) => r[k]).join(','))].join('\n') + '\n';
  }
  return {
    page,
    external,
    dipoleReference,
    bohr,
    curve,
    align,
    comparison,
    testInputs,
    point,
    openPoint,
    takePoint,
    scanColumns,
    geometry,
    setGeometry,
    profile,
    paper,
    connect,
    initialField,
    sweep,
    sweepCSV,
    nitrogenReference,
    bendForce,
  };
})();
if (typeof module === 'object' && module.exports) module.exports = LiveResponseLab;
