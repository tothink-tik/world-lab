"""All-electron controls at symmetric CH2 geometries.

No fit in this file.  Use core-valence functions for carbon and the
augmented valence basis for hydrogen.  The two spin branches have
identical core policy, field increment, coordinates and orbital basis.
"""

import argparse
import json
import time
from pathlib import Path

import numpy as np
import pyscf
from grid import CORE_SHAPE, CORE_TEST, HF_DENSITY, TEST
from pyscf import cc, gto, lib, scf
from sample import CH2, geometry


def basis(x):
    # PySCF supplies cc-pCVXZ and aug-cc-pVXZ as different libraries.
    # Add exactly the one diffuse primitive per l from the augmented set.
    cv = gto.basis.load('cc-pcv' + x + 'z', 'C')
    av = gto.basis.load('aug-cc-pv' + x + 'z', 'C')
    diffuse = []
    for angular in sorted(set(row[0] for row in av)):
        exponent = min(p[0] for row in av if row[0] == angular for p in row[1:])
        old = min(p[0] for row in cv if row[0] == angular for p in row[1:])
        if exponent >= old:
            raise ValueError('Unexpected carbon shell order')
        diffuse.append([angular, [exponent, 1.0]])
    return {'C': cv + diffuse, 'H': 'aug-cc-pv' + x + 'z'}


def hamiltonian(mol, f):
    return scf.RHF(mol).get_hcore() + f * mol.intor_symmetric('int1e_r', comp=3)[2]


def unrestricted_start(mol, x, f):
    if x == 'd':
        r = scf.RHF(mol)
        h = hamiltonian(mol, f)
        r.get_hcore = lambda *a, **kw: h
        r.conv_tol, r.conv_tol_grad, r.max_cycle = 1e-13, 1e-8, 120
        r.kernel()
        if not r.converged:
            raise RuntimeError('Initial RHF did not converge')
        n = mol.nelectron // 2
        dm = []
        for direction in [1, -1]:
            c = r.mo_coeff[:, :n].copy()
            c[:, -1] = c[:, -1] * np.cos(0.6) + direction * r.mo_coeff[:, n] * np.sin(0.6)
            dm.append(c @ c.T)
        return np.array(dm)
    # In diffuse bases the lowest virtual need not be the valence
    # partner. Project occupied spin orbitals, never energies or moments.
    small = gto.M(
        atom=mol.atom, unit=mol.unit, basis=basis('d'), verbose=0, max_memory=mol.max_memory
    )
    initial = reference(small, 'd', 'u', f)
    s = mol.intor_symmetric('int1e_ovlp')
    cross = gto.intor_cross('int1e_ovlp', mol, small)
    dm = []
    for coeff, occ in zip(initial.mo_coeff, initial.mo_occ):
        c = np.linalg.solve(s, cross @ coeff[:, occ > 0])
        gram = c.T @ s @ c
        p = c @ np.linalg.solve(gram, c.T)
        if abs(np.trace(p @ s) - mol.nelectron // 2) > 1e-8:
            raise RuntimeError('Invalid projected population')
        dm.append(p)
    return np.array(dm)


def reference(mol, x, mode, f):
    ref = scf.UHF(mol) if mode == 'u' else scf.RHF(mol)
    h = hamiltonian(mol, f)
    ref.get_hcore = lambda *a, **kw: h
    ref.conv_tol, ref.conv_tol_grad, ref.max_cycle = 1e-13, 1e-8, 120
    if x != 'd':
        ref.diis_space = 14

        def update(env):
            cycle = env['cycle'] + 1
            if cycle == 1 or not cycle % 5:
                print('iteration', x, mode, f, cycle, env['e_tot'], env['norm_gorb'], flush=True)

        ref.callback = update
    initial = unrestricted_start(mol, x, f) if mode == 'u' else None
    if x == '5' and f == 0:
        # Only for the zero-field density. A density-fitted start avoids
        # repeating expensive early direct integral builds. Never reuse
        # the fitted energy or density as an answer; converge direct HF.
        pre = (scf.UHF(mol) if mode == 'u' else scf.RHF(mol)).density_fit(
            auxbasis='aug-cc-pv5z-jkfit'
        )
        pre.get_hcore = ref.get_hcore
        pre.conv_tol = 1e-10
        pre.max_cycle = 45
        pre.kernel(dm0=initial)
        if pre.converged and (mode == 'r' or pre.spin_square()[0] > 0.1):
            initial = pre.make_rdm1()
        del pre
        # The density, not an energy difference, determines this term.
        # Retain the same strict orbital-gradient threshold.
        ref.conv_tol = 1e-11
    ref.kernel(dm0=initial)
    if not ref.converged:
        raise RuntimeError(f'SCF did not converge: {mode} {x} {f}')
    if mode == 'u' and ref.spin_square()[0] < 0.1:
        raise RuntimeError(f'Broken unrestricted determinant collapsed: {x} {f}')
    return ref


class ScaledDIIS(lib.diis.DIIS):
    """Rescale the stored amplitudes and their differences, never the CC equations.

    The absolute cutoff in the small DIIS eigenproblem can discard the
    last search directions for very small residuals. A power of two is
    exactly representable. Return the unscaled vector to PySCF so both
    convergence tests still operate in the original units.
    """

    def __init__(self, solver, scale, space):
        super().__init__(solver, incore=solver.incore_complete)
        self.scale = scale
        self.space = space

    def update(self, x, xerr=None):
        error = None if xerr is None else self.scale * xerr
        return super().update(self.scale * x, error) / self.scale


def checked_unrestricted(ref, x, hf, f):
    # The compact, stretched v04 case failed the ordinary UCCSD
    # criterion in the D basis. Check D and T, both field signs, with
    # two independent solves of the same unrestricted equations.
    results = []
    for scale, space in [(1024, 14), (4096, 10)]:
        solver = cc.UCCSD(ref, frozen=0)
        solver.diis = ScaledDIIS(solver, scale, space)
        solver.conv_tol, solver.conv_tol_normt, solver.max_cycle = 1e-12, 5e-9, 280
        eris = solver.ao2mo()
        start = 'mp2' if not results else 'zero'

        def progress(env):
            if env['istep'] and env['istep'] % 10 == 0:
                print(
                    'v04 UCCSD', x, f, start, env['istep'], env['eccsd'], env['normt'], flush=True
                )

        solver.callback = progress
        if start == 'zero':
            t1, t2 = solver.get_init_guess(eris)
            solver.kernel(
                t1=tuple(np.zeros_like(t) for t in t1),
                t2=tuple(np.zeros_like(t) for t in t2),
                eris=eris,
            )
        else:
            solver.kernel(eris=eris)
        if not solver.converged:
            raise RuntimeError(f'v04 UCCSD {x} {f} from {start} failed')
        vec = solver.amplitudes_to_vector(solver.t1, solver.t2)
        delta = solver.amplitudes_to_vector(*solver.update_amps(solver.t1, solver.t2, eris)) - vec
        residual = float(np.linalg.norm(delta))
        if not np.isfinite(residual) or residual >= solver.conv_tol_normt:
            raise RuntimeError(f'v04 UCCSD fixed-point residual {residual}')
        ccsd = float(hf + solver.e_corr)
        record = dict(
            start=start,
            scale=scale,
            space=space,
            cycles=solver.cycles,
            residual=residual,
            ccsd=ccsd,
            ccsdt=ccsd + float(solver.ccsd_t(eris=eris)),
        )
        print('v04 converged', x, f, record, flush=True)
        results.append(record)
        del solver, eris, delta, vec
    if any(abs(results[0][m] - results[1][m]) > 2e-11 for m in ('ccsd', 'ccsdt')):
        raise RuntimeError('Disagreement between the two unrestricted solves')
    return results


def compute(x, mode, sign, step, memory, hf_only, node='paper'):
    geom, unit, _ = geometry(node)
    mol = gto.M(atom=geom, unit=unit, basis=basis(x), verbose=1, max_memory=memory)
    f = step * sign
    nuclear = float(f * (mol.atom_charges() @ mol.atom_coords()[:, 2]))
    ref = reference(mol, x, mode, f)
    val = {
        'basis': x,
        'nao': int(mol.nao_nr()),
        'spin': mode,
        'field': f,
        'pyscf': pyscf.__version__,
        'referenceS2': float(ref.spin_square()[0]),
        'hf': float(ref.e_tot - nuclear),
    }
    if node != 'paper':
        val.update(key=node, geometry=CH2[node])
    if not sign:
        if not hf_only or x != '5':
            raise ValueError('Only the 5Z HF term can use a zero-field expectation')
        dm = np.asarray(ref.make_rdm1())
        if dm.ndim == 3:
            dm = dm.sum(axis=0)
        s = mol.intor_symmetric('int1e_ovlp')
        if abs(np.einsum('ij,ji->', dm, s) - mol.nelectron) > 1e-7:
            raise RuntimeError('HF electron count')
        # Analytic first derivative of stationary HF. Include both the
        # nuclear and electronic terms in the same origin and units.
        m = mol.atom_charges() @ mol.atom_coords()
        m -= np.einsum('xij,ji->x', mol.intor_symmetric('int1e_r', comp=3), dm)
        if np.linalg.norm(m[:2]) > 1e-6 or not 0.2 < m[2] < 1.1:
            raise RuntimeError('Unexpected dipole symmetry')
        chk = scf.hf.dip_moment(mol, dm, unit='AU', verbose=0)
        if np.linalg.norm(np.asarray(chk) - m) > 1e-9:
            raise RuntimeError('Inconsistent HF derivative')
        val['dipoleAU'] = m.tolist()
    print('SCF', val, flush=True)
    if node == 'v04' and mode == 'u' and not hf_only and x in ('d', 't'):
        val['repeats'] = checked_unrestricted(ref, x, val['hf'], f)
        for k in ['ccsd', 'ccsdt']:
            val[k] = val['repeats'][0][k]
        return val
    if not hf_only:
        solver = (cc.UCCSD if mode == 'u' else cc.CCSD)(ref, frozen=0)
        solver.diis_space = 14 if mode == 'u' else 10
        solver.conv_tol, solver.conv_tol_normt, solver.max_cycle = 1e-12, 5e-9, 280
        eris = solver.ao2mo()
        if x != 'd':

            def progress(env):
                if not env.get('istep', 1) % 10:
                    print('iteration CCSD', x, mode, f, env['istep'], flush=True)

            solver.callback = progress
        solver.kernel(eris=eris)
        if not solver.converged:
            raise RuntimeError('CCSD')
        val['ccsd'] = float(val['hf'] + solver.e_corr)
        val['ccsdt'] = float(val['ccsd'] + solver.ccsd_t(eris=eris))
    return val


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path)
    parser.add_argument('--memory', type=int, default=1420)
    parser.add_argument('--step', type=float, default=0.0001)
    parser.add_argument(
        '--orders', nargs='+', choices=['d', 't', 'q', '5'], default=['d', 't', '5']
    )
    parser.add_argument(
        '--node', '--nodes', nargs='+', choices=['g00', *CORE_SHAPE, *CORE_TEST], default=['paper']
    )
    parser.add_argument('--branches', nargs='+', choices=['r', 'u'], default=['r', 'u'])
    opt = parser.parse_args()
    opt.directory.mkdir(parents=True, exist_ok=True)
    print('PySCF', pyscf.__version__, 'threads', lib.num_threads(), flush=True)
    for key in opt.node:
        if key in TEST:
            CH2[key] = TEST[key]
        for x in opt.orders:
            for mode in opt.branches:
                signs = [0] if x == '5' and key in HF_DENSITY else [1, -1]
                for sign in signs:
                    prefix = '' if key == 'paper' else key + '-'
                    file = opt.directory / f'{prefix}core-{x}-{mode}-{sign}-{opt.step}.json'
                    if file.exists():
                        continue
                    t0 = time.monotonic()
                    row = compute(x, mode, sign, opt.step, opt.memory, x == '5', key)
                    tmp = file.with_suffix('.tmp')
                    tmp.write_text(
                        json.dumps(row, indent=2, allow_nan=False) + '\n', encoding='utf8'
                    )
                    tmp.replace(file)
                    print(round(time.monotonic() - t0, 1), row, flush=True)
