// Intersección con el turno y unión de intervalos, incluso si llegan desordenados.
export function shiftTime(start:number,end:number,events:{exit_at:string;return_at:string|null}[]){
  const ranges=events.map(e=>[Math.max(start,Date.parse(e.exit_at)),
    Math.min(end,e.return_at===null?end:Date.parse(e.return_at))])
    .filter(([a,b])=>b>a).sort(([a],[b])=>a-b);
  let cursor=start,away=0;
  for(const [a,b] of ranges){
    away+=Math.max(0,b-Math.max(a,cursor));
    cursor=Math.max(cursor,b);
  }
  const gross=Math.max(0,end-start);
  return {grossMins:Math.round(gross/60000),abandonedMins:Math.round(away/60000),
    netMins:Math.round((gross-away)/60000),netHours:Number(((gross-away)/3600000).toFixed(2))};
}

export function onDuty(s:{status:string;checkout_time?:string|null}){
  return (s.status==='activo'||s.status==='active') && s.checkout_time==null;
}
export function showCoverage(s:{status:string;checkout_time?:string|null}){
  return s.status==='programado'||onDuty(s);
}
