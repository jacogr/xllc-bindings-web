# Copyright (c) 2026 xllc contributors
# SPDX-License-Identifier: MIT OR Apache-2.0

XLLC ?= xllc
CLANG ?= clang
WASM_LD ?= wasm-ld
WEB ?= .
APP ?= example
RECIPE := $(lastword $(MAKEFILE_LIST))
BINDINGS = $(wildcard $(WEB)/bindings/web/*.xlls)

.PHONY: all serve
all: build/app.wasm build/index.html build/web.js

build/app.ll: $(APP)/app.xlls $(BINDINGS) $(RECIPE)
build/callbacks.ll: tests/callbacks.xlls $(BINDINGS) $(RECIPE)
build/app.ll build/callbacks.ll:
	mkdir -p build
	$(XLLC) expand $< --target=wasm32-unknown-unknown -I $(WEB)/bindings -o $@

build/%.wasm: build/%.ll
	$(CLANG) --target=wasm32-unknown-unknown -O2 -c $< -o build/$*.o
	$(WASM_LD) --no-entry --export=start --export-if-defined=click --export-if-defined=web_event \
		--export-if-defined=frame --export-if-defined=timer --export-memory --import-undefined build/$*.o -o $@

build/index.html: $(APP)/index.html
build/web.js: $(WEB)/runtime/web.js
build/index.html build/web.js:
	mkdir -p build
	cp $< $@

serve: all
	python3 -m http.server 8000 --bind 127.0.0.1 --directory build

# Exercise the package from a consumer with only XLLC and HTML sources.
.PHONY: consumer
consumer: build/callbacks.wasm
	mkdir -p build/consumer
	cp example/app.xlls example/index.html build/consumer/
	$(MAKE) -C build/consumer -f ../../Makefile WEB=../.. APP=.
	python3 tests/catalogue.py "$(XLLC)"
	cp tests/check.html build/callbacks.wasm build/consumer/build/

# Opt-in W6 evaluation. The normal consumer has no Node or WebRef dependency.
.PHONY: idl-trial
idl-trial:
	node tools/idl/generate.mjs
	mkdir -p build/idl/trial/example build/idl/trial/tests
	cp Makefile build/idl/trial/
	cp example/app.xlls example/index.html build/idl/trial/example/
	cp tests/callbacks.xlls tests/catalogue.py tests/check.html build/idl/trial/tests/
	$(MAKE) -C build/idl/trial all consumer
