import {useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {Activity,ArrowLeft,CalendarDays,CheckCircle2,ChevronLeft,ChevronRight,Clock3,Database,ExternalLink,FileCheck2,Globe2,LayoutDashboard,Link2,LoaderCircle,LockKeyhole,LogOut,Megaphone,Package,RefreshCw,ShieldCheck,ShoppingBag,Wallet} from 'lucide-react';
import {Badge,Button,DataNote,EmptyState,PageHeader,Panel,StatCard,Tabs} from '../ui';
import {clearPendingAuthorization,createAuthorizationUrl,REDIRECT_URI,STORE_ORIGIN} from './auth';
import {LiveClient,liveErrorMessage} from './client';
import {presetRange,timestampLabel,todayInRiyadh,validateRange} from './dates';
import {LiveError} from './types';
import type {LiveOrders,LiveProducts,LiveRange,LiveSummary,Pagination} from './types';
import './live.css';
import MetaReport from './MetaReport';
import GoogleReport from './GoogleReport';
import SeoReport from './SeoReport';

type LiveTab='overview'|'orders'|'products'|'meta'|'google'|'seo'|'connections';
const number=(value:number|string)=>new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(Number(value));
const amount=(value:string|null,complete=true)=>complete&&value!==null?new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value)):'—';
const orderLabels:Record<string,string>={pending:'بانتظار الدفع',processing:'قيد التنفيذ','on-hold':'معلق',completed:'مكتمل',cancelled:'ملغي',refunded:'مسترد',failed:'فشل الدفع','checkout-draft':'مسودة دفع'};
const stockLabels:Record<string,string>={instock:'متوفر',outofstock:'غير متوفر',onbackorder:'طلب مسبق'};
function SafeError({error,onRetry}:{error:unknown;onRetry?:()=>void}){return <div className="live-error" role="alert"><ShieldCheck size={19}/><div><strong>تعذر استكمال القراءة</strong><p>{liveErrorMessage(error)}</p></div>{onRetry&&<Button onClick={onRetry}>إعادة المحاولة</Button>}</div>}
function Loading({label='جارٍ قراءة البيانات من المتجر…'}:{label?:string}){return <div className="live-loading" role="status"><LoaderCircle size={25}/><span>{label}</span></div>}
function Pager({pagination,onPage,disabled}:{pagination:Pagination;onPage:(page:number)=>void;disabled:boolean}){return <div className="live-pagination"><span>{number(pagination.total)} سجلًا · {pagination.page_size} كحد أقصى في الصفحة</span><div><Button aria-label="الصفحة السابقة" disabled={disabled||pagination.page<=1} onClick={()=>onPage(pagination.page-1)}><ChevronRight size={16}/></Button><bdi>{pagination.total_pages?`${pagination.page} / ${pagination.total_pages}`:'0 / 0'}</bdi><Button aria-label="الصفحة التالية" disabled={disabled||pagination.page>=pagination.total_pages} onClick={()=>onPage(pagination.page+1)}><ChevronLeft size={16}/></Button></div></div>}

export default function LiveWorkspace({onBack}:{onBack:()=>void}) {
  const [client]=useState(()=>new LiveClient());
  const lifecycle=useRef(0);
  const connection=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot);
  const [tab,setTab]=useState<LiveTab>('overview');
  const [range,setRange]=useState<LiveRange>(()=>presetRange(30));
  const [preset,setPreset]=useState('30');
  const [draftRange,setDraftRange]=useState<LiveRange>(range);
  const [rangeError,setRangeError]=useState('');
  const [refresh,setRefresh]=useState(0);
  const [summary,setSummary]=useState<LiveSummary|null>(null);
  const [summaryLoading,setSummaryLoading]=useState(false);
  const [summaryError,setSummaryError]=useState<unknown>(null);
  const [orderData,setOrderData]=useState<LiveOrders|null>(null);
  const [orderPage,setOrderPage]=useState(1);
  const [orderLoading,setOrderLoading]=useState(false);
  const [orderError,setOrderError]=useState<unknown>(null);
  const [productData,setProductData]=useState<LiveProducts|null>(null);
  const [productPage,setProductPage]=useState(1);
  const [productLoading,setProductLoading]=useState(false);
  const [productError,setProductError]=useState<unknown>(null);
  const [starting,setStarting]=useState(false);
  const [startError,setStartError]=useState<unknown>(null);
  const [leaving,setLeaving]=useState(false);
  const [notice,setNotice]=useState('');
  const connected=connection.status==='connected';
  const today=todayInRiyadh();
  const unit=(summary?.currency||connection.site?.currency)==='SAR'?'ر.س':summary?.currency||connection.site?.currency||'';

  useEffect(()=>{
    // Delay access to sessionStorage until the callback fragment has been removed.
    const storage={getItem:(key:string)=>window.sessionStorage.getItem(key),removeItem:(key:string)=>window.sessionStorage.removeItem(key)};
    try{client.initialize(window.location.href,storage,url=>window.history.replaceState(null,'',url))}catch{setStartError(new LiveError('storage_unavailable'))}
  },[client]);
  useEffect(()=>{
    const generation=++lifecycle.current;
    return()=>{queueMicrotask(()=>{if(lifecycle.current===generation)void client.disconnect()})};
  },[client]);
  useEffect(()=>{
    if(!connected){setSummary(null);setOrderData(null);setProductData(null);setSummaryError(null);setOrderError(null);setProductError(null);setSummaryLoading(false);setOrderLoading(false);setProductLoading(false);return}
    const controller=new AbortController();setSummary(null);setSummaryError(null);setSummaryLoading(true);
    void client.summary(range,controller.signal).then(data=>{if(!controller.signal.aborted)setSummary(data)}).catch(error=>{if(!controller.signal.aborted)setSummaryError(error)}).finally(()=>{if(!controller.signal.aborted)setSummaryLoading(false)});
    return()=>controller.abort();
  },[client,connected,connection.expiresAt,range.from,range.to,refresh]);
  useEffect(()=>{
    if(!connected||tab!=='orders')return;
    const controller=new AbortController();setOrderData(null);setOrderError(null);setOrderLoading(true);
    void client.orders(range,orderPage,controller.signal).then(data=>{if(!controller.signal.aborted)setOrderData(data)}).catch(error=>{if(!controller.signal.aborted)setOrderError(error)}).finally(()=>{if(!controller.signal.aborted)setOrderLoading(false)});
    return()=>controller.abort();
  },[client,connected,connection.expiresAt,tab,range.from,range.to,orderPage,refresh]);
  useEffect(()=>{
    if(!connected||tab!=='products')return;
    const controller=new AbortController();setProductData(null);setProductError(null);setProductLoading(true);
    void client.products(productPage,controller.signal).then(data=>{if(!controller.signal.aborted)setProductData(data)}).catch(error=>{if(!controller.signal.aborted)setProductError(error)}).finally(()=>{if(!controller.signal.aborted)setProductLoading(false)});
    return()=>controller.abort();
  },[client,connected,connection.expiresAt,tab,productPage,refresh]);

  async function authorize(){setStarting(true);setStartError(null);setNotice('');try{const url=await createAuthorizationUrl(window.sessionStorage);window.location.assign(url)}catch(error){setStartError(error);setStarting(false)}}
  async function disconnect(back=false){setLeaving(true);try{clearPendingAuthorization(window.sessionStorage)}catch{/* Unavailable session storage must not prevent clearing the in-memory credential. */}const revoked=await client.disconnect();setLeaving(false);if(back){onBack();return}setNotice(revoked?'تم إنهاء الاتصال ومسح بيانات الجلسة من الشاشة.':'مُسحت الجلسة والبيانات محليًا. تعذر تأكيد الإلغاء على الخادم؛ تنتهي صلاحية الجلسة خلال عشر دقائق كحد أقصى.')}
  function selectPreset(value:string){setPreset(value);setRangeError('');if(value==='7'||value==='30'){const next=presetRange(value==='7'?7:30);setRange(next);setDraftRange(next);setOrderPage(1)}}
  function updateDraftRange(field:keyof LiveRange,value:string){setDraftRange(previous=>({...previous,[field]:value}));setRangeError('')}
  function applyRange(){const error=validateRange(draftRange);if(error){setRangeError(error);return}setRange({...draftRange});setRangeError('');setOrderPage(1)}
  const tabs=[{id:'overview',label:'نظرة عامة'},{id:'orders',label:'الطلبات'},{id:'products',label:'المنتجات والمخزون'},{id:'meta',label:'إعلانات Meta'},{id:'google',label:'إعلانات Google'},{id:'seo',label:'SEO والمقالات'},{id:'connections',label:'حالة الربط'}];
  const complete=summary?.coverage.complete===true;

  return <main className="live-workspace" dir="rtl">
    <header className="live-topbar"><a href={STORE_ORIGIN} target="_blank" rel="noopener noreferrer" className="live-brand"><img src="assets/logo.png" alt="ميديكال سليب"/><span><strong>ميديكال سليب</strong><small>مركز الإدارة · البيانات الفعلية</small></span></a><div className="live-topbar-actions"><Badge tone={connected?'green':'gray'}><span className={`live-status-dot ${connected?'connected':''}`}/>{connected?'جلسة قراءة متصلة':'غير متصل'}</Badge><Button disabled={leaving||connection.status==='authorizing'} onClick={()=>void disconnect(true)}><ArrowLeft size={16}/>العودة للعرض التجريبي</Button>{connected&&<Button onClick={()=>void disconnect()} disabled={leaving}><LogOut size={16}/>إنهاء الاتصال</Button>}</div></header>
    <div className="live-page-wrap">
      <div className="live-mode-strip"><ShieldCheck size={17}/><strong>قراءة فقط</strong><span>تُقرأ البيانات من المتجر بعد تفويض الأدمن. لا تُعرض بيانات تجريبية في هذه المساحة.</span></div>
      <PageHeader eyebrow="بيانات فعلية. مصادر واضحة." title={connected?'بيانات متجرك، مباشرة من المصدر':'اربط المتجر لبدء القراءة'} description={connected?'بيانات المتجر والإعلانات وSEO والمقالات، مع حالة اتصال مستقلة لكل مصدر؛ قراءة فقط.':'يتم تسجيل الدخول والموافقة داخل موقع ميديكال سليب.'} action={connected?<Button onClick={()=>setRefresh(v=>v+1)} disabled={summaryLoading||orderLoading||productLoading}><RefreshCw size={16}/>تحديث البيانات</Button>:<Badge tone="teal">WordPress + WooCommerce</Badge>}/>
      {notice&&<div className="live-notice" role="status"><CheckCircle2 size={18}/>{notice}</div>}
      {(startError||connection.error)&&<SafeError error={startError||connection.error}/>}
      {connection.status==='authorizing'?<Panel><Loading label="جارٍ التحقق من إذن القراءة…"/><DataNote>يُستهلك رمز العودة مرة واحدة، وتبقى جلسة القراءة في الذاكرة فقط.</DataNote></Panel>:!connected?<>
        <div className="live-connect-grid"><Panel className="live-connect-card"><div className="live-connect-symbol"><Link2 size={31}/></div><h2>اتصال آمن بحساب أدمن المتجر</h2><p>ستنتقل إلى موقع ميديكال سليب لتسجيل الدخول واعتماد صلاحية <strong>قراءة بيانات الداشبورد</strong>، ثم تعود إلى هذه الشاشة.</p><ul className="live-permissions"><li><CheckCircle2 size={17}/>ملخص الطلبات وقيمها وحالاتها</li><li><CheckCircle2 size={17}/>قائمة طلبات دون بيانات تواصل العملاء</li><li><CheckCircle2 size={17}/>المنتجات والأسعار والمخزون الحالي</li><li><CheckCircle2 size={17}/>تقارير Meta عند تفعيل اتصالها من الأدمن</li><li><CheckCircle2 size={17}/>تقارير Google Ads عند تفعيل اتصالها من الأدمن</li><li><CheckCircle2 size={17}/>تقارير SEO والمقالات المنشورة عند اعتماد الوصول</li></ul><Button variant="primary" disabled={starting||leaving} onClick={()=>void authorize()}>{starting?<LoaderCircle className="live-spin" size={18}/>:<LockKeyhole size={18}/>}الدخول عبر ميديكال سليب <ArrowLeft size={17}/></Button><DataNote>يتطلب ذلك تفعيل بوابة الربط على WordPress. هذه الشاشة لا تؤكد أن البوابة فُعّلت بالفعل.</DataNote></Panel><Panel title="كيف يعمل الاتصال؟" className="live-connect-explanation"><ol><li><span>1</span><div><strong>تسجيل الدخول على المتجر</strong><p>كلمة مرور WordPress تُدخل على موقع المتجر فقط.</p></div></li><li><span>2</span><div><strong>موافقة صريحة على القراءة</strong><p>صلاحية محدودة للطلبات والمنتجات وتقارير الإعلانات وSEO المتصلة والمقالات، دون نشر أو تغيير أسعار أو حملات.</p></div></li><li><span>3</span><div><strong>جلسة مؤقتة للبيانات الفعلية</strong><p>تستمر حتى عشر دقائق. إعادة تحميل الصفحة تتطلب اتصالًا جديدًا.</p></div></li></ol><div className="live-security-note"><ShieldCheck size={21}/><p>رمز القراءة لا يُحفظ في المتصفح أو ملفات الموقع. يتم مسح بيانات الشاشة عند انتهاء الجلسة أو تسجيل الخروج.</p></div></Panel></div>
        <Panel title="مصادر البيانات" subtitle="ستظهر القيم بعد إكمال التفويض وتفعيل كل مصدر." ><div className="live-source-grid"><SourceCard name="WooCommerce" description="الطلبات والمنتجات والمخزون" state="بانتظار اتصال الأدمن"/><SourceCard name="Meta / Google Ads" description="تقارير الإعلانات عند تفعيل اتصالها" state="تظهر حالة كل اتصال بعد الدخول"/><SourceCard name="المصادر الأخرى" description="TikTok وSnapchat والسوشيال والبريد والشيتات" state="غير متصلة"/></div></Panel>
      </>:<>
        <div className="live-context"><div><span className="live-dot"/><strong>{connection.site?.name}</strong><span>· جلسة حتى {connection.expiresAt?timestampLabel(new Date(connection.expiresAt).toISOString()):'—'}</span></div><span>تاريخ اليوم: <bdi>{today}</bdi> · توقيت الرياض</span></div>
        <div className="live-date-controls"><label><CalendarDays size={16}/>فترة التقرير<select aria-label="فترة البيانات الفعلية" value={preset} onChange={e=>selectPreset(e.target.value)}><option value="7">آخر ٧ أيام</option><option value="30">آخر ٣٠ يومًا</option><option value="custom">فترة مخصصة</option></select></label>{preset==='custom'?<form onSubmit={e=>{e.preventDefault();applyRange()}}><label>من<input aria-label="بداية فترة البيانات الفعلية" type="date" required max={today} value={draftRange.from} onChange={e=>updateDraftRange('from',e.currentTarget.value)} onInput={e=>updateDraftRange('from',e.currentTarget.value)}/></label><label>إلى<input aria-label="نهاية فترة البيانات الفعلية" type="date" required max={today} value={draftRange.to} onChange={e=>updateDraftRange('to',e.currentTarget.value)} onInput={e=>updateDraftRange('to',e.currentTarget.value)}/></label><Button type="submit">تطبيق</Button></form>:<bdi>{range.from} — {range.to}</bdi>}<small>٩٠ يومًا كحد أقصى</small></div>
        {rangeError&&<p className="live-date-error" role="alert">{rangeError}</p>}
        <Tabs items={tabs} value={tab} onChange={value=>setTab(value as LiveTab)}/>
        {tab==='overview'&&<>
          {summaryLoading?<Panel><Loading/></Panel>:summaryError?<SafeError error={summaryError} onRetry={()=>setRefresh(v=>v+1)}/>:summary&&<>
            {!complete&&<div className="live-coverage-warning" role="status"><Database size={21}/><div><strong>الفترة تتجاوز حد المعالجة؛ القيم المالية غير متاحة</strong><p>عولج {number(summary.coverage.orders_processed)} من {number(summary.coverage.orders_total)} طلبًا. اختر فترة أصغر للحصول على إجماليات كاملة. لا نعرض إجماليات جزئية كأرقام نهائية.</p></div></div>}
            {summary.coverage.orders_in_other_currencies>0&&<div className="live-coverage-warning" role="status"><Wallet size={21}/><div><strong>طلبات بعملات مختلفة مستبعدة من القيم المالية</strong><p>يوجد {number(summary.coverage.orders_in_other_currencies)} طلبًا بعملات أخرى. القيم المالية المعروضة بعملة {summary.currency} تستبعد هذه الطلبات، بينما إجمالي عدد الطلبات وتوزيع حالاتها يشملانها.</p></div></div>}
            <div className="stats-grid"><StatCard label="الطلبات المنشأة في الفترة" value={number(summary.metrics.orders_total)} icon={<ShoppingBag size={20}/>} hint="جميع الحالات من WooCommerce"/><StatCard label="قيمة الطلبات المدفوعة" value={amount(summary.metrics.paid_order_value_including_tax_shipping,complete)} unit={complete?unit:undefined} icon={<Wallet size={20}/>} tone="teal" hint="شاملة الضريبة والشحن"/><StatCard label="استردادات على طلبات الفترة" value={amount(summary.metrics.refunds_on_period_orders,complete)} unit={complete?unit:undefined} icon={<RefreshCw size={20}/>} tone="orange" hint="تراكمية حتى وقت القراءة"/><StatCard label="القيمة بعد الاستردادات" value={amount(summary.metrics.paid_order_value_after_refunds,complete)} unit={complete?unit:undefined} icon={<FileCheck2 size={20}/>} tone="green" hint="تظل شاملة الضريبة والشحن"/></div>
            <div className="live-overview-grid"><Panel title="توزيع حالات الطلبات" subtitle="الحالة الحالية للطلبات التي أُنشئت في الفترة"><div className="live-status-list">{complete?summary.status_counts.length?summary.status_counts.map(s=><div key={s.status}><div><span>{s.label||orderLabels[s.status]||s.status}</span><strong>{number(s.count)}</strong></div><div className="live-status-track"><span style={{width:`${summary.metrics.orders_total?s.count/summary.metrics.orders_total*100:0}%`}}/></div></div>):<EmptyState title="لا توجد طلبات في هذه الفترة" description="جرّب توسيع الفترة ضمن الحد المسموح."/>:<EmptyState title="التوزيع الكامل غير متاح" description="قلّل الفترة لإتمام قراءة جميع الطلبات."/>}</div></Panel><Panel title="تعريف الأرقام" subtitle="حدود واضحة لكل مؤشر مالي"><div className="live-definition"><ShoppingBag size={19}/><div><strong>الطلبات المدفوعة</strong><p>{complete&&summary.metrics.paid_orders_count!==null?`${number(summary.metrics.paid_orders_count)} طلبًا حسب تعريف بوابة المتجر.`:'غير متاح قبل اكتمال التغطية.'}</p></div></div><div className="live-definition"><CalendarDays size={19}/><div><strong>الفترة حسب تاريخ إنشاء الطلب</strong><p>تُعرض حالة الطلب الحالية. قد تكون استرداداته تمت بعد الفترة المختارة؛ ليست هذه حركة استردادات حسب تاريخ الدفع.</p></div></div><div className="live-definition"><Wallet size={19}/><div><strong>القيمة ليست صافي مبيعات أو أرباحًا</strong><p>تشمل الضرائب والشحن، ولا تخصم تكلفة البضاعة أو الإعلان أو التشغيل.</p></div></div>{Object.entries(summary.definitions).length>0&&<details className="live-server-definitions"><summary>تعريفات المصدر</summary>{Object.entries(summary.definitions).map(([key,value])=><p key={key}>{value}</p>)}</details>}</Panel></div>
            <div className="live-data-stamp"><Database size={14}/>المصدر: WooCommerce <span>·</span> آخر قراءة: {timestampLabel(summary.refreshed_at,summary.date_range.timezone)} <span>·</span>{summary.date_range.timezone}<Badge tone={complete?'green':'orange'}>{complete?'تغطية المعالجة مكتملة':'تغطية غير مكتملة'}</Badge></div>
          </>}
          <div className="inline"><Button onClick={()=>setTab('meta')}><Megaphone size={16}/>فتح تقارير Meta وحالة اتصالها</Button><Button onClick={()=>setTab('google')}><Activity size={16}/>فتح تقارير Google Ads وحالة اتصالها</Button></div><Panel title="المصادر الإعلانية الأخرى" subtitle="لا يُستنتج الصرف أو عائد الإعلانات من بيانات المتجر." className="live-section-gap"><div className="live-source-grid">{['TikTok Ads','Snapchat Ads'].map(name=><SourceCard key={name} name={name} description="الصرف والنتائج والأرصدة" state="غير متصل · يحتاج تفويض المنصة"/>)}</div></Panel>
        </>}
        {tab==='orders'&&<Panel title="طلبات المتجر" subtitle="قراءة فقط · دون أسماء العملاء أو البريد أو أرقام الجوال.">{orderLoading?<Loading/>:orderError?<SafeError error={orderError} onRetry={()=>setRefresh(v=>v+1)}/>:orderData?<>{orderData.orders.length?<div className="table-wrap"><table className="data-table live-table"><thead><tr><th>الطلب</th><th>تاريخ الإنشاء</th><th>الحالة</th><th>طريقة الدفع</th><th>قيمة الطلب</th><th>المسترد</th><th>عدد البنود</th></tr></thead><tbody>{orderData.orders.map(order=><tr key={order.id}><td><bdi>#{order.number}</bdi></td><td>{timestampLabel(order.created_at,orderData.date_range.timezone)}</td><td><Badge tone={order.status==='completed'?'green':['cancelled','failed'].includes(order.status)?'red':'blue'}>{orderLabels[order.status]||order.status}</Badge></td><td>{order.payment_method_title||'غير محددة'}<small className="live-cell-sub">{order.paid_at?`تاريخ الدفع: ${timestampLabel(order.paid_at,orderData.date_range.timezone)}`:'لا يوجد تاريخ دفع مسجل'}</small></td><td><bdi>{amount(order.total)} {order.currency}</bdi></td><td><bdi>{amount(order.refund_total)} {order.currency}</bdi></td><td>{number(order.item_count)}</td></tr>)}</tbody></table></div>:<EmptyState title="لا توجد طلبات في هذه الفترة" description="يمكنك اختيار فترة أخرى بحد أقصى ٩٠ يومًا."/>}<Pager pagination={orderData.pagination} disabled={orderLoading} onPage={setOrderPage}/><DataNote>حالة «مكتمل» في WooCommerce لا تثبت تسليم شركة الشحن. آخر قراءة: {timestampLabel(orderData.refreshed_at,orderData.date_range.timezone)}.</DataNote></>:null}</Panel>}
        {tab==='products'&&<Panel title="المنتجات والمخزون الحالي" subtitle="المنتجات الرئيسية المنشورة فقط. المتغيرات والمقاسات التفصيلية تحتاج مرحلة ربط إضافية.">{productLoading?<Loading/>:productError?<SafeError error={productError} onRetry={()=>setRefresh(v=>v+1)}/>:productData?<>{productData.products.length?<div className="table-wrap"><table className="data-table live-table"><thead><tr><th>المنتج</th><th>SKU</th><th>النوع</th><th>السعر الحالي</th><th>المخزون</th><th>الكمية</th><th></th></tr></thead><tbody>{productData.products.map(product=><tr key={product.id}><td><strong>{product.name}</strong><small className="live-cell-sub">ID {product.id}</small></td><td>{product.sku||'غير مسجل'}</td><td>{product.type==='variable'?'متعدد الخيارات':product.type==='simple'?'بسيط':product.type}</td><td><bdi>{product.price===''?'غير متاح':`${amount(product.price)} ${productData.currency}`}</bdi>{product.type==='variable'&&<small className="live-cell-sub">قيمة المنتج الرئيسي</small>}</td><td><Badge tone={product.stock_status==='instock'?'green':product.stock_status==='outofstock'?'orange':'blue'}>{stockLabels[product.stock_status]||product.stock_status}</Badge></td><td>{product.stock_quantity===null?'غير مُدارة':number(product.stock_quantity)}</td><td><a className="btn btn-ghost" href={product.permalink} rel="noopener noreferrer" target="_blank" aria-label={`فتح ${product.name} في المتجر`}><ExternalLink size={15}/>المنتج</a></td></tr>)}</tbody></table></div>:<EmptyState title="لا توجد منتجات منشورة" description="لم يُرجع المصدر منتجات في هذه الصفحة."/>}<Pager pagination={productData.pagination} disabled={productLoading} onPage={setProductPage}/><DataNote>المخزون والأسعار لقطة حالية، ولا يتأثران بفلتر تاريخ إنشاء الطلبات. آخر قراءة: {timestampLabel(productData.refreshed_at,connection.site?.timezone)}.</DataNote></>:null}</Panel>}
        {tab==='meta'&&<MetaReport client={client} range={range} refreshKey={refresh}/>}
        {tab==='google'&&<GoogleReport client={client} range={range} refreshKey={refresh}/>}
        {tab==='seo'&&<SeoReport client={client} range={range} refreshKey={refresh}/>}
        {tab==='connections'&&<><Panel title="الاتصال الحالي" subtitle="جلسة قراءة محدودة لا تسمح بتعديل المتجر."><div className="live-connection-detail"><div><span>المصدر</span><strong>WordPress / WooCommerce</strong></div><div><span>الموقع</span><a href={connection.site?.url} target="_blank" rel="noopener noreferrer">{STORE_ORIGIN}<ExternalLink size={13}/></a></div><div><span>الصلاحية</span><strong><bdi>dashboard:read</bdi></strong></div><div><span>توقيت المصدر</span><strong>{connection.site?.timezone}</strong></div><div><span>عملة المتجر</span><strong>{connection.site?.currency}</strong></div><div><span>نهاية الجلسة</span><strong>{connection.expiresAt?timestampLabel(new Date(connection.expiresAt).toISOString()):'—'}</strong></div></div><div className="live-security-note"><LockKeyhole size={20}/><p>رمز القراءة في ذاكرة هذه الصفحة فقط. لا تُحفظ بيانات المتجر في localStorage أو sessionStorage. إعادة التحميل تتطلب تفويض جلسة جديدة.</p></div><Button onClick={()=>void disconnect()} disabled={leaving}><LogOut size={16}/>إنهاء جلسة القراءة</Button></Panel><Panel title="التقارير الإعلانية" subtitle="يُتحقق من اتصال كل حساب عند فتح تقريره؛ جلسة المتجر لا تعني اتصال المنصات." className="live-section-gap"><div className="inline"><Button onClick={()=>setTab('meta')}><Megaphone size={16}/>تقارير Meta وحالة اتصالها</Button><Button onClick={()=>setTab('google')}><Activity size={16}/>تقارير Google Ads وحالة اتصالها</Button></div></Panel><Panel title="المصادر الأخرى" subtitle="كل منصة تحتاج موافقة رسمية وصلاحيات مستقلة." className="live-section-gap"><div className="live-source-grid">{[{name:'Instagram / Facebook',description:'المحتوى والرسائل — تقارير الإعلانات في تبويب Meta'},{name:'TikTok',description:'الحملات وحساب الأعمال'},{name:'Snapchat',description:'أداء الحملات والتمويل'},{name:'البريد وGoogle Sheets',description:'مستندات وبيانات التشغيل'},{name:'الدفع والشحن',description:'التحصيل الفعلي وحالة التسليم'}].map(source=><SourceCard key={source.name} {...source} state="غير متصل"/>)}</div></Panel></>}
      </>}
      <footer className="live-footer"><span>Medical Sleep Control Center</span><span><ShieldCheck size={13}/>وضع قراءة فعلية · لا تعديل ولا نشر</span></footer>
    </div>
  </main>
}
function SourceCard({name,description,state}:{name:string;description:string;state:string}){return <article className="live-source-card"><span className="live-source-icon">{name==='WooCommerce'?<ShoppingBag size={21}/>:<PlugIcon/>}</span><h3>{name}</h3><p>{description}</p><Badge tone="gray">{state}</Badge></article>}
function PlugIcon(){return <Link2 size={21}/>}
