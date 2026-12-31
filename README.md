# PatchHarbor

**Find a small bug. Reproduce it. Review the evidence.**

[Open PatchHarbor online](https://patchharbor-zaid.vercel.app/) · [Windows setup](docs/WINDOWS.md) · [Usage guide](docs/WEB.md)

PatchHarbor combines a public cloud dashboard with a self-hosted workbench for open-source contributors. It scans GitHub, ranks opportunities, records test results and keeps suggested changes in a private queue. It can run offline with a synthetic repository, or use a local coding model for a real workspace.

**v0.2.0-rc.1** · Python 3.11+ · MIT · Read-only desktop agent · Approval-based web submissions

## One-click pull requests

After signing in, you can keep using selected repositories or choose **Enable one-click PRs** where configured. The optional GitHub OAuth permission covers all public repositories you can access. Only grant it if you are comfortable with that scope. The agent never needs it to find or draft fixes. You can disconnect it from the dashboard and revoke the grant in GitHub settings.

## Autopilot — no issue URL needed

Sign in to the cloud dashboard. Autopilot is on by default and scans immediately and approximately every ten minutes when the dashboard is active. Pause or resume it, or choose Search now (the server rate limits scans). It prioritizes accessible public repositories and then looks for unassigned public issues inviting contributions. It skips unsuitable, ambiguous, restricted, and already handled issues, and saves at most one proposal per scan, with a five-pending-proposal limit. Basic Free requires no AI key and can handle a unique explicit documentation replacement or one known typo in a named documentation file. Connect OpenRouter and explicitly choose automatic AI processing for broader code, UI, accessibility, localization, test and documentation proposals. Only the free model route is requested. Automatic mode never executes repository code or opens PRs. Review the diff in the queue and choose **Approve & submit PR** once. With optional public access, PatchHarbor creates or reuses your fork after approval. Manual issue-link generation remains available. Every account has its own queue. Closing or hiding the dashboard pauses automatic requests. Proposals are untested and may expire or be rejected if the issue or base changes.

## Use it in your browser

Open [Discover](https://patchharbor-zaid.vercel.app/#discover), choose a language and label, then press **Run scan**. Open an issue to see the description, save a note or visit GitHub. **Saved** keeps guest bookmarks on this device and syncs signed-in bookmarks to a personal cloud account. **Review** reads a local Git diff. **Growth** looks up public profile statistics. Switch between English and Hinglish and choose one of four themes in the header.

[Open your cloud dashboard](https://patchharbor-zaid.vercel.app/#dashboard). Choose **Login with GitHub** and paste an open, unassigned public issue URL. Choose **Basic Free** for a clearly specified documentation typo or text correction without an AI account or API key. Choose **Advanced AI** and connect OpenRouter for model-assisted fixes within free-model limits. **Generate fix** prepares a single-file proposal. Review the exact change, branch and PR text before choosing **Approve & submit PR**. This creates a public branch and pull request when GitHub allows it. The web agent does not run tests or merge changes.

Discovery remains available to guests. Keep the private dashboard key on your PC. Use the Python agent locally for background jobs and isolated tests. See [cloud setup and limits](docs/CLOUD.md).

## What the desktop agent can do

- Explore unassigned issues and inspect contribution policies. Incomplete checks remain manual.
- Run small Python unittest projects in a restricted sandbox. Compare a failing regression with the patched result.
- Inspect the code, review verdict, logs and Git patch. A model disagreement keeps the job blocked.
- Run work in the background, retain progress across process restarts and optionally route eligible public jobs to another worker.
- Review profile recommendations, changes in sampled project stars and private draft announcements. Every draft identifies the project owner.

The Python agent has **no live write path**. It does not post, star, follow, create pull requests or change your repositories. GitHub discovery and GitHub authentication are separate. Public mode works without an account token.

## Start with an offline example

Use a disposable development environment. Install Python 3.11 or newer and Git. For tests, use a Linux host with bubblewrap, libseccomp, system Python and user namespaces, or a working Docker Linux engine with a trusted local python:3.12-slim image. Review each dependency before installing.

```sh
python -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python -m harbor doctor
python -m harbor demo review.patch
```

The demo creates a temporary repository. It uses a literal input example to find an off-by-one comparison, checks the regression, generates a local commit and writes a patch. It requires no model. Run it with a new output filename.

For a sandbox dashboard, run `python -m harbor serve`. Get the key from `python -m harbor key` in a private terminal and open [the local dashboard](http://127.0.0.1:8765).

## Read public GitHub data

In a separate terminal with the virtual environment active, select the live profile. Set your own username in the shell variable GITHUB_USER first. The live database is separate from the demo.

```sh
export HARBOR_PROFILE=public
python -m harbor initialize "$GITHUB_USER"
python -m harbor key
python -m harbor serve
```

Choose **Start agent** in the dashboard. The default workflow scans at roughly daily intervals, with two repair admissions per day and quiet hours from 23:00 to 07:00 by the coordinator clock. Public reads are sampled and subject to GitHub quotas. The scheduler works only while the host is awake and its controller process is running.

On x64 Linux or Windows, the optional `python -m harbor model` command verifies a pinned llama.cpp CPU build and Qwen2.5-Coder 1.5B GGUF download. Budget about 2 GB of free disk. Restart the server after provisioning. Model downloads are separate from this source distribution. Consult the [model card](https://huggingface.co/Qwen/Qwen2.5-Coder-1.5B-Instruct-GGUF) and [runtime project](https://github.com/ggml-org/llama.cpp) for their terms. No paid API is needed. Hardware, internet and optional hosting have their own costs.

## Windows preview

Extract the package to a permanent user directory. Read [the Windows guide](docs/WINDOWS.md), then run **Setup-Windows.cmd**. The setup uses an existing Python installation, Git and an optional Docker Linux backend. It starts a private local controller and can work in discovery-only mode. Windows execution, login recovery and Docker validation remain pending. Startup registration is separate and optional.

## Scope and evidence

Automatic repair covers bounded Python projects with standard-library unittest suites. Other languages can appear as manual opportunities. Model accuracy varies. In the local 1.5B evaluation, two correct comparison edits passed tests and were rejected by the reviewer. Both remained blocked. The project has no success-rate guarantee.

| Guide | Contents |
| --- | --- |
| [Verification](docs/VERIFICATION.md) | What ran, tested limits and reproducible checks |
| [Architecture](docs/DESIGN.md) | Logical agents, evidence and design choices |
| [Operation](docs/OPERATIONS.md) | CLI, authentication, hardware and worker coordination |
| [Security](SECURITY.md) | Trust boundaries, recovery and review conditions |
| [Contributing](CONTRIBUTING.md) | Test setup and changes |

PatchHarbor is an experimental release. Use a disposable environment for untrusted inputs. Keep keys, backups and personal reports private.
