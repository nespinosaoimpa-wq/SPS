const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compile,id,feed}=require('./fixtures/libro-704.cjs');
const time=compile('src/lib/shift-time.ts');
const geo=compile('src/lib/checkin-location.ts');
const min=60000;
const stamp=m=>new Date(m*min).toISOString();
test('descuenta una sola vez, recorta al turno y contempla salidas abiertas',()=>{
  const events=[[30,60],[15,45],[15,45],[-20,5],[110,null],[130,140],[80,79]]
    .map(([a,b])=>({exit_at:stamp(a),return_at:b===null?null:stamp(b)}));
  assert.deepEqual(time.shiftTime(0,120*min,events),{grossMins:120,abandonedMins:60,netMins:60,netHours:1});
});
test('al cerrar el saliente sigue visible el entrante, el programado no figura presente',()=>{
  const rows=[{status:'activo',checkout_time:null},{status:'active'},{status:'programado'},{status:'completado'}];
  assert.equal(rows.filter(time.onDuty).length,2);
  rows[0].checkout_time=stamp(1);
  assert.deepEqual(rows.filter(time.showCoverage),rows.slice(1,3));
  assert.deepEqual(rows.filter(time.onDuty),[rows[1]]);
});
const start=Date.now()-510*min;
function mock({patch={},failure='',count=0,conflict=false,stock=[],duplicate=false}={}){
 const actor={id:id(2),current_objective_id:id(3),current_shift_id:id(4)};
 const shift={id:id(4),operator_id:id(2),resource_id:id(2),objective_id:id(3),
   status:'activo',checkin_time:new Date(start).toISOString(),checkout_time:null,...patch};
 const writes=[],where=[];
 const db={auth:{getUser:async()=>({data:{user:{id:id(1)}}})},rpc:async()=>({}),from(table){
   let mode='read',row;
   const filters={};
   const q={eq(k,v){filters[k]=v;return q},is(k,v){filters[k]=v;return q},
     insert(v){mode='insert';row=v;return q},update(v){mode='update';row=v;return q},
     then(done){
       if(mode!=='read'){writes.push([table,row]);where.push(filters)}
       if(table===failure)return done({error:{code:'failed'}});
       if(duplicate&&table==='gps_tracking'&&mode==='insert')return done({error:{code:'23505'}});
       if(table==='guard_shifts'){
         if(mode==='update'){
           if(conflict)return done({data:null});
           Object.assign(shift,row);
         }
         return done({data:{...shift}});
       }
       if(table==='resource_inventory')return done({data:stock,count:stock.length});
       if(table==='geofencing_incidents')return done({data:[],count});
       if(table==='gps_tracking'&&mode==='read')return done({data:duplicate?{id:id(6)}:[{},{}],count:2});
       return done({data:{id:id(2)}});
     }};
   for(const key of ['select','single','maybeSingle','in','neq','gte','lte','order','or'])q[key]=()=>q;
   return q;
 }};
 const deps={'@/lib/operator-account':{accountClient:()=>db,linkedAccount:async()=>actor,personalRole:()=> 'operador'},
   '@/lib/book-feed':feed,'@/lib/checkin-location':geo,'@/lib/shift-time':time};
 const route=path=>{
   const {POST}=compile('src/app/api/'+path+'/route.ts',deps);
   return (data={},auth=true)=>POST(new Request('https://test.invalid',{method:'POST',
     headers:auth?{Authorization:'Bearer test'}:{},body:JSON.stringify({shift_id:id(4),items:[],
       shiftData:{id:id(4),operator_id:id(2)},pointId:id(6),timestamp:Date.now(),latitude:-31,longitude:-60,accuracy:9,...data})}));
 };
 return {close:route('shifts/checkout'),gps:route('tracking/update'),writes,where};
}
test('sin sesión, identidad cruzada, cambio de objetivo o incidentes incompletos no se escribe',async()=>{
 for(const options of [{patch:{operator_id:id(8)}},{patch:{resource_id:id(8)}},{patch:{objective_id:id(8)}},
   {count:1},{failure:'geofencing_incidents'},{failure:'resource_inventory'},{stock:[{id:id(9)}]}]){
   const m=mock(options);
   assert.equal((await m.close({},false)).status,401);
   assert.equal((await m.close()).ok,false);
   assert.equal(m.writes.length,0);
 }
});
test('reintento tras respuesta perdida conserva la salida, el libro y el turno nuevo',async()=>{
 const m=mock();
 const first=await (await m.close({notes:'Registro'})).json();
 assert.equal(first.durationMinutes,510);assert.equal(first.overtimeMinutes,30);
 assert.equal(first.shift.checkout_time,(await (await m.close()).json()).shift.checkout_time);
 assert.deepEqual(m.writes.map(x=>x[0]),['guard_shifts','resources','guard_book_entries','gps_history']);
 assert.equal(m.where[0].checkout_time,null);assert.equal(m.where[1].current_shift_id,id(4));
 assert.match(m.writes[2][1].content,/Registro/);
 assert.equal(m.writes[0][1].checkout_latitude,null);
});
test('cierre concurrente sin fila actualizada no produce escrituras secundarias',async()=>{
 const m=mock({conflict:true});assert.equal((await m.close()).status,409);assert.equal(m.writes.length,1);
});
test('reporte parcial se informa y genera alerta por faltante',async()=>{
 const m=mock({stock:[{id:id(7)}],failure:'inventory_handoffs'});
 const r=await (await m.close({items:[{item_id:id(7),condition:'faltante',name:'Radio'}]})).json();
 assert.equal(r.shift.status,'completado');assert.ok(r.pending.includes('inventario'));
 assert.equal(m.writes.find(([t])=>t==='guard_book_entries')[1][0].urgency,'alta');
});
test('GPS confirma el identificador, conserva hora y precisión y no mueve el mapa con datos antiguos',async()=>{
 const m=mock(),timestamp=Date.now()-120000;
 const r=await (await m.gps({timestamp})).json();
 assert.equal(r.pointId,id(6));assert.equal(m.writes.length,1);
 assert.equal(m.writes[0][1].accuracy_meters,9);assert.equal(m.writes[0][1].recorded_at,new Date(timestamp).toISOString());
 assert.equal((await (await mock({duplicate:true}).gps()).json()).success,true);
});
test('GPS sin persistencia o fuera del turno queda sin confirmar',async()=>{
 const m=mock({failure:'gps_tracking'});
 assert.equal((await m.gps({},false)).status,401);
 assert.equal((await m.gps({timestamp:start-1})).status,409);
 assert.equal((await m.gps({objective_id:id(9)})).status,409);
 assert.equal(m.writes.length,0);
 assert.equal((await (await m.gps()).json()).success,false);
 assert.equal(m.writes.length,1);
})
