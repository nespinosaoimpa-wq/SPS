// La consulta del mapa nunca incluye legajos, documentos ni fotos embebidas.
export const MAP_FIELDS = 'id,name,role,status,latitude,longitude,assigned_to,objective_id,profile_id,accuracy,speed,heading,battery_level,last_gps_update,current_shift_id,current_objective_id';

export function photoIds(resources:any[], shifts:any[], selected?:string) {
  const operators = new Set(shifts.map(s=>s.operator_id).filter(Boolean));
  return Array.from(new Set<string>(resources.filter(r=>r.id && (
    r.current_shift_id ||
    (selected && r.current_objective_id===selected) ||
    [r.id,r.assigned_to,r.profile_id].some(id=>id && operators.has(id))
  )).map(r=>r.id))).sort();
}

// Una sola carga simultánea. Si llega otro evento, repetir una vez al terminar.
export function serializeRefresh(load:()=>Promise<void>) {
  let running:Promise<void>|undefined;
  let queued=false;
  return (again=true)=>{
    if(running){ if(again) queued=true; return running; }
    running=Promise.resolve().then(async()=>{
      try { do { queued=false; await load(); } while(queued); }
      finally { running=undefined; }
    });
    return running;
  };
}
