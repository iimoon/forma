# Vercel deployment preparation

Repository publication is complete at https://github.com/iimoon/forma. Nothing is
deployed. Vercel Hobby and its provided subdomain are the approved hosting scope;
actual project/origin creation, deployment authorization, live-host qualification
and beta approval remain pending.
The identified Fontkit notice gate is closed; preserve all distribution notices.

The existing vercel.json builds only dist using npm ci and npm run build.
Ordered GET/HEAD routes deny dotfiles, leave missing static files as 404 and
serve index.html for SPA routes; other methods reach 405. Canonical CSP/security
headers are in deploy/security-headers.json. Hashed assets are immutable for one
year; HTML, worker, manifest, docs and licenses revalidate. Local policy fixtures
are checked with node scripts/check-vercel.mjs; this is not Vercel emulation.

The worker uses prompt/waiting updates with no forced skipWaiting or reload.
Save every tab, close controlled app windows and reopen for updates. Keep data,
not clear it. A code rollback is not a browser storage rollback. Origin changes
do not migrate invoices. Current provider behavior must be tested at the actual
HTTPS origin, including old assets before the first subsequent deployment.

## Prepared Vercel execution steps (not executed)

This is an owner runbook, not permission to create a project or deploy. Even a
preview URL distributes the application: preserve the completed notices and obtain
separate authorization before uploading.
No runtime environment variables, backend keys or VITE_* secrets are required by
this source. Leave project environment variables empty; do not add analytics,
integrations or credentials. Vite environment values are client-visible.

1. Review the published repository's source snapshot, SHA-256 manifest, public
   attribution and notices before deployment. Keep the original development
   repository/history private. Use iimoon and the exact account-provided private
   GitHub noreply address for future owner commits.
2. After explicit deployment approval, import only the sanitized repository into
   a Vercel Hobby project. Root directory: repository root. Framework: Vite;
   install: `npm ci`; build: `npm run build`; output: `dist`. Use the checked-in
   `vercel.json` unchanged; do not replace its ordered routes with a catch-all.
3. Select Node 26.x to match the locally verified major family (local 26.13.1,
   npm 11.6.1); confirm the actual build log. Package engines `>=22.13.0` is a
   broad range and can select the highest supported major. Major-version choice
   does not pin provider-managed minor/patch versions. See [Vercel Node versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions).
4. Record the source/snapshot identity, deployment ID, actual Node/npm versions,
   build output and chosen stable `*.vercel.app` project origin. The initial deploy
   can immediately serve that origin: do not confuse unannounced with private.
   Keep test data synthetic and do not announce beta before the smoke check.
5. Use that same stable origin for owner acceptance; deployment-specific preview
   URLs have separate storage. Verify the served artifact/notice contents and
   expected asset filenames; a successful remote rebuild is not proof of byte
   identity to the local build. Recheck any affected differences.
6. Verify public support links and private-reporting configuration before
   announcement. The repository is published and GitHub Issues is the intended
   public support channel; do not claim private vulnerability reporting is enabled
   until it is configured and verified. Never publish an unverified link.
7. Retain the accepted source/lockfile/build receipt and compatible prior artifacts
   privately. Before the first subsequent deployment, test waiting tabs, old-asset
   reachability at the stable origin and compatible rollback. A retained Vercel
   deployment alone does not prove its chunks remain at the production hostname.

For later releases, stage production before moving the domain when available:
Settings > Environments > Production > Branch Tracking > disable Auto-assign
Custom Production Domains; verify actual behavior for the provided subdomain.
Then Deployments > selected staged deployment > Promote, checking the domain
confirmation. Preview-to-production promotion may rebuild; staged-production
promotion need not. Requalify whichever exact output will serve the stable origin.
These controls have not been exercised on a Forma project. See [Vercel promotion](https://vercel.com/docs/deployments/promoting-a-deployment).

## Prepared rollback steps (not executed)

1. Stop further promotions and retain the failure/deployment identity. Select a
   known-good, schema-compatible deployment that previously served production.
   On Hobby, Instant Rollback targets the immediately previous eligible production
   deployment; keep it retained. There is no such target before the first release.
2. In the project overview choose Instant Rollback, review the target and affected
   domains, then Confirm Rollback. Do not downgrade local schemas or restore user
   databases as part of a hosting rollback. Owner authorization remains required.
3. Repeat the narrow smoke below on the same origin. Existing service workers can
   retain the prior app: save each tab, close all controlled windows and reopen;
   never clear site data or force activation over unsaved work.
4. Vercel disables automatic production-domain assignment after rollback. Leave it
   paused until a separately reviewed recovery is ready; inspect settings before
   promoting again. If no compatible target exists, pause announcement and prepare
   a bounded corrective candidate rather than claiming rollback is available.

Provider basis: [Vercel Instant Rollback](https://vercel.com/docs/instant-rollback).
It restores deployed code/configuration, not browser-local invoices or storage.

## Concise live-host smoke (all NOT RUN)

Use one normal dedicated profile and synthetic data, on the final HTTPS origin.
Reuse owner-session results where the artifact/origin match; this is not a new
full regression or a claim that local checks qualify Vercel.

- [ ] Landing, Help and Privacy load; beta/browser limits and support/security
      statuses are accurate. No unexpected third-party invoice-data requests.
- [ ] Direct saved editor URL loads/reloads. A nonexistent invoice has an honest
      application error. Missing `/assets/missing.js` is 404, `/.env` and
      `/.vite/manifest.json` are denied, and POST is rejected. Check GET and HEAD.
- [ ] Real responses match canonical CSP/security/MIME policy. HTML, worker,
      manifest/docs/licenses revalidate; hashed assets are immutable. Inspect text
      compression; do not assume provider defaults or add an env var to fix it.
- [ ] Save invoice and customization; complete worker caching, close/reopen offline
      at the saved URL; first PDF export has correct text/fonts/totals. Archive
      bytes retain their hash. Test a small backup/restore in a separate profile.
- [ ] Phone keyboard/orientation/download/install check only for the claimed device
      scope. Leave Safari/iOS and other unperformed device checks unqualified.
- [ ] Record deployment/origin/browser and observed outcomes, preserve failures,
      then seek final owner beta approval. No announcement on a failed core check.
