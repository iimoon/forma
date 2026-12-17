# Forma user guide

## Local work and saving

Visit online initially and allow the app to finish caching. Thereafter cached
routes, fonts, editing and PDF export work offline. An uncached first visit needs
a connection. Each browser profile/origin has separate data. Keep external backups.

Open Workspace → New invoice, choose a starter and create a local draft. Fill
seller/client details, dates and line items. Incomplete input is retained but
cannot be exported. Wait for **Saved locally** before closing. Save failed or
Conflict means the current changes have not committed; keep the tab open and use
the explicit recovery/reload choices. Never clear site data to resolve a conflict.

Contacts are saved explicitly. Applying a business or client copies details into
the invoice; later contact changes do not propagate. Currency changes require
confirmation and retain entered values without conversion. Supported currencies
are USD/EUR/GBP/CAD/AUD/INR (two decimals), JPY (zero) and KWD (three).
Amounts round HALF_UP per line, then one invoice-wide discount, then exclusive tax.
Tax rates/labels are entered by you; Forma does not determine tax obligations.

## Design and PDF

Content edits structured invoice data; Design edits the invoice-owned snapshot;
Preview inspects it. Source templates cannot silently change existing invoices.
Flow measures content automatically. Freeform has explicit frames and continuation
bounds; content retains measured height. Use keyboard/numeric controls as alternatives
to dragging. Undo/redo is bounded to the open session. View zoom, guides, theme,
fullscreen and distraction-free controls do not change printed data.

PDF export uses a freshly validated committed revision and one shared measured
SVG/PDF layout. Review warnings for that revision. Required financial/layout/font/
asset errors must be corrected; permitted decorative overlaps may be acknowledged.
A4, 200 items, supported bundled glyphs and documented financial bounds apply.
Oversized rows/unsupported content diagnose rather than silently clip or convert.

Issuing archives the reviewed PDF and immutable snapshot atomically. Draft export
does not issue. Download archived PDFs from Invoices. Void retains original bytes;
a replacement is a separately numbered draft linked to its original. One source
retains one replacement link, even if that draft is deleted. Never re-render an
archive to recover exact historical bytes. Integrity failure requires a verified
backup; do not replace the stored PDF with a newly rendered document.

## Templates and resources

The library contains Folio, Obsidian, Cobalt, Maison, Signal, Moss, Grid and Mono,
with Blank as a separate option. Historical starter links
remain supported; saved documents keep their own designs. Search/filter saved templates;
sample previews use synthetic data. Imported `.invtheme` files are declarative
designs with bounded PNG/JPEG resources. Review literal text and imagery before
sharing; approval is tied to the exact prepared payload and resets when it changes.
Signatures are visual marks and start excluded. Deleting a source template or
hiding an image library entry preserves referenced invoice bytes.

## Backup, restore and updates

Open Backup & storage → Save workspace backup. A native save can confirm completion;
a browser download handoff cannot. Check the downloaded file exists and keep a
separate private copy. Format limits: 1 GiB archive, 20,000 entries, 8 MiB directory/
manifest, 4 MiB records, 32 MiB PDFs, 2 MB images and cumulative pixel bounds.
Without disk streaming the download fallback stops at 64 MiB. Browsers can deny
quota even when estimates suggest enough room.
Disk-backed browser download handoff may retain a private temporary backup until
a later attempt cleans up expired spools; it is not an external backup copy.

Restore replaces the whole workspace after validation and needs space for both
copies. Review unencrypted-content, older-history and numbering rollback warnings.
Conflicting issued numbers block replacement. Save the retained recovery workspace
before confirming its permanent removal if you still need it. Interrupted staging
keeps the previous workspace active; reopen and reselect the file to retry. Stale
tabs must preserve unsaved input and reload the current app before further writes.

Application updates wait for old controlled tabs to close. Save every tab first,
then close all Forma windows and reopen. Do not force activation or clear storage
to update. A deployment rollback cannot undo the storage compatibility fence.
Unknown/malformed data is retained with an explicit failure, not auto-repaired.

## Support and limits

Record app version, browser/OS, steps and error message. Use synthetic/redacted
examples when reporting problems; never send customer backups, document keys,
signatures or secrets. Public beta support is planned through GitHub Issues at
https://github.com/iimoon/forma/issues (intended repository; not yet published).
Issues are public: never post invoice data, personal information or sensitive
attachments. A private security-reporting channel is not yet verified; do not
disclose vulnerabilities publicly.
Desktop Chromium and Firefox have automated test coverage; owner acceptance is
still pending. Windows automated WebKit has an unresolved intermittent startup/offline
timing issue, accepted as an initial-beta limitation. Safari and iOS are experimental
and unverified. Physical mobile support has not been qualified; responsive tests are
not device acceptance. Keep external backups.
