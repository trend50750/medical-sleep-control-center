import {LiveError} from './types';
import type {LiveRange} from './types';
import {isCalendarDate} from './dates';

export type SnapConnectionStatus='connected'|'not_configured'|'reauthorization_required'|'unavailable';
export interface SnapMetrics {spend:string;cost_micros:string;impressions:string;swipes:string;reach:string|null;purchases:string|null;purchase_value:string|null;purchase_value_micros:string|null}
export interface SnapCampaign extends SnapMetrics {id:string;name:string|null;status:string|null;objective:string|null}
export interface SnapSummary {
  schema_version:1;source:'snapchat_ads';
  connection:{status:SnapConnectionStatus;connected:boolean;read_only:true};
  date_range:LiveRange&{basis:'snapchat_reporting';timezone:string|null};
  refreshed_at:string;account:null|{id:string;name:string;currency:string;timezone:string|null};
  coverage:{complete:boolean;metrics_complete:boolean;scope:'campaign_rows';pages_fetched:number;rows_fetched:number;max_pages:number;reason:string|null;metrics_reason:string|null;metadata_complete:boolean|null};
  metrics:SnapMetrics|null;campaigns:SnapCampaign[];
  attribution:{purchase_metric:'conversion_purchases';value_metric:'conversion_purchases_value';date_basis:'conversion';swipe_window:'28_DAY';view_window:'1_DAY';warning:string};
}
type Row=Record<string,unknown>;
function invalid():never {throw new LiveError('invalid_response')}
function row(value:unknown):Row {return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Row:invalid()}
function text(value:unknown,max=500):string {return typeof value==='string'&&value.length<=max?value:invalid()}
function nullableText(value:unknown,max:number):string|null {return value===null?null:text(value,max)}
function bool(value:unknown):boolean {return typeof value==='boolean'?value:invalid()}
function count(value:unknown):number {return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:invalid()}
function numeric(value:unknown,whole=false):string {const s=text(value,40);return (whole?/^\d+$/:/^\d+(?:\.\d+)?$/).test(s)&&Number.isFinite(Number(s))?s:invalid()}
function zone(value:unknown):string|null {if(value===null)return null;const s=text(value,80);if(!s)invalid();if(!/^[+-](?:[01]\d|2[0-3]):[0-5]\d$/.test(s)){try{new Intl.DateTimeFormat('ar',{timeZone:s})}catch{invalid()}}return s}
function exactMicros(value:string,micros:string):void {const [units,fraction='']=value.split('.');if(fraction.length>6||BigInt(units)*1_000_000n+BigInt(fraction.padEnd(6,'0'))!==BigInt(micros))invalid()}
function metrics(value:unknown):SnapMetrics {
  const m=row(value),spend=numeric(m.spend),cost_micros=numeric(m.cost_micros,true);exactMicros(spend,cost_micros);
  const purchase_value=m.purchase_value===null?null:numeric(m.purchase_value),purchase_value_micros=m.purchase_value_micros===null?null:numeric(m.purchase_value_micros,true);
  if((purchase_value===null)!==(purchase_value_micros===null))invalid();if(purchase_value!==null&&purchase_value_micros!==null)exactMicros(purchase_value,purchase_value_micros);
  return {spend,cost_micros,impressions:numeric(m.impressions,true),swipes:numeric(m.swipes,true),reach:m.reach===null?null:numeric(m.reach,true),purchases:m.purchases===null?null:numeric(m.purchases),purchase_value,purchase_value_micros};
}

/** Projects only validated report fields. Neither OAuth credentials nor raw provider errors enter the UI. */
export function parseSnapSummary(input:unknown):SnapSummary {
  const d=row(input),c=row(d.connection),r=row(d.date_range),v=row(d.coverage),a=row(d.attribution);
  if(d.schema_version!==1||d.source!=='snapchat_ads'||c.read_only!==true||!['connected','not_configured','reauthorization_required','unavailable'].includes(String(c.status)))invalid();
  const status=c.status as SnapConnectionStatus,connected=bool(c.connected);if(connected!==(status==='connected'))invalid();
  const from=text(r.from,10),to=text(r.to,10);if(!isCalendarDate(from)||!isCalendarDate(to)||from>to||r.basis!=='snapchat_reporting')invalid();
  const refreshed_at=text(d.refreshed_at,80);if(!Number.isFinite(Date.parse(refreshed_at)))invalid();
  const coverage={complete:bool(v.complete),metrics_complete:bool(v.metrics_complete),scope:'campaign_rows' as const,pages_fetched:count(v.pages_fetched),rows_fetched:count(v.rows_fetched),max_pages:count(v.max_pages),reason:v.reason===null?null:text(v.reason,200),metrics_reason:v.metrics_reason===undefined||v.metrics_reason===null?null:text(v.metrics_reason,200),metadata_complete:v.metadata_complete===undefined?null:bool(v.metadata_complete)};
  if(v.scope!=='campaign_rows'||coverage.max_pages<1||coverage.pages_fetched>coverage.max_pages)invalid();
  let account:SnapSummary['account']=null;
  if(d.account!==null){const p=row(d.account),currency=text(p.currency,3);if(!/^[A-Z]{3}$/.test(currency))invalid();account={id:text(p.id,100),name:text(p.name,2048),currency,timezone:zone(p.timezone)}}
  if(!Array.isArray(d.campaigns)||d.campaigns.length>10000)invalid();
  const campaigns:SnapCampaign[]=d.campaigns.map(value=>{const p=row(value);return {id:text(p.id,100),name:nullableText(p.name,2048),status:nullableText(p.status,100),objective:nullableText(p.objective,100),...metrics(p)}});
  if(new Set(campaigns.map(p=>p.id)).size!==campaigns.length||campaigns.length>coverage.rows_fetched)invalid();
  const reportMetrics=d.metrics===null?null:metrics(d.metrics);
  if(coverage.metrics_complete!==(reportMetrics!==null)||(!connected&&(account!==null||reportMetrics!==null||campaigns.length>0))||(connected&&account===null))invalid();
  if(a.purchase_metric!=='conversion_purchases'||a.value_metric!=='conversion_purchases_value'||a.date_basis!=='conversion'||a.swipe_window!=='28_DAY'||a.view_window!=='1_DAY')invalid();
  return {schema_version:1,source:'snapchat_ads',connection:{status,connected,read_only:true},date_range:{from,to,basis:'snapchat_reporting',timezone:zone(r.timezone)},refreshed_at,account,coverage,metrics:reportMetrics,campaigns,attribution:{purchase_metric:'conversion_purchases',value_metric:'conversion_purchases_value',date_basis:'conversion',swipe_window:'28_DAY',view_window:'1_DAY',warning:text(a.warning,2000)}};
}
export function snapRatio(value:string|null,denominator:string,multiplier=1):number|null {if(value===null||Number(denominator)<=0)return null;const result=Number(value)/Number(denominator)*multiplier;return Number.isFinite(result)?result:null}
export function snapNumber(value:string|null,maxFractionDigits=2):string {return value===null?'غير متاح':new Intl.NumberFormat('ar-SA',{maximumFractionDigits:maxFractionDigits}).format(Number(value))}
export const SNAP_MISSING='__unreported__';
export function snapFilterKey(value:string|null):string {return value??SNAP_MISSING}
export function snapObjectiveLabel(value:string|null):string {if(value===null||value===SNAP_MISSING)return 'غير متاح من المصدر';const labels:Record<string,string>={AWARENESS:'الوعي',TRAFFIC:'الزيارات',ENGAGEMENT:'التفاعل',LEADS:'العملاء المحتملون',APP_PROMOTION:'ترويج التطبيق',SALES:'المبيعات',CONVERSIONS:'التحويلات',APP_INSTALLS:'تثبيت التطبيق',VIDEO_VIEWS:'مشاهدات الفيديو',LEAD_GENERATION:'جمع العملاء المحتملين',WEBSITE_CONVERSIONS:'تحويلات الموقع'};return labels[value]||value||'غير محدد'}
export function snapStatusLabel(value:string|null):string {if(value===null||value===SNAP_MISSING)return 'غير متاح من المصدر';const labels:Record<string,string>={ACTIVE:'نشطة',PAUSED:'متوقفة مؤقتًا',DELETED:'محذوفة',ARCHIVED:'مؤرشفة',DRAFT:'مسودة'};return labels[value]||value||'غير محدد'}
export function selectSnapCampaigns(campaigns:SnapCampaign[],objective='all',status='all',requestedPage=1){const filtered=campaigns.filter(c=>(objective==='all'||snapFilterKey(c.objective)===objective)&&(status==='all'||snapFilterKey(c.status)===status));const pages=Math.max(1,Math.ceil(filtered.length/10)),page=Math.max(1,Math.min(Number.isSafeInteger(requestedPage)?requestedPage:1,pages));return {rows:filtered.slice((page-1)*10,page*10),total:filtered.length,page,pages}}
