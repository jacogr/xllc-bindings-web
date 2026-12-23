// Copyright (c) 2026 xllc contributors
// SPDX-License-Identifier: MIT OR Apache-2.0

// Each module gets its own handles. Never recycle a released ID.
export function createHost(getExports) {
	const handles = new Map();
	const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
	let next = 1;

	function own(value, dispose) {
		if (value === null) return 0;
		if (next > 0x7fffffff) throw new RangeError("Out of web handles");
		const id = next++;
		handles.set(id, { value, dispose });
		return id;
	}

	function entry(id) {
		const item = handles.get(id);
		if (!item) throw new RangeError("Invalid web handle " + id);
		return item;
	}

	// A memory growth can detach the previous buffer between imports.
	function text(offset, length) {
		const bytes = new Uint8Array(getExports().memory.buffer, offset >>> 0, length >>> 0);
		return decoder.decode(bytes);
	}

	return {
		release(id) {
			if (!id) return;
			entry(id).dispose?.();
			handles.delete(id);
		},
		query_selector(offset, length) {
			return own(document.querySelector(text(offset, length)));
		},
		create_element(offset, length) {
			return own(document.createElement(text(offset, length)));
		},
		query_selector_in(id, offset, length) {
			return own(entry(id).value.querySelector(text(offset, length)));
		},
		append_child(parent, child) {
			entry(parent).value.appendChild(entry(child).value);
		},
		remove_element(id) {
			entry(id).value.remove();
		},
		set_attribute(id, name, nameLength, value, valueLength) {
			entry(id).value.setAttribute(text(name, nameLength), text(value, valueLength));
		},
		remove_attribute(id, name, length) {
			entry(id).value.removeAttribute(text(name, length));
		},
		set_text(id, offset, length) {
			entry(id).value.textContent = text(offset, length);
		},
		set_disabled(id, disabled) {
			entry(id).value.disabled = Boolean(disabled);
		},
		add_class(id, offset, length) {
			entry(id).value.classList.add(text(offset, length));
		},
		remove_class(id, offset, length) {
			entry(id).value.classList.remove(text(offset, length));
		},
		toggle_class(id, offset, length) {
			return Number(entry(id).value.classList.toggle(text(offset, length)));
		},
		has_class(id, offset, length) {
			return Number(entry(id).value.classList.contains(text(offset, length)));
		},
		set_style(id, name, nameLength, value, valueLength) {
			entry(id).value.style.setProperty(text(name, nameLength), text(value, valueLength));
		},
		remove_style(id, offset, length) {
			entry(id).value.style.removeProperty(text(offset, length));
		},
		context_2d(id) {
			return own(entry(id).value.getContext("2d"));
		},
		set_fill_style(id, offset, length) {
			entry(id).value.fillStyle = text(offset, length);
		},
		clear_rect(id, x, y, width, height) {
			entry(id).value.clearRect(x, y, width, height);
		},
		fill_rect(id, x, y, width, height) {
			entry(id).value.fillRect(x, y, width, height);
		},
		on_click(id, token) {
			const target = entry(id).value;
			const callback = () => getExports().click(token);
			const listener = own(callback, () => target.removeEventListener("click", callback));
			target.addEventListener("click", callback);
			return listener;
		}
	};
}

// Instantiate first so imports can access the module's exported memory.
async function load(url) {
	const env = createHost(() => instance.exports);
	const { instance } = await WebAssembly.instantiateStreaming(fetch(url), { env });
	instance.exports.start();
}

const script = [...document.querySelectorAll("script[data-wasm]")]
	.find(element => element.src === import.meta.url);
if (script) {
	try {
		await load(script.dataset.wasm);
	} catch (error) {
		const status = document.querySelector("[data-wasm-status]");
		if (status) status.textContent = "Load failed";
		throw error;
	}
}
