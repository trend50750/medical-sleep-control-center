<?php
// Synthetic RSA key and deterministic WordPress/HTTP doubles; never calls Google.
define('ABSPATH', __DIR__ . '/');
class WP_Error { public $code; public $message; public $data; public function __construct($code,$message,$data=array()){$this->code=$code;$this->message=$message;$this->data=$data;} }
class Request {private $params;public function __construct($params=array()){$this->params=$params;}public function get_param($key){return $this->params[$key]??null;}}
class MSCC_Bridge {const NAMESPACE='mscc/v1';public static function google_permission($request){return true;}}
class Denied extends RuntimeException {} class Redirected extends RuntimeException {}
$options=array();$calls=array();$queue=array();$registered=array();$hooks=array();$autoload=null;$salt='synthetic-test-salt';$https=true;$capability=true;$nonce=true;
function add_action($name,$callback){global $hooks;$hooks[$name]=$callback;}
function register_rest_route($ns,$path,$args){global $registered;$registered[$path]=$args;}
function is_ssl(){global $https;return $https;}
function current_user_can($cap){global $capability;return $capability&&$cap==='manage_options';}
function check_admin_referer($value){global $nonce;if(!$nonce){throw new Denied('nonce');}}
function wp_die($message,$title='',$args=array()){throw new Denied($message);}
function wp_unslash($value){return stripslashes($value);}
function wp_safe_redirect($url){throw new Redirected($url);}
function admin_url($path){return 'https://store.example/wp-admin/'.$path;}
function esc_url($value){return htmlspecialchars($value,ENT_QUOTES);}
function esc_html($value){return htmlspecialchars($value,ENT_QUOTES);}
function wp_nonce_field($action){echo '<input name="_wpnonce" value="synthetic-nonce">';}
function wp_salt($scheme){global $salt;return $salt.'|'.$scheme;}
function update_option($key,$value,$auto){global $options,$autoload;$options[$key]=$value;$autoload=$auto;return true;}
function get_option($key,$default=false){global $options;return $options[$key]??$default;}
function delete_option($key){global $options;unset($options[$key]);return true;}
function wp_json_encode($value){return json_encode($value);}
function wp_strip_all_tags($value){return strip_tags($value);}
function is_wp_error($value){return $value instanceof WP_Error;}
function wp_remote_post($url,$args){global $calls,$queue;$calls[]=array('url'=>$url,'args'=>$args);if(!$queue){throw new RuntimeException('Unexpected HTTP request.');}return array_shift($queue);}
function wp_remote_retrieve_response_code($response){return $response['status'];}
function wp_remote_retrieve_body($response){return $response['body'];}
require_once dirname(__DIR__).'/includes/class-mscc-protocol.php';
require_once dirname(__DIR__).'/includes/class-mscc-google.php';
$passed=0;
function verify($condition,$message){global $passed;if(!$condition){throw new RuntimeException($message);}$passed++;}
function private_call($name,...$args){$method=new ReflectionMethod('MSCC_Google',$name);$method->setAccessible(true);return $method->invokeArgs(null,$args);}
function fails($callback){try{$callback();return false;}catch(Throwable $error){return true;}}
function response($data,$status=200){return array('status'=>$status,'body'=>json_encode($data));}
function oauth(){return response(array('access_token'=>str_repeat('SYNTHETIC',8),'token_type'=>'Bearer','expires_in'=>3599));}
function account($changes=array()){return response(array('results'=>array(array('customer'=>array_replace(array('id'=>'1075563852','descriptiveName'=>'<b>Synthetic Account</b>','currencyCode'=>'SAR','timeZone'=>'Asia/Riyadh'),$changes)))));}
function metric($changes=array(),$currency='SAR'){return array('customer'=>array('id'=>'1075563852','currencyCode'=>$currency),'metrics'=>array_replace(array('costMicros'=>'125500001','impressions'=>'1000','clicks'=>'25','conversions'=>3.5,'conversionsValue'=>450.125),$changes));}
function campaign($id='22222',$changes=array()){return metric($changes)+array('campaign'=>array('id'=>$id,'name'=>'Synthetic campaign','status'=>'ENABLED','advertisingChannelType'=>'SEARCH'));}
function report($rows,$next=null){$value=array('results'=>$rows);if($next!==null){$value['nextPageToken']=$next;}$value['next']='https://attacker.example/do-not-follow';return response($value);}
function summary($responses){global $calls,$queue;$calls=array();$queue=$responses;return MSCC_Google::summary(new Request(array('from'=>'2026-12-01','to'=>'2026-12-05')));}
function configured(){global $credential;private_call('persist','107-556-3852','synthetic-project',json_encode($credential));}
function decode64($value){return base64_decode(strtr($value,'-_','+/'));}

$key_options=array('private_key_bits'=>2048,'private_key_type'=>OPENSSL_KEYTYPE_RSA);
$portable_config=dirname(PHP_BINARY).'/extras/ssl/openssl.cnf';if(is_file($portable_config)){$key_options['config']=$portable_config;}
$rsa=openssl_pkey_new($key_options);if(!$rsa){throw new RuntimeException('A working OpenSSL RSA runtime is required for these tests.');}
openssl_pkey_export($rsa,$private_key,null,$key_options);$public_key=openssl_pkey_get_details($rsa)['key'];
$credential=array('type'=>'service_account','project_id'=>'synthetic-project','client_email'=>'reporting-reader@synthetic-project.iam.gserviceaccount.com','private_key_id'=>str_repeat('a',40),'private_key'=>$private_key,'token_uri'=>'https://oauth2.googleapis.com/token');

MSCC_Google::boot();MSCC_Google::register_routes();
verify(isset($hooks['admin_post_mscc_google_save'],$hooks['admin_post_mscc_google_remove']),'Authenticated settings handlers registered');
verify(!isset($hooks['admin_post_nopriv_mscc_google_save']),'No anonymous credential writer');
verify($registered['/google/summary']['methods']==='GET','Browser reporting endpoint GET-only');
verify($registered['/google/summary']['permission_callback']===array('MSCC_Bridge','google_permission'),'Google-specific consent/session permission required');
$result=summary(array());verify($result['connection']['status']==='not_configured' && $result['account']===null && $result['metrics']===null && $result['campaigns']===array(),'Unconfigured has no fabricated metrics');verify(count($calls)===0,'Unconfigured performs no HTTP request');
$bad=MSCC_Google::summary(new Request(array('from'=>'2026-01-01','to'=>'2026-12-05')));verify($bad instanceof WP_Error && $bad->data['status']===400,'More than 90 days rejected');
verify(fails(function(){private_call('query','campaigns',"2026-12-01' OR 1=1",'2026-12-05');}),'GAQL date injection rejected');
verify(fails(function(){private_call('query','mutate','2026-12-01','2026-12-05');}),'Unlisted query type rejected');
foreach(array('https://attacker.example','1075563852/../x','107-5563852','1075563852?key=x') as $id){verify(fails(function()use($id){private_call('customer_id',$id);}),'Non-customer path rejected');}
configured();$record=$options[MSCC_Google::OPTION];verify($autoload===false,'Credential option explicitly nonautoloaded');
verify(strpos(json_encode($record),'BEGIN PRIVATE KEY')===false && strpos(json_encode($record),base64_encode($private_key))===false,'No plaintext/base64 private key stored');
verify(private_call('credentials',$record)['service']['private_key']===$private_key,'AES-GCM encrypted credential round-trips');
configured();verify($options[MSCC_Google::OPTION]['ciphertext']!==$record['ciphertext'],'Fresh random IV changes ciphertext');
$altered=$record;$altered['customer_id']='9999999999';verify(fails(function()use($altered){private_call('credentials',$altered);}),'Encryption bound to customer ID');
$altered=$record;$altered['project_id']='another-project';verify(fails(function()use($altered){private_call('credentials',$altered);}),'Encryption bound to project ID');
$altered=$record;$altered['tag']=base64_encode(str_repeat('x',16));verify(fails(function()use($altered){private_call('credentials',$altered);}),'Tampered authentication tag rejected');
$salt='rotated';$result=summary(array());verify($result['connection']['status']==='reauthorization_required' && count($calls)===0,'Salt rotation fails closed before networking');$salt='synthetic-test-salt';
foreach(array('type'=>'authorized_user','project_id'=>'other-project','client_email'=>'reader@other-project.iam.gserviceaccount.com','private_key_id'=>'not-a-key','private_key'=>'broken','token_uri'=>'https://attacker.example/token') as $key=>$value){$bad=$credential;$bad[$key]=$value;verify(fails(function()use($bad){private_call('validate_credentials',json_encode($bad),'synthetic-project');}),'Invalid credential '.$key.' rejected');}
verify(fails(function(){private_call('validate_credentials','{broken-json','synthetic-project');}),'Malformed credential JSON rejected');
$weak_options=$key_options;$weak_options['private_key_bits']=1024;$weak=openssl_pkey_new($weak_options);openssl_pkey_export($weak,$weak_key,null,$weak_options);$bad=$credential;$bad['private_key']=$weak_key;verify(fails(function()use($bad){private_call('validate_credentials',json_encode($bad),'synthetic-project');}),'RSA key below2048 rejected');
$bad=$credential;$bad['sub']='person@example.test';$bad['auth_uri']='https://attacker.example';$validated=private_call('validate_credentials',json_encode($bad),'synthetic-project');verify(!isset($validated['sub'],$validated['auth_uri']),'Extra credential/impersonation fields excluded');
$jwt=private_call('assertion',$validated);$parts=explode('.',$jwt);$claims=json_decode(decode64($parts[1]),true);$header=json_decode(decode64($parts[0]),true);
verify($header['alg']==='RS256' && $header['kid']===str_repeat('a',40),'JWT header pins RS256 and service key ID');
verify(openssl_verify($parts[0].'.'.$parts[1],decode64($parts[2]),$public_key,OPENSSL_ALGO_SHA256)===1,'JWT signature verifies with generated service public key');
verify($claims['iss']===$credential['client_email'] && $claims['scope']===MSCC_Google::SCOPE && $claims['aud']===MSCC_Google::TOKEN_URL && !isset($claims['sub']),'JWT uses direct service identity, onlyadwords scope and no impersonation');
verify($claims['exp']-$claims['iat']===300 && strpos($jwt,'=')===false,'JWT short-lived and base64url unpadded');
ob_start();MSCC_Google::render_settings();$html=ob_get_clean();verify(strpos($html,'BEGIN PRIVATE KEY')===false && strpos($html,$record['ciphertext'])===false,'Settings never echo stored JSON or private key');
verify(strpos($html,'>synthetic-project<')!==false && strpos($html,'>1075563852<')!==false,'Only validated public project/customer metadata displayed');
verify(strpos($html,'enctype="multipart/form-data"')!==false && strpos($html,'name="google_service_account_file" type="file"')!==false && strpos($html,'<textarea')===false,'Credentials uploaded as file, not pasted/echoed');
foreach(array(null,array('error'=>UPLOAD_ERR_INI_SIZE),array('error'=>UPLOAD_ERR_OK,'size'=>32769,'tmp_name'=>__FILE__),array('error'=>UPLOAD_ERR_OK,'size'=>1,'tmp_name'=>__FILE__)) as $bad_upload){verify(fails(function()use($bad_upload){private_call('uploaded_json',$bad_upload);}),'Missing/oversize/non-upload file rejected');}
$_SERVER['REQUEST_METHOD']='POST';$_POST=array('google_customer_id'=>'1075563852','google_project_id'=>'synthetic-project');$_FILES=array();
foreach(array('https','capability','nonce') as $guard){$$guard=false;$old=$options;$denied=false;try{MSCC_Google::save();}catch(Denied $e){$denied=true;}verify($denied && $old===$options,'Save blocked by '.$guard);$$guard=true;}
$_SERVER['REQUEST_METHOD']='GET';$denied=false;try{MSCC_Google::save();}catch(Denied $e){$denied=true;}verify($denied,'GET cannot store key');$_SERVER['REQUEST_METHOD']='POST';
$old=$options;$denied=false;try{MSCC_Google::save();}catch(Denied $e){$denied=true;}verify($denied && $old===$options,'Save without genuine uploaded file leaves connection unchanged');
$nonce=false;$old=$options;$denied=false;try{MSCC_Google::remove();}catch(Denied $e){$denied=true;}verify($denied && $old===$options,'Removal requires nonce');$nonce=true;
try{MSCC_Google::remove();}catch(Redirected $e){}verify(!isset($options[MSCC_Google::OPTION]),'Authorized removal deletes connection');configured();

$result=summary(array(oauth(),account(),report(array(metric())),report(array(campaign()))));
verify($result['connection']['connected'] && $result['connection']['read_only'],'Successful connection reports read-only');
verify($result['coverage']['complete'] && $result['coverage']['metrics_complete'],'Campaign coverage/account totals independently complete');
verify($result['metrics']['spend']==='125.500001' && $result['metrics']['cost_micros']==='125500001','Micros converted exactly to currency major units');
verify($result['metrics']['conversions']==='3.5' && $result['metrics']['conversions_value']==='450.125','Google conversion/value DOUBLE fields normalized to decimalstrings');
verify($result['account']['name']==='Synthetic Account' && $result['account']['timezone']==='Asia/Riyadh','Account metadata sanitized');
verify(!isset($result['account']['balance'],$result['metrics']['purchases']) && $result['attribution']['date_basis']==='ad_interaction','No invented funding balance or purchase equivalence');
verify(strpos(json_encode($result),str_repeat('SYNTHETIC',8))===false && strpos(json_encode($result),'BEGIN PRIVATE KEY')===false,'Public response contains no token/key');
verify($calls[0]['url']===MSCC_Google::TOKEN_URL,'OAuth endpoint fixed');parse_str($calls[0]['args']['body'],$oauth_body);verify($oauth_body['grant_type']==='urn:ietf:params:oauth:grant-type:jwt-bearer' && isset($oauth_body['assertion']),'OAuth JWT-bearer exchange shape');
foreach($calls as $index=>$call){verify($call['args']['redirection']===0 && $call['args']['sslverify']===true && $call['args']['timeout']<=4,'HTTPS verification and bounded no-redirect HTTP');verify(strpos($call['args']['body'],'BEGIN PRIVATE KEY')===false && strpos($call['url'],'access_token')===false,'Secret key never sent; bearer not in URL');if($index>0){verify($call['url']==='https://googleads.googleapis.com/v26/customers/1075563852/googleAds:search','Only pinned Google Ads customer search endpoint');$headers=$call['args']['headers'];verify($headers['Authorization']==='Bearer '.str_repeat('SYNTHETIC',8) && !isset($headers['developer-token'],$headers['x-goog-api-key'],$headers['x-goog-user-project'],$headers['login-customer-id']),'Direct service credentials need no developer token/project/API-key/login headers');$query=json_decode($call['args']['body'],true)['query'];verify(strpos($query,'SELECT ')===0 && strpos($query,'mutate')===false,'Search uses allowlisted GAQL only');}}
verify(strpos(json_encode($options),'access_token')===false && strpos(json_encode($options),str_repeat('SYNTHETIC',8))===false,'OAuth access token not persisted');
verify(private_call('micros','1')==='0.000001' && private_call('micros','0')==='0.000000' && private_call('micros','9999999999999999')==='9999999999.999999','Micros preserves very small/large monetary values without floats');
$result=summary(array(oauth(),account(),report(array(metric(array('conversions'=>-0.5,'conversionsValue'=>-125.25)))),report(array(campaign()))));verify($result['metrics']['conversions']==='-0.5' && $result['metrics']['conversions_value']==='-125.25','Signed Google adjustments preserved');
$result=summary(array(oauth(),account(),report(array(metric(array('conversions'=>null,'conversionsValue'=>null)))),report(array(campaign()))));verify($result['metrics']['conversions']===null && $result['metrics']['conversions_value']===null,'Missing conversion values stay unknown');
$result=summary(array(oauth(),account(),report(array()),response(array('fieldMask'=>'customer.id,campaign.id,metrics.cost_micros'))));verify($result['metrics']===null && !$result['coverage']['metrics_complete'] && $result['coverage']['complete'],'No rows do not invent totals; omitted protobuf emptyresults accepted with fieldMask');
$result=summary(array(oauth(),account(array('timeZone'=>null)),report(array(metric())),report(array(campaign()))));verify($result['account']['timezone']===null && $result['date_range']['timezone']===null,'Missing timezone remains null');
$result=summary(array(oauth(),account(),report(array(metric(array(),'USD'))),report(array(campaign()))));verify($result['metrics']===null && !$result['coverage']['metrics_complete'],'Currency mismatch cannot yield mixed account total');
$result=summary(array(oauth(),account(),report(array(metric())),report(array(campaign()),'SAFE_TOKEN'),report(array(campaign('33333')))));verify(count($result['campaigns'])===2 && $result['coverage']['pages_fetched']===2,'Opaque page tokens collect subsequent campaigns');verify(json_decode($calls[4]['args']['body'],true)['pageToken']==='SAFE_TOKEN' && strpos($calls[4]['url'],'attacker')===false,'Page token sent as data; externalnextURL ignored');
$responses=array(oauth(),account(),report(array(metric())));for($i=0;$i<5;$i++){$responses[]=report(array(campaign((string)(22222+$i))),'CURSOR'.$i);}$result=summary($responses);verify(!$result['coverage']['complete'] && $result['coverage']['reason']==='page_limit' && count($calls)===8,'Five page/eight request cap explicit');verify($result['coverage']['metrics_complete'] && $result['metrics']['spend']==='125.500001','Account total survives incomplete campaign pagination');
$rows=array();for($i=0;$i<=MSCC_Google::MAX_ROWS;$i++){$rows[]=campaign((string)(22222+$i));}$result=summary(array(oauth(),account(),report(array(metric())),report($rows)));verify(count($result['campaigns'])===MSCC_Google::MAX_ROWS && !$result['coverage']['complete'] && $result['coverage']['reason']==='row_limit','Retained rows bounded independently of Google fixed page size');
$result=summary(array(oauth(),account(),report(array(metric())),report(array(campaign()),'https://attacker.example')));verify(!$result['coverage']['complete'] && $result['campaigns']===array() && count($calls)===4,'URL-shaped page token rejected without following');
$result=summary(array(oauth(),account(),report(array(metric())),report(array(campaign()),'REPEAT'),report(array(campaign('33333')),'REPEAT')));verify(!$result['coverage']['complete'] && count($result['campaigns'])===1,'Repeated page token fails instead of looping');
$result=summary(array(oauth(),account(),report(array(metric())),report(array(campaign(),campaign()))));verify(!$result['coverage']['complete'] && $result['campaigns']===array(),'Duplicate campaign not double-counted');
$result=summary(array(response(array('error'=>'invalid_grant','error_description'=>'sensitive-key-detail'),400)));verify($result['connection']['status']==='reauthorization_required' && strpos(json_encode($result),'sensitive')===false,'OAuth credential error redacted with non-WP401 status');
$result=summary(array(oauth(),account(),report(array(metric())),response(array('error'=>array('message'=>'sensitive-token')),401)));verify(!$result['connection']['connected'] && $result['metrics']===null && $result['campaigns']===array(),'Mid-report authorization failure clears data');
$result=summary(array(oauth(),response(array('error'=>array('message'=>'sensitive-account')),403)));verify($result['coverage']['reason']==='permission_required' && strpos(json_encode($result),'sensitive')===false,'Google Ads permission denial redacted');
$result=summary(array(response(array('error'=>'rate-limit'),429)));verify($result['coverage']['reason']==='rate_limited','Rate limit distinct from empty report');
$result=summary(array(array('status'=>302,'body'=>'{"redirect":"https://attacker.example"}')));verify(count($calls)===1 && !$result['connection']['connected'],'Redirect not followed');
$result=summary(array(response(array('access_token'=>"synthetic-token-with-newline\r\nX-Leak: yes",'token_type'=>'Bearer','expires_in'=>3600))));verify(count($calls)===1 && $result['coverage']['reason']==='invalid_provider_response','OAuth header injection prevented');
$result=summary(array(new WP_Error('http_failure','sensitive-diagnostics')));verify($result['coverage']['reason']==='provider_unavailable' && strpos(json_encode($result),'sensitive')===false,'Transport errors redacted');
configured();$calls=array();$queue=array(oauth());$ctx=array('deadline'=>microtime(true)+12,'requests'=>0);
$seo_token=MSCC_Google::readonly_access_token('seo',$ctx);
verify(isset($seo_token['access_token']) && !isset($seo_token['private_key'],$seo_token['service']),'SEO helper exposes only request-local access token');
parse_str($calls[0]['args']['body'],$seo_form);$seo_jwt=explode('.',$seo_form['assertion']);$seo_claims=json_decode(decode64($seo_jwt[1]),true);
verify($seo_claims['scope']==='https://www.googleapis.com/auth/webmasters.readonly https://www.googleapis.com/auth/analytics.readonly' && !isset($seo_claims['sub']),'SEO JWT fixed read-only scopes, no impersonation');
verify(MSCC_Google::readonly_access_token('admin',$ctx)['failure']==='permission_required' && count($calls)===1,'Unlisted token purpose fails before network');
echo "Google tests: $passed assertions passed.\n";
