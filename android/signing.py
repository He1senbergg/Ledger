"""One signing policy for local builds and CI. Pins are SHA-256 of DER certificates."""
import hashlib
import os
from pathlib import Path
import re
import subprocess
import tempfile

CERT = '1d7ac382ec25224df77a8685a3f70369e26e3db4ee3c367030e59a01bf36f9bc'

OFFICIAL = 'release'
PACKAGES = {'release': 'cn.ledger.mobile', 'standalone': 'cn.ledger.mobile.preview',
            'working': 'cn.ledger.mobile.preview.dev'}
ALIAS = 'release'


def key_folder():
    return Path(os.environ.get('LOCALAPPDATA') or Path.home()/'.local/share')/'LedgerDev'/'signing'


def local_key(module):
    folder = key_folder()
    official = module in ('release', 'init-release-signing')
    name = 'release' if official else 'public-test'
    alias = ALIAS if official else 'preview'
    store, password = folder/(name+'.p12'), folder/(name+'.pass')
    pin = folder/'public-test.sha256'
    if module in ('init-release-signing', 'init-test-signing'):
        import secrets
        if store.exists() or password.exists() or (not official and pin.exists()):
            raise SystemExit('Refusing to overwrite signing material.')
        folder.mkdir(parents=True, exist_ok=True, mode=0o700)
        with password.open('x') as f:
            os.chmod(password, 0o600)
            f.write(secrets.token_hex(20))
        secret = password.read_text().strip()
        subprocess.run(['keytool', '-genkeypair', '-alias', alias, '-keystore', store,
                        '-storetype', 'PKCS12', '-storepass:env', 'APK_PASS', '-keyalg', 'RSA',
                        '-keysize', '3072', '-validity', '10950' if official else '3650',
                        '-dname', 'CN=Ledger Android' if official else 'CN=Local Testing'],
                       env=dict(os.environ, APK_PASS=secret), check=True)
        fingerprint = certificate(store, secret, alias)
        if not official:
            with pin.open('x', encoding='ascii') as f:
                f.write(fingerprint)
        print('New certificate SHA-256:', fingerprint)
        return
    if not store.is_file() or not password.is_file() or (not official and not pin.is_file()):
        raise SystemExit('Missing ' + name + ' signing files. Restore from backup or explicitly initialize a new app.')
    return store, password.read_text().strip()


def signer(module):
    if module == OFFICIAL:
        return ALIAS, CERT
    if module not in PACKAGES:
        raise ValueError('Unsupported public build variant')
    expected = (key_folder()/'public-test.sha256').read_text('ascii').strip()
    if expected == CERT or not re.fullmatch('[a-f0-9]{64}', expected):
        raise ValueError('Invalid preview certificate pin')
    return 'preview', expected


def certificate(store, password, alias):
    if not password:
        raise ValueError('Missing signing password')
    result = subprocess.run(['keytool', '-exportcert', '-storetype', 'PKCS12', '-keystore', store,
                             '-alias', alias, '-storepass:env', 'APK_PASS'],
                            env=dict(os.environ, APK_PASS=password), capture_output=True)
    if result.returncode or not result.stdout:
        raise ValueError('Cannot read expected signing certificate. Check the keystore, alias and password.')
    return hashlib.sha256(result.stdout).hexdigest()


def check_key(store, password, alias, expected):
    if certificate(store, password, alias) != expected:
        raise ValueError('Signing certificate SHA-256 mismatch. Refusing to sign.')


def tool(name):
    suffix = ('.bat' if name == 'apksigner' else '.exe') if os.name == 'nt' else ''
    return Path(os.environ.get('BUILD_TOOLS', '')) / (name + suffix)


def check_components(tree, code, package=PACKAGES[OFFICIAL]):
    expected = {'.TimePunch': 'false', '.Ledger': 'true'}
    if code >= 30:
        expected['.IconStudio'] = 'false'
    if code in (30, 31):
        expected['.AlbumPicker'] = 'false'
    if code >= 39:
        expected['.PunchService'] = 'false'
    components = []
    for kind, attrs in re.findall(r'E: (activity(?:-alias)?|receiver|service|provider)\b([^\n]*(?:\n\s*A:[^\n]*)*)', tree):
        name = re.search(r'android:name\([^)]*\)="([^"]+)"', attrs)
        exported = re.search(r'android:exported\([^)]*\)=(true|false)', attrs)
        if not name or not exported:
            raise ValueError('Unexpected public Android component')
        # AGP expands relative component names. Accept only the exact installed namespace.
        component = name[1]
        if component.startswith(package + '.'):
            component = component[len(package):]
        if kind != ('service' if component == '.PunchService' else 'activity'):
            raise ValueError('Unexpected public Android component type')
        components.append((component, exported[1]))
    if sorted(components) != sorted(expected.items()):
        raise ValueError('Review public Android components before releasing')


def package_info(apk, module=OFFICIAL, sdk=tool):
    tree = subprocess.check_output([sdk('aapt2'), 'dump', 'xmltree', apk, '--file', 'AndroidManifest.xml'], encoding='utf8')
    info = subprocess.check_output([sdk('aapt2'), 'dump', 'badging', apk], encoding='utf8')
    package = re.escape(PACKAGES[module])
    match = re.match(r"package: name='%s' versionCode='(\d+)' versionName='(\d+\.\d+\.\d+)%s'"
                     % (package, "" if module == OFFICIAL else "-local"), info)
    expected = ['android.permission.INTERNET']
    if match and int(match[1]) in (30, 31):
        expected.extend(['android.permission.READ_EXTERNAL_STORAGE', 'android.permission.READ_MEDIA_IMAGES',
                         'android.permission.READ_MEDIA_VISUAL_USER_SELECTED'])
    if not match or sorted(re.findall(r"^uses-permission[^:]*: name='([^']+)'", info, re.M)) != sorted(expected):
        raise ValueError('Unexpected public application ID or permissions')
    check_components(tree, int(match[1]), PACKAGES[module])
    return match[2], int(match[1])


def verify_signer(apk, expected, sdk=tool):
    output = subprocess.check_output([sdk('apksigner'), 'verify', '--print-certs', apk], text=True)
    if re.findall(r'certificate SHA-256 digest: (\w+)', output) != [expected]:
        raise ValueError('Unexpected APK signing certificate')


def identity(apk):
    verify_signer(apk, CERT)
    return package_info(apk)


def sign_apk(source, dest, store, password, module=OFFICIAL, sdk=tool):
    alias, expected = signer(module)
    before = package_info(source, module, sdk)
    check_key(store, password, alias, expected)
    # Never put unverified output at the requested path, even when replacing an older APK.
    with tempfile.TemporaryDirectory(dir=Path(dest).parent) as tmp:
        apk = Path(tmp)/'signed.apk'
        subprocess.run([sdk('apksigner'), 'sign', '--ks', store, '--ks-key-alias', alias,
                        '--ks-pass', 'env:APK_PASS', '--out', apk, source],
                       env=dict(os.environ, APK_PASS=password), check=True)
        verify_signer(apk, expected, sdk)
        if package_info(apk, module, sdk) != before:
            raise ValueError('APK identity changed during signing')
        apk.replace(dest)
