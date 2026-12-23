# Copyright (c) 2026 xllc contributors
# SPDX-License-Identifier: MIT OR Apache-2.0

XLLC ?= xllc
CLANG ?= clang
WASM_LD ?= wasm-ld
BINDINGS = bindings/web/dom.xlls bindings/web/canvas.xlls

.PHONY: all serve
all: build/app.wasm build/index.html

build/app.wasm: example/app.xlls $(BINDINGS) Makefile
	mkdir -p build
	$(XLLC) build $< $(addprefix -I ,$(BINDINGS)) -o build/app.bc
	$(CLANG) --target=wasm32-unknown-unknown -O2 -c build/app.bc -o build/app.o
	$(WASM_LD) --no-entry --export=step --export-memory --import-undefined build/app.o -o $@

build/index.html: example/index.html
	mkdir -p build
	cp $< $@

serve: all
	python3 -m http.server 8000 --bind 127.0.0.1 --directory build
