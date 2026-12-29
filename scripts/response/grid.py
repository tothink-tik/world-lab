"""Symmetry-adapted field grid. Values denote dimensionless normal coordinates.

The points supplement the existing 14 training geometries. Keep the
six v-points out of all fitting and all method selection.
"""

from itertools import product

GRID = [-1.0, -0.5, 0.0, 0.5, 1.0]
INITIAL = [-1.0, 0.0, 1.0]
GRID_ONLY = [
    (x, y, 0.0) for x, y in product(GRID, repeat=2) if x not in INITIAL or y not in INITIAL
]
GRID_ONLY += [(x, y, 1.0) for x, y in product([-1.0, 1.0], repeat=2)]
GRID_ONLY += [(x, y, 0.5) for x, y in product(INITIAL, repeat=2) if x * y == 0]
TEST_ONLY = [
    (-0.72, -0.37, 0.22),
    (0.61, 0.48, 0.70),
    (0.18, -0.21, 0.88),
    (-0.13, 0.78, 0.0),
    (0.83, -0.76, 0.0),
    (-0.48, 0.57, 0.48),
]


def coordinates(prefix, points):
    return {
        f'{prefix}{n:02}': (1.105 + 0.045 * x, 102.0 + 6 * y, 0.035 * z)
        for n, (x, y, z) in enumerate(points)
    }


EXTRA = coordinates('e', GRID_ONLY)
TEST = coordinates('v', TEST_ONLY)

# Separate the all-electron correction grid from the full DZ grid.
# The last two tests are not available to the shape fit.
CORE_SHAPE = ('g01', 'g02', 'g03', 'g04')
CORE_TEST = ('paper', 'g15', 'v03', 'v04')
HF_DENSITY = (*CORE_SHAPE, 'v03', 'v04')

# Exact additional reference geometries (angstrom -> bohr), distinct
# from all training and regular validation points. No polarizabilities.
SOURCE_BOHR = {
    'hh': (2 * 0.5488) / 0.529177210544,
    'hr46': (2.23661922 - 1.12684078) / 0.529177210544,
}


def main():
    import argparse
    import json
    from pathlib import Path
    from types import SimpleNamespace

    import sample
    from contrast import contrast
    from singlet import STEP, run

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument(
        '--jobs', nargs='+', choices=['broken', 'pure', 'restricted', 'tz'], required=True
    )
    parser.add_argument(
        '--nodes', nargs='+', choices=list(EXTRA) + list(TEST), default=list(EXTRA) + list(TEST)
    )
    opt = parser.parse_args()
    opt.directory.mkdir(exist_ok=True, parents=True)
    sample.CH2.update(EXTRA)
    sample.CH2.update(TEST)
    for k in opt.nodes:
        for job in opt.jobs:
            if job == 'tz' and k not in TEST:
                continue
            dest = opt.directory / f'{k}-{job}.json'
            if dest.exists():
                continue
            print(k, job, flush=True)
            basis = 'aug-cc-pvdz'
            if job == 'broken':
                ans = contrast(k, basis)
            elif job == 'pure':
                tags = ['+z', '-z'] + (['+x', '-x'] if sample.CH2[k][2] else [])
                ans = run(k, basis, STEP, 1000, tags)
            else:
                ans = sample.solve(
                    k,
                    SimpleNamespace(
                        basis='aug-cc-pvtz' if job == 'tz' else basis,
                        memory=1100,
                        level='cc',
                        step=STEP,
                        fit=(job == 'tz'),
                        tensor=False,
                    ),
                )
            tmp = dest.with_suffix('.tmp')
            tmp.write_text(json.dumps(ans, indent=2, allow_nan=False) + '\n', encoding='utf8')
            tmp.replace(dest)


if __name__ == '__main__':
    main()
