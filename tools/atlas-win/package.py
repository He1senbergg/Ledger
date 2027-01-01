"""Package the independently compiled encoder.dll and the shared Atlas renderer."""
import argparse
import hashlib
import io
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
from urllib.request import urlopen
import zipfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
NODE = 'node-v24.24.0-win-x64'
PACKAGES = {
    'node24.zip': (
        'https://nodejs.org/dist/v24.24.0/' + NODE + '.zip',
        '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'),
    'skia.zip': (
        'https://api.nuget.org/v3-flatcontainer/skiasharp.nativeassets.win32/2.88.9/skiasharp.nativeassets.win32.2.88.9.nupkg',
        '90fe573391a0c0719f3497dee13db23b934866d885ef50dda74a5dd6f1b957fe'),
    'koffi.tgz': (
        'https://registry.npmjs.org/koffi/-/koffi-3.6.0.tgz',
        '8bbca0b9f536b1281ee74dc88a46d7b519b706a899b1aa67daa6838ab9f545c7'),
    'native.tgz': (
        'https://registry.npmjs.org/@koromix/koffi-win32-x64/-/koffi-win32-x64-3.6.0.tgz',
        'eac31de15d76930de79ae87af10d6a2edde67026c41012ac4125dbe068961763'),
}


def verified(cache, name):
    url, digest = PACKAGES[name]
    if cache and (cache / name).is_file():
        data = (cache / name).read_bytes()
    else:
        with urlopen(url, timeout=90) as response:
            data = response.read()
    if hashlib.sha256(data).hexdigest() != digest:
        raise ValueError('SHA-256 mismatch ' + name)
    return io.BytesIO(data)


def package(encoder, out, cache):
    out.mkdir(parents=True, exist_ok=False)
    runtime = out / 'runtime'
    runtime.mkdir()
    shutil.copyfile(encoder, runtime / 'encoder.dll')
    with zipfile.ZipFile(verified(cache, 'node24.zip')) as node:
        (runtime / 'node.exe').write_bytes(node.read(NODE + '/node.exe'))
        (runtime / 'LICENSE-node.txt').write_bytes(node.read(NODE + '/LICENSE'))
    with zipfile.ZipFile(verified(cache, 'skia.zip')) as skia:
        (runtime / 'libSkiaSharp.dll').write_bytes(skia.read('runtimes/win-x64/native/libSkiaSharp.dll'))
        for name in ['LICENSE.txt', 'THIRD-PARTY-NOTICES.txt']:
            (runtime / ('SkiaSharp-' + name)).write_bytes(skia.read(name))
    for name, folder, files in [
        ('koffi.tgz', 'koffi', ['index.cjs', 'src/koffi/index.cjs', 'src/koffi/src/static.cjs', 'LICENSE.txt']),
        ('native.tgz', '@koromix/koffi-win32-x64', ['index.js', 'win32_x64/koffi.node'])
    ]:
        with tarfile.open(fileobj=verified(cache, name)) as tar:
            for file in files + ['package.json']:
                target = out / 'node_modules' / folder / file
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(tar.extractfile('package/' + file).read())

    files = [
        'LICENSE', 'annual/TERRAIN-SOURCES.md', 'annual/china-geodata-license.txt',
        'annual/real-bridge.js', 'annual/globe.js',
        'annual/land.js', 'atlas/BOUNDARIES.md', 'atlas/places-us.bin', 'atlas/districts.bin',
        'atlas/countries.bin',
    ]
    files.extend('atlas/' + name + '.mjs' for name in [
        'paint', 'render-job', 'boundary-worker', 'regions', 'motion', 'overview', 'vehicles', 'mp4-muxer'])
    files.extend('tools/atlas-win/' + name for name in [
        'LICENSE-NVENC.txt', 'job.mjs', 'main.mjs', 'render.cjs', 'gl.cjs', 'canvas.cjs', 'mux.mjs', 'pipe.mjs', 'parallel.mjs', 'segment.mjs', 'codecs.mjs'])
    assets = (ROOT / 'android/assets.txt').read_text('ascii').splitlines()
    files.extend(f for f in assets if f.startswith(('annual/terrain-hires/', 'atlas/terrain/')) and f.endswith('.js'))
    for name in files:
        dest = out / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / name, dest)
    shutil.copyfile(HERE / 'README.md', out / 'README.md')
    csc = Path(os.environ['WINDIR']) / 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
    subprocess.run([csc, '/nologo', '/platform:x64', '/codepage:65001', '/optimize+',
                    '/r:System.Windows.Forms.dll', '/out:' + str(out / 'Atlas.exe'), HERE / 'Atlas.cs'], check=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('encoder', type=Path)
    parser.add_argument('output', type=Path)
    parser.add_argument('--cache', type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix='atlas-package-') as tmp:
        folder = Path(tmp) / 'Atlas'
        package(args.encoder, folder, args.cache)
        with zipfile.ZipFile(args.output, 'x', compression=zipfile.ZIP_DEFLATED) as archive:
            for file in sorted(folder.rglob('*')):
                if file.is_file():
                    archive.write(file, file.relative_to(tmp))
    print(hashlib.sha256(args.output.read_bytes()).hexdigest(), args.output.name)
