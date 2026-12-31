# PatchHarbor online

[Open the public workspace](https://patchharbor-zaid.fancythistle128.chatgpt.site/)

## Autopilot — no issue URL needed

Sign in to the cloud dashboard. Autopilot is on by default and scans immediately and approximately every ten minutes when the dashboard is active. Pause or resume it, or choose Search now (the server rate limits scans). It prioritizes accessible public repositories and then looks for unassigned public issues inviting contributions. It skips unsuitable, ambiguous, restricted, and already handled issues, and saves at most one proposal per scan, with a five-pending-proposal limit. Basic Free requires no AI key and can handle a unique explicit documentation replacement or one known typo in a named documentation file. Connect OpenRouter and explicitly choose automatic AI processing for broader code, UI, accessibility, localization, test and documentation proposals. Only the free model route is requested. Automatic mode never executes repository code or opens PRs. Review the diff in the queue and choose **Approve & submit PR** once. With optional public access, PatchHarbor creates or reuses your fork after approval. Manual issue-link generation remains available. Every account has its own queue. Closing or hiding the dashboard pauses automatic requests. Proposals are untested and may expire or be rejected if the issue or base changes.

## Quick start

1. Choose English or Hinglish in the header. Use the palette button for Dark, Light, Arcade Dark or Arcade Light.
2. In **Discover**, start with Python and **Good first issue**. On a phone, tap **Filters** first. Leave the repository blank for a cross-project search. To focus on one public project, type the owner and project name, for example `pallets/flask`, and choose **Any** language or **Any label** if needed.
3. Press **Run scan**. GitHub returns up to 30 recent public issues for the selected filters. The browser removes locked, assigned and some already claimed entries. Search and sort operate on this batch. Check the date and query above the list. If GitHub is unavailable, the browser keeps previous results or shows a dated sample.
4. Click a title to read the issue. Check its current status and contribution rules on GitHub. Use the bookmark or **Save issue & note** to keep a copy under **Saved**. Select the bookmark again to remove it.
5. In **Review**, select a unified text patch up to 2 MB or paste a diff. The browser highlights added and removed lines. Review is a viewer. It cannot run code, apply a patch or publish a pull request.
6. In **Growth**, enter a public GitHub username and select **Check profile** to see profile counts and up to 30 recently updated public repositories.

## Personal dashboard and fix modes

Use **Sign in** to open [My workspace](https://patchharbor-zaid.fancythistle128.chatgpt.site/#dashboard). GitHub login requires the operator to register the GitHub App. ChatGPT sign-in, when provided by the host, creates a separate notebook for synced bookmarks. Guest bookmarks stay on this device and are never imported automatically.

1. Choose **Login with GitHub**. Review the application and authorize your account. For limited access, select a specific repository on the GitHub App installation.
2. Paste the URL of an open, unassigned public issue or open it in **Discover** and select **Prepare fix**.
3. Choose **Basic Free** for a single documentation correction. No model account or API key is required. An issue such as `Replace "teh" with "the" in README.md` or one quoted known spelling mistake can generate a patch if the original wording appears exactly once. Select the exact file path if necessary. Basic mode supports small Markdown, RST and text files and declines ambiguous, repeated or unsafe matches.
4. For model-assisted changes, choose **Advanced AI** and **Connect OpenRouter**. Review the provider consent screen. The agent uses `openrouter/free` with your session and subject to free-model quotas. Check contribution rules and consent to the public-context transfer only for Advanced AI. Inspect the proposed file and test it yourself. Generation makes no GitHub changes.
5. Review the diff and destination in the queue. **Full review** also shows the entire file. Use **Approve & submit PR** once to publish this proposal. GitHub App users need access to the selected destination. For automatic public forks, choose **Enable one-click PRs** and authorize the optional public repository scope once. PatchHarbor checks for an existing direct fork or creates one with the original name after approval. A name conflict stops the submission.
6. Open the resulting GitHub link. If permissions or status are uncertain, inspect your branch and the GitHub PR list before trying anything else. Approved submissions use fresh branches. No merge is attempted.

## Hinglish

**Discover** mein language aur label chuno, phir **Run scan** dabao. Issue ka title kholkar details padho. Bookmark se issue **Saved** mein rahega. **Review** mein apni patch file dekh sakte ho. **Growth** mein GitHub username daalo. **Dashboard** se GitHub login karo. **Basic Free** mein API key ke bina clear documentation typo fix kar sakte ho. Advanced AI ke liye OpenRouter connect karo. Fix ka diff dekho aur khud test karo. **Approve & submit PR** dabane par public PR ban sakta hai. Windows ke liye **Setup & FAQ** kholo.

## Privacy and local use

GitHub receives public search filters, usernames and issue requests from your browser. Discovery needs no sign-in. GitHub may limit anonymous requests. Guest notes and bookmarks are kept in this browser profile on this device. They disappear if you clear site data. Anyone using the same browser profile may see them. Never put credentials in a note or search box.

The public workspace is separate from the [private Windows agent](WINDOWS.md). It never asks for a dashboard key. The web list does not send work to a desktop instance. Use the desktop Discovery queue for eligible jobs. To review a generated patch, use **Approvals**, inspect the proposal, choose **Save Git patch**, then open the file in **Review**. The browser viewer processes the patch in memory without uploading it.

## Hosting the guest-only client

From the repository root, run `python scripts/build-web.py dist` with a fresh output directory. Serve only the contents of that directory as static assets. Keep the controller, local state, keys and test reports out of your web root. The build copies a fixed set of public files. It needs no package manager or API secret. For accounts and submissions, deploy the [Worker](CLOUD.md) instead.

The palette and typography follow Zaid Shaikh’s Developer World portfolio. Press Start 2P and Rajdhani are included under their respective SIL Open Font Licenses in [the fonts directory](../harbor/ui/fonts). The sample lists public issue metadata retrieved from GitHub on 30 December 2026. Each entry links back to the original issue.
