export const maxDuration=10;
import {accountClient,linkedAccount,personalRole} from '@/lib/operator-account';
import {uuid} from '@/lib/book-feed';

const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
const fail=(message:string,status=503)=>reply({success:false,message},status);

export async function POST(request:Request){
  const token=request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if(!token) return fail('Ingresá con tu cuenta personal.',401);
  const input=await request.json().catch(()=>null);
  try {
    const db=accountClient(token);
    const {data:{user},error}=await db.auth.getUser(token);
    if(error || !user) return fail('No se pudo verificar la sesión.',401);
    const actor=await linkedAccount(db,user,false,true);
    if(!actor || personalRole(actor)!=='operador') return fail('Verificá tu legajo.',403);
    const ids=[actor.id,user.id];
    const {shiftData,pointId,latitude,longitude,accuracy,timestamp,speed,heading}=input||{};
    if(!uuid(pointId)||!uuid(shiftData?.id)||!ids.includes(shiftData.operator_id)||
      !Number.isFinite(latitude)||Math.abs(latitude)>90||!Number.isFinite(longitude)||
      Math.abs(longitude)>180||(!latitude&&!longitude)||!Number.isFinite(accuracy)||accuracy<=0||
      !Number.isFinite(timestamp)||timestamp>Date.now()+5000) return fail('Lectura inválida.',400);
    const {data:s,error:lookup}=await db.from('guard_shifts')
      .select('operator_id,resource_id,objective_id,checkin_time').eq('id',shiftData.id)
      .in('operator_id',ids).in('status',['activo','active']).is('checkout_time',null).maybeSingle();
    if(lookup) return fail('No se pudo verificar el turno.');
    if(!s || !ids.includes(s.operator_id) || (s.resource_id!=null&&!ids.includes(s.resource_id)) ||
      !s.objective_id || s.objective_id!==actor.current_objective_id ||
      (input.objective_id && s.objective_id!==input.objective_id) ||
      (actor.current_shift_id && actor.current_shift_id!==shiftData.id) ||
      !(timestamp>=Date.parse(s.checkin_time))) return fail('Revisá el turno y la hora.',409);
    const recorded_at=new Date(timestamp).toISOString();
    const row={id:pointId,operator_id:actor.id,objective_id:s.objective_id,
      latitude,longitude,accuracy_meters:accuracy,recorded_at};
    const saved=await db.from('gps_tracking').insert(row);
    if(saved.error){
      if(saved.error.code!=='23505') return fail('Punto pendiente.');
      const prior=await db.from('gps_tracking').select('id').eq('id',pointId)
        .eq('operator_id',actor.id).eq('objective_id',s.objective_id)
        .eq('recorded_at',recorded_at).eq('latitude',latitude).eq('longitude',longitude)
        .eq('accuracy_meters',accuracy).maybeSingle();
      if(prior.error||!prior.data) return fail('Punto sin confirmar.',409);
    }
    // Una lectura atrasada no debe desplazar la posición actual del mapa.
    let mapUpdated=false;
    if(timestamp>=Date.now()-90000){
      try {
        const quality=input.networkQuality;
        const audit=quality && typeof quality.online_status==='string' && JSON.stringify(quality).length<=1024
          ? {performance_data:{...actor.performance_data,network_audit:quality}}:{};
        const map=await db.from('resources').update({...audit,latitude,longitude,accuracy,
          speed:Number.isFinite(speed)?speed:null,heading:Number.isFinite(heading)?heading:null,
          last_gps_update:recorded_at}).eq('id',actor.id).eq('assigned_to',user.id)
          .eq('current_shift_id',shiftData.id).eq('current_objective_id',s.objective_id)
          .or('last_gps_update.is.null,last_gps_update.lt.'+recorded_at).select('id').maybeSingle();
        mapUpdated=!!map.data&&!map.error;
      } catch { /* el punto ya fue guardado */ }
    }
    return reply({success:true,pointId,recorded_at,mapUpdated});
  } catch { return fail('Punto pendiente.'); }
}
