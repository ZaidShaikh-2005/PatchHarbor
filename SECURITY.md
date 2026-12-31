# Security and trust boundaries

This is pre-release software. Use the sandbox for demonstrations. Keep public discovery separate from private work. A passing test suite is evidence about the specific checks run. It cannot certify arbitrary repositories as safe.

## Online workspace

The optional public Worker has its own trust boundary. See [cloud operations](docs/CLOUD.md). GitHub App user tokens are kept encrypted on the server and scoped to the authenticated session. Sessions use secure HTTP-only cookies. Optional one-click publishing uses a separate GitHub OAuth app with public_repo scope. This broader public grant persists encrypted per account across sessions. Disconnect it on the dashboard and revoke it on GitHub to remove access. Fork creation requires explicit approval of the proposal. Guests cannot submit patches. Approval creates a public branch and pull request and can trigger repository workflows. The online model sees selected public code and issue text only after consent. Generated changes require independent review and testing.

## Desktop agent authority

- The default sandbox rejects live GitHub transport and credential access. Startup profiles public, github-cli and github-app enable read-only GitHub workflows. Remote AI, email, Telegram and external publication stay disabled through the supported application interfaces. Editing the source or database is a privileged act outside the threat model.
- All desktop UI APIs bind to loopback. The UI uses a random per-workspace bearer key, a Host allowlist, same-origin checks, a request size cap, no ambient cookies, no remote assets, explicit HTML escaping and no third-party scripts. The dashboard stores the key in tab session storage. Lock the dashboard on shared machines. An attacker already controlling the user account or browser can obtain access.
- Local and cloud workers use different bearer keys. Neither grants dashboard access. Keep the coordinator and worker endpoints behind an authenticated private tunnel. Do not expose port 8765 publicly. Rotate keys offline by securing the old state, replacing affected key files and restarting the process. Workers are trusted operators with access to eligible job data.
- A proposal contains the exact destination, body, contents, base revision and evidence. A matching digest, unexpired approval and a separate send operation are necessary for a write. Decisions expire after 24 hours. Emergency stop revokes approved proposals, invalidates active leases and latches a lock. Reset leaves the agent stopped. Pause allows an active job to finish. Stop returns it to the queue.
- The disabled GitHub writer uses a separate GitHub App, checks the existing owner fork and upstream base, checks for a duplicate PR and creates only a fresh branch and draft PR. Each write rechecks the stop state. No force push, PR merge, comment blast, automatic follow, star, account changes, purchases or dependency installation is implemented. Feedback revisions are local patches for the existing PR.
- A failed write may leave a remote branch or objects. An ambiguous operation is marked uncertain or remains sending after a crash. There is no automatic retry. Reconcile the remote state before taking new action. Emergency stop cannot retract a sent message or interrupt a provider call already accepted. HTTP calls have timeouts. A remote worker can continue until it detects revocation.

## Untrusted material

GitHub text, code, feedback and model replies are untrusted. Detection patterns reject common instruction overrides, secret formats, disallowed AI contributions and high-risk issue descriptions. These checks are heuristic. The model gets structured evidence and no terminal or API tools. Plans must describe small, unique replacements in existing implementation files and a new regression test. Sensitive added APIs, edits to existing tests, ambiguous paths, oversize changes and some formatting defects are rejected. Review is still essential.

The GitHub reader fetches bounded text files from a fixed origin by revision. The local importer requires a specific file list beneath its manifest directory. Both reject links and unsafe paths. Analysis uses text and tokens. Host Git operates only on a new temporary snapshot with an empty template, hooks disabled and isolated configuration. The original working tree is never modified.

The Python runner uses a newly materialized, read-only project tree. Linux bubblewrap exposes a limited system runtime, clears the environment, isolates process namespaces and installs a libseccomp syscall allowlist before project imports. Sockets, new processes and execution of additional programs are excluded. CPU time, address space, open files, output size and wall time are bounded. Docker uses a non-root user, no external network, no capabilities, no new privileges, read-only mounts and CPU, RAM and PID limits. There is no fallback to host Python for project tests. Use a dedicated disposable VM for adversarial code. Containers share kernel risk, and malicious tests can attempt to spoof their own output.

## Data handling

SQLite, logs, patch text, reports, backups and cached proposals can contain sensitive material. They are plaintext. Use a private directory on encrypted storage with restrictive account permissions. Exports omit service keys and raw worker leases. Backup files include the full state, so treat them like private source. Only restore trusted backups into a fresh location. Deleting a memory note clears the inference cache and the note. Copies in history, proposals, manifests or previous backups are independent records.

Protect cloud secrets through a process secret manager or owner-only files. The optional Windows file reader requires current-user DPAPI. Do not store secrets in a project, configuration JSON, command line, chat, repository or screenshot. The optional remote model can see public source and authorized context. Never point a loopback AI endpoint at a relay. Localhost alone cannot guarantee the behavior of an independently operated model server. Review its egress settings.

Private manifests never leave the embedded local worker. For hybrid operation use a separate local workspace for private jobs and a distinct coordinator for public work. Shared memories and explicitly submitted revision notes can be sent to a worker. Do not put personal information into shared notes. Clearing sync stops new leases and invalidates active work. It cannot erase copies already sent.

## Before live operation

Require owner consent, platform testing, a reviewed image digest, user directory ACLs, scoped signing keys, provider quota review, a fresh workspace, manual repository policy verification, human inspection of every diff and independent validation in the target project's CI. Review whether a new branch could trigger upstream automation. Report suspected problems privately to the instance owner with sanitized reproduction steps. Do not attach raw state or keys.
