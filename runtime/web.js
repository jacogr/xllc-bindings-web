// Copyright (c) 2026 xllc contributors
// SPDX-License-Identifier: MIT OR Apache-2.0

// Each module gets its own handles. Never recycle a released ID.
export function createHost(getExports) {
	const handles = new Map();
	const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
	const encoder = new TextEncoder();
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

	// Query with capacity zero, then retry with the required number of bytes.
	function write(value, offset, capacity) {
		const bytes = encoder.encode(value);
		if (bytes.length <= (capacity >>> 0) && bytes.length) {
			new Uint8Array(getExports().memory.buffer, offset >>> 0, bytes.length).set(bytes);
		}
		return bytes.length;
	}

	function listen(id, type, callback) {
		const target = entry(id).value;
		const listener = own(callback, () => target.removeEventListener(type, callback));
		target.addEventListener(type, callback, { passive: false });
		return listener;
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
		get_value(id, offset, capacity) {
			return write(entry(id).value.value, offset, capacity);
		},
		set_value(id, offset, length) {
			entry(id).value.value = text(offset, length);
		},
		get_checked(id) { return Number(entry(id).value.checked); },
		set_checked(id, checked) { entry(id).value.checked = Boolean(checked); },
		get_disabled(id) { return Number(entry(id).value.disabled); },
		focus_element(id) { entry(id).value.focus(); },
		blur_element(id) { entry(id).value.blur(); },
		reset_form(id) { entry(id).value.reset(); },
		check_validity(id) { return Number(entry(id).value.checkValidity()); },
		request_submit(id) { entry(id).value.requestSubmit(); },

		on_click(id, token) {
			return listen(id, "click", () => getExports().click(token));
		},
		on_event(id, offset, length, token) {
			return listen(id, text(offset, length), event => {
				const borrowed = own(event);
				try {
					getExports().web_event(token, borrowed);
				} finally {
					handles.delete(borrowed);
				}
			});
		},
		prevent_default(id) { entry(id).value.preventDefault(); },
		stop_propagation(id) { entry(id).value.stopPropagation(); },
		event_target(id) { return own(entry(id).value.target); },
		client_x(id) { return entry(id).value.clientX; },
		client_y(id) { return entry(id).value.clientY; },
		event_button(id) { return entry(id).value.button; },
		pointer_id(id) { return entry(id).value.pointerId; },
		event_key(id, offset, capacity) {
			return write(entry(id).value.key, offset, capacity);
		},
		touch_count(id) { return entry(id).value.touches.length; },
		touch_x(id, index) { return entry(id).value.touches[index].clientX; },
		touch_y(id, index) { return entry(id).value.touches[index].clientY; },

		create_svg_element(offset, length) {
			return own(document.createElementNS("http://www.w3.org/2000/svg", text(offset, length)));
		},
		path_length(id) { return entry(id).value.getTotalLength(); },

		request_frame(token) {
			const frame = requestAnimationFrame(time => getExports().frame(token, time));
			return own(frame, () => cancelAnimationFrame(frame));
		},
		set_timeout(token, delay) {
			const timer = setTimeout(() => getExports().timer(token), delay);
			return own(timer, () => clearTimeout(timer));
		},
		set_interval(token, delay) {
			const timer = setInterval(() => getExports().timer(token), delay);
			return own(timer, () => clearInterval(timer));
		},
		viewport_width() { return window.innerWidth; },
		viewport_height() { return window.innerHeight; },
		pixel_ratio() { return window.devicePixelRatio; },

		console_log(offset, length) { console.log(text(offset, length)); },
		console_warn(offset, length) { console.warn(text(offset, length)); },
		console_error(offset, length) { console.error(text(offset, length)); },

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
		begin_path(id) { entry(id).value.beginPath(); },
		close_path(id) { entry(id).value.closePath(); },
		move_to(id, x, y) { entry(id).value.moveTo(x, y); },
		line_to(id, x, y) { entry(id).value.lineTo(x, y); },
		quadratic_curve_to(id, cx, cy, x, y) {
			entry(id).value.quadraticCurveTo(cx, cy, x, y);
		},
		bezier_curve_to(id, ax, ay, bx, by, x, y) {
			entry(id).value.bezierCurveTo(ax, ay, bx, by, x, y);
		},
		arc(id, x, y, radius, start, end, reverse) {
			entry(id).value.arc(x, y, radius, start, end, Boolean(reverse));
		},
		rect(id, x, y, width, height) { entry(id).value.rect(x, y, width, height); },
		fill(id) { entry(id).value.fill(); },
		stroke(id) { entry(id).value.stroke(); },
		clip(id) { entry(id).value.clip(); },
		stroke_rect(id, x, y, width, height) {
			entry(id).value.strokeRect(x, y, width, height);
		},
		set_stroke_style(id, offset, length) { entry(id).value.strokeStyle = text(offset, length); },
		set_line_width(id, width) { entry(id).value.lineWidth = width; },
		save_context(id) { entry(id).value.save(); },
		restore_context(id) { entry(id).value.restore(); },
		translate(id, x, y) { entry(id).value.translate(x, y); },
		scale(id, x, y) { entry(id).value.scale(x, y); },
		rotate(id, angle) { entry(id).value.rotate(angle); },
		reset_transform(id) { entry(id).value.resetTransform(); },
		set_alpha(id, alpha) { entry(id).value.globalAlpha = alpha; },
		set_font(id, offset, length) { entry(id).value.font = text(offset, length); },
		fill_text(id, offset, length, x, y) {
			entry(id).value.fillText(text(offset, length), x, y);
		},
		stroke_text(id, offset, length, x, y) {
			entry(id).value.strokeText(text(offset, length), x, y);
		},
		measure_text(id, offset, length) {
			return entry(id).value.measureText(text(offset, length)).width;
		},
		linear_gradient(id, x0, y0, x1, y1) {
			return own(entry(id).value.createLinearGradient(x0, y0, x1, y1));
		},
		radial_gradient(id, x0, y0, r0, x1, y1, r1) {
			return own(entry(id).value.createRadialGradient(x0, y0, r0, x1, y1, r1));
		},
		add_color_stop(id, stop, offset, length) {
			entry(id).value.addColorStop(stop, text(offset, length));
		},
		set_fill_gradient(id, gradient) { entry(id).value.fillStyle = entry(gradient).value; },
		set_stroke_gradient(id, gradient) { entry(id).value.strokeStyle = entry(gradient).value; },
		draw_image(id, image, x, y, width, height) {
			entry(id).value.drawImage(entry(image).value, x, y, width, height);
		},
		read_pixel(id, x, y, offset) {
			const pixel = entry(id).value.getImageData(x, y, 1, 1).data;
			new Uint8Array(getExports().memory.buffer, offset >>> 0, 4).set(pixel);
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
