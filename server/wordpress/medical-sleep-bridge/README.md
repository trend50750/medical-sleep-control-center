# Medical Sleep Read-only Bridge — 0.1.0

A small WordPress plugin that permits a current WordPress administrator to connect the fixed Medical Sleep GitHub Pages dashboard for ten minutes. It reads WooCommerce using its PHP APIs; it does not create WooCommerce keys, expose WordPress credentials, use arbitrary upstream URLs, or change orders, products, payments, shipping, advertising, or customers.

This is a narrow first live connection. Advertising adapters, financial settlement, shipping events, background ingestion, and cross-platform attribution are not implemented.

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

Every private request checks the fixed origin, bearer expiry, `dashboard:read` scope, administrator capability, password fingerprint, and continuing presence/expiry of the original WordPress session. Logging out of that WordPress session, destroying sessions, changing the password, or losing `manage_options` invalidates access. No global WordPress authentication hook is installed, so this bearer does not authenticate ordinary WordPress or WooCommerce write APIs.

The plugin supports the default `WP_User_Meta_Session_Tokens` store only and fails closed with other session-manager classes. It uses the SHA-256 session-verifier representation currently used by WordPress; this integration must be reviewed if WordPress changes that representation. No raw WordPress session token is stored or returned.

- `POST /revoke` invalidates the current bearer.
- WordPress **Tools → Medical Sleep Bridge → Revoke all dashboard connections** clears this plugin's grants and bearers with administrator capability, POST, and nonce checks.
- Deactivating the plugin clears all its grants and bearers. It does not modify store records.
- Auth requests and reads have modest rate limits. These transient counters are defensive throttles, not a replacement for the host's edge rate limiting.
- Responses use `Cache-Control: private, no-store`; CDN/page-cache rules must also exclude this namespace and the authorization page.

There are no outgoing HTTP requests, user-supplied endpoint URLs, proxy routes, raw SQL inputs, arbitrary metadata reads, or write routes for store data. Database queries use prepared arguments. CORS headers are overridden only for this namespace, leaving the rest of WordPress unchanged.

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
php tests/protocol-test.php
php tests/bridge-test.php
```

The protocol tests use the RFC 7636 reference vector and test origin/redirect validation, PKCE downgrade rejection, strict bearer parsing, timezone/DST boundaries, maximum ranges, pagination, and exact minor-unit calculations. The bridge tests exercise grants, replay, session/password/capability revocation, expiry, storage hashes, method restrictions, sanitized fields, refund arithmetic, multi-currency exclusions, and incomplete summaries using deterministic WordPress/WooCommerce/database boundary doubles. They do not replace real WordPress or MySQL concurrency tests.
