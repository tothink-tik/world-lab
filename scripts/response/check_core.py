"""CH2 all-electron check. Only g00-g04 calibrate the response curves.

The aug-cc-pCV{D,T}Z correlation extrapolation is only a low-order
sensitivity experiment. It cannot reproduce a Q/5 or T/Q extrapolation.
"""

import argparse
import csv
import io
import json
from pathlib import Path

from fit import DEBYE, LEDGER, replace
from grid import CORE_SHAPE, CORE_TEST, HF_DENSITY, TEST

BASE = Path(__file__).resolve().parent
RAW = BASE / 'core-fields.json'
TABLE = BASE.parents[1] / 'examples/World-Lab-v0.31-CH2-core.csv'
FIELD = 0.0001


def signs(key, order):
    return [0] if order == '5' and key in HF_DENSITY else [1, -1]


def collect(src, key):
    prefix = '' if key == 'paper' else key + '-'
    return [
        json.loads((src / f'{prefix}core-{x}-{branch}-{sign}-{FIELD}.json').read_text('utf8'))
        for x in ('d', 't', '5')
        for branch in ('r', 'u')
        for sign in signs(key, x)
    ]


def compute(samples, key, coords):
    analytic = key in HF_DENSITY
    if len(samples) != (10 if analytic else 12):
        raise ValueError('Incomplete all-electron run')
    if key not in ('g00', *CORE_SHAPE, *CORE_TEST) or len(coords) != 3 or coords[2] != 0:
        raise ValueError('Symmetric geometry required')
    for sample in samples:
        if sample.get('key', 'paper') != key or sample.get('geometry', coords) != coords:
            raise ValueError('Unexpected electronic geometry')
        if key != 'paper' and 'geometry' not in sample:
            raise ValueError('Missing electronic geometry')
    json.dumps(samples, allow_nan=False)
    grid = {(a['spin'], a['basis'], a['field']): a for a in samples}
    if set(grid) != {
        (b, x, s * FIELD) for b in ['r', 'u'] for x in ['d', 't', '5'] for s in signs(key, x)
    }:
        raise ValueError('Incomplete field stencil')
    records = []
    for b in ['r', 'u']:
        moments = {}

        def mu(order, method):
            return (
                (grid[b, order, -FIELD][method] - grid[b, order, FIELD][method])
                * DEBYE
                / (2 * FIELD)
            )

        for x in ['d', 't', '5']:
            step = 0.0 if analytic and x == '5' else FIELD
            a, d = grid[b, x, step], grid[b, x, -step]
            for row in [a, d]:
                if row['nao'] != {'d': 45, 't': 105, '5': 341}[x] or row['hf'] >= 0:
                    raise ValueError('Reference mismatch')
                if (b == 'u' and row['referenceS2'] < 0.1) or (
                    b == 'r' and abs(row['referenceS2']) > 1e-7
                ):
                    raise ValueError('Unstable or collapsed reference')
                if x != '5' and not row['ccsdt'] < row['ccsd'] < row['hf']:
                    raise ValueError('Incomplete correlation')
                if key == 'v04' and b == 'u' and x in ['d', 't']:
                    independent = row.get('repeats', [])
                    if [(a['start'], a['scale'], a['space']) for a in independent] != [
                        ('mp2', 1024, 14),
                        ('zero', 4096, 10),
                    ]:
                        raise ValueError('Missing v04 independent solves')
                    for answer in independent:
                        if not 0 <= answer['residual'] < 5e-9 or not 1 <= answer['cycles'] <= 280:
                            raise ValueError('Unconverged v04 amplitude')
                        if any(abs(answer[k] - row[k]) > 2e-11 for k in ['ccsd', 'ccsdt']):
                            raise ValueError('Inconsistent v04 correlation energies')
            if step:
                hf = mu(x, 'hf')
            else:
                vec = a['dipoleAU']
                if (
                    len(vec) != 3
                    or abs(vec[0]) > 1e-6
                    or abs(vec[1]) > 1e-6
                    or not 0.2 < vec[2] < 1.1
                ):
                    raise ValueError('Invalid symmetric HF dipole')
                hf = vec[2] * DEBYE
            moments[x] = {'hf': hf}
            if x != '5':
                moments[x]['ccsd'] = mu(x, 'ccsd')
                moments[x]['ccsdt'] = mu(x, 'ccsdt')
            records.append(
                {
                    'branch': b,
                    'basis': x,
                    'field_au': step,
                    'orbitals': a['nao'],
                    'seed_S2': (a['referenceS2'] + d['referenceS2']) / 2,
                    'HF_D': hf,
                    'CCSD_D': moments[x].get('ccsd'),
                    'CCSD_T_D': moments[x].get('ccsdt'),
                }
            )

        def extrapolate(k):
            cd = moments['d'][k] - moments['d']['hf']
            ct = moments['t'][k] - moments['t']['hf']
            return moments['5']['hf'] + (27 * ct - 8 * cd) / 19

        records.append(
            {
                'branch': b,
                'basis': 'D_T_estimate',
                'field_au': FIELD,
                'orbitals': None,
                'seed_S2': None,
                'HF_D': moments['5']['hf'],
                'CCSD_D': extrapolate('ccsd'),
                'CCSD_T_D': extrapolate('ccsdt'),
            }
        )
    for result in records:
        result.update(
            geometry=key,
            partition='audit' if key in CORE_TEST else 'train',
            r_A=coords[0],
            angle_deg=coords[1],
        )
    return records


def estimates(samples, key, coords):
    return {
        row['branch']: row['CCSD_T_D']
        for row in compute(samples, key, coords)
        if row['basis'] == 'D_T_estimate'
    }


def render(records):
    buf = io.StringIO()
    csvout = csv.DictWriter(buf, fieldnames=list(records[0]), lineterminator='\n')
    csvout.writeheader()
    for record in records:
        csvout.writerow(
            {k: (format(v, '.13g') if isinstance(v, float) else v) for k, v in record.items()}
        )
    return buf.getvalue()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--samples', type=Path)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    old = json.loads(LEDGER.read_text('utf8'))['points']
    hold = CORE_TEST
    values = (
        {k: collect(args.samples, k) for k in hold}
        if args.samples
        else json.loads(RAW.read_text('utf8'))
    )
    if set(values) != set(hold):
        raise ValueError('Unexpected audit group')
    center = (
        collect(args.samples, 'g00')
        if args.samples
        else json.loads((BASE / 'reference-fields.json').read_text('utf8'))['center']
    )
    records = compute(center, 'g00', old['g00']['geometry'])
    shape = (
        {k: collect(args.samples, k) for k in CORE_SHAPE}
        if args.samples
        else json.loads((BASE / 'reference-fields.json').read_text('utf8'))['shape']
    )
    for k in CORE_SHAPE:
        records.extend(compute(shape[k], k, old[k]['geometry']))
    for k in hold:
        records.extend(compute(values[k], k, list(TEST[k]) if k in TEST else old[k]['geometry']))
    output = render(records)
    if args.check:
        if TABLE.read_text('utf8') != output:
            raise ValueError('Core table differs')
    else:
        if args.samples:
            replace(RAW, json.dumps(values, indent=2, allow_nan=False) + '\n')
        replace(TABLE, output)
    print(output)
