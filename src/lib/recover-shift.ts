import type { SupabaseClient } from '@supabase/supabase-js';

// Consultar sólo el turno del operador actual. Los IDs de recursos son texto.
export async function recoverShift(db:SupabaseClient,user:{id?:string;email?:string|null}) {
  const id = String(user.id || '').trim();
  const email = user.email?.trim().toLowerCase();
  if (!id && !email) return null;
  const ids = new Set<string>();
  if (id) ids.add(id);
  if (email) ids.add(email);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
  if (uuid) {
    const {data,error} = await db.from('resources').select('id')
      .or('assigned_to.eq.'+id+',profile_id.eq.'+id);
    if (error) throw error;
    for (const r of data || []) if (r.id) ids.add(r.id);
  }
  if (email) {
    const {data,error} = await db.from('resources').select('id').eq('email',email);
    if (error) throw error;
    for (const r of data || []) if (r.id) ids.add(r.id);
  }
  const {data,error} = await db.from('guard_shifts')
    .select('id,operator_id,objective_id,checkin_time,checkin_latitude,checkin_longitude,objectives:objective_id(latitude,longitude,geofence_radius_meters,name)')
    .in('operator_id',Array.from(ids)).is('checkout_time',null)
    .in('status',['activo','active']).order('checkin_time',{ascending:false}).limit(1).maybeSingle();
  if (error) throw error;
  if (!data || !ids.has(data.operator_id) || !Number.isFinite(Date.parse(data.checkin_time))) return null;
  const site = Array.isArray(data.objectives) ? data.objectives[0] : data.objectives;
  const startTime = new Date(data.checkin_time);
  return {id:data.id, data:{
    time:startTime,startTime,operator_id:data.operator_id,objective_id:data.objective_id,
    location:{lat:data.checkin_latitude,lng:data.checkin_longitude},
    objectiveLocation:site?.latitude != null && site.longitude != null
      ? {lat:Number(site.latitude),lng:Number(site.longitude)} : undefined,
    geofenceRadius:site?.geofence_radius_meters,objective_name:site?.name
  }};
}
