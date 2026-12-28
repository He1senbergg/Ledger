"""Run request-scope and packaged-asset tests against the public checkout."""
from pathlib import Path
import os
import subprocess

if __name__ == "__main__":
    android = Path(__file__).resolve().parents[2]
    wrapper = android / ("gradlew.bat" if os.name == "nt" else "gradlew")
    subprocess.run([wrapper, ":simulation:webTest"], cwd=android, check=True)
