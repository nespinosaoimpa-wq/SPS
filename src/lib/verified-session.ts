export type Identity={id:string;email?:string};
export function ownsShift(person:Identity|null,data?:{user_id?:string;operator_email?:string}){
  return !!person?.id && !!person.email?.trim() && person.id===data?.user_id &&
    person.email.trim().toLowerCase()===data?.operator_email?.trim().toLowerCase();
}

// Una respuesta tardía nunca debe restaurar la cuenta de un turno anterior.
export function latestOnly(){
  let version=0;
  return {
    begin(){const id=++version;return ()=>version===id},
    cancel(){version++}
  };
}
