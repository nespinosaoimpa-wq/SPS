'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
import {sessionRole} from '@/lib/operator-account';
import {latestOnly} from '@/lib/verified-session';
import { supabase } from '@/lib/supabase';

interface AuthContextType {
  user: User | null;
  session: Session | null;
  loading: boolean;
  role: string | null;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  session: null,
  loading: true,
  role: null,
  signOut: async () => {},
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const versions=latestOnly();
    let retryPending=false;
    // Los datos guardados en el equipo no deciden la identidad ni el rol.
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event:string,next:Session|null)=>{
      const current=versions.begin();
      retryPending=false;
      if(!next?.user){
        setSession(null);
        setUser(null);
        setRole(null);
        setLoading(false);
        return;
      }
      setLoading(true);
      setRole(null);
      setSession(prev=>prev?.user.id===next.user.id?prev:null);
      setUser(prev=>prev?.id===next.user.id?prev:null);
      // No esperar operaciones de Auth dentro de su propio callback.
      setTimeout(async()=>{
        if(!current()) return;
        try {
          const {data,error}=await supabase.auth.getUser(next.access_token);
          if(!current()) return;
          if(error && (!error.status || error.status>=500)) throw error;
          const verified=!error && data?.user?.id===next.user.id ? data.user : null;
          const resolved=verified?await sessionRole(supabase,verified):null;
          if(!current()) return;
          setRole(resolved);
          setUser(resolved?verified:null);
          setSession(resolved?{...next,user:verified}:null);
        } catch {
          if(current()) retryPending=true;
        } finally {
          if(current()) setLoading(false);
        }
      },0);
    });
    const retry=()=>{
      if(!retryPending) return;
      retryPending=false;
      void supabase.auth.refreshSession().then(({error}:any)=>{
        if(error) retryPending=true;
      }).catch(()=>{retryPending=true});
    };
    window.addEventListener('online',retry);
    return ()=>{
      versions.cancel();
      window.removeEventListener('online',retry);
      subscription.unsubscribe();
    };
  }, []);

  const signOut = async () => {
    try {
      await supabase.auth.signOut({scope:'local'});
    } catch (e) {}
    if (typeof window !== 'undefined') {
      localStorage.removeItem('704_active_shift');
      localStorage.removeItem('704_user');
      localStorage.removeItem('sps_704_auth_token');
      localStorage.removeItem('704_current_shift');
      localStorage.removeItem('704_shift_start_time');
      localStorage.removeItem('704_shift_id');
      localStorage.removeItem('704_operator_id');
      sessionStorage.clear();
      document.cookie = "704_bypass_active=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    }
    window.location.href = '/login';
  };

  return (
    <AuthContext.Provider value={{ user, session, loading, role, signOut }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
