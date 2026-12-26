# Windows 10/11 x64 preview

## First run

1. Extract the ZIP to a permanent, private directory such as Documents\\PatchHarbor. Keep the folder there if you register a login task. No administrator access is needed for normal use.
2. Confirm Python 3.12 and Git are installed and on PATH. Leave about 2 GB free for the model and runtime. Windows on ARM is outside the managed runtime profile.
3. To enable isolated tests, start a trusted Docker Desktop installation using Linux containers. Check the official python:3.12-slim image and its origin before making it available locally. The runner never downloads it. Without this backend, discovery and profile analysis can still run.
4. Read and double-click Setup-Windows.cmd. It creates .venv, installs the Python packages, checks a public username, verifies the CPU runtime and model downloads, starts a detached process and opens http://127.0.0.1:8765. The username is read from owner.txt if present, otherwise you enter it. The first local index can take several minutes.
5. Paste the dashboard key printed in that window into the private dashboard. Keep it off chat, screenshots and public repositories. Close the terminal after sign-in.
6. Optional automatic startup uses Enable-Autostart.cmd. This registers a limited task named PatchHarbor-Owner at user sign-in. If PowerShell policy blocks it, review your local policy with the device administrator. No bypass is applied.

## Daily controls

Double-click PatchHarbor.cmd to reopen the dashboard. From a terminal in its directory, use the same script with one of the arguments below.

| Argument | Result |
| --- | --- |
| status | Show controller and queue state |
| pause | Finish active work and stop claiming jobs |
| start | Resume an existing controller's queue |
| stop | Invalidate work and keep the local dashboard up |
| emergency | Revoke approvals and set a persistent stop latch |
| reset | Clear the emergency latch into the stopped state |
| backup | Make a private SQLite snapshot under the owner directory |
| connect | Verify an existing GitHub CLI sign-in matches the configured owner, then use it on the next start |

Public mode uses unauthenticated GitHub reads. To use the existing CLI sign-in option, sign in with the official GitHub CLI on the device, then run PatchHarbor.cmd connect. Never pass credentials as command arguments. GitHub connections in other applications do not automatically transfer to your computer.

A login task runs while the user is signed in and the OS is awake. It cannot run while the PC is powered off. To disable it, run the supplied Autostart.ps1 with the Remove action under the same user and confirm the removal. The separate native service template is for administrators using a dedicated low-privilege account with its own initialized workspace. Do not register both. It needs compatible Docker access and has not been tested on Windows.

## Troubleshooting and updates

State lives in the PatchHarbor\\owner directory under LOCALAPPDATA. Inspect startup.log and inference.log locally. If the controller is stopped, opening the dashboard does not silently clear an emergency latch. If the backend was missing during setup, enable isolated tests and automatic repair in Settings only after the trusted sandbox is available. The managed model requires free loopback port 8080 and the UI requires 8765. If the model download failed, discovery stays available.

To update, pause the queue, back up your workspace, disable the login task if present and stop the background process before replacing the application folder. Preserve the private owner directory. Extract the verified source to the same application path, rerun setup and re-enable startup if desired. Test using a disposable workspace before relying on an update. Keep old backups protected.
