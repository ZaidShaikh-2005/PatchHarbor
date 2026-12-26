# Contributing to PatchHarbor

Keep tests independent of accounts, external endpoints and downloads. Create a temporary workspace per test and use the synthetic fixtures. Keep changes narrowly scoped and add an observable regression case.

## Checks

Use an isolated development environment with the dependencies in requirements-dev.txt. Full integration coverage uses Node 20 or newer, Git and the Linux sandbox described in README.md.

```sh
python -m compileall -q harbor tests scripts
node --check harbor/ui/app.js
python -m unittest discover -v
python -m tests.browser
```

The optional browser command requires Playwright and a working Chromium executable. It starts a temporary loopback server, intercepts nonlocal requests, exercises the desktop flow and checks mobile overflow. It is independent from the Node DOM double in the main suite. Set HARBOR_SHOTS to an existing private test directory to capture the synthetic dashboard during this check.

## Adding a capability

- For a model adapter, return structured data, enforce context limits, keep secrets out of the request body and add a controlled response test. Do not let generated content select a shell command.
- For an execution backend, define an explicit isolated runner with resource and output bounds. Prove failure when isolation is missing. Include tests for file boundaries, environment separation and egress restrictions.
- For a workflow, assign an idempotency key and retain an inspectable result. Recheck the lease before accepting it. Add a regression test for interruption.
- For external actions, add exact review data, permission checks, expiry, replay protection and failure reconciliation. Keep live writes disabled. Do not use real recipients in tests.

Report security concerns privately as described in SECURITY.md. The source is distributed under the MIT license.
