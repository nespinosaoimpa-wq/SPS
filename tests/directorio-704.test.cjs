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
test('perfil operativo sin foto, conserva geocerca y no intenta escribir',async()=>{
  const {GET}=compile('src/app/api/resources/profile/route.ts',service());
  const read=view=>GET(new Request('https://test.invalid/api/resources/profile?email=test0@example.invalid'+view));
  const slim=await read('&view=assignment&id='+id(1));
  const full=await read('');
  assert.equal(slim.body.objectives.geofence_radius_meters,50);
  assert.equal(slim.body.objectives.id,site.id);
  assert.equal(full.body.avatar_url,person.avatar_url);
  assert.equal(slim.body.id,full.body.id);
  assert.ok(!JSON.stringify(slim.body).includes('interno'));
  assert.ok(!('avatar_url'in slim.body));
  console.log({profile:bytes(full.body),assignment:bytes(slim.body)});
});
