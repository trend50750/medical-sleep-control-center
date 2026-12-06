import {useEffect,useMemo,useState,useSyncExternalStore} from 'react';
import {AlertCircle,ChevronLeft,ChevronRight,Clock3,Eye,Info,LoaderCircle,LockKeyhole,MoveUp,RefreshCw,ShieldCheck,ShoppingBag,Target,Users,Wallet} from 'lucide-react';
import {Badge,Button,EmptyState,Panel,StatCard} from '../ui';
import {liveErrorMessage} from './client';
import type {ReadClient} from './client';
import {timestampLabel,validateRange} from './dates';
import {selectSnapCampaigns,snapFilterKey,snapNumber,snapObjectiveLabel,snapRatio,snapStatusLabel} from './snap';
import type {SnapConnectionStatus,SnapSummary} from './snap';
import {LiveError} from './types';
import type {ConnectionSnapshot,LiveRange} from './types';
import './snap.css';

interface SnapReportProps {client:ReadClient;range:LiveRange;refreshKey?:number}
type Loaded={connection:ConnectionSnapshot;key:string;data:SnapSummary|null;error:unknown|null};
export default function SnapReport({client,range,refreshKey=0}:SnapReportProps){
  const connection=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot);
  const [retry,setRetry]=useState(0),[loaded,setLoaded]=useState<Loaded|null>(null);
  const key=`${range.from}/${range.to}/${refreshKey}/${retry}`,dateError=validateRange(range);
  useEffect(()=>{
    setLoaded(null);if(connection.status!=='connected'||dateError)return;
    const controller=new AbortController();let active=true;
    void client.snapSummary(range,controller.signal).then(data=>{if(active)setLoaded({connection,key,data,error:null})}).catch(error=>{if(active&&!(error instanceof LiveError&&['aborted','session_changed'].includes(error.code)))setLoaded({connection,key,data:null,error})});
    return()=>{active=false;controller.abort()};
  },[client,connection,range.from,range.to,key,dateError]);
  if(connection.status!=='connected')return <section className="snap-report" dir="rtl"><Panel className="snap-unconnected"><LockKeyhole size={32}/><h2>يلزم تسجيل الدخول للقراءة</h2><p>تقارير Snapchat متاحة داخل جلسة المتجر المعتمدة فقط. ابدأ الاتصال من شاشة الدخول؛ لا تُستخدم بيانات العرض التجريبي هنا.</p><Badge tone="gray">لا توجد بيانات إعلانية معروضة</Badge></Panel></section>;
  if(dateError)return <div className="live-error" role="alert"><AlertCircle size={20}/><p>{dateError}</p></div>;
  const current=loaded?.connection===connection&&loaded.key===key?loaded:null;
  if(!current)return <div className="live-loading" role="status"><LoaderCircle size={23}/><span>جارٍ التحقق من اتصال Snapchat وقراءة التقرير…</span></div>;
  if(current.error||!current.data)return <div className="live-error" role="alert"><AlertCircle size={20}/><div><strong>تعذر تحميل تقرير Snapchat</strong><p>{current.error instanceof LiveError&&current.error.code==='service_unavailable'?'خدمة تقارير Snapchat غير متاحة من بوابة المتجر حاليًا. لم تُعرض أرقام بديلة.':liveErrorMessage(current.error)}</p></div><Button onClick={()=>setRetry(value=>value+1)}><RefreshCw size={14}/>إعادة المحاولة</Button></div>;
  return <SnapReportContent key={`${range.from}/${range.to}`} data={current.data} onRefresh={()=>setRetry(value=>value+1)}/>;
}
const disconnectedCopy:Record<Exclude<SnapConnectionStatus,'connected'>,{title:string;description:string}>={
  not_configured:{title:'حساب Snapchat الإعلاني غير متصل بعد',description:'يلزم تفويض حساب Snapchat وإعداد اتصال التقارير على بوابة المتجر. ستظهر البيانات الفعلية بعد تفعيل الاتصال.'},
  reauthorization_required:{title:'اتصال Snapchat يحتاج تجديد التفويض',description:'لم يعد تفويض Snapchat أو الوصول إلى الحساب المحدد صالحًا. يراجع مسؤول الربط التفويض من إعدادات البوابة؛ تظل جلسة المتجر مستقلة.'},
  unavailable:{title:'بيانات Snapchat غير متاحة حاليًا',description:'تعذر الحصول على تقرير موثوق من Snapchat الآن. أعد المحاولة لاحقًا أو اطلب من مسؤول الربط مراجعة الاتصال.'},
};
function ratioLabel(value:number|null,suffix='×'):string {return value===null?'غير متاح':`${new Intl.NumberFormat('ar-SA',{maximumFractionDigits:2}).format(value)} ${suffix}`}
function coverageReason(reason:string|null):string {const messages:Record<string,string>={page_limit:'بلغت القراءة الحد الأقصى لصفحات الحملات.',row_limit:'بلغت القراءة الحد الأقصى لعدد صفوف الحملات.',request_limit:'بلغت القراءة مهلة الاتصال أو حد الطلبات.',rate_limited:'وصل الاتصال إلى حد طلبات Snapchat.',provider_unavailable:'توقف الوصول إلى Snapchat قبل اكتمال القائمة.',invalid_provider_response:'لم تتوافق بعض بيانات Snapchat مع عقد التقرير.'};return reason&&messages[reason]?messages[reason]:'لم تكتمل قراءة جميع صفحات الحملات.'}

export function SnapReportContent({data,onRefresh}:{data:SnapSummary;onRefresh?:()=>void}){
  const [objective,setObjective]=useState('all'),[status,setStatus]=useState('all'),[page,setPage]=useState(1);
  const objectives=useMemo(()=>[...new Set(data.campaigns.map(c=>snapFilterKey(c.objective)))].sort(),[data.campaigns]);
  const statuses=useMemo(()=>[...new Set(data.campaigns.map(c=>snapFilterKey(c.status)))].sort(),[data.campaigns]);
  const selectedObjective=objectives.includes(objective)?objective:'all',selectedStatus=statuses.includes(status)?status:'all';
  const selection=selectSnapCampaigns(data.campaigns,selectedObjective,selectedStatus,page);
  if(!data.connection.connected){const copy=disconnectedCopy[data.connection.status as Exclude<SnapConnectionStatus,'connected'>];return <section className="snap-report" dir="rtl"><Panel className="snap-unconnected"><div className="snap-brand-symbol" aria-hidden="true">S</div><Badge tone={data.connection.status==='not_configured'?'gray':'orange'}>{data.connection.status==='not_configured'?'غير متصل':'يحتاج مراجعة'}</Badge><h2>{copy.title}</h2><p>{copy.description}</p><div className="snap-scope-note"><ShieldCheck size={17}/><span>تقرأ هذه اللوحة التقارير فقط؛ لا تنشئ حملات ولا تغيّر الإنفاق.</span></div>{onRefresh&&<Button onClick={onRefresh}><RefreshCw size={15}/>التحقق من الاتصال</Button>}<small>لم تُعرض أرقام تقديرية أو بيانات منصات أخرى.</small></Panel></section>}
  const m=data.metrics,account=data.account!,currency=account.currency,metric=(value:string|null|undefined)=>snapNumber(value??null);
  const missingMetadata=data.coverage.metadata_complete===false||data.campaigns.some(c=>c.name===null||c.status===null||c.objective===null);
  return <section className="snap-report" dir="rtl">
    <div className="snap-account-line"><div className="snap-account-identity"><div className="snap-brand-symbol" aria-hidden="true">S</div><div><strong>{account.name}</strong><span>Snapchat Ads · <bdi>{account.id}</bdi> · {currency}</span></div></div><div><Badge tone="green">متصل للتقارير</Badge>{onRefresh&&<Button variant="ghost" onClick={onRefresh} aria-label="تحديث تقرير Snapchat"><RefreshCw size={15}/></Button>}</div></div>
    <div className="snap-report-context"><span>فترة تقرير Snapchat: <bdi>{data.date_range.from}</bdi> إلى <bdi>{data.date_range.to}</bdi></span><span>توقيت الحساب: <bdi>{data.date_range.timezone||account.timezone||'غير معروف'}</bdi></span></div>
    {!data.coverage.metrics_complete&&<div className="live-coverage-warning" role="status"><AlertCircle size={20}/><div><strong>إجماليات الحساب غير متاحة</strong><p>{data.coverage.metrics_reason==='no_reported_data'?'لم يرجع Snapchat صف إجماليات للحساب خلال الفترة؛ لا يُفترض أن القيم تساوي صفرًا.':'لم يكتمل تقرير الحساب المستقل من Snapchat.'} لا تُجمع صفوف الحملات لإنتاج إجماليات بديلة، وقد تبقى بعض صفوف الحملات متاحة أدناه.</p></div></div>}
    <div className="stats-grid">
      <StatCard label="الإنفاق الإعلاني" value={metric(m?.spend)} unit={m?currency:undefined} icon={<Wallet size={19}/>} hint="إجمالي الحساب بعملته" tone="teal"/>
      <StatCard label="قيمة الشراء المنسوبة" value={metric(m?.purchase_value)} unit={m&&m.purchase_value!==null?currency:undefined} icon={<ShoppingBag size={19}/>} hint="وفق Snapchat؛ ليست إيرادات المتجر"/>
      <StatCard label="ROAS المنسوب إلى Snapchat" value={ratioLabel(m?snapRatio(m.purchase_value,m.spend):null)} icon={<Target size={19}/>} hint="قيمة الشراء المنسوبة ÷ الإنفاق" tone="purple"/>
      <StatCard label="عمليات الشراء المنسوبة" value={metric(m?.purchases)} icon={<ShoppingBag size={19}/>} hint="مؤشر conversion_purchases فقط" tone="orange"/>
    </div>
    <div className="stats-grid snap-secondary-stats">
      <StatCard label="مرات الظهور" value={metric(m?.impressions)} icon={<Eye size={18}/>} hint="مرات عرض الإعلان"/>
      <StatCard label="السحب لأعلى" value={metric(m?.swipes)} icon={<MoveUp size={18}/>} hint="Swipe ups كما أبلغ عنها Snapchat"/>
      <StatCard label="الوصول" value={metric(m?.reach)} icon={<Users size={18}/>} hint="تقرير الحساب؛ لا يُجمع من الحملات"/>
      <StatCard label="معدل السحب لأعلى" value={ratioLabel(m?snapRatio(m.swipes,m.impressions,100):null,'%')} icon={<MoveUp size={18}/>} hint="السحب لأعلى ÷ مرات الظهور"/>
    </div>
    <div className="snap-attribution"><Info size={19}/><div><strong>إسناد Snapchat وحدود المقارنة</strong><p>نافذة الإسناد: ٢٨ يومًا بعد السحب لأعلى ويوم واحد بعد المشاهدة، وفق تاريخ التحويل. مؤشر الشراء هو <bdi>{data.attribution.purchase_metric}</bdi> وقيمته <bdi>{data.attribution.value_metric}</bdi>.</p><p>القيم منسوبة لإعلانات Snapchat؛ قد تختلف عن طلبات WooCommerce حسب تاريخ إنشاء الطلب، وعن نوافذ Meta وGoogle Ads. لا تُجمع القيم بين هذه المصادر. السحب لأعلى مؤشر Snapchat المحدد، والقيمة الغائبة تُعرض «غير متاح».</p>{data.attribution.warning&&<p>{data.attribution.warning}</p>}</div></div>
    {!data.coverage.complete&&<div className="live-coverage-warning" role="status"><AlertCircle size={20}/><div><strong>قائمة الحملات غير مكتملة</strong><p>{coverageReason(data.coverage.reason)} وصلت {snapNumber(String(data.coverage.rows_fetched),0)} صفوف عبر {snapNumber(String(data.coverage.pages_fetched),0)} صفحات من حد قراءة أقصاه {snapNumber(String(data.coverage.max_pages),0)} صفحات. الفلاتر تعرض الصفوف المستلمة فقط؛ {data.coverage.metrics_complete?'إجماليات الحساب أعلاه مكتملة من تقرير مستقل.':'إجماليات الحساب غير متاحة.'}</p></div></div>}
    {missingMetadata&&<div className="live-coverage-warning" role="status"><Info size={20}/><div><strong>بعض بيانات تعريف الحملات غير متاحة</strong><p>قد تظهر أرقام الحملة دون اسم أو هدف أو حالة. هذه الحقول لا تُخمن، والفلاتر تعتمد فقط على بيانات التعريف التي وصلت. اكتمال هذه الحقول مستقل عن اكتمال الأرقام.</p></div></div>}
    <Panel title="أداء حملات Snapchat" subtitle="صفوف الفترة المحددة؛ قراءة فقط" action={<Badge tone={data.coverage.complete?'green':'orange'}>{data.coverage.complete?'قائمة مكتملة':'قائمة جزئية'}</Badge>}>
      <div className="snap-filter-bar"><label htmlFor="snap-objective">هدف الحملة<select id="snap-objective" value={selectedObjective} onChange={event=>{setObjective(event.target.value);setPage(1)}}><option value="all">كل الأهداف المستلمة</option>{objectives.map(value=><option key={value} value={value}>{snapObjectiveLabel(value)}</option>)}</select></label><label htmlFor="snap-status">الحالة الحالية<select id="snap-status" value={selectedStatus} onChange={event=>{setStatus(event.target.value);setPage(1)}}><option value="all">كل الحالات المستلمة</option>{statuses.map(value=><option key={value} value={value}>{snapStatusLabel(value)}</option>)}</select></label><span>فلاتر محلية للجدول؛ بطاقات الإجماليات تعرض الحساب بالكامل.</span></div>
      {selection.total===0?<EmptyState title="لا توجد صفوف حملات مطابقة" description={data.coverage.complete?'عدّل فلاتر الجدول أو اختر فترة أخرى.':'التقرير جزئي. غياب الصفوف لا يؤكد عدم وجود حملات.'}/>:<><div className="table-wrap"><table className="data-table live-table snap-table"><thead><tr><th>الحملة</th><th>الهدف</th><th>الحالة الحالية</th><th>الإنفاق ({currency})</th><th>الظهور</th><th>السحب لأعلى</th><th>الوصول</th><th>الشراء المنسوب</th><th>قيمته ({currency})</th><th>ROAS المنسوب</th></tr></thead><tbody>{selection.rows.map(c=><tr key={c.id}><td><strong>{c.name||'اسم غير متاح من المصدر'}</strong><bdi className="live-cell-sub">{c.id}</bdi></td><td>{snapObjectiveLabel(c.objective)}</td><td><Badge tone={c.status==='ACTIVE'?'green':c.status==='PAUSED'?'orange':'gray'}>{snapStatusLabel(c.status)}</Badge></td><td>{snapNumber(c.spend)}</td><td>{snapNumber(c.impressions,0)}</td><td>{snapNumber(c.swipes,0)}</td><td>{snapNumber(c.reach,0)}</td><td>{snapNumber(c.purchases)}</td><td>{snapNumber(c.purchase_value)}</td><td>{ratioLabel(snapRatio(c.purchase_value,c.spend))}</td></tr>)}</tbody></table></div><div className="live-pagination"><span>{snapNumber(String(selection.total),0)} حملات مستلمة تطابق الفلاتر · صفحة {snapNumber(String(selection.page),0)} من {snapNumber(String(selection.pages),0)}</span><div><Button disabled={selection.page===1} onClick={()=>setPage(selection.page-1)} aria-label="صفحة حملات Snapchat السابقة"><ChevronRight size={17}/></Button><Button disabled={selection.page===selection.pages} onClick={()=>setPage(selection.page+1)} aria-label="صفحة حملات Snapchat التالية"><ChevronLeft size={17}/></Button></div></div></>}
    </Panel>
    <div className="live-data-stamp"><Clock3 size={13}/><span>آخر قراءة: {timestampLabel(data.refreshed_at,account.timezone||'UTC')}{!account.timezone&&' (UTC؛ توقيت الحساب غير معروف)'}</span><Badge tone="gray">المصدر: Snapchat Marketing API</Badge></div>
    <div className="snap-scope-note"><ShieldCheck size={16}/><span>تقرأ هذه اللوحة التقارير فقط. لا يتضمن التقرير رصيد الحساب أو المديونية، ولا ينشئ حملات أو يغيّر الإنفاق.</span></div>
  </section>;
}
