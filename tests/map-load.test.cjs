const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),ts=require('typescript');
function load(name){
 const out={};
 const {outputText}=ts.transpileModule(fs.readFileSync('src/lib/'+name+'.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 new Function('exports',outputText)(out);
 return out;
}
const {photoIds,MAP_FIELDS,serializeRefresh}=load('map-load');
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
