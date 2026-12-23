<!--
Copyright (c) 2026 xllc contributors
SPDX-License-Identifier: MIT OR Apache-2.0
-->

# xllc-bindings-web

The [XLLC](https://github.com/jacogr/xllc) declarations in `bindings/web/`
and the browser host in `runtime/web.js` form one package. Pin them at the
same Git revision. The [example](example/) uses only HTML and XLLC.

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

## Use the package from another directory

With this repository checked out at `vendor/web`, copy the example's
`app.xlls` and `index.html` into your application directory. Run there:

```sh
make -f vendor/web/Makefile WEB=vendor/web APP=. serve
```

The recipe copies the host next to the Wasm file. Include one loader per
page, with the module URL relative to the document:

```html
<script type="module" src="web.js" data-wasm="app.wasm"></script>
```

Serve Wasm as `application/wasm`. The loader instantiates the module with
the `env` imports below and calls the exported `start() -> void` once.
Export linear memory as `memory` and provide `click(i32 token) -> void`
for synchronous click dispatch. This recipe requires both functions.
Make host calls from `start` or later, after exports become available.

## Browser boundary

Arguments and results are wasm32 `i32` unless marked otherwise. String
arguments are an offset and a UTF-8 byte count in module-owned memory,
excluding any trailing terminator. The host takes a fresh view for each
call because memory growth can detach old views. It decodes synchronously,
retains no borrowed bytes and throws on invalid UTF-8 or out-of-range data.

| Import | Arguments | Result |
| --- | --- | --- |
| `query_selector` | offset, length | Owned element handle or zero for no match |
| `query_selector_in` | parent, offset, length | Owned matching descendant handle or zero |
| `create_element` | offset, length | Owned detached HTML element handle |
| `append_child` | parent, child | Moves the child to the end of the parent |
| `remove_element` | element | Detaches the element from its parent |
| `set_attribute` | element, name offset, name length, value offset, value length | Sets an attribute |
| `remove_attribute` | element, name offset, name length | Removes an attribute if present |
| `set_text` | element, offset, length | Sets text content |
| `set_disabled` | control, disabled | Nonzero disables the control |
| `add_class`, `remove_class` | element, offset, length | Adds or removes one class token |
| `toggle_class`, `has_class` | element, offset, length | Toggles or queries a class and returns membership as 1 or 0 |
| `set_style` | element, name offset, name length, value offset, value length | Sets an inline CSS property or custom property |
| `remove_style` | element, name offset, name length | Removes an inline property |
| `context_2d` | canvas | Owned 2D context handle or zero if unavailable |
| `set_fill_style` | context, offset, length | Sets the CSS fill color |
| `clear_rect`, `fill_rect` | context, x, y, width, height (all four coordinates are f64) | Clears or paints a rectangle |
| `on_click` | element, token | Owned subscription handle |
| `release` | handle | Releases one reference |

Class queries and toggles return integers, not handles. Use CSS spelling
such as `background-color` or `--accent` for property names.

Positive handles
belong to one module instance. Each acquisition creates an independent
reference. Pass the indicated object kind to each operation. Release each
handle once when finished or retain it for the page lifetime. Zero is safe
to release. Stale IDs throw and are never reused.

The example creates the Move button, sets its `aria-controls` attribute
and registers its click listener before appending it to `#controls`.
Moving or removing a node preserves its handles and listeners.
Releasing an element handle leaves the DOM node intact. A subscription
holds its own target reference and calls `click` with the original token
until the subscription itself is released. The example releases temporary
element handles and keeps the context, label and subscription for the page.

## Verify the consumer

From this repository, build a separate copy of the two application files
and serve its output with the browser checks:

```sh
make consumer
python3 -m http.server 8000 --bind 127.0.0.1 --directory build/consumer/build
```

Open [the checks](http://127.0.0.1:8000/check.html) and expect **PASS**.
The page checks memory growth, stale handles, listener lifetime and DOM mutations, then
clicks the example button in an iframe and samples its pixels and text.

## Toolchain observations

XLLC accepts explicit `-I` files using temporary keys such as
`&binding c <web/dom.h>`. The compiler currently requires C header syntax and lacks a web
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
