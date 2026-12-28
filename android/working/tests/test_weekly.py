import os
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import build
import signing
import weekly
from weekly import bump, changes, fingerprints, check_components


class SigningTest(unittest.TestCase):
    def test_missing_key_never_creates_material(self):
        with tempfile.TemporaryDirectory() as root, mock.patch.dict(os.environ, LOCALAPPDATA=root):
            with self.assertRaises(SystemExit):
                signing.local_key(signing.OFFICIAL)
            self.assertEqual(list(Path(root).iterdir()), [])

    def test_wrong_local_pin_stops_before_compiling(self):
        with mock.patch.object(signing, 'local_key', return_value=('fixture', 'dummy')), \
                mock.patch.object(signing, 'certificate', return_value='0'*64), \
                mock.patch.object(signing.subprocess, 'run') as command:
            with self.assertRaisesRegex(ValueError, 'SHA-256 mismatch'):
                build.build(signing.OFFICIAL)
            command.assert_not_called()

    def test_wrong_ci_pin_stops_before_signing(self):
        with tempfile.TemporaryDirectory() as root:
            env = {'RUNNER_TEMP': root, 'LEDGER_PUBLIC_KEYSTORE_B64': 'dGVzdA==', 'LEDGER_PUBLIC_STORE_PASSWORD': 'dummy'}
            with mock.patch.dict(os.environ, env), mock.patch.object(signing, 'package_info'), \
                    mock.patch.object(signing, 'certificate', return_value='0'*64), \
                    mock.patch.object(signing.subprocess, 'run') as command:
                with self.assertRaisesRegex(ValueError, 'SHA-256 mismatch'):
                    weekly.sign('input.apk', Path(root)/'out.apk')
                command.assert_not_called()
                self.assertEqual(list(Path(root).iterdir()), [])

    def test_wrong_application_never_reaches_keytool(self):
        with mock.patch.object(signing.subprocess, 'check_output', return_value="package: name='other' versionCode='42' versionName='1.0.0'"), \
                mock.patch.object(signing.subprocess, 'run') as command:
            with self.assertRaises(ValueError):
                signing.sign_apk('input.apk', 'out.apk', 'fixture', 'dummy')
            command.assert_not_called()

    def test_wrong_or_extra_signer_keeps_previous_output(self):
        line = 'Signer #1 certificate SHA-256 digest: '
        with tempfile.TemporaryDirectory() as root, mock.patch.object(signing, 'package_info'), \
                mock.patch.object(signing, 'certificate', return_value=signing.CERT):
            dest = Path(root)/'out.apk'
            dest.write_bytes(b'prior')
            def fake_sign(args, **kwargs):
                self.assertEqual(args[args.index('--ks-key-alias')+1], signing.ALIAS)
                Path(args[args.index('--out')+1]).write_bytes(b'bad')
            for certs in ['', line+'0'*64, line+signing.CERT+'\n'+line+'0'*64]:
                with mock.patch.object(signing.subprocess, 'run', side_effect=fake_sign), \
                        mock.patch.object(signing.subprocess, 'check_output', return_value=certs):
                    with self.assertRaisesRegex(ValueError, 'Unexpected APK signing'):
                        signing.sign_apk('input.apk', dest, 'fixture', 'dummy')
                    self.assertEqual(dest.read_bytes(), b'prior')
                    self.assertEqual(list(Path(root).iterdir()), [dest])

    def test_preview_has_an_independent_identity(self):
        with tempfile.TemporaryDirectory() as root, mock.patch.object(signing, 'key_folder', return_value=Path(root)):
            pin = Path(root)/'public-test.sha256'
            for module in ('working', 'standalone'):
                self.assertTrue(signing.PACKAGES[module].startswith('cn.ledger.mobile.preview'))
                pin.write_text(signing.CERT, encoding='ascii')
                with self.assertRaises(ValueError):
                    signing.signer(module)
                pin.write_text('a'*64, encoding='ascii')
                self.assertEqual(signing.signer(module), ('preview', 'a'*64))
                with self.assertRaises(SystemExit):
                    signing.local_key(module)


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
