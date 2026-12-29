"""Optional finite-field data generator for World Lab. Does not run in the browser.

Only nuclear coordinates and the chosen electronic Hamiltonian are inputs.
Each job is independent and checkpointed. No fitting targets are read here.
"""
import argparse
import json
import math
import time
from pathlib import Path

import numpy as np
import pyscf
from pyscf import cc, gto, lib, mp, scf

# Distances in angstrom. x is the direction of the first H, z the bisector.
# The first 14 points alone train the symmetry-adapted local surface.
# Each tuple: change in the mean length, change in angle, half-difference in lengths.
NODES = [
    (0, 0, 0), (-1, 0, 0), (1, 0, 0), (0, -1, 0), (0, 1, 0),
    (-1, -1, 0), (1, 1, 0), (-1, 1, 0), (1, -1, 0),
    (0, 0, 1), (-1, 0, 1), (1, 0, 1), (0, -1, 1), (0, 1, 1),
    (-.55, .28, .45), (.34, -.66, 0), (.11, .63, .65),
]
CH2 = {f'g{i:02}': (1.105+.045*r, 102+6*t, .035*d) for i, (r, t, d) in enumerate(NODES)}
CH2.update(scene=(1.09, 101.9444881395, 0),
           paper=(math.hypot(.8623, .6936), math.degrees(2*math.atan2(.8623, .6936)), 0),
           tz2p=(1.1089, 101.89, 0))
# Eight direction-split training nodes followed by three audit nodes.
N2 = {f'n{i}': i/1000 for i in [1725, 1850, 1975, 2100, 2225, 2350, 2475, 2625,
                                1750, 2070, 2600]}
# New direction-only checks. These never participate in the old or new fit.
NEW_DISTANCES = {f'n{i}': i/1000 for i in [1810, 1920, 2040, 2160, 2290, 2410, 2550]}


def is_n2(key):
    return key in N2 or key in NEW_DISTANCES


def geometry(key):
    if is_n2(key):
        z = N2.get(key, NEW_DISTANCES.get(key))/2
        return [('N', (0, 0, -z)), ('N', (0, 0, z))], 'Bohr', 2
    length, angle, delta = CH2[key]
    h = math.radians(angle/2)
    return [('C', (0, 0, 0)),
            ('H', ((length+delta)*math.sin(h), 0, (length+delta)*math.cos(h))),
            ('H', (-(length-delta)*math.sin(h), 0, (length-delta)*math.cos(h)))], 'Angstrom', 1


def solve(key, args):
    atoms, unit, core = geometry(key)
    mol = gto.M(atom=atoms, unit=unit, basis=args.basis, verbose=1,
                max_memory=args.memory, spin=0, cart=False)
    method = scf.RHF(mol)
    if args.fit:
        method = method.density_fit(auxbasis=args.basis+'-jkfit')
    method.conv_tol = 2e-13
    method.conv_tol_grad = 1e-8
    method.max_cycle = 100
    orbitals = mol.intor_symmetric('int1e_r', comp=3)
    nuclear = mol.atom_charges() @ mol.atom_coords()
    bare = method.get_hcore()
    dm = None
    data = {}
    t0 = time.time()
    directions = ['00', '+x', '+z'] if is_n2(key) else ['+z', '-z']
    if key in CH2 and CH2[key][2]:
        directions.extend(['+x', '-x'])
    if args.tensor:
        if args.level != 'mp2' or key not in CH2:
            raise ValueError('Use --tensor with --level mp2 and CH2')
        directions = ['00', '+z', '-z', '+y', '+x']
        if CH2[key][2]:
            directions.extend(['-x', '+xz', '-xz'])
    for direction in directions:
        f = np.zeros(3)
        if direction != '00':
            for axis in direction[1:]:
                f['xyz'.index(axis)] = args.step * (1 if direction[0] == '+' else -1)
        one = bare + np.einsum('i,ijk->jk', f, orbitals)
        method.get_hcore = lambda *_, **kw: one
        method.kernel(dm0=dm)
        if not method.converged:
            raise RuntimeError(f'RHF failed for {key} {direction}')
        dm = method.make_rdm1()
        energies = {'hf': float(method.e_tot - nuclear@f)}
        if args.level == 'cc':
            c = cc.CCSD(method, frozen=core)
            if args.fit:
                c = c.density_fit(auxbasis=args.basis+'-ri')
            c.max_cycle = 125
            c.conv_tol = 1e-11
            c.conv_tol_normt = 2e-8
            eris = c.ao2mo()
            c.kernel(eris=eris)
            if not c.converged:
                raise RuntimeError(f'CCSD failed for {key} {direction}')
            energies['mp2'] = energies['hf'] + float(c.emp2)
            energies['ccsd'] = energies['hf'] + float(c.e_corr)
            energies['ccsdt'] = energies['ccsd'] + float(c.ccsd_t(eris=eris))
            del eris, c
        else:
            m = mp.MP2(method, frozen=core)
            if args.fit:
                m = m.density_fit(auxbasis=args.basis+'-ri')
            energies['mp2'] = energies['hf'] + float(m.kernel(with_t2=False)[0])
            del m
        print(key, direction, mol.nao_nr(), round(time.time()-t0, 1), energies, flush=True)
        data[direction] = energies
    return dict(key=key, basis=args.basis, step=args.step, fit=args.fit, level=args.level,
                geometry=CH2.get(key, N2.get(key, NEW_DISTANCES.get(key))), tensor=args.tensor,
                pyscf=pyscf.__version__, energies=data)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--basis', default='aug-cc-pvdz')
    parser.add_argument('--step', type=float, default=.001)
    parser.add_argument('--fit', action='store_true')
    parser.add_argument('--tensor', action='store_true')
    parser.add_argument('--memory', type=int, default=1450)
    parser.add_argument('--level', choices=('cc', 'mp2'), default='cc')
    parser.add_argument('--nodes', nargs='+', choices=[*CH2, *N2, *NEW_DISTANCES,
                        'ch2', 'n2', 'audit'], default=['ch2'])
    opt = parser.parse_args()
    opt.directory.mkdir(parents=True, exist_ok=True)
    print('PySCF', pyscf.__version__, 'threads', lib.num_threads(), flush=True)
    for k in opt.nodes:
        for label in {'ch2': CH2, 'n2': N2, 'audit': NEW_DISTANCES}.get(k, [k]):
            name = f'{label}-{opt.basis}-{opt.step}-{opt.level}{"-df" if opt.fit else ""}.json'
            path = opt.directory / ('tensor-' + name if opt.tensor else name)
            if not path.exists():
                out = solve(label, opt)
                stage = path.with_suffix('.tmp')
                stage.write_text(json.dumps(out, indent=2, allow_nan=False)+'\n', encoding='utf8')
                stage.replace(path)
