import {
  supabase,
  hasRealSupabaseSession,
  getRealSupabaseUserId,
  UUID_REGEX,
} from "@/lib/supabase";
import type { SolicitudCita, EstadoCita } from "./types";
import { verificarVentanaCancelacion } from "./types";
import { triggerEnvioEncuesta } from "../encuesta/encuesta-service";
import {
  createAlertaInasistencia,
  findTutorForStudent,
  getAuthenticatedUid,
} from "@/features/tutor/tutor-service";

const LOCAL_STORAGE_KEY = "equilibra_solicitudes_cita_v1";

// Citas iniciales sembradas únicamente para cuentas demo
const SEED_SOLICITUDES: SolicitudCita[] = [
  {
    id: "sol-001",
    folio: "EQ-9374",
    user_id: "demo-user-student",
    psicologo_id: "psy-001",
    nombre_psicologo: "Dra. Marta Gómez",
    iniciales_estudiante: "D.B.",
    carrera_estudiante: "Ing. en Sistemas Computacionales",
    semestre_estudiante: "6º Semestre",
    nivel_tamizaje: "rojo",
    puntaje_phq9: 9,
    puntaje_gad7: 14,
    fecha_solicitud: new Date(Date.now() - 86400000).toISOString(),
    fecha_cita: "2026-11-06",
    hora_cita: "11:00",
    modalidad: "presencial",
    estado: "pendiente",
    motivo: "He sentido dificultad para concentrarme en exámenes y constante tensión.",
  },
  {
    id: "sol-002",
    folio: "EQ-4120",
    user_id: "demo-user-student-2",
    psicologo_id: "psy-001",
    nombre_psicologo: "Dra. Marta Gómez",
    iniciales_estudiante: "M.R.",
    carrera_estudiante: "Ing. Industrial",
    semestre_estudiante: "4º Semestre",
    nivel_tamizaje: "amarillo",
    puntaje_phq9: 6,
    puntaje_gad7: 11,
    fecha_solicitud: new Date(Date.now() - 172800000).toISOString(),
    fecha_cita: "2026-11-05",
    hora_cita: "15:00",
    modalidad: "presencial",
    estado: "confirmada",
    motivo: "Seguimiento de técnicas de respiración y manejo de ansiedad.",
  },
];

interface SesionRow {
  id: number | string;
  estudiante_id: string;
  psicologo_id: string | null;
  fecha: string;
  modalidad: string | null;
  estado: string;
  creado_en: string;
}

interface SolicitudMetaRow {
  folio_tamizaje: string | null;
  nombre_completo: string | null;
  matricula: string | null;
  programa_educativo: string | null;
  semestre: string | null;
  motivo_consulta: string | null;
  tipo_atencion: string | null;
  dia_cita: string | null;
  horario_cita: string | null;
  fecha_solicitud: string | null;
}

export function isDatabaseCitaId(id: string | number | null | undefined): boolean {
  const s = String(id ?? "").trim();
  return UUID_REGEX.test(s) || /^\d+$/.test(s);
}

function toDatabaseSesionId(id: string): string | number {
  const trimmed = id.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : trimmed;
}

function getLocalSolicitudes(): SolicitudCita[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(SEED_SOLICITUDES));
      return SEED_SOLICITUDES;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : SEED_SOLICITUDES;
  } catch {
    return SEED_SOLICITUDES;
  }
}

function saveLocalSolicitudes(list: SolicitudCita[]): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

export function normalizarHoraSlot(h: string): string {
  if (!h) return "";
  const firstPart = h.trim().split("-")[0]?.trim() || h.trim();
  const parts = firstPart.split(":");
  if (parts.length >= 2) {
    return `${parts[0].padStart(2, "0")}:${parts[1].slice(0, 2).padStart(2, "0")}`;
  }
  return firstPart;
}

export function parseSesionFechaLocal(fecha?: string | null): {
  fechaCita: string;
  horaCita: string;
} {
  if (!fecha) return { fechaCita: "", horaCita: "09:00" };
  const parsed = new Date(fecha);
  if (!Number.isNaN(parsed.getTime())) {
    const yyyy = parsed.getFullYear();
    const mm = String(parsed.getMonth() + 1).padStart(2, "0");
    const dd = String(parsed.getDate()).padStart(2, "0");
    const hh = String(parsed.getHours()).padStart(2, "0");
    const min = String(parsed.getMinutes()).padStart(2, "0");
    return {
      fechaCita: `${yyyy}-${mm}-${dd}`,
      horaCita: `${hh}:${min}`,
    };
  }
  return {
    fechaCita: fecha.slice(0, 10),
    horaCita: fecha.length >= 16 ? fecha.slice(11, 16) : "09:00",
  };
}

function mapSesionEstadoToCita(estado?: string | null): EstadoCita {
  const normalized = (estado || "").toLowerCase().trim();
  if (normalized === "realizada" || normalized === "completada") return "completada";
  if (normalized === "no_asistio") return "no_asistio";
  if (normalized === "cancelada") return "cancelada";
  if (normalized === "confirmada") return "confirmada";
  return "pendiente";
}

function mapCitaEstadoToSesion(estado: EstadoCita): string {
  if (estado === "completada") return "realizada";
  return estado;
}

function mapTipoAtencionLive(
  raw?: string | null,
): "Consejeria" | "Orientacion" | "Terapia Psicologica" {
  const normalized = (raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (normalized.includes("consej")) return "Consejeria";
  if (normalized.includes("orient")) return "Orientacion";
  return "Terapia Psicologica";
}

function buildIniciales(nombre?: string | null): string {
  if (!nombre) return "E.T.";
  const parts = nombre.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}.${parts[1][0]}.`.toUpperCase();
  }
  return nombre.slice(0, 2).toUpperCase();
}

/**
 * Obtener psicólogos reales registrados en `public.profiles`
 */
export async function getPsicologosDisponibles(): Promise<
  Array<{ id: string; nombre: string; role: string; office: string }>
> {
  const fallback = [
    {
      id: "",
      nombre: "Área de Psicología TESH",
      role: "Psicología clínica y bienestar estudiantil",
      office: "Consultorio 3, Edificio de Bienestar Integral TESH",
    },
  ];
  try {
    const isReal = await hasRealSupabaseSession();
    if (!isReal) return fallback;
    const { data, error } = await supabase
      .from("profiles")
      .select("id, nombre, rol")
      .eq("rol", "psicologo")
      .order("nombre", { ascending: true });
    if (error || !Array.isArray(data) || data.length === 0) {
      return fallback;
    }
    return data.map((p, idx) => ({
      id: String(p.id),
      nombre: p.nombre || `Psicología TESH ${idx + 1}`,
      role: "Psicología clínica y bienestar estudiantil",
      office: `Consultorio ${idx + 1}, Edificio de Bienestar Integral TESH`,
    }));
  } catch {
    return fallback;
  }
}

/**
 * Obtener citas del estudiante actual desde `public.sesiones` + metadata `solicitudes_cita`
 */
export async function getSolicitudesEstudiante(
  userId: string,
  folio?: string,
): Promise<SolicitudCita[]> {
  const realUid = await getRealSupabaseUserId();
  const isRealSession = realUid !== null;

  if (isRealSession && realUid) {
    try {
      const [{ data: sesionesRows, error }, { data: myProfile }, { data: myPatient }] =
        await Promise.all([
          supabase
            .from("sesiones")
            .select("id, estudiante_id, psicologo_id, fecha, modalidad, estado, creado_en")
            .eq("estudiante_id", realUid)
            .order("fecha", { ascending: false }),
          supabase
            .from("profiles")
            .select("id, nombre, matricula, carrera, semestre")
            .eq("id", realUid)
            .maybeSingle(),
          supabase
            .from("pacientes")
            .select("id, folio, iniciales")
            .eq("user_id", realUid)
            .order("id", { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);

      if (error || !Array.isArray(sesionesRows)) {
        return [];
      }

      const psychIds = Array.from(
        new Set(
          sesionesRows
            .map((r) => r.psicologo_id)
            .filter((id): id is string => typeof id === "string" && UUID_REGEX.test(id)),
        ),
      );

      const psychMap = new Map<string, string>();
      if (psychIds.length > 0) {
        const { data: psychProfiles } = await supabase
          .from("profiles")
          .select("id, nombre")
          .in("id", psychIds);
        if (Array.isArray(psychProfiles)) {
          for (const p of psychProfiles) {
            if (p.id && p.nombre) psychMap.set(String(p.id), String(p.nombre));
          }
        }
      }

      let metaRow: SolicitudMetaRow | null = null;
      const myMatricula = myProfile?.matricula || "";
      if (myMatricula) {
        const { data: solMeta } = await supabase
          .from("solicitudes_cita")
          .select(
            "folio_tamizaje, nombre_completo, matricula, programa_educativo, semestre, motivo_consulta, tipo_atencion, dia_cita, horario_cita, fecha_solicitud",
          )
          .eq("matricula", myMatricula)
          .maybeSingle();
        if (solMeta) metaRow = solMeta as SolicitudMetaRow;
      }

      return (sesionesRows as SesionRow[]).map((row) => {
        const { fechaCita, horaCita } = parseSesionFechaLocal(row.fecha);
        const resolvedFolio =
          metaRow?.folio_tamizaje ||
          myPatient?.folio ||
          folio ||
          myProfile?.matricula ||
          "SIN-FOLIO";
        const psychName =
          (row.psicologo_id && psychMap.get(row.psicologo_id)) || "Área de Psicología TESH";

        return {
          id: String(row.id),
          folio: resolvedFolio,
          folio_tamizaje: metaRow?.folio_tamizaje || myPatient?.folio || undefined,
          user_id: row.estudiante_id,
          psicologo_id: row.psicologo_id,
          nombre_psicologo: psychName,
          nombre_estudiante: myProfile?.nombre || undefined,
          iniciales_estudiante: myPatient?.iniciales || buildIniciales(myProfile?.nombre) || "E.T.",
          matricula: myProfile?.matricula || undefined,
          carrera_estudiante: myProfile?.carrera || metaRow?.programa_educativo || undefined,
          semestre_estudiante: myProfile?.semestre
            ? `${myProfile.semestre}º Semestre`
            : metaRow?.semestre || undefined,
          fecha_solicitud: row.creado_en || row.fecha,
          fecha_cita: fechaCita,
          hora_cita: horaCita,
          modalidad: "presencial",
          estado: mapSesionEstadoToCita(row.estado),
          motivo:
            metaRow && metaRow.dia_cita === fechaCita
              ? metaRow.motivo_consulta
              : metaRow?.motivo_consulta || null,
          created_at: row.creado_en,
        };
      });
    } catch {
      return [];
    }
  }

  // Fallback local (solo modo demo)
  const localList = getLocalSolicitudes();
  if (folio) {
    const filtered = localList.filter((s) => s.folio === folio || s.user_id === userId);
    return filtered.length > 0 ? filtered : localList;
  }
  return localList;
}

/**
 * Obtener citas reales para el panel del psicólogo desde `public.sesiones`
 */
export async function getSolicitudesPsicologo(filtros?: {
  fecha?: string;
  estado?: EstadoCita;
}): Promise<SolicitudCita[]> {
  const isRealSession = await hasRealSupabaseSession();

  if (isRealSession) {
    try {
      const { data: sesionesRows, error } = await supabase
        .from("sesiones")
        .select("id, estudiante_id, psicologo_id, fecha, modalidad, estado, creado_en")
        .order("fecha", { ascending: true });

      if (error || !Array.isArray(sesionesRows)) {
        return [];
      }

      const rows = sesionesRows as SesionRow[];
      const studentIds = Array.from(
        new Set(
          rows
            .map((r) => r.estudiante_id)
            .filter((id): id is string => typeof id === "string" && UUID_REGEX.test(id)),
        ),
      );
      const psychIds = Array.from(
        new Set(
          rows
            .map((r) => r.psicologo_id)
            .filter((id): id is string => typeof id === "string" && UUID_REGEX.test(id)),
        ),
      );
      const allProfileIds = Array.from(new Set([...studentIds, ...psychIds]));

      const profileMap = new Map<
        string,
        { nombre?: string; matricula?: string; carrera?: string; semestre?: number | null }
      >();
      if (allProfileIds.length > 0) {
        const { data: profilesData } = await supabase
          .from("profiles")
          .select("id, nombre, matricula, carrera, semestre")
          .in("id", allProfileIds);
        if (Array.isArray(profilesData)) {
          for (const p of profilesData) {
            profileMap.set(String(p.id), {
              nombre: p.nombre ?? undefined,
              matricula: p.matricula ?? undefined,
              carrera: p.carrera ?? undefined,
              semestre: typeof p.semestre === "number" ? p.semestre : null,
            });
          }
        }
      }

      const patientMap = new Map<string, { id: string; folio?: string; iniciales?: string }>();
      if (studentIds.length > 0) {
        const { data: patientsData } = await supabase
          .from("pacientes")
          .select("id, user_id, folio, iniciales")
          .in("user_id", studentIds)
          .order("id", { ascending: false });
        if (Array.isArray(patientsData)) {
          for (const p of patientsData) {
            if (p.user_id && !patientMap.has(String(p.user_id))) {
              patientMap.set(String(p.user_id), {
                id: String(p.id),
                folio: p.folio ?? undefined,
                iniciales: p.iniciales ?? undefined,
              });
            }
          }
        }
      }

      const pacienteIds = Array.from(patientMap.values()).map((p) => p.id);
      const scoresMap = new Map<
        string,
        { nivel?: "rojo" | "amarillo" | "verde"; phq9?: number; gad7?: number }
      >();
      if (pacienteIds.length > 0) {
        const { data: respData } = await supabase
          .from("respuestas_tamizaje")
          .select("paciente_id, instrumento, total, nivel")
          .in("paciente_id", pacienteIds);
        if (Array.isArray(respData)) {
          const rank: Record<string, number> = { verde: 0, amarillo: 1, rojo: 2 };
          for (const r of respData) {
            const pid = String(r.paciente_id);
            const cur = scoresMap.get(pid) || {};
            if (r.instrumento === "PHQ9") cur.phq9 = Number(r.total ?? 0);
            if (r.instrumento === "GAD7") cur.gad7 = Number(r.total ?? 0);
            const rNivel = r.nivel as "rojo" | "amarillo" | "verde" | undefined;
            if (rNivel && (!cur.nivel || (rank[rNivel] ?? 0) > (rank[cur.nivel] ?? 0))) {
              cur.nivel = rNivel;
            }
            scoresMap.set(pid, cur);
          }
        }
      }

      const matriculas = Array.from(
        new Set(
          Array.from(profileMap.values())
            .map((p) => p.matricula)
            .filter((m): m is string => Boolean(m)),
        ),
      );
      const metaByMatricula = new Map<string, SolicitudMetaRow>();
      if (matriculas.length > 0) {
        const { data: solMetaRows } = await supabase
          .from("solicitudes_cita")
          .select(
            "folio_tamizaje, nombre_completo, matricula, programa_educativo, semestre, motivo_consulta, tipo_atencion, dia_cita, horario_cita, fecha_solicitud",
          )
          .in("matricula", matriculas);
        if (Array.isArray(solMetaRows)) {
          for (const m of solMetaRows as SolicitudMetaRow[]) {
            if (m.matricula) metaByMatricula.set(m.matricula, m);
          }
        }
      }

      let mapped: SolicitudCita[] = rows.map((row) => {
        const { fechaCita, horaCita } = parseSesionFechaLocal(row.fecha);
        const stProfile = profileMap.get(row.estudiante_id);
        const psychProfile = row.psicologo_id ? profileMap.get(row.psicologo_id) : undefined;
        const patient = patientMap.get(row.estudiante_id);
        const score = patient ? scoresMap.get(patient.id) : undefined;
        const meta = stProfile?.matricula ? metaByMatricula.get(stProfile.matricula) : undefined;
        const folioResolved =
          patient?.folio || meta?.folio_tamizaje || stProfile?.matricula || `SES-${row.id}`;

        return {
          id: String(row.id),
          folio: folioResolved,
          folio_tamizaje: patient?.folio || meta?.folio_tamizaje || undefined,
          user_id: row.estudiante_id,
          psicologo_id: row.psicologo_id,
          nombre_psicologo: psychProfile?.nombre || "Área de Psicología TESH",
          nombre_estudiante: stProfile?.nombre || meta?.nombre_completo || undefined,
          iniciales_estudiante: patient?.iniciales || buildIniciales(stProfile?.nombre) || "E.T.",
          matricula: stProfile?.matricula || meta?.matricula || undefined,
          carrera_estudiante: stProfile?.carrera || meta?.programa_educativo || "Comunidad TESH",
          semestre_estudiante: stProfile?.semestre
            ? `${stProfile.semestre}º Semestre`
            : meta?.semestre || "No especificado",
          nivel_tamizaje: score?.nivel,
          puntaje_phq9: score?.phq9,
          puntaje_gad7: score?.gad7,
          fecha_solicitud: row.creado_en || row.fecha,
          fecha_cita: fechaCita,
          hora_cita: horaCita,
          modalidad: "presencial",
          estado: mapSesionEstadoToCita(row.estado),
          motivo: meta?.motivo_consulta || null,
          created_at: row.creado_en,
        };
      });

      if (filtros?.fecha) {
        mapped = mapped.filter((s) => s.fecha_cita === filtros.fecha);
      }
      if (filtros?.estado) {
        mapped = mapped.filter((s) => s.estado === filtros.estado);
      }

      return mapped;
    } catch {
      return [];
    }
  }

  let list = getLocalSolicitudes();
  if (filtros?.fecha) {
    list = list.filter((s) => s.fecha_cita === filtros.fecha);
  }
  if (filtros?.estado) {
    list = list.filter((s) => s.estado === filtros.estado);
  }
  return list;
}

/**
 * Obtener las horas ya ocupadas para una fecha dada desde Supabase (`get_horas_ocupadas` / `sesiones` / `solicitudes_cita`)
 */
export async function getCitasOcupadasPorFecha(
  fecha: string,
  psicologoId?: string,
): Promise<string[]> {
  const horasSet = new Set<string>();
  const isRealSession = await hasRealSupabaseSession();
  const validPsychUuid = psicologoId && UUID_REGEX.test(psicologoId) ? psicologoId : undefined;

  if (isRealSession) {
    try {
      // 1. Intentar RPC global segura (no expone PII de otros alumnos)
      const { data: rpcHours, error: rpcErr } = await supabase.rpc("get_horas_ocupadas", {
        p_fecha: fecha,
        p_psicologo_id: validPsychUuid ?? null,
      });

      if (!rpcErr && Array.isArray(rpcHours)) {
        for (const item of rpcHours) {
          const rawHora = typeof item === "string" ? item : (item as { hora?: string })?.hora;
          if (rawHora) horasSet.add(normalizarHoraSlot(rawHora));
        }
        return Array.from(horasSet);
      }
    } catch {
      // Continuar con fallback de tablas directas
    }

    try {
      // 2. Fallback directo a sesiones visibles para el usuario / psicólogo
      let query = supabase
        .from("sesiones")
        .select("fecha, estado, psicologo_id")
        .in("estado", ["pendiente", "confirmada"]);

      if (validPsychUuid) {
        query = query.eq("psicologo_id", validPsychUuid);
      }

      const { data: sesRows, error: sesErr } = await query;
      if (!sesErr && Array.isArray(sesRows)) {
        for (const row of sesRows) {
          const { fechaCita, horaCita } = parseSesionFechaLocal(row.fecha);
          if (fechaCita === fecha && horaCita) {
            horasSet.add(normalizarHoraSlot(horaCita));
          }
        }
      }

      // 3. Consultar también horarios en solicitudes_cita si aplica
      const { data: solRows, error: solErr } = await supabase
        .from("solicitudes_cita")
        .select("horario_cita")
        .eq("dia_cita", fecha);

      if (!solErr && Array.isArray(solRows)) {
        for (const r of solRows) {
          if (r.horario_cita) {
            horasSet.add(normalizarHoraSlot(r.horario_cita));
          }
        }
      }
    } catch {
      // Ignorar errores transitorios
    }

    return Array.from(horasSet);
  }

  // Modo demo localStorage
  try {
    const localList = getLocalSolicitudes();
    for (const c of localList) {
      if (c.fecha_cita === fecha && (c.estado === "pendiente" || c.estado === "confirmada")) {
        if (!psicologoId || !c.psicologo_id || c.psicologo_id === psicologoId) {
          if (c.hora_cita) {
            horasSet.add(normalizarHoraSlot(c.hora_cita));
          }
        }
      }
    }
  } catch {
    // Ignore
  }

  return Array.from(horasSet);
}

/**
 * Crear nueva cita en `public.sesiones` + metadata opcional en `public.solicitudes_cita`
 */
export async function crearSolicitudCita(
  solicitud: Omit<SolicitudCita, "id" | "fecha_solicitud" | "created_at" | "updated_at"> & {
    case_id?: string;
    tipo_atencion?: string;
  },
): Promise<{ ok: boolean; cita?: SolicitudCita; error?: string }> {
  const realUid = await getRealSupabaseUserId();
  const isRealSession = realUid !== null;
  const horaNormalizada = normalizarHoraSlot(solicitud.hora_cita);

  // Resolver estudiante_id real si el psicólogo agendó desde un caso/folio
  let targetEstudianteId =
    solicitud.user_id && UUID_REGEX.test(solicitud.user_id) ? solicitud.user_id : realUid || "";

  if (isRealSession && realUid) {
    // Si quien llama es el psicólogo y pasó su propio ID o un paciente.id, resolver estudiante_id desde pacientes
    if (solicitud.case_id && UUID_REGEX.test(solicitud.case_id)) {
      const { data: pac } = await supabase
        .from("pacientes")
        .select("user_id")
        .eq("id", solicitud.case_id)
        .maybeSingle();
      if (pac?.user_id && UUID_REGEX.test(pac.user_id)) {
        targetEstudianteId = pac.user_id;
      }
    } else if (
      (!targetEstudianteId || targetEstudianteId === realUid) &&
      solicitud.folio &&
      solicitud.folio.startsWith("EQ-")
    ) {
      const { data: pac } = await supabase
        .from("pacientes")
        .select("user_id")
        .eq("folio", solicitud.folio)
        .maybeSingle();
      if (pac?.user_id && UUID_REGEX.test(pac.user_id)) {
        targetEstudianteId = pac.user_id;
      }
    }
  }

  // 1. Validar si el estudiante ya tiene cita activa
  if (targetEstudianteId) {
    const existentes = await getSolicitudesEstudiante(targetEstudianteId, solicitud.folio);
    const activa = existentes.find((c) => c.estado === "pendiente" || c.estado === "confirmada");
    if (activa && targetEstudianteId === realUid) {
      return {
        ok: false,
        error: `Ya cuentas con una cita activa para el ${activa.fecha_cita} a las ${activa.hora_cita}. Solo se permite 1 cita activa a la vez.`,
      };
    }
  }

  // 2. Validar doble reserva en tiempo real
  const horasOcupadas = await getCitasOcupadasPorFecha(
    solicitud.fecha_cita,
    solicitud.psicologo_id || undefined,
  );
  if (horasOcupadas.includes(horaNormalizada)) {
    return {
      ok: false,
      error: `El horario de las ${solicitud.hora_cita} hrs para el día ${solicitud.fecha_cita} ya se encuentra reservado. Por favor selecciona otro horario disponible.`,
    };
  }

  const sanitizedPsychId =
    solicitud.psicologo_id && UUID_REGEX.test(solicitud.psicologo_id)
      ? solicitud.psicologo_id
      : null;

  const nuevaCita: SolicitudCita = {
    ...solicitud,
    user_id: targetEstudianteId || solicitud.user_id,
    psicologo_id: sanitizedPsychId,
    hora_cita: horaNormalizada,
    id: `sol-${Date.now().toString(36)}`,
    fecha_solicitud: new Date().toISOString(),
    modalidad: "presencial",
    estado: solicitud.estado || "pendiente",
  };

  if (isRealSession && realUid) {
    try {
      const hhmm = horaNormalizada || "09:00";
      const parsedFechaHora = new Date(`${nuevaCita.fecha_cita}T${hhmm}:00`);
      const fechaSesion = Number.isNaN(parsedFechaHora.getTime())
        ? `${nuevaCita.fecha_cita}T${hhmm}:00`
        : parsedFechaHora.toISOString();

      const finalEstudianteId = targetEstudianteId || realUid;

      const { data: sesionRow, error: sesionError } = await supabase
        .from("sesiones")
        .insert({
          estudiante_id: finalEstudianteId,
          ...(sanitizedPsychId ? { psicologo_id: sanitizedPsychId } : {}),
          fecha: fechaSesion,
          estado: mapCitaEstadoToSesion(nuevaCita.estado),
          modalidad: "presencial",
        })
        .select("id, estudiante_id, psicologo_id, fecha, modalidad, estado, creado_en")
        .single();

      if (sesionError || !sesionRow) {
        return {
          ok: false,
          error: sesionError?.message || "No se pudo registrar la cita en Supabase.",
        };
      }

      // Sincronizar metadata opcional en solicitudes_cita (solo columnas reales del esquema vivo)
      try {
        const { data: stProfile } = await supabase
          .from("profiles")
          .select("nombre, matricula, carrera, semestre")
          .eq("id", finalEstudianteId)
          .maybeSingle();

        const matriculaVal = solicitud.matricula || stProfile?.matricula || null;
        const payloadMeta = {
          folio_tamizaje: nuevaCita.folio || null,
          nombre_completo: solicitud.nombre_estudiante || stProfile?.nombre || null,
          programa_educativo: solicitud.carrera_estudiante || stProfile?.carrera || null,
          semestre:
            solicitud.semestre_estudiante ||
            (stProfile?.semestre ? `${stProfile.semestre}º Semestre` : null),
          motivo_consulta: nuevaCita.motivo || null,
          tipo_atencion: mapTipoAtencionLive(solicitud.tipo_atencion || solicitud.motivo),
          dia_cita: nuevaCita.fecha_cita,
          horario_cita: `${hhmm} - ${String(Number(hhmm.slice(0, 2)) || 9).padStart(2, "0")}:50`,
          confirmacion_veracidad: true,
        };

        if (matriculaVal) {
          await supabase
            .from("solicitudes_cita")
            .upsert({ ...payloadMeta, matricula: matriculaVal }, { onConflict: "matricula" });
        } else {
          await supabase.from("solicitudes_cita").insert(payloadMeta);
        }
      } catch {
        // Metadata auxiliar opcional; la sesión clínica principal ya quedó guardada
      }

      const { fechaCita, horaCita } = parseSesionFechaLocal(sesionRow.fecha);
      return {
        ok: true,
        cita: {
          ...nuevaCita,
          id: String(sesionRow.id),
          user_id: sesionRow.estudiante_id,
          psicologo_id: sesionRow.psicologo_id,
          fecha_cita: fechaCita,
          hora_cita: horaCita,
          estado: mapSesionEstadoToCita(sesionRow.estado),
          fecha_solicitud: sesionRow.creado_en || nuevaCita.fecha_solicitud,
        },
      };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "Error de conexión al registrar la cita en Supabase.",
      };
    }
  }

  const localList = getLocalSolicitudes();
  saveLocalSolicitudes([nuevaCita, ...localList]);
  return { ok: true, cita: nuevaCita };
}

/**
 * Cancelar cita por el estudiante (requiere mínimo 2h de anticipación)
 */
export async function cancelarCitaEstudiante(
  citaId: string,
  fechaCita: string,
  horaCita: string,
  motivo?: string,
): Promise<{ ok: boolean; error?: string }> {
  const check = verificarVentanaCancelacion(fechaCita, horaCita);
  if (!check.puedeCancelar) {
    return {
      ok: false,
      error: check.mensaje || "La cita solo puede cancelarse con al menos 2 horas de anticipación.",
    };
  }

  const isRealSession = await hasRealSupabaseSession();

  if (isRealSession && isDatabaseCitaId(citaId)) {
    try {
      const { data, error } = await supabase
        .from("sesiones")
        .update({ estado: "cancelada" })
        .eq("id", toDatabaseSesionId(citaId))
        .select("id");

      if (error) {
        return { ok: false, error: error.message };
      }
      if (!Array.isArray(data) || data.length === 0) {
        return { ok: false, error: "No se encontró la cita en Supabase para cancelar." };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "No se pudo cancelar la cita en Supabase.",
      };
    }
  }

  const localList = getLocalSolicitudes();
  const index = localList.findIndex((c) => c.id === citaId);
  if (index !== -1) {
    localList[index] = {
      ...localList[index],
      estado: "cancelada",
      cancelado_por: "estudiante",
      motivo_cancelacion: motivo || "Cancelada por el estudiante vía portal",
    };
    saveLocalSolicitudes(localList);
  }

  return { ok: true };
}

/**
 * Actualizar estado de cita por el psicólogo (Aceptar / Cancelar / Completar / No asistió)
 * Reglas de negocio:
 * 1. 'completada' -> Disparador PB-021 Encuesta de Alta Clínica (ventana 24h)
 * 2. 2 inasistencias consecutivas 'no_asistio' -> Disparador PB-021 Encuesta de Abandono + Alerta automática al tutor
 */
export async function actualizarEstadoCitaPsicologo(
  citaId: string,
  nuevoEstado: EstadoCita,
  motivoCancelacion?: string,
): Promise<{ ok: boolean; triggerEncuestaAbandono: boolean; triggerEncuestaAlta?: boolean }> {
  let triggerEncuestaAbandono = false;
  let triggerEncuestaAlta = false;

  const isRealSession = await hasRealSupabaseSession();
  const localList = isRealSession ? [] : getLocalSolicitudes();
  let targetCita: SolicitudCita | undefined = localList.find((c) => c.id === citaId);

  if (isRealSession && isDatabaseCitaId(citaId)) {
    try {
      const sesionEstado = mapCitaEstadoToSesion(nuevoEstado);
      const { data: sesRow, error } = await supabase
        .from("sesiones")
        .update({ estado: sesionEstado })
        .eq("id", toDatabaseSesionId(citaId))
        .select("id, estudiante_id, psicologo_id, fecha, modalidad, estado, creado_en")
        .maybeSingle();

      if (error || !sesRow) {
        return { ok: false, triggerEncuestaAbandono: false };
      }

      const [{ data: stProfile }, { data: stPatient }] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, nombre, matricula, carrera, semestre")
          .eq("id", sesRow.estudiante_id)
          .maybeSingle(),
        supabase
          .from("pacientes")
          .select("folio, iniciales")
          .eq("user_id", sesRow.estudiante_id)
          .order("id", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      const { fechaCita, horaCita } = parseSesionFechaLocal(sesRow.fecha);
      targetCita = {
        id: String(sesRow.id),
        folio: stPatient?.folio || stProfile?.matricula || `SES-${sesRow.id}`,
        user_id: sesRow.estudiante_id,
        psicologo_id: sesRow.psicologo_id,
        nombre_estudiante: stProfile?.nombre || undefined,
        iniciales_estudiante: stPatient?.iniciales || buildIniciales(stProfile?.nombre) || "E.T.",
        carrera_estudiante: stProfile?.carrera || undefined,
        semestre_estudiante: stProfile?.semestre ? `${stProfile.semestre}º Semestre` : undefined,
        fecha_solicitud: sesRow.creado_en || sesRow.fecha,
        fecha_cita: fechaCita,
        hora_cita: horaCita,
        modalidad: "presencial",
        estado: mapSesionEstadoToCita(sesRow.estado),
        motivo_cancelacion: motivoCancelacion || null,
      };
    } catch {
      return { ok: false, triggerEncuestaAbandono: false };
    }
  } else if (!isRealSession) {
    const index = localList.findIndex((c) => c.id === citaId);
    if (index !== -1) {
      const target = localList[index];
      localList[index] = {
        ...target,
        estado: nuevoEstado,
        cancelado_por: nuevoEstado === "cancelada" ? "psicologo" : target.cancelado_por,
        motivo_cancelacion:
          nuevoEstado === "cancelada"
            ? motivoCancelacion || "Cancelada por el psicólogo"
            : target.motivo_cancelacion,
      };
      targetCita = localList[index];
      saveLocalSolicitudes(localList);
    }
  } else {
    return { ok: false, triggerEncuestaAbandono: false };
  }

  // DISPARADORES AUTOMÁTICOS PB-021 (MIN-008):
  if (nuevoEstado === "completada" && targetCita) {
    triggerEncuestaAlta = true;
    try {
      await triggerEnvioEncuesta({
        folio: targetCita.folio,
        user_id: targetCita.user_id,
        trigger_tipo: "alta",
        email: targetCita.email,
        nombre: targetCita.nombre_estudiante || targetCita.iniciales_estudiante,
      });
    } catch (err) {
      console.error("Error al disparar PB-021 Alta:", err);
    }
  }

  // 2. Abandono (2 inasistencias consecutivas) + Alerta automática al tutor
  if (nuevoEstado === "no_asistio" && targetCita) {
    let estadosOrdenadosDesc: string[] = [];

    if (isRealSession && UUID_REGEX.test(targetCita.user_id)) {
      try {
        const { data: dbSes } = await supabase
          .from("sesiones")
          .select("estado, fecha")
          .eq("estudiante_id", targetCita.user_id)
          .order("fecha", { ascending: false });
        if (Array.isArray(dbSes)) {
          estadosOrdenadosDesc = dbSes.map((s) => String(s.estado));
        }
      } catch {
        // Ignorar
      }
    } else {
      estadosOrdenadosDesc = localList
        .filter(
          (c) =>
            (targetCita?.folio && c.folio === targetCita.folio) ||
            (targetCita?.user_id && c.user_id === targetCita.user_id),
        )
        .sort(
          (a, b) =>
            new Date(`${b.fecha_cita}T${b.hora_cita || "00:00"}`).getTime() -
            new Date(`${a.fecha_cita}T${a.hora_cita || "00:00"}`).getTime(),
        )
        .map((c) => c.estado);
    }

    const esInasistenciaConsecutiva =
      estadosOrdenadosDesc.length >= 2 &&
      estadosOrdenadosDesc[0] === "no_asistio" &&
      estadosOrdenadosDesc[1] === "no_asistio";

    if (esInasistenciaConsecutiva) {
      triggerEncuestaAbandono = true;
      try {
        await triggerEnvioEncuesta({
          folio: targetCita.folio,
          user_id: targetCita.user_id,
          trigger_tipo: "abandono",
          email: targetCita.email,
          nombre: targetCita.nombre_estudiante || targetCita.iniciales_estudiante,
        });
      } catch (err) {
        console.error("Error al disparar PB-021 Abandono:", err);
      }
    }

    // Notificar automáticamente al tutor del estudiante en alertas_inasistencia
    try {
      const tutorMatch = await findTutorForStudent({
        estudianteId: targetCita.user_id,
        carrera: targetCita.carrera_estudiante,
      });

      if (tutorMatch?.tutor_id) {
        const psicologoUid = (await getAuthenticatedUid()) || targetCita.psicologo_id || null;
        const tipoAlerta = esInasistenciaConsecutiva ? "inasistencia_repetida" : "no_asistio";
        const prioridad = esInasistenciaConsecutiva ? "urgente" : "alta";
        const folioTexto = targetCita.folio || targetCita.iniciales_estudiante || "Estudiante";
        const mensaje = esInasistenciaConsecutiva
          ? `Estudiante ${folioTexto} acumuló 2 inasistencias consecutivas a cita (${targetCita.fecha_cita}). Requiere seguimiento urgente.`
          : `Estudiante ${folioTexto} no asistió a su cita programada el ${targetCita.fecha_cita}.`;

        await createAlertaInasistencia({
          tutor_id: tutorMatch.tutor_id,
          psicologo_id: psicologoUid,
          estudiante_id: targetCita.user_id,
          folio: targetCita.folio,
          tipo_alerta: tipoAlerta,
          prioridad,
          mensaje,
        });
      }
    } catch {
      // No bloquear cambio de estatus si falla alerta opcional de inasistencia
    }
  }

  return { ok: true, triggerEncuestaAbandono, triggerEncuestaAlta };
}

/**
 * Reprogramar cita existente del estudiante en `public.sesiones`
 */
export async function reprogramarCitaEstudiante(params: {
  citaId: string;
  nuevaFecha: string;
  nuevaHora: string;
  psicologoId?: string | null;
  motivo?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const isRealSession = await hasRealSupabaseSession();
  const horaNormalizada = normalizarHoraSlot(params.nuevaHora);
  const ocupadas = await getCitasOcupadasPorFecha(
    params.nuevaFecha,
    params.psicologoId || undefined,
  );
  if (ocupadas.includes(horaNormalizada)) {
    return {
      ok: false,
      error: `El horario de las ${horaNormalizada} hrs para el día ${params.nuevaFecha} ya se encuentra reservado.`,
    };
  }

  if (isRealSession && isDatabaseCitaId(params.citaId)) {
    try {
      const hhmm = horaNormalizada || "09:00";
      const parsed = new Date(`${params.nuevaFecha}T${hhmm}:00`);
      const fechaIso = Number.isNaN(parsed.getTime())
        ? `${params.nuevaFecha}T${hhmm}:00`
        : parsed.toISOString();

      const updatePayload: Record<string, unknown> = {
        fecha: fechaIso,
        estado: "pendiente",
      };
      if (params.psicologoId && UUID_REGEX.test(params.psicologoId)) {
        updatePayload.psicologo_id = params.psicologoId;
      }

      const { data, error } = await supabase
        .from("sesiones")
        .update(updatePayload)
        .eq("id", toDatabaseSesionId(params.citaId))
        .select("id");

      if (error) return { ok: false, error: error.message };
      if (!Array.isArray(data) || data.length === 0) {
        return { ok: false, error: "No se encontró la cita para reprogramar." };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Error al reprogramar la cita.",
      };
    }
  }

  const localList = getLocalSolicitudes();
  const idx = localList.findIndex((c) => c.id === params.citaId);
  if (idx !== -1) {
    localList[idx] = {
      ...localList[idx],
      fecha_cita: params.nuevaFecha,
      hora_cita: horaNormalizada,
      estado: "pendiente",
      motivo: params.motivo || localList[idx].motivo,
    };
    saveLocalSolicitudes(localList);
  }
  return { ok: true };
}
