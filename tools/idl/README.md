<!--
Copyright (c) 2026 xllc contributors
SPDX-License-Identifier: MIT OR Apache-2.0
-->

# Generating the web bindings

Commit the XLLC providers in `bindings/web/` and the self-contained browser
host in `runtime/web.js` with the sources that produced them. Applications
consume these files directly. The ordinary build and browser tests need
neither Node.js nor network access to a package registry.

## Maintainer workflow

Run from the repository root with Node.js 18+ and npm. Install the pinned
[WebRef](https://www.npmjs.com/package/@webref/idl) snapshot and WebIDL2
parser into `build/idl/` once, and repeat when the pins change.

```sh
make idl-setup
make generate
make generate-test
git diff -- bindings/web runtime/web.js
```

Only setup needs the registry. `make generate-check` compares the files
without writing. It reports missing, stale or unexpected providers and
host drift. Remove an obsolete provider explicitly when retiring its key.
`make generate-test` includes this check and tests regeneration from empty
directories, stale files, mismatched keys and a broken custom method in a scratch directory.
Keep each generated marker equal to the module path under `bindings/` without
`.xlls`, including nested typed modules. The consumer discovers modules
recursively and compiles imports using those paths.

For a new expansion rejection, add a standalone `.xlls` file under
[`tests/invalid/`](../../tests/invalid/) with one `; expect-error: code`
comment after the license header. The catalogue test checks the exit
status and exact diagnostic code before LLVM compilation.

Use the [normal toolchain](../../README.md#try-it) to run `make all consumer`
and [the browser checks](../../README.md#verify-the-consumer). Add a
behaviour check for each new API family. The existing inventory test
checks every host method's name and argument count against XLLC.

## Adding an import

The generator appends both LLVM Wasm import attributes to each raw
declaration on the same line. The module is `env` and the field is the
selected function name. Keep the attributes attached to the declaration
so the linker can distinguish host calls from unresolved symbols.

Edit [surface.mjs](surface.mjs). Each provider key gives an ordered list.
Strings become comments in the provider. A selection gives the public
name, IDL receiver, member and optional policy. For example,

```js
["fill_rect", "CanvasRenderingContext2D", "fillRect"],
["get_checked", "HTMLInputElement", "get checked"],
["set_checked", "HTMLInputElement", "set checked"],
["measure_text", "CanvasRenderingContext2D", "measureText", { project: "width" }],
```

The [generator](generate.mjs) follows partial interfaces, inheritance and
mixins. A bare member calls an operation with its required arguments.
Use `get` and `set` for attributes and a path such as `classList.contains`
for nested receivers. Document, Window and Navigator use browser globals. Other
interface receivers take an i32 handle. The console namespace is global.

| Policy | Use |
| --- | --- |
| `arity` | Select a unique overload and optional argument count |
| `first` | Select an overload by the IDL type of its first argument |
| `promise` | Verify a Promise result of DOMString, undefined or AudioBuffer, append a token and return a request handle |
| `branch` | Pick an input union member, such as DOMString or CanvasGradient |
| `constant` | Supply a fixed first string argument, such as the SVG namespace |
| `single` | Pass one UTF-8 argument to a matching variadic member |
| `project` | Return one attribute of the resulting object |
| `discard` | Check and ignore a return type |
| `coordinate` | Preserve the double ABI for long mouse coordinates |
| `image`, `context` | Map the Canvas image source and context unions to handles |

The shared conversions implement the [browser ABI](../../README.md#browser-boundary).
Review type and ownership changes even when argument counts stay the same.
When updating WebRef or WebIDL2, update both the Makefile pins and version
checks in the generator. Inspect the complete regenerated diff.

## Custom operations

Use a signature object for an operation with custom behaviour. For example,
`{ name: "release", result: "void", args: ["i32"] }` declares the ABI.
Implement the matching method in [web.js.in](web.js.in). This template
owns the loader, handle table, text conversion, listener and scheduling
lifetimes, request completion, fetch, audio construction and pixel copy. Its single `// @webidl` marker receives generated
methods. The generator loads the assembled module and checks names and
argument counts before writing any output. Keep initialization safe when
no browser document is available.

## Typed providers

[typed.mjs](typed.mjs) maps Web IDL interfaces to handle families and
lists the roles for handwritten imports. Generation checks that lowering
each typed signature reproduces the raw parameter and return types.
Review the family choices separately because all handles lower to i32.

Edit [typed-base.xlls](typed-base.xlls) for borrowed events, slice length
checks and pending request helpers. Commit the generated `bindings/web/typed.xlls`
and `bindings/web/typed/*.xlls` alongside the generator. Each operation
provider imports its own raw declarations. Keep unrelated families separate
because XLLC includes every definition in an imported source.
