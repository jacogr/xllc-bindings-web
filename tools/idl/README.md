<!--
Copyright (c) 2026 xllc contributors
SPDX-License-Identifier: MIT OR Apache-2.0
-->

# W6 Web IDL trial

For the catalogue at [937e800](https://github.com/jacogr/xllc-bindings-web/commit/937e800fc500e252b2a3814779d49498ada85739),
**79 of 86** XLLC declarations and their matching JavaScript methods can
be generated using Web IDL plus a reviewed selection of browser APIs.
The unit is one public import. These percentages do not measure lines of
code, development effort or coverage of the web platform.

| Provider | Direct | Adapted | Handwritten |
| --- | ---: | ---: | ---: |
| canvas | 24 | 11 | 1 |
| console | 0 | 3 | 0 |
| css | 0 | 6 | 0 |
| dom | 7 | 2 | 0 |
| events | 6 | 5 | 2 |
| handles | 0 | 0 | 1 |
| html | 10 | 0 | 0 |
| svg | 1 | 1 | 0 |
| window | 3 | 0 | 3 |
| **Total** | **51** | **28** | **7** |

## What the generator decides

[WebRef](https://www.npmjs.com/package/@webref/idl) supplies parsed Web IDL.
[The generator](generate.mjs) resolves inheritance, partial interfaces and
included mixins. It derives the selected operation's parameter and result
types or the selected attribute's getter or setter. It emits both sides of
the same call from that information.

**Direct** means one member with the shared conversions and no extra
per-binding options. For example, `fill_rect` comes from
`CanvasRenderingContext2D.fillRect` via the `CanvasRect` mixin. The
receiver becomes an i32 handle and its four coordinates become doubles.
The default call omits trailing optional parameters. String inputs become
pointer and length pairs. A string result uses the existing buffer writer.
Object results acquire handles, booleans use i32 and floats widen to double.

**Adapted** means the selection follows a property path or specifies
an extra rule. All 28 still produce both a declaration and a method.
Here are some examples.

- `add_class` follows `classList` and passes one token to a variadic method.
- `draw_image` picks the five-argument overload and accepts an image handle.
- `set_fill_gradient` selects the CanvasGradient branch of a union.
- `measure_text` projects the width of TextMetrics.
- `create_svg_element` supplies the SVG namespace to createElementNS.
- `client_x` and `client_y` preserve the package's double ABI for coordinates.
- `console_log` accepts one UTF-8 argument from the variadic JavaScript API.

## What stays handwritten

[The selection](surface.mjs) owns every provider, public name, receiver
and adaptation. Web IDL cannot infer those choices from the application.
For example, the trial uses HTMLInputElement as the representative
declaration for control values. It adds no runtime type restriction on
other controls with the same property.

| Imports | Package behaviour |
| --- | --- |
| `release` | Handle table, stale IDs, disposal and cancellation |
| `on_click`, `on_event` | Token dispatch, listener removal and borrowed event lifetime |
| `request_frame`, `set_timeout`, `set_interval` | Wasm export names, callback signatures, scheduling and cancellation |
| `read_pixel` | Read a 1×1 rectangle and copy four RGBA bytes into Wasm memory |

The loader, memory views, UTF-8 decoding and copying, handle ownership and
listener helpers also remain handwritten. They are shared code outside the
86 imports. Encoding those seven special cases in templates would still
require maintaining the same behaviour.

## Reproduce

Use the [normal toolchain](../../README.md#try-it) plus Node.js 18+ and npm.
Run from the repository root with tools on PATH or absolute Make overrides.
Only the installation step needs network access.

```sh
mkdir -p build/idl
npm install --prefix build/idl --ignore-scripts --no-save --no-audit --no-fund @webref/idl@3.88.3 webidl2@24.5.0
make all consumer
make idl-trial
cmp build/catalogue.ll build/idl/trial/build/catalogue.ll
cmp build/consumer/build/app.wasm build/idl/trial/build/consumer/build/app.wasm
cmp build/callbacks.wasm build/idl/trial/build/callbacks.wasm
python3 -m http.server 8000 --bind 127.0.0.1 --directory build/idl/trial/build/consumer/build
```

Open [the trial checks](http://127.0.0.1:8000/check.html) in a browser with
real-time animation frames and expect **PASS**. The Wasm comparisons check
the two compiled fixtures. The browser runs the generated JavaScript,
checks all host names and argument counts and exercises representative
behaviour. Neither test establishes full behavioural equivalence for all
inputs.

For just the comparison, run `node tools/idl/generate.mjs` after installing
the pinned packages. Inspect `build/idl/inventory.json` for individual
decisions. An unmatched declaration, signature mismatch, unsupported
conversion or ambiguous overload stops the trial.

## Recommendation

Keep this opt-in while the package API settles. The experiment reads
the reference files for order, headers and signature checks, and copies
the seven manual methods by source indentation. It does not preserve the
per-function documentation or parse arbitrary JavaScript. Before adopting
generation for releases, give the handwritten helpers and exceptions
their own module, retain documentation alongside the selections and check
in the generated files for review. Consumers can then keep building without
Node.js or network access. No compiler feature is needed for this approach.
