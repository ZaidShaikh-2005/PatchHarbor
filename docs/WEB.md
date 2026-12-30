# PatchHarbor online

[Open the public workspace](https://patchharbor-zaid.fancythistle128.chatgpt.site/)

## Quick start

1. Choose English or Hinglish in the header. Use the palette button for Dark, Light, Arcade Dark or Arcade Light.
2. In **Discover**, start with Python and **Good first issue**. On a phone, tap **Filters** first. Leave the repository blank for a cross-project search. To focus on one public project, type the owner and project name, for example `pallets/flask`, and choose **Any** language or **Any label** if needed.
3. Press **Run scan**. GitHub returns up to 30 recent public issues for the selected filters. The browser removes locked, assigned and some already claimed entries. Search and sort operate on this batch. Check the date and query above the list. If GitHub is unavailable, the browser keeps previous results or shows a dated sample.
4. Click a title to read the issue. Check its current status and contribution rules on GitHub. Use the bookmark or **Save issue & note** to keep a copy under **Saved**. Select the bookmark again to remove it.
5. In **Review**, select a unified text patch up to 2 MB or paste a diff. The browser highlights added and removed lines. Review is a viewer. It cannot run code, apply a patch or publish a pull request.
6. In **Growth**, enter a public GitHub username and select **Check profile** to see profile counts and up to 30 recently updated public repositories.

## Hinglish

**Discover** mein language aur label chuno, phir **Run scan** dabao. Issue ka title kholkar details padho. Bookmark se issue **Saved** mein rahega. **Review** mein apni patch file dekh sakte ho. **Growth** mein GitHub username daalo. Upar **?** se Windows setup ka guide bhi khulta hai.

## Privacy and local use

GitHub receives public search filters, usernames and issue requests from your browser. No GitHub sign-in is required. GitHub may limit anonymous requests. Notes and bookmarks are kept in this browser profile on this device. They disappear if you clear site data. Anyone using the same browser profile may see them. Never put credentials in a note or search box.

The public workspace is separate from the [private Windows agent](WINDOWS.md). It never asks for a dashboard key. The web list does not send work to a desktop instance. Use the desktop Discovery queue for eligible jobs. To review a generated patch, use **Approvals**, inspect the proposal, choose **Save Git patch**, then open the file in **Review**. The browser viewer processes the patch in memory without uploading it.

## Hosting the public client

From the repository root, run `python scripts/build-web.py dist` with a fresh output directory. Serve only the contents of that directory as static assets. Keep the controller, local state, keys and test reports out of your web root. The build copies a fixed set of public files. It needs no package manager or API secret.

The palette and typography follow Zaid Shaikh’s Developer World portfolio. Press Start 2P and Rajdhani are included under their respective SIL Open Font Licenses in [the fonts directory](../harbor/ui/fonts). The sample lists public issue metadata retrieved from GitHub on 30 December 2026. Each entry links back to the original issue.
