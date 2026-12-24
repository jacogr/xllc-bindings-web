// Copyright (c) 2026 xllc contributors
// SPDX-License-Identifier: MIT OR Apache-2.0

import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";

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
