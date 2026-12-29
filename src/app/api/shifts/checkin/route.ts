import {accountClient,linkedAccount,personalRole} from '@/lib/operator-account';
import {checkPosition} from '@/lib/checkin-location';
import {uuid} from '@/lib/book-feed';

const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
const fail=(message:string,status=503)=>reply({message},status);
const fields='id,operator_id,resource_id,objective_id,checkin_time,checkin_within_geofence';

export async function POST(request:Request){
  const token=request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if(!token) return fail('Ingresá con tu cuenta personal.',401);
  const input=await request.json().catch(()=>null);
  if(!uuid(input?.objective_id) || !uuid(input?.attemptId))
    return fail('Revisá los datos del fichaje.',400);
  try {
    const db=accountClient(token);
    const {data:{user},error}=await db.auth.getUser(token);
    if(error || !user) return fail('No se pudo verificar la sesión.',401);
    const actor=await linkedAccount(db,user);
    if(!actor || personalRole(actor)!=='operador' || actor.current_objective_id!==input.objective_id)
      return fail('El objetivo no coincide con tu legajo. Consultá con gerencia.',403);
    const objective_id=actor.current_objective_id;
    const {data:site,error:siteError}=await db.from('objectives')
      .select('latitude,longitude,geofence_radius_meters').eq('id',objective_id).maybeSingle();
    if(siteError || !site) return fail('No se pudo verificar la geocerca.');
    const result=checkPosition(input,site);
    if(result.status==='configuration') return fail('Gerencia debe revisar la ubicación y el radio del objetivo.',409);
    if(result.status==='retry') return fail('Necesitamos una ubicación reciente y más precisa. Verificá el GPS y la hora del teléfono.',422);
    if(result.status==='outside') return reply({
      error:'FUERA DE RANGO',message:'Estás a '+Math.ceil(result.distance)+' m del centro. Radio permitido de '+result.radius+' m.',
      targetRadius:result.radius,isWithinGeofence:false
    },403);
    const meta={resource_id:actor.id,objectiveLocation:{lat:site.latitude,lng:site.longitude},geofenceRadius:result.radius};
    const {data:open,error:lookup}=await db.from('guard_shifts').select(fields)
      .in('operator_id',[actor.id,user.id]).in('status',['activo','active']).is('checkout_time',null).limit(2);
    if(lookup || !open) return fail('No se pudo comprobar el turno anterior.');
    if(open.length){
      const previous=open[0];
      if(open.length!==1 || previous.objective_id!==objective_id ||
        (previous.resource_id && ![actor.id,user.id].includes(previous.resource_id)) ||
        !previous.checkin_time || !Number.isFinite(Date.parse(previous.checkin_time)))
        return fail('Hay un turno pendiente de revisión. Consultá con supervisión.',409);
      return reply({...meta,shift:previous,isWithinGeofence:previous.checkin_within_geofence,
        warning:'Se recuperó tu turno abierto. No se registró otra entrada.'});
    }
    const {latitude,longitude}=input;
    const stamp=new Date().toISOString();
    const {data:shift,error:creation}=await db.from('guard_shifts').insert({
      id:input.attemptId,operator_id:actor.id,resource_id:actor.id,objective_id,
      checkin_time:stamp,checkin_latitude:latitude,checkin_longitude:longitude,
      status:'activo',checkin_within_geofence:true
    }).select(fields).single();
    if(creation || !shift) return fail('No se confirmó la entrada. Verificá el turno antes de reintentar.');
    // No duplicar la entrada si falla una escritura secundaria.
    const writes=await Promise.allSettled([
      db.from('resources').update({latitude,longitude,status:'activo',current_shift_id:shift.id,last_gps_update:stamp})
        .eq('id',actor.id).eq('assigned_to',user.id).eq('current_objective_id',objective_id).select('id').single(),
      db.from('guard_book_entries').insert({
        objective_id,operator_id:actor.id,resource_id:actor.id,entry_type:'fichaje',
        content:'INICIO DE TURNO — Entrada registrada dentro de la geocerca.',
        latitude,longitude,urgency:'normal'
      })
    ]);
    const incomplete=writes.some(r=>r.status==='rejected'||r.value.error);
    return reply({...meta,shift,isWithinGeofence:true,warning:incomplete?
      'Entrada registrada. Avisá a supervisión para verificar el legajo y el libro. No repitas el fichaje.':null});
  } catch {
    return fail('No se pudo confirmar el fichaje. Revisá la conexión y el turno.');
  }
}
