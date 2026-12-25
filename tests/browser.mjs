// Copyright (c) 2026 xllc contributors
// SPDX-License-Identifier: MIT OR Apache-2.0

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";

// A Wasm-to-Wasm import checks the complete signature, including the void result.
// (module (import "m" "f" (func (param i32 i32 i32))))
const completion = new WebAssembly.Module(Uint8Array.of(
	0, 97, 115, 109, 1, 0, 0, 0,
	1, 7, 1, 96, 3, 127, 127, 127, 0,
	2, 7, 1, 1, 109, 1, 102, 0, 0
));
const catalogue = JSON.parse(await readFile("build/consumer/build/catalogue.json", "utf8"));
for (const name of ["app", "callbacks", "typed"]) {
	const module = await WebAssembly.compile(await readFile("build/consumer/build/" + name + ".wasm"));
	const env = {};
	for (const item of WebAssembly.Module.imports(module)) {
		assert.equal(item.module, "env");
		assert.equal(item.kind, "function");
		assert.ok(Object.hasOwn(catalogue, item.name), "Unexpected host import " + item.name);
		env[item.name] = () => { throw new Error("Unexpected startup call " + item.name); };
	}
	const { exports } = await WebAssembly.instantiate(module, { env });
	assert.ok(exports.memory instanceof WebAssembly.Memory);
	assert.equal(typeof exports.start, "function");
	if (name === "app") assert.equal(exports.web_complete, undefined);
	else {
		await WebAssembly.instantiate(completion, { m: { f: exports.web_complete } });

		// Before start the subscription is zero. A missing target must skip
		// all element access and leave only the subscription cleanup.
		const calls = [];
		env.event_target = event => { calls.push(["target", event]); return 0; };
		env.release = id => calls.push(["release", id]);
		const probe = await WebAssembly.instantiate(module, { env });
		probe.exports.web_event(name === "typed" ? 1 : 11, 42);
		assert.deepEqual(calls, [["target", 42], ["release", 0]]);
	}
}

const require = createRequire(new URL("../build/browser/load.cjs", import.meta.url));
const { chromium } = require("playwright-core");
const types = { html: "text/html", js: "text/javascript", json: "application/json", wasm: "application/wasm" };
const server = createServer(async (req, res) => {
	if (req.url === "/favicon.ico") {
		res.writeHead(204).end();
		return;
	}
	const match = /^\/([\w-]+\.(html|js|json|wasm))$/.exec(req.url);
	if (match) {
		try {
			const content = await readFile("build/consumer/build/" + match[1]);
			res.writeHead(200, { "Content-Type": types[match[2]] });
			res.end(content);
			return;
		} catch (error) {
			console.error(error);
		}
	}
	res.writeHead(404).end();
});

const browser = await chromium.launch({ channel: "chrome" });
try {
	await new Promise((resolve, reject) => {
		server.once("error", reject);
		server.listen(0, "127.0.0.1", resolve);
	});
	console.log("Chrome", browser.version());
	const page = await browser.newPage();
	const errors = [];
	page.on("pageerror", error => {
		console.error(error);
		errors.push(error);
	});
	page.on("console", message => {
		if (message.type() === "error") console.error(message.text());
	});
	await page.goto("http://127.0.0.1:" + server.address().port + "/check.html");
	await page.waitForFunction(() => document.querySelector("pre").textContent !== "Running",
		null, { timeout: 30000 });
	const status = await page.locator("pre").textContent();
	if (status !== "PASS" || errors.length) throw new Error(status + " / page errors: " + errors.length);
	console.log("PASS browser consumer");
} finally {
	await browser.close();
	server.close();
}
