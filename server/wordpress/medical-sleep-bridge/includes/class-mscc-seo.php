<?php
/** Read-only Search Console, GA4 organic traffic and published WordPress article inventory. */
defined('ABSPATH') || exit;
final class MSCC_SEO {
    const OPTION = 'mscc_seo_settings_v1';
    const HOST = 'medicalsleep.com.sa';
    const LIMIT = 100;
    public static function boot() { add_action('admin_post_mscc_seo_save', array(__CLASS__, 'save')); }
    public static function register_routes() {
        foreach (array('search','analytics','articles') as $method) {
            register_rest_route(MSCC_Bridge::NAMESPACE, '/seo/' . $method, array('methods'=>'GET','callback'=>array(__CLASS__,$method),'permission_callback'=>array('MSCC_Bridge','seo_permission')));
        }
    }
    public static function save() {
        if (!is_ssl() || !current_user_can('manage_options') || ($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') { wp_die('Administrator HTTPS POST required.','',array('response'=>403)); }
        check_admin_referer('mscc_seo_save');
        try {
            $gsc = self::site(isset($_POST['gsc_site']) && is_string($_POST['gsc_site']) ? wp_unslash($_POST['gsc_site']) : '');
            $ga4 = self::property(isset($_POST['ga4_property']) && is_string($_POST['ga4_property']) ? wp_unslash($_POST['ga4_property']) : '');
            update_option(self::OPTION,array('gsc_site'=>$gsc,'ga4_property'=>$ga4),false);
        } catch (Throwable $e) { wp_die('Choose the Medical Sleep property and a valid GA4 property ID.','',array('response'=>400)); }
        wp_safe_redirect(admin_url('tools.php?page=mscc-bridge')); exit;
    }
    public static function render_settings() {
        if (!current_user_can('manage_options')) { return; }
        $s = get_option(self::OPTION,array());
        echo '<hr><h2>SEO — Search Console وGA4 والمقالات</h2><p>تُقرأ البيانات بحساب الخدمة المشفّر المحفوظ في إعدادات Google. يلزم منحه وصولاً مناسباً للخاصيتين؛ حفظ المعرّفات وحده لا يثبت الاتصال. لا يضيف هذا الربط أي كود تتبع.</p>';
        echo '<form method="post" action="'.esc_url(admin_url('admin-post.php')).'"><input type="hidden" name="action" value="mscc_seo_save">';
        wp_nonce_field('mscc_seo_save');
        echo '<p><label for="mscc-gsc">خاصية Search Console</label><br><select id="mscc-gsc" name="gsc_site">';
        foreach(array(''=>'غير محددة','https://medicalsleep.com.sa/'=>'https://medicalsleep.com.sa/','https://www.medicalsleep.com.sa/'=>'https://www.medicalsleep.com.sa/','sc-domain:medicalsleep.com.sa'=>'sc-domain:medicalsleep.com.sa') as $v=>$label){echo '<option value="'.esc_attr($v).'"'.(($s['gsc_site']??'')===$v?' selected':'').'>'.esc_html($label).'</option>';}
        echo '</select></p><p><label for="mscc-ga4">معرّف خاصية GA4</label><br><input id="mscc-ga4" name="ga4_property" inputmode="numeric" pattern="[0-9]{1,12}" value="'.esc_attr($s['ga4_property']??'').'"></p><button class="button button-primary">حفظ إعدادات SEO</button></form>';
    }
    private static function site($s) {
        if (!is_string($s) || !in_array($s,array('','https://medicalsleep.com.sa/','https://www.medicalsleep.com.sa/','sc-domain:medicalsleep.com.sa'),true)) { throw new InvalidArgumentException('Invalid site'); } return $s;
    }
    private static function property($s) { if (!is_string($s) || ($s!=='' && preg_match('/\A[0-9]{1,12}\z/',$s)!==1)) { throw new InvalidArgumentException('Invalid property'); } return $s; }
    private static function range($r) { $from=$r->get_param('from');$to=$r->get_param('to'); MSCC_Protocol::range($from,$to,new DateTimeZone('UTC')); return array($from,$to); }
    private static function base($source,$from=null,$to=null) { return array('schema_version'=>1,'source'=>$source,'status'=>'not_configured','from'=>$from,'to'=>$to,'timezone'=>null,'refreshed_at'=>gmdate('c'),'currency'=>null,'columns'=>array(),'rows'=>array(),'total_rows'=>null,'limit'=>self::LIMIT,'truncated'=>false,'warnings'=>array()); }
    private static function failed($out,$reason) { $out['status']=in_array($reason,array('not_configured','permission_required','reauthorization_required','unsupported'),true)?$reason:'unavailable'; $out['rows']=array(); return $out; }
    private static function number($value) { if ((!is_string($value)&&!is_int($value)&&!is_float($value)) || !is_numeric($value) || !is_finite((float)$value) || abs((float)$value)>1e15) { throw new RuntimeException('Invalid number'); } return (string)$value; }
    private static function label($value,$max=2048) { if (!is_string($value)||strlen($value)>$max) {throw new RuntimeException('Invalid label');} return wp_strip_all_tags($value); }
    private static function url($value) {
        if (!is_string($value) || strlen($value)>4096) {return null;}
        $p=parse_url($value); if (!$p || ($p['scheme']??'')!=='https' || !in_array(strtolower($p['host']??''),array(self::HOST,'www.'.self::HOST),true) || isset($p['user']) || isset($p['pass']) || isset($p['port'])) {return null;}
        return 'https://'.strtolower($p['host']).($p['path']??'/');
    }
    private static function context() { return array('deadline'=>microtime(true)+12,'requests'=>0); }
    private static function post(&$ctx,$url,$body,$token) {
        $valid=preg_match('~\Ahttps://analyticsdata\.googleapis\.com/v1beta/properties/[0-9]{1,12}:(?:runReport|checkCompatibility)\z~',$url)===1;
        foreach(array('https://medicalsleep.com.sa/','https://www.medicalsleep.com.sa/','sc-domain:medicalsleep.com.sa') as $s){$valid=$valid||$url==='https://www.googleapis.com/webmasters/v3/sites/'.rawurlencode($s).'/searchAnalytics/query';}
        if (!$valid) {return array('failure'=>'permission_required');}
        $remaining=$ctx['deadline']-microtime(true); if($ctx['requests']>=4||$remaining<0.5){return array('failure'=>'request_limit');}$ctx['requests']++;
        $res=wp_remote_post($url,array('timeout'=>min(4,$remaining),'redirection'=>0,'sslverify'=>true,'limit_response_size'=>1048576,'headers'=>array('Authorization'=>'Bearer '.$token,'Content-Type'=>'application/json','Accept'=>'application/json'),'body'=>wp_json_encode($body)));
        if(is_wp_error($res)){return array('failure'=>'provider_unavailable');}
        $status=(int)wp_remote_retrieve_response_code($res);$raw=wp_remote_retrieve_body($res);
        if($status===401){return array('failure'=>'reauthorization_required');}if($status===403){return array('failure'=>'permission_required');}if($status===400){return array('failure'=>'unsupported');}
        if($status!==200||!is_string($raw)||strlen($raw)>=1048576){return array('failure'=>'provider_unavailable');}
        $data=json_decode($raw,true,32);return is_array($data)&&!isset($data['error'])?array('data'=>$data):array('failure'=>'invalid_provider_response');
    }
    public static function search($request) {
        try {list($from,$to)=self::range($request);$dimension=$request->get_param('dimension')??'totals';if(!in_array($dimension,array('totals','query','page','date','device','country'),true)){throw new InvalidArgumentException();}}
        catch(Throwable $e){return new WP_Error('mscc_seo_request','Invalid SEO report request.',array('status'=>400));}
        $out=self::base('search_console',$from,$to);$out['timezone']='America/Los_Angeles';
        $out['columns']=$dimension==='totals'?array('clicks','impressions','ctr','position'):array($dimension,'clicks','impressions','ctr','position');
        $out['warnings']=array('بيانات بحث Google النهائية فقط بتوقيت المحيط الهادئ؛ الأيام الحديثة قد لا تكون جاهزة. الكلمات المجهولة والصفوف المحدودة تجعل مجموع الجداول مختلفاً عن إجمالي الموقع. النقرات ليست زيارات GA4 ولا مبيعات.');
        $s=get_option(self::OPTION,array());try{$site=self::site($s['gsc_site']??'');}catch(Throwable $e){return self::failed($out,'not_configured');}if(!$site){return $out;}
        $ctx=self::context();$oauth=MSCC_Google::readonly_access_token('seo',$ctx);if(isset($oauth['failure'])){return self::failed($out,$oauth['failure']);}
        $body=array('startDate'=>$from,'endDate'=>$to,'type'=>'web','dataState'=>'final','rowLimit'=>$dimension==='totals'?1:self::LIMIT+1);
        if($dimension!=='totals'){$body['dimensions']=array($dimension);}
        $res=self::post($ctx,'https://www.googleapis.com/webmasters/v3/sites/'.rawurlencode($site).'/searchAnalytics/query',$body,$oauth['access_token']);
        if(isset($res['failure'])){return self::failed($out,$res['failure']);}
        try {
            $rows=$res['data']['rows']??array();if(!is_array($rows)||count($rows)>self::LIMIT+1){throw new RuntimeException();}
            foreach(array_slice($rows,0,self::LIMIT) as $row){$r=array();if($dimension!=='totals'){$keys=$row['keys']??array();if(count($keys)!==1){throw new RuntimeException();}$r[$dimension]=$dimension==='page'?self::url($keys[0]):self::label($keys[0]);}
                foreach(array('clicks','impressions','ctr','position') as $k){$r[$k]=array_key_exists($k,$row)?self::number($row[$k]):null;if($r[$k]!==null&&((float)$r[$k]<0||($k==='ctr'&&(float)$r[$k]>1))){throw new RuntimeException();}}
                $out['rows'][]=$r;
            }
            $out['status']='connected';$out['truncated']=count($rows)>self::LIMIT;
        }catch(Throwable $e){return self::failed($out,'invalid_provider_response');}return $out;
    }
    private static function organic_filter() { return array('andGroup'=>array('expressions'=>array(array('filter'=>array('fieldName'=>'sessionDefaultChannelGroup','stringFilter'=>array('matchType'=>'EXACT','value'=>'Organic Search'))),array('filter'=>array('fieldName'=>'hostName','inListFilter'=>array('values'=>array(self::HOST,'www.'.self::HOST))))))); }
    public static function analytics($request) {
        try {list($from,$to)=self::range($request);$report=$request->get_param('report')??'totals';if(!in_array($report,array('totals','landing_pages','products'),true)){throw new InvalidArgumentException();}}
        catch(Throwable $e){return new WP_Error('mscc_seo_request','Invalid organic report request.',array('status'=>400));}
        $out=self::base('ga4',$from,$to);$s=get_option(self::OPTION,array());try{$property=self::property($s['ga4_property']??'');}catch(Throwable $e){return self::failed($out,'not_configured');}
        $dims=$report==='landing_pages'?array('landingPage'):($report==='products'?array('itemId','itemName'):array());
        $metrics=$report==='products'?array('itemsViewed','itemsPurchased','itemRevenue'):array('sessions','totalUsers','engagedSessions','engagementRate','ecommercePurchases','purchaseRevenue');
        $out['columns']=array_merge($dims,$metrics);$out['warnings']=array('زيارات قناة Organic Search على نطاق المتجر وفق إسناد الجلسة في GA4. إيراد الشراء بحسب أحداث التتبع بعد الاستردادات المبلّغ عنها؛ لا يساوي الإيراد المحاسبي في WooCommerce. لا يمكن ربط كلمة بحث بعينها بمبيعات فردية.');
        if($report==='products'){$out['warnings'][]='وحدات المنتجات المعروضة تجمع الكميات في أحداث view_item، وليست عدد الزوار؛ إيراد المنتجات بعد الاستردادات المبلّغ عنها ويستبعد الضريبة والشحن.';}
        if(!$property){return $out;}$ctx=self::context();$oauth=MSCC_Google::readonly_access_token('seo',$ctx);if(isset($oauth['failure'])){return self::failed($out,$oauth['failure']);}
        $fields=array('dimensions'=>array_map(function($v){return array('name'=>$v);},$dims),'metrics'=>array_map(function($v){return array('name'=>$v);},$metrics),'dimensionFilter'=>self::organic_filter());
        $url='https://analyticsdata.googleapis.com/v1beta/properties/'.$property;
        if($report!=='totals'){
            $check=self::post($ctx,$url.':checkCompatibility',$fields,$oauth['access_token']);if(isset($check['failure'])){return self::failed($out,$check['failure']);}
            $found=array();foreach(array('dimensionCompatibilities','metricCompatibilities') as $group){foreach($check['data'][$group]??array() as $c){$m=$c['dimensionMetadata']??($c['metricMetadata']??array());if(isset($m['apiName'])){$found[$m['apiName']]=$c['compatibility']??'';}}}
            foreach(array_merge($dims,$metrics) as $f){if(($found[$f]??'')!=='COMPATIBLE'){return self::failed($out,'unsupported');}}
        }
        $body=$fields+array('dateRanges'=>array(array('startDate'=>$from,'endDate'=>$to)),'limit'=>self::LIMIT,'keepEmptyRows'=>false,'returnPropertyQuota'=>true);
        $body['orderBys']=array(array('metric'=>array('metricName'=>$report==='products'?'itemsViewed':'sessions'),'desc'=>true));
        $res=self::post($ctx,$url.':runReport',$body,$oauth['access_token']);if(isset($res['failure'])){return self::failed($out,$res['failure']);}
        try{
            $data=$res['data'];$headers=array_map(function($h){return $h['name']??null;},$data['metricHeaders']??array());$dh=array_map(function($h){return $h['name']??null;},$data['dimensionHeaders']??array());
            if($headers!==$metrics||$dh!==$dims){throw new RuntimeException();}$rows=$data['rows']??array();if(!is_array($rows)||count($rows)>self::LIMIT){throw new RuntimeException();}
            foreach($rows as $row){$r=array();if(count($row['dimensionValues']??array())!==count($dims)||count($row['metricValues']??array())!==count($metrics)){throw new RuntimeException();}
                foreach($dims as $i=>$name){$v=self::label($row['dimensionValues'][$i]['value']??null);$r[$name]=$name==='landingPage'?explode('?',explode('#',$v)[0])[0]:$v;}
                foreach($metrics as $i=>$name){$v=$row['metricValues'][$i]['value']??null;$r[$name]=$v===null?null:self::number($v);}$out['rows'][]=$r;
            }
            $metadata=$data['metadata']??array();$out['timezone']=isset($metadata['timeZone'])?self::label($metadata['timeZone'],80):null;
            $currency=$metadata['currencyCode']??null;if($currency!==null&&(!is_string($currency)||preg_match('/\A[A-Z]{3}\z/',$currency)!==1)){throw new RuntimeException();}$out['currency']=$currency;
            $count=$data['rowCount']??count($rows);if(!is_int($count)||$count<0){throw new RuntimeException();}$out['total_rows']=$count;$out['truncated']=$count>count($rows);$out['status']='connected';
            foreach(array('dataLossFromOtherRow','subjectToThresholding','samplingMetadatas') as $flag){if(!empty($metadata[$flag])){$out['warnings'][]='طبق Google قيود تجميع أو خصوصية أو أخذ عينات على التقرير؛ الأرقام المعروضة ليست تعداداً كاملاً لجميع الأحداث.';break;}}
        }catch(Throwable $e){return self::failed($out,'invalid_provider_response');}return $out;
    }
    private static function short_text($text,$length) {
        $text=wp_strip_all_tags($text);preg_match('/\A.{0,'.(int)$length.'}/us',$text,$match);return $match[0]??'';
    }
    public static function articles($request) {
        $page=$request->get_param('page')??'1';if(!is_scalar($page)||preg_match('/\A[1-9][0-9]{0,3}\z/',(string)$page)!==1){return new WP_Error('mscc_seo_page','Invalid page.',array('status'=>400));}
        $out=self::base('wordpress_articles');$out['limit']=25;$out['timezone']='UTC';$out['columns']=array('title','url','published','modified','words','seo_description','focus_keyword');
        $out['warnings']=array('قائمة المقالات المنشورة حالياً، مستقلة عن فلتر تاريخ الأداء. الوصف والكلمة المستهدفة من إعدادات المقال؛ ليست قياساً للترتيب أو دليلاً على ظهورها في Google. مراجعة المحتوى لا تغيّر المقال تلقائياً.');
        $q=new WP_Query(array('post_type'=>'post','post_status'=>'publish','posts_per_page'=>25,'paged'=>(int)$page,'orderby'=>'modified','order'=>'DESC','ignore_sticky_posts'=>true,'has_password'=>false));
        foreach($q->posts as $p){
            $description=get_post_meta($p->ID,'rank_math_description',true);if(!$description){$description=get_post_meta($p->ID,'_yoast_wpseo_metadesc',true);}
            $keyword=get_post_meta($p->ID,'rank_math_focus_keyword',true);$content=(string)$p->post_content;$bounded=substr($content,0,131072);$plain=wp_strip_all_tags(strip_shortcodes($bounded));preg_match_all('/[\p{L}\p{N}]+/u',$plain,$words);
            $out['rows'][]=array('title'=>self::short_text(get_the_title($p->ID),1000),'url'=>self::url(get_permalink($p->ID)),'published'=>get_post_time('c',true,$p),'modified'=>get_post_modified_time('c',true,$p),'words'=>strlen($content)>131072?null:(string)count($words[0]),'seo_description'=>is_string($description)?self::short_text($description,2000):'','focus_keyword'=>is_string($keyword)?self::short_text($keyword,1000):'');
        }
        $out['status']='connected';$out['total_rows']=(int)$q->found_posts;$out['truncated']=(int)$q->max_num_pages>(int)$page;return $out;
    }
}
