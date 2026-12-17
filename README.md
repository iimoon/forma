# Forma

An independently operated, offline-first invoice designer. Public beta preparation,
version 1.0.0-rc.1. MIT licensed; Copyright (c) 2026 iimoon.

**Publication approval remains pending:** the identified Fontkit notice gate is
closed after the bounded notice update and distribution checks. Owner acceptance
and real-host qualification are pending. This snapshot is not a released or
deployed application.

Create, edit and autosave invoices locally. Customize invoice-owned designs in
Flow or Freeform Studio, with bundled fonts, local images, palettes and undo/redo.
Preview and selectable-text A4 PDF export share one measured layout. Folio, Obsidian, Cobalt, Maison, Signal, Moss, Grid and Mono
are included alongside Blank. Historical starter links and saved designs remain supported. Templates travel as reviewed .invtheme files, with visual
signatures excluded from sharing by default. Visual signatures are images, not
cryptographic digital signatures.

USD, EUR, GBP, CAD, AUD, INR, JPY and KWD are supported, with versioned HALF_UP
arithmetic, one invoice-wide discount before one exclusive tax. Forma does not
determine tax obligations. Issue archives the reviewed PDF and immutable snapshot;
void/replacement preserves history. Payment tracking is outside this beta.

## Run locally

Use Node 22.13+ and npm. The prepared candidate was built with Node 26.13.1 and
npm 11.6.1. In a trusted directory, install the exact lockfile and start Vite:

```sh
npm ci
npm run dev
```

For production/offline testing:

```sh
npm run build
npm run preview
```

Development mode does not install the production service worker. For prepared
production headers, use `node scripts/serve-production.mjs 4177` after building.
Open the loopback URL it prints. Use HTTPS on a real host.

## Local data and browser qualification

An initial online visit and completed caching are needed for offline use. Each
browser profile/origin has its own workspace; no account, cloud sync or cloud
backup is provided. Browser eviction or clearing site data can remove local work.
Keep external .formabackup files and important PDFs. Backups are unencrypted.
Restore replaces the workspace after review and retains the former workspace for
recovery. Format/device limits apply, including a 64 MiB memory-download fallback.

Desktop Chromium and Firefox have automated test coverage; owner acceptance is still pending. Windows automated WebKit has an unresolved intermittent startup/offline timing issue, accepted as an initial-beta limitation. Safari and iOS are experimental and unverified. Physical mobile support has not been qualified; responsive tests are not device acceptance. Keep external backups.

See [the user guide](docs/USER_GUIDE.md), [privacy](docs/PRIVACY.md) and
[deployment procedure](docs/DEPLOYMENT.md). No runtime environment variables or
backend credentials are needed.

## Contributing and verification

Feature development and performance optimization are frozen for release preparation.
Use synthetic examples for reports. Existing tests include deterministic sample
invoices and two numeric layout goldens; these are not customer records.

```sh
npm run typecheck
npm run lint
npm test -- --maxWorkers=2
npm run build
npm run check:bundles
npm run test:e2e
```

Browser tests need their Playwright binaries installed. Run checks serially; unit/
PDF tests generate fixtures used by browser comparisons. Test output, profiles,
PDFs and backups belong in ignored artifacts. Historical investigation logs,
screenshots, machine configuration and original Git history are excluded.

The documented moderate build-chain risk is accepted for the initial beta with
trusted build inputs, no untrusted glob options, secrets outside inputs and
restricted credentials for untrusted builds. It has not been remediated. Review
compatible upstream fixes before subsequent releases. Startup latency and native
storage/memory limits remain known constraints.

## License and support

[MIT application license](LICENSE); [third-party notices](public/licenses/third-party-NOTICES.txt)
and [licensing status](docs/LICENSING.md). Preserve third-party copyright notices,
including their original author identities. Fontkit compliance is still OPEN.

Intended public support: https://github.com/iimoon/forma/issues. The repository has
not yet been published. Issues are public: never post invoice/customer data,
personal details, backups, signatures or sensitive attachments. Use synthetic
examples. No private security-reporting channel is verified; do not disclose
vulnerabilities publicly. See [security reporting](SECURITY.md).
