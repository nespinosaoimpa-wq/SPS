'use client';

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { ShieldAlert, Fingerprint } from 'lucide-react';
import { Button } from '@/components/ui/Button';

import { useAuth } from '@/components/providers/AuthProvider';

interface ShiftContextType {
  isShiftActive: boolean;
  shiftData: any | null;
  shiftId: string | null;
  startShift: (data: any, id?: string) => void;
  endShift: () => void;
  triggerManAlive: () => void;
  updateShiftData: (data: Partial<any>) => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  setHighFrequencyMode: (enabled: boolean, roundId?: string) => void;
}

const ShiftContext = createContext<ShiftContextType | undefined>(undefined);

export function ShiftProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [isShiftActive, setIsShiftActive] = useState(false);
  const [shiftData, setShiftData] = useState<any | null>(null);
  const [shiftId, setShiftId] = useState<string | null>(null);
  
  // Refs to prevent stale closures in background callbacks
  const isShiftActiveRef = React.useRef(isShiftActive);
  const shiftIdRef = React.useRef(shiftId);

  useEffect(() => {
    isShiftActiveRef.current = isShiftActive;
    shiftIdRef.current = shiftId;
  }, [isShiftActive, shiftId]);
  
  // Man Alive state
  const [showManAliveDialog, setShowManAliveDialog] = useState(false);
  const [manAliveTimer, setManAliveTimer] = useState<NodeJS.Timeout | null>(null);
  const MAN_ALIVE_INTERVAL = 10 * 60 * 1000;
  
  const [theme, setTheme] = useState<'light' | 'dark'>('light');

  // Persistence for Theme & Shift with Operator Validation
  useEffect(() => {
    const savedTheme = localStorage.getItem('704_ui_theme') as 'light' | 'dark';
    if (savedTheme) setTheme(savedTheme);

    const savedShift = localStorage.getItem('704_active_shift');
    if (!savedShift) return;

    if (!user) {
      // User is logged out -> Do not activate any shift
      setIsShiftActive(false);
      setShiftData(null);
      setShiftId(null);
      return;
    }

    try {
      const parsed = JSON.parse(savedShift);
      const storedUserId = parsed.data?.user_id;
      const storedEmail = parsed.data?.operator_email;

      // Only reject ownership if BOTH user_id and email explicitly belong to ANOTHER user
      const isDifferentUser = (storedUserId && user.id && String(storedUserId) !== String(user.id)) &&
                              (storedEmail && user.email && String(storedEmail).toLowerCase() !== String(user.email).toLowerCase());

      if (isDifferentUser) {
        console.warn('[ShiftProvider] 🧹 El turno guardado pertenece a otro usuario. Limpiando caché de turno...');
        localStorage.removeItem('704_active_shift');
        setIsShiftActive(false);
        setShiftData(null);
        setShiftId(null);
      } else {
        setIsShiftActive(true);
        setShiftData(parsed.data);
        setShiftId(parsed.id);
      }
    } catch (e) {
      localStorage.removeItem('704_active_shift');
    }
  }, [user?.id, user?.email]);

  const toggleTheme = () => {
    const newTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(newTheme);
    localStorage.setItem('704_ui_theme', newTheme);
  };
  
  const startShift = (data: any, id: string | null = null) => {
    const enrichedData = {
      ...data,
      user_id: user?.id || data?.user_id,
      operator_email: user?.email || data?.operator_email
    };
    setIsShiftActive(true);
    setShiftData(enrichedData);
    const sid = id || (data as any)?.id || null;
    setShiftId(sid);
    try {
      localStorage.setItem('704_active_shift', JSON.stringify({ id: sid, data: enrichedData }));
    } catch (e) {
      console.warn('[704 Shift] localStorage write failed:', e);
    }
    resetManAlive();
  };

  const updateShiftData = (newData: Partial<any>) => {
    // If shift is no longer active according to the latest ref state, do not write
    if (!isShiftActiveRef.current) return;

    setShiftData((prev: any) => {
      if (!prev) return null;
      const updated = { ...prev, ...newData };
      // Also update localStorage so it persists on refresh using latest ref ID
      if (shiftIdRef.current) {
        try {
          if (localStorage.getItem('704_active_shift')) {
            localStorage.setItem('704_active_shift', JSON.stringify({ id: shiftIdRef.current, data: updated }));
          }
        } catch (e) {
          console.warn('[704 Shift] localStorage update failed:', e);
        }
      }
      return updated;
    });
  };

  const endShift = () => {
    setIsShiftActive(false);
    setShiftData(null);
    setShiftId(null);
    try {
      localStorage.removeItem('704_active_shift');
    } catch (e) {
      console.warn('[704 Shift] localStorage remove failed:', e);
    }
    if (manAliveTimer) clearTimeout(manAliveTimer);
    setShowManAliveDialog(false);
  };

  const resetManAlive = () => {
    if (manAliveTimer) clearTimeout(manAliveTimer);
    setShowManAliveDialog(false);
    
    // Set next interval
    const timer = setTimeout(() => {
      triggerManAlive();
    }, MAN_ALIVE_INTERVAL);
    
    setManAliveTimer(timer);
  };

  const triggerManAlive = () => {
    if ("vibrate" in navigator) {
      navigator.vibrate([500, 200, 500, 200, 500]);
    }
    // In a real app, we'd also play a loud alarm sound here
    setShowManAliveDialog(true);
    
    // Auto-alert to base if not confirmed in 2 minutes
    setTimeout(() => {
      // Check if dialog is still open (meaning not confirmed)
      // We would send an SOS/ManDown API call here
    }, 2 * 60 * 1000);
  };

  const confirmAlive = () => {
    resetManAlive();
  };

  const trackerRef = React.useRef<any>(null);

  const setHighFrequencyMode = (enabled: boolean, roundId?: string) => {
    if (trackerRef.current) {
      trackerRef.current.setHighFrequencyMode(enabled, roundId);
    }
  };

  
  // BACKGROUND TRACKING Logic
  useEffect(() => {
    let disposed = false;
    if (isShiftActive && shiftId && user && typeof window !== 'undefined') {
      const startTracking = async () => {
        if (trackerRef.current) return; // Already running

        try {
          const { GPSTracker } = await import('@/lib/gps-tracker');
          if (disposed || trackerRef.current || shiftIdRef.current !== shiftId) return;
          // Resolve the real resource ID in priority order:
          // 1. operator_id (set when checkin passes resource_id as operator_id)
          // 2. resource_id (direct from checkin API response)
          // 3. id (fallback from shift data)
          // Never fall back to 'recurso_demo' if we have any real ID.
          const resolvedResourceId =
            shiftData?.operator_id ||
            shiftData?.resource_id ||
            shiftData?.id ||
            'recurso_demo';
          const tracker = new GPSTracker(
            shiftId || (shiftData as any)?.id,
            resolvedResourceId,
            async (pos) => {
               if (disposed || shiftIdRef.current !== shiftId) return;
               const isOutside=Boolean(pos.isOutside);
               const distToObj=pos.distanceToObjective;

               // Notify UI for live updates
               updateShiftData({ 
                 gpsCapturedAt: pos.timestamp,
                 location: { lat: pos.latitude, lng: pos.longitude, accuracy: pos.accuracy, speed: pos.speed },
                 isOutside: isOutside,
                 isAbandoned: isOutside,
                 distanceToObjective: distToObj
               });
            },
            (err) => console.warn('[704 Tracker] Background Error:', err),
            shiftData?.objectiveLocation || shiftData?.objective_id ? {
              location: shiftData.objectiveLocation,
              radius: shiftData.geofenceRadius,
              id: shiftData.objective_id
            } : undefined
          );
          trackerRef.current = tracker;
          tracker.onReceipt = stamp => {
            if (!disposed && shiftIdRef.current === shiftId && trackerRef.current === tracker)
              updateShiftData({ gpsConfirmedAt: stamp });
          };
          await tracker.start();
        } catch (e) {
          console.error("[704 Tracker] Failed to start:", e);
        }
      };
      startTracking();
    }
    return () => {
      disposed = true;
      trackerRef.current?.stop();
      trackerRef.current = null;
    };
  }, [isShiftActive, shiftId, user?.id, shiftData?.operator_id, shiftData?.resource_id, shiftData?.objective_id]);

  useEffect(() => {
    return () => {
      if (manAliveTimer) clearTimeout(manAliveTimer);
    };
  }, []);

  return (
    <ShiftContext.Provider value={{ 
      isShiftActive, 
      shiftData, 
      shiftId, 
      startShift, 
      endShift, 
      triggerManAlive,
      updateShiftData,
      theme,
      toggleTheme,
      setHighFrequencyMode
    }}>
      {children}

      {showManAliveDialog && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-white/60 backdrop-blur-md p-6 animate-fade-in">
          <div className="bg-white border border-gray-100 rounded-[2.5rem] p-10 w-full max-w-sm text-center shadow-2xl shadow-primary/10 animate-scale-up">
            <div className="w-24 h-24 bg-primary/10 text-primary rounded-3xl flex items-center justify-center mx-auto mb-8 animate-bounce">
              <ShieldAlert size={48} />
            </div>
            <h2 className="text-2xl font-black text-gray-900 uppercase tracking-tighter mb-3">Control de Presencia</h2>
            <p className="text-gray-500 text-sm font-medium mb-10 leading-relaxed px-4">
              Por favor, confirmá que te encontrás en tu puesto para mantener el registro de actividad.
            </p>
            
            <Button 
              onClick={confirmAlive}
              className="w-full h-16 bg-primary hover:bg-primary-dark text-black text-sm font-black uppercase tracking-widest gap-3 rounded-2xl shadow-lg shadow-primary/20"
            >
              <Fingerprint className="w-6 h-6" />
              Confirmar Presencia
            </Button>
          </div>
        </div>
      )}
    </ShiftContext.Provider>
  );
}

export function useShift() {
  const context = useContext(ShiftContext);
  if (context === undefined) {
    throw new Error('useShift must be used within a ShiftProvider');
  }
  return context;
}
