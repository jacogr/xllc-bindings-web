// Copyright (c) 2026 xllc contributors
// SPDX-License-Identifier: MIT OR Apache-2.0

import { createHost } from "./web.js";

function check(condition, message) {
	if (!condition) throw new Error(message);
}

// Control the response order without sending requests outside this fixture.
export async function checkTyped() {
	const module = await WebAssembly.compileStreaming(fetch("typed.wasm"));
	const requests = new Map();
	const completions = new Map();
	const host = createHost(() => ({
		...instance.exports,
		web_complete(token, id, status) {
			instance.exports.web_complete(token, id, status);
			check(completions.has(id), "unexpected completion " + id);
			completions.get(id)();
			completions.delete(id);
		}
	}));
	const env = { ...host, fetch_get(url, length, token) {
		const id = host.fetch_get(url, length, token);
		const path = new TextDecoder().decode(new Uint8Array(instance.exports.memory.buffer, url, length));
		requests.get(path).id = id;
		return id;
	} };
	const instance = await WebAssembly.instantiate(module, { env });
	const original = window.fetch;
	window.fetch = (path, { signal }) => new Promise((resolve, reject) => {
		requests.set(path, { resolve, reject, signal });
	});

	async function finish(path, failure = false) {
		const request = requests.get(path);
		const completed = new Promise(resolve => completions.set(request.id, resolve));
		if (failure) request.reject(new Error("offline"));
		else request.resolve(new Response("café ✓"));
		await completed;
		let released = false;
		try { host.release(request.id); }
		catch (error) { released = error instanceof RangeError; }
		check(released, "completion did not release " + path);
	}

	try {
		instance.exports.start();
		const button = document.querySelector("#typed-event");
		button.click();
		check(button.textContent === "clicked", "borrowed event target");
		button.textContent = "released";
		button.click();
		check(button.textContent === "released", "typed subscription release");

		check(requests.get("/cancel").signal.aborted && requests.get("/replace").signal.aborted,
			"cancel and replacement");
		// Neither token reuse nor a stale callback can claim the replacement.
		instance.exports.web_complete(7, requests.get("/replace").id, 0);
		instance.exports.web_complete(7, 0, 0);
		await finish("/right", true);
		check(document.querySelector("#failure").textContent === "handled", "failure continuation");
		await finish("/left");
		check(requests.has("/next"), "reentrant registration");
		instance.exports.web_complete(7, requests.get("/left").id, 0);
		await finish("/next");
		check(document.querySelector("#typed").textContent === "café ✓", "persistent state");
	} finally {
		window.fetch = original;
		host.web_dispose();
	}
}
