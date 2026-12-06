import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {CookieClient} from './cookie-client';
import {liveErrorMessage} from './client';

const start=Date.parse('2026-12-06T10:00:00Z');
const csrf='a'.repeat(43);
const site={url:'https://medicalsleep.com.sa/',name:'Synthetic test store',timezone:'Asia/Riyadh',currency:'SAR'};
const capabilities={woo_read:true,meta_read:true,google_read:true,seo_read:true};
const fixture=()=>({schema_version:1,authenticated:true,site,expires_at:new Date(start+8*3600_000).toISOString(),idle_expires_at:new Date(start+3600_000).toISOString(),csrf_token:csrf,capabilities});
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
const products={schema_version:1,source:'woocommerce',refreshed_at:'2026-12-06T10:00:00Z',currency:'SAR',products:[],pagination:{page:1,page_size:25,total:0,total_pages:0}};
const clients:CookieClient[]=[];
function client(fetcher=vi.fn<typeof fetch>()){const instance=new CookieClient(fetcher);clients.push(instance);return instance}

describe('production HttpOnly session transport',()=>{
  beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(start)});
  afterEach(()=>{clients.splice(0).forEach(instance=>instance.dispose());vi.useRealTimers();vi.unstubAllGlobals()});

  it('bootstraps without bearer, CSRF, browser storage, or password; snapshot has no secrets',async()=>{
    const storage={getItem:vi.fn(()=>{throw new Error('Storage must not be read')}),setItem:vi.fn(()=>{throw new Error('Storage must not be written')})};
    vi.stubGlobal('localStorage',storage);vi.stubGlobal('sessionStorage',storage);
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(json(fixture())),instance=client(fetcher);
    await instance.bootstrap();
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0][0]).toBe('./api.php?route=session');
    expect(fetcher.mock.calls[0][1]).toMatchObject({credentials:'same-origin',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer'});
    expect(fetcher.mock.calls[0][1]?.headers).toBeUndefined();
    expect(instance.getSnapshot()).toEqual({status:'connected',site,expiresAt:start+8*3600_000,error:null});
    expect(JSON.stringify(instance.getSnapshot())).not.toContain(csrf);expect(storage.getItem).not.toHaveBeenCalled();expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('sends fixed same-origin report routes with CSRF and reuses schema parsers',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(fixture())).mockResolvedValueOnce(json(products)),instance=client(fetcher);
    await instance.bootstrap();const snapshot=instance.getSnapshot();await expect(instance.products()).resolves.toEqual(products);
    const [url,options]=fetcher.mock.calls[1];expect(url).toBe('./api.php?route=products&page=1&page_size=25');
    expect(options).toMatchObject({credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json','X-MSCC-CSRF':csrf}});
    expect(JSON.stringify(options)).not.toContain('Bearer');expect(String(url)).not.toContain(csrf);
    expect(instance.getSnapshot()).toBe(snapshot); // No render/refetch loop when idle deadline advances.
  });

  it('keeps reload cleanup separate from logout and allows a fresh client to restore the server session',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockImplementation(async()=>json(fixture())),first=client(fetcher);
    await first.bootstrap();first.dispose();expect(fetcher).toHaveBeenCalledTimes(1);expect(first.getSnapshot().site).toBeNull();
    const second=client(fetcher);await second.bootstrap();expect(fetcher).toHaveBeenCalledTimes(2);expect(second.getSnapshot().status).toBe('connected');
    expect(fetcher.mock.calls.every(([url])=>String(url).includes('route=session'))).toBe(true);
  });

  it('initializes once during repeated setup and never polls to keep idle sessions alive',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(json(fixture())),instance=client(fetcher);
    instance.initialize();instance.initialize();await vi.advanceTimersByTimeAsync(1);
    expect(fetcher).toHaveBeenCalledTimes(1);await vi.advanceTimersByTimeAsync(30*60_000);expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['unauthenticated',{authenticated:false}],['schema',{schema_version:2}],['unsafe CSRF',{csrf_token:'header\r\ninjection'}],
    ['expired',{expires_at:new Date(start-1).toISOString()}],['excess absolute TTL',{expires_at:new Date(start+10*3600_000).toISOString()}],
    ['invalid idle',{idle_expires_at:'not a date'}],['excess idle TTL',{idle_expires_at:new Date(start+2*3600_000).toISOString()}],
    ['wrong site',{site:{...site,url:'https://example.com/'}}],['URL credentials',{site:{...site,url:'https://user:password@medicalsleep.com.sa/'}}],
    ['invalid capabilities',{capabilities:{woo_read:'yes'}}],['wrong timezone',{site:{...site,timezone:'Bad/Zone'}}],
  ])('rejects invalid bootstrap %s without retaining identity',async(_label,change)=>{
    const instance=client(vi.fn<typeof fetch>().mockResolvedValue(json({...fixture(),...change})));
    await expect(instance.bootstrap()).rejects.toMatchObject({code:'invalid_response'});
    expect(instance.getSnapshot()).toEqual({status:'error',site:null,expiresAt:null,error:'invalid_response'});
  });

  it('turns 401 into a cleared session and never exposes server error details',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(fixture())).mockResolvedValueOnce(json({message:'private provider token'},401)),instance=client(fetcher);
    await instance.bootstrap();await expect(instance.products()).rejects.toMatchObject({code:'unauthorized'});
    expect(instance.getSnapshot()).toEqual({status:'expired',site:null,expiresAt:null,error:'unauthorized'});
    expect(liveErrorMessage(instance.getSnapshot().error)).not.toContain('private provider token');
    await expect(instance.products()).rejects.toMatchObject({code:'unauthorized'});expect(fetcher).toHaveBeenCalledTimes(2);
    expect(await instance.disconnect()).toBe(true);expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('keeps logout-only CSRF after a 403, blocks reports, and permits explicit server logout',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(fixture())).mockResolvedValueOnce(json({},403)).mockResolvedValueOnce(json({revoked:true})),instance=client(fetcher);
    await instance.bootstrap();await expect(instance.products()).rejects.toMatchObject({code:'forbidden'});
    expect(instance.getSnapshot().status).toBe('denied');expect(instance.getSnapshot().site).toBeNull();
    await expect(instance.products()).rejects.toMatchObject({code:'unauthorized'});expect(fetcher).toHaveBeenCalledTimes(2);
    expect(await instance.disconnect()).toBe(true);expect(fetcher.mock.calls[2]).toEqual(['./api.php?route=logout',expect.objectContaining({method:'POST',headers:{Accept:'application/json','X-MSCC-CSRF':csrf}})]);
  });

  it('expires idle data locally without auto logout; explicit logout still revokes a session kept alive in another tab',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(fixture())).mockResolvedValueOnce(json({revoked:true})),instance=client(fetcher);
    await instance.bootstrap();await vi.advanceTimersByTimeAsync(3600_000);
    expect(instance.getSnapshot()).toEqual({status:'expired',site:null,expiresAt:null,error:'unauthorized'});expect(fetcher).toHaveBeenCalledOnce();
    await expect(instance.products()).rejects.toMatchObject({code:'unauthorized'});
    expect(await instance.disconnect()).toBe(true);expect(String(fetcher.mock.calls[1][0])).toContain('route=logout');
  });

  it('reads extend idle time but cannot extend absolute expiry',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json({...fixture(),expires_at:new Date(start+80*60_000).toISOString()})).mockResolvedValue(json(products)),instance=client(fetcher);
    await instance.bootstrap();await vi.advanceTimersByTimeAsync(50*60_000);await instance.products();
    await vi.advanceTimersByTimeAsync(20*60_000);expect(instance.getSnapshot().status).toBe('connected');
    await vi.advanceTimersByTimeAsync(10*60_000);expect(instance.getSnapshot().status).toBe('expired');expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('checks the clock before fetching even if background timer callbacks have not run',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(json(fixture())),instance=client(fetcher);await instance.bootstrap();
    vi.setSystemTime(start+3600_001);await expect(instance.products()).rejects.toMatchObject({code:'unauthorized'});expect(fetcher).toHaveBeenCalledOnce();
  });

  it('discards a late bootstrap after disposal and never revokes on disposal',async()=>{
    let finish:(response:Response)=>void=()=>{};
    const fetcher=vi.fn<typeof fetch>().mockImplementation(()=>new Promise(resolve=>{finish=resolve})),instance=client(fetcher);
    const pending=instance.bootstrap();instance.dispose();finish(json(fixture()));
    await expect(pending).rejects.toMatchObject({code:'session_changed'});expect(instance.getSnapshot().status).toBe('disconnected');expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it('discards late report results after logout, even if the fetch implementation ignores abort',async()=>{
    let finish:(response:Response)=>void=()=>{};
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(fixture())).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve})).mockResolvedValueOnce(json({revoked:true})),instance=client(fetcher);
    await instance.bootstrap();const pending=instance.products();expect(await instance.disconnect()).toBe(true);finish(json(products));
    await expect(pending).rejects.toMatchObject({code:'session_changed'});expect(instance.getSnapshot().site).toBeNull();expect(fetcher.mock.calls[1][1]?.signal?.aborted).toBe(true);
  });

  it('reports an unconfirmed logout honestly, permits retry, and blocks reads meanwhile',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(fixture())).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(json({revoked:true})),instance=client(fetcher);
    await instance.bootstrap();expect(await instance.disconnect()).toBe(false);expect(instance.getSnapshot().site).toBeNull();
    await expect(instance.products()).rejects.toMatchObject({code:'unauthorized'});expect(await instance.disconnect()).toBe(true);
    expect(fetcher.mock.calls[2][1]?.headers).toEqual({Accept:'application/json','X-MSCC-CSRF':csrf});
  });

  it('does not claim confirmed logout when no authenticated or rejected session has been observed',async()=>{
    const fetcher=vi.fn<typeof fetch>(),instance=client(fetcher);expect(await instance.disconnect()).toBe(false);expect(fetcher).not.toHaveBeenCalled();
  });

  it('rejects unsupported routes and invalid pages before issuing a report request',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValue(json(fixture())),instance=client(fetcher);await instance.bootstrap();
    await expect(instance.products(-1)).rejects.toMatchObject({code:'bad_request'});
    await expect(instance.snapSummary({from:'2026-12-01',to:'2026-12-06'})).rejects.toMatchObject({code:'bad_request'});expect(fetcher).toHaveBeenCalledOnce();
  });

  it('uses the existing parser to reject wrong-origin product links from the gateway',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(fixture())).mockResolvedValueOnce(json({...products,products:[{id:1,name:'Synthetic',sku:'x',type:'simple',status:'publish',price:'1.00',stock_status:'instock',stock_quantity:1,permalink:'https://example.com/product'}]})),instance=client(fetcher);
    await instance.bootstrap();await expect(instance.products()).rejects.toMatchObject({code:'invalid_response'});
  });
});
