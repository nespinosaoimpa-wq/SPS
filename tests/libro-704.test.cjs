const {test}=require('node:test');
const assert=require('node:assert/strict');
const {fixture,compile,feed,id,data,person,site,bytes,next}=require('./fixtures/libro-704.cjs');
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

test('El correo solo no habilita la lectura ni la exportación',async()=>{
  for(const role of ['Gerente','vigilador']){
    const f=role==='Gerente'?{report:true}:{objective:site.id};
    for(const patch of [{assigned_to:null},{assigned_to:id(98)},{email:'otro@example.invalid'}]){
      const read=fixture(role,'active',data,undefined,patch);
      assert.equal((await read(f)).code,403);
    }
    for(const extra of [{duplicate:true},{unconfirmed:true}]){
      const read=fixture(role,'active',data,{id:person.id,email:'test@example.invalid',token:'valid',...extra});
      assert.equal((await read(f)).code,403);
    }
  }
});
