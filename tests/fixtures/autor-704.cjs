const assert=require('node:assert/strict');
const {compile,id,feed}=require('./libro-704.cjs');
// Solo para procesos de prueba. El cliente simulado nunca hace solicitudes externas.
process.env.NEXT_PUBLIC_SUPABASE_URL='https://test.invalid';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY='fixture';
const stamp='2026-12-29T06:10:00.000Z';
function writer(overrides={}){
  const actor={id:id(800),assigned_to:id(7),email:'test@example.invalid',status:'activo',current_objective_id:id(900),...overrides};
  const saved=new Map(),attempts=[];
  const db={
    auth:{getUser:async token=>({data:{user:token==='valid'?{id:id(7),email:'test@example.invalid',email_confirmed_at:'ok'}:null}})},
    from(name){
      const filters={};
      return {
        select(){return this},
        eq(k,v){filters[k]=v;return this},
        insert(row){assert.equal(name,'guard_book_entries');attempts.push(row);this.row=row;return this},
        async single(){
          const row=this.row;
          if(saved.has(row.id))return {error:{code:'23505'}};
          const data={created_at:stamp,...row};
          saved.set(row.id,data);
          return {data,error:null};
        },
        async maybeSingle(){
          if(name==='resources'){
            assert.equal(filters.assigned_to,id(7));
            return {data:actor,error:null};
          }
          assert.equal(filters.operator_id,actor.id);
          assert.equal(filters.objective_id,actor.current_objective_id);
          return {data:saved.get(filters.id),error:null};
        }
      };
    }
  };
  const {POST}=compile('src/app/api/guard-book/submit/route.ts',{
    '@/lib/book-identity':compile('src/lib/book-identity.ts'),
    '@/lib/book-delivery':compile('src/lib/book-delivery.ts'),'@/lib/book-feed':feed,
    '@supabase/supabase-js':{createClient:(url,key,opts)=>{
      assert.equal(url,'https://test.invalid');assert.equal(key,'fixture');
      assert.equal(opts.global.headers.Authorization,'Bearer valid');
      return db;
    }}
  });
  const submit=options=>POST(new Request('https://test.invalid/api/guard-book/submit',options));
  return {saved,attempts,submit};
}
module.exports={writer,stamp};
