'use client';

import { MAP_FIELDS, photoIds, serializeRefresh } from '@/lib/map-load';
import React, { useState, useEffect, useMemo, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { AnimatePresence, motion } from 'framer-motion';
import { 
  Search, 
  MapPin, 
  Bell,
  Shield,
  Layers,
  Zap,
  X,
  Plus,
  FileText,
  AlertTriangle,
  Eye,
  User,
  Monitor,
  MonitorOff
} from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { api } from '@/lib/api';
import { supabase, isConfigured } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { 
  geocodeForward, 
  searchAddresses, 
  searchBoxRetrieve, 
  GeocodingResult 
} from '@/lib/geocoding';
import { 
  startCrazyHombreVivoAlarm, 
  stopCrazyHombreVivoAlarm, 
  unlockAudioContext 
} from '@/lib/push-notifications';

// Optimized Components (Extracted for better performance)
import { ObjectiveSidebar } from './_components/ObjectiveSidebar';
import { LiveActivityFeed } from './_components/LiveActivityFeed';
import { ObjectiveDetailPanel, NewObjectiveForm } from './_components/ObjectivePanels';
import { AuditReportPanel } from './_components/AuditReportPanel';
import NotificationsModal from '@/components/gerente/NotificationsModal';

const MapView = dynamic(() => import('@/components/MapView'), { 
  ssr: false,
  loading: () => <div className="w-full h-full bg-zinc-100 animate-pulse flex items-center justify-center text-zinc-400 font-black uppercase tracking-[0.3em] text-[10px]">Sincronizando Nodo Central...</div>
});

export default function AdminDashboard() {
  const [snapshot, setData] = useState<any>({ objectives: [], resources: [], recentIncidents: [] });
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedObjective, setSelectedObjective] = useState<any>(null);
  const [photos,setPhotos] = useState<Record<string,string|null>>({});
  const photoCache=React.useRef(new Map<string,{url:string|null,at:number}>());
  const photoKey = JSON.stringify(photoIds(snapshot.resources || [],snapshot.activeShifts || [],selectedObjective?.id));
  useEffect(()=>{
    let live=true;
    const ids:string[]=JSON.parse(photoKey);
    const cache=photoCache.current;
    const refresh=async()=>{
      const now=Date.now();
      const missing=ids.filter(id=>now-(cache.get(id)?.at||0)>=30*60*1000);
      for(let i=0;i<missing.length && live;i+=20){
        const batch=missing.slice(i,i+20);
        const {data:rows,error}=await supabase.from('resources').select('id,avatar_url').in('id',batch);
        if(!live || error)return;
        for(const id of batch){
          if((cache.get(id)?.at||0)>now)continue;
          cache.set(id,{url:rows?.find((r:any)=>r.id===id)?.avatar_url||null,at:now});
        }
      }
      if(live)setPhotos(Object.fromEntries(ids.map(id=>[id,cache.get(id)?.url||null])));
    };
    void refresh().catch(()=>{});
    const timer=window.setInterval(()=>{if(!document.hidden)void refresh().catch(()=>{});}, 30*60*1000);
    return ()=>{ live=false; window.clearInterval(timer); };
  },[photoKey]);
  const data=useMemo(()=>({...snapshot,resources:(snapshot.resources||[]).map((r:any)=>({
    ...r,avatar_url:photos[r.id] ?? null
  }))}),[snapshot,photos]);
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isMobile, setIsMobile] = useState(false);
  const [mapCenter, setMapCenter] = useState<[number, number] | undefined>(undefined);

  // Status/Notifications
  const [liveFeed, setLiveFeed] = useState<any[]>([]);
  const [newIncidentNotification, setNewIncidentNotification] = useState<any>(null);
  const [showHeatmap, setShowHeatmap] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);

  // --- TV / MONITOR MODE ---
  const [isMonitorMode, setIsMonitorMode] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      setIsMonitorMode(window.location.search.includes('monitor=true'));
    }
  }, []);

  const toggleMonitorMode = () => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (isMonitorMode) {
      url.searchParams.delete('monitor');
    } else {
      url.searchParams.set('monitor', 'true');
    }
    window.location.href = url.pathname + url.search;
  };

  // New Objective State
  const [isAddingPoint, setIsAddingPoint] = useState(false);
  const [lastClickedCoords, setLastClickedCoords] = useState<{lat: number, lng: number} | null>(null);
  const [newObjective, setNewObjective] = useState({
    name: '', address: '', client_name: '', contact_phone: ''
  });
  const [addressSuggestions, setAddressSuggestions] = useState<GeocodingResult[]>([]);
  const [mapboxSuggestions, setMapboxSuggestions] = useState<GeocodingResult[]>([]);
  const [isSearchingMapbox, setIsSearchingMapbox] = useState(false);
  const [isSearchingAddress, setIsSearchingAddress] = useState(false);
  const [isAuditPanelOpen, setIsAuditPanelOpen] = useState(false);
  const [previewCoords, setPreviewCoords] = useState<{lat: number, lng: number} | null>(null);
  const [isRelocating, setIsRelocating] = useState(false);

  // --- EMERGENCY STATE ---
  const [activeEmergency, setActiveEmergency] = useState<any>(null);
  const [pathData, setPathData] = useState<[number, number][]>([]);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);

  const handleEmergencyTrigger = useCallback(async (entry: any) => {
    let enriched = { ...entry };
    const targetOpId = entry.operator_id || entry.resource_id;

    if (targetOpId) {
      try {
        const { data: resData } = await supabase
          .from('resources')
          .select('id, name, avatar_url, phone, contact_phone, current_objective_id')
          .eq('id', targetOpId)
          .maybeSingle();

        if (resData) {
          enriched.operator_photo = resData.avatar_url;
          enriched.resource_name = resData.name || entry.resource_name || 'Operador';
          enriched.operator_phone = resData.phone || resData.contact_phone || null;

          if (resData.current_objective_id) {
            const { data: objData } = await supabase
              .from('objectives')
              .select('name, address')
              .eq('id', resData.current_objective_id)
              .maybeSingle();
            if (objData) {
              enriched.objective_name = objData.name;
              enriched.objective_address = objData.address;
            }
          }
        }
      } catch (e) {}
    }

    if (enriched.latitude && enriched.longitude && !enriched.objective_address) {
      try {
        const { reverseGeocode } = await import('@/lib/geocoding');
        const addr = await reverseGeocode(enriched.latitude, enriched.longitude);
        if (addr) enriched.objective_address = addr;
      } catch (e) {}
    }

    setActiveEmergency(enriched);
    
    // Web Audio API Continuous Tactical Siren Loop
    startCrazyHombreVivoAlarm();

    // Fallback Audio File
    if (!audioRef.current) {
      audioRef.current = new Audio('/emergency.mp3');
      audioRef.current.loop = true;
    }
    audioRef.current.play().catch(() => {});

    // Notificación Push Nativa
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("🚨 ALERTA S.O.S EN TIEMPO REAL", {
        body: `${enriched.resource_name || 'Operador'} ha activado la alerta S.O.S en ${enriched.objective_name || enriched.objective_address || 'su puesto'}`,
        icon: enriched.operator_photo || "/icons/icon-192x192.png",
        vibrate: [300, 100, 300, 100, 600, 100, 600]
      } as any);
    } else if ("Notification" in window && Notification.permission !== "denied") {
      Notification.requestPermission();
    }
  }, []);

  const handleAcknowledgeEmergency = () => {
    setActiveEmergency(null);
    stopCrazyHombreVivoAlarm();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  };

  // --- MEMOIZED DATA (Optimization) ---
  const enrichedObjectives = useMemo(() => {
    return (data.objectives || []).map((obj: any) => {
      // Find ALL active resources currently at this objective in the resources list
      const occupants = (data.resources || []).filter((r: any) => 
        r.current_objective_id === obj.id || obj.current_operator_id === r.id || obj.current_operator_id === r.assigned_to
      );
      const dbPersonnel = obj.assigned_personnel || [];

      // Merge occupants without duplicates
      const personnelMap = new Map();
      [...dbPersonnel, ...occupants].forEach((p: any) => {
        if (p && (p.id || p.assigned_to)) {
          const key = p.id || p.assigned_to;
          personnelMap.set(key, p);
        }
      });
      const finalPersonnel = Array.from(personnelMap.values());

      // Helper set of all possible IDs for personnel assigned/present at this objective
      const personnelIdSet = new Set<string>();
      finalPersonnel.forEach((p: any) => {
        if (p.id) personnelIdSet.add(p.id);
        if (p.assigned_to) personnelIdSet.add(p.assigned_to);
        if (p.profile_id) personnelIdSet.add(p.profile_id);
      });
      if (obj.current_operator_id) personnelIdSet.add(obj.current_operator_id);

      // Check if there is an active shift for this objective or any assigned personnel
      const activeShift = (data.activeShifts || []).find((s: any) => 
        (s.objective_id === obj.id || (!s.objective_id && s.operator_id && personnelIdSet.has(s.operator_id))) &&
        s.status !== 'abandoned' && s.status !== 'finalizado' && s.status !== 'completed'
      );

      // Check if any resource at this objective has an active shift or live on shift status
      const matchedShift = activeShift && (data.resources || []).find((r:any) =>
        [r.id,r.assigned_to,r.profile_id].some(id=>id && id===activeShift.operator_id));
      const activeGuardOnShift = matchedShift || (data.resources || []).find((r: any) => {
        const isAtObj = r.current_objective_id === obj.id || obj.current_operator_id === r.id || obj.current_operator_id === r.assigned_to || (r.id && personnelIdSet.has(r.id)) || (r.assigned_to && personnelIdSet.has(r.assigned_to));
        const hasShiftInActiveList = (data.activeShifts || []).some((s: any) => 
          (!s.objective_id || s.objective_id === obj.id) && (s.operator_id === r.id || s.operator_id === r.assigned_to || s.operator_id === r.profile_id) && 
          s.status !== 'abandoned' && s.status !== 'finalizado' && s.status !== 'completed'
        );
        const hasActiveShiftOnResource = !!r.current_shift_id && (data.activeShifts || []).some((s:any)=>s.id===r.current_shift_id && s.objective_id===obj.id);
        return isAtObj && (hasShiftInActiveList || hasActiveShiftOnResource);
      });

      // Mandamiento #2 (Cero Datos Fantasma):
      // An objective is COVERED (Verde) ONLY if there is a real active shift or an active guard currently on shift
      const isCovered = !!(activeShift || activeGuardOnShift);
      const hasAssigned = finalPersonnel.length > 0 || !!obj.current_operator_id;

      // Status: 'covered' (Verde) | 'assigned' (Amarillo) | 'unassigned' (Rojo)
      const coverageStatus: 'covered' | 'assigned' | 'unassigned' = isCovered 
        ? 'covered' 
        : (hasAssigned ? 'assigned' : 'unassigned');

      const activeOperator = isCovered 
        ? (activeGuardOnShift || 
           (activeShift ? (data.resources || []).find((r: any) => r.id === activeShift.operator_id || r.assigned_to === activeShift.operator_id) : null) || 
           (obj.current_operator_id ? (data.resources || []).find((r: any) => r.id === obj.current_operator_id || r.assigned_to === obj.current_operator_id) : null) ||
           null)
        : null;

      const operatorAvatar = activeOperator?.avatar_url || 
        activeOperator?.profiles?.avatar_url || 
        (Array.isArray(activeOperator?.profiles) ? activeOperator?.profiles[0]?.avatar_url : null) || 
        null;

      return {
        ...obj,
        occupant_name: activeOperator?.name || (hasAssigned ? finalPersonnel.map((p: any) => p.name).filter(Boolean).join(', ') : null),
        is_manned: hasAssigned,
        is_covered: isCovered,
        coverage_status: coverageStatus,
        active_operator: activeOperator,
        operator_avatar: operatorAvatar,
        assigned_personnel: finalPersonnel
      };
    });
  }, [data.objectives, data.resources, data.activeShifts]);

  const filteredObjectives = useMemo(() => {
    const query = searchQuery.toLowerCase();
    if (!query) return enrichedObjectives;
    
    // Check if query matches any objective metadata
    const matches = enrichedObjectives.filter((o: any) =>
      (o.name || '').toLowerCase().includes(query) ||
      (o.client_name || '').toLowerCase().includes(query) ||
      (o.occupant_name || '').toLowerCase().includes(query)
    );

    // If we have matches in objectives, show only those.
    // IF NOT, return all objectives (don't hide them if the user is searching for an ADDRESS in Mapbox)
    let finalResults = matches.length > 0 ? matches : enrichedObjectives;

    // SIDEBAR OVERRIDE: If an objective is selected, ensure it's in the list even if filtered out
    if (selectedObjective && !finalResults.some(o => o.id === selectedObjective.id)) {
      finalResults = [selectedObjective, ...finalResults];
    }

    return finalResults;
  }, [enrichedObjectives, searchQuery, selectedObjective]);

  const longShifts = (data.activeShifts || []).filter((s: any) =>
    !s.checkout_time && ['activo','active'].includes(s.status) &&
    Date.now() - Date.parse(s.checkin_time) >= 86400000);
  const longSites = Array.from(new Set(longShifts.map((s: any) =>
    data.objectives.find((o: any) => o.id === s.objective_id)?.name || 'Sin objetivo'))).join(', ');

  const activeGuards = useMemo(() => {
    return (data.resources || []).map((r: any) => {
      const activeShift = (data.activeShifts || []).find((s: any) => s.operator_id === r.id);
      const isAbandoned = activeShift?.status === 'abandoned' || 
        activeShift?.geofence_status === 'out' || 
        activeShift?.geofence_status === 'abandoned' || 
        activeShift?.geofence_status === 'outside';
      
      // Calculate offline status (no GPS updates for more than 3 minutes while on an active shift)
      const lastUpdate = r.last_gps_update ? new Date(r.last_gps_update).getTime() : 0;
      const isOffline = activeShift && (Date.now() - lastUpdate > 3 * 60 * 1000);

      return {
        ...r,
        isOnShift: !!activeShift,
        shiftId: activeShift?.id,
        status: isAbandoned ? 'abandoned' : (isOffline ? 'offline' : r.status)
      };
    }).filter((r: any) => r.status === 'active' || r.status === 'activo' || r.status === 'abandoned' || r.status === 'offline');
  }, [data.resources, data.activeShifts]);

  // Enriched incidents for NotificationsModal (resolves operator and objective details)
  const notificationsIncidents = useMemo(() => {
    const raw = data.recentIncidents || [];
    const resMap = new Map<string, string>();
    (data.resources || []).forEach((r: any) => {
      if (r.id) resMap.set(String(r.id), r.name);
      if (r.assigned_to) resMap.set(String(r.assigned_to), r.name);
      if (r.profile_id) resMap.set(String(r.profile_id), r.name);
    });
    const objMap = new Map<string, string>();
    (data.objectives || []).forEach((o: any) => {
      if (o.id) objMap.set(String(o.id), o.name);
    });

    return raw.map((inc: any) => {
      const opId = inc.operator_id || inc.resource_id;
      return {
        ...inc,
        operator_name: inc.operator_name || (opId ? resMap.get(String(opId)) : null) || null,
        objective_name: inc.objective_name || (inc.objective_id ? objMap.get(String(inc.objective_id)) : null) || null,
      };
    });
  }, [data.recentIncidents, data.resources, data.objectives]);

  // --- HANDLERS ---
  const fetchData = useMemo(() => serializeRefresh(async () => {
    try {
      // 1. Carga directa a Supabase (0 bytes en Vercel)
      const [objRes, resRes, shiftsRes, gbRes, incRes] = await Promise.all([
        supabase.from('objectives').select('*'),
        supabase.from('resources').select(MAP_FIELDS),
        supabase.from('guard_shifts')
          .select('id, checkin_time, operator_id, objective_id, status')
          .is('checkout_time', null)
          .order('checkin_time', { ascending: false }),
        supabase.from('guard_book_entries')
          .select('*')
          .neq('entry_type', 'fichaje')
          .order('created_at', { ascending: false })
          .limit(100),
        supabase.from('incidents')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100)
      ]);

      if (objRes.data && resRes.data) {
        const rawObjectives = (objRes.data || []).filter((o: any) => 
          o.is_active !== false && 
          o.status !== 'Inactivo' && 
          o.status !== 'inactivo' && 
          !o.deleted_at
        );
        const rawResources = resRes.data || [];

        const objectives = rawObjectives;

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

        const recentIncidentsFromGuardBook = (gbRes.data || []).map((inc: any) => {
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

        const recentIncidentsFromRawIncidents = (incRes.data || []).map((inc: any) => {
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

        setData({
          objectives,
          resources: rawResources,
          recentIncidents,
          activeShifts: shiftsRes.data || []
        });
        return;
      }

      // Fallback de respaldo en caso de anomalía en la consulta directa
      throw new Error('Datos del mapa incompletos');
    } catch (err) {
      console.warn("Direct Supabase fetch fallback to API:", err);
      try {
        const res = await api.dashboard.getMapData();
        setData(res);
      } catch (apiErr) {
        console.error("Error fetching map data:", apiErr);
      }
    } finally {
      setLoading(false);
    }
  }), []);

  const handleMapboxSearch = async (query: string) => {
    setSearchQuery(query);
    if (query.length < 3) {
      setMapboxSuggestions([]);
      return;
    }
    setIsSearchingMapbox(true);
    try {
      const results = await searchAddresses(query);
      setMapboxSuggestions(results);
    } catch (err) {
      console.error(err);
    } finally {
      setIsSearchingMapbox(false);
    }
  };

  const handleSelectMapboxResult = async (result: any) => {
    let finalCoords: [number, number] | null = null;
    let displayName = result.displayName;

    if (result.mapbox_id) {
      const details = await searchBoxRetrieve(result.mapbox_id);
      if (details) {
        finalCoords = [details.lat, details.lng];
        displayName = details.displayName;
      }
    } else if (result.lat && result.lng) {
      finalCoords = [result.lat, result.lng];
    }

    if (finalCoords) {
      setMapCenter(finalCoords as [number, number]);
      setPreviewCoords({ lat: finalCoords[0], lng: finalCoords[1] });
      setSearchQuery(displayName);
    }
    setMapboxSuggestions([]);
  };

  const handleDeleteObjective = async (id: string, name: string) => {
    if (!confirm(`¿Estás seguro de eliminar el objetivo "${name}"?`)) return;
    try {
      // Optimistically remove from screen immediately
      setData((prev: any) => ({
        ...prev,
        objectives: (prev.objectives || []).filter((o: any) => o.id !== id)
      }));
      setSelectedObjective(null);

      // Perform deletion
      try {
        await api.objectives.delete(id);
      } catch (apiErr) {
        // Direct Supabase Client delete fallback
        await supabase.from('objectives').delete().eq('id', id);
        await supabase.from('objectives').update({ is_active: false, status: 'Inactivo' }).eq('id', id);
      }

      fetchData();
    } catch (err) {
      alert("Error al eliminar: " + (err as any).message);
    }
  };

  const handleRelocateObjective = async (objectiveId: string, lat: number, lng: number) => {
    try {
      const { error } = await supabase.from('objectives').update({ latitude: lat, longitude: lng }).eq('id', objectiveId);
      if (error) throw error;
      setData((prev: any) => ({
        ...prev,
        objectives: prev.objectives.map((o: any) => o.id === objectiveId ? { ...o, latitude: lat, longitude: lng } : o)
      }));
      if (selectedObjective?.id === objectiveId) {
        setSelectedObjective((prev: any) => ({ ...prev, latitude: lat, longitude: lng }));
      }
      setIsRelocating(false);
    } catch (err: any) {
      alert("Error al reubicar: " + err.message);
    }
  };

  const handleRelocateToOperator = async (objectiveId: string) => {
    const occupant = data.resources.find((r: any) => r.current_objective_id === objectiveId);
    if (!occupant || !occupant.latitude || !occupant.longitude) {
      setIsRelocating(!isRelocating);
      return;
    }

    if (!confirm(`¿Reubicar el objetivo "${selectedObjective.name}" en la posición actual de ${occupant.name}?`)) {
      setIsRelocating(!isRelocating);
      return;
    }

    await handleRelocateObjective(objectiveId, occupant.latitude, occupant.longitude);
  };

  const handleAddObjective = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lastClickedCoords) return;
    try {
      await api.objectives.create({
        ...newObjective,
        latitude: lastClickedCoords.lat,
        longitude: lastClickedCoords.lng,
        status: 'Activo'
      });
      setMapCenter([lastClickedCoords.lat, lastClickedCoords.lng]);
      setIsAddingPoint(false);
      setLastClickedCoords(null);
      setPreviewCoords(null);
      setNewObjective({ name: '', address: '', client_name: '', contact_phone: '' });
      fetchData();
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleAssignOperator = async (objectiveId: string, operatorId: string) => {
    try {
      // Free operator first if assigning an empty string, or update existing
      const targetOperator = operatorId || (data.resources.find((r: any) => r.current_objective_id === objectiveId)?.id);
      if (!targetOperator) return;
      await api.staff.update(targetOperator, {
        current_objective_id: operatorId ? objectiveId : null
      });
      fetchData(); // Refresh the data
    } catch (err) {
      alert("Error al asignar operador: " + (err as any).message);
    }
  };

  const handleResolveIncident = async (id: string) => {
    try {
      let resolved = false;

      // 1. Try guard_book_entries
      try {
        await api.guardBook.update(id, { status: 'resolved' });
        resolved = true;
      } catch (err: any) {
        if (!err.message || (!err.message.includes('JSON object') && !err.message.includes('results'))) {
          throw err;
        }
      }

      // 2. Try incidents
      if (!resolved) {
        try {
          await api.incidents.update(id, { status: 'resolved' });
          resolved = true;
        } catch (err: any) {
          if (!err.message || (!err.message.includes('JSON object') && !err.message.includes('results'))) {
            throw err;
          }
        }
      }

      // 3. Try alarms (with resolved_at for audit trail)
      if (!resolved) {
        try {
          const { data, error } = await supabase
            .from('alarms')
            .update({ status: 'resolved', resolved_at: new Date().toISOString() })
            .eq('id', id)
            .select();
          
          if (!error && data && data.length > 0) {
            resolved = true;
          }
        } catch (err) {}
      }

      // 4. Try geofencing_incidents
      if (!resolved) {
        try {
          const res = await fetch(`/api/tracking/incidents/${id}/resolve`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status: 'resuelto', comment: 'Resuelto por gerencia' })
          });
          if (res.ok) {
            resolved = true;
          }
        } catch (err) {}
      }

      if (!resolved) {
        throw new Error("No se pudo encontrar la alerta en ninguna tabla activa del sistema.");
      }

      // Optimistic update for local state to hide from map immediately
      setData((prev: any) => ({
        ...prev,
        recentIncidents: (prev.recentIncidents || []).filter((inc: any) => inc.id !== id)
      }));
    } catch (err: any) {
      alert("Error al resolver incidente: " + err.message);
    }
  };


  // --- EFFECTS ---
  useEffect(() => {
    const checkMobile = () => {
      const isTouch = window.matchMedia("(pointer: coarse)").matches;
      const isSmall = window.innerWidth < 1024;
      setIsMobile(isTouch || isSmall);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const resourcesRef = React.useRef(data.resources);
  useEffect(() => {
    resourcesRef.current = data.resources;
  }, [data.resources]);

  useEffect(() => {
    fetchData(false);

    const channel = supabase
      .channel('map-realtime-feed')
      .on('broadcast', { event: 'geofence_alert' }, (payload) => {
        const alertData = payload.payload;
        const res = resourcesRef.current?.find((r: any) => r.id === alertData.operator_id);
        const enrichedAlert = {
          id: 'geo-' + Date.now(),
          entry_type: 'alerta',
          content: `🚨 ALERTA DE ABANDONO: ${res?.name || 'Operador'} se alejó ${Math.round(alertData.distance || 0)}m de su puesto.`,
          resource_name: res?.name || 'Vigilador',
          latitude: alertData.latitude,
          longitude: alertData.longitude,
          urgency: 'critica',
          created_at: new Date().toISOString()
        };
        setNewIncidentNotification(enrichedAlert);
        setTimeout(() => setNewIncidentNotification(null), 10000);
        fetchData(); // Instant state refresh
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'gps_tracking' }, (payload) => {
        const log = payload.new as any;
        const res = resourcesRef.current?.find((r: any) => r.id === log.operator_id);
        setLiveFeed(prev => [{ ...log, resource_name: res?.name, type: 'gps' }, ...prev].slice(0, 15));
        
        // Update live trajectory route on map
        if (log.latitude && log.longitude) {
          const newPt: [number, number] = [Number(log.latitude), Number(log.longitude)];
          setPathData(prev => [...prev, newPt].slice(-100));
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'guard_book_entries' }, async (payload) => {
        if (payload.eventType === 'INSERT') {
          const entry = payload.new as any;
          
          // Fetch operator and objective names for better UI
          const targetId = entry.resource_id || entry.operator_id;
          const { data: res } = targetId 
            ? await supabase.from('resources').select('name').eq('id', targetId).maybeSingle()
            : { data: null };
          const { data: obj } = entry.objective_id
            ? await supabase.from('objectives').select('name').eq('id', entry.objective_id).maybeSingle()
            : { data: null };
          const enrichedEntry = { 
            ...entry, 
            resource_name: res?.name || 'Personal', 
            operator_name: res?.name || 'Personal',
            objective_name: obj?.name || null,
            type: 'event' 
          };
          
          setLiveFeed(prev => [enrichedEntry, ...prev].slice(0, 15));

          const hasValidCoords = entry.latitude !== undefined && entry.longitude !== undefined && entry.latitude !== 0;

          if (entry.entry_type === 'emergencia' || entry.urgency === 'critica' || (entry.content && entry.content.includes('PÁNICO'))) {
            handleEmergencyTrigger(enrichedEntry);
            // Also add critical entries as incidents on the map
            if (hasValidCoords) {
              setData((prev: any) => ({
                ...prev,
                recentIncidents: [enrichedEntry, ...(prev.recentIncidents || [])].slice(0, 20)
              }));
            }
          } else if (
            entry.entry_type === 'incidente' || 
            entry.entry_type === 'alerta' || 
            (entry.content && (entry.content.includes('ALERTA') || entry.content.includes('REINGRESO')))
          ) {
             setNewIncidentNotification(enrichedEntry);
             setTimeout(() => setNewIncidentNotification(null), 8000);
             // Add alert-type entries to map incidents
             if (hasValidCoords) {
               setData((prev: any) => ({
                 ...prev,
                 recentIncidents: [enrichedEntry, ...(prev.recentIncidents || [])].slice(0, 20)
               }));
             }
          }
        } else if (payload.eventType === 'UPDATE') {
          const updated = payload.new as any;
          if (updated.status === 'resolved' || updated.status === 'resuelto') {
            setData((prev: any) => ({
              ...prev,
              recentIncidents: (prev.recentIncidents || []).filter((inc: any) => inc.id !== updated.id)
            }));
          }
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'alarms' }, async (payload) => {
        if (payload.eventType === 'INSERT') {
          const alarm = payload.new as any;
          const { data: res } = alarm.operator_id 
            ? await supabase.from('resources').select('name').eq('id', alarm.operator_id).maybeSingle()
            : { data: null };

          const enrichedAlarm = {
            ...alarm,
            resource_name: res?.name || alarm.operator_name || 'Operador',
            content: alarm.message || alarm.content || 'Alerta activada',
            urgency: alarm.severity === 'critica' ? 'critica' : 'alta'
          };

          if (alarm.alarm_type === 'sos_panic' || alarm.severity === 'critica' || alarm.alarm_type === 'hombre_vivo_sin_respuesta') {
            handleEmergencyTrigger(enrichedAlarm);
          } else {
            setNewIncidentNotification(enrichedAlarm);
            setTimeout(() => setNewIncidentNotification(null), 8000);
          }

          if (alarm.latitude && alarm.longitude) {
            setData((prev: any) => ({
              ...prev,
              recentIncidents: [enrichedAlarm, ...(prev.recentIncidents || [])].slice(0, 15)
            }));
          }
        } else if (payload.eventType === 'UPDATE') {
          const updated = payload.new as any;
          if (['resolved', 'resuelto', 'acknowledged'].includes(updated.status)) {
            if (activeEmergency?.id === updated.id) {
              handleAcknowledgeEmergency();
            }
            setData((prev: any) => ({
              ...prev,
              recentIncidents: (prev.recentIncidents || []).filter((inc: any) => inc.id !== updated.id)
            }));
          }
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'incidents' }, async (payload) => {
        if (payload.eventType === 'INSERT') {
          const entry = payload.new as any;
          const { data: res } = await supabase.from('resources').select('name').eq('id', entry.operator_id).single();
          const enrichedEntry = { 
            ...entry, 
            resource_name: res?.name || 'Personal',
            resource_id: entry.operator_id,
            urgency: entry.status === 'critica' || entry.status === 'crítica' ? 'critica' : 'normal'
          };
          
          setData((prev: any) => ({
            ...prev,
            recentIncidents: [enrichedEntry, ...(prev.recentIncidents || [])].slice(0, 15)
          }));
        } else if (payload.eventType === 'UPDATE') {
          const updated = payload.new as any;
          if (updated.status === 'resolved' || updated.status === 'resuelto') {
            setData((prev: any) => ({
              ...prev,
              recentIncidents: (prev.recentIncidents || []).filter((inc: any) => inc.id !== updated.id)
            }));
          }
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'resources' }, (payload) => {
        if (payload.eventType === 'UPDATE') {
          const updated = payload.new as any;
          if('avatar_url' in updated && photoCache.current.has(updated.id)){
            photoCache.current.set(updated.id,{url:updated.avatar_url,at:Date.now()});
            setPhotos(prev=>Object.prototype.hasOwnProperty.call(prev,updated.id) && prev[updated.id]!==updated.avatar_url
              ? {...prev,[updated.id]:updated.avatar_url} : prev);
          }
          setData((prev: any) => {
            const exists = prev.resources?.some((r: any) => r.id === updated.id);
            const isActive = ['activo', 'active'].includes(updated.status);
            let resources;

            if (exists) {
              if (isActive) {
                // Update existing active resource
                resources = prev.resources.map((r: any) => 
                  r.id === updated.id ? { ...r, ...updated, profiles: r.profiles } : r
                );
              } else {
                // Remove resource that is no longer active
                resources = prev.resources.filter((r: any) => r.id !== updated.id);
              }
            } else if (isActive) {
              // Add new active resource to the map list
              resources = [updated, ...(prev.resources || [])];
            } else {
              resources = prev.resources;
            }
            return { ...prev, resources };
          });
        } else if (payload.eventType === 'INSERT') {
          fetchData();
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles' }, (payload) => {
        const updated = payload.new as any;
        setData((prev: any) => {
          const resources = prev.resources?.map((r: any) => 
            r.profile_id === updated.id ? { ...r, profiles: { ...r.profiles, ...updated } } : r
          );
          return { ...prev, resources };
        });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'guard_shifts' }, (payload) => {
         if (payload.eventType === 'INSERT') {
           const newShift = payload.new as any;
           setData((prev: any) => ({
             ...prev,
             activeShifts: [newShift, ...(prev.activeShifts || [])]
           }));
         } else if (payload.eventType === 'UPDATE') {
           const updated = payload.new as any;
           setData((prev: any) => {
             // If checkout happened, remove from active shifts
             if (updated.status === 'completado' || updated.checkout_time) {
               return {
                 ...prev,
                 activeShifts: (prev.activeShifts || []).filter((s: any) => s.id !== updated.id)
               };
             }
             // Otherwise update in place
             return {
               ...prev,
               activeShifts: (prev.activeShifts || []).map((s: any) =>
                 s.id === updated.id ? { ...s, ...updated } : s
               )
             };
           });
         } else {
           fetchData();
         }
       })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'objectives' }, (payload) => {
        if (payload.eventType === 'UPDATE') {
          const updated = payload.new as any;
          setData((prev: any) => ({
            ...prev,
            objectives: (prev.objectives || []).map((o: any) => 
              o.id === updated.id ? { ...o, ...updated } : o
            )
          }));
        } else {
          fetchData();
        }
      })
      // ═══ GEOFENCING INCIDENTS (abandonment alerts) ═══
      .on('postgres_changes', { event: '*', schema: 'public', table: 'geofencing_incidents' }, async (payload) => {
        if (payload.eventType === 'INSERT') {
          const incident = payload.new as any;
          // Fetch operator and objective names for rich display
          let operatorName = 'Operador';
          let objectiveName = 'Objetivo';
          try {
            const [opRes, objRes] = await Promise.all([
              supabase.from('resources').select('name, latitude, longitude').eq('id', incident.operator_id).single(),
              supabase.from('objectives').select('name, latitude, longitude').eq('id', incident.objective_id).single()
            ]);
            if (opRes.data?.name) operatorName = opRes.data.name;
            if (objRes.data?.name) objectiveName = objRes.data.name;

            const enrichedIncident = {
              ...incident,
              resource_name: operatorName,
              resource_id: incident.operator_id,
              entry_type: 'alerta',
              content: `⚠️ ALERTA GEOCERCA: ${operatorName} se alejó ${Math.round(incident.max_distance_meters || 0)}m de ${objectiveName}`,
              latitude: opRes.data?.latitude || objRes.data?.latitude,
              longitude: opRes.data?.longitude || objRes.data?.longitude,
              urgency: 'critica',
              created_at: incident.exit_at || new Date().toISOString()
            };

            // Add to map incidents
            setData((prev: any) => ({
              ...prev,
              recentIncidents: [enrichedIncident, ...(prev.recentIncidents || [])].slice(0, 20)
            }));

            // Trigger emergency overlay
            handleEmergencyTrigger(enrichedIncident);

            // Show notification banner
            setNewIncidentNotification(enrichedIncident);
            setTimeout(() => setNewIncidentNotification(null), 8000);
          } catch (e) {
            console.error('[GEOFENCE_REALTIME] Error enriching incident:', e);
          }
        } else if (payload.eventType === 'UPDATE') {
          const updated = payload.new as any;
          if (updated.status === 'resolved' || updated.status === 'resuelto') {
            setData((prev: any) => ({
              ...prev,
              recentIncidents: (prev.recentIncidents || []).filter((inc: any) => inc.id !== updated.id)
            }));
          }
        }
      })
      // ═══ ALARMS TABLE (panic, geofence, SOS) ═══
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'alarms' }, async (payload) => {
        const newAlarm = payload.new as any;
        if (newAlarm && newAlarm.status === 'active') {
          let resourceName = newAlarm.operator_name || 'Operador';
          let latitude = newAlarm.latitude || newAlarm.operator_latitude;
          let longitude = newAlarm.longitude || newAlarm.operator_longitude;

          if (newAlarm.triggered_by === 'system_scheduler' || newAlarm.alarm_type === 'cobertura_pendiente') {
            resourceName = 'Sistema';
            
            // Try to find the objective coordinates in our local state data
            if (newAlarm.objective_id && data.objectives) {
              const obj = data.objectives.find((o: any) => o.id === newAlarm.objective_id);
              if (obj) {
                latitude = obj.latitude;
                longitude = obj.longitude;
              }
            }
          }

          const enrichedAlert = {
            ...newAlarm,
            entry_type: newAlarm.alarm_type === 'panico' ? 'emergencia' : (newAlarm.alarm_type || 'alerta'),
            content: newAlarm.message || 'Alerta activada por operador',
            resource_name: resourceName,
            resource_id: newAlarm.triggered_by,
            latitude: latitude,
            longitude: longitude,
            urgency: 'critica',
            created_at: newAlarm.created_at || new Date().toISOString()
          };

          // Add to map incidents for immediate visual feedback
          if (enrichedAlert.latitude && enrichedAlert.longitude) {
            setData((prev: any) => ({
              ...prev,
              recentIncidents: [enrichedAlert, ...(prev.recentIncidents || [])].slice(0, 20)
            }));
          }

          // Trigger emergency overlay
          handleEmergencyTrigger(enrichedAlert);
        }
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'alarms' }, (payload) => {
        const updated = payload.new as any;
        if (updated.status === 'acknowledged' || updated.status === 'resolved') {
          // Remove resolved alarms from map incidents
          setData((prev: any) => ({
            ...prev,
            recentIncidents: (prev.recentIncidents || []).filter((inc: any) => inc.id !== updated.id)
          }));
        }
      })
      .subscribe();

    // El canal sigue escuchando aunque la pestaña esté oculta.
    let deferred=false;
    const onVisible=()=>{
      if(!document.hidden && deferred){
        deferred=false;
        void fetchData(false);
      }
    };
    const interval=setInterval(()=>{
      if(document.hidden) deferred=true;
      else void fetchData(false);
    },300000);
    document.addEventListener('visibilitychange',onVisible);
    return ()=>{
      document.removeEventListener('visibilitychange',onVisible);
      supabase.removeChannel(channel);
      clearInterval(interval);
    };
  }, [fetchData]);

  useEffect(()=>{if(isMobile)setIsSidebarOpen(false);},[isMobile]);

  return (
    <div className="flex h-[calc(100vh-4rem)] overflow-hidden relative">
      
      {!isMonitorMode && (
        <ObjectiveSidebar 
          isSidebarOpen={isSidebarOpen}
          isMobile={isMobile}
          isConfigured={isConfigured}
          isAddingPoint={isAddingPoint}
          setIsAddingPoint={setIsAddingPoint}
          setLastClickedCoords={setLastClickedCoords}
          setIsSidebarOpen={setIsSidebarOpen}
          searchQuery={searchQuery}
          handleMapboxSearch={handleMapboxSearch}
          filteredObjectives={filteredObjectives}
          selectedObjective={enrichedObjectives.find((o:any)=>o.id===selectedObjective?.id) || selectedObjective}
          setSelectedObjective={setSelectedObjective}
          activeGuards={activeGuards}
          onGuardSelect={(guard) => {
            setMapCenter([guard.latitude, guard.longitude]);
            if (isMobile) setIsSidebarOpen(false);
          }}
        />
      )}

      {/* ====== MAP AREA ====== */}
      <div className="flex-1 relative flex flex-col">

        {longShifts.length > 0 && !isAddingPoint && (
          <div role="status" className="relative z-10 bg-amber-100 text-amber-950 text-xs px-3 py-2">
            Turnos abiertos hace 24 h o más ({longShifts.length}) · {longSites}. Verificá el relevo y la salida.
          </div>
        )}
        {/* Picker mode instruction */}
        {isAddingPoint && !lastClickedCoords && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-[45] pointer-events-none">
            <div className="bg-blue-500 text-white px-5 py-2.5 rounded-full text-xs font-semibold shadow-lg flex items-center gap-2 animate-bounce">
              <MapPin size={14} />
              Tocá el mapa para marcar la ubicación
            </div>
          </div>
        )}

        {/* The Map */}
        <div className="flex-1 relative z-0">
          {/* Main Map Search (Floating) */}
          <div className={cn(
            "absolute z-[45] transition-all duration-300 safe-top",
            isMobile ? "top-2 left-2 right-2" : "top-6 left-6 w-96 lg:w-[450px]"
          )}>
            <Card className={cn(
              "p-1 px-3 flex flex-col shadow-2xl border border-zinc-200/80 bg-white/95 backdrop-blur-xl",
              isMobile && "rounded-2xl shadow-[0_10px_30px_rgba(0,0,0,0.1)]"
            )}>
              <div className="flex items-center gap-2">
                {isMobile ? (
                  <>
                    <button onClick={() => setIsSidebarOpen(true)} className="text-[#D4AF37] p-2 -ml-1 border-r border-zinc-100 mr-1">
                      <MapPin size={20} />
                    </button>
                    <input type="text" placeholder="POI..." className="flex-1 w-full min-w-0 bg-transparent border-none focus:ring-0 text-xs py-2 font-medium text-zinc-900" value={searchQuery} onChange={(e) => handleMapboxSearch(e.target.value)} />
                  </>
                ) : (
                  <>
                    <div className="text-[#D4AF37]">
                      {isSearchingMapbox ? <div className="w-4 h-4 border-2 border-[#D4AF37] border-t-transparent animate-spin rounded-full" /> : <Search size={18} />}
                    </div>
                    <input type="text" placeholder="Buscar dirección o POI..." className="flex-1 bg-transparent border-none focus:ring-0 text-sm py-2 font-medium text-zinc-900 placeholder:text-zinc-600" value={searchQuery} onChange={(e) => handleMapboxSearch(e.target.value)} />
                  </>
                )}
                
                <div className="flex items-center gap-1.5 ml-1 pl-2 pr-1 border-l border-white/5">
                  <button onClick={() => setShowHeatmap(!showHeatmap)} className={cn("p-1.5 rounded-lg transition-all", showHeatmap ? "bg-[#D4AF37]/20 text-[#D4AF37]" : "hover:bg-zinc-800 text-zinc-500")} title="Mapa de Calor">
                    <Layers size={18} />
                  </button>
                  <button 
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsNotificationsOpen(true);
                    }} 
                    className="relative p-1.5 hover:bg-zinc-800 rounded-lg transition-colors cursor-pointer active:scale-95"
                    title="Centro de Notificaciones y Alertas Tácticas"
                  >
                    <Bell className="w-4 h-4 text-zinc-500 hover:text-white transition-colors" />
                    <span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full animate-ping" />
                  </button>
                  <button 
                    onClick={() => setIsAuditPanelOpen(true)}
                    className={cn("p-1.5 rounded-lg transition-all hover:bg-zinc-100 text-zinc-400")} 
                    title="Auditoría de Geocercas"
                  >
                    <FileText size={18} />
                  </button>
                  <button 
                    onClick={toggleMonitorMode}
                    className={cn("p-1.5 rounded-lg transition-all hover:bg-zinc-100", isMonitorMode ? "text-[#D4AF37] bg-[#D4AF37]/10" : "text-zinc-400")} 
                    title="Modo TV / Pantalla Completa"
                  >
                    <Monitor size={18} />
                  </button>
                  <div className="w-8 h-8 rounded-full bg-zinc-100 flex items-center justify-center border border-zinc-200 ml-1">
                    <Shield className="text-[#D4AF37]" size={14} />
                  </div>
                </div>
              </div>

              {/* Suggestions Dropdown */}
              {mapboxSuggestions.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-zinc-200 rounded-xl shadow-2xl z-[60] max-h-[300px] overflow-y-auto no-scrollbar">
                  {mapboxSuggestions.map((res, i) => (
                    <button key={i} className="w-full text-left px-4 py-3 hover:bg-zinc-50 transition-colors border-b last:border-0 border-zinc-100" onClick={() => handleSelectMapboxResult(res)}>
                      <p className="text-xs font-bold text-zinc-900 line-clamp-1">{res.displayName}</p>
                      <p className="text-[10px] text-zinc-600 mt-0.5">{res.city}, {res.state}</p>
                    </button>
                  ))}
                </div>
              )}
            </Card>
          </div>

          <MapView
            center={mapCenter}
            objectives={enrichedObjectives}
            guards={activeGuards}
            incidents={data.recentIncidents}
            pathData={pathData}
            className="w-full h-full"
            onObjectiveSelect={(obj) => setSelectedObjective(obj)}
            onMapClick={(coords) => { 
              setIsAddingPoint(true);
              setIsSidebarOpen(true);
              setLastClickedCoords(coords); 
            }}
            onReverseGeocode={(address) => { 
              setNewObjective(prev => ({ ...prev, address })); 
            }}
            isPickerMode={isAddingPoint}
            draftCoords={lastClickedCoords}
            previewCoords={previewCoords}
            onPreviewClick={(coords) => {
              setIsAddingPoint(true);
              setLastClickedCoords(coords);
              setNewObjective(prev => ({ ...prev, address: searchQuery }));
              setIsSidebarOpen(true);
            }}
            selectedObjectiveId={selectedObjective?.id}
            showHeatmap={showHeatmap}
            onIncidentResolve={handleResolveIncident}
            isRelocating={isRelocating}
            onRelocationEnd={handleRelocateObjective}
          />
        </div>
        
        <LiveActivityFeed liveFeed={liveFeed} isMobile={isMobile} />

        <AnimatePresence>
          {newIncidentNotification && (
            <motion.div initial={{ y: -100, opacity: 0, scale: 0.8 }} animate={{ y: 0, opacity: 1, scale: 1 }} exit={{ y: -100, opacity: 0, scale: 0.8 }} className="fixed top-8 left-1/2 -translate-x-1/2 z-[100] w-full max-w-sm px-4">
              <div className="bg-red-600 text-white rounded-2xl shadow-[0_20px_50px_rgba(220,38,38,0.5)] p-4 border border-white/20 flex items-center gap-4">
                <div className="w-12 h-12 bg-white/20 rounded-xl flex items-center justify-center animate-pulse">
                  <Zap size={24} className="text-white" />
                </div>
                <div className="flex-1">
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] opacity-80">Alerta en Tiempo Real</p>
                  <p className="text-sm font-bold leading-tight">{newIncidentNotification.content}</p>
                  
                  {/* Photo attachment shortcut */}
                  {(() => {
                    const photoUrl = (() => {
                      if (newIncidentNotification.image_url) return newIncidentNotification.image_url;
                      if (newIncidentNotification.photo_urls) {
                        if (Array.isArray(newIncidentNotification.photo_urls)) {
                          return newIncidentNotification.photo_urls[0] || null;
                        }
                        if (typeof newIncidentNotification.photo_urls === 'string') {
                          try {
                            const parsed = JSON.parse(newIncidentNotification.photo_urls);
                            if (Array.isArray(parsed)) return parsed[0] || null;
                            return newIncidentNotification.photo_urls;
                          } catch (e) {
                            return newIncidentNotification.photo_urls;
                          }
                        }
                      }
                      return null;
                    })();

                    if (!photoUrl) return null;

                    return (
                      <div className="mt-2 flex items-center gap-2">
                        <a 
                          href={photoUrl} 
                          target="_blank" 
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 bg-white/20 hover:bg-white/30 text-white rounded-lg text-[9px] font-black uppercase tracking-widest border border-white/10 flex items-center gap-1 transition-all active:scale-95"
                        >
                          <Eye size={10} className="text-white" /> Ver Foto Adjunta
                        </a>
                      </div>
                    );
                  })()}

                  {newIncidentNotification.audio_url && (
                    <div className="mt-2 p-2 bg-black/20 rounded-xl space-y-1">
                      <p className="text-[9px] font-black text-white/90 uppercase tracking-widest flex items-center gap-1">
                        🎙️ Nota de Voz Adjunta
                      </p>
                      <audio controls src={newIncidentNotification.audio_url} className="h-8 w-full rounded-lg" />
                    </div>
                  )}
                </div>
                <button onClick={() => setNewIncidentNotification(null)} className="p-2 hover:bg-white/10 rounded-full">
                  <X size={18} />
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <ObjectiveDetailPanel 
          selectedObjective={enrichedObjectives.find((o:any)=>o.id===selectedObjective?.id) || selectedObjective}
          isAddingPoint={isAddingPoint}
          isMobile={isMobile}
          activeGuards={activeGuards}
          activeShifts={data.activeShifts || []}
          onAssignOperator={handleAssignOperator}
          setSelectedObjective={setSelectedObjective}
          handleDeleteObjective={handleDeleteObjective}
          isRelocating={isRelocating}
          setIsRelocating={setIsRelocating}
          onRelocateToOperator={handleRelocateToOperator}
        />

        <NewObjectiveForm 
          lastClickedCoords={lastClickedCoords}
          isMobile={isMobile}
          newObjective={newObjective}
          setNewObjective={setNewObjective}
          setLastClickedCoords={setLastClickedCoords}
          addressSuggestions={addressSuggestions}
          setAddressSuggestions={setAddressSuggestions}
          isSearchingAddress={isSearchingAddress}
          searchAddresses={searchAddresses}
          geocodeForward={geocodeForward}
          handleAddObjective={handleAddObjective}
        />


        <AuditReportPanel 
          isOpen={isAuditPanelOpen} 
          onClose={() => setIsAuditPanelOpen(false)} 
        />

        <NotificationsModal
          isOpen={isNotificationsOpen}
          onClose={() => setIsNotificationsOpen(false)}
          incidents={notificationsIncidents}
          onResolveIncident={handleResolveIncident}
        />
    </div>

      {isMobile && !isAddingPoint && (
        <button
          onClick={() => setIsAddingPoint(true)}
          className="fixed bottom-28 right-6 w-14 h-14 bg-primary text-black rounded-full shadow-[0_8px_30px_rgb(0,0,0,0.2)] flex items-center justify-center z-[60] border-4 border-white active:scale-95 transition-transform"
        >
          <Plus size={28} />
        </button>
      )}
      {/* --- EMERGENCY FULLSCREEN MODAL --- */}
      <AnimatePresence>
        {activeEmergency && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-xl p-6"
          >
            <div className="absolute inset-0 border-[8px] border-red-600 animate-pulse pointer-events-none" />
            <motion.div
              initial={{ scale: 0.9, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              className="bg-gray-900 border border-red-500/50 p-8 rounded-[2rem] max-w-md w-full shadow-2xl shadow-red-600/20 text-center relative z-10"
            >
              <div className="w-20 h-20 bg-red-600 rounded-full flex items-center justify-center mx-auto mb-6 animate-pulse shadow-[0_0_40px_rgba(220,38,38,0.5)]">
                <AlertTriangle size={40} className="text-white" />
              </div>
              
              <h2 className="text-3xl font-black text-red-500 uppercase tracking-tighter mb-2">
                Intervención Requerida
              </h2>
              
              <p className="text-white/80 font-medium mb-6">
                {activeEmergency.content || "Alerta de pánico activada por operador."}
              </p>

              {/* Operator Header Card */}
              <div className="flex items-center gap-4 bg-red-950/40 border border-red-500/30 p-4 rounded-2xl mb-6 text-left">
                <div className="w-16 h-16 rounded-2xl bg-zinc-800 border-2 border-red-500 overflow-hidden flex items-center justify-center shrink-0 shadow-lg">
                  {activeEmergency.operator_photo ? (
                    <img src={activeEmergency.operator_photo} alt="Cara del Operador" className="w-full h-full object-cover" />
                  ) : (
                    <User className="w-8 h-8 text-red-400" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <span className="text-[9px] font-black uppercase tracking-[0.2em] text-red-400">OPERADOR AFECTADO</span>
                  <h3 className="text-lg font-black text-white uppercase truncate">{activeEmergency.resource_name || 'Desconocido'}</h3>
                  <p className="text-[10px] text-zinc-400 font-bold uppercase tracking-wider">
                    {new Date(activeEmergency.created_at || Date.now()).toLocaleTimeString('es-AR')} HS
                  </p>
                </div>
              </div>

              {/* Direct Phone Call & WhatsApp Action Buttons */}
              {activeEmergency.operator_phone && (
                <div className="grid grid-cols-2 gap-2 mb-6">
                  <a
                    href={`tel:${activeEmergency.operator_phone.replace(/[^0-9+]/g, '')}`}
                    className="flex items-center justify-center gap-2 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition-all shadow-md active:scale-95"
                  >
                    📞 LLAMAR
                  </a>
                  <a
                    href={`https://wa.me/${activeEmergency.operator_phone.replace(/[^0-9]/g, '')}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center gap-2 py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest transition-all shadow-md active:scale-95"
                  >
                    💬 WHATSAPP
                  </a>
                </div>
              )}

              {/* GPS Location Card */}
              <div className="bg-white/5 rounded-2xl p-4 mb-6 text-left space-y-2 border border-white/10">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[9px] font-black text-red-400 uppercase tracking-widest flex items-center gap-1">
                      📍 Ubicación GPS / Puesto
                    </span>
                    <p className="text-xs font-black text-white uppercase mt-0.5">
                      {activeEmergency.objective_name || 'Ubicación en Terreno'}
                    </p>
                    <p className="text-[10px] text-zinc-300 font-medium leading-relaxed mt-0.5">
                      {activeEmergency.objective_address || (activeEmergency.latitude ? `${activeEmergency.latitude.toFixed(5)}, ${activeEmergency.longitude.toFixed(5)}` : 'GPS Registrado')}
                    </p>
                  </div>
                  {activeEmergency.latitude && activeEmergency.longitude && (
                    <button
                      onClick={() => {
                        setMapCenter([activeEmergency.latitude, activeEmergency.longitude]);
                        handleAcknowledgeEmergency();
                      }}
                      className="px-3 py-2 bg-red-600/30 border border-red-500/50 hover:bg-red-600 text-white rounded-xl text-[9px] font-black uppercase tracking-widest shrink-0"
                    >
                      🎯 VER EN MAPA
                    </button>
                  )}
                </div>
              </div>

              {/* Photo preview for emergency */}
              {(() => {
                const photoUrl = (() => {
                  if (activeEmergency.image_url) return activeEmergency.image_url;
                  if (activeEmergency.photo_urls) {
                    if (Array.isArray(activeEmergency.photo_urls)) {
                      return activeEmergency.photo_urls[0] || null;
                    }
                    if (typeof activeEmergency.photo_urls === 'string') {
                      try {
                        const parsed = JSON.parse(activeEmergency.photo_urls);
                        if (Array.isArray(parsed)) return parsed[0] || null;
                        return activeEmergency.photo_urls;
                      } catch (e) {
                        return activeEmergency.photo_urls;
                      }
                    }
                  }
                  return null;
                })();

                if (!photoUrl) return null;

                return (
                  <div className="mb-6 rounded-2xl overflow-hidden border border-red-500/30 aspect-[16/9] bg-black/40 relative group">
                    <a 
                      href={photoUrl} 
                      target="_blank" 
                      rel="noopener noreferrer"
                      className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity z-10"
                    >
                      <span className="text-[10px] font-black text-white uppercase tracking-widest bg-red-600 px-3 py-1.5 rounded-lg border border-white/10 flex items-center gap-1.5">
                        <Eye size={12} className="text-white" /> Ver Foto Completa
                      </span>
                    </a>
                    <img 
                      src={photoUrl} 
                      alt="Evidencia de Emergencia" 
                      className="w-full h-full object-cover" 
                    />
                  </div>
                );
              })()}

              {activeEmergency.audio_url && (
                <div className="mb-6 p-3 bg-red-950/60 border border-red-500/30 rounded-2xl space-y-1 text-left">
                  <p className="text-[10px] font-black text-red-400 uppercase tracking-widest flex items-center gap-1">
                    🎙️ Nota de Voz de Emergencia
                  </p>
                  <audio controls src={activeEmergency.audio_url} className="h-9 w-full rounded-xl" />
                </div>
              )}

              <button
                onClick={handleAcknowledgeEmergency}
                className="w-full py-4 bg-red-600 hover:bg-red-700 text-white font-black uppercase tracking-[0.3em] rounded-2xl transition-all shadow-lg shadow-red-600/30"
              >
                Confirmar Recepción / Apagar Alarma
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {isMonitorMode && (
        <button
          onClick={toggleMonitorMode}
          className="fixed top-6 right-6 z-[99] px-4 py-2.5 bg-zinc-950 text-white rounded-xl shadow-2xl border border-white/10 flex items-center gap-2 text-xs font-black uppercase tracking-wider hover:bg-black transition-all active:scale-95 shadow-zinc-900/50"
        >
          <MonitorOff size={14} className="text-[#D4AF37]" />
          Salir de Modo TV
        </button>
      )}
    </div>
  );
}
