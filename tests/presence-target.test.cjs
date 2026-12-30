const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs'),out={};
new Function('exports',ts.transpileModule(fs.readFileSync('src/lib/presence-target.ts','utf8'),
 {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(out);
const check=(alarm,active=true)=>out.matchesPresenceRequest(alarm,active,'puesto',['perfil','recurso']);
test('sin guardia no se recibe ni el pedido general',()=>{
  assert.equal(check({operator_id:'all'},false),false);
  assert.equal(check({operator_id:'recurso'},false),false);
});
test('mismo puesto no sustituye al destinatario explícito',()=>{
  assert.equal(check({operator_id:'otro',objective_id:'puesto'}),false);
  assert.equal(check({operator_id:'recurso',objective_id:'otro'}),false);
  assert.equal(check({resource_id:'recurso',objective_id:'puesto'}),true);
  assert.equal(check({operator_id:'perfil'}),true);
});
test('pedido colectivo explícito o acotado al puesto',()=>{
  assert.equal(check({operator_id:'all'}),true);
  assert.equal(check({objective_id:'puesto'}),true);
  assert.equal(check({objective_id:'otro'}),false);
  assert.equal(check({}),false);
});
test('un vencimiento o un aviso común no reinicia la cuenta regresiva',()=>{
  for(const kind of ['hombre_vivo_sin_respuesta','general','panico'])
    assert.equal(check({type:kind,operator_id:'recurso'}),false);
  assert.equal(check({alarm_type:'hombre_vivo_solicitud',operator_id:'recurso'}),true);
});