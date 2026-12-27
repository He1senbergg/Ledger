"""Publish updates to the five bundled sites in the public Android app."""
import base64
import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

from build import ROOT, ASSET, bundle

MANIFEST = ROOT / 'working/AndroidManifest.xml'
CERT = '1d7ac382ec25224df77a8685a3f70369e26e3db4ee3c367030e59a01bf36f9bc'
VERSION = r'(\d+\.\d+\.)(\d+)'
TOOLS = Path(os.environ.get('BUILD_TOOLS', ''))
SITES = ('finance', 'life', 'time', 'learn', 'weekly')


def tool(name):
    return TOOLS / (name + ('.bat' if name == 'apksigner' else '.exe') if os.name == 'nt' else name)


def check_components(tree, code):
    expected = {'.TimePunch': 'false', '.Ledger': 'true'}
    if code >= 30:
        expected['.IconStudio'] = 'false'
    if code in (30, 31):
        expected['.AlbumPicker'] = 'false'
    components = []
    for kind, attrs in re.findall(r'E: (activity(?:-alias)?|receiver|service|provider)\b([^\n]*(?:\n\s*A:[^\n]*)*)', tree):
        name = re.search(r'android:name\([^)]*\)="([^"]+)"', attrs)
        exported = re.search(r'android:exported\([^)]*\)=(true|false)', attrs)
        if kind != 'activity' or not name or not exported:
            raise ValueError('Unexpected public Android component')
        components.append((name[1], exported[1]))
    if sorted(components) != sorted(expected.items()):
        raise ValueError('Review public Android components before releasing')


def public_package(apk):
    tree = subprocess.check_output([tool('aapt2'), 'dump', 'xmltree', apk, '--file', 'AndroidManifest.xml'], encoding='utf8')
    info = subprocess.check_output([tool('aapt2'), 'dump', 'badging', apk], encoding='utf8')
    match = re.match(r"package: name='cn\.ledger\.mobile' versionCode='(\d+)' versionName='(\d+\.\d+\.\d+)'", info)
    expected = ['android.permission.INTERNET']
    if match and int(match[1]) in (30, 31):
        expected.extend(['android.permission.READ_EXTERNAL_STORAGE', 'android.permission.READ_MEDIA_IMAGES',
                         'android.permission.READ_MEDIA_VISUAL_USER_SELECTED'])
    if not match or sorted(re.findall(r"^uses-permission[^:]*: name='([^']+)'", info, re.M)) != sorted(expected):
        raise ValueError('Unexpected public application ID or permissions')
    check_components(tree, int(match[1]))
    return match[2], int(match[1])


def identity(apk):
    certs = subprocess.check_output([tool('apksigner'), 'verify', '--print-certs', apk], text=True)
    if re.findall(r'certificate SHA-256 digest: (\w+)', certs) != [CERT]:
        raise ValueError('Expected the published Ledger release certificate')
    return public_package(apk)


def snapshot():
    """Compare the reviewed list to Git objects at the checked-out main revision."""
    tree = subprocess.check_output(['git', 'ls-tree', '-r', 'HEAD', '--', *SITES], encoding='utf8')
    blobs = {}
    for entry in tree.splitlines():
        meta, name = entry.split('\t', 1)
        if ASSET.fullmatch(name) and not name.endswith('/sw.js'):
            mode, kind, oid = meta.split()
            if mode not in ('100644', '100755') or kind != 'blob':
                raise ValueError('Unexpected Git entry: ' + name)
            blobs[name] = oid
    expected = (ROOT / 'assets.txt').read_text('ascii').splitlines()
    if sorted(expected) != sorted(blobs) or not all(f'{key}/index.html' in blobs for key in SITES):
        raise ValueError('Review android/assets.txt against main: ' + ', '.join(sorted(set(expected) ^ blobs.keys())))
    return blobs


def fingerprints(data):
    result = {}
    for line in data.decode('ascii').splitlines():
        name, oid = line.split()
        if name in result or not re.fullmatch('[a-f0-9]{40}', oid):
            raise ValueError('Invalid blob list')
        result[name] = oid
    return result


def changes(old, new):
    if old.keys() != new.keys():
        raise ValueError('File list changed. Review the manifest and release manually.')
    return sorted(name for name in new if old[name] != new[name])


def bump(xml, previous, code):
    match = re.fullmatch(VERSION, previous)
    version = match[1] + str(int(match[2]) + 1)
    target = (version + '-local', str(code + 1))
    # A retry after pushing the manifest must reuse the pending version.
    names = ('versionName', 'versionCode')
    source = tuple(re.findall('android:' + name + '="([^"]+)"', xml) for name in names)
    if source == ([target[0]], [target[1]]):
        return version, xml
    if source != ([previous + '-local'], [str(code)]):
        raise ValueError('Manifest diverged from latest release')
    for name, value in zip(names, target):
        xml = re.sub('android:' + name + '="[^"]+"', f'android:{name}="{value}"', xml)
    return version, xml


def plan(apk, tag):
    previous, code = identity(apk)
    if tag != 'v' + previous:
        raise ValueError('Release tag does not match APK')
    with zipfile.ZipFile(apk) as z:
        old = fingerprints(z.read('assets/mobile/blobs.txt'))
    blobs = snapshot()
    changed = changes(old, blobs)
    print(f'{tag}: {len(changed)} changed files out of {len(blobs)}', *changed, sep='\n')
    if not changed:
        return
    version, xml = bump(MANIFEST.read_text('utf8'), previous, code)
    MANIFEST.write_text(xml, encoding='utf8')
    notes = (f'下载 **Ledger-{version}.apk** 安装，支持 Android 10 及以上。沿用公开版签名，可直接覆盖升级。\n\n'
             + '### 内置网页更新\n\n' + '\n'.join('- ' + n for n in changed)
             + f'\n\n五个账本共 {len(blobs)} 个资源已核验。versionCode {code+1}，上版 {tag}。\n\n'
             + '本项目采用 MITNC-1.1 许可证，第三方资源遵循各自的许可。\n')
    Path(os.environ['RUNNER_TEMP'], 'notes.md').write_text(notes, encoding='utf8')
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf8') as out:
        print(f'version={version}\ncode={code+1}\nbase={tag}', file=out)


def sign(source, dest):
    key = base64.b64decode(os.environ.pop('LEDGER_PUBLIC_KEYSTORE_B64'), validate=True)
    password = os.environ.pop('LEDGER_PUBLIC_STORE_PASSWORD')
    if not key or not password:
        raise ValueError('Signing secrets missing')
    with tempfile.TemporaryDirectory(dir=os.environ['RUNNER_TEMP']) as tmp:
        store = Path(tmp) / 'release.p12'
        with store.open('xb') as f:
            os.chmod(store, 0o600)
            f.write(key)
        subprocess.run([tool('apksigner'), 'sign', '--ks', store, '--ks-key-alias', 'release',
                        '--ks-pass', 'env:APK_PASS', '--out', dest, source],
                       env=dict(os.environ, APK_PASS=password), check=True)


def verify(apk, version, code):
    if identity(apk) != (version, int(code)):
        raise ValueError('Unexpected version')
    blobs = snapshot()
    with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(apk) as z:
        root = Path(tmp)
        bundle(root)
        expected = {'assets/' + p.relative_to(root).as_posix(): p for p in root.rglob('*') if p.is_file()}
        actual = [n for n in z.namelist() if n.startswith('assets/') and not n.endswith('/')]
        if (z.testzip() or sorted(actual) != sorted(expected)
                or any(z.read(n) != p.read_bytes() for n, p in expected.items())
                or fingerprints(z.read('assets/mobile/blobs.txt')) != blobs):
            raise ValueError('Bundled files do not match main')
        for site in SITES:
            print(site, sum(name.startswith(site + '/') for name in blobs), 'verified')
    digest = hashlib.sha256(Path(apk).read_bytes()).hexdigest()
    Path(str(apk) + '.sha256').write_bytes(f'{digest}  {Path(apk).name}\n'.encode('ascii'))
    print(version, code, digest)


if __name__ == '__main__':
    {'plan': plan, 'inspect': public_package, 'sign': sign, 'verify': verify}[sys.argv[1]](*sys.argv[2:])
