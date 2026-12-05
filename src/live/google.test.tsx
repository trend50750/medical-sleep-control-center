import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {API_BASE,CLIENT_ID,REDIRECT_URI} from './auth';
import {LiveClient} from './client';
import GoogleReport,{GoogleReportContent} from './GoogleReport';
import {googleRatio,parseGoogleSummary,selectGoogleCampaigns} from './google';

const range={from:'2026-12-01',to:'2026-12-05'};
const accountMetrics={spend:'125.123456',cost_micros:'125123456',impressions:'25000',clicks:'500',conversions:'3.5',conversions_value:'1000.987654'};
function report(){return {
  schema_version:1,source:'google_ads',connection:{status:'connected',connected:true,read_only:true},
  date_range:{...range,basis:'google_ads_reporting',timezone:'Asia/Riyadh'},refreshed_at:'2026-12-05T12:00:00Z',
  account:{id:'test-google-account',name:'Synthetic Google fixture',currency:'SAR',timezone:'Asia/Riyadh'},
  coverage:{complete:true,metrics_complete:true,scope:'campaign_rows',pages_fetched:1,rows_fetched:2,max_pages:5,reason:null},
  metrics:{...accountMetrics},
  campaigns:[
    {id:'fixture-search',name:'Synthetic search fixture',status:'ENABLED',channel:'SEARCH',spend:'100.000000',cost_micros:'100000000',impressions:'15000',clicks:'300',conversions:'1.25',conversions_value:'500.987654'},
    {id:'fixture-display',name:'Synthetic display fixture',status:'PAUSED',channel:'DISPLAY',spend:'25.123456',cost_micros:'25123456',impressions:'10000',clicks:'200',conversions:'2.25',conversions_value:'500.000000'},
  ],
  attribution:{conversion_metric:'conversions',value_metric:'conversions_value',date_basis:'ad_interaction',warning:'تحويلات منسوبة وفق إعدادات Google Ads.'},
}}
function disconnected(status='not_configured'){const base=report();return {...base,connection:{status,connected:false,read_only:true},account:null,metrics:null,campaigns:[],coverage:{...base.coverage,complete:false,metrics_complete:false,pages_fetched:0,rows_fetched:0},date_range:{...base.date_range,timezone:null}}}
const token={access_token:'google-test-memory-only-credential',token_type:'Bearer',expires_in:600,scope:'dashboard:read',site:{url:'https://medicalsleep.com.sa',name:'Test store',timezone:'Asia/Riyadh',currency:'SAR'}};
const grant={code:'c'.repeat(43),code_verifier:'v'.repeat(43),client_id:CLIENT_ID,redirect_uri:REDIRECT_URI} as const;
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});

describe('Google Ads response contract and exact cost units',()=>{
  it('preserves gateway cost decimals and checks their exact millionth-unit relationship',()=>{
    const input=report(),data=parseGoogleSummary(input);
    expect(data.metrics?.spend).toBe('125.123456');expect(data.metrics?.cost_micros).toBe('125123456');
    expect(parseGoogleSummary({...input,metrics:{...input.metrics,spend:'0.000001',cost_micros:'1'}}).metrics?.spend).toBe('0.000001');
    expect(parseGoogleSummary({...input,metrics:{...input.metrics,spend:'9007199254.740993',cost_micros:'9007199254740993'}}).metrics?.cost_micros).toBe('9007199254740993');
  });
  it('rejects incorrect micros conversion, negative costs, and sub-micro precision',()=>{
    const input=report();
    for(const patch of [{spend:'125123456'},{cost_micros:'125123455'},{spend:'-1',cost_micros:'-1000000'},{spend:'0.0000001',cost_micros:'0'}])expect(()=>parseGoogleSummary({...input,metrics:{...input.metrics,...patch}})).toThrow('invalid_response');
  });
  it('allows fractional and signed conversion adjustments without converting missing values to zero',()=>{
    const input=report();
    const adjusted=parseGoogleSummary({...input,metrics:{...input.metrics,conversions:'-0.5',conversions_value:'-50.25'}});
    expect(adjusted.metrics?.conversions).toBe('-0.5');expect(adjusted.metrics?.conversions_value).toBe('-50.25');
    const missing=parseGoogleSummary({...input,metrics:{...input.metrics,conversions:null,conversions_value:null}});
    expect(missing.metrics?.conversions).toBeNull();expect(missing.metrics?.conversions_value).toBeNull();
  });
  it('keeps independent account metrics when campaign pagination is partial',()=>{
    const input=report();
    const data=parseGoogleSummary({...input,campaigns:[input.campaigns[0]],coverage:{...input.coverage,complete:false,rows_fetched:1,reason:'row_limit'}});
    expect(data.metrics?.spend).toBe('125.123456');expect(data.campaigns[0].spend).toBe('100.000000');
    expect(data.coverage.metrics_complete).toBe(true);expect(data.coverage.complete).toBe(false);
  });
  it('accepts an empty independent account report and unknown timezone without zero totals',()=>{
    const input=report();
    const data=parseGoogleSummary({...input,account:{...input.account,timezone:null},date_range:{...input.date_range,timezone:null},metrics:null,campaigns:[],coverage:{...input.coverage,rows_fetched:0,metrics_complete:false,metrics_reason:'no_reported_data'}});
    expect(data.metrics).toBeNull();expect(data.account?.timezone).toBeNull();expect(data.coverage.complete).toBe(true);
    expect(()=>parseGoogleSummary({...input,coverage:{...input.coverage,metrics_complete:false}})).toThrow('invalid_response');
  });
  it('rejects fake connection states or data returned with a disconnected status',()=>{
    const input=report();expect(parseGoogleSummary(disconnected()).connection.status).toBe('not_configured');
    expect(()=>parseGoogleSummary({...input,connection:{...input.connection,read_only:false}})).toThrow('invalid_response');
    expect(()=>parseGoogleSummary({...input,connection:{...input.connection,status:'unavailable'}})).toThrow('invalid_response');
    expect(()=>parseGoogleSummary({...disconnected(),campaigns:input.campaigns})).toThrow('invalid_response');
  });
  it('projects only approved fields and discards all-conversion, credential and funding properties',()=>{
    const input=report();
    const output=JSON.stringify(parseGoogleSummary({...input,access_token:'secret-token',error:{message:'private-error'},account:{...input.account,balance:'99999',refresh_token:'secret-refresh'},metrics:{...input.metrics,all_conversions:'5555',all_conversions_value:'6666'}}));
    expect(output).not.toMatch(/secret|private-error|balance|all_conversions|5555|6666/);
    expect(()=>parseGoogleSummary({...input,attribution:{...input.attribution,conversion_metric:'all_conversions'}})).toThrow('invalid_response');
    expect(()=>parseGoogleSummary({...input,attribution:{...input.attribution,date_basis:'conversion_time'}})).toThrow('invalid_response');
  });
  it('rejects duplicate campaigns, malformed metrics and an incompatible reporting source',()=>{
    const input=report();
    expect(()=>parseGoogleSummary({...input,campaigns:[input.campaigns[0],input.campaigns[0]]})).toThrow('invalid_response');
    expect(()=>parseGoogleSummary({...input,metrics:{...input.metrics,impressions:'2.5'}})).toThrow('invalid_response');
    expect(()=>parseGoogleSummary({...input,metrics:{...input.metrics,conversions_value:'NaN'}})).toThrow('invalid_response');
    expect(()=>parseGoogleSummary({...input,source:'demo'})).toThrow('invalid_response');
    expect(()=>parseGoogleSummary({...input,date_range:{...input.date_range,from:'2026-02-30'}})).toThrow('invalid_response');
  });
  it('calculates attributed return, CTR and CPC only with a present numerator and positive denominator',()=>{
    expect(googleRatio('1000','250')).toBe(4);expect(googleRatio('-50','250')).toBe(-0.2);
    expect(googleRatio(null,'250')).toBeNull();expect(googleRatio('100','0')).toBeNull();
    expect(googleRatio('500','25000',100)).toBe(2);expect(googleRatio('125','500')).toBe(0.25);
  });
});

describe('Google local campaign filters and report semantics',()=>{
  it('combines channel and current-status filters without changing the account report',()=>{
    const data=parseGoogleSummary(report()),before=JSON.stringify(data.metrics);
    expect(selectGoogleCampaigns(data.campaigns,'SEARCH','ENABLED').rows.map(c=>c.id)).toEqual(['fixture-search']);
    expect(selectGoogleCampaigns(data.campaigns,'SEARCH','PAUSED').total).toBe(0);
    expect(selectGoogleCampaigns(data.campaigns,'all','PAUSED').rows.map(c=>c.id)).toEqual(['fixture-display']);
    expect(JSON.stringify(data.metrics)).toBe(before);
  });
  it('paginates only the matching received rows and clamps a stale page after filtering',()=>{
    const base=parseGoogleSummary(report()).campaigns[0];
    const rows=Array.from({length:23},(_,i)=>({...base,id:`test-${i}`,status:i===0?'PAUSED':'ENABLED'}));
    const page=selectGoogleCampaigns(rows,'all','all',3);
    expect(page.rows.map(c=>c.id)).toEqual(['test-20','test-21','test-22']);expect(page.pages).toBe(3);
    const filtered=selectGoogleCampaigns(rows,'SEARCH','PAUSED',3);
    expect(filtered.page).toBe(1);expect(filtered.total).toBe(1);expect(filtered.rows[0].id).toBe('test-0');
  });
  it('never renders metric cards for unconfigured, reauthorization or unavailable states',()=>{
    for(const status of ['not_configured','reauthorization_required','unavailable']){
      const html=renderToStaticMarkup(<GoogleReportContent data={parseGoogleSummary(disconnected(status))}/>);
      expect(html).not.toContain('stat-card');expect(html).not.toContain('Synthetic Google fixture');expect(html).toContain('لم تُعرض أرقام تقديرية');
    }
  });
  it('labels Google primary conversions separately from purchases, Woo revenue and Meta',()=>{
    const html=renderToStaticMarkup(<GoogleReportContent data={parseGoogleSummary(report())}/>);
    expect(html).toContain('ليست إيرادات المتجر');expect(html).toContain('التحويلات الأساسية المنسوبة');expect(html).toContain('ليست بالضرورة مشتريات');
    expect(html).toContain('الفترة حسب تاريخ التفاعل الإعلاني');expect(html).toContain('لا تُجمع هذه القيم مع نتائج Meta');
    expect(html).toContain('فلاتر محلية للجدول');expect(html).toContain('بطاقات الإجماليات تعرض الحساب بالكامل');
    expect(html).not.toContain('ROAS');expect(html).toContain('لا يتضمن هذا التقرير رصيد الحساب أو المديونية');
  });
  it('warns on partial pagination while preserving complete independent totals',()=>{
    const input=report();
    const html=renderToStaticMarkup(<GoogleReportContent data={parseGoogleSummary({...input,coverage:{...input.coverage,complete:false,reason:'page_limit'}})}/>);
    expect(html).toContain('قائمة الحملات غير مكتملة');expect(html).toContain('إجماليات الحساب أعلاه مكتملة من تقرير مستقل');expect(html).toContain('الحد الأقصى لصفحات الحملات');
  });
  it('shows unknown timezone and unavailable metrics without inventing a campaign sum',()=>{
    const input=report();
    const html=renderToStaticMarkup(<GoogleReportContent data={parseGoogleSummary({...input,account:{...input.account,timezone:null},date_range:{...input.date_range,timezone:null},metrics:null,coverage:{...input.coverage,metrics_complete:false,metrics_reason:'no_reported_data'}})}/>);
    expect(html).toContain('توقيت الحساب غير معروف');expect(html).toContain('لا يُفترض أن القيم تساوي صفرًا');expect(html).toContain('لا تُجمع صفوف الحملات');
  });
  it('requires the live session and does not fetch for a disconnected or expired view',()=>{
    const fetcher=vi.fn<typeof fetch>(),client=new LiveClient(fetcher);
    expect(renderToStaticMarkup(<GoogleReport client={client} range={range}/>)).toContain('يلزم تسجيل الدخول للقراءة');
    client.expire();expect(renderToStaticMarkup(<GoogleReport client={client} range={range}/>)).not.toContain('stat-card');expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('Google report protected session boundary',()=>{
  beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-06T10:00:00Z'))});
  afterEach(()=>vi.useRealTimers());
  it('refuses unauthenticated report requests before any network action',async()=>{
    const fetcher=vi.fn<typeof fetch>(),client=new LiveClient(fetcher);
    await expect(client.googleSummary(range)).rejects.toMatchObject({code:'unauthorized'});expect(fetcher).not.toHaveBeenCalled();
  });
  it('reads the fixed gateway with only dates and the existing memory bearer',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(token)).mockResolvedValueOnce(json(report()));
    const client=new LiveClient(fetcher);await client.exchange(grant);await client.googleSummary(range);
    const [url,options]=fetcher.mock.calls[1];
    expect(url).toBe(`${API_BASE}/google/summary?from=2026-12-01&to=2026-12-05`);
    expect(options?.headers).toEqual({Authorization:`Bearer ${token.access_token}`,Accept:'application/json'});
    expect(options?.cache).toBe('no-store');expect(options?.credentials).toBe('omit');expect(options?.redirect).toBe('error');
    expect(JSON.stringify(client.getSnapshot())).not.toContain(token.access_token);client.expire();
  });
  it('keeps the Woo session when the Google connection itself requires reauthorization',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(token)).mockResolvedValueOnce(json(disconnected('reauthorization_required')));
    const client=new LiveClient(fetcher);await client.exchange(grant);
    expect((await client.googleSummary(range)).connection.status).toBe('reauthorization_required');expect(client.getSnapshot().status).toBe('connected');client.expire();
  });
  it('clears the shared session on a gateway 401 without exposing the error body',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(token)).mockResolvedValueOnce(json({message:'secret-google-credential'},401));
    const client=new LiveClient(fetcher);await client.exchange(grant);
    await expect(client.googleSummary(range)).rejects.toMatchObject({code:'unauthorized'});expect(client.getSnapshot().site).toBeNull();expect(client.getSnapshot().status).toBe('expired');
  });
  it('rejects mismatched periods and invalid ranges instead of displaying another report',async()=>{
    const input=report();input.date_range.to='2026-12-04';
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(token)).mockResolvedValueOnce(json(input));
    const client=new LiveClient(fetcher);await client.exchange(grant);
    await expect(client.googleSummary(range)).rejects.toMatchObject({code:'invalid_response'});
    await expect(client.googleSummary({from:'2026-01-01',to:'2026-12-05'})).rejects.toMatchObject({code:'bad_request'});expect(fetcher).toHaveBeenCalledTimes(2);client.expire();
  });
  it('discards a delayed Google report after logout and prevents further reads',async()=>{
    let finish:(response:Response)=>void=()=>{};
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(token)).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve})).mockResolvedValueOnce(json({revoked:true}));
    const client=new LiveClient(fetcher);await client.exchange(grant);const request=client.googleSummary(range);await client.disconnect();finish(json(report()));
    await expect(request).rejects.toMatchObject({code:'session_changed'});await expect(client.googleSummary(range)).rejects.toMatchObject({code:'unauthorized'});expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
