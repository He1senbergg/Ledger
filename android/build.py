"""Local Android SDK build, no network, no device access. Requires JDK 17+."""
from pathlib import Path
import re, os, sys, subprocess, tempfile, zipfile, hashlib, shutil, secrets
ROOT=Path(__file__).resolve().parent
ASSET=re.compile(r'(?:finance|life|time|learn|weekly)/[a-zA-Z0-9-]+[.](?:m?js|html|css|svg|webmanifest)')

def bundle(assets):
    (assets/'mobile').mkdir(parents=True,exist_ok=True)
    for name in ('LICENSE','LICENSE.zh-CN.md','THIRD_PARTY_NOTICES.md'):
        data=(ROOT.parent/name).read_bytes()
        if not data.strip(): raise ValueError('Missing notice: '+name)
        target=assets/'mobile'/('LICENSE.txt' if name=='LICENSE' else name)
        target.parent.mkdir(parents=True,exist_ok=True)
        target.write_bytes(data)
    for name in ['assets.txt','web/adapter.js','web/punch.js','web/header.js','web/header.css']:
        p=ROOT/name
        (assets/'mobile'/p.name).write_bytes(p.read_text('utf8').encode('utf8'))
    fingerprints=[]
    # The APK contains only reviewed UI files. Never copy a checkout or user state wholesale.
    for name in (ROOT/'assets.txt').read_text('ascii').splitlines():
        if not ASSET.fullmatch(name):
            raise ValueError(name)
        data=(ROOT.parent/name).read_text('utf8')
        raw=data.encode('utf8')
        object_id=hashlib.sha1(b'blob '+str(len(raw)).encode('ascii')+b'\0'+raw).hexdigest()
        fingerprints.append(name+' '+object_id)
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
    (assets/'mobile/blobs.txt').write_bytes('\n'.join(fingerprints).encode('ascii'))

def build(module):
    unsigned=module=='ci-unsigned'
    if unsigned:
        module='release'
    if module not in ('working','standalone','release','init-release-signing'):
        raise SystemExit("build.py working | standalone | ci-unsigned | init-release-signing | release")
    release=module in ('release','init-release-signing')
    if module=='release' and not (ROOT.parent/'LICENSE').is_file():
        raise SystemExit('A release requires the project LICENSE.')
    standalone=module!='working'
    src=ROOT/'working'
    sdk=Path(os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT') or str(Path.home()/'AppData/Local/Android/Sdk'))
    bt=Path(os.getenv('BUILD_TOOLS',str(sdk/'build-tools/35.0.0'))).resolve()
    jar=Path(os.getenv('ANDROID_JAR',str(sdk/'platforms/android-35/android.jar'))).resolve()
    if not jar.exists() or not bt.is_dir(): raise SystemExit('[build] Need Android SDK 35 and Build Tools 35.0.0')
    def tool(name):
        return bt/(name+('.bat' if name in ('d8','apksigner') else '.exe') if os.name=='nt' else name)
    def run(*args):
        subprocess.run(list(map(str,args)),check=True,env=env)
    out=ROOT/'local'
    out.mkdir(exist_ok=True,mode=0o700)
    env=os.environ.copy()
    if not unsigned:
        private=Path(os.environ.get('LOCALAPPDATA') or Path.home()/'.local/share')/'LedgerDev'/'signing'
        private.mkdir(parents=True,exist_ok=True,mode=0o700)
        alias='release' if release else 'debug'
        key=private/(alias+'.p12')
        pw=private/(alias+'.pass')
        if module=='init-release-signing' and (key.exists() or pw.exists()):
            raise SystemExit('Refusing to overwrite release signing material.')
        if module=='release' and not key.exists():
            raise SystemExit('Restore your release key. Only for a new app, run init-release-signing once.')
        if key.exists()!=pw.exists():
            raise SystemExit('Local signing pair incomplete. Restore from backup.')
        if not key.exists() and not pw.exists():
            with pw.open('x') as f:
                os.chmod(pw,0o600)
                f.write(secrets.token_hex(20))
        env=dict(os.environ,LOCAL_APK_PASSWORD=pw.read_text().strip())
        if not key.exists():
            run('keytool','-genkeypair','-alias','release' if release else 'local','-keystore',key,
                '-storetype','PKCS12','-storepass:env','LOCAL_APK_PASSWORD','-keyalg','RSA','-keysize','3072',
                '-validity','10950' if release else '3650','-dname','CN=Ledger Android' if release else 'CN=Local Testing')
        if module=='init-release-signing': return
    with tempfile.TemporaryDirectory() as tmp:
        dest=Path(tmp)
        classes=dest/'classes'
        classes.mkdir()
        manifest=dest/'AndroidManifest.xml'
        files=list((src/'src').rglob('*.java'))
        xml=(src/'AndroidManifest.xml').read_text(encoding='utf8')
        if release:
            xml=xml.replace('-local"','"')
        # Only the application ID and label differ between build variants.
        package='cn.ledger.mobile' if release else ('cn.ledger.mobile.local' if standalone else 'cn.ledger.mobile.dev')
        label='Ledger' if standalone else 'Ledger Dev'
        def localize(text):
            return text.replace('cn.ledger.check7',package).replace('android:label="Ledger"','android:label="'+label+'"')
        xml=localize(xml)
        converted=[]
        for file in files:
            p=dest/file.name
            code=localize(file.read_text(encoding='utf8'))
            if re.search(r'\bFLAG_SECURE\b|\bset(?:Secure|RecentsScreenshotEnabled|ContentSensitivity)\s*\(',code):
                raise ValueError('Ledger windows must allow screenshots: '+file.name)
            p.write_text(code,encoding='utf8')
            converted.append(p)
        files=converted
        manifest.write_text(xml,encoding='utf8')
        # Shortcut targetPackage and targetClass must follow the selected build.
        res=dest/'res'
        shutil.copytree(src/'res',res)
        shortcuts=res/'xml/shortcuts.xml'
        shortcuts.write_text(localize(shortcuts.read_text('utf8')),encoding='utf8')
        run(tool('aapt2'),'compile','--dir',res,'-o',dest/'res.zip')
        raw=dest/'raw.apk'
        assets=dest/'assets'
        bundle(assets)
        run(tool('aapt2'),'link','-A',assets,'-I',jar,'--manifest',manifest,'--java',dest,'-o',raw,dest/'res.zip')
        run('java','-m','jdk.compiler/com.sun.tools.javac.Main','-encoding','UTF-8','-source','11','-target','11','-cp',jar,'-d',classes,*files,*dest.rglob('R.java'))
        with zipfile.ZipFile(dest/'compiled.jar','w') as z:
            for path in classes.rglob('*.class'): z.write(path,path.relative_to(classes))
        run(tool('d8'),'--release','--lib',jar,'--min-api','29','--output',dest,dest/'compiled.jar')
        with zipfile.ZipFile(raw) as before, zipfile.ZipFile(dest/'packed.apk','w') as z:
            for info in before.infolist():
                z.writestr(info.filename,before.read(info),compress_type=info.compress_type)
            z.write(dest/'classes.dex','classes.dex')
        run(tool('zipalign'),'-f','4',dest/'packed.apk',dest/'base.apk')
        if unsigned:
            apk=dest/'Ledger-unsigned.apk'
            (dest/'base.apk').rename(apk)
        else:
            apk=dest/('Ledger-release.apk' if release else ('Ledger-local.apk' if standalone else 'Ledger-dev.apk'))
            run(tool('apksigner'),'sign','--ks',key,'--ks-pass','env:LOCAL_APK_PASSWORD','--out',apk,dest/'base.apk')
            run(tool('apksigner'),'verify','--verbose',apk)
        run(tool('aapt2'),'dump','permissions',apk)
        with zipfile.ZipFile(apk) as z:
            if z.testzip(): raise ValueError('Corrupt APK')
            for name in z.namelist():
                if name.startswith('META-INF/'):continue
                raw=z.read(name)
                for data in (raw,raw.replace(b'\x00',b'')):
                    if re.search(rb'(?i)github_pat_|gh[pousr]_[a-z0-9]{20,}|[a-z0-9-]+\.github\.io|[a-z]:\\[\w-]{2,}\\|(?<!\d)1[3-9]\d{9}(?!\d)|[\w.-]+@(?:gmail|qq|163|outlook)\.com|-----BEGIN .*PRIVATE KEY',data):
                        raise ValueError('Check personal data in '+name)
        shutil.copyfile(apk,out/apk.name)
        print('[build]',apk.name,hashlib.sha256(apk.read_bytes()).hexdigest())
if __name__=='__main__': build(sys.argv[1] if len(sys.argv)>1 else 'standalone')
