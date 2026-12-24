// Copyright (c) 2026 xllc contributors
// SPDX-License-Identifier: MIT OR Apache-2.0

import { createHost, load } from "./web.js";

function check(condition, message) {
	if (!condition) throw new Error(message);
}

function throws(action, type) {
	try { action(); } catch (error) { if (error instanceof type) return; throw error; }
	throw new Error("Expected " + type.name);
}

function fixture(callbacks = {}) {
	const memory = new WebAssembly.Memory({ initial: 1 });
	const host = createHost(() => ({ memory, ...callbacks }));
	const bytes = new Uint8Array(memory.buffer);
	function put(value) {
		const encoded = new TextEncoder().encode(value);
		bytes.set(encoded);
		return [0, encoded.length];
	}
	function read(method, ...args) {
		const length = host[method](...args, 512, 512);
		if (length < 0) return null;
		check(length <= 512, "unexpected size");
		return new TextDecoder().decode(bytes.subarray(512, 512 + length));
	}
	return { host, put, read };
}

function checkErrors() {
	const { host, put, read } = fixture();
	const storage = host.session_storage();
	const set = Storage.prototype.setItem;
	try {
		Storage.prototype.setItem = () => { throw new DOMException("full ✓", "QuotaExceededError"); };
		host.web_try();
		host.storage_set(storage, ...put("test"), 0, 0);
		check(read("web_error_name") === "QuotaExceededError", "storage error name");
		check(read("web_error_message") === "full ✓", "storage error message");
		throws(() => host.storage_set(storage, 0, 0, 0, 0), DOMException);
	} finally {
		Storage.prototype.setItem = set;
	}
	host.web_try();
	check(host.query_selector(...put("[")) === 0 && read("web_error_name") === "SyntaxError",
		"invalid selector");
	host.web_try();
	check(!host.query_selector(...put("#not-present")) && read("web_error_name") === null,
		"successful missing selector clears error");
	host.release(storage);
	host.web_try();
	throws(() => host.storage_length(storage), RangeError);
	host.web_dispose();
}

async function checkLimits() {
	const results = [];
	const { host, put, read } = fixture({ web_complete: (...args) => results.push(args) });
	async function expect(id, status) {
		for (let i = 0; !results.length && i < 100; ++i) {
			await new Promise(resolve => setTimeout(resolve, 10));
		}
		check(results.shift()?.join() === [12, id, status].join(), "fetch completion " + id);
	}
	const original = window.fetch;
	const start = () => host.fetch_get(...put("/test"), 12);
	try {
		throws(() => host.fetch_limits(0, 100), RangeError);
		throws(() => host.fetch_limits(5, -1), RangeError);
		host.fetch_limits(5, 1000);
		window.fetch = async () => new Response("12345");
		const exact = start();
		host.fetch_limits(4, 1000);
		await expect(exact, 0);
		check(read("request_bytes", exact) === "12345", "limit snapshot and exact size");
		host.release(exact);

		let cancelled = false;
		window.fetch = async () => new Response(new ReadableStream({
			start(controller) {
				controller.enqueue(new Uint8Array(3));
				controller.enqueue(new Uint8Array(2));
			},
			cancel() { cancelled = true; }
		}), { headers: { "Content-Length": "1" } });
		const large = start();
		await expect(large, 1);
		check(cancelled && read("request_error", large).includes("exceeds 4") &&
			host.request_bytes(large, 0, 0) === -1, "oversize body");
		host.release(large);

		host.fetch_limits(64, 20);
		let signal;
		window.fetch = (_, options) => {
			signal = options.signal;
			return new Promise(() => {});
		};
		const stalled = start();
		await expect(stalled, 1);
		check(signal.aborted && read("request_error", stalled).includes("TimeoutError"),
			"header timeout");
		host.release(stalled);
		cancelled = false;
		window.fetch = async () => new Response(new ReadableStream({
			cancel() { cancelled = true; }
		}));
		const partial = start();
		await expect(partial, 1);
		check(cancelled && host.fetch_status(partial) === 200 &&
			read("request_error", partial).includes("TimeoutError"), "body timeout");
		host.release(partial);
		const released = start();
		host.release(released);
		await new Promise(resolve => setTimeout(resolve, 50));
		check(!results.length, "late or duplicate timeout callback");
	} finally {
		host.web_dispose();
		window.fetch = original;
	}
}

async function checkTeardown() {
	const events = [];
	const record = token => events.push(token);
	const { host, put } = fixture({ web_complete: record, timer: record, frame: record, click: record });
	const other = fixture({ click: record });
	const button = document.querySelector("button");
	const original = window.fetch;
	const Audio = window.AudioContext;
	let signal, closed = 0;
	try {
		window.AudioContext = class extends EventTarget {
			async close() { closed++; }
		};
		window.fetch = (_, options) => {
			signal = options.signal;
			return Promise.resolve(new Response("late"));
		};
		host.release(host.audio_context());
		host.audio_context();
		const target = host.query_selector(...put("button"));
		host.on_click(target, 1);
		host.release(target);
		other.host.on_click(other.host.query_selector(...other.put("button")), 2);
		host.set_interval(3, 5);
		host.set_timeout(4, 0);
		host.request_frame(5);
		host.fetch_get(...put("/test"), 6);
		host.web_dispose();
		host.web_dispose();
		check(signal.aborted && closed === 2, "dispose pending fetch and audio contexts");
		throws(() => host.set_timeout(7, 0), RangeError);
		button.click();
		await new Promise(resolve => requestAnimationFrame(resolve));
		await new Promise(resolve => setTimeout(resolve, 30));
		check(events.join() === "2", "cross-module or late callbacks " + events);
	} finally {
		window.fetch = original;
		window.AudioContext = Audio;
		other.host.web_dispose();
		host.web_dispose();
	}
}

// Simulate a start function that registers work before failing. The host
// must also be retired if instantiation fails after running an initializer.
async function checkLoader() {
	const instantiate = WebAssembly.instantiateStreaming;
	const failure = new Error("startup failed");
	let host;
	try {
		for (const phase of ["instantiate", "start", "success"]) {
			WebAssembly.instantiateStreaming = async (response, { env }) => {
				await response;
				host = env;
				env.set_timeout(1, 60000);
				if (phase === "instantiate") throw failure;
				return { instance: { exports: { start() {
					if (phase === "start") throw failure;
				} } } };
			};
			try {
				const dispose = await load("data:,stub");
				check(phase === "success", "failed loader returned a disposer");
				dispose();
			} catch (error) {
				check(phase !== "success" && error === failure, "preserve loader error");
			}
			throws(() => host.set_timeout(2, 0), RangeError);
		}
	} finally {
		WebAssembly.instantiateStreaming = instantiate;
		host?.web_dispose();
	}
}

// Exercise the automatic data-wasm loader in a separate module realm.
async function checkPagehide(phase) {
	const frame = document.createElement("iframe");
	document.body.appendChild(frame);
	const page = frame.contentWindow;
	const hide = persisted => page.dispatchEvent(new page.PageTransitionEvent("pagehide", { persisted }));
	let started = false, host;
	try {
		page.WebAssembly.instantiateStreaming = async (response, { env }) => {
			await response;
			host = env;
			if (phase === "pending") hide(false);
			if (phase === "cached") hide(true);
			return { instance: { exports: { start() {
				started = true;
				if (phase === "starting") hide(false);
			} } } };
		};
		const script = page.document.createElement("script");
		script.type = "module";
		script.src = new URL("web.js", location.href);
		script.dataset.wasm = "data:,stub";
		page.document.body.appendChild(script);
		for (let i = 0; i < 100 && !host; i++) {
			await new Promise(resolve => setTimeout(resolve, 10));
		}
		check(host && started === (phase !== "pending"), "loader startup " + phase);
		if (phase === "cached") {
			host.release(0);
			hide(false);
		}
		throws(() => host.release(0), page.RangeError);
	} finally {
		frame.remove();
	}
}

export async function checkRuntime() {
	checkErrors();
	await checkLimits();
	await checkTeardown();
	await checkLoader();
	for (const phase of ["pending", "starting", "cached"]) await checkPagehide(phase);
}
