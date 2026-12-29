import {createClient} from '@supabase/supabase-js';
import {accountClient,linkedAccount,personalRole} from '@/lib/operator-account';
import {uuid} from '@/lib/book-feed';

const reply=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
const fail=(message:string,status=503)=>reply({success:false,message},status);

export async function POST(request:Request){
  if(process.env.GPS_RECOVERY_ENABLED!=='true') return fail('Recuperación pendiente de habilitación.');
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
    const {shiftId,points}=input||{};
    if(!uuid(shiftId)||!Array.isArray(points)||!points.length||points.length>40||
      new Set(points.map(p=>p?.pointId)).size!==points.length) return fail('Lote inválido.',400);
    const {data:s,error:lookup}=await db.from('guard_shifts')
      .select('operator_id,resource_id,objective_id,checkin_time,checkout_time,status')
      .eq('id',shiftId).in('operator_id',ids).maybeSingle();
    if(lookup) return fail('No se pudo verificar el turno.');
    if(!s || !ids.includes(s.operator_id) || (s.resource_id!=null && s.resource_id!==actor.id) ||
       !s.objective_id || s.status!=='completado') return fail('Verificá el turno cerrado.',409);
    const start=Date.parse(s.checkin_time),end=Date.parse(s.checkout_time);
    if(!(start<=end && end<=Date.now())) return fail('Horario sin confirmar.',409);
    const rows:Array<{point_id:string;shift_id:string;objective_id:string;operator_id:string;
      account_id:string;latitude:number;longitude:number;accuracy:number;captured_at:string;source:string}>=[];
    for(const p of points){
      if(!uuid(p?.pointId)||!ids.includes(p.operator_id)||p.objective_id!==s.objective_id||
        !Number.isSafeInteger(p.timestamp)||p.timestamp<start||p.timestamp>end||
        !Number.isFinite(p.latitude)||Math.abs(p.latitude)>90||
        !Number.isFinite(p.longitude)||Math.abs(p.longitude)>180||(!p.latitude&&!p.longitude)||
        !Number.isFinite(p.accuracy)||p.accuracy<=0||
        !['pending','legacy_unconfirmed'].includes(p.source)) continue;
      rows.push({point_id:p.pointId,shift_id:shiftId,objective_id:s.objective_id,operator_id:actor.id,
        account_id:user.id,latitude:p.latitude,longitude:p.longitude,accuracy:p.accuracy,
        captured_at:new Date(p.timestamp).toISOString(),source:p.source});
    }
    if(!rows.length) return fail('Puntos para revisar con supervisión.',422);
    const url=process.env.NEXT_PUBLIC_SUPABASE_URL,key=process.env.SUPABASE_SERVICE_ROLE_KEY;
    if(!url||!key) return fail('Recuperación sin configurar.');
    // El cliente privilegiado solo accede a la bandeja separada tras verificar titularidad.
    const archive=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
    const saved=await archive.from('gps_recovery').upsert(rows,{ignoreDuplicates:true});
    if(saved.error) return fail('No se confirmó el lote.');
    const check=await archive.from('gps_recovery')
      .select('point_id,latitude,longitude,accuracy,captured_at,received_at,source')
      .eq('shift_id',shiftId).eq('account_id',user.id).eq('operator_id',actor.id)
      .eq('objective_id',s.objective_id).in('point_id',rows.map(r=>r.point_id));
    if(check.error||!check.data) return fail('Falta verificar la recepción.');
    const receipts=rows.flatMap(r=>{
      const hit=check.data.find(h=>h.point_id===r.point_id && h.latitude===r.latitude &&
        h.longitude===r.longitude && h.accuracy===r.accuracy && h.source===r.source &&
        Date.parse(h.captured_at)===Date.parse(r.captured_at) && Number.isFinite(Date.parse(h.received_at)));
      return hit?[{pointId:r.point_id,receivedAt:hit.received_at}]:[];
    });
    return reply({shiftId,receipts});
  } catch {return fail('No se confirmó la recuperación.');}
}
