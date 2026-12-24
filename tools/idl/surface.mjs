// Copyright (c) 2026 xllc contributors
// SPDX-License-Identifier: MIT OR Apache-2.0

// Public names and the chosen subset are package decisions. No XLLC signatures here.
// A bare member calls an operation. Prefix an attribute with get or set.
export const surface = {
	dom: {
		query_selector: ["Document", "querySelector"],
		create_element: ["Document", "createElement"],
		query_selector_in: ["Element", "querySelector"],
		append_child: ["Node", "appendChild", { discard: "Node" }],
		remove_element: ["Element", "remove"],
		set_attribute: ["Element", "setAttribute", { branch: "DOMString" }],
		remove_attribute: ["Element", "removeAttribute"],
		set_text: ["Node", "set textContent"],
		set_disabled: ["HTMLInputElement", "set disabled"]
	},
	css: {
		add_class: ["Element", "classList.add", { single: "DOMString" }],
		remove_class: ["Element", "classList.remove", { single: "DOMString" }],
		toggle_class: ["Element", "classList.toggle"],
		has_class: ["Element", "classList.contains"],
		set_style: ["HTMLElement", "style.setProperty"],
		remove_style: ["HTMLElement", "style.removeProperty", { discard: "CSSOMString" }]
	},
	html: {
		get_value: ["HTMLInputElement", "get value"],
		set_value: ["HTMLInputElement", "set value"],
		get_checked: ["HTMLInputElement", "get checked"],
		set_checked: ["HTMLInputElement", "set checked"],
		get_disabled: ["HTMLInputElement", "get disabled"],
		focus_element: ["HTMLElement", "focus"],
		blur_element: ["HTMLElement", "blur"],
		reset_form: ["HTMLFormElement", "reset"],
		check_validity: ["HTMLFormElement", "checkValidity"],
		request_submit: ["HTMLFormElement", "requestSubmit"]
	},
	events: {
		prevent_default: ["Event", "preventDefault"],
		stop_propagation: ["Event", "stopPropagation"],
		event_target: ["Event", "get target"],
		client_x: ["MouseEvent", "get clientX", { coordinate: true }],
		client_y: ["MouseEvent", "get clientY", { coordinate: true }],
		event_button: ["MouseEvent", "get button"],
		pointer_id: ["PointerEvent", "get pointerId"],
		event_key: ["KeyboardEvent", "get key"],
		touch_count: ["TouchEvent", "get touches.length"],
		touch_x: ["TouchEvent", "get touches[].clientX"],
		touch_y: ["TouchEvent", "get touches[].clientY"]
	},
	canvas: {
		...Object.fromEntries([
			"clearRect", "fillRect", "beginPath", "closePath", "moveTo", "lineTo",
			"quadraticCurveTo", "bezierCurveTo", "rect", "strokeRect", "translate",
			"scale", "rotate", "resetTransform", "fillText", "strokeText"
		].map(name => [name.replace(/[A-Z]/g, c => "_" + c.toLowerCase()), ["CanvasRenderingContext2D", name]])),
		context_2d: ["HTMLCanvasElement", "getContext", { constant: "2d", context: "CanvasRenderingContext2D" }],
		set_fill_style: ["CanvasRenderingContext2D", "set fillStyle", { branch: "DOMString" }],
		set_stroke_style: ["CanvasRenderingContext2D", "set strokeStyle", { branch: "DOMString" }],
		set_fill_gradient: ["CanvasRenderingContext2D", "set fillStyle", { branch: "CanvasGradient" }],
		set_stroke_gradient: ["CanvasRenderingContext2D", "set strokeStyle", { branch: "CanvasGradient" }],
		arc: ["CanvasRenderingContext2D", "arc", { arity: 6 }],
		fill: ["CanvasRenderingContext2D", "fill", { arity: 0 }],
		stroke: ["CanvasRenderingContext2D", "stroke", { arity: 0 }],
		clip: ["CanvasRenderingContext2D", "clip", { arity: 0 }],
		set_line_width: ["CanvasRenderingContext2D", "set lineWidth"],
		save_context: ["CanvasRenderingContext2D", "save"],
		restore_context: ["CanvasRenderingContext2D", "restore"],
		set_alpha: ["CanvasRenderingContext2D", "set globalAlpha"],
		set_font: ["CanvasRenderingContext2D", "set font"],
		measure_text: ["CanvasRenderingContext2D", "measureText", { project: "width" }],
		linear_gradient: ["CanvasRenderingContext2D", "createLinearGradient"],
		radial_gradient: ["CanvasRenderingContext2D", "createRadialGradient"],
		add_color_stop: ["CanvasGradient", "addColorStop"],
		draw_image: ["CanvasRenderingContext2D", "drawImage", { arity: 5, image: true }]
	},
	svg: {
		create_svg_element: ["Document", "createElementNS", { constant: "http://www.w3.org/2000/svg" }],
		path_length: ["SVGGeometryElement", "getTotalLength"]
	},
	window: {
		viewport_width: ["Window", "get innerWidth"],
		viewport_height: ["Window", "get innerHeight"],
		pixel_ratio: ["Window", "get devicePixelRatio"]
	},
	console: {
		console_log: ["console", "log", { single: "any" }],
		console_warn: ["console", "warn", { single: "any" }],
		console_error: ["console", "error", { single: "any" }]
	}
};

// These implementations own callback lifetimes, memory copies or disposal.
export const manual = {
	handles: ["release"],
	events: ["on_click", "on_event"],
	window: ["request_frame", "set_timeout", "set_interval"],
	canvas: ["read_pixel"]
};
