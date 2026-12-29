import {createHash} from 'node:crypto';
import {createServiceClient} from '@/lib/supabase-server';

export const maxDuration=10;
const reply=(status:number,data:object={})=>Response.json({success:status===200,...data},
  {status,headers:{'Cache-Control':'private, no-store'}});

// La misma lectura conserva su identidad aunque el teléfono pierda la respuesta.
function pointKey(shift:string,operator:string,time:number,lat:number,lng:number){
  const hex=createHash('sha256').update(JSON.stringify([shift,operator,time,lat,lng])).digest('hex');
  return [hex.slice(0,8),hex.slice(8,12),'8'+hex.slice(13,16),'a'+hex.slice(17,20),hex.slice(20,32)].join('-');
}

export async function POST(request:Request){
  const input=await request.json().catch(()=>null);
  const {shiftData,latitude,longitude,accuracy,timestamp,objective_id,speed,heading,networkQuality}=input||{};
  const id=shiftData?.id,operator=shiftData?.operator_id;
  const now=Date.now();
  if(typeof id!=='string'||!/^([\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12})$/i.test(id)||
    typeof operator!=='string'||!operator||!Number.isFinite(latitude)||Math.abs(latitude)>90||
    !Number.isFinite(longitude)||Math.abs(longitude)>180||(!latitude&&!longitude)||
    !Number.isFinite(accuracy)||accuracy<=0||!Number.isFinite(timestamp)||timestamp>now+5000)
    return reply(400);
  try {
    const db=createServiceClient();
    const {data:s,error}=await db.from('guard_shifts')
      .select('id,operator_id,resource_id,objective_id,checkin_time').eq('id',id)
      .eq('operator_id',operator).in('status',['activo','active']).is('checkout_time',null).maybeSingle();
    if(error) return reply(503);
    if(!s||!s.objective_id||(s.resource_id&&s.resource_id!==operator)||
      (objective_id&&s.objective_id!==objective_id)||!(timestamp>=Date.parse(s.checkin_time))) return reply(409);
    const {data:r,error:lookup}=await db.from('resources').select('id,performance_data')
      .eq('id',operator).eq('current_shift_id',id).eq('current_objective_id',s.objective_id)
      .neq('status','baja').maybeSingle();
    if(lookup||!r) return reply(lookup?503:409);
    const captured=Math.trunc(timestamp);
    const recorded_at=new Date(captured).toISOString();
    const pointId=pointKey(s.id,r.id,captured,latitude,longitude);
    const point={id:pointId,operator_id:r.id,latitude,longitude,accuracy_meters:accuracy,
      objective_id:s.objective_id,recorded_at};
    // Se separan los resultados para mantener el mapa aun ante una falla de archivo.
    const save=async()=>{
      const saved=await db.from('gps_tracking').insert(point).select('id').single();
      if(!saved.error) return saved.data?.id===pointId;
      if(saved.error.code!=='23505') return false;
      const prior=await db.from('gps_tracking').select('id').match(point).maybeSingle();
      return !prior.error && prior.data?.id===pointId;
    };
    const updateMap=async()=>{
      if(captured<now-90000) return false;
      const audit=networkQuality && JSON.stringify(networkQuality).length<=1024?
        {performance_data:{...r.performance_data,network_audit:networkQuality}}:{};
      const map=await db.from('resources').update({latitude,longitude,accuracy,
        speed:Number.isFinite(speed)?speed:null,heading:Number.isFinite(heading)?heading:null,
        last_gps_update:recorded_at,...audit}).eq('id',r.id).eq('current_shift_id',s.id)
        .eq('current_objective_id',s.objective_id).neq('status','baja')
        .or('last_gps_update.is.null,last_gps_update.lt.'+recorded_at).select('id').maybeSingle();
      return !map.error && !!map.data;
    };
    const [saved,map]=await Promise.allSettled([save(),updateMap()]);
    if(saved.status!=='fulfilled'||!saved.value) return reply(503);
    return reply(200,{pointId,recorded_at,shiftId:s.id,mapUpdated:map.status==='fulfilled'&&map.value});
  } catch { return reply(503); }
}
