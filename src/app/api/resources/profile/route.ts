import {accountClient,linkedAccount} from '@/lib/operator-account';

export const dynamic='force-dynamic';
const reply=(body:unknown,status:number)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
const denied=()=>reply({error:'No se pudo confirmar el legajo con esta cuenta.'},403);

export async function GET(request:Request){
  const token=request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if(!token) return denied();
  const assignment=new URL(request.url).searchParams.get('view')==='assignment';
  try {
    const db=accountClient(token);
    const {data:{user},error}=await db.auth.getUser(token);
    if(error||!user) return denied();
    const person=await linkedAccount(db,user,!assignment);
    if(!person) return denied();
    const ids=[person.id,user.id];
    const findShifts=(statuses:string[])=>db.from('guard_shifts')
      .select('id,resource_id,operator_id,objective_id,checkin_time,checkout_time,checkin_latitude,checkin_longitude,status')
      .in('operator_id',ids).in('status',statuses).is('checkout_time',null);
    const open=findShifts(['activo','active']);
    if(person.current_shift_id) open.eq('id',person.current_shift_id);
    const {data:active,error:shiftError}=await open.limit(2);
    if(shiftError) throw Error();
    const belongs=(s:any)=>s && ids.includes(s.operator_id) &&
      (!s.resource_id || ids.includes(s.resource_id)) &&
      (!person.current_objective_id || person.current_objective_id===s.objective_id);
    const selected=active?.length===1?active[0]:null;
    const shift=selected && belongs(selected) && selected.checkin_time &&
      Number.isFinite(Date.parse(selected.checkin_time))?selected:null;
    let scheduled:any=null;
    if(!active?.length && !person.current_shift_id){
      const planned=await findShifts(['programado']).limit(2);
      if(planned.error) throw Error();
      if(planned.data?.length===1 && belongs(planned.data[0])) scheduled=planned.data[0];
    }
    const siteId=person.current_objective_id || shift?.objective_id || scheduled?.objective_id;
    let objectives:{id:string;name:string;address:string|null;latitude:number;longitude:number;geofence_radius_meters:number|null}|null=null;
    if(siteId){
      const site=await db.from('objectives')
        .select('id,name,address,latitude,longitude,geofence_radius_meters')
        .eq('id',siteId).maybeSingle();
      if(site.error) throw Error();
      objectives=site.data;
    }
    return reply({id:person.id,name:person.name,email:person.email,status:person.status,
      ...(assignment?{}:{avatar_url:person.avatar_url}),objectives,
      activeShift:shift && objectives?.id===shift.objective_id?shift:null,
      scheduledShift:scheduled && objectives?.id===scheduled.objective_id?scheduled:null},200);
  } catch {
    return reply({error:'No se pudo consultar la asignación.'},503);
  }
}
