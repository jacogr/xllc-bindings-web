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
        arity[name] = len(row["parameters"])
        names.append(row["name"])
    imports.append(f"&import <{key}> {{ {', '.join(names)} }}")

# Object construction silently discards earlier methods with the same name.
host = Path("runtime/web.js").read_text()
for name in arity:
    methods = re.findall(rf"^\s*{re.escape(name)}\s*\([^)]*\)\s*\{{", host, re.MULTILINE)
    if len(methods) != 1:
        sys.exit(f"Expected one host method for {name}, found {len(methods)}")

source = Path("build/catalogue.xlls")
source.write_text("; Copyright (c) 2026 xllc contributors\n; SPDX-License-Identifier: MIT OR Apache-2.0\n"
                  + "\n".join(imports) + "\n")
subprocess.run([compiler, "expand", source, "-I", "bindings", "--target=wasm32-unknown-unknown",
                "-o", "build/catalogue.ll"], check=True)
Path("build/consumer/build/catalogue.json").write_text(json.dumps(arity))

# Compile every wrapper in one module, including families the example doesn't use.
if not typed:
    sys.exit("Missing typed providers")
source = Path("build/typed-catalogue.xlls")
source.write_text("; Copyright (c) 2026 xllc contributors\n; SPDX-License-Identifier: MIT OR Apache-2.0\n"
                  + "\n".join(typed) + "\n")
subprocess.run([compiler, "expand", source, "-I", "bindings", "--target=wasm32-unknown-unknown",
                "-o", "build/typed-catalogue.ll"], check=True)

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
negative = Path("build/typed-invalid.xlls")
for call, diagnostic in [
    ("@web.begin_path(%element)", "argument_type_mismatch"),
    ("@web.release_element(%event)", "argument_type_mismatch"),
    ("@web.release_request(%result)", "argument_type_mismatch"),
    ("@web.then(@slot, %request, @wrong, null)", "incompatible_callback"),
]:
    negative.write_text(prefix + "    " + call + "\n    ret void\n}\n")
    result = subprocess.run([compiler, "expand", negative, "-I", "bindings", "--target=wasm32-unknown-unknown"],
                            capture_output=True, text=True, timeout=15)
    if result.returncode != 1 or f"error[{diagnostic}]" not in result.stderr:
        sys.exit(f"Expected {diagnostic} for {call}: {result.stderr}")
