import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from weekly import bump, changes, fingerprints, check_components


class WeeklyTest(unittest.TestCase):
    def test_icon_activity_is_internal_only(self):
        def activity(name, exported='false'):
            return f'E: activity\n  A: android:name(0x1)=".{name}"\n  A: android:exported(0x2)={exported}\n'
        old = activity('TimePunch') + activity('Ledger', 'true')
        check_components(old, 29)
        new = activity('AlbumPicker') + activity('IconStudio') + old
        check_components(new, 30)
        check_components(new, 31)
        check_components(activity('IconStudio') + old, 32)
        with self.assertRaises(ValueError):
            check_components(new, 32)
        for bad in [old, activity('AlbumPicker') + activity('IconStudio', 'true') + old, new + 'E: receiver\n',
                    new + activity('IconStudio'), new.replace('IconStudio', 'Other')]:
            with self.assertRaises(ValueError):
                check_components(bad, 30)

    def test_noop_and_changed(self):
        old = {'finance/index.html': 'old', 'life/app.js': 'same'}
        self.assertEqual(changes(old, old.copy()), [])
        new = {**old, 'finance/index.html': 'new'}
        self.assertEqual(changes(old, new), ['finance/index.html'])

    def test_manifest_review(self):
        for old, new in [({}, {'new': 'x'}), ({'removed': 'x'}, {}), ({'a': 'x'}, {'b': 'x'})]:
            with self.assertRaises(ValueError):
                changes(old, new)
        for data in [b'a bad', (b'a ' + b'0'*40 + b'\n')*2]:
            with self.assertRaises(ValueError):
                fingerprints(data)

    def test_version_retry_and_conflict(self):
        xml = '<manifest android:versionName="2.1.9-local" android:versionCode="77"/>'
        version, updated = bump(xml, '2.1.9', 77)
        self.assertEqual(version, '2.1.10')
        self.assertEqual(updated, xml.replace('2.1.9', '2.1.10').replace('77', '78'))
        self.assertEqual(bump(updated, '2.1.9', 77), (version, updated))
        with self.assertRaises(ValueError):
            bump(xml, '2.1.9', 80)


if __name__ == '__main__':
    unittest.main()
