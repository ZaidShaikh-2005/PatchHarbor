# Design and research notes

## Architecture

One Python application owns a SQLite database and an optional FastAPI dashboard. A single controller runs the schedule. Workers lease small jobs. GitHub reads, local analysis, isolated tests, private review and eventual dispatch each have a separate boundary.

| Logical agent | Implementation | Output or authority |
| --- | --- | --- |
| Manager | engine.Agent, engine.scan | Schedules scans and bounded repair attempts |
| Research | github.GitHub.discover, growth.rank | Filters and ranks unassigned issues by skills and history |
| GitHub | github.GitHub | Read-only discovery, public profile, PR feedback and separate writer |
| Code analysis | solve.analyze | File scores, symbols, imports, indentation, tests and dependency context |
| Developer | solve.solve, solve.rule_candidates, models.Model | Exact edits, regression example, alternatives and explanation |
| Testing | sandbox.Sandbox, jail.py | Isolated baseline, reproduction and post-fix unittest runs |
| Code review | solve.review, solve.git_artifact | Independent static policy, optional second model verdict, Git validation |
| Growth | growth.strategy | Profile gaps, topics, suggested pins, weekly goals and observed trends |
| Promotion | growth.drafts | Contextual, owner-disclosed drafts for manual approval |
| Memory | store.Store, retrieval.semantic | SQLite notes, task history, checkpoints, optional local similarity search |
| Resource manager | models.hardware, models.comfortable | Admission, CPU and RAM estimates, serialized inference, test limits |
| Safety and approvals | policy.py, store.decide, github.dispatch | Permission checks, content digest, expiry, one-use send intent |

## A single contribution

1. Search public repositories by star count, recent creation and beginner issues. A stars-per-day estimate is a discovery proxy, not GitHub's official Trending list. Search issue labels for bugs, documentation, performance, accessibility, tests and help wanted. The current scan uses the first configured language for GitHub searches and the full list for ranking.
2. Recheck issue state, assignees, related work, contribution policy and project activity. Missing guides disable automatic solving even when a user opts to see manual opportunities. A linked open PR blocks work. The response score is based on whether a maintainer replied on the sampled thread. Contributor count is capped at the first 100. Time and difficulty are estimates. Results are bounded samples and can miss duplicates and unusual guidelines.
3. Match skills, stack and goal. A prior approval adds weight and a rejection reduces it. Repository, issue number and base revision are a unique job key. Store a bounded snapshot of Python sources and dependency declarations. No external build script, package installation or Git clone is run.
4. Rank modules using issue vocabulary and build a bounded prompt. The offline agent reads a literal scalar example in the form `Expected: module.function(1, 2) == 3`. It tries up to six comparison replacements. AI providers return edits and a test in structured JSON. A failed candidate feeds a bounded retry. The code and review models can have different sizes.
5. Run existing tests when present. Add the regression and require an assertion failure in that test. Run the new test alone against the patch and rerun discovery, preserving test counts and preventing increased skips. Work is rejected on missing discovery, imports, errors or a green baseline for the regression. No dependency installation occurs. Python unittest discovery runs integration tests when they are included in that same discoverable suite. Whitespace, sensitive imports and scope are checked. Project-specific CI, formatters and linters still need independent review.
6. Produce a clean temporary commit, a portable format-patch file and a draft proposal including disclosure. The local Git history represents the bounded snapshot. Its commit hash is unrelated to the upstream Git history. A future writer uses the original base tree and only the changed files. The operator examines all content before a decision. No automatic delivery follows approval.
7. Record feedback and merges. Maintainer feedback can start an explicit revision with the previous diff. A revision of an existing PR remains local to avoid duplicate PRs. A second model pass is an independent prompt, and may share weights with the first. It provides no guarantee of correctness.

## Scheduling and synchronization

A SQLite immediate transaction serializes claims and daily quota accounting. The public coordinator must remain online for hybrid mode. A recent local heartbeat wins preference for a configurable window. Otherwise a cloud worker can lease eligible jobs after that window. Leases last 45 seconds and renew about every 7–8 seconds. A stale result cannot commit. If a partition lasts beyond the lease, computation may repeat. The result and queue update are fenced by the current lease. This provides one accepted completion per lease lineage, not exactly-once computation.

The remote contract accepts a scoped key, worker identifier, lease and candidate plan. It excludes dashboard keys and unrelated notes. Workers receive eligible public snapshots and explicitly shared notes. The coordinator validates the plan and independently reproduces the result in its own sandbox. Recovery persists the latest checkpoint, and can reuse the plan when inputs and settings match. Tests are replayed after interruption. This design trades extra test time for independent evidence.

The browser polls a bounded snapshot every 3.5 seconds. The background controller has no dependency on an open browser. A headless daemon can run separately from any website. Only one controller should schedule against a given database. No remote shared filesystem is required.

## Research and choices

[Aider](https://aider.chat/docs/usage.html) is oriented toward interactive terminal pair programming. A personal unattended discovery, evidence and reputation workflow needs additional orchestration. [OpenHands](https://github.com/OpenHands/OpenHands) separates its SDK, server, automation and client layers. Those are useful extension points, with more moving parts than this single-owner prototype requires. These are fit tradeoffs for this project, not benchmark results or claims that alternatives lack every capability.

Five design choices distinguish this combination.

1. A review packet includes the failing example, original suite, changed code, passing run and a portable Git patch.
2. An explanation of *why an issue was selected* includes matched skills and repository-specific decision history.
3. A worker cannot deliver its own patch directly. The coordinator replays it with local policy.
4. Public opportunities can use a shared queue while private manifests stay on the owner workstation.
5. Contribution decisions, observed growth changes and context-matched project drafts share a review log without automated soliciting.

FastAPI and plain browser JavaScript keep the web layer small and avoid a frontend build toolchain. React/TypeScript and Tauri could help a larger interactive client but add a second packaging pipeline. SQLite WAL and a queue table handle a single coordinator. PostgreSQL is a future option for many concurrent writers. Polling simplifies reconnection compared with a WebSocket session. GitHub REST handles ordinary reads and the draft writer. GraphQL is limited to discussion lookup. A standalone Python process, native Windows SCM adapter, Task Scheduler template and Linux user service suit different operational needs.

## Primary references

- [Ollama chat](https://docs.ollama.com/api/chat) and [embeddings](https://docs.ollama.com/api/embed)
- [llama.cpp server](https://github.com/ggml-org/llama.cpp/blob/master/tools/server/README.md)
- [Qwen2.5 Coder model sizes](https://ollama.com/library/qwen2.5-coder) and [DeepSeek Coder model sizes](https://ollama.com/library/deepseek-coder)
- [GitHub App installation tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-an-installation-access-token-for-a-github-app), [search](https://docs.github.com/en/rest/search/search), [trees](https://docs.github.com/en/rest/git/trees), [PRs](https://docs.github.com/en/rest/pulls/pulls) and [notifications](https://docs.github.com/en/rest/activity/notifications)
- [Docker resource constraints](https://docs.docker.com/engine/containers/resource_constraints/) and [network isolation](https://docs.docker.com/engine/network/drivers/none/)

API behavior and provider terms can change. The references guide the adapters. The development tests use controlled data.
