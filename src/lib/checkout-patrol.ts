import type { SupabaseClient } from '@supabase/supabase-js';

type Shift = {id:string; operator_id:string; objective_id:string; checkin_time:string};

// Solo al confirmar una salida nueva. Conservar los puntos y distinguir interrupción de cumplimiento.
export async function interruptPatrol(db:SupabaseClient, shift:Shift, end:string, allowInterruption = false) {
  if (!shift.id || !shift.operator_id || !shift.objective_id ||
      !(Date.parse(shift.checkin_time) <= Date.parse(end))) return 'review';
  const signal = AbortSignal.timeout(3500);
  const {data: rounds, error} = await db.from('patrol_rounds')
    .select('id,operator_id,resource_id').eq('resource_id',shift.operator_id)
    .eq('objective_id',shift.objective_id).eq('status','active')
    .gte('created_at',shift.checkin_time).lte('created_at',end)
    .is('end_at',null).is('ended_at',null).is('round_end',null)
    .limit(2).abortSignal(signal);
  if (error || !rounds || rounds.length > 1) return 'review';
  if (!rounds.length) return 'none';
  const round = rounds[0];
  if (round.resource_id !== shift.operator_id ||
      (round.operator_id != null && round.operator_id !== shift.operator_id)) return 'review';

  // Un único punto coincidente no descarta trazas cruzadas. Verificar ambas condiciones.
  const [match,other] = await Promise.all([
    db.from('patrol_trace').select('id').eq('round_id',round.id)
      .eq('shift_id',shift.id).limit(1).abortSignal(signal),
    db.from('patrol_trace').select('id').eq('round_id',round.id)
      .or('shift_id.is.null,shift_id.neq.'+shift.id).limit(1).abortSignal(signal)
  ]);
  if (match.error || other.error || !match.data?.length || other.data?.length !== 0) return 'review';
  // Mantener revisión manual hasta validar el estado en todos los informes.
  if (!allowInterruption) return 'review';
  const result = await db.from('patrol_rounds').update({
    status:'interrupted', ended_at:end, end_at:end, round_end:end
  }).eq('id',round.id).eq('resource_id',shift.operator_id).eq('objective_id',shift.objective_id)
    .eq('status','active').is('end_at',null).is('ended_at',null).is('round_end',null)
    .select('id,status,end_at').abortSignal(signal).maybeSingle();
  return !result.error && result.data?.id === round.id && result.data.status === 'interrupted' &&
    Date.parse(result.data.end_at) === Date.parse(end) ? 'interrupted' : 'review';
}
