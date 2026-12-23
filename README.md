<!--
Copyright (c) 2026 xllc contributors
SPDX-License-Identifier: MIT OR Apache-2.0
-->

# xllc-bindings-web

[W0](https://github.com/jacogr/xllc-bindings-web/issues/1) tests a small browser
interface for [XLLC](https://github.com/jacogr/xllc). A button calls a freestanding
Wasm module. XLLC chooses the text and rectangle, and the browser draws them.

## Try it

Put an existing `xllc`, `llvm-as`, Clang with the wasm32 backend and `wasm-ld`
on PATH. Use matching LLVM tools. You also need GNU Make, Python 3 for the
local server and a browser with WebAssembly streaming support.

```sh
make serve
```

Open [the example](http://127.0.0.1:8000/) and wait for **Ready**. Press
**Move** three times. The label and teal square should alternate left, right,
left. Stop the server with Ctrl+C. Plain `make` builds into `build/` without
starting a server.

## Browser boundary

The module exports its linear memory as `memory` and a function
`step(i32 label, i32 canvas) -> void`. There is no entry point. The page
enables clicks after instantiation and calls `step(0, 1)` on each click.
Handle 0 refers to the output element and 1 to the Canvas 2D context.
JavaScript owns both objects for the page lifetime. The handles are fixed
array indices and never cross page loads.

| Wasm import | Parameters | Effect |
| --- | --- | --- |
| `env.set_text` | `i32 id, i32 offset, i32 length` | Decode UTF-8 into the element's text |
| `env.clear_rect` | `i32 id, f64 x, f64 y, f64 width, f64 height` | Clear the previous marker |
| `env.fill_rect` | `i32 id, f64 x, f64 y, f64 width, f64 height` | Paint the new marker |

All imports return void. The module owns the static strings. Lengths count
bytes and exclude the trailing zero. The host borrows a fresh view of the
current memory buffer for each call and decodes synchronously.

## Toolchain observations

XLLC accepts the two explicit `-I` files using temporary `&binding c <web/dom.h>`
keys. The compiler currently requires C header syntax and lacks a web
ecosystem. The build uses no libc, SDK or compiler patch. XLLC emits bitcode,
external Clang selects `wasm32-unknown-unknown` (and warns about overriding
the target triple), and `wasm-ld` selects exports and imports unresolved
functions. A missing host function will fail at instantiation.

Tested on Apple silicon with XLLC `0.0.261223.1631-fb1ab27`, LLVM/Clang
and LLD 22.1.8, GNU Make 3.81, Python 3.14.2 and headless Google Chrome
159.0.8154.113. Three button clicks produced the following DOM text and
Canvas alpha values, sampled with `getImageData(x, 30, 1, 1).data[3]`.

| Clicks | Output | x = 32 | x = 208 |
| --- | --- | ---: | ---: |
| 0 | Ready | 0 | 0 |
| 1 | ← Left | 255 | 0 |
| 2 | Right → | 0 | 255 |
| 3 | ← Left | 255 | 0 |

## License

Choose either [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE).
