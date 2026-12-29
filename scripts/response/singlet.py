"""Two genuinely different starts of the same spin-pure state.

RHF occupied orbitals or eigenvectors of the spin-summed broken UHF density
seed a valence CASSCF(6,6).  The remaining valence directions are obtained
by projecting the C and H MINAO functions into the virtual complement.
We fit no parameter here. Store both solutions even when they agree.
"""

import argparse
import json
import time
from pathlib import Path

import numpy as np
import pyscf
from pyscf import fci, gto, lib, mcscf, mrpt, scf
from sample import CH2, geometry
from scipy.linalg import eigh

STEP = 0.001


def starting_spaces(mol, hcore):
    r = scf.RHF(mol)
    r.get_hcore = lambda *a, **kw: hcore
    r.conv_tol, r.conv_tol_grad = 1e-12, 1e-8
    r.kernel()
    if not r.converged:
        raise RuntimeError('RHF convergence')
    # Equal populations do not make a broken determinant a singlet.
    n = mol.nelectron // 2
    dm = []
    for sign in [1, -1]:
        c = r.mo_coeff[:, :n].copy()
        c[:, -1] = c[:, -1] * np.cos(0.6) + sign * r.mo_coeff[:, n] * np.sin(0.6)
        dm.append(c @ c.T)
    u = scf.UHF(mol)
    u.get_hcore = r.get_hcore
    u.conv_tol, u.conv_tol_grad = 1e-12, 1e-8
    u.kernel(dm0=np.array(dm))
    if not u.converged or u.spin_square()[0] < 0.1:
        raise RuntimeError('Unrestricted seed collapsed or did not converge')
    s = r.get_ovlp()
    # Rotate the occupied natural orbitals to diagonalize the restricted
    # Fock matrix in their subspace, so the first orbital is the 1s core.
    occ, uno = eigh(s @ u.make_rdm1().sum(axis=0) @ s, s)
    uno = uno[:, ::-1].copy()
    fo = uno[:, :n].T @ r.get_fock() @ uno[:, :n]
    uno[:, :n] = uno[:, :n] @ eigh(fo)[1]
    # Both starts use the full valence space (one C 1s core, 6 active).
    minimal = gto.M(atom=mol.atom, unit=mol.unit, basis='minao', verbose=0)
    cross = gto.intor_cross('int1e_ovlp', mol, minimal)
    metric = minimal.intor_symmetric('int1e_ovlp')
    projection = cross @ np.linalg.solve(metric, cross.T)

    def seed(coeff):
        vir = coeff[:, n:]
        scores, rotation = eigh(vir.T @ projection @ vir)
        if scores[-3] < 0.1:
            raise RuntimeError('Missing valence virtual space')
        return np.column_stack((coeff[:, :n], vir @ rotation[:, ::-1]))

    a, b = seed(r.mo_coeff), seed(uno)
    dist = np.linalg.norm(a[:, :n].T @ s @ b[:, n:])
    return r, [('rhf', a, 0.0), ('uno', b, float(u.spin_square()[0]))], float(dist)


def run(key, basis, step, memory, tags):
    atoms, unit, _ = geometry(key)
    mol = gto.M(atom=atoms, unit=unit, basis=basis, verbose=0, max_memory=memory)
    pre = scf.RHF(mol).get_hcore()
    coord = mol.intor_symmetric('int1e_r', comp=3)
    z = mol.atom_charges() @ mol.atom_coords()
    start = time.monotonic()
    energy = {}
    for tag in tags:
        axis = 'xyz'.index(tag[1])
        f = step if tag[0] == '+' else -step
        ref, seeds, dist = starting_spaces(mol, pre + f * coord[axis])
        if dist < 0.01:
            raise RuntimeError('The starting occupied projectors must differ')
        row = {'startGap': dist}
        for name, mo, seed_s2 in seeds:
            mc = mcscf.CASSCF(ref, 6, 6)
            mc.fcisolver = fci.direct_spin0.FCI(mol)
            mc = mc.newton()
            mc.fcisolver.conv_tol = 1e-13
            mc.fcisolver.conv_tol_residual = 1e-10
            mc.fcisolver.lindep = 1e-21
            mc.ah_lindep = 1e-20
            mc.ah_conv_tol = 1e-13
            mc.conv_tol = 5e-13
            # Joint orbital/CI Hessian. The energy target implies a typical
            # norm of sqrt(5e-13); require the tighter 5e-7 and check S².
            mc.conv_tol_grad = 5e-7
            mc.max_cycle_macro = 35
            mc.kernel(mo)
            # A full Newton step can leave the singlet basin for a stretched
            # broken-symmetry seed. Precondition *that seed* with first-order
            # orbital steps, then reapply the same final convergence tests.
            if not mc.converged or (
                name == 'uno' and abs(mc.e_tot - f * z[axis] - row['rhf']['casscf']) > 1e-8
            ):
                print(key, tag, name, 'restart from own orbitals', flush=True)
                preopt = mcscf.CASSCF(ref, 6, 6)
                preopt.fcisolver = fci.direct_spin0.FCI(mol)
                preopt.conv_tol = 1e-9
                preopt.max_stepsize = 0.025
                preopt.kernel(mo)
                mc.ci = None
                mc.kernel(preopt.mo_coeff)
            if not mc.converged:
                raise RuntimeError((key, tag, name, 'CASSCF convergence'))
            s2 = float(fci.spin_op.spin_square0(mc.ci, mc.ncas, mc.nelecas)[0])
            if abs(s2) > 1e-7:
                raise RuntimeError('Not a singlet')
            no = np.linalg.eigvalsh(mc.fcisolver.make_rdm1(mc.ci, 6, (3, 3)))[::-1]
            cas = float(mc.e_tot - f * z[axis])
            corr = float(mrpt.NEVPT(mc).kernel())
            row[name] = dict(
                initialS2=seed_s2,
                finalS2=s2,
                casscf=cas,
                nevpt2=cas + corr,
                frontier=[float(no[2]), float(no[3])],
            )
            print(key, tag, name, round(time.monotonic() - start, 2), row[name], flush=True)
        if abs(row['rhf']['casscf'] - row['uno']['casscf']) > 1e-8:
            raise RuntimeError((key, tag, 'different singlet roots'))
        energy[tag] = row
    return dict(
        key=key, geometry=CH2[key], basis=basis, step=step, pyscf=pyscf.__version__, fields=energy
    )


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--basis', default='aug-cc-pvdz')
    parser.add_argument('--memory', type=int, default=1100)
    parser.add_argument('--step', type=float, default=STEP)
    parser.add_argument('--nodes', nargs='+', choices=list(CH2), default=list(CH2))
    opt = parser.parse_args()
    opt.directory.mkdir(parents=True, exist_ok=True)
    print('PySCF', pyscf.__version__, 'threads', lib.num_threads(), flush=True)
    for label in opt.nodes:
        dest = opt.directory / f'{label}-{opt.basis}-{opt.step}-singlet.json'
        if not dest.exists():
            directions = ['+z', '-z'] + (['+x', '-x'] if CH2[label][2] else [])
            result = run(label, opt.basis, opt.step, opt.memory, directions)
            stage = dest.with_suffix('.tmp')
            stage.write_text(json.dumps(result, indent=2, allow_nan=False) + '\n', encoding='utf8')
            stage.replace(dest)
