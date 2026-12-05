import {describe,it,expect} from 'vitest';
import {renderToStaticMarkup} from 'react-dom/server';
import {articleSuggestions,parseSeoReport,seoValue} from './seo';
import {SeoContent} from './SeoReport';
const report=()=>({schema_version:1,source:'search_console',status:'connected',from:'2026-12-01',to:'2026-12-05',timezone:'America/Los_Angeles',refreshed_at:'2026-12-06T10:00:00Z',currency:null,columns:['clicks','impressions','ctr','position'],rows:[{clicks:'25',impressions:'1000',ctr:'0.025',position:'8.7'}],total_rows:null,limit:100,truncated:false,warnings:[]});
describe('SEO boundary',()=>{
  it('preserves provider totals, fractional CTR and unknown currency',()=>{const d=parseSeoReport(report(),'search:totals');expect(d.rows[0].clicks).toBe('25');expect(seoValue('ctr',d.rows[0].ctr)).toBe('2.5%');expect(seoValue('purchaseRevenue','12',null)).toContain('عملة غير متاحة')});
  it.each(['NaN','Infinity','1e999','<script>1</script>'])('rejects malformed numeric %s',n=>{const d=report();d.rows[0].clicks=n;expect(()=>parseSeoReport(d,'search:totals')).toThrow()});
  it('rejects mismatched report source, fields and dates',()=>{expect(()=>parseSeoReport({...report(),source:'ga4'},'search:totals')).toThrow();expect(()=>parseSeoReport({...report(),columns:['revenue']},'search:totals')).toThrow();expect(()=>parseSeoReport({...report(),from:'2026-02-31'},'search:totals')).toThrow()});
  it('does not render retained totals on missing access',()=>{expect(()=>parseSeoReport({...report(),status:'permission_required'},'search:totals')).toThrow();const d=parseSeoReport({...report(),status:'permission_required',rows:[]},'search:totals');const html=renderToStaticMarkup(<SeoContent data={d} view="search:totals"/>);expect(html).toContain('صلاحية قراءة');expect(html).not.toContain('1,000')});
  it('empty success never invents zero totals',()=>{const d=parseSeoReport({...report(),rows:[]},'search:totals');expect(renderToStaticMarkup(<SeoContent data={d} view="search:totals"/>)).toContain('لا يثبت')});
  it.each(['https://evil.example/','javascript:alert(1)','https://medicalsleep.com.sa/?email=private','https://medicalsleep.com.sa:444/'])('rejects unsafe page link %s',page=>{expect(()=>parseSeoReport({...report(),columns:['page','clicks','impressions','ctr','position'],rows:[{...report().rows[0],page}]},'search:page')).toThrow()});
  it('bounds rows and rejects invalid ratios',()=>{expect(()=>parseSeoReport({...report(),rows:Array(101).fill(report().rows[0])},'search:totals')).toThrow();const d=report();d.rows[0].ctr='3';expect(()=>parseSeoReport(d,'search:totals')).toThrow()});
  it('makes editorial suggestions without inventing a rank or audit score',()=>{const notes=articleSuggestions({title:'عنوان مقال',seo_description:'',focus_keyword:''});expect(notes).toHaveLength(2);expect(notes.join('')).not.toContain('درجة')});
});
