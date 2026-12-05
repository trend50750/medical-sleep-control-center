import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {API_BASE,CLIENT_ID,REDIRECT_URI} from './auth';
import {LiveClient} from './client';
import SnapReport,{SnapReportContent} from './SnapReport';
import {parseSnapSummary,selectSnapCampaigns,SNAP_MISSING,snapRatio} from './snap';

const range={from:'2026-12-01',to:'2026-12-05'};
const accountMetrics={spend:'125.123456',cost_micros:'125123456',impressions:'25000',swipes:'500',reach:'16000',purchases:'3.5',purchase_value:'1000.987654',purchase_value_micros:'1000987654'};
function report(){return {
  schema_version:1,source:'snapchat_ads',connection:{status:'connected',connected:true,read_only:true},
  date_range:{...range,basis:'snapchat_reporting',timezone:'Asia/Riyadh'},refreshed_at:'2026-12-05T12:00:00Z',
  account:{id:'test-snap-account',name:'Synthetic Snap fixture',currency:'SAR',timezone:'Asia/Riyadh'},
  coverage:{complete:true,metrics_complete:true,scope:'campaign_rows',pages_fetched:1,rows_fetched:2,max_pages:5,reason:null,metadata_complete:true},
  metrics:{...accountMetrics},
  campaigns:[
    {id:'fixture-conversions',name:'Synthetic conversion fixture',status:'ACTIVE',objective:'CONVERSIONS',spend:'100.000000',cost_micros:'100000000',impressions:'15000',swipes:'300',reach:'10000',purchases:'1.25',purchase_value:'500.987654',purchase_value_micros:'500987654'},
    {id:'fixture-traffic',name:'Synthetic traffic fixture',status:'PAUSED',objective:'TRAFFIC',spend:'25.123456',cost_micros:'25123456',impressions:'10000',swipes:'200',reach:'9000',purchases:'2.25',purchase_value:'500.000000',purchase_value_micros:'500000000'},
  ],
  attribution:{purchase_metric:'conversion_purchases',value_metric:'conversion_purchases_value',date_basis:'conversion',swipe_window:'28_DAY',view_window:'1_DAY',warning:'نتائج منسوبة من Snapchat.'},
}}
function disconnected(status='not_configured'){const base=report();return {...base,connection:{status,connected:false,read_only:true},account:null,metrics:null,campaigns:[],coverage:{...base.coverage,complete:false,metrics_complete:false,pages_fetched:0,rows_fetched:0},date_range:{...base.date_range,timezone:null}}}
const token={access_token:'snap-test-memory-only-credential',token_type:'Bearer',expires_in:600,scope:'dashboard:read',site:{url:'https://medicalsleep.com.sa',name:'Test store',timezone:'Asia/Riyadh',currency:'SAR'}};
const grant={code:'c'.repeat(43),code_verifier:'v'.repeat(43),client_id:CLIENT_ID,redirect_uri:REDIRECT_URI} as const;
const json=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});

describe('Snapchat reporting contract and exact money units',()=>{
  it('preserves exact money strings and validates both cost and purchase-value micro conversion',()=>{
    const input=report(),data=parseSnapSummary(input);
    expect(data.metrics?.spend).toBe('125.123456');expect(data.metrics?.purchase_value).toBe('1000.987654');
    expect(parseSnapSummary({...input,metrics:{...input.metrics,spend:'0.000001',cost_micros:'1',purchase_value:'9007199254.740993',purchase_value_micros:'9007199254740993'}}).metrics?.purchase_value_micros).toBe('9007199254740993');
  });
  it('rejects inconsistent cost or purchase-value amounts and a half-missing value pair',()=>{
    const input=report();
    for(const patch of [{cost_micros:'125123455'},{purchase_value:'1000987654'},{purchase_value_micros:null},{purchase_value:null},{spend:'0.0000001',cost_micros:'0'}])expect(()=>parseSnapSummary({...input,metrics:{...input.metrics,...patch}})).toThrow('invalid_response');
  });
  it('accepts fractional reported purchases but keeps missing purchases, value and reach unavailable',()=>{
    const input=report();expect(parseSnapSummary(input).metrics?.purchases).toBe('3.5');
    const data=parseSnapSummary({...input,metrics:{...input.metrics,purchases:null,purchase_value:null,purchase_value_micros:null,reach:null}});
    expect(data.metrics?.purchases).toBeNull();expect(data.metrics?.purchase_value).toBeNull();expect(data.metrics?.reach).toBeNull();
  });
  it('rejects negative counters, fractional swipes, duplicate campaigns and wrong reporting source',()=>{
    const input=report();
    for(const patch of [{impressions:'-1'},{swipes:'1.2'},{reach:'-1'},{purchases:'-0.5'}])expect(()=>parseSnapSummary({...input,metrics:{...input.metrics,...patch}})).toThrow('invalid_response');
    expect(()=>parseSnapSummary({...input,campaigns:[input.campaigns[0],input.campaigns[0]]})).toThrow('invalid_response');
    expect(()=>parseSnapSummary({...input,source:'demo'})).toThrow('invalid_response');
    expect(()=>parseSnapSummary({...input,date_range:{...input.date_range,from:'2026-02-30'}})).toThrow('invalid_response');
  });
  it('keeps account totals and reach independent of partial campaign pages',()=>{
    const input=report();
    const data=parseSnapSummary({...input,coverage:{...input.coverage,complete:false,reason:'page_limit'}});
    expect(data.metrics?.reach).toBe('16000');expect(data.campaigns.reduce((sum,c)=>sum+Number(c.reach),0)).toBe(19000);
    expect(data.coverage.metrics_complete).toBe(true);expect(data.coverage.complete).toBe(false);
  });
  it('preserves absent campaign names and metadata without inventing labels or dropping valid metrics',()=>{
    const input=report();
    const data=parseSnapSummary({...input,campaigns:[{...input.campaigns[0],name:null,status:null,objective:null}],coverage:{...input.coverage,metadata_complete:false,rows_fetched:1}});
    expect(data.campaigns[0].name).toBeNull();expect(data.campaigns[0].objective).toBeNull();expect(data.campaigns[0].spend).toBe('100.000000');expect(data.coverage.metrics_complete).toBe(true);
    const optional={...input.coverage} as Record<string,unknown>;delete optional.metadata_complete;
    expect(parseSnapSummary({...input,coverage:optional}).coverage.metadata_complete).toBeNull();
  });
  it('supports unavailable independent totals and unknown timezone without generating zeros',()=>{
    const input=report();
    const data=parseSnapSummary({...input,account:{...input.account,timezone:null},date_range:{...input.date_range,timezone:null},metrics:null,coverage:{...input.coverage,metrics_complete:false,metrics_reason:'no_reported_data'}});
    expect(data.metrics).toBeNull();expect(data.account?.timezone).toBeNull();expect(data.campaigns).toHaveLength(2);
    expect(()=>parseSnapSummary({...input,coverage:{...input.coverage,metrics_complete:false}})).toThrow('invalid_response');
  });
  it('requires the declared conversion-time attribution windows without accepting a different report',()=>{
    const input=report();
    expect(()=>parseSnapSummary({...input,attribution:{...input.attribution,swipe_window:'7_DAY'}})).toThrow('invalid_response');
    expect(()=>parseSnapSummary({...input,attribution:{...input.attribution,view_window:'NONE'}})).toThrow('invalid_response');
    expect(()=>parseSnapSummary({...input,attribution:{...input.attribution,date_basis:'ad_interaction'}})).toThrow('invalid_response');
    expect(()=>parseSnapSummary({...input,attribution:{...input.attribution,purchase_metric:'all_conversions'}})).toThrow('invalid_response');
  });
  it('rejects inconsistent authorization claims and projects out OAuth material, errors and funding',()=>{
    const input=report();
    const output=JSON.stringify(parseSnapSummary({...input,access_token:'secret-access',refresh_token:'secret-refresh',error:{message:'private-provider-error'},account:{...input.account,balance:'999999'},metrics:{...input.metrics,clicks:'7777'}}));
    expect(output).not.toMatch(/secret|private-provider-error|balance|clicks/);
    expect(()=>parseSnapSummary({...input,connection:{...input.connection,read_only:false}})).toThrow('invalid_response');
    expect(()=>parseSnapSummary({...input,connection:{...input.connection,status:'not_configured'}})).toThrow('invalid_response');
    expect(()=>parseSnapSummary({...disconnected(),metrics:accountMetrics})).toThrow('invalid_response');
  });
  it('calculates purchase return and swipe rate only with present values and positive denominators',()=>{
    expect(snapRatio('1000','250')).toBe(4);expect(snapRatio('500','25000',100)).toBe(2);
    expect(snapRatio(null,'250')).toBeNull();expect(snapRatio('100','0')).toBeNull();expect(snapRatio('0','100')).toBe(0);
  });
});

describe('Snapchat view semantics and local metadata filters',()=>{
  it('combines objective/status filters including missing metadata without altering account totals',()=>{
    const input=report(),data=parseSnapSummary({...input,campaigns:[input.campaigns[0],{...input.campaigns[1],name:null,objective:null,status:null}],coverage:{...input.coverage,metadata_complete:false}}),before=JSON.stringify(data.metrics);
    expect(selectSnapCampaigns(data.campaigns,'CONVERSIONS','ACTIVE').rows.map(c=>c.id)).toEqual(['fixture-conversions']);
    expect(selectSnapCampaigns(data.campaigns,SNAP_MISSING,SNAP_MISSING).rows.map(c=>c.id)).toEqual(['fixture-traffic']);
    expect(selectSnapCampaigns(data.campaigns,'CONVERSIONS','PAUSED').total).toBe(0);expect(JSON.stringify(data.metrics)).toBe(before);
  });
  it('paginates only received matching campaigns and clamps pages after filtering',()=>{
    const base=parseSnapSummary(report()).campaigns[0],rows=Array.from({length:23},(_,i)=>({...base,id:`test-${i}`,status:i===0?'PAUSED':'ACTIVE'}));
    expect(selectSnapCampaigns(rows,'all','all',3).rows.map(c=>c.id)).toEqual(['test-20','test-21','test-22']);
    const filtered=selectSnapCampaigns(rows,'CONVERSIONS','PAUSED',3);expect(filtered.page).toBe(1);expect(filtered.rows[0].id).toBe('test-0');
  });
  it('renders no metric cards for unconfigured, reauthorization or unavailable states',()=>{
    for(const status of ['not_configured','reauthorization_required','unavailable']){const html=renderToStaticMarkup(<SnapReportContent data={parseSnapSummary(disconnected(status))}/>);expect(html).not.toContain('stat-card');expect(html).not.toContain('Synthetic Snap fixture');expect(html).toContain('لم تُعرض أرقام تقديرية')}
  });
  it('labels swipes and Snapchat attribution without substituting generic clicks or Woo revenue',()=>{
    const html=renderToStaticMarkup(<SnapReportContent data={parseSnapSummary(report())}/>);
    expect(html).toContain('السحب لأعلى');expect(html).toContain('Swipe ups');expect(html).not.toContain('النقرات');expect(html).not.toContain('CTR');
    expect(html).toContain('٢٨ يومًا');expect(html).toContain('يوم واحد بعد المشاهدة');expect(html).toContain('وفق تاريخ التحويل');
    expect(html).toContain('ليست إيرادات المتجر');expect(html).toContain('لا تُجمع القيم بين هذه المصادر');expect(html).toContain('لا يُجمع من الحملات');
    expect(html).toContain('فلاتر محلية للجدول');expect(html).toContain('بطاقات الإجماليات تعرض الحساب بالكامل');
  });
  it('warns separately about partial report pages and missing campaign metadata',()=>{
    const input=report(),html=renderToStaticMarkup(<SnapReportContent data={parseSnapSummary({...input,campaigns:[{...input.campaigns[0],name:null,objective:null,status:null}],coverage:{...input.coverage,complete:false,metadata_complete:false,rows_fetched:1,reason:'page_limit'}})}/>);
    expect(html).toContain('قائمة الحملات غير مكتملة');expect(html).toContain('إجماليات الحساب أعلاه مكتملة من تقرير مستقل');
    expect(html).toContain('بعض بيانات تعريف الحملات غير متاحة');expect(html).toContain('اسم غير متاح من المصدر');expect(html).not.toContain('Synthetic conversion fixture');
  });
  it('shows absent account totals and unknown timezone without deriving a campaign sum',()=>{
    const input=report(),html=renderToStaticMarkup(<SnapReportContent data={parseSnapSummary({...input,metrics:null,account:{...input.account,timezone:null},date_range:{...input.date_range,timezone:null},coverage:{...input.coverage,metrics_complete:false,metrics_reason:'no_reported_data'}})}/>);
    expect(html).toContain('لا يُفترض أن القيم تساوي صفرًا');expect(html).toContain('لا تُجمع صفوف الحملات');expect(html).toContain('توقيت الحساب غير معروف');
  });
  it('does not fetch or render report data outside a live session',()=>{
    const fetcher=vi.fn<typeof fetch>(),client=new LiveClient(fetcher);expect(renderToStaticMarkup(<SnapReport client={client} range={range}/>)).toContain('يلزم تسجيل الدخول للقراءة');
    client.expire();expect(renderToStaticMarkup(<SnapReport client={client} range={range}/>)).not.toContain('stat-card');expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('Snapchat protected report session',()=>{
  beforeEach(()=>{vi.useFakeTimers();vi.setSystemTime(new Date('2026-12-06T10:00:00Z'))});
  afterEach(()=>vi.useRealTimers());
  it('refuses requests before live authorization',async()=>{
    const fetcher=vi.fn<typeof fetch>(),client=new LiveClient(fetcher);await expect(client.snapSummary(range)).rejects.toMatchObject({code:'unauthorized'});expect(fetcher).not.toHaveBeenCalled();
  });
  it('uses the fixed report gateway with dates, the shared bearer and no caching',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(token)).mockResolvedValueOnce(json(report())),client=new LiveClient(fetcher);await client.exchange(grant);await client.snapSummary(range);
    const [url,options]=fetcher.mock.calls[1];expect(url).toBe(`${API_BASE}/snap/summary?from=2026-12-01&to=2026-12-05`);
    expect(options?.headers).toEqual({Authorization:`Bearer ${token.access_token}`,Accept:'application/json'});expect(options?.cache).toBe('no-store');expect(options?.credentials).toBe('omit');expect(options?.redirect).toBe('error');
    expect(JSON.stringify(client.getSnapshot())).not.toContain(token.access_token);client.expire();
  });
  it('preserves the Woo session when Snapchat itself requires reauthorization',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(token)).mockResolvedValueOnce(json(disconnected('reauthorization_required'))),client=new LiveClient(fetcher);await client.exchange(grant);
    expect((await client.snapSummary(range)).connection.status).toBe('reauthorization_required');expect(client.getSnapshot().status).toBe('connected');client.expire();
  });
  it('clears the live session on gateway 401 without exposing provider errors',async()=>{
    const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(token)).mockResolvedValueOnce(json({message:'secret-snap-oauth'},401)),client=new LiveClient(fetcher);await client.exchange(grant);
    await expect(client.snapSummary(range)).rejects.toMatchObject({code:'unauthorized'});expect(client.getSnapshot().status).toBe('expired');expect(client.getSnapshot().site).toBeNull();
  });
  it('rejects mismatched dates and oversized ranges before displaying another report',async()=>{
    const input=report();input.date_range.to='2026-12-04';const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(token)).mockResolvedValueOnce(json(input)),client=new LiveClient(fetcher);await client.exchange(grant);
    await expect(client.snapSummary(range)).rejects.toMatchObject({code:'invalid_response'});await expect(client.snapSummary({from:'2026-01-01',to:'2026-12-05'})).rejects.toMatchObject({code:'bad_request'});expect(fetcher).toHaveBeenCalledTimes(2);client.expire();
  });
  it('discards late reports after logout and prevents future reads',async()=>{
    let finish:(response:Response)=>void=()=>{};const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(json(token)).mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve})).mockResolvedValueOnce(json({revoked:true})),client=new LiveClient(fetcher);await client.exchange(grant);
    const request=client.snapSummary(range);await client.disconnect();finish(json(report()));await expect(request).rejects.toMatchObject({code:'session_changed'});await expect(client.snapSummary(range)).rejects.toMatchObject({code:'unauthorized'});expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
