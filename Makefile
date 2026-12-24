# Copyright (c) 2026 xllc contributors
# SPDX-License-Identifier: MIT OR Apache-2.0

XLLC ?= xllc
WEB ?= .
APP ?= example
RECIPE := $(lastword $(MAKEFILE_LIST))
BINDINGS = $(wildcard $(WEB)/bindings/web/*.xlls $(WEB)/bindings/web/typed/*.xlls)

.PHONY: all serve
all: build/app.wasm build/index.html build/web.js

build/app.o build/app.wasm: $(APP)/app.xlls $(BINDINGS) $(RECIPE)
build/callbacks.wasm: tests/callbacks.xlls $(BINDINGS) $(RECIPE)
build/typed.wasm: tests/typed.xlls $(BINDINGS) $(RECIPE)
build/app.wasm build/callbacks.wasm build/typed.wasm:
	mkdir -p build
	"$(XLLC)" build $< --target=wasm32-unknown-unknown --emit=wasm -O2 -I $(WEB)/bindings -o $@ \
		--link-arg=-Wl,--export=start --link-arg=-Wl,--export-if-defined=click \
		--link-arg=-Wl,--export-if-defined=web_event --link-arg=-Wl,--export-if-defined=frame \
		--link-arg=-Wl,--export-if-defined=timer --link-arg=-Wl,--export-if-defined=web_complete

# Keep the standalone object available for consumers with their own linker recipe.
build/app.o:
	mkdir -p build
	"$(XLLC)" build $< --target=wasm32-unknown-unknown --emit=obj -O2 -I $(WEB)/bindings -o $@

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
