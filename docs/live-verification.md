# Read-only integration verification — 6 December 2026

## Implemented and checked locally

- Separate `#/live` workspace: WordPress authorization, summary, redacted orders, products, date filters, pagination, logout and source status.
- `npm test`: 39 tests passed (25 live protocol/client tests and 14 existing demo data tests).
- `npm run build`: TypeScript and Vite production build passed.
- PHP 8.3 syntax checks passed for both plugin source files.
- PHP protocol and bridge tests: 47 + 44 assertions passed. WordPress/database calls use test doubles; these are not production-runtime tests.
- Independent code review covered fixed-origin PKCE, single-use exchange, session binding, revocation, callback handling, React StrictMode and stale-response handling. Negative stock and mixed-currency disclosure findings were fixed with regression tests.
- Browser checked the disconnected workspace, entry and source labels. No console errors/warnings were observed. Mobile view had no document horizontal overflow.
- ZIP package contains only the two PHP source files and its README under `medical-sleep-bridge/`.

## Live verification gate

Plugin installation/activation and administrator consent are pending. No authenticated production read has been verified as of this record. Advertising, social, mail and Sheets integrations are not connected. Do not treat public demo credentials or synthetic figures as evidence of access.

After activation, verify protected endpoint denial without a bearer, successful PKCE exchange, CORS/no-store headers, source reconciliation for a bounded date range, pagination and actual revocation. Record outcomes without committing private records, tokens or account snapshots.
