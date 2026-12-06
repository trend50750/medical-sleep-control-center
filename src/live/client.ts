import {API_BASE,consumeAuthorizationCallback,STORE_ORIGIN} from './auth';
import type {AuthorizationGrant} from './auth';
import {LiveError} from './types';
import type {ConnectionSnapshot,LiveDateRange,LiveOrder,LiveOrders,LiveProduct,LiveProducts,LiveRange,LiveSite,LiveSummary,Pagination} from './types';
import {isCalendarDate,validateRange} from './dates';
import {parseMetaSummary} from './meta';
import type {MetaSummary} from './meta';
import {parseGoogleSummary} from './google';
import type {GoogleSummary} from './google';
import {parseSeoReport,seoViews} from './seo';
import type {SeoReport,SeoView} from './seo';
import {parseSnapSummary} from './snap';
import type {SnapSummary} from './snap';

type RecordValue=Record<string,unknown>;
function record(value:unknown):RecordValue {if(!value||typeof value!=='object'||Array.isArray(value))throw new LiveError('invalid_response');return value as RecordValue}
function text(value:unknown,max=4096):string {if(typeof value!=='string'||value.length>max)throw new LiveError('invalid_response');return value}
function count(value:unknown):number {if(typeof value!=='number'||!Number.isSafeInteger(value)||value<0)throw new LiveError('invalid_response');return value}
function stockQuantity(value:unknown):number|null {if(value===null)return null;if(typeof value!=='number'||!Number.isFinite(value))throw new LiveError('invalid_response');return value}
function money(value:unknown):string {const s=text(value,40);if(!/^-?\d+(?:\.\d+)?$/.test(s)||!Number.isFinite(Number(s)))throw new LiveError('invalid_response');return s}
function currency(value:unknown):string {const s=text(value,3);if(!/^[A-Z]{3}$/.test(s))throw new LiveError('invalid_response');return s}
function timestamp(value:unknown):string {const s=text(value,80);if(!Number.isFinite(Date.parse(s)))throw new LiveError('invalid_response');return s}
function nullableTimestamp(value:unknown):string|null {return value===null?null:timestamp(value)}
function schema(data:RecordValue):void {if(data.schema_version!==1||data.source!=='woocommerce')throw new LiveError('invalid_response')}
function dateRange(value:unknown):LiveDateRange {const r=record(value);const from=text(r.from,10),to=text(r.to,10),timezone=text(r.timezone,80);if(!isCalendarDate(from)||!isCalendarDate(to)||from>to||r.basis!=='order_created')throw new LiveError('invalid_response');return {from,to,timezone,basis:'order_created'}}
function pagination(value:unknown):Pagination {const p=record(value);const result={page:count(p.page),page_size:count(p.page_size),total:count(p.total),total_pages:count(p.total_pages)};if(result.page<1||result.page_size<1||result.page_size>25)throw new LiveError('invalid_response');return result}
function items(value:unknown,max:number):unknown[] {if(!Array.isArray(value)||value.length>max)throw new LiveError('invalid_response');return value}

export function parseSummary(input:unknown):LiveSummary {
  const d=record(input);schema(d);const c=record(d.coverage),m=record(d.metrics);
  if(typeof c.complete!=='boolean')throw new LiveError('invalid_response');
  const coverage={complete:c.complete,orders_total:count(c.orders_total),orders_processed:count(c.orders_processed),limit:count(c.limit),orders_in_other_currencies:c.orders_in_other_currencies===undefined?0:count(c.orders_in_other_currencies)};
  if(coverage.orders_processed>coverage.orders_total||(coverage.complete&&coverage.orders_processed!==coverage.orders_total))throw new LiveError('invalid_response');
  const metrics={orders_total:count(m.orders_total),paid_orders_count:m.paid_orders_count===null?null:count(m.paid_orders_count),paid_order_value_including_tax_shipping:m.paid_order_value_including_tax_shipping===null?null:money(m.paid_order_value_including_tax_shipping),refunds_on_period_orders:m.refunds_on_period_orders===null?null:money(m.refunds_on_period_orders),paid_order_value_after_refunds:m.paid_order_value_after_refunds===null?null:money(m.paid_order_value_after_refunds)};
  if(metrics.orders_total!==coverage.orders_total)throw new LiveError('invalid_response');
  if(coverage.complete&&Object.values(metrics).some(v=>v===null))throw new LiveError('invalid_response');
  const definitions:Record<string,string>={};for(const [key,value] of Object.entries(record(d.definitions)).slice(0,40))definitions[text(key,150)]=text(value,2000);
  return {schema_version:1,source:'woocommerce',date_range:dateRange(d.date_range),refreshed_at:timestamp(d.refreshed_at),currency:currency(d.currency),coverage,metrics,status_counts:items(d.status_counts,100).map(value=>{const s=record(value);return {status:text(s.status,80),label:text(s.label,150),count:count(s.count)}}),definitions};
}
export function parseOrders(input:unknown):LiveOrders {
  const d=record(input);schema(d);
  const orders:LiveOrder[]=items(d.orders,25).map(value=>{const o=record(value);return {id:count(o.id),number:text(o.number,100),status:text(o.status,80),created_at:nullableTimestamp(o.created_at),paid_at:nullableTimestamp(o.paid_at),currency:currency(o.currency),total:money(o.total),refund_total:money(o.refund_total),payment_method_title:text(o.payment_method_title,200),item_count:count(o.item_count)}});
  return {schema_version:1,source:'woocommerce',refreshed_at:timestamp(d.refreshed_at),date_range:dateRange(d.date_range),currency:currency(d.currency),orders,pagination:pagination(d.pagination)};
}
export function parseProducts(input:unknown):LiveProducts {
  const d=record(input);schema(d);
  const products:LiveProduct[]=items(d.products,25).map(value=>{const p=record(value);const permalink=text(p.permalink,2000);let url:URL;try{url=new URL(permalink)}catch{throw new LiveError('invalid_response')}if(url.origin!==STORE_ORIGIN||url.username||url.password)throw new LiveError('invalid_response');return {id:count(p.id),name:text(p.name,1000),sku:text(p.sku,200),type:text(p.type,80),status:text(p.status,80),price:p.price===''?'':money(p.price),stock_status:text(p.stock_status,80),stock_quantity:stockQuantity(p.stock_quantity),permalink:url.toString()}});
  return {schema_version:1,source:'woocommerce',refreshed_at:timestamp(d.refreshed_at),currency:currency(d.currency),products,pagination:pagination(d.pagination)};
}
function parseToken(input:unknown):{accessToken:string;expiresIn:number;site:LiveSite} {
  const d=record(input),s=record(d.site);const accessToken=text(d.access_token,4096),expiresIn=count(d.expires_in);
  if(!accessToken||/[\r\n]/.test(accessToken)||d.token_type!=='Bearer'||d.scope!=='dashboard:read'||expiresIn<1||expiresIn>600)throw new LiveError('invalid_response');
  const url=text(s.url,500);if(new URL(url).origin!==STORE_ORIGIN)throw new LiveError('invalid_response');
  const timezone=text(s.timezone,80);if(!/^[+-](?:[01]\d|2[0-3]):[0-5]\d$/.test(timezone)){try{new Intl.DateTimeFormat('ar',{timeZone:timezone})}catch{throw new LiveError('invalid_response')}}
  return {accessToken,expiresIn,site:{url,name:text(s.name,300),timezone,currency:currency(s.currency)}};
}

/** Shared report validation; transports supply only authenticated JSON reads. */
export abstract class ReportReader {
  protected abstract get(endpoint:string,signal?:AbortSignal):Promise<unknown>;
  async summary(range:LiveRange,signal?:AbortSignal):Promise<LiveSummary> {if(validateRange(range))throw new LiveError('bad_request');const data=parseSummary(await this.get(`/summary?${new URLSearchParams(range as unknown as Record<string,string>)}`,signal));this.assertRange(data.date_range,range);return data}
  async orders(range:LiveRange,page=1,signal?:AbortSignal):Promise<LiveOrders> {if(validateRange(range)||!Number.isSafeInteger(page)||page<1)throw new LiveError('bad_request');const params=new URLSearchParams({...range,page:String(page),page_size:'25'});const data=parseOrders(await this.get(`/orders?${params}`,signal));this.assertRange(data.date_range,range);return data}
  async products(page=1,signal?:AbortSignal):Promise<LiveProducts> {if(!Number.isSafeInteger(page)||page<1)throw new LiveError('bad_request');return parseProducts(await this.get(`/products?page=${page}&page_size=25`,signal))}
  async metaSummary(range:LiveRange,signal?:AbortSignal):Promise<MetaSummary> {if(validateRange(range))throw new LiveError('bad_request');const data=parseMetaSummary(await this.get(`/meta/summary?${new URLSearchParams({...range})}`,signal));this.assertRange(data.date_range,range);return data}
  async googleSummary(range:LiveRange,signal?:AbortSignal):Promise<GoogleSummary> {if(validateRange(range))throw new LiveError('bad_request');const data=parseGoogleSummary(await this.get(`/google/summary?${new URLSearchParams({...range})}`,signal));this.assertRange(data.date_range,range);return data}
  private assertRange(actual:LiveRange,requested:LiveRange):void {if(actual.from!==requested.from||actual.to!==requested.to)throw new LiveError('invalid_response')}
  async snapSummary(range:LiveRange,signal?:AbortSignal):Promise<SnapSummary> {if(validateRange(range))throw new LiveError('bad_request');const data=parseSnapSummary(await this.get(`/snap/summary?${new URLSearchParams({...range})}`,signal));this.assertRange(data.date_range,range);return data}
  async seoReport(view:SeoView,range:LiveRange,page=1,signal?:AbortSignal):Promise<SeoReport> {
    if(!seoViews.some(v=>v.id===view)||validateRange(range)||!Number.isSafeInteger(page)||page<1||page>9999)throw new LiveError('bad_request');
    const [endpoint,kind]=view.split(':');
    const params=new URLSearchParams(view==='articles'?{page:String(page)}:{...range,[endpoint==='search'?'dimension':'report']:kind});
    const data=parseSeoReport(await this.get(`/seo/${endpoint}?${params}`,signal),view);
    if(view!=='articles'&&(data.from!==range.from||data.to!==range.to))throw new LiveError('invalid_response');
    return data;
  }
}

/** Report components need no transport credentials or authorization methods. */
export interface ReadClient extends Pick<ReportReader,'summary'|'orders'|'products'|'metaSummary'|'googleSummary'|'snapSummary'|'seoReport'> {
  getSnapshot:()=>ConnectionSnapshot;
  subscribe:(listener:()=>void)=>(()=>void);
}

/** This instance owns the bearer credential only in memory. Snapshots never contain it. */
export class LiveClient extends ReportReader implements ReadClient {
  private token:string|null=null;
  private generation=0;
  private started=false;
  private timer:ReturnType<typeof setTimeout>|null=null;
  private snapshot:ConnectionSnapshot={status:'disconnected',site:null,expiresAt:null,error:null};
  private listeners=new Set<()=>void>();
  constructor(private readonly fetchPort:typeof fetch=globalThis.fetch.bind(globalThis),private readonly now:()=>number=Date.now){super()}
  getSnapshot=():ConnectionSnapshot=>this.snapshot;
  subscribe=(listener:()=>void):(()=>void)=>{this.listeners.add(listener);return()=>this.listeners.delete(listener)};
  private publish(snapshot:ConnectionSnapshot):void {this.snapshot=snapshot;this.listeners.forEach(fn=>fn())}
  private clear(status:ConnectionSnapshot['status']='disconnected',error:ConnectionSnapshot['error']=null):void {this.token=null;this.generation++;if(this.timer!==null){clearTimeout(this.timer);this.timer=null}this.publish({status,site:null,expiresAt:null,error})}
  expire():void {this.clear('expired','unauthorized')}
  initialize(href:string,storage:Pick<Storage,'getItem'|'removeItem'>,replaceUrl:(url:string)=>void):void {
    if(this.started)return;this.started=true;
    try{const grant=consumeAuthorizationCallback(href,storage as Storage,replaceUrl,this.now());if(grant)void this.exchange(grant).catch(()=>{/* Safe state already published. */})}catch(error){const code=error instanceof LiveError?error.code:'invalid_callback';this.clear(code==='denied'?'denied':'error',code)}
  }
  private async raw(endpoint:string,options:RequestInit={},externalSignal?:AbortSignal,timeout=20000):Promise<Response> {
    const controller=new AbortController();const abort=()=>controller.abort();externalSignal?.addEventListener('abort',abort,{once:true});if(externalSignal?.aborted)controller.abort();const timer=setTimeout(abort,timeout);
    try{return await this.fetchPort(`${API_BASE}${endpoint}`,{...options,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal})}catch{throw new LiveError(externalSignal?.aborted?'aborted':'network')}finally{clearTimeout(timer);externalSignal?.removeEventListener('abort',abort)}
  }
  private async json(response:Response):Promise<unknown> {
    if(!response.ok){const status=response.status;if(status===401){this.expire();throw new LiveError('unauthorized')}if(status===403){this.clear('denied','forbidden');throw new LiveError('forbidden')}throw new LiveError(status===429?'rate_limited':status===503||status===404?'service_unavailable':status===400?'bad_request':'network')}
    try{return await response.json()}catch{throw new LiveError('invalid_response')}
  }
  async exchange(grant:AuthorizationGrant):Promise<void> {
    this.clear('authorizing');const generation=this.generation;
    try{
      const response=await this.raw('/token',{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify(grant)});
      if(generation!==this.generation)throw new LiveError('session_changed');
      const result=parseToken(await this.json(response));
      if(generation!==this.generation)throw new LiveError('session_changed');
      this.token=result.accessToken;const expiresAt=this.now()+result.expiresIn*1000;
      this.publish({status:'connected',site:result.site,expiresAt,error:null});
      this.timer=setTimeout(()=>this.expire(),result.expiresIn*1000);
    }catch(error){const safe=error instanceof LiveError?error:new LiveError('invalid_response');if(generation===this.generation)this.clear(safe.code==='denied'||safe.code==='forbidden'?'denied':'error',safe.code);throw safe}
  }
  private credential():string {if(!this.token||this.snapshot.status!=='connected'||!this.snapshot.expiresAt||this.now()>=this.snapshot.expiresAt){if(this.token)this.expire();throw new LiveError('unauthorized')}return this.token}
  protected async get(endpoint:string,signal?:AbortSignal):Promise<unknown> {
    const credential=this.credential(),generation=this.generation;
    const response=await this.raw(endpoint,{headers:{Authorization:`Bearer ${credential}`,Accept:'application/json'}},signal);
    if(generation!==this.generation)throw new LiveError('session_changed');
    const data=await this.json(response);
    if(generation!==this.generation)throw new LiveError('session_changed');
    return data;
  }
  /** Component cleanup must not revoke a server session. Logout is explicit. */
  dispose():void {this.clear();this.listeners.clear()}
  async disconnect():Promise<boolean> {
    const credential=this.token;this.clear();
    if(!credential)return true;
    try{const response=await this.raw('/revoke',{method:'POST',headers:{Authorization:`Bearer ${credential}`,Accept:'application/json'}},undefined,5000);if(response.status===401)return true;if(!response.ok)return false;const body=record(await response.json());return body.revoked===true}catch{return false}
  }
}

export function liveErrorMessage(error:unknown):string {
  const code=error instanceof LiveError?error.code:typeof error==='string'?error:'network';
  const messages:Record<string,string>={
    invalid_state:'تعذر التحقق من طلب الدخول أو استُخدم من قبل. ابدأ اتصالًا جديدًا من هذه الشاشة.',
    expired_state:'انتهت مهلة طلب الدخول. ابدأ اتصالًا جديدًا وأكمله خلال خمس دقائق.',
    denied:'لم يُمنح إذن القراءة. يمكنك بدء الاتصال مجددًا من حساب أدمن المتجر.',
    invalid_callback:'رابط العودة غير صالح. ابدأ الدخول من شاشة الاتصال.',
    storage_unavailable:'تعذر حفظ طلب التحقق المؤقت في الجلسة. اسمح بتخزين الجلسة لهذا الموقع ثم أعد المحاولة.',
    crypto_unavailable:'المتصفح لا يدعم التحقق الآمن المطلوب. افتح الرابط عبر HTTPS في متصفح حديث.',
    invalid_response:'لم تصل بيانات متوافقة مع عقد الربط. لم يتم عرض قيم غير مؤكدة.',
    network:'تعذر الوصول إلى بوابة المتجر. تحقق من الاتصال وتفعيل البوابة ثم أعد المحاولة.',
    unauthorized:'انتهت جلسة القراءة أو أُلغيت. تم مسح البيانات من هذه الشاشة؛ أعد الدخول.',
    forbidden:'حساب WordPress لم يعد يملك إذن القراءة أو لم يُعتمد مصدر الاتصال. أعد التحقق من الصلاحية.',
    rate_limited:'وصل الاتصال إلى حد الطلبات. انتظر قليلًا ثم أعد المحاولة.',
    service_unavailable:'بوابة الربط غير متاحة حاليًا. يلزم تفعيل إضافة المتجر وWooCommerce.',
    bad_request:'الفترة أو بيانات الطلب غير مقبولة. اختر فترة صحيحة لا تتجاوز ٩٠ يومًا.',
    session_changed:'تغيّرت جلسة الاتصال؛ لم تُعرض نتيجة الطلب السابق.',
    aborted:'أُلغي طلب البيانات.',
  };
  return messages[code]||messages.network;
}
