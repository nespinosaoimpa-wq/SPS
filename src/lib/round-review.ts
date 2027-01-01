import type {SupabaseClient} from '@supabase/supabase-js';

type Row = Record<string,any>;
export function classifyRound(round:Row, points:Row[], shifts:Map<string,Row>){
  if(round.end_at || round.ended_at || round.round_end) return 'Con fin registrado';
  if(!points.length) return 'Sin trazas para vincular';
  const ids=new Set(points.map(p=>p.shift_id));
  if(ids.size!==1 || !points[0].shift_id) return 'Revisar vínculo de turno';
  const shift=shifts.get(points[0].shift_id);
  if(!shift)return 'Turno no verificable';
  if(!shift.checkout_time)return 'Turno sin egreso';
  if(!round.resource_id || round.resource_id!==shift.operator_id ||
     (round.operator_id!=null && round.operator_id!==shift.operator_id) ||
     !round.objective_id || round.objective_id!==shift.objective_id)
    return 'Revisar recurso u objetivo';
  const start=Date.parse(shift.checkin_time), end=Date.parse(shift.checkout_time);
  const inside=(value:string)=>Date.parse(value)>=start && Date.parse(value)<=end;
  if(!inside(round.created_at) || !points.every(p=>inside(p.created_at)))
    return 'Revisar horarios de las trazas';
  return 'Turno cerrado · sin fin de rondín';
}

// Lectura paginada, con orden estable y verificación de integridad antes de clasificar.
export async function readTrace(db:SupabaseClient, ids:string[], full=false){
  const points:Row[]=[];
  if(!ids.length)return points;
  let total:number|undefined;
  do{
    const {data,count,error}=await db.from('patrol_trace')
      .select(full?'*':'id,round_id,shift_id,created_at',{count:'exact'})
      .in('round_id',ids).order('created_at').order('id').range(points.length,points.length+499);
    if(error || count==null || !data || (total!=null && count!==total) ||
       (!data.length && points.length<count))throw Error('Lectura de trazas incompleta');
    total=count;
    points.push(...data);
  }while(points.length<total);
  if(points.length!==total || new Set(points.map(p=>p.id)).size!==total)throw Error('Las trazas cambiaron');
  return points;
}

export async function reviewPage(db:SupabaseClient,rounds:Row[]){
  const points=await readTrace(db,rounds.map(r=>r.id));
  const ids=Array.from(new Set<string>(points.map(p=>p.shift_id).filter(Boolean)));
  const shifts=new Map<string,Row>();
  for(let i=0;i<ids.length;i+=25){
    const {data,error}=await db.from('guard_shifts')
      .select('id,operator_id,objective_id,checkin_time,checkout_time').in('id',ids.slice(i,i+25));
    if(error)throw error;
    for(const s of data||[])shifts.set(s.id,s);
  }
  return rounds.map(r=>({...r,review:classifyRound(r,points.filter(p=>p.round_id===r.id),shifts)}));
}
