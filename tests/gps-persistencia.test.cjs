const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createClient}=require('@supabase/supabase-js');
const ts=require('typescript'),fs=require('node:fs');
function compile(path,deps){
  const out={};
  const js=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('exports','require',js)(out,k=>{if(!deps[k])throw Error(k);return deps[k]});
  return out;
}
const id='11111111-2222-4333-8444-555555555555',operator='test-resource',site='test-site';
const start=Date.now()-200000;
const point={latitude:-31,longitude:-60,accuracy:13,timestamp:Date.now()-2000,
  shiftData:{id,operator_id:operator},objective_id:site};
function fixture({broken=false,closed=false,mapError=false}={}){
 const writes=[],rows=new Map();
 const db=createClient('https://local.invalid','synthetic',{auth:{persistSession:false},global:{
   fetch:async(url,opts)=>{
     const u=new URL(url),t=u.pathname.split('/').pop(),q=u.searchParams;
     const json=(data,status=200)=>Response.json(data,{status});
     if(t==='guard_shifts'){
       assert.equal(q.get('checkout_time'),'is.null');
       assert.equal(q.get('id'),'eq.'+id);
       assert.equal(q.get('operator_id'),'eq.'+operator);
       return json(closed?[]:[{id,objective_id:site,operator_id:operator,resource_id:operator,checkin_time:new Date(start).toISOString()}]);
     }
     if(t==='resources'){
       assert.equal(q.get('current_shift_id'),'eq.'+id);
       if(opts.method==='PATCH'){
         writes.push(t);assert.ok(q.get('or').includes('last_gps_update.lt.'));
         if(mapError)return json({message:'offline'},400);
       }
       return json([{id:operator}]);
     }
     assert.equal(t,'gps_tracking');
     if(opts.method==='POST'){
       writes.push(t);
       const p=JSON.parse(opts.body);
       if(broken||'accuracy' in p)return json({message:'column'},400);
       if(rows.has(p.id))return json({code:'23505',message:'duplicate'},409);
       rows.set(p.id,p);return json({id:p.id},201);
     }
     return json([...rows.values()].filter(p=>Object.entries(p).every(([k,v])=>q.get(k)==='eq.'+v)));
   }
 }});
 const api=compile('src/app/api/tracking/update/route.ts',{'node:crypto':require('node:crypto'),
   '@/lib/supabase-server':{createServiceClient:()=>db}});
 const post=(patch={})=>api.POST(new Request('https://local.invalid',{method:'POST',body:JSON.stringify({...point,...patch})}));
 return {post,rows,writes};
}
test('teléfono anterior guarda precisión y hora sin identificador del cliente',async()=>{
 const f=fixture(),res=await f.post();
 assert.equal(res.status,200);
 const a=await res.json(),p=f.rows.get(a.pointId);
 assert.equal(p.accuracy_meters,13);assert.equal(p.recorded_at,new Date(point.timestamp).toISOString());
 assert.equal(a.mapUpdated,true);
});
test('error de archivo conserva mapa pero no permite confirmar',async()=>{
 const f=fixture({broken:true});assert.equal((await f.post()).status,503);assert.ok(f.writes.includes('resources'));
});
test('el mapa puede fallar sin duplicar el archivo',async()=>{
 const f=fixture({mapError:true}),r=await (await f.post()).json();
 assert.equal(r.success,true);assert.equal(r.mapUpdated,false);
});
test('respuesta perdida y colisión con precisión diferente',async()=>{
 const f=fixture(),a=await (await f.post()).json();
 assert.equal((await (await f.post()).json()).pointId,a.pointId);
 assert.equal((await f.post({accuracy:17})).status,503);assert.equal(f.rows.size,1);
});
test('hora inválida, objetivo distinto y turno cerrado no se guardan',async()=>{
 const f=fixture();
 for(const patch of [{timestamp:start-1},{timestamp:Date.now()+60000},{objective_id:'otro'},{accuracy:0}]){
  assert.equal((await f.post(patch)).ok,false);
 }
 assert.equal(f.writes.length,0);assert.equal((await fixture({closed:true}).post()).status,409);
});
test('lectura tardía no mueve el mapa',async()=>{
 const f=fixture();assert.equal((await f.post({timestamp:start+1})).status,200);
 assert.deepEqual(f.writes,['gps_tracking']);
});
test('la cola móvil solo marca enviado tras comprobante del turno y hora',async()=>{
 const row={...point,id:1,status:'pending',shift_id:id,operator_id:operator};
 const db={gps_points:{get:async()=>row,update:async(_,patch)=>Object.assign(row,patch)}};
 const {GPSTracker}=compile('src/lib/gps-tracker.ts',{'./geofence-reading':compile('src/lib/geofence-reading.ts',{}),'./db':{db}});
 const tracker=new GPSTracker(id,operator,()=>{},()=>{});tracker.isRunning=true;
 const orig=global.fetch;
 try{
   global.fetch=async()=>Response.json({success:true});
   await tracker.sendStoredPoint(1);assert.equal(row.status,'pending');
   const f=fixture();global.fetch=async(_,opts)=>f.post(JSON.parse(opts.body));
   await Promise.all([tracker.sendStoredPoint(1),tracker.sendStoredPoint(1)]);
   assert.equal(row.status,'synced');assert.ok(f.rows.has(row.pointId));assert.equal(f.rows.size,1);
 }finally{global.fetch=orig}
});

const {archiveGPS}=compile('src/lib/archive-gps.ts',{});
const shift={id,operator_id:operator,objective_id:site,checkin_time:new Date(start).toISOString()};
function historyFixture(n,broken=false){
 const rows=new Map();
 const db={from(t){
  if(t==='gps_tracking')return {
    select(){return this},eq(){return this},gte(){return this},lte(){return this},order(){return this},
    range(a,b){return {count:n,data:Array.from({length:Math.min(n,b+1)-a},(_,i)=>({
      ...point,id:String(i+a),accuracy_meters:13,recorded_at:new Date(point.timestamp).toISOString()}))}}
  };
  assert.equal(t,'gps_history');
  return {upsert(data,opts){
    assert.ok(opts.ignoreDuplicates);
    if(broken)return {error:true};
    for(const row of data)rows.set(row.id,row);
    return {};
  },select(){return this},eq(){return {count:rows.size}}};
 }};
 return {rows,run:()=>archiveGPS(db,shift,new Date().toISOString())};
}
test('historial de un punto y de más de mil sin duplicar',async()=>{
 for(const n of [1,1001]){
   const h=historyFixture(n);assert.equal(await h.run(),'stored');assert.equal(await h.run(),'stored');
   assert.equal(h.rows.size,n);assert.equal(h.rows.get('0').location,'SRID=4326;POINT(-60 -31)');assert.equal(h.rows.get('0').accuracy,13);
 }
});
test('distingue historial vacío y guardado fallido',async()=>{
 assert.equal(await historyFixture(0).run(),'empty');
 assert.equal(await historyFixture(1,true).run(),'review');
});
