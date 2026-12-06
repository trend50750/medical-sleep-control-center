<?php
/** Same-origin administrator gateway. Existing Pages/PKCE access remains unchanged. */
defined('ABSPATH') || exit;

final class MSCC_Dashboard {
    const VERSION = '0.5.0';
    const ORIGIN = 'https://dashboard.medicalsleep.com.sa';
    const HOST = 'dashboard.medicalsleep.com.sa';
    const CLIENT = 'medical-sleep-admin-dashboard';
    const CALLBACK = 'https://dashboard.medicalsleep.com.sa/index.php?mscc_action=callback';
    const COOKIE = '__Host-mscc-session';
    const PENDING_COOKIE = '__Host-mscc-pending';
    const ABSOLUTE_TTL = 28800;
    const IDLE_TTL = 3600;
    const PENDING_TTL = 300;
    const CODE_TTL = 60;

    public static function boot() {
        add_action('admin_post_mscc_dashboard_authorize', array(__CLASS__, 'authorize'));
        add_action('admin_post_nopriv_mscc_dashboard_authorize', array(__CLASS__, 'authorize'));
    }

    private static function table() { global $wpdb; return $wpdb->prefix . 'mscc_bridge_auth'; }
    private static function error($code, $message, $status) { return new WP_Error($code, $message, array('status'=>$status)); }
    private static function opaque($value) { return is_string($value) && preg_match('/\A[A-Za-z0-9_-]{43}\z/', $value) === 1; }
    private static function now() { return time(); }

    public static function environment_allowed($server) {
        return is_array($server)
            && isset($server['HTTP_HOST']) && is_string($server['HTTP_HOST']) && strtolower($server['HTTP_HOST']) === self::HOST
            && ((!empty($server['HTTPS']) && $server['HTTPS'] !== 'off') || (isset($server['SERVER_PORT']) && (string)$server['SERVER_PORT'] === '443'));
    }

    public static function cookie_options($expires) {
        return array('expires'=>(int)$expires, 'path'=>'/', 'secure'=>true, 'httponly'=>true, 'samesite'=>'Lax');
    }

    private static function cookie($name, $value, $expires) {
        setcookie($name, $value, self::cookie_options($expires));
    }

    private static function save($kind, $payload, $expires) {
        global $wpdb;
        $secret = MSCC_Protocol::opaque_secret();
        $row = array('key_hash'=>hash('sha256',$secret), 'kind'=>$kind, 'user_id'=>(int)($payload['user_id'] ?? 0), 'payload'=>wp_json_encode($payload), 'expires_at'=>(int)$expires);
        if (!$wpdb->insert(self::table(), $row, array('%s','%s','%d','%s','%d'))) { return self::error('mscc_storage','Authorization storage is unavailable.',503); }
        $wpdb->query($wpdb->prepare('DELETE FROM '.self::table().' WHERE expires_at <= %d LIMIT 200', self::now()));
        return $secret;
    }

    private static function read($secret, $kind) {
        global $wpdb;
        if (!self::opaque($secret)) { return null; }
        $row = $wpdb->get_row($wpdb->prepare('SELECT payload, expires_at FROM '.self::table().' WHERE key_hash = %s AND kind = %s AND expires_at > %d',hash('sha256',$secret),$kind,self::now()), ARRAY_A);
        if (!$row) { return null; }
        $payload = json_decode($row['payload'],true);
        if (!is_array($payload)) { return null; }
        return array('payload'=>$payload,'expires_at'=>(int)$row['expires_at']);
    }

    private static function consume($secret, $kind) {
        global $wpdb;
        return $wpdb->query($wpdb->prepare('DELETE FROM '.self::table().' WHERE key_hash = %s AND kind = %s AND expires_at > %d',hash('sha256',$secret),$kind,self::now())) === 1;
    }

    private static function remove($secret, $kind) {
        global $wpdb;
        if (!self::opaque($secret)) { return true; }
        return $wpdb->delete(self::table(),array('key_hash'=>hash('sha256',$secret),'kind'=>$kind),array('%s','%s')) !== false;
    }

    private static function rate_limit($key, $limit, $window) {
        $bucket='mscc_dash_rl_'.substr(hash_hmac('sha256',$key.':'.(int)floor(self::now()/$window),wp_salt('nonce')),0,32);
        $count=(int)get_transient($bucket);
        if ($count >= $limit) { return false; }
        set_transient($bucket,$count+1,$window+1);
        return true;
    }

    private static function connection_fingerprints() {
        $result=array();
        foreach (array('meta_read'=>MSCC_Meta::OPTION,'google_read'=>MSCC_Google::OPTION,'seo_read'=>MSCC_SEO::OPTION) as $scope=>$option) {
            $value=get_option($option,null);
            $result[$scope]=is_array($value) ? hash_hmac('sha256',wp_json_encode($value),wp_salt('auth')) : '';
        }
        // SEO service credentials are part of the Google connection and must stay bound too.
        if ($result['seo_read'] !== '') { $result['seo_read']=hash_hmac('sha256',$result['seo_read'].':'.$result['google_read'],wp_salt('auth')); }
        return $result;
    }

    public static function authorization_valid($input) {
        return is_array($input)
            && ($input['client_id'] ?? '') === self::CLIENT
            && ($input['redirect_uri'] ?? '') === self::CALLBACK
            && ($input['code_challenge_method'] ?? '') === 'S256'
            && self::opaque($input['code_challenge'] ?? null)
            && self::opaque($input['state'] ?? null);
    }

    public static function begin_login() {
        $remote=isset($_SERVER['REMOTE_ADDR']) && is_string($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : 'unknown';
        if (!self::rate_limit('start:'.$remote,20,300)) { return self::error('mscc_rate','Please wait before trying to sign in again.',429); }
        $state=MSCC_Protocol::opaque_secret(); $verifier=MSCC_Protocol::opaque_secret();
        $secret=self::save('pending',array('state'=>$state,'verifier'=>$verifier),self::now()+self::PENDING_TTL);
        if (is_wp_error($secret)) { return $secret; }
        self::remove($_COOKIE[self::PENDING_COOKIE] ?? '', 'pending');
        self::cookie(self::PENDING_COOKIE,$secret,self::now()+self::PENDING_TTL);
        return add_query_arg(array('action'=>'mscc_dashboard_authorize','client_id'=>self::CLIENT,'redirect_uri'=>self::CALLBACK,'code_challenge_method'=>'S256','code_challenge'=>rtrim(strtr(base64_encode(hash('sha256',$verifier,true)),'+/','-_'),'='),'state'=>$state),admin_url('admin-post.php'));
    }

    public static function authorize() {
        if (!is_ssl() || !in_array($_SERVER['REQUEST_METHOD'] ?? '',array('GET','POST'),true)) { wp_die('HTTPS GET or POST required.','Access denied',array('response'=>403)); }
        $source=($_SERVER['REQUEST_METHOD']==='POST') ? $_POST : $_GET;
        $input=array();
        foreach (array('client_id','redirect_uri','code_challenge_method','code_challenge','state') as $key) { $input[$key]=isset($source[$key]) && is_string($source[$key]) ? wp_unslash($source[$key]) : ''; }
        self::headers(false);
        // The POST redirects to a fixed related host; permit only that exact form-action target.
        header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ".self::ORIGIN."; frame-ancestors 'none'; base-uri 'none'");
        if (!self::authorization_valid($input)) { wp_die('Invalid dashboard authorization request.','Access denied',array('response'=>400)); }
        if (!is_user_logged_in()) {
            $return=add_query_arg(array_merge(array('action'=>'mscc_dashboard_authorize'),$input),admin_url('admin-post.php'));
            wp_safe_redirect(wp_login_url($return)); exit;
        }
        if (!current_user_can('manage_options') || !function_exists('wc_get_orders')) { wp_die('An administrator account and WooCommerce are required.','Access denied',array('response'=>403)); }
        $versions=self::connection_fingerprints();
        if ($_SERVER['REQUEST_METHOD']==='POST') {
            check_admin_referer('mscc_dashboard_authorize');
            if (isset($_POST['deny'])) { wp_redirect(self::CALLBACK.'&error=access_denied&state='.rawurlencode($input['state']),303); exit; }
            if (($_POST['approve'] ?? '') !== '1') { wp_die('Approval is required.','Access denied',array('response'=>400)); }
            if (!self::rate_limit('authorize:'.get_current_user_id(),10,300)) { wp_die('Please wait before trying again.','Rate limit',array('response'=>429)); }
            $user=wp_get_current_user(); $token=wp_get_session_token();
            $payload=array('user_id'=>(int)$user->ID,'session_hash'=>hash('sha256',$token),'password_fingerprint'=>wp_hash($user->user_pass,'auth'),'challenge'=>$input['code_challenge'],'state'=>$input['state'],'capabilities'=>array('woo_read'=>true),'connections'=>array());
            if (!$token || !MSCC_Bridge::dashboard_binding_valid($payload)) { wp_die('The WordPress login session is unavailable.','Access denied',array('response'=>403)); }
            foreach ($versions as $scope=>$version) {
                $posted=isset($_POST[$scope]) && is_string($_POST[$scope]) ? wp_unslash($_POST[$scope]) : '';
                $allowed=$version!=='' && $posted!=='' && hash_equals($version,$posted);
                $payload['capabilities'][$scope]=$allowed;
                if ($allowed) { $payload['connections'][$scope]=$version; }
            }
            $sessions=get_user_meta($user->ID,'session_tokens',true); $session=$sessions[$payload['session_hash']];
            $payload['wp_expires_at']=is_int($session) ? $session : (int)$session['expiration'];
            $code=self::save('dashcode',$payload,self::now()+self::CODE_TTL);
            if (is_wp_error($code)) { wp_die('Authorization storage is unavailable.','Unavailable',array('response'=>503)); }
            wp_redirect(self::CALLBACK.'&code='.rawurlencode($code).'&state='.rawurlencode($input['state']),303); exit;
        }
        echo '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>دخول إدارة ميديكال سليب</title><style>body{font:18px/1.8 system-ui;background:#f1f6f4;color:#173f3b;padding:32px}main{max-width:680px;margin:auto;padding:30px;background:white;border-radius:18px}button{font:inherit;padding:10px 18px;margin:8px;cursor:pointer}</style><main><h1>دخول مركز إدارة ميديكال سليب</h1><p>تفعيل جلسة أدمن للقراءة على الصب دومين الخاص بالمتجر. تستمر حتى ٨ ساعات، وتنتهي بعد ساعة من عدم الاستخدام أو عند انتهاء جلسة WordPress.</p><p>تشمل ملخص الطلبات والمنتجات، والتقارير المفعّلة حاليًا أدناه. لا تتيح تعديل المتجر أو الإعلانات، ولا تعرض بيانات تواصل العملاء.</p><p dir="ltr">'.esc_html(self::ORIGIN).'</p><form method="post" action="'.esc_url(admin_url('admin-post.php')).'"><input type="hidden" name="action" value="mscc_dashboard_authorize">';
        wp_nonce_field('mscc_dashboard_authorize');
        foreach ($input as $key=>$value) { echo '<input type="hidden" name="'.esc_attr($key).'" value="'.esc_attr($value).'">'; }
        foreach ($versions as $scope=>$version) {
            if ($version==='') { continue; }
            $labels=array('meta_read'=>'تقارير Meta','google_read'=>'تقارير Google Ads','seo_read'=>'تقارير SEO والمقالات');
            echo '<p>✓ '.esc_html($labels[$scope]).'</p><input type="hidden" name="'.esc_attr($scope).'" value="'.esc_attr($version).'">';
        }
        echo '<button type="submit" name="approve" value="1">دخول لوحة الإدارة</button><button type="submit" name="deny" value="1">إلغاء</button></form></main></html>'; exit;
    }

    /** Returns the new session secret only to the PHP caller, never as JSON. */
    public static function complete_login($pending_secret, $input) {
        $pending=self::read($pending_secret,'pending');
        if (!$pending || !is_array($input) || !self::opaque($input['state'] ?? null) || !hash_equals($pending['payload']['state'],$input['state'])) { return self::error('mscc_state','The login request is invalid or expired.',401); }
        if (isset($input['error'])) { self::remove($pending_secret,'pending'); return self::error('mscc_denied','Login was not approved.',403); }
        $code=self::read($input['code'] ?? null,'dashcode');
        if (!$code || !isset($code['payload']['challenge'],$code['payload']['state'],$code['payload']['wp_expires_at']) || !hash_equals($code['payload']['state'],$input['state']) || !MSCC_Protocol::proof_valid($pending['payload']['verifier'],$code['payload']['challenge']) || !MSCC_Bridge::dashboard_binding_valid($code['payload'])) { return self::error('mscc_grant','The login code is invalid, expired, or already used.',401); }
        if (!self::consume($pending_secret,'pending') || !self::consume($input['code'],'dashcode')) { return self::error('mscc_grant','The login code is invalid, expired, or already used.',401); }
        $payload=$code['payload']; unset($payload['challenge'],$payload['state']);
        $expires=min(self::now()+self::ABSOLUTE_TTL,(int)$payload['wp_expires_at']);
        $payload['absolute_expires_at']=$expires;
        $payload['csrf']=MSCC_Protocol::opaque_secret();
        return self::save('dashsess',$payload,min($expires,self::now()+self::IDLE_TTL));
    }

    private static function session($secret, $touch=true) {
        global $wpdb;
        $record=self::read($secret,'dashsess');
        if (!$record || !isset($record['payload']['absolute_expires_at'],$record['payload']['csrf'],$record['payload']['capabilities'],$record['payload']['connections']) || !self::opaque($record['payload']['csrf']) || $record['payload']['absolute_expires_at']<=self::now() || !MSCC_Bridge::dashboard_binding_valid($record['payload'])) { return self::error('mscc_auth','Sign in with the store administrator account.',401); }
        $p=$record['payload'];
        if ($touch) {
            $next=min((int)$p['absolute_expires_at'],self::now()+self::IDLE_TTL);
            // UPDATE rather than INSERT: a concurrent logout cannot resurrect a deleted session.
            $updated=$wpdb->query($wpdb->prepare('UPDATE '.self::table().' SET expires_at = GREATEST(expires_at, %d) WHERE key_hash = %s AND kind = %s AND expires_at > %d',$next,hash('sha256',$secret),'dashsess',self::now()));
            if ($updated===false) { return self::error('mscc_storage','Session storage is unavailable.',503); }
            $current=self::read($secret,'dashsess');
            if (!$current) { return self::error('mscc_auth','The administrator session was ended.',401); }
            $record['expires_at']=$current['expires_at'];
        }
        return $record;
    }

    public static function api($method, $route, $params, $headers, $secret) {
        if (!is_string($method) || !is_string($route) || !is_array($params) || !is_array($headers)) { return self::error('mscc_request','Invalid request.',400); }
        $origin=$headers['origin'] ?? '';
        if (!is_string($origin) || ($origin!=='' && $origin!==self::ORIGIN) || ($method!=='GET' && $origin!==self::ORIGIN)) { return self::error('mscc_origin','Request origin is not authorized.',403); }
        if (($route==='logout' && $method!=='POST') || ($route!=='logout' && $method!=='GET')) { return self::error('mscc_method','Method not allowed.',405); }
        $record=self::session($secret,false);
        if (is_wp_error($record)) { return $record; }
        $p=$record['payload'];
        if ($route!=='session') {
            $csrf=$headers['csrf'] ?? '';
            if (!is_string($csrf) || !hash_equals($p['csrf'],$csrf)) { return self::error('mscc_csrf','Reload the dashboard before retrying.',403); }
        }
        if (!self::rate_limit('read:'.hash('sha256',$secret),120,60)) { return self::error('mscc_rate','Too many dashboard requests.',429); }
        if ($route==='logout') {
            if (!self::remove($secret,'dashsess')) { return self::error('mscc_storage','Could not confirm sign out. Please retry.',503); }
            return array('revoked'=>true);
        }
        $record=self::session($secret,true);
        if (is_wp_error($record)) { return $record; }
        if ($route==='session') {
            return array('schema_version'=>1,'authenticated'=>true,'site'=>array('url'=>home_url('/'),'name'=>get_bloginfo('name'),'timezone'=>wp_timezone_string(),'currency'=>get_woocommerce_currency()),'expires_at'=>gmdate('c',(int)$p['absolute_expires_at']),'idle_expires_at'=>gmdate('c',$record['expires_at']),'csrf_token'=>$p['csrf'],'capabilities'=>$p['capabilities']);
        }
        $routes=array(
            'summary'=>array('woo_read',array('MSCC_Bridge','summary'),array('from','to')),
            'orders'=>array('woo_read',array('MSCC_Bridge','orders'),array('from','to','page','page_size')),
            'products'=>array('woo_read',array('MSCC_Bridge','products'),array('page','page_size')),
            'meta/summary'=>array('meta_read',array('MSCC_Meta','summary'),array('from','to')),
            'google/summary'=>array('google_read',array('MSCC_Google','summary'),array('from','to')),
            'seo/search'=>array('seo_read',array('MSCC_SEO','search'),array('from','to','dimension')),
            'seo/analytics'=>array('seo_read',array('MSCC_SEO','analytics'),array('from','to','report')),
            'seo/articles'=>array('seo_read',array('MSCC_SEO','articles'),array('page'))
        );
        if (!isset($routes[$route])) { return self::error('mscc_route','Report not found.',404); }
        list($scope,$callback,$allowed)=$routes[$route];
        if (($p['capabilities'][$scope] ?? false)!==true) { return self::error('mscc_scope','Sign in again to approve this reporting source.',403); }
        if ($scope!=='woo_read') {
            $versions=self::connection_fingerprints();
            if (!isset($p['connections'][$scope]) || $versions[$scope]==='' || !hash_equals($p['connections'][$scope],$versions[$scope])) { return self::error('mscc_scope','The reporting connection changed. Sign in again.',403); }
        }
        if (array_diff(array_keys($params),$allowed)) { return self::error('mscc_request','Unsupported report parameters.',400); }
        if (!function_exists('wc_get_orders') || !is_callable($callback)) { return self::error('mscc_unavailable','The report service is unavailable.',503); }
        $request=new WP_REST_Request('GET','/mscc/v1/'.$route);
        $request->set_query_params($params);
        return call_user_func($callback,$request);
    }

    public static function headers($json=false) {
        foreach (array('Access-Control-Allow-Origin','Access-Control-Allow-Credentials','Access-Control-Allow-Methods','Access-Control-Allow-Headers') as $h) { header_remove($h); }
        header('Cache-Control: private, no-store, max-age=0'); header('Pragma: no-cache');
        header('X-Content-Type-Options: nosniff'); header('Referrer-Policy: no-referrer'); header('X-Frame-Options: DENY');
        header('Content-Security-Policy: default-src \'self\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data:; font-src \'self\'; connect-src \'self\'; frame-ancestors \'none\'; base-uri \'none\'; form-action \'self\'');
        header('Content-Type: '.($json ? 'application/json' : 'text/html').'; charset=UTF-8');
    }

    public static function serve_api() {
        self::headers(true);
        if (!self::environment_allowed($_SERVER)) { self::output(self::error('mscc_host','HTTPS dashboard host required.',403)); }
        $route=isset($_GET['route']) && is_string($_GET['route']) ? wp_unslash($_GET['route']) : '';
        $params=wp_unslash($_GET); unset($params['route']);
        $headers=array('origin'=>$_SERVER['HTTP_ORIGIN'] ?? '', 'csrf'=>$_SERVER['HTTP_X_MSCC_CSRF'] ?? '');
        try { $result=self::api($_SERVER['REQUEST_METHOD'] ?? '',$route,$params,$headers,$_COOKIE[self::COOKIE] ?? ''); }
        catch (Throwable $e) { $result=self::error('mscc_unavailable','The report service is temporarily unavailable.',503); }
        if (!is_wp_error($result) && $route==='logout') { self::cookie(self::COOKIE,'',self::now()-3600); }
        self::output($result);
    }

    private static function output($result) {
        if (is_wp_error($result)) {
            $data=$result->get_error_data(); http_response_code(is_array($data) && isset($data['status']) ? (int)$data['status'] : 500);
            echo wp_json_encode(array('code'=>$result->get_error_code(),'message'=>$result->get_error_message()));
        } else { echo wp_json_encode($result); }
        exit;
    }

    public static function serve_index($directory) {
        self::headers(false);
        if (!self::environment_allowed($_SERVER) || ($_SERVER['REQUEST_METHOD'] ?? '')!=='GET') { http_response_code(403); echo 'HTTPS dashboard GET required.'; exit; }
        $action=isset($_GET['mscc_action']) && is_string($_GET['mscc_action']) ? $_GET['mscc_action'] : '';
        if ($action==='login') {
            $url=self::begin_login();
            if (is_wp_error($url)) { self::login_page('تعذر بدء الدخول الآن. انتظر قليلًا ثم أعد المحاولة.'); }
            wp_redirect($url,303); exit;
        }
        if ($action==='callback') {
            $result=self::complete_login($_COOKIE[self::PENDING_COOKIE] ?? '',wp_unslash($_GET));
            self::cookie(self::PENDING_COOKIE,'',self::now()-3600);
            if (is_wp_error($result)) { wp_redirect(self::ORIGIN.'/?login=failed',303); exit; }
            self::remove($_COOKIE[self::COOKIE] ?? '', 'dashsess');
            $record=self::read($result,'dashsess');
            self::cookie(self::COOKIE,$result,(int)$record['payload']['absolute_expires_at']);
            wp_redirect(self::ORIGIN.'/',303); exit;
        }
        if ($action!=='') { http_response_code(404); echo 'Not found.'; exit; }
        $record=self::session($_COOKIE[self::COOKIE] ?? '',false);
        if (is_wp_error($record)) { self::login_page(isset($_GET['login']) ? 'تعذر إكمال الدخول أو انتهت مهلة التحقق. حاول مرة أخرى.' : ''); }
        $file=rtrim($directory,'/\\').'/app.html';
        if (!is_file($file) || !is_readable($file)) { http_response_code(503); echo 'Dashboard assets are unavailable.'; exit; }
        readfile($file); exit;
    }

    private static function login_page($message='') {
        echo '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>ميديكال سليب | دخول الإدارة</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.8 system-ui;background:#edf4f1;color:#193d36}main{box-sizing:border-box;width:min(92%,480px);padding:40px;background:white;border:1px solid #dce8e1;border-radius:24px;box-shadow:0 16px 60px #173d3610}img{width:130px;display:block;margin:0 auto 28px}h1{font-size:28px;margin:8px 0}p{color:#61776f}a{display:block;text-align:center;margin:24px 0 12px;padding:13px;background:#1c6356;color:white;text-decoration:none;border-radius:12px;font-weight:700}small{color:#6e8079}.note{padding:10px;background:#fff4e0;border-radius:8px}</style></head><body><main><img src="assets/logo.png" alt="ميديكال سليب"><small>MEDICAL SLEEP CONTROL CENTER</small><h1>أهلًا بك في مركز الإدارة</h1><p>دخول خاص بمسؤول المتجر لعرض بيانات المبيعات والتسويق وSEO.</p>';
        if ($message!=='') { echo '<p class="note" role="alert">'.esc_html($message).'</p>'; }
        echo '<a href="index.php?mscc_action=login">الدخول بحساب أدمن المتجر</a><small>استخدم اسم المستخدم وكلمة المرور لحساب WordPress المسؤول. تُستكمل عملية الدخول داخل موقع ميديكال سليب.</small></main></body></html>'; exit;
    }
}
