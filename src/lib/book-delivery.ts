export type Entry = {
  id:string; created_at:string; objective_id:string; resource_id:string;
  operator_id:string; entry_type:string; content:string; urgency:string;
};

type Receipt = {data:Entry|null; error:unknown};
export async function deliver(
  entry:Entry,
  insert:(row:Entry)=>Promise<{error:{code?:string}|null}>,
  receipt:(row:Entry)=>Promise<Receipt>
){
  const {error}=await insert(entry);
  if(!error) return;
  if(error.code!=='23505') throw Error('No se confirmó el envío.');
  // Un conflicto por sí solo no acredita que se haya guardado este envío.
  const {data,error:readError}=await receipt(entry);
  if(readError || !data || data.id!==entry.id ||
     data.objective_id!==entry.objective_id || data.operator_id!==entry.operator_id ||
     data.resource_id!==entry.resource_id || data.entry_type!==entry.entry_type ||
     data.content!==entry.content || data.urgency!==entry.urgency ||
     Date.parse(data.created_at)!==Date.parse(entry.created_at)){
    throw Error('No se pudo verificar la novedad original.');
  }
}
