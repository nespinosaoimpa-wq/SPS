import {accountClient,linkedAccount} from '@/lib/operator-account';

const reply=(body:unknown,status:number)=>Response.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
const denied=()=>reply({error:'Revisá tus credenciales personales, el perfil elegido y el vínculo con tu legajo.'},401);

export async function POST(request:Request){
  const form=await request.json().catch(()=>null);
  if(typeof form?.email!=='string'||typeof form.password!=='string'||!form.password) return denied();
  try {
    const db=accountClient();
    const {data,error}=await db.auth.signInWithPassword({
      email:form.email.trim().toLowerCase(),password:form.password
    });
    if(error||!data.session||!data.user) return denied();
    let accepted=false;
    try {
      const actor=await linkedAccount(db,data.user);
      const job=actor?.role?.trim().toLowerCase();
      const role=job==='gerente'?'gerente':
        ['guardia','vigilador','operador','vigilante','vigilador / encargado'].includes(job)?'operador':null;
      // Solo después de autenticar la cuenta se explica el problema de vinculación.
      if(!role) return reply({
        error:'La cuenta se verificó. Pedí a gerencia que revise el vínculo y el rol de tu legajo. Conservá tu contraseña.'
      },403);
      if(form.role && form.role!==role) return denied();
      const {access_token,refresh_token}=data.session;
      const response=reply({user:{id:data.user.id,email:data.user.email,name:actor.name,role},
        session:{access_token,refresh_token}},200);
      accepted=true;
      return response;
    } finally {
      if(!accepted) await db.auth.signOut({scope:'local'});
    }
  } catch {
    return reply({error:'No se pudo verificar el ingreso. Reintentá en unos instantes.'},503);
  }
}
