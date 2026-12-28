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

const feed=compile('src/lib/book-feed.ts');
function fixture(role='Gerente',status='active') {
  const actor={...person,email:'test@example.invalid',role,status,current_objective_id:site.id};
  const tables={resources:[actor],objectives:[site],guard_book_entries:data.map((r,i)=>({
    ...r,image_url:i===0?'https://example.invalid/picture':null,audio_url:i===0?'https://example.invalid/audio':null
  })),incidents:[{...data[0],id:id(700),entry_type:'incidente'}]};
  const db={auth:{getUser:async token=>({data:{user:token==='valid'?{email:actor.email,email_confirmed_at:'ok'}:null}})},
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
          done({data:one?result[0]:result,count:result.length})
        }
      };return q;
    }};
  const {POST}=compile('src/app/api/guard-book/feed/route.ts',{
    '@/lib/book-feed':feed,'@/lib/supabase-server':{createServiceClient:()=>db}
  });
  return async (f,token='valid')=>{
    const res=await POST(new Request('https://test.invalid',{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(f)}));
    assert.equal(res.headers.get('cache-control'),'private, no-store');
    return {code:res.status,...await res.json()};
  };
}
test('30 filas, etiquetas únicas, adjuntos disponibles y una actualización puntual',async()=>{
  const read=fixture();
  const first=await read({});
  assert.equal(first.rows.length,30);
  assert.equal(first.rows[0].entry_type,'incidente');
  assert.equal(first.rows[1].image_url,'https://example.invalid/picture');
  assert.equal(first.rows[1].audio_url,'https://example.invalid/audio');
  assert.equal(Object.keys(first.people).length,1);
  assert.ok(!JSON.stringify(first).includes('avatar_url'));
  const single=await read({event:{source:'guard_book_entries',id:id(0)}});
  assert.equal(single.rows.length,1);
  assert.equal(feed.combine(first.rows,single.rows).length,30);
  const {code:initialStatus,...initialBody}=first;
  const {code:singleStatus,...singleBody}=single;
  console.log({firstPage:bytes(initialBody),singleEvent:bytes(singleBody)});
});
test('reporte completo con 501 resultados, sin adjuntos, y sin exportación parcial',async()=>{
  const read=fixture();
  const rows=await feed.collectReport(cursor=>read({report:true,cursor}));
  assert.equal(rows.length,501);
  assert.equal(rows.at(-1).id,id(499));
  assert.ok(rows.every(r=>!('image_url' in r)));
  await assert.rejects(feed.collectReport(async cursor=>{
    if(cursor)throw Error('interrupción');
    return read({report:true})
  }),/interrupción/);
});
test('restricción por sesión, perfil y objetivo',async()=>{
  const read=fixture('vigilador');
  assert.equal((await read({},'bad')).code,403);
  for (const f of [{},{objective:id(901)},{catalog:true},{objective:site.id,report:true}])
    assert.equal((await read(f)).code,403);
  assert.equal((await read({objective:site.id})).code,200);
  assert.equal((await fixture('Gerente','baja')({})).code,403);
  assert.deepEqual((await fixture()({catalog:true})).objectives,[{id:site.id,name:site.name}]);
});
test('filtros, cursor seguro y zona argentina',async()=>{
  const read=fixture();
  assert.equal((await read({from:'2023-11-14',to:'2023-11-14',type:'incidente',search:'prueba'})).rows.length,1);
  assert.equal((await read({to:'2023-11-13'})).rows.length,0);
  assert.equal((await read({from:'2026-02-31'})).code,400);
  assert.equal((await read({cursor:{time:'x',id:id(0)}})).code,400);
  assert.equal((await read({event:{source:'other',id:id(0)}})).code,400);
  assert.ok(feed.newest({created_at:'2026-01-01T00:00:00.000002Z'},{created_at:'2026-01-01T00:00:00.000001Z'})<0);
});

test('impresión conserva texto y neutraliza etiquetas',()=>{
  const {printGuardBookSheet}=compile('src/lib/printGuardBook.ts');
  let html='';
  printGuardBookSheet([{...data[0],content:'Control <lateral> & puerta'}],{},
    {document:{write:x=>{html=x},close:()=>{}}});
  assert.ok(html.includes('Control &lt;lateral&gt; &amp; puerta'));
});
test('paginación estable con marcas simultáneas en los dos orígenes',()=>{
  const rows=data.slice(0,31).map(r=>({...r,source:'guard_book_entries',created_at:data[0].created_at}));
  rows.push({...rows[1],source:'incidents'});
  const {page,next}=feed.windowRows(rows,30);
  assert.equal(page.length,31);
  assert.equal(next.id,id(1));
  assert.equal(feed.combine(page,[rows[0]]).length,32);
});
