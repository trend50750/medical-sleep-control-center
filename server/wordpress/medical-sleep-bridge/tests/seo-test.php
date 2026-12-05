<?php
// Provider contract fixtures only. No network, keys or live account snapshots.
define('ABSPATH',__DIR__.'/');
class WP_Error {public $data;public function __construct($code,$message,$data=array()){$this->data=$data;}}
class Request {private $p;public function __construct($p=array()){$this->p=$p;}public function get_param($key){return $this->p[$key]??null;}}
class MSCC_Bridge {const NAMESPACE='mscc/v1';}
class MSCC_Google {public static $failure=null;public static function readonly_access_token($purpose,&$context){if($purpose!=='seo'){throw new RuntimeException();}$context['requests']++;return self::$failure?array('failure'=>self::$failure):array('access_token'=>'SYNTHETIC');}}
$options=array();$calls=array();$queue=array();$registered=array();$post_query=null;
function add_action(...$a){} function register_rest_route($n,$p,$a){global $registered;$registered[$p]=$a;}
function get_option($key,$default=false){global $options;return $options[$key]??$default;}
function wp_strip_all_tags($v){return strip_tags($v);} function wp_json_encode($v){return json_encode($v);} function is_wp_error($v){return $v instanceof WP_Error;}
function wp_remote_post($url,$args){global $calls,$queue;$calls[]=array($url,$args);if(!$queue){throw new RuntimeException('Unexpected request');}return array_shift($queue);}
function wp_remote_retrieve_response_code($v){return $v['status'];} function wp_remote_retrieve_body($v){return $v['body'];}
function wp_timezone_string(){return 'Asia/Riyadh';} function strip_shortcodes($s){return $s;}
class WP_Query {public $posts,$found_posts=1,$max_num_pages=1;public function __construct($args){global $post_query;$post_query=$args;$this->posts=array((object)array('ID'=>1,'post_content'=>'<p>نوم صحي ومريح كل يوم</p>'));}}
function get_post_meta($id,$name,$single){return $name==='rank_math_description'?'وصف حقيقي للمقال':'';} function get_the_title($id){return 'عنوان تجريبي';}function get_permalink($id){return 'https://medicalsleep.com.sa/article/?tracking=x';}
function get_post_time(...$args){return '2026-11-01T00:00:00+00:00';} function get_post_modified_time(...$args){return '2026-12-01T00:00:00+00:00';}
require_once dirname(__DIR__).'/includes/class-mscc-protocol.php';require_once dirname(__DIR__).'/includes/class-mscc-seo.php';
$passed=0;function verify($c,$m){global $passed;if(!$c){throw new RuntimeException($m);}$passed++;}
function res($v,$status=200){return array('status'=>$status,'body'=>json_encode($v));}
function request($extra=array()){return new Request($extra+array('from'=>'2026-12-01','to'=>'2026-12-05'));}
function run_search($responses,$extra=array()){global $queue,$calls;$calls=array();$queue=$responses;return MSCC_SEO::search(request($extra));}
function run_ga($responses,$report='totals'){global $queue,$calls;$calls=array();$queue=$responses;return MSCC_SEO::analytics(request(array('report'=>$report)));}
MSCC_SEO::register_routes();verify(count($registered)===3,'Three protected SEO routes');
$out=run_search(array());verify($out['status']==='not_configured'&&$out['rows']===array()&&count($calls)===0,'Unconfigured does not make requests or invent totals');
$options[MSCC_SEO::OPTION]=array('gsc_site'=>'https://medicalsleep.com.sa/','ga4_property'=>'12345');
verify(MSCC_SEO::search(request(array('dimension'=>'email'))) instanceof WP_Error,'Unknown dimension rejected');
verify(MSCC_SEO::search(request(array('from'=>'2026-01-01'))) instanceof WP_Error,'Ninety day limit enforced');
$gsc=array('clicks'=>25,'impressions'=>1000,'ctr'=>.025,'position'=>8.7);
$out=run_search(array(res(array('rows'=>array($gsc)))));verify($out['rows'][0]['ctr']==='0.025'&&$out['status']==='connected','Provider totals preserved');
$body=json_decode($calls[0][1]['body'],true);verify($body['dataState']==='final'&&$body['type']==='web'&&!isset($body['dimensions']),'Totals use independent final web property query');
verify($calls[0][1]['redirection']===0&&$calls[0][1]['sslverify']===true&&$calls[0][1]['limit_response_size']===1048576,'No redirects, TLS verified and bounded response');
verify(strpos($calls[0][0],rawurlencode('https://medicalsleep.com.sa/'))!==false,'Pinned property used');
$out=run_search(array(res(array())));verify($out['status']==='connected'&&$out['rows']===array(),'Empty GSC remains empty');
$out=run_search(array(res(array('rows'=>array(array('keys'=>array('https://evil.example/?token=x'))+$gsc)))),array('dimension'=>'page'));verify($out['rows'][0]['page']===null,'Off-site page URL never returned as link');
$out=run_search(array(res(array('rows'=>array(array('keys'=>array('https://medicalsleep.com.sa/a?email=private'))+$gsc)))),array('dimension'=>'page'));verify($out['rows'][0]['page']==='https://medicalsleep.com.sa/a','URL query removed');
$out=run_search(array(res(array('rows'=>array_fill(0,101,array('keys'=>array('sample'))+$gsc)))),array('dimension'=>'query'));verify(count($out['rows'])===100&&$out['truncated'],'Top rows explicitly partial');
$bad=$gsc;$bad['ctr']=3;$out=run_search(array(res(array('rows'=>array($bad)))));verify($out['status']==='unavailable'&&$out['rows']===array(),'Impossible CTR fails closed');
foreach(array(401=>'reauthorization_required',403=>'permission_required',400=>'unsupported',429=>'unavailable',302=>'unavailable') as $status=>$expected){$out=run_search(array(res(array('error'=>'secret detail'),$status)));verify($out['status']===$expected&&strpos(json_encode($out),'secret detail')===false,'Provider errors sanitized '.$status);}
$options[MSCC_SEO::OPTION]['gsc_site']='https://evil.example/';$out=run_search(array());verify($out['status']==='not_configured'&&count($calls)===0,'Settings cannot redirect a credential');$options[MSCC_SEO::OPTION]['gsc_site']='https://medicalsleep.com.sa/';
$metrics=array('sessions','totalUsers','engagedSessions','engagementRate','ecommercePurchases','purchaseRevenue');
$ga=array('metricHeaders'=>array_map(function($x){return array('name'=>$x);},$metrics),'dimensionHeaders'=>array(),'rows'=>array(array('metricValues'=>array_map(function($x){return array('value'=>$x);},array('100','80','60','0.6','3','250')))),'rowCount'=>1,'metadata'=>array('currencyCode'=>'SAR','timeZone'=>'Asia/Riyadh'));
$out=run_ga(array(res($ga)));verify($out['status']==='connected'&&$out['rows'][0]['purchaseRevenue']==='250'&&$out['currency']==='SAR','Organic revenue and source currency preserved');
$body=json_decode($calls[0][1]['body'],true);$filters=$body['dimensionFilter']['andGroup']['expressions'];verify($filters[0]['filter']['stringFilter']['value']==='Organic Search'&&$filters[1]['filter']['inListFilter']['values']===array('medicalsleep.com.sa','www.medicalsleep.com.sa'),'Organic session and store hostname both required');
$bad=$ga;$bad['metricHeaders'][0]['name']='different';$out=run_ga(array(res($bad)));verify($out['status']==='unavailable'&&$out['rows']===array(),'Column mismatch rejected');
$out=run_ga(array(res(array('metricCompatibilities'=>array()))),'products');verify($out['status']==='unsupported'&&count($calls)===1,'Incompatible item report not queried');
$bad=$ga;$bad['metadata']['subjectToThresholding']=true;$out=run_ga(array(res($bad)));verify(count($out['warnings'])===2,'Google thresholds disclosed');
$bad=$ga;$bad['rows']=array();$bad['rowCount']=0;$out=run_ga(array(res($bad)));verify($out['status']==='connected'&&$out['rows']===array(),'Empty GA4 does not invent metrics');
$out=MSCC_SEO::articles(new Request(array('page'=>'1')));verify($out['status']==='connected'&&$out['from']===null&&$out['rows'][0]['words']==='5','Article inventory supports Arabic words and no performance date fiction');
verify($post_query['post_status']==='publish'&&$post_query['has_password']===false&&$post_query['post_type']==='post','Only public published articles, no protected posts');
verify(!isset($out['rows'][0]['content'],$out['rows'][0]['author'],$out['rows'][0]['email']),'No full content, authors or contact details');
verify($out['rows'][0]['url']==='https://medicalsleep.com.sa/article/','Published article link sanitized');
verify(MSCC_SEO::articles(new Request(array('page'=>'0'))) instanceof WP_Error,'Invalid article pagination rejected');
echo "SEO tests: $passed assertions passed.\n";
