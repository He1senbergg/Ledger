"""Supply only verified public map bytes to offline Android and browser tests."""
import hashlib
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from build import ASSET, deferred, page_source

def prepare(root, manifest, cache):
    with page_source() as pages:
        for line in manifest.splitlines()[1:]:
            name, digest = line.split()
            assert ASSET.fullmatch(name) and deferred(name)
            raw = (pages / name).read_bytes()
            if not name.endswith('.bin'):
                raw = raw.replace(b'\r\n', b'\n')
            assert hashlib.sha256(raw).hexdigest() == digest
            target = root / (digest if cache else name)
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open('xb') as f:
                f.write(raw)

if __name__ == '__main__':
    root = Path(sys.argv[1])
    cache = sys.argv[2:] == ['--cache']
    prepare(root, sys.stdin.read() if cache else (root / 'mobile/map.txt').read_text('ascii'), cache)
