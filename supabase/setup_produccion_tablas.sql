-- ==============================================================================
-- EQUILIBRA TESH - Tablas y RPCs de Producción Faltantes (Idempotente)
-- Ejecutar en Supabase SQL Editor (https://supabase.com/dashboard -> SQL Editor)
-- ==============================================================================
-- Incluye:
-- 1) Helper seguro `public.get_my_rol()` (sin recursión RLS).
-- 2) Tabla `public.expedientes_clinicos` + RLS para psicólogos.
-- 3) Tabla `public.respuestas_encuesta` (PB-021) + RLS corregido contra
--    `profiles.rol` y `pacientes.user_id`.
-- 4) RPC `public.get_horas_ocupadas(p_fecha, p_psicologo_id)` para evitar doble
--    reserva de citas sin exponer PII de otros estudiantes.
-- 5) RPC `public.citas_bloqueadas_por_inasistencia(p_uid)` para validar bloqueo
--    por inasistencias consecutivas.
-- 6) Permisos sobre secuencias IDENTITY (`sesiones`, `checkins`, etc.).
-- ==============================================================================

-- 1. Helper seguro sin recursión RLS para leer el rol real desde public.profiles
CREATE OR REPLACE FUNCTION public.get_my_rol()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(LOWER(rol::text), '')
  FROM public.profiles
  WHERE id = auth.uid()
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_my_rol() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_rol() TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_rol() TO anon;

-- 2. Tabla public.expedientes_clinicos (notas e historial clínico confidencial)
CREATE TABLE IF NOT EXISTS public.expedientes_clinicos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  folio TEXT NOT NULL,
  psicologo_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  campos_clinicos JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  CONSTRAINT expedientes_clinicos_folio_psicologo_unique UNIQUE (folio, psicologo_id)
);

CREATE INDEX IF NOT EXISTS idx_expedientes_folio ON public.expedientes_clinicos(folio);
CREATE INDEX IF NOT EXISTS idx_expedientes_psicologo ON public.expedientes_clinicos(psicologo_id);

ALTER TABLE public.expedientes_clinicos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Psicólogo puede ver sus propios expedientes" ON public.expedientes_clinicos;
DROP POLICY IF EXISTS "Psicólogo puede registrar expedientes" ON public.expedientes_clinicos;
DROP POLICY IF EXISTS "Psicólogo puede actualizar sus expedientes" ON public.expedientes_clinicos;
DROP POLICY IF EXISTS "expedientes_select" ON public.expedientes_clinicos;
DROP POLICY IF EXISTS "expedientes_insert" ON public.expedientes_clinicos;
DROP POLICY IF EXISTS "expedientes_update" ON public.expedientes_clinicos;

CREATE POLICY "expedientes_select"
  ON public.expedientes_clinicos FOR SELECT
  TO authenticated
  USING (
    psicologo_id = auth.uid()
    OR public.get_my_rol() = 'psicologo'
  );

CREATE POLICY "expedientes_insert"
  ON public.expedientes_clinicos FOR INSERT
  TO authenticated
  WITH CHECK (
    psicologo_id = auth.uid()
    AND public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura')
  );

CREATE POLICY "expedientes_update"
  ON public.expedientes_clinicos FOR UPDATE
  TO authenticated
  USING (
    psicologo_id = auth.uid()
    OR public.get_my_rol() = 'psicologo'
  )
  WITH CHECK (
    psicologo_id = auth.uid()
    OR public.get_my_rol() = 'psicologo'
  );

CREATE OR REPLACE FUNCTION public.handle_updated_at_expedientes()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trigger_expedientes_updated_at ON public.expedientes_clinicos;
CREATE TRIGGER trigger_expedientes_updated_at
  BEFORE UPDATE ON public.expedientes_clinicos
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_updated_at_expedientes();

-- 3. Tabla public.respuestas_encuesta (PB-021 / MIN-008) con RLS corregido
CREATE TABLE IF NOT EXISTS public.respuestas_encuesta (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  folio TEXT NOT NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  trigger_tipo TEXT NOT NULL CHECK (trigger_tipo IN ('alta', 'abandono')),
  trigger_fecha TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  enviada_en TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  respondida_en TIMESTAMPTZ,
  q1_satisfaccion INTEGER CHECK (q1_satisfaccion BETWEEN 1 AND 5),
  q2_escuchado INTEGER CHECK (q2_escuchado BETWEEN 1 AND 5),
  q3_claridad INTEGER CHECK (q3_claridad BETWEEN 1 AND 5),
  q4_respeto INTEGER CHECK (q4_respeto BETWEEN 1 AND 5),
  q5_tiempo_espera INTEGER CHECK (q5_tiempo_espera BETWEEN 1 AND 5),
  q6_utilidad INTEGER CHECK (q6_utilidad BETWEEN 1 AND 5),
  q7_mejoria INTEGER CHECK (q7_mejoria BETWEEN 1 AND 5),
  q8_recomendar INTEGER CHECK (q8_recomendar BETWEEN 1 AND 5),
  q9_comentarios TEXT,
  q10a_facilidad_eli INTEGER CHECK (q10a_facilidad_eli BETWEEN 1 AND 5),
  q10b_util_eli INTEGER CHECK (q10b_util_eli BETWEEN 1 AND 5),
  hash_auditoria TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_respuestas_encuesta_folio ON public.respuestas_encuesta(folio);
CREATE INDEX IF NOT EXISTS idx_respuestas_encuesta_trigger ON public.respuestas_encuesta(trigger_tipo);
CREATE INDEX IF NOT EXISTS idx_respuestas_encuesta_respondida ON public.respuestas_encuesta(respondida_en);

ALTER TABLE public.respuestas_encuesta ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Estudiante puede ver su propia encuesta" ON public.respuestas_encuesta;
DROP POLICY IF EXISTS "Estudiante puede registrar o actualizar su encuesta" ON public.respuestas_encuesta;
DROP POLICY IF EXISTS "Estudiante puede responder su encuesta pendiente" ON public.respuestas_encuesta;
DROP POLICY IF EXISTS "Psicólogos y directivos ven resultados de encuestas" ON public.respuestas_encuesta;
DROP POLICY IF EXISTS "encuestas_select" ON public.respuestas_encuesta;
DROP POLICY IF EXISTS "encuestas_insert" ON public.respuestas_encuesta;
DROP POLICY IF EXISTS "encuestas_update" ON public.respuestas_encuesta;

CREATE POLICY "encuestas_select"
  ON public.respuestas_encuesta FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura')
    OR EXISTS (
      SELECT 1
      FROM public.pacientes p
      WHERE p.user_id = auth.uid()
        AND p.folio = respuestas_encuesta.folio
    )
  );

CREATE POLICY "encuestas_insert"
  ON public.respuestas_encuesta FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    OR user_id IS NULL
    OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura')
  );

CREATE POLICY "encuestas_update"
  ON public.respuestas_encuesta FOR UPDATE
  TO authenticated
  USING (
    user_id = auth.uid()
    OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura')
    OR EXISTS (
      SELECT 1
      FROM public.pacientes p
      WHERE p.user_id = auth.uid()
        AND p.folio = respuestas_encuesta.folio
    )
  )
  WITH CHECK (
    user_id = auth.uid()
    OR user_id IS NULL
    OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura')
  );

-- 4. RPC segura para consultar horas ocupadas sin exponer PII de estudiantes
CREATE OR REPLACE FUNCTION public.get_horas_ocupadas(
  p_fecha DATE,
  p_psicologo_id UUID DEFAULT NULL
)
RETURNS TABLE (hora TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT to_char(s.fecha AT TIME ZONE 'America/Mexico_City', 'HH24:MI') AS hora
  FROM public.sesiones s
  WHERE s.estado IN ('pendiente', 'confirmada')
    AND (s.fecha AT TIME ZONE 'America/Mexico_City')::date = p_fecha
    AND (p_psicologo_id IS NULL OR s.psicologo_id IS NULL OR s.psicologo_id = p_psicologo_id);
$$;

REVOKE ALL ON FUNCTION public.get_horas_ocupadas(DATE, UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_horas_ocupadas(DATE, UUID) TO authenticated;

-- 5. RPC para verificar bloqueo de citas por 2 inasistencias consecutivas
CREATE OR REPLACE FUNCTION public.citas_bloqueadas_por_inasistencia(p_uid UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count_inasistencias INTEGER := 0;
  v_has_unresolved_urgent BOOLEAN := FALSE;
BEGIN
  IF p_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  -- Revisar si existe alerta urgente activa sin resolver en alertas_inasistencia
  IF to_regclass('public.alertas_inasistencia') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.alertas_inasistencia a
      WHERE a.estudiante_id = p_uid
        AND a.resuelta = FALSE
        AND a.prioridad = 'urgente'
    ) INTO v_has_unresolved_urgent;

    IF v_has_unresolved_urgent THEN
      RETURN TRUE;
    END IF;
  END IF;

  -- Revisar las 2 sesiones más recientes del estudiante en public.sesiones
  IF to_regclass('public.sesiones') IS NOT NULL THEN
    SELECT COUNT(*)
    INTO v_count_inasistencias
    FROM (
      SELECT s.estado
      FROM public.sesiones s
      WHERE s.estudiante_id = p_uid
      ORDER BY s.fecha DESC
      LIMIT 2
    ) latest
    WHERE latest.estado = 'no_asistio';

    IF v_count_inasistencias >= 2 THEN
      RETURN TRUE;
    END IF;
  END IF;

  RETURN FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.citas_bloqueadas_por_inasistencia(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.citas_bloqueadas_por_inasistencia(UUID) TO authenticated;

-- 6. Asegurar permisos sobre secuencias IDENTITY (sesiones, checkins, etc.)
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
