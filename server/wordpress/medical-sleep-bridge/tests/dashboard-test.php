<?php
// Boundary tests with deterministic WP/database doubles. Live PHP/WP/cookie validation is separate.
define('ABSPATH',__DIR__.'/'); define('ARRAY_A','ARRAY_A');
class WP_Error { public $code; public $message; public $data; public function __construct($c,$m,$d){$this->code=$c;$this->message=$m;$this->data=$d;} public function get_error_code(){return $this->code;} public function get_error_message(){return $this->message;} public function get_error_data(){return $this->data;} }
class WP_REST_Request { private $params=array(); public $method; public $route; public function __construct($m,$r){$this->method=$m;$this->route=$r;} public function set_query_params($p){$this->params=$p;} public function get_param($k){return $this->params[$k]??null;} public function all(){return $this->params;} }
class FakeDB {
    public $prefix='wp_'; public $rows=array(); public $failInsert=false; public $failDelete=false; public $revokeOnTouch=false;
    public function prepare($sql,...$args){return array($sql,$args);}
    public function insert($table,$row,$formats){if($this->failInsert)return false;$this->rows[$row['key_hash']]=$row;return 1;}
    public function get_row($query,$mode){list($sql,$a)=$query;$r=$this->rows[$a[0]]??null;return $r&&$r['kind']===$a[1]&&$r['expires_at']>$a[2]?$r:null;}
    public function delete($table,$where,$formats){if($this->failDelete)return false;$r=$this->rows[$where['key_hash']]??null;if($r&&$r['kind']===$where['kind']){unset($this->rows[$where['key_hash']]);return 1;}return 0;}
    public function query($query){
        list($sql,$a)=$query;
        if(strpos($sql,'UPDATE ')===0){if($this->revokeOnTouch){unset($this->rows[$a[1]]);$this->revokeOnTouch=false;return 0;}$r=$this->rows[$a[1]]??null;if(!$r||$r['kind']!==$a[2]||$r['expires_at']<=$a[3])return 0;$this->rows[$a[1]]['expires_at']=max($r['expires_at'],$a[0]);return 1;}
        if(strpos($sql,'WHERE key_hash')!==false){$r=$this->rows[$a[0]]??null;if($r&&$r['kind']===$a[1]&&$r['expires_at']>$a[2]){unset($this->rows[$a[0]]);return 1;}return 0;}
        if(strpos($sql,'WHERE expires_at')!==false){foreach($this->rows as $k=>$r){if($r['expires_at']<=$a[0])unset($this->rows[$k]);}return 0;}
        throw new RuntimeException('Unexpected query');
    }
}
$wpdb=new FakeDB();$transients=array();$options=array('meta-config'=>array('account'=>'synthetic'),'google-config'=>array('account'=>'synthetic'),'seo-config'=>array('site'=>'synthetic'));$binding=true;$dispatches=array();
function add_action(...$a){} function is_wp_error($v){return $v instanceof WP_Error;} function wp_json_encode($v){return json_encode($v);}
function wp_salt($scheme){return 'test-only-'.$scheme;} function get_option($k,$d=false){global $options;return $options[$k]??$d;}
function get_transient($k){global $transients;return $transients[$k]??false;} function set_transient($k,$v,$t){global $transients;$transients[$k]=$v;}
function home_url($p){return 'https://medicalsleep.com.sa'.$p;} function get_bloginfo($key){return 'Test store';} function wp_timezone_string(){return 'Asia/Riyadh';} function get_woocommerce_currency(){return 'SAR';} function wc_get_orders($args=array()){}
function dispatch_record($name,$request){global $dispatches;$dispatches[]=array($name,$request->method,$request->route,$request->all());return array('source'=>$name,'params'=>$request->all());}
class MSCC_Bridge { public static function dashboard_binding_valid($p){global $binding;return $binding&&($p['user_id']??0)===7&&($p['session_hash']??'')==='bound-wp-session'&&($p['password_fingerprint']??'')==='bound-password';} public static function summary($r){return dispatch_record('woo-summary',$r);} public static function orders($r){return dispatch_record('woo-orders',$r);} public static function products($r){return dispatch_record('woo-products',$r);} }
class MSCC_Meta { const OPTION='meta-config'; public static function summary($r){return dispatch_record('meta',$r);} }
class MSCC_Google { const OPTION='google-config'; public static function summary($r){return dispatch_record('google',$r);} }
class MSCC_SEO { const OPTION='seo-config'; public static function search($r){return dispatch_record('search',$r);} public static function analytics($r){return dispatch_record('analytics',$r);} public static function articles($r){return dispatch_record('articles',$r);} }
require_once dirname(__DIR__).'/includes/class-mscc-protocol.php';
require_once dirname(__DIR__).'/includes/class-mscc-dashboard.php';
$passed=0;
function verify($v,$m){global $passed;if(!$v)throw new RuntimeException($m);$passed++;}
function status_is($v,$s){return $v instanceof WP_Error&&$v->data['status']===$s;}
function seed($kind,$payload,$expires){global $wpdb;$secret=MSCC_Protocol::opaque_secret();$key=hash('sha256',$secret);$wpdb->rows[$key]=array('key_hash'=>$key,'kind'=>$kind,'user_id'=>$payload['user_id']??0,'payload'=>json_encode($payload),'expires_at'=>$expires);return $secret;}
function bound_payload(){global $options;$connections=array();foreach(array('meta_read'=>'meta-config','google_read'=>'google-config','seo_read'=>'seo-config')as$s=>$o)$connections[$s]=hash_hmac('sha256',json_encode($options[$o]),wp_salt('auth'));$connections['seo_read']=hash_hmac('sha256',$connections['seo_read'].':'.$connections['google_read'],wp_salt('auth'));return array('user_id'=>7,'session_hash'=>'bound-wp-session','password_fingerprint'=>'bound-password','wp_expires_at'=>time()+60000,'absolute_expires_at'=>time()+28800,'csrf'=>MSCC_Protocol::opaque_secret(),'capabilities'=>array('woo_read'=>true,'meta_read'=>true,'google_read'=>true,'seo_read'=>true),'connections'=>$connections);}

$env=array('HTTP_HOST'=>'dashboard.medicalsleep.com.sa','HTTPS'=>'on');
verify(MSCC_Dashboard::environment_allowed($env),'Exact HTTPS dashboard host allowed');
verify(!MSCC_Dashboard::environment_allowed(array('HTTP_HOST'=>'medicalsleep.com.sa','HTTPS'=>'on')),'Main-domain dashboard directory blocked');
verify(!MSCC_Dashboard::environment_allowed(array('HTTP_HOST'=>'dashboard.medicalsleep.com.sa.evil.test','HTTPS'=>'on')),'Suffix host rejected');
verify(!MSCC_Dashboard::environment_allowed(array('HTTP_HOST'=>MSCC_Dashboard::HOST,'HTTP_X_FORWARDED_PROTO'=>'https')),'Untrusted forwarded HTTPS does not authorize');
verify(!MSCC_Dashboard::environment_allowed(array('HTTP_HOST'=>MSCC_Dashboard::HOST,'HTTPS'=>'off','SERVER_PORT'=>80)),'Plain HTTP rejected');
$opts=MSCC_Dashboard::cookie_options(time()+28800);
verify($opts['secure']===true&&$opts['httponly']===true&&$opts['path']==='/'&&!isset($opts['domain'])&&$opts['samesite']==='Lax','Host-only secure HttpOnly cookie policy');
verify(strpos(MSCC_Dashboard::COOKIE,'__Host-')===0,'Host-prefixed session cookie');
$input=array('client_id'=>MSCC_Dashboard::CLIENT,'redirect_uri'=>MSCC_Dashboard::CALLBACK,'code_challenge_method'=>'S256','code_challenge'=>str_repeat('a',43),'state'=>str_repeat('b',43));
verify(MSCC_Dashboard::authorization_valid($input),'Configured callback accepted');
$bad=$input;$bad['redirect_uri']=MSCC_Dashboard::CALLBACK.'.evil';verify(!MSCC_Dashboard::authorization_valid($bad),'Open redirect denied');
$bad=$input;$bad['client_id']=MSCC_Protocol::CLIENT;verify(!MSCC_Dashboard::authorization_valid($bad),'Pilot client cannot mint dashboard session');
$bad=$input;$bad['code_challenge_method']='plain';verify(!MSCC_Dashboard::authorization_valid($bad),'Plain PKCE denied');
$bad=$input;$bad['state']=array('bad');verify(!MSCC_Dashboard::authorization_valid($bad),'Array state denied');

$verifier=MSCC_Protocol::opaque_secret();$state=MSCC_Protocol::opaque_secret();
$pending=seed('pending',array('verifier'=>$verifier,'state'=>$state),time()+300);
$payload=bound_payload();$payload['challenge']=rtrim(strtr(base64_encode(hash('sha256',$verifier,true)),'+/','-_'),'=');$payload['state']=$state;
$code=seed('dashcode',$payload,time()+60);
verify(status_is(MSCC_Dashboard::complete_login($pending,array('code'=>$code,'state'=>MSCC_Protocol::opaque_secret())),401),'Login CSRF state mismatch rejected');
verify(isset($wpdb->rows[hash('sha256',$code)]),'Wrong state preserves legitimate code');
$wrongPending=seed('pending',array('verifier'=>MSCC_Protocol::opaque_secret(),'state'=>$state),time()+300);
verify(status_is(MSCC_Dashboard::complete_login($wrongPending,array('code'=>$code,'state'=>$state)),401),'PKCE mismatch rejected');
$binding=false;verify(status_is(MSCC_Dashboard::complete_login($pending,array('code'=>$code,'state'=>$state)),401),'Revoked WP binding prevents session creation');$binding=true;
$session=MSCC_Dashboard::complete_login($pending,array('code'=>$code,'state'=>$state));
verify(is_string($session)&&strlen($session)===43,'Login creates server-only opaque session');
verify(!isset($wpdb->rows[hash('sha256',$pending)])&&!isset($wpdb->rows[hash('sha256',$code)]),'Both pending request and login code consumed');
verify(status_is(MSCC_Dashboard::complete_login($pending,array('code'=>$code,'state'=>$state)),401),'Code and pending replay rejected');
$sessionRow=$wpdb->rows[hash('sha256',$session)];$sessionPayload=json_decode($sessionRow['payload'],true);
verify($sessionRow['kind']==='dashsess'&&$sessionRow['expires_at']<=time()+3600,'Initial inactivity deadline at most one hour');
verify($sessionPayload['absolute_expires_at']<=time()+28800,'Absolute lifetime at most eight hours');
verify(!isset($sessionPayload['challenge'],$sessionPayload['state']),'One-time authorization material omitted from long-lived session');
verify(!array_key_exists($session,$wpdb->rows),'Only secret hash stored as database key');

$h=array('origin'=>MSCC_Dashboard::ORIGIN,'csrf'=>$sessionPayload['csrf']);
$bootstrap=MSCC_Dashboard::api('GET','session',array(),array(),$session);
verify(is_array($bootstrap)&&$bootstrap['authenticated']===true&&$bootstrap['schema_version']===1,'Session bootstrap authenticates cookie');
verify(isset($bootstrap['csrf_token'],$bootstrap['site'],$bootstrap['expires_at'],$bootstrap['idle_expires_at'],$bootstrap['capabilities']),'Bootstrap includes documented client fields');
verify(!isset($bootstrap['access_token'],$bootstrap['password_fingerprint'],$bootstrap['session_hash'],$bootstrap['connections']),'Bootstrap excludes credentials and binding internals');
verify(strpos(json_encode($bootstrap),$session)===false,'Cookie secret never returned as JSON');
verify(status_is(MSCC_Dashboard::api('GET','session',array(),array(),''),401),'Anonymous session bootstrap denied');
verify(status_is(MSCC_Dashboard::api('GET','summary',array(),array(),$session),403),'Private reports require CSRF header');
verify(status_is(MSCC_Dashboard::api('GET','summary',array(),array('csrf'=>'forged'),$session),403),'Forged CSRF header denied');
verify(status_is(MSCC_Dashboard::api('GET','session',array(),array('origin'=>'https://evil.test'),$session),403),'Foreign-origin bootstrap denied');
verify(status_is(MSCC_Dashboard::api('POST','summary',array(),$h,$session),405),'Read endpoints reject mutation methods');
verify(status_is(MSCC_Dashboard::api('GET','logout',array(),$h,$session),405),'Logout cannot be triggered by GET');
verify(status_is(MSCC_Dashboard::api('POST','logout',array(),array('csrf'=>$h['csrf']),$session),403),'Logout requires exact Origin even with nonce');
verify(status_is(MSCC_Dashboard::api('GET','../wp/v2/users',array(),$h,$session),404),'No arbitrary WP REST passthrough');
verify(status_is(MSCC_Dashboard::api('GET','summary',array('url'=>'https://evil.test'),$h,$session),400),'No arbitrary URL or unknown report parameters');

$routes=array('summary'=>'woo-summary','orders'=>'woo-orders','products'=>'woo-products','meta/summary'=>'meta','google/summary'=>'google','seo/search'=>'search','seo/analytics'=>'analytics','seo/articles'=>'articles');
foreach($routes as $route=>$source){$response=MSCC_Dashboard::api('GET',$route,array(),$h,$session);verify(is_array($response)&&$response['source']===$source,'Allowlisted read dispatch '.$route);}
$response=MSCC_Dashboard::api('GET','summary',array('from'=>'2026-12-01','to'=>'2026-12-03'),$h,$session);
verify($response['params']===array('from'=>'2026-12-01','to'=>'2026-12-03'),'Date filters forwarded without rewriting');
verify(end($dispatches)[1]==='GET'&&end($dispatches)[2]==='/mscc/v1/summary','Existing callback receives GET request and exact path');
$options['meta-config']['account']='different-account';verify(status_is(MSCC_Dashboard::api('GET','meta/summary',array(),$h,$session),403),'Changing connected account requires fresh consent');$options['meta-config']['account']='synthetic';
$options['google-config']['account']='different-account';verify(status_is(MSCC_Dashboard::api('GET','seo/search',array(),$h,$session),403),'SEO credentials remain bound to Google connection');$options['google-config']['account']='synthetic';
$restricted=bound_payload();$restricted['capabilities']['google_read']=false;$restrictedSecret=seed('dashsess',$restricted,time()+3600);
verify(status_is(MSCC_Dashboard::api('GET','google/summary',array(),array('csrf'=>$restricted['csrf']),$restrictedSecret),403),'Scope not approved cannot be used');
$restricted['capabilities']['google_read']='1';$restrictedSecret=seed('dashsess',$restricted,time()+3600);verify(status_is(MSCC_Dashboard::api('GET','google/summary',array(),array('csrf'=>$restricted['csrf']),$restrictedSecret),403),'Truthy strings cannot substitute for granted scope');

$wpdb->rows[hash('sha256',$session)]['expires_at']=time()+30;
$afterTouch=MSCC_Dashboard::api('GET','session',array(),array(),$session);
verify(strtotime($afterTouch['idle_expires_at'])>time()+3500,'Activity renews idle deadline beyond ten-minute pilot');
verify($afterTouch['expires_at']===$bootstrap['expires_at'],'Activity never extends absolute deadline');
$binding=false;verify(status_is(MSCC_Dashboard::api('GET','session',array(),array(),$session),401),'WP logout/password/capability binding invalidates dashboard');$binding=true;
$expired=seed('dashsess',bound_payload(),time()-1);verify(status_is(MSCC_Dashboard::api('GET','session',array(),array(),$expired),401),'Idle expiration enforced server-side');
$expiredPayload=bound_payload();$expiredPayload['absolute_expires_at']=time()-1;$expired=seed('dashsess',$expiredPayload,time()+3600);verify(status_is(MSCC_Dashboard::api('GET','session',array(),array(),$expired),401),'Absolute expiration enforced even if cookie survives');
$racing=seed('dashsess',bound_payload(),time()+3600);$wpdb->revokeOnTouch=true;verify(status_is(MSCC_Dashboard::api('GET','session',array(),array(),$racing),401),'Concurrent revoke during touch fails closed');verify(!isset($wpdb->rows[hash('sha256',$racing)]),'Session update cannot resurrect revoked row');
$wpdb->failDelete=true;verify(status_is(MSCC_Dashboard::api('POST','logout',array(),$h,$session),503),'Failed database deletion never claims successful revocation');$wpdb->failDelete=false;
$logout=MSCC_Dashboard::api('POST','logout',array(),$h,$session);verify($logout===array('revoked'=>true),'Explicit logout revokes server session');verify(status_is(MSCC_Dashboard::api('GET','session',array(),array(),$session),401),'Revoked cookie no longer authorizes');

$short=bound_payload();$short['wp_expires_at']=time()+120;$short['challenge']=$payload['challenge'];$short['state']=$state;
$p=seed('pending',array('verifier'=>$verifier,'state'=>$state),time()+300);$c=seed('dashcode',$short,time()+60);$s=MSCC_Dashboard::complete_login($p,array('code'=>$c,'state'=>$state));$record=json_decode($wpdb->rows[hash('sha256',$s)]['payload'],true);verify($record['absolute_expires_at']=== $short['wp_expires_at'],'Dashboard never outlives original WP session');
$p=seed('pending',array('verifier'=>$verifier,'state'=>$state),time()+300);$c=seed('dashcode',$payload,time()+60);$wpdb->failInsert=true;verify(status_is(MSCC_Dashboard::complete_login($p,array('code'=>$c,'state'=>$state)),503),'Storage failure cannot grant login');$wpdb->failInsert=false;
verify(!isset($wpdb->rows[hash('sha256',$c)]),'Failed session creation does not leave reusable login code');
echo 'Dashboard tests: '.$passed." assertions passed.\n";
