import {validCoords,validSite} from './geofence-center';
import { db, GPSPoint } from './db';

export interface NetworkQualityInfo {
  network_type: string;     // '4g', '3g', '2g', 'wifi', 'cellular', 'unknown'
  effective_type: string;   // '4g', '3g', '2g', 'slow-2g', 'unknown'
  rtt: number | null;       // Latencia RTT en ms
  downlink: number | null;  // Downlink en Mbps
  save_data: boolean;      // Modo ahorro de datos
  online_status: 'online' | 'offline'; // Estado interfaz
  airplane_mode: boolean;  // Indicador modo avión
  timestamp: string;       // Timestamp ISO
}

export function getNetworkQualityInfo(): NetworkQualityInfo {
  const isOnline = typeof navigator !== 'undefined' ? (navigator.onLine ?? true) : true;
  const conn: any = typeof navigator !== 'undefined' ? ((navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection) : null;

  const network_type = conn?.type || (isOnline ? 'cellular' : 'offline');
  const effective_type = conn?.effectiveType || (isOnline ? '4g' : 'offline');
  const rtt = typeof conn?.rtt === 'number' ? conn.rtt : null;
  const downlink = typeof conn?.downlink === 'number' ? conn.downlink : null;
  const save_data = Boolean(conn?.saveData);
  const online_status = isOnline ? 'online' : 'offline';
  const airplane_mode = !isOnline;

  return {
    network_type,
    effective_type,
    rtt,
    downlink,
    save_data,
    online_status,
    airplane_mode,
    timestamp: new Date().toISOString()
  };
}

function calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371e3; // meters
  const φ1 = lat1 * Math.PI / 180;
  const φ2 = lat2 * Math.PI / 180;
  const Δφ = (lat2 - lat1) * Math.PI / 180;
  const Δλ = (lon2 - lon1) * Math.PI / 180;

  const a = Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
            Math.cos(φ1) * Math.cos(φ2) *
            Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

const GRACE_PERIOD_MS = 30000; // 30 seconds
const ADAPTIVE_STATIONARY_SPEED = 0.35; // ~1.2 km/h in m/s
const STATIONARY_TIME_THRESHOLD = 45000; // 45 seconds
const NORMAL_INTERVAL = 25000; // 25s (optimized for smooth tracking with low serverless compute)
const STATIONARY_INTERVAL = 60000; // 60s (efficient heartbeat when stationary)

export class GPSTracker {
  private onUpdate: (pos: any) => void;
  private onError: (err: any) => void;
  private shiftId: string;
  private operatorId: string;
  private isSyncing = false;
  private wakeLock: any = null;
  private watchId: number | null = null;
  private isRunning = false;

  private objectiveLocation?: { lat: number, lng: number };
  private geofenceRadius?: number;
  private objectiveId?: string;

  // Geofencing state
  private loadingSite=false;
  private retrySiteAt=0;
  private gracePeriodStart: number | null = null;
  private isCurrentlyOutside = false;
  private alertTriggered = false;
  
  // Adaptive sampling state
  private lastUpdateTs = 0;
  private resumed = false;
  private stationaryStartTime: number | null = null;
  private lastTransmittedPos: { lat: number; lng: number } | null = null;

  // High-Frequency Mode (Patrol Traceability)
  private highFrequencyMode = false;
  private lastHighFreqPos: { lat: number, lng: number } | null = null;
  private roundId?: string;
  public onTracePoint?: (point: any) => void;
  private accumulatedDistance = 0;

  // Batch Insert Buffer (flush every 10 points or 30s)
  private traceBuffer: any[] = [];
  private flushTimerId: ReturnType<typeof setTimeout> | null = null;
  private readonly TRACE_BUFFER_SIZE = 10;
  private readonly TRACE_FLUSH_INTERVAL = 30000; // 30 seconds

  // Sprint 3: Reliability State
  private currentBackoffMs = 5000;
  private watchVersion=0;
  private lastFix=0;
  private lastWatch=0;
  private denied=false;
  private lockPending=false;
  private syncTimer?:ReturnType<typeof setTimeout>;
  private lastUiStamp=0;
  private latestPending=0;
  private onFreeze=()=>{
    if(!this.isRunning)return;
    this.interruptWarning();
    this.clearWatch();
  };
  private onThaw=()=>{
    if(!this.isRunning)return;
    this.resumed=true;
    this.resume();
  };
  private onPageShow=()=>this.resume();
  private permission?:PermissionStatus;
  private onPermissionChange=()=>{
    if(!this.isRunning || !this.permission)return;
    if(this.permission.state==='granted'){
      if(!this.denied)return;
      this.denied=false;
      this.resumed=true;
      if(this.visible())this.openWatch();
    }else{
      this.denied=true;
      this.interruptWarning();
      this.clearWatch();
    }
  };
  private async monitorPermission(){
    try{
      const status=await navigator.permissions?.query({name:'geolocation'});
      if(!this.isRunning || !status || this.permission)return;
      this.permission=status;
      status.addEventListener('change',this.onPermissionChange);
      if(status.state==='denied'||this.denied)this.onPermissionChange();
    }catch{ /* El seguimiento inicial también funciona sin Permissions API. */ }
  }
  private boundVisibilityHandler: () => void;
  private boundOnlineHandler: () => void;

  constructor(
    shiftId: string,
    operatorId: string,
    onUpdate: (pos: any) => void,
    onError: (err: any) => void,
    objectiveData?: { location?: { lat: number, lng: number }, radius?: number, id: string }
  ) {
    const isShiftValid = typeof shiftId === 'string' && shiftId.length > 5;
    const isOperatorValid = typeof operatorId === 'string' && operatorId.length > 2;

    this.shiftId = isShiftValid ? shiftId : 'invalid_shift';
    this.operatorId = isOperatorValid ? operatorId : 'invalid_operator';
    this.onUpdate = typeof onUpdate === 'function' ? onUpdate : () => {};
    this.onError = typeof onError === 'function' ? onError : () => {};

    this.boundVisibilityHandler = this.handleVisibilityChange.bind(this);
    this.boundOnlineHandler = this.handleOnline.bind(this);

    if (objectiveData) {
      this.objectiveLocation = objectiveData.location;
      this.geofenceRadius = objectiveData.radius;
      this.objectiveId = objectiveData.id;
    }
    
    if(this.objectiveId&&!validSite(this.objectiveLocation,this.geofenceRadius)){
      this.objectiveLocation=undefined;
      this.geofenceRadius=undefined;
      void this.fetchDynamicGeofenceData();
    }
  }

  private async fetchDynamicGeofenceData(){
    if(!this.objectiveId||this.loadingSite||Date.now()<this.retrySiteAt)return;
    this.loadingSite=true;
    this.retrySiteAt=Date.now()+60000;
    try {
      const {supabase}=await import('./supabase');
      const {data,error}=await supabase.from('objectives')
        .select('latitude,longitude,geofence_radius_meters').eq('id',this.objectiveId).single();
      if(error||!data||data.latitude==null||data.longitude==null)throw Error();
      const location={lat:Number(data.latitude),lng:Number(data.longitude)};
      const radius=Number(data.geofence_radius_meters);
      if(!validSite(location,radius))throw Error();
      this.objectiveLocation=location;
      this.geofenceRadius=radius;
    } catch {
      this.onError({code:0,message:'Geocerca pendiente de verificación.'});
    } finally {this.loadingSite=false}
  }

  public setHighFrequencyMode(enabled: boolean, roundId?: string) {
    this.highFrequencyMode = enabled;
    this.roundId = roundId;
    if (enabled) {
      console.log(`[704 GPS] High-Frequency Mode ACTIVE (Round: ${roundId})`);
      this.accumulatedDistance = 0;
      this.startFlushTimer();
    } else {
      console.log('[704 GPS] High-Frequency Mode DISABLED');
      this.lastHighFreqPos = null;
      // Flush remaining buffer before disabling
      this.flushTraceBuffer();
      this.stopFlushTimer();
    }
  }

  private startFlushTimer() {
    this.stopFlushTimer();
    this.flushTimerId = setInterval(() => {
      if (this.traceBuffer.length > 0) {
        this.flushTraceBuffer();
      }
    }, this.TRACE_FLUSH_INTERVAL);
  }

  private stopFlushTimer() {
    if (this.flushTimerId) {
      clearInterval(this.flushTimerId);
      this.flushTimerId = null;
    }
  }

  async start() {
    if (this.isRunning) return;
    this.isRunning = true;

    if(typeof document!=='undefined'){
      document.addEventListener('visibilitychange',this.boundVisibilityHandler);
      document.addEventListener('freeze',this.onFreeze);
      document.addEventListener('resume',this.onThaw);
    }
    if(typeof window!=='undefined'){
      window.addEventListener('online',this.boundOnlineHandler);
      window.addEventListener('pageshow',this.onPageShow);
      window.addEventListener('focus',this.onPageShow);
    }
    if(this.visible()){
      void this.acquireWakeLock();
      this.openWatch();
    }
    void this.monitorPermission();
    this.startSyncLoop();
  }

  private visible(){
    return typeof document==='undefined'||document.visibilityState==='visible';
  }

  private interruptWarning(){
    // La espera sin señal no confirma una primera salida.
    if(!this.alertTriggered){
      this.gracePeriodStart=null;
      this.isCurrentlyOutside=false;
    }
  }

  private clearWatch(){
    this.watchVersion++;
    if(this.watchId!==null)navigator.geolocation?.clearWatch(this.watchId);
    this.watchId=null;
  }

  private openWatch(relaxed=false){
    if(!this.isRunning||!this.visible()||this.denied)return;
    this.clearWatch();
    this.lastWatch=Date.now();
    const version=this.watchVersion;
    const current=()=>this.isRunning&&version===this.watchVersion&&this.visible();
    if(!navigator.geolocation){
      this.onError({code:0,message:'GPS no disponible'});
      return;
    }
    try{
      this.watchId=navigator.geolocation.watchPosition(
        p=>{
          // Una lectura anterior a esta sesión no acredita la ubicación al volver.
          if(current() && p.timestamp >= this.lastWatch) this.handlePosition(p);
        },
        err=>{
          if(!current())return;
          this.interruptWarning();
          if(err.code===1){this.denied=true;this.clearWatch()}
          if(err.code===3&&!relaxed){this.openWatch(true);return}
          this.onError({code:err.code,message:err.message});
        },
        {enableHighAccuracy:!relaxed,maximumAge:0,timeout:relaxed?30000:20000}
      );
    }catch{
      this.onError({code:0,message:'No se pudo iniciar el GPS'});
    }
  }

  private async acquireWakeLock(){
    if(!this.isRunning||!this.visible()||!('wakeLock' in navigator)||this.lockPending||
       (this.wakeLock&&!this.wakeLock.released))return;
    this.lockPending=true;
    try{
      const lock=await (navigator as any).wakeLock.request('screen');
      if(this.isRunning&&this.visible())this.wakeLock=lock;
      else await lock.release();
    }catch{ /* El GPS puede continuar con la pantalla activa. */ }
    finally{this.lockPending=false}
  }

  private handleVisibilityChange(){
    if(!this.isRunning)return;
    if(this.visible()){ this.resumed = true; this.resume(); }
    else{
      this.interruptWarning();
      this.clearWatch();
      if(this.traceBuffer.length)void this.flushTraceBuffer();
    }
  }

  private resume(){
    if(!this.isRunning||!this.visible())return;
    void this.acquireWakeLock();
    if(this.denied && navigator.permissions){
      void navigator.permissions.query({name:'geolocation'}).then(result=>{
        if(this.isRunning&&this.visible()&&this.denied&&result.state==='granted'){
          this.denied=false;
          this.resumed=true;
          this.openWatch();
        }
      }).catch(()=>{});
    }
    if(this.watchId===null||Date.now()-Math.max(this.lastWatch,this.lastFix)>90000){
      this.interruptWarning();
      this.openWatch();
    }
    if(navigator.onLine)void this.syncPendingPoints();
  }

  private handleOnline(){
    if(!this.isRunning)return;
    this.currentBackoffMs=5000;
    if(this.traceBuffer.length)void this.flushTraceBuffer();
    if(this.visible())this.resume();
    else void this.syncPendingPoints();
  }

  private handlePosition(pos: GeolocationPosition) {
    const now = Date.now();
    const speed = pos.coords.speed || 0;
    const lat = pos.coords.latitude;
    const lng = pos.coords.longitude;

    if(!this.isRunning||!this.visible()||!validCoords(lat,lng)||!Number.isFinite(pos.timestamp)||
       pos.timestamp<=this.lastFix||pos.timestamp<now-30000||pos.timestamp>now+5000||
       !Number.isFinite(pos.coords.accuracy)||pos.coords.accuracy<=0)return;
    if(this.lastFix&&pos.timestamp-this.lastFix>90000)this.interruptWarning();
    this.lastFix=pos.timestamp;
    if(this.objectiveId&&!validSite(this.objectiveLocation,this.geofenceRadius)){
      void this.fetchDynamicGeofenceData();
    }

    // 1. High-Frequency Distance-based logic (3m threshold for smooth Uber-like trace)
    if (this.highFrequencyMode && this.roundId) {
      const distFromLast = this.lastHighFreqPos 
        ? calculateDistance(lat, lng, this.lastHighFreqPos.lat, this.lastHighFreqPos.lng)
        : 999;
      
      if (distFromLast >= 3) { // 3 meters threshold
        if (this.lastHighFreqPos && distFromLast !== 999) {
          this.accumulatedDistance += distFromLast;
        }
        this.lastHighFreqPos = { lat, lng };
        this.savePatrolTracePoint({
          round_id: this.roundId,
          latitude: lat,
          longitude: lng,
          accuracy: pos.coords.accuracy,
          speed: pos.coords.speed,
          heading: pos.coords.heading
        });

        if (this.onTracePoint) {
          this.onTracePoint({
            lat,
            lng,
            accuracy: pos.coords.accuracy,
            speed: pos.coords.speed,
            heading: pos.coords.heading,
            timestamp: new Date().toISOString(),
            totalDistance: this.accumulatedDistance
          });
        }
      }
    }

    // 2. Adaptive sampling logic (Standard tracking)
    const distFromLast = this.lastTransmittedPos
      ? calculateDistance(lat, lng, this.lastTransmittedPos.lat, this.lastTransmittedPos.lng)
      : 999;

    // Stationary if reported speed is low OR movement is less than 10 meters
    if (speed < ADAPTIVE_STATIONARY_SPEED || distFromLast < 10) {
      if (this.stationaryStartTime === null) this.stationaryStartTime = now;
    } else {
      this.stationaryStartTime = null;
    }

    const isStationary = this.stationaryStartTime !== null && (now - this.stationaryStartTime > STATIONARY_TIME_THRESHOLD);
    const currentInterval = isStationary ? STATIONARY_INTERVAL : NORMAL_INTERVAL;

    // 3. Geofence Logic with Indoor Accuracy Tolerance & Grace Period
    if (this.shiftId!=='pending_validation' && this.shiftId!=='invalid_shift' &&
        this.objectiveLocation && this.geofenceRadius && validSite(this.objectiveLocation,this.geofenceRadius)) {
      const distance = calculateDistance(lat, lng, this.objectiveLocation.lat, this.objectiveLocation.lng);
      const accuracy = pos.coords.accuracy || 0;
      
      // Dynamic Indoor Tolerance: Subtract accuracy radius from raw distance
      // Operator is only considered outside if effective distance exceeds geofence radius
      const effectiveDistance = Math.max(0, distance - accuracy);
      const isOutside = effectiveDistance > this.geofenceRadius;

      if (isOutside) {
        if (!this.isCurrentlyOutside) {
          this.isCurrentlyOutside = true;
          this.gracePeriodStart = now;
          this.handleGeofenceWarning({ distance, effectiveDistance, graceRemaining: GRACE_PERIOD_MS });
        } else if (!this.alertTriggered && (now - (this.gracePeriodStart || 0) > GRACE_PERIOD_MS)) {
          this.alertTriggered = true;
          this.handleAbandonment({ distance, effectiveDistance, latitude: lat, longitude: lng });
        }
      } else {
        if (this.isCurrentlyOutside) {
          this.isCurrentlyOutside = false;
          this.gracePeriodStart = null;
          if (this.alertTriggered) {
            this.alertTriggered = false;
            this.handleReturn({ distance, effectiveDistance, latitude: lat, longitude: lng });
          }
        }
      }
    }

    // 4. Throttle Updates for standard transmission
    // Al volver, enviar la primera posición fresca sin repetir lecturas por cambios rápidos de pestaña.
    if (now - this.lastUpdateTs >= (this.resumed ? 10000 : currentInterval)) {
      this.resumed = false;
      this.lastUpdateTs = now;
      this.lastTransmittedPos = { lat, lng };
      
      const payload = {
        latitude: lat,
        longitude: lng,
        accuracy: pos.coords.accuracy,
        speed: pos.coords.speed,
        heading: pos.coords.heading,
        timestamp: pos.timestamp,
        isStationary,
        isOutside: this.alertTriggered,
        distanceToObjective: this.objectiveLocation ? calculateDistance(lat, lng, this.objectiveLocation.lat, this.objectiveLocation.lng) : null
      };

      this.handleLocationUpdate(payload);
    }
  }

  private savePatrolTracePoint(data: any) {
    // Buffer the point instead of inserting immediately
    this.traceBuffer.push({
      shift_id: this.shiftId,
      round_id: data.round_id,
      latitude: data.latitude,
      longitude: data.longitude,
      accuracy: data.accuracy,
      speed: data.speed,
      heading: data.heading
    });

    console.log(`[704 GPS] Trace buffered (${this.traceBuffer.length}/${this.TRACE_BUFFER_SIZE})`);

    // Flush when buffer is full
    if (this.traceBuffer.length >= this.TRACE_BUFFER_SIZE) {
      this.flushTraceBuffer();
    }
  }

  private async flushTraceBuffer() {
    if (this.traceBuffer.length === 0) return;

    const batch = [...this.traceBuffer];
    this.traceBuffer = []; // optimistically clear

    try {
      const { error } = await (await import('./supabase')).supabase
        .from('patrol_trace')
        .insert(batch);

      if (error) {
        throw error;
      } else {
        console.log(`[704 GPS] Flushed ${batch.length} trace points successfully`);
        this.currentBackoffMs = 5000; // reset backoff on success
      }
    } catch (e) {
      console.error(`[704 GPS] Batch trace exception, retrying in ${this.currentBackoffMs}ms:`, e);
      // Re-queue points
      this.traceBuffer.unshift(...batch);
      
      // Exponential Backoff
      setTimeout(() => {
        if (this.isRunning && this.traceBuffer.length > 0) {
          this.flushTraceBuffer();
        }
      }, this.currentBackoffMs);

      // Increase backoff for next time (cap at 60s)
      this.currentBackoffMs = Math.min(this.currentBackoffMs * 2, 60000);
    }
  }

  async stop() {
    this.isRunning=false;
    this.permission?.removeEventListener?.('change',this.onPermissionChange);
    this.permission=undefined;
    this.clearWatch();
    if(this.syncTimer!==undefined)clearTimeout(this.syncTimer);
    if(typeof document!=='undefined'){
      document.removeEventListener('visibilitychange',this.boundVisibilityHandler);
      document.removeEventListener('freeze',this.onFreeze);
      document.removeEventListener('resume',this.onThaw);
    }
    if(typeof window!=='undefined'){
      window.removeEventListener('online',this.boundOnlineHandler);
      window.removeEventListener('pageshow',this.onPageShow);
      window.removeEventListener('focus',this.onPageShow);
    }
    const lock=this.wakeLock;
    this.wakeLock=null;
    if(lock)void lock.release().catch(()=>{});
    // Flush any remaining trace buffer
    await this.flushTraceBuffer();
    this.stopFlushTimer();
  }

  private handleGeofenceWarning(data: any) {
    if ("vibrate" in navigator) {
      navigator.vibrate([300, 100, 300, 100, 300]);
    }
  }

  private async handleReturn(data: any) {
    try {
      await fetch('/api/tracking/alert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shift_id: this.shiftId,
          operator_id: this.operatorId,
          objective_id: this.objectiveId,
          type: 'entry',
          latitude: data.latitude,
          longitude: data.longitude,
          distance: data.distance
        })
      });
    } catch (e) {}
  }

  private async handleAbandonment(data: any) {
    try {
      const result=await fetch('/api/tracking/alert', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shift_id: this.shiftId,
          operator_id: this.operatorId,
          objective_id: this.objectiveId,
          type: 'exit',
          latitude: data.latitude,
          longitude: data.longitude,
          distance: data.distance
        })
      });

      if(!result.ok||!this.isRunning||!this.alertTriggered)return;
      // Broadcast instant alert to Manager Map via Supabase Realtime
      const { supabase } = await import('./supabase');
      const channel = supabase.channel('global-tactical-broadcast');
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          channel.send({
            type: 'broadcast',
            event: 'geofence_alert',
            payload: {
              shift_id: this.shiftId,
              operator_id: this.operatorId,
              objective_id: this.objectiveId,
              type: 'exit',
              latitude: data.latitude,
              longitude: data.longitude,
              distance: data.distance,
              timestamp: new Date().toISOString()
            }
          });
        }
      });
    } catch (e) {}
  }

  private async handleLocationUpdate(data: any) {
    const point: GPSPoint = {
      shift_id: this.shiftId,
      operator_id: this.operatorId,
      objective_id: this.objectiveId,
      latitude: data.latitude,
      longitude: data.longitude,
      accuracy: data.accuracy,
      speed: data.speed,
      heading: data.heading,
      timestamp: data.timestamp,
      status: 'pending'
    };

    if(this.shiftId==='pending_validation'||this.shiftId==='invalid_shift'){
      if(this.isRunning)this.onUpdate(data);
      return;
    }
    if(!this.isRunning||data.timestamp<=this.lastUiStamp)return;
    this.lastUiStamp=data.timestamp;
    this.onUpdate({...data,syncStatus:navigator.onLine?'pending':'offline'});
    try {
      const id=await db.gps_points.add(point);
      if(!this.isRunning||!id)return;
      if(data.timestamp===this.lastUiStamp)this.latestPending=id;
      if(navigator.onLine)await this.sendStoredPoint(id);
    }catch{
      if(this.isRunning)this.onError({code:0,message:'No se pudo guardar el punto localmente.'});
    }
  }

  public onReceipt?: (timestamp:number)=>void;

  // Evitar envíos simultáneos desde el alta, la reconexión y el temporizador.
  private static sending=new Set<number>();
  private async sendStoredPoint(id:number){
    if(!this.isRunning || GPSTracker.sending.has(id)) return;
    GPSTracker.sending.add(id);
    try {
      const row=await db.gps_points.get(id);
      if(this.isRunning && row?.status==='pending' && row.shift_id===this.shiftId &&
        row.operator_id===this.operatorId && (!row.retryAt || row.retryAt<=Date.now())){
        const pointId=await this.transmitToServer(row);
        if(pointId){
          await db.gps_points.update(id,{status:'synced',pointId});
          if(this.isRunning&&this.latestPending===id&&row.timestamp===this.lastUiStamp)
            this.onReceipt?.(row.timestamp);
        }else{
          const error_count=(row.error_count||0)+1;
          const delay=error_count===1?0:Math.min(300000,15000*2**Math.min(5,error_count-2));
          await db.gps_points.update(id,{error_count,retryAt:Date.now()+delay});
        }
      }
    } finally {
      GPSTracker.sending.delete(id);
    }
  }

  private async transmitToServer(point: GPSPoint): Promise<string|false> {
    try {
      if(!this.isRunning||point.shift_id!==this.shiftId||point.operator_id!==this.operatorId)return false;
      const response = await fetch('/api/tracking/update', {
        signal:AbortSignal.timeout?.(15000),
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shiftData: { id: point.shift_id, operator_id: point.operator_id },
          objective_id: point.objective_id,
          latitude: point.latitude,
          longitude: point.longitude,
          accuracy: point.accuracy,
          speed: point.speed,
          heading: point.heading,
          timestamp: point.timestamp,
          networkQuality: getNetworkQualityInfo()
        })
      });
      if(!response.ok) return false;
      const ack=await response.json();
      return ack?.success===true && typeof ack.pointId==='string' && !!ack.pointId && ack.shiftId===point.shift_id &&
        Date.parse(ack.recorded_at)===Math.trunc(point.timestamp)?ack.pointId:false;
    } catch (e) {
      return false;
    }
  }

  private startSyncLoop() {
    const loop = () => {
      if (!this.isRunning) return;
      if(this.visible()&&!this.denied&&Date.now()-Math.max(this.lastWatch,this.lastFix)>90000){
        this.interruptWarning();
        this.openWatch();
      }
      if (navigator.onLine && !this.isSyncing) {
        // La cola se protege con isSyncing. El control del GPS no debe esperar a la red.
        void this.syncPendingPoints();
      }
      if(this.isRunning)this.syncTimer=setTimeout(loop,15000);
    };
    loop();
  }

  private async syncPendingPoints() {
    if (this.isSyncing || !this.isRunning) return;
    this.isSyncing = true;
    try {
      if(!navigator.onLine) return;
      const pending=await db.gps_points.where('shift_id').equals(this.shiftId)
        .and(p=>p.status==='pending' && p.operator_id===this.operatorId && (!p.retryAt||p.retryAt<=Date.now())).limit(50).toArray();
      for(const p of pending){
        if(!navigator.onLine || !this.isRunning) break;
        if(p.id!=null) await this.sendStoredPoint(p.id);
      }
    } catch {
      // La próxima sincronización vuelve a consultar los puntos pendientes.
    } finally {
      this.isSyncing = false;
    }
  }

  static getAccuracyCategory(accuracyMeters: number) {
    if (accuracyMeters <= 10) return { label: 'EXCELENTE', color: 'text-green-500', bgColor: 'bg-green-500/10', level: 'excelente' };
    if (accuracyMeters <= 30) return { label: 'BUENA', color: 'text-green-400', bgColor: 'bg-green-400/10', level: 'buena' };
    if (accuracyMeters <= 100) return { label: 'MEDIA', color: 'text-amber-500', bgColor: 'bg-amber-500/10', level: 'media' };
    return { label: 'BAJA', color: 'text-red-500', bgColor: 'bg-red-500/10', level: 'baja' };
  }
}
