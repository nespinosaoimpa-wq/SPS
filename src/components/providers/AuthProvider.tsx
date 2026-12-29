'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { sameAccount } from '@/lib/book-session';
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
    // 1. Instant local hydration for mobile (<5ms FCP)
    if (typeof window !== 'undefined') {
      try {
        const localUserJson = localStorage.getItem('704_user');
        if (localUserJson) {
          const localUser = JSON.parse(localUserJson);
          setUser(localUser);
          setRole(localUser.role || localUser.user_metadata?.role || null);
          setLoading(false);
        }
      } catch (e) {}
    }

    let version = 0;
    const clearStale = (expected:number) => {
      // Cerrar solo la sesión de este dispositivo y fuera del callback de Auth.
      setTimeout(() => {
        if (expected === version) void supabase.auth.signOut({scope:'local'}).catch(() => {});
      },0);
    };
    const initAuth = async () => {
      // 🛡️ TACTICAL BRIDGE: Check for temporary auth cookie from OAuth callback
      const getCookie = (name: string) => {
        const value = `; ${document.cookie}`;
        const parts = value.split(`; ${name}=`);
        if (parts.length === 2) return decodeURIComponent(parts.pop()?.split(';').shift() || '');
        return null;
      };

      const tempAuth = getCookie('704_auth_temp');
      if (tempAuth) {
        try {
          const parsed = JSON.parse(tempAuth);
          localStorage.setItem('704_user', tempAuth);
          setUser(parsed);
          setRole(parsed.role);
          document.cookie = "704_auth_temp=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
          setLoading(false);
          return;
        } catch (e) {}
      }

      try {
        const initial = version;
        const { data: { session: supabaseSession } } = await supabase.auth.getSession();
        if (initial !== version) return;
        const localUserJson = typeof window !== 'undefined' ? localStorage.getItem('704_user') : null;
        const localUser = localUserJson ? JSON.parse(localUserJson) : null;

        // 🛡️ HANDOVER SAFEGUARD: Prevent Guard A's stale Supabase session from bleeding into Guard B's login
        if (supabaseSession && localUser) {
          if (!sameAccount(supabaseSession.user, localUser)) {
            clearStale(initial);
            setSession(null);
            setUser(localUser);
            setRole(localUser.role || localUser.user_metadata?.role || null);
            setLoading(false);
            return;
          }
        }
        
        if (supabaseSession) {
          setSession(supabaseSession);
          setUser(supabaseSession.user);
          
          const { data: profile } = await supabase
            .from('users')
            .select('role')
            .eq('id', supabaseSession.user.id)
            .maybeSingle();
          if (initial !== version) return;
          setRole(profile?.role || (supabaseSession.user.user_metadata?.role as string) || null);
        } else if (localUser) {
          setUser(localUser);
          setRole(localUser.role || localUser.user_metadata?.role || null);
        }
      } catch (e) {
        console.warn('[AuthProvider] Network session check warning:', e);
      } finally {
        setLoading(false);
      }
    };

    initAuth();

    // 2. Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      const current = ++version;
      const localUserJson = typeof window !== 'undefined' ? localStorage.getItem('704_user') : null;
      const localUser = localUserJson ? JSON.parse(localUserJson) : null;

      if (session?.user && localUser) {
        if (!sameAccount(session.user,localUser)) {
          clearStale(current);
          setSession(null);
          setUser(localUser);
          setRole(localUser.role || localUser.user_metadata?.role || null);
          setLoading(false);
          return;
        }
      }

      setSession(session);
      setUser(session?.user ?? localUser ?? null);
      
      if (session?.user) {
        // Consultar el perfil fuera del bloqueo de Supabase Auth.
        setRole(null);
        setTimeout(async () => {
          if (current !== version) return;
          try {
            const {data:profile} = await supabase.from('users').select('role')
              .eq('id',session.user.id).maybeSingle();
            if (current === version) setRole(profile?.role || session.user.user_metadata?.role || localUser?.role || null);
          } catch {
            if (current === version) setRole(null);
          } finally {
            if (current === version) setLoading(false);
          }
        },0);
        return;
      } else if (localUser) {
        setUser(localUser);
        setRole(localUser.role || localUser.user_metadata?.role || null);
      } else {
        setRole(null);
      }
      
      setLoading(false);
    });

    return () => {
      version++;
      subscription.unsubscribe();
    };
  }, []);

  const signOut = async () => {
    try {
      await supabase.auth.signOut();
    } catch (e) {}
    if (typeof window !== 'undefined') {
      localStorage.removeItem('704_active_shift');
      localStorage.removeItem('704_user');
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
