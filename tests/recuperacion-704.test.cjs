const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compile,id,feed}=require('./fixtures/libro-704.cjs');
const owner={account:id(1),resource:id(2)};
const shiftId=id(3),now=Date.now();
const point={operator_id:id(2),objective_id:id(4),latitude:-31,longitude:-60,
  accuracy:10,timestamp:now-5000,source:'pending',pointId:id(5)};
const local={...point,shift_id:shiftId,status:'pending',id:1};
function fixture(patch={},fail=false){
 const s={operator_id:id(2),resource_id:id(2),objective_id:id(4),status:'completado',
   checkin_time:new Date(now-9000).toISOString(),checkout_time:new Date(now-1000).toISOString(),...patch};
 const store=new Map();
 const db={auth:{getUser:async()=>({data:{user:{id:id(1)}}})},from(t){
   assert.equal(t,'guard_shifts');
   return {select(){return this},eq(){return this},in(){return this},maybeSingle:async()=>({data:s})}
 }};
 const archive={from(t){
   assert.equal(t,'gps_recovery');
   return {async upsert(rows,options){
     assert.equal(options.ignoreDuplicates,true);
     for(const r of rows)if(!store.has(r.point_id))store.set(r.point_id,{...r,received_at:new Date().toISOString()});
     return {};
   },select(){return this},eq(){return this},in(){return fail?{error:true}:{data:[...store.values()]}}}
 }};
 const {POST}=compile('src/app/api/tracking/recover/route.ts',{
   '@/lib/operator-account':{accountClient:()=>db,linkedAccount:async()=>({id:id(2)}),personalRole:()=> 'operador'},
   '@/lib/book-feed':feed,'@supabase/supabase-js':{createClient:()=>archive}
 });
 return {store,post:(points=[point],auth=true)=>POST(new Request('https://test.invalid',{
   method:'POST',headers:auth?{Authorization:'Bearer test'}:{},body:JSON.stringify({shiftId,points})}))};
}
process.env.NEXT_PUBLIC_SUPABASE_URL='https://test.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY='simulated';
process.env.GPS_RECOVERY_ENABLED='true';
test('apagado por defecto y sin sesión no archiva',async()=>{
 const m=fixture();
 delete process.env.GPS_RECOVERY_ENABLED;
 assert.equal((await m.post()).status,503);
 process.env.GPS_RECOVERY_ENABLED='true';
 assert.equal((await m.post(undefined,false)).status,401);
 assert.equal(m.store.size,0);
});
test('rechaza otro legajo, turno abierto, puesto distinto, fechas y lotes fuera de rango',async()=>{
 for(const patch of [{status:'activo'},{resource_id:id(6)},{operator_id:id(8)},{checkout_time:null}]){
   const m=fixture(patch);assert.equal((await m.post()).status,409);assert.equal(m.store.size,0);
 }
 const m=fixture();
 for(const patch of [{timestamp:now},{timestamp:now-20000},{objective_id:id(7)},{operator_id:id(8)},{accuracy:0}]){
   assert.equal((await m.post([{...point,...patch}])).status,422);
 }
 assert.equal((await m.post(Array.from({length:41},(_,i)=>({...point,pointId:id(i)})))).status,400);
 assert.equal(m.store.size,0);
});
test('reintento idéntico devuelve la misma recepción, cambio de coordenadas no se confirma',async()=>{
 const m=fixture(),a=await (await m.post()).json();
 assert.equal(a.receipts.length,1);
 assert.deepEqual(await (await m.post()).json(),a);
 assert.equal((await (await m.post([{...point,latitude:-30}])).json()).receipts.length,0);
 assert.equal(m.store.size,1);
 assert.equal(m.store.get(point.pointId).captured_at,new Date(point.timestamp).toISOString());
});
test('fallo de relectura no entrega comprobante',async()=>{
 const m=fixture({},true);assert.equal((await m.post()).status,503);
});
function client(rows,user=owner.account){
 const db={transaction:async(_,__,fn)=>fn(),gps_points:{
   filter:fn=>({toArray:async()=>rows.filter(fn)}),get:async k=>rows.find(p=>p.id===k),
   update:async(k,patch)=>Object.assign(rows.find(p=>p.id===k),patch)}};
 return compile('src/lib/recover-gps.ts',{'./db':{db},'./supabase':{supabase:{auth:{
   getSession:async()=>({data:{session:{user:{id:user},access_token:'test'}}})}}}});
}
test('detecta sincronizados antiguos sin comprobante, excluye turno activo y otro usuario',()=>{
 const {eligible,batch}=client([]);
 assert.equal(eligible({...local,status:'synced',pointId:undefined},owner),true);
 assert.equal(eligible({...local,status:'synced'},owner),false);
 assert.equal(eligible(local,owner,shiftId),false);
 assert.equal(eligible({...local,operator_id:id(7)},owner),false);
 assert.equal(batch(Array(49).fill(local)).length,40);
 assert.equal(batch([local,{...local,shift_id:id(8)}]).length,1);
});
test('sin red conserva la copia y reutiliza el identificador, confirma solo el punto recibido',async()=>{
 const rows=[{...local,pointId:undefined,status:'synced'},{...local,id:2,pointId:id(9)}];
 const old=global.fetch;
 try{
   await assert.rejects(client(rows,id(8)).recover(owner));
   global.fetch=async()=>{throw Error('offline')};
   const c=client(rows);
   await assert.rejects(c.recover(owner));
   const key=rows[0].recoveryId;assert.ok(key);assert.ok(!rows[0].recoveryReceipt);
   global.fetch=async(_,req)=>{
     const body=JSON.parse(req.body);
     assert.equal(body.points[0].pointId,key);
     assert.equal(body.points[0].source,'legacy_unconfirmed');
     return Response.json({shiftId,receipts:[{pointId:key,receivedAt:new Date().toISOString()}]});
   };
   assert.equal(await c.recover(owner),1);
   assert.ok(rows[0].recoveryReceipt);assert.ok(!rows[1].recoveryReceipt);
   assert.equal(rows.length,2);
 }finally{global.fetch=old}
})
