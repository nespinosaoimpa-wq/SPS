const {test}=require('node:test');
const assert = require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup(shift='shift-001'){
  const watches=new Map(),rows=new Map(),updates=[],confirmed=[],timers=new Map();
  const doc=Object.assign(new EventTarget(),{visibilityState:'visible'}),win=new EventTarget();
  let serial=0,now=1700000000000;
  const nav={onLine:false,geolocation:{
    watchPosition(ok,err,opts){watches.set(++serial,{ok,err,opts});return serial},
    clearWatch(id){watches.delete(id)}
  }};
  const table={
    async add(row){const id=rows.size+1;rows.set(id,{...row,id});return id},
    async get(id){return rows.get(id)},
    async update(id,x){Object.assign(rows.get(id),x)},
    where(){return this},equals(){return this},and(fn){this.filter=fn;return this},
    limit(){return this},async toArray(){return [...rows.values()].filter(this.filter)}
  };
  function compile(name,deps={}){
    const code=ts.transpileModule(fs.readFileSync('src/lib/'+name+'.ts','utf8'),
      {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    const out={};
    new Function('exports','require','navigator','window','document','setTimeout','clearTimeout','Date','fetch',code)(
      out,k=>deps[k],nav,win,doc,fn=>{timers.set(++serial,fn);return serial},id=>timers.delete(id),
      class extends Date{static now(){return now}},()=>{throw Error('network disabled')});
    return out;
  }
  const {GPSTracker}=compile('gps-tracker',{'./db':{db:{gps_points:table}},'./geofence-center':compile('geofence-center')});
  const tr=new GPSTracker(shift,'operator',u=>updates.push(u),()=>{},
    {id:'site',location:{lat:-31,lng:-60},radius:60});
  tr.onReceipt=t=>confirmed.push(t);
  return {tr,nav,win,watches,rows,updates,confirmed,timers,
    advance:ms=>now+=ms,watch:()=>[...watches.values()][0],
    visibility:s=>{doc.visibilityState=s;doc.dispatchEvent(new Event('visibilitychange'))},
    fix:(age=0,latitude=-31)=>({timestamp:now-age,coords:{latitude,longitude:-60,accuracy:10}})};
}
test('volver a la pantalla crea un solo observador y descarta callbacks viejos',async()=>{
  const f=setup();await f.tr.start();const first=f.watch();
  f.visibility('hidden');assert.equal(f.watches.size,0);
  f.visibility('visible');f.win.dispatchEvent(new Event('pageshow'));
  assert.equal(f.watches.size,1);
  first.ok(f.fix());f.watch().ok(f.fix(31000));assert.equal(f.updates.length,0);
  f.watch().ok(f.fix());f.advance(5000);f.watch().ok(f.fix());assert.equal(f.updates.length,1);
  await f.tr.stop();f.visibility('visible');assert.equal(f.watches.size+f.timers.size,0);
});
test('un GPS silencioso se reinicia una vez y respeta permisos denegados',async()=>{
  const f=setup();await f.tr.start();const old=f.watch();
  f.advance(91000);await [...f.timers.values()][0]();assert.notEqual(old,f.watch());
  f.watch().err({code:3});assert.equal(f.watch().opts.enableHighAccuracy,false);
  f.watch().err({code:1});f.visibility('visible');assert.equal(f.watches.size,0);
  f.nav.permissions={query:async()=>({state:'granted'})};f.visibility('visible');await tick();
  assert.equal(f.watches.size,1);await f.tr.stop();
});
test('una interrupción no completa la espera de abandono y una salida sostenida sí',async()=>{
  const f=setup();let exits=0;f.tr.handleAbandonment=()=>exits++;await f.tr.start();
  const outside=()=>f.watch().ok(f.fix(0,-31.01));
  outside();f.visibility('hidden');f.advance(45000);f.visibility('visible');outside();
  f.advance(95000);outside();assert.equal(exits,0);f.advance(32000);outside();
  assert.equal(exits,1);f.visibility('hidden');f.visibility('visible');assert.equal(f.tr.alertTriggered,true);
  await f.tr.stop();
});
test('sin red queda pendiente y sólo se confirma al recibir respuesta válida',async()=>{
  const f=setup();await f.tr.start();f.watch().ok(f.fix());await tick();
  assert.equal(f.updates[0].syncStatus,'offline');assert.equal(f.rows.get(1).status,'pending');
  f.nav.onLine=true;f.tr.transmitToServer=async()=>false;
  f.win.dispatchEvent(new Event('online'));await tick();assert.deepEqual(f.confirmed,[]);
  f.tr.transmitToServer=async()=>'ack';await f.tr.syncPendingPoints();
  assert.deepEqual(f.confirmed,[f.updates[0].timestamp]);await f.tr.stop();
});
test('una respuesta tardía no confirma otro punto ni un turno terminado',async()=>{
  const f=setup(),acks=[];f.nav.onLine=true;f.tr.transmitToServer=()=>new Promise(r=>acks.push(r));
  await f.tr.start();f.watch().ok(f.fix());await tick();f.advance(65000);f.watch().ok(f.fix());await tick();
  acks[0]('old');await tick();assert.deepEqual(f.confirmed,[]);
  await f.tr.stop();acks[1]('late');await tick();assert.deepEqual(f.confirmed,[]);
});
test('la validación previa al fichaje no graba puntos ni dispara avisos',async()=>{
  const f=setup('pending_validation');let warnings=0;f.tr.handleGeofenceWarning=()=>warnings++;
  await f.tr.start();f.watch().ok(f.fix(0,-31.01));await tick();
  assert.equal(f.updates.length,1);assert.equal(f.rows.size+warnings,0);await f.tr.stop();
});
test('libera el bloqueo de pantalla si se concede después del cierre',async()=>{
  const f=setup();let grant,released=false;f.nav.wakeLock={request:()=>new Promise(r=>grant=r)};
  await f.tr.start();await f.tr.stop();grant({release:async()=>{released=true}});await tick();assert.ok(released);
});

test('la cola de red lenta no impide recuperar el GPS ni duplica envíos',async()=>{
  const f=setup();let release,calls=0;
  f.rows.set(1,{id:1,status:'pending',operator_id:'operator',shift_id:'shift-001'});
  f.tr.transmitToServer=()=>{calls++;return new Promise(resolve=>{release=resolve})};
  f.nav.onLine=true;
  await f.tr.start();await tick();
  const old=f.watch();
  assert.equal(calls,1);
  assert.equal(f.timers.size,1);
  f.advance(91000);
  const [id,run]=[...f.timers.entries()][0];f.timers.delete(id);run();
  assert.notEqual(f.watch(),old);
  f.win.dispatchEvent(new Event('online'));await tick();
  assert.equal(calls,1);assert.equal(f.watches.size,1);
  await f.tr.stop();release('received');await tick();
  assert.equal(f.timers.size,0);assert.deepEqual(f.confirmed,[]);
});
test('al volver no se acepta una posición de antes de reactivar el GPS',async()=>{
  const f=setup();await f.tr.start();f.visibility('hidden');
  f.advance(18000);f.visibility('visible');
  f.watch().ok(f.fix(14000,-31.01));
  assert.equal(f.updates.length,0);assert.equal(f.tr.isCurrentlyOutside,false);
  f.watch().ok(f.fix());await tick();
  assert.equal(f.updates.length,1);assert.equal(f.rows.size,1);
  await f.tr.stop();
});
test('eventos sucesivos de reconexión no reenvían el mismo punto',async()=>{
  const f=setup();await f.tr.start();f.watch().ok(f.fix());await tick();
  let calls=0;f.tr.transmitToServer=async()=>{calls++;await tick();return 'ack'};
  f.nav.onLine=true;
  for(let i=0;i<5;i++)f.win.dispatchEvent(new Event('online'));
  await tick();await tick();await f.tr.syncPendingPoints();
  assert.equal(calls,1);assert.deepEqual(f.confirmed,[f.updates[0].timestamp]);
  await f.tr.stop();
});
