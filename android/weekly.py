"""Publish updates to the five bundled sites and AtlasLedger in the public Android app."""
import base64
import hashlib
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

from signing import identity, sign_apk, check_components, package_info as public_package
from build import ROOT, bundle
from pages import check_head

MANIFEST = ROOT / 'working/AndroidManifest.xml'
VERSION = r'(\d+\.\d+\.)(\d+)'
SITES = ('finance', 'life', 'time', 'learn', 'weekly', 'atlas')


def fingerprints(data):
    result = {}
    for line in data.decode('ascii').splitlines():
        name, oid = line.split()
        if name in result or not re.fullmatch('[a-f0-9]{40}', oid):
            raise ValueError('Invalid blob list')
        result[name] = oid
    return result


# Only the exact additions reviewed against the last signed APK are eligible.
REVIEWED_ADDITIONS = {
    'atlas/relief.js',
    'atlas/render-job.mjs',
    'atlas/terrain/r175-57.js',
    'atlas/terrain/r280-27.js',
    'atlas/terrain/r283-29.js',
    'atlas/terrain/r290-29.js',
    'atlas/terrain/r296-39.js',
    'atlas/terrain/r296-40.js',
    'atlas/terrain/r298-30.js',
    'atlas/terrain/r300-30.js',
    'atlas/terrain/r301-31.js',
    'atlas/terrain/r318-35.js',
}


def changes(old, new, tag=None):
    if (tag == 'v1.2.1' and new.keys() - old.keys() == REVIEWED_ADDITIONS
            and old.keys() <= new.keys()):
        old = {**old, **dict.fromkeys(REVIEWED_ADDITIONS)}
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
    with tempfile.TemporaryDirectory() as tmp:
        assets = Path(tmp)
        rev = bundle(assets)
        blobs = fingerprints((assets / 'mobile/blobs.txt').read_bytes())
    if os.environ.get('GITHUB_SHA', rev.split(':')[0]) != rev.split(':')[0]:
        raise ValueError('Workflow checkout is not the selected Ledger main')
    changed = changes(old, blobs, tag)
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf8') as out:
        print(f'revision={rev}', file=out)
    print(f'{tag}: {len(changed)} changed files out of {len(blobs)}', *changed, sep='\n')
    if not changed:
        return
    version, xml = bump(MANIFEST.read_text('utf8'), previous, code)
    MANIFEST.write_text(xml, encoding='utf8')
    ledger, atlas = rev.split(':')
    notes = (f'下载 **Ledger-{version}.apk** 安装，支持 Android 10 及以上。沿用公开版签名，可直接覆盖升级。\n\n'
             + f'[Ledger](https://github.com/He1senbergg/Ledger/commit/{ledger}) · '
             + f'[AtlasLedger](https://github.com/He1senbergg/AtlasLedger/commit/{atlas})\n\n'
             + '### 内置网页更新\n\n' + '\n'.join('- ' + n for n in changed)
             + f'\n\n五个账本及足迹共 {len(blobs)} 个资源已核验。versionCode {code+1}，上版 {tag}。\n\n'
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
        sign_apk(source, dest, store, password)


def verify(apk, version, code, rev):
    if identity(apk) != (version, int(code)):
        raise ValueError('Unexpected version')
    with tempfile.TemporaryDirectory() as tmp, zipfile.ZipFile(apk) as z:
        root = Path(tmp)
        if bundle(root) != rev:
            raise ValueError('Web sources changed before verification')
        blobs = fingerprints((root / 'mobile/blobs.txt').read_bytes())
        expected = {'assets/' + p.relative_to(root).as_posix(): p for p in root.rglob('*') if p.is_file()}
        actual = [n for n in z.namelist() if n.startswith('assets/') and not n.endswith('/')]
        if (z.testzip() or sorted(actual) != sorted(expected)
                or any(z.read(n) != p.read_bytes() for n, p in expected.items())
                or fingerprints(z.read('assets/mobile/blobs.txt')) != blobs):
            raise ValueError('Bundled files do not match main')
        for site in SITES:
            print(site, sum(name.startswith(site + '/') for name in blobs), 'verified')
    check_head(rev)
    digest = hashlib.sha256(Path(apk).read_bytes()).hexdigest()
    Path(str(apk) + '.sha256').write_bytes(f'{digest}  {Path(apk).name}\n'.encode('ascii'))
    print(version, code, digest)


if __name__ == '__main__':
    {'plan': plan, 'inspect': public_package, 'sign': sign, 'verify': verify, 'head': check_head}[sys.argv[1]](*sys.argv[2:])
