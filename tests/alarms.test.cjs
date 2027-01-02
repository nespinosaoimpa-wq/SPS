const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
function load(name){
 const out={};
 const {outputText}=ts.transpileModule(fs.readFileSync('src/lib/'+name+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 new Function('exports',outputText)(out);
 return out;
}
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
test('Un evento duplicado mantiene una sola sirena y una sola suscripción',async()=>{
 const code=fs.readFileSync('src/app/gerente/page.tsx','utf8');
 assert.equal(code.match(/table: 'alarms'/g).length,1);
 const source=code.slice(code.indexOf('  const handleEmergencyTrigger'),code.indexOf('  const handleAcknowledgeEmergency'));
 const js=ts.transpileModule(source+'\nreturn handleEmergencyTrigger;', {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
 const ref={current:null},events=[];
 let release;
 const db={from(){return {select(){return this},eq(){return this},maybeSingle(){return new Promise(resolve=>release=resolve)}}}};
 const run=new Function('useCallback','emergencyRef','setActiveEmergency','startCrazyHombreVivoAlarm','supabase',js)(f=>f,ref,e=>events.push(e.id),()=>events.push('audio'),db);
 const pending=run({id:'uno',operator_id:'prueba'});
 const again=run({id:'uno',operator_id:'prueba'});
 assert.deepEqual(events,['uno','audio']);
 ref.current=null;
 release({data:null});
 await Promise.all([pending,again]);
});
