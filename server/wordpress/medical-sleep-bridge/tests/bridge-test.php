<?php
// Deterministic boundary doubles; these tests do not claim a real WP/MySQL installation.
define('ABSPATH', __DIR__ . '/'); define('ARRAY_A', 'ARRAY_A');
class WP_Error { public $code; public $message; public $data; public function __construct($code, $message, $data) { $this->code=$code; $this->message=$message; $this->data=$data; } }
class FormCaptured extends RuntimeException {} class Redirected extends RuntimeException {} class Denied extends RuntimeException {}
class WP_User_Meta_Session_Tokens {}
class WP_Session_Tokens { public static function get_instance($id) { return new WP_User_Meta_Session_Tokens(); } }
class Request { private $params; private $headers; public function __construct($params=array(), $headers=array()) { $this->params=$params; $this->headers=$headers; } public function get_param($name) { return $this->params[$name] ?? null; } public function get_json_params() { return $this->params; } public function get_header($name) { return $this->headers[$name] ?? ''; } }
class FakeDB {
    public $prefix='wp_'; public $rows=array();
    public function prepare($sql, ...$args) { return array($sql, $args); }
    public function get_row($query, $mode) { list($sql,$args)=$query; $row=$this->rows[$args[0]] ?? null; return $row && $row['kind']===$args[1] && $row['expires_at']>$args[2] ? $row : null; }
    public function query($query) {
        list($sql,$args)=$query;
        if (strpos($sql, 'WHERE key_hash') !== false) { $row=$this->rows[$args[0]] ?? null; if ($row && $row['kind']===$args[1] && $row['expires_at']>$args[2]) { unset($this->rows[$args[0]]); return 1; } return 0; }
        return 0;
    }
    public function insert($table, $row, $formats) { $this->rows[$row['key_hash']]=$row; return 1; }
    public function delete($table, $where, $formats) { unset($this->rows[$where['key_hash']]); return 1; }
}
$wpdb=new FakeDB(); $user=(object)array('ID'=>7,'user_pass'=>'synthetic-password-hash'); $capability=true; $https=true; $sessions=array('synthetic-session-hash'=>array('expiration'=>time()+3600)); $transients=array(); $registered=array(); $options=array(); $capture_form=false; $nonce=true;
function add_action(...$args) {} function add_filter(...$args) {} function register_activation_hook(...$args) {} function register_deactivation_hook(...$args) {}
function register_rest_route($ns,$path,$args) { global $registered; $registered[$path]=$args; }
function is_wp_error($value) { return $value instanceof WP_Error; }
function is_ssl() { global $https; return $https; }
function wp_hash($value,$scheme='') { return hash_hmac('sha256',$value,'synthetic-test-salt'); }
function wp_salt($scheme) { return 'synthetic-test-salt'; }
function get_userdata($id) { global $user; return $id===7 ? $user : false; }
function user_can($u,$cap) { global $capability; return $capability && $cap==='manage_options'; }
function get_user_meta($id,$key,$single) { global $sessions; return $sessions; }
function get_option($key,$default=false) { global $options; return $options[$key] ?? $default; }
function is_user_logged_in() { return true; }
function current_user_can($cap) { global $capability; return $capability && $cap==='manage_options'; }
function get_current_user_id() { return 7; }
function wp_get_current_user() { global $user; return $user; }
function wp_get_session_token() { return 'synthetic-raw-wordpress-session'; }
function wp_unslash($value) { return stripslashes($value); }
function nocache_headers() {}
function check_admin_referer($action) { global $nonce; if (!$nonce) { throw new Denied('Invalid nonce.'); } }
function wp_die($message,$title='',$args=array()) { throw new Denied($message); }
function wp_redirect($url,$status=302) { throw new Redirected($url); }
function admin_url($path) { return 'https://example.test/wp-admin/'.$path; }
function esc_html($value) { return htmlspecialchars($value,ENT_QUOTES); }
function esc_url($value) { return htmlspecialchars($value,ENT_QUOTES); }
function esc_attr($value) { return htmlspecialchars($value,ENT_QUOTES); }
function wp_nonce_field($action) { global $capture_form; if ($capture_form) { throw new FormCaptured(); } }
function wp_json_encode($value) { return json_encode($value); }
function get_transient($key) { global $transients; return $transients[$key] ?? false; }
function set_transient($key,$value,$ttl) { global $transients; $transients[$key]=$value; }
function home_url($path) { return 'https://example.test'.$path; }
function get_bloginfo($key) { return 'Synthetic test store'; }
function wp_timezone_string() { return 'Asia/Riyadh'; }
function wp_timezone() { return new DateTimeZone(wp_timezone_string()); }
function get_woocommerce_currency() { return 'SAR'; }
function wc_get_price_decimals() { return 2; }
function wp_strip_all_tags($value) { return strip_tags($value); }
function esc_url_raw($value) { return $value; }
function wc_get_order_statuses() { return array('wc-processing'=>'Processing','wc-completed'=>'Completed','wc-pending'=>'Pending','wc-cancelled'=>'Cancelled','wc-refunded'=>'Refunded','wc-checkout-draft'=>'Draft'); }
class Order {
    public $id; public $status; private $total; private $refund; private $paid; private $currency;
    public function __construct($id,$status,$total,$refund,$paid,$currency='SAR') { $this->id=$id;$this->status=$status;$this->total=$total;$this->refund=$refund;$this->paid=$paid;$this->currency=$currency; }
    public function get_id(){return $this->id;} public function get_order_number(){return (string)$this->id;} public function get_status(){return $this->status;}
    public function get_date_created(){return null;} public function get_date_paid(){return $this->paid ? new FakeDate() : null;} public function get_currency(){return $this->currency;}
    public function get_total(){return $this->total;} public function get_total_refunded(){return $this->refund;} public function get_payment_method_title(){return 'Synthetic gateway';} public function get_item_count(){return 1;}
}
class FakeDate { public function date($format) { return '2026-12-05T12:00:00+03:00'; } }
$fixtures=array(new Order(1,'processing','115.00','10.00',true),new Order(2,'pending','200.00','0.00',false),new Order(3,'refunded','50.00','50.00',true),new Order(4,'completed','99.00','0.00',true,'USD'),new Order(5,'checkout-draft','1000.00','0.00',false),new Order(6,'cancelled','123.00','0.00',false));
$forced_total=null;
function wc_get_orders($args) {
    global $fixtures,$forced_total;
    $filtered=array_values(array_filter($fixtures,function($order) use($args){return in_array('wc-'.$order->status,$args['status'],true);}));
    $total=$forced_total ?? count($filtered); $page=$args['page'] ?? 1;
    $selected=array_slice($filtered,($page-1)*$args['limit'],$args['limit']);
    if ($args['return']==='ids'){$selected=array_map(function($order){return $order->id;},$selected);}
    return (object)array('orders'=>$selected,'total'=>$total,'max_num_pages'=>(int)ceil($total/$args['limit']));
}
require_once dirname(__DIR__).'/medical-sleep-bridge.php';
$passed=0;
function verify($condition,$message) { global $passed; if(!$condition){throw new RuntimeException($message);} $passed++; }
function status_is($response,$status) { return $response instanceof WP_Error && $response->data['status']===$status; }

MSCC_Bridge::routes();
verify(count($registered)===11,'Eleven endpoint routes including SEO');
foreach(array('search','analytics','articles') as $r){verify($registered['/seo/'.$r]['methods']==='GET' && $registered['/seo/'.$r]['permission_callback']===array('MSCC_Bridge','seo_permission'),'SEO endpoints require explicit read grant');}
foreach(array('/summary','/orders','/products') as $route){verify($registered[$route]['methods']==='GET','Data endpoints GET-only');verify($registered[$route]['permission_callback']===array('MSCC_Bridge','permission'),'Data endpoints authenticated');}
verify($registered['/revoke']['methods']==='POST','Revocation POST-only');
verify($registered['/meta/summary']['methods']==='GET' && $registered['/meta/summary']['permission_callback']===array('MSCC_Bridge','meta_permission'),'Meta GET requires explicit Meta grant');
verify($registered['/google/summary']['methods']==='GET' && $registered['/google/summary']['permission_callback']===array('MSCC_Bridge','google_permission'),'Google GET requires explicit Google grant');
verify(status_is(MSCC_Bridge::permission(new Request()),403),'Missing origin denied');
$headers=array('origin'=>MSCC_Protocol::ORIGIN);
verify(status_is(MSCC_Bridge::permission(new Request(array(),$headers)),401),'No bearer denied');
$https=false;verify(status_is(MSCC_Bridge::origin_permission(new Request(array(),$headers)),403),'HTTP denied');$https=true;
$payload=array('user_id'=>7,'session_hash'=>'synthetic-session-hash','password_fingerprint'=>wp_hash($user->user_pass,'auth'),'challenge'=>'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM','client_id'=>MSCC_Protocol::CLIENT,'redirect_uri'=>MSCC_Protocol::REDIRECT);
$code=MSCC_Protocol::opaque_secret();$key=hash('sha256',$code);
$wpdb->rows[$key]=array('key_hash'=>$key,'kind'=>'code','payload'=>json_encode($payload),'expires_at'=>time()+60);
$body=array('code'=>$code,'code_verifier'=>'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk','client_id'=>MSCC_Protocol::CLIENT,'redirect_uri'=>MSCC_Protocol::REDIRECT);
$wrong=$body;$wrong['code_verifier']=str_repeat('x',43);
verify(status_is(MSCC_Bridge::token(new Request($wrong,$headers)),401),'Wrong PKCE rejected');
verify(isset($wpdb->rows[$key]),'Wrong PKCE does not consume legitimate code');
$exchange=MSCC_Bridge::token(new Request($body,$headers));
verify(is_array($exchange) && $exchange['expires_in']===600,'Valid exchange returns 10-minute token');
verify(!isset($wpdb->rows[$key]),'Code removed after successful exchange');
verify(status_is(MSCC_Bridge::token(new Request($body,$headers)),401),'Code replay denied');
verify(strpos(json_encode($wpdb->rows),$exchange['access_token'])===false,'Opaque bearer is not stored in plaintext');
$token_headers=$headers+array('authorization'=>'Bearer '.$exchange['access_token']);
verify(MSCC_Bridge::permission(new Request(array(),$token_headers))===true,'Current admin session allowed');
verify(status_is(MSCC_Bridge::meta_permission(new Request(array(),$token_headers)),403),'Existing Woo-only bearer cannot silently gain Meta access');
verify(status_is(MSCC_Bridge::google_permission(new Request(array(),$token_headers)),403),'Existing Woo-only bearer cannot silently gain Google access');
$new_code=MSCC_Protocol::opaque_secret();$new_key=hash('sha256',$new_code);$new_payload=$payload;$new_payload['meta_read']=true;
$wpdb->rows[$new_key]=array('key_hash'=>$new_key,'kind'=>'code','payload'=>json_encode($new_payload),'expires_at'=>time()+60);
$new_body=$body;$new_body['code']=$new_code;$new_exchange=MSCC_Bridge::token(new Request($new_body,$headers));
verify(is_array($new_exchange) && isset($new_exchange['access_token']),'New explicitly consented grant exchanges successfully');
$new_headers=$headers+array('authorization'=>'Bearer '.$new_exchange['access_token']);
verify(MSCC_Bridge::meta_permission(new Request(array(),$new_headers))===true,'New bearer with explicit meta_read grant can read Meta');
verify(status_is(MSCC_Bridge::google_permission(new Request(array(),$new_headers)),403),'Existing Meta bearer cannot silently gain Google access');
verify(status_is(MSCC_Bridge::seo_permission(new Request(array(),$new_headers)),403),'Existing bearer cannot silently gain SEO access');
MSCC_Bridge::permission(new Request(array(),$new_headers));
MSCC_Bridge::revoke(new Request(array(),$new_headers));
verify(status_is(MSCC_Bridge::meta_permission(new Request(array(),$new_headers)),401),'Explicitly revoked Meta bearer is denied');

// Exercise the real authorization handler through its consent rendering, code issuance and exchange.
$authorize_params=array('client_id'=>MSCC_Protocol::CLIENT,'redirect_uri'=>MSCC_Protocol::REDIRECT,'code_challenge_method'=>'S256','code_challenge'=>$payload['challenge'],'state'=>str_repeat('s',32));
$_SERVER['REQUEST_METHOD']='GET';$_GET=$authorize_params;$capture_form=true;
ob_start();try{MSCC_Bridge::authorize();}catch(FormCaptured $e){}$consent=ob_get_clean();
verify(strpos($consent,'Google Ads')===false && strpos($consent,'name="google_read"')===false,'Google consent absent before a connection is configured');
$options[MSCC_Google::OPTION]=array('version'=>1);
ob_start();try{MSCC_Bridge::authorize();}catch(FormCaptured $e){}$consent=ob_get_clean();$capture_form=false;
verify(strpos($consent,'Google Ads')!==false && strpos($consent,'name="google_read" value="1"')!==false,'Configured Google connection disclosed with explicit submitted grant');
verify(strpos($consent,'Search Console')!==false && strpos($consent,'name="seo_read" value="1"')!==false,'SEO consent visible and explicit');
$saved_auth_sessions=$sessions;$sessions[hash('sha256',wp_get_session_token())]=array('expiration'=>time()+3600);
foreach(array(array(false,'1',false),array(true,null,false),array(true,'1',true)) as $case){
    list($configured,$submitted,$expected)=$case;
    if($configured){$options[MSCC_Google::OPTION]=array('version'=>1);}else{unset($options[MSCC_Google::OPTION]);}
    $_SERVER['REQUEST_METHOD']='POST';$_POST=$authorize_params+array('approve'=>'1');if($submitted!==null){$_POST['google_read']=$submitted;}
    if($expected){$_POST['seo_read']='1';}
    $redirect=null;try{MSCC_Bridge::authorize();}catch(Redirected $e){$redirect=$e->getMessage();}
    verify(is_string($redirect),'Consented authorization emits a one-time code');
    $fragment=parse_url($redirect,PHP_URL_FRAGMENT);parse_str(substr($fragment,strpos($fragment,'?')+1),$callback);
    $stored=json_decode($wpdb->rows[hash('sha256',$callback['code'])]['payload'],true);
    verify($stored['google_read']===$expected,'Google code grant requires configured connection and submitted consent marker');
    $google_body=$body;$google_body['code']=$callback['code'];$google_exchange=MSCC_Bridge::token(new Request($google_body,$headers));
    verify(is_array($google_exchange) && isset($google_exchange['access_token']),'Google-scoped authorization code exchanges successfully');
    $google_headers=$headers+array('authorization'=>'Bearer '.$google_exchange['access_token']);
    $google_allowed=MSCC_Bridge::google_permission(new Request(array(),$google_headers));
    verify($expected ? $google_allowed===true : status_is($google_allowed,403),'Google grant preserved exactly across code exchange');
    $seo_allowed=MSCC_Bridge::seo_permission(new Request(array(),$google_headers));
    verify($expected ? $seo_allowed===true : status_is($seo_allowed,403),'SEO marker required and preserved across exchange');
    if($expected){
        $google_key=hash('sha256',$google_exchange['access_token']);$google_payload=json_decode($wpdb->rows[$google_key]['payload'],true);$google_payload['google_read']='true';$wpdb->rows[$google_key]['payload']=json_encode($google_payload);
        verify(status_is(MSCC_Bridge::google_permission(new Request(array(),$google_headers)),403),'Truthy string cannot substitute for boolean Google grant');
        $google_payload['google_read']=true;$wpdb->rows[$google_key]['payload']=json_encode($google_payload);
        $live_sessions=$sessions;$sessions=array();verify(status_is(MSCC_Bridge::google_permission(new Request(array(),$google_headers)),401),'Google grant remains bound to current WordPress session');$sessions=$live_sessions;
        verify(MSCC_Bridge::google_permission(new Request(array(),$google_headers))===true,'Valid explicitly granted Google session restored');
    }
    MSCC_Bridge::permission(new Request(array(),$google_headers));MSCC_Bridge::revoke(new Request(array(),$google_headers));
    verify(status_is(MSCC_Bridge::google_permission(new Request(array(),$google_headers)),401),'Revoked Google token is denied');
}
$sessions=$saved_auth_sessions;

$saved_sessions=$sessions;$sessions=array();verify(status_is(MSCC_Bridge::permission(new Request(array(),$token_headers)),401),'WordPress logout/session destruction revokes token');$sessions=$saved_sessions;
$user->user_pass='changed-password-hash';verify(status_is(MSCC_Bridge::permission(new Request(array(),$token_headers)),401),'Password change revokes token');$user->user_pass='synthetic-password-hash';
$capability=false;verify(status_is(MSCC_Bridge::permission(new Request(array(),$token_headers)),401),'Capability loss revokes access');$capability=true;
$evil=$token_headers;$evil['origin']='https://evil.test';verify(status_is(MSCC_Bridge::permission(new Request(array(),$evil)),403),'Valid token does not authorize foreign origin');
$token_key=hash('sha256',$exchange['access_token']);$wpdb->rows[$token_key]['expires_at']=time()-1;verify(status_is(MSCC_Bridge::permission(new Request(array(),$token_headers)),401),'Expired bearer denied');$wpdb->rows[$token_key]['expires_at']=time()+600;
verify(MSCC_Bridge::permission(new Request(array(),$token_headers))===true,'Session restored for revoke test');
verify(MSCC_Bridge::revoke(new Request(array(),$token_headers))===array('revoked'=>true),'Explicit revoke succeeds');
verify(status_is(MSCC_Bridge::permission(new Request(array(),$token_headers)),401),'Revoked token denied');

$period=new Request(array('from'=>'2026-12-01','to'=>'2026-12-05'));
$summary=MSCC_Bridge::summary($period);
verify($summary['coverage']['complete']===true,'Complete bounded summary');
verify($summary['metrics']['orders_total']===5,'Draft excluded from submitted order count');
verify($summary['metrics']['paid_orders_count']===3,'Paid date determines recorded-paid count');
verify($summary['metrics']['paid_order_value_including_tax_shipping']==='165.00','Store-currency recorded-paid gross');
verify($summary['metrics']['refunds_on_period_orders']==='60.00','Recorded cumulative refunds');
verify($summary['metrics']['paid_order_value_after_refunds']==='105.00','Net of recorded refunds');
verify($summary['coverage']['orders_in_other_currencies']===1,'Mixed currencies reported and not added');
$orders=MSCC_Bridge::orders($period);
$allowed=array('id','number','status','created_at','paid_at','currency','total','refund_total','payment_method_title','item_count');
foreach($orders['orders'] as $order){verify(array_keys($order)===$allowed,'Explicit data-minimized order fields');}
verify($orders['pagination']['total']===5 && $orders['pagination']['page_size']===25,'Bounded orders envelope');
$forced_total=2001;$incomplete=MSCC_Bridge::summary($period);
verify($incomplete['coverage']['complete']===false,'Over-limit summary marked incomplete');
verify($incomplete['metrics']['paid_order_value_including_tax_shipping']===null && $incomplete['metrics']['paid_orders_count']===null,'Incomplete scan never returns partial financial totals');
verify($incomplete['coverage']['orders_processed']===0,'Large scan avoided');
verify(status_is(MSCC_Bridge::summary(new Request(array('from'=>'2026-01-01','to'=>'2026-12-31'))),400),'Large date range rejected');
verify(status_is(MSCC_Bridge::orders(new Request(array('from'=>'2026-12-01','to'=>'2026-12-05','page_size'=>26))),400),'Over-large page rejected');
echo "PASS: $passed bridge auth/revocation/financial/data-minimization assertions\n";
