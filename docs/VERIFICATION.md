# Release candidate verification

The test environment used Linux x64, Python 3.12, Node 24, Git, bubblewrap, libseccomp, SQLite and a CPU-only local model. No user credentials or production reports are part of this repository.

| Check | Result |
| --- | --- |
| Controlled suite | See the included test transcript for individual results. |
| Browser | Chromium exercised login, scan, patch review, memory, settings, eight mobile layouts and emergency stop. |
| Isolation | Network denial, read-only source, missing sandbox, oversized output and deadline enforcement were tested. |
| Recovery | A detached controller consumed work after the HTTP client closed. Queued work survived process restart. An abruptly terminated worker's checkpoint was recovered after lease expiry. |
| Workers | Separate local processes used the authenticated HTTP worker protocol for a cloud-role job, local preference and delayed fallback. No second physical host was involved. |
| Model | A local llama.cpp process loaded checksum-verified Qwen2.5-Coder 1.5B weights. Both simple edits passed the test suite. Both independent model verdicts incorrectly rejected the changes. Checkpoints preserve this conflict and no approval is issued. |
| GitHub | Public issue and repository reads were exercised. Draft delivery was simulated. No public action is required for the tests. |

Windows installation, native service registration, real reboot, Docker execution, GPU performance, always-on remote hosting and outbound notifications remain unverified. This is a review build with no production uptime or accuracy claim.

Follow [the test guide](../CONTRIBUTING.md). The controlled transcript is [test-results.txt](test-results.txt). The optional browser command needs Chromium. Set HARBOR_CHROME to a trusted browser executable if your system launcher is unavailable.
