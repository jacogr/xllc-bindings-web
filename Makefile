# Copyright (c) 2026 xllc contributors
# SPDX-License-Identifier: MIT OR Apache-2.0

XLLC ?= xllc
CLANG ?= clang
WASM_LD ?= wasm-ld
WEB ?= .
APP ?= example
RECIPE := $(lastword $(MAKEFILE_LIST))
BINDINGS = $(addprefix $(WEB)/bindings/web/,dom.xlls css.xlls canvas.xlls events.xlls handles.xlls)

.PHONY: all serve
all: build/app.wasm build/index.html build/web.js

build/app.wasm: $(APP)/app.xlls $(BINDINGS) $(RECIPE)
	mkdir -p build
	$(XLLC) build $< $(addprefix -I ,$(BINDINGS)) -o build/app.bc
	$(CLANG) --target=wasm32-unknown-unknown -O2 -c build/app.bc -o build/app.o
	$(WASM_LD) --no-entry --export=start --export=click --export-memory --import-undefined build/app.o -o $@

build/index.html: $(APP)/index.html
build/web.js: $(WEB)/runtime/web.js
build/index.html build/web.js:
	mkdir -p build
	cp $< $@

serve: all
	python3 -m http.server 8000 --bind 127.0.0.1 --directory build

# Exercise the package from a consumer with only XLLC and HTML sources.
.PHONY: consumer
consumer:
	mkdir -p build/consumer
	cp example/app.xlls example/index.html build/consumer/
	$(MAKE) -C build/consumer -f ../../Makefile WEB=../.. APP=.
	cp tests/check.html build/consumer/build/
