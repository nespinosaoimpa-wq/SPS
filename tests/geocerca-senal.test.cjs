const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs');
function compile(path,deps={}){
 const out={};
 const js=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{
   module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('exports','require',js)(out,k=>{if(!deps[k])throw Error(k);return deps[k]});
 return out;
}
const geo=compile('src/lib/geofence-reading.ts');
const {FenceReadings,validSite}=geo;
test('la geocerca necesita centro y radio reales',()=>{
 assert.equal(validSite({lat:0,lng:0},70),false);
 assert.equal(validSite({lat:-31,lng:-60},undefined),false);
 assert.equal(validSite({lat:-31,lng:-60},70),true);
});
test('sin señal no corre el período de confirmación',()=>{
 const f=new FenceReadings();
 assert.equal(f.observe(110,5,70,0,0),'warning');
 assert.equal(f.observe(120,5,70,80000,80000),'warning');
 f.interrupt();
 assert.equal(f.observe(125,5,70,111000,111000),'warning');
 assert.equal(f.outside,false);
});
test('salto corto y lecturas de borde no abren incidente',()=>{
 const f=new FenceReadings();
 f.observe(102,5,70,0,0);
 assert.equal(f.observe(70,8,70,19000,19000),'uncertain');
 assert.equal(f.observe(15,4,70,31000,31000),'inside');
 assert.equal(f.outside,false);
});
test('salida sostenida, reingreso impreciso a 252 m y retorno claro',()=>{
 const f=new FenceReadings();
 f.observe(276,10,70,0,0);
 assert.equal(f.observe(276,10,70,29000,29000),'waiting');
 assert.equal(f.observe(276,10,70,31000,31000),'exit');
 assert.equal(f.observe(280,10,70,34000,34000),'outside');
 assert.equal(f.observe(252,210,70,36000,36000),'uncertain');
 assert.equal(f.outside,true);
 assert.equal(f.observe(30,5,70,40000,40000),'entry');
 assert.equal(f.observe(35,5,70,41000,41000),'inside');
});
test('no contar lecturas vencidas, repetidas, futuras o con precisión inválida',()=>{
 const f=new FenceReadings();
 f.observe(111,4,70,100,100);
 assert.equal(f.observe(111,4,70,100,500),'ignored');
 for(const args of [[111,4,70,200,31000],[120,4,70,85000,50000],[111,0,70,42000,42000]])
  assert.equal(f.observe(...args),'unknown');
 assert.equal(f.outside,false);
});
test('turno restaurado recupera el centro real y usa la columna de 704',async()=>{
 let column;
 const supabase={from:()=>({select(s){column=s;return this},eq(){return this},single:async()=>({
   data:{latitude:-31,longitude:-60,geofence_radius_meters:70}})})};
 const {GPSTracker}=compile('src/lib/gps-tracker.ts',{'./db':{},'./supabase':{supabase},'./geofence-reading':geo});
 const tracker=new GPSTracker('shift-test','operator',()=>{},()=>{},{id:'site',location:{lat:0,lng:0},radius:100});
 await new Promise(r=>setImmediate(r));
 assert.equal(column,'latitude,longitude,geofence_radius_meters');
 assert.deepEqual(tracker.objectiveLocation,{lat:-31,lng:-60});
 assert.equal(tracker.geofenceRadius,70);
});
function alertApi(closed=false){
 const writes=[];
 const db={rpc:async name=>{writes.push(name);return {}},from(t){
   const q={select(){return q},eq(){return q},in(){return q},is(){return q},
     maybeSingle:async()=>({data:t==='objectives'?{latitude:-31,longitude:-60,geofence_radius_meters:70}:closed?null:{id:'turno'}}),
     insert:async()=>{writes.push(t);return {}}};return q;
 }};
 const {POST}=compile('src/app/api/tracking/alert/route.ts',{'@/lib/geofence-reading':geo,
   '@/lib/supabase-server':{createServiceClient:()=>db},'next/server':{NextResponse:Response}});
 const post=(d,reported=d,type='exit')=>POST(new Request('https://test.invalid',{method:'POST',body:JSON.stringify({
   shift_id:'turno',operator_id:'persona',objective_id:'site',latitude:-31+d*180/(6371000*Math.PI),
   longitude:-60,distance:reported,type})}));
 return {post,writes};
}
test('servidor descarta distancias calculadas contra cero, regreso externo y salida interior',async()=>{
 const m=alertApi();
 assert.equal((await m.post(12,7270914)).status,409);
 assert.equal((await m.post(252,252,'entry')).status,409);
 assert.equal((await m.post(24)).status,409);
 assert.equal((await alertApi(true).post(110)).status,409);
 assert.deepEqual(m.writes,[]);
});
test('salida válida conserva aviso, incidente y libro',async()=>{
 const m=alertApi();assert.equal((await m.post(105)).status,200);
 assert.deepEqual(m.writes,['log_geofence_alert','geofencing_incidents','guard_book_entries']);
});
