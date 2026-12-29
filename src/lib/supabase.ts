import {createBrowserClient} from '@supabase/ssr';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';

const CANONICAL_704_URL = 'https://teqfiiavnyvvokuinjdy.supabase.co';


let supabaseUrl = CANONICAL_704_URL;
let supabaseAnonKey = '';

// Strict Isolation Guard: 704 application ONLY connects to the official 704 database project
if (process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/,'')===CANONICAL_704_URL) {
  supabaseUrl = CANONICAL_704_URL;
  if (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
    supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  }
}

export const isConfigured = !!supabaseAnonKey;
if(!isConfigured) {
  // No conectar con producción si falta configuración durante la compilación.
  supabaseUrl='https://unconfigured.invalid';
  supabaseAnonKey='unconfigured';
}

export function generateW3CTraceParent(): string {
  const hex = (len: number) => {
    let result = '';
    while (result.length < len) {
      result += Math.floor(Math.random() * 16).toString(16);
    }
    return result.slice(0, len);
  };
  return `00-${hex(32)}-${hex(16)}-01`;
}

export const createClient = () => {
  const traceHeader = generateW3CTraceParent();
  const traceId = traceHeader.split('-')[1];

  return createBrowserClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        'traceparent': traceHeader,
        'x-sigpad-trace-id': traceId,
      }
    }
  });
};

// Singleton instance
let _supabase: any = null;

export const supabase = (() => {
  if (typeof window === 'undefined') {
    const traceHeader = generateW3CTraceParent();
    const traceId = traceHeader.split('-')[1];
    return createSupabaseClient(supabaseUrl, supabaseAnonKey, {
      global: {
        headers: {
          'traceparent': traceHeader,
          'x-sigpad-trace-id': traceId,
        }
      }
    }) as any;
  }
  
  if (!_supabase) {
    _supabase = createClient();
  }
  return _supabase;
})();
