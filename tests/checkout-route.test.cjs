const ts=require('typescript'),assert=require('node:assert/strict'),fs=require('node:fs'),{test}=require('node:test');
function route({closed=false,fail=false,round='none',archive=false}={}){
 const out={},writes=[],shift={id:'s',status:closed?'completado':'activo',checkin_time:new Date(Date.now()-3600000).toISOString(),checkout_time:closed?new Date().toISOString():null,operator_id:'r',objective_id:'o'};
 const db={from(name){
   const q={select(){return q},eq(){return q},is(){return q},or(){return q},single(){return {data:shift}},update(values){writes.push([name,values]);if(name==='guard_shifts')Object.assign(shift,values);return q},insert(values){writes.push([name,values]);return {error:null}}};return q;
 }};
 const deps={'next/server':{NextResponse:Response},'@/lib/supabase-server':{createServiceClient:()=>db},'@/lib/archive-gps':{archiveGPS:async()=>{if(archive)throw Error();return 'stored'}},'@/lib/checkout-patrol':{interruptPatrol:async()=>{if(fail)throw Error();return round}}};
 new Function('exports','require',ts.transpileModule(fs.readFileSync('src/app/api/shifts/checkout/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(out,k=>deps[k]);
 return {writes,call:async()=>await (await out.POST({json:async()=>({shift_id:'s'})})).json()};
}
test('Egreso sin GPS y reintento sin duplicar libro ni pisar la salida',async()=>{
 const r=route();const first=await r.call();assert.equal(first.shift.status,'completado');assert.equal((await r.call()).alreadyClosed,true);assert.equal(r.writes.filter(x=>x[0]==='guard_book_entries').length,1);
});
test('Egreso previo sin escrituras',async()=>{const r=route({closed:true});await r.call();assert.equal(r.writes.length,0)});
test('Falla de archivo y ronda no deshace fichaje',async()=>{const r=route({fail:true,archive:true});const result=await r.call();assert.equal(result.patrolClosure,'review');assert.equal(result.shift.status,'completado');assert.match(r.writes.at(-1)[1].content,/Revisar/)});
test('Distingue interrupción en libro',async()=>{const r=route({round:'interrupted'});await r.call();assert.match(r.writes.at(-1)[1].content,/interrumpido/)});
