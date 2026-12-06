# Medical Sleep administrator subdomain

Deploy only to the confirmed `public_html/dashboard` directory for `https://dashboard.medicalsleep.com.sa`. These PHP entry points load the existing WordPress installation from the fixed sibling path `../wp-load.php`; they do not create a second store or password database.

The corresponding WordPress bridge must be version 0.5.0. Preserve its existing encrypted provider connections. The GitHub Pages PKCE pilot remains a separate ten-minute, fixed-origin flow.

Package contents:

- `index.php`, `api.php`, `bootstrap.php` and `.htaccess` from this directory.
- The production Vite HTML renamed to `app.html`, and its generated `assets/` and public static assets. Do not use the demo entry build.
- No credentials, configuration backups, source maps, test files, README or source code files in the deployed web directory.

`app.html` and `bootstrap.php` are denied direct HTTP access by `.htaccess`. Only the authenticated PHP entry reads the shell. Both PHP entry points fail closed on the main store hostname, unexpected hosts, HTTP, a missing WordPress file or a missing/incompatible bridge. Ensure Apache/LiteSpeed honors `.htaccess` before making the deployment available.

Authentication uses the existing main-site WordPress login and its administrator role. A one-use code plus server-held PKCE state creates a host-only Secure/HttpOnly/SameSite=Lax cookie. The session has an eight-hour absolute limit and a one-hour inactivity limit, and cannot outlive its bound WordPress session. Password/capability/session changes and the bridge's revoke-all action invalidate access. Connected reporting configurations are bound to the session; changing a source requires signing in again.

Frontend contract:

- `GET api.php?route=session` returns the documented site, absolute/idle expirations, capabilities and a session CSRF token. It never returns an authentication bearer.
- Reports use `GET api.php?route=<allowlisted-route>&<existing-query-parameters>` with `X-MSCC-CSRF`. The allowed routes are `summary`, `orders`, `products`, `meta/summary`, `google/summary`, `seo/search`, `seo/analytics`, and `seo/articles`.
- `POST api.php?route=logout` requires the CSRF token and exact dashboard Origin. Success returns `{"revoked":true}` only after database revocation succeeds.
- Login starts at `index.php?mscc_action=login`. Login callbacks are consumed server-side and redirected to a clean root URL.
- Every private response is `private, no-store`. This gateway exposes no cross-origin API access and forwards neither arbitrary URLs nor arbitrary WordPress routes.

Before deployment, preserve the prior subdomain contents outside the web root. Verify TLS, direct-file denial, anonymous endpoint denial, administrator login, refresh and ten-minute continuity, read scopes, logout/revocation, source failure handling and browser cache behavior against the actual hosting environment. Unit tests use WordPress/database doubles and do not replace these live checks.
