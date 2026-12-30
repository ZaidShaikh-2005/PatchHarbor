# PatchHarbor online

[Open the public workspace](https://patchharbor-zaid.fancythistle128.chatgpt.site/)

## Quick start

1. Choose English or Hinglish in the header. Use the palette button for Dark, Light, Arcade Dark or Arcade Light.
2. In **Discover**, start with Python and **Good first issue**. On a phone, tap **Filters** first. Leave the repository blank for a cross-project search. To focus on one public project, type the owner and project name, for example `pallets/flask`, and choose **Any** language or **Any label** if needed.
3. Press **Run scan**. GitHub returns up to 30 recent public issues for the selected filters. The browser removes locked, assigned and some already claimed entries. Search and sort operate on this batch. Check the date and query above the list. If GitHub is unavailable, the browser keeps previous results or shows a dated sample.
4. Click a title to read the issue. Check its current status and contribution rules on GitHub. Use the bookmark or **Save issue & note** to keep a copy under **Saved**. Select the bookmark again to remove it.
5. In **Review**, select a unified text patch up to 2 MB or paste a diff. The browser highlights added and removed lines. Review is a viewer. It cannot run code, apply a patch or publish a pull request.
6. In **Growth**, enter a public GitHub username and select **Check profile** to see profile counts and up to 30 recently updated public repositories.

## Personal dashboard and AI fixes

Use **Sign in** to open [My workspace](https://patchharbor-zaid.fancythistle128.chatgpt.site/#dashboard). GitHub login requires the operator to register the GitHub App. ChatGPT sign-in, when provided by the host, creates a separate notebook for synced bookmarks. Guest bookmarks stay on this device and are never imported automatically.

1. Choose **Login with GitHub**. Review the application and authorize your account. Only select a specific public repository or fork when granting write permissions.
2. Select **Connect OpenRouter**. Review the provider consent screen. The agent requests `openrouter/free` using your session. Model availability and quotas vary.
3. Paste the URL of an open, unassigned public issue or open an issue in **Discover** and choose **AI fix**. For better results specify a small source file such as `src/utils.py`.
4. Check the contribution rules. Generate a fix only if you agree to send the public issue and selected files to OpenRouter and its model provider. Inspect the proposed file and test it yourself. Generation makes no GitHub changes.
5. For an outside project, use your own existing public fork with the original name. For a personal project, use your own public repository. Install the GitHub App on the selected destination. Check the proposed target, branch, commit title and PR text. Check the review box and use **Approve & submit PR** only when ready to publish.
6. Open the resulting GitHub link. If permissions or status are uncertain, inspect your branch and the GitHub PR list before trying anything else. Approved submissions use fresh branches. No merge is attempted.

## Hinglish

**Discover** mein language aur label chuno, phir **Run scan** dabao. Issue ka title kholkar details padho. Bookmark se issue **Saved** mein rahega. **Review** mein apni patch file dekh sakte ho. **Growth** mein GitHub username daalo. **Dashboard** se GitHub aur OpenRouter connect karo. **AI fix** se proposed code dekho aur khud test karo. **Approve & submit PR** dabane par public PR ban sakta hai. Windows ke liye **Setup & FAQ** kholo.

## Privacy and local use

GitHub receives public search filters, usernames and issue requests from your browser. Discovery needs no sign-in. GitHub may limit anonymous requests. Guest notes and bookmarks are kept in this browser profile on this device. They disappear if you clear site data. Anyone using the same browser profile may see them. Never put credentials in a note or search box.

The public workspace is separate from the [private Windows agent](WINDOWS.md). It never asks for a dashboard key. The web list does not send work to a desktop instance. Use the desktop Discovery queue for eligible jobs. To review a generated patch, use **Approvals**, inspect the proposal, choose **Save Git patch**, then open the file in **Review**. The browser viewer processes the patch in memory without uploading it.

## Hosting the guest-only client

From the repository root, run `python scripts/build-web.py dist` with a fresh output directory. Serve only the contents of that directory as static assets. Keep the controller, local state, keys and test reports out of your web root. The build copies a fixed set of public files. It needs no package manager or API secret. For accounts and submissions, deploy the [Worker](CLOUD.md) instead.

The palette and typography follow Zaid Shaikh’s Developer World portfolio. Press Start 2P and Rajdhani are included under their respective SIL Open Font Licenses in [the fonts directory](../harbor/ui/fonts). The sample lists public issue metadata retrieved from GitHub on 30 December 2026. Each entry links back to the original issue.
