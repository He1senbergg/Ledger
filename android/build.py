"""Gradle Android build, no device access. Requires JDK 17+."""
from pathlib import Path
from contextlib import contextmanager
from io import BytesIO
import re, os, sys, subprocess, tempfile, zipfile, hashlib, shutil
if __package__:
    from . import apk_check
    from . import signing
else:
    import apk_check
    import signing

ROOT=Path(__file__).resolve().parent
ASSET=re.compile(r'(?:atlas/(?:[a-zA-Z0-9-]+[.](?:m?js|html|css|svg)|(?:countries|districts|places-us)[.]bin|terrain/(?:index|r[0-9]+-[0-9]+)[.]js|BOUNDARIES[.]md)|annual/(?:(?:cloud|credentials|narrative|prompt-state)[.]mjs|(?:real-bridge|land|globe)[.]js|terrain-hires/(?:index|b[0-9]+-[0-9]+-[0-9]+)[.]js|TERRAIN-SOURCES[.]md))|(?:finance|life|time|learn|weekly)/[a-zA-Z0-9-]+[.](?:m?js|html|css|svg|webmanifest)')

@contextmanager
def page_source():
    if (ROOT.parent / 'atlas/index.html').is_file():
        yield ROOT.parent
        return
    # The Android feature branch does not carry the newer Pages history.
    def git(*args, data=None):
        return subprocess.check_output(['git', '-C', ROOT.parent, *args], input=data)
    rev = git('rev-parse', '--verify', 'refs/remotes/origin/main^{commit}').decode().strip()
    names = (ROOT / 'assets.txt').read_text('ascii').splitlines()
    if not all(ASSET.fullmatch(name) for name in names):
        raise ValueError('Check android/assets.txt')
    requests = ''.join(f'{rev}:{name}\n' for name in names).encode()
    objects = BytesIO(git('cat-file', '--batch', data=requests))
    with tempfile.TemporaryDirectory() as tmp:
        for name in names:
            oid, kind, size = objects.readline().split()
            raw = objects.read(int(size))
            if (kind != b'blob' or not raw or len(raw) != int(size) or objects.read(1) != b'\n'
                    or hashlib.sha1(b'blob ' + size + b'\0' + raw).hexdigest() != oid.decode()):
                raise ValueError('Invalid Git asset: ' + name)
            path = Path(tmp) / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(raw)
        (Path(tmp) / 'revision').write_text(rev, encoding='ascii')
        print('[pages] origin/main', rev)
        yield Path(tmp)


def bundle(assets):
    with page_source() as pages:
        bundle_pages(assets, pages)


def deferred(name):
    return name.endswith('.bin') or name == 'annual/land.js' or name.startswith(('atlas/terrain/', 'annual/terrain-hires/'))


def bundle_pages(assets, pages):
    (assets/'mobile').mkdir(parents=True,exist_ok=True)
    for name in ('LICENSE','LICENSE.zh-CN.md','THIRD_PARTY_NOTICES.md'):
        data=(ROOT.parent/name).read_bytes()
        if not data.strip(): raise ValueError('Missing notice: '+name)
        target=assets/'mobile'/('LICENSE.txt' if name=='LICENSE' else name)
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_bytes(data)
    for name in ['assets.txt','web/adapter.js','web/punch.js','web/header.js','web/header.css','web/credentials.js']:
        p=ROOT/name
        (assets/'mobile'/p.name).write_bytes(p.read_text('utf8').encode('utf8'))
    revision = (subprocess.check_output(['git', '-C', ROOT.parent, 'rev-parse', '--verify', 'HEAD'],
                                         text=True).strip() if pages == ROOT.parent
                else (pages / 'revision').read_text('ascii'))
    maps = [revision]
    fingerprints=[]
    # The APK contains only reviewed UI files. Never copy a checkout or user state wholesale.
    for name in (ROOT/'assets.txt').read_text('ascii').splitlines():
        if not ASSET.fullmatch(name):
            raise ValueError(name)
        raw=(pages/name).read_bytes() if name.endswith('.bin') else (pages/name).read_text('utf8').encode('utf8')
        object_id=hashlib.sha1(b'blob '+str(len(raw)).encode('ascii')+b'\0'+raw).hexdigest()
        fingerprints.append(name+' '+object_id)
        if deferred(name):
            maps.append(name + ' ' + hashlib.sha256(raw).hexdigest())
            continue
        data=raw.decode('utf8').replace('\r\n','\n')
        if name=='annual/cloud.mjs':
            data=re.sub(r'(?i)[a-z0-9-]+/(?=AnnualReview-Data\b)', '@@OWNER@@/',data)
        data=re.sub(r'<meta [^>]*property="og:image"[^>]*>','',data)
        data=re.sub(r'(?i)[a-z0-9-]+/(?=(?:finance|time|work|life|weekly|learn)ledger(?:-data)?\b)', '@@OWNER@@/',data)
        if name=='finance/index.html':
            data=data.replace("if ('serviceWorker' in navigator)", "if (false)")
        if name=='finance/app.mjs':
            data+='\n'+(ROOT/'web/adapter.js').read_text('utf8')
            data=data.replace('async function submitBatch(batch){',
                              'async function submitBatch(batch){\n await checkPrivate();')
            if data.count('async function submitBatch(batch){\n await checkPrivate();')!=1:
                raise ValueError('Check finance sync hook')
        p=assets/name
        p.parent.mkdir(parents=True,exist_ok=True)
        p.write_bytes(data.encode('utf8'))
    (assets/'mobile/map.txt').write_bytes('\n'.join(maps).encode('ascii'))
    (assets/'mobile/blobs.txt').write_bytes('\n'.join(fingerprints).encode('ascii'))

def privacy_input(name, data, mapping):
    if name == 'assets/mobile/blobs.txt':
        return re.sub(rb'(?m) [0-9a-f]{40}$', b'', data)
    if name == 'assets/mobile/map.txt':
        return re.sub(rb'(?m)(?:^| )[0-9a-f]{40}(?:[0-9a-f]{24})?$', b'', data)
    # R8's SHA-256 can contain 11 consecutive digits. Only omit this build's verified marker.
    if name == 'classes.dex' and b'~~R8{' in data:
        with mapping.open('rb') as f:
            header = f.read(2048)
        match = re.search(rb'(?m)^# pg_map_id: ([0-9a-f]{64})\r?$', header)
        if match and b'# pg_map_hash: SHA-256 ' + match[1] in header:
            marker = rb'(~~R8\{[^}\x00]*?"pg-map-id":")' + match[1] + rb'"'
            return re.sub(marker, rb'\1"', data, count=1)
    return data


def check_assets(z, assets):
    expected = {'assets/' + p.relative_to(assets).as_posix(): p for p in assets.rglob('*') if p.is_file()}
    actual = [name for name in z.namelist() if name.startswith('assets/') and not name.endswith('/')]
    if sorted(actual) != sorted(expected) or any(z.read(name) != p.read_bytes() for name, p in expected.items()):
        raise ValueError('APK assets differ from the prepared public snapshot')


def generated(module):
    return ROOT / 'app/build/generated/ledger' / module


def prepare(module, package):
    """Produce only the current variant's Android inputs. Gradle owns the output directory."""
    if module not in signing.PACKAGES or signing.PACKAGES[module] != package:
        raise ValueError('Gradle applicationId does not match the signing policy')
    src = ROOT / 'working'
    kotlin = ROOT / 'app/src/main/kotlin'
    dest = generated(module)
    (dest / 'kotlin').mkdir(parents=True)
    label = 'Ledger Dev' if module == 'working' else 'Ledger'

    def localize(text):
        return text.replace('cn.ledger.check7', package).replace('android:label="Ledger"', f'android:label="{label}"')

    # AGP supplies the namespace. Keep the existing manifest as the weekly version source.
    xml = (src / 'AndroidManifest.xml').read_text('utf8')
    namespace = ' package="cn.ledger.check7"'
    sdk = '<uses-sdk android:minSdkVersion="29" android:targetSdkVersion="35"/>'
    if xml.count(namespace) != 1 or xml.count(sdk) != 1:
        raise ValueError('Review the namespace and SDK versions in app/build.gradle.kts')
    xml = xml.replace(namespace, '').replace(sdk, '')
    if module == 'release':
        xml = xml.replace('-local"', '"')
    manifest = dest / 'AndroidManifest.xml'
    manifest.write_text(localize(xml), encoding='utf8')
    res = dest / 'res'
    shutil.copytree(src / 'res', res)
    shortcuts = res / 'xml/shortcuts.xml'
    shortcuts.write_text(localize(shortcuts.read_text('utf8')), encoding='utf8')
    sources = list(kotlin.rglob('*.kt'))
    if not any(path.name == 'Ledger.kt' for path in sources):
        raise ValueError('Missing Kotlin sources')
    for file in sources:
        code = localize(file.read_text('utf8'))
        if re.search(r'\bFLAG_SECURE\b|\bset(?:Secure|RecentsScreenshotEnabled|ContentSensitivity)\s*\(', code):
            raise ValueError('Ledger windows must allow screenshots: ' + file.name)
        target = dest / 'kotlin' / file.relative_to(kotlin)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(code, encoding='utf8')
    bundle(dest / 'assets')


def build(module):
    unsigned=module=='ci-unsigned'
    if unsigned:
        module=signing.OFFICIAL
    if module in ('init-release-signing','init-test-signing'):
        signing.local_key(module)
        return
    if module not in signing.PACKAGES:
        raise SystemExit("build.py working | standalone | ci-unsigned | init-test-signing | init-release-signing | release")
    release=module=='release'
    if module=='release' and not (ROOT.parent/'LICENSE').is_file():
        raise SystemExit('A release requires the project LICENSE.')
    standalone=module!='working'
    if not unsigned:
        key,password=signing.local_key(module)
        signing.check_key(key,password,*signing.signer(module))
    sdk=Path(os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT') or str(Path.home()/'AppData/Local/Android/Sdk'))
    bt=Path(os.getenv('BUILD_TOOLS',str(sdk/'build-tools/36.0.0'))).resolve()
    jar=Path(os.getenv('ANDROID_JAR',str(sdk/'platforms/android-35/android.jar'))).resolve()
    if not jar.exists() or not bt.is_dir(): raise SystemExit('[build] Need Android SDK 35 and Build Tools 36.0.0')
    def tool(name):
        return bt/(name+('.bat' if name == 'apksigner' else '.exe') if os.name=='nt' else name)
    def run(*args):
        subprocess.run(list(map(str,args)),check=True)
    wrapper = ROOT / ('gradlew.bat' if os.name == 'nt' else 'gradlew')
    env = dict(os.environ, LEDGER_PYTHON=sys.executable, LEDGER_CI_UNSIGNED='1' if unsigned else '0')
    subprocess.run([str(wrapper), f'-PledgerVariant={module}', ':app:assembleRelease'],
                   cwd=ROOT, check=True, env=env)
    source = ROOT / 'app/build/outputs/apk/release/app-release-unsigned.apk'
    inputs = generated(module)
    out=ROOT/'local'
    out.mkdir(exist_ok=True,mode=0o700)
    with tempfile.TemporaryDirectory() as tmp:
        dest=Path(tmp)
        base = dest / 'base.apk'
        shutil.copyfile(source, base)
        run(tool('zipalign'), '-c', '4', base)
        apk_check.verify(base, inputs, signing.PACKAGES[module], tool)
        with zipfile.ZipFile(base) as z:
            check_assets(z, inputs / 'assets')
        if unsigned:
            apk=dest/'Ledger-unsigned.apk'
            signing.package_info(base,module,tool)
            base.rename(apk)
        else:
            apk=dest/('Ledger-release.apk' if release else 'Ledger-local.apk' if standalone else 'Ledger-dev.apk')
            signing.sign_apk(base,apk,key,password,module,tool)
        run(tool('aapt2'),'dump','permissions',apk)
        with zipfile.ZipFile(apk) as z:
            if z.testzip(): raise ValueError('Corrupt APK')
            for name in z.namelist():
                if name.startswith('META-INF/'):continue
                raw=privacy_input(name, z.read(name), ROOT/'app/build/outputs/mapping/release/mapping.txt')
                for data in (raw,raw.replace(b'\x00',b'')):
                    if re.search(rb'(?i)github_pat_|gh[pousr]_[a-z0-9]{20,}|[a-z0-9-]+\.github\.io|[a-z]:\\[\w-]{2,}\\|(?<!\d)1[3-9]\d{9}(?!\d)|[\w.-]+@(?:gmail|qq|163|outlook)\.com|-----BEGIN .*PRIVATE KEY',data):
                        raise ValueError('Check personal data in '+name)
        shutil.copyfile(apk,out/apk.name)
        print('[build]',apk.name,hashlib.sha256(apk.read_bytes()).hexdigest())
if __name__=='__main__':
    if len(sys.argv) == 4 and sys.argv[1] == 'prepare':
        prepare(*sys.argv[2:])
        sys.exit(0)
    if len(sys.argv)>2:
        raise SystemExit('Specify exactly one build variant.')
    build(sys.argv[1] if len(sys.argv)>1 else 'standalone')
