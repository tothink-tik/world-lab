"""Spin-symmetry control at identical CH2 geometries. Not a fit input."""
import argparse
import json
import time
from pathlib import Path

import numpy as np
import pyscf
from pyscf import cc, gto, scf
from sample import CH2, geometry


def contrast(key, basis, step=.001):
    xyz, unit, core = geometry(key)
    mol = gto.M(atom=xyz, unit=unit, basis=basis, spin=0, cart=False, verbose=1,
                max_memory=1250)
    ref = scf.RHF(mol).run(conv_tol=1e-12)
    if not ref.converged:
        raise RuntimeError('RHF did not converge')
    # Mix the frontier pair in opposite directions. The resulting unrestricted
    # stationary point need not have a pure spin despite N_alpha = N_beta.
    n = mol.nelectron//2
    dm = []
    for sign in [1, -1]:
        occ = ref.mo_coeff[:, :n].copy()
        occ[:, -1] = occ[:, -1]*np.cos(.6) + sign*ref.mo_coeff[:, n]*np.sin(.6)
        dm.append(occ@occ.T)
    dm = np.array(dm)
    method = scf.UHF(mol)
    method.conv_tol = 2e-13
    method.conv_tol_grad = 1e-8
    method.max_cycle = 100
    r = mol.intor_symmetric('int1e_r', comp=3)
    nuclear = mol.atom_charges() @ mol.atom_coords()
    bare = method.get_hcore()
    results = {}
    start = time.time()
    # The bisector alone does not determine the dipole of unequal bonds.
    for sign in (['+z', '-z'] + (['+x', '-x'] if CH2[key][2] else [])):
        i = 'xyz'.index(sign[1])
        f = step if sign[0] == '+' else -step
        one = bare + f*r[i]
        method.get_hcore = lambda *_, **kw: one
        method.kernel(dm0=dm)
        if not method.converged:
            raise RuntimeError('UHF did not converge')
        dm = method.make_rdm1()
        s2 = float(method.spin_square()[0])
        print(key, sign, 'UHF S2', s2, flush=True)
        solver = cc.UCCSD(method, frozen=core)
        solver.max_cycle = 300
        solver.diis_space = 14
        solver.conv_tol = 1e-11
        solver.conv_tol_normt = 2e-8
        eris = solver.ao2mo()
        solver.kernel(eris=eris)
        if not solver.converged:
            raise RuntimeError(f'UCCSD did not converge at {key} {sign}')
        energies = {'hf': float(method.e_tot-nuclear[i]*f), 'referenceS2': s2}
        energies['mp2'] = energies['hf'] + float(solver.emp2)
        energies['ccsd'] = energies['hf'] + float(solver.e_corr)
        energies['ccsdt'] = energies['ccsd'] + float(solver.ccsd_t(eris=eris))
        print(key, sign, round(time.time()-start, 2), energies, flush=True)
        results[sign] = energies
        del eris, solver
    return dict(key=key, basis=basis, geometry=CH2[key], level='ucc', fit=False,
                step=step, pyscf=pyscf.__version__, energies=results)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--basis', default='aug-cc-pvdz')
    parser.add_argument('--nodes', nargs='+', choices=list(CH2), default=['paper', 'scene'])
    opt = parser.parse_args()
    opt.directory.mkdir(exist_ok=True, parents=True)
    for label in opt.nodes:
        path = opt.directory / f'{label}-{opt.basis}-0.001-ucc.json'
        if not path.exists():
            result = contrast(label, opt.basis)
            stage = path.with_suffix('.tmp')
            stage.write_text(json.dumps(result, indent=2, allow_nan=False)+'\n', encoding='utf8')
            stage.replace(path)
