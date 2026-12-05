import {LiveError} from './types';
import type {LiveRange} from './types';
import {isCalendarDate} from './dates';

export type GoogleConnectionStatus='connected'|'not_configured'|'reauthorization_required'|'unavailable';
export interface GoogleMetrics {spend:string;cost_micros:string;impressions:string;clicks:string;conversions:string|null;conversions_value:string|null}
export interface GoogleCampaign extends GoogleMetrics {id:string;name:string;status:string;channel:string}
export interface GoogleSummary {
  schema_version:1;source:'google_ads';
  connection:{status:GoogleConnectionStatus;connected:boolean;read_only:true};
  date_range:LiveRange&{basis:'google_ads_reporting';timezone:string|null};
  refreshed_at:string;account:null|{id:string;name:string;currency:string;timezone:string|null};
  coverage:{complete:boolean;metrics_complete:boolean;scope:'campaign_rows';pages_fetched:number;rows_fetched:number;max_pages:number;reason:string|null;metrics_reason:string|null};
  metrics:GoogleMetrics|null;campaigns:GoogleCampaign[];
  attribution:{conversion_metric:'conversions';value_metric:'conversions_value';date_basis:'ad_interaction';warning:string};
}
type Row=Record<string,unknown>;
function invalid():never {throw new LiveError('invalid_response')}
function row(value:unknown):Row {return value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Row:invalid()}
function text(value:unknown,max=500):string {return typeof value==='string'&&value.length<=max?value:invalid()}
function bool(value:unknown):boolean {return typeof value==='boolean'?value:invalid()}
function count(value:unknown):number {return typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?value:invalid()}
function numeric(value:unknown,whole=false,signed=false):string {const s=text(value,40);const pattern=whole?/^\d+$/:signed?/^-?\d+(?:\.\d+)?$/:/^\d+(?:\.\d+)?$/;return pattern.test(s)&&Number.isFinite(Number(s))?s:invalid()}
function zone(value:unknown):string|null {if(value===null)return null;const s=text(value,80);if(!s)invalid();if(!/^[+-](?:[01]\d|2[0-3]):[0-5]\d$/.test(s)){try{new Intl.DateTimeFormat('ar',{timeZone:s})}catch{invalid()}}return s}
function metrics(value:unknown):GoogleMetrics {
  const m=row(value),spend=numeric(m.spend),cost_micros=numeric(m.cost_micros,true);
  // Verify the gateway's millionth-unit conversion without floating-point rounding.
  const [units,fraction='']=spend.split('.');
  if(fraction.length>6||BigInt(units)*1_000_000n+BigInt(fraction.padEnd(6,'0'))!==BigInt(cost_micros))invalid();
  return {spend,cost_micros,impressions:numeric(m.impressions,true),clicks:numeric(m.clicks,true),conversions:m.conversions===null?null:numeric(m.conversions,false,true),conversions_value:m.conversions_value===null?null:numeric(m.conversions_value,false,true)};
}

/** Whitelists report fields: OAuth material and account funding snapshots cannot enter this view model. */
export function parseGoogleSummary(input:unknown):GoogleSummary {
  const d=row(input),c=row(d.connection),r=row(d.date_range),v=row(d.coverage),a=row(d.attribution);
  if(d.schema_version!==1||d.source!=='google_ads'||c.read_only!==true||!['connected','not_configured','reauthorization_required','unavailable'].includes(String(c.status)))invalid();
  const status=c.status as GoogleConnectionStatus,connected=bool(c.connected);if(connected!==(status==='connected'))invalid();
  const from=text(r.from,10),to=text(r.to,10);if(!isCalendarDate(from)||!isCalendarDate(to)||from>to||r.basis!=='google_ads_reporting')invalid();
  const refreshed_at=text(d.refreshed_at,80);if(!Number.isFinite(Date.parse(refreshed_at)))invalid();
  const coverage={complete:bool(v.complete),metrics_complete:bool(v.metrics_complete),scope:'campaign_rows' as const,pages_fetched:count(v.pages_fetched),rows_fetched:count(v.rows_fetched),max_pages:count(v.max_pages),reason:v.reason===null?null:text(v.reason,200),metrics_reason:v.metrics_reason===undefined||v.metrics_reason===null?null:text(v.metrics_reason,200)};
  if(v.scope!=='campaign_rows'||coverage.max_pages<1||coverage.pages_fetched>coverage.max_pages)invalid();
  let account:GoogleSummary['account']=null;
  if(d.account!==null){const p=row(d.account),currency=text(p.currency,3);if(!/^[A-Z]{3}$/.test(currency))invalid();account={id:text(p.id,100),name:text(p.name,2048),currency,timezone:zone(p.timezone)}}
  if(!Array.isArray(d.campaigns)||d.campaigns.length>10000)invalid();
  const campaigns:GoogleCampaign[]=d.campaigns.map(value=>{const p=row(value);return {id:text(p.id,100),name:text(p.name,2048),status:text(p.status,100),channel:text(p.channel,100),...metrics(p)}});
  if(new Set(campaigns.map(p=>p.id)).size!==campaigns.length||campaigns.length>coverage.rows_fetched)invalid();
  const reportMetrics=d.metrics===null?null:metrics(d.metrics);
  if(coverage.metrics_complete!==(reportMetrics!==null)||(!connected&&(account!==null||reportMetrics!==null||campaigns.length>0))||(connected&&account===null))invalid();
  if(a.conversion_metric!=='conversions'||a.value_metric!=='conversions_value'||a.date_basis!=='ad_interaction')invalid();
  return {schema_version:1,source:'google_ads',connection:{status,connected,read_only:true},date_range:{from,to,basis:'google_ads_reporting',timezone:zone(r.timezone)},refreshed_at,account,coverage,metrics:reportMetrics,campaigns,attribution:{conversion_metric:'conversions',value_metric:'conversions_value',date_basis:'ad_interaction',warning:text(a.warning,2000)}};
}
export function googleRatio(numerator:string|null,denominator:string,multiplier=1):number|null {if(numerator===null||Number(denominator)<=0)return null;const result=Number(numerator)/Number(denominator)*multiplier;return Number.isFinite(result)?result:null}
export function googleNumber(value:string|null,maxFractionDigits=2):string {return value===null?'غير متاح':new Intl.NumberFormat('ar-SA',{maximumFractionDigits:maxFractionDigits}).format(Number(value))}
export function googleChannelLabel(value:string):string {const labels:Record<string,string>={SEARCH:'شبكة البحث',DISPLAY:'الشبكة الإعلانية',SHOPPING:'التسوق',HOTEL:'الفنادق',VIDEO:'الفيديو',MULTI_CHANNEL:'متعددة القنوات',LOCAL:'محلية',SMART:'ذكية',PERFORMANCE_MAX:'الأداء الأفضل',DEMAND_GEN:'زيادة الطلب',TRAVEL:'السفر',LOCAL_SERVICES:'الخدمات المحلية'};return labels[value]||value||'غير محدد'}
export function googleStatusLabel(value:string):string {const labels:Record<string,string>={ENABLED:'مفعّلة',PAUSED:'متوقفة مؤقتًا',REMOVED:'مزالة',UNKNOWN:'غير معروف',UNSPECIFIED:'غير محدد'};return labels[value]||value||'غير محدد'}
export function selectGoogleCampaigns(campaigns:GoogleCampaign[],channel='all',status='all',requestedPage=1){const filtered=campaigns.filter(c=>(channel==='all'||c.channel===channel)&&(status==='all'||c.status===status));const pages=Math.max(1,Math.ceil(filtered.length/10)),page=Math.max(1,Math.min(Number.isSafeInteger(requestedPage)?requestedPage:1,pages));return {rows:filtered.slice((page-1)*10,page*10),total:filtered.length,page,pages}}
