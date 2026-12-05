# Read-only integration verification — 6 December 2026

## Implemented and checked locally

- Separate `#/live` workspace: WordPress authorization, summary, redacted orders, products, date filters, pagination, logout and source status.
- `npm test`: 59 tests passed (25 live protocol/client, 20 Meta contract/UI and 14 existing demo data tests).
- `npm run build`: TypeScript and Vite production build passed.
- PHP 8.3 syntax checks passed for both plugin source files.
- PHP protocol, bridge and Meta tests: 50 + 49 + 68 assertions passed. WordPress/database and Meta HTTP calls use test doubles; these are not production-runtime tests.
- Independent code review covered fixed-origin PKCE, single-use exchange, session binding, revocation, callback handling, React StrictMode and stale-response handling. Negative stock and mixed-currency disclosure findings were fixed with regression tests.
- Browser checked the disconnected workspace, entry and source labels. No console errors/warnings were observed. Mobile view had no document horizontal overflow.
- Version 0.2.0 ZIP contains only the three PHP source files and its README under `medical-sleep-bridge/`.

## Verified live — WooCommerce

The plugin was installed and activated on WordPress. A browser redirect issue was traced to CSP blocking the cross-origin POST redirect, fixed in 0.1.1 with the fixed callback origin and explicit303, then successfully retested.

- Public health returned200 with no private data and no-store headers.
- A request without a token returned401; an unauthorized Origin returned403 without CORS allowance.
- Authorization-code exchange completed on the published Pages frontend and loaded actual WooCommerce summary, order pages and products.
- Five recent order identifiers, total amounts and current statuses matched the independent WordPress orders screen.
- Seven-day filtering and order pagination to the final page worked.
- Logout cleared the interface immediately. The server returned200 to revoke (preflight204), with private/no-store headers.
- No browser errors/warnings were observed during the successful live read.

## Remaining validation

Meta reporting code and server credential settings are ready, but a successful authenticated Meta report has not yet been verified. Social, Google, TikTok, Snapchat, mail and Sheets data are not connected. Product variants, fulfillment tracking and financial settlement are outside this first slice. Do not treat public demo credentials or synthetic figures as evidence of access.

After activation, verify protected endpoint denial without a bearer, successful PKCE exchange, CORS/no-store headers, source reconciliation for a bounded date range, pagination and actual revocation. Record outcomes without committing private records, tokens or account snapshots.
