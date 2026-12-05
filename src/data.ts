import type {Campaign,Order,PeriodRange,Product} from './types';
export const SNAPSHOT='2026-12-05';
export function dateAgo(n:number){return new Date(Date.UTC(2026,11,5-n)).toISOString().slice(0,10)}
export const periods:PeriodRange[]=[{id:'7',label:'آخر ٧ أيام',days:7,from:dateAgo(6),to:SNAPSHOT},{id:'30',label:'آخر ٣٠ يومًا',days:30,from:dateAgo(29),to:SNAPSHOT},{id:'90',label:'آخر ٩٠ يومًا',days:90,from:dateAgo(89),to:SNAPSHOT}];
export function inPeriod(date:string,p:PeriodRange){return date>=p.from&&date<=p.to}
export const products:Product[]=[
{id:'MS-101',name:'مرتبة إكسترا',category:'المراتب',variant:'180 × 200 سم · ارتفاع 30 سم',price:1299,cost:690,stock:24,image:'assets/mattress.jpg'},
{id:'MS-102',name:'كرسي استرخاء فليكس',category:'كراسي الاسترخاء',variant:'رمادي · MK10',price:899,cost:460,stock:7,image:'assets/recliner.jpg'},
{id:'MS-103',name:'سرير بيور',category:'الأسرة',variant:'180 × 200 سم · بيج',price:1499,cost:810,stock:12,image:'assets/bed.jpg'},
{id:'MS-104',name:'مرتبة VIP',category:'المراتب',variant:'200 × 200 سم · ارتفاع 30 سم',price:1699,cost:930,stock:18,image:'assets/vip.jpg'},
{id:'MS-105',name:'بكج الغيمة',category:'البكجات',variant:'طقم مفروشات · 15 قطعة',price:1899,cost:1020,stock:5,image:'assets/bundle.jpg'},
{id:'MS-106',name:'مخدة فندقية',category:'المفروشات',variant:'50 × 70 سم · أبيض',price:129,cost:48,stock:64,image:'assets/pillow.jpg'}];
const cities=['الرياض','جدة','الدمام','مكة','المدينة','الخبر'];
const channels=['TikTok','Instagram','Google','WhatsApp','المتجر مباشرة','Facebook'];
const states=['تم التسليم','قيد التجهيز','تم الشحن','قيد التوصيل','معلق','ملغي','مرتجع'];
export const orders:Order[]=Array.from({length:240},(_,i)=>{const product=products[i%products.length];const status=states[i%13<7?i%7:0];return {id:`MS-${10482-i}`,customer:`عميل تجريبي ${String(i+1).padStart(3,'0')}`,city:cities[i%6],productId:product.id,quantity:i%9===0?2:1,total:product.price*(i%9===0?2:1),date:dateAgo(Math.floor(i/3)),status,payment:status==='معلق'?'بانتظار الدفع':status==='ملغي'?'غير محصل':status==='مرتجع'?'مسترد':'مدفوع',shipping:status==='تم التسليم'?'تم التسليم':status==='تم الشحن'?'في الطريق':status==='قيد التوصيل'?'خرج للتوصيل':status==='مرتجع'?'أعيد للمستودع':'لم تُشحن',channel:channels[i%6],refund:status==='مرتجع'?product.price*(i%9===0?2:1):0}});
export const campaigns:Campaign[]=[
{id:'AD-01',name:'راحة تستحقها | المراتب',platform:'TikTok',objective:'مبيعات',status:'نشطة',product:'المراتب',budget:12000},
{id:'AD-02',name:'اسأل عن راحتك',platform:'TikTok',objective:'رسائل',status:'نشطة',product:'كراسي الاسترخاء',budget:4500},
{id:'AD-03',name:'بكج الغيمة | إعادة استهداف',platform:'Meta',objective:'مبيعات',status:'نشطة',product:'البكجات',budget:8000},
{id:'AD-04',name:'غرفتك تبدأ من هنا',platform:'Meta',objective:'رسائل',status:'متوقفة',product:'الأسرة',budget:3000},
{id:'AD-05',name:'تسوق مراتب ميديكال سليب',platform:'Google',objective:'مبيعات',status:'نشطة',product:'المراتب',budget:9500},
{id:'AD-06',name:'لحظات الراحة',platform:'Snapchat',objective:'وعي',status:'نشطة',product:'كراسي الاسترخاء',budget:3500}
].map((c,idx)=>({...c,daily:Array.from({length:90},(_,day)=>{const spend=Math.round((85+idx*15+((day*17+idx*11)%72))*(c.status==='متوقفة'&&day<4?0:1));return {date:dateAgo(day),spend,revenue:c.objective==='مبيعات'?Math.round(spend*(3.2+(day%7)/5+idx/5)):0,results:Math.round(spend/(c.objective==='رسائل'?9:38)),clicks:Math.round(spend/1.7),impressions:Math.round(spend*91)}})}));
export function campaignTotals(c:Campaign,p:PeriodRange){return c.daily.filter(d=>inPeriod(d.date,p)).reduce((a,d)=>({spend:a.spend+d.spend,revenue:a.revenue+d.revenue,results:a.results+d.results,clicks:a.clicks+d.clicks,impressions:a.impressions+d.impressions}),{spend:0,revenue:0,results:0,clicks:0,impressions:0})}
export function displayOrders():Order[]{try{const saved=JSON.parse(localStorage.getItem('ms-demo-order-overrides')||'{}');return orders.map(o=>({...o,...saved[o.id]}))}catch{return orders}}
export function orderSummary(p:PeriodRange){const list=displayOrders().filter(o=>inPeriod(o.date,p));const paid=list.filter(o=>['مدفوع','مسترد'].includes(o.payment));const gross=paid.reduce((a,o)=>a+o.total,0),refunds=paid.reduce((a,o)=>a+o.refund,0);const net=gross-refunds;return {list,gross,refunds,net,count:list.length,paidCount:paid.length,average:paid.length?gross/paid.length:0,spend:campaigns.reduce((a,c)=>a+campaignTotals(c,p).spend,0)}}
