import {interruptPatrol} from '@/lib/checkout-patrol';
import {archiveGPS} from '@/lib/archive-gps';
import { createServiceClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';

const STANDARD_SHIFT_MINUTES = 480; // 8 horas

export async function POST(request: Request) {
  try {
    const { shift_id, latitude, longitude } = await request.json();
    
    // Handle demo mode
    if (!shift_id || shift_id.startsWith('demo-shift-')) {
       return NextResponse.json({ 
         shift: { id: shift_id, status: 'completado' } 
       });
    }

    const supabase = createServiceClient();

    // 1. Get the current shift to calculate duration
    const { data: currentShift, error: fetchError } = await supabase
      .from('guard_shifts')
      .select('*')
      .eq('id', shift_id)
      .single();

    if (fetchError || !currentShift) {
      return NextResponse.json({ error: 'Turno no encontrado' }, { status: 404 });
    }

    if (currentShift.checkout_time) {
      return NextResponse.json({shift:{id:shift_id,status:currentShift.status},alreadyClosed:true});
    }

    // 2. Calculate hours worked deducting abandonment time from geofencing_incidents
    const checkoutTime = new Date().toISOString();
    const checkinTime = new Date(currentShift.checkin_time);
    const durationMs = new Date(checkoutTime).getTime() - checkinTime.getTime();

    const { data: incidents } = await supabase
      .from('geofencing_incidents')
      .select('exit_at, return_at')
      .eq('shift_id', shift_id);

    let totalAbandonedMs = 0;
    if (incidents && incidents.length > 0) {
      incidents.forEach((inc: any) => {
        const exitMs = new Date(inc.exit_at).getTime();
        const returnMs = inc.return_at ? new Date(inc.return_at).getTime() : Date.now();
        if (returnMs > exitMs) {
          totalAbandonedMs += (returnMs - exitMs);
        }
      });
    }

    const netDurationMs = Math.max(0, durationMs - totalAbandonedMs);
    const durationMinutes = Math.round(netDurationMs / 60000);
    const totalHours = parseFloat((netDurationMs / 3600000).toFixed(2));
    const overtimeMinutes = Math.max(0, durationMinutes - STANDARD_SHIFT_MINUTES);

    // 3. Update the shift record with calculated hours
    //    Strategy: try with total_hours first; if that fails (column not migrated yet),
    //    retry without it so checkout NEVER fails due to schema mismatch.
    let shift: any = null;
    const basePayload: Record<string, any> = {
      checkout_time: checkoutTime,
      checkout_latitude: latitude,
      checkout_longitude: longitude,
      status: 'completado',
      duration_minutes: durationMinutes,
      overtime_minutes: overtimeMinutes,
    };

    const { data: shiftFull, error: shiftErrorFull } = await supabase
      .from('guard_shifts')
      .update({ ...basePayload, total_hours: totalHours })
      .eq('id', shift_id).is('checkout_time',null)
      .select()
      .single();

    if (shiftErrorFull) {
      if (!['42703','PGRST204'].includes(shiftErrorFull.code)) {
        const {data: closed} = await supabase.from('guard_shifts')
          .select('id,status,checkout_time').eq('id',shift_id).maybeSingle();
        if (closed?.checkout_time) return NextResponse.json({shift:closed,alreadyClosed:true});
        throw shiftErrorFull;
      }
      // Column may not exist yet — fallback without total_hours
      console.warn('[CHECKOUT] total_hours update failed, retrying without it:', shiftErrorFull.message);
      const { data: shiftFallback, error: shiftErrorFallback } = await supabase
        .from('guard_shifts')
        .update(basePayload)
        .eq('id', shift_id).is('checkout_time',null)
        .select()
        .single();
      if (shiftErrorFallback) throw shiftErrorFallback;
      shift = shiftFallback;
    } else {
      shift = shiftFull;
    }

    // 4. Update objective to clear coverage status (Instant Realtime trigger)
    if (currentShift.objective_id) {
      await supabase
        .from('objectives')
        .update({
          manned_status: 'Activo',
          current_operator_id: null
        })
        .eq('id', currentShift.objective_id).eq('current_operator_id',currentShift.operator_id);
    }

    // 5. Update resource back to disponible and clear objective
    if (currentShift.operator_id) {
      const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(currentShift.operator_id);
      const orConditions = [`id.eq.${currentShift.operator_id}`];
      if (isUUID) {
        orConditions.push(`assigned_to.eq.${currentShift.operator_id}`);
      }
      
      await supabase
        .from('resources')
        .update({ 
          status: 'disponible',
          current_shift_id: null,
          latitude: null,
          longitude: null
        })
        .eq('current_shift_id',shift_id).or(orConditions.join(','));
    }

    // La salida queda confirmada aunque falle el archivo secundario.
    let gpsArchive='review';
    try {
      gpsArchive=await archiveGPS(supabase,currentShift,checkoutTime);
    } catch { /* No volver a cerrar el turno. */ }
    if(gpsArchive!=='stored') console.warn('[CHECKOUT] GPS',gpsArchive);

    const patrolClosure = await interruptPatrol(supabase,currentShift,checkoutTime).catch(() => 'review');
    if (patrolClosure === 'review') console.warn('[CHECKOUT] Revisar ronda pendiente');
    const patrolNote = patrolClosure === 'interrupted' ? ' · Rondín interrumpido por egreso. Sin acreditar cumplimiento.'
      : patrolClosure === 'review' ? ' · Revisar cierre de rondín.' : '';

    // 6. Insert auto checkout log in guard book (best-effort, non-blocking)
    if (currentShift.objective_id) {
      try {
        const {error: bookError} = await supabase.from('guard_book_entries').insert({
          objective_id: currentShift.objective_id,
          operator_id: currentShift.operator_id,
          entry_type: 'fichaje',
          content: `CIERRE DE TURNO — Duración: ${Math.floor(durationMinutes / 60)}h ${durationMinutes % 60}m${overtimeMinutes > 0 ? ` (Horas extra: ${Math.floor(overtimeMinutes / 60)}h ${overtimeMinutes % 60}m)` : ''}${patrolNote}`,
          latitude: (latitude && !isNaN(Number(latitude))) ? Number(latitude) : null,
          longitude: (longitude && !isNaN(Number(longitude))) ? Number(longitude) : null,
          urgency: 'normal',
        });
        if (bookError) console.warn('[CHECKOUT] Registro en libro pendiente', bookError.code);
      } catch (logErr) {
        console.warn('[CHECKOUT] Guard book entry insert non-fatal error:', logErr);
      }
    }

    return NextResponse.json({ shift, durationMinutes, overtimeMinutes, gpsArchive, patrolClosure });
  } catch (error: any) {
    console.error('[CHECKOUT]', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
