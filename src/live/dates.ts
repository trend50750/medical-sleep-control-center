import type {LiveRange} from './types';
export const REPORT_TIMEZONE='Asia/Riyadh';
const DAY_MS=86_400_000;
export function todayInRiyadh(now=new Date()):string {
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:REPORT_TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const part=(type:string)=>parts.find(p=>p.type===type)?.value||'';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export function isCalendarDate(value:string):boolean {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const date=new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
}
export function validateRange(range:LiveRange,today=todayInRiyadh()):string|null {
  if(!isCalendarDate(range.from)||!isCalendarDate(range.to))return 'أدخل تاريخ بداية ونهاية صحيحين.';
  if(range.from>range.to)return 'تاريخ البداية يجب أن يسبق تاريخ النهاية أو يساويه.';
  const days=(Date.parse(`${range.to}T00:00:00Z`)-Date.parse(`${range.from}T00:00:00Z`))/DAY_MS+1;
  if(days>90)return 'الحد الأقصى للفترة ٩٠ يومًا شاملًا يومي البداية والنهاية.';
  if(range.to>today)return 'اختر فترة تنتهي اليوم أو قبله بتوقيت الرياض.';
  return null;
}
export function presetRange(days:7|30,today=todayInRiyadh()):LiveRange {
  return {from:new Date(Date.parse(`${today}T00:00:00Z`)-(days-1)*DAY_MS).toISOString().slice(0,10),to:today};
}
export function timestampLabel(value:string|null,timezone=REPORT_TIMEZONE):string {
  if(!value)return 'غير متاح';
  let date=new Date(value);
  if(!Number.isFinite(date.getTime()))return 'غير متاح';
  // WordPress can return an explicit UTC offset instead of an IANA zone name.
  const offset=timezone.match(/^([+-])((?:[01]\d|2[0-3])):([0-5]\d)$/);
  if(offset){const minutes=(Number(offset[2])*60+Number(offset[3]))*(offset[1]==='-'?-1:1);date=new Date(date.getTime()+minutes*60_000);timezone='UTC'}
  try{return new Intl.DateTimeFormat('ar-SA',{calendar:'gregory',timeZone:timezone,month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(date)}catch{return 'غير متاح'};
}
