import {useEffect,useMemo,useState,useSyncExternalStore} from 'react';
import {AlertCircle,ChevronLeft,ChevronRight,Clock3,Coins,Eye,Info,LoaderCircle,LockKeyhole,MousePointerClick,RefreshCw,ShieldCheck,Target,TrendingUp,Wallet} from 'lucide-react';
import {Badge,Button,EmptyState,Panel,StatCard} from '../ui';
import {liveErrorMessage} from './client';
import type {ReadClient} from './client';
import {timestampLabel,validateRange} from './dates';
import {googleChannelLabel,googleNumber,googleRatio,googleStatusLabel,selectGoogleCampaigns} from './google';
import type {GoogleConnectionStatus,GoogleSummary} from './google';
import {LiveError} from './types';
import type {ConnectionSnapshot,LiveRange} from './types';
import './google.css';

interface GoogleReportProps {client:ReadClient;range:LiveRange;refreshKey?:number}
type Loaded={connection:ConnectionSnapshot;key:string;data:GoogleSummary|null;error:unknown|null};

/** Uses only the existing live bearer. Never reads demo sessions, provider credentials or local snapshots. */
export default function GoogleReport({client,range,refreshKey=0}:GoogleReportProps){
  const connection=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot);
  const [retry,setRetry]=useState(0),[loaded,setLoaded]=useState<Loaded|null>(null);
  const key=`${range.from}/${range.to}/${refreshKey}/${retry}`,dateError=validateRange(range);
  useEffect(()=>{
    setLoaded(null);if(connection.status!=='connected'||dateError)return;
    const controller=new AbortController();let active=true;
    void client.googleSummary(range,controller.signal).then(data=>{if(active)setLoaded({connection,key,data,error:null})}).catch(error=>{if(active&&!(error instanceof LiveError&&['aborted','session_changed'].includes(error.code)))setLoaded({connection,key,data:null,error})});
    return()=>{active=false;controller.abort()};
  },[client,connection,range.from,range.to,key,dateError]);
  if(connection.status!=='connected')return <section className="google-report" dir="rtl"><Panel className="google-unconnected"><LockKeyhole size={32}/><h2>يلزم تسجيل الدخول للقراءة</h2><p>تقارير Google Ads متاحة داخل جلسة المتجر المعتمدة فقط. ابدأ الاتصال من شاشة الدخول؛ لا تُستخدم بيانات العرض التجريبي هنا.</p><Badge tone="gray">لا توجد بيانات إعلانية معروضة</Badge></Panel></section>;
  if(dateError)return <div className="live-error" role="alert"><AlertCircle size={20}/><p>{dateError}</p></div>;
  const current=loaded?.connection===connection&&loaded.key===key?loaded:null;
  if(!current)return <div className="live-loading" role="status"><LoaderCircle size={23}/><span>جارٍ التحقق من اتصال Google Ads وقراءة التقرير…</span></div>;
  if(current.error||!current.data)return <div className="live-error" role="alert"><AlertCircle size={20}/><div><strong>تعذر تحميل تقرير Google Ads</strong><p>{current.error instanceof LiveError&&current.error.code==='service_unavailable'?'خدمة تقارير Google Ads غير متاحة من بوابة المتجر حاليًا. لم تُعرض أرقام بديلة.':liveErrorMessage(current.error)}</p></div><Button onClick={()=>setRetry(value=>value+1)}><RefreshCw size={14}/>إعادة المحاولة</Button></div>;
  return <GoogleReportContent key={`${range.from}/${range.to}`} data={current.data} onRefresh={()=>setRetry(value=>value+1)}/>;
}

const disconnectedCopy:Record<Exclude<GoogleConnectionStatus,'connected'>,{title:string;description:string}>={
  not_configured:{title:'حساب Google Ads غير متصل بعد',description:'يلزم تفويض حساب Google Ads وإعداد اتصال القراءة على بوابة المتجر. ستظهر التقارير الفعلية بعد تفعيل الاتصال.'},
  reauthorization_required:{title:'اتصال Google Ads يحتاج مراجعة التفويض',description:'لم تعد بيانات الاتصال أو صلاحية قراءة الحساب متاحة. يراجع مسؤول الربط التفويض من إعدادات البوابة؛ تظل جلسة المتجر مستقلة.'},
  unavailable:{title:'بيانات Google Ads غير متاحة حاليًا',description:'تعذر الحصول على تقرير موثوق من Google Ads الآن. أعد المحاولة لاحقًا أو اطلب من مسؤول الربط مراجعة الاتصال.'},
};
function ratioLabel(value:number|null,suffix='×'):string {return value===null?'غير متاح':`${new Intl.NumberFormat('ar-SA',{maximumFractionDigits:2}).format(value)} ${suffix}`}
function coverageReason(reason:string|null):string {const messages:Record<string,string>={page_limit:'بلغت القراءة الحد الأقصى لصفحات الحملات.',row_limit:'بلغت القراءة الحد الأقصى لعدد صفوف الحملات.',request_limit:'بلغت القراءة مهلة الاتصال أو حد الطلبات.',rate_limited:'وصل الاتصال إلى حد طلبات Google Ads.',provider_unavailable:'توقف الوصول إلى Google Ads قبل اكتمال القائمة.',invalid_provider_response:'لم تتوافق بعض بيانات Google Ads مع عقد التقرير.'};return reason&&messages[reason]?messages[reason]:'لم تكتمل قراءة جميع صفحات الحملات.'}

export function GoogleReportContent({data,onRefresh}:{data:GoogleSummary;onRefresh?:()=>void}){
  const [channel,setChannel]=useState('all'),[status,setStatus]=useState('all'),[page,setPage]=useState(1);
  const channels=useMemo(()=>[...new Set(data.campaigns.map(c=>c.channel))].sort(),[data.campaigns]);
  const statuses=useMemo(()=>[...new Set(data.campaigns.map(c=>c.status))].sort(),[data.campaigns]);
  const selectedChannel=channels.includes(channel)?channel:'all',selectedStatus=statuses.includes(status)?status:'all';
  const selection=selectGoogleCampaigns(data.campaigns,selectedChannel,selectedStatus,page);
  if(!data.connection.connected){const copy=disconnectedCopy[data.connection.status as Exclude<GoogleConnectionStatus,'connected'>];return <section className="google-report" dir="rtl"><Panel className="google-unconnected"><div className="google-brand-symbol" aria-hidden="true">G</div><Badge tone={data.connection.status==='not_configured'?'gray':'orange'}>{data.connection.status==='not_configured'?'غير متصل':'يحتاج مراجعة'}</Badge><h2>{copy.title}</h2><p>{copy.description}</p><div className="google-scope-note"><ShieldCheck size={17}/><span>قراءة التقارير فقط؛ لا توجد صلاحية لإنشاء حملات أو تعديل الإنفاق من هذه اللوحة.</span></div>{onRefresh&&<Button onClick={onRefresh}><RefreshCw size={15}/>التحقق من الاتصال</Button>}<small>لم تُعرض أرقام تقديرية أو بيانات منصات أخرى.</small></Panel></section>}
  const m=data.metrics,account=data.account!,currency=account.currency,metric=(value:string|null|undefined)=>googleNumber(value??null);
  return <section className="google-report" dir="rtl">
    <div className="google-account-line"><div className="google-account-identity"><div className="google-brand-symbol" aria-hidden="true">G</div><div><strong>{account.name}</strong><span>Google Ads · <bdi>{account.id}</bdi> · {currency}</span></div></div><div><Badge tone="green">متصل للقراءة</Badge>{onRefresh&&<Button variant="ghost" onClick={onRefresh} aria-label="تحديث تقرير Google Ads"><RefreshCw size={15}/></Button>}</div></div>
    <div className="google-report-context"><span>فترة التفاعل الإعلاني: <bdi>{data.date_range.from}</bdi> إلى <bdi>{data.date_range.to}</bdi></span><span>توقيت الحساب: <bdi>{data.date_range.timezone||account.timezone||'غير معروف'}</bdi></span></div>
    {!data.coverage.metrics_complete&&<div className="live-coverage-warning" role="status"><AlertCircle size={20}/><div><strong>إجماليات الحساب غير متاحة</strong><p>{data.coverage.metrics_reason==='no_reported_data'?'لم يرجع Google Ads صف إجماليات للحساب خلال الفترة؛ لا يُفترض أن القيم تساوي صفرًا.':'لم يكتمل تقرير الحساب المستقل من Google Ads.'} لا تُجمع صفوف الحملات لإنتاج إجماليات بديلة، وقد تبقى بعض صفوف الحملات متاحة أدناه.</p></div></div>}
    <div className="stats-grid">
      <StatCard label="الإنفاق الإعلاني" value={metric(m?.spend)} unit={m?currency:undefined} icon={<Wallet size={19}/>} hint="بعملة الحساب بعد تحويل وحدات التكلفة" tone="teal"/>
      <StatCard label="قيمة التحويلات المنسوبة" value={metric(m?.conversions_value)} unit={m&&m.conversions_value!==null?currency:undefined} icon={<Coins size={19}/>} hint="قيمة Google Ads؛ ليست إيرادات المتجر"/>
      <StatCard label="العائد المنسوب للتحويلات" value={ratioLabel(m?googleRatio(m.conversions_value,m.spend):null)} icon={<TrendingUp size={19}/>} hint="قيمة التحويلات ÷ الإنفاق؛ ليس ربحًا" tone="purple"/>
      <StatCard label="التحويلات الأساسية المنسوبة" value={metric(m?.conversions)} icon={<Target size={19}/>} hint="قد تشمل مكالمات أو عملاء محتملين" tone="orange"/>
    </div>
    <div className="stats-grid google-secondary-stats">
      <StatCard label="مرات الظهور" value={metric(m?.impressions)} icon={<Eye size={18}/>} hint="مرات عرض الإعلان"/>
      <StatCard label="النقرات" value={metric(m?.clicks)} icon={<MousePointerClick size={18}/>} hint="النقرات المبلغ عنها من Google Ads"/>
      <StatCard label="معدل النقر CTR" value={ratioLabel(m?googleRatio(m.clicks,m.impressions,100):null,'%')} icon={<MousePointerClick size={18}/>} hint="النقرات ÷ مرات الظهور"/>
      <StatCard label="متوسط تكلفة النقرة" value={ratioLabel(m?googleRatio(m.spend,m.clicks):null,currency)} icon={<Coins size={18}/>} hint="الإنفاق ÷ النقرات"/>
    </div>
    <div className="google-attribution"><Info size={19}/><div><strong>تحويلات منسوبة وفق إعدادات الحساب</strong><p>تعرض هذه اللوحة مؤشر <bdi>{data.attribution.conversion_metric}</bdi> وقيمته <bdi>{data.attribution.value_metric}</bdi>. التحويلات ليست بالضرورة مشتريات؛ يعتمد تعريفها وقيمتها ونافذة إسنادها على إجراءات التحويل في حساب Google Ads.</p><p>الفترة حسب تاريخ التفاعل الإعلاني، وليست تاريخ إنشاء طلب WooCommerce أو تاريخ إتمام التحويل. لا تُجمع هذه القيم مع نتائج Meta أو إيرادات المتجر، ولا تُضاف إليها مؤشرات all_conversions. قد تظهر التحويلات بأجزاء عشرية بسبب توزيع الإسناد، أو قيم سالبة بعد تعديلات التحويل. القيمة الغائبة تُعرض «غير متاح».</p>{data.attribution.warning&&<p>{data.attribution.warning}</p>}</div></div>
    {!data.coverage.complete&&<div className="live-coverage-warning" role="status"><AlertCircle size={20}/><div><strong>قائمة الحملات غير مكتملة</strong><p>{coverageReason(data.coverage.reason)} وصلت {googleNumber(String(data.coverage.rows_fetched),0)} صفوف عبر {googleNumber(String(data.coverage.pages_fetched),0)} صفحات من حد قراءة أقصاه {googleNumber(String(data.coverage.max_pages),0)} صفحات. الفلاتر تعرض الصفوف المستلمة فقط؛ {data.coverage.metrics_complete?'إجماليات الحساب أعلاه مكتملة من تقرير مستقل.':'إجماليات الحساب غير متاحة.'}</p></div></div>}
    <Panel title="أداء حملات Google Ads" subtitle="صفوف الفترة المحددة؛ قراءة فقط" action={<Badge tone={data.coverage.complete?'green':'orange'}>{data.coverage.complete?'قائمة مكتملة':'قائمة جزئية'}</Badge>}>
      <div className="google-filter-bar"><label htmlFor="google-channel">نوع الحملة<select id="google-channel" value={selectedChannel} onChange={event=>{setChannel(event.target.value);setPage(1)}}><option value="all">كل الأنواع المستلمة</option>{channels.map(value=><option key={value} value={value}>{googleChannelLabel(value)}</option>)}</select></label><label htmlFor="google-status">الحالة الحالية<select id="google-status" value={selectedStatus} onChange={event=>{setStatus(event.target.value);setPage(1)}}><option value="all">كل الحالات المستلمة</option>{statuses.map(value=><option key={value} value={value}>{googleStatusLabel(value)}</option>)}</select></label><span>فلاتر محلية للجدول؛ بطاقات الإجماليات تعرض الحساب بالكامل.</span></div>
      {selection.total===0?<EmptyState title="لا توجد صفوف حملات مطابقة" description={data.coverage.complete?'عدّل فلاتر الجدول أو اختر فترة أخرى.':'التقرير جزئي. غياب الصفوف لا يؤكد عدم وجود حملات.'}/>:<><div className="table-wrap"><table className="data-table live-table google-table"><thead><tr><th>الحملة</th><th>النوع</th><th>الحالة الحالية</th><th>الإنفاق ({currency})</th><th>الظهور</th><th>النقرات</th><th>التحويلات المنسوبة</th><th>قيمتها ({currency})</th><th>القيمة ÷ الإنفاق</th></tr></thead><tbody>{selection.rows.map(c=><tr key={c.id}><td><strong>{c.name}</strong><bdi className="live-cell-sub">{c.id}</bdi></td><td>{googleChannelLabel(c.channel)}</td><td><Badge tone={c.status==='ENABLED'?'green':c.status==='PAUSED'?'orange':'gray'}>{googleStatusLabel(c.status)}</Badge></td><td>{googleNumber(c.spend)}</td><td>{googleNumber(c.impressions,0)}</td><td>{googleNumber(c.clicks,0)}</td><td>{googleNumber(c.conversions)}</td><td>{googleNumber(c.conversions_value)}</td><td>{ratioLabel(googleRatio(c.conversions_value,c.spend))}</td></tr>)}</tbody></table></div><div className="live-pagination"><span>{googleNumber(String(selection.total),0)} حملات مستلمة تطابق الفلاتر · صفحة {googleNumber(String(selection.page),0)} من {googleNumber(String(selection.pages),0)}</span><div><Button disabled={selection.page===1} onClick={()=>setPage(selection.page-1)} aria-label="صفحة حملات Google Ads السابقة"><ChevronRight size={17}/></Button><Button disabled={selection.page===selection.pages} onClick={()=>setPage(selection.page+1)} aria-label="صفحة حملات Google Ads التالية"><ChevronLeft size={17}/></Button></div></div></>}
    </Panel>
    <div className="live-data-stamp"><Clock3 size={13}/><span>آخر قراءة: {timestampLabel(data.refreshed_at,account.timezone||'UTC')}{!account.timezone&&' (UTC؛ توقيت الحساب غير معروف)'}</span><Badge tone="gray">المصدر: Google Ads API</Badge></div>
    <div className="google-scope-note"><ShieldCheck size={16}/><span>لا يتضمن هذا التقرير رصيد الحساب أو المديونية، ولا يفعّل أي منصة أخرى. الحالة المعروضة للحملة هي حالتها الحالية.</span></div>
  </section>;
}
