'use client';

import React, { useEffect, useState, useRef } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import { supabase } from '@/lib/supabase';
import {roundEnd,roundGeometry,readRound} from '@/lib/round-geometry';
import { Shield, ChevronRight } from 'lucide-react';

// Configure Mapbox Token
mapboxgl.accessToken = process.env.NEXT_PUBLIC_MAPBOX_ACCESS_TOKEN || process.env.NEXT_PUBLIC_MAPBOX_TOKEN || '';

interface RecorridosTabProps {
  objectiveId: string;
}

export default function RecorridosTab({ objectiveId }: RecorridosTabProps) {
  const mapContainer = useRef<HTMLDivElement>(null);
  const map = useRef<mapboxgl.Map | null>(null);
  const [rounds, setRounds] = useState<any[]>([]);
  const [selectedRound, setSelectedRound] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);

  const [requested,setRequested]=useState(false);
  const [ready,setReady]=useState(false);
  const [notice,setNotice]=useState('');
  const [listError,setListError]=useState(false);
  const popupRef = useRef<mapboxgl.Popup | null>(null);

  useEffect(()=>{
    let stale=false;
    setSelectedRound(null);
    setRounds([]);
    setListError(false);
    setIsLoading(true);
    async function list(){
      const result=await supabase.from('patrol_rounds')
        .select('id,objective_id,resource_id,operator_id,started_at,round_start,start_at,created_at,ended_at,round_end,end_at')
        .eq('objective_id',objectiveId).order('created_at',{ascending:false}).limit(30);
      if(stale)return;
      if(result.error||!result.data)throw Error();
      const ids=Array.from(new Set(result.data.map(r=>r.resource_id||r.operator_id).filter(Boolean)));
      const names=new Map<string,string>();
      if(ids.length){
        const staff=await supabase.from('resources').select('id,name').in('id',ids);
        staff.data?.forEach(r=>names.set(r.id,r.name));
      }
      if(!stale)setRounds(result.data.map(r=>({...r,name:names.get(r.resource_id||r.operator_id)})));
    }
    list().catch(()=>{if(!stale)setListError(true)}).finally(()=>{if(!stale)setIsLoading(false)});
    return ()=>{stale=true};
  },[objectiveId]);

  // 2. Initialize isolated Mapbox instance
  useEffect(() => {
    if (!requested||!mapContainer.current) return;

    if(!mapboxgl.accessToken){setNotice('Falta la configuración del mapa.');return;}
    try {
    map.current = new mapboxgl.Map({
      container: mapContainer.current,
      style: 'mapbox://styles/mapbox/light-v11',
      center: [-60.7, -31.6],
      zoom: 14,
      pitch: 45,
      antialias: true
    });

    } catch {setNotice('El dispositivo no pudo iniciar el mapa.');return;}
    const instance=map.current;
    instance.on('error',()=>{if(map.current===instance && !instance.getSource('route-main'))setNotice('No se pudo iniciar el mapa. Revisá la conexión.');});
    instance.on('style.load', () => {
      const currentMap = map.current;
      if (currentMap!==instance) return;

      const layers = currentMap.getStyle().layers;
      let labelLayerId;
      for (let i = 0; i < layers.length; i++) {
        if (layers[i].id.indexOf('label') !== -1) {
          labelLayerId = layers[i].id;
          break;
        }
      }

      currentMap.addLayer(
        {
          id: '3d-buildings',
          source: 'composite',
          'source-layer': 'building',
          filter: ['==', 'extrude', 'true'],
          type: 'fill-extrusion',
          minzoom: 15,
          paint: {
            'fill-extrusion-color': '#e2ded4',
            'fill-extrusion-height': [
              'interpolate',
              ['linear'],
              ['zoom'],
              15,
              0,
              15.05,
              ['get', 'height']
            ],
            'fill-extrusion-base': [
              'interpolate',
              ['linear'],
              ['zoom'],
              15,
              0,
              15.05,
              ['get', 'min_height']
            ],
            'fill-extrusion-opacity': 1.0
          }
        },
        labelLayerId
      );

      currentMap.addSource('route-shadow', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      });
      
      currentMap.addSource('route-main', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      });

      currentMap.addSource('route-points', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      });

      currentMap.addLayer({
        id: 'route-shadow-layer',
        type: 'line',
        source: 'route-shadow',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#18181b',
          'line-width': ['interpolate', ['linear'], ['zoom'], 12, 4, 18, 10],
          'line-opacity': 0.8
        }
      });

      currentMap.addLayer({
        id: 'route-main-layer',
        type: 'line',
        source: 'route-main',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': '#D4AF37',
          'line-width': ['interpolate', ['linear'], ['zoom'], 12, 2, 18, 6],
          'line-blur': 0.5
        }
      });

      currentMap.addLayer({
        id: 'route-points-hover',
        type: 'circle',
        source: 'route-points',
        paint: {
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 4, 18, 12],
          'circle-color': ['case', ['==',['get','ambiguous'],true], '#b45309', '#166534'],
          'circle-opacity': 0.76,
          'circle-stroke-color': [
            'case',
            ['boolean', ['feature-state', 'hover'], false],
            '#18181b',
            'transparent'
          ],
          'circle-stroke-width': 2
        }
      });

      setReady(true);
      popupRef.current = new mapboxgl.Popup({
        closeButton: false,
        closeOnClick: false,
        className: 'forensic-popup',
        offset: 15
      });

      let hoveredPointId: string | number | null = null;

      currentMap.on('mousemove', 'route-points-hover', (e) => {
        if (!e.features || e.features.length === 0) return;
        currentMap.getCanvas().style.cursor = 'crosshair';
        
        const feature = e.features[0];
        
        if (hoveredPointId !== null) {
          currentMap.setFeatureState(
            { source: 'route-points', id: hoveredPointId },
            { hover: false }
          );
        }
        hoveredPointId = feature.id as number;
        currentMap.setFeatureState(
          { source: 'route-points', id: hoveredPointId },
          { hover: true }
        );

        const props = feature.properties;
        const html = `
          <div style="background: white; border: 1px solid #e5e7eb; border-radius: 8px; padding: 12px; min-width: 140px; box-shadow: 0 10px 15px -3px rgba(0,0,0,0.1)">
            <div style="display: flex; align-items: center; gap: 8px; margin-bottom: 8px; padding-bottom: 8px; border-bottom: 1px solid #f3f4f6">
              <div style="width: 6px; height: 6px; border-radius: 9999px; background: #D4AF37"></div>
              <span style="font-weight: 900; text-transform: uppercase; letter-spacing: 0.1em; font-size: 9px; color: #71717a">Telemetría</span>
            </div>
            <div style="display: flex; flex-direction: column; gap: 4px">
              <div style="display: flex; justify-content: space-between; font-size: 11px">
                <span style="font-weight: 700; color: #a1a1aa">Registro:</span>
                <span style="font-family: monospace; font-weight: 900">${props?.time}</span>
              </div>
              <div style="display: flex; justify-content: space-between; font-size: 11px">
                <span style="font-weight: 700; color: #a1a1aa">Velocidad:</span>
                <span style="font-family: monospace; font-weight: 900">${props?.speed} km/h</span>
              </div>
              <div style="display: flex; justify-content: space-between; font-size: 11px">
                <span style="font-weight: 700; color: #a1a1aa">Precisión:</span>
                <span style="font-family: monospace; font-weight: 900">±${props?.accuracy} m</span>
              </div>
            </div>
          </div>
        `;
        
        const coords = (feature.geometry as any).coordinates.slice();
        if (popupRef.current) {
          popupRef.current.setLngLat(coords as [number, number]).setHTML(html).addTo(currentMap);
        }
      });

      currentMap.on('mouseleave', 'route-points-hover', () => {
        currentMap.getCanvas().style.cursor = '';
        if (hoveredPointId !== null) {
          currentMap.setFeatureState(
            { source: 'route-points', id: hoveredPointId },
            { hover: false }
          );
        }
        hoveredPointId = null;
        if (popupRef.current) popupRef.current.remove();
      });
    });

    return () => {
      popupRef.current?.remove();
      map.current?.remove();
      map.current=null;
    };
  }, [requested]);

  useEffect(()=>{
    const current=map.current;
    if(!ready||!current)return;
    const ctrl=new AbortController();
    const source=(name:string)=>current.getSource(name) as mapboxgl.GeoJSONSource;
    popupRef.current?.remove();
    for(const name of ['route-shadow','route-main','route-points']){
      current.removeFeatureState({source:name});
      source(name)?.setData({type:'FeatureCollection',features:[]});
    }
    if(!selectedRound||selectedRound.objective_id!==objectiveId){setNotice('');return}
    setNotice('Cargando registros…');
    async function draw(){
      const rows=await readRound(supabase,objectiveId,selectedRound.id,ctrl.signal);
      if(!rows||ctrl.signal.aborted)return;
      const g=roundGeometry(rows);
      if(!g.points.length){setNotice(rows.length?'No hay puntos válidos.':'Sin puntos registrados para este rondín.');return}
      const lines:GeoJSON.FeatureCollection={type:'FeatureCollection',features:g.lines.map(coordinates=>({
        type:'Feature',properties:{},geometry:{type:'LineString',coordinates}
      }))};
      const formatter=new Intl.DateTimeFormat('es-AR',{timeZone:'America/Argentina/Buenos_Aires',
        hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
      const dots:GeoJSON.FeatureCollection={type:'FeatureCollection',features:g.points.map((p,id)=>({
        type:'Feature',id,geometry:{type:'Point',coordinates:p.xy},properties:{
          time:formatter.format(p.ms),ambiguous:p.ambiguous,
          speed:p.speed===null?'—':(p.speed*3.6).toFixed(1),
          accuracy:p.accuracy===null?'—':p.accuracy.toFixed(1)
        }
      }))};
      if(ctrl.signal.aborted||!current)return;
      source('route-shadow').setData(lines);
      source('route-main').setData(lines);
      source('route-points').setData(dots);
      const bounds=new mapboxgl.LngLatBounds();
      g.points.forEach(p=>bounds.extend(p.xy));
      current.fitBounds(bounds,{padding:45,maxZoom:18,duration:400});
      setNotice([g.points.length+' puntos · '+g.lines.length+' tramos estimados',
        g.ambiguous?g.ambiguous+' en ámbar con hora compartida y orden incierto':'',
        g.gaps?g.gaps+' intervalos mayores a 90 s':'',
        g.invalid?g.invalid+' registros inválidos':'',
        g.undated?'Sin línea por falta de hora':''].filter(Boolean).join(' · '));
    }
    draw().catch(()=>{if(!ctrl.signal.aborted)setNotice('No se pudo cargar el recorrido completo. Volvé a seleccionar el rondín.')});
    return ()=>{ctrl.abort();current.stop()};
  },[selectedRound,ready,objectiveId]);

  return (
    <div className="flex flex-col md:flex-row h-[710px] md:h-[600px] w-full rounded-2xl overflow-hidden border border-zinc-200 shadow-sm bg-zinc-50">
      <div className="w-full md:w-[35%] md:min-w-[320px] md:max-w-[400px] h-[290px] md:h-full flex flex-col bg-zinc-50 border-r border-zinc-200">
        <div className="p-5 border-b border-zinc-200 bg-white">
          <h2 className="text-sm font-black text-zinc-900 uppercase tracking-tight">Auditoría de Recorridos</h2>
          <p className="text-[10px] text-zinc-500 font-bold uppercase tracking-widest mt-1">Últimos 30 rondines</p>
        </div>
        
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {isLoading ? (
            <div className="flex justify-center items-center h-full">
              <div className="w-8 h-8 border-2 border-zinc-200 border-t-[#D4AF37] rounded-full animate-spin"></div>
            </div>
          ) : listError ? <p role="alert">No se pudo consultar el historial.</p> : rounds.length > 0 ? (
            rounds.map((round) => {
              const startIso = round.started_at || round.start_at || round.round_start || round.created_at;
              const endIso = roundEnd(round);
              const start = startIso ? new Date(startIso) : new Date();
              const end = endIso ? new Date(endIso) : null;
              const isSelected = selectedRound?.id === round.id;

              return (
                <div 
                  key={round.id}
                  onClick={() => {setRequested(true);setSelectedRound({...round})}}
                  className={`w-full text-left p-4 rounded-xl cursor-pointer transition-all bg-white shadow-sm border ${isSelected ? 'border-[#D4AF37] ring-1 ring-[#D4AF37]/50' : 'border-zinc-200 hover:border-zinc-300'}`}
                >
                  <div className="flex items-start justify-between mb-3">
                    <div className="flex items-center gap-3">
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${isSelected ? 'bg-[#D4AF37]/10 border-[#D4AF37]/30 text-[#D4AF37]' : 'bg-zinc-50 border-zinc-100 text-zinc-400'}`}>
                        <Shield size={18} />
                      </div>
                      <div>
                        <p className="text-xs font-black text-zinc-900 uppercase tracking-tight line-clamp-1">{round.name || 'Recurso Desconocido'}</p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className={`w-1.5 h-1.5 rounded-full ${end ? 'bg-zinc-300' : 'bg-amber-500'}`}></span>
                          <span className="text-[9px] font-black uppercase tracking-widest text-zinc-500">{end ? 'Completado' : 'Sin cierre registrado'}</span>
                        </div>
                      </div>
                    </div>
                    <ChevronRight size={16} className={isSelected ? 'text-[#D4AF37]' : 'text-zinc-300'} />
                  </div>
                  
                  <div className="flex items-center justify-between pt-3 border-t border-zinc-100">
                    <div className="flex items-center gap-4">
                      <div className="flex flex-col">
                        <span className="text-[8px] font-black uppercase tracking-[0.2em] text-zinc-400">Inicio</span>
                        <span className="text-[10px] font-mono font-black text-zinc-900">{start.toLocaleString('es-AR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',timeZone:'America/Argentina/Buenos_Aires'})}</span>
                      </div>
                      <div className="w-px h-6 bg-zinc-200"></div>
                      <div className="flex flex-col">
                        <span className="text-[8px] font-black uppercase tracking-[0.2em] text-zinc-400">Fin</span>
                        <span className="text-[10px] font-mono font-black text-zinc-900">{end ? end.toLocaleTimeString('es-AR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Argentina/Buenos_Aires'}) : '--:--'}</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="py-12 text-center">
              <p className="text-[10px] font-black uppercase tracking-widest text-zinc-400 italic">No hay rondas recientes</p>
            </div>
          )}
        </div>
      </div>

      <div className="flex-1 relative bg-zinc-200">
        <div ref={mapContainer} className="w-full h-full" />
        {selectedRound && <div role="status" className="absolute bottom-7 left-3 right-3 rounded-lg bg-white/95 p-3 text-xs text-zinc-900 shadow">
          {notice||'Preparando el mapa…'}
        </div>}
        {!selectedRound && (
          <div className="absolute inset-0 bg-white/60 backdrop-blur-sm flex flex-col items-center justify-center z-10 transition-opacity">
            <div className="w-16 h-16 bg-white rounded-2xl flex items-center justify-center shadow-xl border border-zinc-200 mb-4">
              <Shield size={28} className="text-zinc-300" />
            </div>
            <p className="text-xs font-black text-zinc-900 uppercase tracking-widest">Esperando Selección</p>
            <p className="text-[10px] text-zinc-500 font-bold uppercase mt-1">Seleccioná un rondín del historial para visualizar la telemetría</p>
          </div>
        )}
      </div>
    </div>
  );
}
