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
const geo=compile('src/lib/geofence-center.ts');
const {validSite}=geo;
test('la geocerca necesita centro y radio reales',()=>{
 assert.equal(validSite({lat:0,lng:0},70),false);
 assert.equal(validSite({lat:-31,lng:-60},undefined),false);
 assert.equal(validSite({lat:-31,lng:-60},70),true);
});
test('turno restaurado recupera el centro real y usa la columna de 704',async()=>{
 let column;
 const supabase={from:()=>({select(s){column=s;return this},eq(){return this},single:async()=>({
   data:{latitude:-31,longitude:-60,geofence_radius_meters:70}})})};
 const {GPSTracker}=compile('src/lib/gps-tracker.ts',{'./db':{},'./supabase':{supabase},'./geofence-center':geo});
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
 const {POST}=compile('src/app/api/tracking/alert/route.ts',{'@/lib/geofence-center':geo,
   '@/lib/supabase-server':{createServiceClient:()=>db},'next/server':{NextResponse:Response}});
 const post=(d,reported=d,type='exit')=>POST(new Request('https://test.invalid',{method:'POST',body:JSON.stringify({
   shift_id:'turno',operator_id:'persona',objective_id:'site',latitude:-31+d*180/(6371000*Math.PI),
   longitude:-60,distance:reported,type})}));
 return {post,writes};
}
test('servidor descarta distancias calculadas contra cero, regreso calculado desde cero y salida interior',async()=>{
 const m=alertApi();
 assert.equal((await m.post(12,7270914)).status,409);
 assert.equal((await m.post(252,7270000,'entry')).status,409);
 assert.equal((await m.post(24)).status,409);
 assert.equal((await alertApi(true).post(110)).status,409);
 assert.deepEqual(m.writes,[]);
});
test('salida válida conserva aviso, incidente y libro',async()=>{
 const m=alertApi();assert.equal((await m.post(105)).status,200);
 assert.deepEqual(m.writes,['log_geofence_alert','geofencing_incidents','guard_book_entries']);
});

test('sin centro la señal puede enviarse al mapa sin generar salida ni usar 0,0',async()=>{
 const supabase={from:()=>({select(){return this},eq(){return this},single:async()=>({error:true})})};
 const {GPSTracker}=compile('src/lib/gps-tracker.ts',{'./db':{},'./supabase':{supabase},'./geofence-center':geo});
 const tracker=new GPSTracker('shift-test','operator',()=>{},()=>{},{id:'site',location:{lat:0,lng:0},radius:70});
 let alerts=0,sent;
 tracker.isRunning=true;
 tracker.handleLocationUpdate=data=>{sent=data};
 tracker.handleGeofenceWarning=()=>alerts++;
 tracker.handleAbandonment=()=>alerts++;
 await new Promise(r=>setImmediate(r));
 tracker.handlePosition({timestamp:Date.now(),coords:{latitude:-31,longitude:-60,speed:0,accuracy:3}});
 assert.equal(alerts,0);
 assert.equal(sent.isOutside,false);assert.equal(sent.distanceToObjective,null);
});
test('aviso inicial, cruce persistente y regreso conservan la secuencia de eventos',()=>{
 const {GPSTracker}=compile('src/lib/gps-tracker.ts',{'./db':{},'./geofence-center':geo});
 const g=new GPSTracker('shift-test','operator',()=>{},()=>{},{id:'site',location:{lat:-31,lng:-60},radius:70});
 const events=[];
 g.isRunning=true;g.handleLocationUpdate=()=>{};
 g.handleGeofenceWarning=()=>events.push('warning');
 g.handleAbandonment=()=>events.push('exit');
 g.handleReturn=()=>events.push('entry');
 const now=Date.now;
 try{
   const sample=(seconds,meters)=>{
     Date.now=()=>1700000000000+seconds*1000;
     g.handlePosition({timestamp:Date.now(),coords:{latitude:-31+meters*180/(6371000*Math.PI),longitude:-60,speed:1,accuracy:4}});
   };
   sample(0,85);sample(10,95);sample(29,100);assert.deepEqual(events,['warning']);
   sample(31,100);sample(35,101);sample(45,30);
   assert.deepEqual(events,['warning','exit','entry']);
 }finally{Date.now=now}
});
