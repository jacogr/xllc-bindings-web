<!--
Copyright (c) 2026 xllc contributors
SPDX-License-Identifier: MIT OR Apache-2.0
-->

# Handle ownership audit

The [host](runtime/web.js) allocates a fresh positive ID in the instance's
table on each successful acquisition. Copying an ID or adopting it into a
typed wrapper creates no entry. Releasing one entry leaves other references
to the same object intact. An ID is never recycled in that instance.

## Acquisitions

Each row lists the raw operations that return an owned handle. Only
`event_target` has a checked result so far. The other results require
manual handling, including in the [typed providers](bindings/web/typed).

| Family | Acquisitions | Absence or cleanup |
| --- | --- | --- |
| Element | `query_selector`, `query_selector_in`, `closest`, `parent_element`, `first_child_element`, `last_child_element`, `next_element`, `previous_element`, `event_target` | A null result maps to zero. A target can outlive its event. |
| Element | `create_element`, `create_svg_element`, `clone_node` | Removing a node and dropping its handle are separate operations. |
| Context2D, Gradient | `context_2d`, `linear_gradient`, `radial_gradient` | An unavailable context yields zero. A style can keep a gradient alive. |
| Style, Storage | `computed_style`, `local_storage`, `session_storage` | Release the reference. Stored data persists. |
| Subscription | `on_click`, `on_event` | Release removes the listener, independently of the element handle. |
| Frame, Timer | `request_frame`, `set_timeout`, `set_interval` | Release cancels pending work. One-shot IDs still need release after firing. |
| Request | `clipboard_read_text`, `clipboard_write_text`, `fetch_get`, `fetch_post`, `audio_resume`, `audio_suspend`, `audio_close`, `audio_decode` | Release before dispatch suppresses completion and aborts pending fetch. Other browser work may continue. Release completed requests too. |
| AudioBuffer | `request_object` | Zero if the completed request has no object. A successful acquisition survives request release. |
| AudioContext, AudioNode, AudioParam | `audio_context`, `audio_destination`, `audio_buffer_source`, `audio_oscillator`, `audio_gain_node`, `audio_frequency`, `audio_gain` | Manage playback, connections and context closure separately from handle release. |

A guarded synchronous DOM exception can also yield zero. Read the
[guard error](README.md#recovering-from-browser-errors) to distinguish it
from ordinary absence. An asynchronous failure still has a request ID.
While the host is live, `release(0)` does nothing. Looking up zero or
using a stale ID throws. Final disposal invalidates the whole table.

## Callback and storage boundaries

- The host removes the event ID in a `finally` block around `web_event`.
  Even the typed event wrapper expires then. Snapshot any data needed
  later. Never release the event. Tokens, timestamps, status codes and
  byte counts carry no ownership.
- `web_complete` receives the original request ID. In the [raw fixture](tests/callbacks.xlls)
  the matching callback defers release. In the [typed fixture](tests/typed.xlls)
  `@web.then` transfers responsibility to a pending slot. Replacement and
  cancellation release the old request. Dispatch detaches the slot before
  calling the continuation and releases the request on normal return.
  The continuation's result is borrowed. Its state must outlive the wait.
- The host reads strings and copies asynchronous binary inputs during
  the import. Output buffers belong to the caller and are written
  synchronously. No memory view or caller stack address is needed later.
- The [example](example/app.xlls) assumes its bundled HTML. It releases
  the canvas element, controls parent and button, and keeps the label,
  available drawing context and click subscription until page disposal.
  The missing-context path retains only the label. The raw fixture stores
  subscription, frame, timeout and request IDs for their callbacks.

## Compiler boundary

The [event target example](README.md#checked-event-targets) checks one
complete acquisition and consumption path. The generator selects
`ownedOrZero` and `consumes` explicitly in [surface.mjs](tools/idl/surface.mjs).
Web IDL types alone cannot specify those transfers. Typed structs, global
slots, aliases, host disposal and callback expiry still need manual tracking.
Do not infer a borrow from the token or tie the acquired target to the
event's lifetime. Borrow and invalidation annotations require a verified
compiler nightly supporting those contracts and separate review.
