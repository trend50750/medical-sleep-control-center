# Read-only integration verification — 6 December 2026

## Administrator subdomain 0.5.0 — live login, session continuity, logout and report reads verified

The 0.5.0 WordPress bridge replacement and all gateway root files are installed on `https://dashboard.medicalsleep.com.sa`, with Hostinger document root `public_html/dashboard` and the existing sibling `public_html/wp-load.php`. The previous default subdomain file and the deployment ZIP were moved outside the public web root; the ZIP's former public URL returned HTTP 404.

Version 0.5.0 separates a protected production entry from the Pages demo and pilot. It uses the existing WordPress administrator login with a server-side, one-use PKCE/state exchange and a Secure/HttpOnly/SameSite=Lax host-only cookie. Sessions are capped at eight hours, one hour of inactivity and the original WordPress session expiration. Password, role and WordPress-session invalidation remain effective. Source configurations are bound to their individual grants. Reports are allowlisted, read-only, CSRF-protected and private/no-store; logout requires a confirmed database revocation.

- Both production and Pages builds passed. All 144 frontend tests passed, including 26 cookie lifecycle tests. The production bundle excludes demo credentials, demo data/App, preview-return links, Pages origin and browser PKCE credentials.
- PHP syntax checks passed. Protocol 50, bridge 80, Meta 68, Google 99, SEO 30 and dashboard 63 assertions passed (390 total). Database and WordPress boundaries use doubles.
- Independent security review found a logout availability gap after local expiry or source denial. The fix retains only an in-memory logout credential while blocking all report reads, exposes explicit logout, and permits retries after a failed revocation. Focused tests passed and the fix was re-reviewed.
- The locally served production UI rendered its disconnected/error state without private or demo values, and no console warnings/errors were observed. A static preview has no PHP API and does not verify real login.
- The initial reviewed bridge ZIP contains seven source/documentation files, SHA-256 `de40dc53a3479ca529632006d5f96a85c52817bfd7f88b3df2ad25203dd2424b`. The initial subdomain ZIP contains the protected build and four gateway files, SHA-256 `10f596725ae75072555edf2ada88bcceabcd6da3241331a372d2b7da2c5dbba1`. Neither contains provider credentials, private report snapshots or test data.

### Observed Hostinger runtime — 6 December 2026

- Anonymous HTTPS access to the root returned HTTP 200 with the branded login page and `no-store`; `api.php?route=session` returned HTTP 401 with `no-store`. Direct requests for `app.html` and `bootstrap.php` returned HTTP 403. The gateway API under the main site's `/dashboard/` path also returned HTTP 403.
- The existing WordPress administrator login and consent completed at 19:15:50 UTC, returning to the clean dashboard root URL. Browser developer tools confirmed `__Host-mscc-session` on the dashboard host, path `/`, with HttpOnly, Secure and SameSite=Lax. A refresh at or after 19:33 UTC retained the same session cookie and loaded the authenticated WooCommerce summary, verifying continuity beyond the former ten-minute pilot limit.
- Authenticated reads succeeded for the WooCommerce summary, Meta campaigns, Google Ads campaigns, Search Console summary, GA4 organic reporting and WordPress articles. These are verified source reads, not additional numerical reconciliations.
- Explicit logout displayed success. A full reload then returned the server's branded login page, confirming that the protected workspace was no longer available through that browser session.
- The font fix was deployed: all nine assets in its manifest returned HTTP 200 and matched their expected SHA-256 hashes, with CSP `font-src 'self'` unchanged. The replacement `app.html` was placed in the protected subdomain root; the old HTML backup and font-fix ZIP were moved outside the public web root, and the ZIP's former public URL returned HTTP 404. The initial package hashes above remain historical records of the original deployment.
- A fresh administrator login after the font deployment succeeded and rendered the updated production UI with the actual WooCommerce summary. DevTools Console was empty at default levels, with no errors or warnings observed. A generic DevTools Issues badge remained; this is not a claim of zero DevTools issues.

The one-hour idle and eight-hour absolute expiry boundaries were not waited out in this live test. A separate API response after logout was not recorded; the post-logout server login page was observed. These checks do not establish purchase-event receipt in GA4 reports.

## Purchase receipt follow-up and remaining providers

A fresh same-day GA4 Exploration filtered the two prior controlled test transaction identifiers. It confirmed one ecommerce purchase for the Preview test; the later outside-Preview transaction did not appear. The property has one Internal Traffic filter in Testing state and no active Developer Traffic exclusion in the inspected filter table. These observations do not establish why the second event was absent. No old order was replayed or processed-order flag cleared.

### New controlled checkout outside Preview — collection and refresh behavior verified

- A new zero-value test checkout produced one GA4 `purchase` request to the intended Medical Sleep destination. Its transaction identifier matched the new order, its value was zero with SAR currency, and collection returned HTTP 204. `page_location` contained neither query parameters nor a fragment.
- The preserved DevTools Network log covered the first load and one thank-you-page refresh, growing from 344 to 671 requests. It contained exactly one purchase request across both loads; no second purchase appeared after the refresh. This verifies the observed test path, not every payment or delayed-return path.
- The purchase carried consent code `gcs=G100`; a later `user_engagement` request carried `gcs=G111`. The purchase had not appeared in GA4 Realtime during the follow-up checks. HTTP 204 and the consent transition do not by themselves establish processed GA4 report receipt or prove the cause of the missing Realtime entry.
- WordPress confirmed that the test product was moved to Trash, and its former public URL independently returned HTTP 404. The test order was changed from Processing to Cancelled, saved and verified, then moved to Trash with WordPress confirmation. Brave Shields were restored to Up, and the original Adblock Only mode was preserved.

### Later Preview consent tests — purchase candidate not ready for production

The consent-aware purchase-buffer candidate was imported into a draft GTM workspace and tested in Preview. Its changes remain unpublished. These later tests do not supersede the earlier isolated collection/DebugView successes or establish reliable purchase tracking.

- Before data-layer consolidation, a preserved initial Network log showed a receipt-page `page_view` with `gcs=G1--` and HTTP 204, followed by `TimeOnPage` with `gcs=G111`. No purchase request appeared during the several-minute observation interval. The observer and capture buffer reported success and the consent table displayed default Denied and update Granted, but no `mscc_purchase_ready` event appeared.
- PixelYourSite was then saved to Disable transformation/use `dataLayer`, and LiteSpeed Cache was purged. Independent anonymous public-source verification confirmed the single data-layer setting, with the consent defaults and destination configuration unchanged. This live configuration change is separate from the unpublished GTM candidate.
- A fresh checkout after consolidation showed product `page_view` and `view_item`, and checkout `page_view` and `begin_checkout`, with `gcs=G111` and HTTP 204. Add-to-cart collection was not observed and is not verified by this test.
- On the new receipt page, Consent Initialization already showed current Granted, with default Denied and update Granted. The observer therefore encountered an already-granted state. Two purchase-buffer invocations reported Failed and Succeeded respectively, but no ready event followed and no purchase request appeared in the preserved observation interval. The first rejected event's producer was not independently established; it must not be attributed to a specific plugin.
- The candidate intentionally fails closed when it cannot establish an explicit consent grant. These observations expose a late-observer path that still needs a supported consent receipt or equivalent correction, independent review and a fresh end-to-end test. Data-layer consolidation alone did not produce a verified purchase. No test transaction was replayed.
- WordPress confirmed that the restored test product was moved to Trash. Both later test orders were saved from Processing to Cancelled, with status notes verified, then individually moved to Trash with confirmation. Brave Shields were restored Up with the original Adblock Only setting.
- Tag Assistant was stopped and explicitly reported that the browser was not actively debugging any domains. Preview popups and DevTools were closed; retained Tag Assistant history is not an active debugging session.

The latest inspected public Google-tag runtime advertises enabled automatic-event and user-provided-data collection flags, despite the earlier disabled settings recorded in the historical test below. The effective settings need a fresh source-UI review. This configuration finding does not prove that a contact-data payload was transmitted; no such payload capture is claimed here. Do not describe those capabilities as currently disabled.

TikTok's developer profile was rejected because the country did not match the brand's operation. The country was corrected to Saudi Arabia and resubmitted; the provider UI confirmed the profile is under review. This is not an approved app or a live report connection. Snapchat remains an unconnected draft. Candidate content and operational Sheets were identified, but no service-account grants or ingestion were activated; the older operational workbook must not be added to WooCommerce revenue without explicit reconciliation.

## Local verification — 0.3.0 baseline

- Separate `#/live` workspace: WordPress authorization, summary, redacted orders, products, date filters, pagination, logout, source status, and optional Meta/Google report views.
- `npm test`: 81 frontend tests passed in the owning frontend verification run, including Woo/live, Meta and Google contracts/UI and existing demo tests.
- `npm run build`: TypeScript and Vite production build passed.
- PHP 8.3 syntax checks passed for all four plugin PHP source files.
- At the 0.3.0 baseline, PHP protocol, bridge, Meta and Google tests passed 50 + 72 + 68 + 96 assertions (286 total). The Google/Meta suites ran with OpenSSL enabled. WordPress/database/provider HTTP boundaries use test doubles; these are not production-runtime tests. The 0.4.0 results are recorded below.
- Independent code review covered fixed-origin PKCE, single-use exchange, session binding, revocation, callback handling, React StrictMode and stale-response handling. Negative stock and mixed-currency disclosure findings were fixed with regression tests.
- Browser checked the disconnected workspace, entry and source labels. No console errors/warnings were observed. Mobile view had no document horizontal overflow.
- Version 0.3.0 ZIP contains only four PHP source files (main, protocol, Meta, Google) and its README under `medical-sleep-bridge/`; no tests, customer records or credentials are packaged.
- Google review covered direct service-account RS256 JWT without impersonation, encrypted customer/project-bound storage, genuine multipart-upload/size guards, fixed OAuth/Search endpoints, allowlisted GAQL, request/row limits, exact cost-micros conversion, signed conversion adjustments, and redacted provider errors. The subsequent successful live credential upload is recorded in the Google Ads section below.
- Google reporting requires an explicit new consent grant after its server connection is configured. Existing Woo/Meta-only tokens are denied Google access; adding a connection after an older consent screen was rendered does not expand that grant.
- The 0.3.0 deployment workflow linted and tested Google alongside the other PHP components. The unique Pages artifact name and matching deployment artifact reference are retained; 0.4.0 adds the SEO checks.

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

Google Ads and the ten SEO/article views passed the authenticated live reads recorded below. Search Console and all six GA4 organic totals were independently reconciled against their source UIs for a bounded period at the displayed precision. GA4 landing-page/product row reconciliation and Meta's independent numerical reconciliation against Ads Manager remain pending. The earlier Preview test reached GA4 DebugView; the outside-Preview test above confirmed one successful collection request and no repeat on refresh, while its GA4 report visibility remains unverified. Publication of the historical GTM version is confirmed, but the later consent-aware candidate remains an unpublished draft and is not production-ready. Its late-observer path, a successful new purchase collection/receipt test, and effective automatic-event/user-provided-data settings remain pending. Test cleanup is complete and Brave's original site protection is restored. The historical transaction-identifier diagnostics must not be described as resolved by matching report totals. Social, TikTok, Snapchat, mail and Sheets data are not connected. Product variants, fulfillment tracking and financial settlement are outside this first slice. Do not treat public demo credentials or synthetic figures as evidence of access.

For future deployments, repeat protected endpoint denial without a bearer, successful PKCE exchange, CORS/no-store headers, source reconciliation for a bounded date range, pagination and actual revocation. Record outcomes without committing private records, tokens or account snapshots.

For Meta, align the selected period and explicit 7-day-click/1-day-view conversion-date attribution before comparing with Ads Manager. For Google, align the account timezone, currency, ad-interaction date basis and configured conversion actions; conversions are not automatically purchases. Account-level totals remain separate from possibly truncated campaign rows. Billing figures, where available, must not be mislabeled as cash balance.

## Verified live — Meta Ads

The published frontend at commit `d468ed9` passed [deployment run 47578750320](https://github.com/trend50750/medical-sleep-control-center/actions/runs/47578750320). A fresh WordPress consent flow then loaded an authenticated Meta report for the expected Medical Sleep account.

- Account-level metrics and five actual campaign rows loaded in the public Pages live workspace.
- The custom date controls were retested after the input-event fix. The displayed and reported period changed to 30 November–5 December 2026.
- This establishes successful authorized report retrieval and working period selection. It does not yet establish that individual metric values match an independently configured Ads Manager report.
- No private amounts, account identifiers, tokens or live report snapshots were committed to the repository.

## Verified live — Google Ads

On the published Google integration, the administrator uploaded the service key into encrypted WordPress storage and granted the service account Read-only Google Ads access. A fresh dashboard grant loaded the expected account and 32 campaign rows. The custom date filter worked. For 1–6 December 2026, the source UI and dashboard agreed on conversions, ROAS and average CPC at the displayed precision; source spend was rounded to thousands, so an exact monetary comparison was not claimed. No private report snapshots are committed.

## Verified live — SEO and published articles (0.4.0)

Ten report views cover Search Console totals, queries, pages, dates, countries and devices; GA4 Organic Search totals, landing pages and products; and published WordPress articles with editorial suggestions. Each view identifies its source, date basis, unavailable state, row coverage and measurement limitations. External queries are fixed to Google read-only reporting endpoints. The encrypted service key remains server-side. Existing bearer grants do not gain SEO access automatically.

Automated checks for 0.4.0: 118 frontend tests and the production build passed; PHP protocol 50, bridge 80, Meta 68, Google 99 and SEO 30 assertions passed. SEO tests cover missing configuration, scopes, request bounds, hostname/channel filters, privacy-safe links, incompatible metrics, provider errors, missing rows and public-only article inventory. These tests are separate from the live checks below. The unconnected Snap implementation remains an undeployed draft.

The frontend at commit `627bb5b1b138c638705564556572e54a9392a73a` passed [deployment run 47582833394](https://github.com/trend50750/medical-sleep-control-center/actions/runs/47582833394). WordPress successfully replaced the installed 0.3.0 bridge with 0.4.0, preserving the existing encrypted Google service credential.

- The reporting service account's Restricted Search Console access and GA4 Viewer access were saved and confirmed in their respective user lists. The Search Console API and Google Analytics Data API were enabled for the service project.
- A fresh WordPress consent screen explicitly included SEO and published articles. PKCE authorization returned to the published Pages frontend and loaded authenticated SEO reports.
- All ten report views returned actual data: the six Search Console views, the three GA4 Organic Search views, and the published WordPress article inventory.
- The custom 1–3 December 2026 period propagated to the Search Console report. Its totals agreed with the independent Search Console UI at that UI's displayed precision, and the first two query rows agreed exactly on clicks and impressions. No private metric values or query snapshots are recorded here.
- GA4 organic totals, landing pages and product reports loaded successfully with source currency, timezone and measurement limitations. An independent GA4 Exploration of the Medical Sleep property for 1–3 December 2026 used Session default channel group and Hostname dimensions. The Organic Search row for the exact `medicalsleep.com.sa` hostname matched all six dashboard totals at the displayed precision: sessions, total users, engaged sessions, engagement rate, ecommerce purchases and purchase revenue in SAR. No private values or report snapshots are recorded here. Landing-page and product-row numerical reconciliation remains pending.
- Article pagination returned 25 published articles on page one and 22 on page two, for 47 total. The next-page control was disabled on the final page. Article inventory correctly remained independent of the performance date filter.
- Automatic expiration of the live 600-second session was observed: the SEO reports cleared, the workspace displayed its disconnected state and the session-expiry alert, and no browser console errors or warnings were observed.
- The 0.4.0 ZIP contains six files under `medical-sleep-bridge/`: the main plugin, protocol, Meta, Google and SEO PHP files, plus README. It contains no tests, credentials or live report snapshots. SHA-256: `964c0c9fe426878e623790b5e9d17084370b87861908f6922191f5f982918cd3`.

Rank Math was reauthorized on the correct Google account. Its Medical Sleep GA4 account/property/stream were saved; connection tests reported Search Console and Analytics connected, and Search Console showed the site with historical reports and verified ownership. The dashboard's separate read-only service identity was then authorized and tested as described above. No additional tracking script was installed by the bridge or Rank Math during this connection work. The separate purchase-tracking work below must not be attributed to the SEO reporting integration.

## Historical purchase-tracking publication — one controlled test passed

An independent GA4 Exploration confirmed purchase events during the recent two-day period. A 28-day exploration confirmed historical transaction identifiers repeated on different dates; the seven-day exploration showed no duplicate transaction identifiers. These observations describe the inspected report windows and do not establish that tracking is fully reliable or that the historical duplication cause has been corrected. Private purchase counts, transaction identifiers and amounts are not recorded here.

The investigation found that Site Kit used a different GA4 destination and that purchase-event producers overlapped. The initial controlled test showed duplicate GTM purchase events. Site Kit's OAuth flow subsequently completed, including the explicitly approved AdSense read scope. Its incorrect Analytics connection was disconnected and reconnected to the correct Medical Sleep property. The Analytics snippet and plugin conversion tracking were saved as off, while Search Console remained connected.

During this earlier setup, PixelYourSite's native GA4 purchase tracking and GTM data-layer purchase output were saved as off. GTM4WP's order guard was enabled with a 30-minute order-age limit; historical processed-order flags were not changed. GTM added a GA4 purchase event and an initialization tag with `send_page_view=false`. The purchase tag's `page_location` was restricted to `https://{{Page Hostname}}{{Page Path}}`, excluding the query string and fragment. All six automatic event-detection settings and user-provided-data capabilities were saved as disabled at that time. These are historical configuration observations: the later public-runtime flags and pending effective-settings review are recorded above.

A fresh, user-authorized zero-value checkout using a private virtual test product succeeded. GA4 DebugView received the matching transaction identifier, zero value, SAR currency and item payload. GTM Preview showed the purchase tag and Google Ads conversion tag each firing once. Refreshing the thank-you page produced no additional purchase request in the inspected network log, and the GA4 purchase count remained one for this controlled test. These observations validate this specific test path; they do not establish every payment-provider or delayed-return path, or retroactively repair historical data.

The test also confirmed that Brave blocked `analytics.google.com/g/collect`. With the user's approved temporary exception limited to the store, collection requests succeeded with HTTP 204. Brave's original per-site Shields-up setting was subsequently restored and confirmed in a freshly opened Shields panel. The original Adblock Only mode was unchanged.

GTM version 13 was published and its UI displayed Live and Latest with eight tags. The first publication attempt encountered a validation conflict; changing the new initialization tag to the legacy Google Tag type resolved it, while the existing Google Ads tag was retained. An independent public check received HTTP 200 for the production container and confirmed version 13 and eight tags, GA4 initialization with `send_page_view=false`, purchase ecommerce data read from the data layer, a purchase `page_location` without the query string, and retention of the existing Google Ads tag.

Tag Assistant was explicitly stopped and showed no active domains. A later zero-value checkout outside Preview succeeded, but its initial network capture was truncated and supplied no usable purchase-event evidence; receipt of that checkout's purchase event is not claimed. On a fresh reload, no purchase request appeared in the observed network sample, which was also marked truncated. The page DOM contained no GTM4WP purchase script. These reload observations are limited by the capture buffer; the earlier actual GA4 DebugView receipt and Preview refresh test remain the strongest runtime evidence.

WordPress confirmed that the private test product was moved to Trash. An independent anonymous GET of its former URL returned HTTP 404 with no purchase form. All three zero-total test orders were individually checked to contain the test product and a zero total, then saved as Cancelled. Each status change was confirmed before moving that order to Trash, and each move was confirmed by WordPress. This completes test-data cleanup; the temporary Brave exception was also removed as recorded above. No private account, property, transaction, order or product identifiers, live business amounts, or report snapshots are recorded here.
