"""Independent checks on numerical provenance, coverage and holdout isolation.

Run without writing files. Only NumPy and the standard library are needed.
"""

import copy
import unittest

import fit
import fit_reference as ref
import numpy as np


class Validation(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.old = ref.load(fit.LEDGER)['points']
        cls.new = ref.load(ref.LEDGER)
        ref.validate(cls.new, cls.old)

    def test_audit_labels_cannot_change_training(self):
        baseline = ref.build(self.old, self.new)
        # Remove the labels altogether. Training must still run, including
        # any tuning. Do not inject synthetic truth into a published table.
        subset = copy.deepcopy(self.old)
        fields = copy.deepcopy(self.new)
        del fields['sources']
        for k in ref.C_HOLD:
            subset.pop(k, None)
            del fields['spin'][k]
        for d in ref.HOLD_N + ref.NEW_N:
            subset.pop(f'n{d}', None)
            del fields['direction'][f'n{d}']
        self.assertEqual(ref.build(subset, fields), baseline)

    def test_source_distances_and_controls_are_checked(self):
        bad = copy.deepcopy(self.new)
        bad['sources']['hr46']['bohr'] += 1e-5
        with self.assertRaises(ValueError):
            ref.validate(bad, self.old)
        bad = copy.deepcopy(self.new)
        del bad['sources']['hh']['fields']['qcc']['+x']
        with self.assertRaises(ValueError):
            ref.validate(bad, self.old)

    def test_independent_v04_checks_cannot_be_removed(self):
        values = ref.load(ref.check_core.RAW)['v04']
        geometry = ref.coords('v04', self.old)
        ref.check_core.compute(values, 'v04', geometry)
        row = next(t for t in values if t['spin'] == 'u' and t['basis'] == 'd')
        tests = row['repeats']
        tests[1]['ccsdt'] += 1e-9
        with self.assertRaises(ValueError):
            ref.check_core.compute(values, 'v04', geometry)
        del row['repeats']
        with self.assertRaises(ValueError):
            ref.check_core.compute(values, 'v04', geometry)

    def test_wrong_geometry_and_one_sided_samples_are_rejected(self):
        for key in ref.C_HOLD:
            bad = copy.deepcopy(self.new)
            bad['spin'][key]['geometry'][0] += 0.01
            with self.assertRaises(ValueError):
                ref.validate(bad, self.old)
            bad = copy.deepcopy(self.new)
            del bad['spin'][key]['pure']['-z']
            with self.assertRaises(ValueError):
                ref.validate(bad, self.old)
        for n in ref.NEW_N + ref.HOLD_N:
            bad = copy.deepcopy(self.new)
            del bad['direction'][f'n{n}']['tcc' if n in ref.NEW_N else 'qcc']['+x']
            with self.assertRaises(ValueError):
                ref.validate(bad, self.old)

    def test_spin_root_and_field_step_are_checked(self):
        for k in ['initialS2', 'casscf', 'finalS2']:
            bad = copy.deepcopy(self.new)
            bad['spin']['g00']['pure']['+z']['uno'][k] = 0 if k == 'initialS2' else 1
            with self.assertRaises(ValueError):
                ref.validate(bad, self.old)
        bad = copy.deepcopy(self.new)
        bad['step'] *= 0.5
        with self.assertRaises(ValueError):
            ref.validate(bad, self.old)

    def test_only_one_start_changes_under_perturbation(self):
        shift = ref.shift_from_center(self.old)
        before = ref.ch_model(self.old, self.new, shift)
        changed = copy.deepcopy(self.new)
        changed['spin']['g00']['pure']['+z']['uno']['casscf'] += 1e-7
        after = ref.ch_model(self.old, changed, shift)
        for name in ['r', 'u', 'sr', 'transfer', 'shift', 'offset', 'shape']:
            self.assertEqual(before[name], after[name])
        self.assertNotEqual(before['su'], after['su'])
        coords = ref.coords('paper', self.old)
        a, b = [ref.ch_eval(c, coords) for c in [before, after]]
        np.testing.assert_array_equal(a['mr'], b['mr'])
        self.assertGreater(np.linalg.norm(a['mu'] - b['mu']), 1e-6)

    def test_orthogonal_field_samples_independently_determine_components(self):
        base = ref.n_model(self.old, self.new, 'q')
        direction = copy.deepcopy(self.new)
        direction['direction']['n2100']['qcc']['+x']['ccsdt'] += 1e-8
        adjusted = ref.n_model(self.old, direction, 'q')
        self.assertEqual(base[0], adjusted[0])
        self.assertNotEqual(base[1], adjusted[1])

    def test_high_basis_mp2_changes_only_extrapolated_models(self):
        base = ref.build(self.old, self.new)
        changed = copy.deepcopy(self.new)
        changed['direction']['n2100']['5mp2']['+x']['mp2'] += 1e-8
        new = ref.build(self.old, changed)
        self.assertEqual(base['ch2'], new['ch2'])
        for k in ['tz', 'qz']:
            self.assertEqual(base['n2'][k], new['n2'][k])
        self.assertNotEqual(base['n2']['split'], new['n2']['split'])
        self.assertNotEqual(base['n2']['core'][1], new['n2']['core'][1])
        self.assertEqual(base['n2']['core'][0], new['n2']['core'][0])

    def test_core_correlation_increment_is_independent_of_trace_models(self):
        base = ref.build(self.old, self.new)
        changed = copy.deepcopy(self.new)
        cv = changed['direction']['n2100']['cv']
        for tag, gain in [('+z', 1), ('-z', 1), ('2z', 4)]:
            cv[tag]['ae'] += 1e-8 * gain
        ref.validate(changed, self.old)
        modified = ref.build(self.old, changed)
        self.assertNotEqual(base['n2']['core'][0], modified['n2']['core'][0])
        modified['n2']['core'][0] = base['n2']['core'][0]
        self.assertEqual(base, modified)
        cv['2z']['ae'] += 1e-6
        with self.assertRaises(ValueError):
            ref.validate(changed, self.old)
        del cv['-z']
        with self.assertRaises(ValueError):
            ref.validate(changed, self.old)

    def test_complete_composite_does_not_reuse_a_prediction(self):
        # A different high-basis energy in a holdout changes the validation
        # split, with all fitted coefficients staying identical.
        copy_of = copy.deepcopy(self.new)
        copy_of['direction']['n2160']['5mp2']['+x']['mp2'] += 1e-8
        self.assertEqual(ref.build(self.old, self.new), ref.build(self.old, copy_of))
        a, b = (ref.composite(2160, self.old, t) for t in (self.new, copy_of))
        self.assertAlmostEqual(a[0], b[0])
        self.assertNotAlmostEqual(a[1], b[1])
        del copy_of['direction']['n2160']['tmp2']['+x']
        with self.assertRaises(ValueError):
            ref.validate(copy_of, self.old)

    def test_only_one_reference_shift_uses_its_center(self):
        ref_ch = ref.ch_model(self.old, self.new, ref.shift_from_center(self.old))
        changed = copy.deepcopy(self.new)
        for row in changed['center']:
            if row['spin'] == 'u' and row['basis'] == '5' and row['field'] > 0:
                row['hf'] += 1e-8
        mod = ref.ch_model(self.old, changed, ref.shift_from_center(self.old))
        self.assertNotEqual(mod['offset']['u'], ref_ch['offset']['u'])
        self.assertNotEqual(mod['shape']['u'], ref_ch['shape']['u'])
        mod['offset']['u'] = ref_ch['offset']['u']
        mod['shape']['u'] = ref_ch['shape']['u']
        self.assertEqual(mod, ref_ch)
        changed['center'][0]['key'] = 'paper'
        with self.assertRaises(ValueError):
            ref.validate(changed, self.old)

    def test_geometry_adjustment_is_an_independent_calculation(self):
        shift = ref.shift_from_center(self.old)
        base = ref.ch_model(self.old, self.new, shift)
        changed = copy.deepcopy(self.new)
        row = next(e for e in changed['shape']['g04'] if e['spin'] == 'u' and e['basis'] == '5')
        row['dipoleAU'][2] += 1e-5
        adjust = ref.ch_model(self.old, changed, shift)
        self.assertNotEqual(adjust['shape']['u'], base['shape']['u'])
        self.assertEqual(adjust['shape']['r'], base['shape']['r'])
        self.assertEqual(adjust['offset'], base['offset'])
        np.testing.assert_array_equal(
            ref.ch_eval(adjust, ref.coords('g00', self.old))['cu'],
            ref.ch_eval(base, ref.coords('g00', self.old))['cu'],
        )
        row['dipoleAU'][0] = 0.01
        with self.assertRaises(ValueError):
            ref.validate(changed, self.old)


if __name__ == '__main__':
    unittest.main()
