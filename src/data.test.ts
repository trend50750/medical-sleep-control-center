import {describe, expect, it} from 'vitest';
import {campaigns, campaignTotals, dateAgo, inPeriod, orders, orderSummary, periods, SNAPSHOT} from './data';
import type {Campaign, PeriodRange} from './types';

function window(from:string,to=from):PeriodRange {
  return {id:'test-window',label:'فترة اختبار',from,to,days:(Date.parse(to)-Date.parse(from))/86_400_000+1};
}

describe('reporting windows',()=>{
  it('uses inclusive calendar-day boundaries without including adjacent days',()=>{
    const range=window('2026-11-29','2026-12-05');
    expect(inPeriod('2026-11-28',range)).toBe(false);
    expect(inPeriod('2026-11-29',range)).toBe(true);
    expect(inPeriod('2026-12-01',range)).toBe(true);
    expect(inPeriod('2026-12-05',range)).toBe(true);
    expect(inPeriod('2026-12-06',range)).toBe(false);
  });

  it('defines 7, 30 and 90 complete calendar-day windows ending at the snapshot',()=>{
    expect(SNAPSHOT).toBe('2026-12-05');
    expect(periods.map(p=>({days:p.days,from:p.from,to:p.to}))).toEqual([
      {days:7,from:'2026-11-29',to:'2026-12-05'},
      {days:30,from:'2026-11-06',to:'2026-12-05'},
      {days:90,from:'2026-09-07',to:'2026-12-05'},
    ]);
    for(const p of periods){
      expect((Date.parse(p.to)-Date.parse(p.from))/86_400_000+1).toBe(p.days);
    }
  });

  it('crosses month and year boundaries using UTC calendar dates',()=>{
    expect(dateAgo(0)).toBe('2026-12-05');
    expect(dateAgo(4)).toBe('2026-12-01');
    expect(dateAgo(5)).toBe('2026-11-30');
    expect(dateAgo(338)).toBe('2026-01-01');
    expect(dateAgo(339)).toBe('2025-12-31');
  });
});

describe('order financial totals',()=>{
  it('counts and values the three snapshot-day orders exactly once',()=>{
    // Independently checked receipt values: 2 × 1,299, 899 and 1,499 riyals.
    const result=orderSummary(window('2026-12-05'));
    expect(result.list.map(o=>o.id)).toEqual(['MS-10482','MS-10481','MS-10480']);
    expect(result.count).toBe(3);
    expect(result.paidCount).toBe(3);
    expect(result.gross).toBe(4996);
    expect(result.refunds).toBe(0);
    expect(result.net).toBe(4996);
    expect(result.average).toBeCloseTo(4996/3,8);
  });

  it('counts pending and cancelled orders but never treats their amounts as receipts',()=>{
    // Dec 4: paid VIP 1,699; pending bundle 1,899; cancelled pillow 129.
    const result=orderSummary(window('2026-12-04'));
    expect(result.list.map(o=>o.payment)).toEqual(['مدفوع','بانتظار الدفع','غير محصل']);
    expect(result.count).toBe(3);
    expect(result.paidCount).toBe(1);
    expect(result.gross).toBe(1699);
    expect(result.net).toBe(1699);
    expect(result.average).toBe(1699);
  });

  it('keeps refunded receipts in gross and subtracts the refund exactly once',()=>{
    // Dec 3: returned mattress 1,299; paid recliner 899; paid bed 1,499.
    const result=orderSummary(window('2026-12-03'));
    expect(result.gross).toBe(3697);
    expect(result.refunds).toBe(1299);
    expect(result.net).toBe(2398);
    expect(result.paidCount).toBe(3);
    expect(result.net).toBe(result.gross-result.refunds);
  });

  it('reconciles a mixed period against independent receipt and exclusion amounts',()=>{
    const result=orderSummary(window('2026-12-03','2026-12-05'));
    expect(result.count).toBe(9);
    expect(result.paidCount).toBe(7);
    expect(result.gross).toBe(10392);
    expect(result.refunds).toBe(1299);
    expect(result.net).toBe(9093);
    // Total order face value is 12,420, less 2,028 uncollected, less 1,299 refunded.
    expect(result.net).toBe(12420-2028-1299);
    expect(new Set(result.list.map(o=>o.id)).size).toBe(result.count);
  });

  it('changes displayed counts and financial totals when the selected window changes',()=>{
    const [week,month,quarter]=periods.map(orderSummary);
    expect([week.count,month.count,quarter.count]).toEqual([21,90,240]);
    expect(week.net).toBeGreaterThan(0);
    expect(month.net).toBeGreaterThan(week.net);
    expect(quarter.net).toBeGreaterThan(month.net);
    expect(week.spend).toBeLessThan(month.spend);
    expect(month.spend).toBeLessThan(quarter.spend);
  });

  it('returns finite zero values for a period with no source records',()=>{
    expect(orderSummary(window('2027-01-01','2027-01-07'))).toEqual({
      list:[],gross:0,refunds:0,net:0,count:0,paidCount:0,average:0,spend:0,
    });
  });

  it('does not modify the source orders when aggregating multiple windows',()=>{
    const before=JSON.stringify(orders);
    periods.forEach(orderSummary);
    expect(JSON.stringify(orders)).toBe(before);
  });
});

describe('campaign reporting and all-platform reconciliation',()=>{
  const fixture:Campaign={
    id:'test-campaign',name:'Known-value fixture',platform:'TikTok',objective:'مبيعات',status:'نشطة',product:'fixture',budget:1000,
    daily:[
      {date:'2026-12-01',spend:1000,revenue:1000,results:1000,clicks:1000,impressions:1000},
      {date:'2026-12-02',spend:11,revenue:20,results:1,clicks:2,impressions:100},
      {date:'2026-12-03',spend:12,revenue:30,results:2,clicks:3,impressions:200},
      {date:'2026-12-04',spend:13,revenue:40,results:3,clicks:4,impressions:300},
      {date:'2026-12-05',spend:2000,revenue:2000,results:2000,clicks:2000,impressions:2000},
    ],
  };

  it('aggregates only the selected dates, including both edges',()=>{
    expect(campaignTotals(fixture,window('2026-12-02','2026-12-04'))).toEqual({
      spend:36,revenue:90,results:6,clicks:9,impressions:600,
    });
  });

  it('returns finite zero campaign metrics for an empty reporting period',()=>{
    expect(campaignTotals(fixture,window('2026-12-06'))).toEqual({
      spend:0,revenue:0,results:0,clicks:0,impressions:0,
    });
  });

  it('reconciles all-platform spend and preserves objective-specific subsets',()=>{
    const snapshot=window('2026-12-05');
    // Independently checked snapshot campaign ledger, in AD-01 … AD-06 order.
    const totals=campaigns.map(c=>campaignTotals(c,snapshot));
    expect(totals.map(t=>t.spend)).toEqual([85,111,137,0,189,215]);
    expect(orderSummary(snapshot).spend).toBe(737);
    expect(totals.reduce((sum,t)=>sum+t.spend,0)).toBe(737);

    const tiktokSales=campaigns.filter(c=>c.platform==='TikTok'&&c.objective==='مبيعات');
    expect(tiktokSales.map(c=>c.id)).toEqual(['AD-01']);
    expect(campaignTotals(tiktokSales[0],snapshot).spend).toBe(85);
    const tiktokMessages=campaigns.filter(c=>c.platform==='TikTok'&&c.objective==='رسائل');
    expect(tiktokMessages.map(c=>c.id)).toEqual(['AD-02']);
    expect(campaignTotals(tiktokMessages[0],snapshot).spend).toBe(111);
    expect(campaignTotals(tiktokMessages[0],snapshot).revenue).toBe(0);
  });

  it('keeps platform-attributed revenue distinct from collected store revenue',()=>{
    const snapshot=window('2026-12-05');
    const reportedRevenue=campaigns.reduce((sum,c)=>sum+campaignTotals(c,snapshot).revenue,0);
    // Platform attribution: 272 TikTok + 493 Meta + 756 Google.
    expect(reportedRevenue).toBe(1521);
    expect(orderSummary(snapshot).net).toBe(4996);
    expect(reportedRevenue).not.toBe(orderSummary(snapshot).net);
  });
});
