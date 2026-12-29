import {createClient} from '@supabase/supabase-js';
import {matchesBookAccount} from './book-identity';

export function accountClient(token?:string){
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if(!url || !key) throw Error('Configuración incompleta');
  return createClient(url,key,{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
    ...(token?{global:{headers:{Authorization:'Bearer '+token}}}:{})
  });
}

export async function linkedAccount(db:ReturnType<typeof accountClient>,
  user:{id:string;email?:string;email_confirmed_at?:string},photo=false,network=false){
  if(!user?.id || !user.email_confirmed_at || !user.email) return null;
  const fields='id,name,email,assigned_to,status,role,current_objective_id,current_shift_id'+(network?',performance_data':'');
  const {data,error}=await db.from('resources').select(photo?fields+',avatar_url':fields)
    .eq('assigned_to',user.id).limit(2);
  if(error) throw Error('No se pudo verificar el vínculo');
  const resource=data?.length===1 ? data[0] as any : null;
  return resource?.id && matchesBookAccount(user,resource)?resource:null;
}

export function personalRole(actor:{role?:string}|null){
  const job=actor?.role?.trim().toLowerCase();
  if(job==='gerente') return 'gerente';
  if(job && ['guardia','vigilador','operador','vigilante','vigilador / encargado'].includes(job)) return 'operador';
  return null;
}

export async function sessionRole(db:ReturnType<typeof accountClient>,
  user:{id:string;email?:string;email_confirmed_at?:string}){
  if(!user?.email_confirmed_at || !user.email || !user.id) return null;
  const {data,error}=await db.from('resources').select('id,email,assigned_to,status,role')
    .eq('assigned_to',user.id).limit(2);
  if(error) throw Error('No se pudo verificar el perfil');
  if(data?.length){
    const resource=data[0];
    return data.length===1 && resource.id && matchesBookAccount(user,resource)
      ? personalRole(resource) : null;
  }
  // El portal de cliente tiene un perfil propio. No admite permisos de personal.
  const client=await db.from('users').select('role').eq('id',user.id).maybeSingle();
  return !client.error && client.data?.role==='cliente'?'cliente':null;
}
