import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {API_BASE,CLIENT_ID,consumeAuthorizationCallback,createAuthorizationUrl,PENDING_KEY,PENDING_MAX_AGE,pkceChallenge,REDIRECT_URI} from './auth';
import {LiveClient,liveErrorMessage,parseOrders,parseProducts,parseSummary} from './client';
import {isCalendarDate,presetRange,timestampLabel,todayInRiyadh,validateRange} from './dates';
import {LiveError} from './types';

class MemoryStorage implements Pick<Storage,'getItem'|'setItem'|'removeItem'> {
  values=new Map<string,string>();
  getItem(key:string){return this.values.get(key)??null}
  setItem(key:string,value:string){this.values.set(key,value)}
  removeItem(key:string){this.values.delete(key)}
}
const now=Date.parse('2026-12-06T10:00:00Z');
const state='a'.repeat(64);
const verifier='b'.repeat(43);
const code='c'.repeat(64);
const callback=`${REDIRECT_URI}#/live?code=${code}&state=${state}`;
const grant={code,code_verifier:verifier,client_id:CLIENT_ID,redirect_uri:REDIRECT_URI} as const;
function pending(storage:MemoryStorage,createdAt=now){storage.setItem(PENDING_KEY,JSON.stringify({state,verifier,createdAt}))}
const tokenBody={access_token:'sensitive-token-never-persist',token_type:'Bearer',expires_in:600,scope:'dashboard:read',site:{url:'https://medicalsleep.com.sa',name:'Medical Sleep',timezone:'Asia/Riyadh',currency:'SAR'}};
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
const common={schema_version:1,source:'woocommerce',refreshed_at:'2026-12-06T10:00:00Z',currency:'SAR'};
const period={from:'2026-12-01',to:'2026-12-06',timezone:'Asia/Riyadh',basis:'order_created'};
const paging={page:1,page_size:25,total:1,total_pages:1};
const product={id:7,name:'Published product',sku:'MS-7',type:'simple',status:'publish',price:'899.00',stock_status:'onbackorder',stock_quantity:-2,permalink:'https://medicalsleep.com.sa/product/example/'};
const completeSummary={...common,date_range:period,coverage:{complete:true,orders_total:2,orders_processed:2,limit:2000},metrics:{orders_total:2,paid_orders_count:2,paid_order_value_including_tax_shipping:'1400.00',refunds_on_period_orders:'150.00',paid_order_value_after_refunds:'1250.00'},status_counts:[{status:'completed',label:'مكتمل',count:2}],definitions:{value:'Includes tax and shipping.'}};

describe('live authorization PKCE and callback protection',()=>{
  it('matches the RFC 7636 S256 test vector',async()=>{
    expect(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });
  it('creates a fresh 64-hex state and 43-character verifier; sends only the challenge',async()=>{
    const storage=new MemoryStorage();
    const first=new URL(await createAuthorizationUrl(storage,now));
    const record=JSON.parse(storage.getItem(PENDING_KEY)!);
    expect(first.origin).toBe('https://medicalsleep.com.sa');
    expect(first.pathname).toBe('/wp-admin/admin-post.php');
    expect(first.searchParams.get('action')).toBe('mscc_authorize');
    expect(first.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
    expect(first.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(first.searchParams.get('code_challenge_method')).toBe('S256');
    expect(record.state).toMatch(/^[a-f0-9]{64}$/);
    expect(record.verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first.searchParams.get('state')).toBe(record.state);
    expect(first.searchParams.get('code_challenge')).toBe(await pkceChallenge(record.verifier));
    expect(first.href).not.toContain(record.verifier);
    expect(Object.keys(record).sort()).toEqual(['createdAt','state','verifier']);
    const second=new URL(await createAuthorizationUrl(storage,now));
    expect(second.searchParams.get('state')).not.toBe(record.state);
  });
  it('cleans the callback URL and consumes pending state before returning a grant',()=>{
    const storage=new MemoryStorage();pending(storage);
    const replace=vi.fn(()=>expect(storage.getItem(PENDING_KEY)).not.toBeNull());
    expect(consumeAuthorizationCallback(callback,storage,replace,now)).toEqual(grant);
    expect(replace).toHaveBeenCalledExactlyOnceWith(`${REDIRECT_URI}#/live`);
    expect(storage.getItem(PENDING_KEY)).toBeNull();
  });
  it('rejects a replay and does not recover the consumed verifier',()=>{
    const storage=new MemoryStorage();pending(storage);
    consumeAuthorizationCallback(callback,storage,()=>{},now);
    expect(()=>consumeAuthorizationCallback(callback,storage,()=>{},now)).toThrow('invalid_state');
  });
  it('rejects mismatched or duplicate state and deletes pending storage anyway',()=>{
    const storage=new MemoryStorage();pending(storage);const replace=vi.fn();
    expect(()=>consumeAuthorizationCallback(callback.replace(state,'d'.repeat(64)),storage,replace,now)).toThrow('invalid_state');
    expect(storage.getItem(PENDING_KEY)).toBeNull();expect(replace).toHaveBeenCalledOnce();
    pending(storage);
    expect(()=>consumeAuthorizationCallback(`${callback}&state=${state}`,storage,()=>{},now)).toThrow('invalid_state');
  });
  it('allows exactly five minutes, rejects expired or future-created pending state',()=>{
    const storage=new MemoryStorage();pending(storage,now-PENDING_MAX_AGE);
    expect(consumeAuthorizationCallback(callback,storage,()=>{},now)?.code).toBe(code);
    pending(storage,now-PENDING_MAX_AGE-1);
    expect(()=>consumeAuthorizationCallback(callback,storage,()=>{},now)).toThrow('expired_state');
    pending(storage,now+1);
    expect(()=>consumeAuthorizationCallback(callback,storage,()=>{},now)).toThrow('expired_state');
  });
  it('handles denied permission without exposing provider descriptions',()=>{
    const storage=new MemoryStorage();pending(storage);const replace=vi.fn();
    const denied=`${REDIRECT_URI}#/live?error=access_denied&error_description=secret&state=${state}`;
    expect(()=>consumeAuthorizationCallback(denied,storage,replace,now)).toThrow('denied');
    expect(storage.getItem(PENDING_KEY)).toBeNull();expect(replace).toHaveBeenCalledExactlyOnceWith(`${REDIRECT_URI}#/live`);
  });
  it('rejects a callback on an unregistered origin and clears the fragment first',()=>{
    const storage=new MemoryStorage();pending(storage);const replace=vi.fn();
    expect(()=>consumeAuthorizationCallback(callback.replace('trend50750.github.io','other.example'),storage,replace,now)).toThrow('invalid_callback');
    expect(replace).toHaveBeenCalledOnce();expect(storage.getItem(PENDING_KEY)).toBeNull();
  });
  it('does not consume an ordinary live route with no authorization callback',()=>{
    const storage=new MemoryStorage();pending(storage);const replace=vi.fn();
    expect(consumeAuthorizationCallback(`${REDIRECT_URI}#/live`,storage,replace,now)).toBeNull();
    expect(replace).not.toHaveBeenCalled();expect(storage.getItem(PENDING_KEY)).not.toBeNull();
  });
});

describe('read-only session and safe errors',()=>{
  beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(now)});
  afterEach(()=>vi.useRealTimers());

  it('exchanges a one-time grant and keeps the token out of all public snapshots',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(tokenBody)).mockResolvedValueOnce(json({...common,products:[product],pagination:paging}));
    const client=new LiveClient(fetcher);
    await client.exchange(grant);
    expect(client.getSnapshot().status).toBe('connected');
    expect(JSON.stringify(client.getSnapshot())).not.toContain(tokenBody.access_token);
    await client.products();
    const [url,options]=fetcher.mock.calls[1];
    expect(url).toBe(`${API_BASE}/products?page=1&page_size=25`);
    expect(options?.headers).toEqual({Authorization:`Bearer ${tokenBody.access_token}`,Accept:'application/json'});
    expect(options?.credentials).toBe('omit');expect(options?.cache).toBe('no-store');expect(options?.redirect).toBe('error');expect(options?.referrerPolicy).toBe('no-referrer');
    client.expire();
  });
  it('guards duplicate StrictMode initialization so the authorization code is exchanged once',async()=>{
    const storage=new MemoryStorage();pending(storage);const replace=vi.fn();
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(json(tokenBody));const client=new LiveClient(fetcher);
    client.initialize(callback,storage,replace);client.initialize(callback,storage,replace);
    await vi.waitFor(()=>expect(client.getSnapshot().status).toBe('connected'));
    expect(fetcher).toHaveBeenCalledTimes(1);expect(replace).toHaveBeenCalledTimes(1);expect(storage.values.size).toBe(0);
    client.expire();
  });
  it('accepts the explicit UTC offset returned by some WordPress installations',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(json({...tokenBody,site:{...tokenBody.site,timezone:'+03:00'}}));
    const client=new LiveClient(fetcher);await client.exchange(grant);
    expect(client.getSnapshot().site?.timezone).toBe('+03:00');
    client.expire();
  });
  it('clears memory immediately on logout and posts revocation to the fixed gateway',async()=>{
    let resolveRevoke:(response:Response)=>void=()=>{};
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(tokenBody)).mockImplementationOnce(()=>new Promise(resolve=>{resolveRevoke=resolve}));const client=new LiveClient(fetcher);
    await client.exchange(grant);
    const logout=client.disconnect();
    expect(client.getSnapshot()).toEqual({status:'disconnected',site:null,expiresAt:null,error:null});
    await expect(client.products()).rejects.toMatchObject({code:'unauthorized'});
    expect(fetcher.mock.calls[1][0]).toBe(`${API_BASE}/revoke`);
    expect(fetcher.mock.calls[1][1]?.method).toBe('POST');
    resolveRevoke(json({revoked:true}));expect(await logout).toBe(true);
  });
  it('stays disconnected if revocation cannot be confirmed',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(tokenBody)).mockRejectedValueOnce(new Error('network-secret'));
    const client=new LiveClient(fetcher);await client.exchange(grant);
    expect(await client.disconnect()).toBe(false);expect(client.getSnapshot().status).toBe('disconnected');
  });
  it('expires at ten minutes and never fetches data with an expired credential',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(json(tokenBody));const client=new LiveClient(fetcher);await client.exchange(grant);
    vi.advanceTimersByTime(600_000);
    expect(client.getSnapshot()).toEqual({status:'expired',site:null,expiresAt:null,error:'unauthorized'});
    await expect(client.products()).rejects.toMatchObject({code:'unauthorized'});expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it('clears session on 401 without reading or exposing the provider error body',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(tokenBody)).mockResolvedValueOnce(json({message:'api-body-with-token-and-secret'},401));
    const client=new LiveClient(fetcher);await client.exchange(grant);
    await expect(client.products()).rejects.toMatchObject({code:'unauthorized'});
    expect(client.getSnapshot().site).toBeNull();expect(client.getSnapshot().status).toBe('expired');
    expect(liveErrorMessage(new LiveError('unauthorized'))).not.toContain('secret');
  });
  it('does not resurrect a session when token exchange finishes after disconnect',async()=>{
    let finish:(response:Response)=>void=()=>{};const fetcher=vi.fn<typeof fetch>().mockImplementation(()=>new Promise(resolve=>{finish=resolve}));const client=new LiveClient(fetcher);
    const exchange=client.exchange(grant);await client.disconnect();finish(json(tokenBody));
    await expect(exchange).rejects.toMatchObject({code:'session_changed'});expect(client.getSnapshot().status).toBe('disconnected');
  });
  it('maps network and server errors to safe messages, never raw exception content',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockRejectedValue(new Error('secret connection detail'));const client=new LiveClient(fetcher);
    await expect(client.exchange(grant)).rejects.toMatchObject({code:'network'});
    expect(JSON.stringify(client.getSnapshot())).not.toContain('secret');expect(liveErrorMessage(new Error('secret'))).not.toContain('secret');
  });
});

describe('report date limits and response contracts',()=>{
  it('uses the Riyadh calendar date rather than the UTC day',()=>{
    expect(todayInRiyadh(new Date('2026-12-05T22:30:00Z'))).toBe('2026-12-06');
    expect(presetRange(7,'2026-12-06')).toEqual({from:'2026-11-30',to:'2026-12-06'});
    expect(presetRange(30,'2026-12-06')).toEqual({from:'2026-11-07',to:'2026-12-06'});
  });
  it('validates real dates and inclusive 90-day maximum',()=>{
    expect(isCalendarDate('2026-02-30')).toBe(false);
    expect(isCalendarDate('2028-02-29')).toBe(true);
    expect(validateRange({from:'2026-09-08',to:'2026-12-06'},'2026-12-06')).toBeNull();
    expect(validateRange({from:'2026-09-07',to:'2026-12-06'},'2026-12-06')).not.toBeNull();
    expect(validateRange({from:'2026-12-06',to:'2026-12-05'},'2026-12-06')).not.toBeNull();
    expect(validateRange({from:'2026-12-06',to:'2026-12-07'},'2026-12-06')).not.toBeNull();
  });
  it('preserves complete money strings and accepts unavailable incomplete financials',()=>{
    expect(parseSummary(completeSummary).metrics.paid_order_value_after_refunds).toBe('1250.00');
    const incomplete={...completeSummary,coverage:{complete:false,orders_total:5000,orders_processed:2000,limit:2000},metrics:{orders_total:5000,paid_orders_count:null,paid_order_value_including_tax_shipping:null,refunds_on_period_orders:null,paid_order_value_after_refunds:null}};
    expect(parseSummary(incomplete).coverage.complete).toBe(false);
    expect(parseSummary(incomplete).metrics.paid_order_value_after_refunds).toBeNull();
    expect(()=>parseSummary({...completeSummary,metrics:incomplete.metrics})).toThrow('invalid_response');
  });
  it('preserves the count of other-currency orders so the UI can disclose financial exclusions',()=>{
    const mixed={...completeSummary,coverage:{...completeSummary.coverage,orders_in_other_currencies:1}};
    const parsed=parseSummary(mixed);
    expect(parsed.coverage.orders_in_other_currencies).toBe(1);
    expect(parsed.metrics.orders_total).toBe(2);
    expect(parseSummary(completeSummary).coverage.orders_in_other_currencies).toBe(0);
    expect(()=>parseSummary({...mixed,coverage:{...mixed.coverage,orders_in_other_currencies:-1}})).toThrow('invalid_response');
  });
  it('formats explicit source offsets equivalently to matching IANA time zones',()=>{
    expect(timestampLabel('2026-12-06T10:30:00Z','+03:00')).toBe(timestampLabel('2026-12-06T10:30:00Z','Asia/Riyadh'));
  });
  it('accepts negative stock for backorders and rejects links outside the store',()=>{
    expect(parseProducts({...common,products:[product],pagination:paging}).products[0].stock_quantity).toBe(-2);
    expect(()=>parseProducts({...common,products:[{...product,permalink:'javascript:alert(1)'}],pagination:paging})).toThrow('invalid_response');
    expect(()=>parseProducts({...common,products:[{...product,permalink:'https://attacker.example/item'}],pagination:paging})).toThrow('invalid_response');
  });
  it('projects only the permitted order fields and ignores unexpected private properties',()=>{
    const data=parseOrders({...common,date_range:period,orders:[{id:12,number:'12',status:'processing',created_at:'2026-12-03T10:00:00Z',paid_at:null,currency:'SAR',total:'1200.50',refund_total:'0.00',payment_method_title:'Card',item_count:1,billing_email:'private@example.test',token:'secret'}],pagination:paging});
    expect(JSON.stringify(data)).not.toContain('private@example.test');expect(JSON.stringify(data)).not.toContain('secret');
    expect(data.orders[0].total).toBe('1200.50');
  });
});
