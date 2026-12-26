# Operator reference

## Local review build

The default state directory is .patchharbor under the current user's home. HARBOR_HOME or the global argument `--home PATH` selects another workspace. Global arguments precede the command. A new workspace starts stopped. Programs run from the project root with their Python dependencies available. Review the installation scripts before using them in an authorized environment. They create a virtual environment and install the Python requirements. They do not download models, install Git, fetch sandbox images or enroll an account.

| Command after python -m harbor | Effect |
| --- | --- |
| doctor | Hardware estimates and tool presence. Presence does not prove a working sandbox |
| demo [new.patch] | Temporary offline example with optional patch output |
| serve | Coordinator plus private dashboard at http://127.0.0.1:8765 |
| daemon | Headless controller without HTTP or remote worker endpoints |
| tick | Process at most one eligible job, for an external scheduler |
| key | Display the private dashboard key locally |
| start, pause, stop | Set persistent queue state for a running controller |
| emergency, reset | Revoke work and latch, or reset to stopped |
| status | Print recent tasks and current queue state |
| config [file.json] | Show preferences or apply checked JSON options |
| import-issue examples/limits/issue.json | Queue a private local manifest |
| export new.json | Export a private summary, preferences and memory |
| backup new.sqlite | Snapshot the full workspace database to an unused filename |
| --home fresh-directory restore trusted.sqlite | Restore into a new location in stopped state, invalidating approvals |
| --role local --name node --key-file PATH worker | Poll a trusted public-work coordinator through loopback |
| --role cloud --once --key-file PATH worker | Request at most one eligible job from a coordinator |

The queue is persistent even when the process is closed. A stopped process performs no work. Local work needs power, an awake OS, an available model server when selected and a functioning sandbox. Windows screen lock can leave processes running. Sleep, hibernation, logoff and reboot have different effects. They remain unverified on Windows.

## Models and resource profiles

| Installed RAM | Example profile | Starting coding model | Expected use |
| --- | --- | --- | --- |
| 8 GB | 8gb.json | Qwen2.5 Coder 1.5B | Rules, short examples, limited context, one job |
| 16 GB | 16gb.json | Qwen2.5 Coder 7B | Small Python edits and review |
| 32 GB | 32gb.json | Qwen2.5 Coder 14B | Larger prompts, analysis and tests |
| 64 GB | 64gb.json | Qwen2.5 Coder 32B | More inference headroom and longer context |

These are planning estimates for quantized local models. Test actual memory use, license terms, context length, throughput and free RAM. The profiles configure budgets and names only. They do not enable inference. CPU execution is possible through a configured model server. GPU offload is controlled by that server. NVIDIA utilization is sampled if nvidia-smi is available. Other GPU types may work without utilization reporting.

- **rules** is the offline baseline. It cannot fix arbitrary bugs.
- **ollama** uses the loopback chat endpoint on port 11434. Set exact installed model names. Qwen or DeepSeek Coder tags can be used when supported by the local runner. The optional local embedding setting uses the loopback embed endpoint on the 48 most recent eligible notes. Standard search scores lexical overlap.
- **llama.cpp** uses an OpenAI-compatible chat endpoint on loopback port 8080. Set the served alias for both model slots when running a single model. Structured output support depends on the server and model.
- **compatible** is an experimental adapter. Remote inference is disabled in this release. A provider can charge per use. Never use it with private source.

The manager checks CPU, RAM and free disk before starting jobs. Tests have per-run limits. Model input is bounded approximately by character count and the configured output cap. The local cache stores public structured replies for up to a day. Private replies bypass persistent caching. A single inference lock serializes chat calls in each process. Provider processes have their own memory lifecycle. A quota, connection error or unavailable model can cause a retry or manual intervention. No fallback to a paid provider occurs.

## Schedules and controls

Quiet hours use the coordinator's local clock and can cross midnight. Equal endpoints disable quiet hours. Explicit manual scans override quiet hours. Daily limits count repair jobs admitted that day, including retries of the same job only once within the day. A scan is a separate job. Pausing admits no new work. Changing settings requeues active jobs. Local alerts are deduplicated per message for 30 minutes. All alerts appear in the local activity log. Browser notifications require permission and an open tab. Windows tray messages need an interactive user session. Email and Telegram adapters are reserved for future use. They remain disabled in this build.

The growth page reports observed changes, approvals and merges between recent snapshots. Total stars refer to the sampled owner projects, whose membership can change. These numbers cannot establish causal impact. Only showcase matches with at least two shared terms receive contextual drafts. Inspect each destination's rules. Social content is exported for manual posting after review. No social media credentials or automatic public-post integrations are required.

## Service and mode templates for later review

| Mode | Arrangement |
| --- | --- |
| Local | One embedded local worker, own database, sync off. Private manifests remain here. |
| Cloud | An owner server runs a cloud-role coordinator with a sandbox. It can process eligible tasks when the PC is off, subject to hosting and model availability. |
| Hybrid | The same public-work coordinator stays online. A separate workstation worker connects through a private loopback tunnel. A recent workstation heartbeat defers cloud claims. A separate local database holds private work. |

The dashboard controls mode and synchronization. It does not move an existing installation between computers. A remote worker requires an already available coordinator and its role-specific key. Windows Task Scheduler uses the current limited interactive user and a hidden Python process after login. The alternative native service runs at boot under a dedicated account with minimal rights. The two templates are mutually exclusive. Windows service accounts need their own data ACLs, service-logon right, available model backend and compatible sandbox access. Docker Desktop may require a logged-in user. Linux service files assume an owner-managed user service, private tunnel and a reviewed environment. Short-lived hosts can use the one-shot worker option against a persistent coordinator. No specific hosted free tier is assumed.

## Authentication choices

HARBOR_PROFILE is selected before starting Python. The default sandbox handles synthetic data. The public profile reads GitHub without a token. The github-cli profile uses the GitHub CLI only for GET calls after verifying that /user matches the configured account. It does not import a ChatGPT session. The github-app profile accepts HARBOR_READER_CLIENT_ID, HARBOR_READER_INSTALLATION and HARBOR_READER_KEY_FILE. Use a read-only installation with contents, pull-request and issue read scopes limited to approved repositories. The optional personal notification reader is restricted to the app profile and requires a separately protected HARBOR_INBOX_TOKEN_FILE. Never put a token in a project file. Windows signing key files require current-user DPAPI. Linux key files must be owner-only.

The shipped release cannot publish. The write transport is present for contract tests only. Exporting a decision has no effect at GitHub. Manual review and explicit authorization are necessary for any future external action.

## Recovery

Keep the database on an encrypted local disk. Stop the service before switching versions. Back up to a new file and restore into an unused directory of the same profile type. Restored workspaces are stopped, previous approval grants are invalidated and model binaries must be verified again. A dirty shutdown leaves a lease that expires in about 45 seconds. Examine the task checkpoint for model disagreements. An unresolved disagreement blocks approval even if the tests passed.
