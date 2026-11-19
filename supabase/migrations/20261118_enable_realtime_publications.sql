-- ==============================================================================
-- SPS-704: Optimización de Publicación Realtime en Supabase
-- Habilita la replicación en tiempo real (WAL) para las tablas operativas clave.
-- Idempotente: seguro de ejecutar múltiples veces sin error.
-- ==============================================================================

DO $$
DECLARE
  tbl text;
  tables text[] := ARRAY[
    'resources', 
    'objectives', 
    'guard_shifts', 
    'guard_book_entries', 
    'alarms', 
    'incidents', 
    'profiles', 
    'patrol_trace', 
    'gps_tracking',
    'geofencing_incidents'
  ];
BEGIN
  -- Asegurar que la publicación supabase_realtime exista
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;

  -- Agregar tablas a la publicación si existen y no están ya agregadas
  FOREACH tbl IN ARRAY tables LOOP
    IF EXISTS (
      SELECT 1 FROM information_schema.tables 
      WHERE table_schema = 'public' AND table_name = tbl
    ) THEN
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables 
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I;', tbl);
      END IF;
    END IF;
  END LOOP;
END $$;
