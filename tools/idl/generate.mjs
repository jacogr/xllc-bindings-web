// Copyright (c) 2026 xllc contributors
// SPDX-License-Identifier: MIT OR Apache-2.0

// W6 experiment. Emit only into build/ and compare with the shipped catalogue.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { manual, surface } from "./surface.mjs";

const require = createRequire(new URL("../../build/idl/load.cjs", import.meta.url));
assert.equal(require("./node_modules/@webref/idl/package.json").version, "3.88.3");
assert.equal(require("./node_modules/webidl2/package.json").version, "24.5.0");
const webref = require("@webref/idl");
const definitions = Object.values(await webref.parseAll()).flat();
const interfaces = new Set();
const aliases = new Map();
const members = new Map();
const parents = new Map();
for (const d of definitions) {
	if (d.type === "typedef") aliases.set(d.name, d.idlType);
	if (d.type === "interface") interfaces.add(d.name);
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

function operation(owner, name, arity) {
	const found = lookup(owner, name, "operation").filter(m => {
		if (arity === undefined) return true;
		return m.arguments.length >= arity && m.arguments.slice(arity).every(a => a.optional);
	});
	assert.equal(found.length, 1, owner + "." + name);
	return found[0];
}

const strings = new Set(["DOMString", "CSSOMString", "USVString"]);
const globals = new Map([["Document", "document"], ["Window", "window"], ["console", "console"]]);

function scalar(type) {
	if (["long", "unsigned long", "short", "boolean"].includes(type)) return "i32";
	if (["float", "double", "unrestricted double"].includes(type)) return "double";
	throw new Error("Unsupported IDL type " + type);
}

function generate(name, owner, path, policy = {}) {
	const args = [];
	const types = [];
	function arg(type) {
		const variable = "a" + args.length;
		args.push(variable);
		types.push(type);
		return variable;
	}

	function input(idl) {
		let type = idl.idlType;
		if (idl.union) {
			assert(type.some(t => t.idlType === policy.branch), name);
			type = policy.branch;
		}
		if (type === "CanvasImageSource" && policy.image) {
			assert(aliases.get(type).idlType.some(t => t.idlType === "HTMLCanvasElement"));
			return "entry(" + arg("i32") + ").value";
		}
		if (interfaces.has(type)) return "entry(" + arg("i32") + ").value";
		if (strings.has(type)) return "text(" + arg("ptr") + ", " + arg("i32") + ")";
		if (type === "boolean") return "Boolean(" + arg("i32") + ")";
		return arg(scalar(type));
	}

	let expr = globals.get(owner) ?? "entry(" + arg("i32") + ").value";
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
		const op = operation(owner, member, policy.arity);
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
		expr += "(" + operands.join(", ") + ")";
		result = op.idlType.idlType;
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

	return {
		declaration: "declare " + output + " @" + name + "(" + types.join(", ") + ")",
		method: name + "(" + args.join(", ") + ") { " + (output === "void" ? "" : "return ") + expr + "; }",
		kind: Object.keys(policy).length || parts.length ? "adapted" : "direct"
	};
}

// Build an isolated trial package. The reference declarations are comparison
// inputs only, except for the explicit handwritten list.
const trial = "build/idl/trial";
const host = readFileSync("runtime/web.js", "utf8");
const start = host.indexOf("\n\treturn {\n");
const end = host.indexOf("\n\t};", start);
assert(start > 0 && end > start);
const methods = new Map();
const inventory = [];
const providers = new Map();
for (const file of readdirSync("bindings/web").filter(file => file.endsWith(".xlls")).sort()) {
	const key = file.slice(0, -5);
	const original = readFileSync("bindings/web/" + file, "utf8");
	const marker = "&binding web <web/" + key + ">";
	assert(original.includes(marker));
	const selected = new Map(Object.entries(surface[key] ?? {}));
	const retained = new Set(manual[key]);
	const lines = [original.split(marker)[0] + marker, ""];
	for (const match of original.matchAll(/^declare \w+ @(\w+)\(.*\)$/gm)) {
		const [reference, name] = match;
		assert(!methods.has(name), name);
		if (retained.delete(name)) {
			// Only copy the seven manual methods, delimited by sibling indentation.
			const block = host.slice(start, end).split(/\n(?=\t\t\w+\()/)
				.filter(part => part.startsWith("\t\t" + name + "("));
			assert.equal(block.length, 1, name);
			methods.set(name, block[0].trimEnd().replace(/,$/, ""));
			lines.push(reference);
			inventory.push({ key, name, kind: "manual" });
		} else {
			const spec = selected.get(name);
			assert(spec, "Unclassified binding " + name);
			const generated = generate(name, ...spec);
			assert.equal(generated.declaration, reference, name + " ABI mismatch");
			methods.set(name, "\t\t" + generated.method);
			lines.push(generated.declaration);
			inventory.push({ key, name, kind: generated.kind, spec });
			selected.delete(name);
		}
	}
	assert.equal(lines.length - 2, original.match(/^\s*declare\b/gm)?.length, "Unparsed declaration in " + key);
	assert.equal(selected.size + retained.size, 0, "Unused policy for " + key);
	providers.set(key, lines.join("\n") + "\n");
}
assert.deepEqual([...providers.keys()], [...new Set([...Object.keys(surface), ...Object.keys(manual)])].sort());
mkdirSync(trial + "/bindings/web", { recursive: true });
mkdirSync(trial + "/runtime", { recursive: true });
for (const [key, source] of providers) {
	writeFileSync(trial + "/bindings/web/" + key + ".xlls", source);
}
writeFileSync(trial + "/runtime/web.js", host.slice(0, start) + "\n\treturn {\n" +
	[...methods.values()].join(",\n") + host.slice(end));
writeFileSync("build/idl/inventory.json", JSON.stringify(inventory, null, 2) + "\n");

function counts(rows) {
	return ["direct", "adapted", "manual"].map(kind => rows.filter(r => r.kind === kind).length);
}
console.log("provider direct adapted manual");
for (const key of providers.keys()) console.log(key, ...counts(inventory.filter(r => r.key === key)));
console.log("total", ...counts(inventory));
