type Identity = {id?: string, email?: string};
type Tokens = {access_token: string, refresh_token: string};
type Client = {
  setSession: (tokens: Tokens) => Promise<{data:{user: Identity|null},error:unknown}>,
  signOut: (options:{scope:'local'}) => Promise<unknown>
};

export function sameAccount(a?: Identity|null,b?: Identity|null) {
  return !!a?.id && !!a.email?.trim() && a.id===b?.id &&
    a.email.trim().toLowerCase()===b.email?.trim().toLowerCase();
}

// El PIN histórico solo devuelve un marcador local. Nunca elevarlo a sesión.
export async function restoreLogin(auth: Client, user: Identity, tokens?: Partial<Tokens>|null) {
  if (!tokens?.refresh_token && (!tokens?.access_token || tokens.access_token.startsWith('demo-token'))) return false;
  const fail = new Error('No se pudo verificar la cuenta. Volvé a ingresar.');
  if (!tokens.access_token || !tokens.refresh_token || tokens.access_token.startsWith('demo-token')) throw fail;
  try {
    const {data,error}=await auth.setSession({access_token:tokens.access_token,refresh_token:tokens.refresh_token});
    if (!error && sameAccount(user,data.user)) return true;
  } catch {}
  await auth.signOut({scope:'local'});
  throw fail;
}
