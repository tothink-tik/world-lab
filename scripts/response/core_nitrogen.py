"""Independent N2 core-correlation response diagnostic.

Compute all-electron and frozen-core MP2 from the same conventional
RHF solution. A second field amplitude checks the numerical curvature.
Uses neither a fitted tensor nor the experimental/comparison values.
"""

import argparse
import json
import time
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pyscf
from grid import SOURCE_BOHR
from pyscf import gto, lib, mp, scf
from sample import N2, NEW_DISTANCES, geometry, solve

BASIS = 'aug-cc-pwcvtz'
STEP = 0.001
AMPLITUDES = {'00': 0, '+x': 1, '-x': -1, '+z': 1, '-z': -1, '2x': 2, '2z': 2}


def compute(node, memory):
    points, unit, core = geometry(node)
    mol = gto.M(
        atom=points, basis=BASIS, unit=unit, max_memory=memory, verbose=1, cart=False, spin=0
    )
    if core != 2 or mol.nelectron != 14 or mol.nao_nr() != 118:
        raise ValueError('Wrong basis or molecule')
    rhf = scf.RHF(mol)
    rhf.conv_tol = 2e-13
    rhf.conv_tol_grad = 1e-8
    rhf.max_cycle = 125
    one = rhf.get_hcore()
    coords = mol.intor_symmetric('int1e_r', comp=3)
    nuclear = mol.atom_charges() @ mol.atom_coords()
    if np.linalg.norm(nuclear) > 1e-13:
        raise ValueError('Expected centrosymmetric nitrogen')
    data = {}
    density = None
    start = time.time()
    for tag, amp in AMPLITUDES.items():
        field = np.zeros(3)
        if amp:
            field['xyz'.index(tag[-1])] = STEP * amp
        h = one + np.einsum('i,ijk->jk', field, coords)
        rhf.get_hcore = lambda *a, **kw: h
        rhf.kernel(dm0=density)
        if not rhf.converged:
            raise RuntimeError(f'SCF failed for {node} {tag}')
        density = rhf.make_rdm1()
        pair = {'hf': float(rhf.e_tot - nuclear @ field)}
        for frozen in [0, core]:
            method = mp.MP2(rhf, frozen=frozen)
            corr = method.kernel(with_t2=False)[0]
            pair['ae' if not frozen else 'fc'] = float(corr)
            del method
        data[tag] = pair
        print(node, tag, round(time.time() - start, 1), pair, flush=True)
    return dict(
        key=node,
        bohr=N2.get(node, NEW_DISTANCES.get(node)),
        basis=BASIS,
        frozen=core,
        step=STEP,
        pyscf=pyscf.__version__,
        energies=data,
    )


def save(out, entry):
    tmp = out.with_suffix('.tmp')
    tmp.write_text(json.dumps(entry, indent=2, allow_nan=False) + '\n', encoding='utf8')
    tmp.replace(out)


def sources(directory, memory, names):
    """Direct evaluation at the exact reference distances. No refitting."""
    N2.update(SOURCE_BOHR)
    for key in names:
        out = directory / f'{key}-core-mp2.json'
        if not out.exists():
            save(out, compute(key, memory))
        for size, method in [('t', 'mp2'), ('q', 'mp2'), ('5', 'mp2'), ('t', 'cc'), ('q', 'cc')]:
            basis = f'aug-cc-pv{size}z'
            out = directory / f'{key}-{basis}-{STEP}-{method}-df.json'
            if out.exists():
                continue
            args = SimpleNamespace(
                basis=basis, level=method, step=STEP, fit=True, tensor=False, memory=memory
            )
            save(out, solve(key, args))


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('directory', type=Path)
    p.add_argument('--memory', type=int, default=1450)
    group = p.add_mutually_exclusive_group()
    group.add_argument(
        '--nodes', nargs='+', choices=[*N2, *NEW_DISTANCES], default=[*N2, *NEW_DISTANCES]
    )
    group.add_argument('--sources', nargs='+', choices=list(SOURCE_BOHR))
    opt = p.parse_args()
    opt.directory.mkdir(exist_ok=True, parents=True)
    print('PySCF', pyscf.__version__, 'threads', lib.num_threads(), flush=True)
    if opt.sources:
        sources(opt.directory, opt.memory, opt.sources)
        raise SystemExit(0)
    for node in opt.nodes:
        out = opt.directory / f'{node}-core-mp2.json'
        if out.exists():
            continue
        save(out, compute(node, opt.memory))
