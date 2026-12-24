<!--
Copyright (c) 2026 xllc contributors
SPDX-License-Identifier: MIT OR Apache-2.0
-->

# Repository workflow

- Use `master` as the default branch and the base for pull requests.
- Use Conventional Commits for every commit subject and pull request title. Use `type: description` or `type(scope): description`, for example `docs: define repository workflow`.
- After the initial commit, make all changes on a separate branch and submit them through a pull request. Never push directly to `master`.
- Work only in your assigned folders. Use the assigned checkout as your working repository; do not substitute a temporary checkout or an unassigned worktree. Keep build output, scratch files, logs, and current delivery records in that checkout's `build/` directory.

## Copyright headers

- Start xllc source and fixtures with a copyright header
  `; Copyright (c) 2026 xllc contributors` and
  `; SPDX-License-Identifier: MIT OR Apache-2.0`, in that order.
- Start other checked-in files with the same notices in their own comment syntax.
- Keep a shebang on the first line when present. Preserve the archived license texts verbatim.

## Binding changes

- Edit `tools/idl/surface.mjs` for selections, ABI policies and declaration comments. Keep custom methods and shared host logic in `tools/idl/web.js.in`.
- Keep handle families and custom signatures in `tools/idl/typed.mjs` and continuation helpers in `tools/idl/typed-base.xlls`.
- Follow [the generator workflow](tools/idl/README.md). Run `make generate` and commit the affected providers under `bindings/web/` and `runtime/web.js` with their sources. Run `make generate-test` and the consumer checks before review.
- For CI parity, follow [Reproducing CI](README.md#reproducing-ci). Keep the nightly pointer resolution and verification together. Use an absolute compiler path in the consumer build.
