const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compile,id}=require('./fixtures/libro-704.cjs');
const geo=compile('src/lib/checkin-location.ts');
const center={latitude:-31.6,longitude:-60.7,geofence_radius_meters:70};
const now=Date.now();
const position=(meters=0)=>({latitude:center.latitude+meters*180/(6371000*Math.PI),
  longitude:center.longitude,accuracy:12,capturedAt:now});
test('geocerca de 70 metros sin ampliar el radio con la incertidumbre',()=>{
  for(const distance of [0,35,69.99])assert.equal(geo.checkPosition(position(distance),center,now).status,'inside');
  for(const distance of [70.01,75,140])assert.equal(geo.checkPosition(position(distance),center,now).status,'outside');
});
test('sin lectura válida, reciente o con centro no configurado no se confirma',()=>{
  for(const patch of [{accuracy:0},{accuracy:71},{accuracy:null},{latitude:NaN},{longitude:181},
    {latitude:0,longitude:0},{capturedAt:now-30001},{capturedAt:now+5001}]){
    assert.equal(geo.checkPosition({...position(),...patch},center,now).status,'retry');
  }
  for(const site of [null,{...center,geofence_radius_meters:0},{...center,latitude:null}])
    assert.equal(geo.checkPosition(position(),site,now).status,'configuration');
});
function api({site=center,active=[],actorPatch={},failLog=false}={}){
  const actor={id:id(2),current_objective_id:id(3),...actorPatch};
  const user={id:id(1)},writes=[];
  const db={auth:{getUser:async token=>({data:{user:token==='valid'?user:null}})},from(name){
    let mode='read',row;
    const q={select(){return q},eq(){return q},in(){return q},is(){return q},limit(){return q},
      maybeSingle(){return q},single(){return q},
      insert(r){mode='insert';row=r;writes.push([name,r]);return q},
      update(r){mode='update';row=r;writes.push([name,r]);return q},
      then(done){return done({data:mode==='read'?(name==='objectives'?site:active):row,
        error:failLog&&name==='guard_book_entries'?{message:'offline'}:null})}
    };return q;
  }};
  const {POST}=compile('src/app/api/shifts/checkin/route.ts',{
    '@/lib/operator-account':{accountClient:()=>db,linkedAccount:async()=>actor,personalRole:()=> 'operador'},
    '@/lib/checkin-location':geo,'@/lib/book-feed':require('./fixtures/libro-704.cjs').feed
  });
  const post=(patch={},token='valid')=>POST(new Request('https://test.invalid',{method:'POST',
    headers:{Authorization:'Bearer '+token},body:JSON.stringify({...position(10),attemptId:id(7),objective_id:id(3),...patch})}));
  return {post,writes};
}
test('fichaje rechazado sin escrituras ante falta de sesión, GPS o asignación',async()=>{
  const {post,writes}=api();
  assert.equal((await post({},'')).status,401);
  assert.equal((await post({objective_id:id(4)})).status,403);
  assert.equal((await post(position(75))).status,403);
  assert.equal((await post({accuracy:90})).status,422);
  assert.equal((await post({capturedAt:0})).status,422);
  assert.equal(writes.length,0);
  const missing=api({site:null});
  assert.equal((await missing.post()).status,503);
  assert.equal(missing.writes.length,0);
});
test('solo el recurso verificado queda en el turno y en el libro',async()=>{
  const {post,writes}=api();
  const res=await post({operator_id:id(999)});
  assert.equal(res.status,200);
  assert.equal((await res.json()).shift.operator_id,id(2));
  assert.equal(writes.length,3);
  assert.equal(writes[2][1].resource_id,id(2));
  assert.equal('assigned_to' in writes[1][1],false);
  assert.equal('current_objective_id' in writes[1][1],false);
});
test('un turno abierto se recupera y los conflictos no generan otra entrada',async()=>{
  const shift={id:id(8),objective_id:id(3),resource_id:id(2),checkin_time:new Date(now).toISOString()};
  const prior=api({active:[shift]});
  assert.equal((await (await prior.post()).json()).shift.id,shift.id);
  assert.equal(prior.writes.length,0);
  for(const active of [[shift,shift],[{...shift,objective_id:id(5)}]]){
    const conflict=api({active});
    assert.equal((await conflict.post()).status,409);
    assert.equal(conflict.writes.length,0);
  }
  const partial=api({failLog:true});
  assert.match((await (await partial.post()).json()).warning,/No repitas/);
});
test('reconexión, temporizador y alta simultáneos no duplican la transmisión',async()=>{
  const shift=id(7),op=id(2);
  const rows=[{id:1,shift_id:shift,operator_id:op,status:'pending'},
    {id:2,shift_id:id(6),operator_id:op,status:'pending'},
    {id:3,shift_id:shift,operator_id:id(8),status:'pending'}];
  const points={where:k=>({equals:v=>({and:fn=>({limit:()=>({toArray:async()=>rows.filter(r=>r[k]===v&&fn(r))})})})}),
    get:async n=>rows.find(r=>r.id===n),update:async(n,p)=>Object.assign(rows[n-1],p)};
  const {GPSTracker}=compile('src/lib/gps-tracker.ts',{'./db':{db:{gps_points:points}}});
  const g=new GPSTracker(shift,op,()=>{},()=>{});
  const descriptor=Object.getOwnPropertyDescriptor(global,'navigator');
  Object.defineProperty(global,'navigator',{configurable:true,value:{onLine:true}});
  try{
    g.isRunning=true;
    const sent=[];
    g.transmitToServer=async row=>{sent.push(row.id);await new Promise(r=>setImmediate(r));return true};
    await Promise.all([g.syncPendingPoints(),g.syncPendingPoints(),g.sendStoredPoint(1)]);
    await g.syncPendingPoints();
    assert.deepEqual(sent,[1]);
    assert.deepEqual(rows.map(r=>r.status),['synced','pending','pending']);
    g.isRunning=false;rows[0].status='pending';await g.syncPendingPoints();
    assert.deepEqual(sent,[1]);
  }finally{
    if(descriptor)Object.defineProperty(global,'navigator',descriptor);else delete global.navigator;
  }
});

test('sin red el punto se conserva, al reconectar se confirma y no se reenvía',async()=>{
  const row={id:55,operator_id:id(2),shift_id:id(7),status:'pending'};
  const points={where:()=>({equals:()=>({and:fn=>({limit:()=>({toArray:async()=>[row].filter(fn)})})})}),
    get:async()=>row,update:async(_,patch)=>Object.assign(row,patch)};
  const {GPSTracker}=compile('src/lib/gps-tracker.ts',{'./db':{db:{gps_points:points}}});
  const old=Object.getOwnPropertyDescriptor(global,'navigator');
  Object.defineProperty(global,'navigator',{configurable:true,value:{onLine:false}});
  try{
    const g=new GPSTracker(row.shift_id,row.operator_id,()=>{},()=>{});
    g.isRunning=true;
    let calls=0;
    g.transmitToServer=async()=>++calls>1;
    await g.syncPendingPoints();assert.equal(calls,0);
    navigator.onLine=true;
    await g.syncPendingPoints();assert.equal(row.status,'pending');
    await g.syncPendingPoints();await g.syncPendingPoints();
    assert.equal(row.status,'synced');assert.equal(calls,2);
  }finally{
    if(old)Object.defineProperty(global,'navigator',old);else delete global.navigator;
  }
});

test('la aceptación de GPS pertenece a la cuenta y al legajo',()=>{
  const key=geo.consentKeyFor('a','1');
  assert.notEqual(key,'704_gps_consent');
  assert.notEqual(key,geo.consentKeyFor('b','1'));
  assert.notEqual(key,geo.consentKeyFor('a','2'));
  assert.equal(key,geo.consentKeyFor('a','1'));
});
