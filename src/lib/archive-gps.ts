import type {SupabaseClient} from '@supabase/supabase-js';

export async function archiveGPS(db:SupabaseClient,shift:{
  id:string;operator_id:string;objective_id:string;checkin_time:string
},end:string){
  if(!shift.id||!shift.objective_id||!shift.operator_id||!shift.checkin_time) return 'review';
  const size=500;
  let total=0;
  for(let page=0;page<10;page++){
    const start=page*size;
    const {data,error,count}=await db.from('gps_tracking')
      .select('id,longitude,latitude,accuracy_meters,recorded_at',{count:'exact'})
      .eq('objective_id',shift.objective_id).eq('operator_id',shift.operator_id)
      .gte('recorded_at',shift.checkin_time).lte('recorded_at',end)
      .order('recorded_at').order('id').range(start,start+size-1);
    if(error||!data||count==null||data.length!==Math.min(size,count-start))return 'review';
    if(!count)return 'empty';
    const history=data.map(p=>({
      id:p.id,shift_id:shift.id,operator_id:shift.operator_id,
      location:'SRID=4326;POINT('+p.longitude+' '+p.latitude+')',accuracy:p.accuracy_meters,recorded_at:p.recorded_at
    }));
    const saved=await db.from('gps_history').upsert(history,{onConflict:'id',ignoreDuplicates:true});
    if(saved.error)return 'review';
    total+=history.length;
    if(total===count){
      const verify=await db.from('gps_history').select('id',{count:'exact',head:true}).eq('shift_id',shift.id);
      return !verify.error&&verify.count===total?'stored':'review';
    }
  }
  return 'review';
}
