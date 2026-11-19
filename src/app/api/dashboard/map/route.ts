import { isConfigured } from '@/lib/supabase';
import { createServiceClient } from '@/lib/supabase-server';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    if (!isConfigured) {
      return NextResponse.json({
        objectives: [
          { id: 'OBJ-001', name: 'Puerto 704', address: 'Dique 1', latitude: -31.6450, longitude: -60.6950, status: 'Activo', is_manned: true },
          { id: 'OBJ-002', name: 'Consorcio Portofino', address: 'Costanera Este', latitude: -31.6280, longitude: -60.6750, status: 'Activo', is_manned: false },
        ],
        resources: [
          { id: 'S-701', name: 'NICO ESPINOSA', role: 'Gerente', current_objective_id: 'OBJ-001', status: 'activo', latitude: -31.640, longitude: -60.700 },
        ],
        recentIncidents: [],
        activeShifts: []
      }, {
        headers: { 'Cache-Control': 's-maxage=10, stale-while-revalidate' }
      });
    }

    const supabase = createServiceClient();

    // Auto-generate alerts for unassigned shifts in the next 24 hours
    try {
      const now = new Date();
      const next24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      
      const { data: unassignedReqs } = await supabase
        .from('shift_requirements')
        .select('id, objective_id, start_time')
        .eq('status', 'unassigned')
        .lte('start_time', next24h.toISOString())
        .gt('start_time', now.toISOString());

      if (unassignedReqs && unassignedReqs.length > 0) {
        for (const req of unassignedReqs) {
          const { data: existingAlarm } = await supabase
            .from('alarms')
            .select('id')
            .eq('objective_id', req.objective_id)
            .eq('alarm_type', 'cobertura_pendiente')
            .eq('status', 'active')
            .limit(1);

          if (!existingAlarm || existingAlarm.length === 0) {
            const formattedTime = new Date(req.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            await supabase.from('alarms').insert({
              triggered_by: 'system_scheduler',
              objective_id: req.objective_id,
              alarm_type: 'cobertura_pendiente',
              message: `🚨 ALERTA COBERTURA: Falta asignar personal para el turno de las ${formattedTime} hs`,
              status: 'active'
            });
          }
        }
      }
    } catch (e) {
      console.error('[AUTO_ALERT_SCHEDULER_ERROR]', e);
    }

    // Trigger non-blocking coverage audit worker
    try {
      const { runCoverageAudit } = await import('@/lib/coverage-worker');
      runCoverageAudit().catch((e) => console.error('[MAP_COVERAGE_AUDIT_ERROR]', e));
    } catch (e) {
      console.error('[MAP_COVERAGE_AUDIT_IMPORT_ERROR]', e);
    }

    // Safely fetch guard book entries
    const fetchGuardBookEntries = async () => {
      try {
        const { data, error } = await supabase.from('guard_book_entries')
          .select('*')
          .neq('entry_type', 'fichaje')
          .order('created_at', { ascending: false })
          .limit(100);
        if (error) throw error;
        return data || [];
      } catch (e: any) {
        console.warn("⚠️ guard_book_entries query failed, falling back:", e.message || e);
        return [];
      }
    };

    // Safely fetch raw incidents
    const fetchIncidents = async () => {
      try {
        const { data, error } = await supabase.from('incidents')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100);
        if (error) throw error;
        return data || [];
      } catch (e: any) {
        console.warn("⚠️ incidents query failed, falling back:", e.message || e);
        return [];
      }
    };

    // Parallel fetch using clean separate queries to prevent PostgREST join failures
    const [objectivesRes, resourcesRes, guardBookData, shiftsRes, incidentsData] = await Promise.all([
      supabase.from('objectives').select('*'),
      supabase.from('resources').select('*'),
      fetchGuardBookEntries(),
      supabase.from('guard_shifts')
        .select('id, checkin_time, operator_id, objective_id, status')
        .is('checkout_time', null)
        .order('checkin_time', { ascending: false }),
      fetchIncidents()
    ]);

    if (objectivesRes.error) console.error("❌ Objectives fetch error:", JSON.stringify(objectivesRes.error));
    if (resourcesRes.error) console.error("❌ Resources fetch error:", JSON.stringify(resourcesRes.error));
    if (shiftsRes.error) console.error("❌ Shifts fetch error:", JSON.stringify(shiftsRes.error));

    const rawObjectives = (objectivesRes.data || []).filter((o: any) => 
      o.is_active !== false && 
      o.status !== 'Inactivo' && 
      o.status !== 'inactivo' && 
      !o.deleted_at
    );
    const rawResources = resourcesRes.data || [];

    // Map assigned personnel in memory cleanly
    const objectives = rawObjectives.map((obj: any) => {
      const assigned = rawResources.filter((r: any) => r.current_objective_id === obj.id);
      return { ...obj, assigned_personnel: assigned };
    });

    // Build fast lookup maps for resources and objectives
    const resourceMap = new Map<string, any>();
    rawResources.forEach((r: any) => {
      if (r.id) resourceMap.set(String(r.id), r);
      if (r.assigned_to) resourceMap.set(String(r.assigned_to), r);
      if (r.profile_id) resourceMap.set(String(r.profile_id), r);
    });

    const objectiveMap = new Map<string, any>();
    rawObjectives.forEach((o: any) => {
      if (o.id) objectiveMap.set(String(o.id), o);
    });

    // Consolidate entries from both tables with operator and objective metadata
    const recentIncidentsFromGuardBook = (guardBookData || []).map((inc: any) => {
      const opId = inc.operator_id || inc.resource_id;
      const matchedRes = opId ? resourceMap.get(String(opId)) : null;
      const matchedObj = inc.objective_id ? objectiveMap.get(String(inc.objective_id)) : null;

      return {
        ...inc,
        resource_id: opId,
        operator_name: matchedRes?.name || inc.operator_name || null,
        resource_name: matchedRes?.name || inc.resource_name || null,
        objective_name: matchedObj?.name || inc.objective_name || null,
        objective_address: matchedObj?.address || null,
        latitude: inc.latitude,
        longitude: inc.longitude,
      };
    });

    const recentIncidentsFromRawIncidents = (incidentsData || []).map((inc: any) => {
      const opId = inc.operator_id || inc.resource_id;
      const matchedRes = opId ? resourceMap.get(String(opId)) : null;
      const matchedObj = inc.objective_id ? objectiveMap.get(String(inc.objective_id)) : null;

      return {
        ...inc,
        resource_id: opId,
        operator_name: matchedRes?.name || inc.operator_name || null,
        resource_name: matchedRes?.name || inc.resource_name || null,
        objective_name: matchedObj?.name || inc.objective_name || null,
        objective_address: matchedObj?.address || null,
        urgency: inc.status === 'critica' || inc.status === 'crítica' ? 'critica' : 'normal',
        latitude: inc.latitude,
        longitude: inc.longitude,
      };
    });

    const recentIncidents = [...recentIncidentsFromGuardBook, ...recentIncidentsFromRawIncidents]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 100);

    return NextResponse.json({
      objectives,
      resources: rawResources,
      recentIncidents,
      activeShifts: shiftsRes.data || []
    }, {
      headers: {
        'Cache-Control': 'public, s-maxage=30, stale-while-revalidate=60',
      }
    });
  } catch (error: any) {
    console.error("Dashboard API overall error:", error);
    return NextResponse.json({ 
      error: 'Internal Server Error',
      details: error.message 
    }, { status: 500 });
  }
}
