"""Regenerate the small dependency-free browser surfaces from finite fields.

python scripts/response/fit.py [--collect DIRECTORY]
--collect replaces the compact energy ledger with outputs of sample.py.
All other runs use only the checked-in training ledger and the Lang grid.
"""
from pathlib import Path
import argparse
import csv
import io
import json
import numpy as np

HERE = Path(__file__).resolve().parent
MODEL = HERE.parent.parent / 'src' / 'live-response-data.js'
LEDGER = HERE / 'energies.json'
STEP = .001
DEBYE = 2.541746473
HOLD_N = [1.750, 2.070, 2.600]
HOLD_C = ['scene', 'paper', 'tz2p', 'g14', 'g15', 'g16']
TRAIN_C = [f'g{i:02}' for i in range(14)]
TRAIN_N = [1725, 1850, 1975, 2100, 2225, 2350, 2475, 2625]


def validate(data):
    # Check both training and audit coverage before replacing any file.
    expected = {k: {'Dcc', 'Tfcc', 'Tfmp2T'} for k in TRAIN_C + HOLD_C}
    for k in ('g00', 'paper'):
        expected[k].add('Qfcc')
    for k in ('g00', 'paper', 'scene'):
        expected[k].add('5fmp2')
    for k in ('paper', 'scene'):
        expected[k].add('Ducc')
    for r in TRAIN_N + [round(x * 1000) for x in HOLD_N]:
        expected[f'n{r}'] = {'Dcc', 'Tfmp2', 'Tfcc'}
    if data.get('step') != STEP or set(data['points']) != set(expected):
        raise ValueError('Unexpected step or incomplete geometry set: ' +
                         str(sorted(set(expected) ^ set(data['points']))))
    for key, groups in expected.items():
        row = data['points'][key]
        if set(row) != groups | {'geometry'}:
            raise ValueError(f'Unexpected or missing calculations at {key}: ' +
                             str(groups ^ (set(row) - {'geometry'})))
        if key.startswith('n') and row['geometry'] != int(key[1:]) / 1000:
            raise ValueError(f'Incorrect N2 distance at {key}')
        for group in groups:
            directions = {'+z', '-z'}
            if key.startswith('n'):
                directions = {'00', '+x', '+z'}
            elif group == 'Tfmp2T':
                directions.update(['00', '+x', '+y'])
                if row['geometry'][2]:
                    directions.update(['-x', '+xz', '-xz'])
            elif row['geometry'][2]:
                directions.update(['+x', '-x'])
            if set(row[group]) != directions:
                raise ValueError(f'Incomplete finite-field stencil at {key}/{group}')
            for sample in row[group].values():
                if not all(np.isfinite(v) for v in sample.values()):
                    raise ValueError(f'Nonfinite calculation at {key}/{group}')
                if ('ccsdt' if group.endswith('cc') else 'mp2') not in sample:
                    raise ValueError(f'Incomplete energy at {key}/{group}')


def collect(directory):
    records = {}
    for p in sorted(directory.glob('*.json')):
        r = json.loads(p.read_text(encoding='utf8'))
        key = r['key']
        if key not in TRAIN_C + HOLD_C and not key.startswith('n'):
            continue
        # A compact ledger preserves full precision of the energy differences,
        # not wavefunctions, platform metadata or trial results.
        if r['step'] != STEP:
            continue
        group = r['basis'][-2].upper() + ('f' if r['fit'] else '') + r['level']
        if r.get('tensor'):
            group += 'T'
        if group not in (['Tfmp2', 'Dcc', 'Tfcc'] if key.startswith('n') else ['Dcc', 'Tfcc', 'Qfcc', '5fmp2', 'Tfmp2T','Ducc']):
            continue
        entry = records.setdefault(key, {'geometry': r['geometry']})
        if entry['geometry'] != r['geometry'] or group in entry:
            raise ValueError(f'Duplicate or inconsistent calculation at {key}/{group}')
        entry[group] = r['energies']
    return {'step': STEP, 'points': dict(sorted(records.items()))}


def replace(path, text):
    temp = path.with_suffix(path.suffix + '.tmp')
    temp.write_text(text, encoding='utf8', newline='\n')
    temp.replace(path)


def polynomial(x, y, degree):
    return np.polynomial.polynomial.polyfit(x, y, degree)


def select_degree(x, y):
    def score(degree):
        errors = []
        for i in range(len(x)):
            c = polynomial(np.delete(x, i), np.delete(y, i), degree)
            errors.append(np.polynomial.polynomial.polyval(x[i], c) - y[i])
        return float(np.mean(np.square(errors))**.5)

    scores = {d: score(d) for d in range(2, 6)}
    return min(scores, key=scores.get), scores


def block_audit(x, y, uncertainties):
    # Each outer test removes three adjacent rows. The inner validation
    # for the degree sees only the remaining 21 rows of this fold.
    result = io.StringIO()
    writer = csv.writer(result, lineterminator='\n')
    writer.writerow(['block', 'degree', 'R_bohr', 'range', 'prediction_A3',
                     'reference_A3', 'error_A3', 'k2_A3'])
    scale = .529177210544 ** 3
    errors = []
    for block, held in enumerate(np.split(np.arange(24), 8), 1):
        tx, ty = np.delete(x, held), np.delete(y, held)
        degree, _ = select_degree(tx, ty)
        coeff = polynomial(tx, ty, degree)
        for i in held:
            a = np.polynomial.polynomial.polyval(x[i], coeff)
            inside = tx[0] < x[i] < tx[-1]
            errors.append(abs(a-y[i])*scale)
            writer.writerow([block, degree, f'{x[i]*.425+2.175:.3f}',
                             'interpolate' if inside else 'extrapolate',
                             *[f'{v*scale:.12g}' for v in (a, y[i], a-y[i], uncertainties[i])]])
    print('N2 blocked MAE and maximum (A3)', np.mean(errors), max(errors))
    return result.getvalue()


def n2_model(points):
    r, a, err = np.loadtxt(HERE/'lang-static.csv', delimiter=',', skiprows=1).T
    train = ~np.isin(r, HOLD_N)
    assert len(r) == 27 and train.sum() == 24 and np.all(np.diff(r) > 0)
    x = (r[train] - 2.175)/.425
    y = a[train]
    # The three historical checks (including BOTH endpoints) are excluded
    # from degree selection as well as from the final least-squares system.
    degree, scores = select_degree(x, y)
    mean = polynomial(x, y, degree)
    print('N2 train-only degree CV (a.u.)', scores)
    print('N2 audit (a.u.)', np.polynomial.polynomial.polyval((r[~train]-2.175)/.425, mean)-a[~train],
          'k=2', err[~train])
    knots, splits = [], []
    for r0 in TRAIN_N:
        p = points[f'n{r0}']
        assert p['geometry'] not in HOLD_N
        knots.append((p['geometry']-2.175)/.425)

        # Even by inversion symmetry. The zero-field energy cancels.
        def split(basis, method):
            line = p[basis]
            return -2*(line['+z'][method]-line['+x'][method])/STEP**2

        # The fixed-nuclei mean and anisotropy come from distinct sources.
        # A single TZ correlation calculation now covers both field axes.
        splits.append(split('Tfcc', 'ccsdt'))
    assert len(knots) == 8
    anisotropy = polynomial(knots, splits, 4)
    return dict(mean=mean.tolist(), split=anisotropy.tolist()), block_audit(x, y, err[train])


def ch2_model(points):
    def vector(p, basis, method='ccsdt'):
        row = p[basis]
        return np.array([-(row['+'+j][method]-row['-'+j][method])/(2*STEP)
                         if '+'+j in row else 0 for j in 'zx'])

    # The symmetric component is even under exchange and the transverse
    # component odd. Use only internal coordinates, never lab orientation.
    def shape(p):
        r, angle, delta = p['geometry']
        x, y, z = (r-1.105)/.045, (angle-102)/6, delta/.035
        return [1, x, y, x*x, x*y, y*y, z*z, x*x*y, x*y*y, x*z*z, y*z*z], [z, x*z, y*z]

    def tensor(p):
        row = p['Tfmp2T']
        def curvature(axis):
            a = row['+'+axis]['mp2']
            b = row.get('-'+axis, row['+'+axis])['mp2']
            return (2*row['00']['mp2']-a-b)*.529177210544**3/STEP**2
        xx, yy, zz = map(curvature, 'xyz')
        xz = (curvature('xz')-xx-zz)*.5 if '+xz' in row else 0
        return np.array([xx, yy, zz, xz])

    def fit(axis, project):
        X = [shape(points[k])[axis] for k in TRAIN_C]
        Y = [project(points[k]) for k in TRAIN_C]
        coef, _, rank, _ = np.linalg.lstsq(X, Y, rcond=None)
        assert rank == len(X[0])
        return coef

    # Multi-fidelity expansion. Use six central geometries for the change
    # from DZ to TZ, fitting the even stretches and bend independently.
    # The odd derivative uses the displaced antisymmetric geometry g09.
    # The central T,Q correction is applied to the correlation part only.
    # No permanent-moment label is read from either comparison paper.
    def delta(k):
        p = points[k]
        return (vector(p, 'Tfcc')-vector(p,'Dcc'))*DEBYE

    def shift(p):
        def corr(basis):
            return vector(p,basis)[0]-vector(p,basis,'hf')[0]
        high = vector(p,'5fmp2','hf')[0] + corr('Qfcc') + 27/37*(corr('Qfcc')-corr('Tfcc'))
        return (high-vector(p, 'Tfcc')[0])*DEBYE

    center, lateral = [fit(a, lambda p: vector(p, 'Dcc')[a])*DEBYE for a in range(2)]
    central = [0, 1, 2, 3, 5, 6]
    subset = ['g00','g01','g02','g03','g04','g09']
    corrections = np.linalg.solve(
        np.array([shape(points[k])[0] for k in subset])[:,central],
        [delta(k)[0] for k in subset])
    center[central] += corrections
    lateral[0] += delta('g09')[1]
    basis_shift = shift(points['g00'])
    center[0] += basis_shift
    diagonal = fit(0, lambda p:tensor(p)[:3]).T
    mixed = fit(1, lambda p:tensor(p)[3])
    for key in HOLD_C:
        p = points[key]
        m, n = shape(p)
        pred = np.array([m@center, n@lateral])
        print(key, 'D', np.round(pred, 7))
        if 'Tfcc' in p:
            print(key, 'fit - independent TZ', pred-[basis_shift,0]-vector(p,'Tfcc')*DEBYE)
        if 'Qfcc' in p:
            print(key, 'fit - independent TQ', pred-[shift(p),0]-vector(p,'Tfcc')*DEBYE)
        print(key, 'A3 errors', np.r_[diagonal@m, n@mixed]-tensor(p))
    return dict(bisector=center.tolist(), lateral=lateral.tolist(), basisShift=basis_shift,
                diagonal=diagonal.tolist(), mixed=mixed.tolist())


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--collect', type=Path)
    parser.add_argument('--check', action='store_true', help='Compare coefficients without writing')
    options = parser.parse_args()
    data = collect(options.collect) if options.collect else json.loads(LEDGER.read_text(encoding='utf8'))
    validate(data)
    n2, blocks = n2_model(data['points'])
    surface = dict(n2=n2, ch2=ch2_model(data['points']))
    audit = HERE.parent.parent / 'examples' / 'World-Lab-v0.30-nitrogen-blocks.csv'
    model = json.dumps(surface, indent=2, allow_nan=False)
    output = """'use strict';
// Generated by scripts/response/fit.py. Do not edit by hand.
// N2 mean adapted from Lang et al., doi:10.5281/zenodo.22662189, CC BY 4.0.
// See scripts/response/README.md for attribution, split, units and scope.
const LiveResponseData = """ + model + """;
if (typeof module === 'object' && module.exports) module.exports = LiveResponseData;
"""
    if options.check:
        old = MODEL.read_text(encoding='utf8').split('const LiveResponseData = ')[1].split(';')[0]
        reference = json.loads(old)
        for group, columns in surface.items():
            for key, value in columns.items():
                np.testing.assert_allclose(value, reference[group][key], rtol=1e-10, atol=1e-11)
        published = np.loadtxt(audit, delimiter=',', skiprows=1, usecols=(0, 1, 2, 4, 5, 6, 7))
        refit = np.loadtxt(io.StringIO(blocks), delimiter=',', skiprows=1, usecols=(0, 1, 2, 4, 5, 6, 7))
        np.testing.assert_allclose(published, refit, rtol=1e-9, atol=1e-11)
        print('Verified coefficients for CH2, N2 and eight blocked audits. No files modified.')
    else:
        if options.collect:
            replace(LEDGER, json.dumps(data, indent=2, allow_nan=False)+'\n')
        replace(MODEL, output)
        replace(audit, blocks)
