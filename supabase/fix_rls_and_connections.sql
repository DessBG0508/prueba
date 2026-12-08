-- ==============================================================================
-- EQUILIBRA TESH - Corrección Integral de RLS y Conexiones por Rol (Idempotente)
-- Alineado 100% al esquema real de Supabase (PostgreSQL)
-- Ejecutar en Supabase SQL Editor (https://supabase.com/dashboard -> SQL Editor)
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

-- 2. public.profiles (id, rol, nombre, matricula, carrera, semestre, grupo, modo_acompaniamiento)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'profiles'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.profiles', pol.policyname);
    END LOOP;

    CREATE POLICY "profiles_select_por_rol"
      ON public.profiles FOR SELECT
      TO authenticated
      USING (
        auth.uid() = id
        OR public.get_my_rol() IN ('coordinador', 'tutor', 'psicologo', 'directivo', 'jefatura')
      );

    CREATE POLICY "profiles_insert_propio_o_admin"
      ON public.profiles FOR INSERT
      TO authenticated
      WITH CHECK (
        auth.uid() = id
        OR public.get_my_rol() IN ('coordinador', 'directivo', 'jefatura')
      );

    CREATE POLICY "profiles_update_propio_o_coordinacion"
      ON public.profiles FOR UPDATE
      TO authenticated
      USING (
        auth.uid() = id
        OR public.get_my_rol() IN ('coordinador', 'directivo', 'jefatura')
      )
      WITH CHECK (
        auth.uid() = id
        OR public.get_my_rol() IN ('coordinador', 'directivo', 'jefatura')
      );
  END IF;
END $$;

-- 3. public.tutores_grupo (id, tutor_id, carrera, grupo, semestre, periodo, activo, created_at)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF to_regclass('public.tutores_grupo') IS NOT NULL THEN
    ALTER TABLE public.tutores_grupo ENABLE ROW LEVEL SECURITY;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'tutores_grupo'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.tutores_grupo', pol.policyname);
    END LOOP;

    CREATE POLICY "tutores_grupo_select"
      ON public.tutores_grupo FOR SELECT
      TO authenticated
      USING (
        tutor_id = auth.uid()
        OR public.get_my_rol() IN ('coordinador', 'tutor', 'psicologo', 'directivo', 'jefatura', 'estudiante')
      );

    CREATE POLICY "tutores_grupo_insert"
      ON public.tutores_grupo FOR INSERT
      TO authenticated
      WITH CHECK (
        public.get_my_rol() IN ('coordinador', 'directivo', 'jefatura')
      );

    CREATE POLICY "tutores_grupo_update"
      ON public.tutores_grupo FOR UPDATE
      TO authenticated
      USING (
        public.get_my_rol() IN ('coordinador', 'directivo', 'jefatura')
      )
      WITH CHECK (
        public.get_my_rol() IN ('coordinador', 'directivo', 'jefatura')
      );

    CREATE POLICY "tutores_grupo_delete"
      ON public.tutores_grupo FOR DELETE
      TO authenticated
      USING (
        public.get_my_rol() IN ('coordinador', 'directivo', 'jefatura')
      );
  END IF;
END $$;

-- 4. public.canalizaciones (id, estudiante_id, origen, canal, motivo, fecha, rol_canalizador, folio_tamizaje, prioridad, estado, psicologo_asignado, fecha_resolucion, notas)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF to_regclass('public.canalizaciones') IS NOT NULL THEN
    ALTER TABLE public.canalizaciones ENABLE ROW LEVEL SECURITY;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'canalizaciones'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.canalizaciones', pol.policyname);
    END LOOP;

    CREATE POLICY "canalizaciones_select"
      ON public.canalizaciones FOR SELECT
      TO authenticated
      USING (
        origen = auth.uid()
        OR estudiante_id = auth.uid()
        OR psicologo_asignado = auth.uid()
        OR public.get_my_rol() IN ('coordinador', 'psicologo', 'directivo', 'jefatura')
      );

    CREATE POLICY "canalizaciones_insert"
      ON public.canalizaciones FOR INSERT
      TO authenticated
      WITH CHECK (
        public.get_my_rol() IN ('tutor', 'coordinador', 'directivo', 'jefatura')
      );

    CREATE POLICY "canalizaciones_update"
      ON public.canalizaciones FOR UPDATE
      TO authenticated
      USING (
        origen = auth.uid()
        OR psicologo_asignado = auth.uid()
        OR public.get_my_rol() IN ('psicologo', 'coordinador', 'directivo', 'jefatura')
      );
  END IF;
END $$;

-- 5. public.alertas_inasistencia (id, estudiante_id, folio, tutor_id, psicologo_id, tipo_alerta, mensaje, leida_tutor, leida_psicologo, leida_estudiante, creada_en, nivel, total_inasistencias, accion, activa)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF to_regclass('public.alertas_inasistencia') IS NOT NULL THEN
    ALTER TABLE public.alertas_inasistencia ENABLE ROW LEVEL SECURITY;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'alertas_inasistencia'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.alertas_inasistencia', pol.policyname);
    END LOOP;

    CREATE POLICY "alertas_inasistencia_select"
      ON public.alertas_inasistencia FOR SELECT
      TO authenticated
      USING (
        tutor_id = auth.uid()
        OR estudiante_id = auth.uid()
        OR psicologo_id = auth.uid()
        OR public.get_my_rol() IN ('psicologo', 'coordinador', 'directivo', 'jefatura')
      );

    CREATE POLICY "alertas_inasistencia_insert"
      ON public.alertas_inasistencia FOR INSERT
      TO authenticated
      WITH CHECK (
        public.get_my_rol() IN ('tutor', 'psicologo', 'coordinador', 'directivo', 'jefatura')
      );

    CREATE POLICY "alertas_inasistencia_update"
      ON public.alertas_inasistencia FOR UPDATE
      TO authenticated
      USING (
        tutor_id = auth.uid()
        OR estudiante_id = auth.uid()
        OR psicologo_id = auth.uid()
        OR public.get_my_rol() IN ('psicologo', 'coordinador', 'directivo', 'jefatura')
      );
  END IF;
END $$;

-- 6. public.pacientes (id, folio, iniciales, edad, sexo, fecha_registro, consentimiento, autoriza_contacto, contacto, semestre, user_id, bloqueado)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF to_regclass('public.pacientes') IS NOT NULL THEN
    ALTER TABLE public.pacientes ENABLE ROW LEVEL SECURITY;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'pacientes'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.pacientes', pol.policyname);
    END LOOP;

    CREATE POLICY "pacientes_select"
      ON public.pacientes FOR SELECT
      TO authenticated
      USING (
        user_id = auth.uid()
        OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura')
      );

    CREATE POLICY "pacientes_insert"
      ON public.pacientes FOR INSERT
      TO authenticated
      WITH CHECK (
        user_id = auth.uid()
        OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura')
      );

    CREATE POLICY "pacientes_update"
      ON public.pacientes FOR UPDATE
      TO authenticated
      USING (
        user_id = auth.uid()
        OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura')
      );
  END IF;
END $$;

-- 7. public.respuestas_tamizaje (id, paciente_id, instrumento, items, total, item9, interpretacion, alerta, fecha, folio, nivel)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF to_regclass('public.respuestas_tamizaje') IS NOT NULL THEN
    ALTER TABLE public.respuestas_tamizaje ENABLE ROW LEVEL SECURITY;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'respuestas_tamizaje'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.respuestas_tamizaje', pol.policyname);
    END LOOP;

    CREATE POLICY "respuestas_tamizaje_select"
      ON public.respuestas_tamizaje FOR SELECT
      TO authenticated
      USING (
        public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura')
        OR EXISTS (
          SELECT 1 FROM public.pacientes p
          WHERE p.id = respuestas_tamizaje.paciente_id AND p.user_id = auth.uid()
        )
      );

    CREATE POLICY "respuestas_tamizaje_insert"
      ON public.respuestas_tamizaje FOR INSERT
      TO authenticated
      WITH CHECK (true);

    CREATE POLICY "respuestas_tamizaje_update"
      ON public.respuestas_tamizaje FOR UPDATE
      TO authenticated
      USING (public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura'));
  END IF;
END $$;

-- 8. public.alertas (id, respuesta_id, paciente_id, tipo, mensaje, atendida, fecha)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF to_regclass('public.alertas') IS NOT NULL THEN
    ALTER TABLE public.alertas ENABLE ROW LEVEL SECURITY;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'alertas'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.alertas', pol.policyname);
    END LOOP;

    CREATE POLICY "alertas_select"
      ON public.alertas FOR SELECT
      TO authenticated
      USING (public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura', 'coordinador'));

    CREATE POLICY "alertas_insert"
      ON public.alertas FOR INSERT
      TO authenticated
      WITH CHECK (true);

    CREATE POLICY "alertas_update"
      ON public.alertas FOR UPDATE
      TO authenticated
      USING (public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura'));
  END IF;
END $$;

-- 9. public.sesiones (id, estudiante_id, psicologo_id, fecha, modalidad, estado, creado_en)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF to_regclass('public.sesiones') IS NOT NULL THEN
    ALTER TABLE public.sesiones ENABLE ROW LEVEL SECURITY;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'sesiones'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.sesiones', pol.policyname);
    END LOOP;

    CREATE POLICY "sesiones_select"
      ON public.sesiones FOR SELECT
      TO authenticated
      USING (
        estudiante_id = auth.uid()
        OR psicologo_id = auth.uid()
        OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura')
      );

    CREATE POLICY "sesiones_insert"
      ON public.sesiones FOR INSERT
      TO authenticated
      WITH CHECK (
        estudiante_id = auth.uid()
        OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura')
      );

    CREATE POLICY "sesiones_update"
      ON public.sesiones FOR UPDATE
      TO authenticated
      USING (
        estudiante_id = auth.uid()
        OR psicologo_id = auth.uid()
        OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura')
      );
  END IF;
END $$;

-- 10. public.solicitudes_cita (id, folio_tamizaje, nombre_completo, matricula, programa_educativo, semestre, telefono, motivo_consulta, tipo_atencion, dia_cita, horario_cita, fecha_solicitud)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF to_regclass('public.solicitudes_cita') IS NOT NULL THEN
    ALTER TABLE public.solicitudes_cita ENABLE ROW LEVEL SECURITY;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'solicitudes_cita'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.solicitudes_cita', pol.policyname);
    END LOOP;

    CREATE POLICY "solicitudes_cita_select"
      ON public.solicitudes_cita FOR SELECT
      TO authenticated
      USING (
        public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura', 'coordinador')
        OR EXISTS (
          SELECT 1 FROM public.profiles pr
          WHERE pr.id = auth.uid()
            AND COALESCE(pr.matricula, '') <> ''
            AND pr.matricula = solicitudes_cita.matricula
        )
      );

    CREATE POLICY "solicitudes_cita_insert"
      ON public.solicitudes_cita FOR INSERT
      TO authenticated
      WITH CHECK (true);

    CREATE POLICY "solicitudes_cita_update"
      ON public.solicitudes_cita FOR UPDATE
      TO authenticated
      USING (
        public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura', 'coordinador')
      );
  END IF;
END $$;

-- 11. public.checkins (id, user_id, escala, emociones, riesgo, creado_en)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF to_regclass('public.checkins') IS NOT NULL THEN
    ALTER TABLE public.checkins ENABLE ROW LEVEL SECURITY;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'checkins'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.checkins', pol.policyname);
    END LOOP;

    CREATE POLICY "checkins_select"
      ON public.checkins FOR SELECT
      TO authenticated
      USING (
        user_id = auth.uid()
        OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura')
      );

    CREATE POLICY "checkins_insert"
      ON public.checkins FOR INSERT
      TO authenticated
      WITH CHECK (user_id = auth.uid());
  END IF;
END $$;

-- 12. public.anuncios & public.anuncios_inscripciones
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF to_regclass('public.anuncios') IS NOT NULL THEN
    ALTER TABLE public.anuncios ENABLE ROW LEVEL SECURITY;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'anuncios'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.anuncios', pol.policyname);
    END LOOP;

    CREATE POLICY "anuncios_select"
      ON public.anuncios FOR SELECT
      TO authenticated
      USING (
        activo = true
        OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura', 'coordinador')
      );

    CREATE POLICY "anuncios_manage"
      ON public.anuncios FOR ALL
      TO authenticated
      USING (public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura'))
      WITH CHECK (public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura'));
  END IF;

  IF to_regclass('public.anuncios_inscripciones') IS NOT NULL THEN
    ALTER TABLE public.anuncios_inscripciones ENABLE ROW LEVEL SECURITY;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'anuncios_inscripciones'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.anuncios_inscripciones', pol.policyname);
    END LOOP;

    CREATE POLICY "anuncios_inscripciones_select"
      ON public.anuncios_inscripciones FOR SELECT
      TO authenticated
      USING (
        estudiante_id = auth.uid()
        OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura')
      );

    CREATE POLICY "anuncios_inscripciones_insert"
      ON public.anuncios_inscripciones FOR INSERT
      TO authenticated
      WITH CHECK (estudiante_id = auth.uid());

    CREATE POLICY "anuncios_inscripciones_delete"
      ON public.anuncios_inscripciones FOR DELETE
      TO authenticated
      USING (estudiante_id = auth.uid());
  END IF;
END $$;

-- 13. public.recursos (la columna es `active`, NO `activo`)
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF to_regclass('public.recursos') IS NOT NULL THEN
    ALTER TABLE public.recursos ENABLE ROW LEVEL SECURITY;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'recursos'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.recursos', pol.policyname);
    END LOOP;

    CREATE POLICY "recursos_select"
      ON public.recursos FOR SELECT
      TO authenticated
      USING (
        active = true
        OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura')
      );

    CREATE POLICY "recursos_manage"
      ON public.recursos FOR ALL
      TO authenticated
      USING (public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura'))
      WITH CHECK (public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura'));
  END IF;
END $$;

-- 14. public.notas_voz, public.bloques_auditoria, public.recursadores, public.inasistencias
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF to_regclass('public.notas_voz') IS NOT NULL THEN
    ALTER TABLE public.notas_voz ENABLE ROW LEVEL SECURITY;
    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'notas_voz'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.notas_voz', pol.policyname);
    END LOOP;

    CREATE POLICY "notas_voz_acceso"
      ON public.notas_voz FOR ALL
      TO authenticated
      USING (user_id = auth.uid() OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura'))
      WITH CHECK (user_id = auth.uid() OR public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura'));
  END IF;

  IF to_regclass('public.bloques_auditoria') IS NOT NULL THEN
    ALTER TABLE public.bloques_auditoria ENABLE ROW LEVEL SECURITY;
    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bloques_auditoria'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.bloques_auditoria', pol.policyname);
    END LOOP;

    CREATE POLICY "bloques_auditoria_select"
      ON public.bloques_auditoria FOR SELECT
      TO authenticated
      USING (public.get_my_rol() IN ('psicologo', 'directivo', 'jefatura', 'coordinador'));

    CREATE POLICY "bloques_auditoria_insert"
      ON public.bloques_auditoria FOR INSERT
      TO authenticated
      WITH CHECK (true);
  END IF;

  IF to_regclass('public.recursadores') IS NOT NULL THEN
    ALTER TABLE public.recursadores ENABLE ROW LEVEL SECURITY;
    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'recursadores'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.recursadores', pol.policyname);
    END LOOP;

    CREATE POLICY "recursadores_acceso"
      ON public.recursadores FOR ALL
      TO authenticated
      USING (
        estudiante_id = auth.uid()
        OR public.get_my_rol() IN ('coordinador', 'tutor', 'psicologo', 'directivo', 'jefatura')
      )
      WITH CHECK (
        estudiante_id = auth.uid()
        OR public.get_my_rol() IN ('coordinador', 'directivo', 'jefatura')
      );
  END IF;

  IF to_regclass('public.inasistencias') IS NOT NULL THEN
    ALTER TABLE public.inasistencias ENABLE ROW LEVEL SECURITY;
    FOR pol IN
      SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'inasistencias'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.inasistencias', pol.policyname);
    END LOOP;

    CREATE POLICY "inasistencias_acceso"
      ON public.inasistencias FOR ALL
      TO authenticated
      USING (
        estudiante_id = auth.uid()
        OR registrada_por = auth.uid()
        OR public.get_my_rol() IN ('psicologo', 'tutor', 'coordinador', 'directivo', 'jefatura')
      )
      WITH CHECK (
        public.get_my_rol() IN ('psicologo', 'tutor', 'coordinador', 'directivo', 'jefatura')
      );
  END IF;
END $$;

-- 15. public.avisos_aceptados
DO $$
DECLARE
  pol RECORD;
BEGIN
  IF to_regclass('public.avisos_aceptados') IS NOT NULL THEN
    ALTER TABLE public.avisos_aceptados ENABLE ROW LEVEL SECURITY;

    FOR pol IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'avisos_aceptados'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.avisos_aceptados', pol.policyname);
    END LOOP;

    CREATE POLICY "avisos_aceptados_propio"
      ON public.avisos_aceptados FOR ALL
      TO authenticated
      USING (user_id = auth.uid())
      WITH CHECK (user_id = auth.uid());
  END IF;
END $$;

-- 16. Sincronización idempotente de tutores_grupo con los tutores ya existentes en public.profiles
DO $$
BEGIN
  IF to_regclass('public.tutores_grupo') IS NOT NULL AND to_regclass('public.profiles') IS NOT NULL THEN
    INSERT INTO public.tutores_grupo (tutor_id, carrera, grupo, semestre, periodo, activo)
    SELECT
      p.id,
      p.carrera,
      p.grupo,
      COALESCE(NULLIF(p.semestre::text, ''), '1'),
      '2026-2',
      true
    FROM public.profiles p
    WHERE COALESCE(LOWER(p.rol::text), '') = 'tutor'
      AND COALESCE(p.carrera::text, '') <> ''
      AND COALESCE(p.grupo::text, '') <> ''
      AND NOT EXISTS (
        SELECT 1
        FROM public.tutores_grupo tg
        WHERE tg.tutor_id = p.id
          AND LOWER(COALESCE(tg.carrera::text, '')) = LOWER(p.carrera::text)
          AND LOWER(COALESCE(tg.grupo::text, '')) = LOWER(p.grupo::text)
      );
  END IF;
END $$;
