export type Draft = {
  id:string; objective_id:string; entry_type:string; content:string;
};
export type Entry = Draft & {resource_id:string; operator_id:string; urgency:string};
type Receipt = {data:(Entry & {created_at:string})|null; error:{code?:string}|null};

export async function deliver(entry:Entry,
  insert:(row:Entry)=>Promise<Receipt>,
  receipt:(row:Entry)=>Promise<Receipt>
){
  const result=await insert(entry);
  // La hora la asigna la base al insertar. En un reintento se recupera la original.
  const {data,error}=result.error?.code==='23505' ? await receipt(entry) : result;
  if(error || !data || data.id!==entry.id ||
     data.objective_id!==entry.objective_id || data.operator_id!==entry.operator_id ||
     data.resource_id!==entry.resource_id || data.entry_type!==entry.entry_type ||
     data.content!==entry.content || data.urgency!==entry.urgency ||
     typeof data.created_at!=='string' || !Number.isFinite(Date.parse(data.created_at))){
    throw Error('No se pudo verificar la novedad original.');
  }
  return {id:data.id,created_at:data.created_at,resource_id:data.resource_id};
}
