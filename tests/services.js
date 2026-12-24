// Copyright (c) 2026 xllc contributors
// SPDX-License-Identifier: MIT OR Apache-2.0

import { createHost } from "./web.js";

function check(condition, message) {
	if (!condition) throw new Error(message);
}

function throwsSync(action, type = RangeError) {
	try { action(); } catch (error) { if (error instanceof type) return; throw error; }
	throw new Error("Expected synchronous " + type.name);
}

// Exercise browser APIs with a fresh module instance and no shared state.
export async function checkServices() {
	const memory = new WebAssembly.Memory({ initial: 1 });
	const completions = [];
	const host = createHost(() => ({ memory, web_complete(token, id, status) {
		completions.push([token, id, status]);
	} }));
	const encoder = new TextEncoder();
	const decoder = new TextDecoder();
	function put(value, offset = 0) {
		const bytes = encoder.encode(value);
		new Uint8Array(memory.buffer, offset).set(bytes);
		return [offset, bytes.length];
	}
	function read(method, ...args) {
		const count = host[method](...args, 0, 0);
		if (count < 0) return null;
		check(host[method](...args, 1024, count) === count, "size changed");
		return decoder.decode(new Uint8Array(memory.buffer, 1024, count));
	}
	async function expect(token, id, status = 0) {
		for (let i = 0; i < 200 && !completions.length; i++) {
			await new Promise(resolve => setTimeout(resolve, 10));
		}
		const result = completions.shift();
		check(result?.join() === [token, id, status].join(), "completion " + token + " got " + result);
	}

	const key = put("xllc-test-" + crypto.randomUUID());
	for (const storage of [host.local_storage(), host.session_storage()]) {
		try {
			check(read("storage_get", storage, ...key) === null, "missing storage item");
			host.storage_set(storage, ...key, ...put("", 128));
			check(read("storage_get", storage, ...key) === "", "empty storage item");
			host.storage_set(storage, ...key, ...put("café ✓", 128));
			check(read("storage_get", storage, ...key) === "café ✓", "storage UTF-8");
			check(read("storage_key", storage, host.storage_length(storage)) === null, "storage end");
		} finally {
			host.storage_remove(storage, ...key);
			host.release(storage);
		}
	}

	// Never read or modify the system clipboard. Cover synchronous access errors too.
	const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
	let written;
	const clipboard = {
		writeText(value) { written = value; return Promise.resolve(); },
		readText() { return Promise.resolve(written); }
	};
	Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
	try {
		const noCallback = createHost(() => ({ memory }));
		let missing = false;
		try { noCallback.clipboard_write_text(...put("unused"), 0); }
		catch (error) { missing = error instanceof TypeError; }
		check(missing && written === undefined, "missing export before side effects");
		// Invalid ABI inputs throw before starting any request or browser operation.
		new Uint8Array(memory.buffer)[0] = 0xff;
		throwsSync(() => host.clipboard_write_text(0, 1, 99), TypeError);
		throwsSync(() => host.fetch_get(0, 1, 99), TypeError);
		throwsSync(() => host.clipboard_write_text(memory.buffer.byteLength, 1, 99));
		await Promise.resolve();
		check(written === undefined && !completions.length, "invalid text started a request");
		const write = host.clipboard_write_text(...put("π ✓"), 1);
		check(written === "π ✓" && !completions.length, "gesture timing");
		throwsSync(() => host.request_bytes(write, 0, 0));
		await expect(1, write);
		check(host.request_bytes(write, 0, 0) === -1, "void result");
		host.release(write);
		const request = host.clipboard_read_text(2);
		memory.grow(1);
		await expect(2, request);
		check(read("request_bytes", request) === "π ✓", "clipboard read");
		host.release(request);
		throwsSync(() => host.request_bytes(request, 0, 0));
		// Tokens can repeat. Resolve two concurrent requests in reverse order.
		const pending = [];
		clipboard.readText = () => new Promise(resolve => pending.push(resolve));
		const first = host.clipboard_read_text(9);
		const second = host.clipboard_read_text(9);
		pending[1]("second");
		pending[0]("first");
		await expect(9, second);
		await expect(9, first);
		check(read("request_bytes", first) === "first" && read("request_bytes", second) === "second",
			"independent request results");
		host.release(first);
		host.release(second);
		clipboard.readText = () => { throw new Error("denied"); };
		const denied = host.clipboard_read_text(3);
		await expect(3, denied, 1);
		check(read("request_error", denied).includes("denied"), "synchronous permission error");
		host.release(denied);
		clipboard.readText = () => Promise.reject(new Error("rejected"));
		const failed = host.clipboard_read_text(4);
		await expect(4, failed, 1);
		check(read("request_error", failed).includes("rejected"), "rejection");
		host.release(failed);
		host.release(host.clipboard_read_text(99));
	} finally {
		if (original) Object.defineProperty(navigator, "clipboard", original);
		else delete navigator.clipboard;
	}

	const page = host.fetch_get(...put("index.html"), 5);
	await expect(5, page);
	check(host.fetch_status(page) === 200 && read("request_bytes", page).includes("app.wasm"),
		"local fetch");
	host.release(page);

	// Intercept only this test's POST and cancellation. Avoid off-origin traffic.
	const originalFetch = window.fetch;
	let signal;
	try {
		window.fetch = async (url, options) => {
			signal = options.signal;
			await Promise.resolve();
			check(options.method === "POST", "POST method");
			return new Response(options.body, { status: 404 });
		};
		const payload = new Uint8Array(memory.buffer, 128, 3);
		payload.set([0, 255, 7]);
		const post = host.fetch_post(...put("/echo"), 128, 3, 6);
		payload.fill(0);
		memory.grow(1);
		await expect(6, post);
		check(host.fetch_status(post) === 404 && host.request_error(post, 0, 0) === -1, "HTTP error");
		const output = new Uint8Array(memory.buffer, 131072, 3);
		check(host.request_bytes(post, 131072, 2) === 3 && output.join() === "0,0,0", "short buffer");
		check(host.request_bytes(post, 131072, 3) === 3 && output.join() === "0,255,7", "POST bytes");
		host.release(post);
		host.release(host.fetch_post(...put("/abort"), 128, 3, 99));
		check(signal.aborted, "fetch abort");
	} finally {
		window.fetch = originalFetch;
	}

	// Silent mono PCM at 8 kHz for 10 ms. No connection to the speakers.
	const context = host.audio_context();
	throwsSync(() => host.audio_decode(context, memory.buffer.byteLength, 1, 99));
	const oscillator = host.audio_oscillator(context);
	const frequency = host.audio_frequency(oscillator);
	const gain = host.audio_gain_node(context);
	host.audio_param_set(frequency, 220);
	check(host.audio_param_value(frequency) === 220 && host.audio_sample_rate(context) > 0,
		"audio parameters");
	host.audio_connect(oscillator, gain);
	host.audio_disconnect(oscillator);
	const wav = new Uint8Array(memory.buffer, 0, 124);
	wav.set([82,73,70,70,116,0,0,0,87,65,86,69,102,109,116,32,16,0,0,0,1,0,1,0,
		64,31,0,0,64,31,0,0,1,0,8,0,100,97,116,97,80,0,0,0]);
	wav.fill(128, 44);
	const decode = host.audio_decode(context, 0, wav.length, 7);
	wav.fill(0);
	await expect(7, decode);
	const buffer = host.request_object(decode);
	host.release(decode);
	check(Math.abs(host.audio_duration(buffer) - 0.01) < 0.001, "decoded object lifetime");
	const source = host.audio_buffer_source(context);
	host.audio_set_buffer(source, buffer);
	const close = host.audio_close(context, 8);
	await expect(8, close);
	for (const id of [source, buffer, frequency, oscillator, gain, close, context]) host.release(id);
	throwsSync(() => host.audio_resume(context, 99));
	await Promise.resolve();
	check(!completions.length, "unexpected callback");
}
