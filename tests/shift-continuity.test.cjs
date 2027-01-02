const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs');
function lib(path,deps={}){
 const out={};
 const js=ts.transpileModule(fs.readFileSync('src/lib/'+path+'.ts','utf8'),
  {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('exports','require',js)(out,key=>deps[key]);
 return out;
}
const {interruptPatrol}=lib('checkout-patrol'),{recoverShift}=lib('recover-shift');
const shift={id:'turno',operator_id:'recurso',objective_id:'sitio',checkin_time:'2026-12-31T08:00:00Z'};
const round={id:'r',resource_id:'recurso',operator_id:'recurso'};
const end='2026-12-31T12:00:00Z';
function mock(...results){
 const writes=[],calls=[];
 return {writes,calls,from(table){
   const result=results.shift();
   const q={then(resolve){resolve(result)},update(fields){writes.push([table,fields]);return q}};
   for(const method of ['select','eq','is','gte','lte','or','in','order','limit','abortSignal','maybeSingle'])
     q[method]=(...args)=>{calls.push([table,method,...args]);return q};
   return q;
 }};
}
test('Interrumpir sin acreditar cumplimiento y sin editar trazas',async()=>{
 const db=mock({data:[round]},{data:[{}]},{data:[]},{data:{id:'r',status:'interrupted',end_at:end}});
 assert.equal(await interruptPatrol(db,shift,end,true),'interrupted');
 assert.deepEqual(db.writes,[['patrol_rounds',{status:'interrupted',ended_at:end,end_at:end,round_end:end}]]);
 assert.ok(db.calls.some(x=>x[2]==='shift_id'&&x[3]===shift.id));
 assert.ok(db.calls.some(x=>x[2]==='created_at'&&x[3]===shift.checkin_time));
});
for(const [name,rows,matched,others] of [
 ['sin rastro',[round],[],[]],['otra guardia',[round],[{}],[{}]],['varias rondas',[round,round]],
 ['otro operador',[{...round,operator_id:'otro'}]],['error de lectura',null],['sin ronda',[]]
]) test('Sin escrituras ante '+name,async()=>{
 const db=mock({data:rows},{data:matched},{data:others});
 assert.equal(await interruptPatrol(db,shift,end,true),rows?.length===0?'none':'review');
 assert.equal(db.writes.length,0);
});
test('Cierre manual simultáneo no se informa como interrupción',async()=>{
 const db=mock({data:[round]},{data:[{}]},{data:[]},{data:null});
 assert.equal(await interruptPatrol(db,shift,end,true),'review');
 assert.ok(db.calls.some(x=>x[2]==='status'&&x[3]==='active'));
});
test('Recuperar solo el turno sin salida y respetar su radio',async()=>{
 const db=mock({data:[{id:'recurso'}]},{data:{...shift,objectives:{geofence_radius_meters:37,latitude:-31,longitude:-60}}});
 const result=await recoverShift(db,{id:'id',email:'test@example.invalid'});
 assert.equal(result.data.geofenceRadius,37);
 assert.ok(db.calls.some(x=>x[1]==='is'&&x[2]==='checkout_time'&&x[3]===null));
 assert.ok(db.calls.some(x=>x[2]==='operator_id'&&x[3].includes('recurso')));
 assert.doesNotMatch(JSON.stringify(db.calls),/user_id|geofence_radius,/);
});
test('Ignorar turno ajeno',async()=>{
 assert.equal(await recoverShift(mock({data:shift}),{id:'otro'}),null);
});
test('Al volver solo aceptar una lectura fresca y evitar ráfagas',()=>{
 const {GPSTracker}=lib('gps-tracker',{'./geofence-center':lib('geofence-center'),'./db':{}});
 const t=new GPSTracker('turno1','recurso',()=>{},()=>{});
 t.isRunning=true;t.resume=()=>{};
 const sent=[];t.handleLocationUpdate=p=>sent.push(p);
 const now=Date.now();
 t.lastUpdateTs=now-15000;
 t.handleVisibilityChange();
 const fix=timestamp=>t.handlePosition({timestamp,coords:{latitude:-31,longitude:-60,accuracy:10}});
 fix(now-40000);assert.equal(sent.length,0);
 fix(now);assert.equal(sent.length,1);
 t.handleVisibilityChange();fix(now+5);assert.equal(sent.length,1);
 assert.equal(sent[0].isOutside,false);
});

test('Por defecto, incluso una ronda vinculada queda para revisión sin modificar evidencia',async()=>{
 const db=mock({data:[round]},{data:[{}]},{data:[]});
 assert.equal(await interruptPatrol(db,shift,end),'review');
 assert.equal(db.writes.length,0);
});

const {gpsDisplay}=lib('gps-display');
const reading={gpsCapturedAt:100000,gpsConfirmedAt:100000,location:{accuracy:12}};
test('Solo el acuse del mismo punto confirma la posición',()=>{
 assert.equal(gpsDisplay(reading,110000,true).ok,true);
 assert.equal(gpsDisplay({...reading,gpsConfirmedAt:99999},110000,true).label,'Envío pendiente');
 assert.equal(gpsDisplay(reading,110000,false).label,'Sin conexión');
 assert.equal(gpsDisplay(null,110000,true).label,'Esperando GPS');
});
test('Una ubicación vencida o futura no conserva la precisión ni la confirmación',()=>{
 for(const now of [190001,90000]){
   const state=gpsDisplay(reading,now,true);
   assert.equal(state.accuracy,null);
   assert.equal(state.ok,false);
 }
});
test('Inicio no abre otro GPS ni adivina el origen de la señal',()=>{
 assert.doesNotMatch(fs.readFileSync('src/app/operador/page.tsx','utf8'),/watchPosition|gpsSource|Señal Satelital/);
});
test('Restaurar permiso reactiva una sola vez y respeta pantalla oculta y finalización',async()=>{
 const {GPSTracker}=lib('gps-tracker',{'./geofence-center':lib('geofence-center'),'./db':{}});
 const prev=Object.getOwnPropertyDescriptor(globalThis,'navigator');
 const perm=Object.assign(new EventTarget(),{state:'denied'});
 let n=0,visible=true;
 const geo={watchPosition(){return ++n},clearWatch(){}};
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{geolocation:geo,permissions:{query:async()=>perm},onLine:false}});
 const tracker=new GPSTracker('turno1','recurso',()=>{},()=>{});
 tracker.visible=()=>visible;
 const change=state=>{perm.state=state;perm.dispatchEvent(new Event('change'))};
 try{
   tracker.isRunning=true;
   await tracker.monitorPermission();
   assert.equal(tracker.denied,true);
   change('granted');change('granted');assert.equal(n,1);
   change('denied');assert.equal(tracker.watchId,null);
   visible=false;change('granted');assert.equal(n,1);
   visible=true;tracker.handleVisibilityChange();assert.equal(n,2);
   await tracker.stop();change('denied');change('granted');assert.equal(n,2);
 }finally{
   if(prev)Object.defineProperty(globalThis,'navigator',prev);else delete globalThis.navigator;
 }
});
