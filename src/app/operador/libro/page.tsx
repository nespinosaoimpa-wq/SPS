'use client';

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Book, ArrowLeft, Search, Shield, Calendar, Clock,
  AlertTriangle, CheckCircle2, Info, Filter, Send, Loader2,
  AlertCircle, MessageSquare, Zap, RefreshCw, Globe
} from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import Link from 'next/link';
import type { Draft } from '@/lib/book-delivery';
import { sameAccount } from '@/lib/book-session';
import { useShift } from '@/components/providers/ShiftProvider';
import { useAuth } from '@/components/providers/AuthProvider';
import { useBook } from '@/lib/use-book-feed';
import { supabase } from '@/lib/supabase';
import { resolveOperatorProfileDirect } from '@/lib/profile-resolver';
import { cn } from '@/lib/utils';

// ─── Tipos de novedad ────────────────────────────────────────────────────────
const FORM_ENTRY_TYPES = [
  { id: 'novedad',   label: 'Novedad',   color: 'text-blue-500',   bg: 'bg-blue-500/10',   border: 'border-blue-200', icon: Info },
  { id: 'incidente', label: 'Incidente', color: 'text-amber-500',  bg: 'bg-amber-500/10',  border: 'border-amber-200', icon: Shield },
  { id: 'emergencia',label: 'Emergencia',color: 'text-red-500',    bg: 'bg-red-500/10',    border: 'border-red-200',  icon: AlertTriangle },
  { id: 'ronda',     label: 'Ronda',     color: 'text-emerald-500',bg: 'bg-emerald-500/10',border: 'border-emerald-200', icon: Clock },
] as const;

const ALL_ENTRY_TYPES = [
  ...FORM_ENTRY_TYPES,
  { id: 'libro_guardia', label: 'Libro Guardia', color: 'text-primary',     bg: 'bg-primary/10',     border: 'border-primary/20', icon: Book },
  { id: 'fichaje',       label: 'Fichaje',       color: 'text-purple-500',  bg: 'bg-purple-500/10',  border: 'border-purple-200', icon: CheckCircle2 },
] as const;

type EntryTypeId = (typeof FORM_ENTRY_TYPES)[number]['id'];

// ─── Helper ──────────────────────────────────────────────────────────────────
const getTypeConfig = (type: string) =>
  ALL_ENTRY_TYPES.find((t) => t.id === type) ?? ALL_ENTRY_TYPES[0];

// ─── Component ───────────────────────────────────────────────────────────────
export default function GuardBookPage() {
  const {user,session} = useAuth();
  const {shiftData,isShiftActive} = useShift();
  const shift = shiftData as any;
  const identity = JSON.stringify([user?.id,user?.email,session?.user.id,session?.user.email,
    isShiftActive,shift?.id,shift?.shift_id,shift?.operator_id,shift?.resource_id,
    shift?.objective_id,shift?.current_objective_id]);
  return <BookView key={identity} />;
}

function BookView() {
  const { isShiftActive, shiftData, theme } = useShift();
  const { user } = useAuth();

  const [resolvedObjective, setResolvedObjective] = useState<any>(null);

  // Fallback resolution for guards when shift is not yet started or shiftData is hydrating
  useEffect(() => {
    let isMounted = true;
    const resolveProfile = async () => {
      const candidateId = user?.id || (shiftData as any)?.operator_id || (shiftData as any)?.resource_id;
      if (!candidateId && !user?.email) return;

      try {
        const profile = await resolveOperatorProfileDirect(candidateId || 'guest', user?.email, true);
        if (isMounted && profile) {
          if (profile.assignedObjective) {
            setResolvedObjective(profile.assignedObjective);
          }
        }
      } catch (err) {
        console.warn('[GuardBook] Profile resolution fallback warning:', err);
      }
    };

    resolveProfile();
    return () => { isMounted = false; };
  }, [user?.id, user?.email, shiftData]);

  const objectiveId =
    (shiftData as any)?.objective_id ||
    (shiftData as any)?.current_objective_id ||
    resolvedObjective?.id ||
    null;

  const objectiveName =
    (shiftData as any)?.objective_name ||
    resolvedObjective?.name ||
    null;

  const [searchQuery,  setSearchQuery]  = useState('');
  const [activeFilter, setActiveFilter] = useState<string>('all');
  const [filterDate,   setFilterDate]   = useState('');

  // ── Form State ──────────────────────────────────────────────────────────
  const [newContent,   setNewContent]   = useState('');
  const [newType,      setNewType]      = useState<EntryTypeId>('novedad');
  const [submitting,   setSubmitting]   = useState(false);
  const [submitError,  setSubmitError]  = useState<string | null>(null);

  const inFlight=React.useRef(false);
  const [pending,setPending]=useState<Draft|null>(null);
  const [receipt,setReceipt]=useState<{id:string;created_at:string}|null>(null);
  const mounted=React.useRef(false);
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false};
  },[]);

  // ── Fetch Entries ────────────────────────────────────────────────────────
  const {rows:filtered,refresh,canPublish,loading,status,pager,hasMore}=useBook({
    objective:objectiveId,from:filterDate,to:filterDate,
    type:activeFilter==='all'?undefined:activeFilter,search:searchQuery.trim()
  },false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlight.current || !canPublish || !newContent.trim() || !objectiveId) return;
    inFlight.current=true;
    let attempt=pending;

    setReceipt(null);
    setSubmitting(true);
    setSubmitError(null);

    try {
      const {data:{session}} = await supabase.auth.getSession();
      if (!mounted.current) return;
      if (!session?.access_token || !sameAccount(session.user,user)) {
        setSubmitError('Revisá la cuenta y el turno antes de guardar.');
        return;
      }
      if (pending && pending.objective_id!==objectiveId) {
        setSubmitError('Cambió la asignación. Verificá el envío anterior con supervisión.');
        return;
      }
      const entry=pending ?? {
        id:crypto.randomUUID(), objective_id:objectiveId,
        entry_type:newType, content:newContent.trim()
      };
      attempt=entry;
      setPending(entry);
      const res=await fetch('/api/guard-book/submit',{
        method:'POST',cache:'no-store',
        headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},
        body:JSON.stringify(entry)
      });
      if(!mounted.current) return;
      if(res.status===403 || res.status===401){
        if(!pending) setPending(null);
        setSubmitError('No se confirmó el envío. Revisá tu cuenta personal y la asignación con supervisión.');
        return;
      }
      const saved=await res.json();
      if(!res.ok || saved.id!==entry.id || !Number.isFinite(Date.parse(saved.created_at)))
        throw Error('Sin comprobante');
      setReceipt(saved);
      setPending(null);
      setNewContent('');
      // El canal confirma el alta sin volver a descargar el historial.
    } catch {
      setSubmitError(attempt
        ? 'Envío sin confirmar. Reintentá en esta pantalla antes de salir o cambiar de turno.'
        : 'No se pudo iniciar el envío. Revisá la sesión y la conexión.');
    } finally {
      inFlight.current=false;
      setSubmitting(false);
    }
  };

  return (
    <div
      className={cn(
        'min-h-screen pb-32 transition-colors duration-500',
        theme === 'dark' ? 'bg-[#0a0a0a] text-white' : 'bg-gray-50 text-gray-900'
      )}
    >
      {/* ── Top Header ── */}
      <div
        className={cn(
          'p-6 pb-10 rounded-b-[2.5rem] shadow-xl relative overflow-hidden transition-colors',
          theme === 'dark' ? 'bg-zinc-900 border-b border-white/5' : 'bg-gray-900 text-white'
        )}
      >
        <div className="max-w-3xl mx-auto space-y-4">
          <div className="flex items-center justify-between">
            <Link
              href="/operador"
              className="flex items-center gap-2 text-xs font-bold text-gray-400 hover:text-white transition-colors"
            >
              <ArrowLeft size={16} /> Volver al Inicio
            </Link>
            <div className="flex items-center gap-2">
              <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span className="text-[10px] font-black uppercase text-emerald-400">Canal Directo Con Control</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-primary/20 border border-primary/30 flex items-center justify-center text-primary">
              <Book size={24} />
            </div>
            <div>
              <h1 className="text-2xl font-black uppercase tracking-tight italic">
                Libro de Guardia e Instrucciones
              </h1>
              <p className="text-xs text-gray-400 font-medium">
                {objectiveName ? (
                  <span className="text-primary font-bold">Puesto: {objectiveName} · </span>
                ) : null}
                Novedades del Puesto · Órdenes de Gerencia e Incidentes en Vivo
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* ── Content ── */}
      <div className="max-w-3xl mx-auto px-4 -mt-4 relative z-10 space-y-6">
        {status}
        {/* ── New Entry Form ── */}
        <Card
          className={cn(
            'p-5 border shadow-2xl rounded-3xl transition-colors',
            theme === 'dark' ? 'bg-zinc-900/90 border-white/10' : 'bg-white border-gray-200'
          )}
        >
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-gray-400">
                Escribir Novedad u Observación
              </span>
              <div className="flex gap-1.5 overflow-x-auto">
                {FORM_ENTRY_TYPES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    disabled={submitting || !!pending}
                    onClick={() => setNewType(t.id)}
                    className={cn(
                      'px-3 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1 border',
                      newType === t.id
                        ? `${t.bg} ${t.color} ${t.border}`
                        : 'border-transparent text-gray-400 hover:text-gray-200'
                    )}
                  >
                    <t.icon size={12} />
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <textarea
              readOnly={submitting || !!pending}
              disabled={!canPublish && !newContent}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="Escribí tu novedad del servicio aquí..."
              rows={3}
              className={cn(
                'w-full p-4 rounded-2xl text-sm font-medium border resize-none focus:outline-none focus:ring-2 focus:ring-primary/30 transition-all',
                theme === 'dark'
                  ? 'bg-zinc-950 border-white/10 text-white placeholder-gray-600'
                  : 'bg-gray-50 border-gray-200 text-gray-900 placeholder-gray-400'
              )}
            />

            {receipt && <p role="status" className="break-words text-sm font-bold text-emerald-600">
              Novedad registrada el {new Date(receipt.created_at).toLocaleString('es-AR',{
                timeZone:'America/Argentina/Buenos_Aires',hour12:false
              })} (Argentina) · ID {receipt.id}
            </p>}
            {submitError && (
              <div role="alert" className="text-xs text-red-500 font-bold">
                {submitError}
                {pending && <button type="button" className="block mt-2 underline"
                  onClick={()=>{
                    if(!window.confirm('La novedad podría estar guardada. Revisá el libro antes de volver a escribirla. ¿Cerrar este borrador sin reenviarlo?')) return;
                    setPending(null);
                    setSubmitError(null);
                    setNewContent('');
                  }}>Cerrar este borrador</button>}
              </div>
            )}

            <div className="flex justify-end">
              <Button
                type="submit"
                disabled={!canPublish || submitting || !newContent.trim()}
                className="h-11 px-6 rounded-2xl font-black text-xs uppercase tracking-widest bg-primary text-black hover:bg-primary/90 flex items-center gap-2 shadow-lg disabled:opacity-40"
              >
                {submitting ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                <span>{submitting?'Enviando…':pending?'Reintentar envío':'Enviar Novedad'}</span>
              </Button>
            </div>
          </form>
        </Card>

        {/* ── Search and Filter Controls ── */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar en el libro de guardia..."
              className={cn(
                'w-full h-11 pl-11 pr-4 rounded-2xl text-xs font-medium border focus:outline-none focus:ring-2 focus:ring-primary/30',
                theme === 'dark'
                  ? 'bg-zinc-900 border-white/10 text-white placeholder-gray-600'
                  : 'bg-white border-gray-200 text-gray-900 placeholder-gray-400'
              )}
            />
          </div>

          <div className="flex gap-2">
            <input
              type="date"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
              className={cn(
                'h-11 px-3 rounded-2xl text-xs font-bold border focus:outline-none',
                theme === 'dark' ? 'bg-zinc-900 border-white/10 text-white' : 'bg-white border-gray-200 text-gray-900'
              )}
            />

            <button
              onClick={refresh}
              className={cn(
                'h-11 w-11 flex items-center justify-center rounded-2xl border shrink-0',
                theme === 'dark' ? 'bg-zinc-900 border-white/10 text-white' : 'bg-white border-gray-200 text-gray-900'
              )}
            >
              <RefreshCw size={16} />
            </button>
          </div>
        </div>

        {hasMore && !filtered.length && <p>Sin coincidencias en este tramo. Podés seguir buscando.</p>}
        {/* ── Entries Timeline ── */}
        <div className="space-y-3">
          {loading ? (
            <div className="p-12 text-center text-xs font-bold text-gray-400 uppercase tracking-widest flex items-center justify-center gap-2">
              <Loader2 size={18} className="animate-spin text-primary" /> Cargando novedades...
            </div>
          ) : !objectiveId ? (
            <Card
              className={cn(
                'p-12 text-center border-dashed rounded-3xl space-y-3',
                theme === 'dark' ? 'bg-zinc-900/40 border-white/10' : 'bg-white border-gray-200'
              )}
            >
              <AlertCircle size={40} className="mx-auto text-amber-500" />
              <p className="text-xs font-black uppercase tracking-widest text-amber-500">
                Sin Objetivo Asignado
              </p>
              <p className="text-xs text-gray-400 font-medium max-w-sm mx-auto">
                No se detectó un objetivo asignado a tu cuenta. Contactá a tu supervisor o control operativo para vincular tu puesto.
              </p>
            </Card>
          ) : status && filtered.length===0 ? null : filtered.length === 0 && !hasMore ? (
            <Card
              className={cn(
                'p-12 text-center border-dashed rounded-3xl space-y-3',
                theme === 'dark' ? 'bg-zinc-900/40 border-white/10' : 'bg-white border-gray-200'
              )}
            >
              <Book size={40} className="mx-auto text-gray-400" />
              <p className="text-xs font-black uppercase tracking-widest text-gray-400">
                Sin novedades registradas
              </p>
              <p className="text-xs text-gray-500 font-medium">
                Las novedades registradas por la guardia o instrucciones de gerencia aparecerán aquí en vivo.
              </p>
            </Card>
          ) : (
            filtered.map((entry) => {
              const typeCfg = getTypeConfig(entry.entry_type);
              const isManager = (entry.content || '').includes('[GERENTE]');
              const dateObj = new Date(entry.created_at);

              return (
                <motion.div
                  key={entry.source+'/'+entry.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={cn(
                    'p-5 rounded-3xl border shadow-lg space-y-3 relative overflow-hidden transition-all',
                    isManager
                      ? 'bg-amber-500/10 border-amber-500/30'
                      : theme === 'dark'
                      ? 'bg-zinc-900/80 border-white/10'
                      : 'bg-white border-gray-200'
                  )}
                >
                  {isManager && (
                    <div className="absolute top-0 left-0 right-0 h-1 bg-amber-500" />
                  )}

                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          'px-2.5 py-1 rounded-xl text-[9px] font-black uppercase tracking-wider flex items-center gap-1 border',
                          isManager
                            ? 'bg-amber-500 text-black border-amber-400'
                            : `${typeCfg.bg} ${typeCfg.color} ${typeCfg.border}`
                        )}
                      >
                        <typeCfg.icon size={12} />
                        {isManager ? '📌 INSTRUCCIÓN GERENCIA' : typeCfg.label}
                      </span>

                      <span className="text-[10px] font-bold text-gray-400 uppercase">
                        {entry.resources?.name || (isManager ? 'Control Operativo' : 'Guardia')}
                      </span>
                    </div>

                    <span className="text-[10px] font-mono font-bold text-gray-400">
                      {dateObj.toLocaleDateString('es-AR')} {dateObj.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })} hs
                    </span>
                  </div>

                  <p className={cn('text-sm font-bold leading-relaxed', isManager ? 'text-amber-200' : theme === 'dark' ? 'text-white' : 'text-gray-900')}>
                    {entry.content}
                  </p>

                  {entry.image_url && (
                    <a
                      href={entry.image_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-black text-primary underline pt-1"
                    >
                      📷 Ver Fotografía Adjunta
                    </a>
                  )}
                </motion.div>
              );
            })
          )}
          {pager}
        </div>
      </div>
    </div>
  );
}
