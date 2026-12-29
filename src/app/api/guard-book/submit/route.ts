import {createClient} from '@supabase/supabase-js';
import {deliver} from '@/lib/book-delivery';
import {uuid} from '@/lib/book-feed';

const reply=(body:unknown,status:number)=>Response.json(body,{
  status,headers:{'Cache-Control':'private, no-store'}
});
const denied=()=>reply({error:'Revisá tu cuenta y el objetivo asignado.'},403);
const unavailable=()=>reply({error:'No se pudo confirmar el envío.'},503);
const fields='id,created_at,objective_id,operator_id,resource_id,content,entry_type,urgency';

export async function POST(req:Request){
  const token=req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if(!token) return reply({error:'Ingresá con tu cuenta personal.'},401);
  const draft=await req.json().catch(()=>null);
  if(!draft || !uuid(draft.id) || !uuid(draft.objective_id) ||
     !['novedad','incidente','emergencia','ronda'].includes(draft.entry_type) ||
     typeof draft.content!=='string' || !draft.content.trim() ||
     Object.keys(draft).some(k=>!['id','objective_id','entry_type','content'].includes(k)))
    return reply({error:'Datos de la novedad inválidos.'},400);

  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!url || !key) return unavailable();
  try {
    // Usar el permiso del usuario para leer y escribir. Sin clave de servicio.
    const db=createClient(url,key,{
      auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
      global:{headers:{Authorization:'Bearer '+token}}
    });
    const {data:{user},error}=await db.auth.getUser(token);
    if(error || !user?.id || !user.email_confirmed_at || !user.email) return denied();
    const {data:actor,error:lookup}=await db.from('resources')
      .select('id,assigned_to,email,status,current_objective_id')
      .eq('assigned_to',user.id).maybeSingle();
    if(lookup || !actor || !uuid(actor.id) || actor.assigned_to!==user.id ||
       actor.email?.trim().toLowerCase()!==user.email.trim().toLowerCase() ||
       !['active','activo','disponible'].includes(actor.status) ||
       actor.current_objective_id!==draft.objective_id) return denied();

    const entry={
      id:draft.id, objective_id:actor.current_objective_id,
      resource_id:actor.id, operator_id:actor.id,
      entry_type:draft.entry_type,content:draft.content.trim(),
      urgency:draft.entry_type==='emergencia'?'critica':draft.entry_type==='incidente'?'alta':'normal'
    };
    const receipt=await deliver(entry,
      async row=>db.from('guard_book_entries').insert(row).select(fields).single(),
      async row=>db.from('guard_book_entries').select(fields)
        .eq('id',row.id).eq('objective_id',row.objective_id)
        .eq('operator_id',actor.id).maybeSingle()
    );
    return reply(receipt,200);
  } catch {return unavailable()}
}
