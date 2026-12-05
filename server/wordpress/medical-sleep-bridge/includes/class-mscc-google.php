<?php
/** Google Ads reports using a directly authorized, read-only service account.
 * v26: https://developers.google.com/google-ads/api/docs/release-notes
 * https://developers.google.com/google-ads/api/rest/auth
 * https://developers.google.com/google-ads/api/docs/oauth/service-accounts
 * https://developers.google.com/identity/protocols/oauth2/service-account
 * https://developers.google.com/google-ads/api/rest/common/search
 * https://developers.google.com/google-ads/api/fields/v26/metrics
 */
defined('ABSPATH') || exit;

final class MSCC_Google {
    const OPTION = 'mscc_google_connection_v1';
    const API_VERSION = 'v26';
    const SCOPE = 'https://www.googleapis.com/auth/adwords';
    const TOKEN_URL = 'https://oauth2.googleapis.com/token';
    const MAX_PAGES = 5;
    const MAX_ROWS = 2000;
    const MAX_RESPONSE = 4194304;
    const MAX_CREDENTIAL_SIZE = 32768;
    const METRIC_FIELDS = 'metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.conversions_value';

    public static function boot() {
        add_action('admin_post_mscc_google_save', array(__CLASS__, 'save'));
        add_action('admin_post_mscc_google_remove', array(__CLASS__, 'remove'));
    }

    public static function register_routes() {
        register_rest_route(MSCC_Bridge::NAMESPACE, '/google/summary', array('methods' => 'GET', 'callback' => array(__CLASS__, 'summary'), 'permission_callback' => array('MSCC_Bridge', 'google_permission')));
    }

    private static function admin_guard($action) {
        if (!is_ssl() || !current_user_can('manage_options') || ($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
            wp_die('HTTPS and administrator access are required.', '', array('response' => 403));
        }
        check_admin_referer($action);
    }

    public static function save() {
        self::admin_guard('mscc_google_save');
        $input = array();
        foreach (array('google_customer_id', 'google_project_id') as $key) {
            $input[$key] = isset($_POST[$key]) && is_string($_POST[$key]) ? wp_unslash($_POST[$key]) : '';
        }
        try { self::persist($input['google_customer_id'], $input['google_project_id'], self::uploaded_json($_FILES['google_service_account_file'] ?? null)); }
        catch (Throwable $error) { wp_die('The connection could not be saved. Check the customer ID, project ID, service-account JSON and server encryption support.', '', array('response' => 400)); }
        wp_safe_redirect(admin_url('tools.php?page=mscc-bridge')); exit;
    }

    public static function remove() {
        self::admin_guard('mscc_google_remove');
        delete_option(self::OPTION);
        wp_safe_redirect(admin_url('tools.php?page=mscc-bridge')); exit;
    }

    public static function render_settings() {
        if (!current_user_can('manage_options')) { return; }
        echo '<hr><h2>Google Ads — تقارير للقراءة فقط</h2>';
        if (!is_ssl()) { echo '<p>يلزم HTTPS لحفظ بيانات الاتصال.</p>'; return; }
        $record = get_option(self::OPTION, null); $configured = is_array($record);
        echo '<p>' . ($configured ? 'بيانات اتصال محفوظة مشفّرة. يتم التحقق من الوصول عند تحميل التقرير.' : 'لا توجد بيانات اتصال محفوظة.') . '</p>';
        if ($configured) {
            try {
                $project = self::project_id($record['project_id'] ?? null); $customer = self::customer_id($record['customer_id'] ?? null);
                echo '<p>المشروع: <code>' . esc_html($project) . '</code> — الحساب: <code>' . esc_html($customer) . '</code></p>';
            } catch (Throwable $error) { /* Do not print unvalidated stored values. */ }
        }
        echo '<p>أنشئ حساب خدمة داخل مشروع Google Cloud المعتمد للإعلانات وأضف بريده مباشرة إلى حساب Google Ads بصلاحية Read-only. لا يلزم انتحال مستخدم أو منح دور مدير للمشروع. المفتاح لا يظهر بعد الحفظ، ولا تُعدّل هذه الإضافة الحملات أو الميزانيات.</p>';
        echo '<form method="post" enctype="multipart/form-data" action="' . esc_url(admin_url('admin-post.php')) . '" autocomplete="off"><input type="hidden" name="action" value="mscc_google_save">';
        wp_nonce_field('mscc_google_save');
        echo '<p><label for="mscc-google-project">معرّف مشروع Cloud المعتمد</label><br><input id="mscc-google-project" name="google_project_id" type="text" dir="ltr" required maxlength="30" autocomplete="off"></p>';
        echo '<p><label for="mscc-google-customer">معرّف حساب Google Ads</label><br><input id="mscc-google-customer" name="google_customer_id" type="text" dir="ltr" required maxlength="12" placeholder="123-456-7890" autocomplete="off"></p>';
        echo '<p><label for="mscc-google-json">ملف JSON الخاص بحساب الخدمة (حتى 32 كيلوبايت)</label><br><input id="mscc-google-json" name="google_service_account_file" type="file" accept=".json,application/json" required></p>';
        echo '<p><button type="submit" class="button button-primary">حفظ بيانات اتصال Google Ads</button></p></form>';
        if ($configured) {
            echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '"><input type="hidden" name="action" value="mscc_google_remove">';
            wp_nonce_field('mscc_google_remove');
            echo '<p><button type="submit" class="button">حذف اتصال Google Ads من هذا الخادم</button></p></form><p>لحذف صلاحية المفتاح نفسه، أبطله من Google Cloud أيضاً.</p>';
        }
    }

    private static function customer_id($value) {
        if (!is_string($value)) { throw new InvalidArgumentException('Invalid customer.'); }
        $value = trim($value);
        if (preg_match('/\A(?:[0-9]{10}|[0-9]{3}-[0-9]{3}-[0-9]{4})\z/', $value) !== 1) { throw new InvalidArgumentException('Invalid customer.'); }
        return str_replace('-', '', $value);
    }

    private static function project_id($value) {
        if (!is_string($value) || preg_match('/\A[a-z][a-z0-9-]{4,28}[a-z0-9]\z/', $value) !== 1) { throw new InvalidArgumentException('Invalid project.'); }
        return $value;
    }

    private static function uploaded_json($file) {
        if (!is_array($file) || ($file['error'] ?? null) !== UPLOAD_ERR_OK || !isset($file['size'], $file['tmp_name']) || !is_int($file['size']) || $file['size'] < 1 || $file['size'] > self::MAX_CREDENTIAL_SIZE || !is_string($file['tmp_name']) || !is_uploaded_file($file['tmp_name'])) {
            throw new InvalidArgumentException('Invalid credential upload.');
        }
        $size = filesize($file['tmp_name']);
        if ($size === false || $size < 1 || $size > self::MAX_CREDENTIAL_SIZE) { throw new InvalidArgumentException('Invalid credential upload.'); }
        // Read only the server-created upload, never a submitted arbitrary filesystem path.
        $json = file_get_contents($file['tmp_name'], false, null, 0, self::MAX_CREDENTIAL_SIZE + 1);
        if (!is_string($json) || strlen($json) > self::MAX_CREDENTIAL_SIZE) { throw new InvalidArgumentException('Invalid credential upload.'); }
        return $json;
    }

    private static function validate_credentials($json, $project) {
        if (!is_string($json) || strlen($json) > self::MAX_CREDENTIAL_SIZE) { throw new InvalidArgumentException('Invalid credentials.'); }
        $value = json_decode($json, true, 16);
        if (!is_array($value) || ($value['type'] ?? null) !== 'service_account' || ($value['project_id'] ?? null) !== self::project_id($project)) { throw new InvalidArgumentException('Credential project mismatch.'); }
        $email = $value['client_email'] ?? null; $key_id = $value['private_key_id'] ?? null; $key = $value['private_key'] ?? null;
        if (!is_string($email) || preg_match('/\A[a-z][a-z0-9-]{4,28}[a-z0-9]@' . preg_quote($project, '/') . '\.iam\.gserviceaccount\.com\z/', $email) !== 1) { throw new InvalidArgumentException('Invalid service account.'); }
        if (!is_string($key_id) || preg_match('/\A[a-f0-9]{40}\z/', $key_id) !== 1) { throw new InvalidArgumentException('Invalid key identifier.'); }
        if (!is_string($key) || strlen($key) > 12000 || strpos($key, '-----BEGIN PRIVATE KEY-----') !== 0 || !function_exists('openssl_pkey_get_private')) { throw new InvalidArgumentException('Invalid private key.'); }
        if (isset($value['token_uri']) && $value['token_uri'] !== self::TOKEN_URL) { throw new InvalidArgumentException('Invalid token endpoint.'); }
        $resource = @openssl_pkey_get_private($key);
        $details = $resource ? openssl_pkey_get_details($resource) : false;
        if (!$details || $details['type'] !== OPENSSL_KEYTYPE_RSA || $details['bits'] < 2048 || $details['bits'] > 8192) { throw new InvalidArgumentException('Invalid RSA key.'); }
        // Whitelist fields: supplied URLs, impersonation data and arbitrary credential types are never used.
        return array('type' => 'service_account', 'project_id' => $project, 'client_email' => $email, 'private_key_id' => $key_id, 'private_key' => $key);
    }

    private static function encryption_key() {
        if (!function_exists('openssl_encrypt') || !function_exists('openssl_decrypt') || !in_array('aes-256-gcm', openssl_get_cipher_methods(), true)) { throw new RuntimeException('Encryption unavailable.'); }
        return hash('sha256', 'mscc-google-v1|' . wp_salt('auth') . '|' . wp_salt('secure_auth'), true);
    }

    private static function persist($customer, $project, $json) {
        $customer = self::customer_id($customer); $project = self::project_id(trim($project));
        $credentials = self::validate_credentials($json, $project);
        $key = self::encryption_key(); $iv = random_bytes(12); $tag = '';
        $ciphertext = openssl_encrypt(wp_json_encode($credentials), 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag, 'mscc-google-v1|' . $customer . '|' . $project, 16);
        if (!is_string($ciphertext) || strlen($tag) !== 16) { throw new RuntimeException('Encryption failed.'); }
        $record = array('version' => 1, 'customer_id' => $customer, 'project_id' => $project, 'iv' => base64_encode($iv), 'tag' => base64_encode($tag), 'ciphertext' => base64_encode($ciphertext), 'saved_at' => gmdate('c'));
        if (!update_option(self::OPTION, $record, false)) { throw new RuntimeException('Storage failed.'); }
    }

    private static function credentials($record) {
        if (!is_array($record) || ($record['version'] ?? null) !== 1) { throw new RuntimeException('Invalid connection.'); }
        $customer = self::customer_id($record['customer_id'] ?? null); $project = self::project_id($record['project_id'] ?? null);
        foreach (array('iv', 'tag', 'ciphertext') as $part) { if (!isset($record[$part]) || !is_string($record[$part]) || strlen($record[$part]) > 30000) { throw new RuntimeException('Invalid connection.'); } }
        $iv = base64_decode($record['iv'], true); $tag = base64_decode($record['tag'], true); $ciphertext = base64_decode($record['ciphertext'], true);
        if (!is_string($iv) || strlen($iv) !== 12 || !is_string($tag) || strlen($tag) !== 16 || !is_string($ciphertext)) { throw new RuntimeException('Invalid connection.'); }
        $json = openssl_decrypt($ciphertext, 'aes-256-gcm', self::encryption_key(), OPENSSL_RAW_DATA, $iv, $tag, 'mscc-google-v1|' . $customer . '|' . $project);
        return array('customer' => $customer, 'service' => self::validate_credentials($json, $project));
    }

    private static function base64url($value) { return rtrim(strtr(base64_encode($value), '+/', '-_'), '='); }

    private static function assertion($service, $scope = self::SCOPE) {
        $now = time();
        $header = array('alg' => 'RS256', 'typ' => 'JWT', 'kid' => $service['private_key_id']);
        // No sub: the service account has direct Google Ads access; no domain-wide delegation.
        $claims = array('iss' => $service['client_email'], 'scope' => $scope, 'aud' => self::TOKEN_URL, 'iat' => $now, 'exp' => $now + 300);
        $input = self::base64url(wp_json_encode($header)) . '.' . self::base64url(wp_json_encode($claims)); $signature = '';
        if (!openssl_sign($input, $signature, $service['private_key'], OPENSSL_ALGO_SHA256)) { throw new RuntimeException('JWT signing failed.'); }
        return $input . '.' . self::base64url($signature);
    }

    /** Request-local token for the two fixed read-only SEO APIs. Never returns a private key. */
    public static function readonly_access_token($purpose, &$context) {
        if ($purpose !== 'seo') { return array('failure' => 'permission_required'); }
        $record = get_option(self::OPTION, null);
        if (!is_array($record)) { return array('failure' => 'not_configured'); }
        try {
            $credentials = self::credentials($record);
            $context['customer'] = $credentials['customer'];
            $assertion = self::assertion($credentials['service'], 'https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly');
            return self::oauth($context, $assertion);
        } catch (Throwable $error) { return array('failure' => 'reauthorization_required'); }
    }

    private static function envelope($from, $to) {
        return array('schema_version' => 1, 'source' => 'google_ads', 'connection' => array('status' => 'not_configured', 'connected' => false, 'read_only' => true),
            'date_range' => array('from' => $from, 'to' => $to, 'basis' => 'google_ads_reporting', 'timezone' => null), 'refreshed_at' => gmdate('c'), 'account' => null,
            'coverage' => array('scope' => 'campaign_rows', 'complete' => false, 'metrics_complete' => false, 'pages_fetched' => 0, 'rows_fetched' => 0, 'max_pages' => self::MAX_PAGES, 'max_rows' => self::MAX_ROWS, 'reason' => 'not_configured'),
            'metrics' => null, 'campaigns' => array(),
            'attribution' => array('conversion_metric' => 'conversions', 'value_metric' => 'conversions_value', 'date_basis' => 'ad_interaction',
                'warning' => 'التحويلات وقيمتها من تقرير Google Ads وفق إجراءات التحويل المضمّنة وإعدادات الإسناد الخاصة بالحساب، بتاريخ التفاعل مع الإعلان. قد تشمل أهدافاً غير الشراء، وليست إيرادات WooCommerce المؤكدة. لا نجمع معها all_conversions. تكلفة الإعلانات محوّلة من micros إلى عملة الحساب، ولا تمثل رصيداً متاحاً أو فاتورة.'),
        );
    }

    private static function unavailable($result, $reason) {
        $result['connection']['status'] = $reason === 'reauthorization_required' ? 'reauthorization_required' : 'unavailable';
        $result['connection']['connected'] = false; $result['account'] = null; $result['metrics'] = null; $result['campaigns'] = array();
        $result['coverage']['complete'] = false; $result['coverage']['metrics_complete'] = false; $result['coverage']['rows_fetched'] = 0; $result['coverage']['reason'] = $reason;
        return $result;
    }

    public static function summary($request) {
        $from = $request->get_param('from'); $to = $request->get_param('to');
        try { MSCC_Protocol::range($from, $to, new DateTimeZone('UTC')); }
        catch (Throwable $error) { return new WP_Error('mscc_google_dates', 'Choose valid dates covering at most 90 days.', array('status' => 400)); }
        $result = self::envelope($from, $to); $record = get_option(self::OPTION, null);
        if ($record === null || $record === false) { return $result; }
        try { $credentials = self::credentials($record); $assertion = self::assertion($credentials['service']); }
        catch (Throwable $error) { return self::unavailable($result, 'reauthorization_required'); }
        $context = array('customer' => $credentials['customer'], 'access_token' => null, 'deadline' => microtime(true) + 15, 'requests' => 0);
        $oauth = self::oauth($context, $assertion);
        if (isset($oauth['failure'])) { return self::unavailable($result, $oauth['failure']); }
        $context['access_token'] = $oauth['access_token'];
        // Access token is request-local only. It is not saved in options/transients or sent to the client.
        unset($assertion, $oauth, $credentials['service']);
        $metadata = self::search($context, 'account', $from, $to);
        if (isset($metadata['failure'])) { return self::unavailable($result, $metadata['failure']); }
        try {
            $rows = self::rows($metadata['data'], 1);
            if (count($rows) !== 1 || self::next_page($metadata['data']) !== null) { throw new RuntimeException('Invalid account response.'); }
            $result['account'] = self::account($rows[0]['customer'] ?? null, $context['customer']);
        } catch (Throwable $error) { return self::unavailable($result, 'invalid_provider_response'); }
        $result['connection']['status'] = 'connected'; $result['connection']['connected'] = true;
        $result['date_range']['timezone'] = $result['account']['timezone'];
        $totals = self::search($context, 'totals', $from, $to);
        if (isset($totals['failure'])) {
            if ($totals['failure'] === 'reauthorization_required') { return self::unavailable($result, $totals['failure']); }
            $result['coverage']['metrics_reason'] = $totals['failure'];
        } else {
            try {
                $rows = self::rows($totals['data'], 1);
                if (self::next_page($totals['data']) !== null) { throw new RuntimeException('Unexpected account pages.'); }
                if (count($rows) === 1) {
                    $result['metrics'] = self::metrics($rows[0], $result['account']); $result['coverage']['metrics_complete'] = true;
                } else { $result['coverage']['metrics_reason'] = 'no_reported_data'; }
            } catch (Throwable $error) { $result['coverage']['metrics_reason'] = 'invalid_provider_response'; }
        }
        $result['coverage']['reason'] = null; $page_token = null; $seen_ids = array(); $seen_tokens = array();
        for ($page = 0; $page < self::MAX_PAGES; $page++) {
            $report = self::search($context, 'campaigns', $from, $to, $page_token);
            if (isset($report['failure'])) {
                if ($report['failure'] === 'reauthorization_required') { return self::unavailable($result, $report['failure']); }
                $result['coverage']['reason'] = $report['failure']; break;
            }
            try {
                // Google fixes Search pages at 10,000 rows; we also bound retained rows and bytes.
                $rows = self::rows($report['data'], 10000); $next = self::next_page($report['data']);
                if ($next !== null && isset($seen_tokens[$next])) { throw new RuntimeException('Repeated token.'); }
                $remaining = self::MAX_ROWS - count($result['campaigns']); $truncated = count($rows) > $remaining;
                $batch = array(); $page_ids = array();
                foreach (array_slice($rows, 0, $remaining) as $row) {
                    $campaign = $row['campaign'] ?? null;
                    $id = self::identifier($campaign['id'] ?? null);
                    if (isset($seen_ids[$id]) || isset($page_ids[$id])) { throw new RuntimeException('Duplicate campaign.'); }
                    $page_ids[$id] = true;
                    $batch[] = array('id' => $id, 'name' => self::label($campaign['name'] ?? null, 1000), 'status' => self::enum_value($campaign['status'] ?? null), 'channel' => self::enum_value($campaign['advertisingChannelType'] ?? null)) + self::metrics($row, $result['account']);
                }
            } catch (Throwable $error) { $result['coverage']['reason'] = 'invalid_provider_response'; break; }
            foreach ($page_ids as $id => $unused) { $seen_ids[$id] = true; }
            $result['campaigns'] = array_merge($result['campaigns'], $batch); $result['coverage']['pages_fetched']++;
            $result['coverage']['rows_fetched'] = count($result['campaigns']);
            if ($truncated || ($next !== null && count($result['campaigns']) >= self::MAX_ROWS)) { $result['coverage']['reason'] = 'row_limit'; break; }
            if ($next === null) { $result['coverage']['complete'] = true; break; }
            $seen_tokens[$next] = true; $page_token = $next; $result['coverage']['reason'] = 'page_limit';
        }
        return $result;
    }

    private static function post(&$context, $url, $body, $headers, $oauth = false) {
        // This boundary accepts only the two exact endpoints, never URLs from stored credentials/responses.
        $ads_url = 'https://googleads.googleapis.com/' . self::API_VERSION . '/customers/' . self::customer_id($context['customer']) . '/googleAds:search';
        if ($url !== ($oauth ? self::TOKEN_URL : $ads_url)) { return array('failure' => 'invalid_connection'); }
        $remaining = $context['deadline'] - microtime(true);
        if ($context['requests'] >= self::MAX_PAGES + 3 || $remaining < 0.5) { return array('failure' => 'request_limit'); }
        $context['requests']++;
        $limit = $oauth ? 32768 : self::MAX_RESPONSE;
        $response = wp_remote_post($url, array('timeout' => min(4, $remaining), 'redirection' => 0, 'sslverify' => true, 'limit_response_size' => $limit, 'headers' => $headers, 'body' => $body));
        if (is_wp_error($response)) { return array('failure' => 'provider_unavailable'); }
        $status = (int) wp_remote_retrieve_response_code($response); $raw = wp_remote_retrieve_body($response);
        if (!is_string($raw) || strlen($raw) >= $limit) { return array('failure' => 'invalid_provider_response'); }
        $data = json_decode($raw, true, 32);
        if ($status === 401) { return array('failure' => 'reauthorization_required'); }
        if ($status === 429) { return array('failure' => 'rate_limited'); }
        if ($oauth && $status === 400) { return array('failure' => 'reauthorization_required'); }
        if ($status === 403) { return array('failure' => 'permission_required'); }
        if ($status < 200 || $status >= 300 || !is_array($data) || isset($data['error'])) { return array('failure' => 'provider_unavailable'); }
        return array('data' => $data);
    }

    private static function oauth(&$context, $assertion) {
        $body = http_build_query(array('grant_type' => 'urn:ietf:params:oauth:grant-type:jwt-bearer', 'assertion' => $assertion), '', '&', PHP_QUERY_RFC3986);
        $response = self::post($context, self::TOKEN_URL, $body, array('Content-Type' => 'application/x-www-form-urlencoded', 'Accept' => 'application/json'), true);
        if (isset($response['failure'])) { return $response; }
        $token = $response['data']['access_token'] ?? null; $type = $response['data']['token_type'] ?? null; $expires = $response['data']['expires_in'] ?? null;
        if (!is_string($token) || preg_match('/\A[A-Za-z0-9._~+\/=\-]{20,8192}\z/', $token) !== 1 || !is_string($type) || strtolower($type) !== 'bearer' || !is_int($expires) || $expires < 30 || $expires > 86400) { return array('failure' => 'invalid_provider_response'); }
        return array('access_token' => $token);
    }

    private static function query($kind, $from, $to) {
        MSCC_Protocol::range($from, $to, new DateTimeZone('UTC'));
        if ($kind === 'account') { return 'SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone FROM customer LIMIT 1'; }
        $period = " WHERE segments.date BETWEEN '" . $from . "' AND '" . $to . "'";
        if ($kind === 'totals') { return 'SELECT customer.id, customer.currency_code, ' . self::METRIC_FIELDS . ' FROM customer' . $period . ' LIMIT 1'; }
        if ($kind === 'campaigns') { return 'SELECT customer.id, customer.currency_code, campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, ' . self::METRIC_FIELDS . ' FROM campaign' . $period . ' ORDER BY campaign.id'; }
        throw new InvalidArgumentException('Query is not allowlisted.');
    }

    private static function search(&$context, $kind, $from, $to, $page_token = null) {
        $body = array('query' => self::query($kind, $from, $to));
        if ($page_token !== null) { $body['pageToken'] = self::page_token($page_token); }
        $url = 'https://googleads.googleapis.com/' . self::API_VERSION . '/customers/' . self::customer_id($context['customer']) . '/googleAds:search';
        return self::post($context, $url, wp_json_encode($body), array('Content-Type' => 'application/json', 'Accept' => 'application/json', 'Authorization' => 'Bearer ' . $context['access_token']));
    }

    private static function account($value, $expected_id) {
        if (!is_array($value) || self::identifier($value['id'] ?? null) !== $expected_id || !isset($value['currencyCode']) || !is_string($value['currencyCode']) || preg_match('/\A[A-Z]{3}\z/', $value['currencyCode']) !== 1) { throw new RuntimeException('Invalid account response.'); }
        $timezone = $value['timeZone'] ?? null;
        if ($timezone !== null) { if (!is_string($timezone) || strlen($timezone) > 80) { throw new RuntimeException('Invalid timezone.'); } new DateTimeZone($timezone); }
        return array('id' => $expected_id, 'name' => self::label($value['descriptiveName'] ?? '', 500), 'currency' => $value['currencyCode'], 'timezone' => $timezone);
    }

    private static function identifier($value) {
        if ((!is_string($value) && !is_int($value)) || preg_match('/\A[0-9]{1,20}\z/', (string) $value) !== 1) { throw new RuntimeException('Invalid identifier.'); }
        return (string) $value;
    }

    private static function label($value, $maximum) {
        if (!is_string($value) || strlen($value) > $maximum) { throw new RuntimeException('Invalid label.'); }
        return wp_strip_all_tags($value);
    }

    private static function enum_value($value) {
        if (!is_string($value) || preg_match('/\A[A-Z_]{1,100}\z/', $value) !== 1) { throw new RuntimeException('Invalid enum.'); }
        return $value;
    }

    private static function integer($value) {
        if ((!is_string($value) && !is_int($value)) || preg_match('/\A[0-9]{1,16}\z/', (string) $value) !== 1) { throw new RuntimeException('Invalid counter.'); }
        return (string) $value;
    }

    private static function decimal($value) {
        if (is_float($value)) {
            if (!is_finite($value) || abs($value) > 1000000000000) { throw new RuntimeException('Invalid conversion metric.'); }
            // Google conversions/value fields are DOUBLE; retain eight fractional digits for display.
            return rtrim(rtrim(number_format($value, 8, '.', ''), '0'), '.');
        }
        if ((!is_string($value) && !is_int($value)) || preg_match('/\A-?[0-9]{1,16}(?:\.[0-9]{1,8})?\z/', (string) $value) !== 1) { throw new RuntimeException('Invalid conversion metric.'); }
        return (string) $value;
    }

    private static function micros($value) {
        $value = self::integer($value); $digits = str_pad($value, 7, '0', STR_PAD_LEFT);
        return (ltrim(substr($digits, 0, -6), '0') ?: '0') . '.' . substr($digits, -6);
    }

    private static function metrics($row, $account) {
        $customer = $row['customer'] ?? null; $metrics = $row['metrics'] ?? null;
        if (!is_array($customer) || self::identifier($customer['id'] ?? null) !== $account['id'] || ($customer['currencyCode'] ?? null) !== $account['currency'] || !is_array($metrics)) { throw new RuntimeException('Report context mismatch.'); }
        $cost = self::integer($metrics['costMicros'] ?? null);
        return array('spend' => self::micros($cost), 'cost_micros' => $cost, 'impressions' => self::integer($metrics['impressions'] ?? null), 'clicks' => self::integer($metrics['clicks'] ?? null),
            'conversions' => isset($metrics['conversions']) ? self::decimal($metrics['conversions']) : null,
            'conversions_value' => isset($metrics['conversionsValue']) ? self::decimal($metrics['conversionsValue']) : null);
    }

    private static function rows($data, $maximum) {
        // Protobuf JSON may omit an empty repeated results field while returning the fieldMask.
        if (!isset($data['results']) && isset($data['fieldMask']) && is_string($data['fieldMask']) && $data['fieldMask'] !== '') { return array(); }
        if (!isset($data['results']) || !is_array($data['results']) || array_values($data['results']) !== $data['results'] || count($data['results']) > $maximum) { throw new RuntimeException('Invalid report rows.'); }
        return $data['results'];
    }

    private static function page_token($value) {
        if (!is_string($value) || preg_match('/\A[A-Za-z0-9_+=\/-]{1,4096}\z/', $value) !== 1) { throw new RuntimeException('Invalid pagination.'); }
        return $value;
    }

    private static function next_page($data) {
        return !isset($data['nextPageToken']) || $data['nextPageToken'] === '' ? null : self::page_token($data['nextPageToken']);
    }
}
