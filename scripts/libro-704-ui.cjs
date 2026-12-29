// Ejecutar como proceso independiente desde la raíz. Solo datos ficticios.
const esbuild=require('esbuild'),fs=require('node:fs'),path=require('node:path');

const {fixture,data}=require('../tests/fixtures/libro-704.cjs');
const records=data.map((row,i)=>({...row,content:'PRUEBA-'+(i+1)+'-FIN'}));
globalThis.makeReader=role=>fixture(role,'active',records);
globalThis.testRows=records;
globalThis.second={email:'b@example.invalid',id:'11111111-2222-4333-8444-000000000801',token:'second'};
globalThis.nextReader=role=>fixture(role,'active',[{...records[0],resource_id:globalThis.second.id,content:'TURNO NUEVO'}],globalThis.second);
globalThis.mode='valid';
const tmp=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'sps-ui-'));
fs.writeFileSync(path.join(tmp,'motion.js'),"const React=require('react');export const motion=new Proxy({},{get:(_,k)=>k});export const AnimatePresence=React.Fragment");
const aliases=Object.fromEntries(['@/lib/supabase','@/components/providers/AuthProvider','@/components/providers/ShiftProvider','@/lib/profile-resolver','next/link'].map(k=>[k,path.join(tmp,'fake.js')]));
fs.writeFileSync(aliases['next/link'],`
export const user={email:'test@example.invalid',id:'guard'};
const shiftData={operator_id:'guard',objective_id:'11111111-2222-4333-8444-000000000900'};
const session=()=>globalThis.mode==='second'?{user:globalThis.second,access_token:'second'}:globalThis.mode==='pin'?null:{user:globalThis.mode==='handoff'?{...user,id:'other'}:user,access_token:'valid'};
export const useAuth=()=>({user:globalThis.mode==='second'?globalThis.second:user,session:session()}),useShift=()=>({shiftData:globalThis.mode==='second'?{...shiftData,operator_id:globalThis.second.id}:shiftData,isShiftActive:true,theme:'light'});
export const resolveOperatorProfileDirect=async()=>null;
export default 'a';
export const supabase={auth:{getSession:async()=>({data:{session:session()}})},
  from:name=>globalThis.fakeBook(name),
  channel:()=>({on(_,f,cb){if(f.table==='guard_book_entries')globalThis.send=cb;return this},subscribe(cb){globalThis.status704=cb;cb('SUBSCRIBED')}}),
  removeChannel:()=>{}};
`);
const src=`
import React from 'react';
import {createRoot} from 'react-dom/client';
import Manager from './src/app/gerente/libro/page';
import Operator from './src/app/operador/libro/page';
const wait=()=>new Promise(resolve=>setTimeout(resolve,180));
const id=globalThis.testRows[0].id;
let reads=[];
globalThis.fetch=async(url,options)=>{
  if(url!=='/api/guard-book/feed')throw Error('Servicio no simulado');
  const f=JSON.parse(options.body); reads.push(f);
  const {code,...body}=await globalThis.readMock(f,options.headers.Authorization.split(' ')[1]);
  return Response.json(body,{status:code})
};
const root=createRoot(document.body);
const check=(ok,label)=>{if(!ok)throw Error(label+' '+JSON.stringify(reads))};
async function run(){
  for(const Component of [Manager,Operator]){
    globalThis.mode='valid';
    globalThis.readMock=globalThis.makeReader(Component===Manager?'Gerente':'vigilador');
    reads=[];root.render(<Component/>);await wait();await wait();
    check(document.body.innerText.includes('PRUEBA-1-FIN'),'inicio');
    const older=document.body.find(b=>b.tagName==='BUTTON' && b.innerText.includes('Cargar registros'));
    check(older,'botón');older.click();await wait();
    check(document.body.innerText.includes('PRUEBA-31-FIN'),'página');
    globalThis.testRows[0].content='CAMBIO';
    globalThis.readMock=globalThis.makeReader(Component===Manager?'Gerente':'vigilador');
    globalThis.send({new:{id}});await wait();
    check(document.body.innerText.includes('CAMBIO')&&!document.body.innerText.includes('PRUEBA-1-FIN'),'reemplazo');
    check(reads.filter(r=>!r.catalog).length===3 && reads.at(-1).event.id===id,'consulta puntual');
    const draft=document.body.find(b=>b.tagName==='TEXTAREA');
    if(Component===Operator){
      check(draft,'campo de novedad');
      draft[Object.keys(draft).find(k=>k.startsWith('__reactProps'))].onChange({target:{value:'BORRADOR DEL TURNO'}});
      await wait();
      check(draft.value==='BORRADOR DEL TURNO','carga de borrador');
    }
    const notify=globalThis.status704;
    notify('CHANNEL_ERROR');await wait();
    check(document.body.innerText.includes('interrumpida'),'aviso de corte');
    globalThis.testRows[0].content='RECUPERADA';
    globalThis.readMock=globalThis.makeReader(Component===Manager?'Gerente':'vigilador');
    notify('SUBSCRIBED');notify('SUBSCRIBED');await wait();await wait();
    check(document.body.innerText.includes('RECUPERADA')&&!document.body.innerText.includes('interrumpida'),'recuperación sin evento');
    check(reads.filter(r=>!r.catalog).length===4 && !reads.at(-1).cursor,'una sola primera página');
    if(Component===Operator)check(draft.value==='BORRADOR DEL TURNO' && draft===document.body.find(b=>b.tagName==='TEXTAREA'),'borrador del mismo guardia');
    window.fire('offline');await wait();
    check(document.body.innerText.includes('Sin conexión'),'aviso de red');
    window.fire('online');window.fire('online');await wait();
    check(reads.filter(r=>!r.catalog).length===5 && document.body.innerText.includes('RECUPERADA'),'retorno de red');
    notify('TIMED_OUT');
    globalThis.readMock=async()=>({code:503,error:'Servicio de prueba interrumpido'});
    notify('SUBSCRIBED');await wait();
    check(document.body.innerText.includes('Servicio de prueba interrumpido'),'error de recuperación visible');
    globalThis.readMock=globalThis.makeReader(Component===Manager?'Gerente':'vigilador');
    const retry=document.body.find(b=>b.tagName==='BUTTON' && b.innerText.includes('Reintentar'));
    check(retry,'reintento disponible');retry.click();await wait();
    check(document.body.innerText.includes('RECUPERADA'),'recuperación manual');
    if(Component===Operator)check(draft.value==='BORRADOR DEL TURNO','borrador tras falla');
    if(Component===Operator){
      const saved=new Map(),attempts=[];
      let loseReply=true;
      globalThis.fakeBook=name=>{
        check(name==='guard_book_entries','tabla de escritura');
        const filters={};
        return {
          async insert(row){
            attempts.push(row);
            const key=row.id || crypto.randomUUID();
            if(saved.has(key))return {error:{code:'23505'}};
            saved.set(key,{...row,id:key});
            if(loseReply){loseReply=false;throw Error('respuesta perdida')}
            return {error:null};
          },
          select(){return this},
          eq(k,v){filters[k]=v;return this},
          async maybeSingle(){
            check(!!filters.id && !!filters.objective_id,'consulta acotada');
            return {data:saved.get(filters.id),error:null};
          }
        };
      };
      const props=el=>el[Object.keys(el).find(k=>k.startsWith('__reactProps'))];
      const send=()=>props(document.body.find(b=>b.tagName==='FORM')).onSubmit({preventDefault(){}});
      await send();await wait();
      check(saved.size===1 && draft.value==='BORRADOR DEL TURNO','respuesta perdida');
      await send();await wait();
      check(saved.size===1 && !draft.value,'un registro después de reintentar');
      check(attempts[0].id && attempts.every(r=>r.id===attempts[0].id && r.created_at===attempts[0].created_at),'misma identidad y fecha');
      props(draft).onChange({target:{value:'BORRADOR DEL TURNO'}});await wait();
      await Promise.all([send(),send()]);await wait();
      check(saved.size===2 && attempts.at(-1).id!==attempts[0].id,'doble clic y nueva novedad idéntica');
      props(draft).onChange({target:{value:'BORRADOR DEL TURNO'}});await wait();
    }
    const lastChannel=globalThis.status704;
    let resume;
    const reader=globalThis.readMock;
    globalThis.readMock=async(...args)=>{
      await new Promise(resolve=>resume=resolve);
      return reader(...args);
    };
    globalThis.send({new:{id}});await wait();
    check(!!resume,'lectura en curso');
    globalThis.mode='second';
    globalThis.readMock=globalThis.nextReader(Component===Manager?'Gerente':'vigilador');
    root.render(<Component/>);await wait();
    resume();lastChannel('SUBSCRIBED');await wait();
    check(document.body.innerText.includes('TURNO NUEVO')&&!document.body.innerText.includes('RECUPERADA'),'respuesta tardía del primer usuario');
    if(Component===Operator)check(!document.body.find(b=>b.tagName==='TEXTAREA').value,'nuevo guardia sin borrador de A');
    for(const mode of ['pin','handoff']){
      globalThis.mode=mode;
      root.render(<Component/>);await wait();
      check(!document.body.innerText.includes('TURNO NUEVO') && document.body.innerText.includes('sesión verificada'),mode);
      if(Component===Operator){
        const field=document.body.find(b=>b.tagName==='TEXTAREA');
        check(field && field!==draft && !field.value,'sin borrador ajeno');
      }
      check(reads.filter(r=>!r.catalog).length===9,'sin consultas al perder sesión');
    }
    globalThis.testRows[0].content='PRUEBA-1-FIN';
  }
  root.unmount(); console.log('SPS_OK',ComponentLabel);
}
const ComponentLabel='Gerente y operador con DOM simulado';
run().catch(e=>{console.error(e);process.exitCode=1});
`;
try{
  aliases['framer-motion']=path.join(tmp,'motion.js');
  const build=esbuild.buildSync({metafile:true,stdin:{contents:src,resolveDir:process.cwd(),loader:'tsx'},alias:aliases,tsconfig:'tsconfig.json',
    bundle:true,nodePaths:[path.dirname(path.dirname(require.resolve('react/package.json')))],jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},outfile:path.join(tmp,'ui.js')});
  const rejected=Object.keys(build.metafile.inputs).filter(p=>/src\/lib\/supabase|src\/lib\/profile-resolver|src\/components\/providers\//.test(p));
  if(rejected.length)throw Error('El ensayo incluyó dependencias reales: '+rejected.join(','));
  // Adaptador mínimo en memoria. No intenta medir estilos ni el motor del navegador.
  class Element {
    constructor(name,text=''){
      this.nodeType=name==='#text'?3:1;
      this.tagName=this.nodeName=name.toUpperCase();
      this.nodeValue=text;
      this.children=[];
      this.ownerDocument=global.document;
      this.namespaceURI='http://www.w3.org/1999/xhtml';
      this.style={setProperty(){}};
    }
    setAttribute(k,v){this[k]=v}
    removeAttribute(k){delete this[k]}
    addEventListener(){}
    removeEventListener(){}
    get firstChild(){return this.children[0]||null}
    get lastChild(){return this.children.at(-1)||null}
    get options(){return this.children}
    appendChild(n){this.children.push(n);n.parentNode=this}
    removeChild(n){this.children=this.children.filter(x=>x!==n)}
    insertBefore(n,b){this.children.splice(this.children.indexOf(b),0,n);n.parentNode=this}
    set textContent(t){this.nodeValue=t;this.children=[]}
    get textContent(){return this.innerText}
    get innerText(){return this.nodeValue+this.children.map(x=>x.innerText).join(' ')}
    find(f){if(f(this))return this;for(const x of this.children){const r=x.find(f);if(r)return r}}
    click(){this[Object.keys(this).find(k=>k.startsWith('__reactProps'))].onClick()}
  }
  global.document={nodeType:9,createElement:n=>new Element(n),createElementNS:(_,n)=>new Element(n),
    createTextNode:t=>new Element('#text',t),addEventListener(){},removeEventListener(){}};
  document.body=new Element('main');
  document.documentElement=new Element('html');
  const events=new EventTarget();
  global.window={HTMLIFrameElement:class{},addEventListener:events.addEventListener.bind(events),
    removeEventListener:events.removeEventListener.bind(events),fire:name=>events.dispatchEvent(new Event(name)),document};
  document.defaultView=window;
  require(path.join(tmp,'ui.js'));
}finally{fs.rmSync(tmp,{force:true,recursive:true})}
