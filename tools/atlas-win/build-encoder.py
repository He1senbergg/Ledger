"""Windows x64, CUDA Toolkit 12.8, Python 3.10+ and pip install ziglang==0.14.1."""

import argparse
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
import urllib.request

import ziglang

HEADER = "https://raw.githubusercontent.com/FFmpeg/nv-codec-headers/n12.2.72.0/include/ffnvcodec/nvEncodeAPI.h"
SHA256 = "4677a397e3ec5300a6b38bf49cba42bb63a922ab26f24bc63a05ed08857cba16"


def build(output):
    cuda = Path(os.environ["CUDA_PATH"])
    zig = Path(ziglang.__file__).with_name("zig.exe")
    source = Path(__file__).with_name("encoder.cpp")
    with tempfile.TemporaryDirectory(prefix="atlas-encoder-") as directory:
        work = Path(directory)
        with urllib.request.urlopen(HEADER, timeout=30) as response:
            data = response.read()
        if hashlib.sha256(data).hexdigest() != SHA256:
            raise RuntimeError("nvEncodeAPI.h SHA-256 mismatch")
        (work / "nvEncodeAPI.h").write_bytes(data)
        dll = work / "encoder.dll"
        subprocess.run([
            zig, "cc", "-target", "x86_64-windows-gnu", "-O2", "-Wall", "-s",
            "-shared", "-fno-exceptions", "-fno-rtti", "-I", cuda / "include",
            "-I", work, cuda / "lib/x64/cuda.lib", source, "-lopengl32", "-o", dll,
        ], check=True, env={
            **os.environ,
            "ZIG_GLOBAL_CACHE_DIR": str(work / "cache"),
            "ZIG_LOCAL_CACHE_DIR": str(work / "local"),
        })
        binary = dll.read_bytes()
        output.mkdir(parents=True, exist_ok=True)
        (output / dll.name).write_bytes(binary)
        print(hashlib.sha256(binary).hexdigest(), dll.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Build the Atlas NVENC encoder DLL")
    parser.add_argument("output", type=Path, help="directory for encoder.dll")
    build(parser.parse_args().output)
