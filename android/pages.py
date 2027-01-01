"""Materialize only reviewed web assets from two pinned public main snapshots."""
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import hashlib
import re
import subprocess

PUBLIC = 'https://github.com/He1senbergg/Ledger.git'
ATLAS = 'https://github.com/He1senbergg/AtlasLedger.git'
BRANCH = 'refs/heads/main'
MANIFEST = Path(__file__).with_name('assets.txt')
ASSET = re.compile(r'(?:atlas/(?:[a-zA-Z0-9-]+[.](?:m?js|html|css|svg)|(?:countries|districts|places-us)[.]bin|terrain/(?:index|r[0-9]+-[0-9]+)[.]js|BOUNDARIES[.]md)|annual/(?:(?:cloud|credentials|narrative|prompt-state)[.]mjs|(?:real-bridge|land|globe)[.]js|terrain-hires/(?:index|b[0-9]+-[0-9]+-[0-9]+)[.]js|TERRAIN-SOURCES[.]md))|(?:finance|life|time|learn|weekly)/[a-zA-Z0-9-]+[.](?:m?js|html|css|svg|webmanifest)')
EXCLUDED = ()


def is_atlas(name):
    return name.startswith(('atlas/', 'annual/'))


def latest():
    def head(remote):
        return subprocess.check_output(['git', 'ls-remote', '--exit-code', remote, BRANCH],
                                       text=True, timeout=60).split()[0]
    return head(PUBLIC) + ':' + head(ATLAS)


def check_head(revision):
    if not re.fullmatch('[a-f0-9]{40}:[a-f0-9]{40}', revision) or latest() != revision:
        raise ValueError('Ledger or AtlasLedger main changed. Rebuild before publishing.')


def fetch_pages(dest):
    names = MANIFEST.read_text('ascii').splitlines()
    if len(set(names)) != len(names) or not all(f'{key}/index.html' in names
            for key in ('finance', 'life', 'time', 'learn', 'weekly', 'atlas')):
        raise ValueError('Check duplicate entries or missing page in android/assets.txt')
    ledger = _fetch(PUBLIC, dest, [n for n in names if not is_atlas(n)])
    atlas = _fetch(ATLAS, dest, [n for n in names if is_atlas(n)])
    return ledger + ':' + atlas


def _fetch(remote, dest, names):
    """Read Git objects without checking out or executing code from the remote."""
    with TemporaryDirectory() as repo:
        def git(*args, data=None):
            return subprocess.check_output(['git', '-C', repo, *args], input=data, timeout=120)

        git('init', '--bare', '--quiet')
        git('fetch', '--quiet', '--no-tags', '--depth=1', remote, BRANCH)
        rev = git('rev-parse', 'FETCH_HEAD').decode('ascii').strip()
        entries = {}
        for line in git('ls-tree', '-r', rev).decode('utf8').splitlines():
            meta, name = line.split('\t', 1)
            if not ASSET.fullmatch(name) or name.endswith('/sw.js') or name in EXCLUDED:
                continue
            if is_atlas(name) != (remote == ATLAS):
                continue
            mode, kind, oid = meta.split()
            if mode not in ('100644', '100755') or kind != 'blob':
                raise ValueError('Unexpected public web entry: ' + name)
            entries[name] = oid
        if remote == ATLAS:
            declared = git('show', rev + ':assets.txt').decode('ascii').splitlines()
            if sorted(declared) != sorted(names):
                raise ValueError('Review AtlasLedger assets.txt against android/assets.txt')
        delta = set(names) ^ entries.keys()
        if delta:
            raise ValueError('Review android/assets.txt against public main: ' + ', '.join(sorted(delta)))
        objects = BytesIO(git('cat-file', '--batch', data=''.join(entries[n] + '\n' for n in names).encode()))
        for name in names:
            oid, kind, size = objects.readline().split()
            raw = objects.read(int(size))
            if (kind != b'blob' or not raw or len(raw) != int(size) or objects.read(1) != b'\n'
                    or oid.decode() != entries[name]
                    or hashlib.sha1(b'blob ' + size + b'\0' + raw).hexdigest() != entries[name]):
                raise ValueError('Invalid public asset: ' + name)
            target = dest / name
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open('xb') as f:
                f.write(raw)
    print(f"[pages] {remote.rsplit('/', 1)[-1]} main {rev}, {len(names)} verified files")
    return rev
