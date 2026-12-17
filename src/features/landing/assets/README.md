# Landing invoice artwork

These are synthetic first-page SVG captures from Forma's existing shared renderer,
not fictional editor mockups or user data. Captured from source `a3f622c` using
Atelier, Editorial and Retainer starters and `sampleInvoice(1)` from
`src/application/templates/sample-invoice.ts` (North Studio / Willow Publishing).

`scripts/capture-landing-assets.mjs` opens a fresh anonymous Playwright context
per starter against a local development server, creates only an isolated template,
and captures the resolved SVG. Interaction hit regions and layout aids are removed;
all document primitives, coordinates, literal colors and text remain renderer output.
No real workspace/profile is opened. Regenerate when relevant starter output changes.

Run a local server at `127.0.0.1:4194`, then
`node scripts/capture-landing-assets.mjs` from the repository root.

The landing imports these repository-owned strings, never imported/user SVG.
The labeled illustrative replay wraps the seller's text runs for view-only movement
and genuine bundled bold styling; it does not run document commands or export that
projection. Theme-independent paper remains light. Printed financial values come
from the captured resolved sample, not marketing-side arithmetic.
