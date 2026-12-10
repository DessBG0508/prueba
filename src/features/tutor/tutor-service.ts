import { createClient } from "@supabase/supabase-js";
import {
  supabase,
  supabaseUrl,
  supabaseAnonKey,
  hasRealSupabaseSession,
  UUID_REGEX,
} from "@/lib/supabase";
import { TESH_CAREERS } from "@/lib/directivo-data";

export type CanalizacionPrioridad = "baja" | "normal" | "alta" | "urgente";
export type CanalizacionEstado = "pendiente" | "aceptada" | "rechazada" | "completada";
export type AlertaTipo = "no_asistio" | "inasistencia_repetida" | "no_canalizacion";

export interface TutorProfile {
  id: string;
  nombre: string;
  email?: string;
  matricula?: string;
  carrera?: string;
  grupo?: string;
  semestre?: string;
  rol?: string;
}

export const TESH_TUTORIAS_CARRERAS = TESH_CAREERS;

export const TESH_PERIODOS_SUGERIDOS = ["2026-1", "2026-2", "2027-1", "2027-2"] as const;

export interface PeriodoParityInfo {
  periodo: string;
  term: "1" | "2" | "custom";
  parity: "par" | "impar" | "todos";
  label: string;
  monthsLabel: string;
  semestres: string[];
}

export function getPeriodoParityInfo(periodo: string): PeriodoParityInfo {
  const clean = periodo.trim();
  const match = clean.match(/^(\d{4})-(1|2)$/);
  if (!match) {
    return {
      periodo: clean,
      term: "custom",
      parity: "todos",
      label: "Todos los semestres (1º–9º)",
      monthsLabel: "Periodo personalizado",
      semestres: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
    };
  }
  const term = match[2] as "1" | "2";
  if (term === "1") {
    return {
      periodo: clean,
      term: "1",
      parity: "par",
      label: "Semestres pares (2º, 4º, 6º, 8º)",
      monthsLabel: "Febrero / Marzo – Julio",
      semestres: ["2", "4", "6", "8"],
    };
  }
  return {
    periodo: clean,
    term: "2",
    parity: "impar",
    label: "Semestres impares (1º, 3º, 5º, 7º, 9º)",
    monthsLabel: "Agosto – Enero",
    semestres: ["1", "3", "5", "7", "9"],
  };
}

export function getPreviousPeriodo(periodo: string): string {
  const match = periodo.trim().match(/^(\d{4})-(1|2)$/);
  if (!match) return "2026-1";
  const year = Number(match[1]);
  const term = match[2];
  return term === "2" ? `${year}-1` : `${year - 1}-2`;
}

export interface TutorGrupoAssignment {
  id: string;
  tutor_id: string;
  tutor_nombre?: string;
  carrera: string;
  grupo: string;
  semestre: string;
  periodo?: string;
  activo?: boolean;
  created_at?: string;
}

export interface TutorStudentItem {
  id: string;
  nombre: string;
  matricula: string;
  carrera: string;
  grupo: string;
  semestre: string;
}

export interface CanalizacionRecord {
  id: string;
  tutor_id: string;
  tutor_nombre?: string;
  psicologo_id?: string | null;
  psicologo_nombre?: string | null;
  estudiante_id: string;
  estudiante_nombre?: string;
  estudiante_iniciales?: string;
  folio?: string | null;
  carrera?: string;
  grupo?: string;
  semestre?: string;
  motivo: string;
  prioridad: CanalizacionPrioridad;
  estado: CanalizacionEstado;
  motivo_rechazo?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface AlertaInasistencia {
  id: string;
  tutor_id: string;
  psicologo_id?: string | null;
  estudiante_id?: string | null;
  folio?: string | null;
  tipo_alerta: AlertaTipo;
  prioridad?: CanalizacionPrioridad;
  mensaje: string;
  leida_tutor: boolean;
  leida_estudiante?: boolean;
  created_at: string;
}

const TUTORES_GRUPO_KEY = "equilibra_tutores_grupo_v1";
const CANALIZACIONES_KEY = "equilibra_canalizaciones_v1";
const ALERTAS_TUTOR_KEY = "equilibra_alertas_inasistencia_v1";
const DEMO_STUDENTS_KEY = "equilibra_demo_students_v1";
const DEMO_TUTORS_KEY = "equilibra_demo_tutores_v1";

const DEMO_TUTOR_PROFILES: TutorProfile[] = [
  {
    id: "demo-tutor-carlos",
    nombre: "Mtro. Carlos Mendoza",
    email: "tutor@tesh.mx",
    matricula: "TUT-50101",
    carrera: "Ing. en Sistemas Computacionales",
    grupo: "501",
    semestre: "5",
    rol: "tutor",
  },
  {
    id: "demo-tutor-laura",
    nombre: "Mtra. Laura Sánchez",
    email: "laura.tutor@tesh.mx",
    matricula: "TUT-30204",
    carrera: "Ing. Industrial",
    grupo: "302",
    semestre: "3",
    rol: "tutor",
  },
  {
    id: "demo-tutor-hector",
    nombre: "Mtro. Héctor Ramírez",
    email: "hector.tutor@tesh.mx",
    matricula: "TUT-40108",
    carrera: "Ing. Mecatrónica",
    grupo: "401",
    semestre: "4",
    rol: "tutor",
  },
  {
    id: "demo-tutor-patricia",
    nombre: "Mtra. Patricia Morales",
    email: "patricia.tutor@tesh.mx",
    matricula: "TUT-20112",
    carrera: "Lic. en Administración",
    grupo: "201",
    semestre: "2",
    rol: "tutor",
  },
  {
    id: "demo-tutor-roberto",
    nombre: "Mtro. Roberto Aguilar",
    email: "roberto.tutor@tesh.mx",
    matricula: "TUT-10105",
    carrera: "Ing. Civil",
    grupo: "101",
    semestre: "1",
    rol: "tutor",
  },
];

const SEED_TUTORES_GRUPO: TutorGrupoAssignment[] = [
  {
    id: "tg-demo-501",
    tutor_id: "demo-tutor-carlos",
    tutor_nombre: "Mtro. Carlos Mendoza",
    carrera: "Ing. en Sistemas Computacionales",
    grupo: "501",
    semestre: "5",
    periodo: "2026-2",
    activo: true,
    created_at: new Date(Date.now() - 86400000 * 14).toISOString(),
  },
  {
    id: "tg-demo-601",
    tutor_id: "demo-tutor-hector",
    tutor_nombre: "Mtro. Héctor Ramírez",
    carrera: "Ing. en Sistemas Computacionales",
    grupo: "601",
    semestre: "6",
    periodo: "2026-2",
    activo: true,
    created_at: new Date(Date.now() - 86400000 * 12).toISOString(),
  },
  {
    id: "tg-demo-302",
    tutor_id: "demo-tutor-laura",
    tutor_nombre: "Mtra. Laura Sánchez",
    carrera: "Ing. Industrial",
    grupo: "302",
    semestre: "3",
    periodo: "2026-2",
    activo: true,
    created_at: new Date(Date.now() - 86400000 * 10).toISOString(),
  },
];

const SEED_STUDENTS_DEMO: TutorStudentItem[] = [
  {
    id: "demo-student-dess",
    nombre: "Dess Bautista",
    matricula: "202310452",
    carrera: "Ing. en Sistemas Computacionales",
    grupo: "501",
    semestre: "5",
  },
  {
    id: "demo-student-isc-2",
    nombre: "Valeria Morales",
    matricula: "202310489",
    carrera: "Ing. en Sistemas Computacionales",
    grupo: "501",
    semestre: "5",
  },
  {
    id: "demo-student-isc-3",
    nombre: "Diego Hernández",
    matricula: "202310511",
    carrera: "Ing. en Sistemas Computacionales",
    grupo: "501",
    semestre: "5",
  },
  {
    id: "demo-student-isc-4",
    nombre: "Sofía Navarro",
    matricula: "202310540",
    carrera: "Ing. en Sistemas Computacionales",
    grupo: "501",
    semestre: "5",
  },
  {
    id: "demo-student-isc-5",
    nombre: "Emiliano Cruz",
    matricula: "202310577",
    carrera: "Ing. en Sistemas Computacionales",
    grupo: "501",
    semestre: "5",
  },
  {
    id: "demo-student-isc-601-1",
    nombre: "Fernanda López",
    matricula: "202210301",
    carrera: "Ing. en Sistemas Computacionales",
    grupo: "601",
    semestre: "6",
  },
  {
    id: "demo-student-isc-601-2",
    nombre: "Mateo Jiménez",
    matricula: "202210315",
    carrera: "Ing. en Sistemas Computacionales",
    grupo: "601",
    semestre: "6",
  },
  {
    id: "demo-student-isc-601-3",
    nombre: "Camila Ortega",
    matricula: "202210349",
    carrera: "Ing. en Sistemas Computacionales",
    grupo: "601",
    semestre: "6",
  },
  {
    id: "demo-student-ind-302-1",
    nombre: "Alejandro Torres",
    matricula: "202410218",
    carrera: "Ing. Industrial",
    grupo: "302",
    semestre: "3",
  },
  {
    id: "demo-student-ige-401-1",
    nombre: "Mariana Vega",
    matricula: "202320114",
    carrera: "Ing. Mecatrónica",
    grupo: "401",
    semestre: "4",
  },
  {
    id: "demo-student-cp-201-1",
    nombre: "Luis Ángel Pérez",
    matricula: "202510088",
    carrera: "Lic. en Gastronomía",
    grupo: "201",
    semestre: "2",
  },
  {
    id: "demo-student-adm-101-1",
    nombre: "Andrea Castillo",
    matricula: "202610042",
    carrera: "Lic. en Administración",
    grupo: "101",
    semestre: "1",
  },
  {
    id: "demo-student-arq-501-1",
    nombre: "Sebastián Domínguez",
    matricula: "202310720",
    carrera: "Ing. Civil",
    grupo: "501",
    semestre: "5",
  },
  {
    id: "demo-student-der-701-1",
    nombre: "Renata Mendoza",
    matricula: "202210890",
    carrera: "Lic. en Biología",
    grupo: "701",
    semestre: "7",
  },
];

const SEED_CANALIZACIONES: CanalizacionRecord[] = [
  {
    id: "can-demo-001",
    tutor_id: "demo-tutor-carlos",
    tutor_nombre: "Mtro. Carlos Mendoza",
    psicologo_id: null,
    estudiante_id: "demo-student-isc-2",
    estudiante_nombre: "Valeria Morales",
    estudiante_iniciales: "V.M.",
    folio: null,
    carrera: "Ing. en Sistemas Computacionales",
    grupo: "501",
    semestre: "5",
    motivo:
      "Disminución reciente en entrega de prácticas y cansancio visible durante tutoría grupal.",
    prioridad: "alta",
    estado: "pendiente",
    created_at: new Date(Date.now() - 3600000 * 8).toISOString(),
  },
  {
    id: "can-demo-002",
    tutor_id: "demo-tutor-laura",
    tutor_nombre: "Mtra. Laura Sánchez",
    psicologo_id: "demo-psicologa-marta",
    psicologo_nombre: "Dra. Marta Gómez",
    estudiante_id: "demo-user-student-2",
    estudiante_nombre: "Mateo Rivera",
    estudiante_iniciales: "M.R.",
    folio: null,
    carrera: "Ing. Industrial",
    grupo: "302",
    semestre: "3",
    motivo: "Seguimiento académico y manejo de ansiedad previo a evaluaciones parciales.",
    prioridad: "normal",
    estado: "completada",
    created_at: new Date(Date.now() - 86400000 * 6).toISOString(),
  },
];

const SEED_ALERTAS: AlertaInasistencia[] = [
  {
    id: "alerta-demo-001",
    tutor_id: "demo-tutor-carlos",
    psicologo_id: "demo-psicologa-marta",
    estudiante_id: "demo-student-dess",
    folio: null,
    tipo_alerta: "no_asistio",
    prioridad: "alta",
    mensaje: "Dess Bautista (Grupo 501) no asistió a su cita programada de seguimiento.",
    leida_tutor: false,
    created_at: new Date(Date.now() - 3600000 * 2).toISOString(),
  },
];

function readLocal<T>(key: string, seed: T[]): T[] {
  if (typeof window === "undefined") return seed;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      localStorage.setItem(key, JSON.stringify(seed));
      return seed;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : seed;
  } catch {
    return seed;
  }
}

function writeLocal<T>(key: string, list: T[]): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    // Ignore quota errors
  }
}

function normalizeText(value?: string | null): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function normalizeCareerKey(value?: string | null): string {
  const clean = normalizeText(value);
  return clean.replace(/^(ing\.?\s+en\s+|ing\.?\s+|lic\.?\s+en\s+|lic\.?\s+)/, "").trim();
}

function normalizeSemestre(value?: string | number | null): string {
  const raw = String(value ?? "").trim();
  const digits = raw.match(/\d+/);
  return digits ? digits[0] : raw.toLowerCase();
}

function parseSemestreInt(value?: string | number | null): number {
  const digits = String(value ?? "").replace(/\D/g, "");
  const n = digits ? parseInt(digits, 10) : 1;
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function buildInitials(name?: string | null): string {
  const clean = (name || "").trim();
  if (!clean) return "E.T.";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return `${parts[0][0].toUpperCase()}.`;
  return `${parts[0][0].toUpperCase()}.${parts[1][0].toUpperCase()}.`;
}

function mapProfileRowToTutor(p: Record<string, unknown>): TutorProfile {
  const resolvedName =
    p.nombre || p.full_name || p.name || p.email
      ? String(p.nombre || p.full_name || p.name || p.email)
      : "Tutor TESH";
  return {
    id: String(p.id),
    nombre: resolvedName,
    email: p.email ? String(p.email) : undefined,
    matricula: p.matricula ? String(p.matricula) : undefined,
    carrera: p.carrera ? String(p.carrera) : undefined,
    semestre: p.semestre ? String(p.semestre) : undefined,
    grupo: p.grupo ? String(p.grupo) : undefined,
    rol: String(p.rol || p.role || "tutor")
      .trim()
      .toLowerCase(),
  };
}

export async function getAuthenticatedUid(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getUser();
    if (data?.user?.id && UUID_REGEX.test(data.user.id)) {
      return data.user.id;
    }
  } catch {
    // Ignore
  }
  return null;
}

/**
 * Obtener lista de perfiles con rol = 'tutor' (insensible a mayúsculas y esquema rol/role)
 */
export async function getTutorProfiles(): Promise<TutorProfile[]> {
  const isRealSession = await hasRealSupabaseSession();
  try {
    const { data, error } = await supabase.from("profiles").select("*");

    if (!error && Array.isArray(data)) {
      const dbTutors = data
        .filter((p: Record<string, unknown>) => {
          const r = String(p.rol || p.role || "")
            .trim()
            .toLowerCase();
          return r === "tutor" || r === "tutores";
        })
        .map(mapProfileRowToTutor)
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

      if (isRealSession) {
        return dbTutors;
      }

      if (dbTutors.length > 0) {
        const localTutors = readLocal<TutorProfile>(DEMO_TUTORS_KEY, DEMO_TUTOR_PROFILES);
        const seen = new Set(dbTutors.map((t) => t.id));
        return [...dbTutors, ...localTutors.filter((t) => !seen.has(t.id))];
      }
    }
  } catch {
    // Fallback local solo en modo demo
  }

  return isRealSession ? [] : readLocal<TutorProfile>(DEMO_TUTORS_KEY, DEMO_TUTOR_PROFILES);
}

export interface CoordinadorProfilesDiagnostic {
  profiles: TutorProfile[];
  rlsBlockedSuspected: boolean;
}

/**
 * Obtener todos los perfiles registrados en Supabase (con diagnóstico de RLS si solo devuelve 1 fila)
 */
export async function getCoordinadorProfilesDiagnostic(): Promise<CoordinadorProfilesDiagnostic> {
  const isRealSession = await hasRealSupabaseSession();
  try {
    const { data, error } = await supabase.from("profiles").select("*");
    if (!error && Array.isArray(data)) {
      const profiles = data
        .map(mapProfileRowToTutor)
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
      return {
        profiles,
        rlsBlockedSuspected: isRealSession && profiles.length <= 1,
      };
    }
  } catch {
    // Ignorar error y devolver fallback abajo
  }

  return {
    profiles: isRealSession ? [] : readLocal<TutorProfile>(DEMO_TUTORS_KEY, DEMO_TUTOR_PROFILES),
    rlsBlockedSuspected: isRealSession,
  };
}

/**
 * Obtener todos los perfiles registrados en Supabase (para promover cuentas existentes a tutor)
 */
export async function getAllProfilesForCoordinador(): Promise<TutorProfile[]> {
  const diag = await getCoordinadorProfilesDiagnostic();
  return diag.profiles;
}

/**
 * Crear una cuenta nueva de tutor (Auth + profiles rol='tutor') sin cerrar la sesión del Coordinador.
 * Opcionalmente asigna su grupo/programa inicial (ej. 'PA' o grupo semestral).
 */
export async function createTutorAccount(input: {
  nombre: string;
  email: string;
  password: string;
  matricula?: string;
  carrera?: string;
  semestre?: string;
  grupo?: string;
  periodo?: string;
}): Promise<{ ok: boolean; tutor?: TutorProfile; error?: string }> {
  const isRealSession = await hasRealSupabaseSession();
  const cleanNombre = input.nombre.trim();
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanPassword = input.password;
  const cleanMatricula = (input.matricula || "").trim();
  const cleanCarrera = (input.carrera || "").trim();
  const cleanSemestre = (input.semestre || "1").trim();
  const cleanGrupo = (input.grupo || "").trim();

  if (!cleanNombre || !cleanEmail || cleanPassword.length < 8) {
    return {
      ok: false,
      error:
        "Nombre completo, correo válido y contraseña de al menos 8 caracteres son obligatorios.",
    };
  }

  if (!isRealSession) {
    const newTutor: TutorProfile = {
      id: `demo-tutor-${Date.now().toString(36)}`,
      nombre: cleanNombre,
      email: cleanEmail,
      matricula: cleanMatricula || `TUT-${Math.floor(10000 + Math.random() * 89999)}`,
      carrera: cleanCarrera || undefined,
      semestre: cleanGrupo ? cleanSemestre : undefined,
      grupo: cleanGrupo || undefined,
      rol: "tutor",
    };
    const existing = readLocal<TutorProfile>(DEMO_TUTORS_KEY, DEMO_TUTOR_PROFILES);
    writeLocal(DEMO_TUTORS_KEY, [newTutor, ...existing]);

    if (cleanCarrera && cleanGrupo) {
      await assignTutorToGroup({
        tutor_id: newTutor.id,
        tutor_nombre: newTutor.nombre,
        carrera: cleanCarrera,
        semestre: cleanSemestre,
        grupo: cleanGrupo,
        periodo: input.periodo || "2026-2",
      });
    }
    return { ok: true, tutor: newTutor };
  }

  try {
    // Cliente efímero para registrar al nuevo tutor sin reemplazar la sesión actual del Coordinador
    const ephemeralClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

    const { data, error } = await ephemeralClient.auth.signUp({
      email: cleanEmail,
      password: cleanPassword,
      options: {
        data: {
          nombre: cleanNombre,
          matricula: cleanMatricula,
          carrera: cleanCarrera,
          semestre: cleanGrupo ? cleanSemestre : "",
          grupo: cleanGrupo,
          rol: "tutor",
        },
      },
    });

    if (error) {
      let msg = error.message;
      if (msg.toLowerCase().includes("already registered")) {
        msg =
          "Ese correo ya existe en Supabase. Usa la pestaña 'Convertir usuario existente' para asignarle rol de tutor.";
      }
      return { ok: false, error: msg };
    }

    const createdUid = data.user?.id;
    if (!createdUid || !UUID_REGEX.test(createdUid)) {
      return { ok: false, error: "Supabase no devolvió un ID válido para el nuevo tutor." };
    }

    const baseProfile: Record<string, unknown> = {
      id: createdUid,
      nombre: cleanNombre,
      matricula: cleanMatricula || null,
      carrera: cleanCarrera || null,
      semestre: cleanGrupo ? parseSemestreInt(cleanSemestre) : null,
      grupo: cleanGrupo || null,
      rol: "tutor",
    };

    const profileClient = data.session ? ephemeralClient : supabase;
    let { error: profErr } = await profileClient
      .from("profiles")
      .upsert(baseProfile, { onConflict: "id" });

    if (profErr && profErr.message.toLowerCase().includes("rol")) {
      const altProfile = { ...baseProfile, role: "tutor" };
      delete altProfile.rol;
      const retry = await profileClient.from("profiles").upsert(altProfile, { onConflict: "id" });
      profErr = retry.error;
    }

    // Asegurar rol='tutor' incluso si el trigger de Auth insertó 'estudiante' por default
    if (profErr || !data.session) {
      await supabase.from("profiles").update({ rol: "tutor" }).eq("id", createdUid);
    }

    const tutor: TutorProfile = {
      id: createdUid,
      nombre: cleanNombre,
      email: cleanEmail,
      matricula: cleanMatricula || undefined,
      carrera: cleanCarrera || undefined,
      semestre: cleanGrupo ? cleanSemestre : undefined,
      grupo: cleanGrupo || undefined,
      rol: "tutor",
    };

    if (cleanCarrera && cleanGrupo) {
      await assignTutorToGroup({
        tutor_id: createdUid,
        tutor_nombre: cleanNombre,
        carrera: cleanCarrera,
        semestre: cleanSemestre,
        grupo: cleanGrupo,
        periodo: input.periodo || "2026-2",
      });
    }

    return { ok: true, tutor };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "No se pudo crear la cuenta de tutor.",
    };
  }
}

/**
 * Promover una cuenta existente en `profiles` al rol 'tutor' y asignarle grupo opcionalmente
 */
export async function promoteUserToTutor(input: {
  userId: string;
  carrera?: string;
  semestre?: string;
  grupo?: string;
  periodo?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const isRealSession = await hasRealSupabaseSession();
  const cleanCarrera = (input.carrera || "").trim();
  const cleanSemestre = (input.semestre || "1").trim();
  const cleanGrupo = (input.grupo || "").trim();

  if (!input.userId) {
    return { ok: false, error: "Selecciona un usuario válido." };
  }

  if (isRealSession && UUID_REGEX.test(input.userId)) {
    try {
      const payload: Record<string, unknown> = { rol: "tutor" };
      if (cleanCarrera) payload.carrera = cleanCarrera;
      if (cleanGrupo) {
        payload.grupo = cleanGrupo;
        payload.semestre = parseSemestreInt(cleanSemestre);
      }

      let { data, error } = await supabase
        .from("profiles")
        .update(payload)
        .eq("id", input.userId)
        .select();

      if (error && error.message.toLowerCase().includes("rol")) {
        const altPayload = { ...payload, role: "tutor" };
        delete altPayload.rol;
        const retry = await supabase
          .from("profiles")
          .update(altPayload)
          .eq("id", input.userId)
          .select();
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        return { ok: false, error: error.message };
      }
      if (!data || data.length === 0) {
        return {
          ok: false,
          error:
            "No se pudo actualizar el rol en profiles (verifica permisos RLS de actualización para Coordinador).",
        };
      }

      if (cleanCarrera && cleanGrupo) {
        const mapped = mapProfileRowToTutor(data[0] as Record<string, unknown>);
        await assignTutorToGroup({
          tutor_id: input.userId,
          tutor_nombre: mapped.nombre,
          carrera: cleanCarrera,
          semestre: cleanSemestre,
          grupo: cleanGrupo,
          periodo: input.periodo || "2026-2",
        });
      }

      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "No se pudo convertir el perfil a tutor.",
      };
    }
  }

  return { ok: true };
}

/**
 * Obtener todas las asignaciones tutor-grupo (para Coordinador / Directivo o búsqueda)
 */
export async function getAllTutorGroupAssignments(): Promise<TutorGrupoAssignment[]> {
  const isRealSession = await hasRealSupabaseSession();
  const local = isRealSession
    ? []
    : readLocal<TutorGrupoAssignment>(TUTORES_GRUPO_KEY, SEED_TUTORES_GRUPO);

  try {
    const { data, error } = await supabase
      .from("tutores_grupo")
      .select("*")
      .order("created_at", { ascending: false });

    if (!error && Array.isArray(data)) {
      const profiles = await getAllProfilesForCoordinador();
      const profileMap = new Map(profiles.map((p) => [p.id, p.nombre]));

      const dbRows: TutorGrupoAssignment[] = data.map((row: Record<string, unknown>) => ({
        id: String(row.id),
        tutor_id: String(row.tutor_id),
        tutor_nombre:
          (row.tutor_nombre ? String(row.tutor_nombre) : undefined) ||
          profileMap.get(String(row.tutor_id)) ||
          "Tutor asignado",
        carrera: String(row.carrera || ""),
        grupo: String(row.grupo || ""),
        semestre: String(row.semestre || "1"),
        periodo: row.periodo ? String(row.periodo) : "2026-2",
        activo: row.activo !== undefined ? Boolean(row.activo) : true,
        created_at: row.created_at ? String(row.created_at) : undefined,
      }));

      if (isRealSession) {
        return dbRows;
      }

      if (dbRows.length > 0) {
        const seenIds = new Set(dbRows.map((r) => r.id));
        return [...dbRows, ...local.filter((l) => !seenIds.has(l.id))];
      }
    }
  } catch {
    // Fallback local solo en modo demo
  }

  if (isRealSession) {
    return [];
  }

  return local.map((item) => ({
    ...item,
    periodo: item.periodo || "2026-2",
    activo: item.activo !== undefined ? item.activo : true,
  }));
}

/**
 * Obtener asignaciones de tutores filtradas por periodo (ej. '2026-2')
 */
export async function getTutorGroupAssignmentsByPeriod(
  periodo: string,
): Promise<TutorGrupoAssignment[]> {
  const all = await getAllTutorGroupAssignments();
  const target = periodo.trim();
  return all
    .filter((a) => (a.periodo || "2026-2") === target)
    .sort((a, b) => {
      const c = a.carrera.localeCompare(b.carrera, "es");
      if (c !== 0) return c;
      const s = Number(normalizeSemestre(a.semestre)) - Number(normalizeSemestre(b.semestre));
      if (!isNaN(s) && s !== 0) return s;
      return a.grupo.localeCompare(b.grupo, "es");
    });
}

/**
 * Obtener grupos activos asignados a un tutor (tutores_grupo + respaldo directo de su perfil en `profiles`)
 */
export async function getTutorGroupAssignments(
  tutorId: string,
  fallbackUser?: { name?: string; carrera?: string; grupo?: string; semestre?: string },
): Promise<TutorGrupoAssignment[]> {
  const isRealSession = await hasRealSupabaseSession();
  const authUid = await getAuthenticatedUid();
  const effectiveTutorId = authUid || tutorId;
  const local = isRealSession
    ? []
    : readLocal<TutorGrupoAssignment>(TUTORES_GRUPO_KEY, SEED_TUTORES_GRUPO);

  let profileCarrera = fallbackUser?.carrera?.trim() || "";
  let profileGrupo = fallbackUser?.grupo?.trim() || "";
  let profileSemestre = fallbackUser?.semestre?.trim() || "";
  let profileNombre = fallbackUser?.name?.trim() || "";

  if (UUID_REGEX.test(effectiveTutorId)) {
    try {
      const { data, error } = await supabase
        .from("tutores_grupo")
        .select("*")
        .eq("tutor_id", effectiveTutorId)
        .order("created_at", { ascending: false });

      if (!error && Array.isArray(data)) {
        const rows = data
          .filter((row: Record<string, unknown>) => row.activo !== false)
          .map((row: Record<string, unknown>) => ({
            id: String(row.id),
            tutor_id: String(row.tutor_id),
            tutor_nombre: row.tutor_nombre ? String(row.tutor_nombre) : fallbackUser?.name,
            carrera: String(row.carrera || ""),
            grupo: String(row.grupo || ""),
            semestre: String(row.semestre || "1"),
            periodo: row.periodo ? String(row.periodo) : "2026-2",
            activo: row.activo !== undefined ? Boolean(row.activo) : true,
            created_at: row.created_at ? String(row.created_at) : undefined,
          }));

        if (rows.length > 0) {
          return rows;
        }
      }

      // Respaldo: leer carrera/grupo desde el propio perfil del tutor en `profiles`
      const { data: profData } = await supabase
        .from("profiles")
        .select("*")
        .eq("id", effectiveTutorId)
        .maybeSingle();

      if (profData) {
        profileCarrera = String(profData.carrera || profileCarrera || "").trim();
        profileGrupo = String(profData.grupo || profileGrupo || "").trim();
        profileSemestre = String(profData.semestre || profileSemestre || "1").trim();
        profileNombre = String(
          profData.nombre || profData.full_name || profileNombre || "Tutor TESH",
        ).trim();
      }
    } catch {
      // Continuar con respaldo de fallbackUser
    }

    if (profileCarrera || profileGrupo) {
      return [
        {
          id: `profile-group-${effectiveTutorId}`,
          tutor_id: effectiveTutorId,
          tutor_nombre: profileNombre || fallbackUser?.name || "Tutor TESH",
          carrera: profileCarrera || "Programa Académico",
          grupo: profileGrupo || "General",
          semestre: profileSemestre || "1",
          periodo: "2026-2",
          activo: true,
        },
      ];
    }

    if (isRealSession) {
      return [];
    }
  }

  if (isRealSession) {
    return [];
  }

  const matchedLocal = local.filter((a) => a.tutor_id === effectiveTutorId && a.activo !== false);
  if (matchedLocal.length > 0) {
    return matchedLocal;
  }

  if (fallbackUser?.carrera && fallbackUser?.grupo) {
    return [
      {
        id: `tg-${effectiveTutorId}`,
        tutor_id: effectiveTutorId,
        tutor_nombre: fallbackUser.name,
        carrera: fallbackUser.carrera,
        grupo: fallbackUser.grupo,
        semestre: fallbackUser.semestre || "5",
        periodo: "2026-2",
        activo: true,
      },
    ];
  }

  return local.filter((s) => s.tutor_id === "demo-tutor-carlos" && s.activo !== false);
}

/**
 * Desactiva asignaciones anteriores (activo = false) para la misma combinación carrera + grupo (+ periodo)
 */
async function deactivatePriorAssignmentsForGroup(params: {
  carrera: string;
  grupo: string;
  semestre?: string;
  periodo?: string;
  excludeTutorId?: string;
}): Promise<void> {
  try {
    let q = supabase
      .from("tutores_grupo")
      .update({ activo: false })
      .eq("carrera", params.carrera)
      .eq("grupo", params.grupo)
      .eq("activo", true);

    if (params.periodo) {
      q = q.eq("periodo", params.periodo);
    }
    if (params.excludeTutorId && UUID_REGEX.test(params.excludeTutorId)) {
      q = q.neq("tutor_id", params.excludeTutorId);
    }

    await q;
  } catch {
    // Continuar con sincronización local
  }
}

/**
 * Verifica si un tutor ya está asignado activamente a otro grupo distinto dentro del mismo periodo.
 * Regla institucional: 1 tutor = máximo 1 grupo activo por periodo.
 */
async function findTutorActiveGroupConflict(params: {
  tutorId: string;
  periodo: string;
  excludeGroup?: { carrera: string; grupo: string };
  excludeAssignmentId?: string;
}): Promise<TutorGrupoAssignment | null> {
  const periodAssignments = await getTutorGroupAssignmentsByPeriod(params.periodo);
  const excludeCarrera = params.excludeGroup ? normalizeCareerKey(params.excludeGroup.carrera) : "";
  const excludeGrupo = params.excludeGroup ? normalizeText(params.excludeGroup.grupo) : "";

  return (
    periodAssignments.find((row) => {
      if (row.activo === false) return false;
      if (row.tutor_id !== params.tutorId) return false;
      if (params.excludeAssignmentId && row.id === params.excludeAssignmentId) return false;
      if (params.excludeGroup) {
        const sameGroup =
          normalizeCareerKey(row.carrera) === excludeCarrera &&
          normalizeText(row.grupo) === excludeGrupo;
        if (sameGroup) return false;
      }
      return true;
    }) || null
  );
}

/**
 * Asignar tutor a carrera + grupo + semestre (UPSERT idempotente en tutores_grupo)
 * Automáticamente desactiva asignaciones anteriores del mismo carrera+grupo+periodo.
 * Impide asignar a un tutor si ya tiene otro grupo activo en el mismo periodo.
 */
export async function assignTutorToGroup(input: {
  tutor_id: string;
  tutor_nombre?: string;
  carrera: string;
  grupo: string;
  semestre: string;
  periodo?: string;
}): Promise<{ ok: boolean; assignment?: TutorGrupoAssignment; error?: string }> {
  const cleanGrupo = input.grupo.trim();
  const cleanSemestre = input.semestre.trim();
  const cleanCarrera = input.carrera.trim();
  const cleanPeriodo = (input.periodo || "2026-2").trim();
  const isRealSession = await hasRealSupabaseSession();

  if (!input.tutor_id || !cleanCarrera || !cleanGrupo || !cleanSemestre) {
    return { ok: false, error: "Selecciona tutor, carrera, semestre y grupo." };
  }

  const tutorConflict = await findTutorActiveGroupConflict({
    tutorId: input.tutor_id,
    periodo: cleanPeriodo,
    excludeGroup: { carrera: cleanCarrera, grupo: cleanGrupo },
  });
  if (tutorConflict) {
    return {
      ok: false,
      error: `${input.tutor_nombre || tutorConflict.tutor_nombre || "Este tutor"} ya tiene asignado el grupo ${tutorConflict.grupo} (${tutorConflict.carrera}) en ${cleanPeriodo}. No se puede repetir tutor en dos grupos del mismo periodo.`,
    };
  }

  const localRecord: TutorGrupoAssignment = {
    id: `tg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    tutor_id: input.tutor_id,
    tutor_nombre: input.tutor_nombre || "Tutor TESH",
    carrera: cleanCarrera,
    grupo: cleanGrupo,
    semestre: cleanSemestre,
    periodo: cleanPeriodo,
    activo: true,
    created_at: new Date().toISOString(),
  };

  if (UUID_REGEX.test(input.tutor_id)) {
    try {
      await deactivatePriorAssignmentsForGroup({
        carrera: cleanCarrera,
        grupo: cleanGrupo,
        semestre: cleanSemestre,
        periodo: cleanPeriodo,
        excludeTutorId: input.tutor_id,
      });

      const fullPayload: Record<string, unknown> = {
        tutor_id: input.tutor_id,
        carrera: cleanCarrera,
        grupo: cleanGrupo,
        semestre: cleanSemestre,
        periodo: cleanPeriodo,
        activo: true,
      };

      let { data, error } = await supabase
        .from("tutores_grupo")
        .upsert(fullPayload, { onConflict: "tutor_id,carrera,grupo,periodo" })
        .select()
        .single();

      if (error && error.message.toLowerCase().includes("periodo")) {
        delete fullPayload.periodo;
        const retry = await supabase.from("tutores_grupo").insert(fullPayload).select().single();
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        return { ok: false, error: error.message };
      }

      if (data) {
        localRecord.id = String(data.id);
        if (data.created_at) localRecord.created_at = String(data.created_at);
      }

      if (isRealSession) {
        return { ok: true, assignment: localRecord };
      }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "No se pudo guardar la asignación.",
      };
    }
  } else if (isRealSession) {
    return { ok: false, error: "El tutor seleccionado no tiene un ID válido en Supabase." };
  }

  const existing = readLocal<TutorGrupoAssignment>(TUTORES_GRUPO_KEY, SEED_TUTORES_GRUPO);
  const updatedExisting = existing
    .filter(
      (item) =>
        !(
          (item.periodo || "2026-2") === cleanPeriodo &&
          normalizeText(item.carrera) === normalizeText(cleanCarrera) &&
          normalizeText(item.grupo) === normalizeText(cleanGrupo) &&
          normalizeSemestre(item.semestre) === normalizeSemestre(cleanSemestre)
        ),
    )
    .map((item) => {
      const sameGroup =
        normalizeText(item.carrera) === normalizeText(cleanCarrera) &&
        normalizeText(item.grupo) === normalizeText(cleanGrupo) &&
        normalizeSemestre(item.semestre) === normalizeSemestre(cleanSemestre);
      return sameGroup ? { ...item, activo: false } : item;
    });

  writeLocal(TUTORES_GRUPO_KEY, [localRecord, ...updatedExisting]);

  return { ok: true, assignment: localRecord };
}

/**
 * Guardado masivo de asignaciones para un periodo (INSERT masivo en tutores_grupo)
 * Automáticamente marca activo = false las asignaciones anteriores de los mismos carrera+grupo+semestre.
 */
export async function saveBulkTutorAssignments(input: {
  periodo: string;
  assignments: Array<{
    tutor_id: string;
    tutor_nombre?: string;
    carrera: string;
    semestre: string;
    grupo: string;
  }>;
}): Promise<{ ok: boolean; savedCount: number; error?: string }> {
  const isRealSession = await hasRealSupabaseSession();
  const cleanPeriodo = input.periodo.trim();
  if (!cleanPeriodo) {
    return { ok: false, savedCount: 0, error: "Selecciona un periodo académico." };
  }

  const validItems = input.assignments.filter(
    (a) => a.tutor_id.trim() && a.carrera.trim() && a.semestre.trim() && a.grupo.trim(),
  );
  if (validItems.length === 0) {
    return {
      ok: false,
      savedCount: 0,
      error: "Selecciona al menos un tutor en la grilla antes de guardar.",
    };
  }

  // Regla: no se puede repetir el mismo tutor en más de un grupo dentro del mismo periodo
  const seenTutorsInBatch = new Map<string, { carrera: string; grupo: string }>();
  for (const item of validItems) {
    const tId = item.tutor_id.trim();
    const prev = seenTutorsInBatch.get(tId);
    if (prev) {
      return {
        ok: false,
        savedCount: 0,
        error: `${item.tutor_nombre || "Un tutor"} está seleccionado en más de un grupo (${prev.grupo} y ${item.grupo.trim()}). Cada tutor solo puede tener un grupo asignado por periodo.`,
      };
    }
    seenTutorsInBatch.set(tId, { carrera: item.carrera.trim(), grupo: item.grupo.trim() });
  }

  const batchGroupKeys = new Set(
    validItems.map((i) => `${normalizeCareerKey(i.carrera)}|${normalizeText(i.grupo)}`),
  );
  const currentActiveInPeriod = (await getTutorGroupAssignmentsByPeriod(cleanPeriodo)).filter(
    (a) => a.activo !== false,
  );
  for (const item of validItems) {
    const tId = item.tutor_id.trim();
    const outsideConflict = currentActiveInPeriod.find((existing) => {
      if (existing.tutor_id !== tId) return false;
      const gKey = `${normalizeCareerKey(existing.carrera)}|${normalizeText(existing.grupo)}`;
      return !batchGroupKeys.has(gKey);
    });
    if (outsideConflict) {
      return {
        ok: false,
        savedCount: 0,
        error: `${item.tutor_nombre || outsideConflict.tutor_nombre || "El tutor seleccionado"} ya está asignado al grupo ${outsideConflict.grupo} (${outsideConflict.carrera}) en ${cleanPeriodo}. Desactiva o cambia primero esa asignación antes de asignarlo a ${item.grupo.trim()}.`,
      };
    }
  }

  const nowIso = new Date().toISOString();
  const newRecords: TutorGrupoAssignment[] = validItems.map((item, idx) => ({
    id: `tg-${Date.now().toString(36)}-${idx}`,
    tutor_id: item.tutor_id.trim(),
    tutor_nombre: item.tutor_nombre || "Tutor TESH",
    carrera: item.carrera.trim(),
    semestre: item.semestre.trim(),
    grupo: item.grupo.trim(),
    periodo: cleanPeriodo,
    activo: true,
    created_at: nowIso,
  }));

  const dbItems = validItems.filter((item) => UUID_REGEX.test(item.tutor_id.trim()));
  if (isRealSession && dbItems.length !== validItems.length) {
    return {
      ok: false,
      savedCount: 0,
      error: "Todos los tutores asignados deben tener un ID válido en Supabase.",
    };
  }

  if (dbItems.length > 0) {
    try {
      await Promise.all(
        dbItems.map((item) =>
          deactivatePriorAssignmentsForGroup({
            carrera: item.carrera.trim(),
            grupo: item.grupo.trim(),
            semestre: item.semestre.trim(),
            periodo: cleanPeriodo,
            excludeTutorId: item.tutor_id.trim(),
          }),
        ),
      );

      // Deduplicar por clave única (tutor_id, carrera, grupo, periodo) antes del upsert
      const uniqueBulkMap = new Map<
        string,
        {
          tutor_id: string;
          carrera: string;
          grupo: string;
          semestre: string;
          periodo: string;
          activo: boolean;
        }
      >();
      for (const item of dbItems) {
        const rowObj = {
          tutor_id: item.tutor_id.trim(),
          carrera: item.carrera.trim(),
          grupo: item.grupo.trim(),
          semestre: item.semestre.trim(),
          periodo: cleanPeriodo,
          activo: true,
        };
        const uKey = `${rowObj.tutor_id}|${rowObj.carrera.toLowerCase()}|${rowObj.grupo.toLowerCase()}|${rowObj.periodo}`;
        uniqueBulkMap.set(uKey, rowObj);
      }
      const bulkPayload = Array.from(uniqueBulkMap.values());

      let { data, error } = await supabase
        .from("tutores_grupo")
        .upsert(bulkPayload, { onConflict: "tutor_id,carrera,grupo,periodo" })
        .select();

      if (error && error.message.toLowerCase().includes("periodo")) {
        const fallbackPayload = bulkPayload.map(({ periodo: _p, ...rest }) => {
          void _p;
          return rest;
        });
        const retry = await supabase.from("tutores_grupo").insert(fallbackPayload).select();
        data = retry.data;
        error = retry.error;
      }

      if (error) {
        return { ok: false, savedCount: 0, error: error.message };
      }

      if (Array.isArray(data)) {
        data.forEach((row: Record<string, unknown>, idx: number) => {
          const targetIdx = newRecords.findIndex(
            (r) =>
              r.tutor_id === String(row.tutor_id) &&
              r.carrera === String(row.carrera) &&
              r.grupo === String(row.grupo) &&
              normalizeSemestre(r.semestre) === normalizeSemestre(String(row.semestre)),
          );
          const resolvedIdx = targetIdx !== -1 ? targetIdx : idx;
          if (newRecords[resolvedIdx]) {
            newRecords[resolvedIdx].id = String(row.id);
            if (row.created_at) newRecords[resolvedIdx].created_at = String(row.created_at);
          }
        });
      }
    } catch (err) {
      return {
        ok: false,
        savedCount: 0,
        error: err instanceof Error ? err.message : "Error al guardar asignaciones masivas.",
      };
    }
  }

  if (isRealSession) {
    return { ok: true, savedCount: dbItems.length };
  }

  const keySet = new Set(
    newRecords.map(
      (n) =>
        `${normalizeText(n.carrera)}|${normalizeSemestre(n.semestre)}|${normalizeText(n.grupo)}`,
    ),
  );

  const existing = readLocal<TutorGrupoAssignment>(TUTORES_GRUPO_KEY, SEED_TUTORES_GRUPO);
  const updatedExisting = existing
    .filter((item) => {
      const k = `${normalizeText(item.carrera)}|${normalizeSemestre(item.semestre)}|${normalizeText(item.grupo)}`;
      return !((item.periodo || "2026-2") === cleanPeriodo && keySet.has(k));
    })
    .map((item) => {
      const k = `${normalizeText(item.carrera)}|${normalizeSemestre(item.semestre)}|${normalizeText(item.grupo)}`;
      return keySet.has(k) ? { ...item, activo: false } : item;
    });

  writeLocal(TUTORES_GRUPO_KEY, [...newRecords, ...updatedExisting]);

  return { ok: true, savedCount: newRecords.length };
}

/**
 * Copiar asignaciones del periodo anterior hacia el periodo destino:
 * - Duplica asignaciones con activo = true y periodo = targetPeriodo
 * - Marca las asignaciones del periodo anterior como activo = false
 */
export async function copyTutorAssignmentsFromPreviousPeriod(input: {
  targetPeriodo: string;
  sourcePeriodo?: string;
}): Promise<{
  ok: boolean;
  copiedCount: number;
  sourcePeriodo: string;
  error?: string;
}> {
  const isRealSession = await hasRealSupabaseSession();
  const targetPeriodo = input.targetPeriodo.trim();
  const sourcePeriodo = (input.sourcePeriodo || getPreviousPeriodo(targetPeriodo)).trim();

  if (!targetPeriodo || sourcePeriodo === targetPeriodo) {
    return {
      ok: false,
      copiedCount: 0,
      sourcePeriodo,
      error: "El periodo destino debe ser distinto al periodo origen.",
    };
  }

  const all = await getAllTutorGroupAssignments();
  const sourceRowsAll = all.filter((a) => (a.periodo || "2026-2") === sourcePeriodo);
  const activeSource = sourceRowsAll.filter((a) => a.activo !== false);
  const baseRows = activeSource.length > 0 ? activeSource : sourceRowsAll;

  // Deduplicar por carrera+semestre+grupo y también por tutor_id (1 tutor = 1 grupo por periodo)
  const uniqueMap = new Map<string, TutorGrupoAssignment>();
  const seenTutorIds = new Set<string>();
  for (const row of baseRows) {
    const k = `${normalizeText(row.carrera)}|${normalizeSemestre(row.semestre)}|${normalizeText(row.grupo)}`;
    if (!uniqueMap.has(k) && !seenTutorIds.has(row.tutor_id)) {
      uniqueMap.set(k, row);
      seenTutorIds.add(row.tutor_id);
    }
  }
  const toCopy = Array.from(uniqueMap.values());

  if (toCopy.length === 0) {
    return {
      ok: false,
      copiedCount: 0,
      sourcePeriodo,
      error: `No hay asignaciones registradas en el periodo anterior (${sourcePeriodo}).`,
    };
  }

  // Marcar como activo = false todas las asignaciones del periodo anterior en Supabase
  try {
    await supabase
      .from("tutores_grupo")
      .update({ activo: false })
      .eq("periodo", sourcePeriodo)
      .eq("activo", true);
  } catch {
    // Continuar con desactivación por grupo
  }

  if (!isRealSession) {
    const existingLocal = readLocal<TutorGrupoAssignment>(TUTORES_GRUPO_KEY, SEED_TUTORES_GRUPO);
    const markedLocal = existingLocal.map((item) =>
      (item.periodo || "2026-2") === sourcePeriodo ? { ...item, activo: false } : item,
    );
    writeLocal(TUTORES_GRUPO_KEY, markedLocal);
  }

  const bulkRes = await saveBulkTutorAssignments({
    periodo: targetPeriodo,
    assignments: toCopy.map((item) => ({
      tutor_id: item.tutor_id,
      tutor_nombre: item.tutor_nombre,
      carrera: item.carrera,
      semestre: item.semestre,
      grupo: item.grupo,
    })),
  });

  if (!bulkRes.ok) {
    return {
      ok: false,
      copiedCount: 0,
      sourcePeriodo,
      error: bulkRes.error,
    };
  }

  return {
    ok: true,
    copiedCount: bulkRes.savedCount,
    sourcePeriodo,
  };
}

/**
 * Actualizar tutor asignado o estado activo de una asignación existente
 */
export async function updateTutorAssignment(input: {
  id: string;
  tutor_id?: string;
  tutor_nombre?: string;
  activo?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  const isRealSession = await hasRealSupabaseSession();

  if (isRealSession && !UUID_REGEX.test(input.id)) {
    return { ok: false, error: "ID de asignación inválido para Supabase." };
  }

  // Validar unicidad de tutor por periodo antes de guardar cambios o reactivar
  const allAssignments = await getAllTutorGroupAssignments();
  const targetRow = allAssignments.find((a) => a.id === input.id);
  const nextTutorId = input.tutor_id || targetRow?.tutor_id;
  const willBeActive = input.activo !== undefined ? input.activo : targetRow?.activo !== false;

  if (targetRow && nextTutorId && willBeActive) {
    const conflict = await findTutorActiveGroupConflict({
      tutorId: nextTutorId,
      periodo: targetRow.periodo || "2026-2",
      excludeGroup: { carrera: targetRow.carrera, grupo: targetRow.grupo },
      excludeAssignmentId: targetRow.id,
    });
    if (conflict) {
      return {
        ok: false,
        error: `${input.tutor_nombre || conflict.tutor_nombre || "Este tutor"} ya tiene asignado el grupo ${conflict.grupo} (${conflict.carrera}) en ${targetRow.periodo || "2026-2"}. Cada tutor solo puede tener un grupo activo por periodo.`,
      };
    }
  }

  if (UUID_REGEX.test(input.id)) {
    try {
      const payload: Record<string, unknown> = {};
      if (input.tutor_id && UUID_REGEX.test(input.tutor_id)) payload.tutor_id = input.tutor_id;
      if (input.activo !== undefined) payload.activo = input.activo;

      const { data: currentRow } = await supabase
        .from("tutores_grupo")
        .select("id, tutor_id, carrera, grupo, semestre, periodo")
        .eq("id", input.id)
        .maybeSingle();

      if (currentRow && willBeActive) {
        const effectiveTutorForRow =
          input.tutor_id && UUID_REGEX.test(input.tutor_id)
            ? input.tutor_id
            : String(currentRow.tutor_id || "");

        await deactivatePriorAssignmentsForGroup({
          carrera: String(currentRow.carrera || ""),
          grupo: String(currentRow.grupo || ""),
          semestre: String(currentRow.semestre || ""),
          periodo: currentRow.periodo ? String(currentRow.periodo) : undefined,
          excludeTutorId: effectiveTutorForRow,
        });
      }

      if (input.tutor_id && UUID_REGEX.test(input.tutor_id) && currentRow) {
        let existingTargetQuery = supabase
          .from("tutores_grupo")
          .select("id")
          .eq("tutor_id", input.tutor_id)
          .eq("carrera", currentRow.carrera)
          .eq("grupo", currentRow.grupo)
          .neq("id", input.id);

        if (currentRow.periodo) {
          existingTargetQuery = existingTargetQuery.eq("periodo", currentRow.periodo);
        }

        const { data: conflictRow } = await existingTargetQuery.maybeSingle();

        if (conflictRow?.id) {
          // Ya existe una fila para (nuevo tutor, carrera, grupo, periodo): reactivar esa y desactivar la actual
          const { error: actErr } = await supabase
            .from("tutores_grupo")
            .update({ activo: input.activo ?? true, semestre: currentRow.semestre })
            .eq("id", conflictRow.id);
          if (actErr) return { ok: false, error: actErr.message };

          const { error: deactErr } = await supabase
            .from("tutores_grupo")
            .update({ activo: false })
            .eq("id", input.id);
          if (deactErr) return { ok: false, error: deactErr.message };

          if (isRealSession) return { ok: true };
        }
      }

      if (Object.keys(payload).length > 0) {
        const { error } = await supabase.from("tutores_grupo").update(payload).eq("id", input.id);
        if (error) {
          return { ok: false, error: error.message };
        }
      }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "No se pudo actualizar la asignación.",
      };
    }
  }

  if (isRealSession) {
    return { ok: true };
  }

  const local = readLocal<TutorGrupoAssignment>(TUTORES_GRUPO_KEY, SEED_TUTORES_GRUPO);
  const updated = local.map((item) => {
    if (item.id !== input.id) return item;
    return {
      ...item,
      ...(input.tutor_id ? { tutor_id: input.tutor_id } : {}),
      ...(input.tutor_nombre ? { tutor_nombre: input.tutor_nombre } : {}),
      ...(input.activo !== undefined ? { activo: input.activo } : {}),
    };
  });
  writeLocal(TUTORES_GRUPO_KEY, updated);

  return { ok: true };
}

/**
 * Obtener catálogo de estudiantes (para gestión de recursamiento en Coordinador)
 */
export async function getAllStudentsForDirectivo(): Promise<TutorStudentItem[]> {
  const isRealSession = await hasRealSupabaseSession();

  try {
    const { data, error } = await supabase.from("profiles").select("*");

    if (!error && Array.isArray(data)) {
      const dbStudents: TutorStudentItem[] = data
        .filter((p: Record<string, unknown>) => {
          const r = String(p.rol || p.role || "estudiante")
            .trim()
            .toLowerCase();
          return r === "estudiante" || r === "alumno" || r === "";
        })
        .map((p: Record<string, unknown>) => ({
          id: String(p.id),
          nombre: String(p.nombre || p.full_name || p.name || p.email || "Estudiante TESH"),
          matricula: String(p.matricula || "Sin matrícula"),
          carrera: String(p.carrera || "Sin asignar"),
          grupo: String(p.grupo || "Sin asignar"),
          semestre: String(p.semestre || "1"),
        }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

      if (isRealSession) {
        return dbStudents;
      }

      const localStudents = readLocal<TutorStudentItem>(DEMO_STUDENTS_KEY, SEED_STUDENTS_DEMO);
      const seen = new Set(dbStudents.map((s) => s.id));
      return [...dbStudents, ...localStudents.filter((l) => !seen.has(l.id))];
    }
  } catch {
    // Fallback local solo en modo demo
  }

  if (isRealSession) {
    return [];
  }

  return readLocal<TutorStudentItem>(DEMO_STUDENTS_KEY, SEED_STUDENTS_DEMO);
}

/**
 * Cambiar carrera, semestre y grupo de un estudiante que recursa
 */
export async function updateStudentAcademicGroup(input: {
  studentId: string;
  carrera: string;
  semestre: string;
  grupo: string;
}): Promise<{ ok: boolean; error?: string }> {
  const isRealSession = await hasRealSupabaseSession();
  const cleanCarrera = input.carrera.trim();
  const cleanSemestre = input.semestre.trim();
  const cleanGrupo = input.grupo.trim();

  if (!cleanCarrera || !cleanSemestre || !cleanGrupo) {
    return { ok: false, error: "Carrera, semestre y grupo son obligatorios." };
  }

  if (isRealSession && !UUID_REGEX.test(input.studentId)) {
    return { ok: false, error: "ID de estudiante inválido para Supabase." };
  }

  if (UUID_REGEX.test(input.studentId)) {
    try {
      const { data, error } = await supabase
        .from("profiles")
        .update({
          carrera: cleanCarrera,
          semestre: parseSemestreInt(cleanSemestre),
          grupo: cleanGrupo,
        })
        .eq("id", input.studentId)
        .select();

      if (error) {
        return { ok: false, error: error.message };
      }
      if (!data || data.length === 0) {
        return {
          ok: false,
          error:
            "No se pudo actualizar el grupo del estudiante en profiles (verifica permisos RLS).",
        };
      }
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error ? err.message : "No se pudo actualizar el grupo del estudiante.",
      };
    }
  }

  if (isRealSession) {
    return { ok: true };
  }

  const localStudents = readLocal<TutorStudentItem>(DEMO_STUDENTS_KEY, SEED_STUDENTS_DEMO);
  const existsLocally = localStudents.some((s) => s.id === input.studentId);
  if (existsLocally) {
    const updated = localStudents.map((s) =>
      s.id === input.studentId
        ? { ...s, carrera: cleanCarrera, semestre: cleanSemestre, grupo: cleanGrupo }
        : s,
    );
    writeLocal(DEMO_STUDENTS_KEY, updated);
  }

  return { ok: true };
}

export interface StudentPromotionItem {
  studentId: string;
  nombre: string;
  matricula: string;
  carrera: string;
  currentSemestre: number;
  currentGrupo: string;
  nextSemestre: number;
  nextGrupo: string;
  eligible: boolean;
  skipReason?: string;
}

export interface StudentPromotionPreview {
  targetPeriodo: string;
  parityInfo: PeriodoParityInfo;
  eligibleItems: StudentPromotionItem[];
  skippedItems: StudentPromotionItem[];
}

/**
 * Calcula qué estudiantes deben avanzar al siguiente semestre (semestre + 1 y grupo N0X -> (N+1)0X)
 * según la paridad del periodo destino:
 * - Periodo YYYY-1 (Feb/Mar–Jul): semestres pares (2,4,6,8) -> avanza solo alumnos en 1,3,5,7
 * - Periodo YYYY-2 (Ago–Ene): semestres impares (1,3,5,7,9) -> avanza solo alumnos en 2,4,6,8
 * Excluye PA y 9º semestre, y evita dobles promociones si el alumno ya está en la paridad destino.
 */
export async function previewStudentSemesterPromotion(
  targetPeriodo: string,
): Promise<StudentPromotionPreview> {
  const parityInfo = getPeriodoParityInfo(targetPeriodo);
  const students = await getAllStudentsForDirectivo();
  const eligibleItems: StudentPromotionItem[] = [];
  const skippedItems: StudentPromotionItem[] = [];

  for (const st of students) {
    const currentSem = parseSemestreInt(st.semestre);
    const currentGrupo = st.grupo.trim();
    const isPA =
      normalizeText(st.carrera) === "pa" ||
      normalizeText(currentGrupo) === "pa" ||
      normalizeText(st.carrera) === "sin asignar";

    if (isPA) {
      skippedItems.push({
        studentId: st.id,
        nombre: st.nombre,
        matricula: st.matricula,
        carrera: st.carrera,
        currentSemestre: currentSem,
        currentGrupo,
        nextSemestre: currentSem,
        nextGrupo: currentGrupo,
        eligible: false,
        skipReason: currentGrupo.toUpperCase() === "PA" ? "Programa PA" : "Sin carrera asignada",
      });
      continue;
    }

    if (currentSem >= 9) {
      skippedItems.push({
        studentId: st.id,
        nombre: st.nombre,
        matricula: st.matricula,
        carrera: st.carrera,
        currentSemestre: currentSem,
        currentGrupo,
        nextSemestre: currentSem,
        nextGrupo: currentGrupo,
        eligible: false,
        skipReason: "Ya cursa 9º semestre",
      });
      continue;
    }

    if (parityInfo.parity === "par" && currentSem % 2 === 0) {
      skippedItems.push({
        studentId: st.id,
        nombre: st.nombre,
        matricula: st.matricula,
        carrera: st.carrera,
        currentSemestre: currentSem,
        currentGrupo,
        nextSemestre: currentSem,
        nextGrupo: currentGrupo,
        eligible: false,
        skipReason: "Ya está en semestre par",
      });
      continue;
    }

    if (parityInfo.parity === "impar" && currentSem % 2 === 1) {
      skippedItems.push({
        studentId: st.id,
        nombre: st.nombre,
        matricula: st.matricula,
        carrera: st.carrera,
        currentSemestre: currentSem,
        currentGrupo,
        nextSemestre: currentSem,
        nextGrupo: currentGrupo,
        eligible: false,
        skipReason: "Ya está en semestre impar",
      });
      continue;
    }

    const nextSem = currentSem + 1;
    const grpMatch = currentGrupo.match(new RegExp(`^${currentSem}(\\d{2})$`));
    const nextGrupo = grpMatch ? `${nextSem}${grpMatch[1]}` : currentGrupo;

    eligibleItems.push({
      studentId: st.id,
      nombre: st.nombre,
      matricula: st.matricula,
      carrera: st.carrera,
      currentSemestre: currentSem,
      currentGrupo,
      nextSemestre: nextSem,
      nextGrupo,
      eligible: true,
    });
  }

  return {
    targetPeriodo: parityInfo.periodo,
    parityInfo,
    eligibleItems,
    skippedItems,
  };
}

/**
 * Aplica la promoción de semestre (+1) y grupo (ej. 101 -> 201) para los alumnos elegibles
 * del periodo seleccionado, en `public.profiles` (o almacenamiento local en modo demo).
 */
export async function promoteStudentsToNextSemester(targetPeriodo: string): Promise<{
  ok: boolean;
  promotedCount: number;
  skippedCount: number;
  error?: string;
}> {
  const isRealSession = await hasRealSupabaseSession();
  const preview = await previewStudentSemesterPromotion(targetPeriodo);

  if (preview.eligibleItems.length === 0) {
    return {
      ok: false,
      promotedCount: 0,
      skippedCount: preview.skippedItems.length,
      error: `No hay estudiantes pendientes por avanzar hacia ${preview.parityInfo.periodo} (${preview.parityInfo.label}).`,
    };
  }

  let promotedCount = 0;
  let firstError: string | undefined;

  if (isRealSession) {
    for (const item of preview.eligibleItems) {
      if (!UUID_REGEX.test(item.studentId)) continue;
      try {
        const { data, error } = await supabase
          .from("profiles")
          .update({
            semestre: item.nextSemestre,
            grupo: item.nextGrupo,
          })
          .eq("id", item.studentId)
          .select();

        if (error) {
          if (!firstError) firstError = error.message;
        } else if (data && data.length > 0) {
          promotedCount += 1;
        } else if (!firstError) {
          firstError =
            "No se pudo actualizar algún estudiante en profiles (verifica permisos RLS).";
        }
      } catch (err) {
        if (!firstError) {
          firstError = err instanceof Error ? err.message : "Error al promover estudiante.";
        }
      }
    }

    if (promotedCount === 0 && firstError) {
      return {
        ok: false,
        promotedCount: 0,
        skippedCount: preview.skippedItems.length,
        error: firstError,
      };
    }

    return {
      ok: true,
      promotedCount,
      skippedCount: preview.skippedItems.length,
      error: firstError,
    };
  }

  // Modo demo local
  const promoMap = new Map(preview.eligibleItems.map((item) => [item.studentId, item]));
  const localStudents = readLocal<TutorStudentItem>(DEMO_STUDENTS_KEY, SEED_STUDENTS_DEMO);
  const updatedLocal = localStudents.map((st) => {
    const promo = promoMap.get(st.id);
    if (!promo) return st;
    promotedCount += 1;
    return {
      ...st,
      semestre: String(promo.nextSemestre),
      grupo: promo.nextGrupo,
    };
  });
  writeLocal(DEMO_STUDENTS_KEY, updatedLocal);

  return {
    ok: true,
    promotedCount,
    skippedCount: preview.skippedItems.length,
  };
}

/**
 * Catálogo completo de estudiantes (únicamente campos académicos de `profiles`, sin datos clínicos)
 * para permitir que el tutor canalice incluso si aún no tiene grupo asignado.
 */
export async function getAllStudentsForTutorCanalizacion(): Promise<TutorStudentItem[]> {
  return getAllStudentsForDirectivo();
}

/**
 * Obtener estudiantes del grupo asignado al tutor consultando ÚNICAMENTE `profiles`
 * (por cumplimiento LFPDPPP, el tutor nunca consulta tablas clínicas ni resultados de tamizaje).
 */
export async function getGroupStudents(
  carrera: string,
  grupo: string,
  semestre?: string,
): Promise<TutorStudentItem[]> {
  const isRealSession = await hasRealSupabaseSession();
  const targetSemestreNorm = normalizeSemestre(semestre);
  const targetCareerNorm = normalizeCareerKey(carrera);
  const targetGrupoNorm = normalizeText(grupo);

  try {
    const { data: profData, error: profErr } = await supabase.from("profiles").select("*");

    if (!profErr && Array.isArray(profData)) {
      const students = profData
        .filter((p: Record<string, unknown>) => {
          const r = String(p.rol || p.role || "estudiante")
            .trim()
            .toLowerCase();
          const isStudent = r === "estudiante" || r === "alumno" || r === "";
          if (!isStudent) return false;

          const pGrupoNorm = normalizeText(String(p.grupo || ""));
          const pCareerNorm = normalizeCareerKey(String(p.carrera || ""));

          const matchesGrupo =
            targetGrupoNorm === "general"
              ? true
              : pGrupoNorm === targetGrupoNorm ||
                (targetGrupoNorm === "pa" && pCareerNorm === "pa");

          if (!matchesGrupo) return false;

          const matchesCareer =
            !targetCareerNorm ||
            targetCareerNorm === "programa academico" ||
            pCareerNorm === targetCareerNorm ||
            (targetGrupoNorm === "pa" && pGrupoNorm === "pa");

          if (!matchesCareer) return false;

          if (!targetSemestreNorm || !p.semestre) return true;
          return normalizeSemestre(String(p.semestre)) === targetSemestreNorm;
        })
        .map((p: Record<string, unknown>) => ({
          id: String(p.id),
          nombre: String(p.nombre || p.full_name || p.name || p.email || "Estudiante TESH"),
          matricula: String(p.matricula || "Sin matrícula"),
          carrera: String(p.carrera || carrera),
          grupo: String(p.grupo || grupo),
          semestre: String(p.semestre || semestre || "1"),
        }))
        .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

      if (isRealSession) {
        return students;
      }

      if (students.length > 0) {
        return students;
      }
    }
  } catch {
    // Fallback abajo solo en modo demo
  }

  if (isRealSession) {
    return [];
  }

  // Fallback demostrativo leyendo almacenamiento local actualizado (refleja cambios de recursamiento)
  const localStudents = readLocal<TutorStudentItem>(DEMO_STUDENTS_KEY, SEED_STUDENTS_DEMO);
  const matchingDemo = localStudents.filter(
    (s) =>
      normalizeCareerKey(s.carrera) === targetCareerNorm &&
      normalizeText(s.grupo) === targetGrupoNorm &&
      (!targetSemestreNorm || normalizeSemestre(s.semestre) === targetSemestreNorm),
  );
  if (matchingDemo.length > 0) {
    return matchingDemo;
  }

  // Si es uno de los grupos demo ya poblados originalmente y quedó vacío tras mover alumnos, respetar lista vacía
  const isOriginallySeededGroup = SEED_STUDENTS_DEMO.some(
    (s) =>
      normalizeCareerKey(s.carrera) === targetCareerNorm &&
      normalizeText(s.grupo) === targetGrupoNorm &&
      (!targetSemestreNorm || normalizeSemestre(s.semestre) === targetSemestreNorm),
  );
  if (isOriginallySeededGroup) {
    return [];
  }

  return localStudents
    .filter((s) => s.grupo === "501")
    .slice(0, 3)
    .map((s, idx) => ({
      ...s,
      id: `${s.id}-${grupo}-${idx}`,
      carrera,
      grupo,
      semestre: semestre || s.semestre,
    }));
}

/**
 * Busca el tutor_id asignado a un estudiante consultando profiles + tutores_grupo
 */
export async function findTutorForStudent(params: {
  estudianteId?: string | null;
  carrera?: string | null;
  grupo?: string | null;
}): Promise<{ tutor_id: string; carrera?: string; grupo?: string } | null> {
  const isRealSession = await hasRealSupabaseSession();
  let carrera = params.carrera?.trim() || "";
  let grupo = params.grupo?.trim() || "";

  if ((!carrera || !grupo) && params.estudianteId && UUID_REGEX.test(params.estudianteId)) {
    try {
      const { data: prof } = await supabase
        .from("profiles")
        .select("carrera, grupo")
        .eq("id", params.estudianteId)
        .maybeSingle();

      if (prof) {
        carrera = carrera || String(prof.carrera || "");
        grupo = grupo || String(prof.grupo || "");
      }
    } catch {
      // Continuar
    }
  }

  const targetCareerNorm = normalizeCareerKey(carrera);
  const targetGrupoNorm = normalizeText(grupo);

  // 1. Buscar en tutores_grupo de Supabase (comparación flexible sin fallar por acentos/prefijos)
  try {
    const { data, error } = await supabase
      .from("tutores_grupo")
      .select("*")
      .order("created_at", { ascending: false });

    if (!error && Array.isArray(data)) {
      const activeRows = data.filter((r: Record<string, unknown>) => r.activo !== false);

      const exactMatch = activeRows.find(
        (r: Record<string, unknown>) =>
          targetCareerNorm &&
          targetGrupoNorm &&
          normalizeCareerKey(String(r.carrera || "")) === targetCareerNorm &&
          normalizeText(String(r.grupo || "")) === targetGrupoNorm,
      );
      if (exactMatch?.tutor_id) {
        return {
          tutor_id: String(exactMatch.tutor_id),
          carrera: String(exactMatch.carrera || carrera),
          grupo: String(exactMatch.grupo || grupo),
        };
      }

      const grupoMatch = activeRows.find(
        (r: Record<string, unknown>) =>
          targetGrupoNorm && normalizeText(String(r.grupo || "")) === targetGrupoNorm,
      );
      if (grupoMatch?.tutor_id) {
        return {
          tutor_id: String(grupoMatch.tutor_id),
          carrera: String(grupoMatch.carrera || carrera),
          grupo: String(grupoMatch.grupo || grupo),
        };
      }

      const careerMatch = activeRows.find(
        (r: Record<string, unknown>) =>
          targetCareerNorm && normalizeCareerKey(String(r.carrera || "")) === targetCareerNorm,
      );
      if (careerMatch?.tutor_id) {
        return {
          tutor_id: String(careerMatch.tutor_id),
          carrera: String(careerMatch.carrera || carrera),
          grupo: String(careerMatch.grupo || grupo),
        };
      }
    }
  } catch {
    // Fallback
  }

  // 2. Respaldo: buscar tutor directamente en `profiles` con misma carrera/grupo
  if (targetCareerNorm || targetGrupoNorm) {
    try {
      const tutors = await getTutorProfiles();
      const profMatch = tutors.find(
        (t) =>
          (!targetCareerNorm || normalizeCareerKey(t.carrera) === targetCareerNorm) &&
          (!targetGrupoNorm || normalizeText(t.grupo) === targetGrupoNorm),
      );
      if (profMatch) {
        return {
          tutor_id: profMatch.id,
          carrera: profMatch.carrera || carrera,
          grupo: profMatch.grupo || grupo,
        };
      }
    } catch {
      // Fallback
    }
  }

  if (isRealSession) {
    return null;
  }

  // 3. Fallback local / demo
  const local = readLocal<TutorGrupoAssignment>(TUTORES_GRUPO_KEY, SEED_TUTORES_GRUPO);
  const byCarreraGrupo = local.find(
    (t) =>
      (!targetCareerNorm || normalizeCareerKey(t.carrera) === targetCareerNorm) &&
      (!targetGrupoNorm || normalizeText(t.grupo) === targetGrupoNorm),
  );
  if (byCarreraGrupo) {
    return {
      tutor_id: byCarreraGrupo.tutor_id,
      carrera: byCarreraGrupo.carrera,
      grupo: byCarreraGrupo.grupo,
    };
  }

  const byCarrera = local.find(
    (t) => targetCareerNorm && normalizeCareerKey(t.carrera) === targetCareerNorm,
  );
  if (byCarrera) {
    return {
      tutor_id: byCarrera.tutor_id,
      carrera: byCarrera.carrera,
      grupo: byCarrera.grupo,
    };
  }

  if (!params.estudianteId || params.estudianteId.startsWith("demo-")) {
    return {
      tutor_id: "demo-tutor-carlos",
      carrera: carrera || "Ing. en Sistemas Computacionales",
      grupo: grupo || "501",
    };
  }

  return null;
}

/**
 * Crear una canalización del tutor/jefe al psicólogo (INSERT en canalizaciones + alerta estudiante)
 */
export async function createCanalizacion(input: {
  tutor_id: string;
  tutor_nombre?: string;
  estudiante_id: string;
  estudiante_nombre?: string;
  estudiante_iniciales?: string;
  folio?: string | null;
  carrera?: string;
  grupo?: string;
  semestre?: string;
  motivo: string;
  prioridad: CanalizacionPrioridad;
}): Promise<{ ok: boolean; canalizacion?: CanalizacionRecord; error?: string }> {
  const isRealSession = await hasRealSupabaseSession();
  const motivoClean = input.motivo.trim();
  if (!motivoClean) {
    return { ok: false, error: "Debes indicar el motivo de la canalización." };
  }

  const authUid = await getAuthenticatedUid();
  const effectiveTutorId = authUid || input.tutor_id;
  const iniciales = input.estudiante_iniciales || buildInitials(input.estudiante_nombre);

  const newRecord: CanalizacionRecord = {
    id: `can-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    tutor_id: effectiveTutorId,
    tutor_nombre: input.tutor_nombre || "Tutor TESH",
    psicologo_id: null,
    estudiante_id: input.estudiante_id,
    estudiante_nombre: input.estudiante_nombre || `Estudiante ${iniciales}`,
    estudiante_iniciales: iniciales,
    folio: input.folio || null,
    carrera: input.carrera,
    grupo: input.grupo,
    semestre: input.semestre,
    motivo: motivoClean,
    prioridad: input.prioridad,
    estado: "pendiente",
    created_at: new Date().toISOString(),
  };

  if (
    isRealSession &&
    (!UUID_REGEX.test(effectiveTutorId) || !UUID_REGEX.test(input.estudiante_id))
  ) {
    return {
      ok: false,
      error: "Se requieren IDs válidos de Supabase para registrar la canalización.",
    };
  }

  if (UUID_REGEX.test(effectiveTutorId) && UUID_REGEX.test(input.estudiante_id)) {
    try {
      const livePayload: Record<string, unknown> = {
        estudiante_id: input.estudiante_id,
        origen: effectiveTutorId,
        canal: "tutoria",
        rol_canalizador: "tutor",
        motivo: motivoClean,
        prioridad: input.prioridad,
        estado: "pendiente",
      };
      if (input.folio) livePayload.folio_tamizaje = input.folio;

      let { data, error } = await supabase
        .from("canalizaciones")
        .insert(livePayload)
        .select()
        .single();

      // Reintento por compatibilidad si un entorno alterno usa tutor_id
      if (error && error.message.toLowerCase().includes("column")) {
        const legacyRetry = await supabase
          .from("canalizaciones")
          .insert({
            tutor_id: effectiveTutorId,
            estudiante_id: input.estudiante_id,
            motivo: motivoClean,
            prioridad: input.prioridad,
            estado: "pendiente",
          })
          .select()
          .single();
        data = legacyRetry.data;
        error = legacyRetry.error;
      }

      if (error) {
        return { ok: false, error: error.message };
      }

      if (data) {
        newRecord.id = String(data.id);
        if (data.fecha || data.created_at) {
          newRecord.created_at = String(data.fecha || data.created_at);
        }
      }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Error al registrar la canalización.",
      };
    }
  }

  if (!isRealSession) {
    const local = readLocal<CanalizacionRecord>(CANALIZACIONES_KEY, SEED_CANALIZACIONES);
    writeLocal(CANALIZACIONES_KEY, [newRecord, ...local]);
  }

  // Notificar automáticamente al estudiante en alertas_inasistencia
  await createAlertaInasistencia({
    tutor_id: effectiveTutorId,
    estudiante_id: input.estudiante_id,
    folio: input.folio || null,
    tipo_alerta: "no_canalizacion",
    prioridad: input.prioridad,
    mensaje: `Tu tutor te ha canalizado al psicólogo. Motivo: ${motivoClean}`,
    leida_tutor: true,
    leida_estudiante: false,
  });

  return { ok: true, canalizacion: newRecord };
}

/**
 * Canalizar múltiples estudiantes seleccionados en lote (INSERT en canalizaciones + alertas_inasistencia)
 */
export async function createCanalizacionesBatch(input: {
  tutor_id: string;
  tutor_nombre?: string;
  estudiantes: TutorStudentItem[];
  motivo: string;
  prioridad: CanalizacionPrioridad;
}): Promise<{
  created: CanalizacionRecord[];
  errors: string[];
}> {
  const created: CanalizacionRecord[] = [];
  const errors: string[] = [];

  for (const st of input.estudiantes) {
    const res = await createCanalizacion({
      tutor_id: input.tutor_id,
      tutor_nombre: input.tutor_nombre,
      estudiante_id: st.id,
      estudiante_nombre: st.nombre,
      carrera: st.carrera,
      grupo: st.grupo,
      semestre: st.semestre,
      motivo: input.motivo,
      prioridad: input.prioridad,
    });

    if (res.ok && res.canalizacion) {
      created.push(res.canalizacion);
    } else if (res.error) {
      errors.push(`${st.nombre}: ${res.error}`);
    }
  }

  return { created, errors };
}

/**
 * Consultar canalizaciones (para tutor, psicólogo o coordinador)
 */
export async function getCanalizaciones(filtros?: {
  tutorId?: string;
  estado?: CanalizacionEstado;
}): Promise<CanalizacionRecord[]> {
  const isRealSession = await hasRealSupabaseSession();

  try {
    let query = supabase.from("canalizaciones").select("*");

    if (filtros?.tutorId && UUID_REGEX.test(filtros.tutorId)) {
      query = query.eq("origen", filtros.tutorId);
    }
    if (filtros?.estado) {
      query = query.eq("estado", filtros.estado);
    }

    const { data, error } = await query;

    if (!error && Array.isArray(data)) {
      if (data.length === 0) {
        if (isRealSession) return [];
      } else {
        // Enriquecer nombres y datos académicos desde profiles
        const ids = Array.from(
          new Set(
            data
              .flatMap((r: Record<string, unknown>) => [
                r.origen ? String(r.origen) : r.tutor_id ? String(r.tutor_id) : "",
                r.estudiante_id ? String(r.estudiante_id) : "",
                r.psicologo_asignado
                  ? String(r.psicologo_asignado)
                  : r.psicologo_id
                    ? String(r.psicologo_id)
                    : "",
              ])
              .filter((id) => UUID_REGEX.test(id)),
          ),
        );

        const profileMap = new Map<
          string,
          {
            nombre?: string;
            matricula?: string;
            carrera?: string;
            grupo?: string;
            semestre?: string;
          }
        >();

        if (ids.length > 0) {
          try {
            const { data: profs } = await supabase.from("profiles").select("*").in("id", ids);

            if (Array.isArray(profs)) {
              profs.forEach((p: Record<string, unknown>) => {
                const resolvedName =
                  p.nombre || p.full_name || p.name || p.email
                    ? String(p.nombre || p.full_name || p.name || p.email)
                    : undefined;
                profileMap.set(String(p.id), {
                  nombre: resolvedName,
                  matricula: p.matricula ? String(p.matricula) : undefined,
                  carrera: p.carrera ? String(p.carrera) : undefined,
                  grupo: p.grupo ? String(p.grupo) : undefined,
                  semestre:
                    p.semestre !== undefined && p.semestre !== null
                      ? String(p.semestre)
                      : undefined,
                });
              });
            }
          } catch {
            // Continuar sin enriquecimiento
          }
        }

        const mapped: CanalizacionRecord[] = data
          .map((row: Record<string, unknown>) => {
            const tId = String(row.origen || row.tutor_id || "");
            const eId = String(row.estudiante_id || "");
            const pId = row.psicologo_asignado
              ? String(row.psicologo_asignado)
              : row.psicologo_id
                ? String(row.psicologo_id)
                : null;
            const tProf = profileMap.get(tId);
            const eProf = profileMap.get(eId);
            const pProf = pId ? profileMap.get(pId) : undefined;

            return {
              id: String(row.id),
              tutor_id: tId,
              tutor_nombre:
                (row.tutor_nombre ? String(row.tutor_nombre) : undefined) ||
                tProf?.nombre ||
                "Tutor TESH",
              psicologo_id: pId,
              psicologo_nombre:
                (row.psicologo_nombre ? String(row.psicologo_nombre) : undefined) ||
                pProf?.nombre ||
                undefined,
              estudiante_id: eId,
              estudiante_nombre:
                (row.estudiante_nombre ? String(row.estudiante_nombre) : undefined) ||
                eProf?.nombre ||
                "Estudiante TESH",
              estudiante_iniciales: buildInitials(
                (row.estudiante_nombre ? String(row.estudiante_nombre) : undefined) ||
                  eProf?.nombre,
              ),
              folio: filtros?.tutorId
                ? null
                : row.folio_tamizaje
                  ? String(row.folio_tamizaje)
                  : row.folio
                    ? String(row.folio)
                    : eProf?.matricula || null,
              carrera: (row.carrera ? String(row.carrera) : undefined) || eProf?.carrera,
              grupo: (row.grupo ? String(row.grupo) : undefined) || eProf?.grupo,
              semestre: (row.semestre ? String(row.semestre) : undefined) || eProf?.semestre,
              motivo: String(row.motivo || ""),
              prioridad: (row.prioridad as CanalizacionPrioridad) || "normal",
              estado: (row.estado as CanalizacionEstado) || "pendiente",
              motivo_rechazo: row.notas
                ? String(row.notas)
                : row.motivo_rechazo
                  ? String(row.motivo_rechazo)
                  : row.observaciones
                    ? String(row.observaciones)
                    : null,
              created_at: String(row.fecha || row.created_at || new Date().toISOString()),
              updated_at: row.fecha_resolucion
                ? String(row.fecha_resolucion)
                : row.updated_at
                  ? String(row.updated_at)
                  : undefined,
            };
          })
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

        if (isRealSession) {
          return mapped;
        }

        const local = readLocal<CanalizacionRecord>(CANALIZACIONES_KEY, SEED_CANALIZACIONES);
        const dbIds = new Set(mapped.map((m) => m.id));
        const merged = [
          ...mapped,
          ...local
            .filter((l) => {
              if (dbIds.has(l.id)) return false;
              if (filtros?.tutorId && l.tutor_id !== filtros.tutorId) return false;
              if (filtros?.estado && l.estado !== filtros.estado) return false;
              return true;
            })
            .map((l) => (filtros?.tutorId ? { ...l, folio: null } : l)),
        ];
        return merged;
      }
    }
  } catch {
    // Fallback local solo en modo demo
  }

  if (isRealSession) {
    return [];
  }

  const local = readLocal<CanalizacionRecord>(CANALIZACIONES_KEY, SEED_CANALIZACIONES);
  return local
    .filter((c) => {
      if (filtros?.tutorId && c.tutor_id !== filtros.tutorId) return false;
      if (filtros?.estado && c.estado !== filtros.estado) return false;
      return true;
    })
    .map((c) => (filtros?.tutorId ? { ...c, folio: null } : c));
}

/**
 * Actualizar estado de canalización (Aceptar / Rechazar / Completar) desde el panel del psicólogo
 */
export async function updateCanalizacionEstado(input: {
  id: string;
  estado: CanalizacionEstado;
  psicologo_id?: string | null;
  psicologo_nombre?: string;
  motivo_rechazo?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const isRealSession = await hasRealSupabaseSession();
  const authUid = await getAuthenticatedUid();
  const effectivePsicologoId =
    authUid ||
    (input.psicologo_id && UUID_REGEX.test(input.psicologo_id) ? input.psicologo_id : null);

  if (isRealSession && !UUID_REGEX.test(input.id)) {
    return { ok: false, error: "ID de canalización inválido para Supabase." };
  }

  if (UUID_REGEX.test(input.id)) {
    try {
      const payload: Record<string, unknown> = {
        estado: input.estado,
      };
      if (effectivePsicologoId) {
        payload.psicologo_asignado = effectivePsicologoId;
      }
      if (input.motivo_rechazo) {
        payload.notas = input.motivo_rechazo;
      }
      if (input.estado === "completada" || input.estado === "rechazada") {
        payload.fecha_resolucion = new Date().toISOString();
      }

      let { error } = await supabase.from("canalizaciones").update(payload).eq("id", input.id);

      // Respaldo solo si alguna columna difiere
      if (error && error.message.toLowerCase().includes("column")) {
        const minimal = await supabase
          .from("canalizaciones")
          .update({ estado: input.estado })
          .eq("id", input.id);
        error = minimal.error;
      }

      if (error) {
        return { ok: false, error: error.message };
      }
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "No se pudo actualizar la canalización.",
      };
    }
  }

  if (isRealSession) {
    return { ok: true };
  }

  const local = readLocal<CanalizacionRecord>(CANALIZACIONES_KEY, SEED_CANALIZACIONES);
  const idx = local.findIndex((c) => c.id === input.id);
  if (idx !== -1) {
    local[idx] = {
      ...local[idx],
      estado: input.estado,
      psicologo_id: effectivePsicologoId || input.psicologo_id || local[idx].psicologo_id,
      psicologo_nombre: input.psicologo_nombre || local[idx].psicologo_nombre || "Dra. Marta Gómez",
      motivo_rechazo: input.motivo_rechazo || local[idx].motivo_rechazo,
      updated_at: new Date().toISOString(),
    };
    writeLocal(CANALIZACIONES_KEY, local);
  }

  return { ok: true };
}

/**
 * Crear alerta en alertas_inasistencia
 */
export async function createAlertaInasistencia(input: {
  tutor_id: string;
  psicologo_id?: string | null;
  estudiante_id?: string | null;
  folio?: string | null;
  tipo_alerta: AlertaTipo;
  prioridad?: CanalizacionPrioridad;
  mensaje: string;
  leida_tutor?: boolean;
  leida_estudiante?: boolean;
}): Promise<{ ok: boolean; alerta?: AlertaInasistencia }> {
  const isRealSession = await hasRealSupabaseSession();
  const leidaTutor = input.leida_tutor ?? false;
  const leidaEstudiante = input.leida_estudiante ?? false;

  const newAlert: AlertaInasistencia = {
    id: `alerta-${Date.now().toString(36)}`,
    tutor_id: input.tutor_id,
    psicologo_id: input.psicologo_id || null,
    estudiante_id: input.estudiante_id || null,
    folio: input.folio || null,
    tipo_alerta: input.tipo_alerta,
    prioridad: input.prioridad || (input.tipo_alerta === "no_asistio" ? "alta" : "urgente"),
    mensaje: input.mensaje,
    leida_tutor: leidaTutor,
    leida_estudiante: leidaEstudiante,
    created_at: new Date().toISOString(),
  };

  const hasValidUuid =
    UUID_REGEX.test(input.tutor_id) ||
    Boolean(input.estudiante_id && UUID_REGEX.test(input.estudiante_id));

  if (isRealSession && !hasValidUuid) {
    return { ok: false };
  }

  if (hasValidUuid) {
    try {
      const basePayload: Record<string, unknown> = {
        tipo_alerta: input.tipo_alerta,
        mensaje: input.mensaje,
        leida_tutor: leidaTutor,
        leida_estudiante: leidaEstudiante,
      };
      if (UUID_REGEX.test(input.tutor_id)) {
        basePayload.tutor_id = input.tutor_id;
      }
      if (input.psicologo_id && UUID_REGEX.test(input.psicologo_id)) {
        basePayload.psicologo_id = input.psicologo_id;
      }
      if (input.estudiante_id && UUID_REGEX.test(input.estudiante_id)) {
        basePayload.estudiante_id = input.estudiante_id;
      }
      if (newAlert.prioridad) {
        basePayload.prioridad = newAlert.prioridad;
      }

      let { data, error } = await supabase
        .from("alertas_inasistencia")
        .insert(basePayload)
        .select()
        .single();

      if (
        error &&
        (error.message.toLowerCase().includes("prioridad") ||
          error.message.toLowerCase().includes("leida_estudiante"))
      ) {
        if (error.message.toLowerCase().includes("prioridad")) delete basePayload.prioridad;
        if (error.message.toLowerCase().includes("leida_estudiante"))
          delete basePayload.leida_estudiante;
        const retry = await supabase
          .from("alertas_inasistencia")
          .insert(basePayload)
          .select()
          .single();
        data = retry.data;
        error = retry.error;
      }

      if (error && isRealSession) {
        return { ok: false };
      }

      if (!error && data) {
        newAlert.id = String(data.id);
        if (data.created_at) newAlert.created_at = String(data.created_at);
      }
    } catch {
      if (isRealSession) {
        return { ok: false };
      }
    }
  }

  if (isRealSession) {
    return { ok: true, alerta: newAlert };
  }

  const local = readLocal<AlertaInasistencia>(ALERTAS_TUTOR_KEY, SEED_ALERTAS);
  writeLocal(ALERTAS_TUTOR_KEY, [newAlert, ...local]);

  return { ok: true, alerta: newAlert };
}

/**
 * Consultar alertas no leídas del tutor (tutor_id = auth.uid() AND leida_tutor = false)
 * Por LFPDPPP, se excluye cualquier alerta con datos clínicos de tamizaje o nivel de riesgo.
 */
export async function getUnreadTutorAlerts(tutorId: string): Promise<AlertaInasistencia[]> {
  const isRealSession = await hasRealSupabaseSession();
  const authUid = await getAuthenticatedUid();
  const effectiveTutorId = authUid || tutorId;

  const isNonClinicalTutorAlert = (a: AlertaInasistencia): boolean => {
    if (a.tipo_alerta === "no_canalizacion") return false;
    const msg = (a.mensaje || "").toLowerCase();
    if (msg.includes("tamizaje") || msg.includes("nivel rojo") || /\beq-\d+/i.test(msg)) {
      return false;
    }
    return true;
  };

  if (UUID_REGEX.test(effectiveTutorId)) {
    try {
      const { data, error } = await supabase
        .from("alertas_inasistencia")
        .select("*")
        .eq("tutor_id", effectiveTutorId)
        .eq("leida_tutor", false)
        .order("created_at", { ascending: false });

      if (!error && Array.isArray(data)) {
        const dbAlerts: AlertaInasistencia[] = data
          .map((row: Record<string, unknown>) => ({
            id: String(row.id),
            tutor_id: String(row.tutor_id),
            psicologo_id: row.psicologo_id ? String(row.psicologo_id) : null,
            estudiante_id: row.estudiante_id ? String(row.estudiante_id) : null,
            folio: null,
            tipo_alerta: (row.tipo_alerta as AlertaTipo) || "no_asistio",
            prioridad: (row.prioridad as CanalizacionPrioridad) || "alta",
            mensaje: String(row.mensaje || ""),
            leida_tutor: Boolean(row.leida_tutor),
            leida_estudiante:
              row.leida_estudiante !== undefined ? Boolean(row.leida_estudiante) : false,
            created_at: String(row.created_at || new Date().toISOString()),
          }))
          .filter(isNonClinicalTutorAlert);

        if (isRealSession) {
          return dbAlerts;
        }

        const local = readLocal<AlertaInasistencia>(ALERTAS_TUTOR_KEY, SEED_ALERTAS);
        const seen = new Set(dbAlerts.map((a) => a.id));
        const localUnread = local.filter(
          (l) =>
            !seen.has(l.id) &&
            l.tutor_id === effectiveTutorId &&
            !l.leida_tutor &&
            isNonClinicalTutorAlert(l),
        );
        return [...dbAlerts, ...localUnread];
      }
    } catch {
      // Fallback local solo en modo demo
    }
  }

  if (isRealSession) {
    return [];
  }

  const local = readLocal<AlertaInasistencia>(ALERTAS_TUTOR_KEY, SEED_ALERTAS);
  return local.filter(
    (a) => a.tutor_id === effectiveTutorId && !a.leida_tutor && isNonClinicalTutorAlert(a),
  );
}

/**
 * Marcar alerta de tutor como leída
 */
export async function markAlertaAsRead(alertaId: string): Promise<boolean> {
  const isRealSession = await hasRealSupabaseSession();

  if (isRealSession && !UUID_REGEX.test(alertaId)) {
    return false;
  }

  if (UUID_REGEX.test(alertaId)) {
    try {
      const { error } = await supabase
        .from("alertas_inasistencia")
        .update({ leida_tutor: true })
        .eq("id", alertaId);
      if (isRealSession) {
        return !error;
      }
    } catch {
      if (isRealSession) {
        return false;
      }
    }
  }

  const local = readLocal<AlertaInasistencia>(ALERTAS_TUTOR_KEY, SEED_ALERTAS);
  const updated = local.map((a) => (a.id === alertaId ? { ...a, leida_tutor: true } : a));
  writeLocal(ALERTAS_TUTOR_KEY, updated);
  return true;
}

/**
 * Consultar canalizaciones pendientes del estudiante (estado='pendiente' y estudiante_id = auth.uid())
 */
export async function getStudentPendingCanalizaciones(
  studentId?: string | null,
): Promise<CanalizacionRecord[]> {
  const isRealSession = await hasRealSupabaseSession();
  const authUid = await getAuthenticatedUid();
  const effectiveStudentId = authUid || studentId || "";
  if (!effectiveStudentId) return [];

  if (UUID_REGEX.test(effectiveStudentId)) {
    try {
      const { data, error } = await supabase
        .from("canalizaciones")
        .select("*")
        .eq("estudiante_id", effectiveStudentId)
        .eq("estado", "pendiente");

      if (!error && Array.isArray(data)) {
        const dbRecords: CanalizacionRecord[] = data
          .map((row: Record<string, unknown>) => ({
            id: String(row.id),
            tutor_id: String(row.origen || row.tutor_id || ""),
            tutor_nombre: row.tutor_nombre ? String(row.tutor_nombre) : "Área de Tutorías",
            psicologo_id: row.psicologo_asignado
              ? String(row.psicologo_asignado)
              : row.psicologo_id
                ? String(row.psicologo_id)
                : null,
            estudiante_id: String(row.estudiante_id || effectiveStudentId),
            folio: row.folio_tamizaje
              ? String(row.folio_tamizaje)
              : row.folio
                ? String(row.folio)
                : null,
            carrera: row.carrera ? String(row.carrera) : undefined,
            grupo: row.grupo ? String(row.grupo) : undefined,
            semestre: row.semestre ? String(row.semestre) : undefined,
            motivo: String(row.motivo || ""),
            prioridad: (row.prioridad as CanalizacionPrioridad) || "normal",
            estado: (row.estado as CanalizacionEstado) || "pendiente",
            created_at: String(row.fecha || row.created_at || new Date().toISOString()),
          }))
          .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

        if (isRealSession) {
          return dbRecords;
        }

        const local = readLocal<CanalizacionRecord>(CANALIZACIONES_KEY, SEED_CANALIZACIONES);
        const localMatches = local.filter(
          (c) => c.estudiante_id === effectiveStudentId && c.estado === "pendiente",
        );
        const seen = new Set(dbRecords.map((r) => r.id));
        return [...dbRecords, ...localMatches.filter((l) => !seen.has(l.id))];
      }
    } catch {
      // Fallback local solo en modo demo
    }
  }

  if (isRealSession) {
    return [];
  }

  const local = readLocal<CanalizacionRecord>(CANALIZACIONES_KEY, SEED_CANALIZACIONES);
  return local.filter((c) => c.estudiante_id === effectiveStudentId && c.estado === "pendiente");
}

/**
 * Consultar alertas no leídas del estudiante (estudiante_id = auth.uid() AND leida_estudiante = false)
 */
export async function getUnreadStudentAlerts(
  studentId?: string | null,
): Promise<AlertaInasistencia[]> {
  const isRealSession = await hasRealSupabaseSession();
  const authUid = await getAuthenticatedUid();
  const effectiveStudentId = authUid || studentId || "";
  if (!effectiveStudentId) return [];

  if (UUID_REGEX.test(effectiveStudentId)) {
    try {
      const { data, error } = await supabase
        .from("alertas_inasistencia")
        .select("*")
        .eq("estudiante_id", effectiveStudentId)
        .eq("leida_estudiante", false)
        .order("created_at", { ascending: false });

      if (!error && Array.isArray(data)) {
        const dbAlerts: AlertaInasistencia[] = data
          .map((row: Record<string, unknown>) => ({
            id: String(row.id),
            tutor_id: String(row.tutor_id || ""),
            psicologo_id: row.psicologo_id ? String(row.psicologo_id) : null,
            estudiante_id: row.estudiante_id ? String(row.estudiante_id) : null,
            folio: row.folio ? String(row.folio) : null,
            tipo_alerta: (row.tipo_alerta as AlertaTipo) || "no_canalizacion",
            prioridad: (row.prioridad as CanalizacionPrioridad) || "normal",
            mensaje: String(row.mensaje || ""),
            leida_tutor: Boolean(row.leida_tutor),
            leida_estudiante:
              row.leida_estudiante !== undefined ? Boolean(row.leida_estudiante) : false,
            created_at: String(row.created_at || new Date().toISOString()),
          }))
          .filter((a) => !a.mensaje.includes("obtuvo nivel rojo en tamizaje"));

        if (isRealSession) {
          return dbAlerts;
        }

        const local = readLocal<AlertaInasistencia>(ALERTAS_TUTOR_KEY, SEED_ALERTAS);
        const localMatches = local.filter(
          (a) =>
            a.estudiante_id === effectiveStudentId &&
            a.leida_estudiante !== true &&
            !a.mensaje.includes("obtuvo nivel rojo en tamizaje"),
        );
        const seen = new Set(dbAlerts.map((a) => a.id));
        return [...dbAlerts, ...localMatches.filter((l) => !seen.has(l.id))];
      }
    } catch {
      // Fallback local solo en modo demo
    }
  }

  if (isRealSession) {
    return [];
  }

  const local = readLocal<AlertaInasistencia>(ALERTAS_TUTOR_KEY, SEED_ALERTAS);
  return local.filter(
    (a) =>
      a.estudiante_id === effectiveStudentId &&
      a.leida_estudiante !== true &&
      !a.mensaje.includes("obtuvo nivel rojo en tamizaje"),
  );
}

/**
 * Marcar alerta del estudiante como leída (leida_estudiante = true)
 */
export async function markStudentAlertaAsRead(alertaId: string): Promise<boolean> {
  const isRealSession = await hasRealSupabaseSession();

  if (isRealSession && !UUID_REGEX.test(alertaId)) {
    return false;
  }

  if (UUID_REGEX.test(alertaId)) {
    try {
      const { error } = await supabase
        .from("alertas_inasistencia")
        .update({ leida_estudiante: true })
        .eq("id", alertaId);
      if (isRealSession) {
        return !error;
      }
    } catch {
      if (isRealSession) {
        return false;
      }
    }
  }

  const local = readLocal<AlertaInasistencia>(ALERTAS_TUTOR_KEY, SEED_ALERTAS);
  const updated = local.map((a) => (a.id === alertaId ? { ...a, leida_estudiante: true } : a));
  writeLocal(ALERTAS_TUTOR_KEY, updated);
  return true;
}

/**
 * Por cumplimiento de privacidad clínica (LFPDPPP), los resultados de tamizaje
 * (incluyendo nivel rojo y folio EQ-XXXX) pertenecen exclusivamente al área de psicología
 * y nunca deben notificarse al tutor académico.
 * Se conserva la firma exportada por compatibilidad de invocaciones existentes.
 */
export async function notificarTutorNivelRojo(_params: {
  estudianteId?: string | null;
  folio: string;
  carrera?: string | null;
  grupo?: string | null;
}): Promise<void> {
  // No-op intencional por confidencialidad clínica (LFPDPPP)
  void _params;
}
