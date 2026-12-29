import {shiftTime} from '@/lib/shift-time';
import {usableFix} from '@/lib/checkin-location';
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
    const actor=await linkedAccount(db,user);
    if(!actor || personalRole(actor)!=='operador') return fail('Verificá tu legajo.',403);
    const ids=[actor.id,user.id];
    const id=input?.shift_id;
    if(!uuid(id)) return fail('Falta el turno.',400);
    const fields='id,operator_id,resource_id,objective_id,status,checkin_time,checkout_time,duration_minutes,overtime_minutes';
    const {data:s,error:lookup}=await db.from('guard_shifts').select(fields)
      .eq('id',id).in('operator_id',ids).maybeSingle();
    if(lookup) return fail('No se pudo verificar el turno.');
    if(!s || !ids.includes(s.operator_id) || (s.resource_id!=null&&!ids.includes(s.resource_id)))
      return fail('El turno no coincide con tu cuenta.',403);
    if(s.status==='completado' && s.checkout_time)
      return reply({shift:s,warning:'El turno ya estaba cerrado. Verificá el relevo con supervisión.'});
    const now=Date.now(),start=Date.parse(s.checkin_time);
    if(!['activo','active'].includes(s.status)||s.checkout_time||!Number.isFinite(start)||start>now||
      !s.objective_id||s.objective_id!==actor.current_objective_id||
      (actor.current_shift_id && actor.current_shift_id!==id))
      return fail('Consultá con supervisión para revisar el turno.',409);
    const inventory=await db.from('resource_inventory').select('id',{count:'exact'})
      .eq('objective_id',s.objective_id).neq('status','baja');
    const items=input.items;
    if(inventory.error||!inventory.data||inventory.data.length!==inventory.count||
      !Array.isArray(items)||items.length!==inventory.count||
      new Set(items.map(i=>i?.item_id)).size!==items.length||
      items.some(i=>!inventory.data.some(row=>row.id===i?.item_id)||
        !['operativo','roto','faltante'].includes(i.condition)||typeof i.name!=='string'))
      return fail('Actualizá y verificá el inventario antes de cerrar.',409);
    const events=await db.from('geofencing_incidents').select('exit_at,return_at',{count:'exact'}).eq('shift_id',id);
    if(events.error||!events.data||events.count!==events.data.length)
      return fail('No se pudieron verificar las salidas. Reintentá el cierre.');
    const {netMins:durationMinutes,netHours}=shiftTime(start,now,events.data);
    const overtimeMinutes=Math.max(0,durationMinutes-480);
    const stamp=new Date(now).toISOString();
    const fix=usableFix(input,150,now)?input:null;
    const latitude=fix?.latitude??null,longitude=fix?.longitude??null;
    let update=db.from('guard_shifts').update({
      checkout_time:stamp,checkout_latitude:latitude,checkout_longitude:longitude,
      status:'completado',duration_minutes:durationMinutes,overtime_minutes:overtimeMinutes,total_hours:netHours
    }).eq('id',id).eq('operator_id',s.operator_id).eq('objective_id',s.objective_id)
      .eq('status',s.status).is('checkout_time',null);
    update=s.resource_id==null?update.is('resource_id',null):update.eq('resource_id',s.resource_id);
    const {data:shift,error:save}=await update.select(fields).maybeSingle();
    if(save||!shift) return fail('No se confirmó el cierre. Verificá el estado del turno.',409);

    const pending:string[]=[];
    if(items.length){
      try {
        const report=await db.from('inventory_handoffs').insert({
          shift_id:id,objective_id:s.objective_id,resource_id:actor.id,items
        });
        if(report.error) throw Error();
        for(const status of ['operativo','roto','faltante']){
          const group=items.filter(i=>i.condition===status);
          if(!group.length) continue;
          const result=await db.from('resource_inventory').update({status,updated_at:stamp})
            .eq('objective_id',s.objective_id).neq('status','baja').in('id',group.map(i=>i.item_id)).select('id');
          if(result.error||result.data?.length!==group.length) pending.push('estado de elementos');
        }
      } catch { pending.push('inventario'); }
      const alerts=items.filter(i=>i.condition!=='operativo').map(i=>({
        objective_id:s.objective_id,operator_id:actor.id,resource_id:actor.id,entry_type:'incidente',
        content:'ALERTA INVENTARIO — '+i.name+' reportado como '+i.condition,urgency:'alta'
      }));
      if(alerts.length){
        try {
          if((await db.from('guard_book_entries').insert(alerts)).error) pending.push('alertas');
        } catch { pending.push('alertas'); }
      }
    }
    try {
      const resource=await db.from('resources').update({status:'disponible',current_shift_id:null,
        latitude:null,longitude:null}).eq('id',actor.id).eq('assigned_to',user.id)
        .eq('current_shift_id',id).select('id').single();
      if(resource.error||!resource.data) pending.push('legajo');
    } catch { pending.push('legajo'); }
    try {
      const note=typeof input.notes==='string'?input.notes.trim():'';
      const log=await db.from('guard_book_entries').insert({
        objective_id:s.objective_id,operator_id:actor.id,resource_id:actor.id,entry_type:'fichaje',
        content:'CIERRE DE TURNO — Duración: '+Math.floor(durationMinutes/60)+'h '+durationMinutes%60+'m'+
          (overtimeMinutes?' (extra: '+overtimeMinutes+' min)':'')+(note?'\nRELEVO — '+note:''),
        latitude,longitude,urgency:'normal'
      });
      if(log.error) pending.push('libro');
    } catch { pending.push('libro'); }
    try {
      const points=await db.from('gps_tracking').select('longitude,latitude,accuracy_meters,recorded_at',{count:'exact'})
        .eq('operator_id',actor.id).eq('objective_id',s.objective_id)
        .gte('recorded_at',s.checkin_time).lte('recorded_at',stamp).order('recorded_at');
      if(points.error||!points.data?.length||points.count!==points.data.length) throw Error();
      const history=await db.from('gps_history').insert(points.data.map(p=>({
        shift_id:id,operator_id:actor.id,location:'POINT('+p.longitude+' '+p.latitude+')',
        accuracy:p.accuracy_meters,recorded_at:p.recorded_at
      })));
      if(history.error || points.data.length<2 ||
         (await db.rpc('consolidate_patrol_route',{p_shift_id:id})).error) throw Error();
    } catch { pending.push('recorrido'); }
    return reply({shift,durationMinutes,overtimeMinutes,pending,warning:pending.length?
      'Turno cerrado. Avisá a supervisión para revisar '+pending.join(', ')+'. No repitas el cierre.':null});
  } catch {
    return fail('No se pudo confirmar la salida. Revisá la conexión y el turno.');
  }
}
