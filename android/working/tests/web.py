"""Run request-scope and packaged-asset tests against the public checkout."""
from pathlib import Path
import sys
import os
import subprocess

if __name__ == "__main__":
    android = Path(__file__).resolve().parents[2]
    wrapper = android / ("gradlew.bat" if os.name == "nt" else "gradlew")
    sys.path.insert(0, str(android))
    from build import page_source
    with page_source() as pages:
        subprocess.run([wrapper, ":simulation:webTest", f"-PledgerPages={pages}"], cwd=android, check=True)
