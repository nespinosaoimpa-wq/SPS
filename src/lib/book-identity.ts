type Account={id:string;email?:string;email_confirmed_at?:string};
type Resource={
  assigned_to:string|null;email:string|null;status:string|null;
};

// Exigir la misma cuenta vinculada en lectura, exportación y escritura.
// El llamador también verifica el ID del recurso y el objetivo de la operación.
export function matchesBookAccount(user:Account, resource:Resource){
  const email=user.email?.trim().toLowerCase();
  return !!user.id && !!user.email_confirmed_at && !!email &&
    resource.assigned_to===user.id && resource.email?.trim().toLowerCase()===email &&
    ['active','activo','disponible'].includes(resource.status ?? '');
}
