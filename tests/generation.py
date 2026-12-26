# Copyright (c) 2026 xllc contributors
# SPDX-License-Identifier: MIT OR Apache-2.0

"""Exercise the maintainer commands without editing tracked files."""
from pathlib import Path
import shutil
import subprocess
import tempfile


def run(*options, failure=None):
    result = subprocess.run(["node", "tools/idl/generate.mjs", *options],
                            cwd=work, capture_output=True, text=True, timeout=30)
    if failure is None:
        if result.returncode:
            raise RuntimeError(result.stderr)
    elif not result.returncode or failure not in result.stderr:
        raise RuntimeError(f"Expected {failure!r}, got {result.stderr!r}")


with tempfile.TemporaryDirectory(dir="build") as directory:
    work = Path(directory)
    shutil.copytree("tools/idl", work / "tools/idl")
    (work / "build").mkdir()
    (work / "build/idl").symlink_to(Path("build/idl").resolve(), target_is_directory=True)
    run("--check", failure="Missing or stale")
    if (work / "bindings").exists() or (work / "runtime").exists():
        raise RuntimeError("Check created output directories")
    run()
    for path in [*Path("bindings/web").rglob("*.xlls"), Path("runtime/web.js")]:
        if (work / path).read_bytes() != path.read_bytes():
            raise RuntimeError(f"Fresh generation differs for {path}")

    provider = work / "bindings/web/dom.xlls"
    host = work / "runtime/web.js"
    provider.write_text("stale")
    host.unlink()
    run("--check", failure="Missing or stale bindings/web/dom.xlls")
    if provider.read_text() != "stale" or host.exists():
        raise RuntimeError("Check repaired missing or stale outputs")
    run()
    run("--check")
    (work / "bindings/web/obsolete.xlls").write_bytes(provider.read_bytes())
    run("--check", failure="Unexpected provider")
    run(failure="Unexpected provider")
    (work / "bindings/web/obsolete.xlls").unlink()
    nested = work / "bindings/web/typed/extra/obsolete.xlls"
    nested.parent.mkdir()
    nested.write_bytes(provider.read_bytes())
    run("--check", failure="Unexpected provider")
    nested.unlink()

    typed = work / "tools/idl/typed.mjs"
    original = typed.read_text()
    typed.write_text(original.replace("&binding web <web/typed", "&binding web <web/wrong"))
    run(failure="Binding key mismatch for bindings/web/typed.xlls")
    typed.write_text(original)

    template = work / "tools/idl/web.js.in"
    template.write_text(template.read_text().replace("release(id)", "release(id, extra)"))
    run(failure="release arity mismatch")
    if host.read_bytes() != Path("runtime/web.js").read_bytes():
        raise RuntimeError("Invalid host was published")
