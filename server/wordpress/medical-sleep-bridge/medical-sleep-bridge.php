<?php
/**
 * Plugin Name: Medical Sleep Read-only Bridge
 * Description: Restricted, short-lived read-only access for the Medical Sleep dashboard. No customer contact data is returned.
 * Version: 0.5.0
 * Requires at least: 6.4
 * Requires PHP: 7.4
 * Author: Medical Sleep
 */
if (!defined('ABSPATH')) { exit; }
require_once __DIR__ . '/includes/class-mscc-protocol.php';
require_once __DIR__ . '/includes/class-mscc-meta.php';
require_once __DIR__ . '/includes/class-mscc-google.php';
require_once __DIR__ . '/includes/class-mscc-seo.php';
require_once __DIR__ . '/includes/class-mscc-dashboard.php';

final class MSCC_Bridge {
    const NAMESPACE = 'mscc/v1';
    const CODE_TTL = 60;
    const TOKEN_TTL = 600;
    const SCAN_LIMIT = 2000;
    private static $principal = null;

    public static function boot() {
        add_action('rest_api_init', array(__CLASS__, 'routes'));
        add_action('admin_post_mscc_authorize', array(__CLASS__, 'authorize'));
        add_action('admin_post_nopriv_mscc_authorize', array(__CLASS__, 'authorize'));
        add_action('admin_menu', array(__CLASS__, 'admin_menu'));
        add_action('admin_post_mscc_revoke_all', array(__CLASS__, 'admin_revoke'));
        add_filter('rest_pre_serve_request', array(__CLASS__, 'response_headers'), PHP_INT_MAX, 4);
        add_filter('rest_pre_dispatch', array(__CLASS__, 'preflight'), 10, 3);
    }

    private static function table() {
        global $wpdb;
        return $wpdb->prefix . 'mscc_bridge_auth';
    }

    public static function activate() {
        global $wpdb;
        require_once ABSPATH . 'wp-admin/includes/upgrade.php';
        $table = self::table();
        $charset = $wpdb->get_charset_collate();
        dbDelta("CREATE TABLE $table (
            key_hash char(64) NOT NULL,
            kind varchar(8) NOT NULL,
            user_id bigint(20) unsigned NOT NULL,
            payload longtext NOT NULL,
            expires_at bigint(20) unsigned NOT NULL,
            PRIMARY KEY  (key_hash),
            KEY expiry (expires_at),
            KEY user_kind (user_id,kind)
        ) $charset;");
    }

    public static function deactivate() {
        global $wpdb;
        // Revocation only: this table contains our expiring credentials, never shop data.
        $wpdb->query('DELETE FROM ' . self::table());
    }

    public static function routes() {
        MSCC_Meta::register_routes();
        MSCC_Google::register_routes();
        MSCC_SEO::register_routes();
        register_rest_route(self::NAMESPACE, '/health', array('methods' => 'GET', 'callback' => array(__CLASS__, 'health'), 'permission_callback' => '__return_true'));
        register_rest_route(self::NAMESPACE, '/token', array('methods' => 'POST', 'callback' => array(__CLASS__, 'token'), 'permission_callback' => array(__CLASS__, 'origin_permission')));
        foreach (array('summary', 'orders', 'products') as $resource) {
            register_rest_route(self::NAMESPACE, '/' . $resource, array('methods' => 'GET', 'callback' => array(__CLASS__, $resource), 'permission_callback' => array(__CLASS__, 'permission')));
        }
        register_rest_route(self::NAMESPACE, '/revoke', array('methods' => 'POST', 'callback' => array(__CLASS__, 'revoke'), 'permission_callback' => array(__CLASS__, 'permission')));
    }

    private static function ours($request) {
        return strpos($request->get_route(), '/' . self::NAMESPACE . '/') === 0;
    }

    public static function response_headers($served, $result, $request, $server) {
        if (!self::ours($request)) { return $served; }
        // WordPress normally reflects REST origins. Override only this namespace.
        foreach (array('Access-Control-Allow-Origin', 'Access-Control-Allow-Credentials', 'Access-Control-Allow-Methods', 'Access-Control-Allow-Headers', 'Access-Control-Expose-Headers') as $name) { header_remove($name); }
        header('Cache-Control: private, no-store, max-age=0');
        header('Pragma: no-cache');
        header('Vary: Origin', false);
        header('X-Content-Type-Options: nosniff');
        header('Referrer-Policy: no-referrer');
        if (MSCC_Protocol::origin_allowed($request->get_header('origin'))) {
            header('Access-Control-Allow-Origin: ' . MSCC_Protocol::ORIGIN);
            header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
            header('Access-Control-Allow-Headers: Authorization, Content-Type');
            header('Access-Control-Max-Age: 300');
        }
        return $served;
    }

    public static function preflight($result, $server, $request) {
        if (self::ours($request) && $request->get_method() === 'OPTIONS') {
            $allowed = self::origin_permission($request);
            return is_wp_error($allowed) ? $allowed : new WP_REST_Response(null, 204);
        }
        return $result;
    }

    public static function health() {
        return array('service' => 'medical-sleep-read-only-bridge', 'schema_version' => 1, 'read_only' => true, 'authorization_required' => true);
    }

    private static function error($code, $message, $status) {
        return new WP_Error($code, $message, array('status' => $status));
    }

    public static function origin_permission($request) {
        if (!is_ssl()) { return self::error('mscc_https', 'HTTPS is required.', 403); }
        return MSCC_Protocol::origin_allowed($request->get_header('origin')) ? true : self::error('mscc_origin', 'Origin is not authorized.', 403);
    }

    private static function session_supported($user_id) {
        // Fail closed if a third party replaces WordPress's session store.
        return get_class(WP_Session_Tokens::get_instance($user_id)) === 'WP_User_Meta_Session_Tokens';
    }

    private static function binding_valid($payload) {
        if (!isset($payload['user_id'], $payload['session_hash'], $payload['password_fingerprint'])) { return false; }
        $user_id = (int) $payload['user_id'];
        $user = get_userdata($user_id);
        if (!$user || !user_can($user, 'manage_options') || !self::session_supported($user_id)) { return false; }
        if (!hash_equals(wp_hash($user->user_pass, 'auth'), $payload['password_fingerprint'])) { return false; }
        $sessions = get_user_meta($user_id, 'session_tokens', true);
        if (!is_array($sessions) || !isset($sessions[$payload['session_hash']])) { return false; }
        $session = $sessions[$payload['session_hash']];
        $expiration = is_int($session) ? $session : (isset($session['expiration']) ? (int) $session['expiration'] : 0);
        return $expiration > time();
    }

    /** Server-side gateway only; no REST endpoint exposes this operation. */
    public static function dashboard_binding_valid($payload) {
        return is_array($payload) && self::binding_valid($payload);
    }

    private static function save_secret($kind, $payload, $ttl) {
        global $wpdb;
        $secret = MSCC_Protocol::opaque_secret();
        $saved = $wpdb->insert(self::table(), array('key_hash' => hash('sha256', $secret), 'kind' => $kind, 'user_id' => (int) $payload['user_id'], 'payload' => wp_json_encode($payload), 'expires_at' => time() + $ttl), array('%s', '%s', '%d', '%s', '%d'));
        if (!$saved) { return self::error('mscc_storage', 'Authorization storage is unavailable.', 503); }
        $wpdb->query($wpdb->prepare('DELETE FROM ' . self::table() . ' WHERE expires_at <= %d LIMIT 200', time()));
        return $secret;
    }

    private static function read_secret($secret, $kind) {
        global $wpdb;
        if (!is_string($secret) || preg_match('/\A[A-Za-z0-9_-]{43}\z/', $secret) !== 1) { return null; }
        $row = $wpdb->get_row($wpdb->prepare('SELECT payload, expires_at FROM ' . self::table() . ' WHERE key_hash = %s AND kind = %s AND expires_at > %d', hash('sha256', $secret), $kind, time()), ARRAY_A);
        if (!$row) { return null; }
        $payload = json_decode($row['payload'], true);
        return is_array($payload) ? $payload : null;
    }

    private static function rate_limit($key, $limit, $window) {
        $bucket = 'mscc_rl_' . substr(hash_hmac('sha256', $key . ':' . (int) floor(time() / $window), wp_salt('nonce')), 0, 40);
        $count = (int) get_transient($bucket);
        if ($count >= $limit) { return false; }
        set_transient($bucket, $count + 1, $window + 1);
        return true;
    }

    public static function authorize() {
        if (!in_array($_SERVER['REQUEST_METHOD'], array('GET', 'POST'), true)) { wp_die('Method not allowed.', '', array('response' => 405)); }
        $source = $_SERVER['REQUEST_METHOD'] === 'POST' ? $_POST : $_GET;
        $input = array();
        foreach (array('client_id', 'redirect_uri', 'code_challenge_method', 'code_challenge', 'state') as $key) {
            $input[$key] = isset($source[$key]) && is_string($source[$key]) ? wp_unslash($source[$key]) : '';
        }
        self::authorization_headers();
        if (!is_ssl()) { wp_die('HTTPS is required.', 'Access denied', array('response' => 403)); }
        if (!MSCC_Protocol::authorization_valid($input)) { wp_die('Invalid dashboard authorization request.', 'Authorization rejected', array('response' => 400)); }
        if (!is_user_logged_in()) {
            $return_url = add_query_arg(array_merge(array('action' => 'mscc_authorize'), $input), admin_url('admin-post.php'));
            wp_safe_redirect(wp_login_url($return_url)); exit;
        }
        if (!current_user_can('manage_options')) { wp_die('An administrator account is required.', 'Access denied', array('response' => 403)); }
        if (!function_exists('wc_get_orders') || !self::session_supported(get_current_user_id())) { wp_die('WooCommerce or the supported WordPress session store is unavailable.', 'Connection unavailable', array('response' => 503)); }
        $google_configured = is_array(get_option(MSCC_Google::OPTION, null));
        if ($_SERVER['REQUEST_METHOD'] === 'POST') {
            check_admin_referer('mscc_authorize');
            if (isset($_POST['deny'])) {
                wp_redirect(MSCC_Protocol::REDIRECT . '#/live?' . http_build_query(array('error' => 'access_denied', 'state' => $input['state']), '', '&', PHP_QUERY_RFC3986), 303); exit;
            }
            if (!isset($_POST['approve']) || $_POST['approve'] !== '1') { wp_die('Explicit connection approval is required.', 'Access denied', array('response' => 400)); }
            if (!self::rate_limit('authorize:' . get_current_user_id(), 10, 300)) { wp_die('Too many connection attempts. Please wait.', 'Rate limit', array('response' => 429)); }
            $user = wp_get_current_user();
            $session_token = wp_get_session_token();
            if (!$session_token) { wp_die('A current WordPress login session is required.', 'Access denied', array('response' => 403)); }
            // A connection added after rendering consent must not silently expand that grant.
            $google_read = $google_configured && isset($_POST['google_read']) && $_POST['google_read'] === '1';
            $payload = array('user_id' => $user->ID, 'session_hash' => hash('sha256', $session_token), 'password_fingerprint' => wp_hash($user->user_pass, 'auth'), 'challenge' => $input['code_challenge'], 'client_id' => MSCC_Protocol::CLIENT, 'redirect_uri' => MSCC_Protocol::REDIRECT, 'meta_read' => true, 'google_read' => $google_read);
            $payload['seo_read'] = isset($_POST['seo_read']) && $_POST['seo_read'] === '1';
            if (!self::binding_valid($payload)) { wp_die('The login session is no longer valid.', 'Access denied', array('response' => 403)); }
            $code = self::save_secret('code', $payload, self::CODE_TTL);
            if (is_wp_error($code)) { wp_die('Authorization storage is unavailable.', 'Connection unavailable', array('response' => 503)); }
            wp_redirect(MSCC_Protocol::REDIRECT . '#/live?' . http_build_query(array('code' => $code, 'state' => $input['state']), '', '&', PHP_QUERY_RFC3986), 303); exit;
        }
        echo '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>ربط ميديكال سليب</title><style>body{font:18px/1.8 system-ui;background:#f2f5f4;color:#183d3d;padding:32px}main{max-width:650px;margin:auto;background:white;padding:28px;border-radius:18px}button{font:inherit;padding:10px 18px;margin:8px;border-radius:8px;cursor:pointer}</style><main><h1>ربط لوحة ميديكال سليب</h1><p>السماح للوحة بقراءة إحصاءات الطلبات وقيمها وحالاتها وبيانات المنتجات والمخزون لمدة 10 دقائق.</p><p>لا تتضمن البيانات أسماء العملاء أو هواتفهم أو عناوينهم. هذا الربط لا يتيح تعديل المتجر أو الطلبات.</p><p>يشمل التفويض قراءة تقارير Meta للحساب الذي يربطه المسؤول على هذا الخادم، إن كان مفعّلًا. لا يسمح بتعديل الإعلانات أو الميزانيات.</p>';
        if ($google_configured) { echo '<p>يشمل التفويض أيضاً قراءة تقارير Google Ads للحساب المربوط على هذا الخادم لمدة الجلسة نفسها. التحويلات من إسناد Google وليست إيرادات المتجر المؤكدة. لا يسمح بتعديل الحملات أو الميزانيات.</p>'; }
        echo '<p>يشمل التفويض قراءة المقالات المنشورة وإعداداتها التحريرية، وتقارير Search Console وGA4 الأورجانيك للخصائص التي يربطها المسؤول. لا يتيح تعديل المقالات أو إعدادات SEO ولا إضافة كود تتبع.</p>';
        echo '<p dir="ltr">' . esc_html(MSCC_Protocol::REDIRECT) . '</p><form method="post" action="' . esc_url(admin_url('admin-post.php')) . '"><input type="hidden" name="action" value="mscc_authorize">';
        if ($google_configured) { echo '<input type="hidden" name="google_read" value="1">'; }
        echo '<input type="hidden" name="seo_read" value="1">';
        wp_nonce_field('mscc_authorize');
        foreach ($input as $key => $value) { echo '<input type="hidden" name="' . esc_attr($key) . '" value="' . esc_attr($value) . '">'; }
        echo '<button type="submit" name="approve" value="1">السماح بالقراءة</button><button type="submit" name="deny" value="1">إلغاء</button></form></main></html>'; exit;
    }

    private static function authorization_headers() {
        nocache_headers();
        header('Cache-Control: private, no-store, max-age=0');
        header('Referrer-Policy: no-referrer');
        header('X-Frame-Options: DENY');
        header('Content-Security-Policy: ' . MSCC_Protocol::authorization_csp());
        header('X-Content-Type-Options: nosniff');
    }

    public static function token($request) {
        global $wpdb;
        $input = $request->get_json_params();
        if (!is_array($input) || !isset($input['code'], $input['code_verifier'], $input['client_id'], $input['redirect_uri']) || $input['client_id'] !== MSCC_Protocol::CLIENT || $input['redirect_uri'] !== MSCC_Protocol::REDIRECT) { return self::error('mscc_request', 'A valid JSON authorization exchange is required.', 400); }
        $remote = isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : 'unknown';
        if (!self::rate_limit('exchange:' . $remote, 30, 300)) { return self::error('mscc_rate', 'Too many authorization attempts.', 429); }
        $payload = self::read_secret($input['code'], 'code');
        if (!$payload || !MSCC_Protocol::proof_valid($input['code_verifier'], $payload['challenge']) || !self::binding_valid($payload)) { return self::error('mscc_grant', 'The authorization code is invalid, expired, or already used.', 401); }
        // The conditional DELETE is atomic: only one concurrent exchange can win.
        $consumed = $wpdb->query($wpdb->prepare('DELETE FROM ' . self::table() . ' WHERE key_hash = %s AND kind = %s AND expires_at > %d', hash('sha256', $input['code']), 'code', time()));
        if ($consumed !== 1) { return self::error('mscc_grant', 'The authorization code is invalid, expired, or already used.', 401); }
        unset($payload['challenge']);
        $payload['scope'] = 'dashboard:read';
        $token = self::save_secret('token', $payload, self::TOKEN_TTL);
        if (is_wp_error($token)) { return $token; }
        return array('access_token' => $token, 'token_type' => 'Bearer', 'expires_in' => self::TOKEN_TTL, 'scope' => 'dashboard:read', 'site' => array('url' => home_url('/'), 'name' => get_bloginfo('name'), 'timezone' => wp_timezone_string(), 'currency' => get_woocommerce_currency()));
    }

    public static function permission($request) {
        self::$principal = null;
        $origin = self::origin_permission($request);
        if (is_wp_error($origin)) { return $origin; }
        $secret = MSCC_Protocol::bearer($request->get_header('authorization'));
        $payload = $secret ? self::read_secret($secret, 'token') : null;
        if (!$payload || !isset($payload['scope']) || $payload['scope'] !== 'dashboard:read' || !self::binding_valid($payload)) { return self::error('mscc_auth', 'A valid administrator dashboard connection is required.', 401); }
        if (!self::rate_limit('read:' . hash('sha256', $secret), 60, 60)) { return self::error('mscc_rate', 'Too many dashboard requests.', 429); }
        if (!function_exists('wc_get_orders')) { return self::error('mscc_woocommerce', 'WooCommerce is unavailable.', 503); }
        self::$principal = array('hash' => hash('sha256', $secret), 'user_id' => (int) $payload['user_id'], 'meta_read' => isset($payload['meta_read']) && $payload['meta_read'] === true, 'google_read' => isset($payload['google_read']) && $payload['google_read'] === true);
        self::$principal['seo_read'] = isset($payload['seo_read']) && $payload['seo_read'] === true;
        return true;
    }

    public static function meta_permission($request) {
        $allowed = self::permission($request);
        if (is_wp_error($allowed)) { return $allowed; }
        return !empty(self::$principal['meta_read']) ? true : self::error('mscc_scope', 'Reconnect to approve Meta reporting access.', 403);
    }

    public static function google_permission($request) {
        $allowed = self::permission($request);
        if (is_wp_error($allowed)) { return $allowed; }
        return !empty(self::$principal['google_read']) ? true : self::error('mscc_scope', 'Reconnect to approve Google Ads reporting access.', 403);
    }

    public static function seo_permission($request) {
        $allowed = self::permission($request);
        if (is_wp_error($allowed)) { return $allowed; }
        return !empty(self::$principal['seo_read']) ? true : self::error('mscc_scope', 'Reconnect to approve SEO reporting access.', 403);
    }

    public static function revoke($request) {
        global $wpdb;
        if (!self::$principal) { return self::error('mscc_auth', 'Authorization is required.', 401); }
        $wpdb->delete(self::table(), array('key_hash' => self::$principal['hash'], 'kind' => 'token'), array('%s', '%s'));
        self::$principal = null;
        return array('revoked' => true);
    }

    private static function date_range($request) {
        try { return MSCC_Protocol::range($request->get_param('from'), $request->get_param('to'), wp_timezone()); }
        catch (InvalidArgumentException $error) { return self::error('mscc_dates', $error->getMessage(), 400); }
    }

    private static function metadata($range = null) {
        $data = array('schema_version' => 1, 'source' => 'woocommerce', 'data_source' => 'WooCommerce', 'refreshed_at' => gmdate('c'), 'currency' => get_woocommerce_currency(), 'timezone' => wp_timezone_string());
        if ($range) { $data['date_range'] = array_intersect_key($range, array_flip(array('from', 'to', 'timezone', 'basis'))); }
        return $data;
    }

    private static function order_args($range) {
        $statuses = array_values(array_diff(array_keys(wc_get_order_statuses()), array('wc-checkout-draft', 'checkout-draft')));
        return array('type' => 'shop_order', 'status' => $statuses, 'date_created' => $range['start'] . '...' . $range['end'], 'orderby' => 'ID', 'order' => 'DESC', 'paginate' => true);
    }

    private static function money($amount) {
        return MSCC_Protocol::decimal(MSCC_Protocol::minor_units($amount, wc_get_price_decimals()), wc_get_price_decimals());
    }

    public static function summary($request) {
        $range = self::date_range($request);
        if (is_wp_error($range)) { return $range; }
        $args = self::order_args($range);
        $result = wc_get_orders(array_merge($args, array('limit' => 1, 'return' => 'ids')));
        $total = (int) $result->total;
        $status_counts = array();
        foreach (wc_get_order_statuses() as $status => $label) {
            if (in_array($status, array('wc-checkout-draft', 'checkout-draft'), true)) { continue; }
            $count = wc_get_orders(array_merge($args, array('limit' => 1, 'return' => 'ids', 'status' => array($status))));
            $status_counts[] = array('status' => preg_replace('/^wc-/', '', $status), 'label' => wp_strip_all_tags($label), 'count' => (int) $count->total);
        }
        $complete = $total <= self::SCAN_LIMIT;
        $processed = 0; $paid_count = 0; $paid_value = 0; $paid_refunds = 0; $all_refunds = 0; $other_currency = 0; $seen = array();
        $currency = get_woocommerce_currency();
        $deadline = microtime(true) + 8;
        if ($complete) {
            for ($page = 1; $processed < $total; $page++) {
                if (microtime(true) > $deadline) { $complete = false; break; }
                $batch = wc_get_orders(array_merge($args, array('limit' => 100, 'page' => $page, 'return' => 'objects')));
                if ((int) $batch->total !== $total || !$batch->orders) { $complete = false; break; }
                foreach ($batch->orders as $order) {
                    if (isset($seen[$order->get_id()])) { $complete = false; break 2; }
                    $seen[$order->get_id()] = true;
                    $processed++;
                    $paid = $order->get_date_paid() !== null;
                    if ($paid) { $paid_count++; }
                    if ($order->get_currency() !== $currency) { $other_currency++; continue; }
                    $refund = MSCC_Protocol::minor_units($order->get_total_refunded(), wc_get_price_decimals());
                    $all_refunds += $refund;
                    if ($paid) { $paid_value += MSCC_Protocol::minor_units($order->get_total(), wc_get_price_decimals()); $paid_refunds += $refund; }
                }
            }
        }
        $data = self::metadata($range);
        $data['coverage'] = array('complete' => $complete, 'orders_total' => $total, 'orders_processed' => $processed, 'limit' => self::SCAN_LIMIT, 'orders_in_other_currencies' => $complete ? $other_currency : null);
        $data['metrics'] = array('orders_total' => $total, 'paid_orders_count' => $complete ? $paid_count : null, 'paid_order_value_including_tax_shipping' => $complete ? MSCC_Protocol::decimal($paid_value, wc_get_price_decimals()) : null, 'refunds_on_period_orders' => $complete ? MSCC_Protocol::decimal($all_refunds, wc_get_price_decimals()) : null, 'paid_order_value_after_refunds' => $complete ? MSCC_Protocol::decimal($paid_value - $paid_refunds, wc_get_price_decimals()) : null);
        $data['status_counts'] = $status_counts;
        $data['definitions'] = array('orders_total' => 'Submitted shop orders created in the selected store-local dates. Checkout drafts and refund records are excluded.', 'paid_orders_count' => 'Orders with a recorded WooCommerce paid date. This does not establish payment-gateway settlement or COD collection.', 'paid_order_value_including_tax_shipping' => 'Original totals, after discounts and including tax and shipping, of orders with a recorded paid date; only the displayed store currency is included.', 'refunds_on_period_orders' => 'Cumulative recorded refund amounts on orders created in the selected dates, including refunds recorded later; only store currency. Not cash refunds occurring in the selected dates.', 'paid_order_value_after_refunds' => 'Original recorded-paid order totals less their cumulative recorded refunds; includes tax and shipping; not profit or bank settlement.', 'status_counts' => 'Current WooCommerce status. Completed is not courier-confirmed delivery.', 'freshness' => 'Read at request time; concurrent order changes are not a transactionally consistent snapshot.', 'coverage' => 'If incomplete, financial and paid-order totals are null. Narrow the date range. Orders in other currencies are counted but excluded from monetary sums.');
        return $data;
    }

    public static function orders($request) {
        $range = self::date_range($request);
        if (is_wp_error($range)) { return $range; }
        try { $page = MSCC_Protocol::page($request->get_param('page'), 1, 10000); $size = MSCC_Protocol::page($request->get_param('page_size'), 25, 25); }
        catch (InvalidArgumentException $error) { return self::error('mscc_pagination', $error->getMessage(), 400); }
        $result = wc_get_orders(array_merge(self::order_args($range), array('limit' => $size, 'page' => $page, 'return' => 'objects')));
        $orders = array();
        foreach ($result->orders as $order) {
            $created = $order->get_date_created(); $paid = $order->get_date_paid();
            $orders[] = array('id' => $order->get_id(), 'number' => (string) $order->get_order_number(), 'status' => $order->get_status(), 'created_at' => $created ? $created->date('c') : null, 'paid_at' => $paid ? $paid->date('c') : null, 'currency' => $order->get_currency(), 'total' => (string) $order->get_total(), 'refund_total' => self::money($order->get_total_refunded()), 'payment_method_title' => wp_strip_all_tags($order->get_payment_method_title()), 'item_count' => (int) $order->get_item_count());
        }
        return array_merge(self::metadata($range), array('orders' => $orders, 'pagination' => array('page' => $page, 'page_size' => $size, 'total' => (int) $result->total, 'total_pages' => (int) $result->max_num_pages)));
    }

    public static function products($request) {
        try { $page = MSCC_Protocol::page($request->get_param('page'), 1, 10000); $size = MSCC_Protocol::page($request->get_param('page_size'), 25, 25); }
        catch (InvalidArgumentException $error) { return self::error('mscc_pagination', $error->getMessage(), 400); }
        $result = wc_get_products(array('status' => 'publish', 'type' => array_keys(wc_get_product_types()), 'limit' => $size, 'page' => $page, 'paginate' => true, 'orderby' => 'ID', 'order' => 'DESC'));
        $products = array();
        foreach ($result->products as $product) {
            $products[] = array('id' => $product->get_id(), 'name' => wp_strip_all_tags($product->get_name()), 'sku' => $product->get_sku(), 'type' => $product->get_type(), 'status' => $product->get_status(), 'price' => (string) $product->get_price(), 'stock_status' => $product->get_stock_status(), 'stock_quantity' => $product->get_stock_quantity(), 'permalink' => esc_url_raw($product->get_permalink()));
        }
        return array_merge(self::metadata(), array('products' => $products, 'pagination' => array('page' => $page, 'page_size' => $size, 'total' => (int) $result->total, 'total_pages' => (int) $result->max_num_pages)));
    }

    public static function admin_menu() {
        add_management_page('Medical Sleep Bridge', 'Medical Sleep Bridge', 'manage_options', 'mscc-bridge', array(__CLASS__, 'admin_page'));
    }

    public static function admin_page() {
        if (!current_user_can('manage_options')) { return; }
        echo '<div class="wrap"><h1>Medical Sleep Read-only Bridge</h1><p>10-minute read access for the fixed Medical Sleep dashboard. Deactivating this plugin revokes every bridge connection. No shop data is changed.</p><p><code>' . esc_html(MSCC_Protocol::REDIRECT) . '</code></p><form method="post" action="' . esc_url(admin_url('admin-post.php')) . '"><input type="hidden" name="action" value="mscc_revoke_all">';
        wp_nonce_field('mscc_revoke_all');
        submit_button('Revoke all dashboard connections', 'secondary');
        echo '</form>';
        MSCC_Meta::render_settings();
        MSCC_Google::render_settings();
        MSCC_SEO::render_settings();
        echo '</div>';
    }

    public static function admin_revoke() {
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') { wp_die('Method not allowed.', '', array('response' => 405)); }
        if (!current_user_can('manage_options')) { wp_die('Access denied.', '', array('response' => 403)); }
        check_admin_referer('mscc_revoke_all');
        self::deactivate();
        wp_safe_redirect(admin_url('tools.php?page=mscc-bridge')); exit;
    }
}

register_activation_hook(__FILE__, array('MSCC_Bridge', 'activate'));
register_deactivation_hook(__FILE__, array('MSCC_Bridge', 'deactivate'));
MSCC_Bridge::boot();
MSCC_Meta::boot();
MSCC_Google::boot();
MSCC_SEO::boot();
MSCC_Dashboard::boot();
