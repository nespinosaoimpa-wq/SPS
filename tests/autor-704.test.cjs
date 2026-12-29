const {test}=require('node:test');
const assert=require('node:assert/strict');
const {id}=require('./fixtures/libro-704.cjs');
const {writer,stamp}=require('./fixtures/autor-704.cjs');
const draft={id:id(1),objective_id:id(900),entry_type:'incidente',content:'Prueba de turno'};
const request=(body=draft,auth='Bearer valid')=>({method:'POST',headers:{Authorization:auth},body:JSON.stringify(body)});
test('Autor de la asignación, hora de base y recibo original tras reintento',async()=>{
  const {attempts,saved,submit}=writer();
  for(let i=0;i<2;i++){
    const res=await submit(request());
    assert.equal(res.status,200);
    assert.equal(res.headers.get('cache-control'),'private, no-store');
    assert.deepEqual(await res.json(),{id:draft.id,resource_id:id(800),created_at:stamp});
  }
  assert.equal(saved.size,1);
  assert.equal(attempts.length,2);
  for(const r of attempts){
    assert.equal('created_at' in r,false);
    assert.equal(r.operator_id,id(800));assert.equal(r.resource_id,id(800));assert.equal(r.urgency,'alta');
  }
  assert.equal((await submit(request({...draft,content:'Otro hecho'}))).status,503);
  assert.equal(saved.get(draft.id).content,draft.content);
});
test('El formulario no puede fijar autor, hora ni urgencia',async()=>{
  const {attempts,submit}=writer();
  for(const field of ['created_at','resource_id','operator_id','urgency']){
    const res=await submit(request({...draft,[field]:field==='created_at'?'2038-12-29T12:00:00Z':id(9)}));
    assert.equal(res.status,400);
  }
  assert.equal(attempts.length,0);
});
test('Sin cuenta, con otra asignación o con baja, no se escribe',async()=>{
  assert.equal((await writer().submit(request(draft,''))).status,401);
  for(const patch of [{assigned_to:null},{assigned_to:id(8)},{email:'b@example.invalid'},{status:'baja'},{current_objective_id:id(123)}]){
    const {attempts,submit}=writer(patch);
    assert.equal((await submit(request())).status,403);
    assert.equal(attempts.length,0);
  }
});
