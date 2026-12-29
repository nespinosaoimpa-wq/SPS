import {db,type GPSPoint} from './db';
import {supabase} from './supabase';

export type Owner={account:string;resource:string};
export function eligible(p:GPSPoint,o:Owner,active?:string|null){
  return !!p.id && !!p.shift_id && p.shift_id!==active && !p.recoveryReceipt &&
    (p.operator_id===o.resource||p.operator_id===o.account) &&
    (p.status==='pending'||(p.status==='synced'&&!p.pointId));
}
export function candidates(o:Owner,active?:string|null){
  return db.gps_points.filter(p=>eligible(p,o,active));
}
export function batch(points:GPSPoint[]){
  const sorted=points.slice().sort((a,b)=>(a.recoveryAttempt||0)-(b.recoveryAttempt||0));
  return sorted.filter(p=>p.shift_id===sorted[0]?.shift_id).slice(0,40);
}

export async function recover(o:Owner,active?:string|null){
  const {data:{session}}=await supabase.auth.getSession();
  if(!session||session.user.id!==o.account) throw Error();
  const rows=await db.transaction('rw',db.gps_points,async()=>{
    const items=batch(await candidates(o,active).toArray());
    for(const p of items){
      p.recoveryId=p.recoveryId||p.pointId||crypto.randomUUID();
      await db.gps_points.update(p.id!,{recoveryId:p.recoveryId,recoveryAttempt:Date.now()});
    }
    return items;
  });
  if(!rows.length) return 0;
  const shiftId=rows[0].shift_id;
  const points=rows.map(p=>({pointId:p.recoveryId,operator_id:p.operator_id,objective_id:p.objective_id,
    timestamp:p.timestamp,latitude:p.latitude,longitude:p.longitude,accuracy:p.accuracy,
    source:p.status==='pending'?'pending':'legacy_unconfirmed'}));
  const res=await fetch('/api/tracking/recover',{method:'POST',cache:'no-store',
    headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
    body:JSON.stringify({shiftId,points})});
  if(!res.ok) throw Error();
  const data=await res.json();
  if(data?.shiftId!==shiftId||!Array.isArray(data.receipts)) throw Error();
  return db.transaction('rw',db.gps_points,async()=>{
    let count=0;
    for(const p of rows){
      const receipt=data.receipts.find((r:any)=>r?.pointId===p.recoveryId &&
        typeof r.receivedAt==='string'&&Number.isFinite(Date.parse(r.receivedAt)));
      if(!receipt) continue;
      const current=await db.gps_points.get(p.id!);
      if(current&&eligible(current,o,active)&&current.shift_id===shiftId&&current.recoveryId===p.recoveryId){
        await db.gps_points.update(p.id!,{recoveryReceipt:receipt.receivedAt});
        count++;
      }
    }
    return count;
  });
}
