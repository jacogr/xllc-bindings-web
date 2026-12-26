# Copyright (c) 2026 xllc contributors
# SPDX-License-Identifier: MIT OR Apache-2.0

"""Import every declaration with XLLC and give the browser an arity inventory."""
import json
from pathlib import Path
import re
import subprocess
import sys

compiler = sys.argv[1]
root = Path("bindings")
imports = []
typed = []
arity = {}
for path in sorted((root / "web").rglob("*.xlls")):
    key = path.relative_to(root).with_suffix("").as_posix()
    if key == "web/typed" or key.startswith("web/typed/"):
        typed.append(f"&import <{key}> {{}}")
        continue
    names = []
    declarations = json.loads(subprocess.check_output(
        [compiler, "inspect", path, "--target=wasm32-unknown-unknown", "--json"]
    ))["declarations"]
    for row in declarations:
        name = row["name"][1:]
        if row["kind"] != "function" or row["definition"] or row["variadic"] or name in arity:
            sys.exit(f"Invalid or duplicate declaration in {path}: {name}")
        modes = [param["mode"] for param in row["parameters"]]
        expected = ["&owned"] if name == "release" else ["ordinary"] * len(modes)
        if modes != expected or row.get("owned", False) != (name == "event_target"):
            sys.exit(f"Unexpected ownership contract for {name}")
        if row.get("failure_sentinel") != ("0" if name == "event_target" else None):
            sys.exit(f"Unexpected failure sentinel for {name}")
        if name in ("event_target", "release"):
            abi = [row["return"]["spelling"], *(param["type"]["spelling"] for param in row["parameters"])]
            if abi != ["i32" if name == "event_target" else "void", "i32"]:
                sys.exit(f"Changed handle ABI for {name}")
        arity[name] = len(row["parameters"])
        names.append(row["name"])
    imports.append(f"&import <{key}> {{ {', '.join(names)} }}")

if not {"event_target", "release"} <= arity.keys():
    sys.exit("Missing event target acquisition or release")

# Object construction silently discards earlier methods with the same name.
host = Path("runtime/web.js").read_text()
for name in arity:
    methods = re.findall(rf"^\s*{re.escape(name)}\s*\([^)]*\)\s*\{{", host, re.MULTILINE)
    if len(methods) != 1:
        sys.exit(f"Expected one host method for {name}, found {len(methods)}")

# Compile all raw declarations and every wrapper, including unused families.
if not typed:
    sys.exit("Missing typed providers")
for name, providers in (("catalogue", imports), ("typed-catalogue", typed)):
    source = Path("build") / f"{name}.xlls"
    source.write_text("; Copyright (c) 2026 xllc contributors\n; SPDX-License-Identifier: MIT OR Apache-2.0\n"
                      + "\n".join(providers) + "\n")
    subprocess.run([compiler, "build", source, "-I", "bindings", "--target=wasm32-unknown-unknown",
                    "--emit=obj", "--clang-arg=-Werror", "-o", source.with_suffix(".o")], check=True)
Path("build/consumer/build/catalogue.json").write_text(json.dumps(arity))

# These must fail during XLLC expansion, before LLVM can erase pointer types.
fixtures = sorted(Path("tests/invalid").glob("*.xlls"))
if not fixtures:
    sys.exit("Missing invalid consumer fixtures")
for path in fixtures:
    expected = re.findall(r"^; expect-error: (\w+)$", path.read_text(), re.MULTILINE)
    if len(expected) != 1:
        sys.exit(f"Expected one diagnostic annotation in {path}")
    result = subprocess.run([compiler, "expand", path, "-I", root, "--target=wasm32-unknown-unknown"],
                            capture_output=True, text=True, timeout=15)
    actual = re.findall(r"error\[(\w+)\]", result.stderr)
    if result.returncode != 1 or actual != expected:
        sys.exit(f"{path}: expected {expected[0]}, got exit {result.returncode}: {result.stderr}")
