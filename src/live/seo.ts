import {LiveError} from './types';
import {isCalendarDate} from './dates';

export const seoViews = [
  {id:'search:totals',label:'ملخص الظهور',source:'search_console',columns:['clicks','impressions','ctr','position']},
  {id:'search:query',label:'كلمات البحث',source:'search_console',columns:['query','clicks','impressions','ctr','position']},
  {id:'search:page',label:'صفحات البحث',source:'search_console',columns:['page','clicks','impressions','ctr','position']},
  {id:'search:date',label:'الأداء اليومي',source:'search_console',columns:['date','clicks','impressions','ctr','position']},
  {id:'search:device',label:'الأجهزة',source:'search_console',columns:['device','clicks','impressions','ctr','position']},
  {id:'search:country',label:'الدول',source:'search_console',columns:['country','clicks','impressions','ctr','position']},
  {id:'analytics:totals',label:'الزيارات والمبيعات الأورجانيك',source:'ga4',columns:['sessions','totalUsers','engagedSessions','engagementRate','ecommercePurchases','purchaseRevenue']},
  {id:'analytics:landing_pages',label:'صفحات الوصول الأورجانيك',source:'ga4',columns:['landingPage','sessions','totalUsers','engagedSessions','engagementRate','ecommercePurchases','purchaseRevenue']},
  {id:'analytics:products',label:'المنتجات الأورجانيك',source:'ga4',columns:['itemId','itemName','itemsViewed','itemsPurchased','itemRevenue']},
  {id:'articles',label:'المقالات وفرص التحسين',source:'wordpress_articles',columns:['title','url','published','modified','words','seo_description','focus_keyword']},
] as const;
export type SeoView=typeof seoViews[number]['id'];
export type SeoStatus='connected'|'not_configured'|'permission_required'|'reauthorization_required'|'unsupported'|'unavailable';
export type SeoReport={schema_version:1;source:string;status:SeoStatus;from:string|null;to:string|null;timezone:string|null;refreshed_at:string;currency:string|null;columns:string[];rows:Record<string,string|null>[];total_rows:number|null;limit:number;truncated:boolean;warnings:string[]};
const numeric = new Set(['clicks','impressions','ctr','position','sessions','totalUsers','engagedSessions','engagementRate','ecommercePurchases','purchaseRevenue','itemsViewed','itemsPurchased','itemRevenue','words']);
export const seoLabels:Record<string,string>={clicks:'نقرات Google',impressions:'مرات الظهور',ctr:'معدل النقر',position:'متوسط الترتيب',query:'كلمة البحث',page:'الصفحة',date:'التاريخ',device:'الجهاز',country:'الدولة',sessions:'الجلسات',totalUsers:'المستخدمون',engagedSessions:'الجلسات المتفاعلة',engagementRate:'معدل التفاعل',ecommercePurchases:'عمليات الشراء المسجلة',purchaseRevenue:'إيراد الشراء',landingPage:'صفحة الوصول',itemId:'معرّف المنتج',itemName:'المنتج',itemsViewed:'وحدات المنتجات المعروضة',itemsPurchased:'الوحدات المشتراة',itemRevenue:'إيراد المنتجات',title:'عنوان المقال',url:'رابط المقال',published:'تاريخ النشر',modified:'آخر تعديل',words:'عدد الكلمات التقريبي',seo_description:'وصف SEO',focus_keyword:'الكلمة المستهدفة'};
function fail():never {throw new LiveError('invalid_response')}
function record(v:unknown):Record<string,unknown>{if(!v||typeof v!=='object'||Array.isArray(v))return fail();return v as Record<string,unknown>}
function text(v:unknown,max=4096):string {if(typeof v!=='string'||v.length>max)return fail();return v}
function count(v:unknown):number {if(typeof v!=='number'||!Number.isSafeInteger(v)||v<0)return fail();return v}
export function safeSeoUrl(v:string):boolean {try{const u=new URL(v);return u.protocol==='https:'&&['medicalsleep.com.sa','www.medicalsleep.com.sa'].includes(u.hostname)&&!u.port&&!u.username&&!u.password&&!u.search&&!u.hash}catch{return false}}
export function parseSeoReport(input:unknown,view:SeoView):SeoReport {
  const d=record(input),spec=seoViews.find(v=>v.id===view);if(!spec||d.schema_version!==1||d.source!==spec.source)return fail();
  if(!['connected','not_configured','permission_required','reauthorization_required','unsupported','unavailable'].includes(text(d.status,40)))return fail();
  const status=d.status as SeoStatus;
  const from=d.from===null?null:text(d.from,10),to=d.to===null?null:text(d.to,10);
  if(view==='articles'?(from!==null||to!==null):(!from||!to||!isCalendarDate(from)||!isCalendarDate(to)||from>to))return fail();
  const timezone=d.timezone===null?null:text(d.timezone,80),refreshed_at=text(d.refreshed_at,80);if(!Number.isFinite(Date.parse(refreshed_at)))return fail();
  const currency=d.currency===null?null:text(d.currency,3);if(currency!==null&&!/^[A-Z]{3}$/.test(currency))return fail();
  if(!Array.isArray(d.columns)||JSON.stringify(d.columns)!==JSON.stringify(spec.columns))return fail();
  const columns=[...spec.columns],limit=count(d.limit),total_rows=d.total_rows===null?null:count(d.total_rows);
  if(limit!==(view==='articles'?25:100)||typeof d.truncated!=='boolean'||!Array.isArray(d.rows)||d.rows.length>limit||(status!=='connected'&&d.rows.length))return fail();
  const rows=d.rows.map(inputRow=>{const row=record(inputRow),out:Record<string,string|null>={};for(const key of columns){const value=row[key];if(value===null){out[key]=null;continue}const s=text(value);if(numeric.has(key)&&(!/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(s)||!Number.isFinite(Number(s))||Math.abs(Number(s))>1e15))return fail();if(['ctr','engagementRate'].includes(key)&&(Number(s)<0||Number(s)>1))return fail();if(['page','url'].includes(key)&&!safeSeoUrl(s))return fail();out[key]=s}return out});
  if(!Array.isArray(d.warnings)||d.warnings.length>15)return fail();
  return {schema_version:1,source:spec.source,status,from,to,timezone,refreshed_at,currency,columns,rows,total_rows,limit,truncated:d.truncated,warnings:d.warnings.map(v=>text(v,3000))};
}
export function seoValue(key:string,v:string|null,currency:string|null=null):string {if(v===null)return 'غير متاح';if(v==='')return 'غير محدد';if(numeric.has(key)){const percent=['ctr','engagementRate'].includes(key);const n=Number(v)*(percent?100:1);const result=new Intl.NumberFormat('en-US',{maximumFractionDigits:2}).format(n);return result+(percent?'%':['purchaseRevenue','itemRevenue'].includes(key)?` ${currency||'(عملة غير متاحة)'}`:'')}return v}
export function articleSuggestions(row:Record<string,string|null>):string[] {const out:string[]=[];if(!row.seo_description?.trim())out.push('مراجعة الوصف: لا يوجد وصف SEO صريح في إعدادات المقال.');if(!row.focus_keyword?.trim())out.push('تحديد موضوع وكلمة مستهدفة بعد مراجعة نتائج البحث.');const n=[...(row.title||'')].length;if(n>70)out.push('مراجعة وضوح العنوان وطوله؛ هذا تنبيه تحريري وليس خطأ فهرسة.');if(!out.length)out.push('الإعدادات الأساسية موجودة؛ راجع نية البحث ودقة المحتوى والروابط الداخلية.');return out}
