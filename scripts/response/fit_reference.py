"""Independent spin starts and matched polarizability tensors for World Lab.

Use --samples DIR to import completed PySCF jobs. Without --samples this
reads only the committed numerical ledgers. The prediction module has no
access to the held-out measurements, which live in a separate UI file.
"""

import argparse
import json
import math
from pathlib import Path

import check_core
import fit
import numpy as np
from grid import EXTRA, SOURCE_BOHR, TEST

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
LEDGER = HERE / 'reference-fields.json'
NEW_N = [1810, 1920, 2040, 2160, 2290, 2410, 2550]
HOLD_N = [1750, 2070, 2600]
C_NODES = fit.TRAIN_C + fit.HOLD_C
C_TRAIN = fit.TRAIN_C + list(EXTRA)
C_HOLD = fit.HOLD_C + list(TEST)
C_ALL = C_TRAIN + C_HOLD


def coords(k, old):
    return old[k]['geometry'] if k in old else list(EXTRA.get(k, TEST.get(k)))


N_NODES = fit.TRAIN_N + HOLD_N
BOHR = 0.529177210544
D = fit.DEBYE


def load(path):
    return json.loads(path.read_text('utf8'))


def collect(directory, old):
    def get(file, key, basis, level):
        data = load(directory / file)
        if key in SOURCE_BOHR:
            geometry = SOURCE_BOHR[key]
        else:
            geometry = int(key[1:]) / 1000 if key.startswith('n') else coords(key, old)
        if (
            data['key'] != key
            or data['geometry'] != geometry
            or data['step'] != fit.STEP
            or data['basis'] != basis
            or (level and data['level'] != level)
        ):
            raise ValueError(f'Incompatible job {file}')
        return data

    out = {
        'step': fit.STEP,
        'spin': {},
        'direction': {},
        'sources': {},
        'center': check_core.collect(directory, 'g00'),
        'shape': {k: check_core.collect(directory, k) for k in check_core.CORE_SHAPE},
    }
    for k in C_NODES:
        singlet = get(f'{k}-aug-cc-pvdz-0.001-singlet.json', k, 'aug-cc-pvdz', None)
        entry = {'geometry': coords(k, old), 'pure': singlet['fields']}
        if 'Ducc' not in old[k]:
            entry['broken'] = get(f'{k}-aug-cc-pvdz-0.001-ucc.json', k, 'aug-cc-pvdz', 'ucc')[
                'energies'
            ]
        out['spin'][k] = entry
    for k in list(EXTRA) + list(TEST):
        entry = {'geometry': coords(k, old)}
        for job, level in [('pure', None), ('broken', 'ucc'), ('restricted', 'cc'), ('tz', 'cc')]:
            if job == 'tz' and k not in TEST:
                continue
            row = get(f'{k}-{job}.json', k, 'aug-cc-pvtz' if job == 'tz' else 'aug-cc-pvdz', level)
            if level:
                require(row['fit'] == (job == 'tz'), f'{k} basis')
            entry[job] = row['fields' if job == 'pure' else 'energies']
        out['spin'][k] = entry
    for n in N_NODES + NEW_N + list(SOURCE_BOHR):
        direct = n in SOURCE_BOHR
        key = n if direct else f'n{n}'
        distance = SOURCE_BOHR[n] if direct else n / 1000
        entry = {}
        levels = [('q', 'cc'), ('q', 'mp2'), ('5', 'mp2')]
        if direct or n in NEW_N:
            levels += [('t', 'cc'), ('t', 'mp2')]
        for basis, method in levels:
            b = f'aug-cc-pv{basis}z'
            row = get(f'{key}-{b}-0.001-{method}-df.json', key, b, method)
            if not row['fit'] or row['tensor']:
                raise ValueError('Unexpected density fitting or tensor option')
            entry[basis + method] = row['energies']
        cv = load(directory / f'{key}-core-mp2.json')
        require(
            cv['bohr'] == distance
            and cv['key'] == key
            and cv['step'] == fit.STEP
            and cv['basis'] == 'aug-cc-pwcvtz'
            and cv['frozen'] == 2,
            key + ' incompatible core increment',
        )
        entry['cv'] = cv['energies']
        if direct:
            out['sources'][key] = {'bohr': distance, 'fields': entry}
        else:
            out['direction'][key] = entry
    return out


def require(ok, name):
    if not ok:
        raise ValueError(name)


def validate(data, old):
    # Reject partial, nonfinite, or collapsed jobs before replacing any files.
    json.dumps(data, allow_nan=False)
    require(
        set(data) == {'step', 'spin', 'direction', 'center', 'shape', 'sources'},
        'Unexpected ledger',
    )
    check_core.compute(data['center'], 'g00', coords('g00', old))
    require(set(data['shape']) == set(check_core.CORE_SHAPE), 'Incomplete core response')
    for k in check_core.CORE_SHAPE:
        check_core.compute(data['shape'][k], k, coords(k, old))
    require(data['step'] == fit.STEP, 'Wrong finite-field step')
    require(set(data['spin']) == set(C_ALL), 'Missing CH2 samples')
    require(set(data['direction']) == {f'n{i}' for i in N_NODES + NEW_N}, 'Missing N2 samples')
    for key in C_ALL:
        d = data['spin'][key]
        desired = {'pure', 'geometry'}
        require(d['geometry'] == coords(key, old), key + ' inconsistent nuclear coordinates')
        if 'Ducc' not in old.get(key, {}):
            desired.add('broken')
        if key not in old:
            desired.add('restricted')
        if key in TEST:
            desired.add('tz')
        require(set(d) == desired, key)
        bs = d.get('broken', old.get(key, {}).get('Ducc'))
        directions = {'+z', '-z'} | ({'+x', '-x'} if coords(key, old)[2] else set())
        for gen in desired - {'pure', 'geometry'}:
            require(set(d[gen]) == directions, key + ' stencil')
            require(all(v['ccsdt'] < v['hf'] < 0 for v in d[gen].values()), key + ' invalid energy')
        require(set(bs) == set(d['pure']) == directions, key + ' incomplete field')
        for direction in directions:
            pair = d['pure'][direction]
            require(pair['startGap'] > 0.01 and bs[direction]['referenceS2'] > 0.1, key + ' seeds')
            require(pair['rhf']['initialS2'] == 0 and pair['uno']['initialS2'] > 0.1, key + ' spin')
            for branch in ['rhf', 'uno']:
                item = pair[branch]
                require(
                    abs(item['finalS2']) < 1e-7 and item['nevpt2'] < item['casscf'] < 0,
                    key + ' wrong state',
                )
                require(2 >= item['frontier'][0] > item['frontier'][1] >= 0, key + ' occupations')
            require(
                abs(pair['rhf']['casscf'] - pair['uno']['casscf']) < 1e-8, key + ' different root'
            )
    require(set(data['sources']) == set(SOURCE_BOHR), 'Missing independent source calculations')
    for n in N_NODES + NEW_N + list(SOURCE_BOHR):
        if n in SOURCE_BOHR:
            item = data['sources'][n]
            require(
                item['bohr'] == SOURCE_BOHR[n] and set(item) == {'bohr', 'fields'},
                'Source distance',
            )
            row = item['fields']
        else:
            row = data['direction'][f'n{n}']
        expected = {'qcc', 'qmp2', '5mp2', 'cv'}
        if n in NEW_N or n in SOURCE_BOHR:
            expected.update(['tcc', 'tmp2'])
        require(set(row) == expected, 'N2 basis')
        for k, r in row.items():
            if k == 'cv':
                require(set(r) == {'00', '+x', '-x', '+z', '-z', '2x', '2z'}, f'n{n} core stencil')
                for e in r.values():
                    require(
                        set(e) == {'ae', 'fc', 'hf'}
                        and e['hf'] < -100
                        and -1 < e['ae'] < e['fc'] < 0,
                        f'n{n} core correlation energy',
                    )
                for axis in 'xz':
                    plus, minus = r['+' + axis], r['-' + axis]
                    for term in ['hf', 'ae', 'fc']:
                        require(abs(plus[term] - minus[term]) < 1e-9, f'n{n} core inversion')
                difference = np.abs(core_increments(r) - core_increments(r, double=True))
                require(np.max(difference) < 1e-4, f'n{n} unstable core field step')
                continue
            require(set(r) == {'00', '+z', '+x'}, f'n{n} incomplete field')
            for e in r.values():
                require(e['ccsdt' if k.endswith('cc') else 'mp2'] < e['hf'] < 0, f'n{n} energy')


def dipole(fields, method='ccsdt', branch=None):
    def value(direction):
        row = fields[direction]
        return (row[branch] if branch else row)[method]

    return np.array(
        [
            (value('-' + k) - value('+' + k)) * D / (2 * fit.STEP) if '+' + k in fields else 0.0
            for k in 'zx'
        ]
    )


def spin_sample(key, old, new):
    row = old.get(key, {})
    group = new['spin'][key]
    raw = group.get('broken', row.get('Ducc'))
    pure = group['pure']
    # Average the two opposite axial perturbations. The result describes
    # the reference determinant, not the S² of a coupled-cluster wavefunction.
    u = [raw[s]['referenceS2'] for s in ('+z', '-z')]
    return dict(
        r=dipole(row.get('Dcc', group.get('restricted'))),
        u=dipole(raw),
        sr=dipole(pure, 'casscf', 'rhf'),
        su=dipole(pure, 'casscf', 'uno'),
        nevr=dipole(pure, 'nevpt2', 'rhf'),
        nevu=dipole(pure, 'nevpt2', 'uno'),
        s2=float(np.mean(u)),
        tz=dipole(row.get('Tfcc', group.get('tz'))) if key not in EXTRA else None,
        maxS2=max(abs(f[k]['finalS2']) for f in pure.values() for k in ['rhf', 'uno']),
    )


# Tensor-product polynomial, constrained by reflection through the bisector.
# (mean stretch, bend, half-difference). z -> -z when the H labels swap.
def powers(total):
    return [(i, n - i) for n in range(total + 1) for i in range(n + 1) if max(i, n - i) <= 4]


EVEN = [(i, j, z) for z, n in [(0, 5), (2, 2), (4, 1)] for i, j in powers(n)]
ODD = [(i, j, z) for z, n in [(1, 2), (3, 1)] for i, j in powers(n)]
TRANSFER = [[(i, j, 0) for i, j in powers(2)] + [(0, 0, 2)], [(0, 0, 1), (1, 0, 1), (0, 1, 1)]]


def weights(geo, terms):
    r, angle, delta = geo
    x, y, z = (r - 1.105) / 0.045, (angle - 102) / 6, delta / 0.035
    return [x**i * y**j * z**k for i, j, k in terms]


def lsq(x, y):
    c, _, rank, _ = np.linalg.lstsq(x, y, rcond=None)
    require(rank == len(x[0]), 'Singular basis')
    return c.tolist()


def ch_model(old, new, shift):
    require(set(C_TRAIN).isdisjoint(C_HOLD), 'CH2 data leak')
    sam = [spin_sample(k, old, new) for k in C_TRAIN]
    even, odd = [[weights(coords(k, old), terms) for k in C_TRAIN] for terms in [EVEN, ODD]]

    def fit_grid(field):
        return [lsq(v, [s[field][i] for s in sam]) for i, v in enumerate((even, odd))]

    coeff = {k: fit_grid(k) for k in ('r', 'u', 'sr', 'su')}
    coeff['s2'] = lsq(even, [s['s2'] for s in sam])
    # One common low-order transfer. The restricted seed trains the offset.
    # The independent unrestricted start is never replaced or averaged.
    change = np.array([s['tz'] - s['sr'] for s in sam[: len(fit.TRAIN_C)]])
    coeff['transfer'] = [
        lsq([weights(coords(k, old), terms) for k in fit.TRAIN_C], change[:, i])
        for i, terms in enumerate(TRANSFER)
    ]
    coeff['shift'] = shift
    # Keep the two spin-reference conventions distinct. These shifts
    # describe basis/core sensitivity, not a spin purification. Only the
    # bisector is nonzero at the symmetric training geometry g00.
    anchor = check_core.estimates(new['center'], 'g00', coords('g00', old))
    center = sam[C_TRAIN.index('g00')]
    coeff['offset'] = {k: float(anchor[k] - center[k][0]) for k in ['r', 'u']}
    # Axis-aligned training displacements. Use a local quadratic in the
    # mean stretch and bend, with no cross or antisymmetric correction.
    axis = check_core.CORE_SHAPE
    require(list(axis) == fit.TRAIN_C[1:5], 'The core axes and calibration data diverged')
    extrapolated = {i: check_core.estimates(new['shape'][i], i, coords(i, old)) for i in axis}
    coeff['shape'] = {}
    for k in ['r', 'u']:
        low, high, bent, open_ = [
            float(extrapolated[i][k] - sam[C_TRAIN.index(i)][k][0]) - coeff['offset'][k]
            for i in axis
        ]
        coeff['shape'][k] = [
            (high - low) / 2,
            (open_ - bent) / 2,
            (high + low) / 2,
            (open_ + bent) / 2,
        ]
    return dict(even=EVEN, odd=ODD, correction=TRANSFER, **coeff)


def ch_eval(c, geo):
    a, b = weights(geo, EVEN), weights(geo, ODD)
    out = {k: np.array([np.dot(a, c[k][0]), np.dot(b, c[k][1])]) for k in ('r', 'u', 'sr', 'su')}
    transfer = np.array(
        [np.dot(weights(geo, terms), c['transfer'][i]) for i, terms in enumerate(TRANSFER)]
    )
    out['mr'] = out['sr'] + transfer + [c['shift'], 0.0]
    out['mu'] = out['su'] + transfer + [c['shift'], 0.0]
    x, y, xx, yy = weights(geo, [(1, 0, 0), (0, 1, 0), (2, 0, 0), (0, 2, 0)])
    for k in ['r', 'u']:
        change = c['offset'][k] + np.dot(c['shape'][k], [x, y, xx, yy])
        out['c' + k] = out[k] + [change, 0.0]
    out['s2'] = np.dot(a, c['s2'])
    return out


def components(fields, method='ccsdt'):
    # The two equivalent transverse axes and +/- fields follow by symmetry.
    return np.array(
        [
            2 * (fields['00'][method] - fields['+' + axis][method]) * BOHR**3 / fit.STEP**2
            for axis in 'zx'
        ]
    )


def pair(n, old, new, basis):
    k = f'n{n}'
    if basis == 't':
        return components(old[k]['Tfcc'] if n in N_NODES else new['direction'][k]['tcc'])
    return components(new['direction'][k]['qcc'])


def axisfit(r, yy):
    # Per-axis leave-one-out on *training* distances. Symmetric linear
    # rotor tensor implies alpha_perp is repeated in the trace.
    x = (np.array(r) - 2175) / 425

    def axis(y):
        def score(order):
            gaps = []
            for i in range(len(x)):
                c = fit.polynomial(np.delete(x, i), np.delete(y, i), order)
                gaps.append(np.polynomial.polynomial.polyval(x[i], c) - y[i])
            return float(np.mean(np.square(gaps)) ** 0.5)

        scores = {j: score(j) for j in range(2, 6)}
        degree = min(scores, key=scores.get)
        return fit.polynomial(x, y, degree).tolist(), scores

    result = [axis(col) for col in yy.T]
    return [p[0] for p in result], [p[1] for p in result]


def n_model(old, new, basis):
    rr = fit.TRAIN_N
    require(len(rr) == 8 and not set(rr).intersection(HOLD_N + NEW_N), 'N2 leakage')
    y = np.array([pair(r, old, new, basis) for r in rr])
    coeff, scores = axisfit(rr, y)
    print('Direction CV', basis, [len(c) - 1 for c in coeff], scores)
    return coeff


def n_eval(c, n):
    return np.array([np.polynomial.polynomial.polyval((n - 2175) / 425, v) for v in c])


def composite(n, old, new):
    """Finite-basis sensitivity diagnostic, not an experimental tensor.

    Separate HF, MP2 correlation, and post-MP2 increments before doing
    the X^-3 extrapolations. Every term uses our frozen-core finite fields.
    Only the *difference* is passed to the Lang-mean response.
    """
    key = f'n{n}'
    d = new['direction'][key]
    return extrapolate(
        d,
        d['tcc'] if n in NEW_N else old[key]['Tfcc'],
        d['tmp2'] if n in NEW_N else old[key]['Tfmp2'],
    )


def extrapolate(d, tcc, tmp2):
    hf5 = components(d['5mp2'], 'hf')
    mp5 = components(d['5mp2'], 'mp2')
    hfq = components(d['qmp2'], 'hf')
    mpq = components(d['qmp2'], 'mp2')
    mpt = components(tmp2, 'mp2')
    post_q = components(d['qcc']) - mpq
    post_t = components(tcc) - mpt
    return hf5 + (125 * (mp5 - hf5) - 64 * (mpq - hfq)) / 61 + (64 * post_q - 27 * post_t) / 37


def core_increments(fields, double=False):
    """Conventional aug-cc-pwCVTZ MP2 correction at a fixed RHF density.

    The two entries are correlation energies, not total energies. Take the
    curvature of their difference so the HF part cancels exactly. Use 2f
    only for a separate truncation/roundoff sensitivity check.
    """

    def delta(k):
        return fields[k]['ae'] - fields[k]['fc']

    def curvature(axis):
        if double:
            return (delta('00') - delta('2' + axis)) / 2
        return 2 * delta('00') - delta('+' + axis) - delta('-' + axis)

    return np.array([curvature(axis) for axis in 'zx']) * BOHR**3 / fit.STEP**2


def core_pair(n, old, new):
    return composite(n, old, new) + core_increments(new['direction'][f'n{n}']['cv'])


def core_model(old, new):
    # Fit both components from energies, including the trace. No Lang
    # mean, external value or held-out energy enters either regression.
    train = fit.TRAIN_N
    model, scores = axisfit(train, np.array([core_pair(n, old, new) for n in train]))
    print('Core CV', [len(c) - 1 for c in model], scores)
    return model


def split_model(old, new):
    def row(n):
        a, b = composite(n, old, new)
        return [a - b]

    basis, scores = axisfit(fit.TRAIN_N, np.array([row(n) for n in fit.TRAIN_N]))
    print('Split CV', len(basis[0]) - 1, scores[0])
    return basis[0]


def mean(pair):
    return (pair[0] + 2 * pair[1]) / 3


def checks(old, new, controls):
    # This second table is display-only. Kept outside the force module.
    direction = []
    for n in sorted(HOLD_N + NEW_N):
        t = pair(n, old, new, 't')
        record = {'r': n / 1000, 'tz': list(t)}
        record['qz'] = list(pair(n, old, new, 'q'))
        record['core'] = list(core_pair(n, old, new))
        record['increment'] = list(core_increments(new['direction'][f'n{n}']['cv']))
        axial, transverse = composite(n, old, new)
        record['split'] = float(axial - transverse)
        direction.append(record)
    methylene = []
    for k in C_HOLD:
        s = spin_sample(k, old, new)
        length, angle, delta = coords(k, old)
        control = {}
        if k in controls:
            centers = check_core.estimates(controls[k], k, coords(k, old))
            control = {'core': [centers['r'], centers['u']]}
        methylene.append(
            dict(
                key=k,
                r1=length + delta,
                r2=length - delta,
                angle=angle,
                **control,
                **{name: list(s[name]) for name in ['r', 'u', 'sr', 'su', 'tz']},
            )
        )
    direct = {}
    for key in SOURCE_BOHR:
        d = new['sources'][key]['fields']
        direct[key] = dict(
            bohr=SOURCE_BOHR[key],
            tz=list(components(d['tcc'])),
            qz=list(components(d['qcc'])),
            core=list(extrapolate(d, d['tcc'], d['tmp2']) + core_increments(d['cv'])),
        )
    return {'ch2': methylene, 'n2': direction, 'sources': direct}


def render_js(name, content):
    text = json.dumps(content, indent=2, allow_nan=False)
    return (
        "'use strict';\n// Generated by scripts/response/fit_reference.py.\n"
        + 'const '
        + name
        + ' = '
        + text
        + ';\n'
        + "if (typeof module === 'object' && module.exports) module.exports = "
        + name
        + ';\n'
    )


def check_file(path, name, expect):
    obj = json.loads(path.read_text('utf8').split('const ' + name + ' = ')[1].split(';')[0])

    def visit(a, b):
        if isinstance(a, dict):
            require(a.keys() == b.keys(), str(path))
            for k in a:
                visit(a[k], b[k])
        elif isinstance(a, (tuple, list)):
            require(len(a) == len(b), str(path))
            for x, y in zip(a, b):
                visit(x, y)
        elif isinstance(a, str):
            require(a == b, str(path))
        else:
            require(math.isclose(a, b, abs_tol=2e-11, rel_tol=1e-10), str(path))

    visit(expect, obj)


def shift_from_center(old):
    def corr(b):
        return (dipole(old['g00'][b]) - dipole(old['g00'][b], 'hf'))[0]

    est = (
        dipole(old['g00']['5fmp2'], 'hf')[0]
        + corr('Qfcc')
        + 27 / 37 * (corr('Qfcc') - corr('Tfcc'))
    )
    return float(est - dipole(old['g00']['Tfcc'])[0])


def build(old, new):
    nitrogen = {x + 'z': n_model(old, new, x) for x in 'tq'}
    nitrogen['split'] = split_model(old, new)
    nitrogen['core'] = core_model(old, new)
    return dict(ch2=ch_model(old, new, shift_from_center(old)), n2=nitrogen)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--samples', type=Path)
    parser.add_argument('--check', action='store_true')
    opt = parser.parse_args()
    old = load(fit.LEDGER)
    fit.validate(old)
    old = old['points']
    new = collect(opt.samples, old) if opt.samples else load(LEDGER)
    validate(new, old)
    model = build(old, new)
    controls = (
        {k: check_core.collect(opt.samples, k) for k in check_core.CORE_TEST}
        if opt.samples
        else load(check_core.RAW)
    )
    require(set(controls) == set(check_core.CORE_TEST), 'Missing independent core controls')
    refs = checks(old, new, controls)
    outputs = [
        ('reference-data', 'LiveReferenceData', model),
        ('reference-checks', 'LiveReferenceChecks', refs),
    ]
    for key in C_HOLD:
        c = ch_eval(model['ch2'], coords(key, old))
        truth = spin_sample(key, old, new)
        print(
            key,
            'spin separation D',
            np.linalg.norm(c['mu'] - c['mr']),
            'TZ matching error',
            np.linalg.norm(c['mu'] - [model['ch2']['shift'], 0] - truth['tz']),
        )
    for n in HOLD_N + NEW_N:
        for x in 'tq':
            print(n, x, 'tensor errors', n_eval(model['n2'][x + 'z'], n) - pair(n, old, new, x))
    if opt.check:
        for file, name, obj in outputs:
            check_file(ROOT / f'src/live-{file}.js', name, obj)
        print('Verified training ledger, both spin starts and both direction tables.')
    else:
        if opt.samples:
            fit.replace(LEDGER, json.dumps(new, indent=2, allow_nan=False) + '\n')
        for file, name, obj in outputs:
            fit.replace(ROOT / f'src/live-{file}.js', render_js(name, obj))


if __name__ == '__main__':
    main()
