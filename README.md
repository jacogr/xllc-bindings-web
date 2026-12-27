<!--
Copyright (c) 2026 xllc contributors
SPDX-License-Identifier: MIT OR Apache-2.0
-->

# xllc-bindings-web

> The web bindings and browser runtime have moved to [jacogr/xllc-bindings](https://github.com/jacogr/xllc-bindings/blob/master/docs/web/README.md).
> Use that repository for new work and issue reports. The instructions below apply to existing checkouts of this repository.

The [XLLC](https://github.com/jacogr/xllc) declarations in `bindings/web/`
and the browser host in `runtime/web.js` form one package. Pin them at the
same Git revision. The [example](example/) uses only HTML and XLLC.

## Try it

Use [XLLC with filename-based imports](https://github.com/jacogr/xllc/issues/1155)
(nightly `0.0.261226.1146-a27e60c` or later).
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

Pass the directory `-I vendor/web/bindings`. Each import key is the
module path relative to that directory, without `.xlls`. For example,
`web/typed/dom` corresponds to `bindings/web/typed/dom.xlls`.

```llvm
&import <web/dom> { @query_selector, @set_text }
&import <web/handles> { @release }
```

The links give the raw XLLC declarations. These functions use the Wasm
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
| [web/runtime](bindings/web/runtime.xlls) | One-call DOM exception recovery and module disposal |
| [web/storage](bindings/web/storage.xlls) | Local and session storage, keys and UTF-8 values |
| [web/async](bindings/web/async.xlls) | Completed request bytes, errors and object handles |
| [web/clipboard](bindings/web/clipboard.xlls) | Read and write text |
| [web/fetch](bindings/web/fetch.xlls) | GET, binary POST, response status and bytes |
| [web/audio](bindings/web/audio.xlls) | Web Audio contexts, decoding, sources, gain, oscillators and scheduling |
| [web/handles](bindings/web/handles.xlls) | Release owned references and cancel subscriptions or scheduled work |

## Typed handles

The [example](example/app.xlls) uses the optional XLLC wrappers. Import
[web/typed](bindings/web/typed.xlls) for handle types and lifetime helpers,
then add [operation providers](bindings/web/typed/) as needed. For example,
use the following imports and calls inside an application.

```llvm
&import <web/typed> { @web.release_element }
&import <web/typed/dom> { @web.query_selector, @web.set_text }

define void @start() {
    %label = @web.query_selector(&"output")
    &if icmp ne i32 %label/id, 0 {
        @web.set_text(%label, &"Ready")
        @web.release_element(%label)
    }
    ret void
}
```

Each operation provider wraps the corresponding raw functions in XLLC.
Keep using `<web/runtime>` directly for error recovery and disposal.
Text inputs accept a `%WebString` slice such as `&"Ready"`. Binary inputs
and output buffers still take a pointer and a byte count.

Named structs catch family mistakes such as passing a `%WebElement` where
a `%WebContext2D` is required. HTML and SVG elements share the element
family. Audio nodes share another. The browser still checks specific
operations. Check `%handle/id` for zero on nullable returns. Use that field
for raw calls or adopt an owned raw ID with e.g. `@web.adopt_element`.
Adoption and copying create no extra reference. Release each owned ID once.
The compiler cannot enforce unique ownership or callback lifetimes.

Wrap the event ID with `@web.borrow_event` inside `@web_event`. Copy needed
data before returning. Never release or save the event. An acquired target
and the subscription each have independent ownership.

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

#### Checked event targets

Raw XLLC shorthand now requires a presence check for `event_target`.
Only the successful branch owns a target. The event itself belongs to
the host until the callback returns.

```llvm
&import <web/events> { @event_target }
&import <web/dom> { @set_text }
&import <web/handles> { @release }

define void @web_event(i32 %token, i32 %event) {
    &if %target = @event_target(%event) {
        @set_text(%target, &z"clicked", 7)
        @release(%target)
    }
    &ret
}
```

The raw declarations use `&owned(failure = 0)` on the result and
`&owned` on the release argument. Native LLVM calls still use the
original `i32 (i32)` and `void (i32)` signatures and require manual
checks. Ordinary unmanaged IDs remain accepted by `release`. It cannot
identify a borrowed ID or detect copies of an unmanaged value.

The typed wrapper returns a zero `%WebElement` on absence. On success
it packs the ID into the returned struct and uses `&disown %id` to
end local tracking. This emits no host call. The caller must still check
`%target/id` and call `@web.release_element` for a live target.
See the [handle audit](handles.md) for the other families and limits.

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

### Recovering from browser errors

Calls normally propagate synchronous exceptions. To recover from a
browser `DOMException`, call `web_try()` immediately before the import.
It clears the previous error and protects one call on that instance.
A caught exception produces zero for a numeric return and no result for
a void call. Check the error even when zero could be a valid result.

```llvm
&import <web/runtime> { @web_try, @web_error_name }
&import <web/storage> { @storage_set }

; Return true if the browser accepted the write.
define i1 @save(i32 %store) {
	@web_try()
	@storage_set(%store, &z"theme", 5, &z"dark", 4)
	%name = alloca [64 x i8], align 1
	%size = @web_error_name(%name, 64)
	&ret icmp eq i32 %size, -1
}
```

`web_error_name` and `web_error_message` follow the string read convention.
They return -1 when the protected call succeeded. For example, a quota
failure reports `QuotaExceededError`. Reading the error does not consume
it. Read it before another `web_try`, including in a nested callback.
Protect acquisition and mutation separately. The guard does not roll back
effects, catch invalid handles or malformed memory inputs, or intercept
asynchronous failures. Use `request_error` for those failures.

### Shutting down an instance

Call `web_dispose()` as the final import when the module is done. It
invalidates all handles, removes listeners, cancels timers and frames,
aborts pending fetches and suppresses future completions. It also starts
closing every open audio context the host created, including contexts
whose handles were released. Closing audio runs asynchronously. Disposal
is safe to repeat. Other imports throw after disposal. Finish any deferred
releases first. Disposal leaves DOM nodes and storage contents intact.

The default loader disposes on failed startup or when the page is left
without entering the browser's back/forward cache. For an application
that mounts and unmounts modules, use the module API without a
`data-wasm` attribute.

```js
import { load } from "./web.js";
const dispose = await load("app.wasm");
// On unmount
dispose();
```

### Storage

`local_storage()` and `session_storage()` return owned browser storage
handles. All storage operations are synchronous. Acquire the handle once,
call `storage_get` or `storage_set` with a UTF-8 key, then release the
handle. A missing item or out-of-range key returns -1. Empty strings
return zero. Use `web_try` to handle access and quota exceptions.
`storage_clear` deletes **every key in that storage area**. Prefer
`storage_remove` for individual keys.

### Asynchronous requests

[The fixture](tests/callbacks.xlls) shows a complete fetch and callback.
Use the same protocol for clipboard operations and the asynchronous audio
methods. No additional compiler support is needed.

Invalid UTF-8, out-of-bounds inputs and stale handles throw synchronously
before a request exists. These calls never deliver a completion. Browser
exceptions and rejected promises both deliver a failure asynchronously.

Store continuation state explicitly in module-owned memory. Snapshot
any borrowed event data before returning from the event handler. Keep
the listener's lifetime independent of any requests it starts. Raw handle
and token values cross the Wasm boundary as i32.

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

### Typed continuations

Use one zero-initialized `%WebPending` slot per concurrent operation.
The [working fixture](tests/typed.xlls) routes two requests through one
export and starts another fetch inside a continuation.

```llvm
&import <web/typed> { %WebPending, %WebResult, @web.then, @web.dispatch }
&import <web/typed/fetch> { @web.fetch_get, @web.fetch_status }

@slot = internal global %WebPending zeroinitializer
@http = internal global i32 0

define void @start() {
    @web.then(@slot, @web.fetch_get(&"/data", 7), @done, @http)
    ret void
}

define internal void @done(%WebResult %result, ptr %state) {
    &if icmp ne i32 %result/status, 0 { ret void }
    %code = @web.fetch_status(%result)
    store i32 %code, ptr %state
    ret void
}

define void @web_complete(i32 %token, i32 %id, i32 %status) {
    &if @web.dispatch(@slot, %token, %id, %status) { ret void }
    ret void
}
```

- Pass a live request and a non-null continuation to `@web.then`. The
  slot takes ownership. Replacing a different request cancels it.
  `@web.cancel(@slot)` releases a pending request and is safe on an idle slot.
- Keep the slot and any state alive until cancellation or completion.
  Never copy a live slot. Stack locals expire on return. A token can be
  shared across requests and the originating listener can end independently.
- Dispatch by request ID. Zero, stale and unrelated IDs return false.
  Try other slots until one returns true. The matching slot clears before
  invoking its continuation once, so the callback can reuse it immediately.
- Read the borrowed `%WebResult` during the callback with `<web/typed/async>`
  or `@web.fetch_status`. Dispatch releases the request on normal callback
  return. Copy data or acquire an owned audio buffer before returning.
  Dispose the host only after callbacks return.

### Clipboard and fetch

Use `clipboard_read_text(token)` or
`clipboard_write_text(offset, length, token)` inside a user gesture in a
secure context. The host calls the browser immediately to preserve user
activation. Handle denial through `request_error`. See the
[Clipboard API permission rules](https://developer.mozilla.org/en-US/docs/Web/API/Clipboard_API#security_considerations).

`fetch_get(url, length, token)` and
`fetch_post(url, length, data, size, token)` use browser fetch defaults.
POST sends raw bytes. Each request defaults to **16 MiB** of decoded
response bytes and a **30 second** deadline for headers and body together.
Set `fetch_limits(max_bytes, timeout_ms)` with two positive i32 values
before starting a request to change both defaults for that instance.
Active requests retain their original limits.

The host counts bytes from the response stream. It stops reading at the
first chunk that would exceed the limit. Timeouts signal abort. Both
failures deliver status 1 and an error description without partial bytes.
The limit applies per response. POST inputs and total memory across
concurrent requests are separate. Release each request promptly.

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
The consumer target compiles all typed wrappers, checks invalid handle and
callback uses in [negative fixtures](tests/invalid/), and collects raw function names
and argument counts with XLLC. The browser checks them against the host,
exercises the callbacks, tests memory growth, handle lifetimes, forms,
events and drawing, then clicks the example button in an iframe.
[Service checks](tests/services.js) use temporary storage keys, a local
GET, simulated clipboard and POST operations and silent audio decoding.
They never read or write the system clipboard. [Runtime checks](tests/runtime.js)
simulate quota failures, oversize and stalled response streams, teardown
and failed initialization.

### Reproducing CI

Pull requests and pushes to master run one Linux job. It checks generated
files, builds both applications with the latest verified
[xllc nightly](https://github.com/jacogr/xllc/blob/master/docs/distribution.md#nightly-downloads),
runs the browser checks and compiles the full catalogue for Wasm.
The installer reads the nightly pointer once and checks the archive
digest, platform, source revision and compiler version. The log records
the resolved revision for reproducibility.

On a supported nightly host with curl, Node.js, npm, Google Chrome and
the usual LLVM tools, run the following commands from the repository root.

```sh
make idl-setup browser-setup
make generate-test
python3 tools/nightly.py
make -B all browser-test XLLC="$PWD/build/nightly/xllc"
```

The browser runner starts a temporary loopback server and launches the
installed Chrome with an isolated profile. It waits for the real-time
checks to finish and fails on page errors, a timeout or a failed check.
Use an absolute `XLLC` path because the consumer builds in a subdirectory.

## Toolchain observations

The Makefile builds the complete module with `xllc build`. For example,
the following command builds the sample with its button callback.

```sh
mkdir -p build
xllc build example/app.xlls -I bindings --target=wasm32-unknown-unknown -O2 \
  --emit=wasm --link-arg=-Wl,--export=start \
  --link-arg=-Wl,--export-if-defined=click -o build/app.wasm
```

XLLC invokes Clang for compilation and linking. Set `CLANG` to select the
compiler and put the matching `wasm-ld` on PATH. The Makefile no longer
invokes the linker directly or reads `WASM_LD`. Use `make build/app.o`
to stop before linking.

The driver exports memory. The Makefile requires `start` and requests
each optional callback separately, including `web_complete`. Each raw
declaration names its `env` import explicitly. An unresolved call without
an import declaration fails at link time. A host missing an explicitly
imported function fails at instantiation. The build uses no libc or SDK.

Tested on Apple silicon with XLLC, Clang and LLD 22 and headless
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
