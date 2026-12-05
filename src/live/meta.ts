import {LiveError} from './types';
import type {LiveRange} from './types';
import {isCalendarDate} from './dates';

export type MetaConnectionStatus='connected'|'not_configured'|'reauthorization_required'|'unavailable';
export interface MetaMetrics {spend:string;impressions:string;clicks:string;reach:string|null;purchases:string|null;purchase_value:string|null}
export interface MetaCampaign extends MetaMetrics {id:string;name:string;objective:string}
export interface MetaSummary {
  schema_version:1;source:'meta_ads';
  connection:{status:MetaConnectionStatus;connected:boolean;read_only:true};
  date_range:LiveRange&{basis:'meta_reporting';timezone:string|null};
  refreshed_at:string;
  account:null|{id:string;name:string;currency:string;timezone:string|null};
  coverage:{complete:boolean;metrics_complete:boolean;scope:'campaign_rows';pages_fetched:number;rows_fetched:number;max_pages:number;reason:string|null;metrics_reason:string|null};
  metrics:MetaMetrics|null;campaigns:MetaCampaign[];
  attribution:{purchase_action_type:'omni_purchase';purchase_action_priority:['omni_purchase'];window:'7d_click + 1d_view';report_time:'conversion';warning:string};
}

type Row=Record<string,unknown>;
function invalid():never {throw new LiveError('invalid_response')}
function row(value:unknown):Row {return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Row:invalid()}
function text(value:unknown,max=500):string {return typeof value==='string'&&value.length<=max?value:invalid()}
function bool(value:unknown):boolean {return typeof value==='boolean'?value:invalid()}
function count(value:unknown):number {return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:invalid()}
function numberText(value:unknown,whole=false):string {const s=text(value,40);return (whole?/^\d+$/:/^\d+(?:\.\d+)?$/).test(s)&&Number.isFinite(Number(s))?s:invalid()}
function zone(value:unknown):string {const s=text(value,80);if(!s)invalid();if(!/^[+-](?:[01]\d|2[0-3]):[0-5]\d$/.test(s)){try{new Intl.DateTimeFormat('ar',{timeZone:s})}catch{invalid()}}return s}
function metrics(value:unknown):MetaMetrics {const m=row(value);return {spend:numberText(m.spend),impressions:numberText(m.impressions,true),clicks:numberText(m.clicks,true),reach:m.reach===null?null:numberText(m.reach,true),purchases:m.purchases===null?null:numberText(m.purchases),purchase_value:m.purchase_value===null?null:numberText(m.purchase_value)}}

/** Strict projection: upstream tokens, funding fields and raw provider errors never enter the view model. */
export function parseMetaSummary(input:unknown):MetaSummary {
  const d=row(input),c=row(d.connection),r=row(d.date_range),v=row(d.coverage),a=row(d.attribution);
  if(d.schema_version!==1||d.source!=='meta_ads'||c.read_only!==true||!['connected','not_configured','reauthorization_required','unavailable'].includes(String(c.status)))invalid();
  const status=c.status as MetaConnectionStatus,connected=bool(c.connected);
  if(connected!==(status==='connected'))invalid();
  const from=text(r.from,10),to=text(r.to,10);
  if(!isCalendarDate(from)||!isCalendarDate(to)||from>to||r.basis!=='meta_reporting')invalid();
  const refreshed_at=text(d.refreshed_at,80);if(!Number.isFinite(Date.parse(refreshed_at)))invalid();
  const coverage={complete:bool(v.complete),metrics_complete:bool(v.metrics_complete),scope:'campaign_rows' as const,pages_fetched:count(v.pages_fetched),rows_fetched:count(v.rows_fetched),max_pages:count(v.max_pages),reason:v.reason===null?null:text(v.reason,200),metrics_reason:v.metrics_reason===undefined||v.metrics_reason===null?null:text(v.metrics_reason,200)};
  if(v.scope!=='campaign_rows'||coverage.max_pages<1||coverage.pages_fetched>coverage.max_pages)invalid();
  let account:MetaSummary['account']=null;
  if(d.account!==null){const p=row(d.account);const currency=text(p.currency,3);if(!/^[A-Z]{3}$/.test(currency))invalid();account={id:text(p.id,100),name:text(p.name,2048),currency,timezone:p.timezone===null?null:zone(p.timezone)}}
  if(!Array.isArray(d.campaigns)||d.campaigns.length>10000)invalid();
  const campaigns:MetaCampaign[]=d.campaigns.map(value=>{const p=row(value);return {id:text(p.id,100),name:text(p.name,2048),objective:text(p.objective,100),...metrics(p)}});
  if(new Set(campaigns.map(p=>p.id)).size!==campaigns.length||campaigns.length>coverage.rows_fetched)invalid();
  const reportMetrics=d.metrics===null?null:metrics(d.metrics);
  if(coverage.metrics_complete!==(reportMetrics!==null)||(!connected&&(account!==null||reportMetrics!==null||campaigns.length>0))||(connected&&account===null))invalid();
  if(a.purchase_action_type!=='omni_purchase'||!Array.isArray(a.purchase_action_priority)||a.purchase_action_priority.length!==1||a.purchase_action_priority[0]!=='omni_purchase'||a.window!=='7d_click + 1d_view'||a.report_time!=='conversion')invalid();
  return {schema_version:1,source:'meta_ads',connection:{status,connected,read_only:true},date_range:{from,to,basis:'meta_reporting',timezone:r.timezone===null?null:zone(r.timezone)},refreshed_at,account,coverage,metrics:reportMetrics,campaigns,attribution:{purchase_action_type:'omni_purchase',purchase_action_priority:['omni_purchase'],window:'7d_click + 1d_view',report_time:'conversion',warning:text(a.warning,2000)}};
}

export function attributedRoas(value:string|null,spend:string):number|null {if(value===null||Number(spend)<=0)return null;const result=Number(value)/Number(spend);return Number.isFinite(result)?result:null}
export function clickThroughRate(clicks:string,impressions:string):number|null {if(Number(impressions)<=0)return null;const result=Number(clicks)/Number(impressions)*100;return Number.isFinite(result)?result:null}
export function metaNumber(value:string|null,maxFractionDigits=2):string {return value===null?'غير متاح':new Intl.NumberFormat('ar-SA',{maximumFractionDigits:maxFractionDigits}).format(Number(value))}
export function metaObjectiveLabel(value:string):string {
  const labels:Record<string,string>={OUTCOME_SALES:'المبيعات',OUTCOME_LEADS:'العملاء المحتملون',OUTCOME_ENGAGEMENT:'التفاعل',OUTCOME_AWARENESS:'الوعي',OUTCOME_TRAFFIC:'الزيارات',OUTCOME_APP_PROMOTION:'ترويج التطبيق',CONVERSIONS:'التحويلات',LINK_CLICKS:'نقرات الرابط',MESSAGES:'الرسائل',REACH:'الوصول',BRAND_AWARENESS:'الوعي بالعلامة',POST_ENGAGEMENT:'تفاعل المنشورات',LEAD_GENERATION:'جمع العملاء المحتملين',PRODUCT_CATALOG_SALES:'مبيعات الكتالوج',VIDEO_VIEWS:'مشاهدات الفيديو',APP_INSTALLS:'تثبيت التطبيق'};
  return labels[value]||value||'غير محدد';
}
