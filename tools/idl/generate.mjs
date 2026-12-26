// Copyright (c) 2026 xllc contributors
// SPDX-License-Identifier: MIT OR Apache-2.0

// Regenerate the catalogue and its single-file browser host together.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { family, typedProviders } from "./typed.mjs";
import { surface } from "./surface.mjs";

process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
const check = process.argv[2] === "--check";
assert(process.argv.length === (check ? 3 : 2), "Usage: node tools/idl/generate.mjs [--check]");
const require = createRequire(new URL("../../build/idl/load.cjs", import.meta.url));
assert(existsSync("build/idl/node_modules/@webref/idl/package.json"), "Run make idl-setup first");
assert.equal(require("./node_modules/@webref/idl/package.json").version, "3.88.3");
assert.equal(require("./node_modules/webidl2/package.json").version, "24.5.0");
const webref = require("@webref/idl");
const definitions = Object.values(await webref.parseAll()).flat();
const interfaces = new Set();
const aliases = new Map();
const members = new Map();
const parents = new Map();
const windowAliases = new Map();
for (const d of definitions) {
	if (d.type === "typedef") aliases.set(d.name, d.idlType);
	if (d.type === "interface") {
		interfaces.add(d.name);
		for (const attr of d.extAttrs) {
			if (attr.name === "LegacyWindowAlias" && attr.rhs.type === "identifier") {
				windowAliases.set(attr.rhs.value, d.name);
			}
		}
	}
	if (["interface", "interface mixin", "namespace"].includes(d.type)) {
		if (!members.has(d.name)) members.set(d.name, []);
		members.get(d.name).push(...d.members);
	}
	const child = d.type === "includes" ? d.target : d.name;
	const parent = d.type === "includes" ? d.includes : d.inheritance;
	if (parent) {
		if (!parents.has(child)) parents.set(child, []);
		parents.get(child).push(parent);
	}
}

// Include partial interfaces, inheritance and mixins. Never guess an overload.
function lookup(owner, name, kind) {
	owner = windowAliases.get(owner) ?? owner;
	assert(members.has(owner), "Unknown interface " + owner);
	const local = members.get(owner).filter(m => m.name === name && m.type === kind);
	if (local.length) return local;
	return (parents.get(owner) ?? []).flatMap(p => lookup(p, name, kind));
}

function attribute(owner, name) {
	const found = lookup(owner, name, "attribute");
	assert.equal(found.length, 1, owner + "." + name);
	return found[0];
}

function operation(owner, name, arity, first) {
	const found = lookup(owner, name, "operation").filter(m => {
		if (first && m.arguments[0]?.idlType.idlType !== first) return false;
		if (arity === undefined) return true;
		return m.arguments.length >= arity && m.arguments.slice(arity).every(a => a.optional);
	});
	assert.equal(found.length, 1, owner + "." + name);
	return found[0];
}

const strings = new Set(["DOMString", "CSSOMString", "USVString"]);
const globals = new Map([["Document", "document"], ["Window", "window"], ["Navigator", "navigator"], ["console", "console"]]);

function scalar(type) {
	if (["long", "unsigned long", "short", "boolean"].includes(type)) return "i32";
	if (["float", "double", "unrestricted double"].includes(type)) return "double";
	throw new Error("Unsupported IDL type " + type);
}

function generate(name, owner, path, policy = {}) {
	const args = [];
	const types = [];
	const inputs = [];
	function arg(type, role = type) {
		const variable = "a" + args.length;
		args.push(variable);
		types.push(type);
		if (role) inputs.push(role);
		return variable;
	}

	// Validate the receiver and convert Wasm inputs before begin allocates a
	// request. Keep browser property access and invocation inside its callback.
	const setup = [];
	function prepare(expression) {
		if (!policy.promise) return expression;
		const local = "v" + setup.length;
		setup.push("const " + local + " = " + expression + ";");
		return local;
	}

	function input(idl) {
		let type = idl.idlType;
		if (idl.union) {
			assert(type.some(t => t.idlType === policy.branch), name);
			type = policy.branch;
		}
		if (type === "ArrayBuffer" && policy.promise) return "copy(" + arg("ptr") + ", " + arg("i32") + ").buffer";
		if (type === "CanvasImageSource" && policy.image) {
			assert(aliases.get(type).idlType.some(t => t.idlType === "HTMLCanvasElement"));
			return "entry(" + arg("i32", family(type)) + ").value";
		}
		if (interfaces.has(type)) return "entry(" + arg("i32", family(type)) + ").value";
		if (strings.has(type)) return "text(" + arg("ptr", "String") + ", " + arg("i32", null) + ")";
		if (type === "boolean") return "Boolean(" + arg("i32") + ")";
		return arg(scalar(type));
	}

	let expr = globals.get(owner) ?? prepare("entry(" + arg("i32", family(owner)) + ").value");
	const [selector, fieldPath] = path.split(" ");
	const mode = fieldPath ? selector : "call";
	const parts = (fieldPath ?? selector).split(".");
	const member = parts.pop();
	for (const segment of parts) {
		const key = segment.replace(/\[\]$/, "");
		owner = attribute(owner, key).idlType.idlType;
		expr += "." + key;
		if (segment !== key) {
			const item = operation(owner, "item", 1);
			assert.equal(item.special, "getter");
			expr += "[" + input(item.arguments[0].idlType) + "]";
			owner = item.idlType.idlType;
		}
	}

	expr += "." + member;
	let result = "undefined";
	if (mode === "call") {
		const op = operation(owner, member, policy.arity, policy.first);
		const operands = [];
		// By default take the required prefix. Variadics need an explicit policy.
		for (const [i, a] of op.arguments.entries()) {
			if (i === policy.arity || (policy.arity === undefined && a.optional)) break;
			if (i === 0 && policy.constant !== undefined) {
				assert(strings.has(a.idlType.idlType));
				operands.push(JSON.stringify(policy.constant));
			} else if (a.variadic) {
				assert.equal(a.idlType.idlType, policy.single);
				operands.push(input({ idlType: "DOMString" }));
			} else {
				operands.push(input(a.idlType));
			}
		}
		expr += "(" + operands.map(prepare).join(", ") + ")";
		if (policy.promise) {
			assert.equal(op.idlType.generic, "Promise", name);
			assert.equal(op.idlType.idlType[0].idlType, policy.promise, name);
			assert(["undefined", "DOMString", "AudioBuffer"].includes(policy.promise), name);
			expr = "begin(" + arg("i32") + ", () => " + expr + ")";
			result = "long";
		} else {
			assert(!op.idlType.generic, "Missing result policy for " + name);
			result = op.idlType.idlType;
		}
	} else {
		const field = attribute(owner, member);
		if (mode === "get") result = field.idlType.idlType;
		else {
			assert(mode === "set" && !field.readonly, name);
			expr += " = " + input(field.idlType);
		}
	}

	if (policy.context) {
		assert(aliases.get(result).idlType.some(t => t.idlType === policy.context));
		result = policy.context;
	}
	if (policy.discard) {
		assert.equal(result, policy.discard);
		result = "undefined";
	}
	if (policy.project) {
		result = attribute(result, policy.project).idlType.idlType;
		expr += "." + policy.project;
	}

	let output = "i32";
	if (result === "undefined") output = "void";
	else if (result === "boolean") expr = "Number(" + expr + ")";
	else if (interfaces.has(result)) expr = "own(" + expr + ")";
	else if (strings.has(result)) expr = "write(" + expr + ", " + arg("ptr") + ", " + arg("i32") + ")";
	else if (policy.coordinate) {
		assert.equal(result, "long");
		output = "double";
	} else output = scalar(result);

	if (policy.ownedOrZero) assert(interfaces.has(result) && output === "i32", name);
	const body = [...setup, (output === "void" ? "" : "return ") + expr + ";"];
	return {
		ownedOrZero: policy.ownedOrZero,
		declaration: "declare " + (policy.ownedOrZero ? "&owned(failure = 0) " : "") + output + " @" + name + "(" + types.join(", ") + ")",
		method: name + "(" + args.join(", ") + ") { " + body.join(" ") + " }",
		arity: args.length,
		raw: [output, ...types],
		roles: [policy.promise ? "Request" : interfaces.has(result) ? family(result) : output, ...inputs]
	};
}

const notice = "Generated by make generate. Edit tools/idl/surface.mjs or tools/idl/web.js.in.";
const outputs = new Map();
const methods = [];
const signatures = new Map();
const groups = new Map();
for (const [key, entries] of Object.entries(surface)) {
	assert.match(key, /^[a-z][a-z0-9_]*$/);
	groups.set(key, []);
	const lines = [
		"; Copyright (c) 2026 xllc contributors",
		"; SPDX-License-Identifier: MIT OR Apache-2.0",
		"; " + notice, "", "&binding web <web/" + key + ">"
	];
	for (const entry of entries) {
		if (typeof entry === "string") {
			assert(!entry.includes("\n"));
			lines.push("", "; " + entry);
			continue;
		}
		const name = Array.isArray(entry) ? entry[0] : entry.name;
		assert.match(name, /^[a-z][a-z0-9_]*$/);
		assert(!signatures.has(name), "Duplicate import " + name);
		const attributes = ' "wasm-import-module"="env" "wasm-import-name"="' + name + '"';
		if (Array.isArray(entry)) {
			const generated = generate(...entry);
			lines.push(generated.declaration + attributes);
			groups.get(key).push({ name, raw: generated.raw, roles: generated.roles, ownedOrZero: generated.ownedOrZero });
			methods.push("\t\t" + generated.method + ",");
			signatures.set(name, generated.arity);
		} else {
			const { result, args } = entry;
			assert(["void", "i32", "double"].includes(result), name);
			assert(args.every(type => ["i32", "ptr", "double"].includes(type)), name);
			if (entry.consumes) assert.deepEqual([result, ...args], ["void", "i32"]);
			lines.push("declare " + result + " @" + name + "(" + (entry.consumes ? "&owned " : "") + args.join(", ") + ")" + attributes);
			signatures.set(name, args.length);
			groups.get(key).push({ name, raw: [result, ...args] });
		}
	}
	outputs.set("bindings/web/" + key + ".xlls", lines.join("\n") + "\n");
}

typedProviders(groups, outputs);

const template = readFileSync("tools/idl/web.js.in", "utf8");
const marker = "\t\t// @webidl";
assert.equal(template.split(marker).length, 2, "Expected one host insertion point");
const host = template.replace("\n\n", "\n// " + notice + "\n\n")
	.replace(marker, () => methods.join("\n"));
outputs.set("runtime/web.js", host);

// Check the assembled ES module and the handwritten methods before publishing.
const { createHost } = await import("data:text/javascript;base64," + Buffer.from(host).toString("base64"));
const env = createHost(() => { throw new Error("Unexpected memory access during setup"); });
assert.deepEqual(Object.keys(env).sort(), [...signatures.keys()].sort(), "Host catalogue mismatch");
for (const [name, arity] of signatures) {
	assert.equal(env[name].length, arity, name + " arity mismatch");
}

// Keep the transitional marker in sync with the filename used by consumers.
for (const [file, contents] of outputs) {
	if (!file.endsWith(".xlls")) continue;
	const key = file.slice("bindings/".length, -".xlls".length);
	assert.deepEqual(contents.match(/^&binding\b.*$/gm), ["&binding web <" + key + ">"],
		"Binding key mismatch for " + file);
}
if (existsSync("bindings/web")) {
	for (const file of readdirSync("bindings/web", { recursive: true })) {
		if (file.endsWith(".xlls") && !outputs.has("bindings/web/" + file)) {
			throw new Error("Unexpected provider " + file + ". Remove or register it explicitly.");
		}
	}
}
if (!check) {
	mkdirSync("bindings/web/typed", { recursive: true });
	mkdirSync("runtime", { recursive: true });
}
for (const [file, contents] of outputs) {
	if (existsSync(file) && readFileSync(file, "utf8") === contents) continue;
	if (check) {
		console.error("Missing or stale " + file + ". Run make generate.");
		process.exitCode = 1;
	} else {
		writeFileSync(file, contents);
	}
}
console.log(signatures.size + " imports, " + methods.length + " Web IDL methods, " +
	(signatures.size - methods.length) + " handwritten methods");
