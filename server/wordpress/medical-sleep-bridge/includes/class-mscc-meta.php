<?php
/** Read-only Meta reporting. No Meta token or raw provider error is returned to the dashboard.
 * Version verified: https://developers.facebook.com/documentation/development/graph-api/changelog
 * Fields: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account
 * Insights: https://developers.facebook.com/documentation/ads-commerce/marketing-api/reference/ad-account/insights
 * Purchases: https://developers.facebook.com/docs/marketing-api/reference/ads-action-stats/
 */
defined('ABSPATH') || exit;

final class MSCC_Meta {
    const OPTION = 'mscc_meta_connection_v1';
    const GRAPH_VERSION = 'v27.0';
    const MAX_PAGES = 5;
    const PAGE_SIZE = 100;
    const MAX_RESPONSE = 1048576;
    const PURCHASE_TYPE = 'omni_purchase';

    public static function boot() {
        add_action('admin_post_mscc_meta_save', array(__CLASS__, 'save'));
        add_action('admin_post_mscc_meta_remove', array(__CLASS__, 'remove'));
    }

    public static function register_routes() {
        register_rest_route(MSCC_Bridge::NAMESPACE, '/meta/summary', array(
            'methods' => 'GET', 'callback' => array(__CLASS__, 'summary'),
            'permission_callback' => array('MSCC_Bridge', 'meta_permission'),
        ));
    }

    private static function admin_guard($nonce) {
        if (!is_ssl() || !current_user_can('manage_options') || ($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
            wp_die('HTTPS and administrator access are required.', '', array('response' => 403));
        }
        check_admin_referer($nonce);
    }

    public static function save() {
        self::admin_guard('mscc_meta_save');
        $id = isset($_POST['meta_account_id']) && is_string($_POST['meta_account_id']) ? wp_unslash($_POST['meta_account_id']) : '';
        $token = isset($_POST['meta_access_token']) && is_string($_POST['meta_access_token']) ? wp_unslash($_POST['meta_access_token']) : '';
        try {
            self::persist($id, $token);
        } catch (Throwable $error) {
            // Never include submitted credentials or crypto/DB diagnostics in an error page.
            wp_die('The connection could not be saved. Check the account ID, token and server encryption support.', '', array('response' => 400));
        }
        wp_safe_redirect(admin_url('tools.php?page=mscc-bridge')); exit;
    }

    public static function remove() {
        self::admin_guard('mscc_meta_remove');
        delete_option(self::OPTION);
        wp_safe_redirect(admin_url('tools.php?page=mscc-bridge')); exit;
    }

    public static function render_settings() {
        if (!current_user_can('manage_options')) { return; }
        echo '<hr><h2>Meta Ads — تقارير للقراءة فقط</h2>';
        if (!is_ssl()) { echo '<p>يلزم HTTPS لحفظ بيانات الاتصال.</p>'; return; }
        $configured = is_array(get_option(self::OPTION, null));
        echo '<p>' . ($configured ? 'بيانات اتصال محفوظة على الخادم. يتم التحقق من صلاحيتها عند تحميل التقرير.' : 'لا توجد بيانات اتصال محفوظة.') . '</p>';
        echo '<p>أدخل رمز وصول بصلاحية ads_read للحساب المحدد. الرمز محفوظ مشفراً ولا يظهر مرة أخرى. الرمز القصير يحتاج إلى تجديد عند انتهاء صلاحيته؛ لا يتم تعديل الإعلانات أو الميزانيات.</p>';
        echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '" autocomplete="off">';
        echo '<input type="hidden" name="action" value="mscc_meta_save">';
        wp_nonce_field('mscc_meta_save');
        echo '<p><label for="mscc-meta-id">معرّف الحساب الإعلاني</label><br><input id="mscc-meta-id" name="meta_account_id" type="text" dir="ltr" required maxlength="34" placeholder="act_123456789" autocomplete="off"></p>';
        echo '<p><label for="mscc-meta-token">رمز الوصول</label><br><input id="mscc-meta-token" name="meta_access_token" type="password" dir="ltr" required maxlength="8192" value="" autocomplete="new-password" class="regular-text"></p>';
        echo '<p><button type="submit" class="button button-primary">حفظ بيانات اتصال Meta</button></p></form>';
        if ($configured) {
            echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '"><input type="hidden" name="action" value="mscc_meta_remove">';
            wp_nonce_field('mscc_meta_remove');
            echo '<p><button type="submit" class="button">حذف اتصال Meta من هذا الخادم</button></p></form>';
            echo '<p>الحذف يمنع التقارير الجديدة من هذا الخادم. لإبطال الرمز لدى Meta استخدم إعدادات Meta.</p>';
        }
    }

    private static function account_id($id) {
        if (!is_string($id) || preg_match('/\A(?:act_)?([1-9][0-9]{4,29})\z/', trim($id), $match) !== 1) {
            throw new InvalidArgumentException('Invalid account identifier.');
        }
        return $match[1];
    }

    private static function valid_token($token) {
        return is_string($token) && preg_match('/\A[A-Za-z0-9._~+\/=\-]{20,8192}\z/', $token) === 1;
    }

    private static function encryption_key() {
        if (!function_exists('openssl_encrypt') || !function_exists('openssl_decrypt') || !in_array('aes-256-gcm', openssl_get_cipher_methods(), true)) {
            throw new RuntimeException('Encryption unavailable.');
        }
        return hash('sha256', 'mscc-meta-v1|' . wp_salt('auth') . '|' . wp_salt('secure_auth'), true);
    }

    private static function persist($id, $token) {
        $id = self::account_id($id);
        $token = trim($token);
        if (!self::valid_token($token)) { throw new InvalidArgumentException('Invalid token.'); }
        $key = self::encryption_key();
        $iv = random_bytes(12); $tag = '';
        $encrypted = openssl_encrypt($token, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag, 'mscc-meta-v1|' . $id, 16);
        if (!is_string($encrypted) || strlen($tag) !== 16) { throw new RuntimeException('Encryption failed.'); }
        $record = array('version' => 1, 'account_id' => $id, 'iv' => base64_encode($iv), 'tag' => base64_encode($tag), 'ciphertext' => base64_encode($encrypted), 'saved_at' => gmdate('c'));
        // false explicitly prevents this encrypted credential from entering alloptions.
        if (!update_option(self::OPTION, $record, false)) { throw new RuntimeException('Storage failed.'); }
    }

    private static function credentials($record) {
        if (!is_array($record) || ($record['version'] ?? null) !== 1) { throw new RuntimeException('Invalid connection.'); }
        $id = self::account_id($record['account_id'] ?? null);
        foreach (array('iv', 'tag', 'ciphertext') as $part) {
            if (!isset($record[$part]) || !is_string($record[$part]) || strlen($record[$part]) > 12000) { throw new RuntimeException('Invalid connection.'); }
        }
        $iv = base64_decode($record['iv'], true); $tag = base64_decode($record['tag'], true); $encrypted = base64_decode($record['ciphertext'], true);
        if (!is_string($iv) || strlen($iv) !== 12 || !is_string($tag) || strlen($tag) !== 16 || !is_string($encrypted)) { throw new RuntimeException('Invalid connection.'); }
        $token = openssl_decrypt($encrypted, 'aes-256-gcm', self::encryption_key(), OPENSSL_RAW_DATA, $iv, $tag, 'mscc-meta-v1|' . $id);
        if (!self::valid_token($token)) { throw new RuntimeException('Invalid connection.'); }
        return array('id' => $id, 'token' => $token);
    }

    private static function envelope($from, $to) {
        return array(
            'schema_version' => 1, 'source' => 'meta_ads',
            'connection' => array('status' => 'not_configured', 'connected' => false, 'read_only' => true),
            'date_range' => array('from' => $from, 'to' => $to, 'basis' => 'meta_reporting', 'timezone' => null),
            'refreshed_at' => gmdate('c'), 'account' => null,
            'coverage' => array('scope' => 'campaign_rows', 'complete' => false, 'metrics_complete' => false, 'pages_fetched' => 0, 'rows_fetched' => 0, 'max_pages' => self::MAX_PAGES, 'reason' => 'not_configured'),
            'metrics' => null, 'campaigns' => array(),
            'attribution' => array('purchase_action_type' => self::PURCHASE_TYPE, 'purchase_action_priority' => array(self::PURCHASE_TYPE), 'window' => '7d_click + 1d_view', 'report_time' => 'conversion',
                'warning' => 'الشراء وقيمته من إسناد Meta خلال 7 أيام بعد النقر أو يوم بعد المشاهدة، بتاريخ التحويل. ليست إيرادات المتجر المؤكدة. نستخدم omni_purchase فقط دون جمع أنواع شراء متداخلة؛ غياب القيمة يعني غير متاح. الوصول الإجمالي من تقرير الحساب ولا يساوي مجموع وصول الحملات.'),
        );
    }

    private static function unavailable($result, $reason) {
        $result['connection']['status'] = $reason === 'reauthorization_required' ? 'reauthorization_required' : 'unavailable';
        $result['connection']['connected'] = false;
        $result['account'] = null; $result['metrics'] = null; $result['campaigns'] = array();
        $result['coverage']['complete'] = false; $result['coverage']['metrics_complete'] = false;
        $result['coverage']['rows_fetched'] = 0; $result['coverage']['reason'] = $reason;
        return $result;
    }

    public static function summary($request) {
        $from = $request->get_param('from'); $to = $request->get_param('to');
        try { MSCC_Protocol::range($from, $to, new DateTimeZone('UTC')); }
        catch (Throwable $error) { return new WP_Error('mscc_meta_dates', 'Choose valid dates covering at most 90 days.', array('status' => 400)); }
        $result = self::envelope($from, $to);
        $record = get_option(self::OPTION, null);
        if ($record === null || $record === false) { return $result; }
        try { $credentials = self::credentials($record); }
        catch (Throwable $error) { return self::unavailable($result, 'reauthorization_required'); }
        // Shared deadline and request cap bound synchronous PHP work, including optional billing.
        $context = array('credentials' => $credentials, 'deadline' => microtime(true) + 15, 'requests' => 0);
        $metadata = self::graph($context, false, array('fields' => 'id,name,currency,timezone_name'));
        if (isset($metadata['failure'])) { return self::unavailable($result, $metadata['failure']); }
        try { $account = self::normalize_account($metadata['data'], $credentials['id']); }
        catch (Throwable $error) { return self::unavailable($result, 'invalid_provider_response'); }
        $result['connection']['status'] = 'connected'; $result['connection']['connected'] = true;
        $result['account'] = $account; $result['date_range']['timezone'] = $account['timezone'];
        $fields = 'account_currency,spend,impressions,clicks,reach,actions,action_values,date_start,date_stop';
        $parameters = array('time_range' => wp_json_encode(array('since' => $from, 'until' => $to)), 'action_attribution_windows' => wp_json_encode(array('7d_click', '1d_view')), 'action_report_time' => 'conversion', 'time_increment' => 'all_days');
        $totals = self::graph($context, true, $parameters + array('level' => 'account', 'fields' => $fields, 'limit' => 1));
        if (isset($totals['failure'])) {
            if ($totals['failure'] === 'reauthorization_required') { return self::unavailable($result, $totals['failure']); }
            $result['coverage']['metrics_reason'] = $totals['failure'];
        } else {
            try {
                $rows = self::data_rows($totals['data'], 1);
                if (!empty($totals['data']['paging']['next'])) { throw new RuntimeException('Unexpected total pages.'); }
                if (count($rows) === 1) {
                    $result['metrics'] = self::normalize_metrics($rows[0], $account['currency'], $from, $to);
                    $result['coverage']['metrics_complete'] = true;
                } else { $result['coverage']['metrics_reason'] = 'no_reported_data'; }
            } catch (Throwable $error) { $result['coverage']['metrics_reason'] = 'invalid_provider_response'; }
        }
        $seen = array(); $cursors = array(); $after = null;
        $result['coverage']['reason'] = null;
        for ($page = 0; $page < self::MAX_PAGES; $page++) {
            $query = $parameters + array('level' => 'campaign', 'fields' => 'campaign_id,campaign_name,objective,' . $fields, 'limit' => self::PAGE_SIZE);
            if ($after !== null) { $query['after'] = $after; }
            $response = self::graph($context, true, $query);
            if (isset($response['failure'])) {
                if ($response['failure'] === 'reauthorization_required') { return self::unavailable($result, $response['failure']); }
                $result['coverage']['reason'] = $response['failure']; break;
            }
            try {
                $rows = self::data_rows($response['data'], self::PAGE_SIZE);
                $batch = array(); $page_ids = array();
                foreach ($rows as $row) {
                    $id = self::account_id($row['campaign_id'] ?? null);
                    if (isset($seen[$id]) || isset($page_ids[$id])) { throw new RuntimeException('Duplicate campaign.'); }
                    $page_ids[$id] = true;
                    $batch[] = array('id' => $id, 'name' => self::label($row['campaign_name'] ?? null, 1000), 'objective' => self::objective($row['objective'] ?? null)) + self::normalize_metrics($row, $account['currency'], $from, $to);
                }
                $next = self::next_cursor($response['data']);
                if ($next !== null && isset($cursors[$next])) { throw new RuntimeException('Repeated cursor.'); }
            } catch (Throwable $error) { $result['coverage']['reason'] = 'invalid_provider_response'; break; }
            foreach ($page_ids as $id => $unused) { $seen[$id] = true; }
            $result['campaigns'] = array_merge($result['campaigns'], $batch);
            $result['coverage']['pages_fetched']++;
            $result['coverage']['rows_fetched'] = count($result['campaigns']);
            if ($next === null) { $result['coverage']['complete'] = true; break; }
            $cursors[$next] = true; $after = $next;
            $result['coverage']['reason'] = 'page_limit';
        }
        // Optional account snapshots are not period spending and are never treated as available cash.
        $billing = self::graph($context, false, array('fields' => 'id,balance,amount_spent,spend_cap'));
        if (isset($billing['failure'])) {
            if ($billing['failure'] === 'reauthorization_required') { return self::unavailable($result, $billing['failure']); }
            $result['account']['financial_status'] = 'unavailable';
        } elseif (($billing['data']['id'] ?? null) === 'act_' . $credentials['id']) {
            $reported = 0;
            foreach (array('balance', 'amount_spent', 'spend_cap') as $field) {
                try { $result['account'][$field . '_minor'] = self::number($billing['data'][$field] ?? null, true); }
                catch (Throwable $error) { $result['account'][$field . '_minor'] = null; }
                if ($result['account'][$field . '_minor'] !== null) { $reported++; }
            }
            $result['account']['financial_status'] = $reported === 3 ? 'reported' : ($reported > 0 ? 'partial' : 'unavailable');
        }
        return $result;
    }

    private static function graph(&$context, $insights, $parameters) {
        $remaining = $context['deadline'] - microtime(true);
        if ($context['requests'] >= self::MAX_PAGES + 3 || $remaining < 0.5) { return array('failure' => 'request_limit'); }
        $context['requests']++;
        // Account ID is validated again at the network boundary. Provider paging URLs are never used.
        try { $id = self::account_id($context['credentials']['id']); }
        catch (Throwable $error) { return array('failure' => 'invalid_connection'); }
        $url = 'https://graph.facebook.com/' . self::GRAPH_VERSION . '/act_' . $id . ($insights ? '/insights' : '') . '?' . http_build_query($parameters, '', '&', PHP_QUERY_RFC3986);
        $response = wp_remote_get($url, array('timeout' => min(4, $remaining), 'redirection' => 0, 'sslverify' => true, 'limit_response_size' => self::MAX_RESPONSE, 'headers' => array('Authorization' => 'Bearer ' . $context['credentials']['token'], 'Accept' => 'application/json')));
        if (is_wp_error($response)) { return array('failure' => 'provider_unavailable'); }
        $status = (int) wp_remote_retrieve_response_code($response);
        $body = wp_remote_retrieve_body($response);
        if (!is_string($body) || strlen($body) >= self::MAX_RESPONSE) { return array('failure' => 'invalid_provider_response'); }
        $data = json_decode($body, true, 32);
        if ($status === 401 || (is_array($data) && isset($data['error']) && (int) ($data['error']['code'] ?? 0) === 190)) { return array('failure' => 'reauthorization_required'); }
        if ($status === 429) { return array('failure' => 'rate_limited'); }
        if ($status < 200 || $status >= 300 || !is_array($data) || isset($data['error'])) { return array('failure' => 'provider_unavailable'); }
        return array('data' => $data);
    }

    private static function normalize_account($data, $id) {
        if (($data['id'] ?? null) !== 'act_' . $id || !isset($data['currency']) || !is_string($data['currency']) || preg_match('/\A[A-Z]{3}\z/', $data['currency']) !== 1) { throw new RuntimeException('Invalid account.'); }
        $timezone = $data['timezone_name'] ?? null;
        if ($timezone !== null) {
            if (!is_string($timezone) || strlen($timezone) > 80) { throw new RuntimeException('Invalid timezone.'); }
            new DateTimeZone($timezone);
        }
        return array('id' => 'act_' . $id, 'name' => self::label($data['name'] ?? null), 'currency' => $data['currency'], 'timezone' => $timezone, 'balance_minor' => null, 'amount_spent_minor' => null, 'spend_cap_minor' => null, 'financial_status' => 'unavailable',
            'financial_definitions' => array('balance_minor' => 'bill_amount_due_not_available_cash', 'amount_spent_minor' => 'account_spending_limit_basis_not_selected_period', 'spend_cap_minor' => 'account_spending_limit_zero_means_no_limit_not_available_cash', 'unit' => 'meta_account_currency_minor_units'));
    }

    private static function label($value, $maximum = 500) {
        if (!is_string($value) || strlen($value) > $maximum) { throw new RuntimeException('Invalid label.'); }
        return wp_strip_all_tags($value);
    }

    private static function objective($value) {
        if (!is_string($value) || preg_match('/\A[A-Z_]{1,100}\z/', $value) !== 1) { throw new RuntimeException('Invalid objective.'); }
        return $value;
    }

    private static function number($value, $integer = false) {
        if (!is_string($value) && !is_int($value)) { throw new RuntimeException('Invalid number.'); }
        $value = (string) $value;
        if (preg_match($integer ? '/\A[0-9]{1,16}\z/' : '/\A[0-9]{1,16}(?:\.[0-9]{1,8})?\z/', $value) !== 1) { throw new RuntimeException('Invalid number.'); }
        return $value;
    }

    private static function action_values($values) {
        if ($values === null) { return array(); }
        if (!is_array($values) || count($values) > 500) { throw new RuntimeException('Invalid action list.'); }
        $result = array(); $seen = array();
        foreach ($values as $value) {
            $type = $value['action_type'] ?? null;
            if (!is_string($type) || preg_match('/\A[A-Za-z0-9_.:-]{1,160}\z/', $type) !== 1 || isset($seen[$type])) { throw new RuntimeException('Invalid action type.'); }
            $seen[$type] = true;
            $result[] = array('action_type' => $type, 'value' => self::number($value['value'] ?? null));
        }
        return $result;
    }

    private static function purchase($values) {
        foreach ($values as $value) { if ($value['action_type'] === self::PURCHASE_TYPE) { return $value['value']; } }
        return null;
    }

    private static function normalize_metrics($row, $currency, $from, $to) {
        if (!is_array($row) || ($row['account_currency'] ?? null) !== $currency || ($row['date_start'] ?? null) !== $from || ($row['date_stop'] ?? null) !== $to) { throw new RuntimeException('Report context mismatch.'); }
        $actions = self::action_values($row['actions'] ?? null); $values = self::action_values($row['action_values'] ?? null);
        return array('spend' => self::number($row['spend'] ?? null), 'impressions' => self::number($row['impressions'] ?? null, true), 'clicks' => self::number($row['clicks'] ?? null, true), 'reach' => isset($row['reach']) ? self::number($row['reach'], true) : null,
            'purchases' => self::purchase($actions), 'purchase_value' => self::purchase($values), 'actions' => $actions, 'action_values' => $values);
    }

    private static function data_rows($data, $limit) {
        if (!isset($data['data']) || !is_array($data['data']) || count($data['data']) > $limit || array_values($data['data']) !== $data['data']) { throw new RuntimeException('Invalid report.'); }
        return $data['data'];
    }

    private static function next_cursor($data) {
        if (empty($data['paging']['next'])) { return null; }
        $cursor = $data['paging']['cursors']['after'] ?? null;
        if (!is_string($cursor) || preg_match('/\A[A-Za-z0-9_+=\/-]{1,2048}\z/', $cursor) !== 1) { throw new RuntimeException('Invalid pagination.'); }
        return $cursor;
    }
}
