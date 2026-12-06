import {ReportReader} from './client';
import type {ReadClient} from './client';
import {STORE_ORIGIN} from './auth';
import {LiveError} from './types';
import type {ConnectionSnapshot,LiveSite} from './types';

export const ADMIN_LOGIN_URL='./index.php?mscc_action=login';
const IDLE_MS=60*60*1000;
const ABSOLUTE_MS=8*IDLE_MS;
const routes=new Set(['summary','orders','products','meta/summary','google/summary','seo/search','seo/analytics','seo/articles']);
type Session={site:LiveSite;expiresAt:number;idleExpiresAt:number;csrf:string};
function record(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))throw new LiveError('invalid_response');return value as Record<string,unknown>}
function text(value:unknown,max:number):string{if(typeof value!=='string'||!value||value.length>max)throw new LiveError('invalid_response');return value}
function session(input:unknown,now:number):Session {
  const d=record(input),s=record(d.site),capabilities=record(d.capabilities);
  if(d.schema_version!==1||d.authenticated!==true||!['woo_read','meta_read','google_read','seo_read'].every(key=>typeof capabilities[key]==='boolean'))throw new LiveError('invalid_response');
  const csrf=text(d.csrf_token,256);
  if(!/^[A-Za-z0-9_-]{43}$/.test(csrf))throw new LiveError('invalid_response');
  const expiresAt=Date.parse(text(d.expires_at,80)),idleExpiresAt=Date.parse(text(d.idle_expires_at,80));
  if(!Number.isFinite(expiresAt)||!Number.isFinite(idleExpiresAt)||expiresAt<=now||idleExpiresAt<=now||idleExpiresAt>expiresAt||expiresAt>now+ABSOLUTE_MS+60_000||idleExpiresAt>now+IDLE_MS+60_000)throw new LiveError('invalid_response');
  const url=text(s.url,500),timezone=text(s.timezone,80),currency=text(s.currency,3);
  let parsed:URL;try{parsed=new URL(url)}catch{throw new LiveError('invalid_response')}
  if(parsed.origin!==STORE_ORIGIN||parsed.username||parsed.password||!new RegExp('^[A-Z]{3}$').test(currency))throw new LiveError('invalid_response');
  if(!/^[+-](?:[01]\d|2[0-3]):[0-5]\d$/.test(timezone)){try{new Intl.DateTimeFormat('ar',{timeZone:timezone})}catch{throw new LiveError('invalid_response')}}
  return {site:{url,name:text(s.name,300),timezone,currency},expiresAt,idleExpiresAt,csrf};
}

/** The browser sends a host-only HttpOnly cookie; no bearer or password is exposed. */
export class CookieClient extends ReportReader implements ReadClient {
  private csrf:string|null=null;
  private logoutCsrf:string|null=null;
  private logoutConfirmed=false;
  private idleExpiresAt:number|null=null;
  private started=false;
  private disposed=false;
  private generation=0;
  private timer:ReturnType<typeof setTimeout>|null=null;
  private snapshot:ConnectionSnapshot={status:'disconnected',site:null,expiresAt:null,error:null};
  private listeners=new Set<()=>void>();
  private requests=new Set<AbortController>();
  constructor(private readonly fetchPort:typeof fetch=globalThis.fetch.bind(globalThis),private readonly now:()=>number=Date.now){super()}
  getSnapshot=():ConnectionSnapshot=>this.snapshot;
  subscribe=(listener:()=>void):(()=>void)=>{this.listeners.add(listener);return()=>this.listeners.delete(listener)};
  private publish(snapshot:ConnectionSnapshot):void{this.snapshot=snapshot;this.listeners.forEach(listener=>listener())}
  private clear(status:ConnectionSnapshot['status']='disconnected',error:ConnectionSnapshot['error']=null):void {
    if(this.csrf)this.logoutCsrf=this.csrf;
    this.csrf=null;this.idleExpiresAt=null;this.generation++;
    if(this.timer!==null){clearTimeout(this.timer);this.timer=null}
    this.requests.forEach(controller=>controller.abort());this.requests.clear();
    this.publish({status,site:null,expiresAt:null,error});
  }
  expire():void{this.clear('expired','unauthorized')}
  private scheduleExpiry():void {
    if(this.timer!==null)clearTimeout(this.timer);
    const deadline=Math.min(this.snapshot.expiresAt??0,this.idleExpiresAt??0);
    this.timer=setTimeout(()=>this.expire(),Math.max(0,deadline-this.now()));
  }
  initialize():void{if(this.started||this.disposed)return;this.started=true;void this.bootstrap().catch(()=>{/* Safe state is already published. */})}
  async bootstrap():Promise<void> {
    if(this.disposed)throw new LiveError('session_changed');
    this.clear('authorizing');const generation=this.generation;
    try{
      const response=await this.raw('session');
      if(generation!==this.generation)throw new LiveError('session_changed');
      const parsed=session(await this.json(response),this.now());
      if(generation!==this.generation)throw new LiveError('session_changed');
      this.csrf=parsed.csrf;this.idleExpiresAt=parsed.idleExpiresAt;
      this.logoutCsrf=null;this.logoutConfirmed=false;
      this.publish({status:'connected',site:parsed.site,expiresAt:parsed.expiresAt,error:null});this.scheduleExpiry();
    }catch(error){const safe=error instanceof LiveError?error:new LiveError('invalid_response');if(generation===this.generation)this.clear('error',safe.code);throw safe}
  }
  private async raw(route:string,params?:URLSearchParams,options:RequestInit={},externalSignal?:AbortSignal):Promise<Response> {
    const controller=new AbortController(),abort=()=>controller.abort();
    this.requests.add(controller);externalSignal?.addEventListener('abort',abort,{once:true});if(externalSignal?.aborted)controller.abort();
    const timer=setTimeout(abort,20_000),query=new URLSearchParams({route});
    params?.forEach((value,key)=>query.append(key,value));
    try{return await this.fetchPort(`./api.php?${query}`,{...options,credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal})}
    catch{throw new LiveError(externalSignal?.aborted||controller.signal.aborted?'aborted':'network')}
    finally{clearTimeout(timer);this.requests.delete(controller);externalSignal?.removeEventListener('abort',abort)}
  }
  private async json(response:Response):Promise<unknown> {
    if(!response.ok){
      if(response.status===401){this.expire();this.logoutCsrf=null;this.logoutConfirmed=true;throw new LiveError('unauthorized')}
      if(response.status===403){this.clear('denied','forbidden');throw new LiveError('forbidden')}
      throw new LiveError(response.status===429?'rate_limited':[404,502,503,504].includes(response.status)?'service_unavailable':response.status===400?'bad_request':'network');
    }
    try{return await response.json()}catch{throw new LiveError('invalid_response')}
  }
  private credential():string {
    if(this.disposed||!this.csrf||this.snapshot.status!=='connected')throw new LiveError('unauthorized');
    if(this.now()>=Math.min(this.snapshot.expiresAt??0,this.idleExpiresAt??0)){this.expire();throw new LiveError('unauthorized')}
    return this.csrf;
  }
  protected async get(endpoint:string,signal?:AbortSignal):Promise<unknown> {
    const csrf=this.credential(),generation=this.generation;
    const [path,query='']=endpoint.split('?'),route=path.replace(/^\//,'');
    if(!routes.has(route))throw new LiveError('bad_request');
    const response=await this.raw(route,new URLSearchParams(query),{headers:{Accept:'application/json','X-MSCC-CSRF':csrf}},signal);
    if(generation!==this.generation)throw new LiveError('session_changed');
    const result=await this.json(response);
    if(generation!==this.generation)throw new LiveError('session_changed');
    // A successful authenticated read renews server idle time, never absolute expiry.
    // Keep the snapshot identity stable: report views use it to reject old sessions.
    this.idleExpiresAt=Math.min(this.snapshot.expiresAt!,this.now()+IDLE_MS);this.scheduleExpiry();
    return result;
  }
  /** Local cleanup only. Refreshing or leaving the page must not sign the admin out. */
  dispose():void{this.disposed=true;this.clear();this.logoutCsrf=null;this.listeners.clear()}
  async disconnect():Promise<boolean> {
    const csrf=this.csrf??this.logoutCsrf;this.clear();
    if(!csrf)return this.logoutConfirmed;
    this.logoutCsrf=csrf;
    try{const response=await this.raw('logout',undefined,{method:'POST',headers:{Accept:'application/json','X-MSCC-CSRF':csrf}});if(response.status===401){this.logoutCsrf=null;this.logoutConfirmed=true;return true}if(!response.ok)return false;const revoked=record(await response.json()).revoked===true;if(revoked){this.logoutCsrf=null;this.logoutConfirmed=true}return revoked}catch{return false}
  }
}
