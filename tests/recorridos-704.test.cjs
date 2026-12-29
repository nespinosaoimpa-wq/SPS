const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript'),fs=require('node:fs');
const mod={};
new Function('exports',ts.transpileModule(fs.readFileSync('src/lib/round-geometry.ts','utf8'),
 {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(mod);
const {roundGeometry:g,roundEnd,readRound}=mod;
const p=(s,n=s)=>({created_at:new Date(1700000000000+s*1000).toISOString(),latitude:-30,longitude:-60+n/1000});
test('conserva el recorrido inverso por hora, sin ordenar por nombre de punto',()=>{
 const a=Array.from({length:10},(_,i)=>p(i,10-i));
 assert.deepEqual(g(a.slice().reverse()).lines,[a.map(r=>[r.longitude,r.latitude])]);
});
test('no une registros empatados ni interpola atravesando una interrupción',()=>{
 const a=g([p(1),p(2),p(3),p(3,4),p(5),p(6),p(97),p(98)]);
 assert.equal(a.points.length,8);assert.equal(a.ambiguous,2);assert.equal(a.gaps,1);
 assert.deepEqual(a.lines.map(l=>l.length),[2,2,2]);
 assert.equal(g([p(1),p(91)]).lines.length,1);
});
test('ubicaciones inválidas, hora faltante, un solo punto y vacío',()=>{
 assert.equal(g([p(1),{...p(2),latitude:null},p(3)]).lines.length,0);
 assert.equal(g([p(1),p(2),{...p(3),created_at:null}]).lines.length,0);
 assert.equal(g([p(1)]).lines.length,0);assert.equal(g([]).points.length,0);
 assert.equal(g([p(1)]).points[0].accuracy,null);
});
test('los tres formatos de cierre son reconocidos y no se inventa un fin',()=>{
 for(const k of ['end_at','ended_at','round_end'])assert.equal(roundEnd({[k]:'fecha'}),'fecha');
 assert.equal(roundEnd({status:'active'}),null);
});
function client(n,fail=false){
 let pages=0;
 const db={from(table){let first=0,last=0;
   return {select(){return this},eq(k,v){if(table==='patrol_trace')assert.equal(v,'round');return this},
     order(){return this},range(a,b){first=a;last=b;return this},
     abortSignal(){
       if(table==='patrol_rounds')return this;
       pages++;
       return {error:fail,count:n,data:Array.from({length:Math.min(n,last+1)-first},(_,i)=>p(i+first))};
     },single(){return {data:{telemetry_path:[{lat:-31,lng:-61,timestamp:1700000000000}]}}}
   }
 }};
 return {db,pages:()=>pages};
}
test('paginación estable y rechazo de consultas incompletas',async()=>{
 const c=client(1001),ctrl=new AbortController(),load=x=>readRound(x.db,'site','round',ctrl.signal);
 assert.equal((await load(c)).length,1001);assert.equal(c.pages(),3);
 await assert.rejects(load(client(10,true)));await assert.rejects(load(client(5001)));
 assert.equal((await load(client(0)))[0].latitude,-31);
});
test('al cambiar de rondín la consulta cancelada no entrega datos al mapa',async()=>{
 const ctrl=new AbortController(),c=client(1001);
 const started=readRound(c.db,'site','round',ctrl.signal);ctrl.abort();
 assert.equal(await started,null);assert.equal(c.pages(),1);
});
