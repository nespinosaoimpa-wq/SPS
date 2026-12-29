import { supabase } from './supabase';

export interface OperatorProfile {
  resource_id: string;
  name: string;
  email: string | null;
  avatar_url: string | null;
  status: string;
  activeShift?: {id:string; operator_id:string;objective_id:string;checkin_time:string;
    checkin_latitude:number;checkin_longitude:number} | null;
  scheduledShift?: {id:string;objective_id:string;checkin_time:string} | null;
  assignedObjective: {
    id: string;
    name: string;
    address: string | null;
    latitude: number;
    longitude: number;
    geofence_radius: number;
    geofence_radius_meters?: number;
  } | null;
}

// Compartir solo solicitudes simultáneas de la misma sesión y vista.
const pending=new Map<string,Promise<OperatorProfile|null>>();
export async function resolveOperatorProfileDirect(
  userId:string,userEmail?:string|null,assignmentOnly=false
):Promise<OperatorProfile|null>{
  const {data:{session}}=await supabase.auth.getSession();
  if(!session?.access_token || session.user.id!==userId ||
    !userEmail || session.user.email?.trim().toLowerCase()!==userEmail.trim().toLowerCase()) return null;
  const key=session.access_token+'|'+(assignmentOnly?'assignment':'profile');
  const prior=pending.get(key);
  if(prior) return prior;
  const load=async()=>{
    const response=await fetch('/api/resources/profile'+(assignmentOnly?'?view=assignment':''),{
      headers:{Authorization:'Bearer '+session.access_token},cache:'no-store'
    });
    if(response.status===401||response.status===403) return null;
    if(!response.ok) throw Error('No se pudo confirmar el perfil');
    const p=await response.json();
    const {data:{session:current}}=await supabase.auth.getSession();
    if(current?.user.id!==userId || current.access_token!==session.access_token ||
       p.email?.trim().toLowerCase()!==userEmail.trim().toLowerCase()) return null;
    const o=p.objectives;
    return {resource_id:p.id,name:p.name,email:p.email,status:p.status,
      avatar_url:assignmentOnly?null:p.avatar_url||null,
      activeShift:p.activeShift,scheduledShift:p.scheduledShift,
      assignedObjective:o?{...o,latitude:Number(o.latitude),longitude:Number(o.longitude),
        geofence_radius:Number(o.geofence_radius_meters||150)}:null};
  };
  const result=load();
  pending.set(key,result);
  try{return await result}finally{pending.delete(key)}
}
