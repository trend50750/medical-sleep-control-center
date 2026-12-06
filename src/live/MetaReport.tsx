import {useEffect,useMemo,useState,useSyncExternalStore} from 'react';
import {AlertCircle,BarChart3,ChevronLeft,ChevronRight,Clock3,Eye,Info,LoaderCircle,LockKeyhole,MousePointerClick,RefreshCw,ShieldCheck,ShoppingBag,Target,Wallet} from 'lucide-react';
import {Badge,Button,EmptyState,Panel,StatCard} from '../ui';
import {liveErrorMessage} from './client';
import type {ReadClient} from './client';
import {timestampLabel,validateRange} from './dates';
import {attributedRoas,clickThroughRate,metaNumber,metaObjectiveLabel} from './meta';
import type {MetaConnectionStatus,MetaSummary} from './meta';
import {LiveError} from './types';
import type {ConnectionSnapshot,LiveRange} from './types';
import './meta.css';

interface MetaReportProps {client:ReadClient;range:LiveRange;refreshKey?:number}
type Loaded={connection:ConnectionSnapshot;key:string;data:MetaSummary|null;error:unknown|null};

/** Shares the existing in-memory read session. A demo login cannot request this report. */
export default function MetaReport({client,range,refreshKey=0}:MetaReportProps){
  const connection=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot);
  const [retry,setRetry]=useState(0),[loaded,setLoaded]=useState<Loaded|null>(null);
  const key=`${range.from}/${range.to}/${refreshKey}/${retry}`;
  const dateError=validateRange(range);
  useEffect(()=>{
    setLoaded(null);
    if(connection.status!=='connected'||dateError)return;
    const controller=new AbortController();let active=true;
    void client.metaSummary(range,controller.signal).then(data=>{if(active)setLoaded({connection,key,data,error:null})}).catch(error=>{if(active&&!(error instanceof LiveError&&['aborted','session_changed'].includes(error.code)))setLoaded({connection,key,data:null,error})});
    return()=>{active=false;controller.abort()};
  },[client,connection,range.from,range.to,key,dateError]);
  if(connection.status!=='connected')return <section className="meta-report" dir="rtl"><Panel className="meta-unconnected"><LockKeyhole size={32}/><h2>يلزم تسجيل الدخول للقراءة</h2><p>تقارير Meta متاحة داخل جلسة المتجر المعتمدة فقط. ابدأ الاتصال من شاشة الدخول؛ لا تُستخدم بيانات العرض التجريبي هنا.</p><Badge tone="gray">لا توجد بيانات إعلانية معروضة</Badge></Panel></section>;
  if(dateError)return <div className="live-error" role="alert"><AlertCircle size={20}/><p>{dateError}</p></div>;
  const current=loaded?.connection===connection&&loaded.key===key?loaded:null;
  if(!current)return <div className="live-loading" role="status"><LoaderCircle size={23}/><span>جارٍ التحقق من اتصال Meta وقراءة التقرير…</span></div>;
  if(current.error||!current.data)return <div className="live-error" role="alert"><AlertCircle size={20}/><div><strong>تعذر تحميل تقرير Meta</strong><p>{current.error instanceof LiveError&&current.error.code==='service_unavailable'?'خدمة تقارير Meta غير متاحة من بوابة المتجر حاليًا. لم تُعرض أرقام بديلة.':liveErrorMessage(current.error)}</p></div><Button onClick={()=>setRetry(value=>value+1)}><RefreshCw size={14}/>إعادة المحاولة</Button></div>;
  return <MetaReportContent key={`${range.from}/${range.to}`} data={current.data} onRefresh={()=>setRetry(value=>value+1)}/>;
}

const disconnectedCopy:Record<Exclude<MetaConnectionStatus,'connected'>,{title:string;description:string}>={
  not_configured:{title:'حساب Meta الإعلاني غير متصل بعد',description:'يلزم تفويض حساب Meta الإعلاني وإعداد اتصال القراءة على بوابة المتجر. ستظهر التقارير الفعلية هنا بعد تفعيل الاتصال.'},
  reauthorization_required:{title:'اتصال Meta يحتاج تجديد التفويض',description:'انتهت صلاحية تفويض Meta أو لم تعد صلاحية القراءة متاحة للحساب المحدد. يجدد مسؤول الربط التفويض من إعدادات البوابة؛ تظل جلسة المتجر مستقلة.'},
  unavailable:{title:'بيانات Meta غير متاحة حاليًا',description:'تعذر الحصول على تقرير موثوق من Meta الآن. أعد المحاولة لاحقًا أو اطلب من مسؤول الربط مراجعة الاتصال.'},
};
function ratioLabel(value:number|null,suffix='×'):string {return value===null?'غير متاح':`${new Intl.NumberFormat('ar-SA',{maximumFractionDigits:2}).format(value)} ${suffix}`}
function coverageReason(reason:string|null):string {const messages:Record<string,string>={page_limit:'بلغت القراءة الحد الأقصى لصفحات الحملات.',request_limit:'بلغت القراءة مهلة الاتصال أو حد الطلبات.',rate_limited:'وصل الاتصال إلى حد طلبات Meta.',provider_unavailable:'توقف الوصول إلى Meta قبل اكتمال القائمة.',invalid_provider_response:'لم تتوافق بعض بيانات Meta مع عقد التقرير.'};return reason&&messages[reason]?messages[reason]:'لم تكتمل قراءة جميع صفحات الحملات.'}

export function MetaReportContent({data,onRefresh}:{data:MetaSummary;onRefresh?:()=>void}){
  const [objective,setObjective]=useState('all'),[page,setPage]=useState(1);
  const objectives=useMemo(()=>[...new Set(data.campaigns.map(c=>c.objective))].sort(),[data.campaigns]);
  const selected=objectives.includes(objective)?objective:'all';
  const filtered=data.campaigns.filter(c=>selected==='all'||c.objective===selected);
  const pages=Math.max(1,Math.ceil(filtered.length/10)),currentPage=Math.min(page,pages),rows=filtered.slice((currentPage-1)*10,currentPage*10);
  if(!data.connection.connected){const copy=disconnectedCopy[data.connection.status as Exclude<MetaConnectionStatus,'connected'>];return <section className="meta-report" dir="rtl"><Panel className="meta-unconnected"><div className="meta-brand-symbol">m</div><Badge tone={data.connection.status==='not_configured'?'gray':'orange'}>{data.connection.status==='not_configured'?'غير متصل':'يحتاج مراجعة'}</Badge><h2>{copy.title}</h2><p>{copy.description}</p><div className="meta-scope-note"><ShieldCheck size={17}/><span>قراءة التقارير فقط؛ لا توجد صلاحية لإنشاء حملات أو تعديل الإنفاق.</span></div>{onRefresh&&<Button onClick={onRefresh}><RefreshCw size={15}/>التحقق من الاتصال</Button>}<small>لم تُعرض أرقام تقديرية أو بيانات منصات أخرى.</small></Panel></section>}
  const m=data.metrics,account=data.account!,currency=account.currency;
  const metric=(value:string|null|undefined)=>metaNumber(value??null);
  return <section className="meta-report" dir="rtl">
    <div className="meta-account-line"><div className="meta-account-identity"><div className="meta-brand-symbol">m</div><div><strong>{account.name}</strong><span>Meta Ads · <bdi>{account.id}</bdi> · {currency}</span></div></div><div><Badge tone="green">متصل للقراءة</Badge>{onRefresh&&<Button variant="ghost" onClick={onRefresh} aria-label="تحديث تقرير Meta"><RefreshCw size={15}/></Button>}</div></div>
    <div className="meta-report-context"><span>فترة Meta: <bdi>{data.date_range.from}</bdi> إلى <bdi>{data.date_range.to}</bdi></span><span>توقيت الحساب: <bdi>{data.date_range.timezone||account.timezone||'غير معروف'}</bdi></span></div>
    {!data.coverage.metrics_complete&&<div className="live-coverage-warning" role="status"><AlertCircle size={20}/><div><strong>إجماليات الحساب غير متاحة</strong><p>{data.coverage.metrics_reason==='no_reported_data'?'لم ترجع Meta صف إجماليات للحساب خلال الفترة؛ لا يُفترض أن القيم تساوي صفرًا.':'لم يكتمل تقرير الحساب المستقل من Meta.'} لا تُجمع صفوف الحملات لإنتاج إجماليات بديلة، وقد تبقى بعض صفوف الحملات متاحة أدناه.</p></div></div>}
    <div className="stats-grid">
      <StatCard label="الإنفاق الإعلاني" value={metric(m?.spend)} unit={m?currency:undefined} icon={<Wallet size={19}/>} hint="إجمالي الحساب خلال الفترة" tone="teal"/>
      <StatCard label="قيمة الشراء المنسوبة" value={metric(m?.purchase_value)} unit={m?.purchase_value!==null&&m?currency:undefined} icon={<ShoppingBag size={19}/>} hint="وفق إسناد Meta؛ ليست إيرادات المتجر"/>
      <StatCard label="ROAS المنسوب إلى Meta" value={ratioLabel(m?attributedRoas(m.purchase_value,m.spend):null)} icon={<Target size={19}/>} hint="قيمة الشراء المنسوبة ÷ الإنفاق" tone="purple"/>
      <StatCard label="عمليات الشراء المنسوبة" value={metric(m?.purchases)} icon={<ShoppingBag size={19}/>} hint="مصدر واحد دون جمع أحداث متداخلة" tone="orange"/>
    </div>
    <div className="stats-grid meta-secondary-stats">
      <StatCard label="مرات الظهور" value={metric(m?.impressions)} icon={<Eye size={18}/>} hint="مرات عرض الإعلان"/>
      <StatCard label="النقرات" value={metric(m?.clicks)} icon={<MousePointerClick size={18}/>} hint="جميع النقرات التي أبلغت عنها Meta"/>
      <StatCard label="الوصول" value={metric(m?.reach)} icon={<BarChart3 size={18}/>} hint="من تقرير الحساب؛ لا يُجمع من الحملات"/>
      <StatCard label="معدل النقر CTR" value={ratioLabel(m?clickThroughRate(m.clicks,m.impressions):null,'%')} icon={<MousePointerClick size={18}/>} hint="جميع النقرات ÷ مرات الظهور"/>
    </div>
    <div className="meta-attribution"><Info size={19}/><div><strong>كيف تُقرأ النتائج المنسوبة؟</strong><p>نافذة الإسناد: ٧ أيام بعد النقر ويوم واحد بعد المشاهدة، وفق وقت التحويل. قد تختلف النتائج عن طلبات WooCommerce التي تُعرض حسب تاريخ إنشاء الطلب؛ لا تُجمع القيم بين المصدرين.</p><p>مصدر الشراء المعتمد: <bdi>{data.attribution.purchase_action_type}</bdi>. الأولوية الوحيدة لهذا الإصدار هي هذا الحدث؛ لا تُضاف إليه أحداث Pixel أو purchase المتداخلة. إذا لم ترسله Meta تظهر «غير متاح».</p>{data.attribution.warning&&<p>{data.attribution.warning}</p>}</div></div>
    {!data.coverage.complete&&<div className="live-coverage-warning" role="status"><AlertCircle size={20}/><div><strong>قائمة الحملات غير مكتملة</strong><p>{coverageReason(data.coverage.reason)} وصلت {metaNumber(String(data.coverage.rows_fetched),0)} صفوف عبر {metaNumber(String(data.coverage.pages_fetched),0)} صفحات من حد قراءة أقصاه {metaNumber(String(data.coverage.max_pages),0)} صفحات. الفلتر يعرض الصفوف المستلمة فقط؛ {data.coverage.metrics_complete?'إجماليات الحساب أعلاه مكتملة من تقرير مستقل.':'إجماليات الحساب غير متاحة.'}</p></div></div>}
    <Panel title="أداء الحملات" subtitle="صفوف Meta خلال الفترة المحددة؛ قراءة فقط" action={<Badge tone={data.coverage.complete?'green':'orange'}>{data.coverage.complete?'قائمة مكتملة':'قائمة جزئية'}</Badge>}>
      <div className="meta-filter-bar"><label htmlFor="meta-objective">هدف الحملة<select id="meta-objective" value={selected} onChange={event=>{setObjective(event.target.value);setPage(1)}}><option value="all">كل الأهداف المستلمة</option>{objectives.map(value=><option key={value} value={value}>{metaObjectiveLabel(value)}</option>)}</select></label><span>فلتر محلي للجدول؛ بطاقات الإجماليات تعرض الحساب بالكامل.</span></div>
      {filtered.length===0?<EmptyState title="لا توجد صفوف حملات لهذه الفترة" description={data.coverage.complete?'لم يرجع تقرير Meta حملات ضمن الفترة المختارة.':'التقرير جزئي. غياب الصفوف لا يؤكد عدم وجود حملات.'}/>:<><div className="table-wrap"><table className="data-table live-table meta-table"><thead><tr><th>الحملة</th><th>الهدف</th><th>الإنفاق ({currency})</th><th>الظهور</th><th>النقرات</th><th>الوصول</th><th>الشراء المنسوب</th><th>قيمته ({currency})</th><th>ROAS المنسوب</th></tr></thead><tbody>{rows.map(c=><tr key={c.id}><td><strong>{c.name}</strong><bdi className="live-cell-sub">{c.id}</bdi></td><td>{metaObjectiveLabel(c.objective)}</td><td>{metaNumber(c.spend)}</td><td>{metaNumber(c.impressions,0)}</td><td>{metaNumber(c.clicks,0)}</td><td>{metaNumber(c.reach,0)}</td><td>{metaNumber(c.purchases)}</td><td>{metaNumber(c.purchase_value)}</td><td>{ratioLabel(attributedRoas(c.purchase_value,c.spend))}</td></tr>)}</tbody></table></div><div className="live-pagination"><span>{metaNumber(String(filtered.length),0)} حملات مستلمة تطابق الفلتر · صفحة {metaNumber(String(currentPage),0)} من {metaNumber(String(pages),0)}</span><div><Button disabled={currentPage===1} onClick={()=>setPage(currentPage-1)} aria-label="صفحة الحملات السابقة"><ChevronRight size={17}/></Button><Button disabled={currentPage===pages} onClick={()=>setPage(currentPage+1)} aria-label="صفحة الحملات التالية"><ChevronLeft size={17}/></Button></div></div></>}
    </Panel>
    <div className="live-data-stamp"><Clock3 size={13}/><span>آخر قراءة: {timestampLabel(data.refreshed_at,account.timezone||'UTC')}{!account.timezone&&' (UTC؛ توقيت الحساب غير معروف)'}</span><Badge tone="gray">المصدر: Meta Ads API</Badge></div>
    <div className="meta-scope-note"><ShieldCheck size={16}/><span>هذا التقرير لا يثبت الرصيد المتاح أو المديونية، ولا يفعّل أي حساب على منصة أخرى. أسعار الشراء المنسوبة ليست أرباحًا.</span></div>
  </section>;
}
