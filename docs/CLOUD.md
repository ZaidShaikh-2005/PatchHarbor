# Operating the PatchHarbor cloud workspace

The public explorer and the Worker share the same client. The web dashboard is independent of the Python agent. Never publish a local controller, its database, its dashboard key or its model server.

## Autopilot — no issue URL needed

Sign in to the cloud dashboard. Autopilot is on by default and scans immediately and approximately every ten minutes when the dashboard is active. Pause or resume it, or choose Search now (the server rate limits scans). It prioritizes accessible public repositories and then looks for unassigned public issues inviting contributions. It skips unsuitable, ambiguous, restricted, and already handled issues, and saves at most one proposal per scan, with a five-pending-proposal limit. Basic Free requires no AI key and can handle a unique explicit documentation replacement or one known typo in a named documentation file. Connect OpenRouter and explicitly choose automatic AI processing for broader code, UI, accessibility, localization, test and documentation proposals. Only the free model route is requested. Automatic mode never executes repository code or opens PRs. Review a proposal and explicitly approve its exact PR; repository permissions and a fork may be required. Manual issue-link generation remains available. Every account has its own queue. Closing/hiding the dashboard pauses automatic requests; it is not a 24/7 cloud daemon. Proposals are untested and may expire or be rejected if the issue or base changes.

## Vercel deployment

The public frontend at [patchharbor-zaid.vercel.app](https://patchharbor-zaid.vercel.app) uses the same PatchHarbor Worker and D1 database as the original site. The Vercel function forwards only the supported dashboard and sign-in routes. GitHub remains registered with the Worker callback. Set `PH_VERCEL_ORIGIN` on the Worker to the exact verified HTTPS production origin. Only sign-ins originating from the Vercel gateway use the production callback relay. ChatGPT notebook sign-in continues on the original site.

Run `node --test tests/*.test.mjs` and then `python3 scripts/package-vercel.py patchharbor-zaid.zip` from the root. Upload the resulting ZIP to the existing Vercel project. This is a manual deployment. A GitHub push alone does not update Vercel or the Worker. Keep both origins active, and publish changes to the Worker separately. No GitHub client secret, model key, database export or local session files belong in the ZIP.

## Build

Use Node 24 and Python 3.11 or newer. Run `node --test tests/cloud.test.mjs` and `node cloud/build.mjs` from the repository root. The second command embeds only the allowlisted public files in `dist/server/index.js`. It also copies the ordered schema into `dist/drizzle`. Deploy this module as a Worker with a D1 binding named `DB`. Apply the SQL migrations in order before accepting traffic. Do not serve the build directory as a static website.

The hosted build uses the existing Site project ID with `"d1": "DB"` and no static directory setting. For another host, apply its own routing, migrations and secret management. Only enable the optional ChatGPT sign-in flow on a host that verifies identity and strips client-supplied identity headers. Remove the native fallback before hosting elsewhere.

## Configure

- Set `PH_ORIGIN` to the canonical HTTPS origin without a trailing slash, and `PH_OWNER_ID` to the owner's numeric GitHub account ID.
- Store `PH_VAULT` as a runtime secret containing 32 random bytes encoded as 64 lowercase hexadecimal characters. Never commit it. Changing it without migrating encrypted rows invalidates stored authorizations.
- As the intended owner, register the GitHub App using the site's one-time registration flow. GitHub verifies the account. The Worker accepts only the configured owner ID and origin. It retains the client ID, app slug and encrypted client secret and discards the manifest private key. Alternatively a deployment can provide `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `GITHUB_APP_SLUG` as runtime configuration for its own registered GitHub App. The callback is `/auth/authorized`.
- The app requests issue reads, contents writes and pull-request writes. Install only on the specific public repositories you intend to use. Never grant blanket organization access. Installation and user authorization are separate steps.
- Visitors can connect OpenRouter through PKCE. The Worker requests a one-day expiry by default and routes requests only to `openrouter/free`. Each person controls their key and can revoke it in OpenRouter. Sign-out clears the server session. Disconnecting AI removes its encrypted credential from that session. Neither action revokes an authorization at the provider.

## Data and limits

Guest browsing uses GitHub's public API. Account records use the authenticated provider's stable ID and are isolated by provider. Bookmarks, notes and proposals persist in D1 until removed. Submitted records retain the GitHub link. The site operator can access database records. Keep secrets and personal data out of notes. GitHub and OpenRouter credentials are encrypted separately. Sign-in lasts at most eight hours. Expired rows are cleaned on subsequent GitHub sign-ins.

The agent is request-driven. Basic Free uses deterministic replacement rules on small public documentation files. It recognizes an explicit quoted replacement or one quoted known typo, requires a unique exact match, and makes no model-provider request. It skips links, inline markup and fenced code. GitHub sign-in, project policy checks, quotas and review still apply. Advanced AI is optional. An explicit Advanced AI generation request reads the current public issue, screens contribution files, selects up to four ordinary text files of at most 16 KB each and sends at most 24 KB of source plus bounded issue text to the provider. It requires one exact replacement and rejects uncertain or oversized edits. Policy checks are heuristic. The server never runs repository code or model output. No test success is implied.

A proposal expires after 24 hours. The submit endpoint checks the signed-in account, request origin, proposal fingerprint, target, issue state and base commit. It rechecks the specific GitHub App installation and code and pull request permissions before any Git write. It claims one submission atomically, creates a new branch on the owner's repo or existing direct fork, then requests a public PR. GitHub policies may still deny an operation, including across forks. No background posting, force pushes, automatic retries or merges are supported. A partial failure can leave Git objects or a branch. Check the branch and PR list before retrying.

Tests run against an in-memory SQLite database with simulated providers and never create a real PR. Verify a hosted integration only with an explicitly authorized test repository and a reviewed change.
