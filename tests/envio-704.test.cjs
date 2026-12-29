const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compile,id}=require('./fixtures/libro-704.cjs');
const {deliver}=compile('src/lib/book-delivery.ts');
const row=Object.freeze({id:id(1),
  objective_id:id(2),resource_id:id(3),operator_id:id(3),
  entry_type:'novedad',content:'Ejemplo',urgency:'normal'});
const stored={...row,created_at:'2026-12-29T06:10:00.000Z'};
const conflict=async()=>({error:{code:'23505'}});
test('Alta normal sin lectura adicional',async()=>{
  let writes=0;
  await deliver(row,async r=>{writes++;assert.deepEqual(r,row);return {data:stored,error:null}},
    async()=>assert.fail('lectura innecesaria'));
  assert.equal(writes,1);
});
test('Corte antes de guardar, sin reintentos automáticos',async()=>{
  let calls=0;
  const insert=async r=>{
    assert.deepEqual(r,row);
    if(++calls===1)throw Error('offline');
    return {data:stored,error:null};
  };
  await assert.rejects(deliver(row,insert,assert.fail),/offline/);
  assert.equal(calls,1);
  await deliver(row,insert,assert.fail);
  assert.equal(calls,2);
});
test('Un conflicto solo confirma una coincidencia completa, con hora de base válida',async()=>{
  await deliver(row,conflict,async()=>({data:{...row,created_at:'2026-12-29T03:10:00-03:00'},error:null}));
  for(const key of Object.keys(stored)){
    const data={...stored,[key]:'distinto'};
    await assert.rejects(deliver(row,conflict,async()=>({data,error:null})),/verificar/);
  }
});
test('Sin lectura autorizada o sin registro se mantiene la duda',async()=>{
  for(const result of [{data:null,error:null},{data:stored,error:{code:'42501'}}])
    await assert.rejects(deliver(row,conflict,async()=>result),/verificar/);
  await assert.rejects(deliver(row,async()=>({error:{code:'42501'}}),assert.fail),/verificar/);
});
