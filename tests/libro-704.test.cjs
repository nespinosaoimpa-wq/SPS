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
test('GET compatible, sin fotos de perfil ni caché compartida',async()=>{
  const tables={guard_book_entries:data,incidents:[],resources:[person],objectives:[site]};
  const db={from(name){
    const q={data:tables[name],select(cols){if(name==='resources')assert.equal(cols,'id, name, role');return q}};
    for(const m of ['order','limit','in'])q[m]=()=>q;
    return q;
  }};
  const {GET}=compile('src/app/api/guard-book/route.ts',{...next,'@/lib/supabase-server':{createServiceClient:()=>db}});
  const r=await GET({url:'https://test.invalid/api/guard-book?limit=500'});
  assert.equal(r.headers['Cache-Control'],'private, no-store');
  assert.equal(r.body.length,500);
  assert.ok(r.body.every((e,i)=>e.resources.avatar_url===null&&e.content===data[i].content&&e.id===data[i].id));
  const before=bytes(r.body.map(e=>({...e,resources:person})));
  const after=bytes(r.body);
  console.log({before,after});
  assert.ok(after<before/100);
});
