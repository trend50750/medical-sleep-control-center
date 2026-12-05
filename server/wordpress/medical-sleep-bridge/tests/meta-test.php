<?php
// Deterministic WordPress/HTTP doubles. No real Meta request or secret is used.
define('ABSPATH', __DIR__ . '/');
class WP_Error { public $code; public $message; public $data; public function __construct($code, $message, $data=array()) { $this->code=$code; $this->message=$message; $this->data=$data; } }
class Request { private $params; public function __construct($params=array()) { $this->params=$params; } public function get_param($key) { return $this->params[$key] ?? null; } }
class MSCC_Bridge { const NAMESPACE='mscc/v1'; public static function meta_permission($request) { return true; } }
class Denied extends RuntimeException {} class Redirected extends RuntimeException {}
$options=array();$calls=array();$queue=array();$registered=array();$hooks=array();$autoload=null;$salt='synthetic-test-salt';$https=true;$capability=true;$nonce=true;
function add_action($name,$callback) { global $hooks; $hooks[$name]=$callback; }
function register_rest_route($ns,$path,$args) { global $registered; $registered[$path]=$args; }
function is_ssl() { global $https; return $https; }
function current_user_can($cap) { global $capability; return $capability && $cap==='manage_options'; }
function check_admin_referer($value) { global $nonce; if (!$nonce) { throw new Denied('nonce'); } }
function wp_die($message,$title='',$args=array()) { throw new Denied($message); }
function wp_unslash($value) { return stripslashes($value); }
function wp_safe_redirect($url) { throw new Redirected($url); }
function admin_url($path) { return 'https://store.example/wp-admin/'.$path; }
function esc_url($value) { return htmlspecialchars($value,ENT_QUOTES); }
function wp_nonce_field($action) { echo '<input name="_wpnonce" value="synthetic-nonce">'; }
function wp_salt($scheme) { global $salt; return $salt.'|'.$scheme; }
function update_option($key,$value,$auto) { global $options,$autoload; $options[$key]=$value;$autoload=$auto;return true; }
function get_option($key,$default=false) { global $options; return $options[$key] ?? $default; }
function delete_option($key) { global $options; unset($options[$key]);return true; }
function wp_json_encode($value) { return json_encode($value); }
function wp_strip_all_tags($value) { return strip_tags($value); }
function is_wp_error($value) { return $value instanceof WP_Error; }
function wp_remote_get($url,$args) { global $calls,$queue; $calls[]=array('url'=>$url,'args'=>$args); if(!$queue){throw new RuntimeException('Unexpected HTTP request.');} return array_shift($queue); }
function wp_remote_retrieve_response_code($response) { return $response['status']; }
function wp_remote_retrieve_body($response) { return $response['body']; }
require_once dirname(__DIR__).'/includes/class-mscc-protocol.php';
require_once dirname(__DIR__).'/includes/class-mscc-meta.php';
$passed=0;
function verify($condition,$message) { global $passed; if(!$condition){throw new RuntimeException($message);} $passed++; }
function private_call($name,...$args) { $method=new ReflectionMethod('MSCC_Meta',$name);$method->setAccessible(true);return $method->invokeArgs(null,$args); }
function response($data,$status=200) { return array('status'=>$status,'body'=>json_encode($data)); }
function metadata() { return response(array('id'=>'act_123456789','name'=>'<b>Synthetic Account</b>','currency'=>'SAR','timezone_name'=>'Asia/Riyadh')); }
function billing() { return response(array('id'=>'act_123456789','balance'=>'150','amount_spent'=>'50000','spend_cap'=>'100000')); }
function metric($changes=array()) { return array_replace(array('account_currency'=>'SAR','spend'=>'125.50','impressions'=>'1000','clicks'=>'25','reach'=>'800','date_start'=>'2026-12-01','date_stop'=>'2026-12-05','actions'=>array(array('action_type'=>'omni_purchase','value'=>'3'),array('action_type'=>'purchase','value'=>'3'),array('action_type'=>'offsite_conversion.fb_pixel_purchase','value'=>'3')),'action_values'=>array(array('action_type'=>'omni_purchase','value'=>'450.00'),array('action_type'=>'purchase','value'=>'450.00'))),$changes); }
function campaign($id='22222',$changes=array()) { return array_merge(metric($changes),array('campaign_id'=>$id,'campaign_name'=>'Synthetic campaign','objective'=>'OUTCOME_SALES')); }
function report($rows,$next=null) { $value=array('data'=>$rows); if($next!==null){$value['paging']=array('next'=>'https://attacker.example/leak?access_token=should-not-be-used','cursors'=>array('after'=>$next));} return response($value); }
function summary($responses) { global $calls,$queue; $calls=array();$queue=$responses;return MSCC_Meta::summary(new Request(array('from'=>'2026-12-01','to'=>'2026-12-05'))); }
function configured() { private_call('persist','act_123456789',str_repeat('SYNTHETIC',8)); }

MSCC_Meta::boot();MSCC_Meta::register_routes();
verify(isset($hooks['admin_post_mscc_meta_save'],$hooks['admin_post_mscc_meta_remove']),'Authenticated admin hooks registered');
verify(!isset($hooks['admin_post_nopriv_mscc_meta_save']),'No anonymous secret-writing hook');
verify($registered['/meta/summary']['methods']==='GET','Reporting route GET-only');
verify($registered['/meta/summary']['permission_callback']===array('MSCC_Bridge','meta_permission'),'Explicit Meta-grant session authentication required');
$result=summary(array());
verify($result['connection']['status']==='not_configured' && $result['metrics']===null && $result['account']===null && $result['campaigns']===array(),'Unconfigured has no fabricated metrics');
verify(count($calls)===0,'Unconfigured sends no request');
$bad=MSCC_Meta::summary(new Request(array('from'=>'2026-01-01','to'=>'2026-12-05')));
verify($bad instanceof WP_Error && $bad->data['status']===400,'More than 90 days rejected before network');
$bad=MSCC_Meta::summary(new Request(array('from'=>array(),'to'=>'2026-12-05')));
verify($bad instanceof WP_Error,'Array date rejected');
configured();$record=$options[MSCC_Meta::OPTION];
verify($autoload===false,'Token option explicitly not autoloaded');
verify(strpos(json_encode($record),str_repeat('SYNTHETIC',8))===false,'Stored record contains no plaintext token');
verify(private_call('credentials',$record)['token']===str_repeat('SYNTHETIC',8),'Encrypted credential round-trips');
configured();verify($options[MSCC_Meta::OPTION]['ciphertext']!==$record['ciphertext'],'Fresh random IV changes encryption');
$altered=$record;$altered['account_id']='987654321';$failed=false;try{private_call('credentials',$altered);}catch(Throwable $e){$failed=true;}verify($failed,'GCM authenticated data binds account ID');
$altered=$record;$altered['tag']=base64_encode(str_repeat('x',16));$failed=false;try{private_call('credentials',$altered);}catch(Throwable $e){$failed=true;}verify($failed,'Modified GCM tag rejected');
$salt='rotated-salt';$result=summary(array());verify($result['connection']['status']==='reauthorization_required','Salt rotation fails closed');$salt='synthetic-test-salt';
foreach(array('https://attacker.example','12345/insights','12345?access_token=leak','act_12345@evil.test','12345%2f') as $badid){$failed=false;try{private_call('persist',$badid,str_repeat('SYNTHETIC',8));}catch(Throwable $e){$failed=true;}verify($failed,'SSRF account ID rejected');}
$failed=false;try{private_call('persist','123456789',"SYNTHETIC-TOKEN-LONG\r\nX-Leak: yes");}catch(Throwable $e){$failed=true;}verify($failed,'Header injection token rejected');
ob_start();MSCC_Meta::render_settings();$html=ob_get_clean();verify(strpos($html,str_repeat('SYNTHETIC',8))===false && strpos($html,$record['ciphertext'])===false,'Settings never render stored credential');
verify(strpos($html,'type="password"')!==false && strpos($html,'value=""')!==false,'New token input is blank password field');
$_SERVER['REQUEST_METHOD']='POST';$_POST=array('meta_account_id'=>'123456789','meta_access_token'=>str_repeat('SYNTHETIC',8));
foreach(array('https','capability','nonce') as $guard){$$guard=false;$old=$options;$failed=false;try{MSCC_Meta::save();}catch(Denied $e){$failed=true;}verify($failed && $old===$options,'Save blocked by '.$guard);$$guard=true;}
$_SERVER['REQUEST_METHOD']='GET';$failed=false;try{MSCC_Meta::save();}catch(Denied $e){$failed=true;}verify($failed,'GET cannot save secret');$_SERVER['REQUEST_METHOD']='POST';
$nonce=false;$old=$options;$failed=false;try{MSCC_Meta::remove();}catch(Denied $e){$failed=true;}verify($failed && $old===$options,'Removal requires valid nonce');$nonce=true;
try{MSCC_Meta::remove();}catch(Redirected $e){}verify(!isset($options[MSCC_Meta::OPTION]),'Authorized removal deletes encrypted connection');configured();

$result=summary(array(metadata(),report(array(metric())),report(array(campaign())),billing()));
verify($result['connection']['connected']===true && $result['connection']['read_only']===true,'Successful report connected and read-only');
verify($result['coverage']['complete']===true && $result['coverage']['metrics_complete']===true,'Account metrics and campaign coverage separately complete');
verify($result['metrics']['spend']==='125.50' && $result['metrics']['purchases']==='3' && $result['metrics']['purchase_value']==='450.00','Purchase aliases are not added together');
verify($result['metrics']['reach']==='800','Account reach uses provider account report');
verify($result['account']['balance_minor']==='150' && $result['account']['financial_definitions']['balance_minor']==='bill_amount_due_not_available_cash','Balance means due bill, not cash');
verify($result['account']['name']==='Synthetic Account','Account label strips HTML');
verify(strpos(json_encode($result),str_repeat('SYNTHETIC',8))===false,'Dashboard response has no Meta token');
foreach($calls as $call){verify(parse_url($call['url'],PHP_URL_HOST)==='graph.facebook.com' && strpos($call['url'],'https://graph.facebook.com/v27.0/act_123456789')===0,'Every request stays on allowlisted version/host/account');verify(strpos($call['url'],'access_token')===false && $call['args']['headers']['Authorization']==='Bearer '.str_repeat('SYNTHETIC',8),'Credential only in authorization header');verify($call['args']['redirection']===0 && $call['args']['sslverify']===true && $call['args']['timeout']<=4,'Redirect disabled, TLS verified, timeout bounded');}
parse_str(parse_url($calls[1]['url'],PHP_URL_QUERY),$query);verify($query['level']==='account' && json_decode($query['action_attribution_windows'],true)===array('7d_click','1d_view') && $query['action_report_time']==='conversion','Explicit consistent attribution and account totals');
$result=summary(array(metadata(),report(array(metric())),report(array(campaign()),'SAFE_CURSOR'),report(array(campaign('33333'))),billing()));
verify(count($result['campaigns'])===2 && $result['coverage']['pages_fetched']===2,'Cursor pagination collects campaign rows');
verify(strpos($calls[3]['url'],'after=SAFE_CURSOR')!==false && strpos($calls[3]['url'],'attacker.example')===false,'Provider next URL ignored; cursor used on fixed endpoint');
$responses=array(metadata(),report(array(metric())));for($i=0;$i<5;$i++){$responses[]=report(array(campaign((string)(22222+$i))),'CURSOR'.$i);}$responses[]=billing();
$result=summary($responses);verify(!$result['coverage']['complete'] && $result['coverage']['reason']==='page_limit' && count($result['campaigns'])===5,'Pagination cap explicitly reports incomplete campaign coverage');
verify($result['coverage']['metrics_complete'] && $result['metrics']['spend']==='125.50','Independent account total survives campaign truncation');verify(count($calls)===8,'Overall network requests bounded');
$result=summary(array(metadata(),report(array(metric())),report(array(campaign()),'https://evil.test/'),billing()));verify(!$result['coverage']['complete'] && $result['coverage']['reason']==='invalid_provider_response' && count($result['campaigns'])===0,'Unsafe cursor rejects page without any external request');
$result=summary(array(metadata(),report(array(metric())),report(array(campaign()),'REPEAT'),report(array(campaign('33333')),'REPEAT'),billing()));verify(!$result['coverage']['complete'] && count($result['campaigns'])===1,'Repeated cursor fails coverage instead of looping');
$result=summary(array(metadata(),report(array(metric())),report(array(campaign(),campaign())),billing()));verify(!$result['coverage']['complete'] && $result['campaigns']===array(),'Duplicate campaign row is not double-counted');
$result=summary(array(metadata(),report(array(metric(array('account_currency'=>'USD')))),report(array(campaign())),billing()));verify($result['metrics']===null && !$result['coverage']['metrics_complete'],'Currency mismatch cannot produce account financial metric');
$result=summary(array(metadata(),report(array(metric(array('date_stop'=>'2026-12-04')))),report(array(campaign())),billing()));verify($result['metrics']===null,'Mismatched provider period not silently accepted');
$result=summary(array(metadata(),report(array(metric(array('actions'=>array(array('action_type'=>'purchase','value'=>'3')),'action_values'=>array())))),report(array(campaign())),billing()));verify($result['metrics']['purchases']===null && $result['metrics']['purchase_value']===null,'Absent canonical purchase remains unknown, not zero or fallback alias');
$result=summary(array(metadata(),report(array()),report(array()),billing()));verify($result['metrics']===null && !$result['coverage']['metrics_complete'] && $result['coverage']['complete'],'No activity data is explicit unknown account metrics with empty complete campaign list');
$result=summary(array(metadata(),report(array(metric())),report(array(campaign())),response(array('error'=>array('code'=>200,'message'=>'sensitive billing info')),403)));verify($result['connection']['connected'] && $result['account']['balance_minor']===null && $result['account']['financial_status']==='unavailable','Unavailable billing does not invent balance or block ads report');
$result=summary(array(response(array('error'=>array('code'=>190,'message'=>'secret-token-leak')),400)));verify($result['connection']['status']==='reauthorization_required' && $result['account']===null && $result['metrics']===null && strpos(json_encode($result),'secret-token-leak')===false,'Expired provider token returns redacted connection status, not WP401');
$result=summary(array(metadata(),report(array(metric())),response(array('error'=>array('code'=>190,'message'=>'secret')),400)));verify(!$result['connection']['connected'] && $result['metrics']===null && $result['campaigns']===array(),'Provider expiry during pagination clears all report data');
$result=summary(array(response(array('error'=>array('message'=>'secret')),429)));verify($result['coverage']['reason']==='rate_limited' && $result['metrics']===null,'Rate limit does not show zero values');
$result=summary(array(array('status'=>302,'body'=>'{"location":"https://attacker.example"}')));verify(!$result['connection']['connected'] && count($calls)===1,'Redirect response fails without following destination');
$result=summary(array(array('status'=>200,'body'=>str_repeat('x',MSCC_Meta::MAX_RESPONSE))));verify($result['coverage']['reason']==='invalid_provider_response','Oversized provider response fails closed');
$result=summary(array(new WP_Error('http_failure','synthetic sensitive failure')));verify($result['coverage']['reason']==='provider_unavailable' && strpos(json_encode($result),'sensitive')===false,'Transport error diagnostics remain server-side');
echo "Meta tests: $passed assertions passed.\n";
