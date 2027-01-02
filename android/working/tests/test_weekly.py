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
import pages
from weekly import bump, changes, fingerprints, check_components


class SigningTest(unittest.TestCase):
    def test_atlas_validator_excludes_only_its_literal_prefix(self):
        pattern = rb'|\.\.|github_pat_|gh[pousr]_/i.test(text);'
        fixture = b'github_pat_example'
        data = pattern + b'\n' + fixture
        filtered = build.privacy_input('assets/atlas/render-job.mjs', data, None)
        self.assertEqual(filtered.count(b'github_pat_'), 1)
        self.assertTrue(filtered.endswith(fixture))
        self.assertEqual(build.privacy_input('assets/other', data, None), data)

    def test_only_the_current_compiler_marker_is_excluded_from_privacy_scan(self):
        digest = b'a' * 64
        marker = b'~~R8{"pg-map-id":"' + digest + b'"}'
        data = marker + b'\0' + digest
        with tempfile.TemporaryDirectory() as root:
            mapping = Path(root) / 'mapping.txt'
            mapping.write_bytes(b'# pg_map_id: ' + digest + b'\n# pg_map_hash: SHA-256 ' + digest + b'\n')
            self.assertEqual(build.privacy_input('classes.dex', data, mapping), b'~~R8{"pg-map-id":""}\0' + digest)
            self.assertEqual(build.privacy_input('assets/other', data, mapping), data)
            mapping.write_bytes(b'# pg_map_id: ' + b'b' * 64 + b'\n')
            self.assertEqual(build.privacy_input('classes.dex', data, mapping), data)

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
    def test_map_payload_excludes_ordinary_scripts(self):
        for name in ('atlas/countries.bin', 'annual/land.js', 'annual/terrain-hires/index.js', 'atlas/terrain/r23-4.js'):
            self.assertTrue(build.deferred(name))
        for name in ('time/terrain.js', 'atlas/app.mjs', 'annual/globe.js', 'atlas/terrain.css'):
            self.assertFalse(build.deferred(name))

    def test_icon_activity_is_internal_only(self):
        def activity(name, exported='false'):
            return f'E: activity\n  A: android:name(0x1)=".{name}"\n  A: android:exported(0x2)={exported}\n'
        old = activity('TimePunch') + activity('Ledger', 'true')
        check_components(old, 29)
        new = activity('AlbumPicker') + activity('IconStudio') + old
        check_components(new, 30)
        check_components(new, 31)
        previous = activity('IconStudio') + old
        check_components(previous, 32)
        check_components(previous, 38)
        service = activity('PunchService').replace('E: activity', 'E: service')
        check_components(previous + service, 39)
        for extra in ['', activity('PunchService'), service.replace('false', 'true'), service * 2]:
            with self.assertRaises(ValueError):
                check_components(previous + extra, 39)
        with self.assertRaises(ValueError):
            check_components(previous + service, 38)
        with self.assertRaises(ValueError):
            check_components(new, 32)
        for bad in [old, activity('AlbumPicker') + activity('IconStudio', 'true') + old, new + 'E: receiver\n',
                    new + activity('IconStudio'), new.replace('IconStudio', 'Other')]:
            with self.assertRaises(ValueError):
                check_components(bad, 30)

    @mock.patch.dict(os.environ, GIT_CONFIG_COUNT="0")
    def test_split_sources_pin_both_heads_and_reject_manifest_drift(self):
        import subprocess
        core = [k + '/index.html' for k in ('finance', 'life', 'time', 'learn', 'weekly')]
        globe = ['atlas/index.html', 'annual/globe.js']
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            ledger, atlas = root / 'ledger', root / 'atlas'
            manifest = root / 'assets.txt'
            manifest.write_text('\n'.join(core + globe), 'ascii')

            def commit(repo):
                subprocess.run(['git', '-C', repo, 'add', '.'], check=True)
                subprocess.run(['git', '-C', repo, '-c', 'user.name=Fixture', '-c',
                                'user.email=test@example.invalid', 'commit', '-qm', 'sample'], check=True)

            for repo in (ledger, atlas):
                subprocess.run(['git', 'init', '-q', '-b', 'main', repo], check=True)
                # Same names in both repositories must never cross the source boundary.
                for path in core + globe:
                    (repo/path).parent.mkdir(exist_ok=True)
                    (repo/path).write_bytes(repo.name.encode())
                (repo/'assets.txt').write_text('\n'.join(globe), 'ascii')
                commit(repo)

            with mock.patch.multiple(pages, PUBLIC=ledger.as_posix(), ATLAS=atlas.as_posix(), MANIFEST=manifest):
                dest = root / 'out'
                rev = pages.fetch_pages(dest)
                pages.check_head(rev)
                for name in core + globe:
                    self.assertEqual((dest/name).read_bytes(), b'ledger' if name in core else b'atlas')
                (atlas/'annual/globe.js').write_bytes(b'changed')
                commit(atlas)
                with self.assertRaises(ValueError):
                    pages.check_head(rev)
                updated = pages.fetch_pages(root/'new')
                self.assertEqual(updated.split(':')[0], rev.split(':')[0])
                self.assertNotEqual(updated.split(':')[1], rev.split(':')[1])
                (ledger/core[0]).write_bytes(b'changed')
                commit(ledger)
                with self.assertRaises(ValueError):
                    pages.check_head(updated)
                (atlas/'assets.txt').write_text('atlas/index.html', 'ascii')
                commit(atlas)
                with self.assertRaises(ValueError):
                    pages.fetch_pages(root/'invalid')

    def test_noop_and_changed(self):
        atlas = {'atlas/index.html': 'old', 'annual/globe.js': 'same'}
        self.assertEqual(changes(atlas, {**atlas, 'annual/globe.js': 'new'}), ['annual/globe.js'])
        old = {'finance/index.html': 'old', 'life/app.js': 'same'}
        self.assertEqual(changes(old, old.copy()), [])
        new = {**old, 'finance/index.html': 'new'}
        self.assertEqual(changes(old, new), ['finance/index.html'])

    def test_only_reviewed_atlas_additions_from_signed_baseline(self):
        old = {'atlas/index.html': 'old', 'life/app.js': 'same'}
        names = {'atlas/render-job.mjs', 'atlas/relief.js'}
        for key in ('175-57', '280-27', '283-29', '290-29', '296-39',
                    '296-40', '298-30', '300-30', '301-31', '318-35'):
            names.add(f'atlas/terrain/r{key}.js')
        new = {**old, **dict.fromkeys(names, 'approved')}
        tag = 'v1.2.1'
        self.assertEqual(changes(old, new, tag), sorted(names))
        for base, files in [('next', new), (tag, {**new, 'atlas/extra.js': 'unknown'}),
                            (tag, {k: v for k, v in new.items() if k != 'life/app.js'}),
                            (tag, {k: v for k, v in new.items() if k != 'atlas/relief.js'})]:
            with self.assertRaises(ValueError):
                changes(old, files, base)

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
