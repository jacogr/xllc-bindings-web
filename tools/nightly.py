# Copyright (c) 2026 xllc contributors
# SPDX-License-Identifier: MIT OR Apache-2.0

"""Install one verified xllc nightly in build/nightly for downstream tests."""
import hashlib
import json
from pathlib import Path
import platform
import re
import subprocess
import tarfile
import tempfile
import time


def download(asset):
    url = "https://github.com/jacogr/xllc/releases/download/" + asset
    return subprocess.check_output(["curl", "-fsSL", "--retry", "4", "--retry-all-errors", url])


def install():
    host = platform.system().lower() + "-" + platform.machine().replace("aarch64", "arm64")
    if host not in ("linux-x86_64", "linux-arm64", "darwin-arm64"):
        raise SystemExit(f"No xllc nightly for {host}")

    # Avoid a cached redirect to the previous asset when the rolling pointer moves.
    # Resolve it once and use the versioned release for both downloads.
    version = download(f"nightly/version.txt?t={time.time_ns()}").decode("ascii").strip()
    if not re.fullmatch(r"0\.0\.[0-9]{6}\.[0-9]{4}-[0-9a-f]{7}", version):
        raise SystemExit(f"Unexpected nightly version {version!r}")
    name = f"xllc-{version}-{host}"
    archive = name + ".tar.gz"
    print(f"Downloading {archive}", flush=True)
    release = f"nightly-{version}/{archive}"
    data = download(release)
    digest = hashlib.sha256(data).hexdigest()
    if download(release + ".sha256") != f"{digest}  {archive}\n".encode():
        raise SystemExit(f"Checksum mismatch for {archive}")

    output = Path("build/nightly")
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=output) as directory:
        path = Path(directory) / archive
        path.write_bytes(data)
        binary = Path(directory) / "xllc"
        with tarfile.open(path, "r:gz") as payload:
            info = json.load(payload.extractfile(name + "/manifest.json"))
            revision = info["revision"]
            if (info["version"] != version or info["platform"] != host
                    or not re.fullmatch("[0-9a-f]{40}", revision) or not version.endswith("-" + revision[:7])):
                raise SystemExit(f"Manifest mismatch for {archive}")
            print(f"xllc revision {revision}, SHA-256 {digest}", flush=True)
            binary.write_bytes(payload.extractfile(name + "/bin/xllc").read())
        binary.chmod(0o755)
        if subprocess.check_output([binary, "--version"]).decode().strip() != "xllc " + version:
            raise SystemExit(f"Compiler version mismatch for {archive}")
        binary.replace(output / "xllc")


if __name__ == "__main__":
    install()
