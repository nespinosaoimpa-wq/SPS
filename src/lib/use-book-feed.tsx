'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import {sameAccount} from '@/lib/book-session';
import {supabase} from '@/lib/supabase';
import {books,combine,collectReport,Cursor,Filters,Read,rowKey,uuid} from '@/lib/book-feed';
import {useAuth} from '@/components/providers/AuthProvider';

async function requestPage(f:Read, account:string, signal?:AbortSignal) {
  const {data:{session}}=await supabase.auth.getSession();
  if (!session || !account || !sameAccount(session.user, JSON.parse(account)))
    throw Error('El libro requiere una sesión verificada. Volvé a ingresar.');
  const res=await fetch('/api/guard-book/feed',{
    method:'POST',cache:'no-store',signal,
    headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
    body:JSON.stringify(f)
  });
  const result=await res.json();
  if (!res.ok) throw Error(result.error || 'No se pudo consultar el libro.');
  if (f.catalog) return result;
  return {...result,rows:result.rows.map((r:any)=>({...r,
    resources:result.people[r.resource_id],objectives:result.sites[r.objective_id]}))};
}

export function useBook(filters:Filters, manager:boolean) {
  const {user,session}=useAuth();
  // No mezclar el usuario local de un relevo con otra sesión abierta en el dispositivo.
  const account=session?.access_token && sameAccount(session.user,user)
    ? JSON.stringify({id:session.user.id,email:session.user.email?.trim().toLowerCase()}) : '';
  const [revision,reload]=useState(0);
  const refresh=useCallback(()=>reload(v=>v+1),[]);
  const [error,setError]=useState('');
  const [confirmed,setConfirmed]=useState('');
  const [pending,setPending]=useState(true);
  const [more,setMore]=useState(false);
  const [exporting,setExporting]=useState(false);
  const [catalog,setCatalog]=useState<{account:string,items:any[]}>({account:'',items:[]});
  const [catalogError,setCatalogError]=useState('');
  const [term,setTerm]=useState(filters.search);
  useEffect(()=>{
    const t=setTimeout(()=>setTerm(filters.search),320);
    return ()=>clearTimeout(t);
  },[filters.search]);
  const key=JSON.stringify({filters:{...filters,search:term},account,manager,revision});
  const [view,setView]=useState<{key:string,rows:any[],next:Cursor|null}>({key:'',rows:[],next:null});
  const control=useRef<AbortController|null>(null);
  const loadMore=useRef<()=>void>(()=>{});

  useEffect(()=>{
    if (!manager || !account) return;
    const abort=new AbortController();
    setCatalogError('');
    requestPage({catalog:true},account,abort.signal).then(r=>{
      if (!abort.signal.aborted) setCatalog({account,items:r.objectives});
    }).catch(()=>{if(!abort.signal.aborted)setCatalogError('No se pudieron cargar los objetivos.')});
    return ()=>abort.abort();
  },[manager,account,revision]);

  useEffect(()=>{
    const {filters:f}=JSON.parse(key) as {filters:Filters};
    const abort=new AbortController();
    control.current=abort;
    const signal=abort.signal;
    setError('');
    setMore(false);
    setExporting(false);
    setView({key,rows:[],next:null});
    if (!account) {
      setPending(false);
      setError('El libro requiere una sesión verificada. Ingresá con tu cuenta personal. Si solo tenés PIN, contactá al supervisor.');
      return ()=>abort.abort();
    }
    if (!manager && !f.objective) {
      setPending(false);
      return ()=>abort.abort();
    }
    setConfirmed('');
    setPending(true);
    let next:Cursor|null=null;
    let busy=false;
    const changed=new Set<string>();
    const queue=new Map<string,NonNullable<Read['event']>>();
    let draining=false;
    const fail=(e:any)=>{
      if(!signal.aborted) setError(e.message || 'Error de sincronización. Actualizá el libro.');
    };
    const drain=async()=>{
      if(draining) return;
      draining=true;
      while(queue.size && !signal.aborted) {
        const [id,event]=queue.entries().next().value!;
        queue.delete(id);
        try {
          const result=await requestPage({...f,event},account,signal);
          if(signal.aborted) break;
          changed.add(id);
          setView(v=>v.key===key ? {...v,rows:combine(v.rows.filter(r=>rowKey(r)!==id),result.rows)} : v);
        } catch(e){fail(e)}
      }
      draining=false;
    };
    const read=async()=>{
      if (busy || signal.aborted) return;
      busy=true;
      setMore(true);
      try {
        const page=await requestPage({...f,cursor:next||undefined},account,signal);
        if (signal.aborted) return;
        setConfirmed(key);
        next=page.next;
        const rows=page.rows.filter((r:any)=>!changed.has(rowKey(r)));
        setView(v=>v.key===key ? {key,rows:combine(v.rows,rows),next:page.next} : v);
      } catch(e){fail(e)}
      finally {
        busy=false;
        if(!signal.aborted){setPending(false);setMore(false)}
      }
    };
    loadMore.current=()=>{if(next) void read()};
    let first=false;
    const initial=()=>{if(!first && !signal.aborted){first=true;void read()}};
    const timer=setTimeout(initial,1000);
    const channel=supabase.channel('book-'+crypto.randomUUID());
    for (const source of books) {
      channel.on('postgres_changes',{event:'*',schema:'public',table:source,
        ...(f.objective ? {filter:'objective_id=eq.'+f.objective} : {})},payload=>{
          if(signal.aborted) return;
          const id=(payload.new as any)?.id || (payload.old as any)?.id;
          if(!uuid(id)) return;
          queue.set(rowKey({source,id}),{source,id});
          void drain();
        });
    }
    channel.subscribe(status=>{
      if (status==='SUBSCRIBED') initial();
      if(!signal.aborted && ['CHANNEL_ERROR','TIMED_OUT','CLOSED'].includes(status))
        setError('Conexión en vivo interrumpida. Actualizá para conciliar.');
    });
    return ()=>{abort.abort();clearTimeout(timer);void supabase.removeChannel(channel)};
  },[key,account,manager]);

  const report=async(write:(rows:any[])=>void, popup?:Window|null)=>{
    const signal=control.current?.signal;
    setExporting(true);
    try {
      const rows=await collectReport(cursor=>requestPage({...filters,report:true,cursor},account,signal));
      if(signal?.aborted) {popup?.close();return}
      write(rows);
    } catch(e:any) {
      popup?.close();
      if (!signal?.aborted) setError(e.message || 'Exportación incompleta.');
    } finally {if (!signal?.aborted) setExporting(false)}
  };

  const ready=view.key===key;
  const message=error || catalogError;
  const status=message ? <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{message}
    <button className="ml-3 underline" onClick={refresh}>Reintentar</button></p> : null;
  const pager=ready && view.next ? <button disabled={more} onClick={()=>loadMore.current()}
    className="my-4 w-full rounded-xl bg-slate-800 p-3 text-sm font-bold text-white">
    {more?'Cargando…':filters.search?'Continuar búsqueda en registros anteriores':'Cargar registros anteriores'}</button> : null;
  return {canPublish:!!account && confirmed===key && ready && !pending,rows:ready?view.rows:[],objectives:catalog.account===account?catalog.items:[],
    loading:pending||!ready||filters.search!==term,refresh,report,exporting,status,pager,hasMore:ready&&!!view.next};
}
