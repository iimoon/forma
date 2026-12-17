# Privacy and local data

Forma is an invoice designer operated by an independent developer, prepared for public beta.

Forma stores invoices, contacts, templates, issued PDFs and images in this browser
profile on this device. Appearance and editor preferences use localStorage;
workspace records use IndexedDB. The service worker caches application assets.
Forma has no account, cloud synchronization, analytics or invoice-upload service.
Fonts and document rendering run locally. Loading/updating the application still
requests static files from its host. The host can see IP addresses and request
metadata, including local invoice IDs in deep-link paths. Hosting is planned on Vercel’s free Hobby tier using its provided subdomain.
Vercel processes request metadata to deliver and protect the site; its retention
is governed by its policies and service settings. We do not promise zero logs or
a universal deletion period. See https://vercel.com/legal/privacy-policy.
Forma adds no application analytics or remote reporting service.

Files you export leave browser storage under your control: PDFs, `.invtheme`
designs and `.formabackup` archives. A workspace backup is **unencrypted** and
contains customer details, issued PDFs, recovery checkpoints and visual signatures.
Store it privately. Hashes detect corruption; they do not authenticate the sender
or make an unknown PDF safe. Only restore files from a source you trust.

Browser-private disk streaming can retain an unencrypted temporary backup after
download handoff. A later disk-backed backup attempt removes expired spools older
than 24 hours on a best-effort basis; there is no guaranteed timer-based deletion.
Clearing site data removes these local temporary files too, along with workspace data.

Template sharing excludes structured invoice data but user-authored names, literal
text and images can contain private information. Review the exact prepared file,
including hidden references. Visual signatures begin excluded and require opt-in.
Visual signatures are images, not cryptographic digital signatures.

Clearing site data, browser eviction, losing a device or removing a browser profile
can delete local records and cached assets. Persistent-storage permission reduces
some eviction risk but is not a backup guarantee. Browser profiles and origins are
independent. Keep a verified external workspace backup and archived PDFs.

Draft deletion retains minimal deleted-ID and number-reservation records to reject
stale writes and prevent number reuse. Issued/void records retain historical bytes
and relationships. Removing an image from the library hides it; immutable bytes
remain for snapshots and recovery. Restore keeps the previous workspace until you
explicitly confirm cleanup. Older backups can roll history and numbering back.

To remove all local Forma data, first export anything you need, then use browser
site-data controls. This is irreversible and also removes offline availability.
Files previously downloaded, printed or shared must be managed separately.

Public beta publication remains pending acceptance and deployment qualification.
Public support is planned through GitHub Issues at https://github.com/iimoon/forma/issues.
The repository has not yet been published; this is an intended address. Issues are
public: never post invoices, personal information, backups, signatures or sensitive
attachments. Use synthetic examples. A private security-reporting channel is not
yet verified; do not disclose vulnerabilities publicly.
