import {matchesBookAccount} from '@/lib/book-identity';
import { createServiceClient } from '@/lib/supabase-server';
import { books, Read, Source, uuid, validRead, windowRows } from '@/lib/book-feed';

const reply = (body:unknown,status=200) => Response.json(body,{
  status, headers:{'Cache-Control':'private, no-store'}
});
const deny = () => reply({error:'Sin permiso para este libro.'},403);
const columns='id,created_at,entry_type,operator_id,objective_id,content,latitude,longitude';
type Client = ReturnType<typeof createServiceClient>;

async function readTable(db:Client, source:Source, f:Read, size:number) {
  if (f.event && f.event.source!==source) return [];
  const extra=source==='incidents' ? '' : ',resource_id,urgency'+(f.report?'':',image_url,audio_url');
  let q=db.from(source).select(columns+extra)
    .order('created_at',{ascending:false}).order('id',{ascending:false}).limit(size+1);
  if (f.event) q=q.eq('id',f.event.id);
  if (f.objective) q=q.eq('objective_id',f.objective);
  if (f.type) q=q.eq('entry_type',f.type);
  if (f.from) q=q.gte('created_at',f.from+'T00:00:00-03:00');
  if (f.to) q=q.lt('created_at',new Date(Date.parse(f.to+'T00:00:00-03:00')+86400000).toISOString());
  if (f.cursor) {
    const {time,id}=f.cursor;
    q=q.or('created_at.lt.'+time+',and(created_at.eq.'+time+',id.lt.'+id+')');
  }
  const {data,error}=await q;
  if (error || !data) throw Error('Lectura incompleta');
  return data.map(r=>({...r as any,source}));
}
async function labels(db:Client, table:string, fields:string, ids:string[]) {
  const unique=[...new Set(ids.filter(uuid))];
  if (!unique.length) return {};
  const {data,error}=await db.from(table).select(fields).in('id',unique);
  if (error || !data) throw Error('Referencias incompletas');
  return Object.fromEntries(data.map((r:any)=>[r.id,r]));
}

// Read only. Keep search text out of URL logs. Never accept a role from the caller.
export async function POST(req:Request) {
  const token=req.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return reply({error:'Se requiere una sesión verificada.'},401);
  const f:Read=await req.json().catch(()=>null);
  if (!validRead(f)) return reply({error:'Revisá las fechas o los filtros.'},400);
  try {
    const db=createServiceClient();
    const {data:{user},error}=await db.auth.getUser(token);
    if (error || !user?.id || !user.email_confirmed_at || !user.email) return deny();
    const actor=await db.from('resources').select('id,assigned_to,email,role,status,current_objective_id')
      .eq('assigned_to',user.id).maybeSingle();
    if (actor.error || !actor.data || !uuid(actor.data.id) || !matchesBookAccount(user,actor.data)) return deny();
    const manager=actor.data.role?.toLowerCase()==='gerente';
    if (!manager && (f.catalog || f.report || !f.objective || f.objective!==actor.data.current_objective_id)) return deny();
    if (f.catalog) {
      const {data,error,count}=await db.from('objectives').select('id,name',{count:'exact'}).order('name');
      if (error || !data || data.length!==count) throw Error('Catálogo incompleto');
      return reply({objectives:data});
    }
    const size=f.report?100:30;
    const sources=await Promise.all(books.map(s=>readTable(db,s,f,size)));
    const {page,next}=windowRows(sources.flat(),size);
    const [people,sites]=await Promise.all([
      labels(db,'resources','id,name,role',page.map(r=>r.operator_id || r.resource_id)),
      labels(db,'objectives','id,name,address',page.map(r=>r.objective_id))
    ]);
    const term=f.search?.trim().toLowerCase();
    const matches=(r:any)=>!term || [r.content,people[r.operator_id || r.resource_id]?.name,sites[r.objective_id]?.name]
      .some(x=>typeof x==='string' && x.toLowerCase().includes(term));
    const rows=page.filter(matches).map(r=>({...r,resource_id:r.operator_id || r.resource_id}));
    return reply({rows,next,people,sites});
  } catch {
    return reply({error:'Lectura incompleta. Reintentá la consulta.'},503);
  }
}
