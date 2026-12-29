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
const feed=compile('src/lib/book-feed.ts');
function fixture(role='Gerente',status='active',records=data,identity={email:'test@example.invalid',token:'valid',id:person.id},overrides={}) {
  const authId=identity.authId || id(7);
  const actor={...person,assigned_to:authId,id:identity.id,email:identity.email,role,status,current_objective_id:site.id,...overrides};
  const tables={resources:identity.duplicate?[actor,{...actor,id:id(52)}]:[actor],objectives:[site],guard_book_entries:records.map((r,i)=>({
    ...r,image_url:i===0?'https://example.invalid/picture':null,audio_url:i===0?'https://example.invalid/audio':null
  })),incidents:[{...data[0],id:id(700),entry_type:'incidente'}]};
  const db={auth:{getUser:async token=>({data:{user:token===identity.token?{id:authId,email:identity.email,email_confirmed_at:identity.unconfirmed?null:'ok'}:null}})},
    from(name){
      let rows=tables[name].slice(),fields=[],one=false;
      const q={
        select(names){fields=names.split(',');return q},
        eq(k,v){rows=rows.filter(x=>x[k]===v);return q},
        in(k,v){rows=rows.filter(x=>v.includes(x[k]));return q},
        gte(k,v){rows=rows.filter(x=>Date.parse(x[k])>=Date.parse(v));return q},
        lt(k,v){rows=rows.filter(x=>Date.parse(x[k])<Date.parse(v));return q},
        order(){return q},limit(n){q.max=n;return q},
        or(s){
          const [,time,key]=s.match(/^created_at\.lt\.([^,]+),and\(created_at\.eq\.\1,id\.lt\.([-\da-f]+)\)$/);
          rows=rows.filter(r=>feed.newest(r,{created_at:time,id:key})>0);return q
        },
        maybeSingle(){one=true;return q},
        then(done){
          const result=rows.slice(0,q.max).map(r=>Object.fromEntries(fields.map(f=>[f,r[f]])));
          done({data:one?result[0]:result,count:result.length,error:one && result.length>1?{code:'multiple'}:null})
        }
      };return q;
    }};
  const {POST}=compile('src/app/api/guard-book/feed/route.ts',{
    '@/lib/book-identity':compile('src/lib/book-identity.ts'),
    '@/lib/book-feed':feed,'@/lib/supabase-server':{createServiceClient:()=>db}
  });
  return async (f,token='valid')=>{
    const res=await POST(new Request('https://test.invalid',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(f)}));
    assert.equal(res.headers.get('cache-control'),'private, no-store');
    return {code:res.status,...await res.json()};
  };
}
module.exports={fixture,compile,feed,id,data,person,site,bytes,next};
