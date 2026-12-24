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
Export linear memory as `memory`. The Makefile exports any of the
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
| [web/storage](bindings/web/storage.xlls) | Local and session storage, keys and UTF-8 values |
| [web/async](bindings/web/async.xlls) | Completed request bytes, errors and object handles |
| [web/clipboard](bindings/web/clipboard.xlls) | Read and write text |
| [web/fetch](bindings/web/fetch.xlls) | GET, binary POST, response status and bytes |
| [web/audio](bindings/web/audio.xlls) | Web Audio contexts, decoding, sources, gain, oscillators and scheduling |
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

The [callback fixture](tests/callbacks.xlls) demonstrates input, a frame,
a timeout and a fetch. Export the corresponding function for every API you use.

| Registration | Required export |
| --- | --- |
| `on_click(element, token)` | `void @click(i32 token)` |
| `on_event(element, name, length, token)` | `void @web_event(i32 token, i32 event)` |
| `request_frame(token)` | `void @frame(i32 token, double timestamp_ms)` |
| `set_timeout(token, delay_ms)`, `set_interval(token, delay_ms)` | `void @timer(i32 token)` |
| Promise-backed operations | `void @web_complete(i32 token, i32 request, i32 status)` |

Events are synchronous. The event handle is borrowed only during
`web_event`. Do not release or store it. `event_target` returns an owned
reference that can outlive dispatch. Use the accessor for the registered
event type. Mouse and pointer coordinates are viewport CSS pixels. Touch
indices address the active touches from zero to `touch_count - 1`.
Read wheel deltas with `delta_x`, `delta_y` and `delta_z`. The value of
`delta_mode` selects pixels (0), lines (1) or pages (2).
Listeners allow `prevent_default` on cancelable events. A timer or frame
handle must be released even after a one-shot callback fires. Releasing
a pending timer or frame cancels it.

### Storage

`local_storage()` and `session_storage()` return owned browser storage
handles. All storage operations are synchronous. Acquire the handle once,
call `storage_get` or `storage_set` with a UTF-8 key, then release the
handle. A missing item or out-of-range key returns -1. Empty strings
return zero. Browser access and quota exceptions propagate to the caller.
`storage_clear` deletes **every key in that storage area**. Prefer
`storage_remove` for individual keys.

### Asynchronous requests

[The fixture](tests/callbacks.xlls) shows a complete fetch and callback.
Use the same protocol for clipboard operations and the asynchronous audio
methods. No additional compiler support is needed.

Invalid UTF-8, out-of-bounds inputs and stale handles throw synchronously
before a request exists. These calls never deliver a completion. Browser
exceptions and rejected promises both deliver a failure asynchronously.

1. Export `void @web_complete(i32 token, i32 request, i32 status)`.
   The host checks for the export before starting the operation.
2. Pass an application token as the last argument to the import. The call
   returns an owned request ID. Store it before returning to the browser.
   The host consumes strings and copies byte inputs immediately.
3. On a later microtask the host delivers the original token and ID once.
   Status 0 means success. Status 1 means failure. Requests can finish out
   of order. Use the ID to distinguish requests even when tokens match.
4. Read the result and release the request. An XLLC callback can use
   `&defer @release(%request)` and `&ret` on all exit paths. Keep the
   request longer only if you still need the result.

| Accessor | Meaning |
| --- | --- |
| `request_bytes(id, dst, capacity)` | Raw response bytes or UTF-8 clipboard text |
| `request_error(id, dst, capacity)` | UTF-8 error description on failure |
| `request_object(id)` | A new owned handle to a decoded audio buffer, or zero |
| `fetch_status(id)` | HTTP status when available, otherwise zero |

Byte and error reads use the same size query and all-or-nothing copy as
string reads. An absent result returns -1. An empty byte result returns
zero. Access before completion or after release throws. A completed
request holds its result until release. An acquired object handle stays
valid independently.

Release a pending request to suppress delivery. Fetch also signals abort.
The browser may still complete other operations, including a clipboard
write or audio state change. Releasing a request cannot undo side effects.

### Clipboard and fetch

Use `clipboard_read_text(token)` or
`clipboard_write_text(offset, length, token)` inside a user gesture in a
secure context. The host calls the browser immediately to preserve user
activation. Handle denial through `request_error`. See the
[Clipboard API permission rules](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard_API#security_considerations).

`fetch_get(url, length, token)` and
`fetch_post(url, length, data, size, token)` use browser fetch defaults.
POST sends raw bytes. The entire response is buffered before delivery.
Check `fetch_status` even on success. A 404 can return a readable body.
Transport and body-read failures use status 1. See
[Using Fetch](https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API/Using_Fetch).

### Audio

Create an `audio_context()` and call `audio_resume(context, token)` from a
[user gesture](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API/Best_practices#autoplay_policy).
Resume, suspend, close and decode return requests. Node creation,
connections and scheduling are synchronous. Use `audio_time` for the
context clock in seconds.

To play encoded data, pass it to `audio_decode(context, data, size, token)`.
On success acquire the buffer with `request_object`, create a source with
`audio_buffer_source`, set its buffer, connect it to `audio_destination`
and call `audio_start`. Release each owned handle when finished. Releasing
a handle drops the reference only. Use `audio_stop`, `audio_disconnect`
and `audio_close` for playback, graph and context shutdown.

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
[Service checks](tests/services.js) use temporary storage keys, a local
GET, simulated clipboard and POST operations and silent audio decoding.
They never read or write the system clipboard.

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
