const {test}=require('node:test');
const assert=require('node:assert/strict');
const {NextRequest,NextResponse}=require('next/server');
const {compile,id}=require('./fixtures/libro-704.cjs');
const {ownsShift,latestOnly}=compile('src/lib/verified-session.ts');
const actor=compile('src/lib/operator-account.ts',{
  '@supabase/supabase-js':{createClient:()=>assert.fail('cliente real')},
  './book-identity':compile('src/lib/book-identity.ts')
});
const person={id:id(1),email:'guard@example.invalid',email_confirmed_at:'ok',user_metadata:{role:'gerente'}};
const resource={id:id(2),assigned_to:person.id,email:person.email,status:'activo',role:'Vigilador / Encargado'};
function app(rows=[resource],user=person,clientRole=null){
  let closed=0;
  const db={
    auth:{
      getUser:async()=>({data:{user}}),
      exchangeCodeForSession:async()=>({data:{user}}),
      signOut:async()=>{closed++}
    },
    from(table){
      const q={select:()=>q,eq:()=>q,limit:async()=>({data:rows}),
        maybeSingle:async()=>({data:table==='users'?{role:clientRole}:null})};
      return q;
    }
  };
  const deps={'@/lib/operator-account':actor,'next/server':{NextResponse},
    '@supabase/ssr':{createServerClient:(_url,_key,opts)=>{
      opts.cookies.setAll([{name:'refreshed',value:'test',options:{path:'/'}}],{});
      return db;
    }}};
  const {middleware}=compile('src/middleware.ts',deps);
  const {GET}=compile('src/app/api/auth/callback/route.ts',deps);
  const req=path=>new NextRequest('https://test.invalid'+path,{headers:{cookie:'704_bypass_active=true'}});
  return {open:path=>middleware(req(path)),google:()=>GET(req('/api/auth/callback?code=fixture')),closed:()=>closed};
}
process.env.NEXT_PUBLIC_SUPABASE_URL='https://test.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY='fixture';
const destination=res=>new URL(res.headers.get('location')).pathname;
test('una marca antigua sin sesión no abre ningún panel',async()=>{
  for(const path of ['/gerente','/operador/libro','/cliente']){
    const res=await app([],null).open(path);
    assert.equal(destination(res),'/login');
    assert.match(res.headers.get('cache-control'),/no-store/);
  }
});
test('recarga y acceso externo respetan el rol vinculado y conservan cookies renovadas',async()=>{
  const s=app();
  const res=await s.open('/gerente/libro');
  assert.equal(destination(res),'/operador');
  assert.equal(res.cookies.get('refreshed').value,'test');
  assert.equal((await s.open('/operador')).status,200);
  assert.equal(destination(await s.google()),'/operador');
  assert.equal(destination(await app([{...resource,role:'Gerente'}]).open('/operador')),'/gerente');
  assert.equal(destination(await app([],person,'cliente').open('/gerente')),'/cliente');
});
test('sin vínculo, con baja o duplicado no se adopta el rol de metadatos',async()=>{
  for(const rows of [[],[resource,resource],[{...resource,status:'baja'}],[{...resource,assigned_to:id(7)}]]){
    const s=app(rows,person,'gerente');
    assert.equal(destination(await s.open('/gerente')),'/login');
    assert.equal(destination(await s.google()),'/login');
    assert.equal(s.closed(),1);
  }
});
test('un relevo exige coincidencia de identificador y correo',()=>{
  const data={user_id:person.id,operator_email:person.email.toUpperCase()};
  assert.equal(ownsShift(person,data),true);
  for(const patch of [{user_id:id(4)},{operator_email:'b@example.invalid'},{operator_email:null},{user_id:null}])
    assert.equal(ownsShift(person,{...data,...patch}),false);
  const v=latestOnly(),first=v.begin(),second=v.begin();
  assert.equal(first(),false);assert.equal(second(),true);
  v.cancel();assert.equal(second(),false);
});

test('SDK real, cookies en memoria y red simulada entre navegador y servidor',async()=>{
  const {createBrowserClient,createServerClient}=require('@supabase/ssr');
  const jar=new Map();
  const cookies={
    getAll:()=>Array.from(jar,([name,value])=>({name,value})),
    setAll:list=>list.forEach(({name,value})=>value?jar.set(name,value):jar.delete(name))
  };
  const url='https://fixture.invalid';
  const transport=async(input,init)=>{
    const target=new URL(String(input));
    assert.equal(target.origin,url);
    if(target.pathname==='/auth/v1/token')return Response.json({
      access_token:'fixture-access',refresh_token:'fixture-refresh',token_type:'bearer',expires_in:3600,user:person
    });
    if(target.pathname==='/auth/v1/user'){
      assert.equal(new Headers(init.headers).get('authorization'),'Bearer fixture-access');
      return Response.json(person);
    }
    if(target.pathname==='/auth/v1/logout')return new Response(null,{status:204});
    throw Error('Solicitud no contemplada');
  };
  const opts={cookies,global:{fetch:transport}};
  const browser=createBrowserClient(url,'fixture',{...opts,isSingleton:false});
  const login=await browser.auth.signInWithPassword({email:person.email,password:'ficticia'});
  assert.equal(login.error,null);
  assert.ok(jar.size>0);
  const server=createServerClient(url,'fixture',opts);
  const checked=await server.auth.getUser();
  assert.equal(checked.data.user?.id,person.id);
  await browser.auth.signOut({scope:'local'});
  assert.equal(jar.size,0);
  assert.equal((await createServerClient(url,'fixture',opts).auth.getUser()).data.user,null);
});
