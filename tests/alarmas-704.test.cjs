const {test}=require('node:test');
const assert=require('node:assert/strict');
const {compile}=require('./fixtures/libro-704.cjs');
const {alarmPoll}=compile('src/lib/alarm-poll.ts');
const {restoreLogin,sameAccount}=compile('src/lib/book-session.ts');
const guard={id:'guard',email:'guard@example.invalid'};
const tokens={access_token:'fake',refresh_token:'fake2'};
test('Sesión personal confirmada y PIN sin sesión',async()=>{
  let calls=0;
  const auth={async setSession(t){calls++;assert.deepEqual(t,tokens);return {data:{user:guard}}}};
  assert.equal(await restoreLogin(auth,guard,{access_token:'demo-token'}),false);
  assert.equal(calls,0);
  assert.equal(await restoreLogin(auth,guard,tokens),true);
  assert.equal(calls,1);
  assert.equal(sameAccount(guard,{...guard,email:guard.email.toUpperCase()}),true);
  assert.equal(sameAccount(guard,{...guard,email:''}),false);
});
test('Relevo, sesión incompleta y cuenta distinta',async()=>{
  let closed=0;
  const auth={setSession:async()=>({data:{user:{...guard,id:'other'}}}),
    async signOut(opts){assert.equal(opts.scope,'local');closed++}};
  await assert.rejects(restoreLogin(auth,guard,{access_token:'fake'}));
  await assert.rejects(restoreLogin(auth,guard,tokens));
  assert.equal(closed,1);
});
test('Veintiún avisos superpuestos, dos lecturas sin concurrencia',async()=>{
  let count=0,release;
  const p=alarmPoll(async()=>{
    if(++count===1)await new Promise(r=>release=r);
    return count===2;
  });
  const pending=p.wake();
  for(let i=0;i<20;i++)await p.wake();
  assert.equal(count,1);
  release();await pending;await p.wake();
  assert.equal(count,2);
});
test('El relevo cancela la lectura y descarta el aviso acumulado',async()=>{
  let count=0,release;
  const p=alarmPoll(async signal=>{
    count++;
    await new Promise(r=>release=r);
    assert.equal(signal.aborted,true);
    return false;
  });
  const pending=p.wake();await p.wake();p.stop();release();await pending;await p.wake();
  assert.equal(count,1);
});
test('Se puede volver a consultar tras una caída de red',async()=>{
  let calls=0;
  const p=alarmPoll(async()=>{if(++calls===1)throw Error('offline');return false});
  await assert.rejects(p.wake());await p.wake();
  assert.equal(calls,2);
});
