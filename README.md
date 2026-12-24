<!--
Copyright (c) 2026 xllc contributors
SPDX-License-Identifier: MIT OR Apache-2.0
-->

# xllc-bindings-web

The [XLLC](https://github.com/jacogr/xllc) declarations in `bindings/web/`
and the browser host in `runtime/web.js` form one package. Pin them at the
same Git revision. The [example](example/) uses only HTML and XLLC.

## Try it

Use [XLLC with W2b](https://github.com/jacogr/xllc/pull/794) or later.
Put `xllc`, Clang with the wasm32 backend and `wasm-ld` on PATH.
Use matching LLVM 21+ tools. You also need GNU Make, Python 3 for the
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
Export linear memory as `memory`. The Makefile exports any of the four
callback functions below that your app defines. Make host calls from
`start` or later, after exports become available.

## Binding inventory

Register the package once with `-I vendor/web/bindings`. Each provider
declares a logical key such as `&binding web <web/dom>`. Consumers drop the
old `.h` suffix and import only the functions they use.

```llvm
&import <web/dom> { @query_selector, @set_text }
&import <web/handles> { @release }
```

The links give the exact XLLC declarations. All functions use the Wasm
`env` import module.

| Key | Operations |
| --- | --- |
| [web/dom](bindings/web/dom.xlls) | Selectors, traversal, child mutation, cloning, text, IDs, attributes and disabled state |
| [web/css](bindings/web/css.xlls) | Class tokens, inline properties, computed styles, element dimensions and scrolling |
| [web/html](bindings/web/html.xlls) | Form values, numeric steps, selection, control state, focus, validation, reset and submit requests |
| [web/events](bindings/web/events.xlls) | Clicks, named event subscriptions, targets, cancellation, propagation, mouse, wheel, pointer, touch and keyboard data |
| [web/canvas](bindings/web/canvas.xlls) | 2D contexts, rectangles, paths, ellipses, hit tests, clipping, state, transforms, shadows, text, gradients, image regions and pixel reads |
| [web/svg](bindings/web/svg.xlls) | SVG namespace creation, geometry length and points along paths. Use DOM attributes for shapes, path data and transforms |
| [web/window](bindings/web/window.xlls) | Animation frames, timeouts, intervals, viewport size, scroll position and device pixel ratio |
| [web/console](bindings/web/console.xlls) | Log, warning and error messages |
| [web/handles](bindings/web/handles.xlls) | Release owned references and cancel subscriptions or scheduled work |

## Browser boundary

`ptr` and `i32` cross as Wasm i32, and `double` crosses as f64. Pass
booleans as zero or nonzero. Boolean results are 0 or 1. Input strings
are pairs of offsets and UTF-8 byte lengths excluding a terminator. The
host decodes synchronously from current memory, retains no borrowed bytes
and throws on invalid UTF-8 or out-of-range reads.

String reads such as `get_value(control, destination, capacity)` and
`event_key(event, destination, capacity)` take the destination and capacity
last and return the required UTF-8 byte count. A missing attribute returns
`-1` from `get_attribute` and leaves the buffer untouched. An empty attribute
returns zero. Test for a negative result before using it as a length.

Query with zero capacity. A short buffer stays untouched. A large
enough buffer receives exactly that many bytes without a terminator.
Check the returned count again in case a control changed between calls.

### Ownership

Each successful query, creation, context acquisition, gradient,
subscription or schedule returns an independent positive handle local to
one instance. A missing selector match or unavailable 2D context returns
zero. Pass the correct kind to each operation. Release each owned handle
once or retain it for the page lifetime. Zero is safe to release. Stale
IDs throw and are never reused. Moving, detaching or releasing an element
does not cancel listeners. Release the subscription to unsubscribe.

Traversal functions such as `parent_element` and `closest` return zero for
a missing relative or an owned handle on success. Release each successful
lookup even when another handle refers to the same element. Use
`replace_child(parent, replacement, old)` or `remove_child(parent, child)`
without transferring ownership.

### Styles and controls

Read inline declarations with `get_style`. Call `computed_style(element)`
once to obtain a live style handle. Pass that handle to
`computed_property(style, name, name_length, destination, capacity)` and
release it when done. Layout and scroll measurements use CSS pixels.

Use `set_selection_range(control, start, end)` with UTF-16 code unit
offsets. The end is exclusive. Numeric inputs can return NaN from
`get_value_number`. Pass an empty string to `set_custom_validity` to clear
a custom error.

### Callback exports

The [callback fixture](tests/callbacks.xlls) demonstrates input, a frame
and a timeout. Export the corresponding function for every API you use.

| Registration | Required export |
| --- | --- |
| `on_click(element, token)` | `void @click(i32 token)` |
| `on_event(element, name, length, token)` | `void @web_event(i32 token, i32 event)` |
| `request_frame(token)` | `void @frame(i32 token, double timestamp_ms)` |
| `set_timeout(token, delay_ms)`, `set_interval(token, delay_ms)` | `void @timer(i32 token)` |

Events are synchronous. The event handle is borrowed only during
`web_event`. Do not release or store it. `event_target` returns an owned
reference that can outlive dispatch. Use the accessor for the registered
event type. Mouse and pointer coordinates are viewport CSS pixels. Touch
indices address the active touches from zero to `touch_count - 1`.
Read wheel deltas with `delta_x`, `delta_y` and `delta_z`. The value of
`delta_mode` selects pixels (0), lines (1) or pages (2).
Listeners allow `prevent_default` on cancelable events. A timer or frame
handle must be released even after a one-shot callback fires. Releasing
a pending request cancels it.

### Drawing

Canvas calls take the context handle first. Use radians for angles and
0 through 1 for alpha and gradient stops. Assigning a gradient retains
its style in the context after you release the gradient handle.
`draw_image` accepts a loaded image or canvas handle and a destination
rectangle. For `draw_image_region`, pass the source rectangle before the
destination rectangle. Each uses x, y, width and height in that order.
`read_pixel(context, x, y, destination)` writes four RGBA
bytes. Browser restrictions on reading cross-origin images still apply.

For SVG, call `create_svg_element` for every node, including the root.
Use local names like `svg`, `circle` and `path`. Set `viewBox`, `d`,
`transform` or other attributes with `set_attribute`, then attach the
nodes with `append_child`. `path_length` returns geometry length in user units.
Use `path_x` and `path_y` with the same distance to sample a point.

## Verify the consumer

From this repository, build a separate copy of the two application files
and serve its output with the browser checks:

```sh
make consumer
python3 -m http.server 8000 --bind 127.0.0.1 --directory build/consumer/build
```

Open [the checks](http://127.0.0.1:8000/check.html) and expect **PASS**.
The consumer target imports every provider and collects function names
and argument counts with XLLC. The browser checks them against the host,
exercises the callbacks, tests memory growth, handle lifetimes, forms,
events and drawing, then clicks the example button in an iframe.

## Toolchain observations

XLLC expands with `--target=wasm32-unknown-unknown` before external
Clang compiles the resulting LLVM IR. The linker selects exports and
imports unresolved functions. Missing host functions fail at instantiation.
The build uses no libc or SDK.

Tested on Apple silicon with XLLC W2b, Clang and LLD 22 and headless
Google Chrome. Three button clicks produced the following DOM text and
Canvas alpha values, sampled with `getImageData(x, 30, 1, 1).data[3]`.

| Clicks | Output | x = 32 | x = 208 |
| --- | --- | ---: | ---: |
| 0 | Ready | 0 | 0 |
| 1 | ← Left | 255 | 0 |
| 2 | Right → | 0 | 255 |
| 3 | ← Left | 255 | 0 |

## Maintaining bindings

The providers in `bindings/web/` and the single-file host in `runtime/web.js`
are generated and committed together. Applications use those files directly.
To add an API, edit [the selection](tools/idl/surface.mjs) and follow the
[generator workflow](tools/idl/README.md). Only maintainers need Node.js.

## License

Choose either [MIT](LICENSE-MIT) or [Apache-2.0](LICENSE-APACHE).
