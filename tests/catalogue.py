# Copyright (c) 2026 xllc contributors
# SPDX-License-Identifier: MIT OR Apache-2.0

"""Import every declaration with XLLC and give the browser an arity inventory."""
import json
from pathlib import Path
import re
import subprocess
import sys

compiler = sys.argv[1]
providers = json.loads(subprocess.check_output(
    [compiler, "inspect", "--bindings", "-I", "bindings", "--json"]
))["bindings"]
imports = []
typed = []
arity = {}
for provider in providers:
    path = Path(provider["origin"])
    key = provider["key"]
    if key == "web/typed" or key.startswith("web/typed/"):
        if provider["ecosystem"] != "web" or key != path.relative_to(Path("bindings").resolve()).with_suffix("").as_posix():
            sys.exit(f"Unexpected typed provider {path}: {key}")
        typed.append(f"&import <{key}> {{}}")
        continue
    if provider["ecosystem"] != "web" or key != "web/" + path.stem:
        sys.exit(f"Unexpected binding key for {path}: {key}")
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
prefix = """; Copyright (c) 2026 xllc contributors
; SPDX-License-Identifier: MIT OR Apache-2.0
&import <web/typed> {
    %WebResult, %WebElement, %WebRequest, %WebPending, %WebEvent,
    @web.then, @web.release_element, @web.release_request
}
&import <web/typed/canvas> { @web.begin_path }
@slot = internal global %WebPending zeroinitializer
define void @wrong(i32 %id) { ret void }
define void @probe(%WebElement %element, %WebRequest %request, %WebResult %result, %WebEvent %event) {
"""
negative = Path("build/invalid.xlls")


def reject(source, diagnostic):
    negative.write_text(source)
    result = subprocess.run([compiler, "expand", negative, "-I", "bindings", "--target=wasm32-unknown-unknown"],
                            capture_output=True, text=True, timeout=15)
    if result.returncode != 1 or f"error[{diagnostic}]" not in result.stderr:
        sys.exit(f"Expected {diagnostic} for {source}: {result.stderr}")


for call, diagnostic in [
    ("@web.begin_path(%element)", "argument_type_mismatch"),
    ("@web.release_element(%event)", "argument_type_mismatch"),
    ("@web.release_request(%result)", "argument_type_mismatch"),
    ("@web.then(@slot, %request, @wrong, null)", "incompatible_callback"),
]:
    reject(prefix + "    " + call + "\n    ret void\n}\n", diagnostic)

raw = """; Copyright (c) 2026 xllc contributors
; SPDX-License-Identifier: MIT OR Apache-2.0
&import <web/events> { @event_target }
&import <web/handles> { @release }
define void @probe(i32 %event) {
"""
for body, diagnostic in [
    ("%id = @event_target(%event)", "unchecked_result"),
    ("&if %id = @event_target(%event) { }", "unreleased_owner"),
    ("&if %id = @event_target(%event) {\n @release(%id)\n @release(%id)\n}", "use_after_move"),
]:
    reject(raw + body + "\n &ret\n}\n", diagnostic)
