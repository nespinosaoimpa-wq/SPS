const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
function compile(file, deps={}) {
  const out={};
  const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('exports','require',js)(out,name=>{
    if(!deps[name]) throw Error(name);
    return deps[name];
  });
  return out;
}
const id=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0');
const data=Array.from({length:500},(_,i)=>({id:id(i),resource_id:id(800),objective_id:id(900),entry_type:'novedad',content:'Control preventivo sin novedad',created_at:new Date(1700000000000-i*1000).toISOString()}));
const person={id:id(800),name:'Operador de prueba',role:'vigilador',avatar_url:'data:image/jpeg;base64,'+'A'.repeat(144820)};
const site={id:id(900),name:'Prueba',address:'Acceso'};
const bytes=o=>Buffer.byteLength(JSON.stringify(o));
const next={'next/server':{NextResponse:{json:(body,opts)=>({body,...opts})}}};
function service(){
  const people=Array.from({length:124},(_,i)=>({...person,id:id(i+1),current_objective_id:i<4?site.id:id(950),
    email:'test'+i+'@example.invalid',status:'active',latitude:-31.6,longitude:-60.7,documents:['interno'],salary:123}));
  const db={from(table){
    let rows=table==='resources'?people:[{...site,geofence_radius_meters:50,documents:['interno']}];
    let fields='*',one=false;
    const q={select(v){fields=v;return q},order(){return q},limit(n){rows=rows.slice(0,n);return q},
      eq(k,v){rows=rows.filter(x=>x[k]===v);return q},ilike(k,v){return q.eq(k,v)},
      neq(k,v){rows=rows.filter(x=>x[k]!==v);return q},maybeSingle(){one=true;return q},
      then(done){const out=rows.map(r=>fields==='*'?r:Object.fromEntries(fields.split(',').map(k=>[k,r[k]])));
        return done({data:one?out[0]:out})}
    };return q
  }};
  return {...next,'@/lib/supabase-server':{createServiceClient:()=>db},'@/lib/supabase':{isConfigured:true}};
}
test('selector, guardias del puesto y ficha independiente',async()=>{
  const {GET}=compile('src/app/api/employees/route.ts',service());
  const read=query=>GET(new Request('https://test.invalid/api/employees'+query));
  const full=await read('');
  const slim=await read('?view=assignment');
  const siteRows=await read('?view=assignment&objective_id='+site.id);
  assert.equal(full.body[0].avatar_url,person.avatar_url);
  assert.equal(slim.body.length,124);
  assert.equal(siteRows.body.length,4);
  assert.equal(siteRows.body[0].latitude,-31.6);
  for(const res of [slim,siteRows]){
    assert.equal(res.headers['Cache-Control'],'private, no-store');
    assert.ok(res.body.every(r=>!('salary'in r||'documents'in r||'avatar_url'in r)));
  }
  console.log({full:bytes(full.body),selector:bytes(slim.body),assigned:bytes(siteRows.body)});
});

// La simulación carece deliberadamente de métodos de escritura sobre legajos.
function profileService({patch={},duplicate=false,shifts=[],verified=true}={}){
  process.env.NEXT_PUBLIC_SUPABASE_URL='https://test.invalid';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY='fixture';
  const user={id:id(9),email:'guard@example.invalid',email_confirmed_at:verified?'ok':null};
  const actor={...person,email:user.email,assigned_to:user.id,status:'activo',current_objective_id:site.id,...patch};
  let closed=0;
  const db={auth:{
    getUser:async token=>({data:{user:token==='personal'?user:null}}),
    signInWithPassword:async ({password})=>password==='personal'
      ?{data:{user,session:{access_token:'personal',refresh_token:'fake'}}}
      :{error:{message:'denied'}},
    signOut:async()=>{closed++}
  },from(table){
    let rows=table==='resources'?(duplicate?[actor,{...actor,id:id(2)}]:[actor]):
      table==='guard_shifts'?shifts:[{...site,geofence_radius_meters:50,latitude:-31,longitude:-60}];
    let fields=[],one=false;
    const q={select(v){fields=v.split(',');return q},order(){return q},
      eq(k,v){rows=rows.filter(x=>x[k]===v);return q},
      is(k,v){return q.eq(k,v)},
      in(k,v){rows=rows.filter(x=>v.includes(x[k]));return q},
      limit(n){rows=rows.slice(0,n);return q},maybeSingle(){one=true;return q},
      then(done){
        const out=rows.map(r=>Object.fromEntries(fields.map(k=>[k,r[k]])));
        return done({data:one?out[0]:out,error:one&&out.length>1?{message:'duplicado'}:null});
      }};
    return q;
  }};
  const account=compile('src/lib/operator-account.ts',{
    '@supabase/supabase-js':{createClient:()=>db},
    './book-identity':compile('src/lib/book-identity.ts')
  });
  const deps={'@/lib/operator-account':account};
  const {GET}=compile('src/app/api/resources/profile/route.ts',deps);
  const {POST}=compile('src/app/api/auth/login/route.ts',deps);
  const read=async(view='',token='personal')=>{
    const res=await GET(new Request('https://test.invalid/api/resources/profile?email=otra@example.invalid&id='+id(7)+view,
      {headers:token?{Authorization:'Bearer '+token}:{}}));
    assert.equal(res.headers.get('cache-control'),'private, no-store');
    return {status:res.status,body:await res.json()};
  };
  const login=(role='operador',password='personal')=>POST(new Request('https://test.invalid/login',{
    method:'POST',body:JSON.stringify({email:user.email,password,role})}));
  return {read,login,closed:()=>closed};
}
test('perfil operativo sin foto, conserva geocerca y no intenta escribir',async()=>{
  const {read}=profileService();
  const slim=await read('&view=assignment');
  const full=await read();
  assert.equal(slim.body.objectives.geofence_radius_meters,50);
  assert.equal(slim.body.objectives.id,site.id);
  assert.equal(full.body.avatar_url,person.avatar_url);
  assert.equal(slim.body.id,person.id);
  assert.equal(slim.body.id,full.body.id);
  assert.ok(!('assigned_to'in full.body));
  assert.ok(!('avatar_url'in slim.body));
  assert.equal((await read('','')).status,403);
});
test('sin vínculo inequívoco ni correo confirmado no hay perfil o ingreso',async()=>{
  for(const config of [{patch:{assigned_to:null}},{patch:{email:'guard2@example.invalid'}},
    {patch:{status:'baja'}},{duplicate:true},{verified:false}]){
    const s=profileService(config);
    assert.ok((await s.read()).status>=400);
    assert.ok(!(await s.login()).ok);
    assert.equal(s.closed(),1);
  }
});
test('el perfil elegido no eleva permisos ni un PIN genera sesión local',async()=>{
  const {login}=profileService();
  assert.equal((await login('gerente')).status,401);
  assert.equal((await login('operador','pin-ficticio')).status,401);
  assert.equal((await (await login()).json()).user.role,'operador');
  assert.equal((await (await profileService({patch:{role:'gerente'}}).login('gerente')).json()).user.role,'gerente');
});
test('no mezclar relevos, turnos cerrados ni asignaciones de otro objetivo',async()=>{
  const shift={id:id(1),operator_id:person.id,resource_id:person.id,status:'activo',objective_id:site.id,
    checkin_time:'2026-12-29T02:00:00Z',checkout_time:null};
  const pick=async(shifts,patch={})=>(await profileService({shifts,patch}).read()).body.activeShift?.id;
  assert.equal(await pick([shift]),shift.id);
  assert.equal(await pick([shift,{...shift,id:id(2)}]),undefined);
  assert.equal(await pick([shift,{...shift,id:id(2)}],{current_shift_id:id(2)}),id(2));
  for(const p of [{resource_id:id(67)},{operator_id:id(54)},{objective_id:id(90)},
    {checkout_time:'2026-12-29T03:00:00Z'},{checkin_time:null},{status:'programado'}])
    assert.equal(await pick([{...shift,...p}]),undefined);
});
test('consulta simultánea única y sin resultado tardío del primer usuario',async()=>{
  let current={access_token:'persona-a',user:{id:id(5),email:'a@example.invalid'}};
  const db={auth:{getSession:async()=>({data:{session:current}})}};
  const {resolveOperatorProfileDirect:resolve}=compile('src/lib/profile-resolver.ts',{'./supabase':{supabase:db}});
  const previous=global.fetch;
  let calls=0,release;
  try{
    global.fetch=async(url,opts)=>{
      calls++;
      assert.equal(url,'/api/resources/profile?view=assignment');
      assert.equal(opts.cache,'no-store');
      await new Promise(done=>release=done);
      return Response.json({id:person.id,email:'a@example.invalid'});
    };
    const run=()=>resolve(id(5),'a@example.invalid',true);
    const pending=Promise.all([run(),run()]);
    await new Promise(done=>setImmediate(done));
    assert.equal(calls,1);
    current={access_token:'persona-b',user:{id:id(6),email:'b@example.invalid'}};
    release();
    assert.deepEqual(await pending,[null,null]);
    assert.equal(await run(),null);
    assert.equal(calls,1);
  }finally{global.fetch=previous}
});
test('un turno programado no se convierte en fichaje ni reasigna el puesto',async()=>{
  const plan={id:id(9),operator_id:person.id,objective_id:site.id,checkout_time:null,status:'programado'};
  const {read}=profileService({patch:{current_objective_id:null},shifts:[plan]});
  const {body}=await read();
  assert.equal(body.activeShift,null);
  assert.equal(body.scheduledShift.id,plan.id);
  assert.equal(body.objectives.id,site.id);
});

test('el rol combinado conserva el ingreso personal exclusivamente operativo',async()=>{
  const s=profileService({patch:{role:' Vigilador / Encargado '}});
  const response=await s.login('operador');
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.user.role,'operador');
  assert.equal(body.user.id,id(9));
  assert.equal(body.session.access_token,'personal');
  assert.equal((await s.login('gerente')).status,401);
  assert.equal(s.closed(),1);
  assert.equal((await s.login('operador','otra-clave')).status,401);
  assert.equal((await profileService({patch:{role:'Vigilador / Otro'}}).login()).status,403);
});
test('un legajo sin vínculo no pide cambiar una contraseña válida ni devuelve sesión',async()=>{
  const service=profileService({patch:{assigned_to:null}});
  const response=await service.login();
  assert.equal(response.status,403);
  const body=await response.json();
  assert.equal(body.session,undefined);
  assert.match(body.error,/legajo/);
  assert.equal(service.closed(),1);
});
