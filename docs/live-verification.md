# Read-only integration verification — 6 December 2026

## Implemented and checked locally

- Separate `#/live` workspace: WordPress authorization, summary, redacted orders, products, date filters, pagination, logout, source status, and optional Meta/Google report views.
- `npm test`: 81 frontend tests passed in the owning frontend verification run, including Woo/live, Meta and Google contracts/UI and existing demo tests.
- `npm run build`: TypeScript and Vite production build passed.
- PHP 8.3 syntax checks passed for all four plugin PHP source files.
- Fresh final PHP protocol, bridge, Meta and Google tests: 50 + 72 + 68 + 96 assertions passed (286 total). The Google/Meta suites ran with OpenSSL enabled. WordPress/database/provider HTTP boundaries use test doubles; these are not production-runtime tests.
- Independent code review covered fixed-origin PKCE, single-use exchange, session binding, revocation, callback handling, React StrictMode and stale-response handling. Negative stock and mixed-currency disclosure findings were fixed with regression tests.
- Browser checked the disconnected workspace, entry and source labels. No console errors/warnings were observed. Mobile view had no document horizontal overflow.
- Version 0.3.0 ZIP contains only four PHP source files (main, protocol, Meta, Google) and its README under `medical-sleep-bridge/`; no tests, customer records or credentials are packaged.
- Google review covered direct service-account RS256 JWT without impersonation, encrypted customer/project-bound storage, genuine multipart-upload/size guards, fixed OAuth/Search endpoints, allowlisted GAQL, request/row limits, exact cost-micros conversion, signed conversion adjustments, and redacted provider errors. The positive real file-upload path still requires live verification.
- Google reporting requires an explicit new consent grant after its server connection is configured. Existing Woo/Meta-only tokens are denied Google access; adding a connection after an older consent screen was rendered does not expand that grant.
- The deployment workflow now lints and tests Google alongside the other PHP components. The unique Pages artifact name and matching deployment artifact reference are retained.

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

Google Ads passed the live checks recorded below. SEO code is ready for authorized installation and service-account access, but the dashboard SEO round trip is not yet verified. Meta's independent numerical reconciliation against Ads Manager remains pending. Social, TikTok, Snapchat, mail and Sheets data are not connected. Product variants, fulfillment tracking and financial settlement are outside this first slice. Do not treat public demo credentials or synthetic figures as evidence of access.

After activation, verify protected endpoint denial without a bearer, successful PKCE exchange, CORS/no-store headers, source reconciliation for a bounded date range, pagination and actual revocation. Record outcomes without committing private records, tokens or account snapshots.

For Meta, align the selected period and explicit 7-day-click/1-day-view conversion-date attribution before comparing with Ads Manager. For Google, align the account timezone, currency, ad-interaction date basis and configured conversion actions; conversions are not automatically purchases. Account-level totals remain separate from possibly truncated campaign rows. Billing figures, where available, must not be mislabeled as cash balance.

## Verified live — Meta Ads

The published frontend at commit `d468ed9` passed [deployment run 47578750320](https://github.com/trend50750/medical-sleep-control-center/actions/runs/47578750320). A fresh WordPress consent flow then loaded an authenticated Meta report for the expected Medical Sleep account.

- Account-level metrics and five actual campaign rows loaded in the public Pages live workspace.
- The custom date controls were retested after the input-event fix. The displayed and reported period changed to 30 November–5 December 2026.
- This establishes successful authorized report retrieval and working period selection. It does not yet establish that individual metric values match an independently configured Ads Manager report.
- No private amounts, account identifiers, tokens or live report snapshots were committed to the repository.

## Verified live — Google Ads

On the published Google integration, the administrator uploaded the service key into encrypted WordPress storage and granted the service account Read-only Google Ads access. A fresh dashboard grant loaded the expected account and 32 campaign rows. The custom date filter worked. For 1–6 December 2026, the source UI and dashboard agreed on conversions, ROAS and average CPC at the displayed precision; source spend was rounded to thousands, so an exact monetary comparison was not claimed. No private report snapshots are committed.

## SEO preparation — version 0.4.0

Ten report views cover Search Console totals, queries, pages, dates, countries and devices; GA4 Organic Search totals, landing pages and products; and published WordPress articles with editorial suggestions. Each view identifies its source, date basis, unavailable state, row coverage and measurement limitations. External queries are fixed to Google read-only reporting endpoints. The encrypted service key remains server-side. Existing bearer grants do not gain SEO access automatically.

Fresh automated checks: 118 frontend tests and production build passed; PHP protocol 50, bridge 80, Meta 68, Google 99 and SEO 30 assertions passed. SEO tests cover missing configuration, scopes, request bounds, hostname/channel filters, privacy-safe links, incompatible metrics, provider errors, missing rows and public-only article inventory. They do not prove live access. The unconnected Snap implementation remains an undeployed draft.

Rank Math was reauthorized on the correct Google account. Its Medical Sleep GA4 account/property/stream were saved; connection tests reported Search Console and Analytics connected, and Search Console showed the site with historical reports and verified ownership. The dashboard uses its own read-only service identity and needs separate authorization. No additional tracking script was installed.
