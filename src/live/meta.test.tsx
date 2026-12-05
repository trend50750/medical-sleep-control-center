import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {API_BASE,CLIENT_ID,REDIRECT_URI} from './auth';
import {LiveClient} from './client';
import MetaReport,{MetaReportContent} from './MetaReport';
import {attributedRoas,clickThroughRate,parseMetaSummary} from './meta';

const range={from:'2026-12-01',to:'2026-12-05'};
const accountMetrics={spend:'250.00',impressions:'25000',clicks:'500',reach:'16000',purchases:'4',purchase_value:'1250.00'};
function report(){return {
  schema_version:1,source:'meta_ads',connection:{status:'connected',connected:true,read_only:true},
  date_range:{...range,basis:'meta_reporting',timezone:'Asia/Riyadh'},refreshed_at:'2026-12-05T12:00:00Z',
  account:{id:'act_test_account',name:'Synthetic report fixture',currency:'SAR',timezone:'Asia/Riyadh',balance_minor:'9000'},
  coverage:{complete:true,metrics_complete:true,scope:'campaign_rows',pages_fetched:1,rows_fetched:2,max_pages:10,reason:null},
  metrics:{...accountMetrics},
  campaigns:[
    {id:'fixture-sales',name:'Synthetic sales fixture',objective:'OUTCOME_SALES',spend:'150.00',impressions:'15000',clicks:'300',reach:'10000',purchases:'4',purchase_value:'1250.00'},
    {id:'fixture-awareness',name:'Synthetic awareness fixture',objective:'OUTCOME_AWARENESS',spend:'100.00',impressions:'10000',clicks:'200',reach:'9000',purchases:null,purchase_value:null},
  ],
  attribution:{purchase_action_type:'omni_purchase',purchase_action_priority:['omni_purchase'],window:'7d_click + 1d_view',report_time:'conversion',warning:'نتائج منسوبة من Meta.'},
}}
function disconnected(status='not_configured'){const base=report();return {...base,connection:{status,connected:false,read_only:true},account:null,metrics:null,campaigns:[],coverage:{...base.coverage,complete:false,metrics_complete:false,pages_fetched:0,rows_fetched:0},date_range:{...base.date_range,timezone:null}}}
const token={access_token:'test-memory-only-credential',token_type:'Bearer',expires_in:600,scope:'dashboard:read',site:{url:'https://medicalsleep.com.sa',name:'Test store',timezone:'Asia/Riyadh',currency:'SAR'}};
const grant={code:'c'.repeat(43),code_verifier:'v'.repeat(43),client_id:CLIENT_ID,redirect_uri:REDIRECT_URI} as const;
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});

describe('Meta response contract and attribution',()=>{
  it('preserves the independent account report instead of summing campaign reach',()=>{
    const data=parseMetaSummary(report());
    expect(data.metrics?.reach).toBe('16000');
    expect(data.campaigns.reduce((sum,c)=>sum+Number(c.reach),0)).toBe(19000);
    expect(data.metrics?.spend).toBe('250.00');
  });
  it('accepts partial campaign pagination with complete independent account metrics',()=>{
    const input=report();input.coverage.complete=false;
    const data=parseMetaSummary(input);
    expect(data.coverage.metrics_complete).toBe(true);expect(data.metrics?.purchase_value).toBe('1250.00');
    expect(data.campaigns).toHaveLength(2);
  });
  it('accepts unavailable account metrics without treating them as zero',()=>{
    const input=report();
    const data=parseMetaSummary({...input,metrics:null,coverage:{...input.coverage,metrics_complete:false}});
    expect(data.metrics).toBeNull();expect(data.campaigns).toHaveLength(2);
    expect(()=>parseMetaSummary({...input,coverage:{...input.coverage,metrics_complete:false}})).toThrow('invalid_response');
  });
  it('accepts unknown account timezones and a valid report with no account totals',()=>{
    const input=report();
    const data=parseMetaSummary({...input,account:{...input.account,timezone:null},date_range:{...input.date_range,timezone:null},metrics:null,campaigns:[],coverage:{...input.coverage,rows_fetched:0,metrics_complete:false,metrics_reason:'no_reported_data'}});
    expect(data.account?.timezone).toBeNull();expect(data.coverage.metrics_reason).toBe('no_reported_data');expect(data.coverage.complete).toBe(true);
    const html=renderToStaticMarkup(<MetaReportContent data={data}/>);
    expect(html).toContain('توقيت الحساب غير معروف');expect(html).toContain('لا يُفترض أن القيم تساوي صفرًا');
  });
  it('keeps missing purchase actions null and uses only the declared canonical source',()=>{
    const input=report();
    const data=parseMetaSummary({...input,metrics:{...input.metrics,purchases:null,purchase_value:null,actions:[{action_type:'purchase',value:'99'}],action_values:[{action_type:'offsite_conversion.fb_pixel_purchase',value:'9999'}]}});
    expect(data.metrics?.purchases).toBeNull();expect(data.metrics?.purchase_value).toBeNull();
    expect(data.attribution.purchase_action_priority).toEqual(['omni_purchase']);
    expect(JSON.stringify(data)).not.toContain('9999');
    expect(()=>parseMetaSummary({...input,attribution:{...input.attribution,purchase_action_priority:['omni_purchase','purchase']}})).toThrow('invalid_response');
  });
  it('never treats missing purchase value or zero spend as a real ROAS',()=>{
    expect(attributedRoas('1250.00','250.00')).toBe(5);
    expect(attributedRoas(null,'250.00')).toBeNull();expect(attributedRoas('20','0')).toBeNull();
    expect(attributedRoas('0.00','250')).toBe(0);
    expect(clickThroughRate('500','25000')).toBe(2);expect(clickThroughRate('0','0')).toBeNull();
  });
  it('projects only report fields and discards credentials, raw API errors and financial account fields',()=>{
    const input=report();
    const data=parseMetaSummary({...input,access_token:'secret-upstream',error:{message:'private-provider-error'},account:{...input.account,access_token:'private-account-secret',amount_spent_minor:'123456789'}});
    const output=JSON.stringify(data);
    expect(output).not.toMatch(/secret|provider-error|balance_minor|amount_spent_minor/);
  });
  it('requires truthful read-only connection states and withholds all data when disconnected',()=>{
    expect(parseMetaSummary(disconnected()).connection.status).toBe('not_configured');
    const input=report();
    expect(()=>parseMetaSummary({...input,connection:{...input.connection,read_only:false}})).toThrow('invalid_response');
    expect(()=>parseMetaSummary({...input,connection:{...input.connection,status:'not_configured'}})).toThrow('invalid_response');
    expect(()=>parseMetaSummary({...disconnected(),metrics:accountMetrics})).toThrow('invalid_response');
  });
  it('rejects malformed metrics, duplicate campaign IDs, or incompatible source/date/attribution',()=>{
    const input=report();
    expect(()=>parseMetaSummary({...input,metrics:{...input.metrics,spend:'NaN'}})).toThrow('invalid_response');
    expect(()=>parseMetaSummary({...input,metrics:{...input.metrics,clicks:'-1'}})).toThrow('invalid_response');
    expect(()=>parseMetaSummary({...input,campaigns:[input.campaigns[0],input.campaigns[0]]})).toThrow('invalid_response');
    expect(()=>parseMetaSummary({...input,source:'demo'})).toThrow('invalid_response');
    expect(()=>parseMetaSummary({...input,date_range:{...input.date_range,from:'2026-02-30'}})).toThrow('invalid_response');
    expect(()=>parseMetaSummary({...input,attribution:{...input.attribution,window:'28d_click'}})).toThrow('invalid_response');
  });
});

describe('Meta view meaning and unavailable states',()=>{
  it('renders no numeric metric cards for an unconfigured, expired, or unavailable Meta connection',()=>{
    for(const status of ['not_configured','reauthorization_required','unavailable']){
      const html=renderToStaticMarkup(<MetaReportContent data={parseMetaSummary(disconnected(status))}/>);
      expect(html).not.toContain('stat-card');expect(html).not.toContain('Synthetic report fixture');
      expect(html).toContain('لم تُعرض أرقام تقديرية');expect(html).not.toContain('1250');
    }
  });
  it('clearly distinguishes attributed values, account totals, and local campaign filtering',()=>{
    const html=renderToStaticMarkup(<MetaReportContent data={parseMetaSummary(report())}/>);
    expect(html).toContain('ليست إيرادات المتجر');expect(html).toContain('ROAS المنسوب إلى Meta');
    expect(html).toContain('فلتر محلي للجدول');expect(html).toContain('بطاقات الإجماليات تعرض الحساب بالكامل');
    expect(html).toContain('omni_purchase');expect(html).toContain('لا يُجمع من الحملات');
    expect(html).toContain('لا يثبت الرصيد المتاح أو المديونية');
  });
  it('warns on partial rows without hiding valid independent account totals',()=>{
    const input=report();input.coverage.complete=false;
    const html=renderToStaticMarkup(<MetaReportContent data={parseMetaSummary(input)}/>);
    expect(html).toContain('قائمة الحملات غير مكتملة');expect(html).toContain('إجماليات الحساب أعلاه مكتملة من تقرير مستقل');
    expect(html).not.toContain('إجماليات الحساب غير متاحة');
  });
  it('shows unavailable totals without manufacturing a campaign sum',()=>{
    const input=report();
    const html=renderToStaticMarkup(<MetaReportContent data={parseMetaSummary({...input,metrics:null,coverage:{...input.coverage,metrics_complete:false}})}/>);
    expect(html).toContain('إجماليات الحساب غير متاحة');expect(html).toContain('لا تُجمع صفوف الحملات');
    expect(html.match(/غير متاح/g)?.length).toBeGreaterThanOrEqual(8);
  });
  it('requires an actual live session and never fetches from demo credentials',()=>{
    const fetcher=vi.fn<typeof fetch>();const client=new LiveClient(fetcher);
    const html=renderToStaticMarkup(<MetaReport client={client} range={range}/>);
    expect(html).toContain('يلزم تسجيل الدخول للقراءة');expect(html).not.toContain('stat-card');expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('Meta uses the protected in-memory live session',()=>{
  beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-06T10:00:00Z'))});
  afterEach(()=>vi.useRealTimers());
  it('cannot issue a Meta request without live authorization',async()=>{
    const fetcher=vi.fn<typeof fetch>();const client=new LiveClient(fetcher);
    await expect(client.metaSummary(range)).rejects.toMatchObject({code:'unauthorized'});expect(fetcher).not.toHaveBeenCalled();
  });
  it('sends only the dates to the fixed gateway with the live bearer and no caching',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(token)).mockResolvedValueOnce(json(report()));
    const client=new LiveClient(fetcher);await client.exchange(grant);await client.metaSummary(range);
    const [url,options]=fetcher.mock.calls[1];
    expect(url).toBe(`${API_BASE}/meta/summary?from=2026-12-01&to=2026-12-05`);
    expect(options?.headers).toEqual({Authorization:`Bearer ${token.access_token}`,Accept:'application/json'});
    expect(options?.cache).toBe('no-store');expect(options?.credentials).toBe('omit');expect(options?.redirect).toBe('error');
    client.expire();
  });
  it('does not expire the Woo session when Meta upstream needs reauthorization',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(token)).mockResolvedValueOnce(json(disconnected('reauthorization_required')));
    const client=new LiveClient(fetcher);await client.exchange(grant);
    expect((await client.metaSummary(range)).connection.status).toBe('reauthorization_required');expect(client.getSnapshot().status).toBe('connected');client.expire();
  });
  it('expires and clears the shared session for an actual protected gateway 401',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(token)).mockResolvedValueOnce(json({message:'secret-upstream-token'},401));
    const client=new LiveClient(fetcher);await client.exchange(grant);
    await expect(client.metaSummary(range)).rejects.toMatchObject({code:'unauthorized'});
    expect(client.getSnapshot().status).toBe('expired');expect(client.getSnapshot().site).toBeNull();
  });
  it('rejects mismatched periods and invalid requests instead of showing another report',async()=>{
    const input=report();input.date_range.from='2026-11-01';
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(token)).mockResolvedValueOnce(json(input));
    const client=new LiveClient(fetcher);await client.exchange(grant);
    await expect(client.metaSummary(range)).rejects.toMatchObject({code:'invalid_response'});
    await expect(client.metaSummary({from:'2026-01-01',to:'2026-12-05'})).rejects.toMatchObject({code:'bad_request'});
    expect(fetcher).toHaveBeenCalledTimes(2);client.expire();
  });
  it('discards a Meta response that finishes after logout',async()=>{
    let finish:(response:Response)=>void=()=>{};
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(token)).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve})).mockResolvedValueOnce(json({revoked:true}));
    const client=new LiveClient(fetcher);await client.exchange(grant);const request=client.metaSummary(range);
    await client.disconnect();finish(json(report()));
    await expect(request).rejects.toMatchObject({code:'session_changed'});expect(client.getSnapshot().status).toBe('disconnected');
  });
});
