# Copyright (c) 2026 xllc contributors
# SPDX-License-Identifier: MIT OR Apache-2.0

XLLC ?= xllc
CLANG ?= clang
WASM_LD ?= wasm-ld
WEB ?= .
APP ?= example
RECIPE := $(lastword $(MAKEFILE_LIST))
BINDINGS = $(wildcard $(WEB)/bindings/web/*.xlls $(WEB)/bindings/web/typed/*.xlls)

.PHONY: all serve
all: build/app.wasm build/index.html build/web.js

build/app.ll: $(APP)/app.xlls $(BINDINGS) $(RECIPE)
build/callbacks.ll: tests/callbacks.xlls $(BINDINGS) $(RECIPE)
build/typed.ll: tests/typed.xlls $(BINDINGS) $(RECIPE)
build/app.ll build/callbacks.ll build/typed.ll:
	mkdir -p build
	$(XLLC) expand $< --target=wasm32-unknown-unknown -I $(WEB)/bindings -o $@

build/%.wasm: build/%.ll
	$(CLANG) --target=wasm32-unknown-unknown -O2 -c $< -o build/$*.o
	$(WASM_LD) --no-entry --export=start --export-if-defined=click --export-if-defined=web_event \
		--export-if-defined=frame --export-if-defined=timer --export-if-defined=web_complete --export-memory --import-undefined build/$*.o -o $@

build/index.html: $(APP)/index.html
build/web.js: $(WEB)/runtime/web.js
build/index.html build/web.js:
	mkdir -p build
	cp $< $@

serve: all
	python3 -m http.server 8000 --bind 127.0.0.1 --directory build

# Exercise the package from a consumer with only XLLC and HTML sources.
.PHONY: consumer
consumer: build/callbacks.wasm build/typed.wasm
	mkdir -p build/consumer
	cp example/app.xlls example/index.html build/consumer/
	$(MAKE) -C build/consumer -f ../../Makefile WEB=../.. APP=.
	python3 tests/catalogue.py "$(XLLC)"
	$(CLANG) --target=wasm32-unknown-unknown -Werror -c build/typed-catalogue.ll -o build/typed-catalogue.o
	cp tests/check.html tests/runtime.js tests/services.js tests/typed.js build/callbacks.wasm build/typed.wasm build/consumer/build/

# Maintainers only. Applications consume the checked-in providers and host.
.PHONY: idl-setup generate generate-check generate-test
idl-setup:
	mkdir -p build/idl
	npm install --prefix build/idl --ignore-scripts --no-save --no-audit --no-fund @webref/idl@3.88.3 webidl2@24.5.0

generate:
	node tools/idl/generate.mjs

generate-check:
	node tools/idl/generate.mjs --check

generate-test: generate-check
	python3 tests/generation.py

# Browser verification uses the installed Chrome with a temporary profile.
.PHONY: browser-setup browser-test
browser-setup:
	mkdir -p build/browser
	npm install --prefix build/browser --ignore-scripts --no-save --no-audit --no-fund playwright-core@1.66.1

browser-test: consumer
	node tests/browser.mjs
