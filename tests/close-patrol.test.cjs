const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs'),out={};
new Function('exports',ts.transpileModule(fs.readFileSync('src/lib/close-patrol.ts','utf8'),
 {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(out);
const end=new Date().toISOString();
function db(first){
 const writes=[],filters=[];
 return {writes,filters,from(table){assert.equal(table,'patrol_rounds');return this},
 update(data){writes.push(data);return this},eq(k,v){filters.push([k,v]);return this},
 select(){return this},async single(){return first&&writes.length===1?first:{data:{id:'r',...writes.at(-1)}}}};
}
test('cierre único, mismo instante en las tres columnas, solo la ronda activa',async()=>{
 const d=db();await out.closePatrol(d,'r',end);
 assert.deepEqual(d.filters,[['id','r'],['status','active']]);
 assert.deepEqual(d.writes,[{status:'completed',end_at:end,ended_at:end,round_end:end}]);
});
test('no inventar un cierre si faltan filas, hay error o se recibe otra ronda',async()=>{
 for(const reply of [{data:null},{error:{code:'403'}},{data:{id:'otro',status:'completed',end_at:end}}]){
  const d=db(reply);await assert.rejects(out.closePatrol(d,'r',end,{avg_speed:1}));
  assert.equal(d.writes.length,1);
 }
});
test('reintentar sin métricas únicamente ante columna opcional no disponible',async()=>{
 const d=db({error:{code:'42703'}});await out.closePatrol(d,'r',end,{avg_speed:1});
 assert.equal(d.writes.length,2);assert.equal(d.writes[1].avg_speed,undefined);
});
