# Medical Sleep Read-only Bridge — 0.5.0

A WordPress plugin that permits a current WordPress administrator to read store and marketing reports through either the fixed ten-minute GitHub Pages pilot or a protected same-origin gateway on `dashboard.medicalsleep.com.sa`. It reads WooCommerce through its PHP APIs and configured Meta Ads, Google Ads, Search Console and GA4 reporting sources. It does not expose WordPress/provider credentials or change orders, products, payments, shipping, advertising, or customers.

This is a narrow live integration. Meta and Google reporting are optional and are not connected merely by installing this code: valid provider credentials, the correct account, and a successful live report must be verified for each source. Other advertising adapters, financial settlement, shipping events, background ingestion, and cross-platform attribution are not implemented.

Deployment verification through 0.4.0: WooCommerce, Meta Ads, Google Ads and all ten SEO/article views passed authenticated live reads. Independent Meta numerical reconciliation and GA4 landing/product row reconciliation remain pending. See `docs/live-verification.md` for exact evidence and limits; software installation alone does not establish a working connection.

Version 0.5.0 adds a separate administrator subdomain gateway using the existing WordPress login and a host-only Secure/HttpOnly cookie. Sessions expire after eight hours, after one hour of inactivity, or when their original WordPress session becomes invalid. The gateway exposes only allowlisted read reports, requires same-origin CSRF validation, binds the approved source configuration, and confirms server revocation on logout. It contains no second password database or browser bearer. See `server/subdomain/README.md` for deployment and runtime validation. The ten-minute Pages protocol documented below remains unchanged and is separate from production authentication.

Version 0.3.0 adds a scoped Google Ads reporting endpoint using a directly authorized service account, an encrypted server-side key uploaded through WordPress, and fixed read-only GAQL reports. The consent page includes Google only when its server connection is configured; the resulting grant must include `google_read: true`. Existing Woo/Meta bearers do not gain Google access automatically. Adding the connection requires a fresh consent flow before accessing Google data.

Version 0.2.0 adds a scoped Meta reporting endpoint and encrypted server-side credential settings. New authorization consent explicitly includes Meta reporting and sets `meta_read: true`. Existing Woo-only grants remain usable for WooCommerce but cannot access Meta; reconnecting requires the new consent screen.

Version 0.1.1 fixes Chromium blocking the post-consent redirect: authorization-page `form-action` allows only the site's own origin and the fixed dashboard origin, and post-consent/denial redirects explicitly use HTTP 303. Exact full return-URL validation, PKCE, capability checks, scope, and token lifetimes are unchanged.

## Fixed client and trust boundary

- Frontend origin: `https://trend50750.github.io`
- Exact return URL: `https://trend50750.github.io/medical-sleep-control-center/`
- Client ID: `medical-sleep-dashboard`
- REST namespace: `/wp-json/mscc/v1/`
- Current capability required: `manage_options`
- HTTPS required for granting and accessing private data.

CORS works at origin level, so it cannot distinguish repository paths on the same GitHub Pages origin. The authorization return URL is separately matched exactly. All JavaScript on the dashboard is trusted with the in-memory bearer; do not add untrusted scripts or inject unescaped external HTML. A dedicated dashboard subdomain provides a narrower browser origin when provisioned.

## Connection flow

1. The frontend generates a cryptographically random PKCE verifier, its S256 challenge, and a random state. Keep pending verifier/state for only the redirect round trip, with a five-minute maximum. Never embed keys in a build or repository.
2. Navigate the browser to:

   `/wp-admin/admin-post.php?action=mscc_authorize&client_id=medical-sleep-dashboard&redirect_uri=ENCODED_EXACT_RETURN_URL&code_challenge_method=S256&code_challenge=CHALLENGE&state=STATE`

3. WordPress requires its normal login session, `manage_options`, and an explicit POST consent with a WordPress nonce. Authorization does not depend on CORS or a nonce alone. The grant page denies framing, third-party resources, and referrer transmission.
4. A random code valid for 60 seconds is stored only as a SHA-256 hash, bound to the client, return URL, challenge, current user, login-session verifier, and password fingerprint. The return URL is the fixed URL plus `#/live?code=CODE&state=STATE`.
5. The frontend validates state, removes the callback fragment promptly, and sends JSON to `POST /token` with `code`, `code_verifier`, `client_id`, and `redirect_uri`. Use `credentials: 'omit'` for all cross-origin API calls.
6. The server validates PKCE and the current WordPress session and atomically deletes the valid code. Only the request that deletes one row can receive a bearer. The random bearer expires after 600 seconds, has no refresh token, and is stored as a hash on the server.
7. The frontend keeps the bearer in memory only and sends it in `Authorization: Bearer ...`. Never put it in URL parameters, localStorage, sessionStorage, logs, analytics, or exported files.

This is a deliberately fixed PKCE connection protocol, not a general-purpose OAuth provider.

## Revocation and access controls

Every private request checks the fixed origin, bearer expiry, `dashboard:read` scope, administrator capability, password fingerprint, and continuing presence/expiry of the original WordPress session. The Meta and Google routes additionally check the explicit `meta_read` and `google_read` grants respectively. Logging out of that WordPress session, destroying sessions, changing the password, or losing `manage_options` invalidates access. No global WordPress authentication hook is installed, so this bearer does not authenticate ordinary WordPress or WooCommerce write APIs.

The plugin supports the default `WP_User_Meta_Session_Tokens` store only and fails closed with other session-manager classes. It uses the SHA-256 session-verifier representation currently used by WordPress; this integration must be reviewed if WordPress changes that representation. No raw WordPress session token is stored or returned.

- `POST /revoke` invalidates the current bearer.
- WordPress **Tools → Medical Sleep Bridge → Revoke all dashboard connections** clears this plugin's grants and bearers with administrator capability, POST, and nonce checks.
- Deactivating the plugin clears all its grants and bearers. It does not modify store records.
- Auth requests and reads have modest rate limits. These transient counters are defensive throttles, not a replacement for the host's edge rate limiting.
- Responses use `Cache-Control: private, no-store`; CDN/page-cache rules must also exclude this namespace and the authorization page.

Outgoing HTTP destinations are limited to the fixed HTTPS Meta Graph, Google OAuth token, and Google Ads Search endpoints described below. There are no user-supplied endpoint URLs, proxy routes, raw SQL inputs, arbitrary metadata reads, or write routes for store data. Database queries use prepared arguments. CORS headers are overridden only for this namespace, leaving the rest of WordPress unchanged.

## API contract

Errors use WordPress's `{code, message, data: {status}}` envelope. Common statuses: 400 invalid input, 401 invalid/expired/revoked grant, 403 wrong origin or HTTPS failure, 429 throttle, 503 unavailable dependency/storage. All money values are decimal strings; unknown/incomplete aggregate values are `null`, never fabricated zeroes.

### `GET /health` — public

```json
{"service":"medical-sleep-read-only-bridge","schema_version":1,"read_only":true,"authorization_required":true}
```

No site totals, account details, customers, tokens, or dependency versions are returned.

### `POST /token` — fixed origin plus code and PKCE

```json
{"code":"ONE_TIME_CODE","code_verifier":"PKCE_VERIFIER","client_id":"medical-sleep-dashboard","redirect_uri":"https://trend50750.github.io/medical-sleep-control-center/"}
```

Response fields: `access_token`, `token_type: "Bearer"`, `expires_in: 600`, `scope: "dashboard:read"`, and `site: {url, name, timezone, currency}`.

### `GET /summary?from=YYYY-MM-DD&to=YYYY-MM-DD`

Dates are inclusive in the WordPress store timezone, with a maximum of 90 days. The cohort is submitted `shop_order` records **created** in that range; checkout drafts and refund records are excluded. The API reports their **current** status, including subsequent recorded refunds.

```json
{
  "schema_version": 1,
  "source": "woocommerce",
  "data_source": "WooCommerce",
  "refreshed_at": "UTC_ISO_TIMESTAMP",
  "currency": "SAR",
  "timezone": "STORE_TIMEZONE",
  "date_range": {"from":"YYYY-MM-DD","to":"YYYY-MM-DD","timezone":"STORE_TIMEZONE","basis":"order_created"},
  "coverage": {"complete":true,"orders_total":0,"orders_processed":0,"limit":2000,"orders_in_other_currencies":0},
  "metrics": {
    "orders_total": 0,
    "paid_orders_count": 0,
    "paid_order_value_including_tax_shipping": "0.00",
    "refunds_on_period_orders": "0.00",
    "paid_order_value_after_refunds": "0.00"
  },
  "status_counts": [{"status":"processing","label":"STATUS_LABEL","count":0}],
  "definitions": {"FIELD":"DEFINITION"}
}
```

The above is a schema example with synthetic empty values, not a store result.

Financial definitions:

- `paid_orders_count`: has a WooCommerce recorded paid date. This alone does not prove payment-gateway settlement or cash-on-delivery collection.
- `paid_order_value_including_tax_shipping`: original totals of those orders after discounts, including tax and shipping, **only in the displayed store currency**.
- `refunds_on_period_orders`: cumulative recorded refunds against the selected order cohort, including later refunds. This is **not** refund-date cash flow, and a manual WooCommerce refund record does not prove money was transferred.
- `paid_order_value_after_refunds`: original recorded-paid totals minus their recorded cumulative refunds, with tax and shipping still included. It is not accounting profit or bank settlement.
- Orders with other currencies are counted but excluded from monetary sums. The frontend must surface `orders_in_other_currencies` when nonzero.
- `completed` is a WooCommerce fulfillment status; do not rename it to courier-confirmed delivery.

The scan is bounded to at most 2,000 orders, in 100-order batches, with an eight-second between-batch deadline. Larger ranges skip monetary scanning. A changed cohort size, duplicate during paging, or deadline marks the response incomplete. Then all paid-count and monetary metrics are `null`; order/status counts remain individual count-query results. The UI should request a narrower date range. The request is not a transactional snapshot, and concurrent order changes can affect counts.

### `GET /orders?from=...&to=...&page=1&page_size=25`

Same common metadata and date range as summary. Additional fields:

```json
{
  "orders": [{"id":1,"number":"1","status":"processing","created_at":"ISO_TIMESTAMP_OR_NULL","paid_at":null,"currency":"SAR","total":"0.00","refund_total":"0.00","payment_method_title":"METHOD_TITLE","item_count":1}],
  "pagination": {"page":1,"page_size":25,"total":0,"total_pages":0}
}
```

Page size is 1–25; page is 1–10,000. No customer name, email, phone, address, order key, notes, or metadata are returned. Values above are placeholders only.

### `GET /products?page=1&page_size=25`

Common metadata without a date range. Returns **published parent products**, not variations:

```json
{
  "products": [{"id":1,"name":"PRODUCT_NAME","sku":"SKU","type":"simple","status":"publish","price":"0.00","stock_status":"instock","stock_quantity":null,"permalink":"PRODUCT_URL"}],
  "pagination": {"page":1,"page_size":25,"total":0,"total_pages":0}
}
```

`stock_quantity` can be negative with backorders and can be null if stock is not managed. A variable parent's stock does not represent stock for each variation. An empty price means WooCommerce has no current price; it must not be rendered as zero.

### `POST /revoke`

Bearer required; no body required. Returns `{"revoked":true}`.

### `GET /meta/summary?from=YYYY-MM-DD&to=YYYY-MM-DD`

Requires the normal valid dashboard bearer **and** `meta_read: true` from the current explicit consent. A pre-0.2.0 bearer receives 403 and must reconnect; the frontend must not treat that response as permission to broaden its access.

Configure a single account ID and a Meta token with `ads_read` in **Tools → Medical Sleep Bridge**. Saving/removing requires HTTPS, administrator capability, POST, and a WordPress nonce. The plugin does not mint or refresh Meta tokens and does not implement a durable OAuth connection. A short-lived token expires according to Meta and must then be replaced. Do not claim that stored credentials represent a verified connection until an authenticated live report succeeds for the expected account.

Credentials use AES-256-GCM with a random 12-byte nonce, an account-bound authentication tag, and a key derived from the WordPress authentication salts. The encrypted option is not autoloaded. Plaintext is used only server-side for the outgoing Authorization header; it is never rendered back in settings, returned through the dashboard API, placed in a provider URL, or intentionally logged. Rotating WordPress salts invalidates this stored connection and requires entering the credential again. Encryption protects the stored database record, not a fully compromised WordPress host.

Removing the Meta connection deletes this server's encrypted credential; revoking the provider token itself must be done in Meta. Deactivating the plugin revokes dashboard grants and bearers but retains the encrypted Meta setting for a later controlled reactivation. It cannot be read through a disabled plugin.

Requests use only `GET https://graph.facebook.com/v27.0/act_VALIDATED_ID` or its `/insights` edge, with redirects disabled, TLS verification enabled, at most four seconds per request, a shared 15-second deadline, at most eight requests, and a one-MiB response limit. Campaign pagination is capped at five pages of 100 rows. Provider `paging.next` URLs are never followed; only a validated cursor is sent back to the fixed endpoint. Raw provider errors and transport diagnostics are replaced with generic status reasons.

The response includes `connection`, `date_range`, `account`, `coverage`, `metrics`, `campaigns`, and `attribution`. Missing connection or provider failures return explicit unavailable states and null metrics, never fabricated zeroes. `coverage.complete` covers campaign rows; `coverage.metrics_complete` independently covers the account-level total. Partial campaign lists must not be described as all campaigns, and campaign reach must not be summed to invent account reach.

Financial semantics:

- Period spend comes from Insights, in account-currency major units as a decimal string.
- Purchase count and value use only `omni_purchase`, with explicit `7d_click` plus `1d_view` attribution and conversion-date reporting. Overlapping purchase aliases are not added. Missing canonical values are null, not zero. These figures are Meta-attributed outcomes, not verified WooCommerce sales or profit.
- `balance_minor` is the reported bill amount due, not available prepaid cash.
- `amount_spent_minor` is the account's spending-limit basis (or total without a cap), not the selected period's spend.
- `spend_cap_minor` is an account spending limit; zero means no cap, not zero available funds.
- Billing fields use Meta account-currency minor units and are optional. Unavailable billing must not hide otherwise valid campaign results or be displayed as a zero balance.
- Account reporting dates use Meta's reported account timezone. Compare with Ads Manager only after aligning dates, attribution windows, conversion-date reporting, and currency; Ads Manager's defaults can differ.

The implemented provider scope is read-only use. Administrators should supply a minimally scoped `ads_read` token; this plugin does not independently inspect all scopes attached to an externally created token.

### `GET /google/summary?from=YYYY-MM-DD&to=YYYY-MM-DD`

Requires the normal current dashboard bearer and explicit `google_read: true` consent. Older or Woo/Meta-only bearers receive 403 and must reconnect after Google has been configured. Dates are validated before any network request and are limited to 90 inclusive calendar days. Reports use the Google Ads account timezone.

In **Tools → Medical Sleep Bridge**, enter the Google Ads customer ID, the expected Google Cloud project ID, and upload the service-account JSON file. This is a file-only multipart upload: a genuine PHP upload is required, the server checks its actual size, and reads at most 32 KiB plus one byte. The file is not published or moved into WordPress media. Only whitelisted service-account fields are retained.

The service account must belong to the expected Cloud project and must be added directly to the intended Google Ads account with **Read-only** access. The project must have the Ads API enabled and an appropriate production access level. No Cloud administrator role, domain-wide delegation, or user impersonation is needed for this flow. The current [Google Ads access-level documentation](https://developers.google.com/google-ads/api/docs/api-policy/access-levels) describes project-based access after the September 2026 retirement of developer tokens; this connector sends no developer token or manager login header. It supports direct account access, not manager-account routing.

Storage uses a non-autoloaded AES-256-GCM encrypted option, with a random nonce and authenticated data bound to the customer and project. The key derives from WordPress salts. Salt rotation requires uploading the key again. The settings page never reads the stored private key back to the browser. Removing the connection deletes the local encrypted record; revoke the service-account key in Google Cloud to invalidate the credential itself. Deactivation revokes dashboard grants while retaining encrypted connection settings.

For each report request, the server signs an RS256 JWT with a five-minute lifetime, the `adwords` scope, a fixed audience of `https://oauth2.googleapis.com/token`, and **no `sub` claim**. It exchanges the assertion for an access token held only for the current request. The private key is never sent to Google or the dashboard; the assertion and provider bearer are never returned to the dashboard, stored in options/transients, or intentionally logged. The broad provider OAuth scope does not itself guarantee read-only access: the service account's Google Ads role must remain Read-only.

The only data endpoint is `POST https://googleads.googleapis.com/v26/customers/VALIDATED_ID/googleAds:search`. Request bodies contain one of three fixed SELECT queries for account metadata, account totals, or campaign metrics. No mutate method, custom GAQL, arbitrary URL, user-provided SQL, or manager impersonation is exposed. HTTP redirects are disabled, TLS is verified, and each request has a maximum four-second timeout within a shared 15-second report deadline. The report has at most eight network requests, five campaign pages, 2,000 retained campaigns, and a four-MiB provider response bound (32 KiB for OAuth). Google Search's 10,000-row pages are additionally constrained by retained-row and byte limits. Page tokens are validated and used only as request-body data on the same fixed endpoint.

The response has `source: "google_ads"`, `connection`, `date_range`, `account`, `coverage`, `metrics`, `campaigns`, and `attribution`. `coverage.complete` describes campaign rows; `coverage.metrics_complete` independently describes account totals. Incomplete or failed pages must not be treated as a complete campaign list. Missing metrics remain null; unconfigured or unavailable connections never return demo or fabricated zero values. Provider errors are reduced to non-sensitive reasons such as `permission_required`, `reauthorization_required`, or `rate_limited`.

Financial contract:

- `cost_micros` is retained as a decimal integer string and divided by one million using string operations to produce the exact six-decimal `spend` value in the account currency.
- `conversions` and `conversions_value` are Google Ads conversion metrics and may include non-purchase goals. They preserve signed adjustments and fractional values; they are not labeled purchases or WooCommerce revenue.
- Conversion values follow the account's conversion-action and attribution settings and are reported by ad-interaction date. `all_conversions` is not added to them.
- Account totals come from an independent account query, not a sum of a possibly truncated campaign list. Customer ID and currency must match the verified account context for each row.
- This endpoint does not provide account cash balance, debt, invoice settlement, or a payment reconciliation.

Before claiming a live connection, verify a genuine multipart upload, the intended service account and Read-only Ads role, correct approved project, authenticated report, and matching account/date/currency figures in Google Ads. Synthetic tests do not establish production access.

## Installation and live verification

1. Review the plugin package and take the normal site backup before activation. Package the `medical-sleep-bridge` directory with the PHP entry point at its root; development tests do not need to be deployed.
2. Install/activate through the authorized WordPress administrator flow. Activation creates only the plugin's credential table. Confirm WordPress identifies HTTPS correctly behind the hosting proxy; never weaken HTTPS checks to work around host configuration.
3. Confirm public health returns only the documented fields and an unauthenticated private request returns 401/403 with no metrics.
4. Connect from the exact dashboard. Compare a short date range with WooCommerce using the same store timezone and the definitions above. Check actual response CORS and cache headers.
5. Verify expired/replayed codes, expired bearer, WordPress logout, and explicit revoke fail closed. Verify the token cannot read ordinary WooCommerce routes or write an order.
6. Verify pagination, a recorded refund, and stock values. Confirm no real customer details appear in browser storage, exports, logs, repository, or API response.

The production WordPress/PHP/MySQL integration and concurrent exchange behavior require this live verification. Existing security/cache plugins or authorization middleware can intercept the custom namespace and must be checked on that site.

## Local tests

```text
php -l medical-sleep-bridge.php
php -l includes/class-mscc-protocol.php
php -l includes/class-mscc-meta.php
php -l includes/class-mscc-google.php
php tests/protocol-test.php
php tests/bridge-test.php
php tests/meta-test.php
php tests/google-test.php
```

The protocol tests use the RFC 7636 reference vector and test origin/redirect validation, PKCE downgrade rejection, strict bearer parsing, timezone/DST boundaries, maximum ranges, pagination, and exact minor-unit calculations. The bridge tests exercise grants, replay, session/password/capability revocation, expiry, storage hashes, method restrictions, sanitized fields, refund arithmetic, multi-currency exclusions, and incomplete summaries using deterministic WordPress/WooCommerce/database boundary doubles. They do not replace real WordPress or MySQL concurrency tests.

The Meta tests use only synthetic credentials and WordPress/HTTP boundary doubles. They cover encryption and tamper rejection, admin/nonce/HTTPS guards, no credential readback, fixed-host/header-only requests, bounds and pagination, redacted provider errors, missing/duplicate/mismatched financial data, and separately complete account totals. PHP OpenSSL with AES-256-GCM is required for this suite and for saving provider credentials. These tests do not establish that a real Meta account is connected.

The Google tests generate a synthetic RSA key and verify JWT signatures, no impersonation, encrypted storage and tamper rejection, genuine-upload/size guard failures, administrator/nonce/HTTPS guards, fixed OAuth/Search endpoints and GAQL, exact micros conversion, signed conversions, bounded pagination, and redacted errors. A successful real multipart upload and actual Google Ads authorization remain separate live acceptance checks. OpenSSL with RSA and AES-256-GCM is required.

## SEO reporting (0.4.0)

Adds protected GET endpoints /seo/search, /seo/analytics and /seo/articles. Configure the verified Medical Sleep Search Console property and GA4 property ID in the Bridge settings. Enable Search Console API and Google Analytics Data API for the service project, and grant that service identity Restricted Search Console access and GA4 Viewer access, with revenue permitted. The existing encrypted Google service credential signs fixed webmasters.readonly and analytics.readonly scopes. No write or tracking-installation endpoints are included.

A new dashboard consent must contain seo_read. Older tokens are denied these routes. Search reports use final web-search data in Pacific time and show at most 100 rows; anonymous queries and provider internal limits mean tables need not sum to the property total. GA4 filters sessionDefaultChannelGroup=Organic Search and the exact store hostnames; item reporting checks compatibility first and discloses thresholds. Published article inventory is current, independent of the performance date filter, paginated 25 at a time, without authors or full article bodies. Editorial suggestions are not a search ranking score. Run php tests/seo-test.php in addition to the existing suites.

Definitions: https://developers.google.com/analytics/devguides/reporting/data/v1/api-schema and https://developers.google.com/webmaster-tools/v1/searchanalytics/query
