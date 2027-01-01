const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
function load(name){
 const out={};
 const {outputText}=ts.transpileModule(fs.readFileSync('src/lib/'+name+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 new Function('exports',outputText)(out);
 return out;
}
const {photoIds,MAP_FIELDS,serializeRefresh}=load('map-load');
const {readTrace,classifyRound}=load('round-review');
test('No se envían fotos ni legajos en el refresco',()=>{
 assert.doesNotMatch(MAP_FIELDS,/avatar|salary|dni|documents|medical|phone|email/);
 for(const path of ['src/app/gerente/page.tsx','src/app/api/dashboard/map/route.ts']){
  const s=fs.readFileSync(path,'utf8');
  assert.match(s,/from\('resources'\).select\(MAP_FIELDS\)/);
  assert.doesNotMatch(s,/from\('resources'\).select\('\*'\)/);
 }
});
test('Fotos de turnos y objetivo seleccionado, sin confundir activo con fichado',()=>{
 const resources=[{id:'a',status:'activo',current_objective_id:'puesto'},{id:'b',assigned_to:'user'},{id:'c',current_shift_id:'turno'}];
 assert.deepEqual(photoIds(resources,[{operator_id:'user'}]),['b','c']);
 assert.deepEqual(photoIds(resources,[],'puesto'),['a','c']);
});
test('Una ráfaga de eventos pide una única repetición, sin solapar',async()=>{
 let n=0,release;
 const fetch=serializeRefresh(async()=>{if(++n===1)await new Promise(resolve=>release=resolve)});
 const job=fetch();await Promise.resolve(); fetch(false);fetch();fetch();assert.equal(n,1);
 release();await job;assert.equal(n,2);
});
test('Alarmas independientes del refresco del mapa y antes de pedir la foto',()=>{
 const code=fs.readFileSync('src/app/gerente/page.tsx','utf8');
 const handler=code.slice(code.indexOf('const handleEmergencyTrigger'),code.indexOf('const handleAcknowledgeEmergency'));
 assert.match(handler,/startCrazyHombreVivoAlarm\(\)/);
 assert.ok(handler.indexOf('startCrazyHombreVivoAlarm()')<handler.indexOf('await supabase'));
 assert.match(handler,/emergencyRef.current!==entry/);
 assert.match(code,/table: 'alarms'/);
 assert.match(code,/table: 'geofencing_incidents'/);
 assert.doesNotMatch(handler,/contact_phone/);
});
const time='2027-01-01T10:00:00Z';
const round={resource_id:'r',objective_id:'p',created_at:time};
const shifts=new Map([['s',{operator_id:'r',objective_id:'p',checkin_time:time,checkout_time:'2027-01-01T12:00:00Z'}]]);
const pt={shift_id:'s',created_at:time};
test('No modificar ni completar el historial',()=>{
 assert.equal(classifyRound(Object.freeze(round),[pt],shifts),'Turno cerrado · sin fin de rondín');
 assert.equal(classifyRound(round,[],shifts),'Sin trazas para vincular');
 assert.match(classifyRound(round,[pt,{...pt,shift_id:null}],shifts),/vínculo/);
 assert.match(classifyRound({...round,resource_id:null},[pt],shifts),/recurso/);
 assert.match(classifyRound(round,[{...pt,created_at:'2027-01-01T13:00:00Z'}],shifts),/horarios/);
 assert.match(classifyRound(round,[pt],new Map([['s',{}]])),/sin egreso/);
});
function fake(list){
 return {from(){return {select(){return this},in(){return this},order(){return this},range(a,b){return {data:list.slice(a,b+1),count:list.length}}}}};
}
test('No truncar trazas y rechazar páginas repetidas',async()=>{
 const rows=Array.from({length:1030},(_,id)=>({id}));
 assert.equal((await readTrace(fake(rows),['r'])).length,1030);
 await assert.rejects(readTrace(fake([...rows,rows[0]]),['r']));
});
test('Un acuse mientras llega la foto no vuelve a abrir la emergencia',async()=>{
 const code=fs.readFileSync('src/app/gerente/page.tsx','utf8');
 const body=code.slice(code.indexOf('  const handleEmergencyTrigger'),code.indexOf('  const handleAcknowledgeEmergency'));
 const js=ts.transpileModule(body+'\nreturn handleEmergencyTrigger;', {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const ref={current:null},events=[];
 let release;
 const db={from(){return {select(){return this},eq(){return this},maybeSingle(){return new Promise(resolve=>release=resolve)}}}};
 const run=new Function('useCallback','emergencyRef','setActiveEmergency','startCrazyHombreVivoAlarm','supabase',js)(f=>f,ref,e=>events.push(e.id),()=>events.push('audio simulado'),db);
 const pending=run({id:4,operator_id:'ficticio'});
 assert.deepEqual(events,[4,'audio simulado']);
 ref.current=null;
 release({data:{name:'ficticio'}});
 await pending;
 assert.deepEqual(events,[4,'audio simulado']);
});
