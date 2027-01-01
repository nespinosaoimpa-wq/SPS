const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
function load(name){
 const out={};
 const {outputText}=ts.transpileModule(fs.readFileSync('src/lib/'+name+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 new Function('exports',outputText)(out);
 return out;
}
const {readTrace,classifyRound}=load('round-review');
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
test('Aislar turnos, puntos tardíos y rondines sin evidencia sin escrituras',async()=>{
 const {reviewPage}=load('round-review');
 const rows=['uno','dos','tres'].map(id=>({...round,id}));
 const points=[{...pt,id:1,round_id:'uno'},{...pt,id:2,round_id:'dos',created_at:'2027-01-01T15:00:00Z'}];
 const db={from(name){
  if(name==='patrol_trace')return fake(points).from();
  assert.equal(name,'guard_shifts');
  return {select(){return this},in(key,ids){assert.deepEqual(ids,['s']);return {data:[{...shifts.get('s'),id:'s'}]}}};
 }};
 const result=await reviewPage(db,rows);
 assert.deepEqual(result.map(r=>r.review),['Turno cerrado · sin fin de rondín','Revisar horarios de las trazas','Sin trazas para vincular']);
 assert.equal(rows[0].review,undefined);
});
