import {useEffect,useState,useSyncExternalStore} from 'react';
import {BookOpen,ExternalLink,LoaderCircle,Search,ShieldCheck} from 'lucide-react';
import {Badge,Button,DataNote,EmptyState,Panel,StatCard} from '../ui';
import {liveErrorMessage} from './client';
import type {ReadClient} from './client';
import {LiveError} from './types';
import type {LiveRange,ConnectionSnapshot} from './types';
import {articleSuggestions,seoLabels,seoValue,seoViews} from './seo';
import type {SeoReport as Report,SeoView} from './seo';
import './seo.css';

type Loaded={connection:ConnectionSnapshot;key:string;data:Report|null;error:unknown};
const states:Record<string,string>={not_configured:'لم يُضبط اتصال هذا المصدر بعد. لا توجد أرقام بديلة.',permission_required:'حساب التقارير يحتاج صلاحية قراءة لهذه الخاصية أو تفعيل واجهتها.',reauthorization_required:'يحتاج اتصال Google إلى إعادة تفويض.',unsupported:'Google لا يدعم مجموعة المقاييس والفلاتر المطلوبة لهذا التقرير.',unavailable:'تعذر الحصول على بيانات موثوقة الآن. جرّب التحديث لاحقاً.'};
export default function SeoReport({client,range,refreshKey=0}:{client:ReadClient;range:LiveRange;refreshKey?:number}) {
  const connection=useSyncExternalStore(client.subscribe,client.getSnapshot,client.getSnapshot);
  const [view,setView]=useState<SeoView>('search:totals'),[page,setPage]=useState(1),[retry,setRetry]=useState(0),[loaded,setLoaded]=useState<Loaded|null>(null);
  const key=`${view}/${page}/${range.from}/${range.to}/${refreshKey}/${retry}`;
  useEffect(()=>{setLoaded(null);if(connection.status!=='connected')return;const controller=new AbortController();let active=true;
    void client.seoReport(view,range,page,controller.signal).then(data=>{if(active)setLoaded({connection,key,data,error:null})}).catch(error=>{if(active&&!(error instanceof LiveError&&['aborted','session_changed'].includes(error.code)))setLoaded({connection,key,data:null,error})});
    return()=>{active=false;controller.abort()};
  },[client,connection,key,view,page,range.from,range.to]);
  const current=loaded?.key===key&&loaded.connection===connection?loaded:null;
  return <section className="seo-report" dir="rtl"><Panel title="SEO والمحتوى" subtitle="مصادر مستقلة للظهور في Google، والزيارات والمبيعات، والمقالات المنشورة" action={<Badge tone="teal">قراءة فقط</Badge>}>
    <nav className="seo-nav" aria-label="تقارير SEO">{seoViews.map(v=><button key={v.id} aria-current={view===v.id?'page':undefined} onClick={()=>{setView(v.id);setPage(1)}}>{v.label}</button>)}</nav>
    <DataNote>Search Console يقيس بحث Google. GA4 يقيس جلسات Organic Search وأحداث الشراء. المبيعات تعتمد على جودة التتبع وإسناد الجلسة؛ لا تُوزع على كلمات البحث تلقائياً.</DataNote>
  </Panel>
  {connection.status!=='connected'?<EmptyState title="ابدأ جلسة القراءة" description="لا تُعرض بيانات SEO خارج جلسة الأدمن المعتمدة."/>:!current?<div className="live-loading" role="status"><LoaderCircle size={24}/>جارٍ قراءة التقرير من مصدره…</div>:current.error||!current.data?<div role="alert" className="live-error"><p>{liveErrorMessage(current.error)}</p><Button onClick={()=>setRetry(v=>v+1)}>إعادة المحاولة</Button></div>:<SeoContent data={current.data} view={view} page={page} onPage={setPage} onRetry={()=>setRetry(v=>v+1)}/>}
  </section>;
}
export function SeoContent({data,view,page=1,onPage,onRetry}:{data:Report;view:SeoView;page?:number;onPage?:(n:number)=>void;onRetry?:()=>void}) {
  const articles=view==='articles',totals=view.endsWith(':totals'),title=seoViews.find(v=>v.id===view)?.label||'SEO';
  return <><Panel title={title} subtitle={`${data.source==='ga4'?'Google Analytics 4':data.source==='search_console'?'Google Search Console':'WordPress'} · ${articles?'المقالات المنشورة حالياً':`${data.from} — ${data.to}`} · ${data.timezone||'توقيت غير متاح'}`} action={<Badge tone={data.status==='connected'?'green':'orange'}>{data.status==='connected'?'تمت القراءة':'البيانات غير متاحة'}</Badge>}>
    {data.status!=='connected'?<><EmptyState title="التقرير غير متاح" description={states[data.status]}/>{onRetry&&<Button onClick={onRetry}>التحقق مجدداً</Button>}</>:!data.rows.length?<EmptyState title="لم يرجع المصدر صفوفاً لهذه القراءة" description="جرّب فترة أخرى. غياب الصفوف لا يثبت أن المبيعات أو الظهور يساوي صفراً."/>:totals?<div className="seo-kpis">{data.columns.map(key=><StatCard key={key} label={seoLabels[key]} value={seoValue(key,data.rows[0][key],data.currency)} icon={<Search/>}/>)}</div>:articles?<div className="seo-articles">{data.rows.map((row,i)=><article key={i}><div className="inline"><BookOpen size={20}/><h3>{row.title}</h3></div>{row.url&&<a href={row.url} target="_blank" rel="noopener noreferrer">فتح المقال <ExternalLink size={14}/></a>}<dl><div><dt>آخر تعديل</dt><dd><bdi>{row.modified}</bdi></dd></div><div><dt>كلمات تقريبية</dt><dd>{seoValue('words',row.words)}</dd></div><div><dt>الكلمة المستهدفة</dt><dd>{row.focus_keyword||'غير محددة'}</dd></div></dl><p><strong>الوصف: </strong>{row.seo_description||'لا يوجد وصف صريح في إعدادات المقال'}</p><ul>{articleSuggestions(row).map(v=><li key={v}>{v}</li>)}</ul></article>)}</div>:<div className="table-wrap"><table className="data-table live-table seo-table"><thead><tr>{data.columns.map(c=><th key={c}>{seoLabels[c]}</th>)}</tr></thead><tbody>{data.rows.map((row,i)=><tr key={i}>{data.columns.map(c=><td key={c}>{c==='page'&&row[c]?<a href={row[c]!} target="_blank" rel="noopener noreferrer"><bdi>{row[c]}</bdi></a>:<bdi>{seoValue(c,row[c],data.currency)}</bdi>}</td>)}</tr>)}</tbody></table></div>}
    {data.status==='connected'&&<div className="seo-coverage">{data.rows.length} صفوف مستلمة{data.total_rows!==null&&` من ${data.total_rows}`}{!articles&&data.truncated&&' · القائمة جزئية وتعرض أول 100 صف'}{articles&&onPage&&<div className="inline"><Button disabled={page<=1} onClick={()=>onPage(page-1)}>السابق</Button><span>صفحة {page}</span><Button disabled={!data.truncated} onClick={()=>onPage(page+1)}>التالي</Button></div>}</div>}
    <small>آخر قراءة: <bdi>{data.refreshed_at}</bdi></small>
  </Panel><div className="seo-notes"><ShieldCheck size={19}/><div>{data.warnings.map((v,i)=><p key={i}>{v}</p>)}</div></div></>;
}
